"""Tests for Stage 9 declarative SourceSpec registry, Alembic 0010, and generic runtime."""

from __future__ import annotations

import asyncio
from collections.abc import Mapping
from io import StringIO
import re
from typing import Any
from uuid import uuid4

from alembic import command
from alembic.config import Config
import httpx
import pytest
from sqlalchemy import (
    CheckConstraint,
    Column,
    MetaData,
    String,
    Table,
    create_engine,
    inspect as sa_inspect,
    text,
)
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.crawl_control.contracts import (
    GenericSourceQueryTargetParametersV1,
    QueryTargetSnapshotV1,
)
from app.crawl_modes import get_supported_crawl_modes
from app.database import Base
from app.job_intelligence.foundation import Provenance
from app.job_intelligence.source_attributes import EMPLOYMENT_TYPE_SEEDS
from app.job_intelligence.source_attributes.adapters import GenericSourceEvidenceAdapter
from app.models.canonical_employer import CanonicalEmployer
from app.models.crawl_job import CrawlJob
from app.models.crawl_job_listing import CrawlJobListing
from app.models.job import Job
from app.models.source_job_attributes import EmploymentType
from app.scraper.manual_action import (
    SOURCE_BROWSER_PROFILE_DIR_NAMES,
    ManualActionRequiredError,
    derive_source_browser_profile_path,
)
from app.services.canonical_employer_service import (
    CanonicalEmployerService,
    detect_agency_kind,
)
from app.services.scraper_pacing_settings_service import (
    BROWSER_BACKED_SOURCES,
    HTTP_ONLY_SOURCES,
    is_browser_backed_source,
)
from app.services.source_sites import (
    ACTIVE_CRAWL_SOURCE_SITES,
    SUPPORTED_SOURCE_SITES,
    build_source_groups,
    build_source_sites,
    is_supported_source_site,
)
from app.source_classifications.adapters.generic import GenericSourceClassificationAdapter
from app.sources.connectors.agency_base import RecruitmentAgencyConnector
from app.sources.connectors.base import (
    BaseSourceConnector,
    ConnectorCategory,
    JobDetailData,
    ListingCard,
    ListingPageResult,
    SourceBlockedError,
    detect_waf_or_block,
    extract_json_ld_job_postings,
)
from app.sources.contracts import (
    build_generic_canonical_job,
    build_generic_company_data,
)
from app.sources.registry import (
    ALL_SOURCE_SPECS,
    GENERIC_SOURCE_KEYS,
    LEGACY_SOURCE_KEYS,
    get_source_spec,
)
from app.utils.job_urls import build_job_url
from app.utils.time import utc_now
from app.workflows.generic_source_flows import generic_source_crawl_flow


@pytest.fixture()
def stage9_session_factory():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    sqlite_safe_tables = [
        table
        for table in Base.metadata.sorted_tables
        if not any(
            "~" in str(getattr(c, "sqltext", ""))
            for c in table.constraints
        )
    ]
    Base.metadata.create_all(bind=engine, tables=sqlite_safe_tables)
    factory = sessionmaker(bind=engine, autocommit=False, autoflush=False)
    db = factory()
    try:
        for code, label, sort_order in EMPLOYMENT_TYPE_SEEDS:
            db.add(EmploymentType(code=code, label=label, sort_order=sort_order))
        db.commit()
    finally:
        db.close()
    try:
        yield factory
    finally:
        engine.dispose()


