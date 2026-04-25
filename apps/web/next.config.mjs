import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Next reads env files from the app's directory only — not the monorepo root.
// The repo's source of truth is `<root>/.env`, so we backfill any unset (or
// empty-string) vars from there before Next inlines NEXT_PUBLIC_* into the
// client bundle. apps/web/.env.local still wins when it has a non-empty value.
const __dirname = dirname(fileURLToPath(import.meta.url));
const rootEnvPath = resolve(__dirname, '../../.env');
try {
  const text = readFileSync(rootEnvPath, 'utf8');
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!m) continue;
    const key = m[1];
    const value = m[2].replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = value;
  }
} catch {
  // Root .env is optional in CI / prod where vars come from the platform.
}

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: [
    '@stockwars/api-client',
    '@stockwars/config',
    '@stockwars/design-tokens',
    '@stockwars/types',
  ],
};

export default nextConfig;
