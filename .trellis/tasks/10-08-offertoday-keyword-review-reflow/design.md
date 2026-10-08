# Design

The existing backend remains CSV authority. Preview diff rows include `row`,
`classification_id`, `keyword`, `normalized_keyword`, `enabled`, `notes` and
`action` (`add`, `update`, `disable`, `unchanged`). They describe proposed values;
the UI must not invent old values from a potentially stale catalog. Catalog
labels only improve identity display. Server workload numbers are rendered
directly; no client dispatch-target calculation is introduced.

Use wrapping one-dimensional cards for proposed changes, with unchanged rows
inside a native details disclosure. Render full notes as text, and never expose
confirmation tokens. The existing button sends only the reviewed token/hash.
Known `KEYWORD_CSV_REVIEW_STALE` removes token usability and keeps proposals
readable with fresh-upload guidance. No-change confirmation is disabled.

Give the page zero grid-track minima, bounded toolbar flex children and native
rem-based input text. Keep the catalog table inside its own named, focusable
scroll region so arrow keys can inspect columns without growing the page.

Cross-layer trace: file text → preview API → parsed server review persistence
without authored catalog mutation → rendered proposed rows/counts → explicit
confirm token/hash → atomic merge/log → catalog GET/reload. Omitted entries and
runtime evidence survive. Invalid rows have no usable token; stale and replayed
tokens are rejected by existing server contracts.
