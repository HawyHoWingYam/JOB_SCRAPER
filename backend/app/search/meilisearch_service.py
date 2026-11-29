"""Meilisearch bilingual hybrid search, sync, facets, and vector Related Jobs (ADR-0006)."""

from __future__ import annotations

import hashlib
import html
import logging
import math
import re
from collections import defaultdict
from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from threading import Lock
from typing import TYPE_CHECKING, Any, Protocol
from uuid import UUID

import meilisearch
import requests
from meilisearch.errors import MeilisearchApiError, MeilisearchError
from sqlalchemy import event, inspect, select
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, undefer

from app.config import settings
from app.job_intelligence.current_taxonomies.read_model import CurrentTaxonomyReader
from app.models.company import Company
from app.models.current_taxonomy import (
    CurrentJobSkillAssignment,
    CurrentTaxonomyNodeRecord,
)
from app.models.job import Job
from app.models.source_job_attributes import (
    EmploymentType,
    JobEmploymentType,
    JobSourceClassificationPath,
    JobSourceClassificationPathNode,
)
from app.search.classification_catalog import source_classification_catalog_query

if TYPE_CHECKING:
    from app.schemas.job_search import (
        JobSearchFacetsSchema,
        JobSearchFiltersSchema,
        JobSearchScopeSchema,
    )
from app.search.csv_export import JOB_SEARCH_EXPORT_MAX_ROWS
from app.search.embedding_contract import (
    EMBEDDING_DIMENSIONS,
    EMBEDDING_MODEL_NAME,
    GEMINI_EMBEDDING_DIMENSIONS,
    GEMINI_EMBEDDING_MODEL,
    MEILISEARCH_EMBEDDER_NAME,
    RANKED_RESULT_LIMIT,
)
from app.search.semantic_query import (
    build_semantic_candidate_scope,
    extract_meilisearch_query_text,
    extract_semantic_query_text,
)
from app.utils.location_normalizer import normalize_location
from app.utils.time import as_utc

logger = logging.getLogger(__name__)

_SAFE_DOC_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,200}$")
_UNSAFE_DOC_ID_CHARS_RE = re.compile(r"[^A-Za-z0-9_-]+")
_HTML_TAG_RE = re.compile(r"<[^>]+>")
_TOKEN_RE = re.compile(r"[a-zA-Z0-9+#.]+|[\u4e00-\u9fff\u3400-\u4dbf]")

MEILISEARCH_SEARCHABLE_ATTRIBUTES: list[str] = [
    "title",
    "company_name",
    "governed_skills",
    "description",
]

MEILISEARCH_FILTERABLE_ATTRIBUTES: list[str] = [
    "source_site",
    "country_code",
    "company_id",
    "governed_skill_codes",
    "source_classification_ids",
    "employment_type_codes",
    "salary_currency",
    "salary_min",
    "salary_max",
    "experience_min_years",
    "experience_max_years",
    "experience_level",
    "posted_date_ts",
    "is_ai_enriched",
    "job_origin",
    "region",
    "district",
    "db_id",
    "job_id",
]

MEILISEARCH_SORTABLE_ATTRIBUTES: list[str] = [
    "posted_date_ts",
    "salary_max",
    "salary_min",
    "created_at_ts",
]

MEILISEARCH_NON_SEPARATOR_TOKENS: list[str] = ["+", "#", "."]

MEILISEARCH_TYPO_TOLERANCE: dict[str, Any] = {
    "enabled": True,
    "minWordSizeForTypos": {
        "oneTypo": 4,
        "twoTypos": 8,
    },
}

_SOURCE_FACET_FIELDS = frozenset({"source_site"})
_EMPLOYMENT_TYPE_FACET_FIELDS = frozenset({"employment_type", "employment_type_codes"})
_CLASSIFICATION_FACET_FIELDS = frozenset({"source_classification_ids"})

_UNAVAILABLE_RETRY_SECONDS = 15.0
_POST_COMMIT_HOOK_INSTALLED_KEY = "_meilisearch_post_commit_hook_installed"
_POST_COMMIT_JOB_IDS_KEY = "_meilisearch_pending_job_ids"
_POST_COMMIT_COMPANY_IDS_KEY = "_meilisearch_pending_company_ids"


class MeilisearchSyncError(RuntimeError):
    """Raised when a Meilisearch indexing or configuration task fails."""


class VectorProvider(Protocol):
    """Pluggable multilingual vector encoder for userProvided Meilisearch embedders."""

    dimensions: int

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]: ...

    def embed_query(self, text: str) -> list[float]: ...


def encode_meilisearch_doc_id(job_id: str) -> str:
    """Deterministically encode any Job.job_id into a valid Meilisearch primary key.

    Meilisearch primary keys strictly accept `[a-zA-Z0-9_-]` (<= 511 bytes),
    whereas external IDs such as `ctgoodjobs:9988` or `manual:abc` contain colons
    or slashes. Safe IDs pass through untouched; unsafe IDs get a sanitized
    human-readable prefix plus a 12-hex SHA-256 suffix so collisions never occur.
    """
    raw = str(job_id).strip()
    if not raw:
        raise ValueError("job_id cannot be empty for Meilisearch primary key encoding")
    if _SAFE_DOC_ID_RE.match(raw):
        return raw
    sanitized = _UNSAFE_DOC_ID_CHARS_RE.sub("__", raw).strip("_")[:180] or "job"
    digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()[:12]
    return f"{sanitized}__{digest}"


def _is_configured_secret(value: str | None) -> bool:
    cleaned = str(value or "").strip()
    if not cleaned:
        return False
    lowered = cleaned.lower()
    return not (lowered.startswith("your_") or lowered.endswith("_here"))


def _clean_description_html(value: str | None) -> str:
    if not value:
        return ""
    without_tags = _HTML_TAG_RE.sub(" ", value)
    return " ".join(html.unescape(without_tags).split()).strip()


def _extract_country_code(job: Job) -> str:
    explicit = getattr(job, "country_code", None)
    if explicit:
        return str(explicit).strip().upper()
    raw_data = getattr(job, "raw_data", None)
    if isinstance(raw_data, dict):
        raw_country = raw_data.get("country_code") or raw_data.get("country")
        if isinstance(raw_country, str) and len(raw_country.strip()) == 2:
            return raw_country.strip().upper()
    return "HK"


def _datetime_to_unix_ts(value: datetime | None) -> int | None:
    if value is None:
        return None
    return int(as_utc(value).timestamp())


def _is_sqlite_session(db: Session | None) -> bool:
    if db is None:
        return False
    bind = getattr(db, "bind", None)
    if bind is None:
        try:
            bind = db.get_bind()
        except (AttributeError, RuntimeError, SQLAlchemyError):
            return False
    dialect = getattr(bind, "dialect", None)
    return getattr(dialect, "name", None) == "sqlite"


def _escape_filter_string(value: str) -> str:
    escaped = str(value).replace("\\", "\\\\").replace('"', '\\"')
    return f'"{escaped}"'


def _build_in_filter(field: str, values: Sequence[str]) -> str:
    quoted = ", ".join(_escape_filter_string(v) for v in values)
    return f"{field} IN [{quoted}]"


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


def build_gemini_rest_embedder_config(
    api_key: str,
    *,
    model: str = GEMINI_EMBEDDING_MODEL,
    dimensions: int = GEMINI_EMBEDDING_DIMENSIONS,
) -> dict[str, Any]:
    """Build a Meilisearch v1.13 REST embedder config targeting Google Gemini."""
    return {
        "source": "rest",
        "url": (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{model}:embedContent?key={api_key}"
        ),
        "request": {
            "model": f"models/{model}",
            "content": {"parts": [{"text": "{{text}}"}]},
            "outputDimensionality": dimensions,
        },
        "response": {
            "embedding": {"values": "{{embedding}}"},
        },
        "documentTemplate": (
            "{{doc.title}} {{doc.company_name}} "
            "{{doc.governed_skills}} {{doc.description}}"
        ),
        "documentTemplateMaxBytes": 4000,
    }


