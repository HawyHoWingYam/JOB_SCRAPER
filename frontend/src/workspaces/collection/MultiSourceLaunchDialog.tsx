import * as React from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Layers,
  Loader2,
  Play,
  RefreshCw,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  NativeSelect,
} from '@/components/ui';
import {
  getSourceEntry,
  groupSources,
  useSourceCatalog,
} from '@/lib/sourceCatalog';
import {
  extractErrorInfo,
  formatSourceLabel,
  formatStatusLabel,
  type MultiSourceBacklogSummaryRowV1,
  type MultiSourceLaunchDispatchItemV1,
  type MultiSourceLaunchDispatchResponseV1,
  type MultiSourceLaunchDispatchResultRowV1,
  type MultiSourceLaunchPreviewRequestV1,
  type MultiSourceLaunchPreviewResponseV1,
  type MultiSourceLaunchPreviewRowV1,
  type MultiSourceLaunchSourceSpecV1,
  type StatusBadgeVariant,
} from './types';
import {
  useMultiSourceBacklogSummaryQuery,
  useMultiSourceLaunchDispatchMutation,
  useMultiSourceLaunchPreviewMutation,
} from './useCollectionQueries';

export interface MultiSourceLaunchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onInspectRun?: (crawlJobId: string) => void;
}

type LaunchPhase = MultiSourceLaunchPreviewRequestV1['phase'];

interface SourceLaunchDraft {
  selected: boolean;
  crawlMode: 'headless' | 'headed';
  detailRunCap: string;
  maxPages: string;
}

function isEligibleBackloggedSource(
  row: MultiSourceBacklogSummaryRowV1,
  phase: LaunchPhase,
): boolean {
  if (phase === 'listing') {
    return false;
  }
  return row.pending_detail_count > 0 && !row.has_active_detail_conflict;
}

function buildDefaultDraft(
  row: MultiSourceBacklogSummaryRowV1,
): SourceLaunchDraft {
  return {
    selected: false,
    crawlMode: row.default_crawl_mode,
    detailRunCap: '',
    maxPages: String(row.default_max_pages),
  };
}

function formatPreviewStatusLabel(
  status: MultiSourceLaunchPreviewRowV1['status'],
): string {
  switch (status) {
    case 'ready':
      return 'Ready';
    case 'skipped_conflict':
      return 'Skipped: Active Run';
    case 'skipped_empty':
      return 'Skipped: Empty Backlog';
    case 'skipped_error':
      return 'Skipped: Error';
  }
}

function getPreviewStatusBadgeVariant(
  status: MultiSourceLaunchPreviewRowV1['status'],
): StatusBadgeVariant {
  switch (status) {
    case 'ready':
      return 'success';
    case 'skipped_conflict':
      return 'warning';
    case 'skipped_empty':
      return 'secondary';
    case 'skipped_error':
      return 'danger';
  }
}

function formatDispatchStatusLabel(
  status: MultiSourceLaunchDispatchResultRowV1['status'],
): string {
  switch (status) {
    case 'dispatched':
      return 'Dispatched';
    case 'skipped_conflict':
      return 'Skipped: Active Run';
    case 'failed':
      return 'Failed';
  }
}

function getDispatchStatusBadgeVariant(
  status: MultiSourceLaunchDispatchResultRowV1['status'],
): StatusBadgeVariant {
  switch (status) {
    case 'dispatched':
      return 'success';
    case 'skipped_conflict':
      return 'warning';
    case 'failed':
      return 'danger';
  }
}

function formatSourceSlotLabel(
  row: MultiSourceBacklogSummaryRowV1,
  phase: LaunchPhase,
): string {
  if (!row.is_browser_backed) {
    return 'HTTP-only (0 slots)';
  }
  if (phase === 'detail') {
    return `${row.detail_concurrency} ${row.detail_concurrency === 1 ? 'slot' : 'slots'}`;
  }
  if (phase === 'listing') {
    return `${row.listing_concurrency} ${row.listing_concurrency === 1 ? 'slot' : 'slots'}`;
  }
  const combined = row.listing_concurrency + row.detail_concurrency;
  return `${combined} slots (L:${row.listing_concurrency} + D:${row.detail_concurrency})`;
}

