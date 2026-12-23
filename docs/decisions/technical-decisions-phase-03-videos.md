---
scope_type: phase
related_phases: [3]
status: decided
date: 2026-12-21
scope_description: "Backend foundation for video upload and processing: job queue, direct-to-storage upload of up to 10GB, storage layout, worker runtime, FFmpeg processing, unique video URL, streaming/download delivery, status lifecycle, and playback access."
---

# Technical Decisions — Phase 03: Upload e Processamento de Vídeos

_Subprojects in scope:_

- `nestjs-project/` — backend that delivers the videos module, the video worker, the migration, and the new Compose services (object storage, queue, worker).
- `next-frontend/` — no open decision: the video interface is out of scope for this phase. The `Cross-layer` TDs below define the contract the frontend will consume in later phases.

_Constraints already given (not reopened here):_

- Object storage is S3-compatible, with MinIO in local development (`docs/project-plan.md` architecture diagram). Only **how** it is used is decided (TD-03).
- Inherited from `phase-02-auth`: custom JWT guard applied globally, `DomainException` error envelope, class-validator DTOs.

---

## TD-01: Processing Queue Technology

**Scope:** Backend

**Capability:** Serviço de processamento em segundo plano (filas)

**Context:** Video processing must run outside the request cycle. The architecture diagram leaves the queue as "TBD". The choice defines a new Compose service, environment variables shared by API and worker, and the delivery guarantees the worker must handle.

**Options:**

### Option A: BullMQ + Redis
- Job queue on Redis, integrated through `@nestjs/bullmq` (peer range accepts NestJS 11 and BullMQ 6). Producers call `queue.add`; consumers extend `WorkerHost`.
- **Pros:** Official NestJS integration. Retries, exponential backoff, stalled-job recovery and deduplication by `jobId` are built in. The queue is an independent service, as the architecture diagram shows.
- **Cons:** Adds Redis to the stack, which must run with `maxmemory-policy noeviction` and persistence. Enqueueing cannot join the PostgreSQL transaction, so the "status saved but job not enqueued" case needs handling (TD-08). Delivery is at-least-once: the processor must be idempotent.

### Option B: PostgreSQL-backed queue (pg-boss)
- Jobs live in tables of the existing database. BullMQ 6 also offers a PostgreSQL backend with the same trade-off.
- **Pros:** No new infrastructure. pg-boss can enqueue inside the application transaction, which removes the dual-write problem.
- **Cons:** No official NestJS module for pg-boss. Queue load competes with the application database. There is no separate queue container, which departs from the architecture diagram and from the phase requirement of a queue service in Compose.

### Option C: RabbitMQ
- AMQP broker, consumed through `@nestjs/microservices` or `amqplib`.
- **Pros:** Mature broker with explicit acknowledgements and dead-letter exchanges. Suits many consumers in different languages.
- **Cons:** Backoff, attempt counting and deduplication must be assembled by hand (dead-letter exchange + TTL). Routing features have no use with a single job type and a single consumer.

**Recommendation:** **Option A (BullMQ + Redis)** — it covers retry, backoff and stalled-job recovery without custom code and keeps the queue as a separate container. The cost is one more service and the loss of transactional enqueueing, which TD-08 compensates with an idempotent completion step.

**Decision:** A (BullMQ + Redis)
**Libraries:** @nestjs/bullmq, bullmq, ioredis

---

## TD-02: Upload Strategy for Files up to 10GB

**Scope:** Cross-layer

**Capability:** Upload de vídeos com suporte a arquivos de até 10GB sem impacto na performance

**Context:** The bytes must not pass through the API process. The project plan also requires resuming after a connection failure. The handshake affects both sides: the backend issues and closes the upload, the client splits and sends the file. A single presigned PUT was discarded because it neither resumes nor reaches 10GB in one request (S3 part/request limit of 5 GiB).

**Options:**

### Option A: S3 multipart upload with presigned part URLs
- The API creates the draft and the multipart upload, then signs URLs per part. The client sends each part straight to the storage and asks the API to complete. The API lists the parts already stored, so a client can resume.
- **Pros:** No video byte touches the API. Failed parts are resent individually, in parallel if desired. Works the same on MinIO and S3. A test against MinIO confirmed that signing `Content-Length` makes the storage reject a part of the wrong size (403).
- **Cons:** The client must implement splitting and retry. Upload state lives in the storage, so abandoned uploads need an expiry rule. Requires a storage address reachable by the client (TD-03).

