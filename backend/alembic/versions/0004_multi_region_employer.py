"""Multi-region corpus, Canonical Employers, 2-level Company Industries & salary projections.

Revision ID: 0004_multi_region_employer
Revises: 0003_retire_job_embeddings
Create Date: 2026-11-29 14:00:00.000000
"""

from __future__ import annotations

import uuid
from datetime import UTC, datetime

import sqlalchemy as sa

from alembic import context, op
from app.data.company_industries import (
    COMPANY_INDUSTRY_SEEDS,
    reconcile_company_industry_taxonomy,
)
from app.models.canonical_employer import CanonicalEmployer, CompanyIndustry
from app.services.canonical_employer_service import (
    detect_agency_kind,
    map_source_industry_label_to_code,
    normalize_employer_name,
)
from app.services.source_sites import SOURCE_SITE_CHECK_SQL
from app.utils.salary_currency import resolve_effective_salary_and_monthly

revision = "0004_multi_region_employer"
down_revision = "0003_retire_job_embeddings"
branch_labels = None
depends_on = None

LEGACY_THREE_SOURCE_CHECK_SQL = (
    "source_site IN ('jobsdb', 'ctgoodjobs', 'offertoday')"
)

SOURCE_SITE_CONSTRAINTS: tuple[tuple[str, str], ...] = (
    ("crawl_dispatch_plans", "ck_crawl_dispatch_plans_source_site"),
    ("source_classifications", "ck_source_classification_source"),
    ("job_source_attribute_projections", "ck_job_source_attribute_projection_source"),
    ("job_source_classification_paths", "ck_job_source_classification_path_source"),
    ("job_source_employment_labels", "ck_job_source_employment_label_source"),
)


def _sql_literal(value: str | None) -> str:
    if value is None:
        return "NULL"
    return "'" + value.replace("'", "''") + "'"


