# Mensagens prontas no painel — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Respostas rápidas com vídeo, lista no painel lateral da conversa que prepara o Composer, e "gravando…" antes do áudio vindo de resposta pronta.

**Architecture:** Reaproveita `message_templates.midias` (sem migration), o `applyTemplate` do Composer (via evento de janela vindo do painel) e o caminho de envio de `app/api/v1/messages/_handler.ts`, que ganha uma espera com presença `recording` por um método opcional novo do adapter de canal.

**Tech Stack:** Next.js 16, React 19, TS estrito, Zod, Vitest, Playwright, WAHA.

**Spec:** `docs/superpowers/specs/2026-12-05-mensagens-prontas-no-painel-design.md`

## Global Constraints

- Vídeo: só MP4 (`ftyp` nos bytes 4–7), teto 16 MB (`16 * 1024 * 1024`).
- Gravando: teto 30 000 ms no servidor; renovação a cada 10 000 ms; só `type === "audio"`; falha de presença nunca impede o envio.
- Clique no painel só prepara (nunca envia).
- Nenhuma migration; nenhuma dependência nova.
- Typecheck/build com `NODE_OPTIONS=--max-old-space-size=8192`.
- Commits em prosa terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

- Áudio pronto numa conversa de canal sem presença (Meta): envia na hora, sem espera.
- `simular_gravacao_ms` enviado com `type: "image"`: ignorado.
- Valor enorme (600000): espera só 30s.
- `setPresence` lançando no meio: envio acontece mesmo assim.
- Arquivo `.m4a` (também `ftyp`) subido como vídeo: aceito como `video/mp4` e enviado como vídeo — aceitável, registrado no comentário do farejador.

---

### Task 1: Vídeo MP4 em `midias`

**Files:**
- Modify: `lib/templates/midias.ts` (tipos, extensões, farejador, teto)
- Modify: `app/app/templates/_components/TemplateFormDialog.tsx` (accept do seletor de mídia: `image/jpeg,image/png,video/mp4`)
- Test: `lib/templates/midias.test.ts` (criar se não existir; senão ampliar `tests/unit/audio-do-recurso-em-midias.test.ts`)

**Interfaces:**
- Produces: `TipoDeMidia` inclui `"video/mp4"`; `farejarTipoDeMidia(bytes)` devolve `"video/mp4"` para `ftyp`; `tetoDaMidia("video/mp4") === 16 * 1024 * 1024`; `mimeDaMidia("…/uuid.mp4") === "video/mp4"`; `ehMidiaDeAudio` falso para mp4; `midiaPertenceAoTemplate` aceita `.mp4`.

- [ ] Teste: bytes `00 00 00 18 66 74 79 70 69 73 6f 6d` → `"video/mp4"`; teto 16 MB; mime do caminho `.mp4`; não é áudio; caminho `<org>/templates/<id>/<uuid>.mp4` pertence.
- [ ] Rodar `pnpm vitest run <arquivo>` → FAIL.
- [ ] Implementar: `farejarVideo` (bytes 4..7 = `ftyp`), entrar depois de `farejarAudio`; `EXTENSAO_DE`/`MIME_DA_EXTENSAO` com `mp4`; `tetoDaMidia` 16 MB para `audio/` e `video/`.
- [ ] Rodar o teste e `tests/unit/templates-midias-rotas.test.ts` → PASS.
- [ ] Commit.

### Task 2: `signalRecording` no adapter + espera de gravação

**Files:**
- Modify: `lib/channels/types.ts` (método opcional ao lado de `signalTyping`)
- Modify: `lib/channels/adapters/waha.ts` (implementa com `client.setPresence(..., "recording")`; transporte ausente = noop)
- Create: `lib/messaging/gravando.ts`
- Test: `lib/messaging/gravando.test.ts`

**Interfaces:**
- Produces:
  - `signalRecording?(input: ChannelTenantScope & { sessionRef: string; recipient: string }): Promise<void>`
  - `export const TETO_DA_GRAVACAO_MS = 30_000; export const RENOVACAO_DA_GRAVACAO_MS = 10_000;`
  - `export async function simularGravacao(args: { adapter: Pick<ChannelAdapter, "signalRecording">; organizationId: string; sessionRef: string; recipient: string; ms: number; dormir?: (ms: number) => Promise<void>; }): Promise<number>` — devolve ms esperados (0 se adapter sem método ou `ms <= 0`).