### Option B: tus protocol with a dedicated server (tusd)
- Resumable upload over a standard HTTP protocol; `tusd` runs as an extra container and writes to S3. The API receives hooks for creation and completion.
- **Pros:** Open standard with ready-made clients (`tus-js-client`, Uppy). Resuming is part of the protocol.
- **Cons:** One more service in the byte path, to be scaled and secured. Authorization and draft creation depend on hooks between `tusd` and the API. Internally it still performs an S3 multipart upload.

**Recommendation:** **Option A (presigned multipart)** — it uses only the storage already in the architecture and leaves the API out of the byte path. The loss is a less standardized client. Suggested parameters: maximum size of 10 GiB, declared when the upload starts and checked again on completion; 64 MiB parts (160 parts at the limit, far below the S3 maximum of 10,000).

**Decision:** A (S3 multipart with presigned part URLs)
**Libraries:** @aws-sdk/client-s3, @aws-sdk/s3-request-presigner

**Revisions:**

- 2026-12-21 — An unfinished upload can be resumed for 7 days, counted from its start; after that the storage discards the parts, the video stays in `draft` and a new upload is needed. _Rationale:_ gives room to resume 10 GB on a poor connection while bounding abandoned storage. The tested MinIO rejects the S3 `AbortIncompleteMultipartUpload` lifecycle rule, but expires stale uploads by itself: `MINIO_API_STALE_UPLOADS_EXPIRY=168h` locally; on S3 the equivalent is that lifecycle rule with 7 days.
- 2026-12-21 — The videos endpoints are exempt from the global request limit through `@SkipThrottle()`. _Rationale:_ `phase-02-auth/TD-08` limits authentication and foresees this exemption; 10 requests per minute would block resuming uploads and seeking during playback.
- 2026-12-21 — The service itself refuses an upload 7 days after its start, and each presigned part URL is valid for 1 hour. _Rationale:_ a local test confirmed that MinIO counts the expiry from the start of the upload, but it cleans up at intervals, so the storage alone does not give an exact deadline; one hour is enough for a 64 MiB part on a poor connection, and an expired URL can be requested again without losing parts.

---

## TD-03: Object Storage Layout and Addressing

**Scope:** Cross-layer

**Capability:** Serviço de armazenamento de arquivos (vídeos e thumbnails)

**Context:** Buckets, keys and access policy are a contract among API, worker and client. The signature of a presigned URL includes the host: the API and the worker reach the storage by its Compose service name, but a client outside the Docker network cannot resolve that name. Both options therefore need two addresses, one internal and one public, the latter used only for signing URLs handed to clients. Image note: the official MinIO images can no longer be pulled from Docker Hub and the upstream repository is archived; `cgr.dev/chainguard/minio`, pinned by digest, was pulled and tested successfully.

**Options:**

### Option A: Single private bucket, prefixes per video
- Keys `videos/{videoId}/original` and `videos/{videoId}/thumbnail.jpg`. Every read is a presigned URL issued by the API.
- **Pros:** One access policy, nothing public. All files of a video share a prefix, which simplifies future deletion.
- **Cons:** Thumbnail URLs change and expire, which hinders browser/CDN caching when listings arrive in later phases.

### Option B: Private bucket for videos, public-read bucket for thumbnails
- Originals stay private; thumbnails have a fixed public URL.
- **Pros:** Stable, cacheable thumbnail URLs. No signing per listed item.
- **Cons:** Thumbnails become readable by anyone with the URL, regardless of the video's status or future visibility. Two buckets and two policies to provision.

**Recommendation:** **Option A (single private bucket)** — this phase has no listing, so public thumbnail caching brings no gain yet, and access stays controlled in one place. If Phase 07 needs caching, the change is limited to how the thumbnail URL is produced.

**Decision:** A (Single private bucket)
**Libraries:** —

**Revisions:**

- 2026-12-21 — Automated tests use the real storage service from Compose, not a local filesystem adapter; the backend testing guide is updated accordingly. _Rationale:_ multipart uploads and presigned URLs do not exist on a filesystem, and what can run in Compose is not mocked.

