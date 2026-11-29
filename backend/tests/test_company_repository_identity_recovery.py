from __future__ import annotations

import os
import csv
from io import StringIO
import json
from contextlib import nullcontext
from concurrent.futures import ThreadPoolExecutor
from threading import Event
from time import monotonic, sleep
from unittest.mock import Mock

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, event, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import sessionmaker

from app.api import jobs as jobs_api
from app.database import Base, get_db
from app.models.company import Company
from app.models.event_outbox import EventOutbox
from app.models.job import Job
from app.repositories.company_repository import CompanyRepository
from app.repositories.job_repository import JobRepository
from tests.db_test_helpers import bootstrap_database


@pytest.fixture()
def company_identity_engine(request):
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("Company identity tests require a dedicated *_test database")
    engine = create_engine(database_url)
    full_schema = getattr(request, "param", None) == "full"
    if full_schema:
        bootstrap_database(db_engine=engine)
    else:
        Base.metadata.create_all(engine, tables=[Company.__table__])
    try:
        yield engine
    finally:
        Base.metadata.drop_all(engine, tables=None if full_schema else [Company.__table__])
        engine.dispose()


def _data(source="offertoday", native="requested", compat="requested", name="Shared name"):
    return {
        "source_site": source,
        "source_company_id": native,
        "company_id": compat,
        "name": name,
        "website": "https://requested.example.test",
    }


def _seed(engine, **overrides):
    with sessionmaker(engine, expire_on_commit=False)() as db:
        company = Company(**(_data() | overrides))
        db.add(company)
        db.commit()
        return company.id


@pytest.mark.parametrize("foreign_name", ["Shared name", "Different name"])
def test_source_lookup_miss_creates_distinct_company_despite_same_name(
    company_identity_engine, foreign_name,
):
    engine = company_identity_engine
    foreign_id = _seed(engine, source_site="jobsdb", source_company_id="foreign", company_id="foreign", name=foreign_name)
    with sessionmaker(engine)() as db:
        result, created = CompanyRepository().get_or_create_company(db, _data())
        assert result.id != foreign_id, "A display name must not substitute for Source identity"
        assert created is True
        assert (result.source_site, result.source_company_id) == ("offertoday", "requested")
        assert db.query(Company).count() == 2


def test_existing_exact_source_wins_over_foreign_name(company_identity_engine):
    engine = company_identity_engine
    _seed(engine, source_site="jobsdb", source_company_id="decoy", company_id="decoy")
    winner_id = _seed(engine, name="Current Source name")
    with sessionmaker(engine)() as db:
        result, created = CompanyRepository().get_or_create_company(db, _data())
        assert result.id == winner_id
        assert created is False
        assert result.name == "Current Source name"


@pytest.mark.parametrize("shared_compatibility_id", [False, True])
def test_real_creation_race_recovers_source_winner_not_same_name_decoy(
    company_identity_engine, shared_compatibility_id,
):
    engine = company_identity_engine
    decoy_id = _seed(engine, source_site="jobsdb", source_company_id="decoy", company_id="decoy")
    sessions = sessionmaker(engine)
    winners = []
    violations = []

    def capture_violation(context):
        original = context.original_exception
        violations.append((getattr(original, "pgcode", None), original.diag.constraint_name))

    event.listen(engine, "handle_error", capture_violation)
    with sessions() as db:
        def competing_insert(_db, _context, _instances):
            winners.append(_seed(
                engine, name="Committed winner", website="https://winner.example.test",
                company_id="requested" if shared_compatibility_id else "winner-compat",
            ))

        event.listen(db, "before_flush", competing_insert, once=True)
        result, _status = CompanyRepository().upsert_company(db, _data())
        assert violations and violations[0][0] == "23505", "Must reach a real PostgreSQL unique violation"
        if not shared_compatibility_id:
            assert violations[0][1] == "uq_companies_source_company_key"
        assert result.id == winners[0], "Recovery must select the committed Source winner"
        assert result.id != decoy_id
        assert result.name == "Committed winner"
        assert result.website == "https://winner.example.test"
        assert db.query(Company).count() == 2
    event.remove(engine, "handle_error", capture_violation)


def test_foreign_compatibility_collision_propagates_without_name_recovery(company_identity_engine):
    engine = company_identity_engine
    _seed(engine, source_site="jobsdb", source_company_id="foreign")
    with sessionmaker(engine)() as db:
        with pytest.raises(IntegrityError) as failure:
            CompanyRepository().create_company(db, _data())
        assert failure.value.orig.pgcode == "23505"
        assert db.query(Company).count() == 1
        assert CompanyRepository().get_company_by_source_key(
            db, source_site="offertoday", source_company_id="requested",
        ) is None


