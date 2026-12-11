# Plano — Etiquetador automático de origem (de qual anúncio o cliente veio)

> **Status:** plano aprovado pelo dono em 2026-12-10. Etapa 0 inconclusiva (sem campanha ativa).
> Etapa 1 (banco + etiquetador) implementada na branch `feature/etiquetador-origem`, migration 9710.
> Escrito em 2026-12-10 a partir da `main` (`fe3290d41`).

## O que o dono pediu, em uma frase

Toda conversa nova do WhatsApp ganha sozinha uma etiqueta dizendo **de onde a pessoa veio**
(ex.: "Anúncio Corolla 2020", "Instagram — Feirão de dezembro", "Link do site") e, na Central de
conversas, dá para **filtrar** por essa origem.

---

## 0. O que o sistema JÁ FAZ hoje (descoberta importante)

Boa parte do trabalho pesado já existe. O plano aproveita isso em vez de recriar.

| Já existe | Onde |
|---|---|
| Leitura do anúncio "Clique para o WhatsApp" (Facebook/Instagram) que vem **dentro da mensagem** pelo WAHA (`contextInfo.externalAdReply`: `ctwaClid`, `sourceId` = id do anúncio, `title`, `body`, `sourceUrl`, miniatura). Ignora post orgânico (`sourceType ≠ "ad"`). | `lib/waha/atribuicao-de-anuncio.ts` |
| Tradução do formato GOWS (produção) para o formato NOWEB — inclui `sourceURL→sourceUrl`, `sourceID→sourceId`. | `lib/waha/gows.ts` (via `lib/waha/envelope.ts`) |
| Gravação do anúncio no **contato**, só no primeiro contato ("primeiro toque"): `contacts.source = 'meta_ads'` e `contacts.source_metadata` com `ad_id`, `ad_title`, `ad_body`, `ad_source_url`, `ad_captured_at`. A função de banco já filtra por organização. | `lib/leads/atribuicao-de-anuncio.ts` + `fn_estampar_atribuicao_de_anuncio` |
| O anúncio de **cada mensagem** em `messages.metadata.anuncio` (para quem volta por outro anúncio). | `metadataDoAnuncio` |
| Caixinha do anúncio no painel da conversa. | `components/inbox/AnuncioDoContato.tsx` |
| Código de origem no texto da primeira mensagem vindo de página/site (`[dk1:…]` com UTMs) e o `gclid` do Google Ads. | `lib/leads/origem-do-site.ts`, `lib/plataformas-de-anuncio/google/atribuicao.ts` |
| Etiquetas (`tags text[]`) em contato e conversa, tela de vocabulário (`/app/settings/tags`), filtro "Filtrar por tag" com E/OU na Central. | `components/inbox/InboxFilters.tsx`, `app/api/v1/conversations/route.ts` |
| Motor de automações com gatilho `message.received`, condição "contém" e ação `add_tag` (atômica no banco). | `lib/automation/` |
| Fila de eventos `event_log` + workers (o banco emite `message.received`; nenhum trigger faz HTTP). | `lib/event-log/` |

**O que FALTA** (é isso que o plano entrega):

1. Um **nome amigável** para cada anúncio. Hoje o sistema guarda o id e o título que a Meta mandou —
   o dono não consegue dizer "este anúncio se chama *Corolla 2020 — Feirão*".
2. Um jeito de reconhecer a origem **quando o anúncio não vem** junto (regra pelo texto da primeira
   mensagem / link com mensagem pronta).
3. A origem visível como **etiqueta na lista de conversas** e um **filtro "Origem"** na Central.
4. Uma **tela** para o operador ver, renomear, juntar anúncios e criar regras.

---

## 1. De onde vem a informação — e o que fazer quando ela NÃO vem

O etiquetador tenta, **nesta ordem**, e para na primeira que responder:

