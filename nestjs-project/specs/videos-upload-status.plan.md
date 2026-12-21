---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.12
target_file: nestjs-project/test/videos-upload-status.e2e-spec.ts
---

# GET /videos/:slug/upload Test Plan

## Application Overview

Informa ao dono quais partes do upload já chegaram ao storage, para retomar o envio.

## Test Scenarios

### 1. Andamento do upload

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; upload de duas partes iniciado pelo dono

#### 1.1. lista-partes-enviadas

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. enviar só a parte 1 pela URL assinada e chamar GET /videos/:slug/upload
    - expect: status 200 com `part_count` 2
    - expect: `uploaded_parts` traz só a parte 1, com 67108864 bytes

#### 1.2. lista-vazia-antes-do-envio

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. GET /videos/:slug/upload logo após iniciar
    - expect: status 200 com `uploaded_parts` vazio

### 2. Erros

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; upload iniciado pelo dono; segundo usuário com canal próprio

#### 2.1. recusa-outro-canal

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. GET /videos/:slug/upload com o token do segundo usuário
    - expect: status 403 com `error` igual a `NOT_VIDEO_OWNER`

#### 2.2. slug-inexistente

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. GET /videos/aaaaaaaaaaa/upload
    - expect: status 404 com `error` igual a `VIDEO_NOT_FOUND`

#### 2.3. upload-ja-concluido

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. GET /videos/:slug/upload de um vídeo em `processing`
    - expect: status 409 com `error` igual a `UPLOAD_ALREADY_COMPLETED`

#### 2.4. prazo-vencido

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. com `created_at` 7 dias e 1 minuto atrás, chamar GET /videos/:slug/upload
    - expect: status 410 com `error` igual a `UPLOAD_EXPIRED`

#### 2.5. exige-token

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. GET /videos/:slug/upload sem Authorization
    - expect: status 401
