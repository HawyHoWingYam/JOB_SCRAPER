# Initial evidence

Loaded current frontend3000, Company list/details read-only. Initial focus after
opening was outside (BUTTON opener); Tab from Close moved to BODY; Escape left
dialog visible. Six API requests all GET. /tmp/modal-company-baseline.mjs is the
agent-runnable loop. An initial wrong card CSS selector timed out; corrected loop
uses actual Open details for button names and reproduces all three gaps.

Native Chromium probe /tmp/native-modal-probe.mjs: showModal blocks an attempted
background focus, but Tab after the last control reaches browser/BODY; with all
buttons disabled it likewise leaves focus outside. dialog.focus works without
tabindex. Native browser background ownership plus explicit Tab containment is
therefore the selected design, not an assumption that native alone suffices.

Primary sources read2026-10-08:
- W3C APG modal pattern: https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/
  Modal contains keyboard focus, background cannot be interacted with, and closing
  returns to opener or a logical workflow target. aria-modal alone is insufficient.
- HTML Standard inert subtrees and modal showModal:
  https://html.spec.whatwg.org/multipage/interaction.html#inert-subtrees
  Native modal blocks background hit-testing/focus and accessibility exposure.
  Current-engine support listed in the primary standard; actual verification
  here is Chromium, not blanket browser/assistive-tech conformance.

Root shared reuse search found exactly3 dialog sites and no existing shared
modal/inert module. Independent read-only scout spawn failed at cumulative thread
limit; root reads/review are explicitly not independent verification.
