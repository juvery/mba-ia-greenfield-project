---
kind: phase
name: phase-03-videos
test_specs_aware: true
sources_mtime:
  docs/phases/phase-03-videos/context.md: "2026-12-21T19:51:29-03:00"
  docs/phases/phase-03-videos/library-refs.md: "2026-12-21T19:51:28-03:00"
  docs/decisions/technical-decisions-phase-03-videos.md: "2026-12-21T19:30:39-03:00"
  docs/decisions/technical-decisions-openapi-docs-nestjs.md: "2026-12-21T18:53:16-03:00"
---

# Phase 03 — Upload e Processamento de Vídeos

## Objective

Entregar no backend o upload de vídeos de até 10GB direto para o storage, com pré-cadastro como rascunho, processamento automático em um worker separado (duração, metadados e thumbnail), URL única por vídeo, reprodução via streaming e download.

---

## Step Implementations

### SI-03.1 — Corrigir a base de qualidade herdada

**Description:** Deixar lint, testes de migration e `.env.example` funcionando no código das fases 01 e 02, porque a Definition of Done do repositório exige a suíte inteira e o lint verdes. Vai em commit próprio, sem mudança de comportamento.

**Technical actions:**

1. Corrigir os erros de `npm run lint` nos 11 arquivos das fases 01 e 02 que falham hoje, sem desligar regras no `eslint.config.mjs`
2. Ajustar `src/database/migrations.integration-spec.ts` — partir de um schema vazio, inclusive dos tipos enum, e reaplicar as migrations em `afterAll`, para passar também com o banco já migrado
3. Corrigir a linha `MAIL_FROM` do `.env.example`, que hoje impede o Docker Compose de ler o arquivo
4. Incluir `--runInBand` nos scripts `test` e `test:e2e` do `package.json`, porque as suítes dividem o mesmo banco e hoje rodam em paralelo

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Migrations | Integration: aplicar e desfazer a partir de banco vazio e de banco já migrado | `src/database/migrations.integration-spec.ts` |

**Dependencies:** none

**Acceptance criteria:**

- `npm run lint` termina com código 0
- `npm test` passa duas vezes seguidas no mesmo banco, a segunda com as migrations já aplicadas
- `npm test` e `npm run test:e2e`, sem argumentos extras, executam as suítes em série
- Com `.env` copiado de `.env.example`, `docker compose config` termina com código 0

---

### SI-03.2 — Instalar dependências e criar configurações de storage e fila

**Description:** Adicionar as bibliotecas decididas na fase e as configurações tipadas que os módulos de storage e fila vão ler.

**Technical actions:**

1. Instalar `@nestjs/bullmq`, `bullmq`, `ioredis`, `@aws-sdk/client-s3` e `@aws-sdk/s3-request-presigner` nas versões de `library-refs.md` (per `phase-03-videos/TD-01`, `phase-03-videos/TD-02`)
2. Criar `src/config/storage.config.ts` — `registerAs('storage')` com `S3_ENDPOINT`, `S3_PUBLIC_ENDPOINT`, `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY` e `S3_SECRET_KEY` (per `phase-03-videos/TD-03`)
3. Criar `src/config/queue.config.ts` — `registerAs('queue')` com `REDIS_HOST`, `REDIS_PORT` e `QUEUE_PREFIX` (per `phase-03-videos/TD-01`)
4. Incluir as variáveis em `src/config/env.validation.ts` e `.env.example` — credenciais do storage obrigatórias, demais com padrão — e carregar as duas configurações no `AppModule`
5. Criar `src/test/setup-env.ts` e registrá-lo em `setupFiles` do Jest unitário e e2e — bucket e prefixo de fila próprios dos testes, e endpoint público igual ao interno, porque os testes rodam dentro do contêiner

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `envValidationSchema` | Integration: credenciais obrigatórias e valores padrão | `src/config/env.validation.integration-spec.ts` |

**Dependencies:** SI-03.1 — parte de lint e testes verdes

**Acceptance criteria:**

- A aplicação não sobe sem `S3_ACCESS_KEY` ou `S3_SECRET_KEY`, e o erro cita a variável ausente
- Com o `.env` copiado de `.env.example`, a validação das variáveis passa
- `npx tsc --noEmit` termina com código 0

---

### SI-03.3 — Adicionar Redis, storage e FFmpeg ao Docker Compose

**Description:** Subir a fila e o object storage junto do backend e incluir o FFmpeg na imagem usada pela API e pelo worker.

**Technical actions:**

1. Adicionar o serviço `redis` em `compose.yaml` — `redis:8-alpine`, `maxmemory-policy noeviction`, AOF, volume e healthcheck (per `phase-03-videos/TD-01`)
2. Adicionar o serviço `storage` — `cgr.dev/chainguard/minio` fixado por digest, volume, healthcheck, porta 9000 e `MINIO_API_STALE_UPLOADS_EXPIRY=168h` (per `phase-03-videos/TD-02`, `phase-03-videos/TD-03`)
3. Adicionar o serviço de execução única `storage-init` — cria o bucket privado da aplicação e o dos testes, e pode rodar de novo sem erro (per `phase-03-videos/TD-03`)
4. Fazer `nestjs-api` depender de `redis` saudável e de `storage-init` concluído
5. Instalar `ffmpeg` no `Dockerfile.dev` (per `phase-03-videos/TD-05`)

**Tests:** _(empty — infraestrutura; verificada pelos critérios abaixo e usada por todos os testes de integração da fase)_

**Dependencies:** SI-03.2 — as variáveis precisam existir

**Acceptance criteria:**

- Em um clone limpo com `.env` copiado do exemplo, `docker compose up -d --build` termina com `db`, `redis` e `storage` saudáveis e `storage-init` com código 0
- Um segundo `docker compose up -d` mantém os objetos já gravados e termina sem erro
- `docker compose exec redis redis-cli config get maxmemory-policy` devolve `noeviction`
- `docker compose exec nestjs-api ffprobe -version` termina com código 0
- Uma leitura sem assinatura de um objeto do bucket em `http://localhost:9000` recebe `403`

---

### SI-03.4 — Criar a entidade Video e a migration

**Description:** Criar a tabela `videos` ligada ao canal, com o ciclo de status e a identidade pública do vídeo.

**Technical actions:**