export function MultiSourceLaunchDialog({
  open,
  onOpenChange,
  onInspectRun,
}: MultiSourceLaunchDialogProps) {
  const sourceCatalog = useSourceCatalog();
  const backlogSummaryQuery = useMultiSourceBacklogSummaryQuery(open);
  const previewMutation = useMultiSourceLaunchPreviewMutation();
  const dispatchMutation = useMultiSourceLaunchDispatchMutation();

  const [phase, setPhase] = React.useState<LaunchPhase>('detail');
  const [drafts, setDrafts] = React.useState<
    Record<string, SourceLaunchDraft>
  >({});
  const [previewResult, setPreviewResult] =
    React.useState<MultiSourceLaunchPreviewResponseV1 | null>(null);
  const [dispatchResult, setDispatchResult] =
    React.useState<MultiSourceLaunchDispatchResponseV1 | null>(null);
  const [validationError, setValidationError] = React.useState<string | null>(
    null,
  );
  const [requestError, setRequestError] = React.useState<string | null>(null);

  const backlogSummary = backlogSummaryQuery.data ?? null;
  const summarySources = React.useMemo(
    () => backlogSummary?.sources ?? [],
    [backlogSummary?.sources],
  );

  const { reset: resetPreviewMutation } = previewMutation;
  const { reset: resetDispatchMutation } = dispatchMutation;

  // Reset transient workflow state whenever dialog closes
  React.useEffect(() => {
    if (!open) {
      setPhase('detail');
      setDrafts({});
      setPreviewResult(null);
      setDispatchResult(null);
      setValidationError(null);
      setRequestError(null);
      resetPreviewMutation();
      resetDispatchMutation();
    }
  }, [open, resetPreviewMutation, resetDispatchMutation]);

  // Seed drafts for newly loaded sources without overwriting operator edits
  React.useEffect(() => {
    if (!open || summarySources.length === 0) return;
    setDrafts((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const row of summarySources) {
        if (!next[row.source_site]) {
          next[row.source_site] = buildDefaultDraft(row);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [open, summarySources]);

  const showDetailControls = phase === 'detail' || phase === 'listing_and_detail';
  const showListingControls =
    phase === 'listing' || phase === 'listing_and_detail';

  const getDraft = (row: MultiSourceBacklogSummaryRowV1): SourceLaunchDraft =>
    drafts[row.source_site] ?? buildDefaultDraft(row);

  const updateSourceDraft = (
    row: MultiSourceBacklogSummaryRowV1,
    patch: Partial<SourceLaunchDraft>,
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [row.source_site]: {
        ...(prev[row.source_site] ?? buildDefaultDraft(row)),
        ...patch,
      },
    }));
    setPreviewResult(null);
    setDispatchResult(null);
    setValidationError(null);
    setRequestError(null);
  };

  const handlePhaseChange = (nextPhase: LaunchPhase) => {
    setPhase(nextPhase);
    setPreviewResult(null);
    setDispatchResult(null);
    setValidationError(null);
    setRequestError(null);
  };

  const handleSelectAllBacklogged = () => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const row of summarySources) {
        const existing = prev[row.source_site] ?? buildDefaultDraft(row);
        next[row.source_site] = {
          ...existing,
          selected: isEligibleBackloggedSource(row, phase),
        };
      }
      return next;
    });
    setPreviewResult(null);
    setDispatchResult(null);
    setValidationError(null);
    setRequestError(null);
  };

  const handleSelectAllHttpOnly = () => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const row of summarySources) {
        const existing = prev[row.source_site] ?? buildDefaultDraft(row);
        next[row.source_site] = {
          ...existing,
          selected: !row.is_browser_backed,
        };
      }
      return next;
    });
    setPreviewResult(null);
    setDispatchResult(null);
    setValidationError(null);
    setRequestError(null);
  };

  const handleClearSelection = () => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const row of summarySources) {
        const existing = prev[row.source_site] ?? buildDefaultDraft(row);
        next[row.source_site] = {
          ...existing,
          selected: false,
        };
      }
      return next;
    });
    setPreviewResult(null);
    setDispatchResult(null);
    setValidationError(null);
    setRequestError(null);
  };

  const handleToggleGroupSelection = (
    rows: readonly MultiSourceBacklogSummaryRowV1[],
    select: boolean,
  ) => {
    setDrafts((prev) => {
      const next = { ...prev };
      for (const row of rows) {
        const existing = prev[row.source_site] ?? buildDefaultDraft(row);
        next[row.source_site] = {
          ...existing,
          selected: select,
        };
      }
      return next;
    });
    setPreviewResult(null);
    setDispatchResult(null);
    setValidationError(null);
    setRequestError(null);
  };

  const groupedSummarySources = React.useMemo(
    () => groupSources(summarySources, sourceCatalog),
    [summarySources, sourceCatalog],
  );

  const selectedRows = summarySources.filter((row) => getDraft(row).selected);
  const eligibleBacklogCount = summarySources.filter((row) =>
    isEligibleBackloggedSource(row, phase),
  ).length;
  const httpOnlyCount = summarySources.filter(
    (row) => !row.is_browser_backed,
  ).length;
  const tableColumnCount =
    4 + (showDetailControls ? 1 : 0) + (showListingControls ? 1 : 0);

  const readyDispatchItems: MultiSourceLaunchDispatchItemV1[] = React.useMemo(
    () =>
      (previewResult?.rows ?? [])
        .filter(
          (
            row,
          ): row is MultiSourceLaunchPreviewRowV1 & {
            plan_id: string;
            confirmation_token: string;
            plan_fingerprint: string;
          } =>
            row.status === 'ready' &&
            Boolean(row.plan_id) &&
            Boolean(row.confirmation_token) &&
            Boolean(row.plan_fingerprint),
        )
        .map((row) => ({
          source_site: row.source_site,
          plan_id: row.plan_id,
          confirmation_token: row.confirmation_token,
          expected_plan_fingerprint: row.plan_fingerprint,
        })),
    [previewResult],
  );

  const handlePreview = async () => {
    setValidationError(null);
    setRequestError(null);
    setDispatchResult(null);

    if (selectedRows.length === 0) {
      setValidationError('Select at least one Source to preview launch plans.');
      return;
    }

    const specs: MultiSourceLaunchSourceSpecV1[] = [];
    for (const row of selectedRows) {
      const draft = getDraft(row);
      const spec: MultiSourceLaunchSourceSpecV1 = {
        source_site: row.source_site,
        crawl_mode: draft.crawlMode,
      };

      if (showDetailControls) {
        const capStr = draft.detailRunCap.trim();
        if (capStr !== '') {
          const parsedCap = Number(capStr);
          if (
            !Number.isSafeInteger(parsedCap) ||
            parsedCap < 1 ||
            parsedCap > 100000
          ) {
            setValidationError(
              `${row.label} Detail Cap must be a whole number between 1 and 100,000 (or leave blank for All).`,
            );
            return;
          }
          spec.detail_run_cap = parsedCap;
        } else {
          spec.detail_run_cap = null;
        }
      }

      if (showListingControls) {
        const pagesStr = draft.maxPages.trim();
        const parsedPages = Number(pagesStr);
        if (
          !pagesStr ||
          !Number.isSafeInteger(parsedPages) ||
          parsedPages < 1 ||
          parsedPages > 100
        ) {
          setValidationError(
            `${row.label} Max Pages must be a whole number between 1 and 100.`,
          );
          return;
        }
        spec.max_pages = parsedPages;
      }

      specs.push(spec);
    }

    try {
      const preview = await previewMutation.mutateAsync({
        phase,
        sources: specs,
      });
      setPreviewResult(preview);
    } catch (error) {
      setRequestError(extractErrorInfo(error).message);
    }
  };

  const handleDispatch = async () => {
    if (!previewResult || readyDispatchItems.length === 0) return;
    setRequestError(null);
    try {
      const result = await dispatchMutation.mutateAsync({
        items: readyDispatchItems,
      });
      setDispatchResult(result);
    } catch (error) {
      setRequestError(extractErrorInfo(error).message);
    }
  };

  const summaryError = backlogSummaryQuery.error
    ? extractErrorInfo(backlogSummaryQuery.error).message
    : null;

  const previewExceedsBudget = Boolean(
    previewResult &&
      (previewResult.total_browser_slots_requested >
        previewResult.global_browser_worker_budget ||
        previewResult.total_browser_slots_requested +
          previewResult.active_browser_workers >
          previewResult.global_browser_worker_budget),
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-brand" aria-hidden="true" />
            <span>Multi-Source Launch</span>
          </DialogTitle>
          <DialogDescription>
            Prepare, review, and dispatch independent single-Source Dispatch
            Plans concurrently. Each Source keeps its own Crawl Scope and
            independent pause, recovery, and cancellation lifecycle.
          </DialogDescription>
        </DialogHeader>

        {/* Live Global Browser Worker Budget Bar */}
        {backlogSummary && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface-0/70 px-3 py-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium text-ink-primary">
                Global Browser Worker Budget
              </span>
              <Badge variant="default">
                Active: {backlogSummary.active_browser_workers} /{' '}
                {backlogSummary.global_browser_worker_budget}
              </Badge>
              <Badge
                variant={
                  backlogSummary.queued_browser_workers > 0
                    ? 'warning'
                    : 'secondary'
                }
              >
                Queued: {backlogSummary.queued_browser_workers}
              </Badge>
            </div>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Refresh backlog summary"
              onClick={() => void backlogSummaryQuery.refetch()}
              disabled={backlogSummaryQuery.isFetching}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${backlogSummaryQuery.isFetching ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </Button>
          </div>
        )}

        {(summaryError || validationError || requestError) && (
          <div
            role="alert"
            className="flex items-center gap-2 rounded-md border border-status-danger/40 bg-status-danger/10 px-3 py-2 text-xs text-status-danger"
          >
            <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{summaryError ?? validationError ?? requestError}</span>
          </div>
        )}

        {dispatchResult ? (
          /* Dispatch Partial-Skip / Outcome Summary View */
          <div
            aria-label="Multi-Source Launch Dispatch Summary"
            className="flex flex-col gap-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border-subtle bg-surface-0/70 p-3">
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className="h-4 w-4 text-status-success"
                  aria-hidden="true"
                />
                <span className="text-sm font-semibold text-ink-primary">
                  Multi-Source Launch Dispatch Summary
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge variant="success">
                  Dispatched: {dispatchResult.dispatched_count}
                </Badge>
                <Badge
                  variant={
                    dispatchResult.skipped_count > 0 ? 'warning' : 'secondary'
                  }
                >
                  Skipped: {dispatchResult.skipped_count}
                </Badge>
                <Badge
                  variant={
                    dispatchResult.failed_count > 0 ? 'danger' : 'secondary'
                  }
                >
                  Failed: {dispatchResult.failed_count}
                </Badge>
              </div>
            </div>

            {previewResult && previewResult.skipped_count > 0 && (
              <p className="text-xs text-ink-secondary">
                {previewResult.skipped_count} Source plan
                {previewResult.skipped_count === 1 ? '' : 's'} skipped during
                preview (active run or empty backlog) were excluded from
                dispatch.
              </p>
            )}

            <div className="overflow-x-auto rounded-md border border-border-subtle bg-surface-0/50">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border-subtle text-ink-muted">
                    <th className="px-3 py-2 font-medium">Source</th>
                    <th className="px-3 py-2 font-medium">Outcome</th>
                    <th className="px-3 py-2 font-medium">Details</th>
                    <th className="px-3 py-2 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-subtle">
                  {dispatchResult.results.map((row) => (
                    <tr key={`${row.source_site}:${row.plan_id}`}>
                      <td className="px-3 py-2.5 font-medium text-ink-primary">
                        {formatSourceLabel(row.source_site, sourceCatalog)}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge
                          variant={getDispatchStatusBadgeVariant(row.status)}
                        >
                          {formatDispatchStatusLabel(row.status)}
                        </Badge>
                      </td>
                      <td className="px-3 py-2.5 text-ink-secondary">
                        {row.reason ||
                          (row.status === 'dispatched'
                            ? 'Independent Crawl Run queued.'
                            : '—')}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        {row.crawl_job_id ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              onOpenChange(false);
                              onInspectRun?.(row.crawl_job_id as string);
                            }}
                          >
                            Inspect Run
                          </Button>
                        ) : (
                          <span className="text-ink-muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <DialogFooter>
              <Button
                variant="secondary"
                onClick={() => {
                  const resetDrafts: Record<string, SourceLaunchDraft> = {};
                  for (const row of summarySources) {
                    resetDrafts[row.source_site] = buildDefaultDraft(row);
                  }
                  setDrafts(resetDrafts);
                  setDispatchResult(null);
                  setPreviewResult(null);
                  setValidationError(null);
                  setRequestError(null);
                  previewMutation.reset();
                  dispatchMutation.reset();
                  void backlogSummaryQuery.refetch();
                }}
              >
                New Launch Batch
              </Button>
              <Button variant="primary" onClick={() => onOpenChange(false)}>
                Done
              </Button>
            </DialogFooter>
          </div>
        ) : (
          /* Configure & Preview View */
          <>
            {/* Phase Selector & Quick Select */}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <label className="grid w-full max-w-xs gap-1 text-xs font-medium text-ink-secondary">
                <span>Launch Phase</span>
                <NativeSelect
                  aria-label="Launch Phase"
                  value={phase}
                  onChange={(e) =>
                    handlePhaseChange(e.target.value as LaunchPhase)
                  }
                >
                  <option value="detail">Detail Backlog Only</option>
                  <option value="listing">Listing Only</option>
                  <option value="listing_and_detail">Listing + Detail</option>
                </NativeSelect>
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">
                  {selectedRows.length} selected
                </Badge>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={summarySources.length === 0 || eligibleBacklogCount === 0}
                  onClick={handleSelectAllBacklogged}
                  title={
                    phase === 'listing'
                      ? 'Backlogged source selection applies to Detail or Listing + Detail phases'
                      : `Select all Sources with pending detail backlog and no active detail run conflict (${eligibleBacklogCount} eligible)`
                  }
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Select All Backlogged Sources
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={httpOnlyCount === 0}
                  onClick={handleSelectAllHttpOnly}
                  title={`Select all HTTP-only Sources requiring 0 browser slots (${httpOnlyCount} available)`}
                >
                  <Zap className="h-3.5 w-3.5" aria-hidden="true" />
                  Select All HTTP-only
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={selectedRows.length === 0}
                  onClick={handleClearSelection}
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                  Clear
                </Button>
              </div>
            </div>

            {/* Per-Source Configuration Table (Grouped by Source Group) */}
            {backlogSummaryQuery.isLoading && !backlogSummary ? (
              <div className="flex items-center gap-2 rounded-md border border-border-subtle bg-surface-0/60 p-5 text-sm text-ink-secondary">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                <span>Loading Source backlogs…</span>
              </div>
            ) : (
              <div className="max-h-[46vh] overflow-auto rounded-md border border-border-subtle bg-surface-0/50">
                <table className="w-full border-collapse text-left text-xs">
                  <thead className="sticky top-0 z-10 bg-surface-1">
                    <tr className="border-b border-border-subtle text-ink-muted">
                      <th className="px-3 py-2 font-medium">Source</th>
                      <th className="px-3 py-2 font-medium">Backlog &amp; State</th>
                      <th className="px-3 py-2 font-medium">Crawl Mode</th>
                      {showDetailControls && (
                        <th className="px-3 py-2 font-medium">Detail Cap</th>
                      )}
                      {showListingControls && (
                        <th className="px-3 py-2 font-medium">Max Pages</th>
                      )}
                      <th className="px-3 py-2 font-medium">Browser Slots</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-subtle">
                    {groupedSummarySources.map((group) => {
                      const groupSelectedCount = group.items.filter(
                        (item) => getDraft(item).selected,
                      ).length;
                      const allGroupSelected =
                        group.items.length > 0 &&
                        groupSelectedCount === group.items.length;

                      return (
                        <React.Fragment key={group.key}>
                          <tr
                            data-source-group={group.key}
                            className="bg-surface-2/65"
                          >
                            <td
                              colSpan={tableColumnCount}
                              className="px-3 py-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="flex items-center gap-2">
                                  <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-primary">
                                    {group.label}
                                  </span>
                                  <Badge variant="secondary">
                                    {groupSelectedCount > 0
                                      ? `${groupSelectedCount} / ${group.items.length}`
                                      : `${group.items.length}`}
                                  </Badge>
                                </div>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  aria-label={
                                    allGroupSelected
                                      ? `Deselect ${group.label}`
                                      : `Select ${group.label}`
                                  }
                                  onClick={() =>
                                    handleToggleGroupSelection(
                                      group.items,
                                      !allGroupSelected,
                                    )
                                  }
                                  className="h-6 min-h-6 px-2 text-[11px]"
                                >
                                  {allGroupSelected
                                    ? 'Deselect Group'
                                    : 'Select Group'}
                                </Button>
                              </div>
                            </td>
                          </tr>
                          {group.items.map((row) => {
                            const draft = getDraft(row);
                            const catalogEntry = getSourceEntry(
                              row.source_site,
                              sourceCatalog,
                            );
                            const isAgency =
                              row.is_agency ?? catalogEntry?.isAgency ?? false;
                            const payloadHydratesDetail =
                              row.payload_hydrates_detail ??
                              catalogEntry?.payloadHydratesDetail ??
                              false;

                            return (
                              <tr
                                key={row.source_site}
                                className={
                                  draft.selected
                                    ? 'bg-brand/5'
                                    : 'hover:bg-surface-2/30'
                                }
                              >
                                <td className="px-3 py-2 align-middle">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <label className="flex cursor-pointer items-center gap-2 font-medium text-ink-primary">
                                      <input
                                        type="checkbox"
                                        aria-label={`Select ${row.label}`}
                                        checked={draft.selected}
                                        onChange={(e) =>
                                          updateSourceDraft(row, {
                                            selected: e.target.checked,
                                          })
                                        }
                                        className="h-4 w-4 accent-brand"
                                      />
                                      <span>{row.label}</span>
                                    </label>
                                    {isAgency && (
                                      <Badge variant="outline">Agency</Badge>
                                    )}
                                    {payloadHydratesDetail && (
                                      <Badge variant="secondary">
                                        Feed-Hydrated
                                      </Badge>
                                    )}
                                  </div>
                                </td>
                                <td className="px-3 py-2 align-middle">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge
                                      variant={
                                        row.pending_detail_count > 0
                                          ? 'default'
                                          : 'secondary'
                                      }
                                    >
                                      {row.pending_detail_count} pending
                                    </Badge>
                                    {row.has_active_detail_conflict && (
                                      <Badge variant="warning">
                                        Active Detail Conflict
                                      </Badge>
                                    )}
                                  </div>
                                </td>
                                <td className="px-3 py-2 align-middle">
                                  <NativeSelect
                                    aria-label={`${row.label} Crawl Mode`}
                                    value={draft.crawlMode}
                                    onChange={(e) =>
                                      updateSourceDraft(row, {
                                        crawlMode: e.target.value as
                                          | 'headless'
                                          | 'headed',
                                      })
                                    }
                                    className="h-8 min-w-28 text-xs"
                                  >
                                    {row.supported_crawl_modes.map((mode) => (
                                      <option key={mode} value={mode}>
                                        {formatStatusLabel(mode)}
                                      </option>
                                    ))}
                                  </NativeSelect>
                                </td>
                                {showDetailControls && (
                                  <td className="px-3 py-2 align-middle">
                                    <Input
                                      type="number"
                                      min={1}
                                      max={100000}
                                      step={1}
                                      placeholder="All"
                                      aria-label={`${row.label} Detail Cap`}
                                      value={draft.detailRunCap}
                                      onChange={(e) =>
                                        updateSourceDraft(row, {
                                          detailRunCap: e.target.value,
                                        })
                                      }
                                      className="h-8 w-24 text-xs"
                                    />
                                  </td>
                                )}
                                {showListingControls && (
                                  <td className="px-3 py-2 align-middle">
                                    <Input
                                      type="number"
                                      min={1}
                                      max={100}
                                      step={1}
                                      aria-label={`${row.label} Max Pages`}
                                      value={draft.maxPages}
                                      onChange={(e) =>
                                        updateSourceDraft(row, {
                                          maxPages: e.target.value,
                                        })
                                      }
                                      className="h-8 w-24 text-xs"
                                    />
                                  </td>
                                )}
                                <td className="px-3 py-2 align-middle">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <Badge
                                      variant={
                                        row.is_browser_backed
                                          ? 'outline'
                                          : 'secondary'
                                      }
                                    >
                                      {formatSourceSlotLabel(row, phase)}
                                    </Badge>
                                    {row.is_browser_backed &&
                                      row.lightweight_page_mode && (
                                        <Badge variant="outline">
                                          Lightweight
                                        </Badge>
                                      )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </React.Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Preview Results Section */}
            {previewResult && (
              <div
                aria-label="Multi-Source Launch Preview Results"
                className="flex flex-col gap-3 rounded-lg border border-border-strong bg-surface-0/75 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold uppercase tracking-wide text-ink-primary">
                      Prepared Dispatch Plans
                    </span>
                    <Badge variant="success">
                      {previewResult.ready_count} ready
                    </Badge>
                    {previewResult.skipped_count > 0 && (
                      <Badge variant="warning">
                        {previewResult.skipped_count} skipped
                      </Badge>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <Badge variant="outline">
                      Total Browser Slots Requested:{' '}
                      {previewResult.total_browser_slots_requested}
                    </Badge>
                    <Badge variant="default">
                      Active: {previewResult.active_browser_workers} /{' '}
                      {previewResult.global_browser_worker_budget}
                    </Badge>
                    <Badge
                      variant={
                        previewResult.queued_browser_workers > 0
                          ? 'warning'
                          : 'secondary'
                      }
                    >
                      Queued: {previewResult.queued_browser_workers}
                    </Badge>
                  </div>
                </div>

                {previewExceedsBudget && (
                  <div className="flex items-start gap-2 rounded-md border border-status-warning/35 bg-status-warning/10 px-3 py-2 text-xs text-status-warning">
                    <AlertTriangle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      aria-hidden="true"
                    />
                    <span>
                      Total browser slots requested (
                      {previewResult.total_browser_slots_requested}) with active
                      browser workers ({previewResult.active_browser_workers})
                      exceeds the Global Browser Worker Budget (
                      {previewResult.global_browser_worker_budget}). Extra
                      browser-backed Isolated Crawl Workers will queue
                      elastically and start automatically as capacity frees.
                    </span>
                  </div>
                )}

                <div className="overflow-x-auto rounded-md border border-border-subtle bg-surface-1">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-border-subtle text-ink-muted">
                        <th className="px-3 py-2 font-medium">
                          Source &amp; Phase
                        </th>
                        <th className="px-3 py-2 font-medium">Status</th>
                        <th className="px-3 py-2 font-medium">
                          Targets / Backlog
                        </th>
                        <th className="px-3 py-2 font-medium">Browser Slots</th>
                        <th className="px-3 py-2 font-medium">Reason</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border-subtle">
                      {previewResult.rows.map((row, idx) => (
                        <tr
                          key={`${row.source_site}:${row.crawl_phase}:${idx}`}
                        >
                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="font-medium text-ink-primary">
                                {formatSourceLabel(
                                  row.source_site,
                                  sourceCatalog,
                                )}
                              </span>
                              <Badge variant="outline">
                                {formatStatusLabel(row.crawl_phase)}
                              </Badge>
                              <Badge variant="secondary">
                                {formatStatusLabel(row.crawl_mode)}
                              </Badge>
                              {row.is_browser_backed &&
                                row.lightweight_page_mode && (
                                  <Badge variant="outline">Lightweight</Badge>
                                )}
                            </div>
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge
                              variant={getPreviewStatusBadgeVariant(row.status)}
                            >
                              {formatPreviewStatusLabel(row.status)}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5 text-ink-secondary">
                            {row.crawl_phase === 'detail' ? (
                              <span>
                                {row.selected_target_count} /{' '}
                                {row.backlog_eligible_count} eligible
                                {row.detail_run_cap !== null &&
                                  row.detail_run_cap !== undefined && (
                                    <span className="ml-1 text-ink-muted">
                                      (cap {row.detail_run_cap})
                                    </span>
                                  )}
                              </span>
                            ) : (
                              <span>
                                {row.selected_target_count} query targets
                                {row.max_pages ? (
                                  <span className="ml-1 text-ink-muted">
                                    (max {row.max_pages} pages)
                                  </span>
                                ) : null}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-ink-secondary">
                            {!row.is_browser_backed
                              ? 'HTTP-only (0 slots)'
                              : `${row.browser_slots_requested} ${row.browser_slots_requested === 1 ? 'slot' : 'slots'}`}
                          </td>
                          <td className="px-3 py-2.5 text-ink-secondary">
                            {row.reason ||
                              (row.status === 'ready'
                                ? 'Independent Dispatch Plan ready.'
                                : '—')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <DialogFooter>
              <Button variant="secondary" onClick={() => onOpenChange(false)}>
                Cancel
              </Button>
              <Button
                variant="secondary"
                disabled={
                  selectedRows.length === 0 ||
                  previewMutation.isPending ||
                  dispatchMutation.isPending
                }
                onClick={() => void handlePreview()}
              >
                {previewMutation.isPending && (
                  <Loader2
                    className="h-3.5 w-3.5 animate-spin"
                    aria-hidden="true"
                  />
                )}
                Preview Launch Plans
              </Button>
              {previewResult && (
                <Button
                  variant="primary"
                  disabled={
                    previewResult.ready_count === 0 ||
                    readyDispatchItems.length === 0 ||
                    previewMutation.isPending ||
                    dispatchMutation.isPending
                  }
                  onClick={() => void handleDispatch()}
                >
                  {dispatchMutation.isPending ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Play className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  Dispatch Ready Plans
                </Button>
              )}
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
