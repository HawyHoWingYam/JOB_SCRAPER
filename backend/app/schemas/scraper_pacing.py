from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field, model_validator


class DetailPacingConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    interval_min_seconds: float = Field(ge=0.1, le=60)
    interval_max_seconds: float = Field(ge=0.1, le=60)
    burst_size: int = Field(ge=1, le=1000)
    burst_pause_seconds: float = Field(ge=0, le=3600)

    @model_validator(mode="after")
    def validate_interval_order(self) -> "DetailPacingConfig":
        if self.interval_min_seconds > self.interval_max_seconds:
            raise ValueError("interval_min_seconds must be <= interval_max_seconds")
        return self


class ListingPacingConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")

    interval_min_seconds: float = Field(ge=0.1, le=120)
    interval_max_seconds: float = Field(ge=0.1, le=120)
    burst_size: int = Field(ge=1, le=1000)
    burst_pause_seconds: float = Field(ge=0, le=3600)

    @model_validator(mode="after")
    def validate_interval_order(self) -> "ListingPacingConfig":
        if self.interval_min_seconds > self.interval_max_seconds:
            raise ValueError("listing_interval_min_seconds must be <= listing_interval_max_seconds")
        return self


MAX_WORKER_CONCURRENCY = 10


class ScraperPacingSettingsUpdate(DetailPacingConfig):
    listing_interval_min_seconds: float | None = Field(default=None, ge=0.1, le=120)
    listing_interval_max_seconds: float | None = Field(default=None, ge=0.1, le=120)
    listing_burst_size: int | None = Field(default=None, ge=1, le=1000)
    listing_burst_pause_seconds: float | None = Field(default=None, ge=0, le=3600)
    listing_concurrency: int | None = Field(
        default=None, ge=1, le=MAX_WORKER_CONCURRENCY
    )
    detail_concurrency: int | None = Field(
        default=None, ge=1, le=MAX_WORKER_CONCURRENCY
    )

    @model_validator(mode="after")
    def validate_listing_interval_order(self) -> "ScraperPacingSettingsUpdate":
        if (
            self.listing_interval_min_seconds is not None
            and self.listing_interval_max_seconds is not None
            and self.listing_interval_min_seconds > self.listing_interval_max_seconds
        ):
            raise ValueError(
                "listing_interval_min_seconds must be <= listing_interval_max_seconds"
            )
        return self


class ScraperPacingSettingsResponse(DetailPacingConfig):
    source_site: str
    listing_interval_min_seconds: float = Field(ge=0.1, le=120)
    listing_interval_max_seconds: float = Field(ge=0.1, le=120)
    listing_burst_size: int = Field(ge=1, le=1000)
    listing_burst_pause_seconds: float = Field(ge=0, le=3600)
    listing_concurrency: int = Field(ge=1, le=MAX_WORKER_CONCURRENCY)
    detail_concurrency: int = Field(ge=1, le=MAX_WORKER_CONCURRENCY)


class ScraperPacingSettingsListResponse(BaseModel):
    items: list[ScraperPacingSettingsResponse]
    active_detail_task_count: int = Field(ge=0)
