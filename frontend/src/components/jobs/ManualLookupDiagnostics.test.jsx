import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ManualJobForm from './ManualJobForm';

const draft = {
  title: 'Retained engineer 中文', description: 'Retained source description',
  company: { mode: 'existing', value: { id: 'old-company', name: 'Original Company' } },
  details: { salaryMin: '0', salaryMax: '40000', employmentTypeCodes: ['full_time'] },
};
const response = (data, status = 200, requestId = null) => ({
  ok: status < 400, status, json: async () => data,
  headers: new Headers(requestId ? { 'X-Request-ID': requestId } : {}),
});
const filters = { employment_types: [{ code: 'full_time', label: 'Full-time' }] };

describe('Manual lookup diagnostic ownership', () => {
  let view, requests, state, copy;
  beforeEach(() => {
    window.sessionStorage.clear();
    vi.useFakeTimers();
    userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    requests = [];
    state = { filter: () => response(filters), company: () => response({ items: [] }) };
    vi.stubGlobal('fetch', vi.fn((input, options = {}) => {
      const url = new URL(input, 'http://localhost');
      requests.push({ url, method: options.method || 'GET', signal: options.signal });
      if (url.pathname === '/api/jobs/filters') return Promise.resolve(state.filter(options));
      if (url.pathname === '/api/companies') return Promise.resolve(state.company(url.searchParams.get('q'), options));
      throw new Error(`Unexpected request: ${options.method || 'GET'} ${url.pathname}`);
    }));
  });
  afterEach(() => {
    view?.unmount();
    view = null;
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
  const mount = async (props = {}) => {
    await act(async () => { view = render(<ManualJobForm initialValue={draft} {...props} />); });
    fireEvent.click(screen.getByText('Optional job details'));
  };
  const search = async query => {
    fireEvent.change(screen.getByRole('combobox', { name: 'Search Company' }), { target: { value: query } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
  };
  const copyExact = async (alert, id) => {
    const count = requests.length;
    expect(within(alert).getByText(id, { exact: true })).toBeInTheDocument();
    await act(async () => { fireEvent.click(within(alert).getByRole('button', { name: 'Copy diagnostic ID' })); });
    expect(copy).toHaveBeenLastCalledWith(id);
    expect(within(alert).getByText('Copied', { exact: true })).toBeInTheDocument();
    expect(requests).toHaveLength(count);
  };
  const retained = () => {
    expect(screen.getByLabelText('Job Title *')).toHaveValue(draft.title);
    expect(screen.getByLabelText('Description')).toHaveValue(draft.description);
    expect(screen.getByLabelText('Salary Min')).toHaveValue(0);
    expect(requests.every(request => request.method === 'GET')).toBe(true);
    expect(window.sessionStorage.length).toBe(0);
  };

  it('keeps lookup diagnostics independent through employment retry, replacement and recovery in edit', async () => {
    state.filter = () => response({ detail: 'Employment lookup unavailable' }, 503, 'employment-first-id');
    state.company = () => response({ detail: 'Company lookup unavailable' }, 503, 'company-independent-id');
    await mount({ endpoint: '/jobs/manual/edit-job', method: 'PATCH', submitLabel: 'Save Job' });
    const employment = screen.getByRole('alert');
    await copyExact(employment, 'employment-first-id');
    await search('Company draft');
    const company = screen.getByText('Company lookup unavailable').closest('[role="alert"]');
    await copyExact(company, 'company-independent-id');
    const input = screen.getByRole('combobox', { name: 'Search Company' });
    expect(input).toHaveAttribute('aria-describedby', company.id);

    state.filter = () => response({ detail: 'Employment lookup unavailable' }, 503, 'employment-second-id');
    await act(async () => { fireEvent.click(within(employment).getByRole('button', { name: 'Retry employment types' })); });
    expect(screen.queryByText('employment-first-id')).not.toBeInTheDocument();
    expect(within(employment).queryByText('Copied', { exact: true })).not.toBeInTheDocument();
    await copyExact(employment, 'employment-second-id');

    let release;
    state.filter = () => new Promise(resolve => { release = resolve; });
    await act(async () => { fireEvent.click(within(employment).getByRole('button', { name: 'Retry employment types' })); });
    expect(within(employment).getByRole('button', { name: 'Retry employment types' })).toBeDisabled();
    expect(screen.getByLabelText('Employment Types')).toHaveAttribute('aria-busy', 'true');
    expect(within(employment).getByText('employment-second-id')).toBeInTheDocument();
    const count = requests.length;
    fireEvent.click(within(employment).getByRole('button', { name: 'Retry employment types' }));
    expect(requests).toHaveLength(count);
    await act(async () => { release(response(filters)); });
    expect(screen.queryByText('employment-second-id')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Employment Types')).toHaveValue(['full_time']);
    expect(screen.getByLabelText('Employment Types')).not.toHaveAttribute('aria-describedby');
    expect(screen.getByText('company-independent-id')).toBeInTheDocument();
    expect(input).toHaveValue('Company draft');
    retained();
  });

  it('replaces Company diagnostics and clears them on successful keyboard selection or mode exit', async () => {
    state.company = query => response({ detail: 'Company lookup unavailable' }, 503, `${query}-diagnostic`);
    await mount();
    await search('First');
    let alert = screen.getByRole('alert');
    await copyExact(alert, 'First-diagnostic');
    await search('Next');
    alert = screen.getByRole('alert');
    expect(screen.queryByText('First-diagnostic')).not.toBeInTheDocument();
    expect(within(alert).queryByText('Copied', { exact: true })).not.toBeInTheDocument();
    await copyExact(alert, 'Next-diagnostic');
    state.company = () => response({ items: [{ id: 'selected-company', name: 'Recovered Company' }] });
    await search('Recovered');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const input = screen.getByRole('combobox', { name: 'Search Company' });
    expect(input).not.toHaveAttribute('aria-describedby');
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveValue('Recovered Company');
    expect(screen.getByText('Selected: Recovered Company')).toBeInTheDocument();
    state.company = () => response({ detail: 'Company lookup unavailable' }, 503, 'leaving-company-id');
    await search('Leaving');
    expect(screen.getByText('leaving-company-id')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText('New Company'));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    retained();
  });

  it.each(['success', 'failure'])('ignores obsolete Company %s after a new search fails', async outcome => {
    let release;
    state.company = query => query === 'Old'
      ? new Promise(resolve => { release = resolve; })
      : response({ detail: 'Current lookup unavailable' }, 503, 'current-company-id');
    await mount();
    await search('Old');
    const old = requests.find(request => request.url.searchParams.get('q') === 'Old');
    await search('Current');
    expect(old.signal.aborted).toBe(true);
    expect(screen.getByText('current-company-id')).toBeInTheDocument();
    await act(async () => {
      release(outcome === 'success'
        ? response({ items: [{ id: 'obsolete', name: 'Obsolete Company' }] })
        : response({ detail: 'Obsolete lookup failed' }, 503, 'obsolete-company-id'));
    });
    expect(screen.getByText('current-company-id')).toBeInTheDocument();
    expect(screen.queryByText('obsolete-company-id')).not.toBeInTheDocument();
    expect(screen.queryByText('Obsolete Company')).not.toBeInTheDocument();
    retained();
  });

  it('preserves the generated timeout diagnostic and clears it after emptying Company search', async () => {
    state.company = (_query, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
    await mount();
    await search('Slow');
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(/timed out/i);
    const id = alert.querySelector('code').textContent;
    expect(id).toMatch(/^req-/);
    await copyExact(alert, id);
    fireEvent.change(screen.getByRole('combobox', { name: 'Search Company' }), { target: { value: '' } });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    retained();
  });
});
