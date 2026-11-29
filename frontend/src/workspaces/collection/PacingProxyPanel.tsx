import * as React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Gauge,
  Loader2,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
} from 'lucide-react';
import { Badge, Button, Input, TechnicalDetails } from '@/components/ui';
import {
  ACTIVE_SOURCES,
  DEFAULT_ALLOWED_PROXY_MODES,
  DEFAULT_PACING_VALUES,
  POLITE_PACING_PRESETS,
  extractErrorInfo,
  formatPacingPresetSummary,
  formatProxyModeLabel,
  getProxyModeBadgeVariant,
  type ActiveSourceSite,
  type ProxySourcePolicy,
  type ScraperPacingSettingsUpdate,
} from './types';
import {
  useApplyAllPolitePacingMutation,
  useApplySourcePolitePacingMutation,
  useProxyPolicyQuery,
  useResetScraperPacingMutation,
  useScraperPacingQuery,
  useUpdateScraperPacingMutation,
} from './useCollectionQueries';

interface PacingDraft {
  interval_min_seconds: string;
  interval_max_seconds: string;
  burst_size: string;
  burst_pause_seconds: string;
}

function toDraft(values: ScraperPacingSettingsUpdate): PacingDraft {
  return {
    interval_min_seconds: String(values.interval_min_seconds),
    interval_max_seconds: String(values.interval_max_seconds),
    burst_size: String(values.burst_size),
    burst_pause_seconds: String(values.burst_pause_seconds),
  };
}

function buildInitialDrafts(): Record<ActiveSourceSite, PacingDraft> {
  return {
    jobsdb: toDraft(DEFAULT_PACING_VALUES),
    jobstreet_sg: toDraft(DEFAULT_PACING_VALUES),
    ctgoodjobs: toDraft(DEFAULT_PACING_VALUES),
    offertoday: toDraft(DEFAULT_PACING_VALUES),
    linkedin: toDraft(DEFAULT_PACING_VALUES),
  };
}

