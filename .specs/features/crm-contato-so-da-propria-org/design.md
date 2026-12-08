# Design: contato só da própria organização

**Spec:** [spec.md](spec.md)

## O que se sabe (medido)

- `contacts` tem índice único em `(id, organization_id)` (pré-requisito de chave composta, já existe).
- PostgreSQL 15.19 no ambiente local e de teste. `ON DELETE SET NULL (coluna)` (só a coluna indicada) existe a partir do 15.
- O banco local de desenvolvimento não tem contatos, então a contagem de violações existentes **não** pôde ser medida aqui: é a primeira tarefa e tem de rodar num banco com dados reais (cópia de produção, com autorização do responsável).
- (superado pelo C1 abaixo, que mede 20 tabelas e 13 de service role) Tabelas escritas por usuário autenticado e **sem** guarda (18): `ai_agent_runs`, `before_send_traces`, `contact_field_proposals`, `crm_lead_activities`, `crm_tasks`, `cron_jobs`, `demandas`, `followup_enrollments`, `import_rows`, `lead_checkpoints`, `lead_notes`, `lead_state`, `lead_state_transitions`, `llm_calls`, `orders`, `send_ledger`, `voice_calls`, `webhook_lead_captures`.
- Sem guarda e **sem** escrita de usuário (12, só service role): `agent_case_chat_messages`, `ai_reply_drafts`, `campaign_recipients`, `campaign_suppressions`, `channel_session_groups`, `google_ads_click_refs`, `job_queue`, `lgpd_requests`, `meta_ads_click_refs`, `meta_ctwa_click_dispatches`, `passagens_de_atendimento`, `prospecting_candidates`. O risco é menor, mas CONT-07 as inclui.
- A heurística que separou "tem guarda" de "sem guarda" procurou gatilho que cita `contacts` e `organization_id`; ela pode errar nos dois sentidos, então a R1 reconfere uma a uma.

## C1 — inventário exato (2026-12-03, banco local)

Consulta ao catálogo: toda relação de `public` com coluna `contact_id`. Resultado: **36 tabelas e 1 visão** (`calendar_google_reconcilable_appointments`, ignorada) com a coluna: 3 com guarda real e 33 sem.

**Correções ao que a spec e a heurística afirmavam**

| Item | Antes | Medido agora |
| --- | --- | --- |
| Tabelas com guarda real | 5 | **3**: `crm_leads` (`fn_lead_so_liga_a_propria_empresa`, PT404), `calendar_appointments` (`fn_appointment_stamp`, 23503), `crm_proposals` (`fn_verificar_org_da_proposta`, 23514) |
| `conversations` | "tem guarda" | **Sem guarda.** O gatilho `fn_conversa_calcula_trava_do_contato` só calcula a trava humana do contato; contato de outra organização apenas resulta em `false`. |
| `messages` | "tem guarda" | **Sem guarda geral.** `fn_record_meta_ctwa_click` confere a organização só para mensagem de anúncio (CTWA); as demais passam. |
| Tabelas sem guarda | 30 | **33**: as 30 anteriores + `conversations` + `messages` + `agent_turn_traces` |
| `agent_turn_traces` | (fora da lista) | Tem `contact_id` e `organization_id` mas **nenhuma chave estrangeira**: nem a existência do contato é garantida. 0 linhas com contato no banco local; sem escrita por usuário. |
| Escrita por usuário autenticado | 18 | **20**: as 18 + `conversations` (`conversations_agent_insert/update`) + `messages` (`messages_insert/update`) |

`organization_id` é `NOT NULL` em **todas** as 36 tabelas: a chave composta (opção A) serve para todas, e a opção B (gatilho) deixa de ser necessária. DC1 simplifica para "só A".

**Grupo prioritário (escrita por usuário, 20):** `ai_agent_runs`, `before_send_traces`, `contact_field_proposals`, `conversations`, `crm_lead_activities`, `crm_tasks`, `cron_jobs`, `demandas`, `followup_enrollments`, `import_rows`, `lead_checkpoints`, `lead_notes`, `lead_state`, `lead_state_transitions`, `llm_calls`, `messages`, `orders`, `send_ledger`, `voice_calls`, `webhook_lead_captures`.

**Grupo de service role (13):** `agent_case_chat_messages`, `agent_turn_traces` (também ganha a chave de existência), `ai_reply_drafts`, `campaign_recipients`, `campaign_suppressions`, `channel_session_groups`, `google_ads_click_refs`, `job_queue`, `lgpd_requests`, `meta_ads_click_refs`, `meta_ctwa_click_dispatches`, `passagens_de_atendimento`, `prospecting_candidates`.

