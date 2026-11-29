import { useContext, useEffect, useState } from 'react';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryHistory } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useSearch } from '@tanstack/react-router';
import App from './App';
import { createAppRouter, normalizeLegacyHash } from './router';
import { ManualJobExitContext } from './components/jobs/manualJobExitGuard';

vi.mock('./components/Dashboard', () => ({
  default: ({
    onNavigateToAI,
    onNavigateToJobs,
    onNavigateToAddJob,
    onNavigateToTaskControl,
  }) => (
    <div>
      <h2>Overview dashboard</h2>
      <button type="button" onClick={onNavigateToAddJob}>
        Add a Manual Job
      </button>
      <button type="button" onClick={onNavigateToTaskControl}>
        Open Scheduler
      </button>
      <button type="button" onClick={onNavigateToAI}>
        Open AI Console
      </button>
      <button
        type="button"
        onClick={() =>
          onNavigateToJobs?.({ sourceSite: 'jobsdb', skillIds: ['python'] })
        }
      >
        Browse Python Jobs
      </button>
    </div>
  ),
}));

vi.mock('./workspaces/jobs/JobsWorkspace', () => ({
  default: function MockJobsWorkspace() {
    const search = useSearch({ strict: false });
    const registerExitGuard = useContext(ManualJobExitContext);
    const [draft, setDraft] = useState('');

    useEffect(() => {
      if (!registerExitGuard) return undefined;
      return registerExitGuard(() => {
        if (!draft) return true;
        return window.confirm('Discard unsaved draft?');
      });
    }, [draft, registerExitGuard]);

    return (
      <div>
        <h2>Jobs workspace</h2>
        <div data-testid="jobs-search">{JSON.stringify(search)}</div>
        {search.drawer === 'add' && (
          <div role="dialog" aria-label="Add Job drawer">
            <h3>Add Job</h3>
            <label htmlFor="mock-job-title">Job Title</label>
            <input
              id="mock-job-title"
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          </div>
        )}
      </div>
    );
  },
}));

vi.mock('./workspaces/companies/CompaniesWorkspace', () => ({
  default: () => <h2>Companies workspace</h2>,
}));

vi.mock('./features/taskControl/board/TaskControlBoardPage', () => ({
  default: ({ hash }) => <h2>Task Control Board {hash}</h2>,
}));

vi.mock('./features/taskControl/wizard/TaskControlWizard', () => ({
  default: ({ hash }) => <h2>Task Control Wizard {hash}</h2>,
}));

vi.mock('./components/scraper/CrawlTasksPage', () => ({
  default: () => <h2>Crawl Runs view</h2>,
}));

vi.mock('./components/offertoday/OfferTodayKeywordPacksPage', () => ({
  default: () => <h2>Keywords view</h2>,
}));

vi.mock('./components/ai/AIEnrichmentPage', () => ({
  default: () => <h2>AI &amp; Leads workspace</h2>,
}));

vi.mock('./components/settings/AISettingsPage', () => ({
  default: ({ initialSection, onOpenCrawlTasks }) => (
    <div>
      <h2>Settings workspace {initialSection}</h2>
      <button type="button" onClick={onOpenCrawlTasks}>
        Open Crawl Runs
      </button>
    </div>
  ),
}));

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '#');
  document.title = 'frontend';
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
});

afterEach(() => {
  document.title = 'frontend';
  vi.restoreAllMocks();
});

describe('normalizeLegacyHash', () => {
  it('maps legacy unslashed hashes and canonical hashes cleanly', () => {
    expect(normalizeLegacyHash('')).toBe('/overview');
    expect(normalizeLegacyHash('#')).toBe('/overview');
    expect(normalizeLegacyHash('#dashboard')).toBe('/overview');
    expect(normalizeLegacyHash('#/overview')).toBe('/overview');
    expect(normalizeLegacyHash('#jobs')).toBe('/jobs');
    expect(
      normalizeLegacyHash('#jobs?skill_ids=python&source_site=jobsdb&q=react'),
    ).toBe('/jobs?skill_ids=python&source_site=jobsdb&q=react');
    expect(normalizeLegacyHash('#add-job')).toBe('/jobs?drawer=add');
    expect(normalizeLegacyHash('#companies')).toBe('/companies');
    expect(normalizeLegacyHash('#scheduler')).toBe(
      '/collection?tab=automations',
    );
    expect(normalizeLegacyHash('#scheduler/automation/new?source=jobsdb')).toBe(
      '/collection?tab=automations&legacyHash=%23scheduler%2Fautomation%2Fnew%3Fsource%3Djobsdb',
    );
    expect(normalizeLegacyHash('#crawl-tasks')).toBe('/collection?tab=runs');
    expect(normalizeLegacyHash('#offertoday-keywords')).toBe(
      '/collection?tab=keywords',
    );
    expect(normalizeLegacyHash('#ai')).toBe('/ai-leads');
    expect(normalizeLegacyHash('#settings')).toBe('/settings');
    expect(normalizeLegacyHash('#unknown-route')).toBe('/overview');
  });
});

