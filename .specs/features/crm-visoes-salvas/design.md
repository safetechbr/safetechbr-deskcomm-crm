# CRM Visões salvas e filtros na lista do funil — Design

**Spec:** `.specs/features/crm-visoes-salvas/spec.md` (Approved em 2026-12-02)
**Status:** Approved (2026-12-02). DV1 a DV4 aprovadas pelo responsável, todas conforme a recomendação.
**Base lida no código:** `app/api/v1/pipelines/[id]/leads/route.ts`, `hooks/kanban/useLeadsPaginados.ts`, `components/kanban/ListaDoFunil.tsx`, `components/kanban/FilterBar.tsx`, `lib/kanban/filters.ts`, `lib/kanban/marcadores-do-card.ts`, `lib/channels/selo-do-canal.ts`, `supabase/baseline.sql` (colunas e índices de `crm_leads`).

## O que o código de hoje nos diz

| Fato | Onde | Consequência |
| --- | --- | --- |
| A rota lê `crm_leads` com `select("*")`, filtra por funil e organização, ordena por `position_in_stage`, depois `id`, e usa `range(de, de + porPagina)` (uma linha a mais para o `has_more`) | `pipelines/[id]/leads/route.ts` | O ponto de extensão é este `select`. Cada filtro novo vira um predicado nele, **antes** do `range` |
| `applyFilters` é função pura **em memória**, no cliente | `lib/kanban/filters.ts` | Ela é a **especificação** do significado de cada filtro. A versão do servidor tem de dar o mesmo resultado, ou o mesmo filtro responde diferente no Quadro e na Lista |
| Etiqueta: o cliente casa em **três caixas** (negócio, contato, conversa). O E exige todas as etiquetas **na mesma caixa**, e o OU entre caixas é de fora (`cardTemTodasNaMesmaCaixa`) | `filters.ts`, `marcadores-do-card.ts` | Só `crm_leads.tags` está na tabela. As etiquetas do contato e da conversa estão em **outras tabelas**. É a parte mais difícil (DV1) |
| Canal: `canalDoLead(l.source)` mapeia `source` (`whatsapp`, `whatsapp_operador`, `instagram`, `facebook`) para sigla (WA, IG, FB) | `selo-do-canal.ts` | Filtro por canal vira `source in (...)`. Um `source` que não é rede não tem sigla e não casa nenhum canal |
| Categoria de motivo de perda **não é coluna**: sai de `settings.lost_reasons` do funil | `filters.ts` (`ContextoDosFiltros`) | O servidor resolve a categoria em uma lista de `lost_reason` lendo o funil, e filtra por `lost_reason in (...)` |
| Moeda: o valor só compara com `valueCurrency`; lead sem moeda é da moeda da organização | `filters.ts` (#1531) | O predicado é `(currency = X or currency is null)`. Sem `valueCurrency`, o filtro de valor **não devolve nada** e a UI explica |
| "Atrasado" usa `diaDeHojeLocal()` (o dia de quem olha, não UTC, #2935) | `filters.ts` | O servidor recebe a data de hoje do cliente como parâmetro. Nunca `now()::date` do banco |
| Tempo na etapa: `crm_leads.stage_changed_at`, com `created_at` de reserva quando nulo | `lib/metrics/tempo-da-etapa.ts` | Ordenar por "dias na etapa" é ordenar por `coalesce(stage_changed_at, created_at)` |
| Único índice que serve a lista hoje: `idx_crm_leads_org_pipeline_position_id` (migration 0739). Existem também `org_last_activity`, `org_pipeline_status`, `tags_gin` | baseline | Toda ordem nova precisa de medida. A rota já documenta que o `range` só corta o que **volta** |

## DV1 — Decisão a confirmar: como o filtro vira SQL

A etiqueta cruza três tabelas e o PostgREST puro não escreve `tags do contato` de forma limpa. Três caminhos:

| | A. Query builder do PostgREST (como a rota é hoje) | B. Função SQL `security invoker` chamada por RPC | C. Filtrar em memória sobre uma página maior |
| --- | --- | --- | --- |
| Etiqueta nas 3 caixas | Só a do negócio, ou join embutido frágil | Resolvida no SQL, uma vez | Possível, mas errada |
| RLS e `fn_can_view_lead` | Aplicadas pela leitura normal | Aplicadas (`security invoker`) | Aplicadas |
| Desempenho | Bom para colunas simples | Controlável | **Proibido**: é exatamente o defeito que a rota recusa ("a lista mentiria com convicção") |
| Superfície nova | Nenhuma | Função nova, `revoke` de `anon`/`PUBLIC`, entra no baseline | Nenhuma |

**Recomendação:** começar por **A** para tudo que é coluna de `crm_leads` (dono, status, canal, valor, atrasado, motivo, dias na etapa, busca, etiqueta do **negócio**), e decidir sobre **B** numa tarefa de spike (V1 abaixo) **antes** de prometer etiqueta de contato e conversa. Se o spike mostrar que A não dá o mesmo resultado que `applyFilters`, a Lista entrega a etiqueta do negócio e **diz na tela** que a do contato/conversa ainda não filtra ali. Mentir por omissão não é opção.

## Componentes

### `lib/leads/filtros-da-lista.ts` (novo)
- Um schema Zod **único** do conjunto de filtros + ordem, chamado de `FiltrosDaListaSchema`. Quem usa: a rota (valida a URL), a tabela de visões (valida o `definition`) e o hook da tela.
- Nomes de parâmetro de URL reaproveitam os do `filtersFromParams`: `owner`, `status`, `tag` (repetível), `modo`, `q`, `canal`, `overdue`, `motivo`, `categoria`. Acrescenta `valor_min`, `valor_max`, `moeda`, `dias_na_etapa_min`, `ordem` (`coluna:asc|desc`) e `hoje` (data local do cliente, para "atrasado").
- Coluna ordenável é lista **fechada**: `etapa`, `valor`, `ultima_atividade`, `dias_na_etapa`, `criado_em`. Qualquer outra dá 422 (VISOES-04).
- Função pura `aplicarNaConsulta(query, filtros, contexto)` que traduz cada filtro em predicado. O teste de **paridade** (T3) roda `applyFilters` e a versão SQL sobre o mesmo conjunto de leads e exige o mesmo resultado.

### Rota `GET /api/v1/pipelines/[id]/leads` (alterada)
- Mantém: `requireRole("viewer")`, funil de outro tenant → 404, `organization_id` do cookie, `LEADS_POR_PAGINA_MAX`, desempate por `id`, `has_more` por linha extra.
- Muda: valida os filtros com o schema (422 nomeando o parâmetro), aplica `aplicarNaConsulta` e a ordem pedida. Sem nenhum parâmetro novo, o resultado é **idêntico** ao de hoje (regressão testada).
- Categoria de perda: lê `settings.lost_reasons` do funil já carregado para o 404 e converte em `lost_reason in (...)`.

### Tabela `crm_saved_views` + rotas (P2)
- Colunas conforme a spec. `definition jsonb` é validado por `FiltrosDaListaSchema` **na gravação** e **na leitura** (visão antiga com chave desconhecida abre com aviso, não quebra).
- A visão guarda **ids** (etapa, dono, etiqueta canônica) e nunca rótulos.
- Rotas: `GET/POST /api/v1/pipelines/[id]/saved-views`, `PATCH/DELETE .../saved-views/[viewId]`. Todas com `requireRole("viewer")` (leitura e escrita da **própria** visão não pedem papel acima do que ler a lista já pede), `requireSupportWrite(` antes do efeito nas mutantes, `audit()` em criar/renomear/apagar, e `Idempotency-Key` no POST.
- Limite de 20 por (pessoa, funil) aplicado **no servidor**, com 409 e mensagem em linguagem de operação. O índice único em `lower(name)` devolve 409 para nome repetido.
- RLS: política de tenant (`fn_user_org_ids()`), **mais** `owner_user_id = auth.uid()` em todas as operações. Sem política que deixe manager ver a visão alheia (isso é P3).

### Aba Lista (UI)
- `ListaDoFunil.tsx` ganha: barra de filtros (reaproveita rótulos e vocabulário do `FilterBar`, não o componente, porque o `FilterBar` opera em memória sobre a lista do quadro), cabeçalhos ordenáveis, selo de filtro ativo, "limpar tudo", e o menu de visões (Salvar / Abrir / Renomear / Apagar).
- O estado vive **na URL**. `useLeadsPaginados` passa a receber os filtros e entra na chave de cache com eles; mudar filtro volta para a página 1.
- A barra de filtros do quadro continua sem alcançar a Lista (o aviso no cabeçalho de `ListaDoFunil.tsx` será atualizado para dizer que a Lista tem a barra **dela**).
- Critério que não se aplica mais (VISOES-07): a visão abre, o critério inválido é descartado, e um aviso nomeia o que foi descartado. Nunca descarta em silêncio.
- Todo texto novo passa por `t(...)` e entra em `lib/i18n/dicionario.ts` (cerca `i18n-espanhol-cobre-a-tela`).

## Banco: migration e índices

- **Migration versionada** `<timestamp>_<NNNN>_crm_saved_views.sql` com `-- manifest:` no cabeçalho, e apêndice idempotente no `supabase/baseline.sql`. O `NNNN` **não** pode ser tirado do disco: rodar `pnpm checar:colisao-de-migration` com o arquivo já criado. O projeto em `Documents/M Auto` não é repositório git, então a checagem contra a `main` do produto não roda aqui; o número tem de ser conferido onde a migration entrar.
- Função, se DV1 escolher B: `revoke execute ... from public, anon` **e** `grant` só ao necessário (as duas origens, conforme a doutrina), coberta por `hardening-definer-varredura`.
- **Índices:** nenhum é prometido agora. A tarefa V2 mede cada ordem nova num funil grande (no mínimo o de 3.901 negócios citado na rota) e só então cria o índice que a medida justificar. Índice em tabela quente (`crm_leads`) exige `create index if not exists` idempotente e atenção ao lock, como o comentário da 0739 já registra.

## Como cada requisito é satisfeito

| ID | Como |
| --- | --- |
| VISOES-01 | `aplicarNaConsulta` antes do `range`; `has_more` continua pela linha extra |
| VISOES-02 | Mesmos nomes e semântica do `LeadFilters`, mais `dias_na_etapa_min` sobre `coalesce(stage_changed_at, created_at)`; teste de paridade com `applyFilters` |
| VISOES-03 | Lista fechada de colunas, `id` como desempate, 422 para o resto |
| VISOES-04 | Schema Zod único; nunca ignora parâmetro inválido |
| VISOES-05 | Estado na URL, barra própria da Lista, "limpar tudo" |
| VISOES-06 | Rotas `saved-views` + menu na Lista |
| VISOES-07 | Reabertura valida o `definition`, descarta o inválido **com aviso** |
| VISOES-08 | RLS de tenant + dono; invariante com dois tenants e duas pessoas |
| VISOES-09 | `audit()` nas três mutações |
| VISOES-10 | Fora do primeiro corte |

## Estratégia de testes

| Camada | Gate |
| --- | --- |
| Schema, tradução de filtro, paridade com `applyFilters` | `pnpm exec vitest run lib/leads/filtros-da-lista.test.ts` |
| Rota (422 por parâmetro, 404 de outro tenant, regressão sem filtros) | `pnpm exec vitest run "app/api/v1/pipelines/[id]/leads/route.test.ts"` |
| Rotas de visão (limite 20, nome repetido, `Idempotency-Key`, audit, `requireSupportWrite`) | vitest dos `route.test.ts` |
| RLS e isolamento (2 tenants, 2 pessoas do mesmo tenant) | `pnpm test:db` (Docker) |
| Tela (filtrar a página 7, salvar, reabrir, critério sumido) | Playwright da aba Lista + screenshots em `evidence/` |
| Desempenho | Medida de tempo da página 1 e da página N, por ordem, num funil grande (V2) |
| i18n | `pnpm exec vitest run tests/unit/i18n-espanhol-cobre-a-tela.test.ts` |
| Fim | `pnpm typecheck`, `pnpm lint` nos arquivos tocados |

**Aviso de ambiente:** `pnpm test:db` completo exige repositório git (etapa `conferir-isolamento-do-kit.sh`). Neste ambiente só roda por cópia do script, como foi feito na feature Se/Senão. A validação completa precisa acontecer num clone git antes de qualquer PR.

## Decisões de design (aprovadas em 2026-12-02, conforme a recomendação)

- **DV1** Caminho A com spike antes de B (recomendado), ou B direto, ou etiqueta só do negócio no primeiro corte.
- **DV2** O parâmetro `hoje` vem do cliente (recomendado, preserva o #2935) ou do servidor em UTC.
- **DV3** Visão guarda ids e **não** rótulos, e visão com critério inválido abre com aviso (recomendado) ou é marcada como quebrada e não abre.
- **DV4** Dois cortes de entrega: **P1 sozinho primeiro** (sem tabela, sem migration) e P2 depois (recomendado), ou os dois juntos.

---

## Resultado de V1 e V2 (2026-12-02)

### V1 — etiqueta e mapa de filtros

**As etiquetas do contato e da conversa não são colunas de `crm_leads`.** A rota do quadro (`pipelines/[id]/board/route.ts`) as anexa em código, com duas leituras extras (`contacts.tags` e `conversations.tags`). A rota da Lista nem faz isso hoje: `select("*")` devolve só `crm_leads.tags`.

**O caminho A funciona, com um precedente na casa.** A migration 0323 criou o campo calculado `tags_do_contato(c public.conversations)`, `SECURITY INVOKER`, para o Inbox filtrar `tags.cs.{x},tags_do_contato.cs.{x}` num único `or=`, sem lista de ids na URL. O próprio comentário do Inbox explica por que não usar `contact_id.in.(…)`: a URL tem teto e conversa sumiria do filtro sem aviso. O mesmo vale aqui.

Para a Lista bastam **duas funções** sobre o tipo `public.crm_leads`:

| Função | Devolve |
| --- | --- |
| `tags_do_contato(l public.crm_leads)` | `contacts.tags` do contato do lead |
| `tags_da_conversa(l public.crm_leads)` | a união de `conversations.tags` das conversas do contato (a mesma regra que a rota do quadro aplica em `withConversas`) |

Cada uma com `revoke ... from public, anon` e `grant` só a `authenticated, service_role`, como a 0323.

**Consequência para o corte 1:** ele deixa de ser "sem migration". São duas funções, nenhuma tabela. Sem elas, a Lista só filtraria a etiqueta do **negócio**.

**Reuso:** `predicadoDeVariasEtiquetas` e `aplicarMarcadores` (`lib/inbox/marcador-da-conversa.ts`) já escrevem o `or=` com E (`cs`) e OU (`ov`) e o escape por item. Hoje elas conhecem **duas** caixas (`tags`, `tags_do_contato`). A Lista tem **três**, então o predicado precisa aceitar a terceira. Mexer nessa função mexe no Inbox, então a mudança leva o teste byte a byte que já existe (`tests/unit/filtro-multi-etiqueta.test.ts`).

**Regra que se mantém:** o E exige as etiquetas **na mesma caixa**. Misturar caixas ("vip na conversa E orçamento no contato") continua decisão de produto pendente da #1274, e a Lista não a decide.

**Mapa dos demais filtros** (todos expressáveis no query builder, sem função nova):

| Filtro | Predicado |
| --- | --- |
| dono humano / agente / sem dono | `owner_user_id.eq` / `owner_agent_id.eq` / os dois `is.null` |
| status | `status.eq` |
| canal | `source.in.(...)` com os `source` que `canalDoLead` mapeia para a sigla |
| valor + moeda | `value_cents.gte/lte` com `or(currency.eq.X, currency.is.null)`; sem `moeda`, devolve vazio e a tela explica |
| atrasado | `status.eq.open`, `expected_close_date.lt.<hoje do cliente>` |
| motivo / categoria | `status.eq.lost` e `lost_reason.eq` / `lost_reason.in.(motivos da categoria, de `settings.lost_reasons`)` |
| busca | `title.ilike` ou `description.ilike` (mesmos campos do `applyFilters`), com o escape do termo que o Inbox já usa |
| dias na etapa | `or(stage_changed_at.lte.X, and(stage_changed_at.is.null, created_at.lte.X))` |

### V2 — medida de desempenho (funil de 3.901 negócios, Supabase local)

Banco de teste: 3.901 leads e 1.500 contatos criados só para a medida e **apagados no fim** (a organização de teste voltou a 0 leads e 0 contatos; nenhum evento foi gerado, porque a carga rodou com gatilhos desligados). Consulta rodada como o papel `authenticated`, com a RLS valendo, imitando o que o PostgREST envia. Um funil só e uma máquina só: os números dão **ordem de grandeza**, não promessa.

| Consulta | Tempo |
| --- | --- |
| Ordem de hoje (`position_in_stage`), página 1 | ~180 ms |
| Ordem de hoje, página 77 (última) | ~3.275 ms |
| Valor, última atividade, criado em, dias na etapa, etapa (página 1) | ~2.900 a 3.020 ms |
| Filtro dono + aberto + 30 dias na etapa | ~1.685 ms |
| Busca de texto (13 resultados) | ~2.995 ms |
| Etiqueta nas 3 caixas, ordem de hoje, página 1 | ~97 ms |

**O que a medida mostra:**

1. **O custo não é o ordenamento. É a RLS por linha.** O plano de toda ordem nova lê as 3.901 linhas pelo índice de posição e só depois ordena (`top-N heapsort`, microssegundos). A política `crm_leads_select` chama `fn_can_view_lead(organization_id, owner_user_id)`, que é `STABLE SECURITY DEFINER`, **não** é `LEAKPROOF` e consulta `fn_is_platform_admin()` e `fn_user_role_in_org()` a cada linha. Cerca de 0,75 ms por linha, mesmo para manager, que vê tudo.
2. **Por isso o filtro não ajuda.** Como a função não é `LEAKPROOF`, o Postgres a avalia **antes** dos predicados do usuário. A busca de texto removeu 3.888 linhas e custou 3 s do mesmo jeito.
3. **Índice novo não resolve sozinho.** Um índice em `(organization_id, pipeline_id, value_cents)` deixaria o banco parar cedo na página 1 de uma ordem **sem filtro**, mas não ajuda filtro seletivo, nem página alta, porque a RLS ainda roda por linha antes de decidir se a linha entra.
4. **A etiqueta é barata** (~97 ms) quando casa cedo na ordem de hoje. O pior caso dela (etiqueta rara) tem a mesma curva da busca de texto.

### O que isso muda no plano

Sem esta medida, V4 prometeria "filtro na consulta" e entregaria ~3 s por clique num funil grande. Com ela, o honesto é:

- **O corte 1 funciona e é correto**, mas num funil de milhares de negócios cada filtro ou ordem custa segundos. Num funil de centenas, é imperceptível.
- **O ganho grande está fora desta spec:** reduzir o custo por linha da RLS de `crm_leads` (por exemplo, um atalho de papel que evita os lookups repetidos para quem já vê tudo). É mudança de **segurança** em tabela do núcleo, com risco próprio, e precisa de spec e revisão separadas. Não será feita aqui por acréscimo.
- **Não prometer índice agora.** Só depois de V4, com filtro real, vale medir de novo e decidir.

### DV5 — Aprovada em 2026-12-02: opção (a)

O que fazer com o custo da RLS:

| | Opção | Efeito |
| --- | --- | --- |
| **a (recomendada)** | Seguir o corte 1 como está, com aviso interno de que funil de milhares fica lento, e abrir uma spec separada para o custo da RLS | Entrega rápido, e a mudança de segurança tem o cuidado que pede |
| b | Parar o corte 1 até a RLS ser otimizada | Mais lento, e o filtro entregaria desde o começo no tempo certo |
| c | Entregar o corte 1 e **incluir** a otimização da RLS no mesmo trabalho | Mistura filtro de tela com política de acesso do núcleo |

**Decisão:** opção (a). O corte 1 segue como está, com o aviso de que funil de milhares de negócios fica lento (~3 s por filtro ou ordem), e o custo da RLS de `crm_leads` vira uma **spec separada**: `.specs/features/crm-rls-leads-custo/` (entregue em 2026-12-03: ~4,5 s viraram 2 a 5 ms). Nada de política de acesso é alterado dentro desta feature.
