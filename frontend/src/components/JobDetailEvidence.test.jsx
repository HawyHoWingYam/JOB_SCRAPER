import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../fixtures/job_intelligence_product_surfaces.json';
import JobDetailModal from './JobDetailModal';

function setup(overrides = {}, related = { result_source: 'similarity', recommendations: [] }) {
  const payload = { ...structuredClone(fixture.job_detail),
    title: 'Evidence review role', description: '<p>Original posting evidence</p>',
    ai_summary: 'Saved generated interpretation', ai_enriched_at: '2026-10-01T12:00:00Z',
    ...overrides };
  vi.stubGlobal('fetch', vi.fn(async url => ({ ok: true, status: 200,
    json: async () => String(url).endsWith('/similar') ? { source_job_id: payload.id, ...related }
      : String(url).includes('/filters') ? fixture.job_filters : structuredClone(payload) })));
  render(<JobDetailModal jobId={payload.id} apiUrl="" onClose={vi.fn()} />);
  return payload;
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('Job Detail evidence and field states', () => {
  it('preserves Manual Employment Types and structured zero salary without inventing Source evidence', async () => {
    const availability = structuredClone(fixture.job_detail.job_intelligence_availability);
    availability.source_attributes = { available: false, unavailable_code: 'SOURCE_JOB_ATTRIBUTES_NOT_PROJECTED' };
    setup({ origin: 'manual_entry', manual_editable: true, job_intelligence_availability: availability,
      salary_range: null, salary_min: 0, salary_max: 10000, salary_currency: 'USD' });
    const role = await screen.findByRole('region', { name: 'Role Evidence' });
    expect(role).toHaveTextContent('Full-time');
    expect(role).toHaveTextContent('Permanent');
    expect(role).toHaveTextContent('USD 0–10,000');
    expect(role).toHaveTextContent('Not applicable to Manual Entry');
    expect(role).not.toHaveTextContent('Source attributes unavailable');
  });

  it.each([
    [{ salary_min: 0, salary_max: null }, 'HKD 0 or more'],
    [{ salary_min: null, salary_max: 10000 }, 'Up to HKD 10,000'],
    [{ salary_min: 0, salary_max: 0 }, 'HKD 0'],
  ])('shows a structured salary bound without fabricating a pay period', async (bounds, label) => {
    setup({ origin: 'manual_entry', salary_range: null, salary_currency: 'HKD', ...bounds });
    const role = await screen.findByRole('region', { name: 'Role Evidence' });
    expect(role).toHaveTextContent(label);
    expect(role).not.toHaveTextContent('per month');
    expect(role).not.toHaveTextContent('per year');
  });

  it('shows pending Manual experience as entered facts before AI has run', async () => {
    setup({ origin: 'manual_entry', ai_enriched_at: null, experience_min_years: 0, experience_max_years: 2 });
    const role = await screen.findByRole('region', { name: 'Role Evidence' });
    expect(role).toHaveTextContent('Entered experience');
    expect(role).toHaveTextContent('0–2 years');
    expect(screen.getByRole('region', { name: 'AI Insights', exact: true })).toHaveTextContent('Awaiting AI enrichment output');
  });

  it.each(['ai_ranked', 'similarity'])('keeps Manual types visible on a %s Related target with no Source projection', async resultSource => {
    setup({}, { result_source: resultSource, recommendations: [{ id: 'manual-target', job_id: 'opaque-target',
      title: 'Manual Related Role', company_name: 'Manual Company', origin: 'manual_entry',
      employment_types: fixture.job_detail.employment_types,
      job_intelligence_availability: { source_attributes: { available: false } } }] });
    const related = await screen.findByRole('region', { name: 'Related Jobs', exact: true });
    await within(related).findByText('Manual Related Role');
    expect(related).toHaveTextContent('Full-time, Permanent');
    expect(related).not.toHaveTextContent('Employment Types unavailable');
  });

  it('describes available empty governed Skills without claiming no technical evidence was extracted', async () => {
    setup({ skill_state: { job_id: fixture.job_detail.id, skills: [] }, skills: [] });
    await screen.findByRole('heading', { name: 'Evidence review role' });
    expect(screen.getByRole('region', { name: 'Skills', exact: true })).toHaveTextContent('No governed skills recorded for this job');
    expect(screen.queryByText('No technical skills extracted from this posting')).not.toBeInTheDocument();
  });

  it.each([false, undefined])('keeps unavailable or unknown Skills %s separate from empty and legacy fields', async available => {
    const availability = structuredClone(fixture.job_detail.job_intelligence_availability);
    availability.skills = available === undefined ? undefined : { available, unavailable_code: 'JOB_INTELLIGENCE_NOT_COMPOSED' };
    setup({ job_intelligence_availability: availability, skill_state: null, skills: ['Legacy Rust'] });
    await screen.findByRole('heading', { name: 'Evidence review role' });
    expect(screen.getByRole('region', { name: 'Skills', exact: true })).toHaveTextContent('Skills unavailable');
    expect(screen.queryByText('Legacy Rust')).not.toBeInTheDocument();
    expect(screen.queryByText('No governed skills recorded for this job')).not.toBeInTheDocument();
  });

  it('does not call unavailable Source attributes empty evidence', async () => {
    const availability = structuredClone(fixture.job_detail.job_intelligence_availability);
    availability.source_attributes = { available: false, unavailable_code: 'SOURCE_JOB_ATTRIBUTES_NOT_PROJECTED' };
    setup({ job_intelligence_availability: availability, source_classification_paths: [], employment_types: [], source_employment_labels: [] });
    const role = await screen.findByRole('region', { name: 'Role Evidence' });
    expect(role).toHaveTextContent('Source attributes unavailable');
    expect(role).not.toHaveTextContent('No Source Employment Label evidence');
    expect(screen.getByRole('button', { name: 'Refresh job details' })).toBeEnabled();
  });

  it('names available empty Source collections precisely', async () => {
    setup({ source_classification_paths: [], employment_types: [], source_employment_labels: [] });
    const role = await screen.findByRole('region', { name: 'Role Evidence' });
    expect(role).toHaveTextContent('Employment Types not recorded');
    expect(role).toHaveTextContent('No Source Classification Path evidence');
    expect(role).toHaveTextContent('No Source Employment Label evidence');
  });

  it('gives missing posting fields meaningful states and retains genuine salary text', async () => {
    const payload = setup({ description: '  ', salary_range: 'N/A', location: null });
    await screen.findByRole('heading', { name: 'Evidence review role' });
    expect(screen.getByText('Salary not provided in this posting')).toBeInTheDocument();
    expect(screen.getByText('Location not provided')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Job Description', exact: true })).toHaveTextContent('Job Description not available in the saved posting');
    payload.salary_range = 'HK$0–HK$10,000 per month';
    await userEvent.click(screen.getByRole('button', { name: 'Refresh job details' }));
    expect(await screen.findByText('HK$0–HK$10,000 per month')).toBeInTheDocument();
  });

  it('keeps posting Description before generated sections and labels their provenance', async () => {
    setup();
    const dialog = await screen.findByRole('dialog', { name: 'Evidence review role' });
    const headings = [...dialog.querySelectorAll('h3')].map(h => h.textContent);
    expect(headings.indexOf('Job Description')).toBeGreaterThan(-1);
    expect(headings.indexOf('Job Description')).toBeLessThan(headings.indexOf('AI Insights'));
    expect(headings.indexOf('Job Description')).toBeLessThan(headings.indexOf('Company AI description'));
    expect(screen.getByRole('region', { name: 'Job Description', exact: true })).toHaveTextContent('Saved from the original posting');
    expect(screen.getByRole('region', { name: 'Company AI description', exact: true })).toHaveTextContent('Generated Company information');
  });

  it('jumps with keyboard focus without requests or route changes', async () => {
    setup();
    await screen.findByRole('heading', { name: 'Evidence review role' });
    const nav = screen.getByRole('navigation', { name: 'Job detail sections' });
    const jump = within(nav).getByRole('button', { name: 'AI Insights', exact: true });
    const calls = fetch.mock.calls.length;
    const hash = window.location.hash;
    jump.focus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByRole('region', { name: 'AI Insights', exact: true })).toHaveFocus();
    expect(fetch.mock.calls).toHaveLength(calls);
    expect(window.location.hash).toBe(hash);
  });

  it('refreshes only reads and retains stale generated content', async () => {
    setup({ job_intelligence_freshness: 'stale' });
    await screen.findByRole('heading', { name: 'Evidence review role' });
    await userEvent.click(screen.getByRole('button', { name: 'Refresh job details' }));
    await screen.findByRole('heading', { name: 'Evidence review role' });
    expect(screen.getByText('Saved generated interpretation')).toBeInTheDocument();
    expect(screen.getByText(/Job Intelligence may be out of date/)).toBeInTheDocument();
    expect(fetch.mock.calls.filter(([url]) => String(url).endsWith(`/${fixture.job_detail.id}`))).toHaveLength(2);
    expect(fetch.mock.calls.every(([, options]) => !options.method || options.method === 'GET')).toBe(true);
  });

  it('explains missing Manual Description and protects the active edit while jumping sections', async () => {
    setup({ origin: 'manual_entry', manual_editable: true, description: '' });
    await screen.findByRole('heading', { name: 'Evidence review role' });
    expect(screen.getByRole('region', { name: 'Job Description', exact: true })).toHaveTextContent('Use Edit Manual Job to add it');
    await userEvent.click(screen.getByRole('button', { name: 'Edit Manual Job' }));
    const title = screen.getByRole('textbox', { name: 'Job Title *' });
    await userEvent.clear(title); await userEvent.type(title, 'Retained Manual draft');
    expect(screen.getByRole('button', { name: 'Refresh job details' })).toBeDisabled();
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Job detail sections' })).getByRole('button', { name: 'Job Description', exact: true }));
    expect(title).toHaveValue('Retained Manual draft');
    expect(screen.getByRole('region', { name: 'Job Description', exact: true })).toHaveTextContent('Entered manually');
  });
});