**Atenção na C3:** `messages` e `conversations` são as tabelas mais escritas do produto. A validação da chave composta lê todas as linhas; a medida de custo e a janela de trava (C4) passam a ser requisito, não opcional.

**Chaves `lead_id` na mesma situação (só registro, para a próxima spec):** 15 tabelas com chave simples para `crm_leads(id)`: `ad_conversion_dispatches`, `agent_cases`, `automation_rodizio_atribuicoes`, `crm_lead_activities`, `crm_lead_attachments`, `crm_lead_links`, `crm_lead_reactivations`, `crm_lead_risk_states`, `crm_lead_scores`, `crm_proposals`, `crm_tasks`, `demandas`, `lead_field_proposals`, `prospecting_candidates`, `voice_calls` (e `webhook_lead_captures`). Medido: `crm_leads` **não** tem índice único em `(id, organization_id)`, então a composta de `lead_id` exige criá-lo antes (a de `contact_id` não, porque `contacts` já tem).

## Opções

| | Opção | Efeito | Risco |
| --- | --- | --- | --- |
| **A (recomendada)** | **Chave estrangeira composta** `(contact_id, organization_id) → contacts(id, organization_id) on delete set null (contact_id)`, adicionada `NOT VALID` e validada depois | Regra declarativa, sem custo de função por escrita, vale para todo caminho, inclusive service role. O Postgres cuida do resto. | Linhas que já violam impedem a validação (por isso `NOT VALID` primeiro). `ALTER TABLE` pega trava curta. Exige `organization_id` não nulo nas tabelas. |
| B | Gatilho genérico por tabela, no molde do de `crm_leads` | Funciona mesmo com `organization_id` nulo; mensagem de erro própria (`PT404`). | Uma função executada a cada escrita, em 30 tabelas, inclusive nas de maior volume. Mais peças para manter, e a classe volta a cada tabela nova se alguém esquecer o gatilho. |
| C | Só conferir na rota | Sem migration. | **Rejeitada.** Não cobre PostgREST direto nem workers; é o desenho que originou o problema. |

## Desenho da opção A

Por tabela coberta:

```sql
alter table public.<t>
  add constraint <t>_contato_da_mesma_org_fkey
  foreign key (contact_id, organization_id)
  references public.contacts (id, organization_id)
  on delete set null (contact_id)
  not valid;
-- depois do relatório (R2), com zero violação:
alter table public.<t> validate constraint <t>_contato_da_mesma_org_fkey;
```

- A chave simples antiga (`<t>_contact_id_fkey`) **fica**: ela garante a existência e o `on delete set null` de hoje; a composta acrescenta a regra de organização. Remover a antiga é decisão posterior, depois de provado.
- `MATCH SIMPLE` (padrão): `contact_id` nulo não é conferido, o que preserva CONT-02.
- Mensagem: a recusa do Postgres é `23503` (violação de chave estrangeira). Rotas que hoje traduzem `23503` em "O negócio, o contato ou a demanda vinculada não existe." continuam corretas; não revela de quem é o contato.
- A lista de tabelas vem de uma consulta ao catálogo, não de lista fixa no código: a mesma consulta alimenta a cerca de CONT (a tabela nova sem a regra reprova).

## Tabelas que pedem cuidado

- Tabelas com `organization_id` anulável (se houver): a chave composta não protege com `organization_id` nulo. A R1 lista essas; para elas vale a opção B.
- `messages`, `llm_calls`, `send_ledger`: volume alto; medir a validação em cópia antes de rodar em produção.
- Contato mesclado (`is_merged_into`): continua o mesmo `id` e a mesma organização; sem efeito.

## Verificação

1. **Relatório de violações** (R2): consulta por tabela, só leitura.
2. **Teste por tabela** (R4): dois tenants; insert e update cruzados recusados, legítimos aceitos, apagar contato mantém `set null`.
3. **Cerca de catálogo** (R5): reprova tabela com `contact_id` + `organization_id` sem a composta (ou sem gatilho de guarda equivalente).
4. **Custo de escrita** nas três tabelas de maior volume.

## Decisões para o responsável

- **DC1 — Opção.** Recomendação: **A** (chave composta), com **B** só para tabela com `organization_id` anulável.
- **DC2 — Dado que já viola.** Recomendação: não mexer; listar e decidir caso a caso (nulificar o `contact_id` da linha é a saída provável, mas é decisão de quem é dono do dado).
- **DC3 — Ordem.** Recomendação: primeiro as 18 tabelas de escrita por usuário, depois as 12 só de service role.
- **DC4 — Banco com dados reais para o relatório.** Preciso de uma cópia de produção (ou do resultado da consulta rodada por quem tem acesso). Não vou acessar produção por conta própria.
