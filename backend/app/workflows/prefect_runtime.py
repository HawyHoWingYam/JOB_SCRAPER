"""One-way Prefect 3 runtime client, work-pool status, and flow-run controls (ADR-0010)."""

from __future__ import annotations

import logging
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID

import httpx

from app.config import settings
from app.services.source_sites import ACTIVE_CRAWL_SOURCE_SITES

logger = logging.getLogger(__name__)

CRAWL_DEPLOYMENT_NAME = "crawl-dispatch-flow/crawl-dispatch"
SCHEDULED_AUTOMATION_DEPLOYMENT_NAME = (
    "scheduled-automation-dispatch-flow/scheduled-automation-dispatch"
)
JOB_ENRICHMENT_DEPLOYMENT_NAME = "job-enrichment-run-flow/job-enrichment"
COMPANY_ENRICHMENT_DEPLOYMENT_NAME = (
    "canonical-employer-enrichment-flow/canonical-employer-enrichment"
)
LINKEDIN_POSTS_TRIAGE_DEPLOYMENT_NAME = (
    "linkedin-hiring-posts-triage-flow/linkedin-posts-triage"
)
LINKEDIN_SOCIAL_CAPTURE_DEPLOYMENT_NAME = (
    "linkedin-social-capture-flow/linkedin-social-capture"
)
DEFAULT_WORK_POOL = "default"
CRAWLER_WORK_POOL = "crawler"
BROWSER_WORKERS_CONCURRENCY_LIMIT_NAME = "browser-workers"
DIRECT_SUPPORTED_HEADED_SOURCES = frozenset(ACTIVE_CRAWL_SOURCE_SITES)


class HeadedCrawlWorkerUnavailableError(RuntimeError):
    """Raised when a requested headed crawl runtime is unavailable."""


@dataclass(frozen=True)
class PrefectTriggerResult:
    """Structured outcome of a one-way FastAPI -> Prefect flow trigger."""

    triggered: bool
    flow_run_id: str | None = None
    deployment_name: str | None = None
    work_pool: str | None = None
    prefect_ui_url: str | None = None
    reason: str | None = None


def build_prefect_flow_run_url(
    flow_run_id: str | UUID | None,
    *,
    ui_base_url: str | None = None,
) -> str | None:
    """Build a direct Prefect UI URL for a flow run."""
    normalized_id = str(flow_run_id or "").strip()
    if not normalized_id:
        return None
    base = (ui_base_url or settings.prefect_ui_base_url or "").strip().rstrip("/")
    if not base:
        return None
    return f"{base}/runs/flow-run/{normalized_id}"


def ensure_crawl_runtime_ready(
    *,
    crawl_mode: str | None,
    source_site: str | None = None,
) -> None:
    """Verify runtime readiness for the requested crawl mode and source."""
    if str(crawl_mode or "").strip().lower() != "headed":
        return

    normalized_source = str(source_site or "").strip().lower()
    if normalized_source in DIRECT_SUPPORTED_HEADED_SOURCES:
        return

    status = get_prefect_runtime_status()
    crawler_pool = (status.get("work_pools") or {}).get(CRAWLER_WORK_POOL) or {}
    if crawler_pool.get("available") is True:
        return

    raise HeadedCrawlWorkerUnavailableError(
        "Crawler work pool is unavailable for headed execution. "
        "Start prefect-worker-crawler (profile `crawler`) and retry."
    )


ensure_headed_crawl_worker_available = ensure_crawl_runtime_ready