1. Criar `src/videos/entities/video.entity.ts` — colunas, enum de status e índices de `### Data Model` (per `phase-03-videos/TD-03`, `phase-03-videos/TD-06`, `phase-03-videos/TD-08`)
2. Adicionar a relação `videos` em `src/channels/entities/channel.entity.ts`
3. Criar `src/videos/videos.module.ts` com `TypeOrmModule.forFeature([Video])` e registrá-lo no `AppModule`
4. Gerar a migration `CreateVideos` pelo TypeORM CLI
5. Incluir `videos` em `cleanAllTables` de `src/test/create-test-data-source.ts`, antes de `channels`, e a nova migration em `migrations.integration-spec.ts`

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `Video` | Integration: `slug` único, FK do canal, status padrão, `size_bytes` como `number`, `upload_id` fora da consulta padrão | `src/videos/entities/video.entity.integration-spec.ts` |
| Migrations | Integration: criar e desfazer `videos` e o enum | `src/database/migrations.integration-spec.ts` |

**Dependencies:** SI-03.1 — o teste de migrations precisa estar confiável

**Acceptance criteria:**

- `npm run migration:run` cria a tabela `videos` com as colunas, os índices e a FK de `### Data Model`
- `npm run migration:revert` remove a tabela e o tipo enum
- Gerar outra migration logo depois não encontra diferença de schema
- Um vídeo gravado sem status fica em `draft`
- Dois vídeos com o mesmo `slug` são recusados pelo banco

---

### SI-03.5 — Criar o StorageService

**Description:** Concentrar o acesso ao object storage em um serviço, com um cliente para uso interno e outro só para assinar URLs entregues a clientes.

**Technical actions:**

1. Criar `src/storage/storage.module.ts` com os dois clientes S3 — endpoint interno e endpoint público (per `phase-03-videos/TD-03`)
2. Criar `src/storage/storage.service.ts` com as operações de multipart — iniciar, listar partes com paginação, concluir e abortar (per `phase-03-videos/TD-02`)
3. Implementar a assinatura de URL de parte com `Content-Length` obrigatório (per `phase-03-videos/TD-02`)
4. Implementar consulta de tamanho e gravação de objeto, e assinatura de leitura interna e pública, com tipo e `Content-Disposition` opcionais (per `phase-03-videos/TD-05`, `phase-03-videos/TD-07`)
5. Lançar um erro próprio quando o multipart não existe mais, e devolver `null` no tamanho de um objeto inexistente

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `StorageModule` | Unit: compilação do módulo | `src/storage/storage.module.spec.ts` |
| `StorageService` | Integration: multipart, URLs assinadas e objetos no storage do Compose | `src/storage/storage.service.integration-spec.ts` |

**Dependencies:** SI-03.2 — configuração; SI-03.3 — storage no ar

**Acceptance criteria:**

- Um arquivo enviado em duas partes por URLs assinadas e concluído fica no bucket com o tamanho original
- `PUT` de uma parte com tamanho diferente do assinado recebe `403`
- `GET` com `Range: bytes=0-99` em uma URL de leitura assinada recebe `206` com 100 bytes
- A URL de download responde com `Content-Disposition: attachment` e o nome original, inclusive com acentos
- As URLs públicas usam o host de `S3_PUBLIC_ENDPOINT` e as internas o de `S3_ENDPOINT`

---

### SI-03.6 — Criar a fila de processamento

**Description:** Configurar a fila e o produtor que a API usa para pedir o processamento, sem registrar o consumidor na API.

**Technical actions:**

