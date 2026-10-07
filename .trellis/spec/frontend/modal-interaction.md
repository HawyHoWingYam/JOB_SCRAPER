# Modal interaction ownership

## 1. Scope and trigger

Use this contract for Job Detail, Company Detail and Task Control confirmations.
Native `dialog.showModal()` owns background inertness and the browser top layer;
`hooks/useModalDialog.js` owns keyboard/lifecycle behavior. Retain the independent
Manual dirty-exit and submitted-command contracts in `manual-job-save-recovery.md`.
The owner decides whether a requested close may proceed.

## 2. Interface

```jsx
useModalDialog(dialogRef, {
  initialFocusRef,
  onRequestClose,
  onRestoreFocus,
  active: true,
});
```

`dialogRef` addresses the outer native dialog. `initialFocusRef` addresses an
enabled visible initial control. Owner callbacks stay current across renders
without reopening. `active` supports conditional content such as Company Detail.
The inner `.modal-content` remains the scroll container; Job navigation resets
`contentRef.scrollTop`, while section lookup uses the enclosing dialog.

## 3. Lifecycle and contracts

- Open in a layout effect, remember the opener, join the private document stack
  and focus the preferred control, first usable control, or native dialog.
- Keep the existing title/description relationships. Do not put `tabindex` on
  the native dialog. Native `.focus()` supports the empty pending state.
- Only the active stack member handles document keys. Respect child-prevented
  keys, composition and ordinary modifier handling. Escape/native cancel request
  closure through the owner; cancel's default dismissal is prevented.
- Tab/Shift+Tab explicitly cycle visible sequential controls, excluding inherited
  fieldset disabled state, hidden/inert/aria-hidden ancestors and closed details.
  Static section targets advance by DOM position. With no enabled controls, focus
  the dialog. If Tab chooses the already-focused sole control, scroll it into view:
  a repeated `.focus()` alone does not reveal it after manual scrolling.
- A rerender that removes/disables the focused control restores an internal
  target; ordinary settled reads do not steal a usable current focus.
- Cleanup removes handlers/stack membership and closes the native dialog. Only
  the active owner restores the connected enabled visible opener, or invokes
  the owning view's fallback. Owners use their own refs, never guessed selectors.
- Job and Company backdrop clicks retain their existing close policy. Task
  Control backdrop does not cancel; pending disables both actions and ignores
  Escape. Failed commands retain the dialog/error and require explicit retry.
- Preserve full-screen overlay styles, reset native margins/max-size/border/color,
  hide closed dialogs and retain the original inner content scroll/reflow.
- Bound detail overlay/content padding by available viewport width and wrap long
  text. Manual create/edit sizing follows manual-form-reflow.md; enlarged inherited
  spacing or long title text must not create horizontal dialog scrolling.
  Title padding reserves the36px Close width plus its token-based right inset;
  wrapping must not place title text underneath the button at100%/200% text.

## 4. Validation matrix

| State or action | Result |
| --- | --- |
| Open detail | Close receives focus; background cannot acquire focus |
| Tab at either boundary | Wrap within the active dialog |
| Static section jump | Subsequent Tab remains inside |
| Both confirmation buttons disabled | Dialog retains focus; no background escape |
| Pending Escape | No closure or duplicate command |
| Dirty Manual Escape/backdrop; discard refused | Exact editor and focused field remain |
| Submitted unconfirmed save; exit/remount | Same payload/key await explicit replay |
| Opener already removed | Owning view supplies its logical fallback |
| Route/unmount | Background focus and accessibility exposure return |
| Sole Close focused, long content scrolled down | Tab reveals Close within the viewport |

## 5. Cases

Good: native modal plus shared containment, owner-controlled close and explicit
saved-command recovery. Base: one read-only Company Close control wraps both ways.
Bad: setting only `aria-modal`, returning early when every button is disabled,
replacing the owner guard, or scrolling the new outer dialog instead of content.

## 6. Required verification

- Shared hook tests: hidden/inherited-disabled controls, static focus, current
  callbacks, StrictMode, composing/child-owned keys, nested ownership and cleanup.
- Company/confirmation tests: public open/close/return and actual pending promise
  rejection/recovery. JSDOM shims only `showModal`/`close`; it proves no inertness.
- `modalInteractionOwnership.spec.js`: Chromium focus exclusion and actual CDP
  accessibility tree, desktop/narrow plus 320px saved multilingual reflow, visible
  Close after scrolling, read-only snapshots, route release and controlled pending
  failure/explicit retry. Background navigation's ignored reason must include
  `activeModalDialog`; main navigation returns after cleanup. Internal Job section
  navigation remains exposed. Playwright DOM role selectors alone do not measure
  native-inert background accessibility exposure.
- Original Detail and Manual unsaved/response-loss consumers: actual owned
  PostgreSQL/API/worker/search/CSV, refused/accepted exits and command identity.
  Loaded frontend tests route all API traffic to owned canaries; recovery's dropped
  response fetch targets the explicit owned API, never the shared backend.

## 7. Wrong versus correct

Wrong: interpret zero enabled buttons as permission to let Tab leave a pending
confirmation. Correct: retain focus on the native dialog while the owner awaits
the existing command, then restore enabled internal controls on failure.

The [W3C modal pattern](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/)
defines focus/background/return expectations; the
[HTML inert-subtree contract](https://html.spec.whatwg.org/multipage/interaction.html#inert-subtrees)
defines native background ownership. Chromium evidence does not establish blanket
browser, assistive-technology or WCAG conformance.