- [ ] Testes (com `dormir` falso que acumula): 25 000 → sinaliza em 0/10 000/20 000 (3 chamadas), dorme total 25 000; 600 000 → total 30 000; adapter sem `signalRecording` → 0 e nenhuma espera; `signalRecording` lançando → ainda dorme o total e não lança; `ms = 0` → 0.
- [ ] Rodar → FAIL.
- [ ] Implementar; erro de presença logado com `logger.warn` (não `console`).
- [ ] Rodar → PASS. Commit.

### Task 3: `simular_gravacao_ms` no envio

**Files:**
- Modify: `lib/schemas/messaging.ts` (`simular_gravacao_ms: z.number().int().min(0).max(600_000).optional()`)
- Modify: `app/api/v1/messages/_handler.ts` (ramo `input.media_storage_path`, antes do `checkBoundary()` que precede `adapter.send`: `if (input.type === "audio" && input.simular_gravacao_ms) await simularGravacao({ adapter, organizationId: ctx.organization_id, sessionRef: resolveSessionRef(c.channel_sessions), recipient: chatId, ms: input.simular_gravacao_ms })`)
- Test: `app/api/v1/messages/gravando.test.ts` — teste do handler com adapter falso seguindo o padrão dos testes vizinhos do handler; se montar o handler for caro demais, testar a decisão extraída `deveSimularGravacao(input): number` em `lib/messaging/gravando.ts`.

**Interfaces:**
- Consumes: `simularGravacao` (Task 2).
- Produces: campo `simular_gravacao_ms` no corpo de `POST /api/v1/messages`.

- [ ] Teste: áudio com 12 000 → `signalRecording` chamado antes de `send`; imagem com 12 000 → não chamado; sem campo → não chamado.
- [ ] FAIL → implementar → PASS. Commit.

### Task 4: Composer marca áudio de resposta pronta e envia a duração

**Files:**
- Create: `lib/inbox/duracao-do-audio.ts` — `export function duracaoDoAudioMs(file: File): Promise<number | null>` (HTMLAudioElement + `loadedmetadata`, `URL.revokeObjectURL`, timeout 3 s → `null`).
- Modify: `components/inbox/Composer.tsx` — `applyTemplate` guarda os `File` de áudio vindos de template num `useRef<WeakSet<File>>`; `enviarAnexos` mede `duracaoDoAudioMs` para arquivo nesse conjunto e manda `simular_gravacao_ms` no `send.mutate`. Escuta `window` `EVENTO_APLICAR_RESPOSTA` e chama `applyTemplate(detail.recurso)`.
- Create: `lib/inbox/aplicar-resposta.ts` — `export const EVENTO_APLICAR_RESPOSTA = "inbox:aplicar-resposta"; export function aplicarRespostaNoComposer(recurso: Recurso): void` (dispara `CustomEvent<{ recurso: Recurso }>`).
- Test: `components/inbox/Composer.resposta-do-painel.test.tsx`

- [ ] Teste: disparar `aplicarRespostaNoComposer({ id, title, body: "Olá" })` → campo do Composer contém "Olá"; áudio de template enviado leva `simular_gravacao_ms` (mock de `duracaoDoAudioMs` → 8000); áudio escolhido pelo "+" não leva.
- [ ] FAIL → implementar → PASS. Commit.

### Task 5: Bloco no painel + prova pela tela

**Files:**
- Create: `components/inbox/RespostasProntasDoPainel.tsx` — usa a mesma query de respostas do Composer (`useQuery` da lista de `message-templates`, mesma `queryKey`), `useBlocoRecolhivel`, ícone por tipo (texto/foto/vídeo/áudio pelo `mimeDaMidia` da primeira mídia), busca por título quando > 8, link "Gerenciar" → `/app/templates`, clique → `aplicarRespostaNoComposer`.
- Modify: `components/inbox/CRMSidePanel.tsx` — renderiza o bloco logo após o `<section data-testid="inbox-bloco-carteira">` e antes de `<AcoesDaConversa>`.
- Test: `components/inbox/RespostasProntasDoPainel.test.tsx`; `tests/e2e/mensagens-prontas-no-painel.spec.ts`; evidência em `evidence/mensagens-prontas-no-painel/`.
- Create: `.changes/<slug>.md` (efeito `capacidade_nova`), conferido com `pnpm release:conferir`.

- [ ] Teste unit: lista títulos com ícones certos; clique dispara o evento com o recurso; "Gerenciar" aponta `/app/templates`.
- [ ] FAIL → implementar → PASS.
- [ ] e2e: logar, abrir conversa, ver bloco abaixo de Atendimento, clicar resposta de texto → texto no Composer; resposta com vídeo → prévia do anexo aberta; screenshots em `evidence/`.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test:unit` verdes (rodapé + exit code). Commit.