def _emit_offline_upgrade_sql() -> None:
    op.execute(
        sa.text(
            "CREATE TABLE IF NOT EXISTS company_industries ("
            "code VARCHAR(64) PRIMARY KEY, "
            "parent_code VARCHAR(64) REFERENCES company_industries(code) ON DELETE RESTRICT, "
            "level INTEGER NOT NULL, "
            "name_en VARCHAR(160) NOT NULL, "
            "name_zh_hk VARCHAR(160) NOT NULL, "
            "sort_order INTEGER NOT NULL, "
            "CONSTRAINT ck_company_industries_level CHECK (level IN (1, 2)), "
            "CONSTRAINT ck_company_industries_parent_level CHECK ("
            "(level = 1 AND parent_code IS NULL) OR (level = 2 AND parent_code IS NOT NULL)"
            "))"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_company_industries_parent_code "
            "ON company_industries (parent_code)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_company_industries_level "
            "ON company_industries (level)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_company_industries_sort_order "
            "ON company_industries (sort_order)"
        )
    )

    for seed in COMPANY_INDUSTRY_SEEDS:
        op.execute(
            sa.text(
                "INSERT INTO company_industries "
                "(code, parent_code, level, name_en, name_zh_hk, sort_order) VALUES ("
                f"{_sql_literal(seed.code)}, "
                f"{_sql_literal(seed.parent_code)}, "
                f"{seed.level}, "
                f"{_sql_literal(seed.name_en)}, "
                f"{_sql_literal(seed.name_zh_hk)}, "
                f"{seed.sort_order}"
                ") ON CONFLICT (code) DO UPDATE SET "
                "parent_code = EXCLUDED.parent_code, "
                "level = EXCLUDED.level, "
                "name_en = EXCLUDED.name_en, "
                "name_zh_hk = EXCLUDED.name_zh_hk, "
                "sort_order = EXCLUDED.sort_order"
            )
        )

    op.execute(
        sa.text(
            "CREATE TABLE IF NOT EXISTS canonical_employers ("
            "id UUID PRIMARY KEY, "
            "canonical_name VARCHAR(255) NOT NULL, "
            "normalized_key VARCHAR(255) NOT NULL, "
            "employer_kind VARCHAR(16) NOT NULL DEFAULT 'direct', "
            "primary_industry_code VARCHAR(64) REFERENCES company_industries(code) ON DELETE SET NULL, "
            "industry_override_by_operator BOOLEAN NOT NULL DEFAULT false, "
            "employer_kind_override_by_operator BOOLEAN NOT NULL DEFAULT false, "
            "ai_description TEXT, "
            "ai_description_updated_at TIMESTAMPTZ, "
            "created_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "updated_at TIMESTAMPTZ NOT NULL DEFAULT now(), "
            "CONSTRAINT ck_canonical_employers_employer_kind CHECK (employer_kind IN ('direct', 'agency'))"
            ")"
        )
    )
    op.execute(
        sa.text(
            "CREATE UNIQUE INDEX IF NOT EXISTS ix_canonical_employers_normalized_key "
            "ON canonical_employers (normalized_key)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_canonical_employers_employer_kind "
            "ON canonical_employers (employer_kind)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_canonical_employers_primary_industry_code "
            "ON canonical_employers (primary_industry_code)"
        )
    )

    op.execute(
        sa.text(
            "ALTER TABLE companies ADD COLUMN IF NOT EXISTS canonical_employer_id UUID "
            "REFERENCES canonical_employers(id) ON DELETE SET NULL"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_companies_canonical_employer_id "
            "ON companies (canonical_employer_id)"
        )
    )

    op.execute(
        sa.text(
            "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS country_code VARCHAR(8) NOT NULL DEFAULT 'HK'"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS effective_salary_currency VARCHAR(10)"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS currency_inferred BOOLEAN NOT NULL DEFAULT false"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS normalized_monthly_salary_min INTEGER"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS normalized_monthly_salary_max INTEGER"
        )
    )
    op.execute(
        sa.text(
            "ALTER TABLE jobs ADD COLUMN IF NOT EXISTS salary_period VARCHAR(24)"
        )
    )
    op.execute(
        sa.text("ALTER TABLE jobs ALTER COLUMN salary_currency DROP DEFAULT")
    )
    op.execute(
        sa.text("CREATE INDEX IF NOT EXISTS ix_jobs_country_code ON jobs (country_code)")
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_jobs_effective_salary_currency "
            "ON jobs (effective_salary_currency)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_jobs_normalized_monthly_salary_min "
            "ON jobs (normalized_monthly_salary_min)"
        )
    )
    op.execute(
        sa.text(
            "CREATE INDEX IF NOT EXISTS ix_jobs_normalized_monthly_salary_max "
            "ON jobs (normalized_monthly_salary_max)"
        )
    )
    op.execute(
        sa.text(
            "UPDATE jobs SET country_code = 'SG' "
            "WHERE lower(source_site) = 'jobstreet_sg' "
            "AND (country_code IS NULL OR country_code = 'HK')"
        )
    )
    op.execute(sa.text("UPDATE jobs SET country_code = 'HK' WHERE country_code IS NULL"))

    for table_name, constraint_name in SOURCE_SITE_CONSTRAINTS:
        op.execute(
            sa.text(
                f"ALTER TABLE {table_name} DROP CONSTRAINT IF EXISTS {constraint_name}"
            )
        )
        op.execute(
            sa.text(
                f"ALTER TABLE {table_name} ADD CONSTRAINT {constraint_name} "
                f"CHECK ({SOURCE_SITE_CHECK_SQL})"
            )
        )


def _index_names(inspector: sa.Inspector, table_name: str) -> set[str]:
    return {
        str(idx["name"])
        for idx in inspector.get_indexes(table_name)
        if idx.get("name")
    }


def _coerce_optional_datetime(value: object) -> datetime | None:
    if value is None or isinstance(value, datetime):
        return value
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            return None
        try:
            return datetime.fromisoformat(cleaned.replace("Z", "+00:00"))
        except ValueError:
            return None
    return None


