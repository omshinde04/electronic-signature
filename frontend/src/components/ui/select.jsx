import { forwardRef } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Select = forwardRef(function Select(
  { className, wrapperClassName, children, ...props },
  ref
) {
  return (
    <div className={cn('relative w-full min-w-0', wrapperClassName)}>
      <select
        ref={ref}
        className={cn(
          'flex h-9 w-full appearance-none truncate rounded-md border border-input-border bg-card pl-3 pr-8 text-xs font-medium text-foreground shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:border-primary disabled:cursor-not-allowed disabled:opacity-50',
          className
        )}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
      />
    </div>
  );
});
