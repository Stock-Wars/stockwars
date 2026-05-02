import { defineConfig } from 'vitest/config';

// All API tests share a single Postgres database. Serializable isolation on
// the User row (where applyBalanceChange races) means two test files running
// concurrently will trigger Postgres write-conflict aborts even though they
// touch different test users — the conflict is on read-set overlap, not row
// identity. Force one file at a time.
export default defineConfig({
  test: {
    pool: 'threads',
    poolOptions: {
      threads: {
        singleThread: true,
      },
    },
  },
});
