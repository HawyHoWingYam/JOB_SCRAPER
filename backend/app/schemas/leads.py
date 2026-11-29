"""Pydantic v2 request/response schemas for the LinkedIn Hiring Posts Lead Inbox API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.job import HiringContactEvidenceSchema, JobDetailSchema


class SocialHiringLeadItemSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    post_id: UUID
    activity_urn: str
    provider: str
    role_index: int
    status: Literal["pending_review", "promoted", "dismissed"]
    confidence: float
    title: str
    company_name: str | None = None
    matched_company_id: UUID | None = None
    matched_canonical_employer_id: UUID | None = None
    matched_employer_kind: Literal["direct", "agency"] | None = None
    matched_employer_name: str | None = None
    location: str | None = None
    country_code: str | None = None
    description: str | None = None
    salary_range: str | None = None
    salary_min: int | None = None
    salary_max: int | None = None
    salary_currency: str | None = None
    employment_type_codes: list[str] = Field(default_factory=list)
    experience_min_years: int | None = None
    experience_max_years: int | None = None
    hiring_contact_evidence: HiringContactEvidenceSchema
    operator_edited_fields: list[str] = Field(default_factory=list)
    promoted_job_id: UUID | None = None
    auto_promoted: bool = False
    published_at: datetime | None = None
    created_at: datetime
    updated_at: datetime
    reviewed_at: datetime | None = None


class LeadListResponseSchema(BaseModel):
    items: list[SocialHiringLeadItemSchema]
    total: int = Field(ge=0)
    page: int = Field(ge=1)
    page_size: int = Field(ge=1)
    counts_by_status: dict[str, int]
    auto_promote_high_confidence_leads: bool


class LeadPromoteRequestSchema(BaseModel):
    """Optional operator edits applied on promotion. Only edited fields lock as facts."""

    model_config = ConfigDict(extra="forbid")

    title: str | None = None
    company_name: str | None = None
    matched_company_id: UUID | None = None
    matched_canonical_employer_id: UUID | None = None
    location: str | None = None
    country_code: str | None = None
    description: str | None = None
    salary_range: str | None = None
    salary_min: int | None = None
    salary_max: int | None = None
    salary_currency: str | None = None
    employment_type_codes: list[str] | None = None
    experience_min_years: int | None = None
    experience_max_years: int | None = None
    application_cta: str | None = None


class LeadPromoteResponseSchema(BaseModel):
    lead: SocialHiringLeadItemSchema
    job: JobDetailSchema
    operator_authored_fields: list[str]
    already_promoted: bool = False


class LeadDismissRequestSchema(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str | None = Field(default=None, max_length=500)


class LeadDismissResponseSchema(BaseModel):
    lead: SocialHiringLeadItemSchema


__all__ = [
    "LeadDismissRequestSchema",
    "LeadDismissResponseSchema",
    "LeadListResponseSchema",
    "LeadPromoteRequestSchema",
    "LeadPromoteResponseSchema",
    "SocialHiringLeadItemSchema",
]
