import { PrismaClient } from '@prisma/client';
import { env } from './env.js';

const globalForPrisma = globalThis;

/**
 * Shared PrismaClient singleton to avoid exhausting DB connections during hot reloads.
 */
export const prisma =
  globalForPrisma.__arobixPrisma ??
  new PrismaClient({
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

if (env.NODE_ENV !== 'production') {
  globalForPrisma.__arobixPrisma = prisma;
}
