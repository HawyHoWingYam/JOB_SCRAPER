import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ManualJobForm from './ManualJobForm';

const base = { title: 'Retained engineer', description: 'Source description 中文',
  company: { mode: 'new', name: 'Retained Company', website: 'example.test', location: '香港' },
  details: { salaryMin: '0', salaryMax: '40000', employmentTypeCodes: ['full_time'], experienceMin: '1', experienceMax: '3' } };
const response = (data, status = 200) => ({ ok: status < 400, status, json: async () => data });

describe('Manual local field validation recovery', () => {
  let saves, save, user;
  beforeEach(() => {
    window.sessionStorage.clear(); saves = []; user = userEvent.setup();
    save = () => response({ id: 'saved-job', title: base.title });
    vi.stubGlobal('fetch', vi.fn((input, options = {}) => {
      if (['POST', 'PATCH'].includes(options.method)) {
        saves.push({ input, options }); return Promise.resolve(save());
      }
      const path = new URL(input, 'http://localhost').pathname;
      if (path === '/api/jobs/filters') return Promise.resolve(response({ employment_types: [{ code: 'full_time', label: 'Full-time' }] }));
      if (path === '/api/companies') return Promise.resolve(response({ detail: 'Company lookup unavailable' }, 503));
      throw new Error(`Unexpected read ${input}`);
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it.each([
    { name: 'title', value: { ...base, title: ' ' }, label: 'Job Title *', message: 'Job title is required.' },
    { name: 'new Company', value: { ...base, company: { mode: 'new', name: ' ' } }, label: 'Company Name *', message: 'Company is required.' },
    { name: 'existing Company', value: { ...base, company: { mode: 'existing' } }, label: 'Search Company', message: 'Company is required.' },
    { name: 'salary', value: { ...base, details: { ...base.details, salaryMin: '50000' } }, label: 'Salary Min', other: 'Salary Max', message: 'Salary minimum cannot exceed salary maximum.' },
    { name: 'experience', value: { ...base, details: { ...base.details, experienceMin: '5' } }, label: 'Exp. Min (years)', other: 'Exp. Max (years)', message: 'Experience minimum cannot exceed experience maximum.' },
  ])('associates $name and focuses its exact correction without sending a save', async scenario => {
    render(<ManualJobForm initialValue={scenario.value} />);
    await user.click(screen.getByRole('button', { name: 'Add Job', exact: true }));
    const field = screen.getByLabelText(scenario.label);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(scenario.message);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAttribute('aria-describedby', alert.id);
    expect(field).toHaveFocus();
    if (scenario.other) {
      expect(field.closest('details')).toHaveAttribute('open');
      expect(screen.getByLabelText(scenario.other)).toHaveAttribute('aria-describedby', alert.id);
      expect(screen.getByLabelText(scenario.other)).toHaveAttribute('aria-invalid', 'true');
    }
    await user.click(screen.getByRole('button', { name: 'Add Job', exact: true }));
    expect(field).toHaveFocus();
    expect(saves).toHaveLength(0); expect(window.sessionStorage.length).toBe(0);
    expect(screen.getByLabelText('Description')).toHaveValue(base.description);
  });

  it('clears only the owning local range error and saves corrected edit facts once', async () => {
    const success = vi.fn();
    render(<ManualJobForm initialValue={{ ...base, details: { ...base.details, salaryMin: '50000' } }}
      endpoint="/jobs/manual/edit-job" method="PATCH" submitLabel="Save Job" onSuccess={success} />);
    await user.click(screen.getByRole('button', { name: 'Save Job' }));
    await user.type(screen.getByLabelText('Description'), ' retained extra');
    expect(screen.getByRole('alert')).toHaveTextContent('Salary minimum');
    const maximum = screen.getByLabelText('Salary Max');
    await user.clear(maximum); await user.type(maximum, '60000');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Salary Min')).not.toHaveAttribute('aria-invalid');
    expect(maximum).not.toHaveAttribute('aria-describedby');
    await user.click(screen.getByRole('button', { name: 'Save Job' }));
    await waitFor(() => expect(success).toHaveBeenCalledOnce());
    expect(saves).toHaveLength(1);
    expect(saves[0].options.method).toBe('PATCH');
    expect(JSON.parse(saves[0].options.body)).toMatchObject({ title: base.title,
      description: `${base.description} retained extra`, salary_min: 50000, salary_max: 60000,
      company: { mode: 'new', name: base.company.name }, employment_type_codes: ['full_time'] });
    expect(new Headers(saves[0].options.headers).get('Idempotency-Key')).toBeTruthy();
  });

  it('keeps the existing first-error order through corrections and retains all other facts', async () => {
    const success = vi.fn();
    render(<ManualJobForm initialValue={{ ...base, title: ' ', company: { ...base.company, name: ' ' },
      details: { ...base.details, salaryMin: '50000', experienceMin: '5' } }} onSuccess={success} />);
    const submit = screen.getByRole('button', { name: 'Add Job', exact: true });
    for (const [label, message, correction] of [
      ['Job Title *', 'Job title is required.', base.title],
      ['Company Name *', 'Company is required.', base.company.name],
      ['Salary Max', 'Salary minimum cannot exceed salary maximum.', '60000'],
      ['Exp. Max (years)', 'Experience minimum cannot exceed experience maximum.', '8'],
    ]) {
      await user.click(submit);
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      const field = screen.getByLabelText(label);
      await user.clear(field); await user.type(field, correction);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
      expect(field).not.toHaveAttribute('aria-invalid');
      expect(saves).toHaveLength(0); expect(window.sessionStorage.length).toBe(0);
    }
    await user.click(submit);
    await waitFor(() => expect(success).toHaveBeenCalledOnce());
    expect(saves).toHaveLength(1);
    expect(JSON.parse(saves[0].options.body)).toMatchObject({ title: base.title, description: base.description,
      company: { mode: 'new', name: base.company.name, website: 'example.test', location: '香港' },
      salary_min: 50000, salary_max: 60000, experience_min_years: 5, experience_max_years: 8,
      employment_type_codes: ['full_time'] });
  });

  it('does not reclaim focus when suggestions settle and clears Company error on keyboard selection', async () => {
    let release;
    const fetch = globalThis.fetch;
    vi.stubGlobal('fetch', vi.fn((input, options) => new URL(input, 'http://localhost').pathname === '/api/companies'
      ? new Promise(resolve => { release = resolve; }) : fetch(input, options)));
    render(<ManualJobForm initialValue={{ ...base, company: { mode: 'existing' } }} />);
    const input = screen.getByRole('combobox', { name: 'Search Company' });
    await user.type(input, 'Partial company');
    await waitFor(() => expect(release).toBeTypeOf('function'));
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(input).toHaveFocus(); expect(input).toHaveAttribute('aria-invalid', 'true');
    await user.click(screen.getByLabelText('Description'));
    await act(async () => release(response({ items: [{ id: 'chosen-company', name: 'Chosen Company' }] })));
    expect(screen.getByLabelText('Description')).toHaveFocus();
    expect(screen.getByText('Company is required.')).toBeInTheDocument();
    await user.click(input); await user.keyboard('{ArrowDown}{Enter}');
    expect(input).toHaveFocus(); expect(input).toHaveValue('Chosen Company');
    expect(input).not.toHaveAttribute('aria-invalid'); expect(input).not.toHaveAttribute('aria-describedby');
    expect(screen.queryByText('Company is required.')).not.toBeInTheDocument();
    expect(saves).toHaveLength(0); expect(window.sessionStorage.length).toBe(0);
  });

  it('describes Company lookup and validation errors together and clears validation on mode change', async () => {
    render(<ManualJobForm initialValue={{ ...base, company: { mode: 'existing' } }} />);
    const input = screen.getByRole('combobox', { name: 'Search Company' });
    await user.type(input, 'Partial company');
    const lookup = await screen.findByRole('alert', { name: 'Company search read error' });
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    const local = screen.getByText('Company is required.');
    const described = input.getAttribute('aria-describedby').split(' ');
    expect(described).toContain(lookup.id); expect(described).toContain(local.id);
    expect(input).toHaveAttribute('aria-invalid', 'true'); expect(input).toHaveFocus();
    await user.click(screen.getByLabelText('New Company'));
    expect(screen.queryByText('Company is required.')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Company Name *')).not.toHaveAttribute('aria-invalid');
    expect(saves).toHaveLength(0);
  });

  it('keeps server rejection separate from local fields and preserves unknown save replay', async () => {
    save = () => response({ detail: 'Server declined these facts' }, 422);
    const view = render(<ManualJobForm initialValue={base} />);
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Server declined these facts');
    expect(screen.getByLabelText('Job Title *')).not.toHaveAttribute('aria-invalid');
    expect(screen.getByLabelText('Company Name *')).not.toHaveAttribute('aria-describedby');
    await user.type(screen.getByLabelText('Job Title *'), ' corrected');
    expect(screen.getByRole('alert')).toHaveTextContent('Server declined these facts');
    save = () => Promise.reject(new TypeError('Lost response'));
    await user.click(screen.getByRole('button', { name: 'Add Job' }));
    await screen.findByRole('button', { name: 'Retry previous save' });
    const pending = saves.at(-1); const stored = window.sessionStorage.getItem(window.sessionStorage.key(0));
    view.unmount();
    const success = vi.fn(); await act(async () => { render(<ManualJobForm onSuccess={success} />); });
    expect(screen.getByLabelText('Job Title *')).toBeDisabled();
    expect(screen.getByLabelText('Job Title *')).not.toHaveAttribute('aria-invalid');
    expect(saves).toHaveLength(2); expect(window.sessionStorage.getItem(window.sessionStorage.key(0))).toBe(stored);
    save = () => response({ id: 'saved-job', title: `${base.title} corrected` });
    await user.click(screen.getByRole('button', { name: 'Retry previous save' }));
    expect(saves).toHaveLength(3);
    expect(saves[2].options.body).toBe(pending.options.body);
    expect(new Headers(saves[2].options.headers).get('Idempotency-Key')).toBe(new Headers(pending.options.headers).get('Idempotency-Key'));
    expect(success).toHaveBeenCalledOnce(); expect(window.sessionStorage.length).toBe(0);
  });
});