def _backfill_canonical_employers(bind: sa.Connection) -> None:
    inspector = sa.inspect(bind)
    company_cols = {col["name"] for col in inspector.get_columns("companies")}
    where_parts = ["canonical_employer_id IS NULL"]
    if "is_deleted" in company_cols:
        where_parts.append("is_deleted IS FALSE")
    order_clause = (
        "ORDER BY created_at ASC, id ASC"
        if "created_at" in company_cols
        else "ORDER BY id ASC"
    )
    companies_rows = list(
        bind.execute(
            sa.text(
                "SELECT id, company_id, name, industry, ai_description, "
                "ai_description_updated_at, canonical_employer_id "
                f"FROM companies WHERE {' AND '.join(where_parts)} "
                f"{order_clause}"
            )
        ).mappings()
    )
    if not companies_rows:
        return

    ce_table = CanonicalEmployer.__table__
    existing_by_key: dict[str, dict[str, object]] = {
        str(row["normalized_key"]): {
            "id": row["id"],
            "employer_kind": row["employer_kind"],
            "primary_industry_code": row["primary_industry_code"],
            "industry_override_by_operator": bool(row["industry_override_by_operator"]),
            "employer_kind_override_by_operator": bool(
                row["employer_kind_override_by_operator"]
            ),
            "ai_description": row["ai_description"],
            "ai_description_updated_at": row["ai_description_updated_at"],
        }
        for row in bind.execute(
            sa.select(
                ce_table.c.id,
                ce_table.c.normalized_key,
                ce_table.c.employer_kind,
                ce_table.c.primary_industry_code,
                ce_table.c.industry_override_by_operator,
                ce_table.c.employer_kind_override_by_operator,
                ce_table.c.ai_description,
                ce_table.c.ai_description_updated_at,
            )
        ).mappings()
    }
    seeded_codes = {
        row[0]
        for row in bind.execute(
            sa.select(CompanyIndustry.__table__.c.code)
        ).all()
    }
    now = datetime.now(UTC)

    companies_tbl = sa.table(
        "companies",
        sa.column("id", sa.UUID(as_uuid=True)),
        sa.column("canonical_employer_id", sa.UUID(as_uuid=True)),
    )

    for company_row in companies_rows:
        raw_name = str(company_row["name"] or "").strip()
        company_pk = (
            company_row["id"]
            if isinstance(company_row["id"], uuid.UUID)
            else uuid.UUID(str(company_row["id"]))
        )
        normalized_key = normalize_employer_name(raw_name) or f"company:{company_pk}"
        employer_kind = detect_agency_kind(raw_name, company_row["industry"])
        mapped_industry = map_source_industry_label_to_code(
            company_row["industry"],
            employer_kind=employer_kind,
        )
        if mapped_industry not in seeded_codes:
            mapped_industry = None

        existing = existing_by_key.get(normalized_key)
        sibling_ai_updated_at = _coerce_optional_datetime(
            company_row["ai_description_updated_at"]
        )
        if existing is None:
            canonical_id = uuid.uuid4()
            bind.execute(
                ce_table.insert().values(
                    id=canonical_id,
                    canonical_name=raw_name or normalized_key,
                    normalized_key=normalized_key,
                    employer_kind=employer_kind,
                    primary_industry_code=mapped_industry,
                    industry_override_by_operator=False,
                    employer_kind_override_by_operator=False,
                    ai_description=company_row["ai_description"],
                    ai_description_updated_at=sibling_ai_updated_at,
                    created_at=now,
                    updated_at=now,
                )
            )
            existing_by_key[normalized_key] = {
                "id": canonical_id,
                "employer_kind": employer_kind,
                "primary_industry_code": mapped_industry,
                "industry_override_by_operator": False,
                "employer_kind_override_by_operator": False,
                "ai_description": company_row["ai_description"],
                "ai_description_updated_at": sibling_ai_updated_at,
            }
        else:
            canonical_id = existing["id"]
            if not isinstance(canonical_id, uuid.UUID):
                canonical_id = uuid.UUID(str(canonical_id))
            updates: dict[str, object] = {}
            if not existing["ai_description"] and company_row["ai_description"]:
                updates["ai_description"] = company_row["ai_description"]
                updates["ai_description_updated_at"] = sibling_ai_updated_at
            if (
                not existing["employer_kind_override_by_operator"]
                and existing["employer_kind"] != "agency"
                and employer_kind == "agency"
            ):
                updates["employer_kind"] = "agency"
                if (
                    not existing["industry_override_by_operator"]
                    and existing["primary_industry_code"] is None
                    and mapped_industry is not None
                ):
                    updates["primary_industry_code"] = mapped_industry
            elif (
                not existing["industry_override_by_operator"]
                and existing["primary_industry_code"] is None
                and mapped_industry is not None
            ):
                updates["primary_industry_code"] = mapped_industry

            if updates:
                updates["updated_at"] = now
                bind.execute(
                    sa.update(ce_table)
                    .where(ce_table.c.id == canonical_id)
                    .values(**updates)
                )
                existing.update(updates)

        bind.execute(
            sa.update(companies_tbl)
            .where(companies_tbl.c.id == company_pk)
            .values(canonical_employer_id=canonical_id)
        )


