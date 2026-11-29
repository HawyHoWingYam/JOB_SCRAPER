"""Actual standalone completion/PG persistence with scripted source responses."""

from datetime import UTC, datetime
import os
from types import SimpleNamespace
from uuid import UUID

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.api.crawl_jobs import router
from app.crawl_control.contracts import AuthoredCrawlScopeV1, ListingSettingsV1, QueryTargetSnapshotV1, ResolvedRunScopeV1, SelectedClassificationSnapshotV1
from app.crawl_control.dispatch_plan_contracts import DispatchPlanContentV1
from app.crawl_control.dispatch_plan_service import DispatchPlanService
from app.database import Base, get_db
from app.models.company import Company
from app.models.crawl_job import CrawlJob, CrawlJobEvent
from app.models.crawl_job_listing import CrawlJobListing
from app.models.job import Job
from app.models.schedule import ScrapeSchedule
from app.repositories.crawl_job_repository import CrawlJobRepository
from app.services.crawl_cancellation_token import CrawlCancellationToken
from app.services.crawl_job_runtime import CrawlJobRuntime
from app.source_classifications.domain import SourceQueryTarget, payload_fingerprint
from app.sources.offertoday.listing_contract import OfferTodayListingTransportResult
from scripts import offertoday_standalone_crawl as crawl
from tests.db_test_helpers import bootstrap_database
from test_crawl_read_responsiveness import crawl_read_state
from test_dispatch_plan_service import _ready


NOTICE = "No new detail targets were discovered for this listing run."
SCENARIOS = ("empty", "published", "partial", "new", "repair", "failed", "source_failed")
FAILURE_API_CODES = {"failed": 0, "source_failed": 4321}


def task_id(scenario):
    return UUID(int=101 + SCENARIOS.index(scenario))


def prepare_listing(db, *, job_id, page_depth=4, scheduled=False):
    target = SourceQueryTarget(
        adapter="offertoday.category", classification_id="offertoday:118000",
        payload={
            "category_code": 118000, "search_family": "native_classification",
            "endpoint": "search", "keyword": "", "rcd_type": None,
            "target_kind": "native_top_level", "top_level_classification_id": "offertoday:118000",
            "normalized_keyword": None, "taxonomy_snapshot_fingerprint": "c" * 64,
            "keyword_catalog_fingerprint": "d" * 64,
            "keyword_catalog_updated_at": "2026-10-09T08:00:00+00:00",
        },
    )
    authored = AuthoredCrawlScopeV1(source_site="offertoday", mode="selected", classification_ids=("offertoday:118000",))
    selected = SelectedClassificationSnapshotV1(
        node_key="offertoday:118000", classification_id="offertoday:118000",
        native_label="Information Technology", native_path=("Information Technology",),
        query_semantics_hash=target.fingerprint,
    )
    resolved = ResolvedRunScopeV1(
        source_site="offertoday", authored_scope=authored, selected_classifications=(selected,),
        classification_expansion_hash=payload_fingerprint([{
            "node_key": selected.node_key, "classification_id": selected.classification_id,
            "query_semantics_hash": selected.query_semantics_hash,
        }]),
        query_targets=(QueryTargetSnapshotV1.from_source_target(target),), query_target_count=1,
    )
    automation_id = None
    if scheduled:
        automation = ScrapeSchedule(
            name="Owned repair listing", cron_expression="0 4 * * *", timezone="UTC",
            source_site="offertoday", crawl_phase="listing", crawl_mode="headless",
            scope_contract=authored.model_dump(mode="json"), lifecycle_state="paused",
            listing_page_depth=page_depth, listing_run_page_cap=page_depth,
        )
        db.add(automation)
        db.commit()
        automation_id = automation.id
    now = datetime.now(UTC)
    service = DispatchPlanService(db, clock=lambda: now)
    preparation = service.prepare(
        DispatchPlanContentV1(
            source_site="offertoday", crawl_phase="listing",
            trigger_kind="scheduled_automation" if scheduled else "one_off",
            automation_id=automation_id, authored_scope=authored, resolved_scope=resolved,
            listing_settings=ListingSettingsV1(crawl_mode="headless", page_depth=page_depth, run_page_cap=page_depth),
        ),
        readiness=_ready(now), prepared_by="owned-listing-completion",
    )
    job = CrawlJobRepository().create_crawl_job(
        db, crawl_job_id=job_id, source_site="offertoday",
        trigger_type="scheduled" if scheduled else "manual", schedule_id=automation_id,
        status="queued", request_payload={"crawl_phase": "listing", "crawl_mode": "headless"},
        dispatch_plan_id=preparation.plan.plan_id,
        dispatch_plan_fingerprint=preparation.plan.plan_fingerprint,
    )
    service.consume(
        preparation.plan.plan_id, crawl_job_id=job.id,
        confirmation_token=preparation.confirmation_token,
        expected_plan_fingerprint=preparation.plan.plan_fingerprint,
    )
    return job


