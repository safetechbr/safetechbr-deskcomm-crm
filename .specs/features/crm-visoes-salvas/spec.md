# CRM Visões salvas e filtros na lista do funil

**Slug:** `crm-visoes-salvas`
**Status:** Approved em 2026-12-02 pelo responsável, com as recomendações V1 a V5 como estão (visão pessoal, dias na etapa incluso, limite de 20 por pessoa e funil, sem visão no Quadro, texto de busca visível e editável). P3 (visão compartilhada) fica fora do primeiro corte.
**Continua:** issue #3172, fatias 2 e 3 (a fatia 1, a lista paginada do funil, já está entregue)
**Base lida (CONFIRMADO):** `app/api/v1/pipelines/[id]/leads/route.ts`, `components/kanban/ListaDoFunil.tsx`, `hooks/kanban/useLeadsPaginados.ts`, `components/kanban/FilterBar.tsx`, `lib/kanban/filters.ts`

---

## Problem Statement

A lista do funil mostra uma linha por negócio, paginada no banco, mas só na ordem do quadro (`position_in_stage`) e sem nenhum filtro. O cabeçalho de `ListaDoFunil.tsx` diz o motivo: a barra de filtros do quadro filtra **em memória** o funil inteiro que o quadro já leu, e a lista nunca tem o funil inteiro. Filtrar em memória uma página faria a lista mentir ("nenhum negócio com esta etiqueta" quando existe na página 7).

Resultado para quem opera: num funil grande, não há como pedir "os meus negócios abertos há mais de 7 dias na etapa Proposta" e guardar essa pergunta para voltar a ela amanhã. Não existe nenhuma tabela de visões salvas (conferido no baseline).

## Goals

- [ ] O operador filtra e ordena a lista do funil **na consulta** (banco), e a resposta continua honesta: a página que volta é a do filtro, com `has_more` verdadeiro.
- [ ] O operador salva uma combinação de filtros e ordem com nome, e a reabre com um clique.
- [ ] Visão salva respeita a mesma visibilidade de lead que a lista já respeita (RLS e `fn_can_view_lead`). Salvar uma visão nunca amplia o que alguém enxerga.

## Out of Scope

| Item | Motivo |
| --- | --- |
| SLA / prazo por etapa e alerta de estouro | Outra feature. É regra de negócio nova (prazo configurável por etapa, quem avisa, quando). Esta spec só habilita **filtrar** por "dias na etapa". |
| Listas inteligentes que se atualizam e disparam ação (segmentos para campanha) | Segmento de campanha mexe com opt-out, janela de envio e anti-banimento. Fora. |
| Escolha de colunas e seleção em lote na lista | Fatia 3 da #3172 na parte de colunas/lote. Ficam para uma spec própria depois desta. |
| Visão salva no Quadro (Kanban) e no Calendário | O quadro filtra em memória hoje e funciona. Primeiro corte é só a Lista. |
| Compartilhar visão com a equipe toda | Ver Decisão V2. O primeiro corte propõe visão **pessoal**. |
| Busca global de leads por REST (`GET /api/v1/leads`) | Pendência separada, bem menor. Não entra aqui. |

---

## User Stories

### P1: Filtros e ordenação na consulta ⭐ MVP

**User Story:** Como operador, quero filtrar e ordenar a lista do funil para achar os negócios que importam sem paginar tudo.

**Why P1:** Sem isto, uma visão salva não tem o que guardar. Entrega valor sozinho, sem tabela nova.

**Acceptance Criteria:**

1. WHEN a rota `GET /api/v1/pipelines/[id]/leads` recebe filtros THEN o sistema SHALL aplicá-los na consulta SQL (nunca em memória sobre a página), e `meta.has_more` SHALL refletir a página **filtrada**.
2. Os filtros aceitos SHALL ser os mesmos que `LeadFilters` (`lib/kanban/filters.ts`) já nomeia: dono (inclui `unassigned` e agente), status, etiqueta (uma ou várias, com E/OU), busca, canal, faixa de valor em centavos com a moeda, atrasado, motivo de perda e categoria. Mais um filtro **novo**: dias parado na etapa (maior ou igual a N), calculado de `crm_leads.stage_changed_at`.
3. WHEN a ordem é pedida THEN a rota SHALL aceitar uma lista fechada de colunas ordenáveis (etapa, valor, última atividade, dias na etapa, criado em) e SHALL manter o desempate por `id`, para a mesma URL devolver sempre as mesmas linhas.
4. WHEN um filtro ou uma ordem é inválido THEN a rota SHALL responder 422 com o nome do parâmetro. **Não** pode ignorar em silêncio, porque a resposta mentiria sobre a pergunta (mesmo princípio de `paginaPedida`).
5. WHEN o valor filtrado vem sem moeda THEN o sistema SHALL seguir a regra já escrita em `LeadFilters`: sem `valueCurrency`, nenhum lead é comparável.
6. A UI da aba Lista SHALL ganhar a barra de filtros que lê/escreve a URL, reaproveitando o vocabulário e os rótulos do `FilterBar` do quadro. Filtro ativo SHALL ser visível, e "limpar tudo" SHALL existir.
7. `organization_id` continua vindo do cookie validado, nunca da URL ou do corpo. Funil de outro tenant continua 404.

**Independent Test:** funil com mais de 200 negócios. Filtrar por etiqueta presente só na página 7 e ver o negócio aparecer na página 1 do resultado. Prova pela tela, com screenshot.

---

### P2: Salvar, nomear e reabrir visões

**User Story:** Como operador, quero guardar o filtro que uso toda manhã para abri-lo com um clique.

**Acceptance Criteria:**

