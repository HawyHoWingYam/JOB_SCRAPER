# Design

Keep the public JobDetailModal seam and one modal session. A private dialog is
keyed by the externally supplied root jobId, so a root change resets internal
navigation cleanly. The dialog owns a LIFO path of identifiers/titles, current
reads and original focus opener. Related/Back navigation changes only this local
path; JobBrowser retains selected root, scope/mode/page and unapplied drafts.

Forward/Back synchronously abort detail/recommendation controllers, remove old
job/recommendation/error/editor content, enter loading and focus Close. Existing
bounded shared-client reads use the path's current identifier with post-await
active/abort guards. Back remains available while target loads/fails. Explicit
retry repeats both current detail and recommendation reads. Public 404 displays not found; other
failures preserve their actionable message. No duplicate nested modal or cached
result authority. Escape closes the whole session; Back moves only one hop.

On Back, after current detail/recommendations settle, restore the target action
in the prior related list if it still exists, else keep Close as safe focus.
Do this only while focus remains on Close; finishing recommendations must not
steal focus after the user has already entered a form or another control.
Manual editing focuses the first form field; Cancel/success focuses the stable
edit trigger. Disable local navigation while editing to retain unsaved input.
If Browser refresh replaces the original opener, its owner provides a current
opener/search fallback, or a stable Browser heading during loading, rather than
making the dialog guess the outer layout.

Reuse current dark tokens and button styles; responsive wrapping Back/action
labels need actual desktop/narrow browser checks. Existing ranking/reasons,
Source/Manual semantics, safe description rendering and capability gating stay
unchanged. Root edits exact code; scouts locate/review only.

Tests extend the existing component and guarded real-PG/public HTTP/browser
harnesses. External extraction may be controlled only through existing seams;
public reads, real persistence and existing model lifecycle remain real. Runtime
rollout only affects source-mounted frontend; hash/health and actual navigation
prove loading. Drain owned test DB/canary/UUID Redis/cache copy; preserve all
other owners. Rollback is code-only with no persisted data transformation.
