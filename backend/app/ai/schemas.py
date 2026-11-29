"""Strict Pydantic v2 output schemas for the Stage 4 AI gateway."""

from __future__ import annotations

import re
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.data.company_industries import is_valid_industry_code
from app.utils.company_descriptions import (
    COMPANY_DESCRIPTION_WHITESPACE,
    has_company_description,
)

ExperienceLevel = Literal[
    "not_specified",
    "internship",
    "entry_level",
    "junior_level",
    "mid_level",
    "senior_level",
    "lead_level",
    "manager_level",
    "director_level",
    "executive_level",
]

SkillDisposition = Literal[
    "match_existing",
    "unresolved",
    "generic",
    "rejected",
]

EmployerKind = Literal["direct", "agency"]

_PROCESS_NARRATION_PREFIXES = (
    "searching ",
    "looking up ",
    "looking for ",
    "checking ",
    "verifying ",
    "i am checking ",
    "i am verifying ",
    "i am searching ",
    "i am looking up ",
    "i'm checking ",
    "i'm verifying ",
    "i'm searching ",
    "i'm looking up ",
)
_PROCESS_NARRATION_RE = re.compile(r"\bthen i(?:'| a)?ll\b|\bcondense\b|\bdistill\b")
_MARKDOWN_LINK_RE = re.compile(r"\[([^\]]+)\]\([^)]+\)")
_COMPANY_WHITESPACE_RE = re.compile(f"[{re.escape(COMPANY_DESCRIPTION_WHITESPACE)}]+")


def normalize_company_description_text(text: str) -> str:
    """Reject process narration and normalize final company description text."""
    normalized = _COMPANY_WHITESPACE_RE.sub(" ", str(text or ""))
    normalized = _MARKDOWN_LINK_RE.sub(r"\1", normalized).strip(
        COMPANY_DESCRIPTION_WHITESPACE
    )
    if not has_company_description(normalized):
        raise ValueError("LLM returned an empty company description")

    lowered = normalized.lower()
    if lowered.startswith(_PROCESS_NARRATION_PREFIXES) and _PROCESS_NARRATION_RE.search(
        lowered
    ):
        raise ValueError(
            "LLM returned process narration instead of a final company description"
        )

    return normalized


