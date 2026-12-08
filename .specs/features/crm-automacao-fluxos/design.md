# CRM Automações — Fluxos visuais (Design, revisão 2026-12-02)

**Spec:** `.specs/features/crm-automacao-fluxos/spec.md`
**Status:** Approved (spec) · **Design P2 reescrito em 2026-12-02 sobre o código real; D1, D2 e D3 aprovadas pelo responsável em 2026-12-02.**

## O que mudou em relação ao design de 2026-08-22

O design antigo assumia um código que nunca existiu com esses nomes. Conferido em 2026-12-02:

| Premissa do design antigo | Realidade |
| --- | --- |
| Canvas novo em `flow/`, compile/decompile em `compile-graph.ts` | **P1 já entregue**: `app/app/webhooks/automacoes/[id]/` + `lib/automation/desenho-da-regra.ts` (`desenhoDaRegra` ⇄ `corpoDoDesenho`), E2E `designer-de-automacoes.spec.ts` verde |
| "v1 excluiu OU/grupos de condição" | #2727 entregou grupos `{all}`/`{any}` em `conditions.ts`; o desenho os preserva verbatim |
| Coluna `graph jsonb` + migration + linha no MANIFEST | **Desnecessário** (ver D1). E o MANIFEST é histórico: migration nova leva só o cabeçalho `-- manifest:` no `.sql` |
| Motor troca o loop linear por `walkGraph` | **Desnecessário**: o motor já executa ação aninhada, via `ai_decide` (`lib/automation/actions/ai-decide.ts`) |

## D1 — Decisão a confirmar: ramificar como AÇÃO, não como grafo novo

**Escolha (recomendada):** novo tipo de ação `condicional` ("Se / Senão") que mora em `actions`, no mesmo padrão do `ai_decide`.

```ts
// uma entrada de automation_rules.actions
{ type: "condicional",
  config: { conditions: Conditions,          // o MESMO schema/avaliador de hoje
            entao: Acao[],                    // 1..N, só ações simples
            senao: Acao[] } }                 // 1..N, só ações simples
```

| | Ação `condicional` (escolha) | `graph jsonb` + `walkGraph` (spec original) |
| --- | --- | --- |
| Migration / baseline / `test:db` de schema | Nenhuma | Sim (3 artefatos + RLS revisada) |
| Mexe em `engine.ts` | Não | Sim (dois modos de execução) |
| Listagem, MCP, runs, `automation_rules` | Intactos | Duas fontes de verdade (colunas + graph) |
| Round-trip do desenho | Mesmas colunas | Novo mapeamento |
| Reversível | Sim: some o tipo, regras antigas intactas | Coluna fica para sempre |
| Limite | Um nível de Se/Senão (sem aninhar), sem Senão-Se em cadeia | Qualquer DAG |

Limite aceito: **um Se/Senão por regra, sem aninhar condicional dentro de condicional**. Cadeia "se A, senão se B" = duas regras ou um segundo Se/Senão em sequência (fila). Se o responsável quiser DAG livre, volta-se ao grafo — a escolha custa uma migration, não uma reescrita do designer.

## Como cada requisito da spec fica satisfeito

| ID | Como |
| --- | --- |
| AUTOFLUXO-06 | O executor avalia `conditions` com `evaluateConditions` e roda só `entao` ou só `senao` |
| AUTOFLUXO-07 (fail-closed sem aresta) | **Muda de lugar:** a falta de ramo é recusada **ao salvar** (422, ancorado na caixa): `entao` e `senao` têm de ter ≥1 ação. Run nunca encontra ramo vazio |
| AUTOFLUXO-08 (pausar para editar grafo) | Hoje editar regra ativa já é permitido e vale a mesma exposição para qualquer ação. **Não introduzir 409 novo**; registrar como decisão D2 |
| AUTOFLUXO-09 (validador) | Schema Zod do `config` da ação + mensagens por caixa no `validarDesenho`; sem ciclo possível (estrutura em árvore) |
| AUTOFLUXO-10 (anti-loop depth 1) | Inalterado (`caused_by_rule` no engine). O veto de laço (`acoesQueFechamLaco`) passa a **descer** nas duas listas, como já desce no `ai_decide` |
| AUTOFLUXO-11/12 | Rótulos PT da caixa nova; empty state da aba Automações (tarefa R7) |