@pytest.mark.parametrize("method", ["create_company", "get_or_create_company"])
def test_supplied_source_key_never_uses_global_compatibility_match(company_identity_engine, method):
    engine = company_identity_engine
    _seed(engine, source_site="jobsdb", source_company_id="foreign", name="Foreign name")
    with sessionmaker(engine)() as db:
        with pytest.raises(IntegrityError) as failure:
            getattr(CompanyRepository(), method)(db, _data())
        assert failure.value.orig.pgcode == "23505"
        assert db.query(Company).count() == 1


@pytest.mark.parametrize("source", [" CTGoodJobs ", None])
def test_source_identity_normalization_applies_to_creation_and_lookup(company_identity_engine, source):
    payload = _data(source=source, native=" native-id ")
    if source is None:
        payload.pop("source_site")
    with sessionmaker(company_identity_engine)() as db:
        repository = CompanyRepository()
        result, created = repository.get_or_create_company(db, payload)
        assert created is True
        expected_site = "ctgoodjobs" if source else "jobsdb"
        assert (result.source_site, result.source_company_id) == (expected_site, "native-id")
        existing, created = repository.get_or_create_company(db, payload | {"name": "New name"})
        assert existing.id == result.id
        assert created is False
        assert existing.name == "Shared name"


def test_deleted_source_winner_is_not_recovered_by_foreign_name(company_identity_engine):
    engine = company_identity_engine
    _seed(engine, is_deleted=True, name="Deleted winner")
    _seed(engine, source_site="jobsdb", source_company_id="decoy", company_id="decoy")
    with sessionmaker(engine)() as db:
        with pytest.raises(IntegrityError):
            CompanyRepository().create_company(db, _data())
        assert db.query(Company).count() == 2


@pytest.mark.parametrize("by_name", [False, True])
def test_legacy_get_or_create_preserves_supported_lookup(company_identity_engine, by_name):
    winner = _seed(company_identity_engine)
    payload = {"company_id": "different" if by_name else "requested", "name": "Shared name"}
    with sessionmaker(company_identity_engine)() as db:
        result, created = CompanyRepository().get_or_create_company(db, payload)
        assert result.id == winner
        assert created is False
        assert db.query(Company).count() == 1


def test_legacy_creation_conflict_preserves_name_recovery(company_identity_engine):
    winner = _seed(company_identity_engine)
    with sessionmaker(company_identity_engine)() as db:
        result = CompanyRepository().create_company(db, {"company_id": "requested", "name": "Shared name"})
        assert result.id == winner


def test_outer_owned_failure_propagates_without_repository_rollback(company_identity_engine, monkeypatch):
    engine = company_identity_engine
    _seed(engine, source_site="jobsdb", source_company_id="foreign")
    with sessionmaker(engine)() as db:
        db.add(Company(**_data(native="outer", compat="outer", name="Outer write")))
        db.flush()
        rollback = Mock(wraps=db.rollback)
        monkeypatch.setattr(db, "rollback", rollback)
        with pytest.raises(IntegrityError):
            CompanyRepository().create_company(db, _data(), auto_commit=False)
        rollback.assert_not_called()
        assert db.is_active is False
        db.rollback()
    with sessionmaker(engine)() as observer:
        assert observer.query(Company).count() == 1
        assert observer.query(Company).filter_by(company_id="outer").first() is None


def test_outer_savepoint_can_settle_failure_and_commit_its_own_writes(company_identity_engine, monkeypatch):
    engine = company_identity_engine
    _seed(engine, source_site="jobsdb", source_company_id="foreign")
    with sessionmaker(engine)() as db:
        outer = Company(**_data(native="outer", compat="outer", name="Outer write"))
        db.add(outer)
        db.flush()
        rollback = Mock(wraps=db.rollback)
        monkeypatch.setattr(db, "rollback", rollback)
        with pytest.raises(IntegrityError):
            with db.begin_nested():
                CompanyRepository().create_company(db, _data(), auto_commit=False)
        rollback.assert_not_called()
        assert db.is_active is True
        assert db.get(Company, outer.id).name == "Outer write"
        db.commit()
    with sessionmaker(engine)() as observer:
        assert observer.query(Company).count() == 2


def test_outer_owned_success_waits_for_outer_commit(company_identity_engine):
    engine = company_identity_engine
    with sessionmaker(engine)() as db:
        result, created = CompanyRepository().get_or_create_company(db, _data(), auto_commit=False)
        assert created is True
        with sessionmaker(engine)() as observer:
            assert observer.get(Company, result.id) is None
        db.commit()
        with sessionmaker(engine)() as observer:
            assert observer.get(Company, result.id).name == "Shared name"


