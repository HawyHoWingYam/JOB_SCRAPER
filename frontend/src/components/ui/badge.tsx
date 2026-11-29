/* eslint-disable react-refresh/only-export-components */
import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium leading-tight whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        default: 'border-brand/30 bg-brand/15 text-brand',
        secondary: 'border-border-subtle bg-surface-2 text-ink-secondary',
        success:
          'border-status-success/30 bg-status-success/15 text-status-success',
        warning:
          'border-status-warning/30 bg-status-warning/15 text-status-warning',
        danger:
          'border-status-danger/30 bg-status-danger/15 text-status-danger',
        outline: 'border-border-strong bg-transparent text-ink-primary',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <span className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}
