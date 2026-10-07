import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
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

function App() {
  const [activeView, setActiveView] = useState(() =>
    typeof window === 'undefined' ? 'dashboard' : resolveAppView(),
  );
  const [locationHash, setLocationHash] = useState(() =>
    typeof window === 'undefined' ? '#dashboard' : window.location.hash,
  );
  const acceptedHashRef = useRef(locationHash);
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
      <Sidebar activeView={activeView} setActiveView={navigateToView} />

      <main className="app-main">
        <div className="app-content-wrapper">
          <Suspense fallback={<div className="app-view-loading">Loading view...</div>}>
            {activeView === 'dashboard' && (
              <Dashboard
                onNavigateToAI={navigateToAI}
                onNavigateToJobs={navigateToJobs}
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
          </Suspense>
        </div>
      </main>
    </div>
    </ManualJobExitContext.Provider>
  );
}

export default App;