| # | Fonte | Como reconhece | Confiança |
|---|---|---|---|
| 1 | **Anúncio Meta "Clique para o WhatsApp"** | `contacts.source_metadata.ad_id` (já gravado pela ingestão). Procura no catálogo a origem com aquele `ad_id`; se não existir, **cria sozinha** com o título do anúncio como nome provisório e marca "novo — renomeie". | Alta |
| 2 | **Google Ads / link do site** | `source_metadata.ad_platform` = `google_ads` / `site` + `utm_campaign` (ou `utm_ad`). Mesma lógica: procura ou cria pela chave da campanha. | Alta |
| 3 | **Regra por texto da 1ª mensagem** | O operador cadastra frases: "se a primeira mensagem contém *Corolla 2020* → origem *Anúncio Corolla 2020*". Comparação sem acento e sem maiúscula. Vale **só na primeira mensagem do contato** (reaproveita `ehAPrimeiraMensagemDoContato`). | Média |
| 4 | **Link com mensagem pronta** | É a regra 3 vista pelo outro lado: na mesma tela, o operador escreve a mensagem pronta (ex.: "Olá! Vi o anúncio do Corolla 2020 *#C20*") e o sistema **gera o link `wa.me`** para colocar no anúncio/bio/QR Code. O código curto (`#C20`) vira a frase da regra. Serve para anúncio que não é CTWA, cartaz, OLX, Webmotors, Instagram bio etc. | Média-alta |
| 5 | **Nada reconheceu** | A conversa fica como **"Sem origem identificada"** (é um valor do filtro, não etiqueta gravada). O operador pode escolher a origem **à mão** no painel da conversa. | — |

Regras de segurança (iguais às que o sistema já usa para o código `[dk1:…]`):

- **Primeiro toque não muda.** Se o contato já tem origem, um novo anúncio meses depois **não troca**
  a origem (o anúncio novo continua aparecendo na mensagem, como já acontece). Só a troca manual pelo
  operador muda.
- O texto do cliente é entrada não confiável: só serve como **rótulo**, nunca dá permissão a nada.
- Origem nunca bloqueia a entrada da mensagem: se o etiquetador falhar, a mensagem já está gravada e
  a falha vai para o log/Sentry.
- Grupos (`is_group`) e contatos `whatsapp_group` ficam de fora.

**Antes de codar (Etapa 0)** precisamos **provar com dado real da produção (GOWS)** que o
`externalAdReply` chega: conferir no banco de produção quantos contatos têm
`source = 'meta_ads'` e, se possível, o dono clica num anúncio CTWA dele com um celular de teste.
Se o GOWS não entregar o dado, a fonte 1 cai e o plano segue com as fontes 3/4 (que não dependem da
Meta) — e abrimos uma investigação separada no `lib/waha/gows.ts`.

### Resultado da Etapa 0 — parte 1 (medido em 2026-12-10, só leitura, sem dados pessoais)

Consulta somente-leitura (`begin transaction read only` … `rollback`) no banco de produção, rodada de
dentro do contêiner `deskcomm-app` (versão `prod-20261209-2047`):

| Pergunta | Resposta |
|---|---|
| Contatos por `source` | `whatsapp` 116 · `social` 7 · `manual` 1 · **`meta_ads` 0** |
| Contatos com anúncio gravado (`source_metadata.ad_platform`) | **0, desde sempre** |
| Mensagens com `metadata.anuncio` | **0** |
| Mensagens recebidas nos últimos 30 dias | 18, de 5 contatos |
| Contatos novos por semana (nov–dez) | 35 · 37 · 28 · 21 · 1 · 2 — nenhum com anúncio |
| Logs de 30 dias do WAHA e do app citando `externalAdReply`/`ctwa` | 0 |

**Conclusão: inconclusivo.** Nunca chegou um anúncio na produção, mas isso pode ser porque
(a) ninguém clicou num anúncio "Clique para o WhatsApp" da loja nesse período, ou (b) o GOWS não
entrega o dado. O tráfego recebido também está muito baixo (18 mensagens em 30 dias), então não dá
para decidir só olhando o banco.

**Parte 2 (depende do dono):** de um celular que **nunca conversou** com a loja, tocar num anúncio
da loja no Facebook/Instagram com o botão "Enviar mensagem pelo WhatsApp" e mandar a mensagem pronta.
Depois disso, rodar de novo a mesma consulta: se o contato aparecer com `ad_platform = meta_ads`, a
fonte 1 está provada no GOWS; se não aparecer, a fonte 1 vai para investigação separada em
`lib/waha/gows.ts` e o plano segue pelas fontes 3/4 (frase e link com mensagem pronta), que não
dependem da Meta.