def _snapshot(engine):
    with engine.connect() as connection:
        return {
            table.name: sorted(
                json.dumps(dict(row._mapping), default=str, sort_keys=True)
                for row in connection.execute(select(table))
            )
            for table in Base.metadata.sorted_tables
        }


@pytest.mark.parametrize("company_identity_engine", ["full"], indirect=True)
@pytest.mark.parametrize("source", ["jobsdb", "ctgoodjobs", "offertoday"])
def test_recovered_company_association_survives_public_job_detail_search_and_csv(company_identity_engine, source):
    engine = company_identity_engine
    other_source = "ctgoodjobs" if source == "jobsdb" else "jobsdb"
    decoy_id = _seed(engine, source_site=other_source, source_company_id="decoy", company_id="decoy")
    original_url = {
        "jobsdb": "https://hk.jobsdb.com/job/associated-job",
        "ctgoodjobs": "https://jobs.ctgoodjobs.hk/job/associated-job",
        "offertoday": "https://www.offertoday.com/hk/job/associated-job",
    }[source]
    with sessionmaker(engine)() as db:
        def competing_insert(_db, _context, _instances):
            _seed(engine, source_site=source, name="Correct Source Company", company_id="winner-compat",
                  website="https://winner.example.test", ai_description="Winner Company facts")

        event.listen(db, "before_flush", competing_insert, once=True)
        company, _status = CompanyRepository().upsert_company(db, _data(source=source))
        assert company.id != decoy_id
        company_id = company.id
        job, status = JobRepository().upsert_source_job(db, {
            "job_id": "associated-job", "source_site": source, "source_job_id": "associated-job",
            "company_id": company.id, "title": "Company association verification",
            "description": "Build Python platforms", "raw_data": {"canonical_job_url": original_url},
        }, auto_commit=False)
        assert status == "created"
        db.commit()
        job_id = job.id
        assert db.query(EventOutbox).filter_by(event_type="job.description_changed").count() == 1

    def owned_session():
        with sessionmaker(engine)() as db:
            yield db

    app = FastAPI()
    app.include_router(jobs_api.router, prefix="/api")
    app.dependency_overrides[get_db] = owned_session
    before = _snapshot(engine)
    payload = {
        "scope": {"layers": [{"client_id": "company-identity", "structured_filters": {"source_site": source}}]},
        "retrieval_mode": "lexical", "page": 1, "page_size": 20, "include_facets": False,
    }
    with TestClient(app) as client:
        detail = client.get(f"/api/jobs/{job_id}")
        assert detail.status_code == 200, detail.text
        assert detail.json()["company_id"] == str(company_id)
        assert detail.json()["company_name"] == "Correct Source Company"
        assert detail.json()["company_website"] == "https://winner.example.test"
        assert detail.json()["company_ai_description"] == "Winner Company facts"
        search = client.post("/api/jobs/search", json=payload)
        assert search.status_code == 200, search.text
        assert search.json()["total"] == 1
        assert search.json()["jobs"][0]["company_name"] == "Correct Source Company"
        exported = client.post("/api/jobs/search/export", json=payload)
        assert exported.status_code == 200, exported.text
        rows = list(csv.DictReader(StringIO(exported.text)))
        assert len(rows) == 1
        assert rows[0]["company_name"] == "Correct Source Company"
        assert rows[0]["company_ai_description"] == "Winner Company facts"
        assert rows[0]["original_job_url"] == original_url
    assert _snapshot(engine) == before, "Public reads must leave every table unchanged"
    with sessionmaker(engine)() as db:
        assert db.get(Job, job_id).company_id == company_id


@pytest.mark.parametrize("cached", [False, True])
@pytest.mark.parametrize("auto_commit", [False, True])
def test_source_update_compares_current_facts_even_when_session_cached_old_row(
    company_identity_engine, cached, auto_commit,
):
    engine = company_identity_engine
    identity = _seed(engine)
    with sessionmaker(engine)() as db:
        retained = db.get(Company, identity) if cached else None
        with sessionmaker(engine)() as writer:
            row = writer.get(Company, identity)
            row.name = "Other committed name"
            row.website = "https://current.example.test"
            row.ai_description = "Current generated Company facts"
            writer.commit()
        payload = _data()
        payload.pop("website")
        result, action = CompanyRepository().upsert_company(db, payload, auto_commit=auto_commit)
        assert action == "updated", "A cached comparison must not skip a required Source update"
        if retained is not None:
            assert result is retained
        assert result.website == "https://current.example.test"
        assert result.ai_description == "Current generated Company facts"
        if not auto_commit:
            db.commit()
    with sessionmaker(engine)() as observer:
        assert observer.get(Company, identity).name == "Shared name"


