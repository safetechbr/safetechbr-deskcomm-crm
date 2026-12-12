# Plano — Inbox: mover a etapa do funil sem sair da resposta

**Spec:** [`docs/superpowers/specs/2026-12-11-inbox-etapa-no-compositor-design.md`](../specs/2026-12-11-inbox-etapa-no-compositor-design.md) (aprovada em 11/12/2026).
**Destino:** núcleo. **Sem** migration, rota nova ou mudança de schema.

## Estado da execução (atualizado em 11/12/2026)

**Correção de rota, achada no passo 2.** Este plano foi escrito lendo uma branch antiga. Na `main`, o seletor de etapa do painel lateral foi removido em 25/11/2026 (`e703fe04b`); o código dele ficou órfão em `CRMSidePanel.tsx`. Por isso, **vale o que está abaixo, com estas mudanças** (aprovadas pelo dono):

- **Descartados:** a "ponte de recarga" do painel (evento `inbox:negocio-movido`) e a troca de `EtapaDoNegocio` pelo hook compartilhado — não há seletor no painel para sincronizar. O painel **não foi tocado**.
- **O chip é o único caminho** de mover etapa no Inbox. Ele fica na linha das abas Responder / Nota interna, à direita (decisão de 12/12/2026, para não ganhar altura; antes estava em linha própria acima da caixa) (e não ao lado do botão de enviar), para não estourar a largura a 390px.
- **Feito e testado** (383 testes do Inbox verdes, `pnpm typecheck` zerado): `lib/inbox/negocio-da-conversa.ts`, `lib/inbox/filtrar-etapas.ts`, `hooks/inbox/useNegocioDaConversa.ts`, `useMoverEtapaDoNegocio.ts`, `useEscolherEtapa.ts`, `components/inbox/EtapaChip.tsx`, `PaletaDeEtapas.tsx`, o atalho `m` em `InboxKeyboardShortcuts` e a linha na ajuda `?`, e a ligação em `Composer` e `InboxLayout`. Fragmento em `.changes/`.
- **Passo 6 feito (11/12/2026):** `tests/e2e/inbox-mover-etapa-no-compositor.spec.ts`, 6 casos verdes (3 rodadas), contra Supabase local com `baseline.sql` (CLI 2.117.0, a versão do CI) e `next build` de produção. O banco confirma cada movimento; a 390px o chip cabe na coluna e tem alvo de 44px. Evidência em `evidence/inbox-mover-etapa-no-compositor/`; jornada J58 em `docs/testing/user-journey-map.md`; spec registrada em `SPECS_PARTE_*` do `e2e.yml`.
- **Efeito colateral corrigido:** o chip chama `useAuth`, e 13 arquivos de teste que montam o `Composer` sozinho passaram a quebrar (`useAuth must be used inside <AuthProvider>`). Cada um ganhou um mock de uma linha do `EtapaChip`.
- **Pendente:** o PR. Dívidas que não são desta feature: `tests/e2e/etapa-pela-conversa.spec.ts` ainda está no CI e testa o seletor removido; 37 arquivos de teste unitário (166 casos) já falham na `main` limpa neste Windows, e `usar-como-exemplo-para-ia.test.tsx` falha nela também.
- A divisão Claude/Codex do plano não foi seguida: o chip, a paleta e o atalho foram feitos na mesma sessão, porque não havia sessão do Codex para receber essa parte. Os componentes pedem uma olhada visual do Codex.

## O que a leitura do código mudou em relação à spec

A spec dizia "extrair o hook de mover e reusar". Três fatos do código pedem mais do que isso. Nenhum muda o desenho aprovado; os três viram passos do plano.

1. **O painel não usa react-query.** `CRMSidePanel` busca `/api/v1/contacts/:id/crm-summary` num `useEffect` e guarda em `useState` (o próprio arquivo explica que `invalidateQueries` não o alcança). Então o chip e o atalho **não têm de onde ler** a etapa atual e as etapas do funil, e o painel **não percebe** quando o chip move o lead. Precisa de (a) uma leitura compartilhada e (b) uma ponte de recarga. Passos 1 e 2.
2. **Não há paleta de comandos no projeto** (sem `cmdk`; só `dialog`, `alert-dialog` e `popover` em `components/ui`). A paleta do `m` é um `Dialog` com campo de busca e lista filtrada, sem dependência nova. Passo 5.
3. **Um contato pode ter vários negócios.** O painel tem um "negócio ativo" escolhido à mão (`leadAtivoId`); o chip não enxerga essa escolha. Ver a decisão em aberto abaixo.

## Decisão tomada pelo dono em 11/12/2026: "exatamente um"

**Com 2+ negócios abertos no mesmo contato, qual negócio o chip e o `m` movem?** Resposta: **nenhum** — só funcionam com exatamente um negócio aberto (opção recomendada abaixo).

