from __future__ import annotations

from sqlalchemy import func, literal, union_all
from sqlalchemy.orm import Session

from app.models import Job
from app.models.source_job_attributes import (
    EmploymentType,
    JobEmploymentType,
    JobSourceClassificationPath,
    JobSourceClassificationPathNode,
)
from app.schemas.job_search import (
    ALWAYS_VISIBLE_FACET_SOURCES,
    JOB_ORIGIN_LABELS,
    JobSearchFacetsSchema,
    JobSearchFacetOptionSchema,
    JobSearchScopeSchema,
)
from app.search.lexical_query import build_lexical_job_id_query
from app.search.classification_catalog import source_classification_catalog_query


_SOURCE_FIELDS = frozenset({"source_site"})
_SOURCE_CLASSIFICATION_FIELDS = frozenset({"source_classification_ids"})
_EMPLOYMENT_TYPE_FIELDS = frozenset(
    {
        "employment_type",
        "employment_type_codes",
    }
)

_FACET_DIMENSIONS = {
    "sources": _SOURCE_FIELDS,
    "employment_types": _EMPLOYMENT_TYPE_FIELDS,
    "source_classifications": _SOURCE_CLASSIFICATION_FIELDS,
}
_FACET_FIELDS = frozenset().union(*_FACET_DIMENSIONS.values())


def _scope_without_fields(
    scope: JobSearchScopeSchema,
    field_names: frozenset[str],
) -> JobSearchScopeSchema:
    layers = []
    for layer in scope.layers:
        filters = layer.structured_filters.model_copy(
            update={field_name: None for field_name in field_names}
        )
        layers.append(layer.model_copy(update={"structured_filters": filters}))
    return scope.model_copy(update={"layers": layers})


