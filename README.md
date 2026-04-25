# Stock Wars

Trade stocks of anything — memes, friends, inside jokes — on an AMM bonding curve, and climb the leaderboard.

This is a Turborepo monorepo containing the web app, mobile placeholder, Fastify API, and shared packages.

## Prerequisites

- **Node.js 20 LTS** (use `nvm use 20` or equivalent)
- **pnpm 9+** (`npm install -g pnpm` or `corepack enable`)
- **PostgreSQL 14+** running locally on port 5432

## Setup

1. Install dependencies:

   ```bash
   pnpm install
   ```

2. Copy the env example and fill in the required values:

   ```bash
   cp .env.example .env
   ```

   At minimum, set `DATABASE_URL`. Clerk keys are required for the web app to render the auth-aware UI; grab dev keys at [dashboard.clerk.com](https://dashboard.clerk.com).

3. Create the database tables:

   ```bash
   pnpm db:migrate
   ```

4. Start everything (web + api in parallel):

   ```bash
   pnpm dev
   ```

5. Verify:
   - Web: <http://localhost:3000>
   - API health: <http://localhost:3001/health>

## Common scripts

| Command | What it does |
| --- | --- |
| `pnpm dev` | Start web (3000) and api (3001) concurrently |
| `pnpm build` | Build all apps and packages |
| `pnpm typecheck` | Run `tsc --noEmit` across the monorepo |
| `pnpm lint` | Run Biome lint + format check |
| `pnpm lint:fix` | Apply Biome fixes |
| `pnpm test` | Run Vitest in every package that has tests |
| `pnpm db:migrate` | Apply Prisma migrations |
| `pnpm db:studio` | Open Prisma Studio |

## Repo layout

```
stockwars/
├── apps/
│   ├── web/              # Next.js 14 (App Router)
│   ├── api/              # Fastify backend
│   └── mobile/           # Expo placeholder
├── packages/
│   ├── db/               # Prisma schema + client
│   ├── types/            # Shared TS types + Zod schemas
│   ├── api-client/       # Shared backend calls (placeholder)
│   ├── config/           # Game constants and pricing formula
│   └── design-tokens/    # Colors, typography, spacing
└── .github/workflows/    # CI
```

See [`CLAUDE.md`](./CLAUDE.md) for the full tech stack, design system, and code conventions.