def _backfill_jobs_country_and_salary(bind: sa.Connection) -> None:
    inspector = sa.inspect(bind)
    job_cols = {col["name"] for col in inspector.get_columns("jobs")}
    if "source_site" in job_cols and "country_code" in job_cols:
        bind.execute(
            sa.text(
                "UPDATE jobs SET country_code = 'SG' "
                "WHERE lower(source_site) = 'jobstreet_sg' "
                "AND (country_code IS NULL OR country_code = 'HK')"
            )
        )
    if "country_code" in job_cols:
        bind.execute(
            sa.text("UPDATE jobs SET country_code = 'HK' WHERE country_code IS NULL")
        )

    required_target_cols = {
        "effective_salary_currency",
        "currency_inferred",
        "normalized_monthly_salary_min",
        "normalized_monthly_salary_max",
        "salary_period",
    }
    if not required_target_cols.issubset(job_cols):
        return

    optional_input_cols = [
        col
        for col in (
            "salary_range",
            "salary_min",
            "salary_max",
            "salary_currency",
            "salary_period",
            "country_code",
            "source_site",
            "effective_salary_currency",
            "currency_inferred",
            "normalized_monthly_salary_min",
            "normalized_monthly_salary_max",
        )
        if col in job_cols
    ]
    select_list = ", ".join(["id", *optional_input_cols])
    rows = list(
        bind.execute(
            sa.text(
                f"SELECT {select_list} FROM jobs "
                "WHERE effective_salary_currency IS NULL "
                "OR (normalized_monthly_salary_min IS NULL "
                "AND normalized_monthly_salary_max IS NULL)"
            )
        ).mappings()
    )
    if not rows:
        return

    jobs_tbl = sa.table(
        "jobs",
        sa.column("id", sa.UUID(as_uuid=True)),
        sa.column("salary_period", sa.String(24)),
        sa.column("effective_salary_currency", sa.String(10)),
        sa.column("currency_inferred", sa.Boolean()),
        sa.column("normalized_monthly_salary_min", sa.Integer()),
        sa.column("normalized_monthly_salary_max", sa.Integer()),
    )

    for row in rows:
        salary_label = row.get("salary_range")
        salary_min = row.get("salary_min")
        salary_max = row.get("salary_max")
        salary_currency = row.get("salary_currency")
        if (
            salary_label is None
            and salary_min is None
            and salary_max is None
            and salary_currency is None
        ):
            continue
        projection = resolve_effective_salary_and_monthly(
            salary_label=salary_label if isinstance(salary_label, str) else None,
            salary_min=salary_min,
            salary_max=salary_max,
            salary_currency=salary_currency,
            salary_period=row.get("salary_period"),
            country_code=row.get("country_code"),
            source_site=row.get("source_site"),
        )
        new_eff_curr = (
            row.get("effective_salary_currency")
            if row.get("effective_salary_currency") is not None
            else projection.effective_salary_currency
        )
        new_inferred = (
            bool(row.get("currency_inferred"))
            if row.get("effective_salary_currency") is not None
            else projection.currency_inferred
        )
        new_period = row.get("salary_period") or projection.salary_period
        new_norm_min = (
            row.get("normalized_monthly_salary_min")
            if (
                row.get("normalized_monthly_salary_min") is not None
                or row.get("normalized_monthly_salary_max") is not None
            )
            else projection.normalized_monthly_salary_min
        )
        new_norm_max = (
            row.get("normalized_monthly_salary_max")
            if (
                row.get("normalized_monthly_salary_min") is not None
                or row.get("normalized_monthly_salary_max") is not None
            )
            else projection.normalized_monthly_salary_max
        )
        if (
            new_eff_curr == row.get("effective_salary_currency")
            and new_inferred == bool(row.get("currency_inferred"))
            and new_period == row.get("salary_period")
            and new_norm_min == row.get("normalized_monthly_salary_min")
            and new_norm_max == row.get("normalized_monthly_salary_max")
        ):
            continue
        job_pk = (
            row["id"] if isinstance(row["id"], uuid.UUID) else uuid.UUID(str(row["id"]))
        )
        bind.execute(
            sa.update(jobs_tbl)
            .where(jobs_tbl.c.id == job_pk)
            .values(
                salary_period=new_period,
                effective_salary_currency=new_eff_curr,
                currency_inferred=new_inferred,
                normalized_monthly_salary_min=new_norm_min,
                normalized_monthly_salary_max=new_norm_max,
            )
        )


