import * as React from 'react';
import { Activity, CalendarClock, Gauge, KeyRound } from 'lucide-react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui';
import { AutomationsPanel } from './AutomationsPanel';
import { CrawlRunsPanel } from './CrawlRunsPanel';
import { KeywordsPanel } from './KeywordsPanel';
import { PacingProxyPanel } from './PacingProxyPanel';
import type { CollectionTab } from './types';

export interface CollectionWorkspaceProps {
  initialTab?: CollectionTab;
  onTabChange?: (tab: string) => void;
}

const VALID_TABS = new Set<CollectionTab>([
  'automations',
  'runs',
  'keywords',
  'pacing',
]);

function normalizeTab(value: string | undefined): CollectionTab {
  if (value && VALID_TABS.has(value as CollectionTab)) {
    return value as CollectionTab;
  }
  return 'automations';
}

export function CollectionWorkspace({
  initialTab = 'automations',
  onTabChange,
}: CollectionWorkspaceProps = {}) {
  const [activeTab, setActiveTab] = React.useState<CollectionTab>(() =>
    normalizeTab(initialTab),
  );
  const [focusedRunId, setFocusedRunId] = React.useState<string | null>(null);

  React.useEffect(() => {
    setActiveTab(normalizeTab(initialTab));
  }, [initialTab]);

  const handleTabChange = (nextValue: string) => {
    const normalized = normalizeTab(nextValue);
    setActiveTab(normalized);
    onTabChange?.(normalized);
  };

  const handleInspectRun = (crawlJobId: string) => {
    setFocusedRunId(crawlJobId);
    setActiveTab('runs');
    onTabChange?.('runs');
  };

  return (
    <div className="mx-auto flex w-full max-w-7xl flex-col gap-5 px-4 py-5 sm:px-6">
      <header className="flex flex-col gap-1">
        <h1 className="text-xl font-semibold tracking-tight text-ink-primary">
          Collection
        </h1>
        <p className="text-sm text-ink-secondary">
          Manage crawl schedules, live runs, keyword packs, and source pacing
          across all configured job boards, ecosystems, and recruitment
          agencies.
        </p>
      </header>

      <Tabs value={activeTab} onValueChange={handleTabChange}>
        <TabsList aria-label="Collection Sections" className="w-fit flex-wrap">
          <TabsTrigger value="automations" className="gap-1.5">
            <CalendarClock className="h-4 w-4" aria-hidden="true" />
            <span>Automations</span>
          </TabsTrigger>
          <TabsTrigger value="runs" className="gap-1.5">
            <Activity className="h-4 w-4" aria-hidden="true" />
            <span>Crawl Runs</span>
          </TabsTrigger>
          <TabsTrigger value="keywords" className="gap-1.5">
            <KeyRound className="h-4 w-4" aria-hidden="true" />
            <span>Keywords</span>
          </TabsTrigger>
          <TabsTrigger value="pacing" className="gap-1.5">
            <Gauge className="h-4 w-4" aria-hidden="true" />
            <span>Pacing &amp; Proxy</span>
          </TabsTrigger>
        </TabsList>

        <TabsContent value="automations">
          <AutomationsPanel onInspectRun={handleInspectRun} />
        </TabsContent>

        <TabsContent value="runs">
          <CrawlRunsPanel
            focusedRunId={focusedRunId}
            onClearFocusedRun={() => setFocusedRunId(null)}
          />
        </TabsContent>

        <TabsContent value="keywords">
          <KeywordsPanel />
        </TabsContent>

        <TabsContent value="pacing">
          <PacingProxyPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

export default CollectionWorkspace;
