"""Source currency evidence, real persistence and public HKD windows."""

import asyncio
import csv
from io import StringIO
import os

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine
from sqlalchemy.engine import make_url
from sqlalchemy.orm import sessionmaker

from app.api import jobs as jobs_api
from app.database import Base, get_db
from app.messaging.event_envelope import build_event_envelope
from app.messaging.topics import STREAM_JOB_INGEST
from app.models import Job
from app.repositories.job_repository import JobRepository
from app.services.jobsdb_detail_repair_service import JobsDBDetailRepairService
from app.sources.contracts import CanonicalScrapedJob, build_offertoday_job_data
from app.utils.data_mapper import (
    map_ctgoodjobs_scraped_job_to_db, map_scraped_job_to_db, parse_salary_range,
)
from app.workers.run_ingest_worker import IngestWorkerService
from tests.db_test_helpers import bootstrap_database
from tests import test_ingest_worker_io as owned

broker = owned.broker
LABELS = [
    (None, (None, None, None)), ("", (None, None, None)),
    ("Negotiable", (None, None, None)), ("Competitive", (None, None, None)),
    ("HK$30,000 - HK$40,000 per month", (30000, 40000, "HKD")),
    ("hk$30K - hk$40K", (30000, 40000, "HKD")),
    ("HKD $0", (0, 0, "HKD")),
    ("US$30,000 - US$40,000 per month", (30000, 40000, "USD")),
    ("USD $30K - $40K per year", (30000, 40000, "USD")),
    ("AUD$30,000 - AUD$40,000", (30000, 40000, "AUD")),
    ("CAD $30,000 - $40,000", (30000, 40000, "CAD")),
    ("SGD $30,000 - $40,000", (30000, 40000, "SGD")),
    ("$30,000 - $40,000", (30000, 40000, None)),
    ("C$30,000 - C$40,000", (30000, 40000, None)),
    ("HK$30,000 - US$40,000", (None, None, None)),
    ("HKD USD $30,000 - $40,000", (None, None, None)),
    ("HK$30,000 - C$40,000", (None, None, None)),
    ("HK$30,000 - NZD $40,000", (None, None, None)),
]


@pytest.mark.parametrize("label,expected", LABELS)
def test_salary_parser_preserves_currency_evidence(label, expected):
    assert parse_salary_range(label) == expected


@pytest.fixture
def database():
    database_url = os.getenv("JOB_INTELLIGENCE_TEST_DATABASE_URL")
    if not database_url:
        pytest.skip("JOB_INTELLIGENCE_TEST_DATABASE_URL is not configured")
    if not (make_url(database_url).database or "").endswith("_test"):
        pytest.fail("Source salary tests require a dedicated *_test database")
    engine = create_engine(database_url)
    bootstrap_database(db_engine=engine)
    try:
        yield engine, sessionmaker(bind=engine)
    finally:
        Base.metadata.drop_all(engine)
        engine.dispose()


def ingest(database, broker, *, label, source="jobsdb"):
    bus = broker[1]
    worker = IngestWorkerService(bus=bus, session_factory=database[1], group_name="owners")
    payload = {"job": {**owned.canonical(source), "salary_range": label}}
    bus.publish(STREAM_JOB_INGEST, build_event_envelope(
        event_type="crawl.item_emitted", aggregate_type="job", aggregate_id="salary", payload=payload,
    ))
    assert asyncio.run(worker.run_once()) == 1
    with database[1]() as db:
        return db.query(Job).one().id


def client_for(factory):
    app = FastAPI()
    app.include_router(jobs_api.router, prefix="/api")

    def dependency():
        with factory() as db:
            yield db

    app.dependency_overrides[get_db] = dependency
    return TestClient(app, raise_server_exceptions=False)


def scope(filters=None):
    return {"scope": {"layers": [{"client_id": "salary", "structured_filters": filters or {}}]},
            "include_facets": False, "page_size": 100}


