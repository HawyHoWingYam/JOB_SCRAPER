import { useState } from 'react';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import ConfirmActionDialog from './ConfirmActionDialog';

describe('confirmation dialog pending ownership', () => {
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
