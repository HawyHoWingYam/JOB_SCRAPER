/* eslint-disable react-refresh/only-export-components */
import * as React from 'react';
import {
  Suspense,
  createContext,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  Outlet,
  RouterProvider,
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  redirect,
  useBlocker,
  useNavigate,
  useRouterState,
  useSearch,
  type RouterHistory,
} from '@tanstack/react-router';
import { appQueryClient } from '@/api/openapiClient';
import { AppSidebar, type WorkspacePath } from '@/components/layout/AppSidebar';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui';
import { ManualJobExitContext } from '@/components/jobs/manualJobExitGuard';

const Dashboard = lazy(() => import('@/components/Dashboard'));
const JobsWorkspace = lazy(() => import('@/workspaces/jobs/JobsWorkspace'));
const CompaniesWorkspace = lazy(
  () => import('@/workspaces/companies/CompaniesWorkspace'),
);
const AIEnrichmentPage = lazy(
  () => import('@/components/ai/AIEnrichmentPage'),
);
const AISettingsPage = lazy(
  () => import('@/components/settings/AISettingsPage'),
);
const CrawlTasksPage = lazy(
  () => import('@/components/scraper/CrawlTasksPage'),
);
const OfferTodayKeywordPacksPage = lazy(
  () => import('@/components/offertoday/OfferTodayKeywordPacksPage'),
);

export interface CollectionLegacyViews {
  Board: React.ComponentType<{ hash?: string }>;
  Wizard: React.ComponentType<{ hash?: string }>;
}

let registeredCollectionViews: CollectionLegacyViews | null = null;

export function registerCollectionViews(views: CollectionLegacyViews): void {
  registeredCollectionViews = views;
}

export type CollectionTab = 'automations' | 'runs' | 'keywords';

export interface JobsRouteSearch {
  q?: string;
  source_site?: string;
  country?: string;
  skill_ids?: string;
  company_id?: string;
  industry?: string;
  sub_industry?: string;
  direct_only?: boolean;
  currency?: string;
  min_salary?: number;
  max_salary?: number;
  category?: string;
  drawer?: 'add' | 'edit';
  job_id?: string;
}

export interface CompaniesRouteSearch {
  q?: string;
  company_id?: string;
  country?: string;
  employer_kind?: string;
  industry?: string;
}

export interface CollectionRouteSearch {
  tab?: CollectionTab;
  legacyHash?: string;
}

export interface SettingsRouteSearch {
  section?: string;
  profile?: string;
  return?: string;
  returnRun?: string;
}

export const WORKSPACE_DOCUMENT_TITLES: Record<WorkspacePath, string> = {
  '/overview': 'Overview | Job Intelligence',
  '/jobs': 'Jobs | Job Intelligence',
  '/companies': 'Companies | Job Intelligence',
  '/collection': 'Collection | Job Intelligence',
  '/ai-leads': 'AI & Leads | Job Intelligence',
  '/settings': 'Settings | Job Intelligence',
};

type ExitGuardFn = () => boolean;
type RegisterExitGuardFn = (guard: ExitGuardFn) => () => void;

const TypedManualJobExitContext =
  ManualJobExitContext as unknown as React.Context<RegisterExitGuardFn | null>;

interface ShellExitGuardController {
  registerExitGuard: RegisterExitGuardFn;
  confirmNavigation: () => boolean;
}

const ShellExitGuardContext = createContext<ShellExitGuardController | null>(
  null,
);

function readStringParam(value: unknown): string | undefined {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  if (Array.isArray(value)) {
    const joined = value
      .map((item) => readStringParam(item))
      .filter((item): item is string => Boolean(item))
      .join(',');
    return joined || undefined;
  }
  return undefined;
}

