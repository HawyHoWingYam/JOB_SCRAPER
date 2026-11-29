/* eslint-disable react-refresh/only-export-components */
import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md border font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-surface-0 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 cursor-pointer',
  {
    variants: {
      variant: {
        primary:
          'border-transparent bg-brand text-surface-0 hover:bg-brand-hover',
        secondary:
          'border-border-subtle bg-surface-2 text-ink-primary hover:border-border-strong hover:bg-surface-3',
        ghost:
          'border-transparent bg-transparent text-ink-secondary hover:bg-surface-2 hover:text-ink-primary',
        danger:
          'border-status-danger/40 bg-status-danger/15 text-status-danger hover:bg-status-danger/25',
        outline:
          'border-border-strong bg-transparent text-ink-primary hover:bg-surface-2',
      },
      size: {
        sm: 'h-8 min-h-8 px-2.5 text-xs',
        md: 'h-9 min-h-9 px-3.5 text-sm',
        lg: 'h-10 min-h-10 px-5 text-sm',
        icon: 'h-9 w-9 min-h-9 p-0',
      },
    },
    defaultVariants: {
      variant: 'primary',
      size: 'md',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, type, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        ref={ref}
        type={asChild ? type : (type ?? 'button')}
        className={cn(buttonVariants({ variant, size }), className)}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';
