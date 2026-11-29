"""LinkedIn Hiring Posts Lead Inbox, LinkedIn keyword packs, inline keyword audit, & auto-promote setting.

Revision ID: 0006_linkedin_social_leads
Revises: 0005_ai_batch_and_prefect
Create Date: 2026-11-29 16:00:00.000000
"""

from __future__ import annotations

import sqlalchemy as sa

from alembic import context, op
from app.models.linkedin_coverage import (
    LinkedInKeywordCsvReview,
    LinkedInKeywordEntry,
    LinkedInKeywordMutationLog,
)
from app.models.social_hiring import (
    SocialHiringLead,
    SocialHiringPost,
    SocialPostJobEvidence,
)

revision = "0006_linkedin_social_leads"
down_revision = "0005_ai_batch_and_prefect"
branch_labels = None
depends_on = None

MUTATION_SOURCE_CHECK_SQL = "mutation_source IN ('csv', 'inline')"


def _emit_offline_upgrade_sql() -> None:
    op.execute(
        sa.text(
            "CREATE TABLE IF NOT EXISTS social_hiring_posts ("
            "id UUID PRIMARY KEY, "
            "activity_urn VARCHAR(128) NOT NULL, "
            "provider VARCHAR(32) NOT NULL, "
            "post_url VARCHAR(2048) NOT NULL, "
            "author_name VARCHAR(255), "
            "author_headline VARCHAR(512), "
            "author_profile_url VARCHAR(2048), "
            "raw_text TEXT NOT NULL DEFAULT '', "
            "image_urls JSON NOT NULL, "
            "outbound_job_urls JSON NOT NULL, "
            "raw_payload JSON, "
            "triage_status VARCHAR(32) NOT NULL DEFAULT 'pending', "
            "intent_reason TEXT, "
            "published_at TIMESTAMPTZ, "
            "discovered_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "CONSTRAINT ck_social_hiring_posts_triage_status CHECK ("
            "triage_status IN ('pending', 'dismissed_non_hiring', 'routed_outbound', 'extracted', 'failed'))"
            ")"
        )
    )
    op.execute(
        sa.text(
            "CREATE UNIQUE INDEX IF NOT EXISTS ix_social_hiring_posts_activity_urn "
            "ON social_hiring_posts (activity_urn)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_social_hiring_posts_provider "
            "ON social_hiring_posts (provider)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_social_hiring_posts_triage_status "
            "ON social_hiring_posts (triage_status)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_social_hiring_posts_discovered_at "
            "ON social_hiring_posts (discovered_at)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_social_hiring_posts_triage_discovered "
            "ON social_hiring_posts (triage_status, discovered_at)"
        )
    )

    op.execute(
        sa.text(
            "CREATE TABLE IF NOT EXISTS social_hiring_leads ("
            "id UUID PRIMARY KEY, "
            "post_id UUID NOT NULL REFERENCES social_hiring_posts(id) ON DELETE CASCADE, "
            "role_index INTEGER NOT NULL DEFAULT 0, "
            "status VARCHAR(32) NOT NULL DEFAULT 'pending_review', "
            "confidence DOUBLE PRECISION NOT NULL DEFAULT 0.0, "
            "title VARCHAR(255) NOT NULL, "
            "company_name VARCHAR(255), "
            "matched_company_id UUID REFERENCES companies(id) ON DELETE SET NULL, "
            "matched_canonical_employer_id UUID REFERENCES canonical_employers(id) ON DELETE SET NULL, "
            "location TEXT, "
            "country_code VARCHAR(8), "
            "description TEXT, "
            "salary_range VARCHAR(255), "
            "salary_min INTEGER, "
            "salary_max INTEGER, "
            "salary_currency VARCHAR(10), "
            "employment_type_codes JSON NOT NULL, "
            "experience_min_years INTEGER, "
            "experience_max_years INTEGER, "
            "application_cta TEXT, "
            "extracted_payload JSON, "
            "operator_edited_fields JSON NOT NULL, "
            "promoted_job_id UUID REFERENCES jobs(id) ON DELETE SET NULL, "
            "auto_promoted BOOLEAN NOT NULL DEFAULT false, "
            "created_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "reviewed_at TIMESTAMPTZ, "
            "CONSTRAINT uq_social_hiring_leads_post_role_index UNIQUE (post_id, role_index), "
            "CONSTRAINT ck_social_hiring_leads_status CHECK (status IN ('pending_review', 'promoted', 'dismissed')), "
            "CONSTRAINT ck_social_hiring_leads_confidence CHECK (confidence >= 0.0 AND confidence <= 1.0), "
            "CONSTRAINT ck_social_hiring_leads_role_index CHECK (role_index >= 0)"
            ")"
        )
    )
    for index_name, cols in (
        ("ix_social_hiring_leads_post_id", "post_id"),
        ("ix_social_hiring_leads_status", "status"),
        ("ix_social_hiring_leads_matched_company_id", "matched_company_id"),
        ("ix_social_hiring_leads_matched_canonical_employer_id", "matched_canonical_employer_id"),
        ("ix_social_hiring_leads_country_code", "country_code"),
        ("ix_social_hiring_leads_created_at", "created_at"),
        ("ix_social_hiring_leads_status_created", "status, created_at"),
    ):
        op.execute(
            sa.text(
                f"CREATE INDEX IF NOT EXISTS {index_name} ON social_hiring_leads ({cols})"
            )
        )
    op.execute(
        sa.text(
            "CREATE UNIQUE INDEX IF NOT EXISTS ix_social_hiring_leads_promoted_job_id "
            "ON social_hiring_leads (promoted_job_id)"
        )
    )

    op.execute(
        sa.text(
            "CREATE TABLE IF NOT EXISTS social_post_job_evidence ("
            "job_id UUID PRIMARY KEY REFERENCES jobs(id) ON DELETE CASCADE, "
            "post_id UUID NOT NULL REFERENCES social_hiring_posts(id) ON DELETE RESTRICT, "
            "lead_id UUID NOT NULL REFERENCES social_hiring_leads(id) ON DELETE RESTRICT, "
            "evidence_hash VARCHAR(64) NOT NULL, "
            "enriched_evidence_hash VARCHAR(64), "
            "operator_authored_fields JSON NOT NULL, "
            "author_name VARCHAR(255), "
            "author_headline VARCHAR(512), "
            "author_profile_url VARCHAR(2048), "
            "post_url VARCHAR(2048) NOT NULL, "
            "application_cta TEXT, "
            "captured_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "CONSTRAINT ck_social_post_job_evidence_hash CHECK (length(evidence_hash) = 64), "
            "CONSTRAINT ck_social_post_job_enriched_evidence_hash CHECK ("
            "enriched_evidence_hash IS NULL OR length(enriched_evidence_hash) = 64)"
            ")"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_social_post_job_evidence_post_id "
            "ON social_post_job_evidence (post_id)"
        )
    )
    op.execute(
        sa.text(
            "CREATE UNIQUE INDEX IF NOT EXISTS ix_social_post_job_evidence_lead_id "
            "ON social_post_job_evidence (lead_id)"
        )
    )

    op.execute(
        sa.text(
            "CREATE TABLE IF NOT EXISTS linkedin_keyword_entries ("
            "id UUID PRIMARY KEY, "
            "source_classification_id UUID NOT NULL REFERENCES source_classifications(id) ON DELETE RESTRICT, "
            "keyword VARCHAR(255) NOT NULL, "
            "normalized_keyword VARCHAR(255) NOT NULL, "
            "enabled BOOLEAN NOT NULL DEFAULT true, "
            "notes TEXT NOT NULL DEFAULT '', "
            "created_by VARCHAR(255) NOT NULL, "
            "updated_by VARCHAR(255) NOT NULL, "
            "created_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "last_new_job_ids INTEGER, "
            "last_duplicate_rate DOUBLE PRECISION, "
            "last_run_at TIMESTAMPTZ, "
            "CONSTRAINT uq_linkedin_keyword_entries_identity UNIQUE (source_classification_id, normalized_keyword), "
            "CONSTRAINT ck_linkedin_keyword_entries_keyword CHECK (length(normalized_keyword) > 0 AND length(keyword) > 0), "
            "CONSTRAINT ck_linkedin_keyword_entries_new_ids CHECK (last_new_job_ids IS NULL OR last_new_job_ids >= 0), "
            "CONSTRAINT ck_linkedin_keyword_entries_duplicate_rate CHECK ("
            "last_duplicate_rate IS NULL OR (last_duplicate_rate >= 0 AND last_duplicate_rate <= 1))"
            ")"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_linkedin_keyword_entries_pack "
            "ON linkedin_keyword_entries (source_classification_id, enabled, normalized_keyword)"
        )
    )

    op.execute(
        sa.text(
            "CREATE TABLE IF NOT EXISTS linkedin_keyword_csv_reviews ("
            "id UUID PRIMARY KEY, "
            "confirmation_token_hash VARCHAR(64) NOT NULL UNIQUE, "
            "csv_hash VARCHAR(64) NOT NULL, "
            "catalog_fingerprint VARCHAR(64) NOT NULL, "
            "change_set JSON NOT NULL, "
            "diff JSON NOT NULL, "
            "resulting_enabled_counts JSON NOT NULL, "
            "workload_impact JSON NOT NULL, "
            "requested_by VARCHAR(255) NOT NULL, "
            "created_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "expires_at TIMESTAMPTZ NOT NULL, "
            "consumed_at TIMESTAMPTZ, "
            "CONSTRAINT ck_linkedin_keyword_csv_reviews_hashes CHECK ("
            "length(confirmation_token_hash) = 64 AND length(csv_hash) = 64 AND length(catalog_fingerprint) = 64), "
            "CONSTRAINT ck_linkedin_keyword_csv_reviews_lifecycle CHECK ("
            "expires_at > created_at AND (consumed_at IS NULL OR consumed_at >= created_at))"
            ")"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_linkedin_keyword_csv_reviews_expiry "
            "ON linkedin_keyword_csv_reviews (expires_at, consumed_at)"
        )
    )

    op.execute(
        sa.text(
            "CREATE TABLE IF NOT EXISTS linkedin_keyword_mutation_logs ("
            "id UUID PRIMARY KEY, "
            "actor VARCHAR(255) NOT NULL, "
            "csv_hash VARCHAR(64) NOT NULL, "
            "added_count INTEGER NOT NULL, "
            "updated_count INTEGER NOT NULL, "
            "disabled_count INTEGER NOT NULL, "
            "mutation_source VARCHAR(16) NOT NULL DEFAULT 'csv', "
            "mutation_detail JSON, "
            "created_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "CONSTRAINT ck_linkedin_keyword_mutation_logs_summary CHECK ("
            "length(csv_hash) = 64 AND added_count >= 0 AND updated_count >= 0 AND disabled_count >= 0), "
            f"CONSTRAINT ck_linkedin_keyword_mutation_logs_source CHECK ({MUTATION_SOURCE_CHECK_SQL})"
            ")"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_linkedin_keyword_mutation_logs_created "
            "ON linkedin_keyword_mutation_logs (created_at, id)"
        )
    )

    op.execute(
        sa.text(
            "ALTER TABLE offertoday_keyword_mutation_logs "
            "ADD COLUMN IF NOT EXISTS mutation_source VARCHAR(16) NOT NULL DEFAULT 'csv'"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE offertoday_keyword_mutation_logs "
            "ADD COLUMN IF NOT EXISTS mutation_detail JSON"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE offertoday_keyword_mutation_logs "
            "DROP CONSTRAINT IF EXISTS ck_offertoday_keyword_mutation_logs_source"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE offertoday_keyword_mutation_logs "
            "ADD CONSTRAINT ck_offertoday_keyword_mutation_logs_source "
            f"CHECK ({MUTATION_SOURCE_CHECK_SQL})"
        )
    )

    op.execute(
        sa.text(
            "ALTER TABLE app_runtime_settings "
            "ADD COLUMN IF NOT EXISTS auto_promote_high_confidence_leads BOOLEAN NOT NULL DEFAULT false"
        )
    )


def _emit_offline_downgrade_sql() -> None:
    op.execute(
        sa.text(
            "ALTER TABLE app_runtime_settings "
            "DROP COLUMN IF EXISTS auto_promote_high_confidence_leads"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE offertoday_keyword_mutation_logs "
            "DROP CONSTRAINT IF EXISTS ck_offertoday_keyword_mutation_logs_source"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE offertoday_keyword_mutation_logs "
            "DROP COLUMN IF EXISTS mutation_detail"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE offertoday_keyword_mutation_logs "
            "DROP COLUMN IF EXISTS mutation_source"
        )
    )
    op.execute(sa.text("DROP TABLE IF EXISTS linkedin_keyword_mutation_logs"))
    op.execute(sa.text("DROP TABLE IF EXISTS linkedin_keyword_csv_reviews"))
    op.execute(sa.text("DROP TABLE IF EXISTS linkedin_keyword_entries"))
    op.execute(sa.text("DROP TABLE IF EXISTS social_post_job_evidence"))
    op.execute(sa.text("DROP TABLE IF EXISTS social_hiring_leads"))
    op.execute(sa.text("DROP TABLE IF EXISTS social_hiring_posts"))


def upgrade() -> None:
    if context.is_offline_mode():
        _emit_offline_upgrade_sql()
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    target_metadata = op.get_context().opts.get("target_metadata")

    should_manage_social = inspector.has_table("jobs") or (
        target_metadata is None or "social_hiring_posts" in target_metadata.tables
    )
    if should_manage_social:
        for model_cls in (SocialHiringPost, SocialHiringLead, SocialPostJobEvidence):
            if not inspector.has_table(model_cls.__tablename__):
                model_cls.__table__.create(bind=bind, checkfirst=True)

    should_manage_linkedin_keywords = inspector.has_table("source_classifications") or (
        target_metadata is None or "linkedin_keyword_entries" in target_metadata.tables
    )
    if should_manage_linkedin_keywords:
        for model_cls in (
            LinkedInKeywordEntry,
            LinkedInKeywordCsvReview,
            LinkedInKeywordMutationLog,
        ):
            if not inspector.has_table(model_cls.__tablename__):
                model_cls.__table__.create(bind=bind, checkfirst=True)

    inspector = sa.inspect(bind)

    if inspector.has_table("offertoday_keyword_mutation_logs"):
        ot_columns = {
            col["name"]
            for col in inspector.get_columns("offertoday_keyword_mutation_logs")
        }
        if "mutation_source" not in ot_columns:
            op.add_column(
                "offertoday_keyword_mutation_logs",
                sa.Column(
                    "mutation_source",
                    sa.String(length=16),
                    nullable=False,
                    server_default=sa.text("'csv'"),
                ),
            )
        if "mutation_detail" not in ot_columns:
            op.add_column(
                "offertoday_keyword_mutation_logs",
                sa.Column("mutation_detail", sa.JSON(), nullable=True),
            )
        if bind.dialect.name == "postgresql":
            op.execute(
                sa.text(
                    "ALTER TABLE offertoday_keyword_mutation_logs "
                    "DROP CONSTRAINT IF EXISTS ck_offertoday_keyword_mutation_logs_source"
                )
            )
            op.create_check_constraint(
                "ck_offertoday_keyword_mutation_logs_source",
                "offertoday_keyword_mutation_logs",
                MUTATION_SOURCE_CHECK_SQL,
            )

    if inspector.has_table("app_runtime_settings"):
        settings_columns = {
            col["name"] for col in inspector.get_columns("app_runtime_settings")
        }
        if "auto_promote_high_confidence_leads" not in settings_columns:
            op.add_column(
                "app_runtime_settings",
                sa.Column(
                    "auto_promote_high_confidence_leads",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                ),
            )


def downgrade() -> None:
    if context.is_offline_mode():
        _emit_offline_downgrade_sql()
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if inspector.has_table("app_runtime_settings"):
        settings_columns = {
            col["name"] for col in inspector.get_columns("app_runtime_settings")
        }
        if "auto_promote_high_confidence_leads" in settings_columns:
            op.drop_column("app_runtime_settings", "auto_promote_high_confidence_leads")

    if inspector.has_table("offertoday_keyword_mutation_logs"):
        ot_columns = {
            col["name"]
            for col in inspector.get_columns("offertoday_keyword_mutation_logs")
        }
        has_detail = "mutation_detail" in ot_columns
        has_source = "mutation_source" in ot_columns
        if bind.dialect.name == "sqlite":
            if has_detail or has_source:
                with op.batch_alter_table(
                    "offertoday_keyword_mutation_logs",
                    recreate="always",
                ) as batch_op:
                    try:
                        batch_op.drop_constraint(
                            "ck_offertoday_keyword_mutation_logs_source",
                            type_="check",
                        )
                    except (KeyError, ValueError):
                        pass
                    if has_detail:
                        batch_op.drop_column("mutation_detail")
                    if has_source:
                        batch_op.drop_column("mutation_source")
        else:
            if bind.dialect.name == "postgresql":
                op.execute(
                    sa.text(
                        "ALTER TABLE offertoday_keyword_mutation_logs "
                        "DROP CONSTRAINT IF EXISTS ck_offertoday_keyword_mutation_logs_source"
                    )
                )
            if has_detail:
                op.drop_column("offertoday_keyword_mutation_logs", "mutation_detail")
            if has_source:
                op.drop_column("offertoday_keyword_mutation_logs", "mutation_source")

    for table_name in (
        "linkedin_keyword_mutation_logs",
        "linkedin_keyword_csv_reviews",
        "linkedin_keyword_entries",
        "social_post_job_evidence",
        "social_hiring_leads",
        "social_hiring_posts",
    ):
        if inspector.has_table(table_name):
            op.drop_table(table_name)