class PrefectOrchestrator:
    """Thin one-way Prefect 3 REST orchestrator that degrades gracefully offline."""

    def __init__(
        self,
        *,
        api_url: str | None = None,
        ui_base_url: str | None = None,
        enabled: bool | None = None,
        timeout_seconds: float = 2.0,
        http_client: httpx.Client | None = None,
    ) -> None:
        self.api_url = (api_url or settings.prefect_api_url or "").rstrip("/")
        self.ui_base_url = (ui_base_url or settings.prefect_ui_base_url or "").rstrip("/")
        self.enabled = settings.prefect_enabled if enabled is None else bool(enabled)
        self.timeout_seconds = float(timeout_seconds)
        self._http_client = http_client

    def _client(self) -> httpx.Client:
        if self._http_client is not None:
            return self._http_client
        return httpx.Client(timeout=self.timeout_seconds)

    def _close_if_owned(self, client: httpx.Client) -> None:
        if self._http_client is None:
            client.close()

    def _trigger_deployment(
        self,
        *,
        deployment_name: str,
        work_pool: str,
        parameters: dict[str, Any],
        tags: list[str] | None = None,
        run_name: str | None = None,
        idempotency_key: str | None = None,
    ) -> PrefectTriggerResult:
        if not self.enabled:
            return PrefectTriggerResult(
                triggered=False,
                deployment_name=deployment_name,
                work_pool=work_pool,
                reason="prefect_disabled",
            )
        if not self.api_url:
            return PrefectTriggerResult(
                triggered=False,
                deployment_name=deployment_name,
                work_pool=work_pool,
                reason="prefect_api_url_unconfigured",
            )

        client = self._client()
        try:
            lookup = client.get(f"{self.api_url}/deployments/name/{deployment_name}")
            if lookup.status_code == 404:
                logger.warning(
                    "Prefect deployment %s is not registered yet; domain state remains persisted.",
                    deployment_name,
                )
                return PrefectTriggerResult(
                    triggered=False,
                    deployment_name=deployment_name,
                    work_pool=work_pool,
                    reason="deployment_not_found",
                )
            lookup.raise_for_status()
            deployment_id = lookup.json().get("id")
            if not deployment_id:
                return PrefectTriggerResult(
                    triggered=False,
                    deployment_name=deployment_name,
                    work_pool=work_pool,
                    reason="deployment_id_missing",
                )

            body: dict[str, Any] = {
                "parameters": parameters,
                "tags": list(tags or []),
            }
            if run_name:
                body["name"] = run_name
            if idempotency_key:
                body["idempotency_key"] = idempotency_key

            create_resp = client.post(
                f"{self.api_url}/deployments/{deployment_id}/create_flow_run",
                json=body,
            )
            create_resp.raise_for_status()
            flow_run_id = str(create_resp.json().get("id") or "").strip() or None
            return PrefectTriggerResult(
                triggered=flow_run_id is not None,
                flow_run_id=flow_run_id,
                deployment_name=deployment_name,
                work_pool=work_pool,
                prefect_ui_url=build_prefect_flow_run_url(
                    flow_run_id,
                    ui_base_url=self.ui_base_url,
                ),
                reason=None if flow_run_id else "flow_run_id_missing",
            )
        except (httpx.HTTPError, ValueError, RuntimeError, OSError) as exc:
            logger.warning(
                "Prefect one-way trigger failed for deployment=%s: %s",
                deployment_name,
                exc,
            )
            return PrefectTriggerResult(
                triggered=False,
                deployment_name=deployment_name,
                work_pool=work_pool,
                reason=f"prefect_unreachable:{type(exc).__name__}",
            )
        finally:
            self._close_if_owned(client)

    def trigger_crawl_flow(
        self,
        crawl_job_id: str | UUID,
        dispatch_plan_id: str | UUID | None = None,
        *,
        source_site: str | None = None,
        crawl_phase: str | None = None,
        crawl_mode: str | None = None,
        idempotency_suffix: str | None = None,
    ) -> PrefectTriggerResult:
        """Trigger Prefect crawl execution one-way for an authoritative CrawlJob."""
        tags = ["crawl"]
        if source_site:
            tags.append(f"source:{source_site}")
        if crawl_phase:
            tags.append(f"phase:{crawl_phase}")
        if crawl_mode:
            tags.append(f"mode:{crawl_mode}")
        normalized_suffix = str(idempotency_suffix or "").strip()
        idempotency_key = (
            f"crawl-job:{crawl_job_id}:{normalized_suffix}"
            if normalized_suffix
            else f"crawl-job:{crawl_job_id}"
        )
        return self._trigger_deployment(
            deployment_name=CRAWL_DEPLOYMENT_NAME,
            work_pool=CRAWLER_WORK_POOL,
            parameters={
                "crawl_job_id": str(crawl_job_id),
                "dispatch_plan_id": (
                    str(dispatch_plan_id) if dispatch_plan_id is not None else None
                ),
            },
            tags=tags,
            run_name=f"crawl-{source_site or 'job'}-{str(crawl_job_id)[:8]}",
            idempotency_key=idempotency_key,
        )

    def trigger_job_enrichment_flow(
        self,
        run_id: str,
        *,
        execution_mode: str = "interactive",
    ) -> PrefectTriggerResult:
        """Trigger Prefect job enrichment one-way for a persisted EnrichmentRun."""
        normalized_mode = (
            "batch" if str(execution_mode or "").strip().lower() == "batch" else "interactive"
        )
        return self._trigger_deployment(
            deployment_name=JOB_ENRICHMENT_DEPLOYMENT_NAME,
            work_pool=DEFAULT_WORK_POOL,
            parameters={
                "run_id": str(run_id),
                "execution_mode": normalized_mode,
            },
            tags=["enrichment", "jobs", f"mode:{normalized_mode}"],
            run_name=f"job-enrichment-{str(run_id)[:8]}",
            idempotency_key=f"enrichment-run:{run_id}:{normalized_mode}",
        )

    def trigger_company_enrichment_flow(
        self,
        run_id: str,
        *,
        execution_mode: str = "interactive",
    ) -> PrefectTriggerResult:
        """Trigger Prefect Canonical Employer enrichment one-way."""
        normalized_mode = (
            "batch" if str(execution_mode or "").strip().lower() == "batch" else "interactive"
        )
        return self._trigger_deployment(
            deployment_name=COMPANY_ENRICHMENT_DEPLOYMENT_NAME,
            work_pool=DEFAULT_WORK_POOL,
            parameters={
                "run_id": str(run_id),
                "execution_mode": normalized_mode,
            },
            tags=["enrichment", "companies", f"mode:{normalized_mode}"],
            run_name=f"company-enrichment-{str(run_id)[:8]}",
            idempotency_key=f"company-enrichment-run:{run_id}:{normalized_mode}",
        )

    def trigger_linkedin_posts_triage_flow(
        self,
        *,
        queries: list[str] | None = None,
        provider: str | None = None,
        limit_per_query: int = 10,
        date_posted: str | None = None,
        include_pending: bool = True,
        retry_failed: bool = False,
    ) -> PrefectTriggerResult:
        """Trigger Prefect LinkedIn hiring posts discovery & triage flow one-way."""
        normalized_queries = [
            str(item).strip() for item in (queries or []) if str(item or "").strip()
        ]
        parameters: dict[str, Any] = {
            "queries": normalized_queries,
            "limit_per_query": int(limit_per_query),
            "include_pending": bool(include_pending),
        }
        if retry_failed:
            parameters["retry_failed"] = True
        normalized_provider = str(provider or "").strip()
        if normalized_provider:
            parameters["provider_name"] = normalized_provider
        normalized_date = str(date_posted or "").strip()
        if normalized_date:
            parameters["date_posted"] = normalized_date
        return self._trigger_deployment(
            deployment_name=LINKEDIN_POSTS_TRIAGE_DEPLOYMENT_NAME,
            work_pool=DEFAULT_WORK_POOL,
            parameters=parameters,
            tags=["leads", "source:linkedin", "triage"],
            run_name="linkedin-posts-triage",
        )

    def trigger_linkedin_social_capture_flow(
        self,
        run_id: str | UUID,
        *,
        provider: str = "linkedin_cdp",
        trigger_source: str = "manual",
    ) -> PrefectTriggerResult:
        """Trigger Prefect crawler-pool LinkedIn Social capture flow one-way."""
        return self._trigger_deployment(
            deployment_name=LINKEDIN_SOCIAL_CAPTURE_DEPLOYMENT_NAME,
            work_pool=CRAWLER_WORK_POOL,
            parameters={
                "run_id": str(run_id),
                "trigger_source": str(trigger_source or "manual"),
            },
            tags=["leads", "source:linkedin", "social-capture", f"provider:{provider}"],
            run_name=f"linkedin-social-capture-{str(run_id)[:8]}",
            idempotency_key=f"social-capture-run:{run_id}",
        )

    def cancel_flow_run(
        self,
        flow_run_id: str | UUID | None,
        *,
        message: str = "Cancelled by FastAPI control plane.",
    ) -> bool:
        """Request cancellation of a Prefect flow run one-way."""
        normalized_id = str(flow_run_id or "").strip()
        if not normalized_id or not self.enabled or not self.api_url:
            return False

        client = self._client()
        try:
            response = client.post(
                f"{self.api_url}/flow_runs/{normalized_id}/set_state",
                json={
                    "state": {
                        "type": "CANCELLING",
                        "name": "Cancelling",
                        "message": message,
                    },
                    "force": False,
                },
            )
            response.raise_for_status()
            payload = response.json() if response.content else {}
            if not isinstance(payload, dict):
                return False
            accepted = str(payload.get("status") or "").upper() == "ACCEPT"
            state = payload.get("state")
            state_type = (
                str(state.get("type") or "").upper()
                if isinstance(state, dict)
                else ""
            )
            return accepted and state_type == "CANCELLING"
        except (httpx.HTTPError, ValueError, RuntimeError, OSError) as exc:
            logger.warning(
                "Prefect cancel_flow_run failed for flow_run_id=%s: %s",
                normalized_id,
                exc,
            )
            return False
        finally:
            self._close_if_owned(client)

    def get_flow_run_state_type(
        self,
        flow_run_id: str | UUID | None,
    ) -> str | None:
        """Fetch uppercase Prefect flow run state_type (or 'NOT_FOUND' / None if unreachable)."""
        normalized_id = str(flow_run_id or "").strip()
        if not normalized_id or not self.enabled or not self.api_url:
            return None

        client = self._client()
        try:
            response = client.get(f"{self.api_url}/flow_runs/{normalized_id}")
            if response.status_code == 404:
                return "NOT_FOUND"
            response.raise_for_status()
            payload = response.json() if response.content else {}
            if not isinstance(payload, dict):
                return None
            state_type = str(payload.get("state_type") or "").strip().upper()
            if not state_type and isinstance(payload.get("state"), dict):
                state_type = str(payload["state"].get("type") or "").strip().upper()
            return state_type or None
        except (httpx.HTTPError, ValueError, RuntimeError, OSError) as exc:
            logger.debug(
                "Prefect get_flow_run_state_type failed for flow_run_id=%s: %s",
                normalized_id,
                exc,
            )
            return None
        finally:
            self._close_if_owned(client)

    def pause_crawl_flow_run(
        self,
        flow_run_id: str | UUID | None,
        *,
        reason: str = "Manual action required",
        timeout_seconds: int = 86_400,
    ) -> bool:
        """Transition a Prefect crawl flow run into PAUSED awaiting operator input."""
        normalized_id = str(flow_run_id or "").strip()
        if not normalized_id or not self.enabled or not self.api_url:
            return False

        pause_timeout = (
            datetime.now(UTC) + timedelta(seconds=max(int(timeout_seconds), 60))
        ).isoformat()
        client = self._client()
        try:
            response = client.post(
                f"{self.api_url}/flow_runs/{normalized_id}/set_state",
                json={
                    "state": {
                        "type": "PAUSED",
                        "name": "Paused",
                        "message": reason,
                        "state_details": {
                            "pause_timeout": pause_timeout,
                            "pause_reschedule": True,
                        },
                    },
                    "force": False,
                },
            )
            response.raise_for_status()
            payload = response.json() if response.content else {}
            return (
                isinstance(payload, dict)
                and str(payload.get("status") or "").upper() == "ACCEPT"
            )
        except (httpx.HTTPError, ValueError, RuntimeError, OSError) as exc:
            logger.warning(
                "Prefect pause_crawl_flow_run failed for flow_run_id=%s: %s",
                normalized_id,
                exc,
            )
            return False
        finally:
            self._close_if_owned(client)

    @staticmethod
    def _parse_prefect_timestamp(value: Any) -> datetime | None:
        raw = str(value or "").strip()
        if not raw:
            return None
        try:
            parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        except ValueError:
            return None
        if parsed.tzinfo is None:
            return parsed.replace(tzinfo=UTC)
        return parsed.astimezone(UTC)

    def _can_resume_existing_flow_run(
        self,
        client: httpx.Client,
        flow_run_id: str,
    ) -> bool:
        """Detect orphaned in-process pauses after a crawler worker restart.

        Prefect 3 `pause_flow_run()` blocks inside the worker subprocess
        (`pause_reschedule=False`). If the worker container was restarted or
        recreated while paused, Prefect still shows `PAUSED`, and calling
        `/resume` would flip the dead run to `RUNNING` forever. When no ONLINE
        worker in the flow run's work pool existed at or before `start_time`,
        we mark the zombie run `CRASHED` and return False so the caller
        triggers a fresh flow run on a live worker.
        """
        try:
            run_resp = client.get(f"{self.api_url}/flow_runs/{flow_run_id}")
            if run_resp.status_code != 200 or not run_resp.content:
                return True
            flow_run = run_resp.json()
        except (httpx.HTTPError, ValueError, RuntimeError, OSError):
            return True

        if not isinstance(flow_run, dict):
            return True

        state_type = str(flow_run.get("state_type") or "").strip().upper()
        if state_type and state_type != "PAUSED":
            return False

        state = flow_run.get("state") if isinstance(flow_run.get("state"), dict) else {}
        state_details = (
            state.get("state_details")
            if isinstance(state.get("state_details"), dict)
            else {}
        )
        if bool(state_details.get("pause_reschedule")):
            return True

        work_pool_name = str(flow_run.get("work_pool_name") or "").strip()
        start_time = self._parse_prefect_timestamp(flow_run.get("start_time"))
        if not work_pool_name or start_time is None:
            return True

        try:
            workers_resp = client.post(
                f"{self.api_url}/work_pools/{work_pool_name}/workers/filter",
                json={},
            )
            if workers_resp.status_code != 200 or not workers_resp.content:
                return True
            workers = workers_resp.json()
        except (httpx.HTTPError, ValueError, RuntimeError, OSError):
            return True

        if not isinstance(workers, list):
            return True

        skew_grace = timedelta(seconds=60)
        has_surviving_worker = False
        for worker in workers:
            if not isinstance(worker, dict):
                continue
            if str(worker.get("status") or "").strip().upper() != "ONLINE":
                continue
            created_at = self._parse_prefect_timestamp(worker.get("created"))
            if created_at is None or created_at <= start_time + skew_grace:
                has_surviving_worker = True
                break

        if has_surviving_worker:
            return True

        logger.warning(
            "Prefect paused flow_run_id=%s in pool=%s is orphaned after worker restart "
            "(start_time=%s); marking Crashed and falling back to fresh dispatch",
            flow_run_id,
            work_pool_name,
            start_time.isoformat(),
        )
        try:
            client.post(
                f"{self.api_url}/flow_runs/{flow_run_id}/set_state",
                json={
                    "state": {
                        "type": "CRASHED",
                        "name": "Crashed",
                        "message": "Orphaned in-process pause after crawler worker restart",
                    },
                    "force": True,
                },
            )
        except (httpx.HTTPError, ValueError, RuntimeError, OSError):
            pass
        return False

    def resume_crawl_flow_run(
        self,
        flow_run_id: str | UUID | None,
        *,
        run_input: dict[str, Any] | None = None,
    ) -> bool:
        """Resume a paused Prefect crawl flow run one-way."""
        normalized_id = str(flow_run_id or "").strip()
        if not normalized_id or not self.enabled or not self.api_url:
            return False

        client = self._client()
        try:
            if not self._can_resume_existing_flow_run(client, normalized_id):
                return False
            response = client.post(
                f"{self.api_url}/flow_runs/{normalized_id}/resume",
                json={"run_input": run_input or {}},
            )
            response.raise_for_status()
            payload = response.json() if response.content else {}
            return (
                isinstance(payload, dict)
                and str(payload.get("status") or "").upper() == "ACCEPT"
            )
        except (httpx.HTTPError, ValueError, RuntimeError, OSError) as exc:
            logger.warning(
                "Prefect resume_crawl_flow_run failed for flow_run_id=%s: %s",
                normalized_id,
                exc,
            )
            return False
        finally:
            self._close_if_owned(client)

    def get_runtime_status(self) -> dict[str, Any]:
        """Inspect Prefect Server health and `default` / `crawler` work pools."""
        base_pools = {
            DEFAULT_WORK_POOL: {
                "name": DEFAULT_WORK_POOL,
                "available": False,
                "status": "unknown",
                "is_paused": None,
                "concurrency_limit": None,
            },
            CRAWLER_WORK_POOL: {
                "name": CRAWLER_WORK_POOL,
                "available": False,
                "status": "unknown",
                "is_paused": None,
                "concurrency_limit": None,
            },
        }
        if not self.enabled:
            return {
                "engine": "prefect",
                "enabled": False,
                "available": False,
                "running": False,
                "status": "disabled",
                "api_url": self.api_url,
                "ui_url": self.ui_base_url,
                "work_pools": base_pools,
                "reason": "prefect_disabled",
            }

        client = self._client()
        try:
            try:
                health_resp = client.get(f"{self.api_url}/health")
                health_resp.raise_for_status()
            except (httpx.HTTPError, ValueError, RuntimeError, OSError) as exc:
                return {
                    "engine": "prefect",
                    "enabled": True,
                    "available": False,
                    "running": False,
                    "status": "unreachable",
                    "api_url": self.api_url,
                    "ui_url": self.ui_base_url,
                    "work_pools": base_pools,
                    "reason": f"prefect_server_unreachable:{type(exc).__name__}",
                }

            try:
                pools_resp = client.post(
                    f"{self.api_url}/work_pools/filter",
                    json={
                        "work_pools": {
                            "name": {"any_": [DEFAULT_WORK_POOL, CRAWLER_WORK_POOL]}
                        }
                    },
                )
                pools_resp.raise_for_status()
                pools_payload = pools_resp.json()
                if isinstance(pools_payload, list):
                    for item in pools_payload:
                        name = str(item.get("name") or "")
                        if name not in base_pools:
                            continue
                        pool_status = str(item.get("status") or "NOT_READY").upper()
                        is_paused = bool(item.get("is_paused", False))
                        base_pools[name] = {
                            "name": name,
                            "available": (pool_status == "READY") and not is_paused,
                            "status": pool_status.lower(),
                            "is_paused": is_paused,
                            "concurrency_limit": item.get("concurrency_limit"),
                        }
            except (httpx.HTTPError, ValueError, RuntimeError, OSError) as exc:
                logger.debug("Prefect work_pools/filter inspection failed: %s", exc)
        finally:
            self._close_if_owned(client)

        return {
            "engine": "prefect",
            "enabled": True,
            "available": True,
            "running": True,
            "status": "running",
            "api_url": self.api_url,
            "ui_url": self.ui_base_url,
            "work_pools": base_pools,
            "reason": None,
        }

    def sync_browser_worker_concurrency_limit(self, limit: int) -> bool:
        """Best-effort mirror of Global Browser Worker Budget into Prefect 3 GCL."""
        if not self.enabled or not self.api_url:
            return False
        clamped = max(1, min(int(limit), 16))
        client = self._client()
        try:
            patch_resp = client.patch(
                f"{self.api_url}/v2/concurrency_limits/{BROWSER_WORKERS_CONCURRENCY_LIMIT_NAME}",
                json={"limit": clamped, "active": True},
            )
            if patch_resp.status_code in {200, 204}:
                return True
            if patch_resp.status_code == 404:
                create_resp = client.post(
                    f"{self.api_url}/v2/concurrency_limits/",
                    json={
                        "name": BROWSER_WORKERS_CONCURRENCY_LIMIT_NAME,
                        "limit": clamped,
                        "active": True,
                    },
                )
                return create_resp.status_code in {200, 201}
            return False
        except (httpx.HTTPError, ValueError, RuntimeError, OSError) as exc:
            logger.debug(
                "Prefect browser-workers concurrency limit sync skipped: %s",
                exc,
            )
            return False
        finally:
            self._close_if_owned(client)


def get_prefect_orchestrator(
    *,
    timeout_seconds: float = 2.0,
) -> PrefectOrchestrator:
    return PrefectOrchestrator(timeout_seconds=timeout_seconds)


def get_prefect_runtime_status(
    *,
    orchestrator: PrefectOrchestrator | None = None,
) -> dict[str, Any]:
    """Convenience helper used by runtime capabilities and health endpoints."""
    runtime = orchestrator or PrefectOrchestrator(timeout_seconds=1.5)
    return runtime.get_runtime_status()
