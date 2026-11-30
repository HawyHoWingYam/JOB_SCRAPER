import { useLayoutEffect, useRef, useState } from 'react';

function readClipboard() {
  try {
    if (typeof navigator === 'undefined') return null;
    const clipboard = navigator.clipboard;
    const writeText = clipboard?.writeText;
    return typeof writeText === 'function' ? { clipboard, writeText } : null;
  } catch {
    return null;
  }
}

export default function useClipboardCopy() {
  const [state, setState] = useState('idle');
  const mountedRef = useRef(false);
  const flightRef = useRef(null);

  // A committed button can receive input before passive effects run.
  useLayoutEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      flightRef.current = null;
    };
  }, []);

  async function copy(text) {
    if (!mountedRef.current || flightRef.current) return;
    const flight = {};
    flightRef.current = flight;
    setState('pending');
    try {
      const target = readClipboard();
      if (!target) throw new Error('Clipboard unavailable');
      await target.writeText.call(target.clipboard, text);
      if (mountedRef.current && flightRef.current === flight) setState('copied');
    } catch {
      if (mountedRef.current && flightRef.current === flight) setState('failed');
    } finally {
      if (flightRef.current === flight) flightRef.current = null;
    }
  }

  return { state, available: readClipboard() !== null, copy };
}
