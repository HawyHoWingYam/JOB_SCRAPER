import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ManualJobForm from './ManualJobForm';

const draft = {
  title: 'Retained role 中文', description: 'Retained description',
  company: { mode: 'existing', value: { id: 'original', name: 'Original Company' } },
  details: { salaryMin: '0', salaryMax: '40000', employmentTypeCodes: ['full_time'] },
};
const response = (data, status = 200, requestId = null) => ({
  ok: status < 400, status, json: async () => data,
  headers: new Headers(requestId ? { 'X-Request-ID': requestId } : {}),
});
const failure = id => response({ detail: 'Company lookup unavailable' }, 503, id);
const company = { id: 'recovered', name: 'Recovered Company', location: '香港' };

describe('Manual Company search recovery', () => {
  let view, requests, lookup, filters, onSuccess;
  beforeEach(() => {
    window.sessionStorage.clear(); vi.useFakeTimers();
    requests = []; onSuccess = vi.fn();
    lookup = () => failure('first-company-id');
    filters = () => response({ employment_types: [{ code: 'full_time', label: 'Full-time' }] });
    vi.stubGlobal('fetch', vi.fn((input, options = {}) => {
      const url = new URL(input, 'http://localhost');
      requests.push({ url, options });
      if (url.pathname === '/api/jobs/filters') return Promise.resolve(filters());
      if (url.pathname === '/api/companies') return Promise.resolve(lookup(url.searchParams.get('q'), options));
      throw new Error(`Unexpected request ${options.method || 'GET'} ${url.pathname}`);
    }));
  });
  afterEach(() => {
    view?.unmount(); view = null; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks();
  });
  const mount = async props => {
    await act(async () => { view = render(<ManualJobForm initialValue={draft} onSuccess={onSuccess} {...props} />); });
  };
  const type = value => fireEvent.change(screen.getByRole('combobox', { name: 'Search Company' }), { target: { value } });
  const tick = async ms => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  const search = async value => { type(value); await tick(300); };
  const reads = () => requests.filter(request => request.url.pathname === '/api/companies');
  const retained = () => {
    expect(screen.getByLabelText('Job Title *')).toHaveValue(draft.title);
    expect(screen.getByLabelText('Description')).toHaveValue(draft.description);
    expect(onSuccess).not.toHaveBeenCalled();
    expect(requests.every(request => !request.options.method || request.options.method === 'GET')).toBe(true);
    expect(window.sessionStorage.length).toBe(0);
  };

  it.each(['POST', 'PATCH'])('retries the exact query once, retains its error pending and returns native focus (%s)', async method => {
    await mount({ method, endpoint: method === 'PATCH' ? '/jobs/manual/edit-job' : '/jobs/manual' });
    await search('  Acme 中文  ');
    const retry = screen.getByRole('button', { name: 'Retry company search' });
    let release;
    lookup = () => new Promise(resolve => { release = resolve; });
    retry.focus();
    await act(async () => { fireEvent.click(retry); fireEvent.click(retry); });
    expect(reads()).toHaveLength(2);
    expect(reads()[1].url.search).toBe(reads()[0].url.search);
    expect(reads()[1].url.searchParams.get('q')).toBe('Acme 中文');
    expect(retry).toHaveAttribute('aria-disabled', 'true');
    expect(retry).toHaveFocus();
    expect(screen.getByText('first-company-id')).toBeInTheDocument();
    expect(screen.queryByText(/No company suggestions/)).not.toBeInTheDocument();
    await act(async () => { release(response({ items: [company] })); });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const input = screen.getByRole('combobox', { name: 'Search Company' });
    expect(input).toHaveValue('  Acme 中文  '); expect(input).toHaveFocus();
    expect(screen.getByRole('option', { name: /Recovered Company/ })).toBeInTheDocument();
    fireEvent.keyDown(input, { key: 'ArrowDown' }); fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('Selected: Recovered Company')).toBeInTheDocument();
    retained();
  });

  it('requests a lookup projection and selects its persisted identity without Company detail fields', async () => {
    lookup = () => response({ items: [company] });
    await mount(); await search('Recovered');
    const request = reads()[0];
    expect(request.url.searchParams.get('projection')).toBe('lookup');
    expect(request.url.searchParams.get('status')).toBe('all');
    expect(request.url.searchParams.get('page')).toBe('1');
    expect(request.url.searchParams.get('page_size')).toBe('10');
    const input = screen.getByRole('combobox', { name: 'Search Company' });
    expect(screen.getByRole('option', { name: /Recovered Company/ })).toHaveTextContent('香港');
    fireEvent.keyDown(input, { key: 'ArrowDown' }); fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByText('Selected: Recovered Company')).toBeInTheDocument();
    expect(input).toHaveValue(company.name); retained();
  });

  it.each(['POST', 'PATCH'].flatMap(method => [
    [method, 'composition', { isComposing: true, keyCode: 13 }],
    [method, 'IME boundary', { isComposing: false, keyCode: 229 }],
  ]))('IME Company %s %s keys retain candidates and selection until ordinary keys', async (method, _label, keyboard) => {
    const other = { id: 'other', name: '中文 Other Company' };
    lookup = () => response({ items: [company, other] });
    await mount({ method, endpoint: method === 'PATCH' ? '/jobs/manual/edit-job' : '/jobs/manual' });
    await search('中文');
    const input = screen.getByRole('combobox', { name: 'Search Company' });
    input.focus(); fireEvent.compositionStart(input);
    for (const key of ['ArrowDown', 'ArrowUp']) {
      const uncancelled = fireEvent.keyDown(input, { key, ...keyboard });
      expect(input).not.toHaveAttribute('aria-activedescendant');
      expect(uncancelled).toBe(true);
    }
    fireEvent.compositionEnd(input, { data: '中文' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    const active = input.getAttribute('aria-activedescendant');
    expect(document.getElementById(active)).toHaveTextContent(company.name);
    fireEvent.compositionStart(input);
    for (const key of ['ArrowUp', 'ArrowDown', 'Enter']) {
      expect(fireEvent.keyDown(input, { key, ...keyboard })).toBe(true);
      expect(input).toHaveAttribute('aria-activedescendant', active);
      expect(input).toHaveValue('中文');
      expect(within(screen.getByRole('listbox', { name: 'Company suggestions' })).getAllByRole('option')).toHaveLength(2);
      expect(screen.queryByText(`Selected: ${company.name}`)).not.toBeInTheDocument();
    }
    expect(input).toHaveFocus(); retained();
    fireEvent.compositionEnd(input, { data: '中文' });
    fireEvent.keyDown(input, { key: 'ArrowUp' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(input).toHaveValue(other.name);
    expect(screen.getByText(`Selected: ${other.name}`)).toBeInTheDocument();
    expect(document.getElementById(input.getAttribute('aria-controls'))).not.toBeVisible();
    retained();
  });

  it('retains deliberate focus departure while same-query recovery completes', async () => {
    await mount(); await search('Acme');
    let release; lookup = () => new Promise(resolve => { release = resolve; });
    const retry = screen.getByRole('button', { name: 'Retry company search' }); retry.focus();
    await act(async () => { fireEvent.click(retry); });
    screen.getByLabelText('Job Title *').focus();
    await act(async () => { release(response({ items: [company] })); });
    expect(screen.getByLabelText('Job Title *')).toHaveFocus(); retained();
  });

  it('shows only a valid accepted empty result and removes it synchronously when another query starts', async () => {
    lookup = () => response({ items: [] }); await mount();
    expect(screen.queryByText(/No company suggestions/)).not.toBeInTheDocument();
    await search('No matching company');
    const result = screen.getByRole('status', { name: 'Company search results' });
    expect(result).toHaveTextContent('No company suggestions found for “No matching company”');
    expect(result).toHaveTextContent('Try another name or choose New Company');
    expect(screen.getByRole('combobox', { name: 'Search Company' })).toHaveAttribute('aria-describedby', result.id);
    type('Later query');
    expect(screen.queryByRole('status', { name: 'Company search results' })).not.toBeInTheDocument();
    await tick(299); expect(reads()).toHaveLength(1);
    await tick(1); expect(reads()).toHaveLength(2);
    expect(screen.getByRole('status', { name: 'Company search results' })).toHaveTextContent('Later query');
    fireEvent.click(screen.getByLabelText('New Company'));
    expect(screen.queryByRole('status', { name: 'Company search results' })).not.toBeInTheDocument(); retained();
  });

  it('removes previous suggestions and active selection before the new query debounce settles', async () => {
    lookup = () => response({ items: [company] }); await mount(); await search('Old');
    const input = screen.getByRole('combobox', { name: 'Search Company' });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    expect(input).toHaveAttribute('aria-activedescendant');
    type('Current');
    expect(screen.queryByRole('option', { name: /Recovered Company/ })).not.toBeInTheDocument();
    expect(input).not.toHaveAttribute('aria-activedescendant');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.queryByText('Selected: Recovered Company')).not.toBeInTheDocument();
    expect(input).toHaveValue('Current'); retained();
  });

  it.each(['success', 'failure'])('discards an obsolete retry %s after query replacement and aborts on unmount', async outcome => {
    await mount(); await search('Old');
    let release; lookup = () => new Promise(resolve => { release = resolve; });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry company search' })); });
    const retryRead = reads()[1];
    type('Current');
    expect(retryRead.options.signal.aborted).toBe(true);
    lookup = () => failure('current-company-id'); await tick(300);
    await act(async () => { release(outcome === 'success' ? response({ items: [company] }) : failure('obsolete-company-id')); });
    expect(screen.getByText('current-company-id')).toBeInTheDocument();
    expect(screen.queryByText('obsolete-company-id')).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Recovered Company/ })).not.toBeInTheDocument();
    lookup = (_query, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry company search' })); });
    const last = reads().at(-1); view.unmount(); view = null;
    expect(last.options.signal.aborted).toBe(true); retainedAfterUnmount();
  });

  function retainedAfterUnmount() {
    expect(onSuccess).not.toHaveBeenCalled();
    expect(requests.every(request => !request.options.method || request.options.method === 'GET')).toBe(true);
  }

  it('treats malformed lookup responses as recoverable failures and keeps Employment Types independent', async () => {
    filters = () => response({ detail: 'Employment lookup unavailable' }, 503, 'employment-owned-id');
    lookup = () => response({ items: [null] }); await mount(); await search('Acme');
    expect(screen.getByRole('alert', { name: 'Company search read error' })).toHaveTextContent('Company search response is unavailable');
    expect(screen.queryByText(/No company suggestions/)).not.toBeInTheDocument();
    lookup = () => response({ items: [] });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry company search' })); });
    expect(screen.getByRole('status', { name: 'Company search results' })).toHaveTextContent('Acme');
    expect(screen.getByText('employment-owned-id')).toBeInTheDocument(); retained();
  });

  it('rejects duplicate lookup identities, retains the draft and accepts only an exact GET retry', async () => {
    lookup = () => response({ items: [
      company,
      { ...company, id: company.id, name: 'Ambiguous second Company', location: 'Kowloon' },
    ] });
    await mount();
    await search('  Recovered  ');
    const alert = screen.getByRole('alert', { name: 'Company search read error' });
    expect(alert).toHaveTextContent('Company search response is unavailable');
    const suggestions = document.getElementById(screen.getByRole('combobox', { name: 'Search Company' }).getAttribute('aria-controls'));
    expect(suggestions.querySelector('[role="option"]')).toBeNull();
    expect(screen.getByLabelText('Job Title *')).toHaveValue(draft.title);
    expect(screen.getByLabelText('Description')).toHaveValue(draft.description);

    lookup = () => response({ items: [company] });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry company search' })); });
    expect(screen.getByRole('option', { name: /Recovered Company/ })).toBeInTheDocument();
    expect(reads()).toHaveLength(2);
    expect(reads()[1].url.search).toBe(reads()[0].url.search);
    expect(requests.every(request => !request.options.method || request.options.method === 'GET')).toBe(true);
    retained();
  });

  it('releases a timed-out retry for another explicit GET without losing query or native focus', async () => {
    await mount(); await search('Slow');
    lookup = (_query, options) => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
    const retry = screen.getByRole('button', { name: 'Retry company search' }); retry.focus();
    await act(async () => { fireEvent.click(retry); }); await tick(15000);
    expect(screen.getByRole('alert', { name: 'Company search read error' })).toHaveTextContent(/timed out/i);
    expect(screen.queryByText('first-company-id')).not.toBeInTheDocument();
    expect(retry).toHaveAttribute('aria-disabled', 'false'); expect(retry).toHaveFocus();
    expect(reads()).toHaveLength(2);
    lookup = () => response({ items: [company] });
    await act(async () => { fireEvent.click(retry); });
    expect(reads()).toHaveLength(3);
    expect(screen.getByRole('combobox', { name: 'Search Company' })).toHaveValue('Slow'); retained();
  });

  it('retains an unconfirmed save through remount and never reopens Company lookup under field locks', async () => {
    lookup = () => response({ items: [company] }); await mount(); await search('Recovered');
    const input = screen.getByRole('combobox', { name: 'Search Company' });
    fireEvent.keyDown(input, { key: 'ArrowDown' }); fireEvent.keyDown(input, { key: 'Enter' });
    const fetch = globalThis.fetch, saves = [];
    vi.stubGlobal('fetch', vi.fn((request, options = {}) => {
      if (options.method === 'POST') { saves.push({ request, options }); return Promise.reject(new TypeError('Lost save response')); }
      return fetch(request, options);
    }));
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Add Job', exact: true })); });
    expect(screen.getByRole('button', { name: 'Retry previous save' })).toBeEnabled();
    expect(input).toBeDisabled(); expect(reads()).toHaveLength(1);
    const stored = window.sessionStorage.getItem(window.sessionStorage.key(0));
    view.unmount(); await mount();
    expect(screen.getByRole('combobox', { name: 'Search Company' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Retry company search' })).not.toBeInTheDocument();
    await tick(1000); expect(reads()).toHaveLength(1); expect(saves).toHaveLength(1);
    expect(window.sessionStorage.getItem(window.sessionStorage.key(0))).toBe(stored);
    expect(screen.getByLabelText('Job Title *')).toHaveValue(draft.title);
    expect(onSuccess).not.toHaveBeenCalled();
  });
});
