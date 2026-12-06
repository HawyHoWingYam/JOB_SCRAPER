"""AI helpers for Canonical Employer & company-level enrichment (ADR-0008, ADR-0012)."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import inspect as sa_inspect
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session
from sqlalchemy.orm.exc import NoResultFound

from app.ai.gateway import GatewayLLMClient, MockClient, run_structured_output
from app.ai.llm_client import get_llm_client
from app.ai.schemas import (
    CanonicalEmployerProfileOutput,
    normalize_company_description_text,
)
from app.data.company_industries import (
    COMPANY_INDUSTRY_CHILDREN_BY_PARENT,
    COMPANY_INDUSTRY_SEEDS,
    is_valid_industry_code,
    reconcile_company_industry_taxonomy,
)
from app.database import SessionLocal
from app.models import CanonicalEmployer, Company, CompanyIndustry, Job
from app.services.canonical_employer_service import (
    resolve_or_create_canonical_employer,
)
from app.utils.async_work import run_sync_step
from app.utils.company_descriptions import has_company_description
from app.utils.time import utc_now

logger = logging.getLogger(__name__)


def normalize_company_description(text: str) -> str:
    """Reject process narration and normalize final company description text."""
    return normalize_company_description_text(text)


@dataclass(frozen=True)
class _GeneratedEmployerProfile:
    """Internal container distinguishing structured extraction from legacy plain text."""

    profile: CanonicalEmployerProfileOutput
    structured: bool = True


def _format_industry_taxonomy_reference() -> str:
    """Render the curated 2-level Company Industry Taxonomy for the employer prompt."""
    lines: list[str] = []
    for seed in COMPANY_INDUSTRY_SEEDS:
        if seed.level != 1:
            continue
        children = COMPANY_INDUSTRY_CHILDREN_BY_PARENT.get(seed.code, ())
        child_codes = ", ".join(child.code for child in children)
        if child_codes:
            lines.append(f"- {seed.code} ({seed.name_en}): {child_codes}")
        else:
            lines.append(f"- {seed.code} ({seed.name_en})")
    return "\n".join(lines)


_INDUSTRY_TAXONOMY_PROMPT_BLOCK = _format_industry_taxonomy_reference()


def _table_exists(db: Session, table_name: str) -> bool:
    if not isinstance(db, Session):
        return False
    try:
        return bool(sa_inspect(db.connection()).has_table(table_name))
    except (SQLAlchemyError, AttributeError):
        return False


class CompanyEnrichmentService:
    """Enrich global ``CanonicalEmployer`` profiles once across linked Source companies."""

    def __init__(self, llm=None):
        self.llm = llm or get_llm_client("companies")

    async def enrich_company_description(
        self,
        company,
        db: Session,
        force: bool = False,
        web_search_enabled: bool = False,
        *,
        meilisearch_sync_buffer=None,
    ) -> dict:
        """Generate and persist employer intelligence for a Company and its CanonicalEmployer."""
        existing = await run_sync_step(self._existing_description, company, force, db)
        if existing is not None:
            return existing

        generated = await self._generate_company_profile(
            company,
            db,
            web_search_enabled=web_search_enabled,
        )
        if meilisearch_sync_buffer is not None:
            return await run_sync_step(
                self._publish_description,
                company,
                db,
                generated,
                meilisearch_sync_buffer=meilisearch_sync_buffer,
            )
        return await run_sync_step(self._publish_description, company, db, generated)

    async def enrich_canonical_employer(
        self,
        canonical_employer_id: UUID,
        db: Session,
        force: bool = False,
        web_search_enabled: bool = False,
    ) -> dict:
        """Enrich a ``CanonicalEmployer`` directly across all of its linked Source companies."""
        primary_company = await run_sync_step(
            self._load_primary_company_for_employer, db, canonical_employer_id
        )
        return await self.enrich_company_description(
            primary_company,
            db,
            force=force,
            web_search_enabled=web_search_enabled,
        )

    def _load_primary_company_for_employer(
        self, db: Session, canonical_employer_id: UUID
    ) -> Company:
        company = (
            db.query(Company)
            .filter(
                Company.canonical_employer_id == canonical_employer_id,
                Company.is_deleted.is_(False),
            )
            .order_by(Company.created_at.asc(), Company.id.asc())
            .first()
        )
        if company is None:
            raise NoResultFound(
                f"No active companies linked to CanonicalEmployer: {canonical_employer_id}"
            )
        return company

    def _existing_description(
        self,
        company,
        force: bool,
        db: Session | None = None,
        *,
        commit_mirror: bool = True,
    ):
        if self._has_ai_description(company) and not force:
            return {
                "company_id": str(company.id),
                "ai_description": company.ai_description,
            }

        # Reuse CanonicalEmployer enrichment across sibling Source companies without re-paying LLM.
        if (
            not force
            and db is not None
            and getattr(company, "canonical_employer_id", None) is not None
            and _table_exists(db, CanonicalEmployer.__tablename__)
        ):
            employer = db.get(CanonicalEmployer, company.canonical_employer_id)
            if employer is not None and has_company_description(employer.ai_description):
                company.ai_description = employer.ai_description
                company.ai_description_updated_at = (
                    employer.ai_description_updated_at or utc_now()
                )
                if commit_mirror:
                    db.commit()
                    db.refresh(company)
                    self._sync_linked_company_jobs_best_effort(db, [company.id])
                return {
                    "company_id": str(company.id),
                    "ai_description": company.ai_description,
                }
        return None

    def _ensure_seeded_industry(self, db: Session, code: str) -> str | None:
        if not is_valid_industry_code(code):
            return None
        if not _table_exists(db, CompanyIndustry.__tablename__):
            return None
        existing = db.get(CompanyIndustry, code)
        if existing is None:
            reconcile_company_industry_taxonomy(db)
            db.flush()
            existing = db.get(CompanyIndustry, code)
        return code if existing is not None else None

    def _stage_description(
        self,
        company,
        payload: str | CanonicalEmployerProfileOutput | _GeneratedEmployerProfile,
        db: Session | None = None,
    ) -> list[UUID]:
        if isinstance(payload, _GeneratedEmployerProfile):
            profile = payload.profile
            structured = payload.structured
        elif isinstance(payload, CanonicalEmployerProfileOutput):
            profile = payload
            structured = True
        else:
            normalized = normalize_company_description(str(payload))
            profile = CanonicalEmployerProfileOutput(ai_description=normalized)
            structured = False

        now = utc_now()
        description = profile.ai_description
        company.ai_description = description
        company.ai_description_updated_at = now
        linked_company_ids: list[UUID] = [company.id] if getattr(company, "id", None) else []

        if db is not None and _table_exists(db, CanonicalEmployer.__tablename__):
            employer = resolve_or_create_canonical_employer(
                db, company, auto_commit=False
            )
            if employer is not None:
                employer.ai_description = description
                employer.ai_description_updated_at = now
                employer.updated_at = now

                if structured:
                    if not employer.employer_kind_override_by_operator:
                        employer.employer_kind = profile.employer_kind
                    if (
                        not employer.industry_override_by_operator
                        and profile.primary_industry_code
                        and is_valid_industry_code(profile.primary_industry_code)
                    ):
                        seeded_code = self._ensure_seeded_industry(
                            db, profile.primary_industry_code
                        )
                        if seeded_code is not None:
                            employer.primary_industry_code = seeded_code

                siblings = (
                    db.query(Company)
                    .filter(
                        Company.canonical_employer_id == employer.id,
                        Company.is_deleted.is_(False),
                    )
                    .all()
                )
                seen_ids = set(linked_company_ids)
                for sibling in siblings:
                    sibling.ai_description = description
                    sibling.ai_description_updated_at = now
                    if sibling.id not in seen_ids:
                        seen_ids.add(sibling.id)
                        linked_company_ids.append(sibling.id)

        return linked_company_ids

    def _publish_description(
        self, company, db, payload, *, meilisearch_sync_buffer=None
    ):
        linked_ids = self._stage_description(company, payload, db=db)
        db.commit()
        db.refresh(company)
        if meilisearch_sync_buffer is not None:
            self._enqueue_linked_company_jobs_to_buffer(
                db, linked_ids, meilisearch_sync_buffer
            )
        else:
            self._sync_linked_company_jobs_best_effort(db, linked_ids)
        return {
            "company_id": str(company.id),
            "ai_description": company.ai_description,
        }

    def _enqueue_linked_company_jobs_to_buffer(
        self,
        db: Session,
        company_ids: list[UUID],
        meilisearch_sync_buffer,
    ) -> None:
        if not company_ids or not _table_exists(db, Job.__tablename__):
            return
        rows = (
            db.query(Job.id)
            .filter(
                Job.company_id.in_(company_ids),
                Job.is_deleted.is_(False),
            )
            .all()
        )
        for (job_id,) in rows:
            meilisearch_sync_buffer.add(job_id)

    def _sync_linked_company_jobs_best_effort(
        self, db: Session, company_ids: list[UUID]
    ) -> None:
        if not company_ids:
            return
        try:
            from app.search.meilisearch_service import sync_company_jobs_best_effort
        except ImportError:
            return
        for cid in company_ids:
            try:
                sync_company_jobs_best_effort(db, cid)
            except Exception as exc:  # noqa: BLE001
                logger.warning(
                    "Best-effort Meilisearch sync failed for company %s: %s",
                    cid,
                    exc,
                )

    def _load_company(self, db, company_id):
        company = (
            db.query(Company)
            .filter(
                Company.id == company_id,
                Company.is_deleted.is_(False),
            )
            .first()
        )
        if company is None:
            raise NoResultFound(f"Company not found for enrichment: {company_id}")
        return company

    async def enrich_company_id(
        self,
        company_id,
        force: bool = False,
        web_search_enabled: bool = False,
        *,
        meilisearch_sync_buffer=None,
    ) -> dict:
        """Generate employer enrichment using an isolated DB session."""
        db = SessionLocal()
        try:
            company = await run_sync_step(self._load_company, db, company_id)
            if meilisearch_sync_buffer is not None:
                return await self.enrich_company_description(
                    company,
                    db,
                    force=force,
                    web_search_enabled=web_search_enabled,
                    meilisearch_sync_buffer=meilisearch_sync_buffer,
                )
            return await self.enrich_company_description(
                company,
                db,
                force=force,
                web_search_enabled=web_search_enabled,
            )
        finally:
            await run_sync_step(db.close)

    async def enrich_company_descriptions(
        self,
        companies,
        db: Session,
        force: bool = False,
        web_search_enabled: bool = False,
        *,
        meilisearch_sync_buffer=None,
    ) -> dict:
        """Generate and persist employer intelligence for a batch of companies."""
        enriched_companies = []
        enriched_canonical_ids: set[UUID] = set()
        all_linked_ids: list[UUID] = []
        seen_linked_ids: set[UUID] = set()
        try:
            for company in companies:
                canonical_id = getattr(company, "canonical_employer_id", None)
                if canonical_id is not None and canonical_id in enriched_canonical_ids:
                    enriched_companies.append(company)
                    continue
                had_description = self._has_ai_description(company)
                existing = await run_sync_step(
                    self._existing_description,
                    company,
                    force,
                    db,
                    commit_mirror=False,
                )
                if existing is not None:
                    if not had_description:
                        enriched_companies.append(company)
                        if (
                            getattr(company, "id", None)
                            and company.id not in seen_linked_ids
                        ):
                            seen_linked_ids.add(company.id)
                            all_linked_ids.append(company.id)
                    continue
                generated = await self._generate_company_profile(
                    company,
                    db,
                    web_search_enabled=web_search_enabled,
                )
                linked_ids = await run_sync_step(
                    self._stage_description, company, generated, db
                )
                resolved_ce_id = getattr(company, "canonical_employer_id", None)
                if resolved_ce_id is not None:
                    enriched_canonical_ids.add(resolved_ce_id)
                for cid in linked_ids:
                    if cid not in seen_linked_ids:
                        seen_linked_ids.add(cid)
                        all_linked_ids.append(cid)
                enriched_companies.append(company)
            return await run_sync_step(
                self._publish_batch,
                enriched_companies,
                db,
                all_linked_ids,
                meilisearch_sync_buffer=meilisearch_sync_buffer,
            )
        except Exception:
            await run_sync_step(db.rollback)
            raise

    def _publish_batch(
        self,
        enriched_companies,
        db,
        linked_company_ids: list[UUID] | None = None,
        *,
        meilisearch_sync_buffer=None,
    ):
        if enriched_companies:
            db.commit()
        for company in enriched_companies:
            db.refresh(company)
        target_company_ids = (
            linked_company_ids
            if linked_company_ids is not None
            else [c.id for c in enriched_companies if getattr(c, "id", None)]
        )
        if meilisearch_sync_buffer is not None:
            self._enqueue_linked_company_jobs_to_buffer(
                db, target_company_ids, meilisearch_sync_buffer
            )
        else:
            self._sync_linked_company_jobs_best_effort(db, target_company_ids)

        return {
            "processed_count": len(enriched_companies),
            "companies": [
                {
                    "company_id": str(company.id),
                    "ai_description": company.ai_description,
                }
                for company in enriched_companies
            ],
        }

    def _has_ai_description(self, company) -> bool:
        """Return whether the company already has a usable AI description."""
        return has_company_description(company.ai_description)

    async def _generate_company_description(
        self,
        company,
        db: Session,
        *,
        web_search_enabled: bool = False,
    ) -> str:
        """Backward-compatible text-only helper returning normalized ai_description."""
        generated = await self._generate_company_profile(
            company, db, web_search_enabled=web_search_enabled
        )
        return generated.profile.ai_description

    async def _generate_company_profile(
        self,
        company,
        db: Session,
        *,
        web_search_enabled: bool = False,
    ) -> _GeneratedEmployerProfile:
        """Generate structured CanonicalEmployer profile with legacy generate() fallback."""
        prompt = await run_sync_step(
            self._prepare_company_prompt, company, db, web_search_enabled
        )

        if isinstance(self.llm, GatewayLLMClient):
            profile = await run_structured_output(
                CanonicalEmployerProfileOutput,
                prompt,
                client=self.llm,
                max_retries=2,
                web_search=web_search_enabled,
                temperature=0.0,
            )
            return _GeneratedEmployerProfile(profile=profile, structured=True)

        if isinstance(self.llm, MockClient) or callable(
            getattr(self.llm, "generate_json", None)
        ):
            profile = await run_structured_output(
                CanonicalEmployerProfileOutput,
                prompt,
                client=self.llm,
                max_retries=0,
                web_search=web_search_enabled,
            )
            return _GeneratedEmployerProfile(profile=profile, structured=True)

        # Graceful fallback for legacy test mocks implementing only llm.generate(...)
        raw_text = await self.llm.generate(prompt, web_search=web_search_enabled)
        stripped = str(raw_text or "").strip()
        if stripped.startswith("{") and stripped.endswith("}"):
            try:
                parsed_json = json.loads(stripped)
                if isinstance(parsed_json, dict) and "ai_description" in parsed_json:
                    profile = CanonicalEmployerProfileOutput.model_validate(parsed_json)
                    return _GeneratedEmployerProfile(profile=profile, structured=True)
            except (json.JSONDecodeError, ValueError):
                pass
        normalized = normalize_company_description(raw_text)
        return _GeneratedEmployerProfile(
            profile=CanonicalEmployerProfileOutput(ai_description=normalized),
            structured=False,
        )

    def _load_linked_companies(self, company: Company, db: Session) -> list[Company]:
        canonical_id = getattr(company, "canonical_employer_id", None)
        if canonical_id is None or not _table_exists(db, CanonicalEmployer.__tablename__):
            return [company]
        siblings = (
            db.query(Company)
            .filter(
                Company.canonical_employer_id == canonical_id,
                Company.is_deleted.is_(False),
            )
            .order_by(Company.created_at.asc(), Company.id.asc())
            .all()
        )
        if not siblings:
            return [company]
        if all(s.id != company.id for s in siblings):
            siblings.insert(0, company)
        return siblings

    def _prepare_company_prompt(self, company, db, web_search_enabled):
        linked_companies = self._load_linked_companies(company, db)
        company_ids = [c.id for c in linked_companies if getattr(c, "id", None)]
        if not company_ids:
            company_ids = [company.id]

        jobs = (
            db.query(Job)
            .filter(
                Job.company_id.in_(company_ids),
                Job.is_deleted.is_(False),
            )
            .order_by(
                Job.posted_date.desc(),
                Job.created_at.desc(),
                Job.id.desc(),
            )
            .limit(5)
            .all()
        )

        return self._build_company_prompt(
            company,
            jobs,
            allow_web_search=web_search_enabled,
            linked_companies=linked_companies,
        )

    @staticmethod
    def build_batch_system_prompt(*, allow_web_search: bool = False) -> str:
        """Return static Canonical Employer schema + industry taxonomy instructions for caching."""
        search_guidance = (
            "Search the web first for current public information about the company.\n"
            if allow_web_search
            else "Use only the provided company metadata and recent hiring signals.\n"
        )
        return (
            "Analyze the Canonical Employer and return JSON only with fields:\n"
            '- "ai_description": short factual company description in 2-4 sentences. '
            "Do not describe your search process or say that you are checking sources. Do not invent facts.\n"
            '- "employer_kind": "agency" if this organization is a recruitment/staffing/headhunting agency '
            'hiring on behalf of third-party clients, otherwise "direct".\n'
            '- "primary_industry_code": the single best matching Level-2 (or Level-1) code from the '
            "Company Industry Taxonomy below, or null if truly indeterminate.\n"
            '- "confidence": float between 0.0 and 1.0.\n\n'
            f"{search_guidance}"
            "If search results are sparse, stay conservative and only state what is supported.\n\n"
            "Allowed Company Industry Taxonomy codes (prefer Level-2 codes when supported):\n"
            f"{_INDUSTRY_TAXONOMY_PROMPT_BLOCK}\n"
        )

    def build_batch_user_prompt(self, company, db: Session) -> str:
        """Build the per-employer dynamic prompt slice paired with build_batch_system_prompt."""
        linked_companies = self._load_linked_companies(company, db)
        company_ids = [c.id for c in linked_companies if getattr(c, "id", None)]
        if not company_ids:
            company_ids = [company.id]

        jobs = (
            db.query(Job)
            .filter(
                Job.company_id.in_(company_ids),
                Job.is_deleted.is_(False),
            )
            .order_by(
                Job.posted_date.desc(),
                Job.created_at.desc(),
                Job.id.desc(),
            )
            .limit(5)
            .all()
        )
        cohort = linked_companies or [company]
        websites: list[str] = []
        source_industry_labels: list[str] = []
        locations: list[str] = []
        names: list[str] = []
        for item in cohort:
            name = str(getattr(item, "name", None) or "").strip()
            if name and name not in names:
                names.append(name)
            website = str(getattr(item, "website", None) or "").strip()
            if website and website not in websites:
                websites.append(website)
            ind = str(getattr(item, "industry", None) or "").strip()
            if ind and ind not in source_industry_labels:
                source_industry_labels.append(ind)
            loc = str(getattr(item, "location", None) or "").strip()
            if loc and loc not in locations:
                locations.append(loc)

        job_lines = []
        for job in jobs:
            description = (job.description or "").strip()
            if len(description) > 280:
                description = f"{description[:280]}..."
            taxonomy_path = job.source_classification_name or "Unknown"
            job_lines.append(
                f"- {job.title} | taxonomy: {taxonomy_path} | {description or 'No description'}"
            )
        jobs_context = "\n".join(job_lines) if job_lines else "- No recent jobs available"
        return (
            f"Company name(s): {', '.join(names) or company.name}\n"
            f"Website(s): {', '.join(websites) or 'Unknown'}\n"
            f"Source Industry Labels: {', '.join(source_industry_labels) or 'Unknown'}\n"
            f"Location(s): {', '.join(locations) or 'Unknown'}\n"
            f"Recent jobs:\n{jobs_context}\n"
        )

    def _build_company_prompt(
        self,
        company,
        jobs: list[Job],
        *,
        allow_web_search: bool,
        linked_companies: list[Company] | None = None,
    ) -> str:
        """Build a structured Canonical Employer enrichment prompt."""
        cohort = linked_companies or [company]

        websites: list[str] = []
        source_industry_labels: list[str] = []
        locations: list[str] = []
        names: list[str] = []
        for item in cohort:
            name = str(getattr(item, "name", None) or "").strip()
            if name and name not in names:
                names.append(name)
            website = str(getattr(item, "website", None) or "").strip()
            if website and website not in websites:
                websites.append(website)
            ind = str(getattr(item, "industry", None) or "").strip()
            if ind and ind not in source_industry_labels:
                source_industry_labels.append(ind)
            loc = str(getattr(item, "location", None) or "").strip()
            if loc and loc not in locations:
                locations.append(loc)

        job_lines = []
        for job in jobs:
            description = (job.description or "").strip()
            if len(description) > 280:
                description = f"{description[:280]}..."
            taxonomy_path = job.source_classification_name or "Unknown"
            job_lines.append(
                f"- {job.title} | taxonomy: {taxonomy_path} | {description or 'No description'}"
            )

        jobs_context = "\n".join(job_lines) if job_lines else "- No recent jobs available"
        search_guidance = (
            "Search the web first for current public information about the company.\n"
            if allow_web_search
            else "Use only the provided company metadata and recent hiring signals.\n"
        )
        return (
            "Analyze this Canonical Employer and return JSON with fields:\n"
            '- "ai_description": short factual company description in 2-4 sentences. '
            "Do not describe your search process or say that you are checking sources. Do not invent facts.\n"
            '- "employer_kind": "agency" if this organization is a recruitment/staffing/headhunting agency '
            'hiring on behalf of third-party clients, otherwise "direct".\n'
            '- "primary_industry_code": the single best matching Level-2 (or Level-1) code from the '
            "Company Industry Taxonomy below, or null if truly indeterminate.\n"
            '- "confidence": float between 0.0 and 1.0.\n\n'
            f"{search_guidance}"
            "If search results are sparse, stay conservative and only state what is supported.\n\n"
            f"Company name(s): {', '.join(names) or company.name}\n"
            f"Website(s): {', '.join(websites) or 'Unknown'}\n"
            f"Source Industry Labels: {', '.join(source_industry_labels) or 'Unknown'}\n"
            f"Location(s): {', '.join(locations) or 'Unknown'}\n"
            f"Recent jobs:\n{jobs_context}\n\n"
            "Allowed Company Industry Taxonomy codes (prefer Level-2 codes when supported):\n"
            f"{_INDUSTRY_TAXONOMY_PROMPT_BLOCK}\n"
        )
