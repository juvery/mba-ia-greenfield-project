---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.20
target_file: nestjs-project/test/videos-details.e2e-spec.ts
---

# GET /videos/:slug Test Plan

## Application Overview

Endereço único e público do vídeo. Mostra título e status em qualquer etapa e os demais dados quando ele está pronto.

## Test Scenarios

### 1. Consulta pública

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; vídeo gravado em cada status, com arquivo e thumbnail no storage quando `ready`

#### 1.1. mostra-video-pronto

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. GET /videos/:slug sem Authorization, com o vídeo em `ready`
    - expect: status 200 com `duration_seconds` e `metadata` preenchidos
  2. GET em `thumbnail_url`
    - expect: o storage responde 200 com `image/jpeg`

#### 1.2. mostra-so-o-status-antes-de-pronto

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. GET /videos/:slug em `draft`, `processing` e `error`, um caso por vez
    - expect: status 200 com `title` e o `status` do caso
    - expect: `duration_seconds`, `metadata` e `thumbnail_url` iguais a `null`

#### 1.3. nao-expoe-dados-internos

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. GET /videos/:slug em `ready` e em `error`
    - expect: o corpo tem só `slug`, `title`, `status`, `duration_seconds`, `metadata` e `thumbnail_url`

### 2. Erros

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; banco sem vídeos

#### 2.1. slug-inexistente

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. GET /videos/aaaaaaaaaaa
    - expect: status 404 com `error` igual a `VIDEO_NOT_FOUND`
