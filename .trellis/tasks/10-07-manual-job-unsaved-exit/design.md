# Manual Job exit protection

The form owns a stable initial input snapshot and compares current editable facts,
including incomplete Company input. A Manual-specific hook exposes confirmExit
to the detail owner and registers it with an optional App context. Pending saves
are recoverable commands, not unsent dirty drafts; failed pre-dispatch storage
retention leaves a dirty draft. Valid acknowledgement marks clean synchronously
before onSuccess. Request identity, command storage and replay remain unchanged.

App keeps accepted route hash and live guards in refs. Sidebar and programmatic
navigation check guards before changing view/hash. hashchange (including Back)
checks before forwarding to JobBrowser; declining uses history.replaceState to
restore the accepted URL, avoiding another hash event or a duplicate prompt.
Accepting navigation unregisters on form unmount. Existing same-view selection
retains route filters. A cancelled Back consumes/restores the visited history
entry; this small guard does not introduce a full indexed history router.

The form's native beforeunload listener exists only for unsent changes. Native
window.confirm supplies browser focus/input blocking for ordinary exits, avoiding
new modal stacking, CSS or dependencies. Escape still stops propagation before
checking the form guard, so declining cannot also clear underlying Browser input.
Existing focus return after accepted form/dialog closure remains owner-controlled.

Reference: W3C APG dialog guidance
https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/ informs preserving Escape,
focus containment and logical return; this change is not a conformance audit.

Compatibility: no wire/storage/database contract changes. Rollout only restarts
frontend-ui with --no-deps. Rollback is the implementation commit; no persisted
data migration. Test-only observation harness uses owned *_test databases,
UUID-prefixed Redis streams and an offline copy of the running worker model cache.
