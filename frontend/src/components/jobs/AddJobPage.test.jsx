import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import productFixture from '../../fixtures/job_intelligence_product_surfaces.json';
import AddJobPage from './AddJobPage';

function jsonResponse(payload, { ok = true, status = 200 } = {}) {
  return Promise.resolve({ ok, status, json: async () => payload });
}

function installBaseFetch(onManualSubmit) {
  globalThis.fetch = vi.fn((input, init = {}) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname === '/api/jobs/filters') {
      return jsonResponse(productFixture.job_filters);
    }
    if (url.pathname === '/api/companies') {
      return jsonResponse({
        items: [productFixture.companies[0]],
        total: 1,
        page: 1,
        page_size: 10,
        total_pages: 1,
      });
    }
    if (url.pathname === '/api/jobs/manual' && init.method === 'POST') {
      return onManualSubmit(init);
    }
    return Promise.reject(new Error(`Unhandled request: ${url.pathname}`));
  });
}

describe('AddJobPage manual persistence', () => {
  beforeEach(() => window.sessionStorage.clear());

  it('recovers the original submitted command after a lost response and form remount', async () => {
    const submissions = [];
    installBaseFetch((init) => {
      submissions.push(init);
      return submissions.length === 1
        ? Promise.reject(new TypeError('Failed to fetch'))
        : jsonResponse({ ...productFixture.job_detail, title: 'Recover engineer' });
    });
    const user = userEvent.setup();
    const view = render(<AddJobPage />);
    await user.type(screen.getByLabelText('Job Title *'), 'Recover engineer');
    await user.click(screen.getByLabelText('New Company'));
    await user.type(screen.getByLabelText('Company Name *'), 'Recover company');
    await user.type(screen.getByLabelText('Description'), 'Original submitted evidence');
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to fetch');
    view.unmount();
    render(<AddJobPage />);
    expect(screen.getByLabelText('Job Title *')).toHaveValue('Recover engineer');
    expect(screen.getByLabelText('Description')).toHaveValue('Original submitted evidence');
    expect(screen.getByLabelText('Company Name *')).toBeDisabled();
    expect(submissions).toHaveLength(1);
    await user.click(screen.getByRole('button', { name: 'Retry previous save' }));
    expect(await screen.findByRole('status')).toHaveTextContent('was added successfully');
    expect(submissions[1].body).toBe(submissions[0].body);
    expect(new Headers(submissions[1].headers).get('Idempotency-Key'))
      .toBe(new Headers(submissions[0].headers).get('Idempotency-Key'));
    await user.click(screen.getByRole('button', { name: 'Add another Job' }));
    expect(screen.getByLabelText('Job Title *')).toHaveValue('');
  });
  it('ends a hanging company suggestion lookup without losing the job draft', async () => {
    vi.useFakeTimers();
    let signal;
    installBaseFetch(vi.fn());
    const baseFetch = globalThis.fetch.getMockImplementation();
    globalThis.fetch.mockImplementation((url, init = {}) => String(url).includes('/companies?')
      ? new Promise((_resolve, reject) => {
        signal = init.signal;
        signal?.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
      }) : baseFetch(url, init));
    let view;
    try {
      await act(async () => { view = render(<AddJobPage />); });
      fireEvent.change(screen.getByLabelText('Job Title *'), { target: { value: 'Draft engineer' } });
      fireEvent.change(screen.getByLabelText('Search Company'), { target: { value: 'Slow company' } });
      await act(async () => { await vi.advanceTimersByTimeAsync(300); });
      expect(screen.getByRole('status')).toHaveTextContent('Searching companies…');
      await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
      expect(screen.getByRole('alert')).toHaveTextContent(/timed out/i);
      expect(screen.queryByText('Searching companies…')).not.toBeInTheDocument();
      expect(screen.getByLabelText('Job Title *')).toHaveValue('Draft engineer');
      expect(signal.aborted).toBe(true);
    } finally {
      view?.unmount();
      vi.useRealTimers();
    }
  });

  afterEach(() => vi.restoreAllMocks());

  it('explains required fields without submitting an incomplete draft', async () => {
    const submit = vi.fn();
    installBaseFetch(submit);
    const user = userEvent.setup();
    render(<AddJobPage />);
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Job title is required.');
    await user.type(screen.getByLabelText('Job Title *'), 'Engineer');
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Company is required.');
    expect(submit).not.toHaveBeenCalled();
  });

  it('submits an existing Company with governed fields and an idempotency key', async () => {
    const submissions = [];
    installBaseFetch((init) => {
      submissions.push(init);
      return jsonResponse({ ...productFixture.job_detail, title: 'Platform Engineer' });
    });
    const user = userEvent.setup();
    render(<AddJobPage />);

    expect(screen.getByText('Optional for saving · Required for AI enrichment')).toBeInTheDocument();
    expect(screen.getByText('Optional job details').closest('details')).not.toHaveAttribute('open');
    await user.type(screen.getByLabelText('Job Title *'), 'Platform Engineer');
    await user.type(screen.getByLabelText('Search Company'), 'Fixture');
    await user.click(await screen.findByRole('option', { name: /Fixture Company/ }));
    expect(globalThis.fetch).toHaveBeenCalledWith(
      '/api/jobs/filters?include_source_classifications=false&include_all_employment_types=true',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
    await user.click(screen.getByText('Optional job details'));
    const employmentTypes = await screen.findByLabelText('Employment Types');
    await user.selectOptions(employmentTypes, ['full_time', 'permanent']);
    await user.type(screen.getByLabelText('Salary Min'), '30000');
    await user.click(screen.getByRole('button', { name: 'Add Job' }));

    await waitFor(() => expect(submissions).toHaveLength(1));
    const payload = JSON.parse(submissions[0].body);
    expect(payload).toEqual(expect.objectContaining({
      company: { mode: 'existing', company_id: productFixture.companies[0].id },
      title: 'Platform Engineer',
      salary_min: 30000,
      employment_type_codes: ['full_time', 'permanent'],
    }));
    expect(payload).not.toHaveProperty('salary_range');
    expect(payload).not.toHaveProperty('employment_type');
    expect(new Headers(submissions[0].headers).get('Idempotency-Key')).toBeTruthy();
    expect(await screen.findByRole('status')).toHaveTextContent('was added successfully');
    expect(screen.getByRole('link', { name: 'Open AI Enrichment' })).toHaveAttribute('href', '#ai');
    expect(screen.getByRole('link', { name: 'Browse jobs' })).toHaveAttribute('href', '#jobs');
    expect(screen.queryByText(/AI Summary/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Add another Job' }));
    expect(screen.getByLabelText('Job Title *')).toHaveValue('');
  });

  it('keeps a New Company draft local and submits it atomically with the Job', async () => {
    const submissions = [];
    installBaseFetch((init) => {
      submissions.push(JSON.parse(init.body));
      return jsonResponse({ ...productFixture.job_detail, title: 'Designer' });
    });
    const user = userEvent.setup();
    render(<AddJobPage />);

    await user.click(screen.getByLabelText('New Company'));
    await user.type(screen.getByLabelText('Company Name *'), 'New Evidence Company');
    await user.type(screen.getByLabelText('Website'), 'example.com');
    await user.type(screen.getByLabelText('Company Location'), 'Central');
    await user.type(screen.getByLabelText('Job Title *'), 'Designer');

    expect(globalThis.fetch).not.toHaveBeenCalledWith(
      expect.stringContaining('/companies'),
      expect.objectContaining({ method: 'POST' }),
    );
    await user.click(screen.getByRole('button', { name: 'Add Job' }));

    await waitFor(() => expect(submissions).toHaveLength(1));
    expect(submissions[0].company).toEqual({
      mode: 'new',
      name: 'New Evidence Company',
      website: 'example.com',
      location: 'Central',
    });
  });

  it('keeps one idempotency key through duplicate review and explicit confirmation', async () => {
    const keys = [];
    const bodies = [];
    installBaseFetch((init) => {
      keys.push(new Headers(init.headers).get('Idempotency-Key'));
      bodies.push(JSON.parse(init.body));
      if (keys.length === 1) {
        return jsonResponse({
          detail: {
            code: 'duplicate_candidates',
            message: 'Possible duplicate',
            confirmation: 'a'.repeat(64),
            company_candidates: [],
            job_candidates: [{ id: 'job-1', title: 'Engineer' }],
          },
        }, { ok: false, status: 409 });
      }
      return jsonResponse({ ...productFixture.job_detail, title: 'Engineer' });
    });
    const user = userEvent.setup();
    render(<AddJobPage />);

    await user.type(screen.getByLabelText('Job Title *'), 'Engineer');
    await user.type(screen.getByLabelText('Search Company'), 'Fixture');
    await user.click(await screen.findByRole('option', { name: /Fixture Company/ }));
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    await user.click(await screen.findByRole('button', { name: 'Add anyway' }));

    await waitFor(() => expect(keys).toHaveLength(2));
    expect(keys[1]).toBe(keys[0]);
    expect(bodies[1].duplicate_confirmation).toBe('a'.repeat(64));
  });

  it('keeps the draft and idempotency key when a failed save is retried', async () => {
    const submissions = [];
    let finishRequest;
    installBaseFetch((init) => {
      submissions.push(init);
      return new Promise((resolve) => { finishRequest = resolve; });
    });
    const user = userEvent.setup();
    render(<AddJobPage />);
    await user.type(screen.getByLabelText('Job Title *'), 'Platform Engineer');
    await user.click(screen.getByLabelText('New Company'));
    await user.type(screen.getByLabelText('Company Name *'), 'Draft Company');
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(screen.getByRole('button', { name: /Saving/ })).toBeDisabled();
    finishRequest(await jsonResponse({ detail: 'Service temporarily unavailable' }, { ok: false, status: 503 }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Service temporarily unavailable');
    expect(screen.getByLabelText('Job Title *')).toHaveValue('Platform Engineer');
    expect(screen.getByLabelText('Company Name *')).toHaveValue('Draft Company');
    await user.click(screen.getByRole('button', { name: 'Retry previous save' }));
    expect(submissions).toHaveLength(2);
    expect(new Headers(submissions[1].headers).get('Idempotency-Key')).toBe(new Headers(submissions[0].headers).get('Idempotency-Key'));
    finishRequest(await jsonResponse({ ...productFixture.job_detail, title: 'Platform Engineer' }));
    expect(await screen.findByRole('status')).toHaveTextContent('was added successfully');
  });
});