**Decisão (2026-12-10):** o dono não tem campanha ativa para este número de WhatsApp, então a parte 2
fica **adiada até a próxima campanha**. Seguimos com as etapas 1–4 normalmente: a fonte 1 (anúncio)
entra ligada no código, testada com um payload no formato GOWS montado a partir dos nomes de campo do
protocolo, e é conferida de verdade na produção quando a primeira campanha rodar. Na prática, as
frases e o link com mensagem pronta (fontes 3/4) viram a forma principal de rastrear origem até lá.

---

## 2. Modelagem (doutrina DIRC)

Pergunta por pergunta:

- **Duplicar?** Não. O dado bruto do anúncio **já mora** em `contacts.source_metadata`. Não vamos
  copiá-lo.
- **Integrar (FK)?** Sim. O que falta é o **catálogo de origens com nome** — uma tabela nova — e o
  contato **aponta** para ela.
- **Referenciar?** Sim: `contacts.origem_id` é só um ponteiro. Renomear a origem **não exige** mexer
  em nenhum contato (diferente de gravar o nome como texto em `tags`, que obrigaria reescrever todas
  as linhas e é o anti-pattern nº 1 "string que deveria ser FK").
- **Calcular?** O filtro "Sem origem identificada" e as contagens são calculados (`origem_id is null`),
  nada é guardado para isso.

### Por que não gravar a origem dentro de `tags`

Seria o caminho mais curto (o filtro de etiquetas já existe), mas: (a) renomear o anúncio exigiria
reescrever a etiqueta em milhares de contatos; (b) a etiqueta pode ser apagada por engano por quem
atende; (c) misturaria "de onde veio" (fato, um só) com "etiquetas" (livres, várias). Por isso a origem
é **um campo próprio**, mas **aparece igual a uma etiqueta** (chip colorido) na lista e tem seu **próprio
filtro**, ao lado do filtro de etiquetas.

### Tabela nova: `public.contact_origins` (catálogo de origens)

| Coluna | Tipo | Observação |
|---|---|---|
| `id` | `uuid` pk default `gen_random_uuid()` | |
| `organization_id` | `uuid not null references organizations(id) on delete cascade` | multi-tenant |
| `nome` | `text not null` | o nome que o dono dá ("Corolla 2020 — Feirão") |
| `cor` | `text null` | mesma paleta das etiquetas |
| `tipo` | `text not null` + `check (tipo in ('anuncio_meta','anuncio_google','site','frase','manual'))` | text + CHECK, não enum |
| `chave_externa` | `text null` | `ad_id` (Meta), `utm_campaign`/`utm_ad` (Google/site); nulo em `frase`/`manual` |
| `frases` | `text[] not null default '{}'` | frases/códigos que reconhecem a origem no 1º texto (tipo `frase`) |
| `mensagem_pronta` | `text null` | texto que gera o link `wa.me` |
| `junta_em` | `uuid null references contact_origins(id)` | "juntar" dois anúncios que são a mesma campanha (ex.: o mesmo criativo em 2 conjuntos) sem perder histórico |
| `nova` | `boolean not null default false` | criada automaticamente, ainda não renomeada |
| `ativa` | `boolean not null default true` | desativar = parar de reconhecer; não apaga |
| `created_at`, `updated_at` | `timestamptz` | |

- `unique (organization_id, tipo, chave_externa)` (parcial: `where chave_externa is not null`) — a
  criação automática usa `insert … on conflict do nothing` + releitura, então dois eventos ao mesmo
  tempo não criam origem duplicada.
- RLS `tenant_isolation_contact_origins_all` via `fn_user_org_ids()`.
- Escrita pela tela só para `manager`+ (`requireRole`), leitura para todos da organização.

### Coluna nova: `contacts.origem_id`

- `uuid null references contact_origins(id) on delete set null` (apagar uma origem não apaga contato
  nem histórico).
- `origem_definida_por text null` + check (`'automatico','manual'`) e `origem_definida_em timestamptz`
  — para a tela mostrar "definida automaticamente pelo anúncio" vs. "escolhida por Fulano".
