# CRM Automações — Fluxos visuais — Tasks (reescritas em 2026-12-02)

**Design:** `.specs/features/crm-automacao-fluxos/design.md`
**Status:** P1 entregue. P2 replanejado sobre `desenho-da-regra`; R1–R7 liberadas (D1–D3 aprovadas em 2026-12-02).
**Substitui** T1–T13 do plano antigo (preservado em histórico do repositório: `compile-graph`, `walk-graph`, coluna `graph` e 409 não serão feitos).

```
R1 → R2 → R3 → R4 → R5 → R6 → R7
```

Nenhuma é `[P]`: todas tocam o mesmo conceito e R6 depende de Docker.

## Andamento (2026-12-02, em `pacote-producao`)

| Tarefa | Estado |
| --- | --- |
| R1 schema + veto de laço | ✅ 8 testes novos; ainda: condição obrigatória no Se/Senão |
| R2 executor | ✅ 13 testes; cifra do segredo do webhook desce nos caminhos (`lib/webhooks/secrets.ts`) |
| R3 desenho | ✅ 6 testes novos; `condicoesDeLinhas` extraído |
| R4 paleta, caixa única, painel | ✅ testes de componente; E2E `automacao-se-senao.spec.ts` verde (2) |
| R5 Atividade | ✅ 7 testes (`ActivityTab.test.tsx`): caminho, falha dentro do caminho, sem Reenviar aninhado, espanhol |
| R6 invariantes no banco | ✅ 8 testes do `automation-engine.test.ts` (6 antigos + 2 do Se/Senão) passaram contra Postgres real, em 2026-12-02, com uma cópia de `scripts/test-db.sh` **sem** a etapa `conferir-isolamento-do-kit.sh` (exige git). O `pnpm test:db` completo continua não rodando fora de um repositório git |
| R7 E2E + empty state | ✅ E2E e empty state (`RulesTab.test.tsx`, 4 testes) |

---

### R1: Schema da ação `condicional` + veto de laço descendo nos ramos
**Where:** `lib/schemas/webhooks.ts`, `lib/schemas/webhooks.test.ts`
**Requirement:** AUTOFLUXO-06, AUTOFLUXO-09, AUTOFLUXO-10
**Done when:**
- [ ] `config` aceita `conditions`, `entao`, `senao` (1..N ações simples cada); recusa `condicional`/`ai_decide` dentro, ramo vazio e total > `MAXIMO_DE_ACOES`
- [ ] `tiposDeAcao`/`acoesQueFechamLaco` descem nos dois ramos (caso: gatilho `lead.assigned` + `assign_owner` dentro do `senao` é recusado)
- [ ] Gate: `pnpm exec vitest run lib/schemas/webhooks.test.ts` · ≥6 testes novos
**Commit:** `feat(automation): schema da ação Se/Senão`

