import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * Merges Tailwind utility classes safely.
 */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