1. Criar `src/queue/queue.module.ts` — `BullModule.forRootAsync` com a conexão e o prefixo de `queue.config.ts` (per `phase-03-videos/TD-01`)
2. Criar `src/videos/video-processing.constants.ts` — nomes da fila e do job, tentativas e espera de `### Events/Messages` (per `phase-03-videos/TD-08`)
3. Criar `src/videos/video-processing.queue.ts` — `VideoProcessingQueue.enqueue(videoId)` com `jobId` igual ao `video_id` e remoção do job ao terminar (per `phase-03-videos/TD-08`)
4. Registrar a fila `video-processing` no `VideosModule` (per `phase-03-videos/TD-04`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `QueueModule` | Integration: compilação do módulo com o Redis do Compose | `src/queue/queue.module.integration-spec.ts` |
| `VideosModule` | Integration: compilação do módulo sem registrar consumidor | `src/videos/videos.module.integration-spec.ts` |
| `VideoProcessingQueue` | Integration: conteúdo e opções do job no Redis do Compose | `src/videos/video-processing.queue.integration-spec.ts` |

**Dependencies:** SI-03.3 — Redis no ar; SI-03.4 — `VideosModule`

**Acceptance criteria:**

- Enfileirar um vídeo cria um job com `{ "video_id": "<uuid>" }`, 3 tentativas e espera exponencial a partir de 5 segundos
- Enfileirar o mesmo vídeo duas vezes deixa um único job na fila
- Depois que o job termina e é removido, o mesmo vídeo pode ser enfileirado de novo
- Com o Redis fora do ar, o enfileiramento falha com erro em vez de esperar sem limite

---

### SI-03.7 — Criar as regras de identidade, posse e erros de vídeo

**Description:** Preparar as peças que os serviços de vídeo compartilham: identificador público, limites do upload, canal do usuário e exceções de domínio.

**Technical actions:**

1. Criar `src/videos/video-slug.ts` — 8 bytes de `node:crypto` em base64url, 11 caracteres (per `phase-03-videos/TD-06`)
2. Criar `src/videos/videos.constants.ts` — tamanho máximo, tamanho da parte, tipos aceitos e validades (per `phase-03-videos/TD-02`, `phase-03-videos/TD-05`, `phase-03-videos/TD-07`)
3. Adicionar `findByUserId` em `src/channels/channels.service.ts`
4. Adicionar em `src/common/exceptions/domain.exception.ts` as exceções de `### Error Catalog`

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `generateVideoSlug` | Unit: tamanho, alfabeto e ausência de repetição em amostra | `src/videos/video-slug.spec.ts` |
| `ChannelsService.findByUserId` | Integration: canal do usuário e usuário sem canal | `src/channels/channels.service.integration-spec.ts` |
| `DomainExceptionFilter` | Unit: status e código das novas exceções | `src/common/filters/domain-exception.filter.spec.ts` |

**Dependencies:** SI-03.4 — entidade `Video`

**Acceptance criteria:**

- Todo identificador gerado tem 11 caracteres do conjunto `[A-Za-z0-9_-]`
- Cada código de `### Error Catalog` responde com o status HTTP da tabela, no envelope `{ statusCode, error, message }`
- A busca do canal pelo usuário devolve o canal criado no cadastro

---

### SI-03.8 — Implementar o início do upload

**Description:** Pré-cadastrar o vídeo como rascunho e abrir o multipart no storage no momento em que o upload começa.

**Technical actions:**

1. Criar `src/videos/video-uploads.service.ts` — `start(userId, dados)` localiza o canal do usuário e gera o id do vídeo (per `phase-03-videos/TD-02`)
2. Abrir o multipart em `videos/{id}/original` com o tipo declarado (per `phase-03-videos/TD-03`)
3. Gravar o vídeo em `draft`, com nova tentativa quando o `slug` colidir (per `phase-03-videos/TD-06`, `phase-03-videos/TD-08`)
4. Abortar o multipart quando a gravação no banco falhar
5. Calcular `part_count` e `upload_expires_at` (per `phase-03-videos/TD-02`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoUploadsService.start` | Unit: colisão de `slug`, compensação e cálculo de partes | `src/videos/video-uploads.service.spec.ts` |
| `VideoUploadsService.start` | Integration: rascunho no banco e multipart aberto no storage | `src/videos/video-uploads.service.integration-spec.ts` |

**Dependencies:** SI-03.5 — storage; SI-03.7 — identidade e exceções

**Acceptance criteria:**

- Iniciar um upload grava um vídeo em `draft`, ligado ao canal do usuário, antes de qualquer byte ser enviado
- Um arquivo de 10 GiB resulta em 160 partes; um de 64 MiB + 1 byte resulta em 2
- Sem título informado, o vídeo recebe o nome do arquivo sem a extensão
- Uma colisão de `slug` gera outro identificador e o início do upload termina com sucesso
- Se a gravação no banco falhar, não sobra multipart aberto no storage

---

### SI-03.9 — Implementar a retomada do upload

**Description:** Informar o que já chegou ao storage e assinar as partes pedidas, para continuar o envio depois de uma queda de conexão.

**Technical actions:**

1. Criar no `VideoUploadsService` a busca do vídeo por `slug` com conferência do dono e do status `draft`
2. Implementar `getUpload` — partes recebidas segundo o storage (per `phase-03-videos/TD-02`)
3. Implementar `signParts` — uma URL por parte pedida, com o tamanho exato e validade de 1 hora (per `phase-03-videos/TD-02`)
4. Devolver `UPLOAD_EXPIRED` para rascunho iniciado há mais de 7 dias ou multipart que o storage já descartou (per `phase-03-videos/TD-02`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoUploadsService` | Unit: dono, status, limites de parte e tamanho da última parte | `src/videos/video-uploads.service.spec.ts` |
| `VideoUploadsService` | Integration: retomar um upload parcial no storage do Compose | `src/videos/video-uploads.service.integration-spec.ts` |

**Dependencies:** SI-03.8 — início do upload

**Acceptance criteria:**

- Depois de enviar só a parte 1 de 2, a consulta lista apenas a parte 1 com o seu tamanho
- Enviar a parte que falta com uma URL nova completa o conjunto, sem reenviar a parte 1
- A URL da última parte só aceita o tamanho restante do arquivo
- Usuário de outro canal recebe `NOT_VIDEO_OWNER`, e um vídeo fora de `draft` devolve `UPLOAD_ALREADY_COMPLETED`
- Um rascunho iniciado há mais de 7 dias devolve `UPLOAD_EXPIRED`, mesmo com as partes ainda no storage
- Um multipart descartado pelo storage devolve `UPLOAD_EXPIRED`

---

### SI-03.10 — Implementar a conclusão do upload

**Description:** Conferir as partes, montar o arquivo, passar o vídeo para `processing` e enfileirar o trabalho, de forma que a chamada possa ser repetida.

**Technical actions:**

1. Implementar `complete` no `VideoUploadsService` — conferir quantidade, tamanho de cada parte e soma (per `phase-03-videos/TD-02`)
2. Concluir o multipart e conferir o tamanho do objeto final (per `phase-03-videos/TD-02`)
3. Aceitar como concluído o arquivo final já montado quando o multipart não existir mais, para cobrir uma queda entre o storage e o banco (per `phase-03-videos/TD-08`)
4. Mudar `draft` para `processing` com atualização condicionada ao status atual e depois enfileirar (per `phase-03-videos/TD-08`)
5. Repetir apenas o enfileiramento quando o vídeo já estiver em `processing` (per `phase-03-videos/TD-08`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoUploadsService.complete` | Unit: ordem das operações, repetição e falhas | `src/videos/video-uploads.service.spec.ts` |
| `VideoUploadsService.complete` | Integration: arquivo montado, status no banco e job na fila | `src/videos/video-uploads.service.integration-spec.ts` |

**Dependencies:** SI-03.6 — fila; SI-03.9 — conferência das partes

**Acceptance criteria:**

- Concluir com todas as partes deixa o objeto no bucket, o vídeo em `processing` e um job na fila
- Concluir com parte faltando devolve `UPLOAD_INCOMPLETE` e o vídeo continua em `draft`
- Se o enfileiramento falhar, repetir a conclusão coloca o job na fila
- Duas conclusões ao mesmo tempo deixam um único job e nenhuma muda o vídeo para `error`
- Concluir um vídeo em `ready` ou `error` devolve `UPLOAD_ALREADY_COMPLETED`

---

### SI-03.11 — Endpoint POST /videos

**Route:** POST /videos
**Test Specs:** see `nestjs-project/specs/videos-create.plan.md`
**Authorization:** Authenticated

**Description:** Expor o início do upload para o usuário autenticado.

**Technical actions:**

1. Criar `src/videos/videos.controller.ts` com `@SkipThrottle()` e o método de criação (per `phase-03-videos/TD-02`)
2. Criar `src/videos/dto/create-video.dto.ts` com as validações de `### API Contracts` (per `phase-03-videos/TD-02`, `phase-03-videos/TD-05`)
3. Criar o DTO de resposta e a documentação OpenAPI do endpoint

**Tests:** _(empty — cenários E2E em Test Specs; regras cobertas no SI-03.8)_

**Dependencies:** SI-03.8 — início do upload

**Acceptance criteria:**

- `POST /videos` com dados válidos retorna `201` com `slug`, `status: "draft"`, `part_size_bytes`, `part_count` e `upload_expires_at`
- `POST /videos` com `size_bytes: 10737418241` retorna `400` com `error: "VALIDATION_ERROR"`
- `POST /videos` com `content_type: "video/x-matroska"` retorna `400` com `error: "VALIDATION_ERROR"`
- `POST /videos` sem token retorna `401`
- 11 chamadas válidas no mesmo minuto não recebem `429`
- `POST /videos` sem `filename`, com `filename` só de espaços, com `size_bytes: 0` ou com campo desconhecido retorna `400` com `error: "VALIDATION_ERROR"`

---

### SI-03.12 — Endpoint GET /videos/:slug/upload

**Route:** GET /videos/:slug/upload
**Test Specs:** see `nestjs-project/specs/videos-upload-status.plan.md`
**Authorization:** Owner

**Description:** Expor o andamento do upload para que o cliente saiba quais partes faltam.

**Technical actions:**

1. Adicionar o método no `VideosController` (per `phase-03-videos/TD-02`)
2. Criar o DTO de resposta e a documentação OpenAPI do endpoint

**Tests:** _(empty — cenários E2E em Test Specs; regras cobertas no SI-03.9)_

**Dependencies:** SI-03.9 — retomada; SI-03.11 — controller

**Acceptance criteria:**

- `GET /videos/:slug/upload` do dono retorna `200` com `uploaded_parts` igual às partes já enviadas
- A mesma chamada por usuário de outro canal retorna `403` com `error: "NOT_VIDEO_OWNER"`
- Com `slug` inexistente retorna `404` com `error: "VIDEO_NOT_FOUND"`
- Com o vídeo em `processing` retorna `409` com `error: "UPLOAD_ALREADY_COMPLETED"`
- Com o prazo de 7 dias vencido retorna `410` com `error: "UPLOAD_EXPIRED"`
- Sem token retorna `401`

---

### SI-03.13 — Endpoint POST /videos/:slug/upload/part-urls

**Route:** POST /videos/:slug/upload/part-urls
**Test Specs:** see `nestjs-project/specs/videos-upload-part-urls.plan.md`
**Authorization:** Owner

**Description:** Expor a assinatura em lote das URLs de envio, para que nenhum byte do vídeo passe pela API.

**Technical actions:**

1. Adicionar o método no `VideosController`, com resposta `200` (per `phase-03-videos/TD-02`)
2. Criar `src/videos/dto/create-part-urls.dto.ts` com as validações de `### API Contracts`
3. Criar o DTO de resposta e a documentação OpenAPI do endpoint

**Tests:** _(empty — cenários E2E em Test Specs; regras cobertas no SI-03.9)_

**Dependencies:** SI-03.9 — retomada; SI-03.11 — controller

**Acceptance criteria:**

- `POST /videos/:slug/upload/part-urls` com `{ "part_numbers": [1] }` retorna `200` com uma URL que aceita o `PUT` da parte direto no storage
- Com `part_numbers` vazio ou repetido retorna `400` com `error: "VALIDATION_ERROR"`
- Com parte acima do `part_count` retorna `400` com `error: "INVALID_PART_NUMBER"`
- Chamada por usuário de outro canal retorna `403` com `error: "NOT_VIDEO_OWNER"`
- `slug` inexistente retorna `404`, vídeo em `processing` retorna `409` e prazo vencido retorna `410`, com os códigos de `### Error Catalog`
- Sem token retorna `401`

---

### SI-03.14 — Endpoint POST /videos/:slug/upload/complete

**Route:** POST /videos/:slug/upload/complete
**Test Specs:** see `nestjs-project/specs/videos-upload-complete.plan.md`
**Authorization:** Owner

**Description:** Expor a conclusão do upload, que responde logo e deixa o processamento para o worker.

**Technical actions:**

1. Adicionar o método no `VideosController`, com resposta `202` (per `phase-03-videos/TD-08`)
2. Criar o DTO de resposta e a documentação OpenAPI do endpoint

**Tests:** _(empty — cenários E2E em Test Specs; regras cobertas no SI-03.10)_

**Dependencies:** SI-03.10 — conclusão; SI-03.13 — envio das partes

**Acceptance criteria:**

- `POST /videos/:slug/upload/complete` com todas as partes enviadas retorna `202` com `status: "processing"`
- Repetir a chamada em seguida retorna `202` de novo
- Com parte faltando retorna `409` com `error: "UPLOAD_INCOMPLETE"`
- Chamada por usuário de outro canal retorna `403` com `error: "NOT_VIDEO_OWNER"`
- Com o vídeo em `ready` retorna `409` com `error: "UPLOAD_ALREADY_COMPLETED"`
- `slug` inexistente retorna `404` e prazo vencido retorna `410`, com os códigos de `### Error Catalog`
- Sem token retorna `401`

---

### SI-03.15 — Criar o FfmpegService

**Description:** Extrair duração, metadados e um quadro do vídeo com os binários do FFmpeg, lendo do storage só o necessário.

**Technical actions:**

1. Criar `src/videos/processing/ffmpeg.service.ts` — execução por `spawn` sem shell, com tempo limite e limite de saída (per `phase-03-videos/TD-05`)
2. Implementar `probe(url)` — ffprobe com whitelist de protocolos e formatos, devolvendo duração e o formato de `metadata` de `### Data Model` (per `phase-03-videos/TD-05`)
3. Recusar contêiner fora de MP4, MOV e WebM, vídeo Matroska sem VP8, VP9 ou AV1, e arquivo sem faixa de vídeo ou sem duração (per `phase-03-videos/TD-05`)
4. Implementar `extractThumbnail(url)` — um quadro do início do vídeo em JPEG (per `phase-03-videos/TD-05`)
5. Distinguir mídia inválida de falha de execução, como tempo esgotado ou storage indisponível (per `phase-03-videos/TD-08`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `FfmpegService` | Unit: leitura da saída do ffprobe e classificação de erros | `src/videos/processing/ffmpeg.service.spec.ts` |
| `FfmpegService` | Integration: vídeos gerados no teste e lidos por URL assinada | `src/videos/processing/ffmpeg.service.integration-spec.ts` |

**Dependencies:** SI-03.3 — binários na imagem; SI-03.5 — URL de leitura interna

**Acceptance criteria:**

- Um MP4 de 2 segundos em 320x240 devolve duração próxima de 2, largura 320, altura 240 e o codec de vídeo
- Um WebM em VP9 é aceito e um MKV em H.264 é recusado como mídia inválida
- Um arquivo de texto e uma playlist HLS com extensão `.mp4` são recusados como mídia inválida
- A thumbnail de um vídeo de menos de 1 segundo também é gerada, em JPEG
- Storage inacessível gera falha de execução, e não mídia inválida

---

### SI-03.16 — Implementar o processamento do vídeo

**Description:** Ligar extração, gravação da thumbnail e mudança de status em uma operação que pode ser repetida sem efeito colateral.

**Technical actions:**

1. Criar `src/videos/processing/video-processing.service.ts` — `process(videoId)` só age em vídeo `processing` (per `phase-03-videos/TD-08`)
2. Extrair metadados e thumbnail pela URL interna assinada (per `phase-03-videos/TD-05`)
3. Gravar `videos/{id}/thumbnail.jpg` no storage (per `phase-03-videos/TD-03`)
4. Gravar duração, metadados, chave da thumbnail e `ready` em uma única atualização condicionada ao status (per `phase-03-videos/TD-08`)
5. Implementar `markAsFailed(videoId, motivo)` — `error` com `failure_reason`, só a partir de `processing` (per `phase-03-videos/TD-08`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoProcessingService` | Unit: idempotência e condições de status | `src/videos/processing/video-processing.service.spec.ts` |
| `VideoProcessingService` | Integration: banco, storage e FFmpeg reais | `src/videos/processing/video-processing.service.integration-spec.ts` |

**Dependencies:** SI-03.4 — entidade; SI-03.15 — FFmpeg

**Acceptance criteria:**

- Um vídeo válido em `processing` termina em `ready` com `duration_seconds`, `metadata` e `thumbnail_key` preenchidos
- O objeto em `videos/{id}/thumbnail.jpg` existe e é um JPEG
- Processar de novo um vídeo em `ready` não altera a linha no banco
- Marcar falha em um vídeo `ready` não muda o status

---

### SI-03.17 — Criar o consumidor da fila

**Description:** Consumir os jobs no worker e aplicar a política de tentativas e de falha definitiva.

**Technical actions:**

1. Criar `src/videos/processing/video-processing.processor.ts` — `@Processor('video-processing')` que delega ao `VideoProcessingService` (per `phase-03-videos/TD-01`)
2. Converter mídia inválida em `UnrecoverableError`, sem novas tentativas (per `phase-03-videos/TD-08`)
3. Marcar `error` no evento `failed` só quando a falha for definitiva, inclusive por job travado além do limite (per `phase-03-videos/TD-08`)
4. Criar `src/worker.module.ts` — configuração, banco com as entidades relacionadas a `Video`, storage, fila e consumidor, sem HTTP (per `phase-03-videos/TD-04`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoProcessingProcessor` | Unit: conversão de erros e decisão de falha definitiva | `src/videos/processing/video-processing.processor.spec.ts` |
| `WorkerModule` | Integration: job na fila até `ready` e até `error`, com serviços reais | `src/worker.module.integration-spec.ts` |

**Dependencies:** SI-03.6 — fila; SI-03.16 — processamento

**Acceptance criteria:**

- Um job enfileirado para um vídeo válido leva o status de `processing` a `ready`
- Mídia inválida leva a `error` com `failure_reason` igual a `INVALID_MEDIA` após uma única tentativa
- Falha de execução em duas tentativas seguida de sucesso termina em `ready`
- Falha de execução nas 3 tentativas termina em `error` com `failure_reason` igual a `PROCESSING_FAILED`
- Com só a API no ar, um job enfileirado permanece aguardando

---

### SI-03.18 — Subir o worker no Docker Compose

**Description:** Executar o consumidor em um contêiner separado da API, com o mesmo código.

**Technical actions:**

1. Criar `src/worker.ts` — `NestFactory.createApplicationContext(WorkerModule)` com encerramento gracioso (per `phase-03-videos/TD-04`)
2. Adicionar os scripts `start:worker:dev`, por `ts-node`, e `start:worker:prod`, por `dist`, no `package.json`
3. Adicionar o serviço `video-worker` em `compose.yaml` — mesma imagem e volume da API, comando do worker, dependência de `db`, `redis` e `storage-init`, e reinício automático (per `phase-03-videos/TD-04`)

**Tests:** _(empty — ponto de entrada e Compose; o comportamento é testado no SI-03.17)_

**Dependencies:** SI-03.17 — consumidor

**Acceptance criteria:**

- Em um clone limpo, depois de instalar dependências e aplicar migrations como no `README.md`, `video-worker` passa a consumir a fila sem reinício manual
- Um vídeo real enviado pela API em execução chega a `ready` sem nenhum comando manual
- Com `video-worker` parado, a conclusão do upload ainda responde `202`; ao voltar, ele processa o vídeo pendente
- `docker compose stop video-worker` encerra o processo antes do tempo limite do Docker

---

### SI-03.19 — Implementar o acesso público ao vídeo

**Description:** Reunir as regras de leitura, streaming e download por link em um serviço.

**Technical actions:**

1. Criar `src/videos/video-playback.service.ts` — `getDetails(slug)` com título e status sempre, e os demais campos só em `ready` (per `phase-03-videos/TD-09`)
2. Implementar `getStreamUrl(slug)` — URL pública assinada por 6 horas (per `phase-03-videos/TD-07`)
3. Implementar `getDownloadUrl(slug)` — a mesma URL com `Content-Disposition: attachment` e o nome original (per `phase-03-videos/TD-07`)
4. Recusar streaming e download fora de `ready` (per `phase-03-videos/TD-09`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| `VideoPlaybackService` | Unit: campos por status e recusas | `src/videos/video-playback.service.spec.ts` |
| `VideoPlaybackService` | Integration: URLs lidas no storage do Compose | `src/videos/video-playback.service.integration-spec.ts` |

**Dependencies:** SI-03.5 — URLs assinadas; SI-03.7 — exceções

**Acceptance criteria:**

- Em `ready`, os detalhes trazem duração, metadados e uma URL de thumbnail que devolve a imagem
- Em `draft`, `processing` e `error`, os detalhes trazem só `slug`, `title` e `status`, com os demais campos `null`
- A URL de streaming atende `Range` com `206`
- A URL de download traz o nome original do arquivo
- Fora de `ready`, streaming e download devolvem `VIDEO_NOT_READY`

---

### SI-03.20 — Endpoint GET /videos/:slug

**Route:** GET /videos/:slug
**Test Specs:** see `nestjs-project/specs/videos-details.plan.md`
**Authorization:** Anonymous

**Description:** Expor o endereço único do vídeo, que também serve para acompanhar o processamento.

**Technical actions:**

1. Adicionar o método no `VideosController` com `@Public()` (per `phase-03-videos/TD-09`)
2. Criar o DTO de resposta e a documentação OpenAPI do endpoint

**Tests:** _(empty — cenários E2E em Test Specs; regras cobertas no SI-03.19)_

**Dependencies:** SI-03.11 — controller; SI-03.19 — acesso público

**Acceptance criteria:**

- `GET /videos/:slug` sem token, com o vídeo em `ready`, retorna `200` com duração, metadados e `thumbnail_url`
- Com o vídeo em `processing` retorna `200` com `status: "processing"` e os demais campos `null`
- Com `slug` inexistente retorna `404` com `error: "VIDEO_NOT_FOUND"`
- A resposta não traz `id`, chaves do storage, `upload_id` nem `failure_reason`

---

### SI-03.21 — Endpoint GET /videos/:slug/stream

**Route:** GET /videos/:slug/stream
**Test Specs:** see `nestjs-project/specs/videos-stream.plan.md`
**Authorization:** Anonymous

**Description:** Expor a reprodução por redirecionamento, sem download completo e sem tráfego de vídeo pela API.

**Technical actions:**

1. Adicionar o método no `VideosController` com `@Public()`, resposta `302` e `Cache-Control: no-store` (per `phase-03-videos/TD-07`)
2. Documentar o redirecionamento no OpenAPI

**Tests:** _(empty — cenários E2E em Test Specs; regras cobertas no SI-03.19)_

**Dependencies:** SI-03.20 — rota pública do vídeo

**Acceptance criteria:**

- `GET /videos/:slug/stream` com o vídeo em `ready` retorna `302` com `Location` no storage e `Cache-Control: no-store`
- Seguir o redirecionamento com `Range: bytes=0-99` retorna `206` com 100 bytes
- Com o vídeo em `processing` retorna `409` com `error: "VIDEO_NOT_READY"`
- Com `slug` inexistente retorna `404` com `error: "VIDEO_NOT_FOUND"`
- 11 chamadas no mesmo minuto não recebem `429`

---

### SI-03.22 — Endpoint GET /videos/:slug/download

**Route:** GET /videos/:slug/download
**Test Specs:** see `nestjs-project/specs/videos-download.plan.md`
**Authorization:** Anonymous

**Description:** Expor o download do arquivo original.

**Technical actions:**

1. Adicionar o método no `VideosController` com `@Public()`, resposta `302` e `Cache-Control: no-store` (per `phase-03-videos/TD-07`)
2. Documentar o redirecionamento no OpenAPI

**Tests:** _(empty — cenários E2E em Test Specs; regras cobertas no SI-03.19)_

**Dependencies:** SI-03.20 — rota pública do vídeo

**Acceptance criteria:**

- `GET /videos/:slug/download` com o vídeo em `ready` retorna `302` com `Location` no storage
- Seguir o redirecionamento retorna o arquivo completo, idêntico ao enviado, com `Content-Disposition: attachment` e o nome original
- Com o vídeo em `draft` retorna `409` com `error: "VIDEO_NOT_READY"`
- Com `slug` inexistente retorna `404` com `error: "VIDEO_NOT_FOUND"`

---

### SI-03.23 — Atualizar o contrato OpenAPI e a documentação

**Description:** Deixar contrato, instruções dos agentes e documentação iguais ao que foi construído na fase.

**Technical actions:**

1. Regenerar `nestjs-project/openapi.json` com `npm run openapi:export` e cobrir as rotas de vídeo no teste do contrato
2. Atualizar `nestjs-project/CLAUDE.md` — seção de vídeos, serviços do Compose, comandos do worker, ambiente dos testes e trecho sobre execução em série
3. Atualizar o `CLAUDE.md` da raiz — fila, storage, worker e seção de vídeos (per `phase-03-videos/TD-01`, `phase-03-videos/TD-04`)
4. Atualizar `docs/diagrams/software-arch.mermaid` e `README.md` — fila em BullMQ e Redis, e envio direto do cliente ao storage (per `phase-03-videos/TD-01`, `phase-03-videos/TD-02`)
5. Atualizar `testing-guide-nestjs-project` — storage real nos testes, no lugar do sistema de arquivos (per `phase-03-videos/TD-03`)

**Tests:**

| Artifact | Layer | Test file |
|----------|-------|-----------|
| Contrato OpenAPI | Integration: as sete rotas de vídeo e a autenticação exigida em cada uma | `src/openapi-export.integration-spec.ts` |

**Dependencies:** SI-03.12, SI-03.14, SI-03.18, SI-03.21, SI-03.22 — documentar o que já existe

**Acceptance criteria:**

- `npm run openapi:export` não gera diferença em relação ao `openapi.json` versionado
- `openapi.json` traz as sete rotas de `### API Contracts`, com `access-token` só nas quatro protegidas
- Todo arquivo, comando, serviço e variável citado nas seções de vídeos dos dois `CLAUDE.md` existe no repositório
- Seguir o `README.md` em um clone limpo leva um vídeo de teste até `ready`

---

## Technical Specifications

### Data Model

#### Video

Tabela `videos` (per `phase-03-videos/TD-02`, `phase-03-videos/TD-03`, `phase-03-videos/TD-05`, `phase-03-videos/TD-06`, `phase-03-videos/TD-08`).

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| id | uuid | PK, generated | Usado nas chaves do storage e como identificador do job; não aparece na API |
| slug | varchar(11) | unique, not null | Identificador público da URL |
| channel_id | uuid | FK → channels.id, not null | Canal dono do vídeo |
| title | varchar(255) | not null | Quando não informado, é o nome do arquivo sem extensão |
| status | enum(`draft`, `processing`, `ready`, `error`) | not null, default `draft` | |
| original_filename | varchar(255) | not null | Nome usado no download |
| content_type | varchar(50) | not null | Um dos tipos aceitos |
| size_bytes | bigint | not null | Tamanho declarado, conferido na conclusão; exposto como `number` no código |
| video_key | varchar(255) | not null | `videos/{id}/original` |
| thumbnail_key | varchar(255) | nullable | `videos/{id}/thumbnail.jpg`, preenchido pelo worker |
| upload_id | varchar(1024) | not null, `select: false` | Identificador do multipart no storage |
| duration_seconds | double precision | nullable | Preenchido pelo worker |
| metadata | jsonb | nullable | Ver formato abaixo |
| failure_reason | varchar(50) | nullable | `INVALID_MEDIA` ou `PROCESSING_FAILED`, só com status `error` |
| created_at | timestamp | not null, auto-generated | Também marca o início do upload |
| updated_at | timestamp | not null, auto-generated | |

**Relations:** `Channel` has many `Video` (one-to-many); `Video` belongs to `Channel` (lado dono, `channel_id`)
**Indexes:** unique em `slug`; índice em `channel_id`

**Formato de `metadata`:**

```json
{
  "container": "mov,mp4,m4a,3gp,3g2,mj2",
  "width": 1920,
  "height": 1080,
  "video_codec": "h264",
  "audio_codec": "aac",
  "frame_rate": 29.97,
  "bit_rate": 4500000
}
```

`width` e `height` são as dimensões de exibição: um vídeo gravado com rotação de 90 ou 270 graus tem os dois trocados em relação à faixa. `audio_codec`, `frame_rate` e `bit_rate` são `null` quando o arquivo não os informa.

**Transições de status** (per `phase-03-videos/TD-08`):

| De | Para | Quando |
|----|------|--------|
| — | `draft` | `POST /videos` |
| `draft` | `processing` | Upload concluído e conferido |
| `processing` | `ready` | Metadados e thumbnail gravados |
| `processing` | `error` | Mídia inválida, ou última das 3 tentativas falhou |

### API Contracts

Todos os endpoints usam o `slug` na URL. Respostas de erro seguem o envelope `{ statusCode, error, message }`, exceto o `401` do guard global, que vem sem `error`. O `VideosController` é isento do limite de requisições (per `phase-03-videos/TD-02`).

#### POST /videos (SI-03.11)

Cria o rascunho e inicia o upload.

**Request headers:**
- Authorization: Bearer {access_token}
- Content-Type: application/json

**Request body:**
- filename: string, required — 1 a 255 caracteres, não só espaços
- content_type: string, required — `video/mp4`, `video/quicktime` ou `video/webm`
- size_bytes: integer, required — de 1 a 10737418240 (10 GiB)
- title: string, optional — 1 a 255 caracteres

**Response 201:**
- slug: string (11 caracteres)
- title: string
- status: `"draft"`
- part_size_bytes: integer — 67108864 (64 MiB)
- part_count: integer — de 1 a 160
- upload_expires_at: string (ISO 8601) — 7 dias após a criação

**Error responses:**
- 400 VALIDATION_ERROR: corpo inválido, tipo não aceito ou tamanho acima do limite
- 401: token ausente ou inválido

---

#### GET /videos/:slug/upload (SI-03.12)

Informa o que já foi enviado, para retomar o upload.

**Request headers:**
- Authorization: Bearer {access_token}

**Response 200:**
- part_size_bytes: integer
- part_count: integer
- uploaded_parts: array de `{ part_number: integer, size_bytes: integer }`
- upload_expires_at: string (ISO 8601)

**Error responses:**
- 401: token ausente ou inválido
- 403 NOT_VIDEO_OWNER: o vídeo é de outro canal
- 404 VIDEO_NOT_FOUND: slug inexistente
- 409 UPLOAD_ALREADY_COMPLETED: o vídeo não está em `draft`
- 410 UPLOAD_EXPIRED: o prazo de 7 dias passou ou o storage já descartou o upload

---

#### POST /videos/:slug/upload/part-urls (SI-03.13)

Assina as URLs das partes pedidas. O cliente envia cada parte com `PUT` direto ao storage.

**Request headers:**
- Authorization: Bearer {access_token}
- Content-Type: application/json

**Request body:**
- part_numbers: array de integer, required — de 1 a 160 itens, sem repetição, cada um entre 1 e 160

**Response 200:**
- parts: array de `{ part_number: integer, url: string, size_bytes: integer }`
- urls_expire_at: string (ISO 8601) — 1 hora após a resposta

**Error responses:**
- 400 VALIDATION_ERROR: lista vazia, repetida ou fora do intervalo
- 400 INVALID_PART_NUMBER: parte maior que o `part_count` do vídeo
- 401: token ausente ou inválido
- 403 NOT_VIDEO_OWNER: o vídeo é de outro canal
- 404 VIDEO_NOT_FOUND: slug inexistente
- 409 UPLOAD_ALREADY_COMPLETED: o vídeo não está em `draft`
- 410 UPLOAD_EXPIRED: o prazo de 7 dias passou ou o storage já descartou o upload

---

#### POST /videos/:slug/upload/complete (SI-03.14)

Confere as partes, monta o arquivo e enfileira o processamento. Pode ser repetido enquanto o vídeo estiver em `processing`.

**Request headers:**
- Authorization: Bearer {access_token}

**Response 202:**
- slug: string
- title: string
- status: `"processing"`

**Error responses:**
- 401: token ausente ou inválido
- 403 NOT_VIDEO_OWNER: o vídeo é de outro canal
- 404 VIDEO_NOT_FOUND: slug inexistente
- 409 UPLOAD_INCOMPLETE: faltam partes ou a soma difere do tamanho declarado
- 409 UPLOAD_ALREADY_COMPLETED: o vídeo está em `ready` ou `error`
- 410 UPLOAD_EXPIRED: o prazo de 7 dias passou ou o storage já descartou o upload

---

#### GET /videos/:slug (SI-03.20)

Público.

**Response 200:**
- slug: string
- title: string
- status: `"draft"` | `"processing"` | `"ready"` | `"error"`
- duration_seconds: number | null — preenchido só em `ready`
- metadata: object | null — preenchido só em `ready`
- thumbnail_url: string | null — URL assinada, preenchida só em `ready`

**Error responses:**
- 404 VIDEO_NOT_FOUND: slug inexistente

---

#### GET /videos/:slug/stream (SI-03.21)

Público. Redireciona para o arquivo no storage, que atende às requisições `Range` com `206`.

**Response 302:**
- Location: URL assinada, válida por 6 horas
- Cache-Control: no-store

**Error responses:**
- 404 VIDEO_NOT_FOUND: slug inexistente
- 409 VIDEO_NOT_READY: o vídeo não está em `ready`

---

#### GET /videos/:slug/download (SI-03.22)

Público. Igual ao streaming, mas a URL assinada faz o storage responder com `Content-Disposition: attachment` e o nome original do arquivo.

**Response 302:**
- Location: URL assinada, válida por 6 horas
- Cache-Control: no-store

**Error responses:**
- 404 VIDEO_NOT_FOUND: slug inexistente
- 409 VIDEO_NOT_READY: o vídeo não está em `ready`

### Authorization Matrix

| Endpoint | Anonymous | Authenticated | Owner |
|----------|-----------|---------------|-------|
| POST /videos | ✗ 401 | ✓ (cria no próprio canal) | — |
| GET /videos/:slug/upload | ✗ 401 | ✗ 403 | ✓ |
| POST /videos/:slug/upload/part-urls | ✗ 401 | ✗ 403 | ✓ |
| POST /videos/:slug/upload/complete | ✗ 401 | ✗ 403 | ✓ |
| GET /videos/:slug | ✓ | ✓ | ✓ |
| GET /videos/:slug/stream | ✓ só em `ready` | ✓ só em `ready` | ✓ só em `ready` |
| GET /videos/:slug/download | ✓ só em `ready` | ✓ só em `ready` | ✓ só em `ready` |

Dono é o usuário do canal em `channel_id` (per `phase-03-videos/TD-09` para o acesso público).

### Error Catalog

| errorCode | HTTP | Trigger |
|-----------|------|---------|
| VIDEO_NOT_FOUND | 404 | Nenhum vídeo com o `slug` informado |
| NOT_VIDEO_OWNER | 403 | Operação de upload em vídeo de outro canal |
| INVALID_PART_NUMBER | 400 | Parte pedida maior que o `part_count` do vídeo |
| UPLOAD_INCOMPLETE | 409 | Conclusão com partes faltando ou soma diferente de `size_bytes` |
| UPLOAD_ALREADY_COMPLETED | 409 | Operação de upload em vídeo que já saiu de `draft`; na conclusão, só em `ready` ou `error` |
| UPLOAD_EXPIRED | 410 | Rascunho iniciado há mais de 7 dias, ou storage sem o multipart e sem o arquivo final |
| VIDEO_NOT_READY | 409 | Streaming ou download fora de `ready` |

Herdados: `VALIDATION_ERROR` (400), e o `401` do guard global, que usa a resposta padrão do NestJS (`{ statusCode, message }`), sem código de erro.

Motivos gravados em `failure_reason`, não expostos na API:

| failure_reason | Quando |
|----------------|--------|
| INVALID_MEDIA | O arquivo não é MP4, MOV ou WebM legível, não tem faixa de vídeo, ou o conteúdo é de família diferente do `content_type` declarado (MP4/MOV ou WebM) |
| PROCESSING_FAILED | A última das 3 tentativas falhou por outro motivo |

### Events/Messages

#### video.process

Job da fila `video-processing`.

**Payload:**

```json
{ "video_id": "uuid" }
```

**Producer:** `VideoUploadsService` na API (per `phase-03-videos/TD-01`)
**Consumer:** `VideoProcessingProcessor` no worker (per `phase-03-videos/TD-04`)
**Trigger:** conclusão do upload; repetir a conclusão em `processing` enfileira de novo
**Delivery semantics:** at-least-once (per `phase-03-videos/TD-01`); o processamento só age em vídeo `processing`
**Opções:** `jobId` = `video_id`, 3 tentativas, espera exponencial a partir de 5 segundos, remoção do job ao terminar com sucesso ou falha definitiva (per `phase-03-videos/TD-08`)

---

## Dependency Map

```
SI-03.1 (root)
├── SI-03.2 — depends on SI-03.1 (lint e testes verdes)
│   └── SI-03.3 — depends on SI-03.2 (variáveis de ambiente)
│       ├── SI-03.5 — depends on SI-03.2 + SI-03.3 (configuração e storage no ar)
│       │   └── SI-03.15 — depends on SI-03.3 + SI-03.5 (binários e URL interna)
│       └── SI-03.6 — depends on SI-03.3 + SI-03.4 (Redis e VideosModule)
└── SI-03.4 — depends on SI-03.1 (teste de migrations confiável)
    └── SI-03.7 — depends on SI-03.4 (entidade)
        ├── SI-03.8 — depends on SI-03.5 + SI-03.7 (storage e identidade)
        │   ├── SI-03.9 — depends on SI-03.8 (upload iniciado)
        │   │   └── SI-03.10 — depends on SI-03.6 + SI-03.9 (fila e partes)
        │   └── SI-03.11 — depends on SI-03.8 (início do upload)
        │       ├── SI-03.12 — depends on SI-03.9 + SI-03.11 (retomada e controller)
        │       └── SI-03.13 — depends on SI-03.9 + SI-03.11 (retomada e controller)
        │           └── SI-03.14 — depends on SI-03.10 + SI-03.13 (conclusão e envio)
        └── SI-03.19 — depends on SI-03.5 + SI-03.7 (URLs e exceções)
            └── SI-03.20 — depends on SI-03.11 + SI-03.19 (controller e acesso público)
                ├── SI-03.21 — depends on SI-03.20 (rota pública)
                └── SI-03.22 — depends on SI-03.20 (rota pública)

SI-03.16 — depends on SI-03.4 + SI-03.15 (entidade e FFmpeg)
└── SI-03.17 — depends on SI-03.6 + SI-03.16 (fila e processamento)
    └── SI-03.18 — depends on SI-03.17 (consumidor)

SI-03.23 — depends on SI-03.12 + SI-03.14 + SI-03.18 + SI-03.21 + SI-03.22 (fase construída)
```

A ordem numérica respeita todas as dependências.

---

## Deliverables

- [x] SI-03.1 — Corrigir a base de qualidade herdada
- [x] SI-03.2 — Instalar dependências e criar configurações de storage e fila
- [x] SI-03.3 — Adicionar Redis, storage e FFmpeg ao Docker Compose
- [x] SI-03.4 — Criar a entidade Video e a migration
- [x] SI-03.5 — Criar o StorageService
- [x] SI-03.6 — Criar a fila de processamento
- [x] SI-03.7 — Criar as regras de identidade, posse e erros de vídeo
- [x] SI-03.8 — Implementar o início do upload
- [x] SI-03.9 — Implementar a retomada do upload
- [x] SI-03.10 — Implementar a conclusão do upload
- [x] SI-03.11 — Endpoint POST /videos
- [x] SI-03.12 — Endpoint GET /videos/:slug/upload
- [x] SI-03.13 — Endpoint POST /videos/:slug/upload/part-urls
- [x] SI-03.14 — Endpoint POST /videos/:slug/upload/complete
- [x] SI-03.15 — Criar o FfmpegService
- [x] SI-03.16 — Implementar o processamento do vídeo
- [x] SI-03.17 — Criar o consumidor da fila
- [x] SI-03.18 — Subir o worker no Docker Compose
- [x] SI-03.19 — Implementar o acesso público ao vídeo
- [x] SI-03.20 — Endpoint GET /videos/:slug
- [x] SI-03.21 — Endpoint GET /videos/:slug/stream
- [x] SI-03.22 — Endpoint GET /videos/:slug/download
- [x] SI-03.23 — Atualizar o contrato OpenAPI e a documentação

**Full test suites** (dentro do contêiner `nestjs-api`):

- [x] Backend tests pass (`cd nestjs-project && npm test`)
- [x] E2E tests pass (`cd nestjs-project && npm run test:e2e`)
- [x] Type/compilation checks pass (`cd nestjs-project && npx tsc --noEmit`)
- [x] Lint passes (`cd nestjs-project && npm run lint`)
- [x] Project builds successfully (`cd nestjs-project && npm run build`)
