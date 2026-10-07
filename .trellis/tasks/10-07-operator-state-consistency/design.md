# Design

## Company description ownership

Add one small backend utility with the ECMAScript trim character set, a Python
usable-description predicate, and a NULL-safe SQL predicate built with a
two-argument trim and coalesce. Import it from Company list, run selection,
legacy batch filtering, and generation skip/normalization. This follows the
existing frontend trim contract and avoids locale-dependent POSIX expressions.
No persistent data rewrite is necessary.

## Crawl page recovery

Validate the requested page against the latest response's total/page_size before
accepting its rows. Correct page state and hash using replaceState, preserving
route context; let the existing page-owned effect fetch the final page. Keep
existing controller/version guards and detail lifecycle. Track selected task,
view, filters and page in a current-context ref, updated synchronously by both
navigation handlers and by render. Scope changes invalidate the list flight
immediately; task/view-only changes retain it. Correction reads the latest
context so opening details does not restart the list or restore old intent.

## Validation boundaries

Company API TestClient uses real PostgreSQL sessions; only profile readiness and
the external LLM provider are replaced. Background execution runs the real
Company enrichment service. Existing Company persistence tests move to a
guarded PostgreSQL fixture. Browser Company canary uses real production routes
in an isolated API and a deterministic LLM; Crawl route fixture isolates the
shrink/race condition. Neither touches application data or external AI.