def test_declarative_source_spec_registry_invariants():
    assert len(LEGACY_SOURCE_KEYS) == 5
    assert len(GENERIC_SOURCE_KEYS) == 25
    assert len(ALL_SOURCE_SPECS) == 30
    assert len(SUPPORTED_SOURCE_SITES) == 30
    assert ACTIVE_CRAWL_SOURCE_SITES == SUPPORTED_SOURCE_SITES

    slug_re = re.compile(r"^[a-z][a-z0-9_]{1,31}$")
    seen_keys: set[str] = set()
    for spec in ALL_SOURCE_SPECS:
        assert slug_re.match(spec.key), f"Invalid slug: {spec.key}"
        assert spec.key not in seen_keys
        seen_keys.add(spec.key)
        assert is_supported_source_site(spec.key)
        if spec.is_agency:
            assert spec.canonical_agency_name
            assert detect_agency_kind(spec.canonical_agency_name) == "agency"

    # 4 legacy browser + 5 new WAF browser (incl. ambition_hk) = 9 browser-backed; 21 HTTP-only
    assert BROWSER_BACKED_SOURCES == frozenset(
        {
            "jobsdb",
            "ctgoodjobs",
            "offertoday",
            "jobstreet_sg",
            "cyberport",
            "jump_mingpao",
            "wellfound",
            "robert_walters",
            "ambition_hk",
        }
    )
    assert len(HTTP_ONLY_SOURCES) == 21
    assert not is_browser_backed_source("indeed_hk")
    assert not is_browser_backed_source("hkstp")
    assert not is_browser_backed_source("michael_page")
    assert is_browser_backed_source("robert_walters")
    assert is_browser_backed_source("wellfound")

    # Crawl modes & browser profiles
    assert get_supported_crawl_modes("hkstp") == ("headless",)
    assert get_supported_crawl_modes("robert_walters") == ("headless", "headed")
    assert "robert_walters" in SOURCE_BROWSER_PROFILE_DIR_NAMES
    assert (
        derive_source_browser_profile_path("robert_walters", "/tmp/profiles/jobsdb-browser-profile")
        == "/tmp/profiles/robert-walters-browser-profile"
    )

    # Capabilities metadata
    sites_payload = build_source_sites()
    assert len(sites_payload) == 30
    assert sites_payload["hkstp"]["group"] == "ecosystems"
    assert sites_payload["hkstp"]["payload_hydrates_detail"] is True
    assert sites_payload["hkstp"]["is_browser_backed"] is False
    assert sites_payload["michael_page"]["group"] == "agencies"
    assert sites_payload["michael_page"]["is_agency"] is True
    assert sites_payload["michael_page"]["canonical_agency_name"] == "Michael Page"
    assert [g["key"] for g in build_source_groups()] == ["boards", "ecosystems", "agencies"]

    # Query-string URL builder preserves `=`
    assert build_job_url("indeed_hk", "indeed_hk:abc123") == "https://hk.indeed.com/viewjob?jk=abc123"
    assert build_job_url("michael_page", "michael_page:999") == "https://www.michaelpage.com.hk/job-detail/999"


def test_alembic_0010_offline_sql_and_online_sqlite_roundtrip():
    cfg = Config("alembic.ini")
    buf = StringIO()
    cfg.attributes["configure_logger"] = False
    cfg.attributes["database_url"] = "postgresql://admin:dev_password@localhost:5432/jobsdb"
    cfg.attributes["output_buffer"] = buf
    command.upgrade(cfg, "0009_browser_budget_lightweight:0010_source_site_slug_checks", sql=True)
    ddl = buf.getvalue()
    assert "source_site ~ '^[a-z][a-z0-9_]{1,31}$'" in ddl
    assert "ALTER TABLE crawl_job_listings ALTER COLUMN source_classification_id TYPE VARCHAR(255)" in ddl
    for constraint_name in (
        "ck_crawl_dispatch_plans_source_site",
        "ck_source_classification_source",
        "ck_job_source_attribute_projection_source",
        "ck_job_source_classification_path_source",
        "ck_job_source_employment_label_source",
    ):
        assert constraint_name in ddl

    # Verify online SQLite upgrade allows new generic source slugs cleanly
    engine = create_engine("sqlite:///:memory:")
    meta = MetaData()
    Table(
        "source_classifications",
        meta,
        Column("id", String(64), primary_key=True),
        Column("source_site", String(32), nullable=False),
        CheckConstraint(
            "source_site IN ('jobsdb', 'ctgoodjobs', 'offertoday', 'jobstreet_sg', 'linkedin')",
            name="ck_source_classification_source",
        ),
    )
    meta.create_all(engine)

    with engine.begin() as conn:
        from alembic.runtime.migration import MigrationContext
        from alembic.operations import Operations
        import importlib.util
        from pathlib import Path

        mig_path = Path(__file__).resolve().parents[1] / "alembic" / "versions" / "0010_source_site_slug_checks.py"
        spec = importlib.util.spec_from_file_location("mig_0010", mig_path)
        assert spec is not None and spec.loader is not None
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        ctx = MigrationContext.configure(conn)
        with Operations.context(ctx):
            mod.upgrade()

        conn.execute(
            text("INSERT INTO source_classifications (id, source_site) VALUES ('1', 'michael_page')")
        )
        checks = sa_inspect(conn).get_check_constraints("source_classifications")
        assert any(ck.get("name") == "ck_source_classification_source" for ck in checks)


