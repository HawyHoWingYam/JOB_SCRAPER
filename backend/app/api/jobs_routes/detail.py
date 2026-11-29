from __future__ import annotations

from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import Job
from app.schemas import JobDetailSchema

router = APIRouter()


@router.get("/{job_id}", response_model=JobDetailSchema)
def get_job(job_id: UUID, db: Session = Depends(get_db)):
    """Get a specific job by ID."""
    import app.api.jobs as jobs_api

    job = db.query(Job).filter(Job.id == job_id, Job.is_deleted.is_(False)).first()
    if not job:
        raise HTTPException(status_code=404, detail="Job not found")
    return jobs_api.compose_current_job_detail(db, job)