async def execute_listing(factory, scenario):
    """Replace external browser transport only; run actual main/runner/runtime."""
    calls = []

    class Browser:
        def __init__(self, **_kwargs):
            self._page = SimpleNamespace(url="https://www.offertoday.com/hk/search")
            self.browser_context_hash = "e" * 64

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def require_healthy_session(self):
            return None

        async def fetch_listing_page(self, payload, *, listing_url):
            calls.append(dict(payload))
            index = len(calls)
            rows = []
            if scenario != "empty" and (index == 1 or scenario == "partial"):
                source_id = "owned-published" if scenario in {"published", "partial"} else f"owned-{scenario}"
                rows = [{"cardType": 0, "jobId": source_id, "encryptJobId": f"enc-{source_id}", "jobName": "Owned listing", "jobFunctions": []}]
            body = {"code": 0, "data": {
                "resultList": rows, "suppleRcdList": [], "hasMore": True,
                "total": len(rows), "pageSize": 10, "sessionId": "owned-completion-session",
                "supplePage": index - 1, "suppleAmount": 0, "suppleType": 0,
            }}
            if scenario in FAILURE_API_CODES:
                body = {"code": FAILURE_API_CODES[scenario], "data": {"malformed": True}}
            return OfferTodayListingTransportResult(
                payload=body, response_url=listing_url, http_status=200,
                browser_context_hash=self.browser_context_hash,
            )

    def token(**kwargs):
        result = CrawlCancellationToken(session_factory=factory, **kwargs)

        async def immediate_wait(_seconds):
            result.raise_if_cancelled()

        result.sleep = immediate_wait
        return result

    parser = crawl._build_argument_parser()
    args = parser.parse_args(["--crawl-job-id", str(task_id(scenario)), "--crawl-phase", "listing"])
    with pytest.MonkeyPatch.context() as patch:
        patch.setattr("app.database.SessionLocal", factory)
        patch.setattr(crawl, "_build_argument_parser", lambda: SimpleNamespace(parse_args=lambda: args))
        patch.setattr(crawl, "CrawlJobRuntime", lambda: CrawlJobRuntime(db_session_factory=factory))
        patch.setattr(crawl, "CrawlCancellationToken", token)
        patch.setattr(crawl, "OfferTodayBrowserRuntime", Browser)
        await crawl.main()
    return calls


async def seed_listing_completion(factory):
    with factory() as db:
        company = Company(company_id="owned-completion-company", name="Owned completion", source_site="offertoday", source_company_id="owned-completion-company")
        db.add(company)
        db.flush()
        db.add(Job(job_id="owned-published", source_site="offertoday", source_job_id="owned-published", company_id=company.id, title="Already published", raw_data={"jobId": "owned-published", "encryptJobId": "enc-owned-published"}))
        history = prepare_listing(db, job_id=UUID(int=1001))
        history.status = "completed"
        db.add(CrawlJobListing(crawl_job_id=history.id, source_site="offertoday", source_job_id="owned-repair", source_url="https://example.test/repair", listing_payload={"jobId": "owned-repair", "encryptJobId": "enc-owned-repair"}, detail_status="failed"))
        db.commit()
        for scenario in SCENARIOS:
            prepare_listing(db, job_id=task_id(scenario), page_depth=1 if scenario == "partial" else 4, scheduled=scenario == "repair")
    for scenario in SCENARIOS:
        calls = await execute_listing(factory, scenario)
        assert len(calls) == {"empty": 2, "published": 3, "partial": 1, "new": 3, "repair": 3, "failed": 3, "source_failed": 3}[scenario]