- **Recomendado: só quando há exatamente um negócio aberto.** Com 2 ou mais, o chip some e o `m` avisa "Há mais de um negócio; mova pelo painel". Nunca move o negócio errado, e o caso comum (um negócio) fica rápido.
- Alternativa: sempre o primeiro. Mais simples, mas pode mover um negócio que o atendente não escolheu.

O plano abaixo segue a recomendada. Trocar é só mudar o filtro do passo 1.

## Ordem e dono (CLAUDE.md: Claude = estrutura, Codex = visual; feature que cruza é em sequência)

| Passo | O quê | Área | Dono |
|---|---|---|---|
| 1 | Leitura compartilhada do negócio | `hooks/` + `lib/` | Claude |
| 2 | Hook de mover + ponte de recarga do painel | `hooks/` + `components/inbox/CRMSidePanel.tsx` (troca mínima) | Claude |
| 3 | Chip de etapa no compositor | `components/inbox/` | Codex |
| 4 | Atalho `m` + ajuda | `components/inbox/` | Codex |
| 5 | Paleta de etapas | `components/inbox/` | Codex |
| 6 | Prova pela tela | `tests/e2e/` + `evidence/` | Claude dirige, Codex confere o visual |
| 7 | Fechamento (changes, docs, gates) | vários | Claude |

Os passos 3–5 só começam depois do 1–2 verdes, porque consomem os hooks deles.

---

## Passo 0 — Preparação (antes de codar)

1. `git fetch origin && git merge origin/main` na branch de trabalho (higiene de branches: atualizar **antes**). Se a árvore estiver suja e não for sua, parar e avisar.
2. Rodar a linha de base: `pnpm typecheck` e `pnpm vitest run components/inbox hooks/inbox` para ter o verde de partida registrado.
3. Ler o cabeçalho do que vai ser tocado: `components/inbox/CRMSidePanel.tsx` (função `EtapaDoNegocio`, ~linhas 535–610), `hooks/kanban/useBulkAction.ts`, `components/inbox/InboxKeyboardShortcuts.tsx`, `components/inbox/ShortcutsHelpDialog.tsx`.

## Passo 1 — Leitura compartilhada do negócio (Claude)

**Objetivo:** chip e atalho obtêm "o negócio aberto desta conversa + as etapas do funil" sem depender do estado interno do painel.

- Criar `lib/inbox/negocio-da-conversa.ts` — função **pura** `negocioMovivel(leads)`: devolve `{ lead, etapas }` quando há **exatamente um** lead com `status` aberto e `stage_id` e `etapas_do_funil` não vazios; senão `{ motivo: "sem_negocio" | "varios_negocios" | "sem_etapas" }`. Os tipos `LeadRow`/`etapas_do_funil` vêm de onde o painel já os declara (extrair o tipo mínimo, sem importar o componente).
- Criar `hooks/inbox/useNegocioDaConversa.ts` — `useQuery` em `["crm-summary", contactId]`, GET `/api/v1/contacts/${contactId}/crm-summary` pelo `apiClient` (mesma rota do painel, pelo mesmo motivo: cookie httpOnly), `enabled: !!contactId`, `staleTime` curto. Aplica `negocioMovivel` em `select`.
- **Testes** (escrever antes): `lib/inbox/negocio-da-conversa.test.ts` — zero leads, um lead aberto, dois abertos, um aberto e um ganho, sem etapas, lead sem `stage_id`. `hooks/inbox/useNegocioDaConversa.test.tsx` — resposta válida, erro da API (não vira "sem negócio": expõe o erro), `contactId` nulo.
- **Anti-pattern a evitar:** falha de leitura não pode parecer "sem negócio" (o painel já distingue; manter o mesmo cuidado).
- **Pronto quando:** testes novos verdes, `pnpm typecheck` zerado.

## Passo 2 — Hook de mover + ponte de recarga (Claude)

**Objetivo:** uma só implementação de "mover etapa", usada pelo painel, pelo chip e pelo atalho; e o painel e o chip sempre concordam.

- Criar `hooks/inbox/useMoverEtapaDoNegocio.ts`, extraído de `EtapaDoNegocio`:
  - recebe `{ leadId, pipelineId, contactId }`;
  - `mover(stageId)` chama `useBulkAction(pipelineId)` com `{ action: "move", lead_ids: [leadId], params: { stage_id } }` (mesmo caminho do "Mover para…" do Kanban: posiciona no banco, emite atividade/evento/auditoria);
  - sucesso: `toast.success(t("Etapa atualizada."))`, `invalidateQueries(["crm-summary", contactId])` **e** dispara `window.dispatchEvent(new CustomEvent("inbox:negocio-movido", { detail: { contactId } }))`;
  - erro: `useBulkAction` já mostra o erro (`showApiError`); o hook **não** altera estado local;
  - etapa `is_lost`: o hook **não move**; devolve `{ precisaMotivo: true }` para quem chamou abrir o `LoseLeadDialog`.
