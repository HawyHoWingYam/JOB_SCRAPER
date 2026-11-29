from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass
from typing import Any

from app.crawl_phases import DEFAULT_DETAIL_RETRY_STATUSES
from app.repositories.crawl_job_listing_repository import CrawlJobListingRepository
from app.repositories.crawl_job_repository import CrawlJobRepository
from app.repositories.job_repository import JobRepository
from app.services.crawl_runtime.progress_reporter import CrawlProgressReporter
from app.sources.offertoday.completeness import is_complete_offertoday_job
from app.sources.offertoday.detail_identity import (
    OfferTodayDetailIdentity,
    OfferTodayIdentityError,
    build_offertoday_identity_authority_index,
    resolve_offertoday_detail_identity,
)


class OfferTodayListingIdentityConflictError(RuntimeError):
    """Historical/current listing identity evidence conflicts during staging."""

    def __init__(self, evidence: tuple[dict[str, Any], ...]) -> None:
        self.evidence = tuple(dict(item) for item in evidence)
        self.source_job_ids = tuple(
            str(item["source_job_id"]) for item in self.evidence
        )
        super().__init__(
            "OfferToday listing identity conflict: " + ", ".join(self.source_job_ids)
        )


@dataclass(frozen=True)
class ListingBatchPersistResult:
    rows_created: int
    created_source_job_ids: tuple[str, ...]
    preexisting_staged_source_job_ids: tuple[str, ...]
    published_source_job_ids: tuple[str, ...]
    job_ids_seen: int
    skipped_existing: int
    historical_source_job_ids: tuple[str, ...] = ()
    complete_existing_source_job_ids: tuple[str, ...] = ()
    terminal_unavailable_source_job_ids: tuple[str, ...] = ()
    new_source_job_ids: tuple[str, ...] = ()
    repair_source_job_ids: tuple[str, ...] = ()
    duplicate_source_job_ids: tuple[str, ...] = ()
    raw_job_ids_seen: int = 0

    @property
    def rows_staged(self) -> int:
        """Compatibility alias for callers that still use the staging-era name."""

        return self.rows_created


def ordered_distinct_values(
    values,
    *,
    max_length: int | None = None,
) -> list[str]:
    ordered: list[str] = []
    seen: set[str] = set()
    for value in values:
        normalized = str(value or "").strip()
        if max_length is not None:
            normalized = normalized[:max_length]
        if not normalized or normalized in seen:
            continue
        seen.add(normalized)
        ordered.append(normalized)
    return ordered


def ordered_distinct_source_job_ids(payloads: list[dict[str, Any]]) -> list[str]:
    return ordered_distinct_values(payload.get("source_job_id") for payload in payloads)


def distinct_source_job_ids(payloads: list[dict[str, Any]]) -> set[str]:
    return set(ordered_distinct_source_job_ids(payloads))


def optional_int(value: Any) -> int | None:
    if value is None or value == "":
        return None
    return int(value)


