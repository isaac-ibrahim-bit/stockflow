# Stockflow

Stockflow is a multi-tenant inventory management app. Teams can create an organization, add products, and receive or issue stock while every read and write stays scoped to that organization.

Built as a Turborepo monorepo with a Next.js App Router frontend, a PostgreSQL database accessed through Prisma, and signed cookie sessions.

## Features

- Email/password registration and sign-in with scrypt password hashing.
- Organization-scoped inventory: products, stock levels, and audit history are isolated per tenant.
- Receive and issue stock with atomic, concurrency-safe balance updates.
- Role-based permissions (`OWNER`, `ADMIN`, `MANAGER`, `STAFF`).
- Search, low-stock summary, and stock actions in the dashboard.
- Automatic schema migrations in both local and Docker workflows.
- Integration tests covering tenant isolation, rollback, and concurrent stock changes.

## Tech stack

| Layer | Technology |
| --- | --- |
| Monorepo | Turborepo, pnpm workspaces |
| App | Next.js 16 (App Router), React 19 |
| Language | TypeScript |
| Styling | Tailwind CSS v4, `lucide-react` icons |
| Database | PostgreSQL 18 |
| ORM | Prisma 6 |
| Auth | HMAC-signed session cookie, scrypt password hashing |
| Tests | Node test runner via `tsx` |
| Tooling | ESLint, Prettier, shared TS/ESLint config packages |

## Architecture

### Monorepo layout

```text
stockflow/
├── apps/
│   ├── web/          # Stockflow inventory app (the product)
│   └── docs/         # Starter Next.js docs app
├── packages/
│   ├── ui/           # Shared React components
│   ├── eslint-config/# Shared ESLint configuration
│   └── typescript-config/ # Shared tsconfig presets
├── Dockerfile
├── docker-compose.yml
└── turbo.json
```

Turborepo runs `build`, `lint`, and `check-types` across the workspace, caching results per package. Only `apps/web` is part of the running product; `apps/docs` remains the starter documentation app.

### Runtime request flow

```text
Browser
  │  fetch /api/products  (stockflow_session cookie)
  ▼
Next.js App Router (apps/web/app)
  │  route handler
  ▼
lib/auth.ts ── verify HMAC signature ──► session payload (userId, organizationId, expiry)
  │
  ├─ look up Membership (organizationId + userId) ──► role
  │
  ▼
lib/inventory.ts
  │  tenant-scoped Prisma queries / transaction
  ▼
PostgreSQL
  │
  ▼
JSON response ──► React client updates UI
```

- Server pages (`app/page.tsx`, `app/login/page.tsx`, `app/register/page.tsx`) check the session and redirect as needed.
- Interactive UI lives in client components (`app/inventory-client.tsx`, `app/auth-form.tsx`).
- Route handlers stay thin: validate JSON, resolve auth, delegate to `lib/`, and map errors through `lib/api.ts`.

### Data model and multi-tenancy

```text
Organization 1 ──< Membership >── 1 User
     │                  │
     │                  └──< StockMovement (actor)
     │                  └──< AuditLog (actor)
     ├──< Product ──< StockMovement
     └──< AuditLog
```

- `Organization` is the tenant boundary. Every product, movement, and audit entry carries `organizationId`.
- `Membership` uses a composite primary key `(organizationId, userId)` and stores the user's `role`.
- `Product.sku` is unique per organization; products support soft deletion (`deletedAt`).
- `StockMovement` and `AuditLog` reference the actor through the composite membership key, so an actor, product, and tenant can never be mixed.
- Roles are ordered `STAFF < MANAGER < ADMIN < OWNER`; `hasMinimumRole` enforces minimums.

Migrations live in `apps/web/prisma/migrations`.

### Authentication and sessions

1. `POST /api/auth/register` creates a `User`, `Organization`, and `OWNER` `Membership` in one transaction, then starts a session.
2. Passwords are hashed with scrypt and a random 16-byte salt (`scrypt$<salt>$<hash>`); verification uses `timingSafeEqual`.
3. `POST /api/auth/login` verifies credentials and starts a session for the user's first membership.
4. A session is a base64url JSON payload signed with HMAC-SHA256 using `STOCKFLOW_SESSION_SECRET`, stored in the `stockflow_session` cookie as `HttpOnly`, `Secure` in production, `SameSite=Strict`, `Path=/`, lasting 7 days.
5. Every authenticated request re-verifies the signature and re-loads the membership from the database, so revoked access takes effect immediately.

The organization is always derived from the signed session and database membership, never from a request body.

### Inventory consistency

`changeStock` protects against overselling and lost updates:

- The read/update and movement/audit writes run in a `Serializable` Prisma transaction.
- Issues use a conditional `updateMany` (`quantity >= requested`), so the database rejects an update that would go negative.
- Serialization conflicts (`P2034`) are retried up to 8 times before returning `409 CONCURRENT_UPDATE`.
- Each successful change writes a `StockMovement` with the resulting `balanceAfter` and an `AuditLog` entry, so a balance can always be reconciled with its history.

### Error handling and validation

- `AuthError` and `InventoryError` carry an HTTP status and machine-readable code; `apiError` maps them to consistent JSON (`{ error, code }`).
- Inputs are trimmed and length-checked; unit cost must be a non-negative decimal with at most two places; quantities must be positive whole numbers.
- Unexpected errors are logged server-side and returned as a generic `500`.

## Project structure

