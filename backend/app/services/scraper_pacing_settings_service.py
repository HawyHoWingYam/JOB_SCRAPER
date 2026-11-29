from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.crawl_modes import normalize_source_site
from app.models.scraper_pacing_settings import ScraperPacingSettings
from app.schemas.scraper_pacing import DetailPacingConfig
from app.services.source_sites import (
    ACTIVE_CRAWL_SOURCE_SITES,
    SUPPORTED_SOURCE_SITES,
)

logger = logging.getLogger(__name__)

SUPPORTED_PACING_SOURCES = ACTIVE_CRAWL_SOURCE_SITES
DEFAULT_DETAIL_PACING = DetailPacingConfig(
    interval_min_seconds=1.0,
    interval_max_seconds=3.0,
    burst_size=20,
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


def get_polite_pacing(source_site: str) -> DetailPacingConfig:
    normalized = ScraperPacingSettingsService.normalize_supported_source(source_site)
    return POLITE_PACING_BY_SOURCE.get(normalized, DEFAULT_DETAIL_PACING)


@dataclass(frozen=True, slots=True)
class ResolvedDetailPacing:
    interval_min_seconds: float
    interval_max_seconds: float
    burst_size: int
    burst_pause_seconds: float

    def to_payload(self) -> dict[str, float | int]:
        return {
            "interval_min_seconds": self.interval_min_seconds,
            "interval_max_seconds": self.interval_max_seconds,
            "burst_size": self.burst_size,
            "burst_pause_seconds": self.burst_pause_seconds,
        }

    @classmethod
    def from_payload(cls, payload: Any) -> "ResolvedDetailPacing":
        config = DetailPacingConfig.model_validate(payload)
        return cls(**config.model_dump())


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
            logger.warning("SCRAPER_PACING_DEFAULT_FALLBACK source=%s", source)
            return ResolvedDetailPacing.from_payload(DEFAULT_DETAIL_PACING.model_dump())
        return self._resolved_from_row(row)

    def update(self, source_site: str, payload: dict[str, Any]) -> ScraperPacingSettings:
        source = self.normalize_supported_source(source_site)
        config = DetailPacingConfig.model_validate(payload)
        row = (
            self.db.query(ScraperPacingSettings)
            .filter(ScraperPacingSettings.source_site == source)
            .with_for_update()
            .one_or_none()
        )
        row = self._get_or_create(source, row)
        for field, value in config.model_dump().items():
            setattr(row, field, value)
        self.db.flush()
        return row

    def reset(self, source_site: str) -> ScraperPacingSettings:
        return self.update(source_site, DEFAULT_DETAIL_PACING.model_dump())

    def apply_polite_preset(
        self,
        source_site: str | None = None,
    ) -> list[ScraperPacingSettings]:
        if source_site is not None:
            normalized = self.normalize_supported_source(source_site)
            preset = get_polite_pacing(normalized)
            return [self.update(normalized, preset.model_dump())]
        return [
            self.update(source, get_polite_pacing(source).model_dump())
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
    def _resolved_from_row(row: ScraperPacingSettings) -> ResolvedDetailPacing:
        return ResolvedDetailPacing.from_payload(
            {
                "interval_min_seconds": row.interval_min_seconds,
                "interval_max_seconds": row.interval_max_seconds,
                "burst_size": row.burst_size,
                "burst_pause_seconds": row.burst_pause_seconds,
            }
        )


def serialize_scraper_pacing_row(row: ScraperPacingSettings) -> dict[str, Any]:
    return {
        "source_site": row.source_site,
        "interval_min_seconds": float(row.interval_min_seconds),
        "interval_max_seconds": float(row.interval_max_seconds),
        "burst_size": int(row.burst_size),
        "burst_pause_seconds": float(row.burst_pause_seconds),
    }
