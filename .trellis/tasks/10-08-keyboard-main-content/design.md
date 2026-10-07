# Keyboard content-entry design

Keep one App-owned link before Sidebar and one stable App main ref/id/tabindex=-1.
Native anchor click prevents default fragment rewriting and focuses that existing
main with preventScroll, then resets main.scrollTop. No hash/history call, exit
guard invocation, global shortcut, route autofocus or page-specific guessed target.
The landmark survives lazy loading and route changes; repeated action addresses
the current main contents. Ordinary page focus policies remain at their owners.

CSS positions the link outside the viewport while unfocused and reveals it on
focus, with existing palette, bounded width, wrapping, clear outline and immediate
movement. No hidden/display-none/inert attribute removes it from sequential focus.
Main receives an inset focus-visible outline so the scroll viewport does not clip
it. Native dialogs remain in the top layer and make this background link inert.

Unit regressions use actual App/Sidebar and real Manual input while existing
Dashboard/Browser mocks isolate their unrelated data. Browser regressions verify
actual focus, route/history/draft/snapshot/request stability with the owned evidence
API, plus lazy module loading and color/text presentation where controlled. Reuse
original Detail/modal and real Manual recovery/unsent consumers rather than copying
the mutation workflow. JSDOM does not prove browser geometry/background behavior.

Only App.jsx/App.css product changes; no API/schema/provider/security changes.
Root owns all edits and final verification. Roll out frontend-ui only, verify
loaded source/hash/health and preserve eleven other runtime owners.
