import * as React from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronRight,
  Download,
  Edit3,
  FileSpreadsheet,
  Loader2,
  Plus,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  Badge,
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Input,
  NativeSelect,
  Switch,
  TechnicalDetails,
} from '@/components/ui';
import {
  KEYWORD_ENABLED_LIMIT,
  extractErrorInfo,
  formatDateTime,
  type KeywordCsvConfirm,
  type KeywordCsvPreview,
  type KeywordEntry,
  type KeywordSourceSite,
} from './types';
import {
  downloadKeywordPackCsv,
  useConfirmKeywordCsvMutation,
  useCreateKeywordEntryMutation,
  useDeleteKeywordEntryMutation,
  useKeywordPacksQuery,
  usePreviewKeywordCsvMutation,
  useSourceClassificationsQuery,
  useUpdateKeywordEntryMutation,
} from './useCollectionQueries';

function readFileAsText(file: File): Promise<string> {
  if (typeof file.text === 'function') {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(reader.error ?? new Error('Failed to read file'));
    reader.readAsText(file);
  });
}

function formatDuplicateRate(rate: number | null | undefined): string {
  if (typeof rate !== 'number' || Number.isNaN(rate)) return '—';
  return `${Math.round(rate * 100)}%`;
}

export function KeywordsPanel() {
  const [source, setSource] = React.useState<KeywordSourceSite>('offertoday');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [classificationFilter, setClassificationFilter] =
    React.useState<string>('all');

  // Inline Add form state
  const [addFormOpen, setAddFormOpen] = React.useState(false);
  const [newClassificationId, setNewClassificationId] = React.useState('');
  const [newKeyword, setNewKeyword] = React.useState('');
  const [newNotes, setNewNotes] = React.useState('');
  const [newEnabled, setNewEnabled] = React.useState(true);

  // Inline Row Edit state
  const [editingEntryId, setEditingEntryId] = React.useState<string | null>(
    null,
  );
  const [editKeyword, setEditKeyword] = React.useState('');
  const [editNotes, setEditNotes] = React.useState('');

  // Bulk CSV secondary drawer state
  const [csvDrawerOpen, setCsvDrawerOpen] = React.useState(false);
  const [csvContent, setCsvContent] = React.useState('');
  const [csvFileName, setCsvFileName] = React.useState<string | null>(null);
  const [csvPreview, setCsvPreview] = React.useState<KeywordCsvPreview | null>(
    null,
  );
  const [csvReceipt, setCsvReceipt] = React.useState<KeywordCsvConfirm | null>(
    null,
  );
  const [isDownloadingCsv, setIsDownloadingCsv] = React.useState(false);

  const [actionError, setActionError] = React.useState<ReturnType<
    typeof extractErrorInfo
  > | null>(null);
  const [actionSuccess, setActionSuccess] = React.useState<string | null>(null);

  const packsQuery = useKeywordPacksQuery(source);
  const classificationsQuery = useSourceClassificationsQuery(source, true);
  const createMutation = useCreateKeywordEntryMutation(source);
  const updateMutation = useUpdateKeywordEntryMutation(source);
  const deleteMutation = useDeleteKeywordEntryMutation(source);
  const previewCsvMutation = usePreviewKeywordCsvMutation(source);
  const confirmCsvMutation = useConfirmKeywordCsvMutation(source);

  const entries = React.useMemo(
    () => packsQuery.data?.items ?? [],
    [packsQuery.data],
  );
  const enabledCounts = React.useMemo(
    () => packsQuery.data?.enabled_counts ?? {},
    [packsQuery.data],
  );

  // Reset source-scoped transient state when switching between OfferToday & LinkedIn
  const handleSourceChange = (nextSource: KeywordSourceSite) => {
    if (nextSource === source) return;
    setSource(nextSource);
    setClassificationFilter('all');
    setSearchQuery('');
    setEditingEntryId(null);
    setAddFormOpen(false);
    setNewClassificationId('');
    setNewKeyword('');
    setNewNotes('');
    setCsvContent('');
    setCsvFileName(null);
    setCsvPreview(null);
    setCsvReceipt(null);
    setActionError(null);
    setActionSuccess(null);
  };

  // Merge classifications from API + entries so selector is always usable
  const classificationOptions = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const cls of classificationsQuery.data?.classifications ?? []) {
      if (cls.active) {
        map.set(cls.id, cls.label);
      }
    }
    for (const entry of entries) {
      if (!map.has(entry.classification_id)) {
        map.set(entry.classification_id, entry.classification_label);
      }
    }
    return Array.from(map.entries())
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [classificationsQuery.data, entries]);

  // Keep default classification for Add form populated
  React.useEffect(() => {
    if (
      classificationFilter !== 'all' &&
      classificationOptions.some((opt) => opt.id === classificationFilter)
    ) {
      setNewClassificationId(classificationFilter);
    } else if (
      (!newClassificationId ||
        !classificationOptions.some((opt) => opt.id === newClassificationId)) &&
      classificationOptions.length > 0
    ) {
      setNewClassificationId(classificationOptions[0].id);
    }
  }, [classificationFilter, classificationOptions, newClassificationId]);

  const filteredEntries = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (
        classificationFilter !== 'all' &&
        entry.classification_id !== classificationFilter
      ) {
        return false;
      }
      if (!query) return true;
      return (
        entry.keyword.toLowerCase().includes(query) ||
        entry.normalized_keyword.toLowerCase().includes(query) ||
        entry.classification_label.toLowerCase().includes(query) ||
        entry.notes.toLowerCase().includes(query)
      );
    });
  }, [entries, classificationFilter, searchQuery]);

  const displayedEnabledCount = React.useMemo(() => {
    if (classificationFilter !== 'all') {
      if (typeof enabledCounts[classificationFilter] === 'number') {
        return enabledCounts[classificationFilter];
      }
      return entries.filter(
        (entry) =>
          entry.classification_id === classificationFilter && entry.enabled,
      ).length;
    }
    const countsFromMap = Object.values(enabledCounts);
    if (countsFromMap.length > 0) {
      return countsFromMap.reduce((sum, count) => sum + count, 0);
    }
    return entries.filter((entry) => entry.enabled).length;
  }, [classificationFilter, enabledCounts, entries]);

  const handleToggleEnabled = async (entry: KeywordEntry, checked: boolean) => {
    setActionError(null);
    setActionSuccess(null);
    try {
      await updateMutation.mutateAsync({
        entryId: entry.id,
        payload: { enabled: checked },
      });
    } catch (error) {
      setActionError(extractErrorInfo(error));
    }
  };

  const handleCreateEntry = async (event: React.FormEvent) => {
    event.preventDefault();
    setActionError(null);
    setActionSuccess(null);

    const trimmedKeyword = newKeyword.trim();
    if (!newClassificationId) {
      setActionError({
        message: 'Select a category before adding a keyword.',
        code: null,
        status: null,
        requestId: null,
      });
      return;
    }
    if (!trimmedKeyword) {
      setActionError({
        message: 'Keyword text is required.',
        code: null,
        status: null,
        requestId: null,
      });
      return;
    }

    try {
      await createMutation.mutateAsync({
        classification_id: newClassificationId,
        keyword: trimmedKeyword,
        enabled: newEnabled,
        notes: newNotes.trim(),
      });
      setNewKeyword('');
      setNewNotes('');
      setNewEnabled(true);
      setAddFormOpen(false);
      setActionSuccess(`Added keyword "${trimmedKeyword}".`);
    } catch (error) {
      setActionError(extractErrorInfo(error));
    }
  };

  const handleStartEdit = (entry: KeywordEntry) => {
    setEditingEntryId(entry.id);
    setEditKeyword(entry.keyword);
    setEditNotes(entry.notes);
    setActionError(null);
    setActionSuccess(null);
  };

  const handleSaveEdit = async (entryId: string) => {
    const trimmedKeyword = editKeyword.trim();
    if (!trimmedKeyword) {
      setActionError({
        message: 'Keyword text cannot be empty.',
        code: null,
        status: null,
        requestId: null,
      });
      return;
    }
    setActionError(null);
    setActionSuccess(null);
    try {
      await updateMutation.mutateAsync({
        entryId,
        payload: {
          keyword: trimmedKeyword,
          notes: editNotes.trim(),
        },
      });
      setEditingEntryId(null);
      setActionSuccess(`Updated keyword "${trimmedKeyword}".`);
    } catch (error) {
      setActionError(extractErrorInfo(error));
    }
  };

  const handleDeleteEntry = async (entry: KeywordEntry) => {
    setActionError(null);
    setActionSuccess(null);
    try {
      await deleteMutation.mutateAsync(entry.id);
      if (editingEntryId === entry.id) {
        setEditingEntryId(null);
      }
      setActionSuccess(`Deleted keyword "${entry.keyword}".`);
    } catch (error) {
      setActionError(extractErrorInfo(error));
    }
  };

  const handleDownloadCsv = async () => {
    setActionError(null);
    setActionSuccess(null);
    setIsDownloadingCsv(true);
    try {
      const filename = await downloadKeywordPackCsv(source);
      setActionSuccess(`Exported ${filename}.`);
    } catch (error) {
      setActionError(extractErrorInfo(error));
    } finally {
      setIsDownloadingCsv(false);
    }
  };

  const handleCsvFileSelected = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setActionError(null);
    setCsvPreview(null);
    setCsvReceipt(null);
    try {
      const text = await readFileAsText(file);
      setCsvFileName(file.name);
      setCsvContent(text);
    } catch (error) {
      setActionError(extractErrorInfo(error));
    }
  };

  const handlePreviewCsv = async () => {
    if (!csvContent.trim()) {
      setActionError({
        message: 'Upload or paste CSV content before previewing.',
        code: null,
        status: null,
        requestId: null,
      });
      return;
    }
    setActionError(null);
    setCsvReceipt(null);
    try {
      const preview = await previewCsvMutation.mutateAsync(csvContent);
      setCsvPreview(preview);
    } catch (error) {
      setActionError(extractErrorInfo(error));
    }
  };

  const handleConfirmCsv = async () => {
    if (!csvPreview?.valid || !csvPreview.confirmation_token) return;
    setActionError(null);
    try {
      const receipt = await confirmCsvMutation.mutateAsync({
        confirmationToken: csvPreview.confirmation_token,
        csvHash: csvPreview.csv_hash,
      });
      setCsvReceipt(receipt);
      setCsvPreview(null);
      setCsvContent('');
      setCsvFileName(null);
      setActionSuccess(
        `CSV import applied: ${receipt.added} added, ${receipt.updated} updated, ${receipt.disabled} disabled.`,
      );
    } catch (error) {
      setActionError(extractErrorInfo(error));
    }
  };

  const queryError = packsQuery.error
    ? extractErrorInfo(packsQuery.error)
    : null;
  const isMutatingRow =
    updateMutation.isPending ||
    deleteMutation.isPending ||
    createMutation.isPending;

  return (
    <div className="flex flex-col gap-4">
      {/* Source Switcher & Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Keyword Pack Source"
          className="inline-flex items-center gap-1 rounded-lg border border-border-subtle bg-surface-1 p-1"
        >
          <button
            type="button"
            aria-pressed={source === 'offertoday'}
            onClick={() => handleSourceChange('offertoday')}
            className={`min-h-8 cursor-pointer rounded-md px-3 py-1 text-sm font-medium transition-colors ${
              source === 'offertoday'
                ? 'bg-surface-3 text-ink-primary'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            OfferToday
          </button>
          <button
            type="button"
            aria-pressed={source === 'linkedin'}
            onClick={() => handleSourceChange('linkedin')}
            className={`min-h-8 cursor-pointer rounded-md px-3 py-1 text-sm font-medium transition-colors ${
              source === 'linkedin'
                ? 'bg-surface-3 text-ink-primary'
                : 'text-ink-secondary hover:text-ink-primary'
            }`}
          >
            LinkedIn
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge
            variant={
              classificationFilter !== 'all' &&
              displayedEnabledCount >= KEYWORD_ENABLED_LIMIT
                ? 'warning'
                : 'default'
            }
            title="Maximum 150 enabled keywords per classification"
          >
            {classificationFilter === 'all'
              ? `${displayedEnabledCount} enabled (max ${KEYWORD_ENABLED_LIMIT} / category)`
              : `${displayedEnabledCount} / ${KEYWORD_ENABLED_LIMIT} enabled`}
          </Badge>
          <Button
            size="sm"
            variant="primary"
            onClick={() => {
              setAddFormOpen((prev) => !prev);
              setActionError(null);
            }}
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add Keyword
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={isDownloadingCsv}
            onClick={() => void handleDownloadCsv()}
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Download CSV
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setCsvDrawerOpen((prev) => !prev)}
            aria-expanded={csvDrawerOpen}
          >
            <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden="true" />
            Bulk CSV
          </Button>
        </div>
      </div>

      {/* Search & Classification Filter Bar */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-60 flex-1">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-muted"
            aria-hidden="true"
          />
          <Input
            aria-label="Search keywords"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search keywords, categories, or notes…"
            className="pl-9"
          />
        </div>
        <div className="w-64">
          <NativeSelect
            aria-label="Filter keywords by classification"
            value={classificationFilter}
            onChange={(e) => setClassificationFilter(e.target.value)}
          >
            <option value="all">All Categories</option>
            {classificationOptions.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </NativeSelect>
        </div>
      </div>

      {/* Alerts / Feedback */}
      {(queryError || actionError) && (
        <div
          role="alert"
          className="flex flex-col gap-2 rounded-lg border border-status-danger/40 bg-status-danger/10 p-3 text-sm text-status-danger"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{(queryError ?? actionError)?.message}</span>
            </div>
            {queryError && (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void packsQuery.refetch()}
              >
                Retry
              </Button>
            )}
          </div>
          {(queryError ?? actionError)?.requestId && (
            <TechnicalDetails label="Technical Details">
              <span className="font-mono text-[11px]">
                Request ID: {(queryError ?? actionError)?.requestId}
              </span>
            </TechnicalDetails>
          )}
        </div>
      )}

      {actionSuccess && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-status-success/35 bg-status-success/10 px-3 py-2 text-xs text-status-success"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{actionSuccess}</span>
        </div>
      )}

      {/* Inline Add Keyword Form */}
      {addFormOpen && (
        <form
          onSubmit={(e) => void handleCreateEntry(e)}
          aria-label="Add Keyword Form"
          className="grid gap-3 rounded-lg border border-brand/35 bg-surface-1 p-4"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-ink-primary">
              Add {source === 'linkedin' ? 'LinkedIn' : 'OfferToday'} Keyword
            </h3>
            <Button
              size="sm"
              variant="ghost"
              aria-label="Close add keyword form"
              onClick={() => setAddFormOpen(false)}
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <label className="grid gap-1 text-xs font-medium text-ink-secondary">
              <span>Category</span>
              <NativeSelect
                aria-label="New keyword category"
                value={newClassificationId}
                onChange={(e) => setNewClassificationId(e.target.value)}
              >
                {classificationOptions.length === 0 && (
                  <option value="">No categories loaded</option>
                )}
                {classificationOptions.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </NativeSelect>
            </label>
            <label className="grid gap-1 text-xs font-medium text-ink-secondary">
              <span>Keyword</span>
              <Input
                aria-label="New keyword text"
                value={newKeyword}
                onChange={(e) => setNewKeyword(e.target.value)}
                placeholder="e.g. cloud architect"
              />
            </label>
            <label className="grid gap-1 text-xs font-medium text-ink-secondary">
              <span>Notes (optional)</span>
              <Input
                aria-label="New keyword notes"
                value={newNotes}
                onChange={(e) => setNewNotes(e.target.value)}
                placeholder="Why this keyword is tracked"
              />
            </label>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-ink-secondary">
              <Switch
                aria-label="Enable new keyword immediately"
                checked={newEnabled}
                onCheckedChange={setNewEnabled}
              />
              <span>Enabled immediately</span>
            </label>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => setAddFormOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                size="sm"
                variant="primary"
                disabled={createMutation.isPending}
              >
                {createMutation.isPending ? 'Adding…' : 'Save Keyword'}
              </Button>
            </div>
          </div>
        </form>
      )}

      {/* Collapsible Bulk CSV Drawer */}
      <Collapsible
        open={csvDrawerOpen}
        onOpenChange={setCsvDrawerOpen}
        className="rounded-lg border border-border-subtle bg-surface-1"
      >
        <CollapsibleTrigger
          type="button"
          className="flex w-full cursor-pointer items-center justify-between px-4 py-2.5 text-left text-xs font-semibold text-ink-secondary hover:text-ink-primary"
        >
          <span className="flex items-center gap-2">
            <ChevronRight
              className={`h-3.5 w-3.5 transition-transform ${csvDrawerOpen ? 'rotate-90' : ''}`}
              aria-hidden="true"
            />
            <span>Bulk CSV Import &amp; Export</span>
          </span>
          <span className="font-normal text-ink-muted">
            Preview diffs before committing changes
          </span>
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-3 border-t border-border-subtle p-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-md border border-border-strong bg-surface-2 px-3 py-1.5 text-xs font-medium text-ink-primary transition-colors hover:bg-surface-3">
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Upload CSV File</span>
              <input
                type="file"
                accept=".csv,text/csv"
                aria-label="Upload keyword pack CSV"
                onChange={(e) => void handleCsvFileSelected(e)}
                className="sr-only"
              />
            </label>
            {csvFileName && (
              <span className="text-xs text-ink-secondary">
                Loaded: <strong className="text-ink-primary">{csvFileName}</strong>
              </span>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={isDownloadingCsv}
              onClick={() => void handleDownloadCsv()}
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              Download Current CSV
            </Button>
          </div>

          <label className="grid gap-1 text-xs font-medium text-ink-secondary">
            <span>CSV Content</span>
            <textarea
              aria-label="CSV Content"
              rows={4}
              value={csvContent}
              onChange={(e) => {
                setCsvContent(e.target.value);
                setCsvPreview(null);
              }}
              placeholder="classification_id,classification_label,keyword,enabled,notes,last_new_job_ids,last_duplicate_rate,last_run_at"
              className="w-full rounded-md border border-border-strong bg-surface-0 px-3 py-2 font-mono text-xs text-ink-primary placeholder:text-ink-muted focus-visible:border-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              disabled={!csvContent.trim() || previewCsvMutation.isPending}
              onClick={() => void handlePreviewCsv()}
            >
              {previewCsvMutation.isPending ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Previewing…
                </>
              ) : (
                'Preview CSV'
              )}
            </Button>
            {csvPreview && (
              <Button
                size="sm"
                variant="primary"
                disabled={
                  !csvPreview.valid ||
                  !csvPreview.confirmation_token ||
                  confirmCsvMutation.isPending
                }
                onClick={() => void handleConfirmCsv()}
              >
                {confirmCsvMutation.isPending
                  ? 'Confirming…'
                  : 'Confirm CSV Import'}
              </Button>
            )}
          </div>

          {csvPreview && (
            <div className="space-y-2 rounded-md border border-border-subtle bg-surface-0/70 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink-primary">
                  CSV Preview Result
                </span>
                <Badge variant={csvPreview.valid ? 'success' : 'danger'}>
                  {csvPreview.valid ? 'Valid' : 'Validation Errors'}
                </Badge>
              </div>
              <p className="text-ink-secondary">
                Changes detected: {csvPreview.diff.length} · Warnings:{' '}
                {csvPreview.warnings.length} · Errors: {csvPreview.errors.length}
              </p>
              {csvPreview.errors.length > 0 && (
                <ul className="list-disc space-y-1 pl-4 text-status-danger">
                  {csvPreview.errors.map((err, idx) => (
                    <li key={idx}>
                      {typeof err.message === 'string'
                        ? err.message
                        : JSON.stringify(err)}
                    </li>
                  ))}
                </ul>
              )}
              {csvPreview.warnings.length > 0 && (
                <ul className="list-disc space-y-1 pl-4 text-status-warning">
                  {csvPreview.warnings.map((warn, idx) => (
                    <li key={idx}>
                      {typeof warn.message === 'string'
                        ? warn.message
                        : JSON.stringify(warn)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {csvReceipt && (
            <div className="rounded-md border border-status-success/35 bg-status-success/10 p-3 text-xs text-status-success">
              Import confirmed — Added {csvReceipt.added}, Updated{' '}
              {csvReceipt.updated}, Disabled {csvReceipt.disabled}.
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>

      {/* Keyword Entries Table */}
      {packsQuery.isLoading && entries.length === 0 ? (
        <div className="flex items-center gap-2 rounded-lg border border-border-subtle bg-surface-1 p-6 text-sm text-ink-secondary">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          <span>Loading keyword packs…</span>
        </div>
      ) : filteredEntries.length === 0 ? (
        <div className="rounded-lg border border-border-subtle bg-surface-1 p-6 text-sm text-ink-secondary">
          No keywords match the current filter.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border-subtle bg-surface-1">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-border-subtle text-xs font-medium text-ink-muted">
                <th className="px-4 py-2.5">Enabled</th>
                <th className="px-4 py-2.5">Keyword</th>
                <th className="px-4 py-2.5">Category</th>
                <th className="px-4 py-2.5">Notes</th>
                <th className="px-4 py-2.5">Last Yield</th>
                <th className="px-4 py-2.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-subtle">
              {filteredEntries.map((entry) => {
                const isEditing = editingEntryId === entry.id;
                return (
                  <tr
                    key={entry.id}
                    className="transition-colors hover:bg-surface-2/40"
                  >
                    <td className="px-4 py-3 align-middle">
                      <Switch
                        aria-label={`Toggle ${entry.keyword}`}
                        checked={entry.enabled}
                        disabled={isMutatingRow}
                        onCheckedChange={(checked) =>
                          void handleToggleEnabled(entry, checked)
                        }
                      />
                    </td>
                    <td className="px-4 py-3 align-middle">
                      {isEditing ? (
                        <Input
                          aria-label={`Edit keyword ${entry.keyword}`}
                          value={editKeyword}
                          onChange={(e) => setEditKeyword(e.target.value)}
                          className="h-8 text-xs"
                        />
                      ) : (
                        <span
                          className={
                            entry.enabled
                              ? 'font-medium text-ink-primary'
                              : 'text-ink-muted line-through'
                          }
                        >
                          {entry.keyword}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <Badge variant="secondary">
                        {entry.classification_label}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 align-middle text-xs text-ink-secondary">
                      {isEditing ? (
                        <Input
                          aria-label={`Edit notes for ${entry.keyword}`}
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          className="h-8 text-xs"
                        />
                      ) : (
                        <span>{entry.notes || '—'}</span>
                      )}
                    </td>
                    <td className="px-4 py-3 align-middle text-xs text-ink-muted">
                      {entry.last_run_at ? (
                        <div>
                          <span className="text-ink-primary">
                            {entry.last_new_job_ids ?? 0} new
                          </span>{' '}
                          · dup {formatDuplicateRate(entry.last_duplicate_rate)}
                          <div className="text-[11px]">
                            {formatDateTime(entry.last_run_at)}
                          </div>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <div className="flex justify-end gap-1.5">
                        {isEditing ? (
                          <>
                            <Button
                              size="sm"
                              variant="primary"
                              aria-label={`Save ${entry.keyword}`}
                              disabled={updateMutation.isPending}
                              onClick={() => void handleSaveEdit(entry.id)}
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              Save
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setEditingEntryId(null)}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Edit ${entry.keyword}`}
                              disabled={isMutatingRow}
                              onClick={() => handleStartEdit(entry)}
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              Edit
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={`Delete ${entry.keyword}`}
                              disabled={isMutatingRow}
                              onClick={() => void handleDeleteEntry(entry)}
                            >
                              <Trash2
                                className="h-3.5 w-3.5 text-status-danger"
                                aria-hidden="true"
                              />
                              Delete
                            </Button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {packsQuery.data?.catalog_fingerprint && (
        <TechnicalDetails label="Technical Details">
          <div className="space-y-1 font-mono text-[11px] break-all">
            <div>Catalog Fingerprint: {packsQuery.data.catalog_fingerprint}</div>
            <div>
              Catalog Updated:{' '}
              {formatDateTime(packsQuery.data.catalog_updated_at)}
            </div>
          </div>
        </TechnicalDetails>
      )}
    </div>
  );
}
