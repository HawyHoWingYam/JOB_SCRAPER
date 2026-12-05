from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any, Literal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.crawl_modes import normalize_source_site
from app.models.scraper_pacing_settings import ScraperPacingSettings
from app.schemas.scraper_pacing import (
    MAX_WORKER_CONCURRENCY,
    DetailPacingConfig,
    ListingPacingConfig,
    ScraperPacingSettingsUpdate,
)
from app.services.source_sites import (
    ACTIVE_CRAWL_SOURCE_SITES,
    SUPPORTED_SOURCE_SITES,
)

logger = logging.getLogger(__name__)

PacingPhase = Literal["detail", "listing"]
DEFAULT_WORKER_CONCURRENCY = 1

SUPPORTED_PACING_SOURCES = ACTIVE_CRAWL_SOURCE_SITES
DEFAULT_DETAIL_PACING = DetailPacingConfig(
    interval_min_seconds=1.0,
    interval_max_seconds=3.0,
    burst_size=20,
    burst_pause_seconds=30.0,
)
DEFAULT_LISTING_PACING = ListingPacingConfig(
    interval_min_seconds=3.0,
    interval_max_seconds=6.0,
    burst_size=15,
    burst_pause_seconds=30.0,
)
POLITE_PACING_BY_SOURCE: dict[str, DetailPacingConfig] = {
    "jobsdb": DetailPacingConfig(
        interval_min_seconds=4.0,
        interval_max_seconds=8.0,
        burst_size=10,
        burst_pause_seconds=60.0,
    ),
    "jobstreet_sg": DetailPacingConfig(
        interval_min_seconds=4.0,
        interval_max_seconds=8.0,
        burst_size=10,
        burst_pause_seconds=60.0,
    ),
    "ctgoodjobs": DetailPacingConfig(
        interval_min_seconds=3.5,
        interval_max_seconds=7.0,
        burst_size=12,
        burst_pause_seconds=60.0,
    ),
    "linkedin": DetailPacingConfig(
        interval_min_seconds=5.0,
        interval_max_seconds=10.0,
        burst_size=8,
        burst_pause_seconds=90.0,
    ),
    "offertoday": DetailPacingConfig(
        interval_min_seconds=2.5,
        interval_max_seconds=5.0,
        burst_size=15,
        burst_pause_seconds=45.0,
    ),
}
POLITE_LISTING_PACING_BY_SOURCE: dict[str, ListingPacingConfig] = {
    "jobsdb": ListingPacingConfig(
        interval_min_seconds=15.0,
        interval_max_seconds=25.0,
        burst_size=5,
        burst_pause_seconds=60.0,
    ),
    "jobstreet_sg": ListingPacingConfig(
        interval_min_seconds=15.0,
        interval_max_seconds=25.0,
        burst_size=5,
        burst_pause_seconds=60.0,
    ),
    "ctgoodjobs": ListingPacingConfig(
        interval_min_seconds=4.0,
        interval_max_seconds=8.0,
        burst_size=10,
        burst_pause_seconds=60.0,
    ),
    "linkedin": ListingPacingConfig(
        interval_min_seconds=6.0,
        interval_max_seconds=12.0,
        burst_size=6,
        burst_pause_seconds=90.0,
    ),
    "offertoday": ListingPacingConfig(
        interval_min_seconds=3.0,
        interval_max_seconds=6.0,
        burst_size=15,
        burst_pause_seconds=45.0,
    ),
}


def get_polite_pacing(source_site: str) -> DetailPacingConfig:
    normalized = ScraperPacingSettingsService.normalize_supported_source(source_site)
    return POLITE_PACING_BY_SOURCE.get(normalized, DEFAULT_DETAIL_PACING)


def get_polite_listing_pacing(source_site: str) -> ListingPacingConfig:
    normalized = ScraperPacingSettingsService.normalize_supported_source(source_site)
    return POLITE_LISTING_PACING_BY_SOURCE.get(normalized, DEFAULT_LISTING_PACING)


def clamp_worker_concurrency(value: Any, *, default: int = DEFAULT_WORKER_CONCURRENCY) -> int:
    try:
        parsed = int(value)
    except (TypeError, ValueError):
        return default
    return max(1, min(parsed, MAX_WORKER_CONCURRENCY))


@dataclass(frozen=True, slots=True)
class ResolvedDetailPacing:
    interval_min_seconds: float
    interval_max_seconds: float
    burst_size: int
    burst_pause_seconds: float
    concurrency: int = DEFAULT_WORKER_CONCURRENCY

    def to_payload(self) -> dict[str, float | int]:
        return {
            "interval_min_seconds": self.interval_min_seconds,
            "interval_max_seconds": self.interval_max_seconds,
            "burst_size": self.burst_size,
            "burst_pause_seconds": self.burst_pause_seconds,
        }

    @classmethod
    def from_payload(
        cls,
        payload: Any,
        *,
        phase: PacingPhase = "detail",
        concurrency: int = DEFAULT_WORKER_CONCURRENCY,
    ) -> "ResolvedDetailPacing":
        schema = ListingPacingConfig if phase == "listing" else DetailPacingConfig
        config = schema.model_validate(payload)
        return cls(
            **config.model_dump(),
            concurrency=clamp_worker_concurrency(concurrency),
        )