def test_generic_query_target_contract_and_evidence_adapter():
    params = GenericSourceQueryTargetParametersV1(
        native_id="technology",
        query_kind="category",
        url_path="/jobs/technology",
        country_code="HK",
    )
    from app.source_classifications.domain import SourceQueryTarget

    target = SourceQueryTarget(
        adapter="michael_page.catalog",
        classification_id="michael_page:technology",
        payload=params.model_dump(mode="json"),
    )
    snap = QueryTargetSnapshotV1.from_source_target(target)
    assert snap.adapter == "michael_page.catalog"
    assert snap.classification_id == "michael_page:technology"

    evidence = GenericSourceEvidenceAdapter("hkstp").extract(
        {
            "source_classification_id": "hkstp:ai_data",
            "source_classification_name": "AI & Data",
            "employment_type": "Full-Time / Permanent, 合約",
            "work_arrangement": "Hybrid",
        },
        provenance=Provenance(
            method="source_parser",
            source_site="hkstp",
            mapping_id="hkstp-generic-v1",
            evidence_refs=({"kind": "hkstp_job_posting"},),
            captured_at=utc_now(),
        ),
    )
    assert len(evidence.classification_paths) == 1
    assert evidence.classification_paths[0].nodes[0].source_classification_id == "hkstp:ai_data"
    mapped_codes = [item.mapped_type_code for item in evidence.employment_labels]
    assert mapped_codes == ["full_time", "permanent", "contract"]
    assert evidence.work_arrangements == ("Hybrid",)


def test_waf_detection_and_json_ld_extraction():
    blocked = detect_waf_or_block(
        source_site="robert_walters",
        status_code=403,
        url="https://www.robertwalters.com.hk/jobs.html",
        body="<html><title>Access to this page has been denied</title></html>",
    )
    assert isinstance(blocked, SourceBlockedError)
    assert blocked.classification == "access_denied"

    titleless_px = detect_waf_or_block(
        source_site="robert_walters",
        status_code=403,
        url="https://www.robertwalters.com.hk/jobs.html",
        body='{"appId":"PX12345","blockScript":"/px-captcha"}',
    )
    assert isinstance(titleless_px, SourceBlockedError)
    assert titleless_px.http_status == 403

    html = """
    <html><head>
    <script type="application/ld+json">
    {"@context":"https://schema.org","@type":"JobPosting","title":"Quant Developer",
     "description":"<p>Build low-latency trading engines.</p>",
     "hiringOrganization":{"@type":"Organization","name":"Alpha Fund"},
     "baseSalary":{"@type":"MonetaryAmount","currency":"HKD","value":{"minValue":70000,"maxValue":90000,"unitText":"MONTH"}},
     "employmentType":"FULL_TIME","datePosted":"2026-12-01"}
    </script></head></html>
    """
    postings = extract_json_ld_job_postings(html)
    assert len(postings) == 1
    assert postings[0]["title"] == "Quant Developer"