```text
apps/web/
├── app/
│   ├── api/
│   │   ├── auth/{register,login,logout}/route.ts
│   │   └── products/route.ts
│   │       └── [productId]/stock/route.ts
│   ├── auth-form.tsx        # Login/register form (client)
│   ├── inventory-client.tsx # Dashboard UI (client)
│   ├── login/page.tsx
│   ├── register/page.tsx
│   ├── page.tsx             # Auth gate → dashboard
│   ├── layout.tsx
│   └── globals.css
├── lib/
│   ├── api.ts               # Error → HTTP response mapping
│   ├── auth.ts              # Passwords, sessions, register/login
│   ├── db.ts                # Prisma client singleton
│   └── inventory.ts         # Product and stock domain logic
├── prisma/
│   ├── schema.prisma
│   └── migrations/
└── tests/inventory.test.ts
```

## Getting started

### Prerequisites

- Node.js 24 or newer
- pnpm 11 (`corepack enable`)
- PostgreSQL 18, local or in Docker

### Local setup

```sh
pnpm install
pnpm --filter web db:generate
pnpm --filter web db:migrate
pnpm --filter web dev
```

The app runs at http://localhost:3000. Create a user at `/register`; the first user of a new organization becomes its `OWNER`.

Create `apps/web/.env` before running:

```dotenv
DATABASE_URL="postgresql://postgres:password@localhost:5432/stockflow?schema=public"
STOCKFLOW_SESSION_SECRET="replace-with-a-random-secret-of-at-least-32-characters"
```

Generate a secret with `openssl rand -base64 32`.

### Docker

Run the web app and PostgreSQL together:

```sh
cp .env.example .env
# edit .env and set a real STOCKFLOW_SESSION_SECRET
docker compose up --build
```

- The app is served at http://localhost:3000.
- Migrations run automatically before `next start`.
- Database data persists in the `stockflow-db` volume.
- The Postgres 18 image stores data under `/var/lib/postgresql`.

Stop the stack with `docker compose down`; add `-v` to also delete the database volume.

## Environment variables

| Variable | Where | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | `apps/web/.env`, runtime | PostgreSQL connection string |
| `STOCKFLOW_SESSION_SECRET` | `apps/web/.env`, runtime | HMAC key for session tokens (min 32 chars) |
| `NODE_ENV` | runtime | `production` enables the `Secure` cookie flag |
| `POSTGRES_USER` | root `.env` (Docker) | Database user |
| `POSTGRES_PASSWORD` | root `.env` (Docker) | Database password |
| `POSTGRES_DB` | root `.env` (Docker) | Database name |

Never commit `.env` files. Only `.env.example` is tracked.

## API

| Method | Route | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/auth/register` | Public | Create user, organization, and owner membership; start session |
| `POST` | `/api/auth/login` | Public | Verify credentials; start session |
| `POST` | `/api/auth/logout` | Session | Clear the session cookie |
| `GET` | `/api/products` | Any member | List non-deleted products for the current organization |
| `POST` | `/api/products` | `MANAGER`+ | Create a product (`sku`, `name`, `unitCost`) |
| `POST` | `/api/products/:productId/stock` | Any member | Receive or issue stock (`type`: `RECEIPT`/`ISSUE`, `quantity`) |

All inventory routes require a valid `stockflow_session` cookie and return `401` without one. Errors include a stable `code` such as `SKU_EXISTS`, `INSUFFICIENT_STOCK`, or `PRODUCT_NOT_FOUND`.

## Available scripts

Root (run with Turborepo):

| Command | Description |
| --- | --- |
| `pnpm dev` | Run all apps in development |
| `pnpm build` | Build all apps and packages |
| `pnpm lint` | Lint all packages |
| `pnpm check-types` | Type-check all packages |
| `pnpm format` | Format TypeScript and Markdown with Prettier |

Web app:

| Command | Description |
| --- | --- |
| `pnpm --filter web dev` | Start Next.js on port 3000 |
| `pnpm --filter web build` | Production build |
| `pnpm --filter web start` | Start the production server |
| `pnpm --filter web db:generate` | Generate the Prisma client |
| `pnpm --filter web db:migrate` | Apply migrations with `prisma migrate deploy` |
| `pnpm --filter web test:inventory` | Run inventory integration tests |

## Testing

Inventory tests use a real PostgreSQL database and are skipped when `DATABASE_URL` is unset. Use a disposable database, apply migrations, then run:

```sh
pnpm --filter web db:migrate
pnpm --filter web test:inventory
```

The suite runs with `--env-file-if-exists=.env`. It creates uniquely identified tenant fixtures and cleans them up, covering:

- Cross-tenant product reads and stock writes.
- Transaction rollback when the actor is invalid.
- Concurrent issues never overselling.
- Non-negative stock enforcement.
- Movement attribution and resulting balances.

## Deployment notes

- Set `DATABASE_URL` and a strong `STOCKFLOW_SESSION_SECRET` in the runtime environment.
- Run `pnpm --filter web db:migrate` (or the container's built-in startup step) before serving traffic.
- Use a managed PostgreSQL instance and TLS in production; do not reuse the Docker Compose credentials.
- Terminate TLS in front of the app so the `Secure` session cookie is sent correctly.
- The session secret must be identical across all app instances for a deployment.

## Useful links

- [Next.js App Router](https://nextjs.org/docs/app)
- [Prisma](https://www.prisma.io/docs)
- [Turborepo](https://turborepo.dev/docs)
