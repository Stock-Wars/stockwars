import { PrismaClient } from '@prisma/client';

declare global {
  // eslint-disable-next-line no-var
  var __prisma__: PrismaClient | undefined;
}

export const prisma: PrismaClient =
  globalThis.__prisma__ ??
  new PrismaClient({
    // Phase 1 perf investigation: surface per-query timings in dev so we can
    // line them up against the higher-level [trade-perf] / [handler-perf]
    // logs. 'query' is dev-only because the noise volume is unsuitable for
    // prod and Pino-shaped JSON logs aren't parsed by Prisma's event emitter.
    log: process.env.NODE_ENV === 'development' ? ['query', 'warn', 'error'] : ['error'],
  });

if (process.env.NODE_ENV !== 'production') {
  globalThis.__prisma__ = prisma;
}

export * from '@prisma/client';
