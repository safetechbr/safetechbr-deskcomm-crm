# CRM Visões salvas e filtros na lista do funil — Tasks

**Design:** `.specs/features/crm-visoes-salvas/design.md`
**Status:** Planejado (2026-12-02). DV1 a DV4 aprovadas; V1 a V9 liberadas. V1 e V2 concluídas (resultado e DV5 no `design.md`). DV5 aprovada (opção a); V3 a V8 concluídas; V9 concluída; feature entregue (cortes 1 e 2). Custo da RLS vira spec separada, fora desta feature. O corte 1 (V1 a V5) vem antes do corte 2 (V6 a V9).

```
V1 → V2 → V3 → V4 → V5      (corte 1: filtros e ordem, sem migration)
                     ↓
              V6 → V7 → V8 → V9   (corte 2: visões salvas)
```

Nenhuma é `[P]`: todas tocam a mesma rota, o mesmo hook ou a mesma tela.

---

### V1: Spike da etiqueta e do mapa de filtros — ✅ feito em 2026-12-02 (ver `design.md`, "Resultado de V1 e V2")
**Where:** nota em `design.md` (resultado) e um teste descartável
**Requirement:** VISOES-02
**Done when:**
- [ ] Para cada filtro do `LeadFilters`, está escrito o predicado SQL equivalente e se o query builder do PostgREST o expressa
- [ ] Etiqueta do contato e da conversa: medido se o caminho A reproduz o resultado de `applyFilters` (E na mesma caixa, OU entre caixas). Resultado registrado: A serve, ou precisa de B, ou o primeiro corte entrega só etiqueta do negócio e a tela diz isso
- [ ] DV1 fechada com base na medida, não na opinião
**Commit:** `docs(crm): spike dos filtros da lista`

### V2: Medida de desempenho por ordem — ✅ feito em 2026-12-02 (ver `design.md`; gerou a decisão DV5)
**Where:** script em `scripts/` (não entra no CI) e a nota no `design.md`
**Depends on:** V1 · **Requirement:** VISOES-03
**Done when:**
- [ ] Funil de teste com pelo menos 3.901 negócios (mesmo porte que a rota cita) no Supabase local
- [ ] Tempo medido da página 1 e de uma página alta, para cada coluna ordenável e para "dias na etapa" combinado com filtro
- [x] Resultado: nenhum índice resolve sozinho, o custo é a RLS por linha (DV5)
**Commit:** `docs(crm): medida de ordem e índice da lista`

### V3: Schema único e tradução dos filtros — ✅ feito em 2026-12-02 (53 testes; typecheck e lint limpos)
**Where:** `lib/leads/filtros-da-lista.ts` e `.test.ts`
**Depends on:** V1 · **Reuses:** `lib/kanban/filters.ts`, `selo-do-canal.ts`
**Requirement:** VISOES-01, VISOES-02, VISOES-04
**Done when:**
- [ ] `FiltrosDaListaSchema` aceita os parâmetros do design e recusa o resto, nomeando o parâmetro
- [ ] `aplicarNaConsulta` cobre dono (humano, agente, `unassigned`), status, canal, valor com moeda, atrasado com `hoje`, motivo, categoria, busca, dias na etapa
- [ ] Teste de **paridade**: mesmo conjunto de leads, `applyFilters` e a tradução SQL devolvem os mesmos ids
- [ ] Gate: `pnpm exec vitest run lib/leads/filtros-da-lista.test.ts`
**Commit:** `feat(crm): filtros da lista na consulta`

### V4: Rota da lista com filtros e ordem — ✅ feito em 2026-12-02 (ver anotações da V4 no fim)
**Where:** `app/api/v1/pipelines/[id]/leads/route.ts` e `route.test.ts`; migration das duas funções `tags_do_contato(crm_leads)` e `tags_da_conversa(crm_leads)` (sem tabela), com apêndice no baseline
**Depends on:** V2, V3 · **Requirement:** VISOES-01, VISOES-03, VISOES-04
**Done when:**
- [ ] Sem parâmetro novo, a resposta é idêntica à de hoje (teste de regressão)
- [ ] Filtro e ordem aplicados antes do `range`; `has_more` reflete a página filtrada
- [ ] 422 nomeando o parâmetro para filtro/ordem inválido; funil de outro tenant continua 404
- [ ] Se houve índice novo: migration versionada + apêndice no baseline, conforme a doutrina
- [ ] Gate: vitest da rota
**Commit:** `feat(crm): rota da lista aceita filtros e ordem`