---

## TD-04: Worker Runtime

**Scope:** Backend

**Capability:** Serviço de processamento em segundo plano (filas)

**Context:** The architecture has a "Video Worker" container that updates the database and the storage. It must share the entity, the configuration and the storage client with the API without competing with it for CPU. Depends on TD-01.

**Options:**

### Option A: Separate container, same codebase, dedicated NestJS entrypoint
- A second entrypoint in `nestjs-project/` starts a NestJS application context without an HTTP server and registers only the processing modules. Compose runs it as its own service.
- **Pros:** Reuses entity, configuration validation and storage service. Isolates CPU and failures from the API. Scales by adding replicas.
- **Cons:** API and worker share dependencies and version. The module boundary must ensure the API does not register the consumer.

### Option B: Separate project for the worker
- A new package in the monorepo with its own `package.json` and image.
- **Pros:** Minimal image and independent deployment.
- **Cons:** Duplicates the entity and configuration, or requires a shared package that the monorepo does not have today.

### Option C: Sandboxed processor inside the API container
- BullMQ forks a child process from the API itself.
- **Pros:** No additional container.
- **Cons:** FFmpeg competes with the API for CPU and memory. Dependency injection is not available in the forked process. Departs from the architecture diagram.

**Recommendation:** **Option A (separate container, same codebase)** — it isolates the heavy work, as the architecture requires, without duplicating the video entity. The loss is a worker image larger than strictly necessary.

**Decision:** A (Separate container, same codebase)

---

## TD-05: Metadata Extraction and Thumbnail Generation

**Scope:** Backend

**Capability:** Transversal — covers: "Processamento automático do vídeo após upload (extração de duração e metadados)", "Geração automática de thumbnail a partir de um frame do vídeo"

**Context:** The tool is FFmpeg/ffprobe, per the architecture. What remains open is how the code calls it and how it reads an original of up to 10GB. The file is untrusted input: formats such as HLS playlists can make FFmpeg open other addresses or local files. The most used Node wrapper, `fluent-ffmpeg`, is marked as unsupported on npm and its repository is archived.

**Options:**

### Option A: ffprobe/ffmpeg as child processes, reading from the storage by presigned URL
- The worker runs the binaries with `spawn` (no shell) over an internal presigned URL. FFmpeg uses `Range` requests to read only the parts it needs.
- **Pros:** No disk space needed for the original. No wrapper dependency. In a test with a 129 MB MP4 whose index is at the end of the file, ffprobe read 0.3 MB and the thumbnail extraction 19 MB; the format whitelist rejected a disguised HLS playlist.
- **Cons:** Each execution depends on the network to the storage. Arguments, timeout and output parsing are the project's responsibility.

### Option B: Same binaries, downloading the original to local disk first
- The worker copies the object to a temporary directory and processes it locally.
- **Pros:** Local reads, unaffected by network failures during processing. More advantageous if the whole file had to be read, as in transcoding.
- **Cons:** Up to 10GB of traffic and disk per job to obtain metadata and one frame. Requires cleanup of temporary files and a disk limit per concurrent job.

**Recommendation:** **Option A (child processes over presigned URL)** — this phase extracts metadata and one frame, with no transcoding, so copying the whole file has no benefit. Protocols and formats must be restricted by whitelist, with a timeout per execution. If transcoding enters a future phase, this decision should be revisited.

**Decision:** A (Child processes over presigned URL)
**Libraries:** —

**Revisions:**

- 2026-12-21 — Accepted formats: MP4 (`video/mp4`), MOV (`video/quicktime`) and WebM (`video/webm`), checked by declared type at upload start and by content in the worker. _Rationale:_ there is no transcoding, so only formats that browsers usually play are accepted. FFmpeg reads WebM and MKV with the same demuxer, so inside it only the WebM video codecs (VP8, VP9, AV1) are accepted.
- 2026-12-23 — The worker also compares the declared type with the content and refuses the file as invalid media when the families differ: `video/webm` needs Matroska/WebM, `video/mp4` and `video/quicktime` need MOV/MP4. _Rationale:_ the storage serves the file with the declared type, so a WebM declared as MP4 became `ready` with the wrong `Content-Type`. ffprobe reports MP4 and MOV under the same name, so they are not told apart.

