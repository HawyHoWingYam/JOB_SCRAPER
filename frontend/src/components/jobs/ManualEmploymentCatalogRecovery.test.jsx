import React from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ManualJobForm from './ManualJobForm';

const initial = { title: 'Retained catalog engineer', description: 'Description 中文',
  company: { mode: 'new', name: 'Retained Company', website: 'example.test', location: '香港' },
  details: { salaryMin: '0', salaryMax: '40000', employmentTypeCodes: ['full_time'], experienceMin: '1', experienceMax: '3' } };
const catalog = { employment_types: [{ code: 'full_time', label: 'Full-time' }] };
const message = 'Employment types response is unavailable. Retry the lookup.';
const response = (body, status = 200) => ({ ok: status < 400, status, json: async () => body });

class RenderingBoundary extends React.Component {
  state = { crashed: false };
  static getDerivedStateFromError() { return { crashed: true }; }
  render() { return this.state.crashed ? <p role="alert">Form rendering crashed</p> : this.props.children; }
}

describe('Manual employment catalog response recovery', () => {
  let view, reads, saves, lookup, save;
  beforeEach(() => {
    vi.useFakeTimers(); window.sessionStorage.clear(); reads = []; saves = [];
    lookup = () => response(catalog); save = () => response({ id: 'saved-job', title: initial.title });
    vi.stubGlobal('fetch', vi.fn((input, options = {}) => {
      const url = new URL(input, 'http://localhost');
      if (url.pathname === '/api/jobs/filters') {
        reads.push({ url, options }); return Promise.resolve(lookup(options));
      }
      if (['POST', 'PATCH'].includes(options.method)) {
        saves.push({ input, options }); return Promise.resolve(save());
      }
      if (url.pathname === '/api/companies') return Promise.resolve(response({ detail: 'Company read unavailable' }, 503));
      throw new Error(`Unexpected read ${input}`);
    }));
  });
  afterEach(() => { view?.unmount(); view = null; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  const mount = async (props = {}) => {
    await act(async () => { view = render(<RenderingBoundary><ManualJobForm initialValue={initial} {...props} /></RenderingBoundary>,
      { onCaughtError: vi.fn() }); });
    if (screen.queryByText('Optional job details')) fireEvent.click(screen.getByText('Optional job details'));
  };
  const retained = () => {
    expect(screen.getByLabelText('Job Title *')).toHaveValue(initial.title);
    expect(screen.getByLabelText('Description')).toHaveValue(initial.description);
    expect(screen.getByLabelText('Company Name *')).toHaveValue(initial.company.name);
    expect(screen.getByLabelText('Salary Min')).toHaveValue(0);
    expect(saves).toHaveLength(0); expect(window.sessionStorage.length).toBe(0);
  };

  for (const method of ['POST', 'PATCH']) {
    it.each([
      ['missing array', {}], ['null body', null], ['non-array', { employment_types: {} }],
      ['null row', { employment_types: [null] }], ['missing code', { employment_types: [{ label: 'Full-time' }] }],
      ['blank code', { employment_types: [{ code: ' ', label: 'Full-time' }] }],
      ['numeric code', { employment_types: [{ code: 1, label: 'Full-time' }] }],
      ['object label', { employment_types: [{ code: 'full_time', label: { name: 'Full-time' } }] }],
      ['blank label', { employment_types: [{ code: 'full_time', label: ' ' }] }],
      ['duplicate codes', { employment_types: [...catalog.employment_types, { code: 'full_time', label: 'Other label' }] }],
    ])(`${method} recovers %s without crashing, dropping selected codes or storing a command`, async (_name, malformed) => {
      lookup = () => response(malformed);
      await mount({ method, endpoint: method === 'PATCH' ? '/jobs/manual/edit-job' : '/jobs/manual' });
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent(message);
      expect(screen.queryByText('Form rendering crashed')).not.toBeInTheDocument();
      const select = screen.getByLabelText('Employment Types');
      expect(select).toHaveAttribute('aria-describedby', alert.id);
      expect(select).toHaveAttribute('aria-busy', 'false');
      expect(screen.queryByRole('status', { name: 'Employment types options' })).not.toBeInTheDocument();
      retained();
      let release; lookup = () => new Promise(resolve => { release = resolve; });
      const retry = within(alert).getByRole('button', { name: 'Retry employment types' });
      await act(async () => fireEvent.click(retry));
      expect(retry).toBeDisabled(); expect(alert).toHaveTextContent(message);
      expect(select).toHaveAttribute('aria-busy', 'true');
      fireEvent.click(retry); expect(reads).toHaveLength(2); retained();
      expect(reads[1].url.searchParams.get('include_source_classifications')).toBe('false');
      expect(reads[0].url.searchParams.get('include_all_employment_types')).toBe('true');
      expect(reads[1].url.searchParams.get('include_all_employment_types')).toBe('true');
      expect(reads[1].options.method).toBeUndefined();
      await act(async () => release(response(catalog)));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(select).not.toHaveAttribute('aria-describedby'); expect(select).toHaveValue(['full_time']); retained();
      await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add Job', exact: true })));
      expect(saves).toHaveLength(1); expect(saves[0].options.method).toBe(method);
      expect(JSON.parse(saves[0].options.body)).toMatchObject({ title: initial.title,
        description: initial.description, employment_type_codes: ['full_time'], salary_min: 0, salary_max: 40000,
        company: { mode: 'new', name: initial.company.name }, experience_min_years: 1, experience_max_years: 3 });
    });
  }

  it.each(['POST', 'PATCH'])('%s distinguishes accepted empty from unreadable and retains hidden selected codes on explicit save', async method => {
    lookup = () => response({ employment_types: [] });
    await mount({ method, endpoint: method === 'PATCH' ? '/jobs/manual/edit-job' : '/jobs/manual' });
    const empty = screen.getByRole('status', { name: 'Employment types options' });
    expect(empty).toHaveTextContent('No employment type options are currently available. Existing selections are retained.');
    expect(screen.getByLabelText('Employment Types')).toHaveAttribute('aria-describedby', empty.id);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument(); retained();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add Job', exact: true })));
    expect(saves).toHaveLength(1);
    expect(JSON.parse(saves[0].options.body).employment_type_codes).toEqual(['full_time']);
    expect(saves[0].options.method).toBe(method);
  });

  it('preserves arbitrary named codes and server ordering without requiring unused metadata', async () => {
    lookup = () => response({ employment_types: [
      { code: 'special_future_code', label: 'Contract 中文', order: 500 }, ...catalog.employment_types,
    ] });
    await mount();
    expect(within(screen.getByLabelText('Employment Types')).getAllByRole('option').map(option => option.value))
      .toEqual(['special_future_code', 'full_time']);
    expect(screen.getByLabelText('Employment Types')).toHaveValue(['full_time']);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument(); retained();
  });

  it('permits explicit save during a catalog failure and replays the exact unconfirmed command after remount', async () => {
    lookup = () => response({}); save = () => Promise.reject(new TypeError('Lost save response'));
    await mount(); expect(screen.getByRole('alert')).toHaveTextContent(message); retained();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add Job', exact: true })));
    expect(saves).toHaveLength(1); const command = saves[0].options;
    expect(JSON.parse(command.body).employment_type_codes).toEqual(['full_time']);
    view.unmount(); await mount();
    expect(screen.getByLabelText('Job Title *')).toBeDisabled(); expect(saves).toHaveLength(1);
    save = () => response({ id: 'saved-job', title: initial.title });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry previous save' })));
    expect(saves).toHaveLength(2); expect(saves[1].options.body).toBe(command.body);
    expect(new Headers(saves[1].options.headers).get('Idempotency-Key')).toBe(new Headers(command.headers).get('Idempotency-Key'));
    expect(window.sessionStorage.length).toBe(0);
  });

  it('keeps Company and local errors independent when a malformed catalog recovers', async () => {
    lookup = () => response({});
    await mount({ initialValue: { ...initial, company: { mode: 'existing' } } });
    fireEvent.change(screen.getByLabelText('Search Company'), { target: { value: 'Retained search' } });
    await act(async () => vi.advanceTimersByTimeAsync(300));
    fireEvent.change(screen.getByLabelText('Job Title *'), { target: { value: ' ' } });
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Add Job', exact: true })));
    lookup = () => response(catalog);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Retry employment types' })));
    expect(screen.getByRole('alert', { name: 'Company search read error' })).toHaveTextContent('Company read unavailable');
    expect(screen.getByText('Job title is required.')).toBeInTheDocument();
    expect(screen.getByLabelText('Job Title *')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByLabelText('Search Company')).toHaveValue('Retained search');
    expect(screen.queryByRole('alert', { name: 'Employment types read error' })).not.toBeInTheDocument();
    expect(saves).toHaveLength(0); expect(window.sessionStorage.length).toBe(0);
  });

  it.each(['malformed', 'failure'])('ignores obsolete %s after the old edit form unmounts', async outcome => {
    let release; lookup = () => new Promise(resolve => { release = resolve; });
    await mount({ method: 'PATCH', endpoint: '/jobs/manual/old-job' });
    const oldSignal = reads[0].options.signal;
    view.unmount(); expect(oldSignal.aborted).toBe(true);
    lookup = () => response(catalog);
    await mount({ method: 'PATCH', endpoint: '/jobs/manual/current-job' });
    await act(async () => release(outcome === 'malformed' ? response({ employment_types: [null] })
      : response({ detail: 'Obsolete read failed' }, 503)));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Employment Types')).toHaveValue(['full_time']); retained();
  });

  it('releases an actual lookup timeout and permits explicit valid-empty recovery', async () => {
    lookup = options => new Promise((_resolve, reject) => {
      options.signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
    await mount();
    expect(screen.getByLabelText('Employment Types')).toHaveAttribute('aria-busy', 'true');
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    const error = screen.getByRole('alert', { name: 'Employment types read error' });
    expect(error).toHaveTextContent(/timed out/i); expect(error.querySelector('code').textContent).toMatch(/^req-/);
    expect(screen.queryByRole('status', { name: 'Employment types options' })).not.toBeInTheDocument();
    lookup = () => response({ employment_types: [] });
    await act(async () => fireEvent.click(within(error).getByRole('button', { name: 'Retry employment types' })));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    const empty = screen.getByRole('status', { name: 'Employment types options' });
    expect(screen.getByLabelText('Employment Types')).toHaveAttribute('aria-describedby', empty.id);
    expect(screen.getByLabelText('Employment Types')).toHaveAttribute('aria-busy', 'false');
    expect(reads).toHaveLength(2); retained();
  });
});