@pytest.fixture(scope="module")
def database():
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is required")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("Listing completion requires a dedicated *_test database")
    engine = create_engine(database_url)
    bootstrap_database(db_engine=engine)
    factory = sessionmaker(bind=engine, expire_on_commit=False)
    import asyncio
    try:
        asyncio.run(seed_listing_completion(factory))
        yield factory
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


@pytest.mark.parametrize("scenario", SCENARIOS)
def test_actual_listing_completion_preserves_outcome_and_audit(database, scenario):
    app = FastAPI()
    app.include_router(router, prefix="/api")

    def session():
        with database() as db:
            yield db

    app.dependency_overrides[get_db] = session
    with database() as db:
        before = crawl_read_state(db)
        job = db.get(CrawlJob, task_id(scenario))
        assert job.dispatch_plan.state == "consumed"
        if scenario not in FAILURE_API_CODES:
            assert job.status == "completed"
            assert job.error_message is None
            assert job.metrics["new_detail_targets"] == (1 if scenario == "new" else 0)
            assert job.metrics["repair_detail_targets"] == (1 if scenario == "repair" else 0)
            assert job.metrics["listing_partial"] == (scenario == "partial")
            assert job.metrics["jobs_skipped_existing"] == (1 if scenario in {"published", "partial"} else 0)
            listings = db.query(CrawlJobListing).filter_by(crawl_job_id=job.id).all()
            assert len(listings) == (1 if scenario in {"new", "repair"} else 0)
            if listings:
                assert listings[0].detail_status == "pending"
                assert listings[0].listing_payload["detail_target_kind"] == scenario
        else:
            assert job.status == "failed"
            assert job.error_message == "OfferToday listing phase incomplete: unresolved_gap"
            assert db.query(CrawlJobListing).filter_by(crawl_job_id=job.id).count() == 0
        assert db.query(Job).count() == 1
        assert db.query(Job).one().title == "Already published"
        expected_events = [(e.event_type, dict(e.payload)) for e in db.query(CrawlJobEvent).filter_by(crawl_job_id=job.id).order_by(CrawlJobEvent.sequence_no).all()]
    with TestClient(app) as client:
        row = client.get("/api/crawl-jobs/tasks?source_site=offertoday&page_size=100").json()
        row = next(item for item in row["items"] if item["crawl_job_id"] == str(task_id(scenario)))
        detail = client.get(f"/api/crawl-jobs/tasks/{task_id(scenario)}").json()
        audit = client.get(f"/api/crawl-jobs/{task_id(scenario)}/events").json()["events"]
        assert [(e["event_type"], e["payload"]) for e in audit] == expected_events
        if scenario not in FAILURE_API_CODES:
            assert detail["issue"] is None and row["issue_class"] is None and row["error"] is None
            terminal = audit[-1]
            assert terminal["event_type"] == "crawl.completed"
            assert terminal["payload"].get("message") == (None if scenario == "new" else NOTICE)
            if scenario == "partial":
                assert detail["listing_recovery"]["listing_partial"] is True
            else:
                assert detail["listing_recovery"] is None
        else:
            assert detail["issue"]["summary"] == row["latest_issue_text"]
            api_code = FAILURE_API_CODES[scenario]
            assert detail["issue"]["code"] == (str(api_code) if api_code else None)
            terminal = audit[-1]
            assert terminal["event_type"] == "crawl.failed"
            assert terminal["payload"]["api_code"] == api_code
            assert terminal["payload"].get("code") == (api_code or None)
            assert terminal["payload"]["error"] == job.error_message
            attempts = [e for e in audit if e["event_type"] == "crawl.listing_page_attempt"]
            assert len(attempts) == 3
            assert all(e["payload"]["api_code"] == api_code for e in attempts)
            assert all(e["event_type"] != "crawl.completed" for e in audit)
            assert all(e["payload"].get("message") != NOTICE for e in audit)
    with database() as db:
        assert crawl_read_state(db) == before
