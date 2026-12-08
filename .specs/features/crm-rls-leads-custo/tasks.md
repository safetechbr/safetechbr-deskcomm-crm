# Tarefas: custo da RLS de `crm_leads`

**Status:** Entregue em 2026-12-03 (R1 a R5). DR1 a DR3 aprovadas como recomendadas.
**Regra de ordem:** R1 e R2 antes de qualquer mudança; R3 só com R2 verde contra a política atual.

```
R1 → R2 → R3 → R4 → R5
```

### R1: Medida repetível
**Where:** `scripts/medir-lista-rls.sh` (ou `.sql`), `crm-rls-leads-custo/design.md`
**Done when:**
- [x] Carga de 3.901 negócios e 1.500 contatos criada e apagada pelo próprio script (gatilhos desligados, como na V2)
- [x] Mede página 1, última página, busca de texto e ordem por valor, para manager e para agente
- [x] Números de "antes" registrados no `design.md`
**Resultado (2026-12-03):** `scripts/medir-lista-rls.sh`, números no `design.md`. Feito por transação com `rollback` em vez de criar e apagar, então não deixa rastro. Absolutos ~4,3 a 5 s (V2 dizia ~3 s; plano diferente), serve para comparar antes e depois. Achado: `fn_user_role_in_org` considera acesso de suporte; entra na matriz da R2.
**Commit:** `test(db): medida repetível da lista do funil sob RLS`

### R2: Matriz de equivalência (contra a política atual)
**Where:** `tests/invariants/crm-leads-rls-equivalencia.test.ts`
**Depends on:** nada · **Requirement:** RLSL-02, RLSL-04
**Done when:**
- [x] Todas as combinações de papel × modo × dono de RLSL-02, incluindo "dono que saiu da organização" e "outra org"
- [x] Compara `fn_can_view_lead` com o que o PostgREST devolve
- [x] Verde com a política atual (prova que o teste mede a regra de hoje)
**Resultado (2026-12-03):** `tests/invariants/crm-leads-rls-equivalencia.test.ts`, 41 testes verdes contra a política atual (10 condições × 4 modos + 1 controle). Cada cenário roda numa transação desfeita. Três lados comparados: regra escrita em palavras (esperado), linhas devolvidas com RLS e `fn_can_view_lead`. Condições: viewer, manager, admin, agent, agent com vínculo revogado, sem vínculo, administrador de plataforma, suporte completo, suporte só leitura, suporte revogado. Modos: `all`, `own_and_unassigned`, ausente, `own_only`. Negócios: próprio, de outra pessoa, sem dono, de outra organização (meu e sem dono). Achado: quem faz suporte é sempre administrador de plataforma, então enquanto o acesso é ativo `fn_is_platform_admin` já libera tudo; o papel emprestado só pesa quando o suporte é revogado (aí nega). Rodado pela cópia temporária do `test-db.sh` (sem o passo de rede).
**Commit:** `test(db): matriz de visibilidade de crm_leads`

### R3: Migration 9702 e política `SELECT` em forma de conjunto
**Where:** `supabase/migrations/…_9702_…sql`, `supabase/baseline.sql` (antes de `VARREDURA anon`)
**Depends on:** R1, R2 · **Requirement:** RLSL-01, RLSL-04, RLSL-05
**Done when:**
- [x] Duas funções de conjunto com `revoke` de `public` e `anon`; política `crm_leads_select` trocada; `fn_can_view_lead` intacta
- [x] Migration idempotente, com cabeçalho `-- manifest:` e a reversão documentada
- [x] R2 continua verde
**Resultado (2026-12-03):** migration `20261203120000_9702_…` + apêndice no baseline (antes da VARREDURA anon). Função `fn_alcance_de_negocios_por_org()` (definer, sem EXECUTE para public/anon) e política `crm_leads_select` em 4 ramos (administrador de plataforma, alcance `todos`, sem dono, dono). `fn_can_view_lead` intacta. Matriz da R2 verde (41), mais `rls-isolation`, `rls-completude-varredura`, visões salvas e marcadores: 297 testes verdes, com install e update idempotente do baseline. Aplicada no banco local de dev. Ajuste em `atualizacao-confere-regras-de-isolamento.test.ts`: a regex aceita a política com ou sem aspas, porque a cura devolve a última definição do baseline. Medida rápida: consultas de ~4,5 s para 2 a 5 ms (números completos na R4).
**Commit:** `perf(db): leitura de crm_leads resolve a visibilidade uma vez por consulta`

### R4: Medida depois e isolamento
**Where:** `design.md`, `tests/invariants/rls-isolation.test.ts`
**Depends on:** R3 · **Requirement:** RLSL-03, RLSL-06
**Done when:**
- [x] Meta de 500 ms atingida (manager) e agente sem piora; números no `design.md`
- [x] `rls-isolation` e `rls-completude-varredura` verdes sem alterar caso existente
- [x] Suíte do quadro, inbox e Lista sem regressão
**Resultado (2026-12-03):** tabela antes/depois no `design.md`. 2 a 5 ms por consulta (meta 500 ms); agente sem piora. Invariantes completos: 4.220 verdes, 3 falhas só do arquivo do Zernio que já falhava. E2E da Lista: 2 de 2. Sem arquivo novo no repositório (só números nos docs), então não há commit desta tarefa.
**Commit:** `test(db): medida e isolamento depois da nova leitura`

### R5: Documentação e fechamento
**Where:** `docs/current-state.md`, `.changes/`, `crm-visoes-salvas/design.md` (nota de que o custo foi resolvido), esta spec
**Done when:**
- [x] Aviso de "funil grande fica lento" removido do changelog da Lista e do current-state
- [x] Fragmento em `.changes/` (impacto `nada_mudou`, secao de desempenho)
**Resultado (2026-12-03):** aviso removido do fragmento da Lista, do `current-state.md` e dos comentários de `filtros-da-lista.ts` e `ListaDoFunil.tsx`; fragmento novo `.changes/leitura-de-negocios-resolve-a-visibilidade-uma-vez.md` (`nada_mudou`, `alterado`); `pnpm release:conferir` lista os dois fragmentos. A nota na spec `crm-visoes-salvas` aponta que o custo foi resolvido.
**Commit:** `docs(crm): custo da RLS de crm_leads resolvido`
