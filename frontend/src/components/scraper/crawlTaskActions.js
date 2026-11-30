import { apiPath } from "../../api/base";
import { apiFetchJson } from "../../api/client";
import { createMonitoringId } from "../../monitoring";

const API_BASE = apiPath("");
export const DEFAULT_MANUAL_ACTION_HELPER_URL = "http://127.0.0.1:47652";
export const DEFAULT_MANUAL_ACTION_HELPER_START_WORKDIR = "backend";
export const DEFAULT_MANUAL_ACTION_HELPER_START_COMMAND =
  "python3 scripts/prepare_headed_crawl_worker_host.py && .host_worker_venv/bin/python -m app.workers.run_manual_action_helper";

function buildManualActionHelperUnavailableMessage(actionLabel) {
  return `Manual-action helper is unavailable. Start the dedicated helper service and retry ${actionLabel}.`;
}

function resolveManualActionHelperUrl(helperUrl) {
  return helperUrl || DEFAULT_MANUAL_ACTION_HELPER_URL;
}

export async function getManualActionHelperHealth({
  helperUrl,
  healthUrl,
  signal,
} = {}) {
  const resolvedHelperUrl = resolveManualActionHelperUrl(helperUrl);
  const resolvedHealthUrl = healthUrl || `${resolvedHelperUrl}/health`;

  try {
    const payload = await apiFetchJson(resolvedHealthUrl, {
      signal,
      timeoutMs: 2500,
      requestId: createMonitoringId("req"),
    });
    const available = payload?.status === "ok";
    return {
      available,
      helperUrl: resolvedHelperUrl,
      healthUrl: resolvedHealthUrl,
      reason: available ? null : "unexpected_health_response",
      payload,
    };
  } catch (error) {
    if (signal?.aborted) throw error;
    return {
      available: false,
      helperUrl: resolvedHelperUrl,
      healthUrl: resolvedHealthUrl,
      reason: "helper_unreachable",
      error: error instanceof Error ? error.message : `${error}`,
    };
  }
}

async function postManualActionHelper({
  crawlJobId,
  helperUrl,
  path,
  actionLabel,
  fallbackDetail,
  signal,
}) {
  const requestId = createMonitoringId("req");

  try {
    return await apiFetchJson(
      `${resolveManualActionHelperUrl(helperUrl)}${path}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ crawl_job_id: crawlJobId }),
        requestId,
        signal,
      },
    );
  } catch (error) {
    if (signal?.aborted) throw error;
    const isTransportFailure =
      error instanceof Error &&
      (error.name === "TypeError" || error.name === "AbortError");
    const detail = isTransportFailure
      ? buildManualActionHelperUnavailableMessage(actionLabel)
      : error instanceof Error && error.message
        ? error.message
        : fallbackDetail;

    throw new Error(detail);
  }
}

export async function resumeCrawlJob(crawlJobId, strategy) {
  const body = strategy ? JSON.stringify({ strategy }) : null;

  return apiFetchJson(`${API_BASE}/crawl-jobs/${crawlJobId}/resume`, {
    method: "POST",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body,
    requestId: createMonitoringId("req"),
  });
}

export async function resetBrowserProfile(crawlJobId) {
  return apiFetchJson(
    `${API_BASE}/crawl-jobs/${crawlJobId}/reset-browser-profile`,
    {
      method: "POST",
      requestId: createMonitoringId("req"),
    },
  );
}

export async function getCrawlJobEvents(crawlJobId, limit = 100) {
  const boundedLimit = Math.min(Math.max(Number(limit) || 100, 1), 1000);
  return apiFetchJson(
    `${API_BASE}/crawl-jobs/${crawlJobId}/events?limit=${boundedLimit}`,
    { requestId: createMonitoringId("req") },
  );
}

export async function cancelCrawlJob(crawlJobId) {
  return apiFetchJson(`${API_BASE}/crawl-jobs/${crawlJobId}/cancel`, {
    method: "POST",
    requestId: createMonitoringId("req"),
  });
}

export async function openManualActionBrowser(crawlJobId, helperUrl) {
  return postManualActionHelper({
    crawlJobId,
    helperUrl,
    path: "/manual-actions/open-browser",
    actionLabel: "opening the verification browser",
    fallbackDetail: "Failed to open verification browser",
  });
}

export async function getManualActionReuseStatus(
  crawlJobId,
  helperUrl,
  { signal } = {},
) {
  return postManualActionHelper({
    crawlJobId,
    helperUrl,
    path: "/manual-actions/reuse-status",
    actionLabel: "the attach status check",
    fallbackDetail: "Failed to check open-browser reuse status",
    signal,
  });
}

export async function closeManualActionWindows(crawlJobId, helperUrl) {
  return postManualActionHelper({
    crawlJobId,
    helperUrl,
    path: "/manual-actions/close-profile-windows",
    actionLabel: "closing the verification profile windows",
    fallbackDetail: "Failed to close profile windows",
  });
}