### R2: Executor `condicional`
**Where:** `lib/automation/actions/condicional.ts` + `.test.ts`, `register-all.ts`
**Depends on:** R1 · **Reuses:** `ai-decide.ts` (padrão), `evaluateConditions`, `getAction`
**Requirement:** AUTOFLUXO-06, AUTOFLUXO-07
**Done when:**
- [ ] Condição verdadeira roda só `entao`; falsa só `senao` (o outro ramo tem zero `execute`)
- [ ] `postponeUntil` consulta só o ramo que será tomado
- [ ] Agregação honesta: falha/skip → `failed`; adiamento → `postponed`; `detail.ramo` e `detail.resultados` presentes
- [ ] Ids de entrega de `call_webhook` distintos entre ramo e ações vizinhas (#1529)
- [ ] Gate: `pnpm exec vitest run lib/automation/actions/condicional.test.ts` · ≥8 testes
**Commit:** `feat(automation): executor Se/Senão`

### R3: `desenho-da-regra` entende o Se/Senão
**Where:** `lib/automation/desenho-da-regra.ts`, `desenho-da-regra.test.ts`
**Depends on:** R1
**Requirement:** AUTOFLUXO-06, AUTOFLUXO-09
**Done when:**
- [ ] Caixa `se` com saídas `sim`/`nao`; round-trip `desenhoDaRegra` ⇄ `corpoDoDesenho` idêntico com `condicional`
- [ ] Os 59 testes existentes continuam verdes (regra sem Se/Senão não muda)
- [ ] Problemas ancorados na caixa: ramo vazio, `se` aninhado/duplicado/fora do lugar
- [ ] Gate: `pnpm exec vitest run lib/automation/desenho-da-regra.test.ts`
**Commit:** `feat(automation): desenho com caixa Se/Senão`

### R4: Canvas com a caixa Se/Senão
**Where:** `app/app/webhooks/automacoes/[id]/_components/{CanvasDaAutomacao,CaixaDaAutomacao,PaletaDaAutomacao,PainelDaCaixa}.tsx`
**Depends on:** R3
**Requirement:** AUTOFLUXO-01, AUTOFLUXO-11
**Done when:**
- [ ] Paleta oferece "Se / Senão"; caixa tem duas saídas "Sim" e "Não"; painel edita as condições
- [ ] Salvar grava `condicional` em `actions`; reabrir redesenha igual
- [ ] Rótulos em português de operação, sem `trigger_event`/jargão de API
- [ ] Gate: `pnpm exec vitest run app/app/webhooks` + `pnpm lint` nos arquivos tocados
**Commit:** `feat(automation): caixa Se/Senão no canvas`

### R5: Atividade mostra o ramo tomado
**Where:** `app/app/webhooks/_components/ActivityTab.tsx` (+ teste)
**Depends on:** R2
**Done when:**
- [ ] Ação `condicional` mostra "Caminho: Sim/Não" e o resultado de cada ação do ramo
- [ ] Run antigo (sem `detail.ramo`) renderiza como hoje
- [ ] Gate: vitest do componente
**Commit:** `feat(automation): Atividade mostra o ramo`

### R6: Invariantes no banco (motor real)
**Where:** `tests/invariants/automation-engine.test.ts` ou arquivo irmão
**Depends on:** R2 · **Gate:** `pnpm test:db` (Docker)
**Requirement:** AUTOFLUXO-06, AUTOFLUXO-10
**Done when:**
- [ ] `lead.stage_changed`: etapa X → tag A; etapa Y → tag B; nunca as duas
- [ ] `caused_by_rule` continua pulando
- [ ] Tenant B não vê a regra do A (RLS inalterada)
**Commit:** `test(db): automação Se/Senão no motor`

### R7: E2E + empty state + jargão
**Where:** `tests/e2e/designer-de-automacoes.spec.ts`, `RulesTab.tsx`
**Depends on:** R4, R5, R6
**Requirement:** AUTOFLUXO-06, AUTOFLUXO-11, AUTOFLUXO-12
**Done when:**
- [ ] Monta Se/Senão no canvas, mover lead nas duas etapas, tags distintas; screenshot do canvas + Atividade + kanban em `evidence/`
- [ ] Empty state da aba Automações explica o primeiro fluxo em português de operação
- [ ] Gate: Playwright do spec + `pnpm exec vitest run tests/unit/branding.test.ts`
**Commit:** `test(e2e): automação com Se/Senão`

---

## Mapa de requisitos
| ID | Tarefas |
| --- | --- |
| AUTOFLUXO-01..05 | P1 entregue (designer atual) |
| AUTOFLUXO-06 | R1, R2, R3, R6, R7 |
| AUTOFLUXO-07 | R1 (recusa ao salvar), R2 |
| AUTOFLUXO-08 | D2: sem 409 novo |
| AUTOFLUXO-09 | R1, R3 |
| AUTOFLUXO-10 | R1, R6 |
| AUTOFLUXO-11 | R4, R7 |
| AUTOFLUXO-12 | R7 |
