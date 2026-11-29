#!/usr/bin/env python3
"""Lightweight Prefect 3 serve() runner for 1-command local host workflow execution."""

from __future__ import annotations

import argparse
import os
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any

BACKEND_DIR = Path(__file__).resolve().parents[1]
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

DEFAULT_PREFECT_API_URL = "http://127.0.0.1:4200/api"


def _configure_host_environment(prefect_api_url: str | None = None) -> str:
    resolved_api_url = (
        str(prefect_api_url or "").strip()
        or os.environ.get("PREFECT_API_URL", "").strip()
        or DEFAULT_PREFECT_API_URL
    )
    os.environ["PREFECT_API_URL"] = resolved_api_url

    from app.config import settings
    from app.workers.run_manual_action_helper import resolve_host_database_url

    resolved_db_url = resolve_host_database_url(settings.database_url)
    settings.database_url = resolved_db_url
    os.environ.setdefault("DATABASE_URL", resolved_db_url)
    return resolved_api_url


def build_deployments() -> list[Any]:
    """Build Prefect 3 RunnerDeployments matching PrefectOrchestrator deployment names."""
    from app.leads.triage_service import linkedin_hiring_posts_triage_flow
    from app.workflows.crawl_flows import crawl_dispatch_flow
    from app.workflows.enrichment_flows import (
        canonical_employer_enrichment_flow,
        job_enrichment_run_flow,
    )
    from app.workflows.linkedin_flows import linkedin_jobs_crawl_flow

    return [
        crawl_dispatch_flow.to_deployment(
            name="crawl-dispatch",
            tags=["crawl", "host-runner"],
            description="Authoritative one-way crawl dispatch execution flow (ADR-0010).",
        ),
        job_enrichment_run_flow.to_deployment(
            name="job-enrichment",
            tags=["enrichment", "jobs", "host-runner"],
            description="Job AI enrichment run flow (interactive or batch).",
        ),
        canonical_employer_enrichment_flow.to_deployment(
            name="canonical-employer-enrichment",
            tags=["enrichment", "companies", "host-runner"],
            description="Canonical Employer AI enrichment run flow.",
        ),
        linkedin_jobs_crawl_flow.to_deployment(
            name="linkedin-jobs-crawl",
            tags=["crawl", "source:linkedin", "host-runner"],
            description="Cookieless LinkedIn Jobs collection flow for HK/SG.",
        ),
        linkedin_hiring_posts_triage_flow.to_deployment(
            name="linkedin-posts-triage",
            tags=["leads", "source:linkedin", "host-runner"],
            description="LinkedIn Hiring Posts discovery and 3-stage AI triage flow.",
        ),
    ]


def _build_argument_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description="Serve JOB_SCRAPER Prefect 3 deployments on the local host."
    )
    parser.add_argument(
        "--prefect-api-url",
        type=str,
        default=None,
        help=f"Prefect API URL (defaults to PREFECT_API_URL or {DEFAULT_PREFECT_API_URL}).",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="Optional concurrent flow-run limit for prefect.serve().",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        default=False,
        help="Build deployments, print their names, and exit without starting serve().",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    parser = _build_argument_parser()
    args = parser.parse_args(list(argv) if argv is not None else None)
    api_url = _configure_host_environment(args.prefect_api_url)
    deployments = build_deployments()

    print(f"PREFECT_API_URL={api_url}")
    for deployment in deployments:
        print(f"DEPLOYMENT={deployment.flow_name}/{deployment.name}")

    if args.dry_run:
        return 0

    from prefect import serve

    serve(*deployments, limit=args.limit)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