class _FakeFeedHydratedConnector(BaseSourceConnector):
    source_site = "hkstp"
    payload_hydrates_detail = True

    def __init__(self) -> None:
        self.detail_fetch_calls = 0

    def categories(self) -> tuple[ConnectorCategory, ...]:
        return (ConnectorCategory(native_id="all", label="All HKSTP Jobs", query_kind="feed"),)

    async def fetch_listing_page(
        self,
        client: httpx.AsyncClient,
        target: Mapping[str, Any],
        page: int,
        *,
        browser_runner: Any = None,
    ) -> ListingPageResult:
        del client, target, browser_runner
        if page > 1:
            return ListingPageResult(cards=[], has_more=False)
        return ListingPageResult(
            cards=[
                ListingCard(
                    source_job_id="HKSTP-001",
                    source_url="https://www.hkstp.org/jobs/HKSTP-001",
                    title="AI Research Engineer",
                    company_name="Science Park Robotics Limited",
                    location="Sha Tin, Hong Kong",
                    salary_range="HK$45,000 - HK$60,000 per month",
                    employment_type="Full Time",
                    posted_date="2026-12-01",
                    description="Develop computer vision and robotics navigation algorithms in HKSTP.",
                    source_classification_id="hkstp:all",
                    source_classification_name="All HKSTP Jobs",
                    has_full_detail=True,
                )
            ],
            has_more=False,
        )

    async def fetch_job_detail(
        self,
        client: httpx.AsyncClient,
        card: Mapping[str, Any],
        *,
        browser_runner: Any = None,
    ) -> JobDetailData:
        self.detail_fetch_calls += 1
        raise AssertionError("Feed-hydrated source should not call fetch_job_detail")


class _FakeAgencyConnector(RecruitmentAgencyConnector):
    source_site = "michael_page"
    canonical_agency_name = "Michael Page"

    def categories(self) -> tuple[ConnectorCategory, ...]:
        return (ConnectorCategory(native_id="technology", label="Technology"),)

    async def fetch_listing_page(
        self,
        client: httpx.AsyncClient,
        target: Mapping[str, Any],
        page: int,
        *,
        browser_runner: Any = None,
    ) -> ListingPageResult:
        del client, target, browser_runner
        if page > 1:
            return ListingPageResult(cards=[], has_more=False)
        return ListingPageResult(
            cards=[
                self.build_agency_card(
                    source_job_id="MP-777",
                    source_url="https://www.michaelpage.com.hk/job-detail/mp-777",
                    title="VP Platform Engineering",
                    location="Central, Hong Kong",
                    salary_range="HK$85,000 - HK$110,000 per month",
                    employment_type="Permanent",
                    classification_native_id="technology",
                    classification_label="Technology",
                    job_ref="JN-122026-777",
                    consultant_name="Alex Chan",
                )
            ],
            has_more=False,
        )

    async def fetch_job_detail(
        self,
        client: httpx.AsyncClient,
        card: Mapping[str, Any],
        *,
        browser_runner: Any = None,
    ) -> JobDetailData:
        del client, browser_runner
        return self.build_agency_detail(
            source_job_id=str(card["source_job_id"]),
            source_url=str(card["source_url"]),
            title=str(card["title"]),
            description="Lead cloud infrastructure engineering for a Tier-1 bank client in Hong Kong.",
            location="Central, Hong Kong",
            salary_range="HK$85,000 - HK$110,000 per month",
            employment_type="Permanent",
            classification_id="michael_page:technology",
            classification_label="Technology",
            job_ref="JN-122026-777",
            consultant_name="Alex Chan",
        )


class _BlockedConnector(BaseSourceConnector):
    source_site = "robert_walters"

    def categories(self) -> tuple[ConnectorCategory, ...]:
        return (ConnectorCategory(native_id="all", label="All Jobs"),)

    async def fetch_listing_page(
        self,
        client: httpx.AsyncClient,
        target: Mapping[str, Any],
        page: int,
        *,
        browser_runner: Any = None,
    ) -> ListingPageResult:
        del client, target, page, browser_runner
        raise SourceBlockedError(
            "Cloudflare Turnstile challenge encountered",
            source_site=self.source_site,
            classification="waf_challenge",
            blocked_url="https://www.robertwalters.com.hk/jobs.html",
            http_status=403,
        )


