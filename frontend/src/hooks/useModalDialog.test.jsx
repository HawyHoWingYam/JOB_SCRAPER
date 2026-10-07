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
