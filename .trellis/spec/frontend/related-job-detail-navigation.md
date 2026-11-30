# Related Job Detail Navigation

## Scope

Apply when changing Job Detail navigation, Manual editing in a detail dialog,
keyboard focus, or the Job Browser owner that opens the dialog. Keep the product
read contract in `../backend/job-intelligence-product-surfaces.md` and the shared
request deadlines in `page-loading.md`. Submitted Manual commands retain the
independent `manual-job-save-recovery.md` contract.
Modal lifecycle/background ownership follows `modal-interaction.md`; keep the
inner content scroll ref distinct from the native outer dialog.

## Session and read ownership

- `JobDetailModal` keys its private dialog by the externally selected root Job.
  A different root resets the session. The dialog owns a path of Job IDs/titles;
  View details appends one target and Back pops one hop, even during loading/error.
- Each hop rereads `GET /api/jobs/{id}` and `GET /api/jobs/{id}/similar`. Do not
  reuse a previous detail as current authority or trigger AI enrichment on reads.
- Before changing the path, abort both old controllers, clear previous detail,
  recommendations/errors/editor, enter loading, scroll to the top and focus Close.
  Effect cleanup and post-await active/abort checks protect replacement/unmount.
- Detail uses the shared 15-second deadline; recommendations use 10 seconds.
  A 404 shows Job not found; preserve other API error messages. Explicit Retry
  repeats both current reads. Back and Close remain reachable after failure.
  Recommendation-only failures have their own Retry related jobs action, also
  repeating both reads and disabled while editing. Do not offer a futile retry
  when runtime capabilities explicitly mark recommendations unavailable.
- Preserve the shared API client's `{ message, requestId }` error shape for
  detail and recommendations reads. When a request ID exists, render the
  shared copyable diagnostic affordance beside the original error message;
  successful replacement reads and navigation clear the prior ID.
- Detail and recommendations reads use `apiFetchJsonResponse` and their domain
  decoders after existing active/abort checks. The detail ID must equal the
  current requested ID; a recommendation envelope must have that source_job_id,
  an actual array and unique usable target IDs. Incompatible200 bodies follow
  the same explicit GET recovery with their original diagnostic. Never accept
  another Job as the current Manual edit target or turn a missing list into
  empty. Keep Manual mutation acknowledgement independent of these GET decoders.
- Keep one dialog and one Related Jobs section. Preserve saved AI order/reasons
  without a similarity score badge; similarity displays only genuine finite
  numeric scores with explicit ranking-signal wording, never as match
  probabilities or arbitrary quality thresholds.
  Show the ranking-source label only for a settled usable recommendation list.
- Unknown string ranking sources remain compatible but use `Related jobs from
  an unspecified ranking source` without a score badge. Only actual similarity
  supplies similarity wording/scores; extra metadata and nullable fields survive.
- Local hops preserve Browser selected root, applied scope/mode/page, route,
  unapplied drafts and export intent. A successful Manual edit keeps its existing
  owner refresh behavior; it is a mutation, not an internal navigation hop.
- Current and Related posting dates use the same PostedDate component and
  [supplied-evidence contract](./posted-date-presentation.md) as Browser cards.
  Date-only/naive values must not gain an inferred instant/HKT label; explicit
  instants expose absolute HKT and calendar-relative days, with neutral invalid
  and truthful future handling. Preserve the validated supplied machine value.

## Keyboard and editing

- Related actions are named `View details for {title} at {company}` and work
  with native button keyboard behavior. Back identifies the prior Job title.
- Forward/Back moves focus to the stable Close control. Once returned reads
  settle, focus the former target's action if it still exists, otherwise Close.
  Restore only while focus is still on Close; delayed recommendations must not
  steal focus from a form or another control the user has already entered.
- Edit focuses the first enabled form control. Cancel/success focuses the stable
  edit trigger before unmounting the form. Back and Related actions are disabled
  while editing so unfinished input is retained. PATCH addresses the actual
  current Job, then refreshes its recommendations and informs the Browser owner.
- Tab wraps enabled controls inside the dialog, including inherited fieldset
  disabled state. Escape closes the whole detail session. Closing restores the
  original connected opener. If the Browser replaced it, the owner supplies the
  current root View button, enabled search input, or stable heading during loading.
  The dialog does not query unrelated outer-page markup for a guessed fallback.
- Back labels wrap and leave room for Close; verify actual narrow layout.

## Verification

- Extend `JobDetailModal.test.jsx` and `JobBrowser.test.jsx` through the actual
  shared client with a controlled fetch boundary. Cover multihop rereads, scope/
  draft/export retention, keyboard open/close/edit, removed/replaced/loading
  opener, target errors/retry, bounded reads, late success/rejection, root reset,
  unmount, and delayed recommendations while the operator edits.
- Reuse `source_ai_smoke_api.py` and `aiOriginWorkflow.spec.js`: guarded empty
  owned PostgreSQL, UUID Redis streams, real enrichment/embedding workers and
  existing offline model copy. Only external extraction is controlled.
- At desktop/narrow widths, open real saved AI and similarity targets, remove a
  target after a recommendation read and recover its real public 404, navigate
  multiple hops to a Manual target and verify its actual PATCH/current detail.
  Compare extraction inputs, snapshot marker and event counts across read-only
  navigation. Preserve shared DB/model caches and drain owned resources.
