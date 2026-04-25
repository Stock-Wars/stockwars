import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The API is a plain Node process — it doesn't auto-load .env files. The
// repo's source of truth lives at `<root>/.env`, so we backfill any unset (or
// empty-string) vars here. Per-app .env mechanisms (or vars set by the
// platform in CI/prod) still win because we only fill blanks.
//
// Imported for side effects from `config.ts` so the env is in place before
// Zod parses process.env at module top.
const __dirname = dirname(fileURLToPath(import.meta.url));
// Both apps/api/src/lib/load-root-env.ts (dev) and apps/api/dist/lib/load-root-env.js
// (prod) sit four directories under the monorepo root.
const rootEnvPath = resolve(__dirname, '../../../../.env');

try {
  const text = readFileSync(rootEnvPath, 'utf8');
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!m || !m[1]) continue;
    const key = m[1];
    const value = (m[2] ?? '').replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = value;
  }
} catch {
  // Optional in CI / prod where vars come from the platform.
}