- Índice `(organization_id, origem_id)` — o filtro da Central é por aqui.
- A gravação automática usa uma função `fn_definir_origem_do_contato(p_org, p_contact, p_origem)`
  (`security definer`, `where organization_id = p_org and origem_id is null` = primeiro toque
  atômico, mesma ideia da `fn_estampar_atribuicao_de_anuncio`), com `revoke … from public, anon` e
  `grant` só ao `service_role`.

### Migration e baseline

- Arquivo `supabase/migrations/<timestamp>_<NNNN>_origem_do_contato.sql`, com
  `-- manifest: catálogo de origens (anúncio/campanha/frase) e contacts.origem_id para o etiquetador de origem`.
  O `NNNN` é alocado na hora com `pnpm checar:colisao-de-migration` (nunca pela listagem).
- Tudo idempotente: `create table if not exists`, `add column if not exists`,
  `create or replace function`, policy com `drop policy if exists` antes.
- **Backfill** dentro da migration, genérico para qualquer clone: para cada contato com
  `source_metadata->>'ad_id'` e `origem_id is null`, cria (on conflict do nothing) a origem
  `anuncio_meta` com o título do anúncio como nome provisório e aponta o contato. Assim os clientes que
  **já chegaram** por anúncio aparecem no filtro no primeiro dia.
- Apêndice idempotente no fim de `supabase/baseline.sql`, bloco
  `-- ---- origem do contato (migration NNNN) ----`, com o mesmo conteúdo.
- Regerar `lib/database.types.ts`.
- **Nunca `db push`**: aplicar pela via do projeto e validar `install` (ON_ERROR_STOP=1) e `update`
  (reaplicar) num Postgres descartável via `pnpm test:db`.

---

## 3. O etiquetador (consome evento, não é trigger)

- Novo handler `lib/origem/etiquetador.handler.ts`, registrado em `lib/event-log/register-handlers.ts`,
  consumindo **`message.received`** (que o banco já emite; `message.group_received` fica de fora).
- Fluxo do handler:
  1. Carrega o contato **filtrando `organization_id` do evento** (admin client).
  2. Se `origem_id` já existe → não faz nada (sem auditoria: "rodada que não fez nada não audita").
  3. Chama a **função pura** `resolverOrigem({ sourceMetadata, primeiroTexto, ehPrimeiraMensagem, catalogo })`
     em `lib/origem/resolver.ts` — toda a regra de prioridade da seção 1 mora aqui e é testada sem banco.
  4. Se precisar, cria a origem automática; grava com `fn_definir_origem_do_contato`.
  5. Registra atividade na linha do tempo do contato ("Origem: Anúncio Corolla 2020 (automático)")
     — laço visível pela tela.
- Por que funciona na ordem certa: a ingestão (`lib/waha/ingest.ts`) grava o anúncio no contato
  **antes** de inserir a mensagem; o evento `message.received` nasce do insert, então quando o handler
  roda o `source_metadata` já está lá.
- Nenhuma chamada HTTP, nenhum trigger novo com efeito externo.
- Arquivos novos em `lib/origem/` **não nomeiam provider** (o `pnpm lint:channels` cobra isso): eles
  leem só o formato agnóstico de `lib/leads/atribuicao-de-anuncio.ts`.
- Destino (DoD 18): **núcleo** — a origem é dado de CRM comum a qualquer nicho; sem nenhuma origem
  cadastrada, nada muda para quem não usa (o contato só fica "Sem origem identificada").

---

## 4. A tela de configuração — "Origens dos clientes"

- Rota `app/app/settings/origens/page.tsx`, porta declarada em **`lib/navigation/catalogo.ts`**
  (grupo das configurações de atendimento/marketing, perto de "Conversões" e "Etiquetas"), com
  descrição: *"De onde seus clientes vêm: dê nome aos anúncios, crie links com mensagem pronta e
  regras por frase."*
- API: `app/api/v1/contact-origins/route.ts` (GET lista + contagem de contatos, POST cria) e
  `app/api/v1/contact-origins/[id]/route.ts` (PATCH renomear/cor/frases/ativar, DELETE lógico =
  desativar). Zod em todo body, `requireRole('manager')`, `requireSupportWrite(` antes do efeito,
  auditoria em `api_audit_log`, `Idempotency-Key` no POST. Mais `PATCH /api/v1/contacts/[id]/origem`
  para a troca manual no painel da conversa (`agent`+).
