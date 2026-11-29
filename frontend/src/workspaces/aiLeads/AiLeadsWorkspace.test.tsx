import * as React from 'react';
import {
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AiLeadsWorkspace, type AiLeadsWorkspaceProps } from './AiLeadsWorkspace';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(body === null ? 'null' : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderAiLeadsWorkspace(props?: AiLeadsWorkspaceProps) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });

  return {
    queryClient,
    ...render(
      <QueryClientProvider client={queryClient}>
        <AiLeadsWorkspace {...props} />
      </QueryClientProvider>,
    ),
  };
}

function makeSampleLeads() {
  return [
    {
      id: 'lead-1',
      post_id: 'post-1',
      activity_urn: 'urn:li:activity:123456',
      provider: 'linkedin_posts',
      role_index: 0,
      status: 'pending_review' as const,
      confidence: 0.92,
      title: 'Senior Backend Engineer',
      company_name: 'Acme Cloud',
      matched_company_id: null,
      matched_canonical_employer_id: null,
      matched_employer_kind: 'direct' as const,
      matched_employer_name: 'Acme Cloud',
      location: 'Central, Hong Kong',
      country_code: 'HK',
      description: 'Building distributed Python and Go services.',
      salary_range: 'HKD 65,000 - 80,000',
      salary_min: 65000,
      salary_max: 80000,
      salary_currency: 'HKD',
      employment_type_codes: ['full_time'],
      experience_min_years: 5,
      experience_max_years: 8,
      hiring_contact_evidence: {
        author_name: 'Grace Wong',
        author_headline: 'VP of Engineering at Acme Cloud',
        author_profile_url: 'https://linkedin.com/in/grace-wong',
        post_url: 'https://linkedin.com/feed/update/urn:li:activity:123456',
        application_cta: 'DM Grace or email jobs@acmecloud.hk',
      },
      operator_edited_fields: [],
      promoted_job_id: null,
      auto_promoted: false,
      published_at: '2026-11-28T08:00:00Z',
      created_at: '2026-11-28T09:00:00Z',
      updated_at: '2026-11-28T09:00:00Z',
      reviewed_at: null,
    },
    {
      id: 'lead-2',
      post_id: 'post-2',
      activity_urn: 'urn:li:activity:789012',
      provider: 'linkedin_posts',
      role_index: 0,
      status: 'pending_review' as const,
      confidence: 0.84,
      title: 'Cloud Architect',
      company_name: 'Talent Partners HK',
      matched_company_id: 'comp-agency-1',
      matched_canonical_employer_id: 'ce-agency-1',
      matched_employer_kind: 'agency' as const,
      matched_employer_name: 'Talent Partners HK',
      location: 'Singapore',
      country_code: 'SG',
      description: 'Client role in fintech.',
      salary_range: 'SGD 10,000 - 13,000',
      salary_min: 10000,
      salary_max: 13000,
      salary_currency: 'SGD',
      employment_type_codes: ['full_time'],
      experience_min_years: 6,
      experience_max_years: null,
      hiring_contact_evidence: {
        author_name: 'Alex Tan',
        author_headline: 'Principal Recruiter at Talent Partners',
        author_profile_url: 'https://linkedin.com/in/alex-tan',
        post_url: 'https://linkedin.com/feed/update/urn:li:activity:789012',
        application_cta: 'Send CV to alex@talentpartners.sg',
      },
      operator_edited_fields: [],
      promoted_job_id: null,
      auto_promoted: false,
      published_at: '2026-11-28T07:00:00Z',
      created_at: '2026-11-28T07:30:00Z',
      updated_at: '2026-11-28T07:30:00Z',
      reviewed_at: null,
    },
  ];
}

class MockResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('AiLeadsWorkspace', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.stubGlobal('ResizeObserver', MockResizeObserver);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('launches Job AI run in Batch API mode without lockout walls, shows TechnicalDetails metadata, and handles Stop / Retry Failed', async () => {
    const user = userEvent.setup();
    const launchPayloads: Array<Record<string, unknown>> = [];
    const stoppedRunIds: string[] = [];
    const retriedRunIds: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(
        typeof input === 'string' ? input : input.toString(),
        'http://localhost',
      );
      const method = (init?.method || 'GET').toUpperCase();

      if (url.pathname === '/api/ai/overview') {
        return jsonResponse({
          total_jobs: 500,
          enriched_jobs: 380,
          pending_jobs: 120,
          running_runs: 1,
          active_runs: 1,
          failed_jobs: 4,
          failed_items: 4,
        });
      }

      if (url.pathname === '/api/ai/pending/filter-options') {
        return jsonResponse({
          sources: [
            {
              source_site: 'jobsdb',
              classifications: [
                {
                  id: 'cls-it',
                  source_site: 'jobsdb',
                  name: 'Information & Communication Technology',
                  subclassification_options: [
                    {
                      id: 'sub-eng',
                      source_site: 'jobsdb',
                      name: 'Software Engineering',
                    },
                  ],
                },
              ],
            },
          ],
        });
      }

      if (url.pathname === '/api/ai/pending/preview' && method === 'POST') {
        return jsonResponse({
          matching_pending_count: 120,
          selected_item_count: 50,
          effective_item_count: 48,
          excluded_item_count: 2,
          excluded_items: [],
        });
      }

      if (url.pathname === '/api/ai/runs' && method === 'GET') {
        return jsonResponse({
          runs: [
            {
              id: 'run-active-batch',
              status: 'running',
              total_items: 50,
              pending_items: 20,
              completed_items: 30,
              failed_items: 0,
              excluded_items: 0,
              execution_mode: 'batch',
              provider_batch_id: 'msgbatch_01XYZ',
              prefect_flow_run_id: 'pf-flow-101',
              prefect_ui_url: 'http://prefect.local/runs/flow-run/pf-flow-101',
              current_job_title: 'Staff Data Engineer',
            },
            {
              id: 'run-failed-1',
              status: 'completed_with_failures',
              total_items: 20,
              pending_items: 0,
              completed_items: 16,
              failed_items: 4,
              excluded_items: 0,
              execution_mode: 'interactive',
              provider_batch_id: null,
              prefect_flow_run_id: 'pf-flow-099',
              prefect_ui_url: 'http://prefect.local/runs/flow-run/pf-flow-099',
            },
          ],
        });
      }

      if (url.pathname === '/api/ai/runs' && method === 'POST') {
        const parsed = JSON.parse(String(init?.body || '{}')) as Record<
          string,
          unknown
        >;
        launchPayloads.push(parsed);
        return jsonResponse({
          id: 'run-new-batch',
          status: 'pending',
          total_items: 50,
          pending_items: 50,
          completed_items: 0,
          failed_items: 0,
          execution_mode: parsed.execution_mode,
        });
      }

      if (url.pathname === '/api/ai/runs/run-active-batch/stop' && method === 'POST') {
        stoppedRunIds.push('run-active-batch');
        return jsonResponse({
          id: 'run-active-batch',
          status: 'stopping',
          total_items: 50,
          pending_items: 20,
          completed_items: 30,
          failed_items: 0,
          execution_mode: 'batch',
        });
      }

      if (url.pathname === '/api/ai/runs/run-failed-1/retry-failed' && method === 'POST') {
        retriedRunIds.push('run-failed-1');
        return jsonResponse({
          id: 'run-retry-2',
          status: 'pending',
          total_items: 4,
          pending_items: 4,
          completed_items: 0,
          failed_items: 0,
          execution_mode: 'interactive',
        });
      }

      if (url.pathname === '/api/ai/runs/run-active-batch/items') {
        return jsonResponse({
          items: [
            {
              id: 'item-1',
              run_id: 'run-active-batch',
              job_id: 'job-uuid-001',
              position: 1,
              status: 'completed',
              error_message: null,
            },
          ],
        });
      }

      if (url.pathname === '/api/leads') {
        return jsonResponse({
          items: [],
          total: 2,
          page: 1,
          page_size: 1,
          counts_by_status: { pending_review: 2, promoted: 0, dismissed: 0 },
          auto_promote_high_confidence_leads: false,
        });
      }

      return jsonResponse({});
    });

    renderAiLeadsWorkspace({ pollIntervalMs: 60_000 });

    // Wait for KPIs & runs to render
    expect(await screen.findByText('120')).toBeInTheDocument();
    expect(screen.getByText('380')).toBeInTheDocument();
    expect(screen.getByText('Batch API')).toBeInTheDocument();

    // STRICT Quiet Health assertions: zero defensive lockout copy
    expect(
      screen.queryByText(/I have reviewed current runs/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText(/AI overview read status/i),
    ).not.toBeInTheDocument();

    // Provider batch ID and Prefect link are tucked inside collapsed Technical Details
    expect(screen.queryByText('msgbatch_01XYZ')).not.toBeInTheDocument();
    const techButtons = screen.getAllByRole('button', {
      name: /Technical Details/i,
    });
    await user.click(techButtons[0]);
    expect(await screen.findByText('msgbatch_01XYZ')).toBeInTheDocument();
    const prefectLink = screen.getByRole('link', { name: /Open in Prefect/i });
    expect(prefectLink).toHaveAttribute(
      'href',
      'http://prefect.local/runs/flow-run/pf-flow-101',
    );

    // Preview Scope
    await user.click(screen.getByRole('button', { name: /Preview Scope/i }));
    expect(await screen.findByText(/48/)).toBeInTheDocument();

    // Toggle Batch API (50% Cost) and Launch Run
    await user.click(
      screen.getByRole('button', { name: /Batch API \(50% Cost\)/i }),
    );
    await user.click(screen.getByRole('button', { name: /Launch Run/i }));

    await waitFor(() => expect(launchPayloads).toHaveLength(1));
    expect(launchPayloads[0]).toMatchObject({
      execution_mode: 'batch',
      limit: 100,
      all_pending_acknowledged: true,
    });

    // Stop active run & Retry Failed run
    await user.click(screen.getByRole('button', { name: /^Stop$/i }));
    await waitFor(() => expect(stoppedRunIds).toEqual(['run-active-batch']));

    await user.click(screen.getByRole('button', { name: /Retry Failed/i }));
    await waitFor(() => expect(retriedRunIds).toEqual(['run-failed-1']));
  });

  it('auto-stops polling once active job runs finish', async () => {
    let runFetchCount = 0;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = new URL(
        typeof input === 'string' ? input : input.toString(),
        'http://localhost',
      );
      if (url.pathname === '/api/ai/overview') {
        return jsonResponse({
          total_jobs: 10,
          enriched_jobs: runFetchCount >= 2 ? 10 : 5,
          pending_jobs: runFetchCount >= 2 ? 0 : 5,
          running_runs: runFetchCount >= 2 ? 0 : 1,
          active_runs: runFetchCount >= 2 ? 0 : 1,
          failed_jobs: 0,
          failed_items: 0,
        });
      }
      if (url.pathname === '/api/ai/pending/filter-options') {
        return jsonResponse({ sources: [] });
      }
      if (url.pathname === '/api/ai/runs') {
        runFetchCount += 1;
        return jsonResponse({
          runs: [
            {
              id: 'run-poll-1',
              status: runFetchCount >= 2 ? 'completed' : 'running',
              total_items: 5,
              pending_items: runFetchCount >= 2 ? 0 : 2,
              completed_items: runFetchCount >= 2 ? 5 : 3,
              failed_items: 0,
              execution_mode: 'interactive',
            },
          ],
        });
      }
      if (url.pathname === '/api/leads') {
        return jsonResponse({
          items: [],
          total: 0,
          page: 1,
          page_size: 1,
          counts_by_status: { pending_review: 0, promoted: 0, dismissed: 0 },
          auto_promote_high_confidence_leads: false,
        });
      }
      return jsonResponse({});
    });

    renderAiLeadsWorkspace({ pollIntervalMs: 40 });

    // Wait for run to transition from running -> completed
    expect(await screen.findByText('Completed')).toBeInTheDocument();
    const countAfterCompleted = runFetchCount;

    // Wait >3 poll intervals and confirm polling stopped
    await new Promise((resolve) => setTimeout(resolve, 160));
    expect(runFetchCount).toBe(countAfterCompleted);
  });

  it('launches Canonical Employer AI batch run with execution_mode, web search, and retry-failed', async () => {
    const user = userEvent.setup();
    const companyRunPayloads: Array<Record<string, unknown>> = [];
    const retriedIds: string[] = [];

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(
        typeof input === 'string' ? input : input.toString(),
        'http://localhost',
      );
      const method = (init?.method || 'GET').toUpperCase();

      if (url.pathname === '/api/capabilities') {
        return jsonResponse({
          ai: {
            companies: {
              available: true,
              is_ready: true,
              web_search: { available: true, reason: null },
            },
          },
        });
      }

      if (url.pathname === '/api/companies/enrichment-runs/current') {
        return jsonResponse({
          id: 'comp-run-1',
          status: 'completed_with_failures',
          total_items: 10,
          pending_items: 0,
          completed_items: 8,
          failed_items: 2,
          mode: 'generate_missing',
          requested_limit: 10,
          web_search_enabled: true,
          execution_mode: 'interactive',
          provider_batch_id: null,
          prefect_flow_run_id: 'pf-comp-1',
          prefect_ui_url: 'http://prefect.local/runs/flow-run/pf-comp-1',
        });
      }

      if (url.pathname === '/api/companies/enrichment-runs' && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as Record<
          string,
          unknown
        >;
        companyRunPayloads.push(body);
        return jsonResponse({
          id: 'comp-run-2',
          status: 'completed',
          total_items: 40,
          pending_items: 0,
          completed_items: 40,
          failed_items: 0,
          mode: body.mode,
          requested_limit: body.requested_limit,
          web_search_enabled: body.web_search_enabled,
          execution_mode: body.execution_mode,
        });
      }

      if (
        url.pathname === '/api/companies/enrichment-runs/comp-run-1/retry-failed' &&
        method === 'POST'
      ) {
        retriedIds.push('comp-run-1');
        return jsonResponse({
          id: 'comp-run-retry',
          status: 'completed',
          total_items: 2,
          pending_items: 0,
          completed_items: 2,
          failed_items: 0,
          mode: 'generate_missing',
          requested_limit: 2,
          web_search_enabled: true,
          execution_mode: 'interactive',
        });
      }

      if (url.pathname === '/api/leads') {
        return jsonResponse({
          items: [],
          total: 0,
          page: 1,
          page_size: 1,
          counts_by_status: { pending_review: 0, promoted: 0, dismissed: 0 },
          auto_promote_high_confidence_leads: false,
        });
      }

      return jsonResponse({});
    });

    renderAiLeadsWorkspace({ initialTab: 'employers', pollIntervalMs: 60_000 });

    expect(await screen.findByText('8 / 10 completed')).toBeInTheDocument();

    // Retry Failed on existing failed run
    await user.click(screen.getByRole('button', { name: /Retry Failed/i }));
    await waitFor(() => expect(retriedIds).toEqual(['comp-run-1']));

    // Configure Batch API + Web Search + Limit 40 and launch
    await user.click(
      screen.getByRole('button', { name: /Batch API \(50% Cost\)/i }),
    );
    const limitInput = screen.getByLabelText(/Requested Limit/i);
    await user.clear(limitInput);
    await user.type(limitInput, '40');
    await user.click(screen.getByRole('switch', { name: /Enable Web Search/i }));
    await user.click(
      screen.getByRole('button', { name: /Launch Employer Enrichment/i }),
    );

    await waitFor(() => expect(companyRunPayloads).toHaveLength(1));
    expect(companyRunPayloads[0]).toEqual({
      execution_mode: 'batch',
      mode: 'generate_missing',
      requested_limit: 40,
      web_search_enabled: true,
      regenerate_confirmed: false,
    });
  });

  it('triages LinkedIn Leads: displays evidence, toggles auto-promote, promotes ONLY modified fields in Review Sheet, and supports 1-click Promote/Dismiss', async () => {
    const user = userEvent.setup();
    const leads = makeSampleLeads();
    const settingsPutPayloads: Array<Record<string, unknown>> = [];
    const promoteCalls: Array<{ id: string; body: Record<string, unknown> }> = [];
    const dismissCalls: string[] = [];
    let autoPromoteSetting = false;

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(
        typeof input === 'string' ? input : input.toString(),
        'http://localhost',
      );
      const method = (init?.method || 'GET').toUpperCase();

      if (url.pathname === '/api/settings/ai' && method === 'GET') {
        return jsonResponse({
          persisted_config: {
            auto_promote_high_confidence_leads: autoPromoteSetting,
          },
          effective_config: {
            auto_promote_high_confidence_leads: autoPromoteSetting,
          },
        });
      }

      if (url.pathname === '/api/settings/ai' && method === 'PUT') {
        const body = JSON.parse(String(init?.body || '{}')) as Record<
          string,
          unknown
        >;
        settingsPutPayloads.push(body);
        autoPromoteSetting = Boolean(body.auto_promote_high_confidence_leads);
        return jsonResponse({
          persisted_config: {
            auto_promote_high_confidence_leads: autoPromoteSetting,
          },
          effective_config: {
            auto_promote_high_confidence_leads: autoPromoteSetting,
          },
        });
      }

      if (url.pathname === '/api/leads') {
        const status = url.searchParams.get('status') || 'pending_review';
        const filtered = leads.filter((l) => l.status === status);
        return jsonResponse({
          items: filtered,
          total: filtered.length,
          page: 1,
          page_size: 20,
          counts_by_status: {
            pending_review: 2,
            promoted: 1,
            dismissed: 0,
          },
          auto_promote_high_confidence_leads: autoPromoteSetting,
        });
      }

      if (url.pathname === '/api/companies') {
        return jsonResponse({
          items: [
            {
              id: 'comp-acme-uuid',
              name: 'Acme Cloud HK',
              canonical_employer_id: 'ce-acme-cloud',
              canonical_employer_name: 'Acme Cloud',
              employer_kind: 'direct',
              location: 'Central, Hong Kong',
            },
          ],
          total: 1,
        });
      }

      if (url.pathname.endsWith('/promote') && method === 'POST') {
        const leadId = url.pathname.split('/')[3];
        const body = JSON.parse(String(init?.body || '{}')) as Record<
          string,
          unknown
        >;
        promoteCalls.push({ id: leadId, body });
        return jsonResponse({
          already_promoted: false,
          operator_authored_fields: Object.keys(body),
          lead: { ...leads[0], id: leadId, status: 'promoted' },
          job: { id: 'job-new-1', title: body.title ?? leads[0].title },
        });
      }

      if (url.pathname.endsWith('/dismiss') && method === 'POST') {
        const leadId = url.pathname.split('/')[3];
        dismissCalls.push(leadId);
        return jsonResponse({
          lead: { ...leads[1], id: leadId, status: 'dismissed' },
        });
      }

      return jsonResponse({});
    });

    renderAiLeadsWorkspace({ initialTab: 'leads' });

    // Verify cards render role, confidence, employer kind, country, salary, and Hiring Contact Evidence
    expect(
      await screen.findByText('Senior Backend Engineer'),
    ).toBeInTheDocument();
    expect(screen.getByText('92%')).toBeInTheDocument();
    expect(screen.getByText('Direct')).toBeInTheDocument();
    expect(screen.getByText('Agency')).toBeInTheDocument();
    expect(screen.getByText('Grace Wong')).toBeInTheDocument();
    expect(
      screen.getByText(/DM Grace or email jobs@acmecloud.hk/i),
    ).toBeInTheDocument();

    // Auto-promote switch defaults to false, toggle sends PUT /api/settings/ai
    const autoPromoteSwitch = screen.getByRole('switch', {
      name: /Auto-Promote High-Confidence Leads/i,
    });
    expect(autoPromoteSwitch).toHaveAttribute('aria-checked', 'false');
    await user.click(autoPromoteSwitch);
    await waitFor(() =>
      expect(settingsPutPayloads).toEqual([
        { auto_promote_high_confidence_leads: true },
      ]),
    );

    // Open Review & Match Sheet for Lead 1, edit ONLY title + match employer
    const reviewButtons = screen.getAllByRole('button', {
      name: /Review & Match/i,
    });
    await user.click(reviewButtons[0]);

    const dialog = await screen.findByRole('dialog');
    const titleInput = within(dialog).getByLabelText(/Role Title/i);
    await user.clear(titleInput);
    await user.type(titleInput, 'Staff Backend Engineer');

    // Match employer search
    const employerSearchInput = within(dialog).getByLabelText(/Match Employer/i);
    await user.type(employerSearchInput, 'Acme');
    const matchOption = await within(dialog).findByRole('button', {
      name: /Acme Cloud/i,
    });
    await user.click(matchOption);

    await user.click(
      within(dialog).getByRole('button', { name: /Promote to Jobs/i }),
    );

    // Verify ONLY operator-modified fields were sent! Untouched fields (salary_range, location, description, etc.) MUST NOT be sent.
    await waitFor(() => expect(promoteCalls).toHaveLength(1));
    expect(promoteCalls[0]).toEqual({
      id: 'lead-1',
      body: {
        title: 'Staff Backend Engineer',
        matched_company_id: 'comp-acme-uuid',
        matched_canonical_employer_id: 'ce-acme-cloud',
      },
    });
    expect(promoteCalls[0].body).not.toHaveProperty('salary_range');
    expect(promoteCalls[0].body).not.toHaveProperty('description');
    expect(promoteCalls[0].body).not.toHaveProperty('location');

    // 1-click Promote on Lead 2 sends empty overrides object
    const quickPromoteButtons = screen.getAllByRole('button', {
      name: /^Promote$/i,
    });
    await user.click(quickPromoteButtons[1]);
    await waitFor(() => expect(promoteCalls).toHaveLength(2));
    expect(promoteCalls[1]).toEqual({ id: 'lead-2', body: {} });

    // 1-click Dismiss on Lead 2
    const dismissButtons = screen.getAllByRole('button', {
      name: /^Dismiss$/i,
    });
    await user.click(dismissButtons[1]);
    await waitFor(() => expect(dismissCalls).toEqual(['lead-2']));
  });

  it('preserves full AiSettingsResponse in [settings, ai] cache, supports Lead Inbox pagination, canonical-only match clearing, discovery triage, and manual post import', async () => {
    const user = userEvent.setup();
    const leadsPagesRequested: Array<{ status: string; page: string }> = [];
    const triagePayloads: Array<Record<string, unknown>> = [];
    const ingestPayloads: Array<Record<string, unknown>> = [];
    const promoteCalls: Array<{ id: string; body: Record<string, unknown> }> =
      [];

    const canonicalOnlyLead = {
      ...makeSampleLeads()[0],
      id: 'lead-canonical-only',
      title: 'Principal Infrastructure Engineer',
      matched_company_id: null,
      matched_canonical_employer_id: 'ce-canonical-only',
      matched_employer_name: 'Harbour Cloud Group',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = new URL(
        typeof input === 'string' ? input : input.toString(),
        'http://localhost',
      );
      const method = (init?.method || 'GET').toUpperCase();

      if (url.pathname === '/api/settings/ai' && method === 'GET') {
        return jsonResponse({
          persisted_config: {
            llm_provider: 'anthropic',
            auto_promote_high_confidence_leads: false,
          },
          effective_config: {
            llm_provider: 'anthropic',
            auto_promote_high_confidence_leads: false,
          },
          runtime_status: { is_ready: true },
        });
      }

      if (url.pathname === '/api/settings/ai' && method === 'PUT') {
        const body = JSON.parse(String(init?.body || '{}')) as Record<
          string,
          unknown
        >;
        return jsonResponse({
          persisted_config: {
            llm_provider: 'anthropic',
            auto_promote_high_confidence_leads: Boolean(
              body.auto_promote_high_confidence_leads,
            ),
          },
          effective_config: {
            llm_provider: 'anthropic',
            auto_promote_high_confidence_leads: Boolean(
              body.auto_promote_high_confidence_leads,
            ),
          },
          runtime_status: { is_ready: true },
        });
      }

      if (url.pathname === '/api/leads/providers' && method === 'GET') {
        return jsonResponse({
          configured_providers: ['serper'],
          default_provider: 'serper',
          providers: {
            serper: { configured: true, env_var: 'SERPER_API_KEY' },
            brave: { configured: false, env_var: 'BRAVE_SEARCH_API_KEY' },
            apify: { configured: false, env_var: 'APIFY_API_TOKEN' },
          },
          linkedin_live_browser: { available: true, status: 'live' },
          manual_ingest_available: true,
        });
      }

      if (url.pathname === '/api/leads/triage' && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as Record<
          string,
          unknown
        >;
        triagePayloads.push(body);
        return jsonResponse({
          status: 'completed',
          triggered: false,
          execution: 'inline',
          provider: body.provider ?? 'serper',
          leads_created: 3,
          auto_promoted_count: 1,
        });
      }

      if (url.pathname === '/api/leads/ingest-posts' && method === 'POST') {
        const body = JSON.parse(String(init?.body || '{}')) as Record<
          string,
          unknown
        >;
        ingestPayloads.push(body);
        return jsonResponse({
          ingested_count: 1,
          duplicate_count: 0,
          skipped: [],
          post_ids: ['post-manual-1'],
          triage_results: [{ leads_created: 2, auto_promoted_count: 0 }],
          leads_created: 2,
          auto_promoted_count: 0,
        });
      }

      if (url.pathname === '/api/leads' && method === 'GET') {
        const status = url.searchParams.get('status') || 'pending_review';
        const page = url.searchParams.get('page') || '1';
        leadsPagesRequested.push({ status, page });
        return jsonResponse({
          items:
            page === '2'
              ? [{ ...canonicalOnlyLead, id: 'lead-page-2', title: 'Page Two Lead' }]
              : [canonicalOnlyLead],
          total: status === 'pending_review' ? 45 : 1,
          page: Number(page),
          page_size: 20,
          counts_by_status: {
            pending_review: 45,
            promoted: 1,
            dismissed: 0,
          },
          auto_promote_high_confidence_leads: false,
        });
      }

      if (url.pathname === '/api/companies') {
        return jsonResponse({
          items: [
            {
              id: 'comp-standalone-1',
              name: 'Standalone Startup',
              canonical_employer_id: null,
              employer_kind: 'direct',
            },
          ],
          total: 1,
        });
      }

      if (url.pathname.endsWith('/promote') && method === 'POST') {
        const leadId = url.pathname.split('/')[3];
        const body = JSON.parse(String(init?.body || '{}')) as Record<
          string,
          unknown
        >;
        promoteCalls.push({ id: leadId, body });
        return jsonResponse({
          already_promoted: false,
          operator_authored_fields: Object.keys(body),
          lead: { ...canonicalOnlyLead, id: leadId, status: 'promoted' },
          job: { id: 'job-new-2', title: canonicalOnlyLead.title },
        });
      }

      return jsonResponse({});
    });

    const { queryClient } = renderAiLeadsWorkspace({ initialTab: 'leads' });

    expect(
      await screen.findByText('Principal Infrastructure Engineer'),
    ).toBeInTheDocument();

    // Provider badges from GET /api/leads/providers render cleanly
    expect(await screen.findByText(/Serper: Configured/i)).toBeInTheDocument();
    expect(screen.getByText('Live Browser Ready')).toBeInTheDocument();

    // Toggle Auto-Promote -> ['settings', 'ai'] cache stores full AiSettingsResponse object (NOT boolean)
    const autoPromoteSwitch = screen.getByRole('switch', {
      name: /Auto-Promote High-Confidence Leads/i,
    });
    await user.click(autoPromoteSwitch);
    await waitFor(() => {
      const cached = queryClient.getQueryData(['settings', 'ai']);
      expect(typeof cached).toBe('object');
      expect(cached).toMatchObject({
        effective_config: {
          llm_provider: 'anthropic',
          auto_promote_high_confidence_leads: true,
        },
      });
    });

    // Review Sheet shows Matched banner & Clear match button when only matched_canonical_employer_id is set
    await user.click(screen.getByRole('button', { name: /Review & Match/i }));
    const reviewDialog = await screen.findByRole('dialog');
    expect(
      within(reviewDialog).getByText(/Matched: Harbour Cloud Group/i),
    ).toBeInTheDocument();
    expect(
      within(reviewDialog).getByRole('button', { name: /Clear match/i }),
    ).toBeInTheDocument();

    // Picking a company with canonical_employer_id: null clears matched_canonical_employer_id to null
    await user.type(
      within(reviewDialog).getByLabelText(/Match Employer/i),
      'Standalone',
    );
    await user.click(
      await within(reviewDialog).findByRole('button', {
        name: /Standalone Startup/i,
      }),
    );
    await user.click(
      within(reviewDialog).getByRole('button', { name: /Promote to Jobs/i }),
    );
    await waitFor(() => expect(promoteCalls).toHaveLength(1));
    expect(promoteCalls[0].body).toEqual({
      matched_company_id: 'comp-standalone-1',
      matched_canonical_employer_id: null,
    });

    // Pagination: Page 1 of 3 -> Next loads page 2 -> switching status resets to page 1
    expect(screen.getByText(/Page 1 of 3 \(45 total\)/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Next$/i }));
    expect(await screen.findByText('Page Two Lead')).toBeInTheDocument();
    expect(leadsPagesRequested).toContainEqual({
      status: 'pending_review',
      page: '2',
    });

    await user.click(screen.getByRole('button', { name: /Promoted/i }));
    await waitFor(() =>
      expect(leadsPagesRequested).toContainEqual({
        status: 'promoted',
        page: '1',
      }),
    );

    // Discover & Triage Posts calls POST /api/leads/triage
    await user.type(
      screen.getByLabelText(/Discovery Query/i),
      'hiring platform engineer HK',
    );
    await user.selectOptions(
      screen.getByLabelText(/Discovery Provider/i),
      'serper',
    );
    await user.click(
      screen.getByRole('button', { name: /Discover & Triage Posts/i }),
    );
    await waitFor(() => expect(triagePayloads).toHaveLength(1));
    expect(triagePayloads[0]).toEqual({
      queries: ['hiring platform engineer HK'],
      provider: 'serper',
      include_pending: true,
    });
    expect(
      await screen.findByText(/3 leads extracted, 1 auto-promoted/i),
    ).toBeInTheDocument();

    // Import Post modal calls POST /api/leads/ingest-posts
    await user.click(screen.getByRole('button', { name: /Import Post/i }));
    const importDialog = await screen.findByRole('dialog');
    await user.type(
      within(importDialog).getByLabelText(/LinkedIn Post URL/i),
      'https://www.linkedin.com/posts/grace-hiring-123',
    );
    await user.type(
      within(importDialog).getByLabelText(/Hiring Post Text/i),
      'Hiring Staff Go Engineer in HK, 80k HKD/mo.',
    );
    await user.type(
      within(importDialog).getByLabelText(/Author Name/i),
      'Grace Wong',
    );
    await user.click(
      within(importDialog).getByRole('button', {
        name: /Import & Extract Leads/i,
      }),
    );
    await waitFor(() => expect(ingestPayloads).toHaveLength(1));
    expect(ingestPayloads[0]).toEqual({
      posts: [
        {
          post_url: 'https://www.linkedin.com/posts/grace-hiring-123',
          raw_text: 'Hiring Staff Go Engineer in HK, 80k HKD/mo.',
          author_name: 'Grace Wong',
          author_headline: null,
        },
      ],
      run_triage: true,
    });
    expect(
      await screen.findByText(/Imported 1 post.*2 leads extracted/i),
    ).toBeInTheDocument();
  });
});
