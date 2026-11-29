import { createContext } from 'react';

export type ExitGuardFn = () => boolean;
export type RegisterExitGuardFn = (guard: ExitGuardFn) => () => void;

export const ManualJobExitContext = createContext<RegisterExitGuardFn | null>(
  null,
);
