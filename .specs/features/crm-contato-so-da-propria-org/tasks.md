# Tarefas: contato só da própria organização

**Status:** Em andamento (2026-12-03). DC1 a DC3 aprovadas (DC1 simplificada para só A, ver C1). DC4 (banco com dados reais) pendente; a C3 seguiu sem ela porque a chave entra NOT VALID.

```
C1 → C2 → C3 → C4 → C5
```

### C1: Inventário exato
**Where:** `crm-contato-so-da-propria-org/design.md`
**Done when:**
- [x] Consulta ao catálogo lista toda tabela `public` com `contact_id` e `organization_id`, a chave atual e se `organization_id` é anulável
- [x] Reconferência, uma a uma, das tabelas que a heurística marcou "tem guarda" (`conversations`, `messages`, `calendar_appointments`, `crm_proposals`, `crm_leads`)
- [x] Lista das chaves `lead_id` na mesma situação, só registrada para a próxima spec
**Resultado (2026-12-03):** inventário no `design.md`. Achados: só 3 tabelas têm guarda real (a heurística acertava 3 de 5); `conversations` e `messages`, as mais escritas, estão **sem guarda**; `agent_turn_traces` não tem nem chave estrangeira; `organization_id` é NOT NULL em todas, então a opção B não é necessária; o grupo de usuário tem 20 tabelas e o de service role 13.

### C2: Relatório de violações existentes
**Where:** `scripts/relatorio-contato-cruzado.sql`
**Depends on:** C1, DC4 · **Requirement:** CONT-04, CONT-06
**Done when:**
- [x] SQL só de leitura: por tabela, total de linhas com contato e quantas têm a organização do contato diferente da da linha (id, organização da linha, organização do contato)
- [ ] Rodado num banco com dados reais; resultado registrado no `design.md`
- [ ] Decisão do responsável sobre as violações (DC2) anotada
**Andamento (2026-12-03):** `scripts/relatorio-contato-cruzado.sql` + `scripts/relatorio-contato-cruzado.sh` prontos. Tabelas lidas do catálogo (36 hoje); saída só com contagens e ids, sem nome nem telefone; sessão em `default_transaction_read_only=on` (provado: o banco recusa DELETE). Provado no banco local com violação sintética numa transação desfeita: acusou a tarefa cruzada, não acusou a legítima. **Falta:** rodar num banco com dados reais (quem tem acesso) e a decisão DC2.

### C3: Migration e apêndice no baseline
**Where:** `supabase/migrations/…_97xx_contato_so_da_propria_org.sql`, `supabase/baseline.sql` (antes de `VARREDURA anon`)
**Depends on:** C2 · **Requirement:** CONT-01, 02, 03, 05, 07
**Done when:**
- [x] Chave composta `NOT VALID` nas 20 tabelas de escrita por usuário (o `validate` fica para depois do relatório em banco real)
- [x] Número livre conferido contra o repositório público (faixa acima de 9702; conferir o maior do upstream antes)
- [x] Idempotente, reversão documentada
**Resultado (2026-12-03):** migration `20261203140000_9703_contato_so_da_propria_org.sql` + apêndice no baseline (antes da VARREDURA anon). Um bloco `do` idempotente: para cada uma das 20 tabelas, cria `<t>_contato_da_mesma_org_fkey` `(contact_id, organization_id) → contacts(id, organization_id)` `NOT VALID`, com a ação de DELETE lida da chave simples existente (set null → `set null (contact_id)`, cascade, restrict). A chave simples fica. Aplicada duas vezes no banco local (20 chaves, ações c/n/r espelhadas). Número 9703: acima do maior do upstream (9627) e livre localmente.


### C4: Provas por tabela
**Where:** `tests/invariants/contato-so-da-propria-org.test.ts`
**Depends on:** C3 · **Requirement:** CONT-01, 02, 03
**Done when:**
- [x] Dois tenants: insert e update cruzados recusados (`23503`); legítimos e `contact_id` nulo aceitos; apagar contato anula só `contact_id`
- [x] Medida de custo de escrita em `messages`, `llm_calls`, `send_ledger`
**Resultado (2026-12-03):** `tests/invariants/contato-so-da-propria-org.test.ts`, 31 testes: catálogo das 20 tabelas (chave presente, colunas certas, DELETE igual ao da chave simples) e comportamento com dois tenants em `crm_tasks` (set null), `lead_notes` (cascade), `conversations` e `messages` (restrict): insert e update cruzados recusados com 23503, legítimos e nulos aceitos, apagar contato faz o mesmo de antes, e a recusa vale para o gerente pela RLS. **Desvio:** prova de comportamento numa amostra de 4 tabelas (as três ações de DELETE e as duas mais escritas), não nas 20; as outras 16 têm a prova de catálogo. **Suíte completa:** dois testes antigos semeavam o estado agora proibido e foram ajustados: `notas-internas-respeitam-a-visibilidade-da-conversa` (a conversa da outra org ganhou contato próprio) e `mensagem-do-vendedor-e-atividade` caso (10) (agora cobra a recusa da chave em vez de medir o gatilho). Depois do ajuste: só a falha antiga do Zernio. **Custo de escrita:** 20.000 mensagens com e sem a chave, três rodadas: 17,3 a 22,3 s contra 15,3 a 20,4 s, diferença dentro do ruído (os gatilhos de `messages` dominam; medido com a suíte rodando em paralelo).


### C5: As 12 tabelas de service role, cerca de catálogo e fechamento
**Where:** mesma migration ou irmã, `tests/invariants/`, `docs/current-state.md`, `.changes/`
**Depends on:** C4
**Done when:**
- [x] Composta nas 12 tabelas restantes (DC3) — migration 9704; `agent_turn_traces` fica como exceção declarada (rastro técnico, depende de decisão de LGPD)
- [x] Cerca: o teste lê o catálogo e reprova tabela nova com `contact_id` + `organization_id` sem a regra
- [x] Fragmento em `.changes/` (impacto `nada_mudou`) e `current-state.md` atualizado
