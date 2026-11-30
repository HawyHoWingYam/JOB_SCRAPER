import { useState } from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import productFixture from '../fixtures/job_intelligence_product_surfaces.json';
import JobDetailModal from './JobDetailModal';

function recommendationEnvelope(payload, jobId = 'job-1') {
  return payload && Object.hasOwn(payload, 'recommendations')
    ? { source_job_id: jobId, result_source: 'similarity', ...payload }
    : payload;
}

function mockJsonResponse(payload, jobId = 'job-1') {
  return Promise.resolve({
    ok: true,
    json: async () => recommendationEnvelope(payload, jobId),
  });
}

function createJobPayload(overrides = {}) {
  return {
    // Compose real product fields with this test's requested opaque identity.
    ...productFixture.job_detail,
    id: 'job-1',
    job_id: 'platform-engineer-123',
    title: 'Senior Platform Engineer',
    company_name: 'Acme Health',
    company_ai_description: 'AI generated company blurb.',
    location: 'Hong Kong',
    salary_range: 'HK$40k - HK$60k',
    employment_type: 'Full-time',
    skills: ['Python', 'FastAPI'],
    ai_summary: 'Builds internal platform services and backend APIs.',
    ai_enriched_at: '2026-04-15T12:34:56Z',
    source_classification_name: 'Information & Communication Technology',
    source_subclassification_name: 'Platform Engineering',
    source_classification_paths: [
      {
        id: '10000000-0000-0000-0000-000000000001',
        source_site: 'jobsdb',
        source_order: 0,
        nodes: [
          {
            source_position: 0,
            native_depth: 0,
            source_classification_id: 'jobsdb:6281',
            native_id: '6281',
            label: 'Information & Communication Technology',
          },
        ],
        is_primary: false,
        primary_basis: null,
        provenance: { method: 'jobsdb-listing-payload' },
      },
    ],
    employment_types: [
      { code: 'full_time', label: 'Full-time', sort_order: 1 },
    ],
    source_employment_labels: [
      {
        id: '20000000-0000-0000-0000-000000000001',
        source_site: 'jobsdb',
        source_order: 0,
        raw_code: null,
        raw_label: 'Full-time',
        normalized_lookup_key: 'full-time',
        mapped_type_code: 'full_time',
        mapping_id: 'jobsdb-label-v1:full-time',
        provenance: { method: 'jobsdb-listing-payload' },
      },
    ],
    experience_level: 'mid_level',
    experience_min_years: 3,
    experience_max_years: 5,
    experience_summary: 'Typically seeks 3-5 years of backend platform experience.',
    experience_evidence: ['3-5 years of relevant experience preferred.'],
    description: '<p>Build APIs</p>',
    posted_date: '2026-04-14T00:00:00Z',
    expiry_date: '2026-05-01T00:00:00Z',
    is_expired: false,
    ...overrides,
  };
}

function createSkillState(overrides = {}) {
  return {
    ...productFixture.job_detail.skill_state,
    skills: [],
    ...overrides,
  };
}

function navigationReads(handler = null) {
  globalThis.fetch = vi.fn((input, init = {}) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    const intercepted = handler?.(path, init);
    if (intercepted) return intercepted;
    if (path === '/api/jobs/filters') return mockJsonResponse(productFixture.job_filters);
    const id = path.split('/')[3];
    if (path.endsWith('/similar')) {
      const next = id === 'job-1' ? 'job-2' : 'job-3';
      return mockJsonResponse({ source_job_id: id, result_source: 'similarity', recommendations: [{
        id: next, title: `Role ${next}`, company_name: 'Navigation Company', combined_score: 0.75,
      }] });
    }
    return mockJsonResponse(createJobPayload({ id, title: `Role ${id}` }));
  });
}

function deferredRead() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = (payload) => resolvePromise({ ok: true, json: async () => recommendationEnvelope(payload) });
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function renderModalWithPayload(payload) {
  globalThis.fetch = vi.fn(input => mockJsonResponse(String(input).endsWith('/similar')
    ? { source_job_id: payload.id, recommendations: [] } : payload));

  render(
    <JobDetailModal
      jobId={payload.id}
      apiUrl="http://localhost:8000"
      onClose={vi.fn()}
    />,
  );
}

function renderModalWithDetailAndRecommendations(payload, recommendations, resultSource = 'similarity') {
  globalThis.fetch = vi.fn((input) => {
    const url = new URL(String(input), 'http://localhost');

    if (url.pathname === '/api/jobs/job-1') {
      return mockJsonResponse(payload);
    }

    if (url.pathname === '/api/jobs/job-1/similar') {
      return mockJsonResponse({
        source_job_id: payload.id,
        result_source: resultSource,
        recommendations,
      });
    }

    return Promise.reject(new Error(`Unhandled fetch: ${url.pathname}`));
  });

  render(
    <JobDetailModal
      jobId="job-1"
      apiUrl="http://localhost:8000"
      onClose={vi.fn()}
    />,
  );
}