function readNumberParam(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function readBooleanParam(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (value === 'true' || value === '1') return true;
  if (value === 'false' || value === '0') return false;
  return undefined;
}

function normalizeCollectionTab(value: unknown): CollectionTab {
  if (value === 'runs' || value === 'keywords' || value === 'automations') {
    return value;
  }
  return 'automations';
}

export function normalizeLegacyHash(rawHash: string): string {
  const trimmed = String(rawHash || '').trim();
  const withoutHash = trimmed.startsWith('#') ? trimmed.slice(1) : trimmed;
  if (!withoutHash || withoutHash === '/') {
    return '/overview';
  }

  const queryIndex = withoutHash.indexOf('?');
  const rawPath =
    queryIndex >= 0 ? withoutHash.slice(0, queryIndex) : withoutHash;
  const rawQuery = queryIndex >= 0 ? withoutHash.slice(queryIndex + 1) : '';
  const cleanedPath = rawPath.replace(/^\/+/, '').replace(/\/+$/, '');
  const segments = cleanedPath.split('/').filter(Boolean);
  const first = (segments[0] || '').toLowerCase();

  if (!first || first === 'dashboard' || first === 'overview') {
    return '/overview';
  }

  if (first === 'jobs') {
    return rawQuery ? `/jobs?${rawQuery}` : '/jobs';
  }

  if (first === 'add-job') {
    const params = new URLSearchParams(rawQuery);
    params.set('drawer', 'add');
    return `/jobs?${params.toString()}`;
  }

  if (first === 'companies') {
    return rawQuery ? `/companies?${rawQuery}` : '/companies';
  }

  if (first === 'scheduler') {
    const params = new URLSearchParams();
    params.set('tab', 'automations');
    if (segments.length > 1 || rawQuery) {
      const legacySubHash = `#${cleanedPath}${rawQuery ? `?${rawQuery}` : ''}`;
      params.set('legacyHash', legacySubHash);
    }
    return `/collection?${params.toString()}`;
  }

  if (first === 'crawl-tasks') {
    const params = new URLSearchParams();
    params.set('tab', 'runs');
    if (rawQuery) {
      params.set('legacyHash', `#crawl-tasks?${rawQuery}`);
    }
    return `/collection?${params.toString()}`;
  }

  if (first === 'offertoday-keywords') {
    return '/collection?tab=keywords';
  }

  if (first === 'collection') {
    return rawQuery ? `/collection?${rawQuery}` : '/collection';
  }

  if (first === 'ai' || first === 'ai-leads') {
    return rawQuery ? `/ai-leads?${rawQuery}` : '/ai-leads';
  }

  if (first === 'settings') {
    return rawQuery ? `/settings?${rawQuery}` : '/settings';
  }

  return '/overview';
}

export interface HashHistoryWindow {
  location: {
    hash: string;
    pathname: string;
    search: string;
  };
  history: {
    state: unknown;
    replaceState: (
      data: unknown,
      unused: string,
      url?: string | URL | null,
    ) => void;
  };
  addEventListener: (type: string, listener: () => void) => void;
  removeEventListener: (type: string, listener: () => void) => void;
}

function getBrowserWindow(): HashHistoryWindow | undefined {
  const candidate = globalThis as unknown as Partial<HashHistoryWindow>;
  if (
    candidate &&
    typeof candidate.addEventListener === 'function' &&
    typeof candidate.removeEventListener === 'function' &&
    candidate.location &&
    candidate.history &&
    typeof candidate.history.replaceState === 'function'
  ) {
    return candidate as HashHistoryWindow;
  }
  return undefined;
}

export function createNormalizedHashHistory(
  win: HashHistoryWindow | undefined = getBrowserWindow(),
): RouterHistory {
  const nativeReplaceState = win
    ? win.history.replaceState.bind(win.history)
    : null;

  if (win && nativeReplaceState) {
    const initialCanonical = normalizeLegacyHash(win.location.hash);
    const expectedHash = `#${initialCanonical}`;
    if (win.location.hash !== expectedHash) {
      nativeReplaceState(
        win.history.state,
        '',
        `${win.location.pathname}${win.location.search}${expectedHash}`,
      );
    }
  }

  const history = createHashHistory({
    window: win as unknown as Parameters<typeof createHashHistory>[0] extends
      | { window?: infer W }
      | undefined
      ? W
      : never,
  });
  if (!win || !nativeReplaceState) {
    return history;
  }

  let handlingHashChange = false;
  const syncHash = () => {
    if (handlingHashChange) return;
    const currentHash = win.location.hash;
    const canonical = normalizeLegacyHash(currentHash);
    const expectedHash = `#${canonical}`;
    const previousHref = history.location.href;
    if (previousHref === canonical && currentHash === expectedHash) {
      return;
    }

    handlingHashChange = true;
    try {
      history.replace(canonical);
      queueMicrotask(() => {
        const activeHref = history.location.href;
        const activeExpectedHash = `#${activeHref}`;
        if (
          activeHref === previousHref &&
          win.location.hash !== activeExpectedHash
        ) {
          nativeReplaceState(
            win.history.state,
            '',
            `${win.location.pathname}${win.location.search}${activeExpectedHash}`,
          );
        }
      });
    } finally {
      handlingHashChange = false;
    }
  };

  win.addEventListener('hashchange', syncHash);
  const originalDestroy = history.destroy;
  history.destroy = () => {
    win.removeEventListener('hashchange', syncHash);
    originalDestroy();
  };

  return history;
}

function resolveWorkspacePath(pathname: string): WorkspacePath {
  if (pathname.startsWith('/jobs')) return '/jobs';
  if (pathname.startsWith('/companies')) return '/companies';
  if (pathname.startsWith('/collection')) return '/collection';
  if (pathname.startsWith('/ai-leads')) return '/ai-leads';
  if (pathname.startsWith('/settings')) return '/settings';
  return '/overview';
}

function RootLayout(): React.ReactElement {
  const mainRef = useRef<HTMLElement | null>(null);
  const committedPathnameRef = useRef<string | null>(null);
  const exitGuardController = useContext(ShellExitGuardContext);
  const navigate = useNavigate();
  const pathname = useRouterState({
    select: (state) => state.location.pathname,
  });
  const activeWorkspacePath = resolveWorkspacePath(pathname);

  useBlocker({
    shouldBlockFn: ({ current, next }) => {
      if (!exitGuardController) return false;
      const sameDestination =
        current.pathname === next.pathname &&
        JSON.stringify(current.search) === JSON.stringify(next.search);
      if (sameDestination) {
        return false;
      }
      return !exitGuardController.confirmNavigation();
    },
    enableBeforeUnload: false,
  });

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.title = WORKSPACE_DOCUMENT_TITLES[activeWorkspacePath];
    }
  }, [activeWorkspacePath]);

  useLayoutEffect(() => {
    if (committedPathnameRef.current === activeWorkspacePath) {
      return;
    }
    committedPathnameRef.current = activeWorkspacePath;
    if (mainRef.current) {
      mainRef.current.scrollTop = 0;
    }
  }, [activeWorkspacePath]);

  const handleSidebarNavigate = useCallback(
    (to: WorkspacePath) => {
      if (to === activeWorkspacePath && pathname === to) {
        return;
      }
      void navigate({ to, resetScroll: false });
    },
    [activeWorkspacePath, navigate, pathname],
  );

  return (
    <div className="app-layout">
      <a
        className="app-skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault();
          mainRef.current?.focus({ preventScroll: true });
          if (mainRef.current) {
            mainRef.current.scrollTop = 0;
          }
        }}
      >
        Skip to main content
      </a>

      <AppSidebar
        activePath={activeWorkspacePath}
        onNavigate={handleSidebarNavigate}
      />

      <main ref={mainRef} id="main-content" className="app-main" tabIndex={-1}>
        <div className="app-content-wrapper">
          <Suspense
            fallback={
              <div
                className="app-view-loading"
                role="status"
                aria-live="polite"
                aria-label="Loading view"
              >
                Loading view...
              </div>
            }
          >
            <Outlet />
          </Suspense>
        </div>
      </main>
    </div>
  );
}