def build_user_provided_embedder_config(
    *,
    dimensions: int = EMBEDDING_DIMENSIONS,
) -> dict[str, Any]:
    """Build a Meilisearch userProvided embedder config for ONNX / custom vectors."""
    return {
        "source": "userProvided",
        "dimensions": int(dimensions),
    }


class OnnxEmbeddingProvider:
    """Lazy ONNX sentence-transformers multilingual embedder (zero PyTorch runtime)."""

    def __init__(
        self,
        model_name: str | None = None,
        *,
        dimensions: int = EMBEDDING_DIMENSIONS,
    ) -> None:
        self.model_name = model_name or settings.onnx_embedding_model or EMBEDDING_MODEL_NAME
        self.dimensions = dimensions
        self._model: Any = None
        self._lock = Lock()

    def _get_model(self) -> Any:
        if self._model is not None:
            return self._model
        with self._lock:
            if self._model is None:
                try:
                    from sentence_transformers import SentenceTransformer
                except ImportError as exc:  # pragma: no cover - optional onnx extra
                    raise RuntimeError(
                        "ONNX embedding backend requires the optional 'onnx' dependency group "
                        "(sentence-transformers + optimum + onnxruntime)."
                    ) from exc
                self._model = SentenceTransformer(self.model_name, backend="onnx")
        return self._model

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        if not texts:
            return []
        model = self._get_model()
        vectors = model.encode(list(texts), normalize_embeddings=True)
        return [[float(value) for value in vector] for vector in vectors]

    def embed_query(self, text: str) -> list[float]:
        return self.embed_texts([text])[0]


class GeminiEmbeddingProvider:
    """Direct HTTP client for Gemini `gemini-embedding-001` when client-side vectors are needed."""

    def __init__(
        self,
        api_key: str,
        *,
        model: str = GEMINI_EMBEDDING_MODEL,
        dimensions: int = GEMINI_EMBEDDING_DIMENSIONS,
        timeout_seconds: float = 30.0,
    ) -> None:
        if not _is_configured_secret(api_key):
            raise ValueError("A valid GEMINI_API_KEY is required for GeminiEmbeddingProvider")
        self.api_key = api_key
        self.model = model
        self.dimensions = dimensions
        self.timeout_seconds = timeout_seconds

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        if not texts:
            return []
        import httpx

        url = (
            f"https://generativelanguage.googleapis.com/v1beta/models/"
            f"{self.model}:embedContent"
        )
        results: list[list[float]] = []
        with httpx.Client(timeout=self.timeout_seconds) as client:
            for text in texts:
                response = client.post(
                    url,
                    params={"key": self.api_key},
                    json={
                        "model": f"models/{self.model}",
                        "content": {"parts": [{"text": str(text or "")[:8000]}]},
                        "outputDimensionality": self.dimensions,
                    },
                )
                response.raise_for_status()
                payload = response.json()
                values = payload["embedding"]["values"]
                results.append([float(v) for v in values])
        return results

    def embed_query(self, text: str) -> list[float]:
        return self.embed_texts([text])[0]


