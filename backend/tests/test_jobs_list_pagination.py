from datetime import datetime

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api import jobs as jobs_api
from app.database import Base, get_db
from app.models import Company, Job
from app.models.source_job_attributes import (
    EmploymentType,
    JobEmploymentType,
    JobSourceClassificationPath,
    JobSourceClassificationPathNode,
)


@compiles(UUID, "sqlite")
def compile_uuid_for_sqlite(_type, _compiler, **_kwargs):
    return "CHAR(32)"


@pytest.fixture
def jobs_client():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(
        engine,
        tables=[
            Company.__table__,
            Job.__table__,
            EmploymentType.__table__,
            JobSourceClassificationPath.__table__,
            JobSourceClassificationPathNode.__table__,
            JobEmploymentType.__table__,
        ],
    )
    session_factory = sessionmaker(bind=engine, expire_on_commit=False)
    app = FastAPI()
    app.include_router(jobs_api.router, prefix="/api")

    def session():
        with session_factory() as db:
            yield db

    app.dependency_overrides[get_db] = session
    try:
        with TestClient(app) as client:
            yield client, session_factory
    finally:
        engine.dispose()


def test_list_jobs_uses_stable_total_order_before_pagination(jobs_client):
    client, session_factory = jobs_client
    posted = datetime(2026, 1, 1, 12, 0, 0)
    with session_factory() as db:
        company = Company(
            company_id="list-pagination-company",
            source_site="jobsdb",
            source_company_id="list-pagination-company",
            name="List Pagination Company",
        )
        jobs = [
            Job(
                job_id="deleted",
                source_site="jobsdb",
                source_job_id="deleted",
                company=company,
                title="Deleted",
                posted_date=posted,
                is_deleted=True,
            ),
            Job(
                job_id="missing-date",
                source_site="manual",
                source_job_id="missing-date",
                company=company,
                title="Missing date",
                posted_date=None,
                created_at=datetime(2025, 12, 31, 12, 0, 0),
            ),
            Job(
                job_id="ctgoodjobs-b",
                source_site="ctgoodjobs",
                source_job_id="b",
                company=company,
                title="CTGoodJobs B",
                posted_date=posted,
            ),
            Job(
                job_id="jobsdb-z",
                source_site="jobsdb",
                source_job_id="z",
                company=company,
                title="JobsDB Z",
                posted_date=posted,
            ),
            Job(
                job_id="jobsdb-a",
                source_site="jobsdb",
                source_job_id="a",
                company=company,
                title="JobsDB A",
                posted_date=posted,
            ),
        ]
        db.add_all(jobs)
        db.commit()

    first = client.get("/api/jobs", params={"skip": 0, "limit": 2})
    second = client.get("/api/jobs", params={"skip": 2, "limit": 2})
    repeated_first = client.get("/api/jobs", params={"skip": 0, "limit": 2})

    assert first.status_code == 200
    assert second.status_code == 200
    assert repeated_first.status_code == 200
    first_ids = [job["job_id"] for job in first.json()]
    second_ids = [job["job_id"] for job in second.json()]
    repeated_first_ids = [job["job_id"] for job in repeated_first.json()]

    assert first_ids == ["ctgoodjobs-b", "jobsdb-a"]
    assert second_ids == ["jobsdb-z", "missing-date"]
    assert repeated_first_ids == first_ids
    assert set(first_ids).isdisjoint(second_ids)
    assert "deleted" not in first_ids + second_ids
