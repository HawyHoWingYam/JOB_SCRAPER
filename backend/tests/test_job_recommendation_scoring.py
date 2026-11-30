import pytest

from app.services.job_recommendation_service import _combined_score


def test_related_jobs_uses_semantic_skill_and_freshness_weights() -> None:
    assert _combined_score(0.97, 1.0, 1.0) == pytest.approx(0.976)
    assert _combined_score(1.0, 0.0, 0.0) == pytest.approx(0.80)
    assert _combined_score(0.0, 1.0, 0.0) == pytest.approx(0.15)
    assert _combined_score(0.0, 0.0, 1.0) == pytest.approx(0.05)