def test_owned_update_constraint_failure_rolls_back_failed_transaction(company_identity_engine):
    engine = company_identity_engine
    identity = _seed(engine)
    _seed(engine, source_company_id="foreign", company_id="foreign")
    with sessionmaker(engine)() as db:
        with pytest.raises(IntegrityError) as failure:
            CompanyRepository().upsert_company(db, _data(compat="foreign", name="Tentative change"))
        assert failure.value.orig.pgcode == "23505"
        assert db.is_active is True, "The owned failure must not leave a failed transaction"
        assert db.get(Company, identity).name == "Shared name"
        assert db.get(Company, identity).company_id == "requested"


@pytest.mark.parametrize(("changed", "settle"), [(False, "rollback"), (False, "commit"), (True, "rollback"), (True, "commit")])
def test_caller_owned_source_update_holds_company_lock_until_outer_settlement(
    company_identity_engine, changed, settle,
):
    engine = company_identity_engine
    identity = _seed(engine)
    ready = Event()
    contender_pids = []

    def competing_write():
        with sessionmaker(engine)() as writer:
            writer.execute(text("SET LOCAL statement_timeout = '5s'"))
            contender_pids.append(writer.execute(text("SELECT pg_backend_pid()")).scalar_one())
            ready.set()
            writer.execute(text("UPDATE companies SET name='Concurrent name' WHERE id=:identity"), {"identity": identity})
            writer.commit()

    with sessionmaker(engine)() as db, ThreadPoolExecutor(max_workers=1) as executor:
        payload = _data(name="Changed Source name") if changed else _data()
        if changed:
            payload["website"] = "https://new-source.example.test"
        result, action = CompanyRepository().upsert_company(db, payload, auto_commit=False)
        assert result.id == identity and action == ("updated" if changed else "skipped")
        owner_pid = db.execute(text("SELECT pg_backend_pid()")).scalar_one()
        future = executor.submit(competing_write)
        try:
            assert ready.wait(3)
            blocking_observed = False
            deadline = monotonic() + 3
            with engine.connect() as probe:
                while monotonic() < deadline:
                    blockers = probe.execute(text("SELECT pg_blocking_pids(:pid)"), {"pid": contender_pids[0]}).scalar_one()
                    if owner_pid in blockers:
                        blocking_observed = True
                        break
                    if future.done():
                        break
                    sleep(0.01)
            assert blocking_observed, "A caller-owned Source row must remain locked"
            assert not future.done()
        finally:
            if settle == "commit":
                db.commit()
            else:
                db.rollback()
            future.result(timeout=6)
    with sessionmaker(engine)() as observer:
        row = observer.get(Company, identity)
        assert row.name == "Concurrent name"
        assert row.website == ("https://new-source.example.test" if changed and settle == "commit" else "https://requested.example.test")


def test_owned_skip_releases_company_lock_before_return(company_identity_engine):
    engine = company_identity_engine
    identity = _seed(engine)
    with sessionmaker(engine)() as db:
        _result, action = CompanyRepository().upsert_company(db, _data())
        assert action == "skipped"
        with sessionmaker(engine)() as observer:
            row = observer.query(Company).filter_by(id=identity).with_for_update(nowait=True).one()
            assert row.name == "Shared name"


def test_cached_name_only_update_reloads_source_company(company_identity_engine):
    engine = company_identity_engine
    identity = _seed(engine)
    with sessionmaker(engine)() as db:
        retained = db.get(Company, identity)
        assert retained.name == "Shared name"
        with engine.begin() as writer:
            writer.execute(text("UPDATE companies SET name='Other name' WHERE id=:id"), {"id": identity})
        result, action = CompanyRepository().upsert_company(db, {
            "source_site": "offertoday", "source_company_id": "requested", "name": "Shared name",
        }, auto_commit=False)
        assert result is retained
        assert action == "updated"
        db.commit()
    with sessionmaker(engine)() as observer:
        assert observer.get(Company, identity).name == "Shared name"