def test_generic_flow_listing_and_feed_hydrated_detail(stage9_session_factory):
    connector = _FakeFeedHydratedConnector()
    adapter = GenericSourceClassificationAdapter("hkstp", connector_factory=lambda: connector)
    catalog = adapter.discover()
    assert len(catalog.nodes) == 1
    targets = adapter.compile(catalog.nodes[0])
    assert targets[0].adapter == "hkstp.catalog"

    db = stage9_session_factory()
    crawl_job = CrawlJob(
        id=uuid4(),
        source_site="hkstp",
        request_payload={"crawl_phase": "listing"},
        status="running",
        trigger_type="manual",
    )
    db.add(crawl_job)
    db.commit()
    crawl_job_id = str(crawl_job.id)
    db.close()

    listing_result = asyncio.run(
        generic_source_crawl_flow.fn(
            source_site="hkstp",
            crawl_phase="listing",
            query_targets=[{"parameters": targets[0].payload, "classification_id": targets[0].classification_id}],
            max_pages=2,
            crawl_job_id=crawl_job_id,
            session_factory=stage9_session_factory,
            connector=connector,
            sync_meilisearch=False,
            enable_pacing=False,
        )
    )
    assert listing_result["status"] == "completed"
    assert listing_result["listings_staged"] == 1

    detail_result = asyncio.run(
        generic_source_crawl_flow.fn(
            source_site="hkstp",
            crawl_phase="detail",
            crawl_job_id=crawl_job_id,
            session_factory=stage9_session_factory,
            connector=connector,
            sync_meilisearch=False,
            enable_pacing=False,
        )
    )
    assert detail_result["status"] == "completed"
    assert detail_result["jobs_created"] == 1
    assert detail_result["detail_hydrated_count"] == 1
    assert detail_result["detail_fetched_count"] == 0
    assert connector.detail_fetch_calls == 0

    db = stage9_session_factory()
    try:
        job = db.query(Job).filter(Job.source_site == "hkstp").one()
        assert job.title == "AI Research Engineer"
        assert job.country_code == "HK"
        assert job.salary_min == 45000
        assert job.salary_max == 60000
        assert job.effective_salary_currency == "HKD"
        listing = db.query(CrawlJobListing).filter(CrawlJobListing.source_site == "hkstp").one()
        assert listing.detail_status == "completed"
    finally:
        db.close()


def test_generic_flow_agency_adr0012_attribution_and_manual_action_block(stage9_session_factory):
    connector = _FakeAgencyConnector()
    db = stage9_session_factory()
    crawl_job = CrawlJob(
        id=uuid4(),
        source_site="michael_page",
        request_payload={"crawl_phase": "listing"},
        status="running",
        trigger_type="manual",
    )
    db.add(crawl_job)
    db.commit()
    crawl_job_id = str(crawl_job.id)
    db.close()

    asyncio.run(
        generic_source_crawl_flow.fn(
            source_site="michael_page",
            crawl_phase="listing",
            max_pages=1,
            crawl_job_id=crawl_job_id,
            session_factory=stage9_session_factory,
            connector=connector,
            sync_meilisearch=False,
            enable_pacing=False,
        )
    )
    detail_result = asyncio.run(
        generic_source_crawl_flow.fn(
            source_site="michael_page",
            crawl_phase="detail",
            crawl_job_id=crawl_job_id,
            session_factory=stage9_session_factory,
            connector=connector,
            sync_meilisearch=False,
            enable_pacing=False,
        )
    )
    assert detail_result["jobs_created"] == 1

    db = stage9_session_factory()
    try:
        job = db.query(Job).filter(Job.source_site == "michael_page").one()
        assert job.company.name == "Michael Page"
        assert job.company.source_company_id == "agency"
        assert job.company.industry is None
        employer = db.get(CanonicalEmployer, job.company.canonical_employer_id)
        assert employer is not None
        assert employer.employer_kind == "agency"
        assert job.raw_data["job_ref"] == "JN-122026-777"
        assert job.raw_data["consultant_name"] == "Alex Chan"
        assert CanonicalEmployerService(db).detect_kind("Morgan Philips Hong Kong") == "agency"
    finally:
        db.close()

    # Verify canonical builder never leaks client industry for agency specs
    canonical = build_generic_canonical_job(
        "hays",
        {
            "source_job_id": "123",
            "title": "DevOps Engineer",
            "company_name": "Wrong Client Name",
            "source_industry_label": "Financial Services",
        },
    )
    company_data = build_generic_company_data(canonical)
    assert company_data["name"] == "Hays"
    assert company_data["source_company_id"] == "agency"
    assert company_data["industry"] is None

    # Verify WAF challenge translates to ManualActionRequiredError cleanly
    blocked_connector = _BlockedConnector()
    spec = get_source_spec("robert_walters")
    assert spec is not None and spec.is_browser_backed
    with pytest.raises(ManualActionRequiredError) as exc_info:
        asyncio.run(
            generic_source_crawl_flow.fn(
                source_site="hkstp",  # use HTTP transport to avoid spawning real Playwright in unit test
                crawl_phase="listing",
                max_pages=1,
                session_factory=stage9_session_factory,
                connector=blocked_connector,
                sync_meilisearch=False,
                enable_pacing=False,
            )
        )
    assert exc_info.value.classification == "waf_challenge"
    assert "robertwalters.com.hk" in (exc_info.value.blocked_url or "")


