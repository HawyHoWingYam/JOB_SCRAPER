import { useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import ConfirmActionDialog from './ConfirmActionDialog';

describe('confirmation dialog pending ownership', () => {
  it('diagnostics: replaces copied IDs inside the modal without confirming or closing', async () => {
    const user = userEvent.setup(), copy = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    const cancel = vi.fn(), confirm = vi.fn();
    const props = { title: 'Cancel this run?', summary: 'Committed work remains.', confirmLabel: 'Request cancellation',
      pending: false, onCancel: cancel, onConfirm: confirm };
    const view = render(<ConfirmActionDialog {...props} error={{ message: 'First failure.', requestId: 'dialog-first' }} />);
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('alert', { name: 'Confirmation request' })).toHaveTextContent('First failure.');
    await user.click(within(dialog).getByRole('button', { name: 'Copy diagnostic ID' }));
    await within(dialog).findByText('Copied');
    view.rerender(<ConfirmActionDialog {...props} error={{ message: 'Second failure.', requestId: 'dialog-second' }} />);
    expect(within(dialog).queryByText('dialog-first')).not.toBeInTheDocument();
    expect(within(dialog).queryByText('Copied')).not.toBeInTheDocument();
    const button = within(dialog).getByRole('button', { name: 'Copy diagnostic ID' });
    button.focus(); await user.keyboard('{Enter}');
    expect(copy.mock.calls.map(([id]) => id)).toEqual(['dialog-first', 'dialog-second']);
    expect(cancel).not.toHaveBeenCalled(); expect(confirm).not.toHaveBeenCalled();
    view.rerender(<ConfirmActionDialog {...props} error={null} />);
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
  });

  it('diagnostics: a confirmation error without an ID keeps only the human message', () => {
    render(<ConfirmActionDialog title="Cancel this run?" summary="Committed work remains." confirmLabel="Request cancellation"
      pending={false} error={{ message: 'Plain confirmation failure.' }} onCancel={vi.fn()} onConfirm={vi.fn()} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Plain confirmation failure.');
    expect(screen.queryByText(/Diagnostic ID:/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Copy diagnostic ID' })).not.toBeInTheDocument();
  });
  it('keeps a reviewed confirmation on IME boundary Escape and permits later explicit cancellation', async () => {
    const cancel = vi.fn(), confirm = vi.fn(); const user = userEvent.setup();
    render(<ConfirmActionDialog title="Cancel this run?" summary="Saved work retained."
      confirmLabel="Request cancellation" pending={false} onCancel={cancel} onConfirm={confirm} />);
    const button = screen.getByRole('button', { name: 'Cancel', exact: true });
    fireEvent.keyDown(button, { key: 'Escape', keyCode: 229 });
    expect(cancel).not.toHaveBeenCalled(); expect(confirm).not.toHaveBeenCalled();
    expect(button).toHaveFocus();
    fireEvent.keyUp(button, { key: 'Escape', keyCode: 229 });
    await user.keyboard('{Escape}'); expect(cancel).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('contains Tab while no buttons are enabled, preserves pending Escape and recovers after failure', async () => {
    let reject;
    const command = new Promise((_, rejectCommand) => { reject = rejectCommand; });
    function Harness() {
      const [open, setOpen] = useState(false);
      const [pending, setPending] = useState(false);
      const [error, setError] = useState(null);
      return <>
        <button onClick={() => setOpen(true)}>Review cancellation</button>
        {open && <ConfirmActionDialog title="Cancel this run?" summary="Committed work remains visible."
          confirmLabel="Request cancellation" pending={pending} error={error} onCancel={() => setOpen(false)}
          onConfirm={async () => {
            setPending(true);
            try { await command; } catch (failure) { setError(failure); } finally { setPending(false); }
          }} />}
      </>;
    }
    const user = userEvent.setup();
    render(<Harness />);
    const opener = screen.getByRole('button', { name: 'Review cancellation' });
    await user.click(opener);
    expect(screen.getByRole('button', { name: 'Cancel', exact: true })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Request cancellation' }));
    const dialog = screen.getByRole('dialog');
    expect(screen.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);
    await user.keyboard('{Escape}');
    expect(dialog).toBeInTheDocument();
    await act(async () => { reject(new Error('Cancellation unavailable; saved work remains.')); });
    expect(screen.getByRole('alert')).toHaveTextContent('Cancellation unavailable');
    expect(screen.getByRole('button', { name: 'Cancel', exact: true })).toBeEnabled();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
