import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import SkillTags from './SkillTags';

describe('SkillTags', () => {
  it('expands hidden skills when the more control is clicked', async () => {
    const user = userEvent.setup();

    render(
      <SkillTags
        skills={['Python', 'Terraform', 'AWS', 'Azure', 'Docker', 'Kubernetes', 'Jenkins']}
        maxDisplay={5}
      />,
    );

    expect(screen.getByText('Python')).toBeInTheDocument();
    expect(screen.getByText('Docker')).toBeInTheDocument();
    expect(screen.queryByText('Kubernetes')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /\+2 more/i })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /\+2 more/i }));

    expect(screen.getByText('Kubernetes')).toBeInTheDocument();
    expect(screen.getByText('Jenkins')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /show less/i })).toHaveAttribute('aria-expanded', 'true');
  });

  it('uses keyboard-accessible buttons only when skills are actionable', async () => {
    const user = userEvent.setup();
    const onSkillClick = vi.fn();

    render(<SkillTags skills={['Python', 'React']} onSkillClick={onSkillClick} />);

    const python = screen.getByRole('button', { name: 'Python' });
    const react = screen.getByRole('button', { name: 'React' });
    await user.click(python);
    react.focus();
    await user.keyboard('{Enter}');
    await user.keyboard(' ');

    expect(onSkillClick).toHaveBeenNthCalledWith(1, 'Python');
    expect(onSkillClick).toHaveBeenNthCalledWith(2, 'React');
    expect(onSkillClick).toHaveBeenNthCalledWith(3, 'React');
  });

  it('keeps display-only skills out of the button role', () => {
    render(<SkillTags skills={['Python', 'React']} />);

    expect(screen.queryByRole('button', { name: 'Python' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'React' })).not.toBeInTheDocument();
  });
});