def test_review_fixes_capabilities_enrichment_multi_source_caps_and_backlog_snapshot(
    stage9_session_factory,
):
    from types import SimpleNamespace
    from app.crawl_control.contracts import (
        MultiSourceLaunchDispatchItemV1,
        MultiSourceLaunchDispatchRequestV1,
        MultiSourceLaunchPreviewRequestV1,
        MultiSourceLaunchSourceSpecV1,
    )
    from app.services.runtime_capabilities_service import _source_capabilities
    from app.sources.connectors.browser_runner import GenericBrowserSourceRunner

    # 1. /api/capabilities preserves all enriched SourceSpec fields (Critical #1)
    caps = _source_capabilities()
    assert len(caps) == 30
    mp = caps["michael_page"]
    assert mp["group"] == "agencies"
    assert mp["group_label"] == "Recruitment Agencies"
    assert mp["is_agency"] is True
    assert mp["canonical_agency_name"] == "Michael Page"
    assert mp["is_browser_backed"] is False
    assert mp["origin_label"] == "Michael Page HK"
    assert "allowed_proxy_modes" in mp and "polite_pacing" in mp and "balanced_pacing" in mp
    assert caps["hkstp"]["payload_hydrates_detail"] is True
    assert caps["cyberport"]["is_browser_backed"] is True

    # 2. MultiSourceLaunch accepts all 21 HTTP-only sources & 30 sources / 60 dispatch items (Critical #3)
    http_specs = [
        MultiSourceLaunchSourceSpecV1(source_site=s)
        for s in sorted(HTTP_ONLY_SOURCES)
    ]
    assert len(http_specs) == 21
    preview_req = MultiSourceLaunchPreviewRequestV1(phase="detail", sources=http_specs)
    assert len(preview_req.sources) == 21

    all_dispatch_items = [
        MultiSourceLaunchDispatchItemV1(
            source_site=spec.key,
            plan_id=uuid4(),
            confirmation_token="tok-123",
            expected_plan_fingerprint="a" * 64,
        )
        for spec in ALL_SOURCE_SPECS
    ] * 2
    dispatch_req = MultiSourceLaunchDispatchRequestV1(items=all_dispatch_items)
    assert len(dispatch_req.items) == 60

    # 3. DetailRuntimePlan strict Backlog Snapshot (empty targets never spills to live DB;
    #    claimed "running" targets + sibling listing_ids settle cleanly & record detail_error_message)
    db = stage9_session_factory()
    crawl_job = CrawlJob(
        id=uuid4(),
        source_site="hkstp",
        request_payload={"crawl_phase": "detail"},
        status="running",
        trigger_type="manual",
    )
    crawl_job_prior = CrawlJob(
        id=uuid4(),
        source_site="hkstp",
        request_payload={"crawl_phase": "listing"},
        status="completed",
        trigger_type="manual",
    )
    db.add_all([crawl_job, crawl_job_prior])
    # Seed 1 pending row outside snapshot + 2 claimed "running" sibling rows inside snapshot
    outside_row = CrawlJobListing(
        id=uuid4(),
        crawl_job_id=crawl_job.id,
        source_site="hkstp",
        source_job_id="OUTSIDE-1",
        source_url="https://www.hkstp.org/jobs/OUTSIDE-1",
        source_classification_id="hkstp:all",
        detail_status="pending",
        listing_payload={
            "source_job_id": "OUTSIDE-1",
            "source_url": "https://www.hkstp.org/jobs/OUTSIDE-1",
            "title": "Outside Snapshot Role",
            "company_name": "Outside Co",
            "description": "Should not be touched when frozen snapshot is empty or scoped.",
            "has_full_detail": True,
        },
    )
    sibling_a = CrawlJobListing(
        id=uuid4(),
        crawl_job_id=crawl_job.id,
        source_site="hkstp",
        source_job_id="SNAP-1",
        source_url="https://www.hkstp.org/jobs/SNAP-1",
        source_classification_id="hkstp:all",
        detail_status="running",
        listing_payload={
            "source_job_id": "SNAP-1",
            "source_url": "https://www.hkstp.org/jobs/SNAP-1",
            "title": "Frozen Snapshot Engineer",
            "company_name": None,  # exercises fallback company_name -> source_site
            "description": "Complete description hydrated from frozen Backlog Snapshot.",
            "has_full_detail": True,
        },
    )
    sibling_b = CrawlJobListing(
        id=uuid4(),
        crawl_job_id=crawl_job_prior.id,
        source_site="hkstp",
        source_job_id="SNAP-1",
        source_url="https://www.hkstp.org/jobs/SNAP-1",
        source_classification_id="hkstp:all",
        detail_status="running",
        listing_payload=dict(sibling_a.listing_payload),
    )
    db.add_all([outside_row, sibling_a, sibling_b])
    db.commit()
    outside_id, sib_a_id, sib_b_id, cj_id = outside_row.id, sibling_a.id, sibling_b.id, str(crawl_job.id)
    db.close()

    connector = _FakeFeedHydratedConnector()
    # 3a. Empty frozen snapshot must process 0 items (never spill to outside_row!)
    empty_plan = SimpleNamespace(targets=(), complete_run_cap=50)
    empty_res = asyncio.run(
        generic_source_crawl_flow.fn(
            source_site="hkstp",
            crawl_phase="detail",
            crawl_job_id=cj_id,
            detail_runtime_plan=empty_plan,
            session_factory=stage9_session_factory,
            connector=connector,
            sync_meilisearch=False,
            enable_pacing=False,
        )
    )
    assert empty_res["jobs_created"] == 0
    assert empty_res["cards_seen"] == 0

    # 3b. Frozen snapshot with claimed "running" sibling rows settles BOTH siblings & leaves outside_row untouched
    scoped_plan = SimpleNamespace(
        targets=(SimpleNamespace(listing_ids=(sib_a_id, sib_b_id)),),
        complete_run_cap=50,
    )
    scoped_res = asyncio.run(
        generic_source_crawl_flow.fn(
            source_site="hkstp",
            crawl_phase="detail",
            crawl_job_id=cj_id,
            detail_runtime_plan=scoped_plan,
            session_factory=stage9_session_factory,
            connector=connector,
            sync_meilisearch=False,
            enable_pacing=False,
        )
    )
    assert scoped_res["jobs_created"] == 1
    assert scoped_res["detail_hydrated_count"] == 1
    assert scoped_res["detail_run_completed"] == 1
    assert scoped_res["detail_snapshot_target_count"] == 1
    assert scoped_res["detail_snapshot_fetched_count"] == 1
    assert scoped_res["detail_snapshot_remaining_count"] == 0

    db = stage9_session_factory()
    try:
        refreshed_outside = db.get(CrawlJobListing, outside_id)
        refreshed_a = db.get(CrawlJobListing, sib_a_id)
        refreshed_b = db.get(CrawlJobListing, sib_b_id)
        assert refreshed_outside is not None and refreshed_outside.detail_status == "pending"
        assert refreshed_a is not None and refreshed_a.detail_status == "completed"
        assert refreshed_b is not None and refreshed_b.detail_status == "completed"
        assert refreshed_a.published_job_id is not None
        assert refreshed_b.published_job_id == refreshed_a.published_job_id
        assert refreshed_a.detail_completed_at is not None
    finally:
        db.close()

    # 3c. Re-running the same frozen snapshot skips already-completed targets (resume idempotency)
    rerun_res = asyncio.run(
        generic_source_crawl_flow.fn(
            source_site="hkstp",
            crawl_phase="detail",
            crawl_job_id=cj_id,
            detail_runtime_plan=scoped_plan,
            session_factory=stage9_session_factory,
            connector=connector,
            sync_meilisearch=False,
            enable_pacing=False,
        )
    )
    assert rerun_res["cards_seen"] == 0

    # 4. Multi-worker browser profile isolation (ADR-0015)
    runner_w1 = GenericBrowserSourceRunner(
        source_site="robert_walters",
        worker_index=1,
        browser_profile_path="/tmp/test-profiles/robert-walters-browser-profile",
    )
    runner_w2 = GenericBrowserSourceRunner(
        source_site="robert_walters",
        worker_index=2,
        browser_profile_path="/tmp/test-profiles/robert-walters-browser-profile",
    )
    assert runner_w1._resolve_profile_dir() != runner_w2._resolve_profile_dir()
    assert runner_w2._resolve_profile_dir().endswith("-w2")


