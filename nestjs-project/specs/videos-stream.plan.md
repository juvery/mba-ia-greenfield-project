---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.21
target_file: nestjs-project/test/videos-stream.e2e-spec.ts
---

# GET /videos/:slug/stream Test Plan

## Application Overview

Redireciona o player para o arquivo no storage, que atende trechos por `Range`.

## Test Scenarios

### 1. Reprodução

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; vídeo em `ready` com arquivo no storage

#### 1.1. redireciona-para-o-storage

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. GET /videos/:slug/stream sem Authorization, sem seguir o redirecionamento
    - expect: status 302 com `Location` no storage e `Cache-Control` igual a `no-store`

#### 1.2. entrega-so-o-trecho-pedido

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. GET em `Location` com `Range: bytes=0-99`
    - expect: status 206 com 100 bytes iguais ao início do arquivo
    - expect: `Content-Range` com o tamanho total

#### 1.3. nao-aplica-o-limite-global

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. 11 chamadas a GET /videos/:slug/stream no mesmo minuto
    - expect: todas retornam 302; nenhuma retorna 429

### 2. Erros

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; vídeo gravado em cada status diferente de `ready`

#### 2.1. recusa-antes-de-pronto

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. GET /videos/:slug/stream em `draft`, `processing` e `error`, um caso por vez
    - expect: status 409 com `error` igual a `VIDEO_NOT_READY`

#### 2.2. slug-inexistente

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. GET /videos/aaaaaaaaaaa/stream
    - expect: status 404 com `error` igual a `VIDEO_NOT_FOUND`
