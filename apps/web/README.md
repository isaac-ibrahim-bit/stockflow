# Stockflow Web

## Local setup

Requires Node.js 24 or newer, pnpm, and PostgreSQL.

Set these server-side environment variables before starting the app:

- `DATABASE_URL`: PostgreSQL connection string.
- `STOCKFLOW_SESSION_SECRET`: random secret of at least 32 characters. Generate one with `openssl rand -base64 32`.

Then generate the Prisma client, apply migrations, and start the app:

```sh
pnpm install
pnpm --filter web db:generate
pnpm --filter web db:migrate
pnpm --filter web dev
```

### Docker

Run the app and a PostgreSQL database together from the repository root:

```sh
cp .env.example .env
# set STOCKFLOW_SESSION_SECRET in .env
docker compose up --build
```

Migrations are applied automatically when the container starts. The app is available at http://localhost:3000.

## Authentication

Visiting `/` redirects unauthenticated visitors to `/login`. The `/register` page creates a user, an organization, and an `OWNER` membership in a single transaction, then starts a session. Passwords are hashed with scrypt and a random per-user salt before being stored.

`POST /api/auth/register` accepts `displayName`, `organizationName`, `email`, and `password`. `POST /api/auth/login` accepts `email` and `password`. `POST /api/auth/logout` clears the session. Sessions are signed with `STOCKFLOW_SESSION_SECRET` and stored in the `stockflow_session` cookie as `HttpOnly`, `Secure` (in production), `SameSite=Strict`, `Path=/`.

Every inventory API route resolves the organization and role from the signed session and the user's `Membership` on each request. Never accept an organization ID from an untrusted request body. For organization switching, validate membership again before issuing a new token. External identity providers can still call `issueSessionToken(userId, organizationId, expiresAt)` from `lib/auth.ts` after validating the user and their membership.

Product creation requires `OWNER`, `ADMIN`, or `MANAGER`; stock receipt and issue are available to all four roles. The organization and role are resolved from the signed session and database membership on every request.

## Inventory tests

Use a dedicated, disposable PostgreSQL database. Apply migrations to it, then run:

```sh
pnpm --filter web test:inventory
```

The tests create and clean up uniquely identified tenant fixtures. They cover cross-tenant reads and stock writes, transaction rollback, concurrent issues, nonnegative quantities, and movement attribution. Tests are skipped when `DATABASE_URL` is unset.
