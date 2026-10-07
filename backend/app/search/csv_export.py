"""Metadata for the CSV actually prepared by Job search."""
from dataclasses import dataclass

JOB_SEARCH_EXPORT_MAX_ROWS = 10000
JOB_SEARCH_EXPORT_FILENAME = "job-search-export.csv"
EXPORT_ROW_COUNT_HEADER = "X-Export-Row-Count"


@dataclass(frozen=True)
class JobSearchCsvExport:
    content: str | bytes
    row_count: int | None
