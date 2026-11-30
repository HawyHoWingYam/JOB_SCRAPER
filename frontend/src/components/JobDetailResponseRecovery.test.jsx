import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import fixture from '../fixtures/job_intelligence_product_surfaces.json';
import JobDetailModal from './JobDetailModal';

const job = fixture.job_detail;
const targetId = '90000000-0000-0000-0000-000000000009';
const detailMessage = 'Job details could not be read. Try again.';
const relatedMessage = 'Related jobs could not be read. Try again.';
const emptyRelated = (id = job.id) => ({ source_job_id: id, result_source: 'similarity', recommendations: [] });
const response = (data, requestId) => ({
  ok: true, status: 200, headers: new Headers({ 'X-Request-ID': requestId }), json: async () => data,
});

afterEach(() => vi.restoreAllMocks());

function mountReads({ detail = job, related = emptyRelated() } = {}) {
  globalThis.fetch = vi.fn(input => Promise.resolve(String(input).endsWith('/similar')
    ? response(related, 'related-original-response')
    : response(detail, 'detail-original-response')));
  return render(<JobDetailModal jobId={job.id} apiUrl="http://localhost" onClose={vi.fn()} />);
}

describe('Job Detail response recovery through the shared request client', () => {
  it('copies the original success-response diagnostic without rereading or submitting', async () => {
    const user = userEvent.setup();
    mountReads({ detail: null });
    const alert = await screen.findByRole('alert');
    const write = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(within(alert).getByRole('button', { name: 'Copy diagnostic ID' }));
    await waitFor(() => expect(alert).toHaveTextContent('Copied'));
    expect(write).toHaveBeenCalledTimes(1);
    expect(write).toHaveBeenCalledWith('detail-original-response');
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);
  });

  it('recovers unreadable successful JSON with its actual response ID', async () => {
    const view = mountReads();
    // Replace the owner, so both actual read effects execute through this boundary.
    globalThis.fetch.mockImplementation(input => Promise.resolve(String(input).endsWith('/similar')
      ? response(emptyRelated(targetId), 'related-replacement')
      : { ...response(null, 'unreadable-detail'), json: async () => { throw new SyntaxError('Unreadable body'); } }));
    view.rerender(<JobDetailModal jobId={targetId} apiUrl="http://localhost" onClose={vi.fn()} />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('unreadable-detail');
    expect(alert).toHaveTextContent(detailMessage);
  });

  it('keeps unknown string ranking neutral and accepts nullable metadata', async () => {
    mountReads({ related: { source_job_id: job.id, result_source: 'future_ranking', recommendations: [
      { id: targetId, title: 'Future ranked role', company_name: null, location: null, reason: null, combined_score: 0.9 },
    ] } });
    const region = await screen.findByRole('region', { name: 'Related Jobs' });
    expect(await within(region).findByText('Related jobs from an unspecified ranking source')).toBeInTheDocument();
    expect(within(region).queryByText('Suggested by job similarity')).not.toBeInTheDocument();
    expect(region.querySelector('.related-job-score')).toBeNull();
    expect(within(region).getByRole('button', { name: 'View details for Future ranked role at Unknown company' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each(['resolve', 'reject'])('ignores an obsolete incompatible body after root replacement: %s', async outcome => {
    const pending = [];
    globalThis.fetch = vi.fn((_input, init) => new Promise((resolve, reject) => pending.push({ resolve, reject, signal: init.signal })));
    const view = render(<JobDetailModal jobId={job.id} apiUrl="http://localhost" onClose={vi.fn()} />);
    globalThis.fetch.mockImplementation(input => Promise.resolve(String(input).endsWith('/similar')
      ? response(emptyRelated(targetId), 'new-related') : response({ ...job, id: targetId, title: 'Current replacement' }, 'new-detail')));
    view.rerender(<JobDetailModal jobId={targetId} apiUrl="http://localhost" onClose={vi.fn()} />);
    expect(await screen.findByRole('dialog', { name: 'Current replacement' })).toBeInTheDocument();
    expect(pending).toHaveLength(2);
    expect(pending.every(read => read.signal.aborted)).toBe(true);
    await act(async () => {
      for (const read of pending) {
        if (outcome === 'resolve') read.resolve(response(null, 'obsolete-read'));
        else read.reject(new Error('Obsolete incompatible failure'));
      }
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('obsolete-read')).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Current replacement' })).toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(4);
  });

  it.each([
    ['null body', null],
    ['another Manual Job', { ...job, id: targetId, title: 'Another Manual Job', origin: 'manual_entry', manual_editable: true }],
    ['duplicate nested identity', {
      ...job,
      employment_types: [job.employment_types[0], { ...job.employment_types[1], code: job.employment_types[0].code }],
    }],
  ])('recovers a successful detail read with %s and keeps the actual response ID', async (_, detail) => {
    const user = userEvent.setup();
    mountReads({ detail });
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(detailMessage);
    expect(alert).toHaveTextContent('detail-original-response');
    expect(screen.queryByRole('button', { name: 'Edit Manual Job' })).not.toBeInTheDocument();
    expect(screen.queryByText('Another Manual Job')).not.toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);

    globalThis.fetch.mockImplementation(input => Promise.resolve(String(input).endsWith('/similar')
      ? response(emptyRelated(), 'related-retry') : response(job, 'detail-retry')));
    await user.click(within(alert).getByRole('button', { name: 'Retry job details' }));
    expect(await screen.findByRole('dialog', { name: job.title })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText('detail-original-response')).not.toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(4);
    expect(globalThis.fetch.mock.calls.every(([, init]) => !init.method || init.method === 'GET')).toBe(true);
  });

  it('retains accepted detail evidence while a duplicate-identity refresh fails, then replaces it through GET retry', async () => {
    const user = userEvent.setup();
    let detailReads = 0;
    globalThis.fetch = vi.fn(input => {
      const path = String(input);
      if (path.endsWith('/similar')) return response(emptyRelated(), `related-${detailReads}`);
      detailReads += 1;
      if (detailReads === 2) {
        return response({
          ...job,
          employment_types: [
            job.employment_types[0],
            { ...job.employment_types[1], code: job.employment_types[0].code },
          ],
        }, 'duplicate-refresh');
      }
      return response(job, `detail-${detailReads}`);
    });

    render(<JobDetailModal jobId={job.id} apiUrl="http://localhost" onClose={vi.fn()} />);
    expect(await screen.findByRole('dialog', { name: job.title })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Refresh job details' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('duplicate-refresh');
    expect(screen.getByRole('dialog', { name: job.title })).toBeInTheDocument();
    expect(screen.getByText(job.description.replace(/<[^>]+>/g, ''))).toBeInTheDocument();

    await user.click(within(alert).getByRole('button', { name: 'Retry job details' }));
    expect(await screen.findByRole('dialog', { name: job.title })).toBeInTheDocument();
    expect(screen.queryByText('duplicate-refresh')).not.toBeInTheDocument();
    expect(detailReads).toBe(3);
    expect(globalThis.fetch.mock.calls.every(([, init]) => !init.method || init.method === 'GET')).toBe(true);
  });

  it.each([
    ['missing list', { source_job_id: job.id, result_source: 'similarity' }],
    ['another source Job', emptyRelated(targetId)],
    ['duplicate target identities', { ...emptyRelated(), recommendations: [
      { id: targetId, title: 'Target A' }, { id: targetId, title: 'Target B' },
    ] }],
  ])('recovers a successful recommendation read with %s instead of claiming an empty result', async (_, related) => {
    const user = userEvent.setup();
    mountReads({ related });
    expect(await screen.findByRole('dialog', { name: job.title })).toBeInTheDocument();
    const region = screen.getByRole('region', { name: 'Related Jobs' });
    const alert = await within(region).findByRole('alert');
    expect(alert).toHaveTextContent(relatedMessage);
    expect(alert).toHaveTextContent('related-original-response');
    expect(within(region).queryByText('No related jobs available')).not.toBeInTheDocument();
    expect(within(region).queryByRole('button', { name: /^View details/ })).not.toBeInTheDocument();
    globalThis.fetch.mockImplementation(input => Promise.resolve(String(input).endsWith('/similar')
      ? response(emptyRelated(), 'related-retry') : response(job, 'detail-retry')));
    await user.click(within(alert).getByRole('button', { name: 'Retry related jobs' }));
    expect(await screen.findByText('No related jobs available')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(globalThis.fetch).toHaveBeenCalledTimes(4);
  });
});
