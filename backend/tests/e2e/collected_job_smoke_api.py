"""Isolated collected-description workflow using real PostgreSQL/Redis/model.

Run in the ML image with /app mounted against an empty *_test database. Test
routes invoke production write services; public reads/export use ordinary APIs.
"""
from __future__ import annotations

from datetime import UTC, datetime
from uuid import UUID

from fastapi import HTTPException
from pydantic import BaseModel, Field
import uvicorn

from manual_job_smoke_api import create_app as create_search_app


class CollectedDescription(BaseModel):
    source_job_id: str
    title: str
    description: str
    posted_date: datetime | None = None
    experience_min_years: int | None = Field(default=None, ge=0)
    experience_max_years: int | None = Field(default=None, ge=0)


class PageCohort(BaseModel):
    token: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9-]+$")
    size: int = Field(ge=1, le=100)


class PageCohortShrink(BaseModel):
    keep: int = Field(ge=0, le=100)


class ExportCohort(BaseModel):
    token: str = Field(min_length=1, max_length=80, pattern=r"^[A-Za-z0-9-]+$")
    size: int = Field(ge=1, le=10001)


class ExportCohortResize(BaseModel):
    keep: int = Field(ge=0, le=10001)


def create_app():
    app = create_search_app(service_name="collected-job-smoke-api")
    # The shared harness validates the *_test URL before importing the engine.
    from app.database import SessionLocal
    from app.job_intelligence.foundation import Provenance
    from app.job_intelligence.source_attributes import (
        JobsDBSourceEvidenceAdapter,
        SourceJobAttributes,
    )
    from app.models import Company, Job
    from app.models.job_embedding import JobEmbedding
    from app.repositories.job_repository import JobRepository
    from app.services.jobsdb_detail_repair_service import JobsDBDetailRepairService
    from sqlalchemy import case, insert, update

    def evidence():
        return JobsDBSourceEvidenceAdapter().extract(
            {"workTypes": ["Contract"]},
            provenance=Provenance(
                method="smoke-detail",
                source_site="jobsdb",
                evidence_refs=(),
                captured_at=datetime(2026, 10, 7, tzinfo=UTC),
            ),
        )

    @app.post("/api/test/collected/jobs")
    def create(command: CollectedDescription):
        with SessionLocal() as db:
            company = (
                db.query(Company).filter(Company.company_id == "smoke-company").one()
            )
            job, _ = JobRepository().upsert_source_job(
                db,
                {
                    "job_id": command.source_job_id,
                    "source_site": "jobsdb",
                    "source_job_id": command.source_job_id,
                    "company_id": company.id,
                    "title": command.title,
                    "description": command.description,
                    "posted_date": command.posted_date,
                    "experience_min_years": command.experience_min_years,
                    "experience_max_years": command.experience_max_years,
                },
                auto_commit=False,
            )
            SourceJobAttributes(db).project(job.id, evidence())
            db.commit()
            return {
                "id": str(job.id),
                "job_id": job.job_id,
                "company_name": company.name,
            }

    @app.post("/api/test/collected/page-cohorts")
    def create_page_cohort(command: PageCohort):
        with SessionLocal() as db:
            company = db.query(Company).filter(Company.company_id == "smoke-company").one()
            jobs = []
            for index in range(command.size):
                identity = f"page-{command.token}-{index:03d}"
                job, _ = JobRepository().upsert_source_job(
                    db,
                    {
                        "job_id": identity,
                        "source_site": "jobsdb",
                        "source_job_id": identity,
                        "company_id": company.id,
                        "title": f"{command.token} Role {index:03d}",
                        "description": f"Pagination cohort {command.token}",
                    },
                    auto_commit=False,
                )
                SourceJobAttributes(db).project(job.id, evidence())
                jobs.append({"id": str(job.id), "title": job.title})
            db.commit()
            return {"jobs": jobs, "company_name": company.name}

    @app.post("/api/test/collected/page-cohorts/{token}/shrink")
    def shrink_page_cohort(token: str, command: PageCohortShrink):
        # Simulate source removals only inside this harness's guarded test DB.
        with SessionLocal() as db:
            jobs = (
                db.query(Job)
                .filter(
                    Job.source_site == "jobsdb",
                    Job.source_job_id.startswith(f"page-{token}-", autoescape=True),
                )
                .order_by(Job.source_job_id)
                .all()
            )
            if not jobs:
                raise HTTPException(404, "Test page cohort not found")
            for job in jobs[command.keep:]:
                job.is_deleted = True
            db.commit()
            return {"remaining": sum(not job.is_deleted for job in jobs)}

    @app.post("/api/test/collected/export-cohorts")
    def create_export_cohort(command: ExportCohort):
        # Large read fixtures intentionally bypass intake/outbox. Representative
        # embedded rows still use /collected/jobs and the production worker.
        # create_search_app checks the parsed *_test URL before creating engine.
        with SessionLocal() as db:
            company = db.query(Company).filter(Company.company_id == "smoke-company").one()
            rows = []
            for index in range(command.size):
                identity = f"export-{command.token}-{index:05d}"
                rows.append({
                    "job_id": identity,
                    "source_site": "jobsdb",
                    "source_job_id": identity,
                    "company_id": company.id,
                    "title": f'{command.token} 平台 "Lead",\nEngineer' if index == 0 else f"{command.token} Role {index:05d}",
                    "description": f"{command.token} {'Narrow Python platforms' if index < 30 else 'Wide systems'}",
                })
            db.execute(insert(Job), rows)
            db.commit()
            return {"size": command.size, "company_name": company.name, "special_title": rows[0]["title"]}

    @app.post("/api/test/collected/export-cohorts/{token}/resize")
    def resize_export_cohort(token: str, command: ExportCohortResize):
        with SessionLocal() as db:
            prefix = f"export-{token}-"
            query = db.query(Job).filter(
                Job.source_site == "jobsdb",
                Job.source_job_id.startswith(prefix, autoescape=True),
            )
            size = query.count()
            if not size:
                raise HTTPException(404, "Test export cohort not found")
            if command.keep > size:
                raise HTTPException(422, "Requested size exceeds the test cohort")
            db.execute(update(Job).where(
                Job.source_site == "jobsdb",
                Job.source_job_id.startswith(prefix, autoescape=True),
            ).values(is_deleted=case(
                (Job.source_job_id < f"{prefix}{command.keep:05d}", False),
                else_=True,
            )))
            db.commit()
            return {"remaining": query.filter(Job.is_deleted.is_(False)).count()}

    @app.post("/api/test/collected/jobs/{job_id}/repair")
    def repair(job_id: UUID, command: CollectedDescription):
        with SessionLocal() as db:
            job = db.get(Job, job_id)
            if job is None:
                raise HTTPException(404, "Test Job not found")
            JobsDBDetailRepairService(db).apply_parsed_detail(
                job,
                {
                    "title": command.title,
                    "description_html": command.description,
                    "source_attribute_evidence": evidence().to_payload(),
                },
            )
            db.commit()
            return {"id": str(job.id)}

    @app.post("/api/test/collected/jobs/{job_id}/clear")
    def clear(job_id: UUID):
        with SessionLocal() as db:
            job = db.get(Job, job_id)
            if job is None:
                raise HTTPException(404, "Test Job not found")
            JobRepository().upsert_source_job(
                db,
                {
                    "source_site": job.source_site,
                    "source_job_id": job.source_job_id,
                    "description": None,
                },
                auto_commit=False,
            )
            db.commit()
            return {"id": str(job.id)}

    @app.get("/api/test/collected/jobs/{job_id}/projection")
    def projection(job_id: UUID):
        with SessionLocal() as db:
            row = db.get(JobEmbedding, job_id)
            return {"document_text": row.document_text if row else None}

    @app.get("/api/test/collected/state")
    def state():
        return {"redis_prefix": app.state.redis_prefix}

    return app


if __name__ == "__main__":
    uvicorn.run(create_app(), host="0.0.0.0", port=8011)
