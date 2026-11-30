import { buildSettingsRoute } from "../settings/settingsRoute";
import { useEffect, useRef, useState } from "react";
import { apiPath } from "../../api/base";
import { apiFetchJson } from "../../api/client";
import RequestDiagnostic from "../RequestDiagnostic";
import { normalizeRequestError } from "../requestDiagnosticUtils";
import { buildCrawlTaskRoute } from "../../features/taskControl/board/boardRoute";
import { formatControlDateTime } from "../../features/taskControl/shared/controlTime";
import {
  AI_HISTORY_ITEM_PAGE_SIZE as ITEM_PAGE_SIZE,
  decodeAIHistoryRuns,
  decodeAIHistoryRun,
  decodeAIHistoryItems,
} from "./aiRunResponses";

function selectedEnrichmentRun(hash = window.location.hash) {
  const [path, query] = hash.replace(/^#/, "").split("?", 2);
  const id = path === "ai" ? new URLSearchParams(query).get("run") : null;
  return id && id.length <= 255 ? id : null;
}

function normalizeRunStatus(value) {
  return String(value || "").toLowerCase();
}

// Called only by the owning read effect. Explicit inputs always take priority
// over a poll; StrictMode replacement is an explicit read as well.
function isAutomaticRead(previousRef, inputs, pollRevision) {
  const previous = previousRef.current;
  const automatic = Boolean(previous && previous.pollRevision !== pollRevision
    && inputs.every((value, index) => Object.is(value, previous.inputs[index])));
  previousRef.current = { inputs, pollRevision, errorMessage: automatic ? previous.errorMessage : null };
  return automatic;
}

function readErrorFeedback(originRef, failure, automatic) {
  const error = normalizeRequestError(failure);
  const errorAnnounce = !automatic || originRef.current.errorMessage !== error.message;
  originRef.current.errorMessage = error.message;
  return { error, errorAnnounce };
}

export default function AIEnrichmentHistory({
  revision,
  busy,
  hasActiveRun,
  onRetry,
  onStop,
  focusInitialSelection = true,
}) {
  const [selectedId, setSelectedId] = useState(() => selectedEnrichmentRun());
  const [history, setHistory] = useState(null);
  const [historyError, setHistoryError] = useState(null);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyFeedback, setHistoryFeedback] = useState({ polite: true, failed: false, errorAnnounce: true });
  const [reload, setReload] = useState(0);
  const [pollReload, setPollReload] = useState(0);
  const [inspectionReload, setInspectionReload] = useState(0);
  const [itemsReload, setItemsReload] = useState(0);
  const [runRead, setRunRead] = useState({
    id: null,
    data: null,
    error: null,
    loading: false,
    announce: true,
    errorAnnounce: true,
  });
  const [itemsRead, setItemsRead] = useState({
    runId: null,
    status: null,
    page: null,
    data: null,
    error: null,
    loading: false,
    announce: true,
    errorAnnounce: true,
  });
  const [status, setStatus] = useState("failed");
  const [page, setPage] = useState(1);
  const [visible, setVisible] = useState(() => !document.hidden);
  const headingRef = useRef(null);
  const lastFocusedSelectionRef = useRef(undefined);
  const historyOriginRef = useRef(null);
  const runOriginRef = useRef(null);
  const itemsOriginRef = useRef(null);

  useEffect(() => {
    const change = () => {
      setSelectedId(selectedEnrichmentRun());
      setPage(1);
    };
    const visibility = () => setVisible(!document.hidden);
    window.addEventListener("hashchange", change);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      window.removeEventListener("hashchange", change);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const automatic = isAutomaticRead(historyOriginRef, [reload, revision], pollReload);
    setHistoryFeedback(current => ({ polite: !automatic,
      failed: automatic && current.failed, errorAnnounce: !automatic }));
    setHistoryLoading(true);
    if (!automatic) setHistoryError(null);
    apiFetchJson(apiPath("/ai/runs?limit=20&include_job_ids=false&include_excluded_job_ids=false"), { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        setHistory(decodeAIHistoryRuns(result));
        historyOriginRef.current.errorMessage = null;
        setHistoryError(null);
        setHistoryFeedback(current => ({ ...current, polite: current.polite || current.failed, failed: false }));
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          const feedback = readErrorFeedback(historyOriginRef, error, automatic);
          setHistoryError(feedback.error);
          setHistoryFeedback(current => ({ ...current, failed: true, errorAnnounce: feedback.errorAnnounce }));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [reload, revision, pollReload]);

  useEffect(() => {
    if (!selectedId) return undefined;
    const controller = new AbortController();
    const automatic = isAutomaticRead(runOriginRef, [selectedId, reload, inspectionReload, revision], pollReload);
    setRunRead((current) => ({
      id: selectedId,
      data: current.id === selectedId ? current.data : null,
      error: automatic && current.id === selectedId ? current.error : null,
      loading: true,
      announce: !automatic,
      errorAnnounce: !automatic,
    }));
    apiFetchJson(apiPath(`/ai/runs/${encodeURIComponent(selectedId)}?include_job_ids=false&include_excluded_job_ids=false`), {
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        const data = decodeAIHistoryRun(result, selectedId);
        runOriginRef.current.errorMessage = null;
        setRunRead(current => ({ id: selectedId, data, error: null, loading: false,
          announce: current.announce || Boolean(current.error) || Boolean(current.data
            && normalizeRunStatus(current.data.status) !== normalizeRunStatus(data.status)),
          errorAnnounce: false,
        }));
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          const feedback = readErrorFeedback(runOriginRef, error, automatic);
          setRunRead((current) => ({
            ...current,
            ...feedback,
            loading: false,
          }));
        }
      });
    return () => controller.abort();
  }, [selectedId, reload, inspectionReload, revision, pollReload]);

  useEffect(() => {
    if (!selectedId) return undefined;
    const controller = new AbortController();
    const automatic = isAutomaticRead(itemsOriginRef,
      [selectedId, status, page, reload, inspectionReload, itemsReload, revision], pollReload);
    setItemsRead((current) => ({
      runId: selectedId,
      status,
      page,
      data:
        current.runId === selectedId && current.status === status
          ? current.data
          : null,
      error: automatic && current.runId === selectedId && current.status === status && current.page === page ? current.error : null,
      loading: true,
      announce: !automatic,
      errorAnnounce: !automatic,
    }));
    const query = `?page=${page}&page_size=${ITEM_PAGE_SIZE}${status === "all" ? "" : `&status=${status}`}`;
    apiFetchJson(
      apiPath(`/ai/runs/${encodeURIComponent(selectedId)}/items${query}`),
      { signal: controller.signal },
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        decodeAIHistoryItems(result, selectedId, page, status);
        const lastPage = Math.max(1, result.total_pages);
        if (page > lastPage) {
          // Keep accepted rows until the corrected page has actually been read.
          setPage(lastPage);
          return;
        }
        itemsOriginRef.current.errorMessage = null;
        setItemsRead(current => ({
          runId: selectedId,
          status,
          page,
          data: result,
          error: null,
          loading: false,
          announce: current.announce || Boolean(current.error),
          errorAnnounce: false,
        }));
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          const feedback = readErrorFeedback(itemsOriginRef, error, automatic);
          setItemsRead((current) => ({
            ...current,
            ...feedback,
            loading: false,
          }));
        }
      });
    return () => controller.abort();
  }, [selectedId, status, page, reload, inspectionReload, itemsReload, revision, pollReload]);

  useEffect(() => {
    if (lastFocusedSelectionRef.current === selectedId) return;
    const initialSelection = lastFocusedSelectionRef.current === undefined;
    lastFocusedSelectionRef.current = selectedId;
    if (selectedId && (!initialSelection || focusInitialSelection)) headingRef.current?.focus();
  }, [focusInitialSelection, selectedId]);

  const selectedRun = runRead.id === selectedId ? runRead.data : null;
  const runError = runRead.id === selectedId ? runRead.error : null;
  const runLoading = Boolean(
    selectedId && (runRead.id !== selectedId || runRead.loading),
  );
  const sameItemScope =
    itemsRead.runId === selectedId && itemsRead.status === status;
  const itemPage = sameItemScope ? itemsRead.data : null;
  const items = itemPage?.items;
  const sameItemRequest = sameItemScope && itemsRead.page === page;
  const itemsError = sameItemRequest ? itemsRead.error : null;
  const itemsLoading = Boolean(
    selectedId && (!sameItemRequest || itemsRead.loading),
  );
  const hasVisibleItems = Array.isArray(items) && items.length > 0;
  const itemsLoadingMessage = hasVisibleItems
    ? "Refreshing run items. Previous items remain visible."
    : "Loading run items…";
  const lastPage = Math.max(1, itemPage?.total_pages || 0);
  const shownPage = itemPage?.page || 1;
  const selectedRunStatus = normalizeRunStatus(selectedRun?.status);
  const selectedIsLive = ["waiting", "pending", "running", "stopping"].includes(selectedRunStatus);
  const historyMessage = historyLoading
    ? history ? "Refreshing history. Previous history remains visible." : "Loading run history…"
    : historyError ? "" : history?.length === 0 ? "Run history loaded. No persisted runs yet."
      : `Run history loaded. ${history.length} recent ${history.length === 1 ? "run" : "runs"}.`;
  const runMessage = runLoading
    ? selectedRun ? "Refreshing run details. Previous details remain visible." : "Loading run details…"
    : runError ? "" : selectedRun ? `Run ${selectedId} details loaded. Status: ${selectedRun.status.replaceAll("_", " ")}.` : "";
  const itemsMessage = itemsLoading ? itemsLoadingMessage
    : itemsError ? "" : items?.length === 0 ? `No ${status === "all" ? "" : `${status} `}run items match this outcome.`
      : items ? `${items.length} of ${itemPage.total} ${status === "all" ? "" : `${status} `}items loaded. Page ${shownPage} of ${lastPage}.` : "";

  useEffect(() => {
    // Wait for the selected reads to settle before scheduling the next poll.
    // A slow bounded read must not be aborted by each fixed interval tick.
    if (
      !selectedIsLive ||
      !visible ||
      historyLoading ||
      runLoading ||
      itemsLoading
    )
      return undefined;
    const timer = window.setTimeout(() => {
      if (!document.hidden) setPollReload((value) => value + 1);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [selectedIsLive, visible, historyLoading, runLoading, itemsLoading]);

  const retryable =
    selectedRun &&
    ["failed", "completed_with_failures"].includes(selectedRunStatus) &&
    Number(selectedRun.failed_items) > 0;
  const stoppable =
    selectedRun &&
    ["waiting", "pending", "running"].includes(selectedRunStatus);
  const runActionsUnavailable = runLoading || Boolean(runError);

  return (
    <section
      className="glass-panel ai-history"
      aria-label="Run history and inspection"
    >
      <div className="ai-console-header">
        <div>
          <h3>Run history</h3>
          <p>
            Latest 20 persisted runs, including waiting work. Open a run to
            inspect its outcomes.
          </p>
        </div>
        <button
          type="button"
          disabled={historyLoading}
          onClick={() => setReload((value) => value + 1)}
        >
          {historyLoading ? "Refreshing history…" : "Refresh history"}
        </button>
      </div>
      <p role="status" aria-label={historyMessage} aria-atomic="true"
        aria-live={!historyError && historyFeedback.polite ? "polite" : "off"}>
        {historyMessage}
      </p>
      {historyError && (
        <p role="alert" aria-live={historyFeedback.errorAnnounce ? "assertive" : "off"}>
          {history
            ? "Refresh failed; previous history remains visible. "
            : "Run history is unavailable. "}
          {historyError.message}{" "}
          <RequestDiagnostic requestId={historyError.requestId} />
        </p>
      )}
      {history?.length === 0 && <p>No persisted runs yet.</p>}
      <ul className="ai-history-list">
        {history?.map((item) => (
          <li key={item.id}>
            <a
              href={`#ai?run=${encodeURIComponent(item.id)}`}
              aria-current={item.id === selectedId ? "true" : undefined}
            >
              {item.id}
            </a>
            <span>
              {String(item.status).replaceAll("_", " ")} ·{" "}
              {formatControlDateTime(item.created_at)}
            </span>
            <span>
              {Number(item.failed_items || 0)} failed ·{" "}
              {Number(item.excluded_items || 0)} excluded
            </span>
          </li>
        ))}
      </ul>
      {selectedId && (
        <section
          className="ai-run-inspection"
          aria-label={`Inspect run ${selectedId}`}
        >
          <div className="ai-console-header">
            <h3 ref={headingRef} tabIndex={-1} aria-label={`Run details: ${selectedId}`}>
              Run details
            </h3>
            <a href="#ai">Close run details</a>
          </div>
          <p className="ai-inspection-identity">
            <span>Run ID</span>{" "}
            <code>{selectedId}</code>
          </p>
          <p role="status" aria-label={runMessage} aria-atomic="true"
            aria-live={!runError && (runRead.id !== selectedId || runRead.announce) ? "polite" : "off"}>
            {runMessage}
          </p>
          {runError && (
            <p role="alert" aria-live={runRead.errorAnnounce ? "assertive" : "off"}>
              {selectedRun
                ? "Refresh failed; previous run details remain visible. "
                : "Run details are unavailable. "}
              {runError.message}{" "}
              <RequestDiagnostic requestId={runError.requestId} />
            </p>
          )}
          {runError && (
            <button
              type="button"
              disabled={runLoading || itemsLoading}
              onClick={() => setInspectionReload((value) => value + 1)}
            >
              Retry run details
            </button>
          )}
          {selectedRun && (
            <>
              <p>
                <strong>{selectedRun.status.replaceAll("_", " ")}</strong> ·{" "}
                {selectedRun.total_items} selected ·{" "}
                {Number(selectedRun.completed_items || 0)} succeeded ·{" "}
                {Number(selectedRun.failed_items || 0)} failed ·{" "}
                {Number(selectedRun.cancelled_items || 0)} cancelled ·{" "}
                {Number(selectedRun.excluded_items || 0)} excluded
              </p>
              {selectedRunStatus === "waiting" && (
                <p>
                  This run is waiting for an execution slot. Its jobs are
                  already reserved.
                </p>
              )}
              {selectedRun.pending_gate_reason && (
                <p>{selectedRun.pending_gate_reason.replaceAll("_", " ")}</p>
              )}
              {selectedRun.trigger_crawl_job_id && (
                <p>
                  <a
                    href={buildCrawlTaskRoute(selectedRun.trigger_crawl_job_id)}
                  >
                    Open linked crawl task
                  </a>
                  {selectedRun.pending_gate_crawl_job_status
                    ? ` · ${selectedRun.pending_gate_crawl_job_status.replaceAll("_", " ")}`
                    : ""}
                </p>
              )}
              {selectedRun.pending_gate_reason === "waiting_for_ai_runtime" && (
                <a
                  href={buildSettingsRoute({
                    profile: "jobs",
                    returnToAI: true,
                    returnRun: selectedId,
                  })}
                >
                  Configure and test AI runtime in Settings
                </a>
              )}
              <div className="ai-run-actions">
                {retryable && (
                  <button
                    type="button"
                    disabled={busy || hasActiveRun || runActionsUnavailable}
                    onClick={() => onRetry(selectedRun)}
                  >
                    Retry this run’s failed jobs ({selectedRun.failed_items})
                  </button>
                )}
                {stoppable && (
                  <button
                    type="button"
                    disabled={busy || runActionsUnavailable}
                    onClick={() => onStop(selectedRun)}
                  >
                    Stop this run
                  </button>
                )}
                {selectedRunStatus === "stopping" && (
                  <p role="status">
                    Stop requested; in-flight jobs may still finish.
                  </p>
                )}
              </div>
              {(retryable || stoppable) && runActionsUnavailable && (
                <p>Refresh run details before using run actions.</p>
              )}
              {retryable && hasActiveRun && (
                <p>
                  Wait for the active run to finish before starting another run.
                </p>
              )}
            </>
          )}
          <label className="ai-history-filter">
            Item outcome{" "}
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              {[
                "failed",
                "excluded",
                "cancelled",
                "completed",
                "pending",
                "running",
                "all",
              ].map((value) => (
                <option key={value} value={value}>
                  {value === "all" ? "All outcomes" : value}
                </option>
              ))}
            </select>
          </label>
          <p role="status" aria-label={itemsMessage} aria-atomic="true"
            aria-live={!itemsError && (!sameItemRequest || itemsRead.announce) ? "polite" : "off"}>
            {itemsMessage}
          </p>
          {itemsError && (
            <p role="alert" aria-live={itemsRead.errorAnnounce ? "assertive" : "off"}>
              {items
                ? `Refresh failed; previous ${status === "all" ? "" : `${status} `}items remain visible. `
                : "Run items are unavailable. "}
              {itemsError.message}{" "}
              <RequestDiagnostic requestId={itemsError.requestId} />
            </p>
          )}
          {itemsError && (
            <button
              type="button"
              disabled={itemsLoading}
              onClick={() => setItemsReload((value) => value + 1)}
            >
              Retry run items
            </button>
          )}
          {items && (
            <>
              <p>
                {itemPage.total} {status === "all" ? "" : status} items. Excluded
                jobs were not attempted and cannot be retried as failures.
              </p>
              {items.length === 0 ? (
                <p>No items match this outcome.</p>
              ) : (
                <ol className="ai-history-items">
                  {items.map((item) => (
                      <li key={item.id}>
                        <strong>Job {item.job_id}</strong>
                        <span>
                          {item.status} · {item.attempt_count} attempts
                        </span>
                        {(item.error_message || item.error_code) && (
                          <p>{item.error_message || item.error_code}</p>
                        )}
                      </li>
                    ))}
                </ol>
              )}
              {lastPage > 1 && (
                <div className="ai-run-actions">
                  <button
                    type="button"
                    disabled={shownPage === 1 || itemsLoading || Boolean(itemsError)}
                    onClick={() => setPage(shownPage - 1)}
                  >
                    Previous items
                  </button>
                  <span>
                    Page {shownPage} of {lastPage}
                  </span>
                  <button
                    type="button"
                    disabled={shownPage === lastPage || itemsLoading || Boolean(itemsError)}
                    onClick={() => setPage(shownPage + 1)}
                  >
                    Next items
                  </button>
                </div>
              )}
            </>
          )}
        </section>
      )}
    </section>
  );
}
