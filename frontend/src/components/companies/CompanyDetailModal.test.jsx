import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import CompanyDetailModal from './CompanyDetailModal';

function CompanyDialogHarness() {
  const [open, setOpen] = useState(false);
  return <>
    <button onClick={() => setOpen(true)}>Open Company</button>
    {open && <CompanyDetailModal company={{ id: 'company-1', company_id: 'source:company-1', name: 'Saved Company', location: 'Hong Kong' }}
      statusLabel="Failed" statusClassName="failed" descriptionText="Previously saved description"
      failureMessage="Latest attempt failed" onClose={() => setOpen(false)} />}
  </>;
}

describe('Company dialog keyboard ownership', () => {
  it('moves focus inside and wraps both Tab directions without losing saved content', async () => {
    const user = userEvent.setup();
    render(<CompanyDialogHarness />);
    await user.click(screen.getByRole('button', { name: 'Open Company' }));
    const close = screen.getByRole('button', { name: 'Close company details' });
    expect(close).toHaveFocus();
    await user.tab();
    expect(close).toHaveFocus();
    await user.tab({ shift: true });
    expect(close).toHaveFocus();
    expect(screen.getByRole('dialog')).toHaveTextContent('Previously saved description');
    expect(screen.getByRole('alert')).toHaveTextContent('Latest attempt failed');
  });

  it('closes with Escape and returns to its actual opener', async () => {
    const user = userEvent.setup();
    render(<CompanyDialogHarness />);
    const opener = screen.getByRole('button', { name: 'Open Company' });
    await user.click(opener);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });
});