@pytest.mark.parametrize("nested", [False, True])
def test_caller_owned_update_constraint_error_leaves_settlement_to_outer_owner(
    company_identity_engine, monkeypatch, nested,
):
    engine = company_identity_engine
    identity = _seed(engine)
    _seed(engine, source_company_id="foreign", company_id="foreign")
    with sessionmaker(engine)() as db:
        marker = Company(**_data(native="outer", compat="outer", name="Outer write"))
        db.add(marker)
        db.flush()
        rollback = Mock(wraps=db.rollback)
        monkeypatch.setattr(db, "rollback", rollback)
        with pytest.raises(IntegrityError) as failure:
            with db.begin_nested() if nested else nullcontext():
                CompanyRepository().upsert_company(db, _data(compat="foreign", name="Tentative"), auto_commit=False)
        assert failure.value.orig.pgcode == "23505"
        rollback.assert_not_called()
        assert db.is_active is nested
        if nested:
            assert db.get(Company, marker.id).name == "Outer write"
            db.commit()
        else:
            db.rollback()
    with sessionmaker(engine)() as observer:
        assert observer.query(Company).count() == (3 if nested else 2)
        assert observer.get(Company, identity).name == "Shared name"
        assert observer.get(Company, identity).company_id == "requested"


def test_ordinary_source_lookup_remains_unlocked(company_identity_engine):
    engine = company_identity_engine
    identity = _seed(engine)

    def read_source_company():
        with sessionmaker(engine)() as reader:
            reader.execute(text("SET LOCAL statement_timeout = '3s'"))
            row = CompanyRepository().get_company_by_source_key(reader, source_site="offertoday", source_company_id="requested")
            return row.id

    with sessionmaker(engine)() as holder, ThreadPoolExecutor(max_workers=1) as executor:
        holder.query(Company).filter_by(id=identity).with_for_update().one()
        future = executor.submit(read_source_company)
        try:
            assert future.result(timeout=2) == identity
        finally:
            holder.rollback()


@pytest.mark.parametrize("company_identity_engine", ["full"], indirect=True)
@pytest.mark.parametrize("source", ["jobsdb", "ctgoodjobs", "offertoday"])
def test_current_source_company_update_flows_through_job_and_public_reads(company_identity_engine, source):
    engine = company_identity_engine
    identity = _seed(engine, source_site=source)
    source_url = {
        "jobsdb": "https://hk.jobsdb.com/job/current-company",
        "ctgoodjobs": "https://jobs.ctgoodjobs.hk/job/current-company",
        "offertoday": "https://www.offertoday.com/hk/job/current-company",
    }[source]
    with sessionmaker(engine)() as db:
        retained = db.get(Company, identity)
        with sessionmaker(engine)() as writer:
            other = writer.get(Company, identity)
            other.name = "Concurrent Source name"
            other.website = "https://current.example.test"
            other.ai_description = "Current generated Company facts"
            writer.commit()
        company, action = CompanyRepository().upsert_company(db, {
            "source_site": source, "source_company_id": "requested", "name": "Shared name",
        }, auto_commit=False)
        assert company is retained and action == "updated"
        assert company.website == "https://current.example.test"
        assert company.ai_description == "Current generated Company facts"
        job, status = JobRepository().upsert_source_job(db, {
            "job_id": "current-company-job", "source_site": source, "source_job_id": "current-company-job",
            "company_id": identity, "title": "Current Company Job", "description": "Build Python platforms",
            "raw_data": {"canonical_job_url": source_url},
        }, auto_commit=False)
        assert status == "created"
        db.commit()
        job_id = job.id
        assert db.query(EventOutbox).filter_by(event_type="job.description_changed").count() == 1

    def owned_session():
        with sessionmaker(engine)() as db:
            yield db

    app = FastAPI()
    app.include_router(jobs_api.router, prefix="/api")
    app.dependency_overrides[get_db] = owned_session
    before = _snapshot(engine)
    payload = {"scope": {"layers": [{"client_id": "current-company", "structured_filters": {"source_site": source}}]},
               "retrieval_mode": "lexical", "page": 1, "page_size": 20, "include_facets": False}
    with TestClient(app) as client:
        detail = client.get(f"/api/jobs/{job_id}")
        assert detail.status_code == 200, detail.text
        assert detail.json()["company_id"] == str(identity)
        assert detail.json()["company_name"] == "Shared name"
        assert detail.json()["company_website"] == "https://current.example.test"
        assert detail.json()["company_ai_description"] == "Current generated Company facts"
        search = client.post("/api/jobs/search", json=payload)
        assert search.status_code == 200, search.text
        assert search.json()["total"] == 1
        assert search.json()["jobs"][0]["company_name"] == "Shared name"
        exported = client.post("/api/jobs/search/export", json=payload)
        assert exported.status_code == 200, exported.text
        rows = list(csv.DictReader(StringIO(exported.text)))
        assert len(rows) == 1
        assert rows[0]["company_name"] == "Shared name"
        assert rows[0]["company_ai_description"] == "Current generated Company facts"
        assert rows[0]["original_job_url"] == source_url
    assert _snapshot(engine) == before