class DeterministicHashVectorProvider:
    """Deterministic unit-normalized multilingual hash embedder for tests & offline verification."""

    def __init__(self, *, dimensions: int = EMBEDDING_DIMENSIONS) -> None:
        self.dimensions = int(dimensions)

    def _embed_one(self, text: str) -> list[float]:
        vector = [0.0] * self.dimensions
        normalized = str(text or "").lower()
        tokens = _TOKEN_RE.findall(normalized)
        # Add CJK bigrams alongside unigrams/tokens so bilingual phrases cluster well.
        features: list[str] = list(tokens)
        cjk_chars = [ch for ch in normalized if "\u4e00" <= ch <= "\u9fff"]
        for index in range(len(cjk_chars) - 1):
            features.append(cjk_chars[index] + cjk_chars[index + 1])
        if not features:
            vector[0] = 1.0
            return vector
        for feature in features:
            digest = hashlib.blake2b(feature.encode("utf-8"), digest_size=8).digest()
            bucket = int.from_bytes(digest[:4], "big") % self.dimensions
            sign = 1.0 if (digest[4] & 1) == 0 else -1.0
            vector[bucket] += sign
        magnitude = math.sqrt(sum(v * v for v in vector))
        if magnitude == 0.0:
            vector[0] = 1.0
            return vector
        return [v / magnitude for v in vector]

    def embed_texts(self, texts: Sequence[str]) -> list[list[float]]:
        return [self._embed_one(text) for text in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._embed_one(text)


def build_index_settings(
    *,
    embedding_backend: str | None = None,
    gemini_api_key: str | None = None,
    vector_provider: VectorProvider | None = None,
    user_provided_dimensions: int | None = None,
) -> dict[str, Any]:
    """Build complete Meilisearch index settings per ADR-0006."""
    backend = (
        embedding_backend
        if embedding_backend is not None
        else settings.embedding_backend
    ).strip().lower()
    api_key = gemini_api_key if gemini_api_key is not None else settings.gemini_api_key

    index_settings: dict[str, Any] = {
        "searchableAttributes": list(MEILISEARCH_SEARCHABLE_ATTRIBUTES),
        "filterableAttributes": list(MEILISEARCH_FILTERABLE_ATTRIBUTES),
        "sortableAttributes": list(MEILISEARCH_SORTABLE_ATTRIBUTES),
        "nonSeparatorTokens": list(MEILISEARCH_NON_SEPARATOR_TOKENS),
        "typoTolerance": {
            "enabled": True,
            "minWordSizeForTypos": dict(
                MEILISEARCH_TYPO_TOLERANCE["minWordSizeForTypos"]
            ),
        },
        "pagination": {"maxTotalHits": 10000},
        "faceting": {"maxValuesPerFacet": 500},
    }

    if vector_provider is not None:
        index_settings["embedders"] = {
            MEILISEARCH_EMBEDDER_NAME: build_user_provided_embedder_config(
                dimensions=vector_provider.dimensions
            )
        }
    elif user_provided_dimensions is not None:
        index_settings["embedders"] = {
            MEILISEARCH_EMBEDDER_NAME: build_user_provided_embedder_config(
                dimensions=user_provided_dimensions
            )
        }
    elif backend == "onnx":
        index_settings["embedders"] = {
            MEILISEARCH_EMBEDDER_NAME: build_user_provided_embedder_config(
                dimensions=EMBEDDING_DIMENSIONS
            )
        }
    elif backend == "gemini" and _is_configured_secret(api_key):
        index_settings["embedders"] = {
            MEILISEARCH_EMBEDDER_NAME: build_gemini_rest_embedder_config(str(api_key))
        }

    return index_settings


def build_job_document(
    job: Job,
    *,
    company: Company | None = None,
    governed_skills: Sequence[str] = (),
    governed_skill_codes: Sequence[str] = (),
    source_classification_ids: Sequence[str] = (),
    employment_type_codes: Sequence[str] = (),
    vector: Sequence[float] | None = None,
) -> dict[str, Any]:
    """Serialize one PostgreSQL Job row and its governed attributes into a Meilisearch doc."""
    source_site = str(getattr(job, "source_site", None) or "jobsdb")
    job_origin = "manual_entry" if source_site == "manual" else source_site
    location_raw = getattr(job, "location", None) or ""
    normalized_loc = normalize_location(location_raw)
    company_name = (
        company.name
        if company is not None
        else (getattr(job, "company_name", None) or "")
    )
    description_clean = _clean_description_html(getattr(job, "description", None))
    doc: dict[str, Any] = {
        "id": encode_meilisearch_doc_id(job.job_id),
        "db_id": str(job.id),
        "job_id": job.job_id,
        "title": job.title or "",
        "company_id": str(job.company_id),
        "company_name": company_name,
        "description": description_clean,
        "location": location_raw,
        "region": normalized_loc.region,
        "district": normalized_loc.district,
        "country_code": _extract_country_code(job),
        "source_site": source_site,
        "job_origin": job_origin,
        "governed_skills": list(dict.fromkeys(str(s) for s in governed_skills if s)),
        "governed_skill_codes": list(
            dict.fromkeys(str(c) for c in governed_skill_codes if c)
        ),
        "source_classification_ids": list(
            dict.fromkeys(str(c) for c in source_classification_ids if c)
        ),
        "employment_type_codes": list(
            dict.fromkeys(str(c) for c in employment_type_codes if c)
        ),
        "salary_currency": job.salary_currency,
        "salary_min": job.salary_min,
        "salary_max": job.salary_max,
        "experience_min_years": job.experience_min_years,
        "experience_max_years": job.experience_max_years,
        "experience_level": job.experience_level,
        "posted_date_ts": _datetime_to_unix_ts(getattr(job, "posted_date", None)),
        "created_at_ts": _datetime_to_unix_ts(getattr(job, "created_at", None)) or 0,
        "is_ai_enriched": bool(getattr(job, "ai_enriched_at", None) is not None),
    }
    if vector is not None:
        doc["_vectors"] = {
            MEILISEARCH_EMBEDDER_NAME: [float(value) for value in vector],
        }
    return doc


def _build_embedding_source_text(doc: dict[str, Any]) -> str:
    parts = [
        doc.get("title") or "",
        doc.get("company_name") or "",
        " ".join(doc.get("governed_skills") or ()),
        (doc.get("description") or "")[:2000],
    ]
    return " ".join(part.strip() for part in parts if part and part.strip()).strip()


def _experience_filter_expression(
    experience_years_from: int | None,
    experience_years_to: int | None,
) -> str:
    """Translate `_experience_windows_overlap_clause` semantics to Meilisearch filter syntax."""
    has_explicit_bounds = (
        "(experience_min_years IS NOT NULL OR experience_max_years IS NOT NULL)"
    )
    unspecified_entry = (
        '(experience_level = "not_specified" AND '
        "experience_min_years IS NULL AND experience_max_years IS NULL)"
    )
    clauses = [f"({has_explicit_bounds} OR {unspecified_entry})"]
    if experience_years_from is not None:
        clauses.append(
            f"(({has_explicit_bounds} AND "
            f"(experience_max_years IS NULL OR experience_max_years >= {int(experience_years_from)}))"
            + (
                f" OR {unspecified_entry}"
                if experience_years_from <= 1
                else ""
            )
            + ")"
        )
    if experience_years_to is not None:
        clauses.append(
            f"(({has_explicit_bounds} AND "
            f"(experience_min_years IS NULL OR experience_min_years <= {int(experience_years_to)}))"
            f" OR {unspecified_entry})"
        )
    return " AND ".join(clauses)


def _normalize_code_list(values: Sequence[str] | None) -> tuple[str, ...]:
    normalized: list[str] = []
    for raw in values or ():
        cleaned = str(raw or "").strip()
        if cleaned and cleaned not in normalized:
            normalized.append(cleaned)
    return tuple(normalized)


def _resolve_skill_codes_for_filter(
    db: Session | None,
    filters: JobSearchFiltersSchema,
) -> tuple[str, ...] | None:
    """Resolve skill/technology/category filter codes via CurrentTaxonomyReader."""
    skill_codes = _normalize_code_list(filters.skill_ids)
    technology_codes = _normalize_code_list(filters.technology_ids)
    skill_category_codes = _normalize_code_list(filters.skill_category_ids)
    selected_codes = skill_codes or technology_codes or skill_category_codes
    if not selected_codes and not filters.skills:
        return None
    if db is None:
        return selected_codes or _normalize_code_list(filters.skills)
    if not selected_codes and filters.skills:
        selected_codes = tuple(
            db.scalars(
                select(CurrentTaxonomyNodeRecord.code).where(
                    CurrentTaxonomyNodeRecord.taxonomy == "skill",
                    CurrentTaxonomyNodeRecord.level == "skill",
                    CurrentTaxonomyNodeRecord.is_active.is_(True),
                    CurrentTaxonomyNodeRecord.labels["en"]
                    .as_string()
                    .in_(filters.skills),
                )
            )
        )
    if not selected_codes:
        return ()
    return CurrentTaxonomyReader(db).resolve_assignable_codes("skill", selected_codes)


def build_meilisearch_filter(
    scope: JobSearchScopeSchema,
    *,
    db: Session | None = None,
    exclude_fields: frozenset[str] = frozenset(),
) -> tuple[str | None, bool]:
    """Compile all scope layers into a Meilisearch filter expression.

    Returns `(filter_expression, impossible_match)` where `impossible_match=True`
    signals an empty filter domain (e.g., an unrecognized skill label) so callers
    can short-circuit to 0 hits without issuing an invalid filter.
    """
    effective_scope = (
        _scope_without_fields(scope, exclude_fields) if exclude_fields else scope
    )
    clauses: list[str] = []

    for layer in effective_scope.layers:
        filters = layer.structured_filters
        if filters.source_site:
            clauses.append(
                f"source_site = {_escape_filter_string(filters.source_site)}"
            )
        if filters.source_classification_ids:
            clauses.append(
                _build_in_filter(
                    "source_classification_ids",
                    filters.source_classification_ids,
                )
            )
        if filters.employment_type_codes:
            clauses.append(
                _build_in_filter(
                    "employment_type_codes",
                    filters.employment_type_codes,
                )
            )
        if filters.posted_date_from is not None:
            from_ts = int(
                as_utc(datetime.combine(filters.posted_date_from, time.min)).timestamp()
            )
            clauses.append(f"posted_date_ts >= {from_ts}")
        if filters.posted_date_to is not None:
            if filters.posted_date_to == date.max:
                clauses.append("posted_date_ts IS NOT NULL")
            else:
                to_exclusive_ts = int(
                    as_utc(
                        datetime.combine(
                            filters.posted_date_to + timedelta(days=1),
                            time.min,
                        )
                    ).timestamp()
                )
                clauses.append(
                    f"(posted_date_ts IS NOT NULL AND posted_date_ts < {to_exclusive_ts})"
                )
        if (
            filters.experience_years_from is not None
            or filters.experience_years_to is not None
        ):
            clauses.append(
                _experience_filter_expression(
                    filters.experience_years_from,
                    filters.experience_years_to,
                )
            )

        resolved_skills = _resolve_skill_codes_for_filter(db, filters)
        if resolved_skills is not None:
            if not resolved_skills:
                return None, True
            clauses.append(_build_in_filter("governed_skill_codes", resolved_skills))

        if filters.district:
            clauses.append(f"district = {_escape_filter_string(filters.district)}")
        if filters.region:
            clauses.append(f"region = {_escape_filter_string(filters.region)}")
        if (
            filters.location
            and not filters.region
            and not filters.district
            and db is not None
        ):
            matching_ids = [
                str(row_id)
                for row_id in db.scalars(
                    select(Job.id).where(
                        Job.is_deleted.is_(False),
                        Job.location.ilike(f"%{filters.location}%"),
                    )
                ).all()
            ]
            if not matching_ids:
                return None, True
            clauses.append(_build_in_filter("db_id", matching_ids))

        if filters.salary_min is not None or filters.salary_max is not None:
            clauses.append('salary_currency = "HKD"')
        if filters.salary_min is not None:
            clauses.append(f"salary_max >= {int(filters.salary_min)}")
        if filters.salary_max is not None:
            clauses.append(f"salary_min <= {int(filters.salary_max)}")

    return (" AND ".join(clauses) if clauses else None), False


@dataclass(frozen=True)
class MeilisearchScopeSearchResult:
    hits: list[dict[str, Any]]
    total: int
    ranked_candidate_count: int | None
    facets: JobSearchFacetsSchema | None


@dataclass(frozen=True)
class MeilisearchSimilarHit:
    doc_id: str
    db_id: str | None
    job_id: str
    title: str
    cosine_score: float
    ranking_score: float


class MeilisearchSyncService:
    """Owns Meilisearch index configuration, document sync, search, facets, and Related Jobs."""

    def __init__(
        self,
        *,
        url: str | None = None,
        api_key: str | None = None,
        index_name: str | None = None,
        embedding_backend: str | None = None,
        gemini_api_key: str | None = None,
        onnx_model_name: str | None = None,
        vector_provider: VectorProvider | None = None,
        timeout: int = 10,
    ) -> None:
        self.url = (url or settings.meilisearch_url).rstrip("/")
        self.api_key = api_key if api_key is not None else settings.meilisearch_master_key
        self.index_name = index_name or settings.meilisearch_index_name
        self.embedding_backend = (
            embedding_backend
            if embedding_backend is not None
            else settings.embedding_backend
        ).strip().lower()
        self.gemini_api_key = (
            gemini_api_key if gemini_api_key is not None else settings.gemini_api_key
        )
        self.onnx_model_name = onnx_model_name or settings.onnx_embedding_model
        self._vector_provider = vector_provider
        self.timeout = timeout
        self._client = meilisearch.Client(self.url, self.api_key, timeout=timeout)
        self._settings_applied = False
        self._lock = Lock()
        self._unavailable_until: float = 0.0

    @property
    def client(self) -> meilisearch.Client:
        return self._client

    @property
    def index(self):
        return self._client.index(self.index_name)

    @property
    def uses_rest_embedder(self) -> bool:
        return (
            self._vector_provider is None
            and self.embedding_backend == "gemini"
            and _is_configured_secret(self.gemini_api_key)
        )

    @property
    def uses_user_provided_embedder(self) -> bool:
        return self._vector_provider is not None or self.embedding_backend == "onnx"

    @property
    def has_vector_support(self) -> bool:
        return self.uses_rest_embedder or self.uses_user_provided_embedder

    def get_vector_provider(self) -> VectorProvider | None:
        if self._vector_provider is not None:
            return self._vector_provider
        if self.embedding_backend == "onnx":
            with self._lock:
                if self._vector_provider is None:
                    self._vector_provider = OnnxEmbeddingProvider(
                        model_name=self.onnx_model_name
                    )
            return self._vector_provider
        return None

    def is_available(self, *, force_check: bool = False) -> bool:
        import time as time_module

        now = time_module.monotonic()
        if not force_check and now < self._unavailable_until:
            return False
        try:
            probe_client = meilisearch.Client(self.url, self.api_key, timeout=2)
            health = probe_client.health()
            if isinstance(health, dict) and health.get("status") == "available":
                self._unavailable_until = 0.0
                return True
        except (MeilisearchError, requests.RequestException, OSError, ValueError) as exc:
            logger.debug("Meilisearch health check failed for %s: %s", self.url, exc)
        self._unavailable_until = now + _UNAVAILABLE_RETRY_SECONDS
        return False

    def _wait_task(self, task_info: Any, *, timeout_ms: int = 30000) -> Any:
        task_uid = (
            task_info.task_uid
            if hasattr(task_info, "task_uid")
            else task_info["taskUid"]
        )
        result = self._client.wait_for_task(task_uid, timeout_in_ms=timeout_ms)
        status = getattr(result, "status", None)
        if status == "failed":
            error = getattr(result, "error", None)
            raise MeilisearchSyncError(
                f"Meilisearch task {task_uid} failed on index '{self.index_name}': {error}"
            )
        return result

    def ensure_index_settings(self, *, wait: bool = True) -> dict[str, Any]:
        """Idempotently create the jobs index (primaryKey='id') and apply ADR-0006 settings."""
        desired = build_index_settings(
            embedding_backend=self.embedding_backend,
            gemini_api_key=self.gemini_api_key,
            vector_provider=self._vector_provider,
        )
        try:
            self._client.get_index(self.index_name)
        except MeilisearchApiError as exc:
            if exc.code != "index_not_found":
                raise
            create_task = self._client.create_index(
                self.index_name,
                {"primaryKey": "id"},
            )
            if wait:
                self._wait_task(create_task)
        update_task = self.index.update_settings(desired)
        if wait:
            self._wait_task(update_task)
        self._settings_applied = True
        return desired

    def delete_index(self, *, wait: bool = True) -> None:
        """Delete the managed index (primarily for test teardown)."""
        try:
            task = self._client.delete_index(self.index_name)
            if wait:
                self._wait_task(task)
        except MeilisearchApiError as exc:
            if exc.code != "index_not_found":
                raise
        finally:
            self._settings_applied = False

    def _ensure_settings_once(self) -> None:
        if not self._settings_applied:
            with self._lock:
                if not self._settings_applied:
                    self.ensure_index_settings(wait=True)

    def _load_batch_enrichment_maps(
        self,
        db: Session,
        job_ids: Sequence[UUID],
    ) -> tuple[
        dict[UUID, list[str]],
        dict[UUID, list[str]],
        dict[UUID, list[str]],
        dict[UUID, list[str]],
    ]:
        skill_names: dict[UUID, list[str]] = defaultdict(list)
        skill_codes: dict[UUID, list[str]] = defaultdict(list)
        classification_ids: dict[UUID, list[str]] = defaultdict(list)
        employment_codes: dict[UUID, list[str]] = defaultdict(list)

        if not job_ids:
            return skill_names, skill_codes, classification_ids, employment_codes

        bind = db.get_bind()
        table_names = set(inspect(bind).get_table_names()) if bind is not None else set()

        if {
            "current_job_skill_assignments",
            "current_taxonomy_nodes",
        }.issubset(table_names):
            skill_rows = db.execute(
                select(
                    CurrentJobSkillAssignment.job_id,
                    CurrentTaxonomyNodeRecord.code,
                    CurrentTaxonomyNodeRecord.labels,
                )
                .join(
                    CurrentTaxonomyNodeRecord,
                    (
                        CurrentTaxonomyNodeRecord.taxonomy
                        == CurrentJobSkillAssignment.taxonomy
                    )
                    & (
                        CurrentTaxonomyNodeRecord.code
                        == CurrentJobSkillAssignment.skill_code
                    ),
                )
                .where(
                    CurrentJobSkillAssignment.job_id.in_(job_ids),
                    CurrentTaxonomyNodeRecord.is_active.is_(True),
                    CurrentTaxonomyNodeRecord.is_assignable.is_(True),
                )
                .order_by(
                    CurrentTaxonomyNodeRecord.sort_order,
                    CurrentTaxonomyNodeRecord.code,
                )
            ).all()
            for jid, code, labels in skill_rows:
                if code not in skill_codes[jid]:
                    skill_codes[jid].append(code)
                if isinstance(labels, dict):
                    for label in labels.values():
                        text = str(label or "").strip()
                        if text and text not in skill_names[jid]:
                            skill_names[jid].append(text)

        if {
            "job_source_classification_paths",
            "job_source_classification_path_nodes",
        }.issubset(table_names):
            cls_rows = db.execute(
                select(
                    JobSourceClassificationPath.job_id,
                    JobSourceClassificationPathNode.source_classification_id,
                )
                .join(
                    JobSourceClassificationPathNode,
                    JobSourceClassificationPathNode.path_id
                    == JobSourceClassificationPath.id,
                )
                .where(JobSourceClassificationPath.job_id.in_(job_ids))
            ).all()
            for jid, cls_id in cls_rows:
                if cls_id and cls_id not in classification_ids[jid]:
                    classification_ids[jid].append(cls_id)

        if "job_employment_types" in table_names:
            emp_rows = db.execute(
                select(
                    JobEmploymentType.job_id,
                    JobEmploymentType.employment_type_code,
                ).where(JobEmploymentType.job_id.in_(job_ids))
            ).all()
            for jid, emp_code in emp_rows:
                if emp_code and emp_code not in employment_codes[jid]:
                    employment_codes[jid].append(emp_code)

        return skill_names, skill_codes, classification_ids, employment_codes

    def build_documents_for_rows(
        self,
        db: Session,
        rows: Sequence[tuple[Job, Company | None]],
        *,
        vectors: Sequence[Sequence[float] | None] | None = None,
    ) -> list[dict[str, Any]]:
        if not rows:
            return []
        job_ids = [job.id for job, _company in rows]
        (
            skill_names_map,
            skill_codes_map,
            cls_ids_map,
            emp_codes_map,
        ) = self._load_batch_enrichment_maps(db, job_ids)

        docs = [
            build_job_document(
                job,
                company=company,
                governed_skills=skill_names_map.get(job.id, ()),
                governed_skill_codes=skill_codes_map.get(job.id, ()),
                source_classification_ids=cls_ids_map.get(job.id, ()),
                employment_type_codes=emp_codes_map.get(job.id, ()),
                vector=(vectors[idx] if vectors is not None else None),
            )
            for idx, (job, company) in enumerate(rows)
        ]

        if vectors is None and self.uses_user_provided_embedder:
            provider = self.get_vector_provider()
            if provider is not None:
                texts = [_build_embedding_source_text(doc) for doc in docs]
                computed_vectors = provider.embed_texts(texts)
                for doc, vec in zip(docs, computed_vectors):
                    doc["_vectors"] = {
                        MEILISEARCH_EMBEDDER_NAME: [float(v) for v in vec],
                    }

        return docs

    def iter_job_document_batches(
        self,
        db: Session,
        *,
        job_ids: Sequence[UUID] | None = None,
        batch_size: int = 500,
    ) -> Iterator[list[dict[str, Any]]]:
        """Yield batches of Meilisearch job documents for active PostgreSQL rows."""
        effective_batch_size = max(1, int(batch_size))
        if job_ids is not None:
            unique_ids = list(dict.fromkeys(job_ids))
            for start in range(0, len(unique_ids), effective_batch_size):
                chunk_ids = unique_ids[start : start + effective_batch_size]
                rows = (
                    db.query(Job, Company)
                    .outerjoin(Company, Company.id == Job.company_id)
                    .options(undefer(Job.source_site), undefer(Job.source_job_id))
                    .filter(Job.id.in_(chunk_ids), Job.is_deleted.is_(False))
                    .all()
                )
                if rows:
                    yield self.build_documents_for_rows(db, rows)
            return

        offset = 0
        while True:
            rows = (
                db.query(Job, Company)
                .outerjoin(Company, Company.id == Job.company_id)
                .options(undefer(Job.source_site), undefer(Job.source_job_id))
                .filter(Job.is_deleted.is_(False))
                .order_by(Job.created_at.asc(), Job.id.asc())
                .offset(offset)
                .limit(effective_batch_size)
                .all()
            )
            if not rows:
                break
            yield self.build_documents_for_rows(db, rows)
            offset += len(rows)

    def sync_documents(
        self,
        documents: Sequence[dict[str, Any]],
        *,
        wait: bool = False,
    ) -> int:
        """Directly upsert pre-built documents into Meilisearch."""
        if not documents:
            return 0
        self._ensure_settings_once()
        task = self.index.add_documents(list(documents), primary_key="id")
        if wait:
            self._wait_task(task)
        return len(documents)

    def sync_job_id(
        self,
        db: Session,
        job_id: UUID | str,
        *,
        wait: bool = False,
    ) -> bool:
        """Synchronize one job (by UUID or external job_id) to Meilisearch idempotently."""
        parsed_uuid: UUID | None = None
        if isinstance(job_id, UUID):
            parsed_uuid = job_id
        else:
            try:
                parsed_uuid = UUID(str(job_id))
            except ValueError:
                parsed_uuid = None

        query = (
            db.query(Job, Company)
            .outerjoin(Company, Company.id == Job.company_id)
            .options(undefer(Job.source_site), undefer(Job.source_job_id))
        )
        if parsed_uuid is not None:
            row = query.filter(Job.id == parsed_uuid).one_or_none()
        else:
            row = query.filter(Job.job_id == str(job_id)).one_or_none()

        if row is None:
            if parsed_uuid is not None:
                self.delete_by_db_id(parsed_uuid, wait=wait)
            else:
                self.delete_job_id(str(job_id), wait=wait)
            return False

        job, company = row
        if job.is_deleted:
            self.delete_job_id(job.job_id, wait=wait)
            return False

        docs = self.build_documents_for_rows(db, [(job, company)])
        self.sync_documents(docs, wait=wait)
        return True

    def sync_job_ids(
        self,
        db: Session,
        job_ids: Sequence[UUID],
        *,
        batch_size: int = 500,
        wait: bool = False,
    ) -> dict[str, int]:
        """Synchronize multiple PostgreSQL Job UUIDs (upserting active, deleting soft-deleted)."""
        unique_ids = list(dict.fromkeys(job_ids))
        if not unique_ids:
            return {"indexed": 0, "deleted": 0}
        self._ensure_settings_once()

        indexed = 0
        for batch_docs in self.iter_job_document_batches(
            db, job_ids=unique_ids, batch_size=batch_size
        ):
            task = self.index.add_documents(batch_docs, primary_key="id")
            if wait:
                self._wait_task(task)
            indexed += len(batch_docs)

        deleted_rows = (
            db.query(Job.job_id)
            .filter(Job.id.in_(unique_ids), Job.is_deleted.is_(True))
            .all()
        )
        deleted_raw_ids = [str(row[0]) for row in deleted_rows if row[0]]
        if deleted_raw_ids:
            del_task = self.index.delete_documents(
                filter=_build_in_filter("job_id", deleted_raw_ids)
            )
            if wait:
                self._wait_task(del_task)

        return {"indexed": indexed, "deleted": len(deleted_raw_ids)}

    def sync_company_jobs(
        self,
        db: Session,
        company_id: UUID,
        *,
        batch_size: int = 500,
        wait: bool = False,
    ) -> dict[str, int]:
        """Re-sync all non-deleted jobs belonging to a company (e.g. after name change)."""
        job_ids = list(
            db.scalars(
                select(Job.id).where(
                    Job.company_id == company_id,
                    Job.is_deleted.is_(False),
                )
            ).all()
        )
        return self.sync_job_ids(db, job_ids, batch_size=batch_size, wait=wait)

    def delete_job_id(self, job_id: str, *, wait: bool = False) -> None:
        """Delete one job document by its raw external `job_id`."""
        try:
            task = self.index.delete_document(encode_meilisearch_doc_id(job_id))
            if wait:
                self._wait_task(task)
        except MeilisearchApiError as exc:
            if exc.code != "index_not_found":
                raise

    def delete_by_db_id(self, db_id: UUID | str, *, wait: bool = False) -> None:
        """Delete one job document by its PostgreSQL `db_id` UUID filter."""
        try:
            task = self.index.delete_documents(
                filter=f"db_id = {_escape_filter_string(str(db_id))}"
            )
            if wait:
                self._wait_task(task)
        except MeilisearchApiError as exc:
            if exc.code != "index_not_found":
                raise

    def reindex_all(
        self,
        db: Session,
        *,
        batch_size: int = 500,
        reset_index: bool = False,
        wait: bool = True,
    ) -> dict[str, int]:
        """Idempotently rebuild the Meilisearch index from all non-deleted PostgreSQL jobs."""
        self.ensure_index_settings(wait=True)
        if reset_index:
            clear_task = self.index.delete_all_documents()
            if wait:
                self._wait_task(clear_task)

        indexed = 0
        batches = 0
        for batch_docs in self.iter_job_document_batches(db, batch_size=batch_size):
            task = self.index.add_documents(batch_docs, primary_key="id")
            if wait:
                self._wait_task(task, timeout_ms=120000)
            indexed += len(batch_docs)
            batches += 1

        deleted = 0
        if not reset_index:
            deleted_job_ids = [
                str(jid)
                for jid in db.scalars(
                    select(Job.job_id).where(Job.is_deleted.is_(True))
                ).all()
                if jid
            ]
            if deleted_job_ids:
                step = max(1, int(batch_size))
                for start in range(0, len(deleted_job_ids), step):
                    chunk = deleted_job_ids[start : start + step]
                    del_task = self.index.delete_documents(
                        filter=_build_in_filter("job_id", chunk)
                    )
                    if wait:
                        self._wait_task(del_task)
                    deleted += len(chunk)

        stats = self.index.get_stats()
        total_in_index = (
            int(stats.number_of_documents)
            if hasattr(stats, "number_of_documents")
            else int(stats.get("numberOfDocuments", indexed))
        )
        return {
            "indexed": indexed,
            "deleted": deleted,
            "batches": batches,
            "total_in_index": total_in_index,
        }

    def search_documents(
        self,
        query: str = "",
        *,
        filter_expression: str | None = None,
        sort: list[str] | None = None,
        facets: list[str] | None = None,
        page: int | None = None,
        hits_per_page: int | None = None,
        offset: int | None = None,
        limit: int | None = None,
        retrieval_mode: str = "lexical",
        semantic_ratio: float | None = None,
        query_vector: Sequence[float] | None = None,
        matching_strategy: str = "all",
        show_ranking_score: bool = False,
        attributes_to_retrieve: list[str] | None = None,
    ) -> dict[str, Any]:
        """Run a lexical, semantic, or hybrid search directly against Meilisearch."""
        params: dict[str, Any] = {}
        if filter_expression:
            params["filter"] = filter_expression
        if sort:
            params["sort"] = list(sort)
        if facets:
            params["facets"] = list(facets)
        if page is not None and hits_per_page is not None:
            params["page"] = int(page)
            params["hitsPerPage"] = int(hits_per_page)
        else:
            if offset is not None:
                params["offset"] = int(offset)
            if limit is not None:
                params["limit"] = int(limit)
        if matching_strategy:
            params["matchingStrategy"] = matching_strategy
        if show_ranking_score:
            params["showRankingScore"] = True
        if attributes_to_retrieve is not None:
            params["attributesToRetrieve"] = list(attributes_to_retrieve)

        effective_query = query
        if retrieval_mode in {"semantic", "hybrid"}:
            ratio = (
                float(semantic_ratio)
                if semantic_ratio is not None
                else (1.0 if retrieval_mode == "semantic" else 0.5)
            )
            if query_vector is not None:
                params["vector"] = [float(v) for v in query_vector]
                params["hybrid"] = {
                    "embedder": MEILISEARCH_EMBEDDER_NAME,
                    "semanticRatio": ratio,
                }
                if retrieval_mode == "semantic":
                    effective_query = ""
            elif self.uses_user_provided_embedder and query.strip():
                provider = self.get_vector_provider()
                if provider is not None:
                    params["vector"] = provider.embed_query(query)
                    params["hybrid"] = {
                        "embedder": MEILISEARCH_EMBEDDER_NAME,
                        "semanticRatio": ratio,
                    }
                    if retrieval_mode == "semantic":
                        effective_query = ""
            elif self.uses_rest_embedder and query.strip():
                params["hybrid"] = {
                    "embedder": MEILISEARCH_EMBEDDER_NAME,
                    "semanticRatio": ratio,
                }

        return self.index.search(effective_query, params)

    def _compile_scope_search_params(
        self,
        db: Session,
        scope: JobSearchScopeSchema,
        *,
        retrieval_mode: str,
        query_vector: Sequence[float] | None = None,
    ) -> tuple[str, str | None, bool, str, Sequence[float] | None]:
        """Return (query_text, filter_expression, impossible, effective_mode, vector)."""
        filter_expr, impossible = build_meilisearch_filter(scope, db=db)
        if impossible:
            return "", None, True, retrieval_mode, None

        if retrieval_mode == "lexical":
            query_text = extract_meilisearch_query_text(scope)
            return query_text, filter_expr, False, "lexical", None

        semantic_text = extract_semantic_query_text(scope)
        if not semantic_text:
            query_text = extract_meilisearch_query_text(scope)
            return query_text, filter_expr, False, "lexical", None

        prior_query = extract_meilisearch_query_text(scope, exclude_last_layer=True)
        combined_query = " ".join(
            part for part in (prior_query, semantic_text) if part
        ).strip()

        vector = query_vector
        if vector is None and self.uses_user_provided_embedder:
            provider = self.get_vector_provider()
            if provider is not None:
                vector = provider.embed_query(semantic_text)

        return combined_query, filter_expr, False, retrieval_mode, vector

    def search_scope(
        self,
        db: Session,
        scope: JobSearchScopeSchema,
        *,
        retrieval_mode: str = "lexical",
        page: int = 1,
        page_size: int = 20,
        include_facets: bool = True,
        query_vector: Sequence[float] | None = None,
    ) -> MeilisearchScopeSearchResult:
        """Execute a paginated multi-layer search scope on Meilisearch."""
        (
            query_text,
            filter_expr,
            impossible,
            effective_mode,
            resolved_vector,
        ) = self._compile_scope_search_params(
            db,
            scope,
            retrieval_mode=retrieval_mode,
            query_vector=query_vector,
        )
        if impossible:
            facets = (
                self.build_facets_for_scope(db, scope, retrieval_mode=retrieval_mode)
                if include_facets
                else None
            )
            return MeilisearchScopeSearchResult(
                hits=[],
                total=0,
                ranked_candidate_count=0 if retrieval_mode != "lexical" else None,
                facets=facets,
            )

        sort: list[str] | None = None
        if effective_mode == "lexical" and not query_text:
            sort = ["posted_date_ts:desc", "created_at_ts:desc"]

        is_ranked = effective_mode in {"semantic", "hybrid"}
        if is_ranked:
            offset = (page - 1) * page_size
            # Cap ranked retrieval cleanly at RANKED_RESULT_LIMIT (1000).
            if offset >= RANKED_RESULT_LIMIT:
                raw_response = self.search_documents(
                    query_text,
                    filter_expression=filter_expr,
                    offset=0,
                    limit=0,
                    retrieval_mode=effective_mode,
                    query_vector=resolved_vector,
                    attributes_to_retrieve=["id", "db_id", "job_id"],
                )
                estimated = int(
                    raw_response.get("totalHits")
                    if raw_response.get("totalHits") is not None
                    else raw_response.get("estimatedTotalHits", 0)
                )
                total = min(estimated, RANKED_RESULT_LIMIT)
                hits: list[dict[str, Any]] = []
            else:
                effective_limit = min(page_size, RANKED_RESULT_LIMIT - offset)
                raw_response = self.search_documents(
                    query_text,
                    filter_expression=filter_expr,
                    page=page,
                    hits_per_page=page_size,
                    retrieval_mode=effective_mode,
                    query_vector=resolved_vector,
                    show_ranking_score=True,
                    attributes_to_retrieve=["id", "db_id", "job_id"],
                )
                estimated = int(
                    raw_response.get("totalHits")
                    if raw_response.get("totalHits") is not None
                    else raw_response.get("estimatedTotalHits", 0)
                )
                total = min(estimated, RANKED_RESULT_LIMIT)
                hits = list(raw_response.get("hits") or [])[:effective_limit]
            ranked_candidate_count: int | None = min(estimated, RANKED_RESULT_LIMIT)
        else:
            raw_response = self.search_documents(
                query_text,
                filter_expression=filter_expr,
                sort=sort,
                page=page,
                hits_per_page=page_size,
                retrieval_mode="lexical",
                attributes_to_retrieve=["id", "db_id", "job_id"],
            )
            total = int(
                raw_response.get("totalHits")
                if raw_response.get("totalHits") is not None
                else raw_response.get("estimatedTotalHits", 0)
            )
            hits = list(raw_response.get("hits") or [])
            ranked_candidate_count = None

        facets = (
            self.build_facets_for_scope(db, scope, retrieval_mode=retrieval_mode)
            if include_facets
            else None
        )
        return MeilisearchScopeSearchResult(
            hits=hits,
            total=total,
            ranked_candidate_count=ranked_candidate_count,
            facets=facets,
        )

    def collect_scope_hits(
        self,
        db: Session,
        scope: JobSearchScopeSchema,
        *,
        retrieval_mode: str = "lexical",
        max_rows: int = JOB_SEARCH_EXPORT_MAX_ROWS,
        query_vector: Sequence[float] | None = None,
    ) -> tuple[list[dict[str, Any]], int]:
        """Collect ordered Meilisearch hits for CSV export with exact row-limit checking."""
        (
            query_text,
            filter_expr,
            impossible,
            effective_mode,
            resolved_vector,
        ) = self._compile_scope_search_params(
            db,
            scope,
            retrieval_mode=retrieval_mode,
            query_vector=query_vector,
        )
        if impossible:
            return [], 0

        is_ranked = effective_mode in {"semantic", "hybrid"}
        sort: list[str] | None = (
            ["posted_date_ts:desc", "created_at_ts:desc"]
            if (effective_mode == "lexical" and not query_text)
            else None
        )
        fetch_cap = (
            min(max_rows + 1, RANKED_RESULT_LIMIT) if is_ranked else (max_rows + 1)
        )
        raw_response = self.search_documents(
            query_text,
            filter_expression=filter_expr,
            sort=sort,
            offset=0,
            limit=fetch_cap,
            retrieval_mode=effective_mode,
            query_vector=resolved_vector,
            attributes_to_retrieve=["id", "db_id", "job_id"],
        )
        hits = list(raw_response.get("hits") or [])
        estimated = int(
            raw_response.get("totalHits")
            if raw_response.get("totalHits") is not None
            else raw_response.get("estimatedTotalHits", len(hits))
        )
        total = min(estimated, RANKED_RESULT_LIMIT) if is_ranked else max(estimated, len(hits))
        return hits, total

    def build_facets_for_scope(
        self,
        db: Session,
        scope: JobSearchScopeSchema,
        *,
        retrieval_mode: str = "lexical",
    ) -> JobSearchFacetsSchema:
        """Compute disjunctive facet counts in one Meilisearch multi_search round-trip."""
        facet_scope = scope
        if retrieval_mode in {"semantic", "hybrid"} and extract_semantic_query_text(scope):
            facet_scope = build_semantic_candidate_scope(scope)

        query_text = extract_meilisearch_query_text(facet_scope)
        dimensions = (
            ("sources", _SOURCE_FACET_FIELDS, "source_site"),
            ("employment_types", _EMPLOYMENT_TYPE_FACET_FIELDS, "employment_type_codes"),
            (
                "source_classifications",
                _CLASSIFICATION_FACET_FIELDS,
                "source_classification_ids",
            ),
        )
        queries: list[dict[str, Any]] = []
        active_dimensions: list[tuple[str, str]] = []
        counts_by_dimension: dict[str, dict[str, int]] = {
            "sources": {},
            "employment_types": {},
            "source_classifications": {},
        }

        for dim_name, exclude_fields, facet_attr in dimensions:
            filter_expr, impossible = build_meilisearch_filter(
                facet_scope,
                db=db,
                exclude_fields=exclude_fields,
            )
            if impossible:
                continue
            q_payload: dict[str, Any] = {
                "indexUid": self.index_name,
                "q": query_text,
                "facets": [facet_attr],
                "limit": 0,
                "matchingStrategy": "all",
            }
            if filter_expr:
                q_payload["filter"] = filter_expr
            queries.append(q_payload)
            active_dimensions.append((dim_name, facet_attr))

        if queries:
            multi_res = self._client.multi_search(queries)
            results = multi_res.get("results") or []
            for (dim_name, facet_attr), res in zip(active_dimensions, results):
                dist = (res.get("facetDistribution") or {}).get(facet_attr) or {}
                counts_by_dimension[dim_name] = {
                    str(key): int(val) for key, val in dist.items()
                }

        return self._assemble_facet_schema(db, counts_by_dimension)

    def _assemble_facet_schema(
        self,
        db: Session,
        counts: dict[str, dict[str, int]],
    ) -> JobSearchFacetsSchema:
        from app.schemas.job_search import (
            JOB_ORIGIN_LABELS,
            JobSearchFacetOptionSchema,
            JobSearchFacetsSchema,
        )

        source_counts = counts.get("sources") or {}
        sources = [
            JobSearchFacetOptionSchema(
                id=source_site,
                label=label,
                count=source_counts.get(source_site, 0),
                order=order,
            )
            for order, (source_site, label) in enumerate(
                JOB_ORIGIN_LABELS.items(), start=1
            )
        ]

        emp_counts = counts.get("employment_types") or {}
        bind = db.get_bind()
        table_names = set(inspect(bind).get_table_names()) if bind is not None else set()

        employment_types: list[JobSearchFacetOptionSchema] = []
        if "employment_types" in table_names:
            catalog = db.query(
                EmploymentType.code,
                EmploymentType.label,
                EmploymentType.sort_order,
            ).order_by(EmploymentType.sort_order)
            employment_types = [
                JobSearchFacetOptionSchema(
                    id=item.code,
                    label=item.label,
                    count=emp_counts.get(item.code, 0),
                    order=item.sort_order,
                )
                for item in catalog
            ]

        cls_counts = counts.get("source_classifications") or {}
        source_classifications: list[JobSearchFacetOptionSchema] = []
        if {
            "job_source_classification_paths",
            "job_source_classification_path_nodes",
        }.issubset(table_names):
            rows = source_classification_catalog_query(db).all()
            seen_ids: set[str] = set()
            current_path_id = None
            breadcrumb: list[str] = []
            for row in rows:
                if row.id != current_path_id:
                    current_path_id = row.id
                    breadcrumb = []
                breadcrumb.append(row.label)
                if row.source_classification_id in seen_ids:
                    continue
                seen_ids.add(row.source_classification_id)
                source_classifications.append(
                    JobSearchFacetOptionSchema(
                        id=row.source_classification_id,
                        label=row.label,
                        count=cls_counts.get(row.source_classification_id, 0),
                        order=len(source_classifications) + 1,
                        source=row.source_site,
                        path=" / ".join(breadcrumb),
                    )
                )

        return JobSearchFacetsSchema(
            sources=sources,
            employment_types=employment_types,
            source_classifications=source_classifications,
        )

    def get_similar_jobs(
        self,
        source_job_id: str,
        *,
        limit: int = 50,
        offset: int = 0,
        filter_expression: str | None = None,
        embedder: str = MEILISEARCH_EMBEDDER_NAME,
    ) -> list[MeilisearchSimilarHit]:
        """Query Meilisearch `similar` vector endpoint for Related Jobs candidates."""
        if limit <= 0:
            return []
        params: dict[str, Any] = {
            "id": encode_meilisearch_doc_id(source_job_id),
            "embedder": embedder,
            "limit": int(limit),
            "offset": int(offset),
            "showRankingScore": True,
            "attributesToRetrieve": ["id", "db_id", "job_id", "title"],
        }
        if filter_expression:
            params["filter"] = filter_expression

        try:
            response = self.index.get_similar_documents(params)
        except MeilisearchApiError as exc:
            if exc.code in {
                "not_found_similar_id",
                "invalid_similar_id",
                "index_not_found",
                "invalid_similar_embedder",
            }:
                return []
            raise

        hits: list[MeilisearchSimilarHit] = []
        for item in response.get("hits") or []:
            ranking_score = float(item.get("_rankingScore", 0.5))
            # Meilisearch vector _rankingScore = (1 + cosine_similarity) / 2.
            cosine_score = max(0.0, min(1.0, (2.0 * ranking_score) - 1.0))
            hits.append(
                MeilisearchSimilarHit(
                    doc_id=str(item.get("id", "")),
                    db_id=str(item["db_id"]) if item.get("db_id") else None,
                    job_id=str(item.get("job_id") or item.get("id") or ""),
                    title=str(item.get("title") or ""),
                    cosine_score=cosine_score,
                    ranking_score=ranking_score,
                )
            )
        return hits


_default_service_lock = Lock()
_default_service: MeilisearchSyncService | None = None


def get_meilisearch_service() -> MeilisearchSyncService:
    """Return the process-wide default MeilisearchSyncService."""
    global _default_service
    if _default_service is not None:
        return _default_service
    with _default_service_lock:
        if _default_service is None:
            _default_service = MeilisearchSyncService()
    return _default_service


def reset_default_meilisearch_service() -> None:
    """Reset the cached default singleton (useful in tests after env overrides)."""
    global _default_service
    with _default_service_lock:
        _default_service = None


def sync_job_id_best_effort(
    db: Session,
    job_id: UUID | str,
    *,
    service: MeilisearchSyncService | None = None,
) -> bool:
    """Synchronize one job to Meilisearch without ever failing the caller's write path."""
    if service is None and (not isinstance(db, Session) or _is_sqlite_session(db)):
        return False
    target = service or get_meilisearch_service()
    if service is None and not target.is_available():
        return False
    try:
        return target.sync_job_id(db, job_id, wait=False)
    except (MeilisearchError, requests.RequestException, OSError, RuntimeError) as exc:
        logger.warning("Best-effort Meilisearch sync failed for job_id=%s: %s", job_id, exc)
        return False


def sync_job_ids_best_effort(
    db: Session,
    job_ids: Sequence[UUID],
    *,
    service: MeilisearchSyncService | None = None,
) -> dict[str, int]:
    """Synchronize multiple jobs to Meilisearch without failing the caller."""
    if not job_ids:
        return {"indexed": 0, "deleted": 0}
    if service is None and (not isinstance(db, Session) or _is_sqlite_session(db)):
        return {"indexed": 0, "deleted": 0}
    target = service or get_meilisearch_service()
    if service is None and not target.is_available():
        return {"indexed": 0, "deleted": 0}
    try:
        return target.sync_job_ids(db, job_ids, wait=False)
    except (MeilisearchError, requests.RequestException, OSError, RuntimeError) as exc:
        logger.warning(
            "Best-effort Meilisearch batch sync failed for %d jobs: %s",
            len(job_ids),
            exc,
        )
        return {"indexed": 0, "deleted": 0}


def sync_company_jobs_best_effort(
    db: Session,
    company_id: UUID,
    *,
    service: MeilisearchSyncService | None = None,
) -> dict[str, int]:
    """Re-sync all active jobs of a company after company name updates."""
    if service is None and (not isinstance(db, Session) or _is_sqlite_session(db)):
        return {"indexed": 0, "deleted": 0}
    target = service or get_meilisearch_service()
    if service is None and not target.is_available():
        return {"indexed": 0, "deleted": 0}
    try:
        return target.sync_company_jobs(db, company_id, wait=False)
    except (MeilisearchError, requests.RequestException, OSError, RuntimeError) as exc:
        logger.warning(
            "Best-effort Meilisearch company sync failed for company_id=%s: %s",
            company_id,
            exc,
        )
        return {"indexed": 0, "deleted": 0}


def delete_job_id_best_effort(
    job_id: str,
    *,
    db: Session | None = None,
    service: MeilisearchSyncService | None = None,
) -> bool:
    """Remove a deleted job document from Meilisearch without failing the caller."""
    if service is None and _is_sqlite_session(db):
        return False
    target = service or get_meilisearch_service()
    if service is None and not target.is_available():
        return False
    try:
        target.delete_job_id(job_id, wait=False)
        return True
    except (MeilisearchError, requests.RequestException, OSError, RuntimeError) as exc:
        logger.warning(
            "Best-effort Meilisearch delete failed for job_id=%s: %s", job_id, exc
        )
        return False


def _ensure_post_commit_hooks(db: Session) -> None:
    if db.info.get(_POST_COMMIT_HOOK_INSTALLED_KEY):
        return
    db.info[_POST_COMMIT_HOOK_INSTALLED_KEY] = True

    def _on_after_commit(session: Session) -> None:
        pending_jobs: list[UUID] = list(
            dict.fromkeys(session.info.pop(_POST_COMMIT_JOB_IDS_KEY, []))
        )
        pending_companies: list[UUID] = list(
            dict.fromkeys(session.info.pop(_POST_COMMIT_COMPANY_IDS_KEY, []))
        )
        if not pending_jobs and not pending_companies:
            return
        if _is_sqlite_session(session):
            return
        target = get_meilisearch_service()
        if not target.is_available():
            return
        if pending_jobs:
            sync_job_ids_best_effort(session, pending_jobs, service=target)
        for company_id in pending_companies:
            sync_company_jobs_best_effort(session, company_id, service=target)

    def _on_after_rollback(session: Session, *_args: Any) -> None:
        session.info.pop(_POST_COMMIT_JOB_IDS_KEY, None)
        session.info.pop(_POST_COMMIT_COMPANY_IDS_KEY, None)

    event.listen(db, "after_commit", _on_after_commit)
    event.listen(db, "after_rollback", _on_after_rollback)
    event.listen(db, "after_soft_rollback", _on_after_rollback)


def schedule_post_commit_job_sync(db: Session, job_id: UUID) -> None:
    """Queue a Job UUID to sync to Meilisearch once the current transaction commits."""
    if _is_sqlite_session(db):
        return
    _ensure_post_commit_hooks(db)
    pending = db.info.setdefault(_POST_COMMIT_JOB_IDS_KEY, [])
    if job_id not in pending:
        pending.append(job_id)


def schedule_post_commit_company_sync(db: Session, company_id: UUID) -> None:
    """Queue a Company UUID to re-sync its jobs to Meilisearch once committed."""
    if _is_sqlite_session(db):
        return
    _ensure_post_commit_hooks(db)
    pending = db.info.setdefault(_POST_COMMIT_COMPANY_IDS_KEY, [])
    if company_id not in pending:
        pending.append(company_id)


__all__ = [
    "MEILISEARCH_EMBEDDER_NAME",
    "MEILISEARCH_FILTERABLE_ATTRIBUTES",
    "MEILISEARCH_NON_SEPARATOR_TOKENS",
    "MEILISEARCH_SEARCHABLE_ATTRIBUTES",
    "MEILISEARCH_SORTABLE_ATTRIBUTES",
    "MEILISEARCH_TYPO_TOLERANCE",
    "DeterministicHashVectorProvider",
    "GeminiEmbeddingProvider",
    "MeilisearchScopeSearchResult",
    "MeilisearchSimilarHit",
    "MeilisearchSyncError",
    "MeilisearchSyncService",
    "OnnxEmbeddingProvider",
    "VectorProvider",
    "build_gemini_rest_embedder_config",
    "build_index_settings",
    "build_job_document",
    "build_meilisearch_filter",
    "build_user_provided_embedder_config",
    "delete_job_id_best_effort",
    "encode_meilisearch_doc_id",
    "get_meilisearch_service",
    "reset_default_meilisearch_service",
    "schedule_post_commit_company_sync",
    "schedule_post_commit_job_sync",
    "sync_company_jobs_best_effort",
    "sync_job_id_best_effort",
    "sync_job_ids_best_effort",
]