def optional_str(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def listing_observation_payload(
    *,
    source_job_id: str,
    classification: str,
    payload: dict[str, Any],
) -> dict[str, Any]:
    listing_payload = payload.get("listing_payload")
    identity = resolve_offertoday_detail_identity(
        source_job_id=source_job_id,
        listing_payload=(
            dict(listing_payload) if isinstance(listing_payload, Mapping) else {}
        ),
    )
    return {
        "source_job_id": source_job_id,
        "job_id": identity.job_id,
        "encrypted_job_id": identity.encrypted_job_id,
        "encrypted_job_id_source": identity.encrypted_job_id_source,
        "classification": classification,
        "search_family": optional_str(payload.get("search_family")),
        "category_id": optional_str(
            payload.get("category_id") or payload.get("source_classification_id")
        ),
        "category_name": optional_str(
            payload.get("category_name") or payload.get("source_classification_name")
        ),
        "keyword": optional_str(payload.get("keyword")),
        "page": optional_int(
            payload.get("page")
            if payload.get("page") is not None
            else payload.get("listing_page")
        ),
    }


class CrawlListingExecutor:
    """Handles listing-batch staging, deduplication, and OfferToday identity conflict guards."""

    def __init__(
        self,
        session_factory,
        *,
        crawl_job_repository: CrawlJobRepository,
        crawl_job_listing_repository: CrawlJobListingRepository,
        job_repository: JobRepository,
        progress_reporter: CrawlProgressReporter,
    ) -> None:
        self.session_factory = session_factory
        self.crawl_job_repository = crawl_job_repository
        self.crawl_job_listing_repository = crawl_job_listing_repository
        self.job_repository = job_repository
        self.progress_reporter = progress_reporter

    def stage_listing_batch(
        self,
        *,
        crawl_job_id,
        source_site: str,
        payloads: list[dict[str, Any]],
        skip_existing: bool,
    ) -> ListingBatchPersistResult:
        db = self.session_factory()
        try:
            normalized_source = str(source_site).strip().lower()
            batch_payloads = [dict(payload or {}) for payload in payloads]
            raw_job_ids_seen = sum(
                bool(str(payload.get("source_job_id") or "").strip())
                for payload in batch_payloads
            )
            ordered_job_ids = ordered_distinct_source_job_ids(batch_payloads)
            seen_job_ids = set(ordered_job_ids)
            is_offertoday = normalized_source == "offertoday"
            if is_offertoday:
                self.crawl_job_listing_repository.acquire_offertoday_staging_lock(db)

            crawl_job = self.crawl_job_repository.get_crawl_job_by_id(
                db,
                crawl_job_id,
            )
            if crawl_job is None:
                raise ValueError(f"Crawl job not found: {crawl_job_id}")
            skip_historical_listings = (
                str(getattr(crawl_job, "trigger_type", "") or "").strip().lower()
                == "manual"
            )

            existing_jobs_by_source_id = (
                self.job_repository.list_existing_jobs_by_source_ids(
                    db,
                    source_site=normalized_source,
                    source_job_ids=ordered_job_ids,
                    raise_on_error=True,
                )
                if seen_job_ids
                else {}
            )
            published_source_job_ids = tuple(
                source_job_id
                for source_job_id in ordered_job_ids
                if source_job_id in existing_jobs_by_source_id
            )
            published_source_job_id_set = set(published_source_job_ids)
            historical_source_job_id_set = (
                self.crawl_job_listing_repository.list_existing_source_job_ids(
                    db,
                    source_site=normalized_source,
                    source_job_ids=ordered_job_ids,
                    exclude_crawl_job_id=crawl_job_id,
                )
                if skip_historical_listings and seen_job_ids
                else set()
            )
            historical_source_job_ids = tuple(
                source_job_id
                for source_job_id in ordered_job_ids
                if source_job_id in historical_source_job_id_set
            )
            excluded_existing_source_job_id_set = (
                published_source_job_id_set | historical_source_job_id_set
            )

            source_rows = (
                self.crawl_job_listing_repository.list_source_rows_by_job_ids(
                    db,
                    source_site=normalized_source,
                    source_job_ids=ordered_job_ids,
                )
                if is_offertoday and seen_job_ids
                else []
            )
            rows_by_source_job_id: dict[str, list[Any]] = {
                source_job_id: [] for source_job_id in ordered_job_ids
            }
            for row in source_rows:
                source_job_id = str(getattr(row, "source_job_id", "") or "").strip()
                if source_job_id in rows_by_source_job_id:
                    rows_by_source_job_id[source_job_id].append(row)

            current_staged_source_job_ids = tuple(
                source_job_id
                for source_job_id in ordered_job_ids
                if any(
                    str(getattr(row, "crawl_job_id", "")) == str(crawl_job_id)
                    for row in rows_by_source_job_id[source_job_id]
                )
            )
            current_staged_source_job_id_set = set(current_staged_source_job_ids)
            historical_rows_by_source_job_id = {
                source_job_id: [
                    row
                    for row in rows_by_source_job_id[source_job_id]
                    if str(getattr(row, "crawl_job_id", "")) != str(crawl_job_id)
                ]
                for source_job_id in ordered_job_ids
            }

            classification_by_source_job_id: dict[str, str] = {}
            complete_existing_source_job_ids: tuple[str, ...] = ()
            terminal_unavailable_source_job_ids: tuple[str, ...] = ()
            new_source_job_ids: tuple[str, ...] = ()
            repair_source_job_ids: tuple[str, ...] = ()
            duplicate_source_job_ids: tuple[str, ...] = ()

            if is_offertoday and ordered_job_ids:
                identities: list[OfferTodayDetailIdentity] = []
                invalid_identity_job_ids: set[str] = set()
                for source_job_id in ordered_job_ids:
                    identity_payloads = [
                        dict(payload.get("listing_payload") or {})
                        for payload in batch_payloads
                        if str(payload.get("source_job_id") or "").strip()
                        == source_job_id
                    ]
                    identity_payloads.extend(
                        dict(getattr(row, "listing_payload", None) or {})
                        for row in rows_by_source_job_id[source_job_id]
                    )
                    existing_job = existing_jobs_by_source_id.get(source_job_id)
                    if existing_job is not None:
                        identity_payloads.append(
                            dict(getattr(existing_job, "raw_data", None) or {})
                        )
                    for identity_payload in identity_payloads:
                        try:
                            identities.append(
                                resolve_offertoday_detail_identity(
                                    source_job_id=source_job_id,
                                    listing_payload=identity_payload,
                                )
                            )
                        except OfferTodayIdentityError:
                            invalid_identity_job_ids.add(source_job_id)

                authority_index = build_offertoday_identity_authority_index(
                    tuple(identities)
                )
                conflict_reason_by_job = {
                    source_job_id: "unusable_historical_identity_evidence"
                    for source_job_id in invalid_identity_job_ids
                }
                conflict_reason_by_job.update(authority_index.conflict_reason_by_job)
                for source_job_id, rows in rows_by_source_job_id.items():
                    if any(
                        str(getattr(row, "detail_status", "") or "")
                        == "identity_conflict"
                        for row in rows
                    ):
                        conflict_reason_by_job[source_job_id] = (
                            "historical_identity_conflict"
                        )
                if conflict_reason_by_job:
                    evidence = tuple(
                        {
                            "source_job_id": source_job_id,
                            "encrypted_job_ids": list(
                                authority_index.explicit_ids_by_job.get(
                                    source_job_id, ()
                                )
                            ),
                            "reason": conflict_reason_by_job[source_job_id],
                        }
                        for source_job_id in ordered_job_ids
                        if source_job_id in conflict_reason_by_job
                    )
                    raise OfferTodayListingIdentityConflictError(evidence)

                terminal_unavailable_source_job_ids = tuple(
                    source_job_id
                    for source_job_id in ordered_job_ids
                    if any(
                        str(getattr(row, "detail_status", "") or "")
                        == "terminal_unavailable"
                        for row in rows_by_source_job_id[source_job_id]
                    )
                )
                terminal_unavailable_source_job_id_set = set(
                    terminal_unavailable_source_job_ids
                )
                complete_existing_source_job_ids = tuple(
                    source_job_id
                    for source_job_id in ordered_job_ids
                    if source_job_id not in terminal_unavailable_source_job_id_set
                    and (
                        existing_job := existing_jobs_by_source_id.get(source_job_id)
                    )
                    is not None
                    and is_complete_offertoday_job(existing_job)
                )
                complete_existing_source_job_id_set = set(
                    complete_existing_source_job_ids
                )
                duplicate_source_job_ids = tuple(
                    source_job_id
                    for source_job_id in ordered_job_ids
                    if source_job_id not in terminal_unavailable_source_job_id_set
                    and source_job_id not in published_source_job_id_set
                    and source_job_id in current_staged_source_job_id_set
                )
                duplicate_source_job_id_set = set(duplicate_source_job_ids)
                repair_source_job_ids = tuple(
                    source_job_id
                    for source_job_id in ordered_job_ids
                    if source_job_id not in terminal_unavailable_source_job_id_set
                    and source_job_id not in published_source_job_id_set
                    and source_job_id not in historical_source_job_id_set
                    and source_job_id not in duplicate_source_job_id_set
                    and bool(historical_rows_by_source_job_id[source_job_id])
                )
                repair_source_job_id_set = set(repair_source_job_ids)
                new_source_job_ids = tuple(
                    source_job_id
                    for source_job_id in ordered_job_ids
                    if source_job_id not in terminal_unavailable_source_job_id_set
                    and source_job_id not in published_source_job_id_set
                    and source_job_id not in historical_source_job_id_set
                    and source_job_id not in duplicate_source_job_id_set
                    and source_job_id not in repair_source_job_id_set
                )
                for source_job_id in ordered_job_ids:
                    classification_by_source_job_id[source_job_id] = (
                        "terminal_unavailable"
                        if source_job_id in terminal_unavailable_source_job_id_set
                        else "complete_existing"
                        if source_job_id in complete_existing_source_job_id_set
                        else "published_existing"
                        if source_job_id in published_source_job_id_set
                        else "historical_existing"
                        if source_job_id in historical_source_job_id_set
                        else "duplicate"
                        if source_job_id in duplicate_source_job_id_set
                        else "repair"
                        if source_job_id in repair_source_job_id_set
                        else "new"
                    )

            skipped_existing = 0
            rows_created = 0
            created_source_job_ids: list[str] = []
            created_source_job_id_set: set[str] = set()
            next_rank = self.crawl_job_listing_repository.get_max_listing_rank_for_crawl_job(
                db,
                crawl_job_id=crawl_job_id,
                source_site=normalized_source,
            )

            if is_offertoday:
                first_payload_by_source_job_id = {
                    source_job_id: next(
                        payload
                        for payload in batch_payloads
                        if str(payload.get("source_job_id") or "").strip()
                        == source_job_id
                    )
                    for source_job_id in ordered_job_ids
                }
                payloads_to_stage = [
                    first_payload_by_source_job_id[source_job_id]
                    for source_job_id in ordered_job_ids
                ]
            else:
                payloads_to_stage = batch_payloads

            for payload in payloads_to_stage:
                source_job_id = str(payload.get("source_job_id") or "").strip()
                if not source_job_id:
                    continue
                detail_target_kind: str | None = None
                if source_job_id in excluded_existing_source_job_id_set:
                    skipped_existing += 1
                    continue
                if is_offertoday:
                    classification = classification_by_source_job_id[source_job_id]
                    if classification not in {"new", "repair"}:
                        continue
                    detail_target_kind = classification

                next_rank += 1
                listing_rank = (
                    next_rank
                    if is_offertoday
                    else optional_int(payload.get("listing_rank")) or next_rank
                )
                listing_payload = dict(payload.get("listing_payload") or {})
                if detail_target_kind is not None:
                    listing_payload["detail_target_kind"] = detail_target_kind
                _listing, persistence_status = (
                    self.crawl_job_listing_repository.upsert_listing(
                        db,
                        crawl_job_id=crawl_job_id,
                        source_site=normalized_source,
                        source_job_id=source_job_id,
                        source_url=str(payload.get("source_url") or "").strip(),
                        source_classification_id=optional_str(
                            payload.get("source_classification_id")
                        ),
                        source_classification_name=optional_str(
                            payload.get("source_classification_name")
                        ),
                        listing_page=optional_int(payload.get("listing_page")),
                        listing_rank=listing_rank,
                        listing_payload=listing_payload,
                        auto_commit=False,
                    )
                )
                if (
                    persistence_status == "created"
                    and source_job_id not in created_source_job_id_set
                ):
                    rows_created += 1
                    created_source_job_id_set.add(source_job_id)
                    created_source_job_ids.append(source_job_id)

            self.progress_reporter.sync_listing_metrics(
                db,
                crawl_job_id=crawl_job_id,
                source_site=normalized_source,
                skipped_existing_delta=skipped_existing,
                raw_job_ids_delta=raw_job_ids_seen,
            )
            if is_offertoday:
                self.crawl_job_repository.append_event(
                    db,
                    crawl_job_id=crawl_job_id,
                    event_type="crawl.listing_observed",
                    payload={
                        "source_site": normalized_source,
                        "source_job_ids": ordered_job_ids,
                        "observations": [
                            listing_observation_payload(
                                source_job_id=source_job_id,
                                classification=classification_by_source_job_id[
                                    source_job_id
                                ],
                                payload=input_payload,
                            )
                            for input_payload in batch_payloads
                            if (
                                source_job_id := str(
                                    input_payload.get("source_job_id") or ""
                                ).strip()
                            )
                        ],
                        "published_source_job_ids": list(published_source_job_ids),
                        "historical_source_job_ids": list(historical_source_job_ids),
                        "preexisting_staged_source_job_ids": list(
                            current_staged_source_job_ids
                        ),
                        "complete_existing_source_job_ids": list(
                            complete_existing_source_job_ids
                        ),
                        "terminal_unavailable_source_job_ids": list(
                            terminal_unavailable_source_job_ids
                        ),
                        "new_source_job_ids": list(new_source_job_ids),
                        "repair_source_job_ids": list(repair_source_job_ids),
                        "duplicate_source_job_ids": list(duplicate_source_job_ids),
                        "created_source_job_ids": created_source_job_ids,
                        "rows_created": rows_created,
                        "job_ids_seen": len(ordered_job_ids),
                        "raw_job_ids_seen": raw_job_ids_seen,
                        "skipped_existing": skipped_existing,
                    },
                    emitted_by="offertoday-crawl",
                    auto_commit=False,
                )
            db.commit()
            return ListingBatchPersistResult(
                rows_created=rows_created,
                created_source_job_ids=tuple(created_source_job_ids),
                preexisting_staged_source_job_ids=current_staged_source_job_ids,
                published_source_job_ids=published_source_job_ids,
                historical_source_job_ids=historical_source_job_ids,
                job_ids_seen=len(ordered_job_ids),
                skipped_existing=skipped_existing,
                complete_existing_source_job_ids=complete_existing_source_job_ids,
                terminal_unavailable_source_job_ids=terminal_unavailable_source_job_ids,
                new_source_job_ids=new_source_job_ids,
                repair_source_job_ids=repair_source_job_ids,
                duplicate_source_job_ids=duplicate_source_job_ids,
                raw_job_ids_seen=raw_job_ids_seen,
            )
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def defer_listing_identity_conflict(
        self,
        *,
        crawl_job_id,
        source_job_ids: list[str] | tuple[str, ...],
        encrypted_job_ids: list[str] | tuple[str, ...],
        reason: str,
    ) -> int:
        db = self.session_factory()
        try:
            normalized_source_job_ids = ordered_distinct_values(
                source_job_ids,
                max_length=255,
            )
            normalized_encrypted_job_ids = ordered_distinct_values(
                encrypted_job_ids,
                max_length=255,
            )
            normalized_reason = str(reason or "").strip()[:500] or "identity_conflict"
            self.crawl_job_listing_repository.acquire_offertoday_staging_lock(db)
            rows_deferred = self.crawl_job_listing_repository.defer_identity_conflicts(
                db,
                source_site="offertoday",
                source_job_ids=normalized_source_job_ids,
                statuses=DEFAULT_DETAIL_RETRY_STATUSES,
                error_message=normalized_reason,
                auto_commit=False,
            )
            self.crawl_job_repository.append_event(
                db,
                crawl_job_id=crawl_job_id,
                event_type="crawl.listing_identity_conflict",
                payload={
                    "source_site": "offertoday",
                    "source_job_ids": normalized_source_job_ids,
                    "encrypted_job_ids": normalized_encrypted_job_ids,
                    "reason": normalized_reason,
                    "rows_deferred": rows_deferred,
                },
                emitted_by="offertoday-crawl",
                auto_commit=False,
            )
            db.commit()
            return rows_deferred
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()
