from __future__ import annotations

import json

from app.messaging.event_envelope import build_event_envelope
from app.messaging.redis_stream_bus import RedisStreamBus
from app.messaging.topics import STREAM_JOB_LIFECYCLE


class _FakeRedis:
    def __init__(self) -> None:
        self.entries: list[tuple[str, dict[str, str]]] = []

    def xadd(self, topic: str, values: dict[str, str]) -> str:
        self.entries.append((topic, values))
        return "1-0"


def test_event_envelope_round_trip_has_no_application_version_field() -> None:
    fake_redis = _FakeRedis()
    bus = RedisStreamBus(redis_client=fake_redis)
    envelope = build_event_envelope(
        event_id="event-1",
        event_type="job.ingested",
        aggregate_type="job",
        aggregate_id="job-1",
        source_service="ingest-worker",
        occurred_at="2026-07-26T12:00:00+00:00",
        payload={"job_id": "job-1"},
    )

    message_id = bus.publish(STREAM_JOB_LIFECYCLE, envelope)

    assert message_id == "1-0"
    topic, values = fake_redis.entries[0]
    serialized = json.loads(values["data"])
    assert topic == STREAM_JOB_LIFECYCLE
    assert serialized == {
        "event_id": "event-1",
        "event_type": "job.ingested",
        "aggregate_type": "job",
        "aggregate_id": "job-1",
        "source_service": "ingest-worker",
        "occurred_at": "2026-07-26T12:00:00+00:00",
        "payload": {"job_id": "job-1"},
    }

    decoded = bus._decode_stream_entries([("1-0", values)])
    assert decoded[0].event == envelope