- **Ponte de recarga:** em `CRMSidePanel`, um `useEffect` escuta `inbox:negocio-movido` e, se `detail.contactId === contactId`, chama `recarregar()` (que já existe e é o mesmo caminho do "Tentar de novo"). É a única forma de o painel perceber a mudança sem convertê-lo para react-query (refatoração grande e fora do escopo).
- **Troca mínima no painel:** `EtapaDoNegocio` passa a usar `useMoverEtapaDoNegocio`. Comportamento, textos e `data-testid` (`inbox-etapa-do-negocio`, `inbox-etapa-select`) **não mudam**.
- **Testes:** `hooks/inbox/useMoverEtapaDoNegocio.test.tsx` — move com sucesso (chama o bulk com os parâmetros certos, toast, invalida, dispara o evento), erro da API (sem toast de sucesso, sem evento), etapa de perda (não chama o bulk, devolve `precisaMotivo`). Teste do painel: ao receber o evento do mesmo contato, recarrega; de outro contato, ignora. Conferir que os testes existentes do painel (`CRMSidePanel.carteira.test.tsx`) seguem verdes.
- **Pronto quando:** testes verdes; o seletor do painel move exatamente como antes (provado no passo 6).

## Passo 3 — Chip de etapa no compositor (Codex)

> Decisão fechada: o chip só aparece com exatamente um negócio aberto (ver acima).

**Objetivo:** mostrar a etapa atual ao lado do botão de enviar e permitir trocar com um clique.

- Criar `components/inbox/EtapaChip.tsx`: usa `useNegocioDaConversa(contactId)` e `useMoverEtapaDoNegocio`. Renderiza um botão-chip com o nome da etapa; abre um `Popover` com as etapas; escolher move na hora. Etapa de perda abre o `LoseLeadDialog` (mesmo do painel). Sem negócio movível: **não renderiza nada**.
- Encaixe em `Composer.tsx`: **uma** linha de uso perto do botão de enviar (a faixa em torno da linha ~1047), alimentada por `currentContactId`, que o compositor já recebe. Respeita `active`. Não adicionar prop nova se `currentContactId` bastar.
- **Restrições de UI da casa:** alvo de toque 44px até `lg` (como os outros botões do compositor); texto via `useT`; nada de cor solta (tokens do Tailwind 4); chip **desabilitado** enquanto `isPending`.
- **RBAC:** o servidor já recusa quem não pode (`requireRole` na rota de bulk). No cliente, esconder o chip para `viewer` com `roleAtLeast`, o mesmo critério do painel — conferir qual é no `EtapaDoNegocio` antes de copiar.
- **Testes:** `EtapaChip.test.tsx` — não renderiza sem negócio / com vários negócios; mostra a etapa atual; escolher chama o mover; perda abre o diálogo; `viewer` não vê. Rodar `Composer.test.tsx` e `Composer.sugestao.test.tsx` para garantir que nada do compositor regrediu.

## Passo 4 — Atalho `m` + ajuda (Codex)

- `InboxKeyboardShortcuts.tsx`: nova prop `onMoverEtapa: () => void` e `useHotkeys("m", ..., { enabled: ativo, preventDefault: true })`, junto dos outros. Herda a regra existente de não disparar com a confirmação de fechar aberta.
- `ShortcutsHelpDialog.tsx`: nova linha `{ keys: "m", description: "Mover etapa do funil" }`.
- `InboxLayout.tsx` (perto da linha ~1298): passar `onMoverEtapa` (abre a paleta) e renderizar a paleta; respeitar `supportReadonly` como `onClaim`/`onClose` já fazem (modo suporte só leitura = no-op).
- **Verificar a regra "atalho não dispara digitando":** `react-hotkeys-hook` ignora campos de formulário por padrão; **provar** que `m` dentro da caixa de resposta digita a letra e não abre a paleta (o `r` já depende disso).
- **Testes:** estender `InboxKeyboardShortcuts.test.tsx` — `m` chama `onMoverEtapa`; não chama digitando em `textarea`; não chama com `enabled=false`.

## Passo 5 — Paleta de etapas (Codex)