describe('App 5-workspace shell', () => {
  it('rebrands away from JobsDB Ops and navigates across all 5 workspaces plus Settings', async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByRole('heading', { name: 'Overview dashboard' });
    expect(document.title).toBe('Overview | Job Intelligence');
    expect(screen.getByText('Job Intelligence')).toBeInTheDocument();
    expect(screen.getByText('HK & SG Workstation')).toBeInTheDocument();
    expect(screen.queryByText(/JobsDB Ops/i)).not.toBeInTheDocument();

    const nav = screen.getByRole('navigation', { name: 'Main navigation' });
    expect(within(nav).getByRole('link', { name: 'Overview' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    const destinations = [
      ['Jobs', 'Jobs workspace', 'Jobs | Job Intelligence', '#/jobs'],
      [
        'Companies',
        'Companies workspace',
        'Companies | Job Intelligence',
        '#/companies',
      ],
      [
        'Collection',
        'Task Control Board #scheduler',
        'Collection | Job Intelligence',
        '#/collection',
      ],
      [
        'AI & Leads',
        'AI & Leads workspace',
        'AI & Leads | Job Intelligence',
        '#/ai-leads',
      ],
      [
        'Settings',
        'Settings workspace ai-runtime',
        'Settings | Job Intelligence',
        '#/settings',
      ],
      [
        'Overview',
        'Overview dashboard',
        'Overview | Job Intelligence',
        '#/overview',
      ],
    ];

    for (const [linkLabel, headingText, expectedTitle, expectedHash] of destinations) {
      await user.click(within(nav).getByRole('link', { name: linkLabel }));
      await screen.findByRole('heading', { name: headingText });
      await waitFor(() => expect(document.title).toBe(expectedTitle));
      expect(within(nav).getByRole('link', { name: linkLabel })).toHaveAttribute(
        'aria-current',
        'page',
      );
      expect(window.location.hash).toBe(expectedHash);
    }
  });

  it('redirects legacy hashes cleanly on live hashchange and preserves Jobs & Scheduler params', async () => {
    window.history.replaceState(null, '', '#dashboard');
    render(<App />);

    await screen.findByRole('heading', { name: 'Overview dashboard' });
    expect(document.title).toBe('Overview | Job Intelligence');

    const navigateViaLegacyHash = async (hash) => {
      await act(async () => {
        window.history.replaceState(null, '', hash);
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      });
    };

    await navigateViaLegacyHash(
      '#jobs?source_site=jobsdb&skill_ids=python&company_id=42&q=backend',
    );
    await screen.findByRole('heading', { name: 'Jobs workspace' });
    await waitFor(() => {
      const parsed = JSON.parse(screen.getByTestId('jobs-search').textContent);
      expect(parsed).toMatchObject({
        source_site: 'jobsdb',
        skill_ids: 'python',
        company_id: '42',
        q: 'backend',
      });
    });
    expect(document.title).toBe('Jobs | Job Intelligence');

    await navigateViaLegacyHash('#add-job');
    await screen.findByRole('dialog', { name: 'Add Job drawer' });
    expect(window.location.hash).toBe('#/jobs?drawer=add');

    await navigateViaLegacyHash('#scheduler');
    await screen.findByRole('heading', {
      name: 'Task Control Board #scheduler',
    });
    expect(document.title).toBe('Collection | Job Intelligence');

    await navigateViaLegacyHash(
      '#scheduler/automation/new?source=jobsdb&step=intent',
    );
    await screen.findByRole('heading', {
      name: 'Task Control Wizard #scheduler/automation/new?source=jobsdb&step=intent',
    });

    await navigateViaLegacyHash('#crawl-tasks');
    await screen.findByRole('heading', { name: 'Crawl Runs view' });

    await navigateViaLegacyHash('#offertoday-keywords');
    await screen.findByRole('heading', { name: 'Keywords view' });

    await navigateViaLegacyHash('#ai');
    await screen.findByRole('heading', { name: 'AI & Leads workspace' });
    expect(document.title).toBe('AI & Leads | Job Intelligence');

    await navigateViaLegacyHash('#settings');
    await screen.findByRole('heading', {
      name: 'Settings workspace ai-runtime',
    });
    expect(document.title).toBe('Settings | Job Intelligence');
  });

  it('supports createAppRouter with createMemoryHistory for legacy redirects and Collection tabs', async () => {
    const user = userEvent.setup();
    const memoryHistory = createMemoryHistory({
      initialEntries: ['/offertoday-keywords'],
    });
    const router = createAppRouter(memoryHistory);

    render(<App router={router} />);

    await screen.findByRole('heading', { name: 'Keywords view' });
    expect(router.state.location.pathname).toBe('/collection');
    expect(router.state.location.search).toMatchObject({ tab: 'keywords' });

    await user.click(screen.getByRole('tab', { name: 'Crawl Runs' }));
    await screen.findByRole('heading', { name: 'Crawl Runs view' });
    expect(router.state.location.search).toMatchObject({ tab: 'runs' });

    await user.click(screen.getByRole('tab', { name: 'Automations' }));
    await screen.findByRole('heading', {
      name: 'Task Control Board #scheduler',
    });
  });

  it('routes Overview actions into Jobs drawer, filtered Jobs, Collection, and AI & Leads', async () => {
    const user = userEvent.setup();
    const memoryHistory = createMemoryHistory({ initialEntries: ['/'] });
    const router = createAppRouter(memoryHistory);

    render(<App router={router} />);

    await screen.findByRole('heading', { name: 'Overview dashboard' });
    await user.click(screen.getByRole('button', { name: 'Add a Manual Job' }));
    await screen.findByRole('dialog', { name: 'Add Job drawer' });

    await user.click(screen.getByRole('link', { name: 'Overview' }));
    await screen.findByRole('heading', { name: 'Overview dashboard' });
    await user.click(
      screen.getByRole('button', { name: 'Browse Python Jobs' }),
    );
    await screen.findByRole('heading', { name: 'Jobs workspace' });
    expect(JSON.parse(screen.getByTestId('jobs-search').textContent)).toEqual({
      source_site: 'jobsdb',
      skill_ids: 'python',
    });

    await user.click(screen.getByRole('link', { name: 'Overview' }));
    await screen.findByRole('heading', { name: 'Overview dashboard' });
    await user.click(screen.getByRole('button', { name: 'Open Scheduler' }));
    await screen.findByRole('heading', {
      name: 'Task Control Board #scheduler',
    });
  });

  it('preserves Skip to main content, main scroll resets on workspace change, and ManualJobExitContext dirty guard', async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false);
    window.history.replaceState(null, '', '#add-job');

    render(<App />);

    const titleInput = await screen.findByLabelText('Job Title');
    const main = screen.getByRole('main');
    main.scrollTop = 420;

    await user.type(titleInput, 'Unsaved manual role');
    await user.click(screen.getByRole('link', { name: 'Skip to main content' }));
    expect(main).toHaveFocus();
    expect(main.scrollTop).toBe(0);
    expect(titleInput).toHaveValue('Unsaved manual role');
    expect(confirmSpy).not.toHaveBeenCalled();

    main.scrollTop = 300;
    await user.click(screen.getByRole('link', { name: 'Overview' }));
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(titleInput).toHaveValue('Unsaved manual role');
    expect(main.scrollTop).toBe(300);

    confirmSpy.mockReturnValue(true);
    await user.click(screen.getByRole('link', { name: 'Overview' }));
    await screen.findByRole('heading', { name: 'Overview dashboard' });
    expect(confirmSpy).toHaveBeenCalledTimes(2);
    expect(main.scrollTop).toBe(0);
  });
});
