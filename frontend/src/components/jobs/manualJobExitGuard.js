import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef } from 'react';

// App provides registration; standalone detail/form owners can use the same guard.
export const ManualJobExitContext = createContext(null);

export function useManualJobExitGuard(draft, pendingSave, exitGuardRef) {
  const register = useContext(ManualJobExitContext);
  const baselineRef = useRef(draft);
  const draftRef = useRef(draft);
  const dirtyRef = useRef(false);
  const dirty = !pendingSave && draft !== baselineRef.current;

  useLayoutEffect(() => {
    draftRef.current = draft;
    dirtyRef.current = dirty;
  }, [dirty, draft]);

  const confirmExit = useCallback(() => !dirtyRef.current || window.confirm(
    'Discard unsaved Job changes? Choose Cancel to keep editing.',
  ), []);

  useLayoutEffect(() => {
    if (exitGuardRef) exitGuardRef.current = confirmExit;
    const unregister = register?.(confirmExit);
    return () => {
      unregister?.();
      if (exitGuardRef?.current === confirmExit) exitGuardRef.current = null;
    };
  }, [confirmExit, exitGuardRef, register]);

  useEffect(() => {
    if (!dirty) return undefined;
    const beforeUnload = (event) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);

  const markSaved = () => {
    baselineRef.current = draftRef.current;
    dirtyRef.current = false;
  };
  return { confirmExit, markSaved };
}