def test_browser_runner_cdp_attach_resolves_configured_host_and_reuses_open_tab(
    monkeypatch,
):
    from types import SimpleNamespace
    from app.sources.connectors.browser_runner import GenericBrowserSourceRunner

    captured_urls: list[str] = []
    browser_closed = {"value": False}
    page_closed = {"value": False}
    new_page_calls = {"value": 0}

    class _FakePage:
        url = "https://www.robertwalters.com.hk/accounting-and-finance/jobs.html"

        async def wait_for_selector(self, selector: str, timeout: int = 0) -> None:
            del selector, timeout

        async def content(self) -> str:
            return "<html><body><h1>Jobs</h1><div>Finance Manager</div></body></html>"

        async def close(self) -> None:
            page_closed["value"] = True

    class _FakeContext:
        def __init__(self) -> None:
            self.pages = [_FakePage()]

        async def new_page(self):
            new_page_calls["value"] += 1
            return _FakePage()

        async def close(self) -> None:
            browser_closed["value"] = True

    class _FakeBrowser:
        def __init__(self) -> None:
            self.contexts = [_FakeContext()]

        async def close(self) -> None:
            browser_closed["value"] = True

    class _FakeChromium:
        async def connect_over_cdp(self, url: str):
            captured_urls.append(url)
            return _FakeBrowser()

    class _FakeRegistry:
        def get(self, profile_path: str):
            assert profile_path == "/tmp/test-profiles/robert-walters-browser-profile"
            return SimpleNamespace(debug_port=56663, status="live")

    monkeypatch.setattr(
        "app.sources.connectors.browser_runner.get_live_browser_registry",
        lambda: _FakeRegistry(),
    )
    monkeypatch.setattr(
        "app.sources.connectors.browser_runner.resolve_manual_action_cdp_connect_host",
        lambda host: "192.168.65.254",
    )

    runner = GenericBrowserSourceRunner(
        source_site="robert_walters",
        reuse_open_browser=True,
        browser_profile_path="/tmp/test-profiles/robert-walters-browser-profile",
    )
    runner._playwright = SimpleNamespace(chromium=_FakeChromium())

    async def _exercise() -> None:
        attached = await runner._try_attach_live_cdp(
            "/tmp/test-profiles/robert-walters-browser-profile"
        )
        assert attached is True
        assert captured_urls == ["http://192.168.65.254:56663"]
        res = await runner.fetch_page(
            "https://www.robertwalters.com.hk/accounting-and-finance/jobs.html/"
        )
        assert "Finance Manager" in res.html
        assert new_page_calls["value"] == 0
        await runner.close()
        assert browser_closed["value"] is False
        assert page_closed["value"] is False

    asyncio.run(_exercise())
