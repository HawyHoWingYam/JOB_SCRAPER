from __future__ import annotations

from dataclasses import dataclass
from functools import lru_cache
import json
from pathlib import Path
from typing import Any, Literal

from app.job_intelligence.current_taxonomies.normalization import (
    normalize_exact_skill_key,
    normalize_skill_text,
)


_RULES_PATH = Path(__file__).resolve().parents[2] / "data" / "skill_curation_rules.json"


@dataclass(frozen=True)
class SkillCurationDisposition:
    kind: Literal["generic", "reject"]
    generic_tag: str | None = None
    rejection_reason: str | None = None


@lru_cache(maxsize=1)
def load_skill_curation_rules() -> dict[str, Any]:
    with _RULES_PATH.open(encoding="utf-8") as stream:
        payload = json.load(stream)
    return payload if isinstance(payload, dict) else {}


@lru_cache(maxsize=1)
def _get_generic_tags_map() -> dict[str, str]:
    rules = load_skill_curation_rules()
    generic_tags = {
        normalize_exact_skill_key(term): normalize_skill_text(term)
        for term in rules.get("generic_terms") or []
        if normalize_exact_skill_key(term) and normalize_skill_text(term)
    }
    generic_tags.update(
        {
            normalize_exact_skill_key(alias): normalize_skill_text(canonical_tag)
            for alias, canonical_tag in (rules.get("generic_aliases") or {}).items()
            if normalize_exact_skill_key(alias) and normalize_skill_text(canonical_tag)
        }
    )
    return generic_tags


@lru_cache(maxsize=1)
def _get_suppressed_keys() -> frozenset[str]:
    rules = load_skill_curation_rules()
    return frozenset(
        key
        for term in rules.get("suppressed_review_terms") or []
        if (key := normalize_exact_skill_key(term))
    )


@lru_cache(maxsize=1)
def _get_prompt_curation_terms_cached() -> tuple[tuple[str, ...], tuple[str, ...]]:
    rules = load_skill_curation_rules()
    review_only = tuple(
        cleaned
        for term in rules.get("review_only_terms") or []
        if (cleaned := normalize_skill_text(term))
    )
    suppressed = tuple(
        cleaned
        for term in rules.get("suppressed_review_terms") or []
        if (cleaned := normalize_skill_text(term))
    )
    return review_only, suppressed


@lru_cache(maxsize=1)
def get_technical_hint_keywords() -> frozenset[str]:
    rules = load_skill_curation_rules()
    return frozenset(
        key
        for term in rules.get("technical_hint_keywords") or []
        if (key := normalize_exact_skill_key(term))
    )


def get_prompt_curation_terms() -> tuple[list[str], list[str]]:
    """Return fresh lists of curated (review_only_terms, suppressed_review_terms)."""
    review_only, suppressed = _get_prompt_curation_terms_cached()
    return list(review_only), list(suppressed)


def resolve_skill_curation(value: object) -> SkillCurationDisposition | None:
    key = normalize_exact_skill_key(value)
    if not key:
        return None
    if generic_tag := _get_generic_tags_map().get(key):
        return SkillCurationDisposition(kind="generic", generic_tag=generic_tag)
    if key in _get_suppressed_keys():
        return SkillCurationDisposition(
            kind="reject",
            rejection_reason="suppressed_generic_term",
        )
    return None


__all__ = [
    "SkillCurationDisposition",
    "get_prompt_curation_terms",
    "get_technical_hint_keywords",
    "load_skill_curation_rules",
    "resolve_skill_curation",
]
