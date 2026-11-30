import { StrictMode, useRef, useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import useModalDialog from './useModalDialog';

function Modal({ onClose, onRestoreFocus, children }) {
  const dialog = useRef(null);
  const first = useRef(null);
  useModalDialog(dialog, { initialFocusRef: first, onRequestClose: onClose, onRestoreFocus });
  return <dialog ref={dialog} aria-label="Test modal">
    <button ref={first}>First</button>{children}<button>Last</button><h2 tabIndex={-1}>Static section</h2>
  </dialog>;
}

describe('shared native modal interaction', () => {
  it('skips hidden and inherited-disabled controls, wraps and advances from a static section', async () => {
    const user = userEvent.setup();
    render(<Modal onClose={vi.fn()}>
      <div hidden><button>Hidden</button></div>
      <fieldset disabled><button tabIndex={0}>Inherited disabled</button><input aria-label="Disabled field" /></fieldset>
    </Modal>);
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
    await user.tab();
    const last = screen.getByRole('button', { name: 'Last' });
    expect(last).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
    const section = screen.getByRole('heading', { name: 'Static section' });
    section.focus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'First' })).toHaveFocus();
    section.focus();
    await user.tab({ shift: true });
    expect(last).toHaveFocus();
  });

  it('keeps current focus through rerender and uses the latest callback under StrictMode', async () => {
    const firstClose = vi.fn();
    const secondClose = vi.fn();
    const user = userEvent.setup();
    const view = render(<StrictMode><Modal onClose={firstClose} /></StrictMode>);
    screen.getByRole('button', { name: 'Last' }).focus();
    view.rerender(<StrictMode><Modal onClose={secondClose} /></StrictMode>);
    expect(screen.getByRole('button', { name: 'Last' })).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(firstClose).not.toHaveBeenCalled();
    expect(secondClose).toHaveBeenCalledTimes(1);
  });

  it('respects composing/child-handled Escape and handles a native cancel through the owner', () => {
    const close = vi.fn();
    render(<Modal onClose={close}><input aria-label="Editor" onKeyDown={event => { if (event.key === 'Escape') event.preventDefault(); }} /></Modal>);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', isComposing: true });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Editor' }), { key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(screen.getByRole('dialog'), cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['composition', { isComposing: true, keyCode: 27 }],
    ['boundary', { isComposing: false, keyCode: 229 }],
  ])('IME %s Escape leaves key processing native and consumes only its following cancel', (_label, keyboard) => {
    const close = vi.fn();
    render(<Modal onClose={close}><input aria-label="Editor" /></Modal>);
    const input = screen.getByRole('textbox', { name: 'Editor' }); input.focus();
    expect(fireEvent.keyDown(input, { key: 'Escape', ...keyboard })).toBe(true);
    expect(close).not.toHaveBeenCalled();
    const cancel = new Event('cancel', { cancelable: true });
    fireEvent(screen.getByRole('dialog'), cancel);
    expect(cancel.defaultPrevented).toBe(true);
    expect(close).not.toHaveBeenCalled(); expect(input).toHaveFocus();
    // A separate explicit/native close request is still owned by the modal.
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it.each(['Escape', 'Tab'])('IME boundary %s leaves callbacks and focus untouched', key => {
    const close = vi.fn(); render(<Modal onClose={close}><input aria-label="Editor" /></Modal>);
    const input = screen.getByRole('textbox', { name: 'Editor' }); input.focus();
    expect(fireEvent.keyDown(input, { key, keyCode: 229, isComposing: false })).toBe(true);
    expect(close).not.toHaveBeenCalled(); expect(input).toHaveFocus();
  });

  it.each(['keyup', 'next keydown'])('releases IME Escape association at %s before an unrelated native cancel', release => {
    const close = vi.fn(); render(<Modal onClose={close}><input aria-label="Editor" /></Modal>);
    const input = screen.getByRole('textbox', { name: 'Editor' });
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    if (release === 'keyup') {
      // Capture cleanup must run even when a child stops keyup propagation and
      // an IME changes the key identity to Process.
      input.addEventListener('keyup', event => event.stopPropagation());
      fireEvent.keyUp(input, { key: 'Process', keyCode: 229 });
    } else fireEvent.keyDown(input, { key: 'a' });
    fireEvent(screen.getByRole('dialog'), new Event('cancel', { cancelable: true }));
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('releases a boundary Escape with no native cancel before ordinary Escape', () => {
    const close = vi.fn(); render(<Modal onClose={close} />);
    const dialog = screen.getByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape', keyCode: 229 });
    expect(close).not.toHaveBeenCalled();
    fireEvent.keyUp(dialog, { key: 'Escape', keyCode: 229 });
    fireEvent.keyDown(dialog, { key: 'Escape', keyCode: 27 });
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('keeps the nested active owner through IME Escape/cancel and ordinary Escape restores its opener', async () => {
    const closeParent = vi.fn();
    function Harness() {
      const [child, setChild] = useState(false);
      return <><Modal onClose={closeParent}><button onClick={() => setChild(true)}>Open child</button></Modal>
        {child && <Modal onClose={() => setChild(false)}><input aria-label="Child editor" /></Modal>}</>;
    }
    const user = userEvent.setup(); render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open child' }); await user.click(opener);
    const input = screen.getByRole('textbox', { name: 'Child editor' }); input.focus();
    fireEvent.keyDown(input, { key: 'Escape', isComposing: true });
    fireEvent(screen.getAllByRole('dialog').at(-1), new Event('cancel', { cancelable: true }));
    expect(screen.getAllByRole('dialog')).toHaveLength(2); expect(input).toHaveFocus();
    fireEvent.keyUp(input, { key: 'Escape' });
    await user.keyboard('{Escape}');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(closeParent).not.toHaveBeenCalled(); expect(opener).toHaveFocus();
  });

  it('only closes the active modal, then returns to the lower modal opener', async () => {
    const closeParent = vi.fn();
    function Harness() {
      const [child, setChild] = useState(false);
      return <><Modal onClose={closeParent}><button onClick={() => setChild(true)}>Open child</button></Modal>
        {child && <Modal onClose={() => setChild(false)} />}</>;
    }
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Open child' });
    await user.click(opener);
    expect(screen.getAllByRole('dialog')).toHaveLength(2);
    await user.keyboard('{Escape}');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(closeParent).not.toHaveBeenCalled();
    expect(opener).toHaveFocus();
  });

  it('restores an owner fallback when the opener has been removed and releases listeners', async () => {
    const fallback = document.createElement('button');
    document.body.append(fallback);
    const opener = document.createElement('button');
    document.body.append(opener);
    opener.focus();
    const restore = vi.fn(() => fallback.focus());
    const close = vi.fn();
    const view = render(<Modal onClose={close} onRestoreFocus={restore} />);
    opener.remove();
    act(() => view.unmount());
    expect(restore).toHaveBeenCalledTimes(1);
    expect(fallback).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(close).not.toHaveBeenCalled();
    fallback.remove();
  });
});