---

## TD-06: Unique Video URL Identifier

**Scope:** Cross-layer

**Capability:** URL única por vídeo, sem conflito com outros vídeos

**Context:** The project plan asks for a short URL that never conflicts with another video. The identifier appears in API routes and in future frontend routes.

**Options:**

### Option A: Random 11-character identifier, separate from the primary key
- 8 random bytes from `node:crypto` in base64url, in a column with a UNIQUE constraint. On a collision, a new value is generated.
- **Pros:** Short, not enumerable, no new dependency. The database guarantees uniqueness; randomness only makes retries rare.
- **Cons:** One more column and index. Requires handling the constraint violation.

### Option B: UUID primary key in the URL
- The video `id` itself is the public identifier.
- **Pros:** No extra column or retry.
- **Cons:** 36 characters, against the "short URL" requirement. Exposes the internal key as a permanent public contract.

### Option C: Encoded sequence (Sqids)
- A numeric sequence encoded as short text.
- **Pros:** Short and free of collisions by construction.
- **Cons:** Adds a dependency and a sequence. It is reversible: reveals the number of videos and allows enumeration.

**Recommendation:** **Option A (random 11-character identifier)** — the only option that is both short and not enumerable, which matters when unlisted videos arrive in Phase 04. `nanoid` was not adopted because its current version declares no support for Node 25, used by the project, and `node:crypto` is enough.

**Decision:** A (Random 11-character identifier)

**Revisions:**

- 2026-12-23 — The choice stays, but the reason given against `nanoid` no longer holds: the backend now runs on Node 24, which `nanoid` supports. _Rationale:_ `node:crypto` already does the job in a few lines, so a new dependency would bring no gain.

---

## TD-07: Streaming and Download Delivery

**Scope:** Cross-layer

**Capability:** Transversal — covers: "Reprodução via streaming (sem necessidade de download completo)", "Download do vídeo pelo usuário"

**Context:** Playback requires partial responses (`206 Partial Content` for `Range`). The architecture diagram shows the frontend streaming from the object storage. Depends on TD-03.

**Options:**

### Option A: API endpoint that redirects (302) to a presigned storage URL
- The API checks access and redirects. The storage serves the `Range` requests. Download uses the same mechanism with `Content-Disposition: attachment` in the signature.
- **Pros:** No video byte passes through the API. The endpoint URL is stable and works directly in `<video src>`. MinIO answered `206` with the correct `Content-Range` in the test.
- **Cons:** The signed URL can be shared until it expires. A long playback session may outlive the expiry and require a new request to the endpoint.

### Option B: API endpoint that returns the presigned URL as JSON
- The client reads the URL and assigns it to the player.
- **Pros:** The client knows the expiry and can renew it. No redirect.
- **Cons:** Requires client code for any playback; the endpoint cannot be used as a direct video address. Same sharing limitation as Option A.

### Option C: API as a `Range` proxy
- The API reads the interval from the storage and forwards it.
- **Pros:** Access checked on every request. The storage does not need to be exposed.
- **Cons:** All playback traffic passes through the API, which must scale with the audience. Departs from the architecture diagram.

**Recommendation:** **Option A (302 to a presigned URL)** — it keeps the API out of the video traffic, as in TD-02, and offers a stable address per video. The loss is that access is checked when the URL is issued, not on every interval. Suggested expiry: 6 hours for streaming and download.

**Decision:** A (302 to presigned URL)

---

## TD-08: Video Status Lifecycle and Failure Handling

**Scope:** Backend

**Capability:** Transversal — covers: "Pré-cadastro automático do vídeo como rascunho ao iniciar o upload", "Processamento automático do vídeo após upload (extração de duração e metadados)"

**Context:** The status must reflect draft → processing → ready/error. Two failures need a defined behavior: processing that fails, and a crash between saving the status and enqueueing the job (consequence of Option A in TD-01).

**Options:**

### Option A: Four states, automatic retries, terminal error
- `draft` → `processing` → `ready` or `error`. The job has 3 attempts with exponential backoff; invalid media fails at once, without retry. After the last failure the video goes to `error`, with the reason stored. Completing an upload is idempotent: repeating it on a `processing` video enqueues again under the same job identifier.
- **Pros:** Matches the required cycle exactly. Transient failures resolve themselves. The lost-job case is recoverable by the client without a new component.
- **Cons:** After `error`, the user must upload again, even if the original is intact. Recovering a lost job depends on the client repeating the request.

