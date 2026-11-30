"""Raw expiry read projection preserves status priority without mutating evidence."""

import json

import pytest

from app.models.job import Job


@pytest.mark.parametrize("encoded", (False, True))
@pytest.mark.parametrize(
    "raw, date, expired",
    [
        (
            {"expiry_date": "2000-01-01", "is_expired": False, "isExpired": True},
            "2000-01-01",
            False,
        ),
        ({"expiry_date": "9999-12-31", "is_expired": True}, "9999-12-31", True),
        (
            {"expiry_date": "2000-01-01", "is_expired": "unknown", "isExpired": False},
            "2000-01-01",
            False,
        ),
        ({"expiry_date": "2000-01-01"}, "2000-01-01", True),
        ({"expiry_date": "9999-12-31T00:00:00"}, "9999-12-31T00:00:00", False),
        (
            {"expiry_date": "2000-01-01T00:00:00+08:00"},
            "2000-01-01T00:00:00+08:00",
            True,
        ),
        ({"expiry_date": "bad", "isExpired": "no"}, "bad", False),
        ({"expiry_date": ["bad"], "is_expired": "yes"}, None, True),
        (
            {"expiry_date": {"bad": True}, "expiresAt": {"dateTimeUtc": "9999-12-31"}},
            "9999-12-31",
            False,
        ),
        ({"expiresAt": {"dateTimeUtc": 123}}, None, None),
        ({}, None, None),
    ],
)
def test_expiry_projection_retains_source_priority_and_legacy_calendar_inference(
    raw,
    date,
    expired,
    encoded,
):
    stored = json.dumps(raw) if encoded else raw
    job = Job(raw_data=stored)
    assert job.expiry_date == date
    assert job.is_expired is expired
    assert job.raw_data == stored
