---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.22
target_file: nestjs-project/test/videos-download.e2e-spec.ts
---

# GET /videos/:slug/download Test Plan

## Application Overview

Redireciona para o arquivo original no storage, entregue como anexo.

## Test Scenarios

### 1. Download

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; vídeo em `ready`, enviado com o nome `aula de introdução.mp4`

#### 1.1. redireciona-para-o-storage

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. GET /videos/:slug/download sem Authorization, sem seguir o redirecionamento
    - expect: status 302 com `Location` no storage e `Cache-Control` igual a `no-store`

#### 1.2. entrega-o-arquivo-original

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. GET em `Location`
    - expect: status 200 com conteúdo idêntico ao enviado
    - expect: `Content-Disposition` com `attachment` e o nome original, com acentos

### 2. Erros

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; vídeo gravado em cada status diferente de `ready`

#### 2.1. recusa-antes-de-pronto

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. GET /videos/:slug/download em `draft`, `processing` e `error`, um caso por vez
    - expect: status 409 com `error` igual a `VIDEO_NOT_READY`

#### 2.2. slug-inexistente

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. GET /videos/aaaaaaaaaaa/download
    - expect: status 404 com `error` igual a `VIDEO_NOT_FOUND`
