import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  confirmOfferTodayKeywordPacksCsv,
  downloadOfferTodayKeywordPacksCsv,
  fetchOfferTodayKeywordPacks,
  previewOfferTodayKeywordPacksCsv,
} from "../../api/offertodayKeywordPacks";
import "./OfferTodayKeywordPacksPage.css";
import { watchRequestRoute } from "../../utils/requestRouteOwnership";
import RequestDiagnostic from "../RequestDiagnostic";
import { normalizeRequestError } from "../requestDiagnosticUtils";
import { getOfferTodayTimestampPresentation } from "./offertodayTimestamp";
import {
  decodeOfferTodayKeywordCatalog,
  decodeOfferTodayKeywordPreview,
} from "./offertodayKeywordResponses";

const ACTION_LABELS = {
  add: "Add",
  update: "Update",
  disable: "Disable",
  unchanged: "Unchanged",
};

function csvDiagnosticLocation(row) {
  if (row === 0) return "CSV file";
  return row == null ? "CSV review" : `Row ${row}`;
}

function CsvPreviewRows({ rows, labels }) {
  return (
    <ol className="keyword-pack-proposals">
      {rows.map((item) => (
        <li
          key={`${item.row}-${item.classification_id}-${item.normalized_keyword}`}
        >
          <h3>
            Row {item.row} · {ACTION_LABELS[item.action] || item.action}
          </h3>
          <dl>
            <dt>Classification</dt>
            <dd>
              {labels[item.classification_id] || item.classification_id}
              <small>
                {labels[item.classification_id] ? item.classification_id : null}
              </small>
            </dd>
            <dt>Keyword</dt>
            <dd>{item.keyword}</dd>
            <dt>Enabled</dt>
            <dd>{item.enabled ? "Yes" : "No"}</dd>
            <dt>Notes</dt>
            <dd>{item.notes || "No notes"}</dd>
          </dl>
        </li>
      ))}
    </ol>
  );
}

function saveBlob(blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "offertoday-keyword-packs.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function ownsRequest(owner, controller) {
  return owner.current === controller && !controller.signal.aborted;
}

