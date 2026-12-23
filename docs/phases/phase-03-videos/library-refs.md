---
libs:
  "@nestjs/bullmq":
    version: "^11.0.5"
    context7_id: "/nestjs/docs.nestjs.com"
    fetched_at: "2026-12-21T19:17:00-03:00"
  "bullmq":
    version: "^6.9.0"
    context7_id: "/taskforcesh/bullmq"
    fetched_at: "2026-12-21T19:17:00-03:00"
  "ioredis":
    version: "^5.11.1"
    context7_id: "/taskforcesh/bullmq"
    fetched_at: "2026-12-21T19:17:00-03:00"
  "@aws-sdk/client-s3":
    version: "^3.1195.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-21T19:17:00-03:00"
  "@aws-sdk/s3-request-presigner":
    version: "^3.1195.0"
    context7_id: "/aws/aws-sdk-js-v3"
    fetched_at: "2026-12-21T19:17:00-03:00"
sources_mtime:
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-21T19:30:39-03:00"
---

# phase-03-videos — Library References

Distilled docs for the libraries decided in this phase, fetched through Context7. Versions are the current ones on npm on 2026-12-21, except `@nestjs/bullmq` and `ioredis` (see Compatibility). Items marked _(local test)_ come from a throwaway test against real containers, not from the library docs.

## Compatibility

- `@nestjs/bullmq` stays on version 11, the line of NestJS 11, which accepts BullMQ 3 to 6. Version 12 is published only as ES modules, and the project and Jest run as CommonJS.
- `bullmq` 6 has `ioredis` >= 5 as a peer, so `ioredis` is installed explicitly. It stays on version 5 because `typeorm` 0.3 declares an optional peer `ioredis` ^5.0.4, and npm refuses version 6.
- `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner` are installed in the same version; both require Node >= 20 (the project uses Node 24).

### @nestjs/bullmq

**Source:** `/nestjs/docs.nestjs.com` (`content/application/queues.md`). Maps to `phase-03-videos/TD-01` and `phase-03-videos/TD-04`.

```typescript
BullModule.forRootAsync({
  imports: [ConfigModule],
  useFactory: async (configService: ConfigService) => ({
    connection: {
      host: configService.get('QUEUE_HOST'),
      port: configService.get('QUEUE_PORT'),
    },
  }),
  inject: [ConfigService],
});

BullModule.registerQueue({ name: 'audio' });
```

- `prefix` (default `bull`) is applied to every queue key. A separate prefix isolates the tests from a running worker.
- Producer: `constructor(@InjectQueue('audio') private audioQueue: Queue) {}`.
- Consumer: class with `@Processor('audio')` that extends `WorkerHost` and implements `process(job)`. A class with its own constructor calls `super()`.
- Events: `@OnWorkerEvent('failed')` on a method of the consumer.
- Process without HTTP: `NestFactory.createApplicationContext(Module)` followed by `app.enableShutdownHooks()`, so that `SIGTERM` closes the worker.

### bullmq

**Source:** `/taskforcesh/bullmq`. Maps to `phase-03-videos/TD-01` and `phase-03-videos/TD-08`.

```typescript
await queue.add('test-retry', { foo: 'bar' }, { attempts: 3, backoff: { type: 'exponential', delay: 1000 } });
```

- A custom `jobId` that already exists in the queue is not added again. A removed job no longer counts as existing, so `removeOnComplete: true` and `removeOnFail: true` allow the same video to be enqueued again when its job is gone.
- `throw new UnrecoverableError(message)` moves the job to `failed` without using the remaining attempts.
- The `failed` event is emitted on every failed attempt; at that point `job.attemptsMade` already includes the failed attempt. The final failure is `attemptsMade >= opts.attempts` or an `UnrecoverableError`.
- Defaults of the worker: `concurrency: 1`, `lockDuration: 30000`, `maxStalledCount: 1`. A stalled job is delivered again, so the processor must be idempotent.
- Test cleanup: `queue.obliterate({ force: true })`.
- Production: `maxmemory-policy noeviction`, AOF persistence, graceful shutdown on `SIGTERM`.

### ioredis

**Source:** `/taskforcesh/bullmq` (`docs/gitbook/guide/going-to-production.md`). Peer dependency of BullMQ, not used directly by the application code.

- BullMQ sets `maxRetriesPerRequest` to `null` for workers. The connection is passed as `{ host, port }`, which keeps this default.

### @aws-sdk/client-s3

**Source:** `/aws/aws-sdk-js-v3`. Maps to `phase-03-videos/TD-02`, `phase-03-videos/TD-03` and `phase-03-videos/TD-07`.

```typescript
const client = new S3({
  endpoint: 'http://localhost:8080/path',
  forcePathStyle: true,
  region: 'us-west-2',
  credentials: { accessKeyId: 'CLIENT_TEST', secretAccessKey: 'CLIENT_TEST' },
});
```

- Multipart commands: `CreateMultipartUploadCommand`, `UploadPartCommand`, `ListPartsCommand`, `CompleteMultipartUploadCommand`, `AbortMultipartUploadCommand`.
- `paginateListParts` walks `PartNumberMarker`/`NextPartNumberMarker` by itself, but never ends with MinIO, which sends the next marker on the last page too _(local test)_. Page with `ListPartsCommand` while `IsTruncated` is true.
- `HeadObjectCommand` on a missing object fails with `error.name === 'NotFound'`.
- `requestChecksumCalculation` defaults to `WHEN_SUPPORTED`. With `WHEN_REQUIRED`, the presigned URL no longer carries the checksum of an empty body _(local test)_.
- `requestHandler: { connectionTimeout }` limits only the wait for a connection, in milliseconds; the default is no limit. It applies to each of the 3 attempts and includes the wait for a free socket (50 per client). `requestTimeout` is left unset, because assembling a large file may take long. _(fetched on 2026-12-23)_
- `GetObjectCommand` accepts `ResponseContentDisposition` and `ResponseContentType`, valid only in signed requests.
- MinIO answered `206` with `Content-Range` to a presigned GET with `Range` _(local test)_.

### @aws-sdk/s3-request-presigner

**Source:** `/aws/aws-sdk-js-v3` (`packages/s3-request-presigner/README.md`). Maps to `phase-03-videos/TD-02` and `phase-03-videos/TD-07`.

```typescript
const url = await getSignedUrl(client, command, {
  signableHeaders: new Set(['content-type']),
  expiresIn: expiration,
});
```

- `expiresIn` is in seconds and defaults to 900.
- Headers other than `x-amz-*` are enforced only when listed in `signableHeaders`. With `new Set(['host', 'content-length'])` and `ContentLength` in `UploadPartCommand`, MinIO refused a part of a different size with `403` _(local test)_.
- The signature includes the host of the client's `endpoint`, hence one client for internal use and another only for URLs handed to clients.
