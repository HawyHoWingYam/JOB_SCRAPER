import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import ManualJobForm from './ManualJobForm';
import JobDetailModal from '../JobDetailModal';
import fixture from '../../fixtures/job_intelligence_product_surfaces.json';

const response = (data, status = 200) => Promise.resolve({ ok: status < 400, status, json: async () => data });
const manual = { ...fixture.job_detail, id: 'manual-1', title: 'Original Manual', origin: 'manual_entry', manual_editable: true };

beforeEach(() => {
  window.sessionStorage.clear();
  globalThis.fetch = vi.fn((input) => {
    const path = new URL(String(input), 'http://localhost').pathname;
    if (path === '/api/jobs/filters') return response(fixture.job_filters);
    if (path === '/api/companies') return response({ items: [] });
    if (path.endsWith('/similar')) return response({ source_job_id: manual.id, result_source: 'similarity', recommendations: [] });
    if (path === '/api/jobs/manual-1') return response(manual);
    return Promise.reject(new Error(`Unexpected request ${input}`));
  });
});
afterEach(() => vi.restoreAllMocks());

describe('unsent Manual input', () => {
  it.each(['title', 'company-search', 'new-company', 'optional'])('keeps a changed %s when Cancel is declined, then discards only on acceptance', async (field) => {
    const user = userEvent.setup();
    const cancel = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<ManualJobForm onCancel={cancel} />);
    if (field === 'new-company') await user.click(screen.getByLabelText('New Company'));
    if (field === 'optional') await user.click(screen.getByText('Optional job details'));
    const label = { title: 'Job Title *', 'company-search': 'Search Company', 'new-company': 'Company Name *', optional: 'Job Location' }[field];
    await user.type(screen.getByLabelText(label), '未保存的内容');
    await user.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(cancel).not.toHaveBeenCalled();
    expect(screen.getByLabelText(label)).toHaveValue('未保存的内容');
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
    expect(cancel).toHaveBeenCalledOnce();
    expect(globalThis.fetch.mock.calls.some(([, init]) => init?.method)).toBe(false);
  });

  it('leaves clean or reverted fields without prompting and protects refresh only while dirty', async () => {
    const user = userEvent.setup();
    const cancel = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const view = render(<ManualJobForm onCancel={cancel} />);
    const unload = () => {
      const event = new Event('beforeunload', { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(unload()).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
    await user.type(screen.getByLabelText('Job Title *'), 'Draft');
    expect(unload()).toBe(true);
    await user.clear(screen.getByLabelText('Job Title *'));
    expect(unload()).toBe(false);
    await user.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
    expect(confirm).not.toHaveBeenCalled();
    expect(cancel).toHaveBeenCalledTimes(2);
    await user.type(screen.getByLabelText('Description'), 'Other draft');
    view.unmount();
    expect(unload()).toBe(false);
  });

  it('protects unsent input after storage fails before HTTP dispatch', async () => {
    const user = userEvent.setup();
    const cancel = vi.fn();
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    vi.spyOn(Object.getPrototypeOf(window.sessionStorage), 'setItem').mockImplementation(() => { throw new Error('Quota'); });
    render(<ManualJobForm onCancel={cancel} />);
    await user.type(screen.getByLabelText('Job Title *'), 'Not sent');
    await user.click(screen.getByLabelText('New Company'));
    await user.type(screen.getByLabelText('Company Name *'), 'Not sent company');
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(screen.getByRole('alert')).toHaveTextContent('No request was sent');
    await user.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
    expect(cancel).not.toHaveBeenCalled();
    expect(globalThis.fetch.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('marks acknowledged input clean before the owner closes and a new edit can become dirty', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const exitGuardRef = { current: null };
    const onSuccess = vi.fn(() => expect(exitGuardRef.current()).toBe(true));
    const read = globalThis.fetch;
    globalThis.fetch = vi.fn((input, init) => init?.method === 'POST' ? response({ id: 'saved', title: 'Saved' }) : read(input, init));
    render(<ManualJobForm exitGuardRef={exitGuardRef} onSuccess={onSuccess} />);
    await user.type(screen.getByLabelText('Job Title *'), 'Saved');
    await user.click(screen.getByLabelText('New Company'));
    await user.type(screen.getByLabelText('Company Name *'), 'Saved company');
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(onSuccess).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    await user.type(screen.getByLabelText('Description'), 'More changes');
    expect(exitGuardRef.current()).toBe(false);
    expect(confirm).toHaveBeenCalledOnce();
  });

  it('allows recoverable unconfirmed commands to leave without discarding their identity', async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const cancel = vi.fn();
    const read = globalThis.fetch;
    globalThis.fetch = vi.fn((input, init) => init?.method === 'POST' ? Promise.reject(new TypeError('Lost response')) : read(input, init));
    render(<ManualJobForm onCancel={cancel} />);
    await user.type(screen.getByLabelText('Job Title *'), 'Pending');
    await user.click(screen.getByLabelText('New Company'));
    await user.type(screen.getByLabelText('Company Name *'), 'Pending company');
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    await screen.findByRole('alert');
    const retained = window.sessionStorage.getItem(window.sessionStorage.key(0));
    await user.click(screen.getByRole('button', { name: 'Cancel', exact: true }));
    expect(cancel).toHaveBeenCalledOnce();
    expect(confirm).not.toHaveBeenCalled();
    expect(window.sessionStorage.getItem(window.sessionStorage.key(0))).toBe(retained);
  });
});

describe('detail exit controls', () => {
  it.each([
    ['composition', { isComposing: true, keyCode: 27 }],
    ['boundary', { isComposing: false, keyCode: 229 }],
  ])('IME %s Escape/cancel keeps unsaved Manual facts without invoking discard', async (_label, keyboard) => {
    const user = userEvent.setup(), onClose = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<JobDetailModal jobId="manual-1" apiUrl="" onClose={onClose} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Manual Job' }));
    const input = screen.getByLabelText('Description');
    await user.type(input, ' 未保存中文');
    const value = input.value;
    fireEvent.keyDown(input, { key: 'Escape', ...keyboard });
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(confirm).not.toHaveBeenCalled(); expect(onClose).not.toHaveBeenCalled();
    expect(input).toHaveValue(value); expect(input).toHaveFocus();
    expect(window.sessionStorage.length).toBe(0);
    expect(globalThis.fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
    fireEvent.keyUp(input, { key: 'Escape', ...keyboard });
    await user.keyboard('{Escape}');
    expect(confirm).toHaveBeenCalledTimes(1); expect(onClose).not.toHaveBeenCalled();
    expect(input).toHaveValue(value); expect(input).toHaveFocus();
    confirm.mockReturnValue(true); await user.keyboard('{Escape}');
    expect(confirm).toHaveBeenCalledTimes(2); expect(onClose).toHaveBeenCalledTimes(1);
  });

  it.each(['Cancel', 'Close edit form', 'Close job details', 'Escape', 'backdrop'])('guards %s without sending a save or closing on refusal', async (exit) => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    render(<JobDetailModal jobId="manual-1" apiUrl="" onClose={onClose} />);
    await user.click(await screen.findByRole('button', { name: 'Edit Manual Job' }));
    await user.type(screen.getByLabelText('Description'), ' 未保存的修改');
    const attempt = async () => {
      if (exit === 'Escape') await user.keyboard('{Escape}');
      else if (exit === 'backdrop') fireEvent.click(document.querySelector('.modal-overlay'));
      else await user.click(screen.getByRole('button', { name: exit, exact: true }));
    };
    await attempt();
    expect(confirm).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Description').value).toContain('未保存的修改');
    confirm.mockReturnValue(true);
    await act(attempt);
    expect(confirm).toHaveBeenCalledTimes(2);
    if (['Cancel', 'Close edit form'].includes(exit)) {
      expect(screen.queryByRole('button', { name: 'Save Job' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Edit Manual Job' })).toHaveFocus();
    } else expect(onClose).toHaveBeenCalledOnce();
    expect(globalThis.fetch.mock.calls.some(([, init]) => init?.method === 'PATCH')).toBe(false);
  });
});
