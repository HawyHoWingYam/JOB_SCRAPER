from __future__ import annotations

import asyncio
from uuid import uuid4

import pytest

from app.ai.job_insight_extractor import JobInsightExtractor, JobInsightValidationError


class _RecordingLLM:
    def __init__(self, payload: dict[str, object]) -> None:
        self.payload = payload
        self.prompts: list[str] = []

    async def generate_json(self, prompt: str) -> dict[str, object]:
        self.prompts.append(prompt)
        return self.payload


def _valid_payload(*, related_jobs: list[dict[str, str]] | None = None) -> dict[str, object]:
    return {
        "summary": "Build reliable data services.",
        "skills": [],
        "experience": {
            "experience_level": "not_specified",
            "experience_min_years": None,
            "experience_max_years": None,
            "summary": None,
            "evidence": [],
        },
        "related_jobs": related_jobs or [],
        "confidence": 0.5,
    }


def test_extract_returns_one_valid_unified_job_insight() -> None:
    candidate_id = uuid4()
    llm = _RecordingLLM(
        {
            "summary": "Build reliable data services.",
            "skills": [
                {
                    "name": "Python",
                    "disposition": "match_existing",
                    "existing_skill": "backend.python",
                    "evidence": "Python is required.",
                }
            ],
            "experience": {
                "experience_level": "mid_level",
                "experience_min_years": 3,
                "experience_max_years": None,
                "summary": "At least 3 years of experience.",
                "evidence": ["3+ years of Python experience"],
            },
            "related_jobs": [
                {
                    "job_id": str(candidate_id),
                    "reason": "Similar backend platform responsibilities.",
                }
            ],
            "confidence": 0.93,
        }
    )
    extractor = JobInsightExtractor()
    extractor.llm = llm

    result = asyncio.run(
        extractor.extract(
            title="Backend Engineer",
            description="Build APIs with Python. 3+ years required.",
            skill_taxonomy_candidates={
                "existing_skills": ["backend.python: Python"],
                "assignable_skill_codes": ["backend.python"],
            },
            related_jobs_candidates=[
                {
                    "id": candidate_id,
                    "title": "Platform Engineer",
                    "company_name": "Example Co",
                    "combined_score": 0.88,
                }
            ],
        )
    )

    assert {
        "provider_calls": len(llm.prompts),
        "candidate_in_prompt": str(candidate_id) in llm.prompts[0],
        "skills": result["skills"],
        "related_jobs": result["related_jobs"],
    } == {
        "provider_calls": 1,
        "candidate_in_prompt": True,
        "skills": [
            {
                "name": "Python",
                "disposition": "match_existing",
                "existing_skill": "backend.python",
                "evidence": "Python is required.",
            }
        ],
        "related_jobs": [
            {
                "job_id": str(candidate_id),
                "reason": "Similar backend platform responsibilities.",
            }
        ],
    }


def test_extract_rejects_related_job_outside_frozen_candidates() -> None:
    supplied_id = uuid4()
    invented_id = uuid4()
    extractor = JobInsightExtractor()
    extractor.llm = _RecordingLLM(
        {
            "summary": "Build reliable data services.",
            "skills": [],
            "experience": {
                "experience_level": "not_specified",
                "experience_min_years": None,
                "experience_max_years": None,
                "summary": None,
                "evidence": [],
            },
            "related_jobs": [
                {"job_id": str(invented_id), "reason": "Invented by the model."}
            ],
            "confidence": 0.5,
        }
    )

    with pytest.raises(
        JobInsightValidationError,
        match="outside the frozen candidate set",
    ):
        asyncio.run(
            extractor.extract(
                title="Backend Engineer",
                description="Build APIs.",
                skill_taxonomy_candidates={
                    "existing_skills": [],
                    "assignable_skill_codes": [],
                },
                related_jobs_candidates=[{"id": supplied_id}],
            )
        )


def test_extract_accepts_empty_related_jobs_when_no_candidates_exist() -> None:
    extractor = JobInsightExtractor()
    llm = _RecordingLLM(_valid_payload())
    extractor.llm = llm

    result = asyncio.run(
        extractor.extract(
            title="Backend Engineer",
            description="Build APIs.",
            skill_taxonomy_candidates={
                "existing_skills": [],
                "assignable_skill_codes": [],
            },
            related_jobs_candidates=[],
        )
    )

    assert len(llm.prompts) == 1
    assert result["related_jobs"] == []


@pytest.mark.parametrize(
    ("mutate", "message"),
    [
        (
            lambda payload, _ids: payload.pop("experience"),
            "missing required sections: experience",
        ),
        (
            lambda payload, _ids: payload.update(
                {
                    "skills": [
                        {
                            "name": "Unknown",
                            "disposition": "match_existing",
                            "existing_skill": "unknown.code",
                        }
                    ]
                }
            ),
            "not an active assignable Skill code",
        ),
        (
            lambda payload, ids: payload.update(
                {
                    "related_jobs": [
                        {"job_id": str(ids[0]), "reason": "Same role."},
                        {"job_id": str(ids[0]), "reason": "Repeated role."},
                    ]
                }
            ),
            "is duplicated",
        ),
        (
            lambda payload, ids: payload.update(
                {
                    "related_jobs": [
                        {"job_id": str(job_id), "reason": "Same role."}
                        for job_id in ids
                    ]
                }
            ),
            "at most 5 items",
        ),
        (
            lambda payload, _ids: payload["experience"].update(
                {"experience_min_years": 5, "experience_max_years": 2}
            ),
            "cannot be below the minimum",
        ),
    ],
)
def test_validate_result_rejects_invalid_unified_sections(mutate, message) -> None:
    candidate_ids = [uuid4() for _ in range(6)]
    payload = _valid_payload()
    mutate(payload, candidate_ids)

    with pytest.raises(JobInsightValidationError, match=message):
        JobInsightExtractor().validate_result(
            payload,
            skill_taxonomy_candidates={
                "assignable_skill_codes": ["backend.python"]
            },
            related_jobs_candidates=[{"id": job_id} for job_id in candidate_ids],
        )
