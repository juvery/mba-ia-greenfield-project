---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.13
target_file: nestjs-project/test/videos-upload-part-urls.e2e-spec.ts
---

# POST /videos/:slug/upload/part-urls Test Plan

## Application Overview

Assina as URLs com que o cliente envia as partes direto ao storage.

## Test Scenarios

### 1. Assinatura das partes

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; upload de duas partes iniciado pelo dono

#### 1.1. assina-e-aceita-o-envio

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST part-urls com `{ "part_numbers": [2] }`
    - expect: status 200 com uma parte, `size_bytes` igual ao resto do arquivo e `urls_expire_at` em 1 hora
  2. PUT do conteúdo da parte na URL devolvida
    - expect: o storage responde 200 com `ETag`

#### 1.2. recusa-tamanho-diferente

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. PUT na URL devolvida com um byte a mais
    - expect: o storage responde 403

### 2. Erros

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; upload de duas partes iniciado pelo dono; segundo usuário com canal próprio

#### 2.1. recusa-lista-invalida

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST part-urls com lista vazia, repetida, com 0 ou com 161, um caso por vez
    - expect: status 400 com `error` igual a `VALIDATION_ERROR` em cada caso

#### 2.2. recusa-parte-inexistente

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST part-urls com `{ "part_numbers": [3] }`
    - expect: status 400 com `error` igual a `INVALID_PART_NUMBER`

#### 2.3. recusa-outro-canal

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST part-urls com o token do segundo usuário
    - expect: status 403 com `error` igual a `NOT_VIDEO_OWNER`

#### 2.4. recusa-upload-indisponivel

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST part-urls com `slug` inexistente, com o vídeo em `processing` e com `created_at` 7 dias e 1 minuto atrás, um caso por vez
    - expect: status 404 com `VIDEO_NOT_FOUND`, 409 com `UPLOAD_ALREADY_COMPLETED` e 410 com `UPLOAD_EXPIRED`, nessa ordem

#### 2.5. exige-token

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST part-urls sem Authorization
    - expect: status 401