function OverviewRouteView(): React.ReactElement {
  const navigate = useNavigate();

  return (
    <Dashboard
      onNavigateToAI={() => {
        void navigate({ to: '/ai-leads', resetScroll: false });
      }}
      onNavigateToAddJob={() => {
        void navigate({
          to: '/jobs',
          search: { drawer: 'add' },
          resetScroll: false,
        });
      }}
      onNavigateToTaskControl={() => {
        void navigate({
          to: '/collection',
          search: { tab: 'automations' },
          resetScroll: false,
        });
      }}
      onNavigateToJobs={(filters?: {
        skillIds?: string[];
        sourceSite?: string;
      }) => {
        const search: JobsRouteSearch = {};
        if (filters?.sourceSite) {
          search.source_site = filters.sourceSite;
        }
        if (filters?.skillIds && filters.skillIds.length > 0) {
          search.skill_ids = filters.skillIds.join(',');
        }
        void navigate({ to: '/jobs', search, resetScroll: false });
      }}
    />
  );
}

function isSchedulerBoardHash(hash: string): boolean {
  const raw = String(hash || '').replace(/^#/, '');
  const [path] = raw.split('?', 1);
  const parts = path.split('/').filter(Boolean);
  return parts[0] === 'scheduler' && parts.length === 1;
}

function CollectionRouteView(): React.ReactElement {
  const search = useSearch({ strict: false }) as CollectionRouteSearch;
  const navigate = useNavigate();
  const activeTab = normalizeCollectionTab(search.tab);
  const effectiveSchedulerHash =
    search.legacyHash && search.legacyHash.startsWith('#scheduler')
      ? search.legacyHash
      : '#scheduler';
  const showBoard = isSchedulerBoardHash(effectiveSchedulerHash);

  const handleTabChange = (nextValue: string) => {
    const nextTab = normalizeCollectionTab(nextValue);
    void navigate({
      to: '/collection',
      search: { tab: nextTab },
      resetScroll: false,
    });
  };

  return (
    <section className="flex flex-col gap-5">
      <header className="flex flex-col gap-3 border-b border-border-subtle pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-ink-primary">Collection</h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Manage scheduled automations, crawl runs, and keyword packs.
          </p>
        </div>

        <Tabs value={activeTab} onValueChange={handleTabChange}>
          <TabsList aria-label="Collection sections">
            <TabsTrigger value="automations">Automations</TabsTrigger>
            <TabsTrigger value="runs">Crawl Runs</TabsTrigger>
            <TabsTrigger value="keywords">Keywords</TabsTrigger>
          </TabsList>
        </Tabs>
      </header>

      <Suspense
        fallback={
          <div
            className="app-view-loading"
            role="status"
            aria-live="polite"
            aria-label="Loading collection view"
          >
            Loading view...
          </div>
        }
      >
        {activeTab === 'automations' &&
          registeredCollectionViews &&
          (showBoard ? (
            <registeredCollectionViews.Board hash={effectiveSchedulerHash} />
          ) : (
            <registeredCollectionViews.Wizard hash={effectiveSchedulerHash} />
          ))}
        {activeTab === 'runs' && <CrawlTasksPage />}
        {activeTab === 'keywords' && <OfferTodayKeywordPacksPage />}
      </Suspense>
    </section>
  );
}

function SettingsRouteView(): React.ReactElement {
  const search = useSearch({ strict: false }) as SettingsRouteSearch;
  const navigate = useNavigate();
  const initialSection = search.section || 'ai-runtime';

  return (
    <AISettingsPage
      initialSection={initialSection}
      onOpenCrawlTasks={() => {
        void navigate({
          to: '/collection',
          search: { tab: 'runs' },
          resetScroll: false,
        });
      }}
    />
  );
}

const rootRoute = createRootRoute({
  component: RootLayout,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    throw redirect({ to: '/overview', replace: true });
  },
});

const overviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/overview',
  component: OverviewRouteView,
});

const jobsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/jobs',
  validateSearch: (raw: Record<string, unknown>): JobsRouteSearch => {
    const search: JobsRouteSearch = {};
    const q = readStringParam(raw.q);
    if (q) search.q = q;
    const sourceSite = readStringParam(raw.source_site);
    if (sourceSite) search.source_site = sourceSite;
    const country = readStringParam(raw.country);
    if (country) search.country = country;
    const skillIds = readStringParam(raw.skill_ids);
    if (skillIds) search.skill_ids = skillIds;
    const companyId = readStringParam(raw.company_id);
    if (companyId) search.company_id = companyId;
    const industry = readStringParam(raw.industry);
    if (industry) search.industry = industry;
    const subIndustry = readStringParam(raw.sub_industry);
    if (subIndustry) search.sub_industry = subIndustry;
    const directOnly = readBooleanParam(raw.direct_only);
    if (directOnly !== undefined) search.direct_only = directOnly;
    const currency = readStringParam(raw.currency);
    if (currency) search.currency = currency;
    const minSalary = readNumberParam(raw.min_salary);
    if (minSalary !== undefined) search.min_salary = minSalary;
    const maxSalary = readNumberParam(raw.max_salary);
    if (maxSalary !== undefined) search.max_salary = maxSalary;
    const category = readStringParam(raw.category);
    if (category) search.category = category;
    if (raw.drawer === 'add' || raw.drawer === 'edit') {
      search.drawer = raw.drawer;
    }
    const jobId = readStringParam(raw.job_id);
    if (jobId) search.job_id = jobId;
    return search;
  },
  component: JobsWorkspace,
});

const companiesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/companies',
  validateSearch: (raw: Record<string, unknown>): CompaniesRouteSearch => {
    const search: CompaniesRouteSearch = {};
    const q = readStringParam(raw.q);
    if (q) search.q = q;
    const companyId = readStringParam(raw.company_id);
    if (companyId) search.company_id = companyId;
    const country = readStringParam(raw.country);
    if (country) search.country = country;
    const employerKind = readStringParam(raw.employer_kind);
    if (employerKind) search.employer_kind = employerKind;
    const industry = readStringParam(raw.industry);
    if (industry) search.industry = industry;
    return search;
  },
  component: CompaniesWorkspace,
});

const collectionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/collection',
  validateSearch: (raw: Record<string, unknown>): CollectionRouteSearch => {
    const search: CollectionRouteSearch = {};
    if (
      raw.tab === 'automations' ||
      raw.tab === 'runs' ||
      raw.tab === 'keywords'
    ) {
      search.tab = raw.tab;
    }
    const legacyHash = readStringParam(raw.legacyHash);
    if (legacyHash) {
      search.legacyHash = legacyHash;
    }
    return search;
  },
  component: CollectionRouteView,
});

const aiLeadsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ai-leads',
  component: AIEnrichmentPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  validateSearch: (raw: Record<string, unknown>): SettingsRouteSearch => {
    const search: SettingsRouteSearch = {};
    const section = readStringParam(raw.section);
    if (section) search.section = section;
    const profile = readStringParam(raw.profile);
    if (profile) search.profile = profile;
    const returnFlag = readStringParam(raw.return);
    if (returnFlag) search.return = returnFlag;
    const returnRun = readStringParam(raw.returnRun);
    if (returnRun) search.returnRun = returnRun;
    return search;
  },
  component: SettingsRouteView,
});

// Legacy path redirect routes (ensures both HashHistory and MemoryHistory redirect cleanly)
const legacyDashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/dashboard',
  beforeLoad: () => {
    throw redirect({ to: '/overview', replace: true });
  },
});

const legacyAddJobRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/add-job',
  beforeLoad: () => {
    throw redirect({ to: '/jobs', search: { drawer: 'add' }, replace: true });
  },
});

const legacySchedulerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/scheduler',
  beforeLoad: ({ location }) => {
    const searchStr = location.searchStr || '';
    const search: CollectionRouteSearch = { tab: 'automations' };
    if (searchStr) {
      search.legacyHash = `#scheduler${searchStr}`;
    }
    throw redirect({ to: '/collection', search, replace: true });
  },
});

const legacySchedulerSubRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/scheduler/$',
  beforeLoad: ({ params, location }) => {
    const splat = params._splat ? `/${params._splat}` : '';
    const searchStr = location.searchStr || '';
    throw redirect({
      to: '/collection',
      search: {
        tab: 'automations',
        legacyHash: `#scheduler${splat}${searchStr}`,
      },
      replace: true,
    });
  },
});

const legacyCrawlTasksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/crawl-tasks',
  beforeLoad: ({ location }) => {
    const searchStr = location.searchStr || '';
    const search: CollectionRouteSearch = { tab: 'runs' };
    if (searchStr) {
      search.legacyHash = `#crawl-tasks${searchStr}`;
    }
    throw redirect({ to: '/collection', search, replace: true });
  },
});

const legacyOfferTodayKeywordsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/offertoday-keywords',
  beforeLoad: () => {
    throw redirect({
      to: '/collection',
      search: { tab: 'keywords' },
      replace: true,
    });
  },
});

const legacyAiRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/ai',
  beforeLoad: () => {
    throw redirect({ to: '/ai-leads', replace: true });
  },
});

const fallbackRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '$',
  beforeLoad: () => {
    throw redirect({ to: '/overview', replace: true });
  },
});

export const routeTree = rootRoute.addChildren([
  indexRoute,
  overviewRoute,
  jobsRoute,
  companiesRoute,
  collectionRoute,
  aiLeadsRoute,
  settingsRoute,
  legacyDashboardRoute,
  legacyAddJobRoute,
  legacySchedulerRoute,
  legacySchedulerSubRoute,
  legacyCrawlTasksRoute,
  legacyOfferTodayKeywordsRoute,
  legacyAiRoute,
  fallbackRoute,
]);

export function createAppRouter(history?: RouterHistory) {
  return createRouter({
    routeTree,
    history: history ?? createNormalizedHashHistory(),
    defaultPreload: 'intent',
  });
}

export type AppRouter = ReturnType<typeof createAppRouter>;

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }
}

export interface AppRouterShellProps {
  router?: AppRouter;
  history?: RouterHistory;
  queryClient?: QueryClient;
}

export function AppRouterShell({
  router: routerProp,
  history: historyProp,
  queryClient = appQueryClient,
}: AppRouterShellProps) {
  const exitGuardsRef = useRef<Set<ExitGuardFn>>(new Set());
  const registerExitGuard = useCallback<RegisterExitGuardFn>((guard) => {
    exitGuardsRef.current.add(guard);
    return () => {
      exitGuardsRef.current.delete(guard);
    };
  }, []);
  const confirmNavigation = useCallback(
    () => [...exitGuardsRef.current].every((guard) => guard()),
    [],
  );

  const ownsRouter = !routerProp;
  const [internalRouter, setInternalRouter] = React.useState<AppRouter | null>(
    () => (routerProp ? null : createAppRouter(historyProp)),
  );
  const destroyedRef = useRef(false);

  useEffect(() => {
    if (!ownsRouter) return undefined;
    if (destroyedRef.current) {
      destroyedRef.current = false;
      setInternalRouter(createAppRouter(historyProp));
      return undefined;
    }
    const routerToClean = internalRouter;
    return () => {
      destroyedRef.current = true;
      routerToClean?.history.destroy();
    };
  }, [ownsRouter, historyProp, internalRouter]);

  const activeRouter = routerProp ?? internalRouter;
  const guardController = React.useMemo<ShellExitGuardController>(
    () => ({ registerExitGuard, confirmNavigation }),
    [registerExitGuard, confirmNavigation],
  );

  if (!activeRouter) {
    return null;
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ShellExitGuardContext.Provider value={guardController}>
        <TypedManualJobExitContext.Provider value={registerExitGuard}>
          <RouterProvider router={activeRouter} />
        </TypedManualJobExitContext.Provider>
      </ShellExitGuardContext.Provider>
    </QueryClientProvider>
  );
}
