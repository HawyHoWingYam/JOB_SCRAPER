# Initial keyboard evidence

Loaded current frontend3000/#jobs at1366/760: no skip link, initial Tab Dashboard,
then Job Browser/Add Job/Companies/Scheduler/Crawl Tasks/OfferToday Keywords/AI
Enrichment/Settings; tenth Tab Filters in main. /tmp/keyboard-entry-baseline.mjs
uses native keys and public control names and asserts the measured sequence.

App.jsx owns a stable main but no focus target. Sidebar has nine native buttons;
existing palette/focus selectors can be reused. No existing skip link or main
focus-visible CSS was found in exact shell/style sources. Fragment routing and
Manual guards were read at their actual App owner, not inferred from a template.

Primary W3C guidance read2026-10-08:
- https://www.w3.org/WAI/WCAG22/Techniques/general/G1
  First focusable link, meaningful name, visible on focus, activation moves focus
  to main; next Tab enters main. Always-visible is preferred but focus-visible
  is an allowed implementation. Technique is informative, not a conformance claim.
- https://www.w3.org/WAI/WCAG22/Understanding/bypass-blocks.html
  Repeated navigation needs a bypass mechanism; landmarks and skip links are
  supported approaches. Existing main alone does not give this keyboard Tab path.

Narrow CSS read-only scout spawn failed at cumulative thread limit; root inspected
exact App/Sidebar/styles/tests. No independent review claim.