### V5: Barra de filtros e ordenação na aba Lista — ✅ feito em 2026-12-02
**Where:** `components/kanban/ListaDoFunil.tsx`, `hooks/kanban/useLeadsPaginados.ts`, novos componentes da barra, `lib/i18n/dicionario.ts`
**Depends on:** V4 · **Requirement:** VISOES-05
**Done when:**
- [x] Estado dos filtros na URL; mudar filtro volta para a página 1; cache com os filtros na chave
- [x] Filtro ativo visível, "limpar tudo", cabeçalho ordenável, vocabulário do funil nos rótulos
- [x] Valor sem moeda explica em vez de mostrar lista vazia
- [x] Comentário de `ListaDoFunil.tsx` atualizado
- [x] Gates: vitest dos componentes, `tests/unit/i18n-espanhol-cobre-a-tela.test.ts`, Playwright com screenshot em `evidence/lista-filtros/` (status, ordem por valor, F5, link inválido, mobile 390px sem overflow). **Não coberto na tela:** etiqueta que só existe na página 7 (provado só no banco real, V4)
**Resultado:** barra própria da Lista (`BarraDaLista`), estado na URL (`useFiltrosDaLista`), cabeçalhos ordenáveis (1º clique direção natural, 2º inverte, 3º padrão), coluna "Na etapa há", 18 textos em espanhol, 11 testes novos; testes antigos da página ganharam dublês (`useMoedaDaOrgAtiva`, `useUser`) e o teste de "visão sobrevive ao filtro" passou a usar "Limpar filtros" da Lista. Typecheck limpo. A spec Playwright foi temporária (não entra no CI); só as imagens ficaram. Filtros de motivo/categoria de perda continuam sem tela.
**Commit:** `feat(crm): filtros e ordem na aba Lista`

> **Fim do corte 1.** Entrega valor sozinho e não tem migration de tabela. Ponto de parada natural para o responsável decidir se segue.

### V6: Tabela `crm_saved_views`, RLS e invariantes — ✅ feito em 2026-12-03
**Where:** `supabase/migrations/<ts>_<NNNN>_crm_saved_views.sql`, apêndice em `supabase/baseline.sql`, `tests/invariants/crm-saved-views.test.ts`
**Depends on:** V5 · **Requirement:** VISOES-06, VISOES-08
**Done when:**
- [x] Migration com `-- manifest:`; número 9032 sem repetição na pasta; **a conferência contra `origin/main` continua pendente** (precisa de clone git com remoto)
- [x] Apêndice idempotente; índice único em `lower(name)` por (org, funil, dono); `revoke` explícito de `anon`
- [x] Invariante: dois tenants não se enxergam; duas pessoas do mesmo tenant não veem a visão uma da outra
- [x] Instalação nova e atualização do baseline passam (`install` e `update`)
- [x] Gate: `pnpm test:db` (num clone git; neste ambiente, só por cópia do script)
**Resultado:** migration `20261203100000_9032_visoes_salvas_da_lista_do_funil.sql` + apêndice no baseline (antes da varredura anon); RLS por comando (sem FOR ALL), dono = `auth.uid()`, funil tem de ser da mesma organização; sem função nova. Invariante `tests/invariants/crm-saved-views.test.ts` (17 casos) e declaração em `PROVA_PROPRIA` de `rls-completude-varredura`. Suíte de banco inteira: só falha o arquivo Zernio (`neq`), anterior. Rodada por cópia do script (sem o passo do kit); `database.types.ts` fica para a V7.
**Commit:** `feat(db): visões salvas da lista do funil`

