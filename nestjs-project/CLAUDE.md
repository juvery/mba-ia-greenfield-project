# CLAUDE.md

## Environment Startup Verification

**Default behavior:** starting the environment means starting **only infrastructure services** (database, mail, etc.) — **never** start the NestJS application server unless the user explicitly asks to run/serve the project (e.g., "rode o projeto", "suba o servidor", "run the app").

After starting infrastructure, always confirm the containers are up before proceeding:

```bash
docker compose ps   # all services must show status "running"
```

Then verify each infrastructure service is actually ready to accept connections — not just running:

- **PostgreSQL:** `docker compose exec db pg_isready -U streamtube` — expect `accepting connections`
- **Redis:** `docker compose exec redis redis-cli ping` — expect `PONG`
- **Storage:** `docker compose ps -a storage storage-init` — expect `storage` healthy and `storage-init` exited with code 0

Only start the NestJS dev server (`npm run start:dev`) when the user **explicitly** asks to run the application — never as part of "start the environment".

## Development Environment

This project runs inside Docker. Always use the container for development:

```bash
# Create the environment file (first time only)
cp .env.example .env

# Start containers
docker compose up -d

# Install dependencies (first time only)
docker compose exec nestjs-api npm install

# Run the dev server (watch mode)
docker compose exec nestjs-api npm run start:dev
```

Services:
- `nestjs-api` — NestJS API, port `3000`
- `video-worker` — consumer of the video queue, same image and code as the API, no port. It restarts until `node_modules` exists
- `db` — PostgreSQL 17, port `5432`, database `streamtube`, user/password `streamtube`
- `redis` — Redis 8 for BullMQ, port `6379`
- `storage` — MinIO, port `9000` (S3 API) and `9001` (console), credentials `S3_ACCESS_KEY`/`S3_SECRET_KEY` of `.env`
- `storage-init` — runs once, creates the buckets of the application and of the tests, and exits
- `mailpit` — SMTP on port `1025`, web UI on port `8025`

All verification and teardown commands run on the **host machine**:

```bash
# Verify NestJS is running (expect 200 + "Hello World!")
curl http://localhost:3000

# Verify PostgreSQL is ready (runs inside the db container)
docker compose exec db pg_isready -U streamtube

# Check container logs
docker compose logs nestjs-api
docker compose logs db

# Tear down the entire environment
docker compose down
```

## Commands

**Strict rule:** every `npm`, `npx`, `node`, `tsc`, and test command runs **inside the container**, never on the host. Running on the host causes env-var divergence (`DB_HOST` resolves to `localhost` instead of the Compose service), uses a different Node version, and produces results that do not reflect what runs in CI/prod.

### Container-only commands (always prefix with `docker compose exec nestjs-api`)

```bash
npm run start:dev                        # Dev server with hot-reload
npm run build                            # Compile to dist/
npm run start:prod                       # Run compiled build
npm run start:worker:prod                # Run the compiled video worker
npm run openapi:export                   # Regenerate openapi.json (rebuilds dist/)

npm test                                 # Unit tests
npm run test:watch                       # Unit tests in watch mode
npm run test:cov                         # Coverage report
npm run test:e2e                         # End-to-end tests

npx tsc --noEmit                         # Type-check (required before declaring a task done)
npm run lint                             # ESLint with auto-fix
npm run format                           # Prettier formatting
```

### Host-only commands (Docker / connectivity probes)

```bash
docker compose ps
docker compose logs nestjs-api
docker compose exec db pg_isready -U streamtube
curl http://localhost:3000
```

### Test execution

Integration and e2e suites share a single test database. They **must** run with `--runInBand`, which both scripts already set. When calling Jest directly, pass it:

```bash
docker compose exec nestjs-api npm test
docker compose exec nestjs-api npm run test:e2e
docker compose exec nestjs-api npx jest --runInBand src/videos
```

