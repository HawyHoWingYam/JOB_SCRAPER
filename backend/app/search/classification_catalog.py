"""Deterministic retained classification evidence for catalog readers."""

from sqlalchemy import func
from sqlalchemy.orm import Query, Session

from app.models import Job
from app.models.source_job_attributes import (
    JobSourceClassificationPath,
    JobSourceClassificationPathNode,
)


def source_classification_catalog_query(db: Session) -> Query:
    """Return complete representative paths as ordered columns, without ORM loads."""
    catalog_order = (
        JobSourceClassificationPath.source_site,
        JobSourceClassificationPath.source_order,
        JobSourceClassificationPath.id,
        JobSourceClassificationPathNode.source_position,
    )
    retained_nodes = (
        db.query(
            JobSourceClassificationPath.id,
            JobSourceClassificationPath.source_site,
            JobSourceClassificationPath.source_order,
            JobSourceClassificationPathNode.source_position,
            JobSourceClassificationPathNode.native_depth,
            JobSourceClassificationPathNode.source_classification_id,
            JobSourceClassificationPathNode.label,
        )
        .join(
            JobSourceClassificationPathNode,
            JobSourceClassificationPathNode.path_id
            == JobSourceClassificationPath.id,
        )
        .join(Job, Job.id == JobSourceClassificationPath.job_id)
        .filter(Job.is_deleted.is_(False))
    )
    first_occurrences = retained_nodes.with_entities(
        JobSourceClassificationPath.id.label("path_id"),
        func.row_number().over(
            partition_by=JobSourceClassificationPathNode.source_classification_id,
            order_by=catalog_order,
        ).label("occurrence"),
    ).subquery()
    representative_paths = (
        db.query(first_occurrences.c.path_id)
        .filter(first_occurrences.c.occurrence == 1)
        .distinct()
    )
    # An ID's display metadata belongs to its first retained occurrence.
    # Keep every node on those paths: earlier-seen ancestors can still have
    # different labels here, and supply this occurrence's breadcrumb/parent.
    return (
        retained_nodes.filter(
            JobSourceClassificationPath.id.in_(representative_paths)
        )
        .order_by(*catalog_order)
    )
