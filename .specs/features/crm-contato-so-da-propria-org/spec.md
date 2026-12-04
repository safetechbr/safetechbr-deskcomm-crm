# CRM Contato só da própria organização

**Slug:** `crm-contato-so-da-propria-org`
**Status:** Draft em 2026-12-03. Nada implementado. Nasce da medida do item 1 da lista de fechamento da etapa de melhorias do CRM.
**Base lida (CONFIRMADO no banco local):** `crm_leads` já tem o gatilho `trg_lead_so_liga_a_propria_empresa` (`fn_lead_so_liga_a_propria_empresa`), que recusa `contact_id` de outra organização (`PT404`, "Contato não encontrado"). Das 35 tabelas com chave estrangeira simples para `contacts(id)`, 30 não têm guarda equivalente; 18 delas aceitam gravação por usuário autenticado.

---

## Problem Statement

Uma tabela do tenant A pode guardar um `contact_id` que pertence ao tenant B. O banco só confere que o contato existe, não de quem ele é. Foi provado no banco local: o gerente da organização A gravou, direto pelo banco, uma tarefa de A (`crm_tasks`) apontando para um contato de B, e o banco aceitou.

**O que não acontece (medido):** vazamento de leitura. O gerente de A não lê o contato de B (0 linhas) e o contato embutido na tarefa volta vazio; nenhuma função `SECURITY DEFINER` que lê `crm_tasks` expõe o contato.

**O que acontece:**
1. **Referência envenenada.** A linha de A passa a depender de um contato de B. Exige conhecer o UUID do contato de B, que é aleatório e não aparece em tela de A. Gravidade baixa a média.
2. **Efeito de uma organização sobre a outra.** A anonimização de B (LGPD) redige as linhas que apontam para o contato anonimizado; hoje isso inclui as linhas de A (por exemplo `fn_redigir_tarefas_do_contato_anonimizado`). Uma ação de B altera dado de A.
3. **Defesa só na rota.** A rota `/api/v1/tasks` confere demanda e responsável, mas não `contact_id`, e escrita direta pelo PostgREST nem passa pela rota. A regra está no lugar errado.

## Goals

- [ ] Em toda tabela de tenant que guarda `contact_id`, o contato tem de ser da **mesma organização** da linha, garantido **no banco**, para qualquer caminho de escrita (PostgREST, rota, função, service role).
- [ ] Nenhuma linha existente de produção é apagada ou alterada sem relatório e decisão: dados que já violam a regra são **medidos primeiro** e tratados à parte.
- [ ] Cada tabela coberta tem prova de comportamento com dois tenants (a escrita cruzada é recusada; a escrita legítima segue funcionando).

## Out of Scope

| Item | Motivo |
| --- | --- |
| Mudar o que cada papel enxerga | A RLS de leitura já isola; esta spec só fecha a **escrita** de referência. |
| `crm_leads`, `conversations`, `messages`, `calendar_appointments`, `crm_proposals` | Já têm guarda (a medida achou gatilhos que citam `contacts` e `organization_id`). Só reconferir na R1; não refazer. |
| Outras chaves cruzadas (`lead_id`, `demanda_id`, `assigned_to`…) | Mesma classe, outra rodada. A R1 lista as de `lead_id` para a próxima spec, sem agir. |
| Reescrever as rotas | A defesa passa a ser do banco; rota que já confere (demanda, responsável) fica como está. |

---

## Requisitos

| ID | Requisito |
| --- | --- |
| CONT-01 | Inserir ou atualizar uma linha das tabelas cobertas com `contact_id` de contato de **outra** organização é recusado pelo banco, com erro estável e mensagem que não revela a existência do contato alheio. |
| CONT-02 | Linha com `contact_id` nulo, ou com contato da mesma organização, continua gravando como hoje. |
| CONT-03 | Apagar um contato mantém o efeito de hoje (`on delete set null`), sem anular `organization_id` da linha. |
| CONT-04 | Antes de ligar a regra, um relatório mede, por tabela, quantas linhas já violam. Zero violações liga a regra direto; com violações, a regra liga marcada como não validada e o relatório vai ao responsável (CONT-06). |
| CONT-05 | Migration idempotente, com apêndice no `baseline.sql` antes do bloco `VARREDURA anon`, e reversão documentada. |
| CONT-06 | Dado que já viola a regra **não é apagado nem reescrito** por esta spec: fica listado (tabela, id, organização da linha, organização do contato) para decisão humana. |
| CONT-07 | A regra vale também para escrita feita com a chave de serviço (workers e rotas administrativas). |

## Critérios de aceitação

- Para cada tabela coberta: um teste de dois tenants que recusa a escrita cruzada (insert e update de `contact_id`) e aceita a legítima.
- A matriz de tabelas cobertas é derivada do catálogo (`pg_constraint`), e um teste reprova se uma tabela nova com `contact_id` e `organization_id` ficar sem a regra (a cerca que impede a classe de voltar).
- Suíte de invariantes sem regressão nova; medida de custo de escrita nas tabelas de maior volume (`messages`, `llm_calls`, `send_ledger`) sem piora relevante.
