import React, { useEffect, useMemo, useState } from "react";
import {
  confirmOfferTodayKeywordPacksCsv,
  downloadOfferTodayKeywordPacksCsv,
  fetchOfferTodayKeywordPacks,
  previewOfferTodayKeywordPacksCsv,
} from "../../api/offertodayKeywordPacks";
import "./OfferTodayKeywordPacksPage.css";

const ACTION_LABELS = {
  add: "Add",
  update: "Update",
  disable: "Disable",
  unchanged: "Unchanged",
};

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
  link.click();
  URL.revokeObjectURL(url);
}

export default function OfferTodayKeywordPacksPage() {
  const [catalog, setCatalog] = useState(null);
  const [filter, setFilter] = useState("");
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState("");

  const loadCatalog = async () => {
    setLoading(true);
    setError("");
    try {
      setCatalog(await fetchOfferTodayKeywordPacks());
    } catch (requestError) {
      setError(requestError?.message || "Could not load keyword packs.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadCatalog();
  }, []);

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
    setPreview(null);
    setNotice("");
    setError("");
    if (!file) return;
    setBusy(true);
    try {
      setPreview(await previewOfferTodayKeywordPacksCsv(await file.text()));
    } catch (requestError) {
      setError(requestError?.message || "Could not preview the CSV.");
    } finally {
      setBusy(false);
      event.target.value = "";
    }
  };

  const confirm = async () => {
    setBusy(true);
    setError("");
    try {
      await confirmOfferTodayKeywordPacksCsv(preview);
      setNotice("Keyword changes applied successfully.");
      setPreview(null);
      await loadCatalog();
    } catch (requestError) {
      if (requestError?.code === "KEYWORD_CSV_REVIEW_STALE") {
        setPreview((current) =>
          current ? { ...current, confirmation_token: null } : current,
        );
        setError(
          "This CSV review is no longer current. Upload the CSV again to review it before applying.",
        );
      } else {
        setError(
          requestError?.message ||
            "Could not apply the CSV. Preview it again before retrying.",
        );
      }
    } finally {
      setBusy(false);
    }
  };

  const downloadCsv = async () => {
    setError("");
    try {
      saveBlob(await downloadOfferTodayKeywordPacksCsv());
    } catch (requestError) {
      setError(
        requestError?.message || "Could not download the CSV. Please retry.",
      );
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
        <button type="button" onClick={downloadCsv}>
          Download CSV
        </button>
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
      {error ? (
        <p className="keyword-pack-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice && <p role="status">{notice}</p>}
      {loading && <p role="status">Loading keyword packs…</p>}
      {!loading && error && !catalog && (
        <button type="button" onClick={loadCatalog}>
          Retry loading
        </button>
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
              Row {item.row || "?"}: {item.message || item.code}
            </p>
          ))}
          {(preview.warnings || []).map((item, index) => (
            <p key={`${item.code}-${index}`}>
              {item.code === "CLASSIFICATION_LABEL_STALE"
                ? `Row ${item.row}: CSV label “${item.supplied_label}” differs from the current label “${item.current_label}”. The current label will be used.`
                : item.message || item.code}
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
      <section className="keyword-pack-catalog glass-panel">
        <p>
          Last updated:{" "}
          {catalog?.catalog_updated_at
            ? new Date(catalog.catalog_updated_at).toLocaleString()
            : "Not available"}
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
                    {item.last_run_at
                      ? new Date(item.last_run_at).toLocaleString()
                      : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!loading && !error && !rows.length ? (
          <p>No matching keywords. Try a different filter.</p>
        ) : null}
      </section>
    </section>
  );
}
