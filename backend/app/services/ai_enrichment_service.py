"""
AI Enrichment Service

Orchestrates unified job insight enrichment with batch processing.
"""

import asyncio
import json
import logging
from typing import Any, Callable, Dict, List, Optional
from uuid import UUID

from sqlalchemy.orm import Session, undefer

from app.ai.job_insight_extractor import JobInsightExtractor, get_job_insight_extractor
from app.ai.llm_client import LLMResponseFormatError, LLMUpstreamError, get_llm_status
from app.job_intelligence.current_taxonomies.enrichment import (
    CurrentSkillEnrichment,
)
from app.job_intelligence.enrichment_evidence import (
    JobEnrichmentEvidence,
)
from app.models.job import Job
from app.database import SessionLocal
from app.services.job_recommendation_service import JobRecommendationService
from app.services.job_role_mode import resolve_job_role_mode
from app.services.related_jobs_service import RelatedJobsService
from app.utils.time import utc_now

logger = logging.getLogger(__name__)


class AIEnrichmentService:
    """Orchestrates AI enrichment for jobs."""

    def __init__(self):
        self.insight_extractor = get_job_insight_extractor()
        self.batch_size = 10

    async def enrich_job(self, job: Job, db: Session) -> Dict[str, Any]:
        """Enrich a single job with one AI insight request."""
        results: Dict[str, Any] = {"job_id": str(job.id), "status": "success"}

        try:
            if not self._refresh_job_for_update(
                job, db, job_id=UUID(results["job_id"])
            ):
                db.rollback()
                return self._changed_evidence_result(results["job_id"])
            inspection = JobEnrichmentEvidence(db).inspect(job)
            if not inspection.supported or job.is_deleted:
                db.rollback()
                return {
                    "job_id": results["job_id"],
                    "status": "excluded",
                    "error": inspection.reason or "job_enrichment_not_supported",
                    "error_code": inspection.reason or "job_enrichment_not_supported",
                }
            enrichment_input = inspection.enrichment_input
            assert enrichment_input is not None
            role_mode = resolve_job_role_mode(
                title=job.title,
                source_subclassification_name=job.source_subclassification_name or "",
                source_classification_name=job.source_classification_name or "",
            )
            skill_enrichment = CurrentSkillEnrichment(db)
            skill_candidates = skill_enrichment.build_skill_prompt(
                role_mode=role_mode,
            )
            related_jobs_candidates = JobRecommendationService(db).recommend_for_job(
                job.id,
                limit=10,
            )
            title = job.title
            description = job.description or ""
            # Release the read lock before the provider so Source repair and
            # Manual intake can commit while generation is in flight.
            db.rollback()
            insight = await self.insight_extractor.extract(
                title=title,
                description=description,
                skill_taxonomy_candidates=skill_candidates,
                related_jobs_candidates=related_jobs_candidates,
            )
            # The service validates again so injected/test extractors cannot bypass
            # the transaction boundary's strict pre-mutation contract.
            JobInsightExtractor().validate_result(
                insight,
                skill_taxonomy_candidates=skill_candidates,
                related_jobs_candidates=related_jobs_candidates,
            )

            # Writers take the same lock. Keep it through the single publication
            # commit so comparison cannot race with a newer Source/Manual write.
            present = self._refresh_job_for_update(
                job, db, job_id=UUID(results["job_id"])
            )
            current_input = (
                JobEnrichmentEvidence(db).inspect(job).enrichment_input
                if present
                else None
            )
            if (
                not present
                or job.is_deleted
                or current_input is None
                or current_input.origin != enrichment_input.origin
                or current_input.input_fingerprint != enrichment_input.input_fingerprint
                or current_input.operator_authored_fields
                != enrichment_input.operator_authored_fields
            ):
                db.rollback()
                return self._changed_evidence_result(results["job_id"])

            llm_status = get_llm_status("jobs")
            extracted_skills = insight.get("skills") or []
            results["skills"] = {
                "skills": extracted_skills,
                "confidence": insight.get("confidence"),
            }

            model_provenance = self._model_provenance(llm_status)
            job.ai_enriched_at = utc_now()

            job.ai_summary = insight.get("summary")

            experience = insight.get("experience") or {}
            if not isinstance(experience, dict):
                experience = {}
            job.experience_level = experience.get("experience_level") or "not_specified"
            operator_fields = enrichment_input.operator_authored_fields
            extracted_min = experience.get("experience_min_years")
            extracted_max = experience.get("experience_max_years")
            if "experience_min_years" not in operator_fields:
                job.experience_min_years = extracted_min
            if "experience_max_years" not in operator_fields:
                job.experience_max_years = extracted_max
            job.experience_summary = experience.get("summary")
            job.experience_evidence = self._experience_evidence(
                experience.get("evidence"),
                extracted_min=extracted_min,
                extracted_max=extracted_max,
                job=job,
                operator_fields=operator_fields,
            )

            raw_confidence = insight.get("confidence")
            confidence = (
                float(raw_confidence)
                if isinstance(raw_confidence, (int, float))
                else None
            )
            results["skill_projection"] = skill_enrichment.replace_job_skills(
                job_id=job.id,
                extracted_skills=extracted_skills,
                confidence=confidence,
                provenance={
                    "method": "constrained-ai-extraction",
                    "model": model_provenance,
                    "job_evidence_hash": enrichment_input.input_fingerprint,
                },
                source="ai-extraction",
            )
            related_jobs = insight.get("related_jobs") or []
            RelatedJobsService(db).replace_snapshot(
                source_job_id=job.id,
                source_evidence_hash=enrichment_input.input_fingerprint,
                model_provenance=model_provenance,
                selections=related_jobs,
            )
            results["related_jobs"] = related_jobs
            if enrichment_input.origin == "manual" and job.manual_evidence is not None:
                job.manual_evidence.enriched_evidence_hash = (
                    enrichment_input.evidence.evidence_hash
                )
            db.commit()

        except LLMUpstreamError as e:
            logger.error(
                f"Enrichment upstream failure for job {results['job_id']}: {e}"
            )
            results["status"] = "error"
            error_text = str(e)
            if isinstance(e, LLMResponseFormatError):
                # Provide a stable, sanitized envelope preview for downstream parsing/tests,
                # without depending on provider-specific output structures.
                normalized_preview = None
                try:
                    payload = json.loads(getattr(e, "raw_response", "") or "")
                    if (
                        isinstance(payload, dict)
                        and isinstance(payload.get("response"), dict)
                        and "output" in payload["response"]
                    ):
                        payload["response"]["output"] = []
                        normalized_preview = json.dumps(payload, separators=(",", ":"))
                except Exception:
                    normalized_preview = None
                if normalized_preview:
                    error_text = f"{error_text} Normalized raw response preview: {normalized_preview}"
            results["error"] = error_text
            db.rollback()
        except Exception as e:
            logger.error(f"Enrichment failed for job {results['job_id']}: {e}")
            results["status"] = "error"
            results["error"] = str(e)
            db.rollback()

        return results

    @staticmethod
    def _refresh_job_for_update(job: Job, db: Session, *, job_id: UUID) -> bool:
        current = (
            db.query(Job)
            .options(undefer(Job.source_site), undefer(Job.source_job_id))
            .filter(Job.id == job_id)
            .populate_existing()
            .with_for_update(of=Job)
            .one_or_none()
        )
        if current is None:
            return False
        db.expire(job, ["manual_evidence", "employment_type_assignments"])
        return True

    @staticmethod
    def _changed_evidence_result(job_id: str) -> Dict[str, Any]:
        return {
            "job_id": job_id,
            "status": "error",
            "error_code": "job_evidence_changed",
            "error": "Job facts changed during AI generation. Retry to use the current facts.",
        }

    @staticmethod
    def _experience_evidence(
        raw_evidence: object,
        *,
        extracted_min: object,
        extracted_max: object,
        job: Job,
        operator_fields: frozenset[str],
    ) -> list[str] | None:
        if isinstance(raw_evidence, list):
            evidence = [str(item) for item in raw_evidence if str(item).strip()]
        elif raw_evidence is None:
            evidence = []
        else:
            evidence = [str(raw_evidence)]

        conflicts: list[str] = []
        for field, extracted in (
            ("experience_min_years", extracted_min),
            ("experience_max_years", extracted_max),
        ):
            if (
                field in operator_fields
                and extracted is not None
                and extracted != getattr(job, field)
            ):
                conflicts.append(
                    f"AI suggested {field}={extracted}; operator-authored value preserved"
                )
        return [*evidence, *conflicts] or None

    @staticmethod
    def _model_provenance(llm_status: Dict[str, Any]) -> dict[str, object]:
        values = {
            "provider": llm_status.get("active_provider"),
            "name": llm_status.get("active_model"),
        }
        return {
            key: value.strip()
            for key, value in values.items()
            if isinstance(value, str) and value.strip()
        }

    async def enrich_batch(
        self,
        job_ids: List[UUID],
        on_progress: Optional[Callable[[int, int], None]] = None,
    ) -> Dict[str, Any]:
        """Backward-compatible alias for enriching an explicit set of job IDs."""
        return await self.enrich_job_ids(job_ids, on_progress)

    async def enrich_job_ids(
        self,
        job_ids: List[UUID],
        on_progress: Optional[Callable[[int, int], None]] = None,
    ) -> Dict[str, Any]:
        """Enrich multiple jobs by ID."""
        db = SessionLocal()
        results: Dict[str, Any] = {
            "total": len(job_ids),
            "success": 0,
            "failed": 0,
            "jobs": [],
        }

        try:
            for i, job_id in enumerate(job_ids):
                job = db.query(Job).filter(Job.id == job_id).first()
                if job:
                    result = await self.enrich_job(job, db)
                    results["jobs"].append(result)
                    if result["status"] == "success":
                        results["success"] += 1
                    else:
                        results["failed"] += 1

                if on_progress:
                    on_progress(i + 1, len(job_ids))

                # Small delay between jobs
                await asyncio.sleep(0.5)

        finally:
            db.close()

        return results

    async def enrich_job_id(self, job_id: UUID) -> Dict[str, Any]:
        """Enrich a single job by ID using an isolated DB session."""
        db = SessionLocal()
        try:
            job = db.query(Job).filter(Job.id == job_id).first()
            if job is None:
                return {
                    "job_id": str(job_id),
                    "status": "error",
                    "error": "job not found",
                }
            return await self.enrich_job(job, db)
        finally:
            db.close()

    async def enrich_unenriched(
        self,
        limit: int = 100,
        on_progress: Optional[Callable[[int, int], None]] = None,
    ) -> Dict[str, Any]:
        """Enrich jobs that haven't been processed yet."""
        db = SessionLocal()

        try:
            jobs = (
                db.query(Job)
                .filter(
                    Job.ai_enriched_at.is_(None),
                    Job.is_deleted.is_(False),
                    Job.source_attribute_projection.has(),
                )
                .limit(limit)
                .all()
            )

            job_ids = [job.id for job in jobs]
        finally:
            db.close()

        return await self.enrich_batch(job_ids, on_progress)


_service: Optional[AIEnrichmentService] = None


def get_ai_enrichment_service() -> AIEnrichmentService:
    """Get singleton AIEnrichmentService instance."""
    global _service
    if _service is None:
        _service = AIEnrichmentService()
    return _service
