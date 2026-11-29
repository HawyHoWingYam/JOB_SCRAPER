import { AlertCircle, Loader2, RefreshCw, Shield } from 'lucide-react';
import { Badge, Button, TechnicalDetails } from '@/components/ui';
import { useProxyPolicyQuery } from './useSettings';
import { extractSettingsError, type ProxyPolicySourceEntry } from './types';

const SOURCE_LABELS: Record<string, string> = {
  jobsdb: 'JobsDB',
  jobstreet_sg: 'JobStreet SG',
  ctgoodjobs: 'CTgoodjobs',
  offertoday: 'OfferToday',
  linkedin: 'LinkedIn',
};

function formatRoutingMode(mode: string, rotatingForbidden?: boolean): {
  label: string;
  code: string;
  variant: 'default' | 'success' | 'warning' | 'secondary';
} {
  const lower = String(mode || 'direct').toLowerCase();
  if (lower === 'sticky_session') {
    return {
      label: 'Sticky Session',
      code: 'sticky_session',
      variant: 'default',
    };
  }
  if (lower === 'rotating_request') {
    return {
      label: 'Rotating Request',
      code: 'rotating_request',
      variant: 'warning',
    };
  }
  if (lower === 'direct_or_static_only' || rotatingForbidden) {
    return {
      label: 'Direct / Static Only',
      code:
        lower === 'direct_or_static_only'
          ? 'direct_or_static_only'
          : `${lower} (direct_or_static_only)`,
      variant: 'success',
    };
  }
  if (lower === 'static') {
    return { label: 'Static Proxy', code: 'static', variant: 'secondary' };
  }
  return { label: 'Direct', code: lower, variant: 'secondary' };
}