class ScraperPacingSettingsService:
    def __init__(self, db: Session):
        self.db = db

    @staticmethod
    def normalize_supported_source(source_site: str) -> str:
        raw = str(source_site or "").strip()
        if not raw:
            raise ValueError("Unsupported scraper pacing source: source_site cannot be empty")
        normalized = normalize_source_site(raw)
        if normalized not in SUPPORTED_SOURCE_SITES:
            raise ValueError(f"Unsupported scraper pacing source: {source_site}")
        return normalized

    def list_settings(self) -> list[ScraperPacingSettings]:
        rows: dict[str, ScraperPacingSettings] = {
            str(row.source_site): row
            for row in self.db.query(ScraperPacingSettings)
            .filter(ScraperPacingSettings.source_site.in_(SUPPORTED_PACING_SOURCES))
            .all()
        }
        return [self._get_or_create(source, rows.get(source)) for source in SUPPORTED_PACING_SOURCES]

    def resolve(
        self,
        source_site: str,
        *,
        phase: PacingPhase = "detail",
        for_update: bool = False,
    ) -> ResolvedDetailPacing:
        source = self.normalize_supported_source(source_site)
        query = self.db.query(ScraperPacingSettings).filter(
            ScraperPacingSettings.source_site == source
        )
        if for_update:
            query = query.with_for_update()
        row = query.one_or_none()
        if row is None:
            logger.warning("SCRAPER_PACING_DEFAULT_FALLBACK source=%s phase=%s", source, phase)
            default_cfg = DEFAULT_LISTING_PACING if phase == "listing" else DEFAULT_DETAIL_PACING
            return ResolvedDetailPacing.from_payload(default_cfg.model_dump(), phase=phase)
        return self._resolved_from_row(row, phase=phase)

    def resolve_listing(
        self,
        source_site: str,
        *,
        for_update: bool = False,
    ) -> ResolvedDetailPacing:
        return self.resolve(source_site, phase="listing", for_update=for_update)

    def resolve_concurrency(
        self,
        source_site: str,
        *,
        phase: PacingPhase = "detail",
        for_update: bool = False,
    ) -> int:
        return self.resolve(source_site, phase=phase, for_update=for_update).concurrency

    def update(self, source_site: str, payload: dict[str, Any]) -> ScraperPacingSettings:
        source = self.normalize_supported_source(source_site)
        validated = ScraperPacingSettingsUpdate.model_validate(payload)
        row = (
            self.db.query(ScraperPacingSettings)
            .filter(ScraperPacingSettings.source_site == source)
            .with_for_update()
            .one_or_none()
        )
        row = self._get_or_create(source, row)
        row.interval_min_seconds = validated.interval_min_seconds
        row.interval_max_seconds = validated.interval_max_seconds
        row.burst_size = validated.burst_size
        row.burst_pause_seconds = validated.burst_pause_seconds

        has_listing_update = any(
            getattr(validated, field) is not None
            for field in (
                "listing_interval_min_seconds",
                "listing_interval_max_seconds",
                "listing_burst_size",
                "listing_burst_pause_seconds",
            )
        )
        if has_listing_update:
            listing_cfg = ListingPacingConfig(
                interval_min_seconds=(
                    validated.listing_interval_min_seconds
                    if validated.listing_interval_min_seconds is not None
                    else float(row.listing_interval_min_seconds)
                ),
                interval_max_seconds=(
                    validated.listing_interval_max_seconds
                    if validated.listing_interval_max_seconds is not None
                    else float(row.listing_interval_max_seconds)
                ),
                burst_size=(
                    validated.listing_burst_size
                    if validated.listing_burst_size is not None
                    else int(row.listing_burst_size)
                ),
                burst_pause_seconds=(
                    validated.listing_burst_pause_seconds
                    if validated.listing_burst_pause_seconds is not None
                    else float(row.listing_burst_pause_seconds)
                ),
            )
            row.listing_interval_min_seconds = listing_cfg.interval_min_seconds
            row.listing_interval_max_seconds = listing_cfg.interval_max_seconds
            row.listing_burst_size = listing_cfg.burst_size
            row.listing_burst_pause_seconds = listing_cfg.burst_pause_seconds

        if validated.listing_concurrency is not None:
            row.listing_concurrency = int(validated.listing_concurrency)
        if validated.detail_concurrency is not None:
            row.detail_concurrency = int(validated.detail_concurrency)

        self.db.flush()
        return row

    def reset(self, source_site: str) -> ScraperPacingSettings:
        return self.update(
            source_site,
            {
                **DEFAULT_DETAIL_PACING.model_dump(),
                "listing_interval_min_seconds": DEFAULT_LISTING_PACING.interval_min_seconds,
                "listing_interval_max_seconds": DEFAULT_LISTING_PACING.interval_max_seconds,
                "listing_burst_size": DEFAULT_LISTING_PACING.burst_size,
                "listing_burst_pause_seconds": DEFAULT_LISTING_PACING.burst_pause_seconds,
                "listing_concurrency": DEFAULT_WORKER_CONCURRENCY,
                "detail_concurrency": DEFAULT_WORKER_CONCURRENCY,
            },
        )

    def apply_polite_preset(
        self,
        source_site: str | None = None,
    ) -> list[ScraperPacingSettings]:
        def _preset_payload(src: str) -> dict[str, Any]:
            detail = get_polite_pacing(src)
            listing = get_polite_listing_pacing(src)
            return {
                **detail.model_dump(),
                "listing_interval_min_seconds": listing.interval_min_seconds,
                "listing_interval_max_seconds": listing.interval_max_seconds,
                "listing_burst_size": listing.burst_size,
                "listing_burst_pause_seconds": listing.burst_pause_seconds,
                "listing_concurrency": DEFAULT_WORKER_CONCURRENCY,
                "detail_concurrency": DEFAULT_WORKER_CONCURRENCY,
            }

        if source_site is not None:
            normalized = self.normalize_supported_source(source_site)
            return [self.update(normalized, _preset_payload(normalized))]
        return [
            self.update(source, _preset_payload(source))
            for source in SUPPORTED_PACING_SOURCES
        ]

    def _get_or_create(
        self,
        source: str,
        row: ScraperPacingSettings | None,
    ) -> ScraperPacingSettings:
        if row is not None:
            return row
        candidate = ScraperPacingSettings(
            source_site=source,
            **DEFAULT_DETAIL_PACING.model_dump(),
            listing_interval_min_seconds=DEFAULT_LISTING_PACING.interval_min_seconds,
            listing_interval_max_seconds=DEFAULT_LISTING_PACING.interval_max_seconds,
            listing_burst_size=DEFAULT_LISTING_PACING.burst_size,
            listing_burst_pause_seconds=DEFAULT_LISTING_PACING.burst_pause_seconds,
            listing_concurrency=DEFAULT_WORKER_CONCURRENCY,
            detail_concurrency=DEFAULT_WORKER_CONCURRENCY,
        )
        try:
            with self.db.begin_nested():
                self.db.add(candidate)
                self.db.flush()
            return candidate
        except IntegrityError:
            existing = (
                self.db.query(ScraperPacingSettings)
                .filter(ScraperPacingSettings.source_site == source)
                .one()
            )
            return existing

    @staticmethod
    def _resolved_from_row(
        row: ScraperPacingSettings,
        *,
        phase: PacingPhase = "detail",
    ) -> ResolvedDetailPacing:
        if phase == "listing":
            return ResolvedDetailPacing.from_payload(
                {
                    "interval_min_seconds": row.listing_interval_min_seconds,
                    "interval_max_seconds": row.listing_interval_max_seconds,
                    "burst_size": row.listing_burst_size,
                    "burst_pause_seconds": row.listing_burst_pause_seconds,
                },
                phase="listing",
                concurrency=clamp_worker_concurrency(
                    getattr(row, "listing_concurrency", DEFAULT_WORKER_CONCURRENCY)
                ),
            )
        return ResolvedDetailPacing.from_payload(
            {
                "interval_min_seconds": row.interval_min_seconds,
                "interval_max_seconds": row.interval_max_seconds,
                "burst_size": row.burst_size,
                "burst_pause_seconds": row.burst_pause_seconds,
            },
            phase="detail",
            concurrency=clamp_worker_concurrency(
                getattr(row, "detail_concurrency", DEFAULT_WORKER_CONCURRENCY)
            ),
        )


def serialize_scraper_pacing_row(row: ScraperPacingSettings) -> dict[str, Any]:
    return {
        "source_site": row.source_site,
        "interval_min_seconds": float(row.interval_min_seconds),
        "interval_max_seconds": float(row.interval_max_seconds),
        "burst_size": int(row.burst_size),
        "burst_pause_seconds": float(row.burst_pause_seconds),
        "listing_interval_min_seconds": float(row.listing_interval_min_seconds),
        "listing_interval_max_seconds": float(row.listing_interval_max_seconds),
        "listing_burst_size": int(row.listing_burst_size),
        "listing_burst_pause_seconds": float(row.listing_burst_pause_seconds),
        "listing_concurrency": clamp_worker_concurrency(
            getattr(row, "listing_concurrency", DEFAULT_WORKER_CONCURRENCY)
        ),
        "detail_concurrency": clamp_worker_concurrency(
            getattr(row, "detail_concurrency", DEFAULT_WORKER_CONCURRENCY)
        ),
    }
