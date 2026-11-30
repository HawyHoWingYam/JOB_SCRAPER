import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import SourceScopeTree from './SourceScopeTree';

const scope = { mode: 'selected', classification_ids: ['jobsdb:1'] };
const catalog = [
  { id: 'jobsdb:1', label: 'Information Technology 中文', active: true },
  { id: 'jobsdb:2', label: 'Sales', active: true },
  { id: 'jobsdb:3', label: 'Inactive', active: false },
  { id: 'offertoday:1', label: 'Another Source', active: true },
];

describe('SourceScopeTree recovery', () => {
  it('clears only local search and returns keyboard focus without changing selected scope', async () => {
    const user = userEvent.setup(), onChange = vi.fn();
    render(<SourceScopeTree sourceSite="jobsdb" classifications={catalog} scope={scope} onChange={onChange} />);
    const input = screen.getByRole('textbox', { name: 'Search categories' });
    await user.type(input, 'does not exist');
    expect(screen.getByText('No major categories match your search.')).toBeInTheDocument();
    expect(screen.queryByText(/No active major categories are available/)).not.toBeInTheDocument();
    const clear = screen.getByRole('button', { name: 'Clear category search' });
    clear.focus(); await user.keyboard('{Enter}');
    expect(input).toHaveValue(''); expect(input).toHaveFocus();
    expect(screen.getByRole('checkbox', { name: 'Information Technology 中文' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Sales' })).not.toBeChecked();
    expect(screen.queryByRole('checkbox', { name: 'Inactive' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Another Source' })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([{ rows: [] }, { rows: catalog.slice(2) }])('distinguishes a Source with no active categories even with a search', async ({ rows }) => {
    render(<SourceScopeTree sourceSite="jobsdb" classifications={rows} scope={scope} onChange={vi.fn()} />);
    expect(screen.getByText('No active major categories are available for this Source.')).toBeInTheDocument();
    await userEvent.type(screen.getByRole('textbox', { name: 'Search categories' }), 'missing');
    expect(screen.getByText('No active major categories are available for this Source.')).toBeInTheDocument();
    expect(screen.queryByText('No major categories match your search.')).not.toBeInTheDocument();
  });

  it('retains OfferToday single selection through local search recovery', async () => {
    const user = userEvent.setup(), onChange = vi.fn();
    render(<SourceScopeTree sourceSite="offertoday" classifications={catalog}
      scope={{ mode: 'selected', classification_ids: ['offertoday:1'] }} onChange={onChange} />);
    await user.type(screen.getByRole('textbox', { name: 'Search categories' }), 'missing');
    await user.click(screen.getByRole('button', { name: 'Clear category search' }));
    expect(screen.getByRole('radio', { name: 'Another Source' })).toBeChecked();
    expect(screen.queryByRole('button', { name: 'All major categories' })).not.toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
  });
});
