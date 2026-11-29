"""ORM models for LinkedIn Hiring Posts Lead Inbox & social_post Job Origin (ADR-0009, ADR-0013)."""

from __future__ import annotations

import uuid

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import relationship

from app.database import Base
from app.utils.time import utc_now

SOCIAL_POST_TRIAGE_STATUSES = (
    "pending",
    "dismissed_non_hiring",
    "routed_outbound",
    "extracted",
    "failed",
)
SOCIAL_LEAD_STATUSES = (
    "pending_review",
    "promoted",
    "dismissed",
)


class SocialHiringPost(Base):
    """Raw unstructured social hiring post discovered outside the Published Job Corpus."""

    __tablename__ = "social_hiring_posts"
    __table_args__ = (
        CheckConstraint(
            "triage_status IN ('pending', 'dismissed_non_hiring', "
            "'routed_outbound', 'extracted', 'failed')",
            name="ck_social_hiring_posts_triage_status",
        ),
        Index(
            "ix_social_hiring_posts_triage_discovered",
            "triage_status",
            "discovered_at",
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    activity_urn = Column(String(128), nullable=False, unique=True, index=True)
    provider = Column(String(32), nullable=False, index=True)
    post_url = Column(String(2048), nullable=False)
    author_name = Column(String(255), nullable=True)
    author_headline = Column(String(512), nullable=True)
    author_profile_url = Column(String(2048), nullable=True)
    raw_text = Column(Text, nullable=False, default="")
    image_urls = Column(JSON, nullable=False, default=list)
    outbound_job_urls = Column(JSON, nullable=False, default=list)
    raw_payload = Column(JSON, nullable=True)
    triage_status = Column(
        String(32),
        nullable=False,
        default="pending",
        server_default=text("'pending'"),
        index=True,
    )
    intent_reason = Column(Text, nullable=True)
    published_at = Column(DateTime(timezone=True), nullable=True)
    discovered_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        index=True,
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
    )

    leads = relationship(
        "SocialHiringLead",
        back_populates="post",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class SocialHiringLead(Base):
    """Candidate vacancy extracted from a Social Hiring Post awaiting operator triage."""

    __tablename__ = "social_hiring_leads"
    __table_args__ = (
        UniqueConstraint(
            "post_id",
            "role_index",
            name="uq_social_hiring_leads_post_role_index",
        ),
        CheckConstraint(
            "status IN ('pending_review', 'promoted', 'dismissed')",
            name="ck_social_hiring_leads_status",
        ),
        CheckConstraint(
            "confidence >= 0.0 AND confidence <= 1.0",
            name="ck_social_hiring_leads_confidence",
        ),
        CheckConstraint(
            "role_index >= 0",
            name="ck_social_hiring_leads_role_index",
        ),
        Index(
            "ix_social_hiring_leads_status_created",
            "status",
            "created_at",
        ),
    )

    id = Column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    post_id = Column(
        UUID(as_uuid=True),
        ForeignKey("social_hiring_posts.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    role_index = Column(
        Integer,
        nullable=False,
        default=0,
        server_default=text("0"),
    )
    status = Column(
        String(32),
        nullable=False,
        default="pending_review",
        server_default=text("'pending_review'"),
        index=True,
    )
    confidence = Column(
        Float,
        nullable=False,
        default=0.0,
        server_default=text("0.0"),
    )
    title = Column(String(255), nullable=False)
    company_name = Column(String(255), nullable=True)
    matched_company_id = Column(
        UUID(as_uuid=True),
        ForeignKey("companies.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    matched_canonical_employer_id = Column(
        UUID(as_uuid=True),
        ForeignKey("canonical_employers.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    location = Column(Text, nullable=True)
    country_code = Column(String(8), nullable=True, index=True)
    description = Column(Text, nullable=True)
    salary_range = Column(String(255), nullable=True)
    salary_min = Column(Integer, nullable=True)
    salary_max = Column(Integer, nullable=True)
    salary_currency = Column(String(10), nullable=True)
    employment_type_codes = Column(JSON, nullable=False, default=list)
    experience_min_years = Column(Integer, nullable=True)
    experience_max_years = Column(Integer, nullable=True)
    application_cta = Column(Text, nullable=True)
    extracted_payload = Column(JSON, nullable=True)
    operator_edited_fields = Column(JSON, nullable=False, default=list)
    promoted_job_id = Column(
        UUID(as_uuid=True),
        ForeignKey("jobs.id", ondelete="SET NULL"),
        nullable=True,
        unique=True,
        index=True,
    )
    auto_promoted = Column(
        Boolean,
        nullable=False,
        default=False,
        server_default=text("false"),
    )
    created_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        index=True,
    )
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
    )
    reviewed_at = Column(DateTime(timezone=True), nullable=True)

    post = relationship("SocialHiringPost", back_populates="leads")
    matched_company = relationship("Company", foreign_keys=[matched_company_id])
    matched_canonical_employer = relationship(
        "CanonicalEmployer",
        foreign_keys=[matched_canonical_employer_id],
    )
    promoted_job = relationship("Job", foreign_keys=[promoted_job_id])


class SocialPostJobEvidence(Base):
    """Provenance, selective fact locking, and Hiring Contact Evidence for social_post Jobs."""

    __tablename__ = "social_post_job_evidence"
    __table_args__ = (
        CheckConstraint(
            "length(evidence_hash) = 64",
            name="ck_social_post_job_evidence_hash",
        ),
        CheckConstraint(
            "enriched_evidence_hash IS NULL OR length(enriched_evidence_hash) = 64",
            name="ck_social_post_job_enriched_evidence_hash",
        ),
    )

    job_id = Column(
        UUID(as_uuid=True),
        ForeignKey("jobs.id", ondelete="CASCADE"),
        primary_key=True,
    )
    post_id = Column(
        UUID(as_uuid=True),
        ForeignKey("social_hiring_posts.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    lead_id = Column(
        UUID(as_uuid=True),
        ForeignKey("social_hiring_leads.id", ondelete="RESTRICT"),
        nullable=False,
        unique=True,
        index=True,
    )
    evidence_hash = Column(String(64), nullable=False)
    enriched_evidence_hash = Column(String(64), nullable=True)
    operator_authored_fields = Column(JSON, nullable=False, default=list)
    author_name = Column(String(255), nullable=True)
    author_headline = Column(String(512), nullable=True)
    author_profile_url = Column(String(2048), nullable=True)
    post_url = Column(String(2048), nullable=False)
    application_cta = Column(Text, nullable=True)
    captured_at = Column(DateTime(timezone=True), nullable=False, default=utc_now)
    updated_at = Column(
        DateTime(timezone=True),
        nullable=False,
        default=utc_now,
        onupdate=utc_now,
    )

    job = relationship("Job", back_populates="social_post_evidence")
    post = relationship("SocialHiringPost", foreign_keys=[post_id])
    lead = relationship("SocialHiringLead", foreign_keys=[lead_id])


SOCIAL_HIRING_TABLES = (
    SocialHiringPost.__table__,
    SocialHiringLead.__table__,
    SocialPostJobEvidence.__table__,
)

__all__ = [
    "SOCIAL_HIRING_TABLES",
    "SOCIAL_LEAD_STATUSES",
    "SOCIAL_POST_TRIAGE_STATUSES",
    "SocialHiringLead",
    "SocialHiringPost",
    "SocialPostJobEvidence",
]
