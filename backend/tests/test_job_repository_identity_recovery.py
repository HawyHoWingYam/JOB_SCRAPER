from unittest.mock import Mock

import pytest
from sqlalchemy.exc import IntegrityError

from app.repositories.job_repository import JobRepository


class _FlushFailingSession:
    def __init__(self):
        self.rollback_calls = 0

    def add(self, _job):
        return None

    def flush(self):
        raise IntegrityError("insert", {}, RuntimeError("duplicate"))

    def rollback(self):
        self.rollback_calls += 1


def test_source_job_integrity_recovery_uses_source_key(monkeypatch):
    db = _FlushFailingSession()
    repository = JobRepository()
    raced_job = object()
    source_lookup = Mock(return_value=raced_job)
    legacy_lookup = Mock()
    monkeypatch.setattr(repository, "get_job_by_source_key", source_lookup)
    monkeypatch.setattr(repository, "get_job_by_job_id", legacy_lookup)

    monkeypatch.setattr(
        "app.repositories.job_repository.JobDescriptionProjection.sync",
        lambda *_args, **_kwargs: None,
    )

    result = repository._create_source_job(
        db,
        {
            "job_id": "123",
            "source_site": " CTGoodJobs ",
            "source_job_id": " native-123 ",
            "title": "Platform Engineer",
            "company_id": "company-id",
        },
    )

    assert result is raced_job
    assert db.rollback_calls == 1
    source_lookup.assert_called_once_with(
        db,
        source_site="ctgoodjobs",
        source_job_id="native-123",
    )
    legacy_lookup.assert_not_called()


def test_source_job_integrity_recovery_reraises_when_source_row_is_missing(
    monkeypatch,
):
    db = _FlushFailingSession()
    repository = JobRepository()
    source_lookup = Mock(return_value=None)
    monkeypatch.setattr(repository, "get_job_by_source_key", source_lookup)
    monkeypatch.setattr(
        "app.repositories.job_repository.JobDescriptionProjection.sync",
        lambda *_args, **_kwargs: None,
    )

    with pytest.raises(IntegrityError):
        repository._create_source_job(
            db,
            {
                "job_id": "123",
                "source_site": "jobsdb",
                "source_job_id": "native-123",
                "title": "Platform Engineer",
                "company_id": "company-id",
            },
        )

    source_lookup.assert_called_once_with(
        db,
        source_site="jobsdb",
        source_job_id="native-123",
    )
