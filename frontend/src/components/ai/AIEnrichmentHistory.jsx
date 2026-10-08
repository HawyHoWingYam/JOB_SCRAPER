import { buildSettingsRoute } from "../settings/settingsRoute";
import { useEffect, useRef, useState } from "react";
import { apiPath } from "../../api/base";
import { apiFetchJson } from "../../api/client";
import { buildCrawlTaskRoute } from "../../features/taskControl/board/boardRoute";
import { formatControlDateTime } from "../../features/taskControl/shared/controlTime";

const ITEM_PAGE_SIZE = 50;

function selectedEnrichmentRun(hash = window.location.hash) {
  const [path, query] = hash.replace(/^#/, "").split("?", 2);
  const id = path === "ai" ? new URLSearchParams(query).get("run") : null;
  return id && id.length <= 255 ? id : null;
}

export default function AIEnrichmentHistory({
  revision,
  busy,
  hasActiveRun,
  onRetry,
  onStop,
}) {
  const [selectedId, setSelectedId] = useState(() => selectedEnrichmentRun());
  const [history, setHistory] = useState(null);
  const [historyError, setHistoryError] = useState("");
  const [historyLoading, setHistoryLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [inspectionReload, setInspectionReload] = useState(0);
  const [itemsReload, setItemsReload] = useState(0);
  const [runRead, setRunRead] = useState({
    id: null,
    data: null,
    error: "",
    loading: false,
  });
  const [itemsRead, setItemsRead] = useState({
    runId: null,
    status: null,
    data: null,
    error: "",
    loading: false,
  });
  const [status, setStatus] = useState("failed");
  const [page, setPage] = useState(1);
  const [visible, setVisible] = useState(() => !document.hidden);
  const headingRef = useRef(null);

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
    setHistoryLoading(true);
    setHistoryError("");
    apiFetchJson(apiPath("/ai/runs?limit=20"), { signal: controller.signal })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(result?.runs))
          throw new Error("Run history response is unavailable.");
        setHistory(result.runs);
      })
      .catch((error) => {
        if (!controller.signal.aborted) setHistoryError(error.message);
      })
      .finally(() => {
        if (!controller.signal.aborted) setHistoryLoading(false);
      });
    return () => controller.abort();
  }, [reload, revision]);

  useEffect(() => {
    if (!selectedId) return undefined;
    const controller = new AbortController();
    setRunRead((current) => ({
      id: selectedId,
      data: current.id === selectedId ? current.data : null,
      error: "",
      loading: true,
    }));
    apiFetchJson(apiPath(`/ai/runs/${encodeURIComponent(selectedId)}`), {
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result?.id !== selectedId || typeof result.status !== "string") {
          throw new Error(
            "Run details response does not match the selected run.",
          );
        }
        setRunRead({ id: selectedId, data: result, error: "", loading: false });
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setRunRead((current) => ({
            ...current,
            error: error.message,
            loading: false,
          }));
      });
    return () => controller.abort();
  }, [selectedId, reload, inspectionReload, revision]);

  useEffect(() => {
    if (!selectedId) return undefined;
    const controller = new AbortController();
    setItemsRead((current) => ({
      runId: selectedId,
      status,
      data:
        current.runId === selectedId && current.status === status
          ? current.data
          : null,
      error: "",
      loading: true,
    }));
    const query = status === "all" ? "" : `?status=${status}`;
    apiFetchJson(
      apiPath(`/ai/runs/${encodeURIComponent(selectedId)}/items${query}`),
      { signal: controller.signal },
    )
      .then((result) => {
        if (controller.signal.aborted) return;
        if (!Array.isArray(result?.items))
          throw new Error("Run items response is unavailable.");
        setItemsRead({
          runId: selectedId,
          status,
          data: result.items,
          error: "",
          loading: false,
        });
        setPage((current) =>
          Math.min(
            current,
            Math.max(1, Math.ceil(result.items.length / ITEM_PAGE_SIZE)),
          ),
        );
      })
      .catch((error) => {
        if (!controller.signal.aborted)
          setItemsRead((current) => ({
            ...current,
            error: error.message,
            loading: false,
          }));
      });
    return () => controller.abort();
  }, [selectedId, status, reload, inspectionReload, itemsReload, revision]);

  useEffect(() => {
    if (selectedId) headingRef.current?.focus();
  }, [selectedId]);

  const selectedRun = runRead.id === selectedId ? runRead.data : null;
  const runError = runRead.id === selectedId ? runRead.error : "";
  const runLoading = Boolean(
    selectedId && (runRead.id !== selectedId || runRead.loading),
  );
  const sameItemScope =
    itemsRead.runId === selectedId && itemsRead.status === status;
  const items = sameItemScope ? itemsRead.data : null;
  const itemsError = sameItemScope ? itemsRead.error : "";
  const itemsLoading = Boolean(
    selectedId && (!sameItemScope || itemsRead.loading),
  );
  const lastPage = Math.max(
    1,
    Math.ceil((items?.length || 0) / ITEM_PAGE_SIZE),
  );
  const shownPage = Math.min(page, lastPage);
  const selectedIsLive = ["waiting", "pending", "running", "stopping"].includes(
    selectedRun?.status,
  );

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
      if (!document.hidden) setReload((value) => value + 1);
    }, 5000);
    return () => window.clearTimeout(timer);
  }, [selectedIsLive, visible, historyLoading, runLoading, itemsLoading]);

  const retryable =
    selectedRun &&
    ["failed", "completed_with_failures"].includes(selectedRun.status) &&
    Number(selectedRun.failed_items) > 0;
  const stoppable =
    selectedRun &&
    ["waiting", "pending", "running"].includes(selectedRun.status);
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
      {historyLoading && (
        <p role="status">
          {history
            ? "Refreshing history. Previous history remains visible."
            : "Loading run history…"}
        </p>
      )}
      {historyError && (
        <p role="alert">
          {history
            ? "Refresh failed; previous history remains visible. "
            : "Run history is unavailable. "}
          {historyError}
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
            <h3 ref={headingRef} tabIndex={-1}>
              Run details: {selectedId}
            </h3>
            <a href="#ai">Close run details</a>
          </div>
          {runLoading && (
            <p role="status">
              {selectedRun
                ? "Refreshing run details. Previous details remain visible."
                : "Loading run details…"}
            </p>
          )}
          {runError && (
            <p role="alert">
              {selectedRun
                ? "Refresh failed; previous run details remain visible. "
                : "Run details are unavailable. "}
              {runError}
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
              {selectedRun.status === "waiting" && (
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
                {selectedRun.status === "stopping" && (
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
          {itemsLoading && (
            <p role="status" aria-label="Run item read status">
              {items
                ? "Refreshing run items. Previous items remain visible."
                : "Loading run items…"}
            </p>
          )}
          {itemsError && (
            <p role="alert">
              {items
                ? `Refresh failed; previous ${status === "all" ? "" : `${status} `}items remain visible. `
                : "Run items are unavailable. "}
              {itemsError}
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
                {items.length} {status === "all" ? "" : status} items. Excluded
                jobs were not attempted and cannot be retried as failures.
              </p>
              {items.length === 0 ? (
                <p>No items match this outcome.</p>
              ) : (
                <ol className="ai-history-items">
                  {items
                    .slice(
                      (shownPage - 1) * ITEM_PAGE_SIZE,
                      shownPage * ITEM_PAGE_SIZE,
                    )
                    .map((item) => (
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
              {items.length > ITEM_PAGE_SIZE && (
                <div className="ai-run-actions">
                  <button
                    type="button"
                    disabled={shownPage === 1}
                    onClick={() => setPage(shownPage - 1)}
                  >
                    Previous items
                  </button>
                  <span>
                    Page {shownPage} of {lastPage}
                  </span>
                  <button
                    type="button"
                    disabled={shownPage === lastPage}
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