export function ProxyPolicySection() {
  const proxyQuery = useProxyPolicyQuery();

  if (proxyQuery.isLoading) {
    return (
      <div className="flex items-center gap-2 rounded-xl border border-border-subtle bg-surface-1 p-6 text-sm text-ink-secondary">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span>Loading proxy routing policy...</span>
      </div>
    );
  }

  if (proxyQuery.isError) {
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-status-danger/40 bg-status-danger/10 p-4 text-sm text-ink-primary"
      >
        <div className="flex items-center gap-2">
          <AlertCircle
            className="h-4 w-4 shrink-0 text-status-danger"
            aria-hidden="true"
          />
          <span>{extractSettingsError(proxyQuery.error)}</span>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => void proxyQuery.refetch()}
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Retry
        </Button>
      </div>
    );
  }

  const policy = proxyQuery.data;
  const sourceEntries = Object.entries(policy?.sources ?? {});

  return (
    <div className="flex flex-col gap-5">
      {/* Global Policy Summary */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-border-subtle bg-surface-1 p-4">
          <div className="text-xs font-medium text-ink-secondary">
            Residential Gateway
          </div>
          <div className="mt-2">
            <Badge
              variant={
                policy?.residential_gateway_configured ? 'success' : 'secondary'
              }
            >
              {policy?.residential_gateway_configured
                ? 'Configured'
                : 'Not Configured'}
            </Badge>
          </div>
        </div>

        <div className="rounded-xl border border-border-subtle bg-surface-1 p-4">
          <div className="text-xs font-medium text-ink-secondary">
            Sticky Session TTL
          </div>
          <div className="mt-1.5 text-xl font-bold tabular-nums text-ink-primary">
            {policy?.sticky_ttl_minutes != null
              ? `${policy.sticky_ttl_minutes} min`
              : '—'}
          </div>
        </div>

        <div className="rounded-xl border border-border-subtle bg-surface-1 p-4">
          <div className="text-xs font-medium text-ink-secondary">
            Challenge Quarantine
          </div>
          <div className="mt-1.5 text-xl font-bold tabular-nums text-ink-primary">
            {policy?.quarantine_minutes_challenge != null
              ? `${policy.quarantine_minutes_challenge} min`
              : '—'}
          </div>
        </div>

        <div className="rounded-xl border border-border-subtle bg-surface-1 p-4">
          <div className="text-xs font-medium text-ink-secondary">
            Network Quarantine
          </div>
          <div className="mt-1.5 text-xl font-bold tabular-nums text-ink-primary">
            {policy?.quarantine_minutes_network != null
              ? `${policy.quarantine_minutes_network} min`
              : '—'}
          </div>
        </div>
      </div>

      {/* Per-Source Routing Table */}
      <section
        aria-label="Per-Source Proxy Routing Rules"
        className="rounded-xl border border-border-subtle bg-surface-1 p-5"
      >
        <div className="mb-4 flex items-center gap-2">
          <Shield className="h-4 w-4 text-ink-secondary" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-ink-primary">
              Per-Source Routing &amp; Lease Health
            </h2>
            <p className="text-xs text-ink-secondary">
              Environment-controlled proxy policies enforced per scraper source.
            </p>
          </div>
        </div>

        {sourceEntries.length === 0 ? (
          <p className="py-4 text-sm text-ink-muted">
            No source proxy policies reported.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead className="border-b border-border-subtle text-xs text-ink-muted">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Source</th>
                  <th className="py-2.5 pr-4 font-medium">Routing Mode</th>
                  <th className="py-2.5 pr-4 font-medium">Status</th>
                  <th className="py-2.5 pr-4 font-medium">Active Leases</th>
                  <th className="py-2.5 font-medium">Quarantined</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-subtle text-xs">
                {sourceEntries.map(
                  ([sourceKey, entry]: [string, ProxyPolicySourceEntry]) => {
                    const routing = formatRoutingMode(
                      entry.mode,
                      entry.rotating_pool_forbidden,
                    );
                    const activeLeases = entry.active_lease_count ?? 0;
                    const quarantinedLeases =
                      entry.quarantined_lease_count ?? 0;
                    const quarantinedTotal = entry.quarantined_total ?? 0;

                    return (
                      <tr key={sourceKey}>
                        <td className="py-3 pr-4 font-medium text-ink-primary">
                          <div>{SOURCE_LABELS[sourceKey] ?? sourceKey}</div>
                          {entry.rotating_pool_forbidden && (
                            <div className="mt-0.5 text-[11px] text-ink-muted">
                              Rotating pool forbidden
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-4">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Badge variant={routing.variant}>
                              {routing.label}
                            </Badge>
                            <span className="font-mono text-[11px] text-ink-muted">
                              {routing.code}
                            </span>
                          </div>
                        </td>
                        <td className="py-3 pr-4">
                          <Badge
                            variant={
                              entry.configured ? 'success' : 'secondary'
                            }
                          >
                            {entry.configured ? 'Configured' : 'Direct'}
                          </Badge>
                        </td>
                        <td className="py-3 pr-4 font-mono text-ink-primary">
                          {activeLeases}
                        </td>
                        <td className="py-3">
                          <span
                            className={
                              quarantinedLeases > 0
                                ? 'font-mono font-medium text-status-warning'
                                : 'font-mono text-ink-secondary'
                            }
                          >
                            {quarantinedLeases}
                          </span>
                          {quarantinedTotal > 0 && (
                            <span className="ml-1.5 text-[11px] text-ink-muted">
                              ({quarantinedTotal} total)
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  },
                )}
              </tbody>
            </table>
          </div>
        )}

        <TechnicalDetails label="Technical Details" className="mt-4">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
            {sourceEntries.map(([sourceKey, entry]) => (
              <div key={sourceKey} className="contents">
                <dt className="text-ink-muted">
                  {SOURCE_LABELS[sourceKey] ?? sourceKey} endpoint
                </dt>
                <dd className="font-mono text-ink-primary">
                  {entry.endpoint || 'Direct / none'}
                </dd>
              </div>
            ))}
          </dl>
        </TechnicalDetails>
      </section>
    </div>
  );
}