1. WHEN o operador clica em "Salvar visão" com filtros/ordem ativos THEN o sistema SHALL pedir um nome, gravar a combinação e listar a visão ao lado das abas da Lista.
2. WHEN o operador abre uma visão THEN a URL SHALL refletir os filtros, para o link poder ser copiado e reaberto.
3. WHEN a visão guarda um valor que deixou de existir (etiqueta apagada, etapa removida, dono que saiu da organização) THEN o sistema SHALL abrir a visão mesmo assim, avisar qual critério não se aplica mais, e **não** descartar o resto em silêncio.
4. WHEN o operador renomeia ou apaga uma visão sua THEN o sistema SHALL fazê-lo e registrar no audit log. Apagar visão não apaga negócio nenhum.
5. Limite de visões por pessoa e por funil SHALL ser aplicado no servidor (Decisão V3).
6. Visão é do **funil** em que foi criada. Trocar de funil não carrega a visão do outro.

**Independent Test:** salvar "Meus abertos parados há 7+ dias", sair, voltar, abrir; mesma lista. Apagar uma etiqueta usada e reabrir: aviso visível, lista ainda abre.

---

### P3: Visão compartilhada com a equipe

Só entra se a Decisão V2 for "sim". Manager+ publica a visão para todos do funil. Visão compartilhada continua filtrando pelo que **cada** pessoa pode ver. Não é entregue no primeiro corte.

---

## Modelo de dados proposto (a confirmar no design)

Tabela nova `crm_saved_views`, tenant-aware:

| Coluna | Observação |
| --- | --- |
| `id uuid`, `organization_id uuid not null` | Padrão da casa, com FK e `on delete cascade` |
| `pipeline_id uuid not null` | FK para `crm_pipelines`, cascade |
| `owner_user_id uuid not null` | FK, nunca string de e-mail |
| `name text not null` | Único por (`organization_id`, `pipeline_id`, `owner_user_id`, `lower(name)`) |
| `definition jsonb not null` | Filtros + ordem, **validada por um schema Zod central**. A UI nunca lê caminho do jsonb direto (anti-padrão 6 do `CLAUDE.md`) |
| `created_at`, `updated_at` | |

- RLS `tenant_isolation_crm_saved_views_all`, mais restrição de dono (cada pessoa só lê, altera e apaga as suas) até a Decisão V2 dizer outra coisa.
- Migration versionada com `-- manifest:` no cabeçalho, apêndice idempotente no `supabase/baseline.sql`, e revogação de `anon` nas funções novas, conforme a doutrina de migrations. Teste de isolamento entre dois tenants obrigatório.
- A visão guarda **identificadores** (id de etapa, de dono, etiqueta) e não rótulos, para renomear etapa não quebrar visão.

## Decisões (V1 a V5 aprovadas em 2026-12-02, conforme a recomendação)

| ID | Pergunta | Decisão |
| --- | --- | --- |
| V1 | Filtro "dias parado na etapa" entra já nesta spec? | **Sim.** É o que mais se aproxima de SLA sem criar regra nova, e o dado (`stage_changed_at`) já existe. |
| V2 | Visão é pessoal ou compartilhada? | **Pessoal no primeiro corte.** Compartilhada (P3) traz pergunta de quem pode publicar e quem pode apagar. |
| V3 | Limite de visões? | 20 por pessoa por funil. Número de partida, ajustável. |
| V4 | A visão salva também vale no Quadro? | **Não** no primeiro corte (ver Out of Scope). |
| V5 | A busca de texto entra no filtro salvo? | **Sim**, mas o texto livre fica visível e editável ao abrir a visão. |

## Riscos conhecidos

- **Desempenho.** O `range` só corta o que volta; o custo real é o banco avaliar `fn_can_view_lead` em cada linha antes de ordenar (medido pelo mantenedor: 3.901 chamadas, cerca de 3,8 s na página 1 num funil de 3.901 negócios). Filtro e ordem novos podem **não** ser cobertos pelo índice `idx_crm_leads_org_pipeline_position_id`. O design precisa medir cada ordem nova num funil grande e decidir os índices antes de liberar a coluna como ordenável.
- **Moeda.** Valor sem moeda é incomparável (regra já fixada). A UI precisa dizer isso em vez de devolver lista vazia sem explicação.
- **Vocabulário do funil.** `vocabulary` permite renomear lead/negócio. Rótulos da barra e do aviso de critério inválido SHALL usar o vocabulário do funil e passar pelo dicionário de i18n (a cerca `i18n-espanhol-cobre-a-tela`).

## Mapa de requisitos

| ID | Requisito | Story |
| --- | --- | --- |
| VISOES-01 | Filtros aplicados na consulta, `has_more` honesto | P1 |
| VISOES-02 | Mesmo vocabulário de filtros do quadro + dias na etapa | P1 |
| VISOES-03 | Ordenação por lista fechada, com desempate | P1 |
| VISOES-04 | 422 para filtro/ordem inválido, nunca silêncio | P1 |
| VISOES-05 | Barra de filtros na Lista, estado na URL | P1 |
| VISOES-06 | Salvar, nomear, reabrir, renomear, apagar visão pessoal | P2 |
| VISOES-07 | Critério que sumiu avisa e não derruba a visão | P2 |
| VISOES-08 | Isolamento por tenant e por dono, com teste de dois tenants | P2 |
| VISOES-09 | Audit log em criar/renomear/apagar visão | P2 |
| VISOES-10 | Compartilhar com a equipe | P3 (condicionado a V2) |

## Gates de aceite (quando houver implementação)

`pnpm typecheck`, `pnpm lint`, vitest dos arquivos tocados, `pnpm test:db` (schema e isolamento), Playwright da aba Lista (com screenshot em `evidence/`), medida de tempo da página em funil grande, e `pnpm exec vitest run tests/unit/i18n-espanhol-cobre-a-tela.test.ts`.
