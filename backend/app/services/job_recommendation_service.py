from __future__ import annotations

from datetime import UTC, datetime
import re
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import undefer

from app.job_intelligence.product_read_model import JobIntelligenceProductReadModel
from app.models.company import Company
from app.models.job import Job
from app.models.job_embedding import JobEmbedding
from app.search.embedding_contract import EMBEDDING_DOCUMENT_CONTRACT
from app.utils.time import posted_date_sort_key


def _tokenize(value: str | None) -> set[str]:
    return {
        token for token in re.split(r"[^a-z0-9]+", str(value or "").lower()) if token
    }


def _cosine_similarity(lhs: list[float], rhs: list[float]) -> float:
    numerator = sum(left * right for left, right in zip(lhs, rhs))
    lhs_magnitude = sum(value * value for value in lhs) ** 0.5
    rhs_magnitude = sum(value * value for value in rhs) ** 0.5
    if lhs_magnitude == 0 or rhs_magnitude == 0:
        return 0.0
    return numerator / (lhs_magnitude * rhs_magnitude)


def _freshness_score(posted_date) -> float:
    if posted_date is None:
        return 0.0
    if posted_date.tzinfo is None:
        posted_date = posted_date.replace(tzinfo=UTC)
    age_days = max(0, (datetime.now(UTC) - posted_date).days)
    if age_days <= 7:
        return 1.0
    if age_days <= 30:
        return 0.7
    if age_days <= 90:
        return 0.4
    return 0.0


def _skill_overlap_score(source_skills: set[str], candidate_skills: set[str]) -> float:
    if not source_skills or not candidate_skills:
        return 0.0
    return len(source_skills & candidate_skills) / len(source_skills)


def _combined_score(
    semantic_score: float,
    skill_overlap_score: float,
    freshness_score: float,
) -> float:
    return (
        (semantic_score * 0.80)
        + (skill_overlap_score * 0.15)
        + (freshness_score * 0.05)
    )


def _normalized_governed_skill_names(state: object) -> set[str]:
    if not isinstance(state, dict):
        return set()
    names = state.get("governed_skill_names")
    if not isinstance(names, (list, tuple)):
        return set()
    return {normalized for name in names if (normalized := str(name).strip().lower())}


def _recommendation_sort_key(
    entry: tuple[float, float, float, Job, Company | None],
) -> tuple[object, ...]:
    job = entry[3]
    return (
        entry[0],
        entry[1],
        entry[2],
        posted_date_sort_key(getattr(job, "posted_date", None)),
        getattr(job, "title", "") or "",
        str(getattr(job, "id", "")),
    )


def _candidate_title_slot_count(rows: list[tuple[Job, Company | None, JobEmbedding]]) -> int:
    """Count the slots that title de-duplication can publish from candidate rows."""
    seen_titles: set[str] = set()
    blank_title_count = 0
    for job, _company, _embedding in rows:
        title_normalized = (getattr(job, "title", "") or "").strip().lower()
        if title_normalized:
            seen_titles.add(title_normalized)
        else:
            # The publication loop intentionally keeps blank titles because
            # there is no reliable identity to use for de-duplication.
            blank_title_count += 1
    return len(seen_titles) + blank_title_count


