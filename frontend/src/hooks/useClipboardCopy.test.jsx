import React, { useLayoutEffect, useRef } from 'react';
import { act, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import RequestDiagnostic from '../components/RequestDiagnostic';
import AIRunIdCopy from '../components/ai/AIRunIdCopy';
import useClipboardCopy from './useClipboardCopy';

const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
afterEach(() => {
  if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
  else delete navigator.clipboard;
});

it.each(['diagnostic', 'run'])('accepts the first committed %s button action before passive effects', owner => {
  let resolveWrite;
  const writeText = vi.fn(() => new Promise(resolve => { resolveWrite = resolve; }));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  function CommitAction() {
    const host = useRef(null);
    useLayoutEffect(() => { host.current.querySelector('button').click(); }, []);
    return <div ref={host}>{owner === 'diagnostic'
      ? <RequestDiagnostic requestId="committed-diagnostic" />
      : <AIRunIdCopy runId="committed-run" />}</div>;
  }
  const view = render(<CommitAction />);
  try {
    expect(writeText).toHaveBeenCalledOnce();
    expect(writeText).toHaveBeenCalledWith(`committed-${owner}`);
    const button = screen.getByRole('button', { name: owner === 'diagnostic' ? 'Copy diagnostic ID' : 'Copy run UUID committed-run' });
    expect(button).toHaveAttribute('aria-busy', 'true');
    expect(button).not.toBeDisabled();
    act(() => { button.click(); button.click(); });
    expect(writeText).toHaveBeenCalledOnce();
  } finally {
    view.unmount();
    resolveWrite?.();
  }
});

it('rejects a saved callback after committed removal before passive cleanup', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  let savedCopy;
  function Owner() {
    const { copy } = useClipboardCopy();
    useLayoutEffect(() => { savedCopy = copy; }, [copy]);
    return <button onClick={() => void copy('current-owner')}>Copy owner</button>;
  }
  function Parent({ visible }) {
    useLayoutEffect(() => { if (!visible) void savedCopy('removed-owner'); }, [visible]);
    return visible ? <Owner /> : <p>Owner removed</p>;
  }
  const view = render(<Parent visible />);
  await act(async () => { screen.getByRole('button').click(); });
  expect(writeText).toHaveBeenCalledOnce();
  expect(writeText).toHaveBeenCalledWith('current-owner');
  await act(async () => { view.rerender(<Parent visible={false} />); });
  expect(screen.queryByRole('button')).not.toBeInTheDocument();
  expect(writeText).toHaveBeenCalledOnce();
});