The suites never touch development data. They have their own database (`streamtube_test`), bucket (`streamtube-test`) and queue prefix, all set by `src/test/setup-env.ts`, so a running `video-worker` never takes a test job either.

- `src/test/global-setup.ts` recreates `streamtube_test` and applies the migrations before each Jest command. It refuses to start while another run is connected.
- `createTestDataSource()` and `cleanAllTables()` throw on any other database. Do not open a test connection nor erase tables without them. The tables come only from the migrations, never from `synchronize`.
- When creating a migration, add its class to `src/test/all-migrations.ts`.

Parallel execution causes FK violations, deadlocks, and cross-suite contamination because suites truncate or seed shared tables concurrently.

During active development, run only the tests related to the file being changed (`npm test -- path/to/file.spec.ts`). Before declaring a task done, run the full suite — see the global `CLAUDE.md` → "Definition of Done (Technical)".

## Long-running Processes

Commands that never exit (dev server, watch modes) must be run in background in the Bash tool — otherwise the agent blocks indefinitely waiting for the process to return.

This applies to: `start:dev`, `start:prod`, `test:watch`, and any other persistent process.

## Test Type Selection

Choose the suffix by what the test really does, not by where the code under test lives. The suffix is a contract that drives Jest config (`testRegex`, parallelism), CI steps, and reader expectations.

| Suffix                  | Purpose                                                              | DB / external I/O | Location                     |
|-------------------------|----------------------------------------------------------------------|-------------------|------------------------------|
| `*.spec.ts`             | **Unit** — pure logic, all collaborators mocked                      | Forbidden         | Next to the source file      |
| `*.integration-spec.ts` | **Integration** — exercises real DB, real repositories, real modules | Required          | Next to the source file      |
| `*.e2e-spec.ts`         | **End-to-end** — full HTTP cycle via `supertest`                     | Required          | `nestjs-project/test/`       |

A test that constructs a `TypeOrmModule.forRoot`, opens a connection, or hits the `db` service **must** be `*.integration-spec.ts`, never `*.spec.ts`. A test that boots the full Nest application and makes HTTP calls **must** be `*.e2e-spec.ts`.

Conventions for **how to write** each kind of test (mocking patterns, AAA structure, override strategies for global guards, etc.) live in `.claude/rules/nestjs-testing.md` and load when you edit a test file.

## Jest Configuration

These settings are required in `package.json` (jest config) and `test/jest-e2e.json` for the project's tests to work correctly:

- `setupFiles` starts with `dotenv/config` — without this, `.env` is not loaded inside the Jest process. `DB_HOST`, `JWT_SECRET`, etc. fall back to undefined or to the host's `localhost`, breaking container-to-container DNS.
- `globalSetup` is `src/test/global-setup.ts` — recreates the test database once per command.
- `setupFiles` also has `src/test/setup-env.ts`, after `dotenv/config` — isolates the database, the bucket and the queue prefix of the tests.
- `testRegex: '.*\\.(spec|integration-spec)\\.ts$'` — covers both unit (`*.spec.ts`) and integration (`*.integration-spec.ts`) suffixes.
- `testTimeout: 60000` — the preparation of a suite loads the whole application, and on Windows the project folder is mounted into the container, so reading `node_modules` may take longer than the 5 seconds Jest allows by default. It is only the longest wait, for tests and hooks alike. A limit written in a test replaces it, so do not write a shorter one.

Do not add new test-file suffixes; if a new test type is needed, update the regex deliberately.

## Environment File Conventions

`.env` is parsed by both Docker Compose and `dotenv` — values containing shell-special characters (`<`, `>`, `|`, `&`, spaces) **must be quoted** or rewritten:

```dotenv
# Wrong — the unquoted angle brackets are shell redirection syntax and break parsing
MAIL_FROM=StreamTube <noreply@streamtube.local>

# Right — quote the value
MAIL_FROM="StreamTube <noreply@streamtube.local>"
```