class JobRecommendationService:
    INITIAL_CANDIDATE_WINDOW = 50
    MAX_CANDIDATE_SCAN = 500

    def __init__(self, db):
        self.db = db

    def recommend_for_job(self, job_id: UUID, *, limit: int = 5) -> list[dict]:
        if limit <= 0:
            return []

        source_job = self._load_job(job_id)
        if source_job is None:
            raise ValueError(f"Job not found: {job_id}")

        source_embedding = self._load_embedding(job_id)
        if source_embedding is None:
            return []

        source_vector = list(source_embedding.embedding)
        candidate_window = max(limit * 10, self.INITIAL_CANDIDATE_WINDOW)
        max_candidate_scan = max(
            candidate_window,
            min(candidate_window * 4, self.MAX_CANDIDATE_SCAN),
        )
        candidate_rows: list[tuple[Job, Company | None, JobEmbedding]] = []
        candidate_offset = 0
        while candidate_offset < max_candidate_scan:
            batch_limit = min(candidate_window, max_candidate_scan - candidate_offset)
            batch = list(
                self._load_top_candidates(
                    job_id,
                    source_vector,
                    batch_limit,
                    offset=candidate_offset,
                )
            )
            if not batch:
                break
            candidate_rows.extend(batch)
            candidate_offset += len(batch)
            if (
                len(batch) < batch_limit
                or _candidate_title_slot_count(candidate_rows) >= limit
            ):
                break

        projection_job_ids = [
            source_job.id,
            *(job.id for job, _company, _embedding in candidate_rows),
        ]
        product_reads = JobIntelligenceProductReadModel(self.db)
        employment_states = product_reads.get_employment_type_states(projection_job_ids)
        skill_states = product_reads.get_governed_skill_name_states(projection_job_ids)
        source_skills = _normalized_governed_skill_names(skill_states[source_job.id])

        ranked: list[tuple[float, float, float, Job, Company | None]] = []
        for job, company, embedding_row in candidate_rows:
            candidate_skills = _normalized_governed_skill_names(skill_states[job.id])
            semantic_score = _cosine_similarity(
                source_vector, list(embedding_row.embedding)
            )
            skill_overlap_score = _skill_overlap_score(source_skills, candidate_skills)
            freshness_score = _freshness_score(getattr(job, "posted_date", None))
            combined_score = _combined_score(
                semantic_score,
                skill_overlap_score,
                freshness_score,
            )
            ranked.append(
                (
                    combined_score,
                    semantic_score,
                    freshness_score,
                    job,
                    company,
                )
            )

        ranked.sort(key=_recommendation_sort_key, reverse=True)

        # Deduplicate by title (case-insensitive), keeping the highest-scored entry
        seen_titles: set[str] = set()
        deduped: list[tuple[float, float, float, Job, Company | None]] = []
        for entry in ranked:
            title_normalized = (getattr(entry[3], "title", "") or "").strip().lower()
            if title_normalized and title_normalized in seen_titles:
                continue
            if title_normalized:
                seen_titles.add(title_normalized)
            deduped.append(entry)

        recommendations = []
        for combined_score, semantic_score, freshness_score, job, company in deduped[
            :limit
        ]:
            candidate_skills = _normalized_governed_skill_names(skill_states[job.id])
            employment_state = employment_states[job.id]
            skill_state = skill_states[job.id]
            recommendations.append(
                {
                    "id": job.id,
                    "job_id": job.job_id,
                    "origin": "manual_entry"
                    if job.source_site == "manual"
                    else job.source_site,
                    "title": job.title,
                    "company_name": company.name
                    if company
                    else getattr(job, "company_name", None),
                    "location": job.location,
                    "employment_types": employment_state["employment_types"],
                    "posted_date": job.posted_date.isoformat()
                    if job.posted_date
                    else None,
                    "job_intelligence_availability": {
                        "source_attributes": employment_state[
                            "source_attributes_availability"
                        ],
                        "skills": skill_state["skills_availability"],
                    },
                    "semantic_score": round(semantic_score, 4),
                    "skill_overlap_score": round(
                        _skill_overlap_score(source_skills, candidate_skills), 4
                    ),
                    "freshness_score": round(freshness_score, 4),
                    "combined_score": round(combined_score, 4),
                }
            )

        return recommendations

    def _load_job(self, job_id: UUID) -> Job | None:
        return (
            self.db.query(Job)
            .filter(Job.id == job_id, Job.is_deleted.is_(False))
            .one_or_none()
        )

    def _load_embedding(self, job_id: UUID) -> JobEmbedding | None:
        return (
            self.db.query(JobEmbedding)
            .filter(
                JobEmbedding.job_id == job_id,
                JobEmbedding.document_contract == EMBEDDING_DOCUMENT_CONTRACT,
            )
            .one_or_none()
        )

    def _load_top_candidates(
        self,
        excluded_job_id: UUID,
        source_vector: list[float],
        top_n: int,
        *,
        offset: int = 0,
    ):
        """Return a bounded candidate page ordered by cosine similarity."""
        stmt = (
            select(Job, Company, JobEmbedding)
            .join(Company, Company.id == Job.company_id)
            .join(
                JobEmbedding,
                (JobEmbedding.job_id == Job.id)
                & (JobEmbedding.document_contract == EMBEDDING_DOCUMENT_CONTRACT),
            )
            .options(undefer(Job.source_site))
            .filter(Job.id != excluded_job_id, Job.is_deleted.is_(False))
            .order_by(
                JobEmbedding.embedding.cosine_distance(source_vector),
                # The Python ranking reverses the complete tie-break tuple;
                # keep the bounded SQL candidate window on the same side of
                # an equal-distance Job-ID tie.
                Job.id.desc(),
            )
            .limit(top_n)
            .offset(offset)
        )
        return self.db.execute(stmt).unique().all()