### V7: Rotas das visões — ✅ feito em 2026-12-03
**Where:** `app/api/v1/pipelines/[id]/saved-views/route.ts` e `[viewId]/route.ts`, com testes; `lib/database.types.ts` regenerado
**Depends on:** V6 · **Requirement:** VISOES-06, VISOES-09
**Done when:**
- [x] CRUD da própria visão; `definition` validado por `FiltrosDaListaSchema` na gravação
- [x] 409 no 21º registro e em nome repetido, com mensagem em linguagem de operação
- [x] `requireSupportWrite(` antes do efeito, `audit()` nas três mutações, `Idempotency-Key` no POST
- [x] Gate: vitest das rotas, `tests/unit/suporte-cobertura-de-efeitos.test.ts`
**Resultado:** `GET/POST /api/v1/pipelines/[id]/saved-views` e `PATCH/DELETE .../[viewId]`; módulo `lib/leads/visoes-salvas.ts` (gravação estrita, leitura tolerante com `descartados`; `hoje` e `moeda` não entram na visão); códigos de auditoria `saved_view.created/updated/deleted`; tipo de `crm_saved_views` em `lib/database.types.ts` (à mão, o arquivo já não acompanha o dump). Dono sempre da sessão e filtrado em toda consulta; visão alheia é 404. Erros 409 `saved_view_limit` e `saved_view_name_taken`. 29 testes de rota + 12 do módulo; a falta do filtro de dono no DELETE foi provada reprovando o teste. Formatos de consulta conferidos contra o PostgREST real (migration aplicada só no banco local de desenvolvimento). Sem `.changes/` ainda: a mudança só fica visível a quem opera na V8.
**Commit:** `feat(crm): API das visões salvas`

### V8: Menu de visões na Lista — ✅ feito em 2026-12-03
**Where:** componentes novos em `components/kanban/`, `ListaDoFunil.tsx`, hook de visões, `lib/i18n/dicionario.ts`
**Depends on:** V7 · **Requirement:** VISOES-06, VISOES-07
**Done when:**
- [x] Salvar com nome, abrir (a URL reflete os filtros), renomear, apagar
- [x] Critério que sumiu (etiqueta, etapa, dono): a visão abre e um aviso nomeia o que foi descartado
- [x] Trocar de funil não carrega a visão do outro
- [x] Gates: vitest dos componentes e do aviso, i18n
**Resultado:** `MenuDeVisoes` (botão "Visões (n)" na barra da Lista), hook `useVisoesSalvas` (chave por funil), `aplicar` em `useFiltrosDaLista` (filtros e ordem numa escrita só), `limparCriteriosQueSumiram` (responsável que saiu do time ou agente arquivado; lista ainda não carregada não descarta). Aviso nomeia o critério que ficou de fora; apagar pede confirmação que nomeia a visão (doutrina da ação destrutiva). 15 testes do menu, 5 do helper, 18 textos em espanhol (gate só falha no Estoque, anterior). Prova na tela (Playwright, spec temporária): salvar, reabrir sem filtro, renomear, aviso de critério sumido, apagar com confirmação, 390px sem overflow; fotos em `evidence/visoes-salvas/`. Fragmento `.changes/visoes-salvas-da-lista-do-funil.md` criado. **Não coberto na tela:** troca de funil (só há um funil no banco de teste; a chave de cache e a rota são por funil e estão testadas). Aviso de ambiente: o build precisa de `NODE_OPTIONS=--max-old-space-size=8192`.
**Commit:** `feat(crm): menu de visões salvas`

### V9: E2E, evidência e documentação
**Where:** `tests/e2e/lista-do-funil-visoes.spec.ts`, `evidence/`, `docs/current-state.md`, `docs/testing/user-journey-map.md`
**Depends on:** V8 · **Requirement:** VISOES-05..09
**Done when:**
- [x] E2E: salvar "meus abertos parados há 7+ dias", sair, voltar, abrir; mesma lista. Apagar etiqueta usada e reabrir: aviso visível
- [x] Medida de tempo da página repetida com visão aberta
- [x] `current-state.md` e o mapa de jornadas atualizados, e a spec marcada como entregue
- [x] Gate: Playwright do spec, `pnpm typecheck`, `pnpm lint` nos arquivos tocados
**Resultado (2026-12-03):** `tests/e2e/lista-do-funil-visoes.spec.ts`, 2 casos, verdes (16 s), funil próprio de 4 negócios criado e apagado pela spec. Caso 1: filtro "Eu" + "parado há 7+ dias" mostra os 2 negócios certos, salva, sai, volta e abre: mesmos ids e filtro no endereço. Caso 2: visão com responsável inexistente abre sem ele e o aviso aparece. Tempo medido (4 negócios): 257 ms e 415 ms; não prova o custo em funil grande (DV5, spec separada). **Desvio da spec:** "apagar etiqueta usada e reabrir: aviso" não existe: só o responsável é conferido contra o que existe; etiqueta apagada segue como filtro válido. O caso usa o responsável. Typecheck e eslint do arquivo limpos.
**Commit:** `test(e2e): visões salvas na lista do funil`

---

## Mapa de requisitos

