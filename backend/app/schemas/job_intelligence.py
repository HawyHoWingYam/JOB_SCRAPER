from __future__ import annotations

from datetime import date, datetime
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.job_intelligence.foundation import AuditPage

EnrichmentExecutionMode = Literal["interactive", "batch"]


class PendingSelectionScopeSchema(BaseModel):
    """Source-qualified, date-bounded scope for AI batch selection."""

    source_sites: list[str] = Field(default_factory=list)
    source_classification_ids: list[str] = Field(default_factory=list)
    source_subclassification_ids: list[str] = Field(default_factory=list)
    source_classification_names: list[str] = Field(default_factory=list)
    source_subclassification_names: list[str] = Field(default_factory=list)
    posted_date_from: date | None = None
    posted_date_to: date | None = None
    job_ids: list[UUID] | None = None

    @field_validator("job_ids", mode="before")
    @classmethod
    def normalize_job_ids(cls, value):
        if value is None:
            return None
        raw_items = value if isinstance(value, (list, tuple, set)) else [value]
        normalized: list[UUID] = []
        seen: set[UUID] = set()
        for item in raw_items:
            if item is None or (isinstance(item, str) and not item.strip()):
                continue
            parsed = item if isinstance(item, UUID) else UUID(str(item).strip())
            if parsed not in seen:
                seen.add(parsed)
                normalized.append(parsed)
        return normalized

    @field_validator(
        "source_sites",
        "source_classification_names",
        "source_subclassification_names",
        mode="before",
    )
    @classmethod
    def normalize_text_values(cls, value):
        values = value if isinstance(value, list) else []
        normalized: list[str] = []
        seen: set[str] = set()
        for item in values:
            text_value = str(item or "").strip().lower()
            if text_value and text_value not in seen:
                seen.add(text_value)
                normalized.append(text_value)
        return normalized

    @field_validator(
        "source_classification_ids",
        "source_subclassification_ids",
        mode="before",
    )
    @classmethod
    def normalize_identity_values(cls, value):
        values = value if isinstance(value, list) else []
        normalized: list[str] = []
        seen: set[str] = set()
        for item in values:
            identity = str(item or "").strip()
            if identity and identity not in seen:
                seen.add(identity)
                normalized.append(identity)
        return normalized

    @field_validator("source_classification_ids", "source_subclassification_ids")
    @classmethod
    def validate_source_classification_ids(cls, value: list[str]) -> list[str]:
        from app.services.source_sites import list_supported_source_sites

        supported = set(list_supported_source_sites())
        invalid = []
        for identity in value:
            source_site, separator, native_id = identity.partition(":")
            if not separator or source_site not in supported or not native_id:
                invalid.append(identity)
        if invalid:
            raise ValueError(
                "Source Classification IDs must be source-qualified: "
                + ", ".join(invalid)
            )
        return value

    @field_validator("source_sites")
    @classmethod
    def validate_sources(cls, value: list[str]) -> list[str]:
        from app.job_intelligence.enrichment_evidence import (
            MANUAL_ORIGIN,
            SOCIAL_POST_ORIGIN,
        )
        from app.services.source_sites import list_supported_source_sites

        supported = {*list_supported_source_sites(), MANUAL_ORIGIN, SOCIAL_POST_ORIGIN}
        unsupported = [source for source in value if source not in supported]
        if unsupported:
            raise ValueError(f"Unsupported source site(s): {', '.join(unsupported)}")
        return value

    @model_validator(mode="after")
    def validate_dates(self):
        if (
            self.posted_date_from is not None
            and self.posted_date_to is not None
            and self.posted_date_from > self.posted_date_to
        ):
            raise ValueError("posted_date_from must be on or before posted_date_to")
        return self

    @property
    def has_constraints(self) -> bool:
        return bool(
            self.source_sites
            or self.source_classification_ids
            or self.source_subclassification_ids
            or self.source_classification_names
            or self.source_subclassification_names
            or self.posted_date_from
            or self.posted_date_to
            or self.job_ids
        )

    def to_service_filters(self):
        from app.services.enrichment_run_service import PendingJobFilters

        return PendingJobFilters(
            source_sites=tuple(self.source_sites),
            source_classification_ids=tuple(self.source_classification_ids),
            source_subclassification_ids=tuple(self.source_subclassification_ids),
            source_classification_names=tuple(self.source_classification_names),
            source_subclassification_names=tuple(self.source_subclassification_names),
            posted_date_from=self.posted_date_from,
            posted_date_to=self.posted_date_to,
            job_ids=tuple(str(job_id) for job_id in (self.job_ids or ())),
        )


class GovernanceAuditEventSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    domain: str
    subject_type: str
    subject_id: str
    action: str
    actor: str
    command_hash: str
    idempotency_key: str
    before_summary: dict[str, Any]
    after_summary: dict[str, Any]
    evidence_refs: list[dict[str, Any]]
    correlation_id: str
    created_at: datetime


class GovernanceAuditPageSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    items: list[GovernanceAuditEventSchema]
    next_cursor: str | None

    @classmethod
    def from_contract(cls, page: AuditPage) -> GovernanceAuditPageSchema:
        return cls.model_validate(page)


class EnrichmentRunCreateSchema(BaseModel):
    """Request payload for creating an interactive or batch job enrichment run."""

    filters: PendingSelectionScopeSchema = Field(
        default_factory=PendingSelectionScopeSchema
    )
    limit: int = Field(default=100, ge=1, le=5000)
    all_pending_acknowledged: bool = False
    execution_mode: EnrichmentExecutionMode = "interactive"


class EnrichmentRunResponseSchema(BaseModel):
    """Response projection for a persisted job enrichment run."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    source_type: str
    trigger_crawl_job_id: UUID | None = None
    status: str
    execution_mode: EnrichmentExecutionMode = "interactive"
    provider_batch_id: str | None = None
    prefect_flow_run_id: str | None = None
    total_items: int
    pending_items: int
    completed_items: int = 0
    failed_items: int = 0
    cancelled_items: int = 0
    excluded_items: int = 0
    current_job_title: str | None = None
    error_message: str | None = None
    started_at: datetime | None = None
    stop_requested_at: datetime | None = None
    completed_at: datetime | None = None
    created_at: datetime


class CompanyEnrichmentRunCreateSchema(BaseModel):
    """Request payload for creating a Canonical Employer / company enrichment run."""

    model_config = ConfigDict(extra="forbid")

    mode: Literal["generate_missing", "regenerate_existing"] = "generate_missing"
    requested_limit: int = Field(default=20, gt=0)
    regenerate_confirmed: bool = False
    web_search_enabled: bool = False
    execution_mode: EnrichmentExecutionMode = "interactive"

    @model_validator(mode="after")
    def require_regenerate_confirmation(self):
        if self.mode == "regenerate_existing" and not self.regenerate_confirmed:
            raise ValueError(
                "regenerate_confirmed must be true when mode is regenerate_existing"
            )
        return self


class CompanyEnrichmentRunResponseSchema(BaseModel):
    """Response projection for a persisted company enrichment run."""

    model_config = ConfigDict(from_attributes=True)

    id: str
    status: str
    mode: str = "generate_missing"
    requested_limit: int
    web_search_enabled: bool = False
    execution_mode: EnrichmentExecutionMode = "interactive"
    provider_batch_id: str | None = None
    prefect_flow_run_id: str | None = None
    total_items: int
    pending_items: int
    completed_items: int = 0
    failed_items: int = 0
    current_company_id: str | None = None
    current_company_name: str | None = None
    error_message: str | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
    created_at: datetime