### Option B: Option A plus manual reprocessing by the owner
- Adds an endpoint that takes the video from `error` back to `processing`.
- **Pros:** Avoids resending up to 10GB after an infrastructure failure.
- **Cons:** One more endpoint and transition not listed in the phase capabilities. No effect on invalid media, which will fail again.

### Option C: Option A plus transactional outbox
- The intention to enqueue is saved in the same transaction as the status, and a periodic process publishes it.
- **Pros:** No job is lost, regardless of the client.
- **Cons:** New table and publishing process for a rare failure window.

**Recommendation:** **Option A (four states, automatic retries, terminal error)** — it covers the required cycle and both failures with the fewest parts. Option B is a natural addition to the Phase 04 management panel.

**Decision:** A (Four states, automatic retries, terminal error)
**Libraries:** —

**Revisions:**

- 2026-12-21 — The wait between attempts starts at 5 seconds and doubles (5 s, then 10 s). _Rationale:_ covers brief failures and tells the user about an error quickly.

---

## TD-09: Playback Access Before the Publication Flow Exists

**Scope:** Cross-layer

**Capability:** Transversal — covers: "Reprodução via streaming (sem necessidade de download completo)", "Download do vídeo pelo usuário"

**Context:** Visibility (public/unlisted) and the publication flow only arrive in Phase 04, but streaming and download are delivered now. It must be defined who can access a `ready` video in the meantime. In both options, videos in any other status are neither played nor downloaded.

**Options:**

### Option A: Anyone with the link
- A `ready` video can be watched and downloaded without login. Since no listing exists in this phase, only those who receive the URL find it.
- **Pros:** Follows the project premise that anonymous users watch without an account. `<video src>` works without an authentication header. Equivalent to the future "unlisted".
- **Cons:** The owner cannot keep a processed video private until Phase 04.

### Option B: Owner only, until Phase 04
- Streaming and download require the JWT of the channel owner.
- **Pros:** Nothing becomes accessible before an explicit act of publication.
- **Cons:** `<video src>` does not send the `Authorization` header, so playback needs extra client code. The rule would be removed in Phase 04.

**Recommendation:** **Option A (anyone with the link)** — it is consistent with anonymous access defined in the project plan and leaves Phase 04 to add visibility on top. The loss is the absence of a private state for processed videos during this phase.

**Decision:** A (Anyone with the link)
**Libraries:** —

**Revisions:**

- 2026-12-21 — Title and status are readable by anyone with the link in every status; playback and download remain blocked until `ready`. _Rationale:_ the uploader follows the processing without an extra endpoint, and the address cannot be guessed.

---

## Decisions Summary

| ID | Scope | Decision | Recommendation | Choice |
|----|-------|----------|---------------|--------|
| TD-01 | Backend | Processing Queue Technology | A (BullMQ + Redis) | A (BullMQ + Redis) |
| TD-02 | Cross-layer | Upload Strategy for Files up to 10GB | A (S3 multipart with presigned part URLs) | A (S3 multipart with presigned part URLs) |
| TD-03 | Cross-layer | Object Storage Layout and Addressing | A (Single private bucket) | A (Single private bucket) |
| TD-04 | Backend | Worker Runtime | A (Separate container, same codebase) | A (Separate container, same codebase) |
| TD-05 | Backend | Metadata Extraction and Thumbnail Generation | A (Child processes over presigned URL) | A (Child processes over presigned URL) |
| TD-06 | Cross-layer | Unique Video URL Identifier | A (Random 11-character identifier) | A (Random 11-character identifier) |
| TD-07 | Cross-layer | Streaming and Download Delivery | A (302 to presigned URL) | A (302 to presigned URL) |
| TD-08 | Backend | Video Status Lifecycle and Failure Handling | A (Four states, automatic retries, terminal error) | A (Four states, automatic retries, terminal error) |
| TD-09 | Cross-layer | Playback Access Before the Publication Flow Exists | A (Anyone with the link) | A (Anyone with the link) |