def upgrade() -> None:
    if context.is_offline_mode():
        _emit_offline_upgrade_sql()
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)
    target_metadata = op.get_context().opts.get("target_metadata")

    has_companies = inspector.has_table("companies")
    has_jobs = inspector.has_table("jobs")
    should_manage_employer_tables = has_companies or (
        target_metadata is None or "canonical_employers" in target_metadata.tables
    )

    if should_manage_employer_tables:
        if not inspector.has_table("company_industries"):
            CompanyIndustry.__table__.create(bind=bind, checkfirst=True)
        reconcile_company_industry_taxonomy(bind)

        if not inspector.has_table("canonical_employers"):
            CanonicalEmployer.__table__.create(bind=bind, checkfirst=True)

    inspector = sa.inspect(bind)

    if has_companies:
        company_columns = {col["name"] for col in inspector.get_columns("companies")}
        if "canonical_employer_id" not in company_columns:
            op.add_column(
                "companies",
                sa.Column("canonical_employer_id", sa.UUID(as_uuid=True), nullable=True),
            )
            if bind.dialect.name == "postgresql":
                op.create_foreign_key(
                    "fk_companies_canonical_employer_id",
                    "companies",
                    "canonical_employers",
                    ["canonical_employer_id"],
                    ["id"],
                    ondelete="SET NULL",
                )
        if "ix_companies_canonical_employer_id" not in _index_names(inspector, "companies"):
            op.create_index(
                "ix_companies_canonical_employer_id",
                "companies",
                ["canonical_employer_id"],
            )
        if inspector.has_table("canonical_employers"):
            _backfill_canonical_employers(bind)

    if has_jobs:
        job_columns = {col["name"] for col in inspector.get_columns("jobs")}
        if "country_code" not in job_columns:
            op.add_column(
                "jobs",
                sa.Column(
                    "country_code",
                    sa.String(length=8),
                    nullable=False,
                    server_default=sa.text("'HK'"),
                ),
            )
        if "effective_salary_currency" not in job_columns:
            op.add_column(
                "jobs",
                sa.Column("effective_salary_currency", sa.String(length=10), nullable=True),
            )
        if "currency_inferred" not in job_columns:
            op.add_column(
                "jobs",
                sa.Column(
                    "currency_inferred",
                    sa.Boolean(),
                    nullable=False,
                    server_default=sa.false(),
                ),
            )
        if "normalized_monthly_salary_min" not in job_columns:
            op.add_column(
                "jobs",
                sa.Column("normalized_monthly_salary_min", sa.Integer(), nullable=True),
            )
        if "normalized_monthly_salary_max" not in job_columns:
            op.add_column(
                "jobs",
                sa.Column("normalized_monthly_salary_max", sa.Integer(), nullable=True),
            )
        if "salary_period" not in job_columns:
            op.add_column(
                "jobs",
                sa.Column("salary_period", sa.String(length=24), nullable=True),
            )

        if bind.dialect.name == "postgresql":
            op.alter_column(
                "jobs",
                "salary_currency",
                existing_type=sa.String(length=10),
                server_default=None,
                nullable=True,
            )

        job_indexes = _index_names(inspector, "jobs")
        for index_name, col_name in (
            ("ix_jobs_country_code", "country_code"),
            ("ix_jobs_effective_salary_currency", "effective_salary_currency"),
            ("ix_jobs_normalized_monthly_salary_min", "normalized_monthly_salary_min"),
            ("ix_jobs_normalized_monthly_salary_max", "normalized_monthly_salary_max"),
        ):
            if index_name not in job_indexes:
                op.create_index(index_name, "jobs", [col_name])

        _backfill_jobs_country_and_salary(bind)

    if bind.dialect.name == "postgresql":
        for table_name, constraint_name in SOURCE_SITE_CONSTRAINTS:
            if not inspector.has_table(table_name):
                continue
            op.execute(
                sa.text(
                    f"ALTER TABLE {table_name} DROP CONSTRAINT IF EXISTS {constraint_name}"
                )
            )
            op.create_check_constraint(
                constraint_name,
                table_name,
                SOURCE_SITE_CHECK_SQL,
            )