class JobInsightSkillOutput(BaseModel):
    """Structured Skill Mention projection emitted by Job Insight extraction."""

    model_config = ConfigDict(extra="ignore")

    name: str = Field(min_length=1)
    disposition: SkillDisposition
    existing_skill: str | None = None
    evidence: str | None = None
    decision_reason: str | None = None

    @model_validator(mode="before")
    @classmethod
    def _coerce_aliases(cls, value: Any) -> Any:
        if not isinstance(value, dict):
            return value
        data = dict(value)
        if not data.get("name"):
            fallback = data.get("skill") or data.get("raw")
            if fallback is not None:
                data["name"] = fallback
        if not data.get("existing_skill") and data.get("canonical") is not None:
            data["existing_skill"] = data["canonical"]
        if isinstance(data.get("disposition"), str):
            data["disposition"] = data["disposition"].strip().lower()
        return data

    @field_validator("name")
    @classmethod
    def _strip_name(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("skill name must be a non-empty string")
        return cleaned

    @field_validator("existing_skill", "evidence", "decision_reason", mode="before")
    @classmethod
    def _strip_optional_text(cls, value: Any) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        return cleaned or None

    @model_validator(mode="after")
    def _check_match_existing(self) -> JobInsightSkillOutput:
        if self.disposition == "match_existing" and not self.existing_skill:
            raise ValueError("existing_skill is required for match_existing")
        return self

    @property
    def canonical(self) -> str | None:
        return self.existing_skill

    @property
    def raw(self) -> str:
        return self.name

    def to_item_dict(self) -> dict[str, Any]:
        item: dict[str, Any] = {
            "name": self.name,
            "disposition": self.disposition,
        }
        if self.existing_skill:
            item["existing_skill"] = self.existing_skill
        if self.evidence:
            item["evidence"] = self.evidence
        if self.decision_reason:
            item["decision_reason"] = self.decision_reason
        return item


class JobInsightExperienceOutput(BaseModel):
    """Structured experience requirement extracted from a Job posting."""

    model_config = ConfigDict(extra="ignore")

    experience_level: ExperienceLevel = "not_specified"
    experience_min_years: int | None = None
    experience_max_years: int | None = None
    summary: str | None = None
    evidence: list[str] = Field(default_factory=list, max_length=3)

    @field_validator("experience_level", mode="before")
    @classmethod
    def _normalize_level(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("experience_min_years", "experience_max_years", mode="before")
    @classmethod
    def _validate_non_bool_int(cls, value: Any) -> int | None:
        if value is None:
            return None
        if isinstance(value, bool) or not isinstance(value, int) or value < 0:
            raise ValueError("experience years must be a non-negative integer or null")
        return value

    @field_validator("summary", mode="before")
    @classmethod
    def _validate_summary(cls, value: Any) -> str | None:
        if value is None:
            return None
        if not isinstance(value, str):
            raise TypeError("experience.summary must be a string or null")
        cleaned = value.strip()
        return cleaned or None

    @field_validator("evidence", mode="before")
    @classmethod
    def _validate_evidence(cls, value: Any) -> list[str]:
        if not isinstance(value, list):
            raise TypeError("experience.evidence must be a list of at most three strings")
        if len(value) > 3 or any(not isinstance(item, str) for item in value):
            raise ValueError("experience.evidence must be a list of at most three strings")
        return [item.strip() for item in value if item.strip()]

    @model_validator(mode="after")
    def _check_bounds(self) -> JobInsightExperienceOutput:
        if (
            self.experience_min_years is not None
            and self.experience_max_years is not None
            and self.experience_max_years < self.experience_min_years
        ):
            raise ValueError(
                "experience.experience_max_years cannot be below the minimum"
            )
        return self

    def to_experience_dict(self) -> dict[str, Any]:
        min_years = self.experience_min_years
        max_years = self.experience_max_years
        if self.experience_level == "not_specified":
            min_years = None
            max_years = None
        return {
            "experience_level": self.experience_level,
            "experience_min_years": min_years,
            "experience_max_years": max_years,
            "summary": self.summary,
            "evidence": list(self.evidence[:3]),
        }


class RelatedJobSelectionOutput(BaseModel):
    """One ranked Related Job selected from the frozen candidate list."""

    model_config = ConfigDict(extra="ignore")

    job_id: str = Field(min_length=1)
    reason: str = Field(min_length=1, max_length=300)

    @field_validator("job_id", "reason")
    @classmethod
    def _strip_required(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("value must be non-empty")
        if len(cleaned) > 300:
            raise ValueError("value must be at most 300 characters")
        return cleaned


class JobInsightOutput(BaseModel):
    """Unified structured Job Intelligence payload returned by the AI gateway."""

    model_config = ConfigDict(extra="ignore")

    summary: str = Field(min_length=1)
    skills: list[JobInsightSkillOutput] = Field(default_factory=list, max_length=20)
    experience: JobInsightExperienceOutput
    related_jobs: list[RelatedJobSelectionOutput] = Field(
        default_factory=list,
        max_length=5,
    )
    confidence: float | None = Field(default=None, ge=0.0, le=1.0)

    @field_validator("summary")
    @classmethod
    def _strip_summary(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("summary must be a non-empty string")
        return cleaned

    @field_validator("confidence", mode="before")
    @classmethod
    def _coerce_confidence(cls, value: Any) -> float | None:
        if value is None or isinstance(value, bool):
            return None
        try:
            numeric = float(value)
        except (TypeError, ValueError):
            return None
        return max(0.0, min(1.0, numeric))

    @model_validator(mode="after")
    def _deduplicate_check(self) -> JobInsightOutput:
        seen_ids: set[str] = set()
        for item in self.related_jobs:
            if item.job_id in seen_ids:
                raise ValueError(f"related_jobs contains duplicate job_id: {item.job_id}")
            seen_ids.add(item.job_id)
        return self

    @property
    def experience_min_years(self) -> int | None:
        return self.experience.experience_min_years

    @property
    def experience_max_years(self) -> int | None:
        return self.experience.experience_max_years

    @property
    def related_job_ids(self) -> list[str]:
        return [item.job_id for item in self.related_jobs]

    def to_insight_dict(self) -> dict[str, Any]:
        deduped_skills: list[dict[str, Any]] = []
        seen_names: set[str] = set()
        for skill in self.skills:
            key = skill.name.lower()
            if key in seen_names:
                continue
            seen_names.add(key)
            deduped_skills.append(skill.to_item_dict())
            if len(deduped_skills) >= 20:
                break
        return {
            "summary": self.summary,
            "skills": deduped_skills,
            "experience": self.experience.to_experience_dict(),
            "related_jobs": [
                {"job_id": item.job_id, "reason": item.reason}
                for item in self.related_jobs
            ],
            "confidence": self.confidence,
        }


class CanonicalEmployerProfileOutput(BaseModel):
    """Structured employer-level enrichment output for a global CanonicalEmployer."""

    model_config = ConfigDict(extra="ignore")

    ai_description: str = Field(min_length=1)
    employer_kind: EmployerKind = "direct"
    primary_industry_code: str | None = None
    confidence: float = Field(default=0.8, ge=0.0, le=1.0)

    @field_validator("ai_description")
    @classmethod
    def _validate_description(cls, value: str) -> str:
        return normalize_company_description_text(value)

    @field_validator("employer_kind", mode="before")
    @classmethod
    def _normalize_employer_kind(cls, value: Any) -> Any:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @field_validator("primary_industry_code", mode="before")
    @classmethod
    def _validate_industry_code(cls, value: Any) -> str | None:
        if value is None:
            return None
        cleaned = str(value).strip()
        if not cleaned or cleaned.lower() in {"none", "null", "unknown"}:
            return None
        if not is_valid_industry_code(cleaned):
            raise ValueError(
                f"primary_industry_code '{cleaned}' is not a valid Company Industry code"
            )
        return cleaned


class JobsProbeOutput(BaseModel):
    """Strict probe output for the Jobs AI runtime health check."""

    model_config = ConfigDict(extra="ignore")

    status: Literal["ok"]
    items: list[str]
    count: int


class CompaniesProbeOutput(BaseModel):
    """Strict probe output for the Companies AI runtime health check."""

    model_config = ConfigDict(extra="ignore")

    status: str = Field(min_length=1)

    @field_validator("status")
    @classmethod
    def _strip_status(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("probe status must be non-empty")
        return cleaned


__all__ = [
    "CanonicalEmployerProfileOutput",
    "CompaniesProbeOutput",
    "EmployerKind",
    "ExperienceLevel",
    "JobInsightExperienceOutput",
    "JobInsightOutput",
    "JobInsightSkillOutput",
    "JobsProbeOutput",
    "RelatedJobSelectionOutput",
    "SkillDisposition",
    "normalize_company_description_text",
]