export default function OfferTodayKeywordPacksPage() {
  const [catalogRead, setCatalogRead] = useState({
    data: null,
    pending: true,
    error: null,
    stale: false,
  });
  const catalog = catalogRead.data;
  const [filter, setFilter] = useState("");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [commandError, setCommandError] = useState(null);
  const [unknownConfirmation, setUnknownConfirmation] = useState(false);
  const [download, setDownload] = useState({
    pending: false,
    error: null,
    notice: "",
  });
  const [notice, setNotice] = useState("");
  const catalogRequest = useRef(null);
  const commandRequest = useRef(null);
  const downloadRequest = useRef(null);

  const loadCatalog = useCallback(async () => {
    catalogRequest.current?.abort();
    const controller = new AbortController();
    catalogRequest.current = controller;
    setCatalogRead((current) => ({ ...current, pending: true, error: null }));
    try {
      const data = await fetchOfferTodayKeywordPacks({
        signal: controller.signal,
      });
      if (!ownsRequest(catalogRequest, controller)) return;
      setCatalogRead({
        data: decodeOfferTodayKeywordCatalog(data),
        pending: false,
        error: null,
        stale: false,
      });
    } catch (requestError) {
      if (!ownsRequest(catalogRequest, controller)) return;
      setCatalogRead((current) => ({
        ...current,
        pending: false,
        stale: Boolean(current.data),
        error: normalizeRequestError(requestError, "Could not load keyword packs."),
      }));
    } finally {
      if (ownsRequest(catalogRequest, controller)) {
        catalogRequest.current = null;
        setCatalogRead((current) => ({ ...current, pending: false }));
      }
    }
  }, []);

  useEffect(() => {
    loadCatalog();
    return () => {
      for (const owner of [catalogRequest, commandRequest, downloadRequest]) {
        const controller = owner.current;
        owner.current = null;
        controller?.abort();
      }
    };
  }, [loadCatalog]);

  const rows = useMemo(() => {
    const needle = filter.trim().toLocaleLowerCase();
    return (catalog?.items || []).filter(
      (item) =>
        !needle ||
        [
          item.classification_label,
          item.classification_id,
          item.keyword,
          item.notes,
        ].some((value) =>
          String(value || "")
            .toLocaleLowerCase()
            .includes(needle),
        ),
    );
  }, [catalog, filter]);

  const classificationLabels = Object.fromEntries(
    (catalog?.items || []).map((item) => [
      item.classification_id,
      item.classification_label,
    ]),
  );
  const changes = (preview?.diff || []).filter(
    (item) => item.action !== "unchanged",
  );
  const unchanged = (preview?.diff || []).filter(
    (item) => item.action === "unchanged",
  );

  const handleFile = async (event) => {
    const file = event.target.files?.[0];
    if (!file || commandRequest.current) return;
    const controller = new AbortController();
    commandRequest.current = controller;
    setPreview(null);
    setNotice("");
    setCommandError(null);
    setUnknownConfirmation(false);
    setBusy(true);
    try {
      const csvText = await file.text();
      if (!ownsRequest(commandRequest, controller)) return;
      const result = await previewOfferTodayKeywordPacksCsv(csvText, {
        signal: controller.signal,
      });
      if (ownsRequest(commandRequest, controller)) {
        setPreview(decodeOfferTodayKeywordPreview(result));
      }
    } catch (requestError) {
      if (ownsRequest(commandRequest, controller))
        setCommandError(normalizeRequestError(requestError, "Could not preview the CSV."));
    } finally {
      if (ownsRequest(commandRequest, controller)) {
        commandRequest.current = null;
        setBusy(false);
        event.target.value = "";
      }
    }
  };

  const cancelDownload = (message = "CSV download cancelled.") => {
    const controller = downloadRequest.current;
    if (!controller) return;
    downloadRequest.current = null;
    controller.abort();
    setDownload({ pending: false, error: null, notice: message });
  };

  const markCatalogStale = () => {
    const controller = catalogRequest.current;
    catalogRequest.current = null;
    controller?.abort();
    setCatalogRead((current) => ({
      ...current,
      pending: false,
      stale: Boolean(current.data),
    }));
  };

  const confirm = async () => {
    if (
      commandRequest.current ||
      !preview?.valid ||
      !preview.confirmation_token ||
      !changes.length
    )
      return;
    const controller = new AbortController();
    commandRequest.current = controller;
    setBusy(true);
    setCommandError(null);
    setUnknownConfirmation(false);
    try {
      await confirmOfferTodayKeywordPacksCsv(preview, {
        signal: controller.signal,
      });
      if (!ownsRequest(commandRequest, controller)) return;
      cancelDownload(
        "CSV download cancelled because the catalog may have changed.",
      );
      setNotice("Keyword changes applied successfully.");
      setPreview(null);
      setCatalogRead((current) => ({
        ...current,
        stale: Boolean(current.data),
      }));
      // The accepted command is settled; this GET owns its own result/recovery.
      loadCatalog();
    } catch (requestError) {
      if (!ownsRequest(commandRequest, controller)) return;
      const diagnostic = normalizeRequestError(
        requestError,
        "Could not apply the CSV. Preview it again before retrying.",
      );
      if (requestError?.code === "KEYWORD_CSV_REVIEW_STALE") {
        markCatalogStale();
        setPreview((current) =>
          current ? { ...current, confirmation_token: null } : current,
        );
        setCommandError({
          ...diagnostic,
          message: "This CSV review is no longer current. Upload the CSV again to review it before applying.",
        });
      } else if (
        requestError?.code === "REQUEST_TIMEOUT" ||
        requestError?.code === "KEYWORD_CONFIRMATION_UNVERIFIED" ||
        !requestError?.status ||
        requestError.status >= 500
      ) {
        cancelDownload(
          "CSV download cancelled because the catalog may have changed.",
        );
        setPreview((current) =>
          current ? { ...current, confirmation_token: null } : current,
        );
        markCatalogStale();
        setUnknownConfirmation(true);
        setCommandError({
          ...diagnostic,
          message: "The confirmation outcome could not be verified. Changes may have been applied. Check the current catalog before uploading the CSV again.",
        });
      } else {
        setCommandError(diagnostic);
      }
    } finally {
      if (ownsRequest(commandRequest, controller)) {
        commandRequest.current = null;
        setBusy(false);
      }
    }
  };

  const downloadCsv = async () => {
    if (downloadRequest.current) return;
    const controller = new AbortController();
    downloadRequest.current = controller;
    const route = watchRequestRoute(downloadRequest, controller, () => {
      setDownload({ pending: false, error: null, notice: "" });
    });
    setDownload({ pending: true, error: null, notice: "" });
    try {
      const blob = await downloadOfferTodayKeywordPacksCsv({
        signal: controller.signal,
      });
      if (!route.isCurrent()) return;
      saveBlob(blob);
      setDownload({
        pending: false,
        error: null,
        notice: "CSV prepared; browser download requested.",
      });
    } catch (requestError) {
      if (!route.isCurrent()) return;
      const diagnostic = normalizeRequestError(
        requestError,
        "Could not download the CSV. Please retry.",
      );
      setDownload({
        pending: false,
        notice: "",
        error:
          requestError?.code === "REQUEST_TIMEOUT"
            ? { ...diagnostic, message: "CSV download timed out after 60 seconds. Retry the download." }
            : diagnostic,
      });
    } finally {
      route.dispose();
      if (ownsRequest(downloadRequest, controller)) {
        downloadRequest.current = null;
        setDownload((current) => ({ ...current, pending: false }));
      }
    }
  };

  return (
    <section className="keyword-pack-page">
      <header>
        <h1>OfferToday Keyword Packs</h1>
        <p>
          Browse supplemental keywords by source classification. To make
          changes, download the CSV, edit it, then upload and review before
          applying.
        </p>
      </header>
      <div className="keyword-pack-toolbar glass-panel">
        <button
          type="button"
          onClick={downloadCsv}
          disabled={download.pending}
          aria-busy={download.pending}
        >
          {download.pending ? "Preparing CSV…" : "Download CSV"}
        </button>
        {download.pending && (
          <button type="button" onClick={() => cancelDownload()}>
            Cancel download
          </button>
        )}
        <label className="primary-button">
          {busy ? "Working…" : "Upload CSV to preview"}
          <input
            type="file"
            accept=".csv,text/csv"
            disabled={busy}
            onChange={handleFile}
          />
        </label>
        <label className="keyword-pack-filter" htmlFor="keyword-pack-filter">
          Filter keywords
          <input
            id="keyword-pack-filter"
            type="text"
            placeholder="Classifications, keywords, or notes"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
          />
        </label>
      </div>
      {commandError ? (
        <div className="keyword-pack-error" role="alert" aria-label="CSV review and confirmation">
          <p>{commandError.message}</p>
          <RequestDiagnostic key={commandError.requestId} requestId={commandError.requestId} />
        </div>
      ) : null}
      {unknownConfirmation && (
        <button
          type="button"
          onClick={loadCatalog}
          disabled={catalogRead.pending}
        >
          Check current catalog
        </button>
      )}
      {notice && <p role="status">{notice}</p>}
      {(download.error || download.notice) && (
        <section aria-label="CSV download">
          {download.error ? (
            <div className="keyword-pack-error" role="alert" aria-label="Keyword CSV download">
              <p>{download.error.message}</p>
              <RequestDiagnostic key={download.error.requestId} requestId={download.error.requestId} />
            </div>
          ) : <p role="status">{download.notice}</p>}
          {download.error && (
            <button type="button" onClick={downloadCsv}>
              Retry CSV download
            </button>
          )}
        </section>
      )}
      {preview ? (
        <section
          className="keyword-pack-preview glass-panel"
          aria-label="CSV preview"
        >
          <h2>CSV preview</h2>
          <p>
            {preview.valid
              ? changes.length
                ? `${changes.length} ${changes.length === 1 ? "change" : "changes"} will be applied together after confirmation.`
                : "No catalog changes. The uploaded rows are unchanged."
              : "The CSV contains errors. No changes have been applied."}
          </p>
          <p>
            Omitted keywords stay unchanged. New job IDs, duplicate rate, and
            last run are runtime evidence; editing those CSV columns does not
            change them.
          </p>
          {(preview.errors || []).map((item, index) => (
            <p className="keyword-pack-error" key={`${item.code}-${index}`}>
              {csvDiagnosticLocation(item.row)}: {item.message || item.code}
            </p>
          ))}
          {(preview.warnings || []).map((item, index) => (
            <p key={`${item.code}-${index}`}>
              {item.code === "CLASSIFICATION_LABEL_STALE"
                ? `${csvDiagnosticLocation(item.row)}: CSV label “${item.supplied_label}” differs from the current label “${item.current_label}”. The current label will be used.`
                : `${csvDiagnosticLocation(item.row)}: ${item.message || item.code}`}
            </p>
          ))}
          {preview.workload_impact && (
            <p>
              Enabled keywords:{" "}
              {preview.workload_impact.current_enabled_keyword_count} →{" "}
              {preview.workload_impact.resulting_enabled_keyword_count} (change:{" "}
              {preview.workload_impact.enabled_keyword_delta})
            </p>
          )}
          <dl
            className="keyword-pack-counts"
            aria-label="Resulting enabled keywords by classification"
          >
            {Object.entries(preview.resulting_enabled_counts || {}).map(
              ([identity, count]) => (
                <div key={identity}>
                  <dt>{classificationLabels[identity] || identity}</dt>
                  <dd>{count} enabled keywords</dd>
                </div>
              ),
            )}
          </dl>
          {changes.length > 0 && (
            <CsvPreviewRows rows={changes} labels={classificationLabels} />
          )}
          {unchanged.length > 0 && (
            <details>
              <summary>
                {unchanged.length} unchanged{" "}
                {unchanged.length === 1 ? "row" : "rows"}
              </summary>
              <CsvPreviewRows rows={unchanged} labels={classificationLabels} />
            </details>
          )}
          <button
            type="button"
            className="primary-button"
            disabled={
              !preview.valid ||
              !preview.confirmation_token ||
              !changes.length ||
              busy
            }
            onClick={confirm}
          >
            Confirm and apply
          </button>
        </section>
      ) : null}
      <section
        className="keyword-pack-catalog glass-panel"
        aria-label="Catalog read state"
        aria-busy={catalogRead.pending}
      >
        <div className="keyword-pack-read-actions">
          <h2>Keyword catalog</h2>
          <button
            type="button"
            onClick={loadCatalog}
            disabled={catalogRead.pending}
          >
            {catalogRead.error
              ? catalog
                ? "Retry catalog read"
                : "Retry loading"
              : "Refresh catalog"}
          </button>
        </div>
        {catalogRead.pending && (
          <p role="status">
            {catalog
              ? "Refreshing keyword catalog… Showing the last successfully loaded catalog."
              : "Loading keyword packs…"}
          </p>
        )}
        {catalogRead.error && (
          <div className="keyword-pack-error" role="alert" aria-label="Keyword catalog read">
            <p>{catalogRead.error.message}</p>
            <RequestDiagnostic key={catalogRead.error.requestId} requestId={catalogRead.error.requestId} />
          </div>
        )}
        {catalog &&
          !catalogRead.pending &&
          (catalogRead.error || catalogRead.stale) && (
            <p role="status">
              Showing the last successfully loaded catalog; it may be out of
              date.
            </p>
          )}
        <p>
          Last updated:{" "}
          {(() => {
            const updatedAt = getOfferTodayTimestampPresentation(
              catalog?.catalog_updated_at,
              "Not available",
            );
            return updatedAt.dateTime ? (
              <time dateTime={updatedAt.dateTime} title={updatedAt.label}>
                {updatedAt.label}
              </time>
            ) : updatedAt.label;
          })()}
        </p>
        <p id="keyword-pack-scroll-help">
          Scroll horizontally to inspect all catalog columns.
        </p>
        <div
          className="keyword-pack-table-wrap"
          role="region"
          aria-label="Keyword catalog"
          aria-describedby="keyword-pack-scroll-help"
          tabIndex={0}
        >
          <table>
            <thead>
              <tr>
                <th>Classification</th>
                <th>Keyword</th>
                <th>Enabled</th>
                <th>Notes</th>
                <th>New job IDs</th>
                <th>Duplicate rate</th>
                <th>Last run</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((item) => (
                <tr key={item.id}>
                  <td>
                    {item.classification_label}
                    <small>{item.classification_id}</small>
                  </td>
                  <td>{item.keyword}</td>
                  <td>{item.enabled ? "Yes" : "No"}</td>
                  <td>{item.notes || "—"}</td>
                  <td>{item.last_new_job_ids ?? "—"}</td>
                  <td>
                    {item.last_duplicate_rate == null
                      ? "—"
                      : `${(item.last_duplicate_rate * 100).toFixed(1)}%`}
                  </td>
                  <td>
                    {(() => {
                      const lastRun = getOfferTodayTimestampPresentation(
                        item.last_run_at,
                        "—",
                      );
                      return lastRun.dateTime ? (
                        <time dateTime={lastRun.dateTime} title={lastRun.label}>
                          {lastRun.label}
                        </time>
                      ) : lastRun.label;
                    })()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {catalog && !rows.length ? (
          <p>
            {catalogRead.pending || catalogRead.stale
              ? "No matching keywords in the last successfully loaded catalog."
              : "No matching keywords. Try a different filter."}
          </p>
        ) : null}
      </section>
    </section>
  );
}