- O que o operador vê e faz (linguagem simples, sem "ad_id" na cara):
  - Lista de origens: nome, tipo ("Anúncio Facebook/Instagram", "Google", "Site", "Frase/link",
    "Manual"), quantos clientes vieram, última chegada, selo **"Novo — dê um nome"** nas criadas
    sozinhas (com a miniatura e o título do anúncio para reconhecer).
  - **Renomear** e escolher cor.
  - **Juntar** duas origens ("são o mesmo anúncio").
  - **Nova origem por frase/link**: nome + mensagem pronta → o sistema sugere o código curto, mostra o
    link `wa.me/<número da loja>?text=…` com botão **Copiar** e **QR Code**.
  - Desativar.
- Painel da conversa (`AnuncioDoContato.tsx` / CRMSidePanel): mostra "Origem: X" com um seletor para
  trocar à mão.
- Divisão de trabalho com o Codex (`docs/colaboracao-codex-claude.md`): banco, API, handler e
  `lib/` ficam com o Claude Code; páginas e componentes visuais seguem a regra do documento (feito em
  sequência, não em paralelo).

---

## 5. Filtro na Central (`/app/inbox`)

- `InboxFiltersValue` ganha `origem?: string | readonly string[]` (ids) — valor especial
  `"sem_origem"` para "Sem origem identificada".
- Dentro do botão **Filtros**, um novo seletor **"Origem"** ao lado de "Filtrar por tag", com as
  origens ativas, a cor, e a contagem.
- A lista (`app/api/v1/conversations/route.ts`) aceita `?origem=<id>&origem=<id>` e filtra por
  `contacts.origem_id` (no mesmo join que o filtro de etiquetas já usa), **sempre com
  `organization_id`**. Validação Zod do parâmetro (ids de outra organização simplesmente não casam).
- O filtro entra nos "filtros lembrados" (`lib/inbox/filtros-lembrados.ts`) e no link compartilhável.
- **Chip de origem** em cada item da lista (`ConversationListItem.tsx`), pequeno e com a cor da origem
  — é a "etiqueta" que o dono pediu.

---

## 6. Testes

| Tipo | O que prova | Arquivo previsto |
|---|---|---|
| Unit (função pura) | Ordem de prioridade (anúncio > campanha > frase > nada); frase sem acento/maiúscula; só 1ª mensagem; post orgânico não vira anúncio; grupo ignorado | `lib/origem/resolver.test.ts` |
| Unit (handler) | Não sobrescreve origem existente; cria origem automática uma vez só; falha não derruba; não audita quando não faz nada | `lib/origem/etiquetador.handler.test.ts` |
| Unit (GOWS) | Payload GOWS real (com `sourceID`/`sourceURL`/`ctwaClid`) passa por `gows.ts` e sai com `ad_id` e título — fixture capturada na Etapa 0 | `lib/waha/atribuicao-de-anuncio.test.ts` (caso novo) |
| Unit (link) | Gerador do `wa.me` codifica o texto certo e respeita tamanho | `lib/origem/link-com-mensagem.test.ts` |
| Invariante RLS (2 organizações) | Org A não lê/escreve origens da org B; `fn_definir_origem_do_contato` com org errada casa zero linhas; contato não aponta para origem de outra org; função não executável por `anon`/`authenticated` | `tests/invariants/origem-do-contato-isolamento.test.ts` |
| Invariante baseline | `install` + `update` do baseline com dados (backfill reaplicado não duplica) | coberto por `pnpm test:db` e `pnpm test:db:update` |
| Cercas existentes | `navegacao-completude`, `suporte-cobertura-de-efeitos`, `cron-audita-so-quando-ha-efeito`, `lint:channels`, `vocabulario-banco-x-typescript` (o `tipo` tem CHECK → entra no invariante) | já existem |
| E2E pela tela (DoD 12) | Banco fresco do baseline + `bootstrap-owner`; chega um webhook WAHA (formato GOWS) com anúncio → a conversa aparece com o chip; operador renomeia a origem na tela → chip muda; cria origem por frase, manda mensagem com a frase → etiqueta certa; filtro "Origem" mostra só as certas; "Sem origem identificada" funciona | `tests/e2e/origem-do-cliente.spec.ts`, evidência em `evidence/origem-do-cliente/` |