Whenever possible, prefer storing only the bare address in `.env` and composing display names in code (e.g., in `mail.config.ts`) so the file stays shell-safe.

## Build Assets

`tsc` (and therefore `nest build`) only emits compiled `.ts` files to `dist/`. Any non-TypeScript runtime asset — Handlebars templates (`.hbs`), JSON fixtures, static config files, etc. — must be declared in `nest-cli.json` under `compilerOptions.assets` (with `watchAssets: true` for dev). Without that, the file exists in `src/` but is missing in `dist/` and runtime fails only after build.

## Architecture

NestJS with standard module structure. Source lives in `src/`, compiled output in `dist/`.

- Each domain feature gets its own module (e.g., `UsersModule`, `VideosModule`) registered in `AppModule`
- Controllers handle HTTP routing; Services hold business logic; both are scoped to their module

## Videos

Phase 03 plan: `../docs/phases/phase-03-videos/phase-03-videos.md` (data model, API contracts, error catalog, queue message).

### Flow

1. `POST /videos` saves the draft and opens a multipart upload in the storage (parts of 64 MiB, files up to 10 GiB).
2. `POST /videos/:slug/upload/part-urls` signs one URL per part, valid for 1 hour. The client sends each part with `PUT` straight to the storage. `GET /videos/:slug/upload` lists what has arrived, to resume.
3. `POST /videos/:slug/upload/complete` checks and assembles the file, moves the video to `processing` and enqueues the job. It can be repeated.
4. `video-worker` reads metadata and one frame with FFmpeg and moves the video to `ready`, or to `error`.
5. `GET /videos/:slug` shows the video; `/stream` and `/download` answer `302` to a URL signed for 6 hours.

### Code map

- `src/videos/video-uploads.service.ts` — start, resume and complete an upload
- `src/videos/video-playback.service.ts` — what the public link shows and allows
- `src/videos/video-processing.queue.ts` — queue producer, used by the API
- `src/videos/processing/` — queue consumer and FFmpeg; `VideoProcessingModule` is imported only by `src/worker.module.ts`
- `src/storage/storage.service.ts` — the only place that talks to S3
- `src/worker.ts` — entrypoint of the worker

### Rules

- **The API never registers the queue consumer.** `src/videos/videos.module.integration-spec.ts` fails if it does.
- **Use the right signing method:** `signInternalReadUrl` for the worker, `signPublicReadUrl` and `signPartUrl` for clients. The host is part of the signature, so one cannot replace the other.
- **Processing must stay repeatable.** The queue delivers at least once; every status change is an update conditioned to the current status.
- **Throw `InvalidMediaError` only for a bad file.** It ends the job without retry; any other error gets 3 attempts.
- **`VideosController` is exempt from the global rate limit** (`@SkipThrottle()`), because uploading and seeking make many requests.
- **Keep the 7 day deadline in two places in sync:** `UPLOAD_LIFETIME_MS` in `src/videos/videos.constants.ts` and `MINIO_API_STALE_UPLOADS_EXPIRY` in `compose.yaml`. In production on S3, use a bucket lifecycle rule that aborts incomplete multipart uploads after 7 days.

### Worker in development

It runs through `ts-node` and does not reload. After changing code it uses:

```bash
docker compose restart video-worker
docker compose logs -f video-worker
```

## Code Conventions

- **TypeScript:** `nodenext` module resolution, `ES2023` target, `strictNullChecks` on, `noImplicitAny` off
- **Decorators:** `emitDecoratorMetadata` + `experimentalDecorators` enabled — required for NestJS DI
- **Prettier:** single quotes, trailing commas everywhere
- **ESLint:** `no-explicit-any` allowed; `no-floating-promises` and `no-unsafe-argument` are warnings

## REST Conventions

This is a RESTful API. All endpoints must follow standard REST conventions — correct HTTP methods, proper status codes, plural resource nouns, and consistent URL structure. Details are enforced via rules on controller files.