- Criar `components/inbox/PaletaDeEtapas.tsx`: `Dialog` com campo de busca focado ao abrir, lista filtrada por substring sem acento e sem diferença de maiúscula (digitar "neg" acha "Negociando"), setas ↑/↓ navegam, Enter escolhe, Esc fecha. Mesma fonte de dados (`useNegocioDaConversa`) e mesma ação (`useMoverEtapaDoNegocio`); etapa de perda abre `LoseLeadDialog`.
- Sem negócio movível, a paleta **não abre** e mostra `toast.info` com o motivo ("Esta conversa não tem negócio aberto" / "Há mais de um negócio; mova pelo painel").
- A função de filtro vai para `lib/inbox/filtrar-etapas.ts` (pura, testável) — Claude pode escrevê-la junto do passo 1.
- **Testes:** `lib/inbox/filtrar-etapas.test.ts` (acento, caixa, vazio, sem resultado); `PaletaDeEtapas.test.tsx` (abre focada, filtra, Enter move, Esc fecha, estado vazio).

## Passo 6 — Prova pela tela (DoD 12)

Curl não prova UX. Ambiente fresco estilo VPS: Supabase local pg15 com `supabase/baseline.sql`, `scripts/bootstrap-owner.ts`, `next build` + `next start`, **sem** envs opcionais.

- Spec `tests/e2e/inbox-mover-etapa-no-compositor.spec.ts`, dirigindo o frontend:
  1. conversa com um negócio → o chip mostra a etapa; trocar pelo chip → toast "Etapa atualizada" e o **painel lateral mostra a mesma etapa** (prova da ponte do passo 2);
  2. trocar pelo **painel** → o chip acompanha;
  3. `m` abre a paleta, digitar "neg" + Enter move; `m` dentro da caixa de resposta **digita** a letra;
  4. etapa de **perda** pede o motivo e só move depois de confirmar;
  5. contato com dois negócios abertos → sem chip, `m` avisa;
  6. a etapa nova aparece em atividade/auditoria (o efeito do bulk não foi pulado).
- Medidas de layout **por ferramenta** (`getBoundingClientRect`), nunca a olho: chip dentro do compositor e **sem transbordo a 390px** (o achado aberto do repo é exatamente o transbordo mobile; esta feature não pode agravá-lo).
- Evidência (screenshots/trace) em `evidence/inbox-mover-etapa-no-compositor/`, versionada.
- Registrar a jornada em `docs/testing/user-journey-map.md` e atualizar achados se algum aparecer. Bug achado: corrigir na causa raiz, commit próprio.
- A spec nova precisa entrar em uma `SPECS_PARTE_*` de `.github/workflows/e2e.yml` (o teste `e2e-cobertura-completa` reprova spec fora do CI sem motivo).

## Passo 7 — Fechamento

- **Fragmento** `.changes/inbox-mover-etapa-no-compositor.md` com `impacto: capacidade_nova`, `secao: alterado`, título e uma nota pública curta (vira changelog da LP). Conferir com `pnpm release:conferir`.
- **Living System Checklist** respondido (artefatos concretos): entrada = chip + `m` + painel; saída = atividade/evento/auditoria do bulk; aparece na tela = chip, painel, ajuda `?`; sem tela nova, portanto **nada a declarar** em `lib/navigation/catalogo.ts`; laço de retorno = o painel e o chip recarregam do servidor, e erro nunca muda a tela.
- **Gates:** `pnpm typecheck`, `pnpm lint`, `pnpm test:unit` (**sem caminho**; o rodapé é a autoridade e o exit code manda), `pnpm cercas`, `pnpm format:check`. `pnpm test:db` **não** é necessário (não toca schema), mas registrar isso na descrição do PR.
- **Doc de estado:** se `docs/current-state.md` ou o mapa de atalhos citar a lista de atalhos do Inbox, atualizar (DoD 16: procurar afirmação de estado sobre o que mudou, só nos documentos de autoridade).
- **Commit/PR:** só quando o dono pedir. Mensagem em português, escopo `inbox`.

## Riscos e como o plano os trata

| Risco | Tratamento |
|---|---|
| Duas fontes de verdade (painel em `useState`, chip em react-query) divergem | Ponte de recarga (passo 2) + o passo 6 prova a concordância nos dois sentidos |
| Mover o negócio errado com vários negócios | Regra "exatamente um aberto" (decisão em aberto); testada nos passos 1 e 6 |
| `m` interferir na digitação | Teste explícito no passo 4 e prova no passo 6 |
| Compositor (1138 linhas) crescer demais | Chip é componente próprio; no `Composer` entra **uma** linha |
| Transbordo a 390px | Medida por ferramenta no passo 6 |
| Etapa de perda mover sem motivo | O hook nunca move `is_lost`; testado no passo 2 |
| `LoseLeadDialog` exige campos da etapa (`#3038` no painel) | Reusar o mesmo diálogo com as mesmas props que o painel passa; conferir no passo 3 |

## Definição de pronto da feature

Todos os testes novos e os existentes de `components/inbox` e `hooks/inbox` verdes; gates do passo 7 verdes; spec Playwright verde no CI com evidência versionada; seletor do painel **idêntico** ao anterior; fragmento em `.changes/`; nenhuma migration, rota ou env nova.
