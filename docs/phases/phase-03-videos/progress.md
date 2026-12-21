# phase-03-videos — Progress

**Status:** completed
**SIs:** 24/23 completed

### SI-03.1 — Corrigir a base de qualidade herdada
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.2 — Instalar dependências e criar configurações de storage e fila
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.3 — Adicionar Redis, storage e FFmpeg ao Docker Compose
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.4 — Criar a entidade Video e a migration
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.5 — Criar o StorageService
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.6 — Criar a fila de processamento
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.7 — Criar as regras de identidade, posse e erros de vídeo
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.8 — Implementar o início do upload
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.9 — Implementar a retomada do upload
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.10 — Implementar a conclusão do upload
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.11 — Endpoint POST /videos
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.12 — Endpoint GET /videos/:slug/upload
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.13 — Endpoint POST /videos/:slug/upload/part-urls
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.14 — Endpoint POST /videos/:slug/upload/complete
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.15 — Criar o FfmpegService
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.16 — Implementar o processamento do vídeo
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.17 — Criar o consumidor da fila
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.18 — Subir o worker no Docker Compose
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.19 — Implementar o acesso público ao vídeo
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.20 — Endpoint GET /videos/:slug
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.21 — Endpoint GET /videos/:slug/stream
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.22 — Endpoint GET /videos/:slug/download
- **Status:** pending
- **Tests:** no tests
- **Observations:** none

### SI-03.23 — Atualizar o contrato OpenAPI e a documentação
- **Status:** pending
- **Tests:** no tests
- **Observations:** none
- **Status:** completed
- **Tests:** 145/145 unit and integration, 52/52 e2e
- **Observations:**
  - The 150 lint errors were fixed with real types instead of `any`; no rule was turned off and no assertion was removed.
  - `migrations.integration-spec.ts` now uses `dropDatabase()`, which also removes the enum types that made it fail on a migrated database.
- **Status:** completed
- **Tests:** 8/8 (env.validation.integration-spec.ts)
- **Observations:**
  - `ioredis` installed on version 5: `typeorm` 0.3 refuses version 6. `library-refs.md` was corrected.
- **Status:** completed
- **Tests:** no tests
- **Observations:**
  - The image tag of MinIO on Docker Hub is no longer published; the Chainguard image is pinned by digest.
- **Status:** completed
- **Tests:** 155/155 (full suite; video.entity.integration-spec.ts, migrations.integration-spec.ts)
- **Observations:**
  - The test suites that list entities by hand now include `Video`, because `Channel` references it.
- **Status:** completed
- **Tests:** 9/9 (storage.module.spec.ts, storage.service.integration-spec.ts)
- **Observations:**
  - `paginateListParts` of the SDK never ends with MinIO, which sends the next marker on the last page too; `listParts` pages by `IsTruncated`.
- **Status:** completed
- **Tests:** 7/7 (queue.module.integration-spec.ts, videos.module.integration-spec.ts, video-processing.queue.integration-spec.ts)
- **Observations:**
  - `@nestjs/bullmq` installed on version 11: version 12 is ESM only and Jest runs the project as CommonJS. `library-refs.md` was corrected.
- **Status:** completed
- **Tests:** 10/10 new (video-slug.spec.ts, channels.service.integration-spec.ts, domain-exception.filter.spec.ts)
- **Observations:** none
- **Status:** completed
- **Tests:** 11/11 (video-uploads.service.spec.ts, video-uploads.service.integration-spec.ts, upload-parts.util.spec.ts)
- **Observations:**
  - The check for a repeated unique value moved from `ChannelsService` to `src/common/database/`, now used by both services.
- **Status:** completed
- **Tests:** 21/21 new (video-uploads.service.spec.ts, video-uploads.service.integration-spec.ts)
- **Observations:** none
- **Status:** completed
- **Tests:** 14/14 new (video-uploads.service.spec.ts, video-uploads.service.integration-spec.ts)
- **Observations:** none
- **Status:** completed
- **Tests:** 12/12 (test/videos-create.e2e-spec.ts)
- **Observations:**
  - The body also refuses control characters: PostgreSQL does not store NUL, and the request would end in a 500.
- **Status:** completed
- **Tests:** 15/15 (test/videos-upload-status.e2e-spec.ts, video-slug.pipe.spec.ts)
- **Observations:**
  - `VideoSlugPipe` was added: an identifier with a NUL character reached PostgreSQL and would end in a 500; a malformed one is now a 404.
- **Status:** completed
- **Tests:** 12/12 (test/videos-upload-part-urls.e2e-spec.ts)
- **Observations:** none
- **Status:** completed
- **Tests:** 11/11 (test/videos-upload-part-urls.e2e-spec.ts)
- **Observations:** none
- **Status:** completed
- **Tests:** 7/7 (test/videos-upload-complete.e2e-spec.ts)
- **Observations:** none
- **Status:** completed
- **Tests:** 29/29 (ffmpeg.service.spec.ts, ffmpeg.service.integration-spec.ts)
- **Observations:**
  - A connection cut halfway also ends in ffprobe as "invalid data"; the service reads the error log to tell the two apart, otherwise a network failure would condemn a good file.
  - A WebM without duration in its header, as some browsers record, is refused as invalid media, as the plan states.
- **Status:** completed
- **Tests:** 10/10 (video-processing.service.spec.ts, video-processing.service.integration-spec.ts)
- **Observations:** none
- **Status:** completed
- **Tests:** 13/13 (video-processing.processor.spec.ts, worker.module.integration-spec.ts)
- **Observations:**
  - The TypeORM connection moved from `AppModule` to `src/database/database.module.ts`, now shared by the API and the worker.
  - If the database is down when the last attempt fails, the video stays in `processing`; completing the upload again enqueues it.
- **Status:** completed
- **Tests:** no tests
- **Observations:**
  - Checked by hand from the host with a real MP4 of 41 MB: with the worker stopped, completing the upload answered 202 and the video was processed when it came back; an invalid file ended in `error`.
  - The worker does not reload on code changes; restart the container.
- **Status:** completed
- **Tests:** 13/13 (video-playback.service.spec.ts, video-playback.service.integration-spec.ts)
- **Observations:** none
- **Status:** completed
- **Tests:** 6/6 (test/videos-details.e2e-spec.ts)
- **Observations:** none
- **Status:** completed
- **Tests:** 7/7 (test/videos-stream.e2e-spec.ts)
- **Observations:** none
- **Status:** completed
- **Tests:** 6/6 (test/videos-download.e2e-spec.ts)
- **Observations:** none
- **Status:** completed
- **Tests:** 16/16 (openapi-export.integration-spec.ts)
- **Observations:**
  - `openapi:export` now runs from the compiled code: through `ts-node` the Swagger plugin does not act, and every request body in `openapi.json` was empty, including the authentication ones.
  - `next-frontend/lib/api/types.gen.ts` was not regenerated: the frontend is outside this phase.
