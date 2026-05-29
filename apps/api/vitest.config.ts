import { defineConfig } from 'vitest/config';

// All API tests share a single Postgres database. Serializable isolation on
// the User row (where applyBalanceChange races) means two test files running
// concurrently will trigger Postgres write-conflict aborts even though they
// touch different test users — the conflict is on read-set overlap, not row
// identity. Force one file at a time.
//
// testTimeout: tests run against a remote Neon Postgres which adds 100-300ms
// per round-trip. A test that does ~30 prisma calls (createStock + a couple
// of trades + cleanup) sits at 4-7 seconds end-to-end on a warm connection.
// Vitest's 5s default trips that edge intermittently. 30s gives us headroom
// without masking real hangs (anything past ~15s indicates a deadlock or
// connection storm and still surfaces as a clean failure).
export default defineConfig({
  test: {
    pool: 'threads',
    poolOptions: {
      threads: {
        singleThread: true,
      },
    },
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
