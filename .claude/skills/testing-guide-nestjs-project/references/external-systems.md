> Part of the `testing-guide-nestjs-project` skill (see `../SKILL.md`).

# External System Strategies

How each external system is handled in tests. These strategies were confirmed with the team.

---

## PostgreSQL — Real (Docker)

**Strategy:** Real database via the Docker `db` service (already in `compose.yaml`).

**Isolation:** the suites run on their own database, `streamtube_test`. `src/test/global-setup.ts` recreates it and applies the migrations before each Jest command, and `src/test/setup-env.ts` points `DB_NAME` to it.

**Connection for tests:** always through `createTestDataSource()` from `src/test/create-test-data-source.ts`. It uses the same configuration as the application and refuses any other database.
```typescript
dataSource = createTestDataSource([User, Channel, Video, RefreshToken, VerificationToken]);
await dataSource.initialize();
```

**Test isolation:**
- Use `cleanAllTables(dataSource)` from the same file to clean every table between tests; it also refuses any other database
- When adding a table, add it to `cleanAllTables`; when adding a migration, add it to `src/test/all-migrations.ts`
- Do NOT use `repository.delete({})` — throws `Empty criteria(s) are not allowed`
- Alternative: `repository.clear()` (truncates the table)
- For complex foreign key chains, delete in reverse dependency order or use `TRUNCATE ... CASCADE`
- Use `beforeEach` for cleanup to ensure each test starts with a clean state

**Entity setup:**
- The tables come from the migrations, applied by `src/test/global-setup.ts`; never turn on `synchronize` (see `gotchas.md`, item 5)
- For integration tests, import only the entities needed by the test — not all entities
- For E2E tests, import `AppModule` which includes all entities via their domain modules

---

## Object Storage — Real (MinIO in Docker)

**Strategy:** The real `storage` service of Compose. A filesystem adapter would not offer multipart uploads, signed URLs nor `Range` requests, which are what the videos feature depends on.

**Isolation:** `src/test/setup-env.ts` points every test to the bucket `streamtube-test`, created by the `storage-init` service. It also makes the public endpoint equal to the internal one, because the tests run inside the container.

**Approach:**
- Use the real `StorageService`; request the signed URLs with `fetch` to check what a client would get
- Call `cleanTestStorage()` from `src/test/test-storage.ts` in `afterAll`. It deletes the objects and the unfinished uploads, and refuses to run against another bucket
- Generate small videos with `createSampleMedia()` from `src/test/sample-media.ts` instead of committing media files
- A multipart upload needs parts of at least 5 MiB, except the last one

```typescript
it('should serve only the requested range', async () => {
  await storage.putObject(key, body, 'text/plain');
  const url = await storage.signPublicReadUrl({ key, expiresInSeconds: 60 });

  const response = await fetch(url, { headers: { Range: 'bytes=0-99' } });

  expect(response.status).toBe(206);
});
```

---

## Message Queue — Real (BullMQ on Redis in Docker)

**Strategy:** The real `redis` service of Compose.

**Isolation:** `src/test/setup-env.ts` sets its own `QUEUE_PREFIX`, so a running `video-worker` never takes a job created by a test. Call `queue.obliterate({ force: true })` between tests.

**Approach:**
- Producer tests: assert the job is enqueued with the right data and options
- Consumer tests: start `WorkerModule`, add a job and wait for the outcome in the database. Use a short fixed backoff in the job so retries do not slow the suite

```typescript
it('should create a job identified by the video', async () => {
  await videoProcessingQueue.enqueue(videoId);

  const jobs = await queue.getJobs(['waiting']);
  expect(jobs.map((job) => job.id)).toEqual([videoId]);
});
```

---

## Email — Mailpit (Real SMTP Capture)

**Strategy:** Mailpit — a local SMTP server that captures all emails for inspection via its API. No emails are actually delivered.

**Setup:**
- Add Mailpit to `compose.yaml`:
```yaml
mailpit:
  image: axllent/mailpit
  ports:
    - "1025:1025"   # SMTP
    - "8025:8025"   # Web UI / API
```

**NestJS configuration:**
```typescript
// In mail module or config
{
  transport: {
    host: process.env.SMTP_HOST ?? 'localhost',
    port: Number(process.env.SMTP_PORT ?? 1025),
  },
}
```

**Integration test:**
```typescript
describe('MailService (integration)', () => {
  beforeEach(async () => {
    // Clear all captured emails via Mailpit API
    await fetch('http://localhost:8025/api/v1/messages', { method: 'DELETE' });
  });

  it('should send confirmation email', async () => {
    await mailService.sendConfirmation('user@test.com', 'token-123');

    // Query Mailpit API for captured emails
    const response = await fetch('http://localhost:8025/api/v1/messages');
    const data = await response.json();

    expect(data.messages).toHaveLength(1);
    expect(data.messages[0].To[0].Address).toBe('user@test.com');
    expect(data.messages[0].Subject).toContain('confirm');
  });
});
```

**Key points:**
- Mailpit captures ALL emails — no mocking, no side effects
- Use Mailpit's REST API (`http://localhost:8025/api/v1/messages`) to inspect sent emails
- Clear captured emails in `beforeEach` to ensure test isolation
- Web UI at `http://localhost:8025` for manual debugging
- Tests the full SMTP transport path — if the SMTP config is wrong, the test fails