@pytest.mark.parametrize("source", ["jobsdb", "ctgoodjobs", "offertoday"])
@pytest.mark.parametrize("label,expected", [LABELS[0], LABELS[4], LABELS[7], LABELS[12], LABELS[14]])
def test_source_ingest_public_reads_csv_and_hkd_windows_agree(database, broker, source, label, expected):
    job_id = ingest(database, broker, label=label, source=source)
    with database[1]() as db:
        job = db.get(Job, job_id)
        assert (job.salary_min, job.salary_max, job.salary_currency) == expected
        assert job.salary_range == label
    with client_for(database[1]) as client:
        detail = client.get(f"/api/jobs/{job_id}")
        assert detail.status_code == 200, detail.text
        assert tuple(detail.json()[key] for key in ("salary_min", "salary_max", "salary_currency")) == expected
        search = client.post("/api/jobs/search", json=scope())
        assert search.status_code == 200, search.text
        assert search.json()["jobs"][0]["salary_currency"] == expected[2]
        export = client.post("/api/jobs/search/export", json=scope())
        assert export.status_code == 200, export.text
        row = list(csv.DictReader(StringIO(export.text)))[0]
        assert row["salary_currency"] == (expected[2] or "")
        assert row["salary_range"] == (label or "")
        filters = {"salary_min": 30000, "salary_max": 40000}
        matched = int(expected[2] == "HKD")
        for result in (client.post("/api/jobs/search", json=scope(filters)),
                       client.get("/api/jobs/search", params=filters)):
            assert result.status_code == 200, result.text
            assert result.json()["total"] == matched
        facets = client.post("/api/jobs/search/facets", json=scope(filters))
        assert facets.status_code == 200, facets.text
        assert next(item["count"] for item in facets.json()["sources"] if item["id"] == source) == matched
        export = client.post("/api/jobs/search/export", json=scope(filters))
        assert export.status_code == 200, export.text
        assert len(list(csv.DictReader(StringIO(export.text)))) == matched


@pytest.mark.parametrize("label,expected", [LABELS[0], LABELS[7], LABELS[12], LABELS[14]])
def test_jobsdb_repair_currency_and_rollback_retain_current_facts(database, broker, label, expected):
    job_id = ingest(database, broker, label=LABELS[4][0])
    with database[1]() as db:
        job = db.get(Job, job_id)
        data = {"salary": label, "source_attribute_evidence": owned.canonical()["source_attribute_evidence"]}
        JobsDBDetailRepairService(db).apply_parsed_detail(job, data)
        db.flush()
        assert (job.salary_min, job.salary_max, job.salary_currency) == expected
        db.rollback()
        assert db.get(Job, job_id).salary_currency == "HKD"
        JobsDBDetailRepairService(db).apply_parsed_detail(db.get(Job, job_id), data)
        db.commit()
    with database[1]() as db:
        job = db.get(Job, job_id)
        assert (job.salary_min, job.salary_max, job.salary_currency) == expected


@pytest.mark.parametrize("label,expected", [LABELS[0], LABELS[7], LABELS[12]])
def test_all_compatibility_mappers_and_direct_offertoday_keep_evidence(label, expected):
    jobsdb = map_scraped_job_to_db({"salary": label}, "owned")
    ct = map_ctgoodjobs_scraped_job_to_db({"salary": label}, "owned")
    canonical = CanonicalScrapedJob(
        source_site="offertoday", source_job_id="salary", source_url="https://example.test/salary",
        title="Salary", description=None, company_name="Owned", location=None, salary_range=label,
        employment_type=None, source_classification_id=None, source_classification_name=None,
        source_subclassification_id=None, source_subclassification_name=None, posted_date=None, raw_data={},
    )
    offer = build_offertoday_job_data(canonical, "owned")
    for data in (jobsdb, ct, offer):
        assert tuple(data[key] for key in ("salary_min", "salary_max", "salary_currency")) == expected
        assert data["salary_range"] == label


def test_explicit_ctgoodjobs_currency_precedes_label_inference():
    result = map_ctgoodjobs_scraped_job_to_db({"salary": "$30,000 - $40,000", "salary_currency": " usd "}, "owned")
    assert result["salary_currency"] == "USD"


def test_source_currency_omission_persists_unknown_without_legacy_default(database, broker):
    job_id = ingest(database, broker, label=None)
    with database[1]() as db:
        job = db.get(Job, job_id)
        created, action = JobRepository().upsert_source_job(db, {
            "source_site": "jobsdb", "source_job_id": "salary-omitted", "job_id": "salary-omitted",
            "title": "Currency omitted", "company_id": job.company_id,
        })
        assert action == "created" and created.salary_currency is None
