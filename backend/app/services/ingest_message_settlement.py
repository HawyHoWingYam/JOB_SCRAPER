"""Transaction-owned input identity and durable ingest settlement events."""

from __future__ import annotations

import hashlib
import json
from typing import Any

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.messaging.topics import STREAM_JOB_LIFECYCLE
from app.models.event_outbox import EventOutbox
from app.repositories.event_outbox_repository import EventOutboxRepository
from app.workers.event_types import INGEST_MESSAGE_SETTLED_EVENT_TYPE


def _digest(value: Any) -> str:
    encoded = json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, allow_nan=False
    ).encode("utf-8")
    return hashlib.sha256(encoded).hexdigest()


class IngestMessageSettlement:
    """Fence replay in the caller's transaction; never commit or publish here.

    Published settlement events remain receipts. Deleting them removes this
    protection. Redis delivery itself can repeat independently of settlement.
    """

    def __init__(self, event: Any, outbox_repository: EventOutboxRepository):
        event_id = getattr(event, "event_id", None)
        if not isinstance(event_id, str) or not event_id.strip():
            raise ValueError("Ingest event_id must be a nonblank stable identity")
        self.event_id = event_id
        self.source_service = getattr(event, "source_service", None) or ""
        self.aggregate_id = _digest([self.source_service, self.event_id])
        self.fingerprint = _digest(
            {
                "event_type": event.event_type,
                "aggregate_type": getattr(event, "aggregate_type", None),
                "aggregate_id": getattr(event, "aggregate_id", None),
                "payload": event.payload,
            }
        )
        lock_digest = hashlib.sha256(
            f"ingest-message-settlement:{self.aggregate_id}".encode("ascii")
        ).digest()
        self.lock_key = int.from_bytes(lock_digest[:8], "big", signed=True)
        self.outbox_repository = outbox_repository

    def is_replay(self, db: Session) -> bool:
        # Acquire in the outer transaction, before the tentative-write savepoint.
        # A waiter then reads the committed outcome under READ COMMITTED.
        db.execute(
            text("SELECT pg_advisory_xact_lock(CAST(:lock_key AS BIGINT))"),
            {"lock_key": self.lock_key},
        )
        receipt = (
            db.query(EventOutbox)
            .filter_by(
                aggregate_id=self.aggregate_id,
                aggregate_type="ingest_message",
                event_type=INGEST_MESSAGE_SETTLED_EVENT_TYPE,
                source_service="ingest-worker",
                topic=STREAM_JOB_LIFECYCLE,
            )
            .one_or_none()
        )
        if receipt is None:
            return False
        if receipt.payload.get("processing_fingerprint") != self.fingerprint:
            raise RuntimeError("Ingest event identity was reused with a different processing payload")
        return True

    def record(self, db: Session, *, action: str, reason: str | None = None) -> None:
        self.outbox_repository.enqueue(
            db,
            topic=STREAM_JOB_LIFECYCLE,
            aggregate_type="ingest_message",
            aggregate_id=self.aggregate_id,
            event_type=INGEST_MESSAGE_SETTLED_EVENT_TYPE,
            source_service="ingest-worker",
            payload={
                "input_event_id": self.event_id,
                "input_source_service": self.source_service,
                "processing_fingerprint": self.fingerprint,
                "action": action,
                "reason": reason,
            },
            auto_commit=False,
        )
