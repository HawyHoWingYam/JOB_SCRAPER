import { useLayoutEffect, useRef } from 'react';
import { isComposingKeyEvent } from '../utils/keyboardComposition';

const stacks = new WeakMap();
const TAB_STOPS = 'a[href], area[href], button, input, select, textarea, summary, iframe, [tabindex], [contenteditable="true"]';

function isVisible(element) {
  if (element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
  for (let node = element; node; node = node.parentElement) {
    const style = element.ownerDocument.defaultView.getComputedStyle(node);
    if (style.display === 'none' || ['hidden', 'collapse'].includes(style.visibility)) return false;
    if (node.tagName === 'DETAILS' && !node.open) {
      const summary = node.querySelector(':scope > summary');
      if (!summary?.contains(element)) return false;
    }
  }
  return true;
}

function tabStops(dialog) {
  return Array.from(dialog.querySelectorAll(TAB_STOPS)).filter(element => (
    element.tabIndex >= 0 && !element.matches(':disabled') && isVisible(element)
  ));
}

function focusInside(dialog, preferred) {
  const target = preferred && dialog.contains(preferred) && !preferred.matches(':disabled') && isVisible(preferred)
    ? preferred : tabStops(dialog)[0] || dialog;
  target.focus({ preventScroll: true });
}

// Native modal owns background inertness; this module owns the tab sequence,
// including an empty pending dialog and a focused static section target.
export default function useModalDialog(dialogRef, { initialFocusRef, onRequestClose, onRestoreFocus, active = true }) {
  const callbacks = useRef({ initialFocusRef, onRequestClose, onRestoreFocus });
  useLayoutEffect(() => {
    callbacks.current = { initialFocusRef, onRequestClose, onRestoreFocus };
  }, [initialFocusRef, onRequestClose, onRestoreFocus]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!active || !dialog) return undefined;
    const document = dialog.ownerDocument;
    const previous = document.activeElement;
    const stack = stacks.get(document) || [];
    stacks.set(document, stack);
    dialog.showModal();
    stack.push(dialog);
    focusInside(dialog, callbacks.current.initialFocusRef?.current);
    const isCurrent = () => stack.at(-1) === dialog;
    let compositionEscapePending = false;
    const onCancel = event => {
      event.preventDefault();
      const compositionCancel = compositionEscapePending;
      compositionEscapePending = false;
      if (isCurrent() && !compositionCancel) callbacks.current.onRequestClose?.();
    };
    const onKeyDown = event => {
      compositionEscapePending = false;
      if (!isCurrent() || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (isComposingKeyEvent(event)) {
        // Native Escape can still request dialog cancellation while composing.
        // Leave IME key processing intact and consume only its following cancel.
        compositionEscapePending = event.key === 'Escape';
        return;
      }
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        callbacks.current.onRequestClose?.();
      } else if (event.key === 'Tab') {
        event.preventDefault();
        const controls = tabStops(dialog);
        const current = document.activeElement;
        const index = controls.indexOf(current);
        let target;
        if (index >= 0) {
          target = controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length];
        } else {
          // Section jumps focus tabindex=-1 content between ordinary controls.
          const following = controls.filter(element => current?.compareDocumentPosition(element) & 4);
          const preceding = controls.filter(element => current?.compareDocumentPosition(element) & 2);
          target = event.shiftKey ? preceding.at(-1) || controls.at(-1) : following[0] || controls[0];
        }
        const next = target || dialog;
        next.focus();
        // A single-control dialog can scroll while that control stays focused.
        // Focusing the same element does not make browsers reveal it again.
        if (next === current) next.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
      }
    };
    const onKeyUp = () => { compositionEscapePending = false; };
    dialog.addEventListener('cancel', onCancel);
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('keyup', onKeyUp, true);
    return () => {
      const wasCurrent = isCurrent();
      dialog.removeEventListener('cancel', onCancel);
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('keyup', onKeyUp, true);
      stack.splice(stack.indexOf(dialog), 1);
      if (dialog.open) dialog.close();
      if (!wasCurrent) return;
      if (previous?.isConnected && previous !== document.body && !previous.matches(':disabled') && isVisible(previous)) {
        previous.focus({ preventScroll: true });
      } else callbacks.current.onRestoreFocus?.();
    };
  }, [active, dialogRef]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog?.open || stacks.get(dialog.ownerDocument)?.at(-1) !== dialog) return;
    const current = dialog.ownerDocument.activeElement;
    if (!dialog.contains(current) || current?.matches(':disabled')) {
      focusInside(dialog, callbacks.current.initialFocusRef?.current);
    }
  });
}
