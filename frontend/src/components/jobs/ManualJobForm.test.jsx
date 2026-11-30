import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ManualJobForm from './ManualJobForm';

const initialValue = {
  title: 'Original engineer', description: 'Original description',
  company: { mode: 'new', name: 'Original company', website: 'example.com', location: 'Central' },
  details: { salaryMin: '20000', salaryMax: '40000', employmentTypeCodes: ['full_time'], experienceMin: '3' },
};
const saved = { id: 'saved-job', title: 'Original engineer' };
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });
const key = (init) => new Headers(init.headers).get('Idempotency-Key');

function installFetch(onSave) {
  globalThis.fetch = vi.fn((input, init = {}) => {
    if (String(input).includes('/jobs/filters')) {
      return Promise.resolve(response({ employment_types: [{ code: 'full_time', label: 'Full-time' }] }));
    }
    if (['POST', 'PATCH'].includes(init.method)) return onSave(init, String(input));
    return Promise.reject(new Error(`Unexpected fetch: ${input}`));
  });
}

describe('Manual Job command recovery', () => {
  beforeEach(() => window.sessionStorage.clear());
  afterEach(() => { vi.restoreAllMocks(); vi.useRealTimers(); });

  function installCompanySuggestions() {
    globalThis.fetch = vi.fn((input) => {
      const url = String(input);
      if (url.includes('/jobs/filters')) {
        return Promise.resolve(response({ employment_types: [] }));
      }
      if (url.includes('/companies?')) {
        return Promise.resolve(response({
          items: [
            { id: 'company-1', name: 'Acme Engineering', location: 'Central' },
            { id: 'company-2', name: 'Acme Labs', location: 'Wan Chai' },
          ],
        }));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
  }

  it('exposes company suggestions through combobox active-descendant semantics', async () => {
    installCompanySuggestions();
    const user = userEvent.setup();
    render(<ManualJobForm />);

    const input = screen.getByRole('combobox', { name: 'Search Company' });
    await user.type(input, 'Acme');
    const listbox = await screen.findByRole('listbox', { name: 'Company suggestions' });
    const options = within(listbox).getAllByRole('option');

    expect(input).toHaveAttribute('aria-autocomplete', 'list');
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(input).toHaveAttribute('aria-controls', listbox.id);
    expect(input).not.toHaveAttribute('aria-activedescendant');
    expect(options).toHaveLength(2);

    await user.keyboard('{ArrowDown}');
    expect(input).toHaveAttribute('aria-activedescendant', options[0].id);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    await user.keyboard('{Enter}');

    expect(input).toHaveValue('Acme Engineering');
    expect(input).toHaveAttribute('aria-expanded', 'false');
    expect(input).not.toHaveAttribute('aria-activedescendant');
    expect(screen.getByText('Selected: Acme Engineering')).toBeInTheDocument();
  });

  it('selects a company suggestion with a pointer without moving focus from the input', async () => {
    installCompanySuggestions();
    const user = userEvent.setup();
    render(<ManualJobForm />);

    const input = screen.getByRole('combobox', { name: 'Search Company' });
    await user.type(input, 'Acme');
    const option = await screen.findByRole('option', { name: /Acme Labs Wan Chai/ });
    await user.click(option);

    expect(input).toHaveValue('Acme Labs');
    expect(document.activeElement).toBe(input);
    expect(screen.getByText('Selected: Acme Labs')).toBeInTheDocument();
  });

  it('recovers a failed employment type lookup without losing the draft or sending a save', async () => {
    const filterRequests = [];
    const saveRequests = [];
    let resolveRetry;
    const retryResponse = new Promise((resolve) => { resolveRetry = resolve; });
    globalThis.fetch = vi.fn((input, init = {}) => {
      const url = String(input);
      if (url.includes('/jobs/filters')) {
        filterRequests.push({ input, init });
        return filterRequests.length === 1
          ? Promise.reject(new Error('Employment types unavailable'))
          : retryResponse;
      }
      if (['POST', 'PATCH'].includes(init.method)) {
        saveRequests.push({ input, init });
        return Promise.resolve(response(saved));
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`));
    });
    const user = userEvent.setup();
    render(<ManualJobForm initialValue={initialValue} />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Employment types unavailable');
    expect(screen.getByRole('button', { name: 'Retry employment types' })).toBeEnabled();
    expect(screen.getByLabelText('Job Title *')).toHaveValue('Original engineer');
    const employmentTypes = screen.getByLabelText('Employment Types');
    expect(employmentTypes).toHaveAttribute('aria-busy', 'false');
    expect(employmentTypes).toHaveAttribute('aria-describedby', screen.getByRole('alert').id);
    await user.click(screen.getByRole('button', { name: 'Retry employment types' }));
    expect(screen.getByRole('button', { name: 'Retry employment types' })).toBeDisabled();
    expect(employmentTypes).toHaveAttribute('aria-busy', 'true');
    expect(filterRequests).toHaveLength(2);
    expect(filterRequests[1].init.method).toBeUndefined();
    expect(saveRequests).toHaveLength(0);

    resolveRetry(response({ employment_types: [{ code: 'full_time', label: 'Full-time' }] }));
    await user.click(screen.getByText('Optional job details'));
    await screen.findByRole('option', { name: 'Full-time' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry employment types' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Job Title *')).toHaveValue('Original engineer');
    expect(employmentTypes).toHaveValue(['full_time']);
    expect(employmentTypes).toHaveAttribute('aria-busy', 'false');
    expect(employmentTypes).not.toHaveAttribute('aria-describedby');
  });

  it('allows correction after a definitive rejection and uses a new key for changed facts', async () => {
    const attempts = [];
    installFetch((init) => {
      attempts.push(init);
      return Promise.resolve(attempts.length === 1
        ? response({ detail: 'Invalid experience range' }, 422) : response(saved));
    });
    const user = userEvent.setup();
    render(<ManualJobForm initialValue={initialValue} />);
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid experience range');
    expect(screen.getByLabelText('Job Title *')).toBeEnabled();
    expect(window.sessionStorage.length).toBe(0);
    await user.clear(screen.getByLabelText('Job Title *'));
    await user.type(screen.getByLabelText('Job Title *'), 'Corrected engineer');
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    await waitFor(() => expect(attempts).toHaveLength(2));
    expect(key(attempts[1])).not.toBe(key(attempts[0]));
  });

  it('replays an explicitly confirmed duplicate after remount without losing its approval', async () => {
    const attempts = [];
    const onSuccess = vi.fn();
    installFetch((init) => {
      attempts.push(init);
      if (attempts.length === 1) return Promise.resolve(response({ detail: {
        code: 'duplicate_candidates', message: 'Possible duplicate', confirmation: 'approved-token',
      } }, 409));
      if (attempts.length === 2) return Promise.reject(new TypeError('Lost approved response'));
      return Promise.resolve(response(saved));
    });
    const user = userEvent.setup();
    const view = render(<ManualJobForm initialValue={initialValue} onSuccess={onSuccess} />);
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    await user.click(await screen.findByRole('button', { name: 'Add anyway' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Lost approved response');
    view.unmount();
    render(<ManualJobForm onSuccess={onSuccess} />);
    expect(screen.queryByRole('button', { name: 'Add anyway' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Retry previous save' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(saved));
    expect(attempts[2].body).toBe(attempts[1].body);
    expect(JSON.parse(attempts[2].body).duplicate_confirmation).toBe('approved-token');
    expect(attempts.map(key)).toEqual([key(attempts[0]), key(attempts[0]), key(attempts[0])]);
  });

  it('isolates per-Job edit recovery from another edit and create, including endpoint changes', async () => {
    const attempts = [];
    installFetch((init, url) => { attempts.push({ init, url }); return Promise.reject(new TypeError('Lost edit response')); });
    const user = userEvent.setup();
    const view = render(<ManualJobForm endpoint="/jobs/manual/one" method="PATCH" initialValue={initialValue} submitLabel="Save Job" />);
    await user.click(screen.getByRole('button', { name: 'Save Job' }));
    await screen.findByRole('alert');
    view.rerender(<ManualJobForm endpoint="/jobs/manual/two" method="PATCH" submitLabel="Save Job" />);
    expect(screen.getByLabelText('Job Title *')).toHaveValue('');
    expect(screen.queryByRole('button', { name: 'Retry previous save' })).not.toBeInTheDocument();
    view.rerender(<ManualJobForm />);
    expect(screen.getByLabelText('Job Title *')).toHaveValue('');
    view.rerender(<ManualJobForm endpoint="/jobs/manual/one" method="PATCH" submitLabel="Save Job" />);
    expect(screen.getByLabelText('Job Title *')).toHaveValue('Original engineer');
    expect(screen.getByLabelText('Salary Min')).toHaveValue(20000);
    expect(screen.getByLabelText('Exp. Min (years)')).toHaveValue(3);
    await user.click(screen.getByRole('button', { name: 'Retry previous save' }));
    expect(attempts[1].url).toBe('/api/jobs/manual/one');
    expect(attempts[1].init.body).toBe(attempts[0].init.body);
    expect(key(attempts[1].init)).toBe(key(attempts[0].init));
  });

  it('dispatches only once for two submissions before a render and locks every editable field', async () => {
    const submit = vi.fn(() => new Promise(() => {}));
    installFetch(submit);
    const view = render(<ManualJobForm initialValue={initialValue} />);
    const form = screen.getByRole('button', { name: 'Add Job' }).closest('form');
    act(() => { fireEvent.submit(form); fireEvent.submit(form); });
    expect(submit).toHaveBeenCalledTimes(1);
    for (const label of ['Job Title *', 'Description', 'Company Name *', 'Website', 'Salary Min', 'Employment Types']) {
      expect(screen.getByLabelText(label)).toBeDisabled();
    }
    view.unmount();
  });

  it('aborts on unmount and ignores a late old acknowledgement while a new command is pending', async () => {
    const attempts = [];
    let finishOld;
    const oldSuccess = vi.fn();
    const newSuccess = vi.fn();
    installFetch((init) => {
      attempts.push(init);
      if (attempts.length === 1) return new Promise((resolve) => { finishOld = resolve; });
      if (attempts.length === 2) return Promise.resolve(response(saved));
      return Promise.reject(new TypeError('New command still pending'));
    });
    const user = userEvent.setup();
    const first = render(<ManualJobForm initialValue={initialValue} onSuccess={oldSuccess} />);
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    first.unmount();
    expect(attempts[0].signal.aborted).toBe(true);
    const second = render(<ManualJobForm onSuccess={newSuccess} />);
    await user.click(screen.getByRole('button', { name: 'Retry previous save' }));
    await waitFor(() => expect(newSuccess).toHaveBeenCalledOnce());
    await user.clear(screen.getByLabelText('Job Title *'));
    await user.type(screen.getByLabelText('Job Title *'), 'Another command');
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    await screen.findByRole('alert');
    await act(async () => { finishOld(response(saved)); });
    expect(oldSuccess).not.toHaveBeenCalled();
    second.unmount();
    await act(async () => { render(<ManualJobForm />); });
    expect(screen.getByLabelText('Job Title *')).toHaveValue('Another command');
    expect(screen.getByRole('button', { name: 'Retry previous save' })).toBeEnabled();
    expect(key(attempts[2])).not.toBe(key(attempts[0]));
  });

  it.each(['fetch', 'body'])('bounds a hanging %s and retains the exact command for retry', async (hang) => {
    vi.useFakeTimers();
    const attempts = [];
    installFetch((init) => {
      attempts.push(init);
      if (attempts.length > 1) return Promise.resolve(response(saved));
      const blocked = () => new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
      });
      return hang === 'fetch' ? blocked() : Promise.resolve({ ok: true, status: 200, json: blocked });
    });
    let view;
    try {
      await act(async () => { view = render(<ManualJobForm initialValue={initialValue} />); });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Add Job' })); });
      await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
      expect(screen.getByRole('alert')).toHaveTextContent(/timed out/i);
      expect(attempts[0].signal.aborted).toBe(true);
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Retry previous save' })); });
      expect(attempts[1].body).toBe(attempts[0].body);
      expect(key(attempts[1])).toBe(key(attempts[0]));
      expect(window.sessionStorage.length).toBe(0);
    } finally { view?.unmount(); }
  });

  it('keeps recovery when a successful response body is unreadable', async () => {
    installFetch(() => Promise.resolve({ ok: true, status: 200, json: async () => { throw new SyntaxError('Truncated JSON'); } }));
    const user = userEvent.setup();
    const onSuccess = vi.fn();
    render(<ManualJobForm initialValue={initialValue} onSuccess={onSuccess} />);
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('could not be confirmed');
    expect(onSuccess).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Retry previous save' })).toBeEnabled();
    expect(window.sessionStorage.length).toBe(1);
  });

  it.each([
    { status: 408, code: 'request_timeout' },
    { status: 409, code: 'idempotency_key_conflict' },
  ])('retains an unconfirmed command on $status/$code', async ({ status, code }) => {
    const submit = vi.fn(() => Promise.resolve(response({ detail: { code, message: 'Unconfirmed result' } }, status)));
    installFetch(submit);
    const user = userEvent.setup();
    render(<ManualJobForm initialValue={initialValue} />);
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Unconfirmed result');
    expect(screen.getByRole('button', { name: 'Retry previous save' })).toBeEnabled();
    expect(screen.getByLabelText('Job Title *')).toBeDisabled();
    expect(submit).toHaveBeenCalledOnce();
    expect(window.sessionStorage.length).toBe(1);
  });

  it('does not dispatch if recovery cannot be stored and can retry after storage recovers', async () => {
    const submit = vi.fn(() => Promise.resolve(response(saved)));
    installFetch(submit);
    const write = vi.spyOn(Object.getPrototypeOf(window.sessionStorage), 'setItem').mockImplementation(() => { throw new Error('Quota exceeded'); });
    const user = userEvent.setup();
    render(<ManualJobForm initialValue={initialValue} />);
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(screen.getByRole('alert')).toHaveTextContent('No request was sent');
    expect(submit).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Job Title *')).toBeEnabled();
    write.mockRestore();
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    await waitFor(() => expect(submit).toHaveBeenCalledOnce());
  });

  it('blocks unreadable recovery until an explicit check succeeds', async () => {
    installFetch(vi.fn());
    const read = vi.spyOn(Object.getPrototypeOf(window.sessionStorage), 'getItem').mockImplementation(() => { throw new Error('Storage denied'); });
    const user = userEvent.setup();
    render(<ManualJobForm initialValue={initialValue} />);
    expect(screen.getByText(/previous save could not be read/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add Job' })).toBeDisabled();
    read.mockRestore();
    await user.click(screen.getByRole('button', { name: 'Check saved command' }));
    expect(screen.getByRole('button', { name: 'Add Job' })).toBeEnabled();
  });

  it('preserves malformed saved recovery without crashing or overwriting it', async () => {
    installFetch(() => Promise.reject(new TypeError('Lost response')));
    const user = userEvent.setup();
    const first = render(<ManualJobForm initialValue={initialValue} />);
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    await screen.findByRole('alert');
    const storageKey = window.sessionStorage.key(0);
    first.unmount();
    window.sessionStorage.setItem(storageKey, '{truncated');
    await act(async () => { render(<ManualJobForm />); });
    expect(screen.getByRole('button', { name: 'Add Job' })).toBeDisabled();
    expect(screen.getByText(/previous save could not be read/)).toBeInTheDocument();
    expect(window.sessionStorage.getItem(storageKey)).toBe('{truncated');
  });

  it('keeps the command if acknowledgement cleanup fails and confirms it through replay', async () => {
    const attempts = [];
    installFetch((init) => { attempts.push(init); return Promise.resolve(response(saved)); });
    const remove = vi.spyOn(Object.getPrototypeOf(window.sessionStorage), 'removeItem').mockImplementation(() => { throw new Error('Storage denied'); });
    const onSuccess = vi.fn();
    const user = userEvent.setup();
    render(<ManualJobForm initialValue={initialValue} onSuccess={onSuccess} />);
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('recovery could not be cleared');
    expect(onSuccess).not.toHaveBeenCalled();
    remove.mockRestore();
    await user.click(screen.getByRole('button', { name: 'Retry previous save' }));
    await waitFor(() => expect(onSuccess).toHaveBeenCalledWith(saved));
    expect(key(attempts[1])).toBe(key(attempts[0]));
  });
});