class JobSearchFacets:
    def __init__(self, db: Session):
        self.db = db

    def build(self, scope: JobSearchScopeSchema) -> JobSearchFacetsSchema:
        common_scope = _scope_without_fields(scope, _FACET_FIELDS)
        has_common_predicates = any(
            layer.text_expression.strip()
            or any(
                value not in (None, "", [])
                for value in layer.structured_filters.model_dump().values()
            )
            for layer in common_scope.layers
        )
        counts = (
            self._shared_facet_counts(scope, common_scope)
            if has_common_predicates
            else {}
        )
        return JobSearchFacetsSchema(
            sources=self._source_options(scope, counts=counts.get("sources")),
            employment_types=self._employment_type_options(
                scope, counts=counts.get("employment_types")
            ),
            source_classifications=self._source_classification_options(
                scope, counts=counts.get("source_classifications")
            ),
        )

    def _shared_facet_counts(
        self, scope: JobSearchScopeSchema, common_scope: JobSearchScopeSchema
    ) -> dict[str, dict[str, int]]:
        # One statement shares expensive common predicates; residual scopes
        # preserve each dimension exclusion across every layer.
        common = (
            build_lexical_job_id_query(self.db, common_scope)
            .order_by(None)
            .statement.cte("facet_common_jobs")
        )
        common = common.prefix_with("MATERIALIZED", dialect="postgresql")
        branches = []
        for dimension, own_fields in _FACET_DIMENSIONS.items():
            layers = [
                layer.model_copy(
                    update={
                        "text_expression": "",
                        "structured_filters": layer.structured_filters.model_copy(
                            update={
                                name: None
                                for name in type(layer.structured_filters).model_fields
                                if name not in _FACET_FIELDS - own_fields
                            }
                        ),
                    }
                )
                for layer in scope.layers
            ]
            residual = scope.model_copy(update={"layers": layers})
            candidate = (
                build_lexical_job_id_query(self.db, residual)
                .join(common, common.c.job_id == Job.id)
                .order_by(None)
                .subquery()
            )
            if dimension == "sources":
                query = (
                    self.db.query(
                        literal(dimension).label("dimension"),
                        Job.source_site.label("identity"),
                        func.count(func.distinct(candidate.c.job_id)).label("count"),
                    )
                    .join(candidate, candidate.c.job_id == Job.id)
                    .group_by(Job.source_site)
                )
            elif dimension == "employment_types":
                query = (
                    self.db.query(
                        literal(dimension),
                        JobEmploymentType.employment_type_code,
                        func.count(func.distinct(candidate.c.job_id)),
                    )
                    .join(candidate, candidate.c.job_id == JobEmploymentType.job_id)
                    .group_by(JobEmploymentType.employment_type_code)
                )
            else:
                query = (
                    self.db.query(
                        literal(dimension),
                        JobSourceClassificationPathNode.source_classification_id,
                        func.count(func.distinct(candidate.c.job_id)),
                    )
                    .join(
                        JobSourceClassificationPath,
                        JobSourceClassificationPath.id
                        == JobSourceClassificationPathNode.path_id,
                    )
                    .join(
                        candidate,
                        candidate.c.job_id == JobSourceClassificationPath.job_id,
                    )
                    .group_by(JobSourceClassificationPathNode.source_classification_id)
                )
            branches.append(query.statement)
        counts = {dimension: {} for dimension in _FACET_DIMENSIONS}
        for dimension, identity, count in self.db.execute(union_all(*branches)):
            counts[dimension][identity] = count
        return counts

    def _candidate_job_ids(
        self,
        scope: JobSearchScopeSchema,
        *,
        without_fields: frozenset[str],
    ):
        candidate_scope = _scope_without_fields(scope, without_fields)
        return (
            build_lexical_job_id_query(self.db, candidate_scope)
            .order_by(None)
            .subquery()
        )

    def _source_options(
        self,
        scope: JobSearchScopeSchema,
        *,
        counts: dict[str, int] | None = None,
    ) -> list[JobSearchFacetOptionSchema]:
        if counts is None:
            candidate_jobs = self._candidate_job_ids(
                scope,
                without_fields=_SOURCE_FIELDS,
            )
            count_rows = (
                self.db.query(
                    Job.source_site,
                    func.count(func.distinct(candidate_jobs.c.job_id)),
                )
                .join(candidate_jobs, candidate_jobs.c.job_id == Job.id)
                .group_by(Job.source_site)
                .all()
            )
            counts = {source_site: count for source_site, count in count_rows}
        selected_sources = {
            layer.structured_filters.source_site
            for layer in scope.layers
            if layer.structured_filters.source_site
        }
        return [
            JobSearchFacetOptionSchema(
                id=source_site,
                label=label,
                count=counts.get(source_site, 0),
                order=order,
            )
            for order, (source_site, label) in enumerate(
                JOB_ORIGIN_LABELS.items(), start=1
            )
            if (
                source_site in ALWAYS_VISIBLE_FACET_SOURCES
                or counts.get(source_site, 0) > 0
                or source_site in selected_sources
            )
        ]

    def _employment_type_options(
        self,
        scope: JobSearchScopeSchema,
        *,
        counts: dict[str, int] | None = None,
    ) -> list[JobSearchFacetOptionSchema]:
        if counts is None:
            candidate_jobs = self._candidate_job_ids(
                scope,
                without_fields=_EMPLOYMENT_TYPE_FIELDS,
            )
            count_rows = (
                self.db.query(
                    JobEmploymentType.employment_type_code,
                    func.count(func.distinct(candidate_jobs.c.job_id)),
                )
                .join(
                    candidate_jobs,
                    candidate_jobs.c.job_id == JobEmploymentType.job_id,
                )
                .group_by(JobEmploymentType.employment_type_code)
                .all()
            )
            counts = {code: count for code, count in count_rows}
        catalog = self.db.query(
            EmploymentType.code,
            EmploymentType.label,
            EmploymentType.sort_order,
        ).order_by(EmploymentType.sort_order)
        return [
            JobSearchFacetOptionSchema(
                id=item.code,
                label=item.label,
                count=counts.get(item.code, 0),
                order=item.sort_order,
            )
            for item in catalog
        ]

    def _source_classification_options(
        self,
        scope: JobSearchScopeSchema,
        *,
        counts: dict[str, int] | None = None,
    ) -> list[JobSearchFacetOptionSchema]:
        if counts is None:
            candidate_jobs = self._candidate_job_ids(
                scope,
                without_fields=_SOURCE_CLASSIFICATION_FIELDS,
            )
            count_rows = (
                self.db.query(
                    JobSourceClassificationPathNode.source_classification_id,
                    func.count(func.distinct(candidate_jobs.c.job_id)),
                )
                .join(
                    JobSourceClassificationPath,
                    JobSourceClassificationPath.id
                    == JobSourceClassificationPathNode.path_id,
                )
                .join(
                    candidate_jobs,
                    candidate_jobs.c.job_id == JobSourceClassificationPath.job_id,
                )
                .group_by(JobSourceClassificationPathNode.source_classification_id)
                .all()
            )
            counts = {
                classification_id: count for classification_id, count in count_rows
            }
        catalog_rows = source_classification_catalog_query(self.db).all()

        options: list[JobSearchFacetOptionSchema] = []
        seen_ids: set[str] = set()
        current_path_id = None
        breadcrumb: list[str] = []
        parent_id: str | None = None
        for row in catalog_rows:
            if row.id != current_path_id:
                current_path_id = row.id
                breadcrumb = []
                parent_id = None
            breadcrumb.append(row.label)
            classification_id = row.source_classification_id
            if classification_id not in seen_ids:
                seen_ids.add(classification_id)
                options.append(
                    JobSearchFacetOptionSchema(
                        id=classification_id,
                        label=row.label,
                        count=counts.get(classification_id, 0),
                        order=len(options) + 1,
                        parent_id=parent_id,
                        level=str(row.native_depth),
                        source=row.source_site,
                        path=" / ".join(breadcrumb),
                    )
                )
            parent_id = classification_id
        return options
