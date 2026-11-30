import { useState } from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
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
  const savedCompany = {
    id: 'company-1', company_id: 'source:company-1', name: 'Saved Company',
    ai_description: 'Previously saved generated description',
    created_at: '2001-01-01T01:00:00Z', updated_at: '2030-01-01T01:00:00Z',
  };
  const modalProps = {
    statusLabel: 'AI Ready', statusClassName: 'ready',
    descriptionText: savedCompany.ai_description, onClose: () => {},
  };

  it.each([
    ['2026-10-09T08:00:00Z', /04:00 pm.*HKT/],
    ['2026-10-09T09:30:00+01:00', /04:30 pm.*HKT/],
    ['2026-10-09T08:00:00', /08:00.*timezone not supplied/],
    ['2026-10-09', /9 Oct 2026/],
  ])('shows supplied saved-description time %s independently of Company metadata', (timestamp, expected) => {
    render(<CompanyDetailModal {...modalProps} company={{ ...savedCompany, ai_description_updated_at: timestamp }} />);
    const evidence = within(screen.getByRole('dialog')).getByText(/Saved description updated:/);
    expect(evidence).toHaveTextContent(expected);
    expect(evidence.querySelector('time')).toHaveAttribute('datetime', timestamp);
    expect(evidence).not.toHaveTextContent('2001');
    expect(evidence).not.toHaveTextContent('2030');
  });

  it.each([undefined, null, 'not-a-time', '2026-02-30T08:00:00Z', 123])('keeps missing/invalid saved-description time %s unavailable', timestamp => {
    render(<CompanyDetailModal {...modalProps} company={{ ...savedCompany, ai_description_updated_at: timestamp }} />);
    expect(screen.getByRole('dialog')).toHaveTextContent('Saved description update time unavailable.');
    expect(screen.getByRole('dialog').querySelector('time')).toBeNull();
  });

  it.each([null, '', '\ufeff \t\r\n'])('does not label absent content %s with a generated-description time', description => {
    render(<CompanyDetailModal {...modalProps} descriptionText="No AI description yet."
      company={{ ...savedCompany, ai_description: description, ai_description_updated_at: '2026-10-09T08:00:00Z' }} />);
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Saved description updated:');
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Saved description update time unavailable.');
    expect(screen.getByRole('dialog').querySelector('time')).toBeNull();
  });

  it('retains saved content/time through failed generation and pending/failed list reads, then accepts matching new evidence', () => {
    const company = { ...savedCompany, ai_description_updated_at: '2026-10-09T08:00:00Z' };
    const { rerender } = render(<CompanyDetailModal {...modalProps} company={company} />);
    const dialog = screen.getByRole('dialog');
    const close = screen.getByRole('button', { name: 'Close company details' });
    close.focus();
    rerender(<CompanyDetailModal {...modalProps} company={company} statusLabel="Failed"
      failureMessage="Controlled failed regeneration" isRefreshingList />);
    expect(screen.getByRole('dialog')).toBe(dialog);
    expect(dialog.querySelector('time')).toHaveAttribute('datetime', company.ai_description_updated_at);
    rerender(<CompanyDetailModal {...modalProps} company={company} statusLabel="Failed"
      failureMessage="Controlled failed regeneration" listReadError={{ message: 'List read failed' }} onRetryList={() => {}} />);
    expect(dialog).toHaveTextContent(savedCompany.ai_description);
    expect(dialog.querySelector('time')).toHaveAttribute('datetime', company.ai_description_updated_at);
    expect(close).toHaveFocus();
    const updated = { ...company, ai_description: 'New saved generated description', ai_description_updated_at: '2026-10-10T08:00:00Z' };
    rerender(<CompanyDetailModal {...modalProps} company={updated} descriptionText={updated.ai_description} />);
    expect(dialog).toHaveTextContent(updated.ai_description);
    expect(dialog.querySelector('time')).toHaveAttribute('datetime', updated.ai_description_updated_at);
    expect(close).toHaveFocus();
  });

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

  it('keeps saved Company open for IME boundary Escape then closes on ordinary Escape', async () => {
    const user = userEvent.setup(); render(<CompanyDialogHarness />);
    const opener = screen.getByRole('button', { name: 'Open Company' }); await user.click(opener);
    const close = screen.getByRole('button', { name: 'Close company details' });
    fireEvent.keyDown(close, { key: 'Escape', keyCode: 229 });
    expect(screen.getByRole('dialog')).toHaveTextContent('Previously saved description');
    expect(close).toHaveFocus();
    fireEvent.keyUp(close, { key: 'Escape', keyCode: 229 });
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(); expect(opener).toHaveFocus();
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
