"""Read exclusion group facts without materializing unused Job membership."""

from typing import NotRequired, TypedDict

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models.enrichment_run import EnrichmentRunItem
from app.models.job import Job
from app.models.source_job_attributes import (
    JobSourceClassificationPath,
    JobSourceClassificationPathNode,
)


class ExcludedDetail(TypedDict):
    source_classification_id: str | None
    source_classification_name: str | None
    count: int
    reason: str
    job_ids: NotRequired[list[str]]


def derive_excluded_summary(
    db: Session, run_ids: list[str]
) -> dict[str, list[ExcludedDetail]]:
    """Aggregate raw facts in SQL, then merge with legacy Python normalization.

    A path without a position-zero node is not an authoritative root. Unicode
    whitespace and independently empty root fields use the existing str.strip
    fallback rules. Transfer size follows distinct raw groups, not item count.
    """
    if not run_ids:
        return {}

    excluded_jobs = db.query(EnrichmentRunItem.job_id).filter(
        EnrichmentRunItem.run_id.in_(run_ids),
        EnrichmentRunItem.status == "excluded",
    )
    ranked_roots = (
        db.query(
            JobSourceClassificationPath.job_id.label("job_id"),
            JobSourceClassificationPathNode.source_classification_id.label("root_id"),
            JobSourceClassificationPathNode.label.label("root_name"),
            func.row_number()
            .over(
                partition_by=JobSourceClassificationPath.job_id,
                order_by=(
                    JobSourceClassificationPath.source_order.asc(),
                    JobSourceClassificationPath.id.asc(),
                ),
            )
            .label("root_order"),
        )
        .join(
            JobSourceClassificationPathNode,
            JobSourceClassificationPathNode.path_id == JobSourceClassificationPath.id,
        )
        .filter(
            JobSourceClassificationPath.job_id.in_(excluded_jobs),
            JobSourceClassificationPathNode.source_position == 0,
        )
        .subquery()
    )
    first_roots = (
        db.query(
            ranked_roots.c.job_id,
            ranked_roots.c.root_id,
            ranked_roots.c.root_name,
        )
        .filter(ranked_roots.c.root_order == 1)
        .subquery()
    )
    ordered_items = (
        db.query(
            EnrichmentRunItem.run_id.label("run_id"),
            first_roots.c.root_id,
            first_roots.c.root_name,
            Job.source_classification_id.label("source_id"),
            Job.source_classification_name.label("source_name"),
            EnrichmentRunItem.error_message.label("reason"),
            func.row_number()
            .over(
                partition_by=EnrichmentRunItem.run_id,
                order_by=(EnrichmentRunItem.position.asc(), EnrichmentRunItem.id.asc()),
            )
            .label("item_order"),
        )
        .join(Job, Job.id == EnrichmentRunItem.job_id)
        .outerjoin(first_roots, first_roots.c.job_id == Job.id)
        .filter(
            EnrichmentRunItem.run_id.in_(run_ids),
            EnrichmentRunItem.status == "excluded",
        )
        .subquery()
    )
    facts = [
        ordered_items.c.run_id,
        ordered_items.c.root_id,
        ordered_items.c.root_name,
        ordered_items.c.source_id,
        ordered_items.c.source_name,
        ordered_items.c.reason,
    ]
    rows = (
        db.query(*facts, func.count(), func.min(ordered_items.c.item_order))
        .group_by(*facts)
        .order_by(ordered_items.c.run_id.asc(), func.min(ordered_items.c.item_order))
        .all()
    )
    grouped: dict[tuple[str, str | None, str | None, str], ExcludedDetail] = {}
    for (
        run_id,
        root_id,
        root_name,
        source_id,
        source_name,
        error,
        count,
        _order,
    ) in rows:
        normalized_id = (
            (str(root_id).strip() if root_id is not None else None)
            or (str(source_id).strip() if source_id is not None else None)
            or None
        )
        normalized_name = (
            (str(root_name).strip() if root_name is not None else None)
            or (str(source_name).strip() if source_name is not None else None)
            or None
        )
        reason = str(error or "job_enrichment_not_supported")
        key = (str(run_id), normalized_id, normalized_name, reason)
        group = grouped.setdefault(
            key,
            {
                "source_classification_id": normalized_id,
                "source_classification_name": normalized_name,
                "count": 0,
                "reason": reason,
            },
        )
        group["count"] += int(count)

    details: dict[str, list[ExcludedDetail]] = {}
    for (run_id, _source_id, _source_name, _reason), detail in grouped.items():
        details.setdefault(run_id, []).append(detail)
    return details
