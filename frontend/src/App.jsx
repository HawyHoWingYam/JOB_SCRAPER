import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import Sidebar from './components/Sidebar';
import {
  hashForJobsRoute,
  hashForView,
  resolveAppView,
} from './appRoute';
import { parseControlRoute } from './features/taskControl/shared/controlRoute';
import { ManualJobExitContext } from './components/jobs/manualJobExitGuard';
import './App.css';

const Dashboard = lazy(() => import('./components/Dashboard'));
const JobBrowser = lazy(() => import('./components/JobBrowser'));
const AIEnrichmentPage = lazy(() => import('./components/ai/AIEnrichmentPage'));
const OfferTodayKeywordPacksPage = lazy(
  () => import('./components/offertoday/OfferTodayKeywordPacksPage'),
);
const CompaniesPage = lazy(() => import('./components/companies/CompaniesPage'));
const AISettingsPage = lazy(() => import('./components/settings/AISettingsPage'));
const CrawlTasksPage = lazy(() => import('./components/scraper/CrawlTasksPage'));
const AddJobPage = lazy(() => import('./components/jobs/AddJobPage'));
const TaskControlWizard = lazy(
  () => import('./features/taskControl/wizard/TaskControlWizard'),
);
const TaskControlBoardPage = lazy(
  () => import('./features/taskControl/board/TaskControlBoardPage'),
);

const APP_DOCUMENT_TITLES = {
  dashboard: 'Dashboard | JobsDB Ops',
  jobs: 'Job Browser | JobsDB Ops',
  'add-job': 'Add Job | JobsDB Ops',
  companies: 'Companies | JobsDB Ops',
  scheduler: 'Scheduler | JobsDB Ops',
  'crawl-tasks': 'Crawl Tasks | JobsDB Ops',
  'offertoday-keywords': 'OfferToday Keywords | JobsDB Ops',
  ai: 'AI Enrichment | JobsDB Ops',
  settings: 'Settings | JobsDB Ops',
};

function ViewContent({ view, mainRef, children }) {
  const committedViewRef = useRef(null);
  useLayoutEffect(() => {
    if (committedViewRef.current === view) return;
    committedViewRef.current = view;
    if (mainRef.current) mainRef.current.scrollTop = 0;
  }, [view, mainRef]);
  return children;
}

function App() {
  const [activeView, setActiveView] = useState(() =>
    typeof window === 'undefined' ? 'dashboard' : resolveAppView(),
  );
  const [locationHash, setLocationHash] = useState(() =>
    typeof window === 'undefined' ? '#dashboard' : window.location.hash,
  );
  const acceptedHashRef = useRef(locationHash);
  const mainRef = useRef(null);
  const exitGuardsRef = useRef(new Set());
  const registerExitGuard = useCallback((guard) => {
    exitGuardsRef.current.add(guard);
    return () => exitGuardsRef.current.delete(guard);
  }, []);
  const confirmNavigation = useCallback(() => (
    [...exitGuardsRef.current].every((guard) => guard())
  ), []);
  const navigateToHash = (hash) => {
    if (hash === acceptedHashRef.current || !confirmNavigation()) return;
    acceptedHashRef.current = hash;
    setLocationHash(hash);
    setActiveView(resolveAppView(hash));
    if (typeof window !== 'undefined') window.location.hash = hash;
  };
  const navigateToView = (view) => {
    if (view !== activeView) navigateToHash(hashForView(view));
  };
  const settingsSection = 'ai-runtime';
  const navigateToAI = () => navigateToView('ai');
  const navigateToCrawlTasks = () => navigateToView('crawl-tasks');
  const navigateToJobs = (filters) => navigateToHash(hashForJobsRoute(filters));
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = APP_DOCUMENT_TITLES[activeView] || APP_DOCUMENT_TITLES.dashboard;
    }
  }, [activeView]);
  useEffect(() => {
    if (typeof window === 'undefined') {
      return undefined;
    }

    const handleHashChange = () => {
      const nextHash = window.location.hash;
      if (nextHash !== acceptedHashRef.current && !confirmNavigation()) {
        window.history.replaceState(window.history.state, '',
          acceptedHashRef.current || `${window.location.pathname}${window.location.search}`);
        return;
      }
      acceptedHashRef.current = nextHash;
      const nextView = resolveAppView(nextHash);
      setLocationHash(nextHash);
      setActiveView((currentView) => (currentView === nextView ? currentView : nextView));
    };

    window.addEventListener('hashchange', handleHashChange);
    return () => {
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, [confirmNavigation]);

  return (
    <ManualJobExitContext.Provider value={registerExitGuard}>
    <div className="app-layout">
      <a className="app-skip-link" href="#main-content" onClick={(event) => {
        // App owns the hash as a route. Bypass navigation within this view
        // without replacing its route, history or registered draft guards.
        event.preventDefault();
        mainRef.current?.focus({ preventScroll: true });
        if (mainRef.current) mainRef.current.scrollTop = 0;
      }}>Skip to main content</a>
      <Sidebar activeView={activeView} setActiveView={navigateToView} />

      <main ref={mainRef} id="main-content" className="app-main" tabIndex={-1}>
        <div className="app-content-wrapper">
          <Suspense fallback={(
            <div className="app-view-loading" role="status" aria-live="polite" aria-label="Loading view">
              Loading view...
            </div>
          )}>
            <ViewContent view={activeView} mainRef={mainRef}>
            {activeView === 'dashboard' && (
              <Dashboard
                onNavigateToAI={navigateToAI}
                onNavigateToJobs={navigateToJobs}
                onNavigateToAddJob={() => navigateToView('add-job')}
                onNavigateToTaskControl={() => navigateToView('scheduler')}
              />
            )}
            {activeView === 'jobs' && <JobBrowser routeHash={locationHash} />}
            {activeView === 'add-job' && <AddJobPage />}
            {activeView === 'companies' && <CompaniesPage />}
            {activeView === 'ai' && <AIEnrichmentPage />}
            {activeView === 'offertoday-keywords' && <OfferTodayKeywordPacksPage />}
            {activeView === 'settings' && (
              <AISettingsPage
                initialSection={settingsSection}
                onOpenCrawlTasks={navigateToCrawlTasks}
              />
            )}
            {activeView === 'scheduler' && (
              parseControlRoute(locationHash).kind === 'board' ? (
                <TaskControlBoardPage hash={locationHash} />
              ) : <TaskControlWizard hash={locationHash} />
            )}
            {activeView === 'crawl-tasks' && <CrawlTasksPage />}
            </ViewContent>
          </Suspense>
        </div>
      </main>
    </div>
    </ManualJobExitContext.Provider>
  );
}

export default App;