def downgrade() -> None:
    if context.is_offline_mode():
        for table_name, constraint_name in SOURCE_SITE_CONSTRAINTS:
            op.execute(
                sa.text(
                    f"ALTER TABLE {table_name} DROP CONSTRAINT IF EXISTS {constraint_name}"
                )
            )
            op.execute(
                sa.text(
                    f"ALTER TABLE {table_name} ADD CONSTRAINT {constraint_name} "
                    f"CHECK ({LEGACY_THREE_SOURCE_CHECK_SQL})"
                )
            )
        for index_name in (
            "ix_jobs_normalized_monthly_salary_max",
            "ix_jobs_normalized_monthly_salary_min",
            "ix_jobs_effective_salary_currency",
            "ix_jobs_country_code",
        ):
            op.execute(sa.text(f"DROP INDEX IF EXISTS {index_name}"))
        for col_name in (
            "salary_period",
            "normalized_monthly_salary_max",
            "normalized_monthly_salary_min",
            "currency_inferred",
            "effective_salary_currency",
            "country_code",
        ):
            op.execute(sa.text(f"ALTER TABLE jobs DROP COLUMN IF EXISTS {col_name}"))
        op.execute(sa.text("DROP INDEX IF EXISTS ix_companies_canonical_employer_id"))
        op.execute(
            sa.text("ALTER TABLE companies DROP COLUMN IF EXISTS canonical_employer_id")
        )
        op.execute(sa.text("DROP TABLE IF EXISTS canonical_employers"))
        op.execute(sa.text("DROP TABLE IF EXISTS company_industries"))
        return

    bind = op.get_bind()
    inspector = sa.inspect(bind)

    if bind.dialect.name == "postgresql":
        for table_name, constraint_name in SOURCE_SITE_CONSTRAINTS:
            if not inspector.has_table(table_name):
                continue
            op.execute(
                sa.text(
                    f"ALTER TABLE {table_name} DROP CONSTRAINT IF EXISTS {constraint_name}"
                )
            )
            op.create_check_constraint(
                constraint_name,
                table_name,
                LEGACY_THREE_SOURCE_CHECK_SQL,
            )

    if inspector.has_table("jobs"):
        job_indexes = _index_names(inspector, "jobs")
        for index_name in (
            "ix_jobs_normalized_monthly_salary_max",
            "ix_jobs_normalized_monthly_salary_min",
            "ix_jobs_effective_salary_currency",
            "ix_jobs_country_code",
        ):
            if index_name in job_indexes:
                op.drop_index(index_name, table_name="jobs")
        job_columns = {col["name"] for col in inspector.get_columns("jobs")}
        for col_name in (
            "salary_period",
            "normalized_monthly_salary_max",
            "normalized_monthly_salary_min",
            "currency_inferred",
            "effective_salary_currency",
            "country_code",
        ):
            if col_name in job_columns:
                op.drop_column("jobs", col_name)

    if inspector.has_table("companies"):
        company_indexes = _index_names(inspector, "companies")
        if "ix_companies_canonical_employer_id" in company_indexes:
            op.drop_index("ix_companies_canonical_employer_id", table_name="companies")
        company_columns = {col["name"] for col in inspector.get_columns("companies")}
        if "canonical_employer_id" in company_columns:
            if bind.dialect.name == "postgresql":
                op.execute(
                    sa.text(
                        "ALTER TABLE companies DROP CONSTRAINT IF EXISTS fk_companies_canonical_employer_id"
                    )
                )
            op.drop_column("companies", "canonical_employer_id")

    if inspector.has_table("canonical_employers"):
        op.drop_table("canonical_employers")
    if inspector.has_table("company_industries"):
        op.drop_table("company_industries")
