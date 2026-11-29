from __future__ import annotations

from collections.abc import Sequence
from copy import deepcopy
from typing import TYPE_CHECKING

from app.api.job_search_parser import ParsedSearchClause, parse_search_expression

if TYPE_CHECKING:
    from app.schemas.job_search import JobSearchScopeSchema


def build_semantic_candidate_scope(scope: JobSearchScopeSchema) -> JobSearchScopeSchema:
    if not scope.layers:
        return scope

    cloned_scope = deepcopy(scope)
    cloned_scope.layers[-1].text_expression = ""
    return cloned_scope


def extract_semantic_query_text(scope: JobSearchScopeSchema) -> str:
    if not scope.layers:
        return ""
    last_expression = scope.layers[-1].text_expression
    parts = [
        clause.value.strip()
        for clause in parse_search_expression(last_expression)
        if clause.value.strip()
    ]
    return " ".join(parts).strip()


def format_clauses_for_meilisearch(clauses: Sequence[ParsedSearchClause]) -> str:
    """Format parsed search clauses into a Meilisearch query string.

    Preserves native quoted phrases (`"..."`), turns `=token` exact clauses into
    quoted exact matches, and keeps technical symbols (`+`, `#`, `.`) intact.
    """
    tokens: list[str] = []
    for clause in clauses:
        value = clause.value.strip()
        if not value:
            continue
        if clause.clause_type in {"phrase", "exact"}:
            escaped = value.replace('"', "")
            if escaped:
                tokens.append(f'"{escaped}"')
        else:
            tokens.append(value)
    return " ".join(tokens).strip()


def extract_meilisearch_query_text(
    scope: JobSearchScopeSchema,
    *,
    exclude_last_layer: bool = False,
) -> str:
    """Combine text expressions across scope layers into one Meilisearch query."""
    layers = scope.layers[:-1] if exclude_last_layer and scope.layers else scope.layers
    parts: list[str] = []
    for layer in layers:
        formatted = format_clauses_for_meilisearch(
            parse_search_expression(layer.text_expression)
        )
        if formatted:
            parts.append(formatted)
    return " ".join(parts).strip()


__all__ = [
    "build_semantic_candidate_scope",
    "extract_meilisearch_query_text",
    "extract_semantic_query_text",
    "format_clauses_for_meilisearch",
]
