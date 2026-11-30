# Allow inline keyword edits while keeping frozen Dispatch Plans

Status: accepted

Amends ADR 0004: operators may now toggle, add, edit, or disable individual keywords in `Source Classification Keyword Packs` directly inline in the UI alongside bulk CSV preview and import/export, with every inline or CSV mutation recorded in the mutation log. ADR 0004's core historical-correctness invariant remains unchanged: every `CrawlDispatchPlan` freezes the exact resolved keyword Query Targets at dispatch time, and later inline or CSV edits affect only future plans.
