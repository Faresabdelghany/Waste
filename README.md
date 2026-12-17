<h1 align="center">Waste · Operations Platform</h1>

<p align="center">
  The operations platform for waste & recycling services —
  covering daily operations, route planning, fleet, customers, assets, pricing and billing, and performance.
</p>

---

## Overview

This repository is the platform's monorepo: pnpm workspaces run through Turborepo, with every package under the `@waste/*` namespace.

| Path | What it is |
| --- | --- |
| `apps/web` | The office's web app, the Driver App and the public pages — Next.js (App Router), Tailwind CSS v4, shadcn/ui |
| `apps/api` | The Hono API over Postgres, the only way the web reaches domain data |
| `apps/worker` | The pg-boss worker: route generation, the outbox relay and its consumers, scheduled billing |
| `apps/site` | The public marketing website, a static Next.js export |
| `apps/pilot` | The container that runs the API and the worker together on the Pilot, the hosted deployment |
| `packages/` | Shared TypeScript source: the pure business rules (`domain`), the wire schemas (`contracts`), the schema and migrations (`db`), and the smaller packages beside them |

The web app began as a UI prototype on fixture data and is being switched onto the API one module at a time, so it runs in two modes:

- **Fixture mode**, the default. Records are fixtures from `lib/data/`, merged with what a person creates in client-side stores persisted to `localStorage`. There is no sign-in and no database.
- **On the API**, when `NEXT_PUBLIC_WASTE_API_URL` is set. A person signs in through Supabase Auth, and the modules already switched read and write through the API.

## Workspaces

The office works in role- and domain-oriented workspaces, each rendered through a shared workspace shell:

| Route | Workspace |
| --- | --- |
| `/performance` | Dashboard — performance; its other modules are at `/improve` |
| `/tickets` | Tickets — tickets, bulky bookings, exceptions and alerts, site visits, scale house, inspections |
| `/plan` | Map Planning — the container and property registry on the map, selected and handed to Route Scheme creation |
| `/route-studio` | Route Studio — live operations, route schemes, routes, pickups, weight control |
| `/fleet` | Fleet — vehicles, drivers, vehicle planning |
| `/customers` | Customers — properties, contacts and companies, agreements, applications |
| `/resources` | Assets & Inventory — containers, inventory, warehouses, depots and unloading, drop-off points |
| `/service-providers` | Service providers — provider companies, awarded service areas, activities |
| `/commercial` | Price Engine — products, prices, billable events, billing runs, invoices, settlements |
| `/settings` | Settings — organization, access, master data and platform configuration |

Restricted and public surfaces sit alongside the office's workspaces:

- `/driver` — the Driver App
- `/check-in` — the recycling centre's check-in
- `/portal` — customer portal
- `/service-provider-workspace` — external service provider workspace
- `/p/<slug>/…` — public pages that need no sign-in: the collection calendar and the drop-off points

## Architecture

The web reaches domain data only through the API. The API verifies a Supabase Auth token, fences every statement to the caller's Company and Projects, and hands background work to the worker through pg-boss jobs and an outbox. `docs/architecture/backend-architecture.md` describes the target backend, and `docs/adr/` records the decisions behind it.

Inside `apps/web`:

- `app/` — thin server-component routes; most render `WorkspacePageShell` with a `workspaceId`. In-workspace navigation is driven by `?module=` and `?record=` search params.
- `components/platform/` — what every feature shares: the session and record stores, the form dialog generated from form schemas, the record views and list toolbar, the command-support hooks
- `components/waste/` — the workspace shell machinery:
  - `business-workspace.tsx` — generic module list/table/detail rendering used by every workspace, by each module's spec in `lib/modules/`
  - `restricted-workspace-shell.tsx` — shells for the customer portal and the service provider workspace
- `lib/modules/` — the module manifest: one spec per module key, by workspace
- `lib/api/` — the one client the web calls the API with, and under `records/` the adapter of each module switched onto it
- `lib/data/` — the data registries:
  - `business-modules.ts` — central registry: workspaces → modules → fixture records
  - `business-form-types.ts` + `business-form-schemas*.ts` — per-module form field schemas
  - `legacy-ids.ts` — old → new id maps and `migrateLegacy*` helpers that keep browser state and bookmarks from before the 2026-09-02 terminology rename working (see `apps/web/CLAUDE.md`)
- `lib/storage-keys.ts` — every browser-storage key, the keys each one replaced, and the read that moves a value from an old key to the current one
- `components/ui/` — shadcn/ui primitives (new-york style); theme tokens live in `app/globals.css` (Tailwind v4, no config file).

The rules of each part live beside its code, in `CLAUDE.md` at the root and in `apps/web`, `apps/site`, `apps/api`, `apps/worker` and `packages/db`.

### Domain language

`CONTEXT.md` is the canonical glossary. Every term lists synonyms to avoid — use the exact terms in UI copy and identifiers (e.g. **Agreement** not Subscription, **Route Scheme** not Route, **Warehouse** not Depot, **Ticket** not Alert). In Waste language a **Project** is an operating scope (municipality, contract, region) — never a route.

## Getting Started

### Prerequisites

- Node.js 22.13 or later (`.nvmrc` names 22)
- pnpm 12 (the version in `package.json`'s `packageManager`)
- Docker, for the local database; the web app alone does not need it

### The web app alone

```bash
pnpm install
pnpm --filter @waste/web dev
```

The app runs in fixture mode at `http://localhost:3000` and needs nothing else.

### With the API and the worker

```bash
cp .env.example .env    # the local database's URLs, read by the API, the worker and the database scripts
pnpm db:start           # Postgres 17 + PostGIS in Docker, on port 54322
pnpm db:migrate
pnpm db:bootstrap       # local logins for the database roles
pnpm db:seed            # the demo tenant, Kystbyen Renovation
pnpm dev                # web :3000, API :3001, worker probes :3002, marketing site :3003
```

To sign in against the local API, start the stack with `pnpm stack:start` instead of the four `db:` steps. It adds local Auth and Storage and makes a Login for every seeded account. Then point `SUPABASE_URL` in `.env` at the stack (`http://127.0.0.1:54321`), and copy `apps/web/.env.example` to `apps/web/.env.local` with its two Supabase variables set to the stack's own values: `pnpm exec supabase status -o env` prints them as `API_URL` and `PUBLISHABLE_KEY`. Both example files explain each variable.

A local database migrated from a newer commit than the checkout fails `pnpm db:check`; bring the checkout up to date before running against it.

### Checks

```bash
pnpm typecheck   # the build skips type errors, so run this explicitly
pnpm lint
pnpm test        # a suite that needs Postgres skips when no database URL is set
pnpm build
pnpm test:e2e    # Playwright, against a dev server you have started on :3000
```

## Deployment

The Pilot is a hosted Supabase project and one container that runs the API and the worker. A push to `main` that passes CI releases itself, through `.github/workflows/pilot-database.yml`; the procedures are in `supabase/README.md` and `apps/pilot/README.md`. The marketing site is published by `apps/site/deploy.sh`.

## Tech Stack

- **Web**: Next.js 16 (App Router), React 19, TypeScript, Tailwind CSS v4, shadcn/ui, Radix UI, MapLibre
- **Icons**: Lucide, Phosphor Icons
- **API**: Hono, with an OpenAPI document generated from its routes, and zod 4 schemas shared with the web
- **Database**: Postgres 17 with PostGIS on Supabase (Auth and Storage included), through Drizzle
- **Background work**: pg-boss
- **Tests**: `node:test` through tsx, and Playwright
- **State in fixture mode**: React context stores persisted to `localStorage` (records, organization settings, themes)