## Componentes

### `lib/schemas/webhooks.ts` (R1)
- `condicionalConfigSchema`: `conditions` (reuso de `conditionsSchema`), `entao`/`senao` com 1..`MAXIMO_DE_ACOES` ações simples cada. **Proibido** dentro dos ramos: `condicional` e `ai_decide`.
- `tiposDeAcao` desce em `entao` e `senao` (hoje desce só em `ai_decide.opcoes`) → `acoesQueFechamLaco` e o veto da #1528 continuam valendo.
- Teto total: a soma de ações da regra, ramos incluídos, não passa de `MAXIMO_DE_ACOES`.

### `lib/automation/actions/condicional.ts` (R2)
- Segue `ai-decide.ts`: `registerAction({ type: "condicional", postponeUntil, execute })`, registrada em `register-all.ts`.
- `postponeUntil`: avalia `conditions` sobre `ctx.context` (função pura) e delega **só ao ramo que será tomado**. Ramo não tomado não adia o evento.
- `execute`: roda o ramo na ordem; devolve **um** `ActionResultDetail` com `detail: { ramo: "entao"|"senao", resultados: [...] }`. `status`: `success` se todas ok; `failed` se alguma falhou ou foi pulada; `postponed` se alguma adiou. Mesma honestidade do agregador do motor (nunca "sucesso" para o que não saiu).
- `actionIndex`/`ruleActions` (id da entrega do webhook, #1529): o ramo repassa o índice da ação `condicional` externa + posição interna, sem colidir com ações vizinhas. Teste cobre ids distintos.

### `lib/automation/desenho-da-regra.ts` (R3)
- Nova caixa `kind: "se"` com **duas saídas**: `sim` e `nao`. `desenhoDaRegra` converte a ação `condicional` em caixa `se` + duas filas; `corpoDoDesenho` faz o caminho inverso.
- Regra de forma: a caixa `se` só entra na fila principal (uma por regra); cada saída é uma fila de ações. Novas frases em `PROBLEMAS` (ramo vazio, `se` aninhado, `se` duplicado, `se` fora do lugar).
- Round-trip testado: regra gravada → desenho → corpo → idêntica, inclusive `condicional`.

### Canvas (R4): `CanvasDaAutomacao`, `CaixaDaAutomacao`, `PaletaDaAutomacao`, `PainelDaCaixa`
- Caixa "Se / Senão" com dois pontos de saída rotulados "Sim" e "Não"; painel reusa o editor de linhas de condição da caixa de Condições.
- A caixa "Condições" atual (filtro que **impede** a regra de rodar) continua; o Se/Senão é o **desvio**.

### Atividade (R5): `ActivityTab.tsx`
- Mostra, para a ação `condicional`, qual ramo foi tomado e o resultado de cada ação dele (lê `detail.ramo`/`detail.resultados`; run antigo não muda).

## Test strategy

| Camada | Gate |
| --- | --- |
| schema/laço, executor, desenho | `pnpm exec vitest run <arquivo>` |
| Motor real (dois estágios → duas tags; isolamento) | `pnpm test:db` (Docker) |
| Canvas + Atividade | `pnpm exec playwright test tests/e2e/designer-de-automacoes.spec.ts` |
| Fim | `pnpm typecheck`, `pnpm lint` nos arquivos tocados |

## Decisões (todas aprovadas em 2026-12-02)

- **D1** Ramificar como ação `condicional` (recomendado) ou grafo `graph jsonb`.
- **D2** Não criar 409 "pausar para editar". Concordar?
- **D3** Um Se/Senão por regra, sem aninhar. Aceitável para o primeiro corte?