describe('JobDetailModal', () => {
  it('returns one hop at a time and closes the session to its original keyboard opener', async () => {
    navigationReads();
    const user = userEvent.setup();
    function Harness() {
      const [open, setOpen] = useState(false);
      return <><button onClick={() => setOpen(true)}>Open original</button>{open && (
        <JobDetailModal jobId="job-1" apiUrl="http://localhost" onClose={() => setOpen(false)} />
      )}</>;
    }
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open original' });
    opener.focus();
    await user.keyboard('{Enter}');
    for (const id of ['job-2', 'job-3']) {
      await user.click(await screen.findByRole('button', { name: `View details for Role ${id} at Navigation Company` }));
      expect(await screen.findByRole('dialog', { name: `Role ${id}` })).toBeInTheDocument();
      expect(screen.getAllByRole('dialog')).toHaveLength(1);
    }
    await user.click(screen.getByRole('button', { name: 'Back to Role job-2' }));
    expect(await screen.findByRole('dialog', { name: 'Role job-2' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'View details for Role job-3 at Navigation Company' })).toHaveFocus());
    await user.click(screen.getByRole('button', { name: 'Back to Role job-1' }));
    expect(await screen.findByRole('dialog', { name: 'Role job-1' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'View details for Role job-2 at Navigation Company' }));
    await screen.findByRole('dialog', { name: 'Role job-2' });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it.each(['success', 'failure'])('cancels both obsolete target reads and ignores late %s during a current Back read', async (outcome) => {
    const targetDetail = deferredRead();
    const targetRelated = deferredRead();
    const returnedDetail = deferredRead();
    const targetSignals = [];
    let originalReads = 0;
    navigationReads((path, init) => {
      if (path === '/api/jobs/job-1' && ++originalReads > 1) return returnedDetail.promise;
      if (path.startsWith('/api/jobs/job-2')) {
        targetSignals.push(init.signal);
        return path.endsWith('/similar') ? targetRelated.promise : targetDetail.promise;
      }
    });
    const user = userEvent.setup();
    render(<JobDetailModal jobId="job-1" apiUrl="http://localhost" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'View details for Role job-2 at Navigation Company' }));
    expect(screen.getByRole('status')).toHaveTextContent('Loading job details');
    expect(screen.queryByText('Builds internal platform services and backend APIs.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close job details' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Back to Role job-1' }));
    expect(targetSignals).toHaveLength(2);
    expect(targetSignals.every((signal) => signal.aborted)).toBe(true);
    await act(async () => {
      if (outcome === 'success') {
        targetDetail.resolve(createJobPayload({ title: 'Obsolete target' }));
        targetRelated.resolve({ recommendations: [{ id: 'old', title: 'Obsolete suggestion' }] });
      } else {
        targetDetail.reject(new Error('Obsolete detail failure'));
        targetRelated.reject(new Error('Obsolete related failure'));
      }
    });
    expect(screen.getByRole('status')).toHaveTextContent('Loading job details');
    expect(screen.queryByText(/Obsolete/)).not.toBeInTheDocument();
    await act(async () => returnedDetail.resolve(createJobPayload({ title: 'Current original' })));
    expect(await screen.findByRole('dialog', { name: 'Current original' })).toBeInTheDocument();
  });

  it.each([404, 503])('shows current target failure %s with Back and an explicit complete retry', async (status) => {
    let targetReads = 0;
    let relatedReads = 0;
    navigationReads((path) => {
      if (path === '/api/jobs/job-2' && ++targetReads === 1) {
        return Promise.resolve({ ok: false, status, json: async () => ({ detail: 'Detail temporarily unavailable' }) });
      }
      if (path === '/api/jobs/job-2/similar') {
        relatedReads += 1;
        return relatedReads === 1
          ? Promise.reject(new Error('Related temporarily unavailable'))
          : mockJsonResponse({ recommendations: [] }, 'job-2');
      }
    });
    const user = userEvent.setup();
    render(<JobDetailModal jobId="job-1" apiUrl="http://localhost" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'View details for Role job-2 at Navigation Company' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(status === 404 ? 'Job not found' : 'Detail temporarily unavailable');
    expect(screen.getByRole('button', { name: 'Back to Role job-1' })).toBeEnabled();
    expect(screen.queryByRole('heading', { name: 'Role job-1' })).not.toBeInTheDocument();
    expect(targetReads).toBe(1);
    await user.click(screen.getByRole('button', { name: 'Retry job details' }));
    expect(await screen.findByRole('dialog', { name: 'Role job-2' })).toBeInTheDocument();
    expect(await screen.findByText('No related jobs available')).toBeInTheDocument();
    expect(relatedReads).toBe(2);
    expect(targetReads).toBe(2);
    expect(globalThis.fetch.mock.calls.every(([, init]) => !init.method || init.method === 'GET')).toBe(true);
  });

  it('resets navigation when its owner selects a new root and cancels new reads on unmount', async () => {
    const pending = [];
    navigationReads((path, init) => {
      if (path.startsWith('/api/jobs/job-2') || path.startsWith('/api/jobs/replacement')) {
        const read = deferredRead();
        pending.push({ ...read, signal: init.signal });
        return read.promise;
      }
    });
    const user = userEvent.setup();
    const view = render(<JobDetailModal jobId="job-1" apiUrl="http://localhost" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'View details for Role job-2 at Navigation Company' }));
    view.rerender(<JobDetailModal jobId="replacement" apiUrl="http://localhost" onClose={vi.fn()} />);
    expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument();
    expect(pending.slice(0, 2).every((read) => read.signal.aborted)).toBe(true);
    await act(async () => {
      pending[0].resolve(createJobPayload({ title: 'Obsolete root target' }));
      pending[1].resolve({ recommendations: [] });
    });
    expect(screen.getByRole('status')).toHaveTextContent('Loading job details');
    expect(screen.queryByText('Obsolete root target')).not.toBeInTheDocument();
    view.unmount();
    expect(pending).toHaveLength(4);
    expect(pending.every((read) => read.signal.aborted)).toBe(true);
    await act(async () => {
      pending[2].resolve(createJobPayload({ title: 'Unmounted result' }));
      pending[3].resolve({ recommendations: [] });
    });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('bounds hanging target reads and returns safely after both deadlines', async () => {
    const signals = [];
    navigationReads((path, init) => {
      if (!path.startsWith('/api/jobs/job-2')) return null;
      signals.push(init.signal);
      return new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
      });
    });
    const view = render(<JobDetailModal jobId="job-1" apiUrl="http://localhost" onClose={vi.fn()} />);
    await screen.findByRole('button', { name: 'View details for Role job-2 at Navigation Company' });
    vi.useFakeTimers();
    try {
      await act(async () => screen.getByRole('button', { name: 'View details for Role job-2 at Navigation Company' }).click());
      await act(async () => vi.advanceTimersByTimeAsync(10000));
      expect(screen.getByRole('status')).toHaveTextContent('Loading job details');
      expect(signals[1].aborted).toBe(true);
      await act(async () => vi.advanceTimersByTimeAsync(5000));
      expect(screen.getByRole('alert')).toHaveTextContent('Request timed out after 15000 ms');
      expect(signals[0].aborted).toBe(true);
      await act(async () => screen.getByRole('button', { name: 'Back to Role job-1' }).click());
      expect(screen.getByRole('dialog', { name: 'Role job-1' })).toBeInTheDocument();
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });

  it('edits the current related Manual Job while guarding its draft from Back navigation', async () => {
    let patch;
    navigationReads((path, init) => {
      if (path === '/api/jobs/job-2') return mockJsonResponse(createJobPayload({ id: 'job-2', title: 'Related Manual', origin: 'manual_entry', manual_editable: true }));
      if (path === '/api/jobs/manual/job-2') {
        patch = { method: init.method, body: JSON.parse(init.body) };
        return mockJsonResponse(createJobPayload({ id: 'job-2', title: patch.body.title, origin: 'manual_entry', manual_editable: true }));
      }
    });
    const user = userEvent.setup();
    render(<JobDetailModal jobId="job-1" apiUrl="http://localhost" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'View details for Role job-2 at Navigation Company' }));
    await user.click(await screen.findByRole('button', { name: 'Edit Manual Job' }));
    const title = screen.getByRole('textbox', { name: /Job Title/ });
    expect(title).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Back to Role job-1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'View details for Role job-3 at Navigation Company' })).toBeDisabled();
    await user.clear(title);
    await user.type(title, 'Updated related Manual');
    await user.click(screen.getByRole('button', { name: 'Save Job' }));
    expect(await screen.findByRole('dialog', { name: 'Updated related Manual' })).toBeInTheDocument();
    expect(patch).toMatchObject({ method: 'PATCH', body: { title: 'Updated related Manual' } });
    expect(screen.getByRole('button', { name: 'Edit Manual Job' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Back to Role job-1' })).toBeEnabled();
  });

  it('keeps the operator in a returned Manual form when delayed recommendations finish', async () => {
    const returnedRelated = deferredRead();
    let relatedReads = 0;
    navigationReads((path) => {
      if (path === '/api/jobs/job-1') return mockJsonResponse(createJobPayload({ id: 'job-1', title: 'Original Manual', origin: 'manual_entry', manual_editable: true }));
      if (path === '/api/jobs/job-1/similar' && ++relatedReads > 1) return returnedRelated.promise;
    });
    const user = userEvent.setup();
    render(<JobDetailModal jobId="job-1" apiUrl="http://localhost" onClose={vi.fn()} />);
    await user.click(await screen.findByRole('button', { name: 'View details for Role job-2 at Navigation Company' }));
    await screen.findByRole('dialog', { name: 'Role job-2' });
    await user.click(screen.getByRole('button', { name: 'Back to Original Manual' }));
    await user.click(await screen.findByRole('button', { name: 'Edit Manual Job' }));
    const title = screen.getByRole('textbox', { name: /Job Title/ });
    expect(title).toHaveFocus();
    await act(async () => returnedRelated.resolve({ recommendations: [] }));
    expect(title).toHaveFocus();
  });

  it.each(['503', 'timeout'])('retries a recommendation-only %s failure without abandoning an edit draft', async (failure) => {
    let detailReads = 0;
    let relatedReads = 0;
    navigationReads((path, init) => {
      if (path === '/api/jobs/job-2') {
        detailReads += 1;
        return mockJsonResponse(createJobPayload({ id: 'job-2', title: 'Target Manual', origin: 'manual_entry', manual_editable: true }));
      }
      if (path === '/api/jobs/job-2/similar') {
        if (++relatedReads > 1) return mockJsonResponse({ recommendations: [] }, 'job-2');
        if (failure === '503') return Promise.resolve({ ok: false, status: 503, json: async () => ({ detail: 'Recommendations temporarily unavailable' }) });
        return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError'))));
      }
    });
    const view = render(<JobDetailModal jobId="job-1" apiUrl="http://localhost" onClose={vi.fn()} />);
    const action = await screen.findByRole('button', { name: 'View details for Role job-2 at Navigation Company' });
    vi.useFakeTimers();
    try {
      await act(async () => action.click());
      if (failure === 'timeout') await act(async () => vi.advanceTimersByTimeAsync(10000));
      expect(screen.getByRole('dialog', { name: 'Target Manual' })).toBeInTheDocument();
      const retry = screen.getByRole('button', { name: 'Retry related jobs' });
      expect(retry).toBeEnabled();
      expect(screen.getByRole('alert')).toHaveTextContent(failure === '503' ? 'Recommendations temporarily unavailable' : 'Related jobs timed out');
      await act(async () => screen.getByRole('button', { name: 'Edit Manual Job' }).click());
      expect(retry).toBeDisabled();
      expect(screen.getByRole('textbox', { name: /Job Title/ })).toHaveFocus();
      await act(async () => screen.getByRole('button', { name: 'Cancel', exact: true }).click());
      await act(async () => retry.click());
      expect(screen.getByRole('dialog', { name: 'Target Manual' })).toBeInTheDocument();
      expect(screen.getByText('No related jobs available')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Close job details' })).toHaveFocus();
      expect(detailReads).toBe(2);
      expect(relatedReads).toBe(2);
      expect(globalThis.fetch.mock.calls.every(([, init]) => !init.method || init.method === 'GET')).toBe(true);
    } finally {
      view.unmount();
      vi.useRealTimers();
    }
  });
  it('shows a Related Jobs diagnostic ID and copy affordance, then clears it after retry recovery', async () => {
    let relatedReads = 0;
    globalThis.fetch = vi.fn((input) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (path === '/api/jobs/job-1') return mockJsonResponse(createJobPayload());
      if (path === '/api/jobs/job-1/similar') {
        relatedReads += 1;
        return relatedReads === 1
          ? Promise.resolve({
            ok: false,
            status: 503,
            headers: new Headers({ 'X-Request-ID': 'req-related-failure' }),
            json: async () => ({ detail: 'Recommendations service offline' }),
          })
          : mockJsonResponse({ recommendations: [] });
      }
      return Promise.reject(new Error(`Unhandled fetch: ${path}`));
    });

    const user = userEvent.setup();
    render(<JobDetailModal jobId="job-1" apiUrl="http://localhost:8000" onClose={vi.fn()} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Recommendations service offline');
    expect(alert).toHaveTextContent('Diagnostic ID: req-related-failure');
    expect(screen.getByRole('button', { name: 'Copy diagnostic ID' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry related jobs' }));
    expect(await screen.findByText('No related jobs available')).toBeInTheDocument();
    expect(screen.queryByText('Diagnostic ID: req-related-failure')).not.toBeInTheDocument();
    expect(relatedReads).toBe(2);
  });

  it('ends a hanging detail read and cancels it when the modal closes', async () => {
    vi.useFakeTimers();
    const signals = [];
    globalThis.fetch = vi.fn((_url, init = {}) => new Promise((_resolve, reject) => {
      signals.push(init.signal);
      init.signal?.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
    }));
    let view;
    try {
      await act(async () => { view = render(<JobDetailModal jobId="job-1" apiUrl="http://localhost:8000" onClose={vi.fn()} capabilities={{ recommendations: { similar_jobs: { available: false } } }} />); });
      await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
      expect(screen.getByRole('alert')).toHaveTextContent(/timed out/i);
      expect(screen.queryByText('Loading job details…')).not.toBeInTheDocument();
      view.unmount();
      await act(async () => { view = render(<JobDetailModal jobId="job-2" apiUrl="http://localhost:8000" onClose={vi.fn()} capabilities={{ recommendations: { similar_jobs: { available: false } } }} />); });
      view.unmount();
      expect(signals.at(-1).aborted).toBe(true);
    } finally {
      view?.unmount();
      vi.useRealTimers();
    }
  });
  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(new Date('2026-04-16T00:00:00Z').getTime());
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens as a named modal dialog and moves focus inside it', async () => {
    renderModalWithPayload(createJobPayload());

    const dialog = await screen.findByRole('dialog', {
      name: /senior platform engineer/i,
    });
    expect(dialog).toHaveAttribute('aria-modal', 'true');
    expect(screen.getByRole('button', { name: 'Close job details' })).toHaveFocus();
  });

  it('traps keyboard focus, closes with Escape, and restores the opener focus', async () => {
    const user = userEvent.setup();
    globalThis.fetch = vi.fn(input => mockJsonResponse(String(input).endsWith('/similar')
      ? { recommendations: [] } : createJobPayload({
        original_job_url: 'https://example.com/jobs/platform-engineer-123',
      })));

    function JobDetailHarness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Open job details</button>
          {open && (
            <JobDetailModal
              jobId="job-1"
              apiUrl="http://localhost:8000"
              onClose={() => setOpen(false)}
            />
          )}
        </>
      );
    }

    render(<JobDetailHarness />);
    const opener = screen.getByRole('button', { name: 'Open job details' });
    await user.click(opener);

    const closeButton = screen.getByRole('button', { name: 'Close job details' });
    const lastAction = await screen.findByRole('link', { name: /original job post/i });
    lastAction.focus();
    await user.tab();
    expect(closeButton).toHaveFocus();

    await user.tab({ shift: true });
    expect(lastAction).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('announces the job detail loading state', () => {
    globalThis.fetch = vi.fn(() => new Promise(() => {}));

    render(
      <JobDetailModal
        jobId="job-1"
        apiUrl="http://localhost:8000"
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Loading job details…');
  });

  it('announces a job detail request failure', async () => {
    globalThis.fetch = vi.fn(() => Promise.resolve({ ok: false, status: 404, json: async () => ({ detail: 'Job not found' }) }));

    render(
      <JobDetailModal
        jobId="missing-job"
        apiUrl="http://localhost:8000"
        onClose={vi.fn()}
      />,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent('Job not found');
  });

  it('shows a detail diagnostic ID and copy affordance, then clears it after retry recovery', async () => {
    let detailReads = 0;
    globalThis.fetch = vi.fn((input) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (path === '/api/jobs/job-1') {
        detailReads += 1;
        return detailReads === 1
          ? Promise.resolve({
            ok: false,
            status: 503,
            headers: new Headers({ 'X-Request-ID': 'req-detail-failure' }),
            json: async () => ({ detail: 'Detail service offline' }),
          })
          : mockJsonResponse(createJobPayload());
      }
      if (path === '/api/jobs/job-1/similar') return mockJsonResponse({ recommendations: [] });
      return Promise.reject(new Error(`Unhandled fetch: ${path}`));
    });

    const user = userEvent.setup();
    render(<JobDetailModal jobId="job-1" apiUrl="http://localhost:8000" onClose={vi.fn()} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Detail service offline');
    expect(alert).toHaveTextContent('Diagnostic ID: req-detail-failure');
    expect(screen.getByRole('button', { name: 'Copy diagnostic ID' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry job details' }));
    expect(await screen.findByRole('dialog', { name: /senior platform engineer/i })).toBeInTheDocument();
    expect(screen.queryByText('Diagnostic ID: req-detail-failure')).not.toBeInTheDocument();
    expect(detailReads).toBe(2);
  });

  it('opens a Related Job in one dialog and returns to the current original detail', async () => {
    const user = userEvent.setup();
    let originalReads = 0;
    globalThis.fetch = vi.fn((input) => {
      const path = new URL(String(input)).pathname;
      if (path === '/api/jobs/job-1') {
        originalReads += 1;
        return mockJsonResponse(createJobPayload({
          id: 'job-1', title: originalReads === 1 ? 'Original Role' : 'Updated Original Role',
        }));
      }
      if (path === '/api/jobs/job-1/similar') return mockJsonResponse({
        result_source: 'ai_ranked', recommendations: [{
          id: 'job-2', title: 'Related Role', company_name: 'Related Company', reason: 'Saved reason',
        }],
      });
      if (path === '/api/jobs/job-2') return mockJsonResponse(createJobPayload({
        id: 'job-2', title: 'Related Role', company_name: 'Related Company',
      }));
      if (path === '/api/jobs/job-2/similar') return mockJsonResponse({ recommendations: [] }, 'job-2');
      return Promise.reject(new Error(`Unhandled fetch: ${path}`));
    });
    render(<JobDetailModal jobId="job-1" apiUrl="http://localhost:8000" onClose={vi.fn()} />);
    expect(await screen.findByRole('dialog', { name: 'Original Role' })).toBeInTheDocument();
    const relatedAction = await screen.findByRole('button', { name: 'View details for Related Role at Related Company' });
    relatedAction.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: 'Related Role' })).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Close job details' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Back to Original Role' }));
    expect(await screen.findByRole('dialog', { name: 'Updated Original Role' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Back to/ })).not.toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'View details for Related Role at Related Company' })).toHaveFocus();
    expect(originalReads).toBe(2);
    expect(globalThis.fetch.mock.calls.every(([, options]) => !options.method || options.method === 'GET')).toBe(true);
  });

  it('edits operator-authored fields only for a Manual Job', async () => {
    const payload = createJobPayload({
      origin: 'manual_entry',
      manual_editable: true,
      enrichment_eligibility: 'needs_job_description',
      job_intelligence_freshness: 'not_enriched',
      description: null,
    });
    const patches = [];
    const onJobUpdated = vi.fn();
    globalThis.fetch = vi.fn((input, init = {}) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/jobs/job-1') return mockJsonResponse(payload);
      if (url.pathname === '/api/jobs/job-1/similar') {
        return mockJsonResponse(patches.length === 0
          ? { result_source: 'ai_ranked', recommendations: [
            { id: 'old-related', title: 'Old Recommendation', reason: 'Old evidence reason' },
          ] }
          : { result_source: 'similarity', recommendations: [] });
      }
      if (url.pathname === '/api/jobs/filters') {
        return mockJsonResponse(productFixture.job_filters);
      }
      if (url.pathname === `/api/jobs/manual/${payload.id}` && init.method === 'PATCH') {
        patches.push({ body: JSON.parse(init.body), headers: init.headers });
        return mockJsonResponse({
          ...payload,
          description: 'Operator supplied description',
          enrichment_eligibility: 'pending',
        });
      }
      return Promise.reject(new Error(`Unhandled fetch: ${url.pathname}`));
    });
    const user = userEvent.setup();
    render(
      <JobDetailModal jobId="job-1" apiUrl="http://localhost:8000" onClose={vi.fn()} onJobUpdated={onJobUpdated} />,
    );

    expect(await screen.findByText('Origin: Manual Entry')).toBeInTheDocument();
    expect(await screen.findByText('Old Recommendation')).toBeInTheDocument();
    expect(screen.getByText(/Needs job description before AI enrichment/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Edit Manual Job' }));
    await user.type(screen.getByLabelText('Description'), 'Operator supplied description');
    await user.click(screen.getByRole('button', { name: 'Save Job' }));

    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0].body.company).toEqual({
      mode: 'existing',
      company_id: payload.company_id,
    });
    expect(new Headers(patches[0].headers).get('Idempotency-Key')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save Job' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Manual Job' })).toHaveFocus();
    expect(await screen.findByText('No related jobs available')).toBeInTheDocument();
    expect(screen.queryByText('Old Recommendation')).not.toBeInTheDocument();
    expect(onJobUpdated).toHaveBeenCalledWith(expect.objectContaining({
      description: 'Operator supplied description',
    }));
  });

  it('focuses Manual editing and returns to its trigger after keyboard cancellation', async () => {
    const user = userEvent.setup();
    const payload = createJobPayload({ origin: 'manual_entry', manual_editable: true });
    globalThis.fetch = vi.fn((input) => {
      const path = new URL(String(input), 'http://localhost').pathname;
      if (path === '/api/jobs/job-1') return mockJsonResponse(payload);
      if (path === '/api/jobs/job-1/similar') return mockJsonResponse({ recommendations: [{
        id: 'job-2', title: 'Related Role', company_name: 'Related Company',
      }] });
      if (path === '/api/jobs/filters') return mockJsonResponse(productFixture.job_filters);
      return Promise.reject(new Error(`Unhandled fetch: ${path}`));
    });
    render(<JobDetailModal jobId="job-1" apiUrl="http://localhost:8000" onClose={vi.fn()} />);
    const edit = await screen.findByRole('button', { name: 'Edit Manual Job' });
    edit.focus();
    await user.keyboard('{Enter}');
    expect(screen.getByRole('textbox', { name: /Job Title/ })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'View details for Related Role at Related Company' })).toBeDisabled();
    const cancel = screen.getByRole('button', { name: 'Cancel', exact: true });
    cancel.focus();
    await user.keyboard(' ');
    expect(screen.queryByRole('button', { name: 'Save Job' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit Manual Job' })).toHaveFocus();
    expect(globalThis.fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
  });

  it('renders company name, salary range, relational skills, and ai summary from the detail API', async () => {
    renderModalWithPayload(createJobPayload());

    expect(await screen.findByRole('heading', { name: /senior platform engineer/i })).toBeInTheDocument();
    expect(screen.getByText('Acme Health')).toBeInTheDocument();
    expect(screen.getByText('HK$40k - HK$60k')).toBeInTheDocument();
    expect(screen.getByText('Python')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /ai summary/i })).toBeInTheDocument();
    expect(screen.getByText(/builds internal platform services/i)).toBeInTheDocument();
  });

  it('renders backend-owned governed Job Intelligence states without legacy fallback', async () => {
    renderModalWithPayload(productFixture.job_detail);

    const roleEvidence = await screen.findByRole('region', { name: 'Role Evidence' });
    expect(roleEvidence).toHaveTextContent('Full-time');
    expect(roleEvidence).toHaveTextContent('Permanent');
    expect(roleEvidence).toHaveTextContent(
      'Information Technology / Developers and Programmers',
    );
    expect(roleEvidence).toHaveTextContent('Not declared Primary');

    expect(screen.queryByText('Legacy evidence only')).not.toBeInTheDocument();
    expect(screen.queryByText('Legacy / AI / Category')).not.toBeInTheDocument();
    expect(screen.queryByText('Rust')).not.toBeInTheDocument();
  });

  it('shows explicit unenriched ai states when enrichment has not run yet', async () => {
    renderModalWithPayload(
      createJobPayload({
        ai_enriched_at: null,
        skills: [],
        skill_state: createSkillState(),
        ai_summary: null,
        experience_level: null,
        experience_summary: null,
      }),
    );

    expect(await screen.findByRole('heading', { name: /senior platform engineer/i })).toBeInTheDocument();
    expect(screen.getByText('AI enrichment not run yet')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^skills$/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /^experience$/i })).toBeInTheDocument();
  });

  it.each(['jobsdb', 'manual_entry'])('keeps stale %s intelligence visible with a usable refresh message', async (origin) => {
    renderModalWithPayload(createJobPayload({
      origin,
      job_intelligence_freshness: 'stale',
      description: '<p>Operate Kubernetes clusters</p>',
    }));

    expect(await screen.findByText('Job Intelligence may be out of date for the current job facts. Run AI enrichment again to refresh it.')).toBeInTheDocument();
    expect(screen.getByText('Builds internal platform services and backend APIs.')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Skills', exact: true })).toHaveTextContent('Python');
    expect(screen.getByText('Operate Kubernetes clusters')).toBeInTheDocument();
  });

  it('shows explicit empty-state copy when ai enrichment ran but extracted no values', async () => {
    renderModalWithPayload(
      createJobPayload({
        skills: [],
        skill_state: createSkillState(),
        ai_summary: null,
        experience_level: 'not_specified',
      experience_min_years: null,
      experience_max_years: null,
        experience_summary: null,
      }),
    );

    expect(await screen.findByRole('heading', { name: /senior platform engineer/i })).toBeInTheDocument();
    expect(screen.getByText('No governed skills recorded for this job')).toBeInTheDocument();
    expect(screen.getByText('No AI summary extracted from this posting')).toBeInTheDocument();
    expect(screen.getByText('Not specified')).toBeInTheDocument();
    expect(screen.getByText('The posting does not specify experience')).toBeInTheDocument();
  });

  it('prefers a normalized numeric experience label over free-text summary text', async () => {
    renderModalWithPayload(createJobPayload());

    expect(await screen.findByRole('heading', { name: /senior platform engineer/i })).toBeInTheDocument();
    expect(screen.getByText('3+')).toBeInTheDocument();
    expect(screen.getByText('3–5 years')).toBeInTheDocument();
    expect(
      screen.queryByText('Typically seeks 3-5 years of backend platform experience.'),
    ).not.toBeInTheDocument();
  });

  it('renders governed role evidence without promoting legacy scalar context', async () => {
    renderModalWithPayload(
      createJobPayload({
        job_id: '7f3a-platform-engineer',
        original_job_url: 'https://hk.jobsdb.com/job/7f3a-platform-engineer',
      }),
    );

    expect(await screen.findByRole('heading', { name: /senior platform engineer/i })).toBeInTheDocument();
    expect(screen.getByText('Source Classification Paths')).toBeInTheDocument();
    expect(screen.getByText('Information & Communication Technology')).toBeInTheDocument();
    expect(screen.queryByText('Platform Engineering')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Company AI description', exact: true })).toBeInTheDocument();
    expect(screen.getByText('AI generated company blurb.')).toBeInTheDocument();
    const postedDate = screen.getByText('Posted 2 days ago', { exact: false }).closest('time');
    expect(postedDate).toHaveAttribute('dateTime', '2026-04-14T00:00:00Z');
    expect(postedDate).toHaveTextContent('Posted 2 days ago');
    expect(postedDate).toHaveTextContent('14 Apr 2026');
    expect(postedDate).toHaveTextContent('HKT');
    expect(postedDate).toHaveAttribute('aria-label', 'Posted 2 days ago; Posted 14 Apr 2026, 08:00 am HKT');
    const expiryDate = screen.getByText('Application closes 01 May 2026, 08:00 am HKT');
    expect(expiryDate).toHaveAttribute('datetime', '2026-05-01T00:00:00Z');
    expect(screen.getByRole('link', { name: /original job post/i })).toHaveAttribute(
      'href',
      'https://hk.jobsdb.com/job/7f3a-platform-engineer',
    );
  });

  it('uses the API-provided ctgoodjobs original job url', async () => {
    renderModalWithPayload(
      createJobPayload({
        job_id: 'ctgoodjobs:10090657',
        source_site: 'ctgoodjobs',
        original_job_url: 'https://jobs.ctgoodjobs.hk/job/10090657',
      }),
    );

    expect(await screen.findByRole('heading', { name: /senior platform engineer/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /original job post/i })).toHaveAttribute(
      'href',
      'https://jobs.ctgoodjobs.hk/job/10090657',
    );
  });

  it('renders related job recommendations when the similar-jobs endpoint returns matches', async () => {
    renderModalWithDetailAndRecommendations(
      createJobPayload(),
      [
        {
          ...productFixture.job_recommendations.recommendations[0],
          employment_type: 'Legacy Contract',
        },
      ],
    );

    expect(await screen.findByRole('heading', { name: /senior platform engineer/i })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: /related jobs/i })).toBeInTheDocument();
    expect(screen.getByText('Related Platform Engineer')).toBeInTheDocument();
    expect(screen.getByText('Related Fixture Company')).toBeInTheDocument();
    const relatedJobCard = screen.getByRole('article');
    expect(relatedJobCard).toHaveTextContent('Full-time');
    expect(relatedJobCard).toHaveTextContent('Permanent');
    expect(relatedJobCard).not.toHaveTextContent('Legacy Contract');
    expect(relatedJobCard).not.toHaveTextContent('Legacy / AI / Category');
    expect(relatedJobCard).toHaveTextContent('Similarity score: 0.976');
  });

  it('exposes related posting dates with the same absolute time context', async () => {
    renderModalWithDetailAndRecommendations(createJobPayload(), [
      {
        ...productFixture.job_recommendations.recommendations[0],
        posted_date: '2026-04-15T00:00:00Z',
      },
    ]);

    const relatedJobCard = await screen.findByRole('article');
    const postedDate = relatedJobCard.querySelector('time');
    expect(postedDate).toHaveAttribute('dateTime', '2026-04-15T00:00:00Z');
    expect(postedDate).toHaveTextContent('Posted 1 day ago');
    expect(postedDate).toHaveTextContent('15 Apr 2026');
    expect(postedDate).toHaveTextContent('HKT');
  });

  it('keeps unavailable posting dates neutral without malformed time values', async () => {
    renderModalWithPayload(createJobPayload({ posted_date: 'not-a-date' }));

    expect(await screen.findByText('Posted date unavailable')).toBeInTheDocument();
    expect(screen.queryByRole('time', { name: /^Posted / })).not.toBeInTheDocument();
    expect(screen.getByRole('time', { name: /^Application closes / })).toHaveAttribute(
      'datetime', '2026-05-01T00:00:00Z',
    );
  });

  it('announces related jobs while the recommendations request is pending', async () => {
    const relatedRead = deferredRead();
    navigationReads((path) => {
      if (path === '/api/jobs/job-1/similar') return relatedRead.promise;
    });
    const view = render(<JobDetailModal jobId="job-1" apiUrl="http://localhost" onClose={vi.fn()} />);

    expect(await screen.findByRole('heading', { name: 'Role job-1' })).toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent('Loading related jobs...');

    await act(async () => relatedRead.resolve({ recommendations: [] }));
    view.unmount();
  });

  it('shows saved AI order and reasons without similarity-score badges', async () => {
    renderModalWithDetailAndRecommendations(createJobPayload(), [
      { id: 'job-2', title: 'API Engineer', company_name: 'Atlas Systems', reason: 'Closest API ownership.', combined_score: null },
      { id: 'job-3', title: 'Platform Engineer', company_name: 'Atlas Systems', reason: 'Similar platform work.', combined_score: 0.8 },
    ], 'ai_ranked');
    expect(await screen.findByText('AI-ranked from the latest enrichment')).toBeInTheDocument();
    const cards = await screen.findAllByRole('article');
    expect(cards.map((card) => card.querySelector('h4').textContent)).toEqual(['API Engineer', 'Platform Engineer']);
    expect(cards[0]).toHaveTextContent('Closest API ownership.');
    expect(cards[1]).toHaveTextContent('Similar platform work.');
    expect(screen.queryByText(/Similarity score:/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Similarity score unavailable/i)).not.toBeInTheDocument();
    expect(cards.every((card) => card.querySelector('.related-job-score') === null)).toBe(true);
  });

  it.each([undefined, null, '', false, '0.9'])('does not coerce missing or non-numeric similarity score %s into a ranking value', async (score) => {
    renderModalWithDetailAndRecommendations(
      createJobPayload(),
      [
        {
          id: 'job-2',
          job_id: 'platform-engineer-456',
          title: 'Platform Backend Engineer',
          company_name: 'Atlas Systems',
          location: 'Hong Kong',
          employment_type: 'Full-time',
          posted_date: '2026-04-15T00:00:00Z',
          combined_score: score,
        },
      ],
    );

    expect(await screen.findByRole('heading', { name: /related jobs/i })).toBeInTheDocument();
    expect(screen.getByText('Platform Backend Engineer')).toBeInTheDocument();
    expect(screen.getByText(/similarity score unavailable/i)).toBeInTheDocument();
    expect(screen.queryByText(/Similarity score:/)).not.toBeInTheDocument();
  });

  it('preserves a genuine numeric zero similarity score', async () => {
    renderModalWithDetailAndRecommendations(createJobPayload(), [
      { id: 'job-2', title: 'Low Similarity Engineer', combined_score: 0 },
    ]);
    expect(await screen.findByText('Low Similarity Engineer')).toBeInTheDocument();
    expect(screen.getByText('Suggested by job similarity')).toBeInTheDocument();
    expect(screen.getByText('Similarity score: 0.000')).toBeInTheDocument();
    expect(screen.queryByText(/Similarity score unavailable/i)).not.toBeInTheDocument();
  });

  it('skips related jobs requests when similar jobs are unavailable in the runtime profile', async () => {
    globalThis.fetch = vi.fn((input) => {
      const url = new URL(String(input), 'http://localhost');

      if (url.pathname === '/api/jobs/job-1') {
        return mockJsonResponse(createJobPayload());
      }

      if (url.pathname === '/api/jobs/job-1/similar') {
        return mockJsonResponse({ source_job_id: 'job-1', recommendations: [] });
      }

      return Promise.reject(new Error(`Unhandled fetch: ${url.pathname}`));
    });

    render(
      <JobDetailModal
        jobId="job-1"
        apiUrl="http://localhost:8000"
        capabilities={{ recommendations: { similar_jobs: { available: false } } }}
        onClose={vi.fn()}
      />,
    );

    expect(await screen.findByRole('heading', { name: /senior platform engineer/i })).toBeInTheDocument();
    expect(
      screen.getByText('Related jobs are unavailable in the current runtime profile.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry related jobs' })).not.toBeInTheDocument();
    expect(
      globalThis.fetch.mock.calls.some(([input]) => String(input).includes('/api/jobs/job-1/similar')),
    ).toBe(false);
  });

  it('waits for runtime capabilities before deciding whether to request related jobs', async () => {
    globalThis.fetch = vi.fn((input) => {
      const url = new URL(String(input), 'http://localhost');

      if (url.pathname === '/api/jobs/job-1') {
        return mockJsonResponse(createJobPayload());
      }

      if (url.pathname === '/api/jobs/job-1/similar') {
        return mockJsonResponse({ source_job_id: 'job-1', recommendations: [] });
      }

      return Promise.reject(new Error(`Unhandled fetch: ${url.pathname}`));
    });

    const modalProps = {
      jobId: 'job-1',
      apiUrl: 'http://localhost:8000',
      onClose: vi.fn(),
    };
    const { rerender } = render(
      <JobDetailModal
        {...modalProps}
        capabilities={null}
        capabilitiesLoading
      />,
    );

    expect(await screen.findByRole('heading', { name: /senior platform engineer/i })).toBeInTheDocument();

    rerender(
      <JobDetailModal
        {...modalProps}
        capabilities={{ recommendations: { similar_jobs: { available: false } } }}
        capabilitiesLoading={false}
      />,
    );

    expect(
      await screen.findByText('Related jobs are unavailable in the current runtime profile.'),
    ).toBeInTheDocument();
    expect(
      globalThis.fetch.mock.calls.some(([input]) => String(input).includes('/api/jobs/job-1/similar')),
    ).toBe(false);
  });
});
