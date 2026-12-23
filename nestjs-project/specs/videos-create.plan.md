---
subproject: backend
runner: jest+supertest
scope: phase-03-videos
si: SI-03.11
target_file: nestjs-project/test/videos-create.e2e-spec.ts
---

# POST /videos Test Plan

## Application Overview

Inicia o upload de um vídeo: grava o rascunho no canal do usuário e abre o multipart no storage. Nenhum byte do vídeo passa por este endpoint.

## Test Scenarios

### 1. Início do upload

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; usuário confirmado com canal e token válido

#### 1.1. cria-rascunho

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. POST /videos com filename, content_type `video/mp4`, size_bytes de 64 MiB + 1 byte e title
    - expect: status 201
    - expect: `slug` com 11 caracteres de `[A-Za-z0-9_-]`, `status` igual a `draft`, `part_size_bytes` 67108864 e `part_count` 2
    - expect: `upload_expires_at` 7 dias depois da criação
    - expect: o banco tem um vídeo em `draft` ligado ao canal do usuário

#### 1.2. usa-nome-do-arquivo-como-titulo

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. POST /videos com filename `aula 01.mp4` e sem title
    - expect: status 201 com `title` igual a `aula 01`

#### 1.3. aceita-o-limite-de-10-gib

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. POST /videos com size_bytes 10737418240
    - expect: status 201 com `part_count` 160

#### 1.4. nao-aplica-o-limite-global

**Covers AC:** #5
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. 11 chamadas válidas a POST /videos no mesmo minuto
    - expect: todas retornam 201; nenhuma retorna 429

#### 1.5. nunca-grava-titulo-em-branco

**Covers AC:** #1
**Source:** auto
**Last sync:** 2026-12-23T18:15:00Z

**Steps:**
  1. POST /videos sem title e com filename ` .mp4`
    - expect: status 201 com `title` igual a `.mp4`
    - expect: `original_filename` gravado como foi enviado
  2. POST /videos sem title e com filename ` aula 01 .mp4`
    - expect: status 201 com `title` igual a `aula 01`
    - expect: `original_filename` gravado como foi enviado

### 2. Validação

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; usuário confirmado com canal e token válido

#### 2.1. recusa-acima-do-limite

**Covers AC:** #2
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. POST /videos com size_bytes 10737418241
    - expect: status 400 com `error` igual a `VALIDATION_ERROR`
    - expect: nenhum vídeo gravado

#### 2.2. recusa-tipo-nao-aceito

**Covers AC:** #3
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. POST /videos com content_type `video/x-matroska`
    - expect: status 400 com `error` igual a `VALIDATION_ERROR`

#### 2.3. recusa-corpo-invalido

**Covers AC:** #6
**Source:** auto
**Last sync:** 2026-12-23T18:15:00Z

**Steps:**
  1. POST /videos sem filename, com filename só de espaços, com size_bytes 0 ou com campo desconhecido, um caso por vez
    - expect: status 400 com `error` igual a `VALIDATION_ERROR` em cada caso

### 3. Autorização

**Setup:** aplicação de teste com a configuração global de `main.ts`, tabelas limpas e serviços reais do Compose; nenhum usuário autenticado

#### 3.1. exige-token

**Covers AC:** #4
**Source:** auto
**Last sync:** 2026-12-21T22:51:30Z

**Steps:**
  1. POST /videos com corpo válido e sem Authorization
    - expect: status 401
    - expect: nenhum vídeo gravado
