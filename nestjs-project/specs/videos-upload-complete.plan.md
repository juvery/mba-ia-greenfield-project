---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.14
target_file: nestjs-project/test/videos-upload-complete.e2e-spec.ts
---

# POST /videos/:slug/upload/complete Test Plan

## Application Overview

Confere e monta o arquivo, passa o vídeo para `processing` e enfileira o processamento. A chamada pode ser repetida.

## Test Scenarios

### 1. Conclusão

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; upload de uma parte iniciado e enviado pelo dono; fila de teste vazia e sem consumidor

#### 1.1. conclui-e-enfileira

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST complete
    - expect: status 202 com `status` igual a `processing`
    - expect: o banco tem o vídeo em `processing`
    - expect: a fila tem um job com o id do vídeo

#### 1.2. pode-ser-repetida

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST complete duas vezes seguidas
    - expect: as duas retornam 202
    - expect: a fila tem um único job

### 2. Erros

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; upload de duas partes iniciado pelo dono; segundo usuário com canal próprio

#### 2.1. recusa-parte-faltando

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. enviar só a parte 1 e chamar POST complete
    - expect: status 409 com `error` igual a `UPLOAD_INCOMPLETE`
    - expect: o vídeo continua em `draft` e a fila vazia

#### 2.2. recusa-video-ja-processado

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST complete de um vídeo em `ready`
    - expect: status 409 com `error` igual a `UPLOAD_ALREADY_COMPLETED`

#### 2.3. recusa-outro-canal

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST complete com o token do segundo usuário
    - expect: status 403 com `error` igual a `NOT_VIDEO_OWNER`

#### 2.4. recusa-upload-indisponivel

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST complete com `slug` inexistente e com um rascunho de `created_at` 7 dias e 1 minuto atrás, um caso por vez
    - expect: status 404 com `VIDEO_NOT_FOUND` e 410 com `UPLOAD_EXPIRED`, nessa ordem

#### 2.5. exige-token

**Covers AC:** #7
**Source:** auto
**Last sync:** 2026-12-21T22:44:49Z

**Steps:**
  1. POST complete sem Authorization
    - expect: status 401