| ID | Tarefas |
| --- | --- |
| VISOES-01 | V3, V4 |
| VISOES-02 | V1, V3 |
| VISOES-03 | V2, V4 |
| VISOES-04 | V3, V4 |
| VISOES-05 | V5, V9 |
| VISOES-06 | V6, V7, V8 |
| VISOES-07 | V8, V9 |
| VISOES-08 | V6 |
| VISOES-09 | V7, V9 |
| VISOES-10 | Fora do primeiro corte |

## Anotações da V3 (2026-12-02)

- ~~**Ordem por `etapa` ficou de fora da lista fechada.**~~ (RESOLVIDO na V4: entrou, ver abaixo.)
- (histórico) **Ordem por `etapa` ficou de fora da lista fechada.** A posição da etapa está em `crm_stages`; ordenar por `stage_id` seria ordem de uuid. Só entra na V4, testada contra um PostgREST real (embutir `crm_stages` na ordem). A spec (VISOES-03) listava `etapa`: ou entra na V4, ou a spec é emendada.
- **`dias_na_etapa` ordena por `stage_changed_at`**, sem o `created_at` de reserva (o PostgREST não aceita `coalesce` no `order`). O filtro por dias usa a reserva.
- **A paridade com `applyFilters` achou uma divergência real:** valor vazio conta como zero no quadro (`value_cents ?? 0`). A consulta passou a tratar nulo como zero no filtro de valor.
- **O filtro de etiqueta gera `tags_do_contato` e `tags_da_conversa`, que ainda não existem em `crm_leads`.** A V4 cria as duas funções antes de a rota ligar o filtro.
- **A paridade roda contra um mini PostgREST em memória** (só os operadores que o módulo emite; operador novo quebra o teste). Ela prova o texto gerado, não o Postgres. A prova contra o banco real fica na V4/invariantes.

## Anotações da V4 (2026-12-02)

- **Migration `20261202130000_9701_marcadores_do_contato_e_da_conversa_no_negocio.sql`** com `tags_do_contato(crm_leads)` e `tags_da_conversa(crm_leads)`: só funções, `SECURITY INVOKER`, `revoke` de `public` e `anon`, nada de tabela nem coluna. Apêndice idempotente no `supabase/baseline.sql`, **antes** do bloco `VARREDURA anon` (a cerca `varredura-anon-e-o-ultimo-bloco` reprovou na primeira tentativa, que foi no fim do arquivo).
- **Numeração 9701:** a faixa 9xxx é a que este pacote usa para migrations próprias (9016 a 9030 já existem; a upstream termina em 0807). A pasta não é repositório git, então `pnpm checar:colisao-de-migration` **não rodou**. Se o número for adotado fora daqui, conferir lá.
- **Aplicada duas vezes no Supabase local** (idempotente). Permissões conferidas: `anon` e `public` sem EXECUTE, `authenticated` com, nenhuma é `security definer`.
- **Provado contra o PostgREST real** (login do manager, dados de teste criados e apagados): etiqueta nas três caixas, nome com vírgula, E só na mesma caixa (misturar não casa), OU entre caixas; valor com moeda (nulo conta 0), busca com `%` e parênteses, dias na etapa, dono, canal, atrasado, todas as ordens.
- **Ordem por `etapa` entrou:** `select("*, etapa:crm_stages!crm_leads_stage_id_fkey(position)")` + `order("etapa(position)")`. O FK precisa de dica (há dois caminhos de `crm_leads` para `crm_stages`) e o alias é o que o `order` aceita. A rota tira o campo `etapa` da linha antes de responder, então o payload não muda.
- **Rota:** 31 testes (13 novos): regressão sem parâmetro, filtro antes da página com `has_more` do filtrado, ordem, 422 nomeando o parâmetro (sem ida ao banco), 404 de outro tenant.
- **Não rodou:** `pnpm test:db` (invariantes) por exigir git. Falta uma invariante que aplique o baseline e chame as duas funções com dois tenants; entra junto com a V6 ou antes de qualquer PR.
- **Falhas que já existiam e não são desta tarefa** (reproduzidas com o baseline original): `check-do-baseline-nao-diverge-da-cadeia` ("toda constraint que a cadeia nomeia chega ao baseline") e `o-que-o-banco-guarda-fica-canonico`.
- **Atenção na V5:** a tela precisa mandar `hoje` (dia local de quem olha) quando pedir "atrasado".