export function PacingProxyPanel() {
  const pacingQuery = useScraperPacingQuery();
  const proxyPolicyQuery = useProxyPolicyQuery();
  const updatePacingMutation = useUpdateScraperPacingMutation();
  const resetPacingMutation = useResetScraperPacingMutation();
  const applyAllPoliteMutation = useApplyAllPolitePacingMutation();
  const applySourcePoliteMutation = useApplySourcePolitePacingMutation();

  const [drafts, setDrafts] =
    React.useState<Record<ActiveSourceSite, PacingDraft>>(buildInitialDrafts);
  const [sectionFeedback, setSectionFeedback] = React.useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);
  const [sourceFeedback, setSourceFeedback] = React.useState<
    Partial<Record<ActiveSourceSite, { kind: 'success' | 'error'; text: string }>>
  >({});

  // Sync loaded pacing settings into editable per-source drafts
  React.useEffect(() => {
    const items = pacingQuery.data?.items;
    if (!items) return;
    setDrafts((prev) => {
      const next = { ...prev };
      for (const item of items) {
        const key = item.source_site.trim().toLowerCase() as ActiveSourceSite;
        if (key in next) {
          next[key] = toDraft(item);
        }
      }
      return next;
    });
  }, [pacingQuery.data]);

  const updateField = (
    sourceSite: ActiveSourceSite,
    field: keyof PacingDraft,
    value: string,
  ) => {
    setDrafts((prev) => ({
      ...prev,
      [sourceSite]: {
        ...prev[sourceSite],
        [field]: value,
      },
    }));
    setSourceFeedback((prev) => {
      if (!prev[sourceSite]) return prev;
      const copy = { ...prev };
      delete copy[sourceSite];
      return copy;
    });
  };

  const handleSavePacing = async (sourceSite: ActiveSourceSite) => {
    const draft = drafts[sourceSite];
    const minStr = draft.interval_min_seconds.trim();
    const maxStr = draft.interval_max_seconds.trim();
    const burstSizeStr = draft.burst_size.trim();
    const burstPauseStr = draft.burst_pause_seconds.trim();

    if (!minStr || !maxStr || !burstSizeStr || !burstPauseStr) {
      setSourceFeedback((prev) => ({
        ...prev,
        [sourceSite]: {
          kind: 'error',
          text: 'All pacing fields are required.',
        },
      }));
      return;
    }

    const minInterval = Number(minStr);
    const maxInterval = Number(maxStr);
    const burstSize = Number(burstSizeStr);
    const burstPause = Number(burstPauseStr);

    if (
      !Number.isFinite(minInterval) ||
      minInterval < 0.1 ||
      minInterval > 60 ||
      !Number.isFinite(maxInterval) ||
      maxInterval < 0.1 ||
      maxInterval > 60
    ) {
      setSourceFeedback((prev) => ({
        ...prev,
        [sourceSite]: {
          kind: 'error',
          text: 'Min and max interval must be between 0.1 and 60 seconds.',
        },
      }));
      return;
    }
    if (maxInterval < minInterval) {
      setSourceFeedback((prev) => ({
        ...prev,
        [sourceSite]: {
          kind: 'error',
          text: 'Max interval must be greater than or equal to min interval.',
        },
      }));
      return;
    }
    if (
      !Number.isSafeInteger(burstSize) ||
      burstSize < 1 ||
      burstSize > 1000
    ) {
      setSourceFeedback((prev) => ({
        ...prev,
        [sourceSite]: {
          kind: 'error',
          text: 'Burst size must be a whole number between 1 and 1000.',
        },
      }));
      return;
    }
    if (
      !Number.isFinite(burstPause) ||
      burstPause < 0 ||
      burstPause > 3600
    ) {
      setSourceFeedback((prev) => ({
        ...prev,
        [sourceSite]: {
          kind: 'error',
          text: 'Burst pause must be between 0 and 3600 seconds.',
        },
      }));
      return;
    }

    try {
      const saved = await updatePacingMutation.mutateAsync({
        sourceSite,
        payload: {
          interval_min_seconds: minInterval,
          interval_max_seconds: maxInterval,
          burst_size: burstSize,
          burst_pause_seconds: burstPause,
        },
      });
      setDrafts((prev) => ({ ...prev, [sourceSite]: toDraft(saved) }));
      setSourceFeedback((prev) => ({
        ...prev,
        [sourceSite]: { kind: 'success', text: 'Pacing saved.' },
      }));
    } catch (error) {
      setSourceFeedback((prev) => ({
        ...prev,
        [sourceSite]: { kind: 'error', text: extractErrorInfo(error).message },
      }));
    }
  };

  const handleResetPacing = async (sourceSite: ActiveSourceSite) => {
    setSectionFeedback(null);
    try {
      const reset = await resetPacingMutation.mutateAsync(sourceSite);
      setDrafts((prev) => ({ ...prev, [sourceSite]: toDraft(reset) }));
      setSourceFeedback((prev) => ({
        ...prev,
        [sourceSite]: { kind: 'success', text: 'Reset to defaults.' },
      }));
    } catch (error) {
      setSourceFeedback((prev) => ({
        ...prev,
        [sourceSite]: { kind: 'error', text: extractErrorInfo(error).message },
      }));
    }
  };

  const handleApplyAllPolitePreset = async () => {
    setSectionFeedback(null);
    setSourceFeedback({});
    try {
      const result = await applyAllPoliteMutation.mutateAsync();
      setDrafts((prev) => {
        const next = { ...prev };
        for (const item of result.items ?? []) {
          const key = item.source_site.trim().toLowerCase() as ActiveSourceSite;
          if (key in next) {
            next[key] = toDraft(item);
          }
        }
        return next;
      });
      setSectionFeedback({
        kind: 'success',
        text: 'Polite anti-rate-limit preset applied.',
      });
    } catch (error) {
      setSectionFeedback({
        kind: 'error',
        text: extractErrorInfo(error).message,
      });
    }
  };

  const handleApplySourcePolitePreset = async (sourceSite: ActiveSourceSite) => {
    setSectionFeedback(null);
    try {
      const updated = await applySourcePoliteMutation.mutateAsync(sourceSite);
      setDrafts((prev) => ({ ...prev, [sourceSite]: toDraft(updated) }));
      setSourceFeedback((prev) => ({
        ...prev,
        [sourceSite]: {
          kind: 'success',
          text: 'Polite anti-rate-limit preset applied.',
        },
      }));
    } catch (error) {
      setSourceFeedback((prev) => ({
        ...prev,
        [sourceSite]: { kind: 'error', text: extractErrorInfo(error).message },
      }));
    }
  };

  const pacingError = pacingQuery.error
    ? extractErrorInfo(pacingQuery.error)
    : null;
  const proxyError = proxyPolicyQuery.error
    ? extractErrorInfo(proxyPolicyQuery.error)
    : null;

  const activeDetailTasks = pacingQuery.data?.active_detail_task_count ?? 0;
  const proxyPolicy = proxyPolicyQuery.data ?? null;

  return (
    <div className="flex flex-col gap-6">
      {/* Section 1: Per-Source Scraper Pacing */}
      <section aria-label="Scraper Pacing" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Gauge className="h-4 w-4 text-brand" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink-primary">
              Scraper Pacing
            </h2>
            {activeDetailTasks > 0 && (
              <Badge variant="default">
                {activeDetailTasks} active detail run
                {activeDetailTasks === 1 ? '' : 's'}
              </Badge>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="secondary"
              title="Apply widened anti-rate-limit request intervals and burst pauses across all 5 active sources (JobsDB 4-8s, JobStreet SG 4-8s, CTgoodjobs 3.5-7s, LinkedIn 5-10s, OfferToday 2.5-5s)"
              onClick={() => void handleApplyAllPolitePreset()}
              disabled={
                applyAllPoliteMutation.isPending ||
                (pacingQuery.isLoading && !pacingQuery.data)
              }
            >
              {applyAllPoliteMutation.isPending ? (
                <Loader2
                  className="h-3.5 w-3.5 animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {applyAllPoliteMutation.isPending
                ? 'Applying…'
                : 'Apply Polite Preset (All Sources)'}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Refresh pacing settings"
              onClick={() => void pacingQuery.refetch()}
              disabled={pacingQuery.isFetching}
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${pacingQuery.isFetching ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            </Button>
          </div>
        </div>

        <p className="text-xs text-ink-secondary">
          Polite anti-rate-limit presets widen request intervals and burst
          pauses per source to reduce CAPTCHA and throttling interruptions.
          {activeDetailTasks > 0
            ? ' Saved pacing updates apply to newly dispatched detail runs; active runs finish with their prepared settings.'
            : ''}
        </p>

        {sectionFeedback && (
          <div
            role={sectionFeedback.kind === 'error' ? 'alert' : 'status'}
            className={`flex items-center gap-2 rounded-md border px-3 py-2 text-xs ${
              sectionFeedback.kind === 'error'
                ? 'border-status-danger/40 bg-status-danger/10 text-status-danger'
                : 'border-status-success/35 bg-status-success/10 text-status-success'
            }`}
          >
            {sectionFeedback.kind === 'error' ? (
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
            )}
            <span>{sectionFeedback.text}</span>
          </div>
        )}

        {pacingError && (
          <div
            role="alert"
            className="flex flex-col gap-2 rounded-lg border border-status-danger/40 bg-status-danger/10 p-3 text-sm text-status-danger"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{pacingError.message}</span>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={() => void pacingQuery.refetch()}
              >
                Retry
              </Button>
            </div>
            {pacingError.requestId && (
              <TechnicalDetails label="Technical Details">
                <span className="font-mono text-[11px]">
                  Request ID: {pacingError.requestId}
                </span>
              </TechnicalDetails>
            )}
          </div>
        )}

        {pacingQuery.isLoading && !pacingQuery.data ? (
          <div className="flex items-center gap-2 rounded-lg border border-border-subtle bg-surface-1 p-5 text-sm text-ink-secondary">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading scraper pacing settings…</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {ACTIVE_SOURCES.map((source) => {
              const draft = drafts[source.value];
              const feedback = sourceFeedback[source.value];
              const politePreset = POLITE_PACING_PRESETS[source.value];
              const politeSummary = formatPacingPresetSummary(politePreset);
              const isSaving =
                updatePacingMutation.isPending &&
                updatePacingMutation.variables?.sourceSite === source.value;
              const isResetting =
                resetPacingMutation.isPending &&
                resetPacingMutation.variables === source.value;
              const isApplyingPolite =
                applyAllPoliteMutation.isPending ||
                (applySourcePoliteMutation.isPending &&
                  applySourcePoliteMutation.variables === source.value);
              const isCardBusy = isSaving || isResetting || isApplyingPolite;

              return (
                <div
                  key={source.value}
                  aria-label={`${source.label} pacing settings`}
                  className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-surface-1 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-ink-primary">
                        {source.label}
                      </span>
                      <Badge variant="secondary">{source.market}</Badge>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="grid gap-1 text-[11px] font-medium text-ink-secondary">
                      <span>Min Interval (s)</span>
                      <Input
                        type="number"
                        step="0.1"
                        min={0.1}
                        max={60}
                        aria-label={`${source.label} Min Interval`}
                        value={draft.interval_min_seconds}
                        onChange={(e) =>
                          updateField(
                            source.value,
                            'interval_min_seconds',
                            e.target.value,
                          )
                        }
                        className="h-8 text-xs"
                      />
                    </label>
                    <label className="grid gap-1 text-[11px] font-medium text-ink-secondary">
                      <span>Max Interval (s)</span>
                      <Input
                        type="number"
                        step="0.1"
                        min={0.1}
                        max={60}
                        aria-label={`${source.label} Max Interval`}
                        value={draft.interval_max_seconds}
                        onChange={(e) =>
                          updateField(
                            source.value,
                            'interval_max_seconds',
                            e.target.value,
                          )
                        }
                        className="h-8 text-xs"
                      />
                    </label>
                    <label className="grid gap-1 text-[11px] font-medium text-ink-secondary">
                      <span>Burst Size</span>
                      <Input
                        type="number"
                        step={1}
                        min={1}
                        max={1000}
                        aria-label={`${source.label} Burst Size`}
                        value={draft.burst_size}
                        onChange={(e) =>
                          updateField(
                            source.value,
                            'burst_size',
                            e.target.value,
                          )
                        }
                        className="h-8 text-xs"
                      />
                    </label>
                    <label className="grid gap-1 text-[11px] font-medium text-ink-secondary">
                      <span>Burst Pause (s)</span>
                      <Input
                        type="number"
                        step="1"
                        min={0}
                        max={3600}
                        aria-label={`${source.label} Burst Pause`}
                        value={draft.burst_pause_seconds}
                        onChange={(e) =>
                          updateField(
                            source.value,
                            'burst_pause_seconds',
                            e.target.value,
                          )
                        }
                        className="h-8 text-xs"
                      />
                    </label>
                  </div>

                  {feedback && (
                    <div
                      role={feedback.kind === 'error' ? 'alert' : 'status'}
                      className={`flex items-center gap-1.5 text-xs ${
                        feedback.kind === 'error'
                          ? 'text-status-danger'
                          : 'text-status-success'
                      }`}
                    >
                      {feedback.kind === 'error' ? (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      ) : (
                        <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      )}
                      <span>{feedback.text}</span>
                    </div>
                  )}

                  <div className="text-[11px] text-ink-muted">
                    Polite preset: <span className="font-mono">{politeSummary}</span>
                  </div>

                  <div className="mt-auto flex flex-wrap items-center justify-end gap-2 pt-1">
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Polite Preset for ${source.label}`}
                      title={`Apply polite anti-rate-limit preset (${politeSummary})`}
                      disabled={isCardBusy}
                      onClick={() =>
                        void handleApplySourcePolitePreset(source.value)
                      }
                    >
                      <ShieldCheck
                        className="h-3.5 w-3.5"
                        aria-hidden="true"
                      />
                      Polite Preset
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Reset ${source.label} pacing`}
                      disabled={isCardBusy}
                      onClick={() => void handleResetPacing(source.value)}
                    >
                      <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                      Reset
                    </Button>
                    <Button
                      size="sm"
                      variant="primary"
                      aria-label={`Save ${source.label} pacing`}
                      disabled={isCardBusy}
                      onClick={() => void handleSavePacing(source.value)}
                    >
                      <Save className="h-3.5 w-3.5" aria-hidden="true" />
                      {isSaving ? 'Saving…' : 'Save'}
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Section 2: Source-Aware Proxy Policy */}
      <section aria-label="Proxy Policy" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Shield className="h-4 w-4 text-brand" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink-primary">
              Source-Aware Proxy Policy
            </h2>
          </div>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Refresh proxy policy"
            onClick={() => void proxyPolicyQuery.refetch()}
            disabled={proxyPolicyQuery.isFetching}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${proxyPolicyQuery.isFetching ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
          </Button>
        </div>

        {proxyError && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 rounded-lg border border-status-danger/40 bg-status-danger/10 p-3 text-sm text-status-danger"
          >
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{proxyError.message}</span>
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => void proxyPolicyQuery.refetch()}
            >
              Retry
            </Button>
          </div>
        )}

        {proxyPolicyQuery.isLoading && !proxyPolicy ? (
          <div className="flex items-center gap-2 rounded-lg border border-border-subtle bg-surface-1 p-5 text-sm text-ink-secondary">
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            <span>Loading proxy policy…</span>
          </div>
        ) : proxyPolicy ? (
          <>
            <div className="flex flex-wrap items-center gap-2 text-xs text-ink-secondary">
              <Badge
                variant={
                  proxyPolicy.residential_gateway_configured
                    ? 'success'
                    : 'secondary'
                }
              >
                Residential Gateway:{' '}
                {proxyPolicy.residential_gateway_configured
                  ? 'Configured'
                  : 'Not Configured'}
              </Badge>
              {typeof proxyPolicy.sticky_ttl_minutes === 'number' && (
                <Badge variant="outline">
                  Sticky TTL: {proxyPolicy.sticky_ttl_minutes}m
                </Badge>
              )}
              {typeof proxyPolicy.quarantine_minutes_challenge === 'number' && (
                <Badge variant="outline">
                  Challenge Quarantine:{' '}
                  {proxyPolicy.quarantine_minutes_challenge}m
                </Badge>
              )}
              {typeof proxyPolicy.quarantine_minutes_network === 'number' && (
                <Badge variant="outline">
                  Network Quarantine: {proxyPolicy.quarantine_minutes_network}m
                </Badge>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
              {ACTIVE_SOURCES.map((source) => {
                const rawPolicy: ProxySourcePolicy | undefined =
                  proxyPolicy.sources[source.value];
                const mode = rawPolicy?.mode ?? 'direct';
                const allowedModes =
                  rawPolicy?.allowed_modes && rawPolicy.allowed_modes.length > 0
                    ? rawPolicy.allowed_modes
                    : DEFAULT_ALLOWED_PROXY_MODES[source.value];
                const activeLeases = rawPolicy?.active_lease_count ?? 0;
                const quarantinedLeases =
                  rawPolicy?.quarantined_lease_count ?? 0;
                const configured = rawPolicy?.configured ?? false;

                return (
                  <div
                    key={source.value}
                    aria-label={`${source.label} proxy policy`}
                    className="flex flex-col gap-3 rounded-lg border border-border-subtle bg-surface-1 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-semibold text-ink-primary">
                          {source.label}
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-ink-muted">
                          {mode}
                        </div>
                      </div>
                      <Badge variant={getProxyModeBadgeVariant(mode)}>
                        {formatProxyModeLabel(mode)}
                      </Badge>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className="text-ink-muted">Allowed:</span>
                      {allowedModes.map((allowed) => (
                        <Badge key={allowed} variant="secondary">
                          {allowed}
                        </Badge>
                      ))}
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-md border border-border-subtle bg-surface-0/70 p-2.5 text-xs">
                      <div>
                        <div className="text-[11px] text-ink-muted">
                          Active Leases
                        </div>
                        <div className="mt-0.5 font-semibold text-ink-primary">
                          {activeLeases}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-ink-muted">
                          Quarantined Leases
                        </div>
                        <div
                          className={`mt-0.5 font-semibold ${
                            quarantinedLeases > 0
                              ? 'text-status-warning'
                              : 'text-ink-primary'
                          }`}
                        >
                          {quarantinedLeases}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[11px] text-ink-muted">
                      <span>
                        {configured ? 'Proxy endpoint configured' : 'Direct / unconfigured'}
                      </span>
                      {rawPolicy?.endpoint && (
                        <span className="truncate font-mono text-ink-secondary">
                          {rawPolicy.endpoint}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : null}
      </section>
    </div>
  );
}
