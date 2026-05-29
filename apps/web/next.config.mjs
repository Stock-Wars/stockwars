import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PrismaPlugin } from '@prisma/nextjs-monorepo-workaround-plugin';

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
  // Tell Next's file tracer the deploy root is the monorepo, not apps/web.
  // Required so traced files outside apps/web (like the Prisma engine in
  // <root>/node_modules) actually ship to the deployed function.
  outputFileTracingRoot: resolve(__dirname, '../..'),
  // Vercel's serverless runtime is Amazon Linux + OpenSSL 3; Prisma needs
  // its rhel-openssl-3.0.x query engine binary at runtime. nft can't
  // statically trace this `.node` file through pnpm's symlinked layout,
  // so the official Prisma workaround plugin copies the engine into the
  // server-side webpack output where nft can find it.
  webpack: (config, { isServer }) => {
    if (isServer) {
      config.plugins = [...(config.plugins ?? []), new PrismaPlugin()];
    }
    return config;
  },
  transpilePackages: [
    '@stockwars/api-client',
    '@stockwars/config',
    '@stockwars/db',
    '@stockwars/design-tokens',
    '@stockwars/types',
  ],
  // Phase 8: route renames. The (app) shell adopted /markets, /portfolio,
  // /create as the canonical paths. Old URLs in shared links, bookmarks,
  // and external embeds redirect cleanly so no one ends up on a 404.
  async redirects() {
    return [
      { source: '/app', destination: '/markets', permanent: true },
      { source: '/dashboard', destination: '/markets', permanent: true },
      { source: '/stocks', destination: '/markets', permanent: true },
      { source: '/stocks/create', destination: '/create', permanent: true },
      // Legacy stock-detail path. The page used to issue this redirect at
      // request time; doing it at the config level skips the React render.
      { source: '/stocks/:ticker', destination: '/s/:ticker', permanent: true },
      { source: '/profile', destination: '/portfolio', permanent: true },
      { source: '/u/me', destination: '/portfolio', permanent: true },
    ];
  },
};

export default nextConfig;
