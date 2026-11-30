import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import CompaniesPage from './CompaniesPage';

const alpha = { id: 'alpha', company_id: 'alpha', name: 'Alpha Company', ai_description: null };
const beta = { id: 'beta', company_id: 'beta', name: 'Beta Company', ai_description: 'Saved Beta description' };
const zulu = { id: 'zulu', company_id: 'zulu', name: 'Zulu Company', ai_description: null };
const terminal = { id: 'terminal', status: 'completed', total_items: 1, completed_items: 1, pending_items: 0, failed_items: 0 };
const response = (data, status = 200) => ({ ok: status === 200, status, json: async () => data });
const list = (items, page = 1, total = 30) => ({ items, page, page_size: 25, total, total_pages: Math.ceil(total / 25) });

describe('Company list read recovery', () => {
  let requests;
  let listRead;
  let runRead;
  let currentRun;

  beforeEach(() => {
    requests = [];
    currentRun = null;
    runRead = async () => response(terminal);
    listRead = async (url) => {
      if (url.searchParams.get('q') === 'none') return response(list([], 1, 0));
      if (url.searchParams.get('page') === '2') return response(list([zulu], 2));
      if (url.searchParams.get('status') === 'all') return response(list([alpha, beta]));
      return response(list([alpha]));
    };
    vi.stubGlobal('fetch', vi.fn(async (input, options = {}) => {
      const url = new URL(input, 'http://localhost');
      requests.push({ url, method: options.method || 'GET', signal: options.signal });
      if (url.pathname === '/api/companies') return listRead(url, options);
      if (url.pathname === '/api/capabilities') return response({});
      if (url.pathname.endsWith('/current')) return response(currentRun);
      if (url.pathname.endsWith('/items')) return response({ items: [] });
      if (url.pathname === '/api/companies/enrichment-runs/terminal') return runRead();
      throw new Error(`Unexpected request ${url.pathname}`);
    }));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps successful cards visible during a same-scope refresh', async () => {
    const user = userEvent.setup();
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    let release;
    listRead = () => new Promise(resolve => { release = resolve; });
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
    expect(card).toBeVisible();
    expect(screen.getByRole('region', { name: 'Company results' })).toHaveAttribute('aria-busy', 'true');
    await act(async () => release(response(list([alpha]))));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Company results' })).toHaveAttribute('aria-busy', 'false'));
  });

  it('retains successful rows and pagination after a current refresh failure and retries only GET', async () => {
    const user = userEvent.setup();
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    listRead = async () => response({ detail: 'Company list delivery unavailable' }, 503);
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Company list delivery unavailable');
    expect(screen.getByRole('button', { name: 'Open details for Alpha Company' })).toBeVisible();
    expect(screen.getByText('Page 1 of 2 (30 companies)', { exact: true })).toBeVisible();
    expect(screen.queryByText('No companies matched the current query.')).not.toBeInTheDocument();
    listRead = async () => response(list([alpha, beta]));
    await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
    expect(await screen.findByRole('button', { name: 'Open details for Beta Company' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(requests.every(request => request.method === 'GET')).toBe(true);
  });

  it('distinguishes unavailable counts from a successful empty search', async () => {
    const user = userEvent.setup();
    listRead = async () => response({ detail: 'Initial read unavailable' }, 503);
    render(<CompaniesPage />);
    await screen.findByRole('alert');
    expect(screen.getByText('Visible results').parentElement).toHaveTextContent('—');
    expect(screen.queryByText('No companies matched the current query.')).not.toBeInTheDocument();
    listRead = async () => response(list([], 1, 0));
    await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
    expect(await screen.findByText('No companies matched the current query.')).toBeVisible();
    expect(screen.getByText('Visible results').parentElement).toHaveTextContent('0');
  });

  it.each([
    ['null rows', { items: null, total: 0, total_pages: 0 }],
    ['invalid total', { ...list([alpha]), total: 'unavailable' }],
    ['missing page count', { items: [alpha], total: 30 }],
    ['duplicate row identity', list([alpha, { ...beta, id: alpha.id }])],
  ])('retains the complete accepted list after an unusable HTTP200 with %s', async (_label, payload) => {
    const user = userEvent.setup();
    render(<CompaniesPage />);
    const card = await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    listRead = async () => response(payload);
    await user.click(screen.getByRole('button', { name: 'Refresh companies', exact: true }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Company list response is incomplete or invalid');
    expect(card).toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2 (30 companies)', { exact: true })).toBeVisible();
    expect(screen.getByText('Visible results').parentElement).toHaveTextContent('1');
    expect(screen.queryByText('No companies matched the current query.')).not.toBeInTheDocument();
    listRead = async () => response(list([alpha, beta]));
    await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
    expect(await screen.findByRole('button', { name: 'Open details for Beta Company' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(requests.every(request => request.method === 'GET')).toBe(true);
  });

  it('keeps initial counts unknown after a malformed empty200 and accepts a real empty retry', async () => {
    const user = userEvent.setup();
    listRead = async () => response({ items: null, total: 0, total_pages: 0 });
    render(<CompaniesPage />);
    await screen.findByRole('alert');
    expect(screen.getByText('Visible results').parentElement).toHaveTextContent('—');
    expect(screen.queryByText('No companies matched the current query.')).not.toBeInTheDocument();
    listRead = async () => response(list([], 1, 0));
    await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
    expect(await screen.findByText('No companies matched the current query.')).toBeVisible();
  });

  it('keeps initial duplicate-identity counts unknown and accepts only a unique-ID retry', async () => {
    const user = userEvent.setup();
    listRead = async () => response(list([alpha, { ...beta, id: alpha.id }]));
    render(<CompaniesPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent('Company list response is incomplete or invalid');
    expect(screen.getByText('Visible results').parentElement).toHaveTextContent('—');
    expect(screen.queryByRole('button', { name: 'Open details for Beta Company' })).not.toBeInTheDocument();
    listRead = async () => response(list([alpha, beta]));
    await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
    await user.click(await screen.findByRole('button', { name: 'Open details for Beta Company' }));
    expect(within(screen.getByRole('dialog')).getByText('Saved Beta description')).toBeVisible();
    expect(requests.every(request => request.method === 'GET')).toBe(true);
  });

  it.each(['invalid pages', 'duplicate identities'])('rejects %s before shrinking the requested page', async kind => {
    const user = userEvent.setup();
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    await user.click(screen.getByRole('button', { name: 'Next', exact: true }));
    await screen.findByRole('button', { name: 'Open details for Zulu Company' });
    const readsBefore = requests.filter(request => request.url.pathname === '/api/companies').length;
    listRead = async () => response(kind === 'invalid pages'
      ? { ...list([zulu], 2), total_pages: null }
      : { ...list([zulu, { ...zulu, name: 'Wrong duplicate page' }], 2), total_pages: 0 });
    await user.click(screen.getByRole('button', { name: 'Refresh companies', exact: true }));
    await screen.findByRole('alert');
    expect(screen.getByText(/^Showing:/)).toHaveTextContent('Page 2');
    expect(screen.queryByText(/^Requested:/)).not.toBeInTheDocument();
    expect(screen.getByText('Page 2 of 2 (30 companies)', { exact: true })).toBeVisible();
    expect(requests.filter(request => request.url.pathname === '/api/companies')).toHaveLength(readsBefore + 1);
    listRead = async () => response(list([zulu], 2));
    await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(requests.at(-1).url.searchParams.get('page')).toBe('2');
  });

  it('preserves the same saved dialog through malformed background200 and its GET retry', async () => {
    const user = userEvent.setup();
    currentRun = terminal;
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    await user.selectOptions(screen.getByLabelText('Status', { exact: true }), 'all');
    const card = await screen.findByRole('button', { name: 'Open details for Beta Company' });
    let finishRun;
    runRead = () => new Promise(resolve => { finishRun = resolve; });
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await user.click(card);
    const dialog = screen.getByRole('dialog');
    listRead = async () => response({ items: null, total: 0, total_pages: 0 });
    await act(async () => finishRun(response(terminal)));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Company list response is incomplete or invalid');
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(within(dialog).getByText('Saved Beta description')).toBeVisible();
    listRead = async () => response(list([alpha, beta]));
    await user.click(within(dialog).getByRole('button', { name: 'Retry company list', exact: true }));
    await waitFor(() => expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByRole('dialog')).toBe(dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Close company details' }));
    expect(card).toHaveFocus();
    expect(requests.every(request => request.method === 'GET')).toBe(true);
  });

  it('rejects conflicting duplicate identity during saved-detail refresh and keeps exact evidence until GET recovery', async () => {
    const user = userEvent.setup();
    currentRun = terminal;
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    await user.selectOptions(screen.getByLabelText('Status', { exact: true }), 'all');
    const card = await screen.findByRole('button', { name: 'Open details for Beta Company' });
    let finishRun;
    runRead = () => new Promise(resolve => { finishRun = resolve; });
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await user.click(card);
    const dialog = screen.getByRole('dialog');
    listRead = async () => response(list([
      { ...beta, name: 'Wrong first Company', ai_description: 'Wrong first saved evidence' },
      { ...beta, name: 'Wrong second Company', company_id: 'other-source', ai_description: 'Wrong second saved evidence' },
    ]));
    await act(async () => finishRun(response(terminal)));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Company list response is incomplete or invalid');
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(within(dialog).getByRole('heading', { level: 2 })).toHaveTextContent('Beta Company');
    expect(within(dialog).getByText('Saved Beta description')).toBeVisible();
    expect(screen.queryByText('Wrong first saved evidence')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open details for Wrong second Company' })).not.toBeInTheDocument();
    listRead = async () => response(list([alpha, { ...beta, ai_description: 'Current verified Beta description' }]));
    await user.click(within(dialog).getByRole('button', { name: 'Retry company list', exact: true }));
    expect(await within(dialog).findByText('Current verified Beta description')).toBeVisible();
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close company details' }));
    expect(card).toHaveFocus();
    expect(requests.every(request => request.method === 'GET')).toBe(true);
  });

  it.each([
    ['null row', null],
    ['description object', { ...beta, ai_description: { text: 'unusable' } }],
    ['name object', { ...beta, name: { text: 'unusable' } }],
    ['duplicate id', { ...zulu, name: 'Ambiguous second row' }],
  ])('rejects a mixed200 containing a %s without accepting partial new rows', async (_label, badRow) => {
    const user = userEvent.setup();
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    listRead = async () => response(list([{ ...zulu, name: 'New partial row' }, badRow]));
    await user.click(screen.getByRole('button', { name: 'Refresh companies', exact: true }));
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Open details for Alpha Company' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Open details for New partial row' })).not.toBeInTheDocument();
    expect(screen.getByText('Page 1 of 2 (30 companies)', { exact: true })).toBeVisible();
  });

  it('keeps prior zero and later input separate from a malformed changed search and exact retry', async () => {
    const user = userEvent.setup();
    listRead = async () => response(list([], 1, 0));
    render(<CompaniesPage />);
    await screen.findByText('No companies matched the current query.');
    listRead = async () => response({ items: null, total: 0, total_pages: 0 });
    await user.type(screen.getByLabelText('Search companies'), 'beta');
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
    await screen.findByRole('alert');
    await user.clear(screen.getByLabelText('Search companies'));
    await user.type(screen.getByLabelText('Search companies'), 'later unapplied input');
    expect(screen.getByText('The last loaded search had no matching companies.')).toBeVisible();
    expect(screen.queryByText('No companies matched the current query.')).not.toBeInTheDocument();
    expect(screen.getByText(/^Requested:/)).toHaveTextContent('Name contains “beta”');
    listRead = async () => response(list([beta], 1, 1));
    await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
    await screen.findByRole('button', { name: 'Open details for Beta Company' });
    expect(screen.getByLabelText('Search companies')).toHaveValue('later unapplied input');
    expect(requests.at(-1).url.searchParams.get('q')).toBe('beta');
  });

  it('ignores superseded malformed200 while the new search remains pending', async () => {
    const user = userEvent.setup();
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    const deferred = [];
    listRead = (_url, options) => new Promise(resolve => { deferred.push({ resolve, signal: options.signal }); });
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
    await user.type(screen.getByLabelText('Search companies'), 'beta');
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
    expect(deferred[0].signal.aborted).toBe(true);
    await act(async () => deferred[0].resolve(response({ items: [null], total: null, total_pages: null })));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Company results' })).toHaveAttribute('aria-busy', 'true');
    await act(async () => deferred[1].resolve(response(list([beta], 1, 1))));
    await screen.findByRole('button', { name: 'Open details for Beta Company' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('labels the retained page separately after a failed page request and retries that requested page', async () => {
    const user = userEvent.setup();
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    listRead = async () => response({ detail: 'Page two unavailable' }, 503);
    await user.click(screen.getByRole('button', { name: 'Next', exact: true }));
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Open details for Alpha Company' })).toBeVisible();
    expect(screen.getByText(/^Showing:/)).toHaveTextContent('Page 1');
    expect(screen.getByText(/^Requested:/)).toHaveTextContent('Page 2');
    expect(screen.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
    listRead = async () => response(list([zulu], 2));
    await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
    expect(await screen.findByRole('button', { name: 'Open details for Zulu Company' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Open details for Alpha Company' })).not.toBeInTheDocument();
    expect(requests.at(-1).url.searchParams.get('page')).toBe('2');
    expect(screen.getByText(/^Showing:/)).toHaveTextContent('Page 2');
    expect(screen.queryByText(/^Requested:/)).not.toBeInTheDocument();
  });

  it('keeps draft and requested query/status separate from retained rows until success', async () => {
    const user = userEvent.setup();
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    listRead = async () => response({ detail: 'Changed search unavailable' }, 503);
    await user.selectOptions(screen.getByLabelText('Status', { exact: true }), 'all');
    await screen.findByRole('alert');
    await user.type(screen.getByLabelText('Search companies'), 'beta');
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Open details for Alpha Company' })).toBeVisible();
    expect(screen.getByText(/^Showing:/)).toHaveTextContent('Needs AI');
    expect(screen.getByText(/^Requested:/)).toHaveTextContent('All · Name contains “beta”');
    expect(screen.getByLabelText('Search companies')).toHaveValue('beta');
    listRead = async () => response(list([beta], 1, 1));
    await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
    expect(await screen.findByRole('button', { name: 'Open details for Beta Company' })).toBeVisible();
    expect(requests.at(-1).url.searchParams.get('q')).toBe('beta');
    expect(requests.at(-1).url.searchParams.get('status')).toBe('all');
    expect(screen.getByText(/^Showing:/)).toHaveTextContent('All · Name contains “beta”');
  });

  it('keeps an open saved detail through terminal background refresh failure and inside-dialog retry', async () => {
    const user = userEvent.setup();
    currentRun = terminal;
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    await user.selectOptions(screen.getByLabelText('Status', { exact: true }), 'all');
    const card = await screen.findByRole('button', { name: 'Open details for Beta Company' });
    let finishRun;
    runRead = () => new Promise(resolve => { finishRun = resolve; });
    await user.click(screen.getByRole('button', { name: 'Refresh run status', exact: true }));
    await user.click(card);
    const dialog = screen.getByRole('dialog');
    listRead = async () => response({ detail: 'Background Company list failed' }, 503);
    await act(async () => finishRun(response(terminal)));
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(within(dialog).getByText('Saved Beta description')).toBeVisible();
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Background Company list failed');
    listRead = async () => response(list([{ ...beta, ai_description: 'Current Beta description' }]));
    await user.click(within(dialog).getByRole('button', { name: 'Retry company list', exact: true }));
    expect(await within(dialog).findByText('Current Beta description')).toBeVisible();
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Close company details' }));
    expect(card).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open details for Beta Company' })).toHaveFocus();
    expect(requests.every(request => request.method === 'GET')).toBe(true);
  });

  it('allows independent list recovery while the Company run remains active', async () => {
    const user = userEvent.setup();
    currentRun = { ...terminal, status: 'running', completed_items: 0, pending_items: 1 };
    runRead = async () => response(currentRun);
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    expect(screen.getByRole('button', { name: 'Search', exact: true })).toBeDisabled();
    listRead = async () => response({ detail: 'Active-run list read unavailable' }, 503);
    await user.click(screen.getByRole('button', { name: 'Refresh companies', exact: true }));
    await screen.findByRole('alert');
    expect(screen.getByRole('button', { name: 'Open details for Alpha Company' })).toBeVisible();
    listRead = async () => response(list([alpha]));
    await user.click(screen.getByRole('button', { name: 'Retry company list', exact: true }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Search', exact: true })).toBeDisabled();
    expect(requests.every(request => request.method === 'GET')).toBe(true);
  });

  it('does not present a previous empty cohort as a successful changed search after failure', async () => {
    const user = userEvent.setup();
    listRead = async () => response(list([], 1, 0));
    render(<CompaniesPage />);
    await screen.findByText('No companies matched the current query.');
    listRead = async () => response({ detail: 'New cohort unavailable' }, 503);
    await user.type(screen.getByLabelText('Search companies'), 'new cohort');
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
    await screen.findByRole('alert');
    expect(screen.getByText('The last loaded search had no matching companies.')).toBeVisible();
    expect(screen.queryByText('No companies matched the current query.')).not.toBeInTheDocument();
    expect(screen.getByText(/^Requested:/)).toHaveTextContent('Name contains “new cohort”');
    expect(screen.getByText('Visible results').parentElement).toHaveTextContent('0');
  });

  it.each([200, 503])('discards obsolete response status %s without clearing newer loading or a committed snapshot', async status => {
    const user = userEvent.setup();
    render(<CompaniesPage />);
    await screen.findByRole('button', { name: 'Open details for Alpha Company' });
    const deferred = [];
    listRead = (_url, options) => new Promise(resolve => { deferred.push({ resolve, signal: options.signal }); });
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
    await user.type(screen.getByLabelText('Search companies'), 'beta');
    await user.click(screen.getByRole('button', { name: 'Search', exact: true }));
    expect(deferred[0].signal.aborted).toBe(true);
    await act(async () => deferred[0].resolve(response(status === 503
      ? { detail: 'Obsolete failure' } : list([{ ...alpha, name: 'Obsolete Company' }]), status)));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open details for Obsolete Company' })).not.toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Company results' })).toHaveAttribute('aria-busy', 'true');
    await act(async () => deferred[1].resolve(response(list([beta], 1, 1))));
    expect(await screen.findByRole('button', { name: 'Open details for Beta Company' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
