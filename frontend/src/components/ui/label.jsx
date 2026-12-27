import { cn } from '@/lib/utils';

export function Label({ className, ...props }) {
  return (
    <label
      className={cn('text-xs font-semibold leading-none tracking-wide text-foreground/85', className)}
      {...props}
    />
  );
}