Comandos antes do PR: `pnpm gov:verify`, `pnpm test:db` (local, porque mexe em schema/RLS/webhook),
`pnpm test:unit` sem caminho, e a spec e2e.

---

## 7. Fragmento `.changes/`

`.changes/origem-do-cliente-na-central.md`:

```markdown
---
impacto: capacidade_nova
secao: adicionado
titulo: Origem do cliente — cada conversa mostra de qual anúncio ou link a pessoa veio
---

Cada contato novo do WhatsApp ganha automaticamente uma origem: o anúncio "Clique para o WhatsApp"
do Facebook/Instagram, a campanha do Google ou do site, ou uma frase/link com mensagem pronta
cadastrado em Configurações › Origens dos clientes. A origem aparece como etiqueta colorida na lista
da Central e pode ser usada no filtro "Origem". Anúncios novos entram sozinhos com o título da Meta e
podem ser renomeados. Contatos que já tinham vindo por anúncio recebem a origem na atualização.
```

---

## 8. Riscos

| Risco | O que fazemos |
|---|---|
| GOWS não entregar o `externalAdReply` (o código diz que traduz, mas não há prova com anúncio real em produção) | **Etapa 0** mede antes de tudo; as fontes 3/4 funcionam mesmo sem a Meta |
| Clientes que mandam mensagem pelo **WhatsApp Business no celular** antes do CRM receber podem perder o contexto | Medido na Etapa 0; o operador pode marcar à mão |
| Frase genérica demais ("Olá") etiqueta todo mundo errado | A tela avisa frase curta/genérica e recomenda o código curto (`#C20`) |
| Anúncio duplicado em vários conjuntos vira várias origens | Botão **Juntar** (`junta_em`) |
| Backfill pesado em banco grande | Em lotes/`where origem_id is null`; idempotente |
| Colisão de número de migration com outro PR | `pnpm checar:colisao-de-migration` antes do push e de novo antes do merge |
| Conflito com a sessão que mexe em `/app/settings/tenant` | Trabalho em branch/worktree própria a partir da `main`; nada naqueles arquivos |
| Área visual é do Codex | Seguir `docs/colaboracao-codex-claude.md` (em sequência) |

---

## 9. Etapas pequenas (cada uma vira um PR que funciona sozinho)

| Etapa | Entrega | O dono vê |
|---|---|---|
| **0 — Medir** (sem código) | Consultar produção: contatos com `source = 'meta_ads'`; dono clica num anúncio CTWA com celular de teste; capturar o payload GOWS (sem dados pessoais) como fixture | Resposta: "o anúncio chega / não chega" |
| **1 — Banco + etiquetador** | Migration + baseline + backfill + handler + testes unit e RLS | Nada na tela ainda; contatos ganham origem por baixo |
| **2 — Filtro e chip na Central** | Parâmetro `origem` na lista, seletor "Origem" no botão Filtros, chip na lista, troca manual no painel + e2e | Já dá para filtrar "quem veio do anúncio X" |
| **3 — Tela "Origens dos clientes"** | Renomear, cor, juntar, desativar, porta no catálogo de navegação + e2e | Dá nome bonito aos anúncios |
| **4 — Frases e link com mensagem pronta** | Regras por frase, gerador de link `wa.me` e QR Code + e2e | Rastrear anúncio de OLX/Webmotors/cartaz/bio |

Cada etapa: commit → push → PR → checks verdes → merge → tag `prod-AAAAMMDD-HHMM` → deploy na VPS
Hostinger **só depois do "sim" do dono**.

---

## Perguntas para o dono antes de começar

1. A origem deve ser **do cliente** (primeiro anúncio que o trouxe, e não muda) — como proposto — ou
   **de cada conversa** (se ele voltar meses depois por outro anúncio, a conversa nova ganha a origem
   nova)? *Recomendação: do cliente, e mostrar o anúncio novo dentro da conversa como já acontece.*
2. Posso começar pela **Etapa 0** (olhar a produção e pedir que você clique num anúncio seu com um
   celular de teste)?
