-- manifest: Chave estrangeira composta (contact_id, organization_id) → contacts(id, organization_id) NOT VALID nas 20 tabelas graváveis por usuário: o contato tem de ser da mesma organização da linha. Sem função nova.
-- ============================================================================
-- 9703 — contato só da própria organização (spec crm-contato-so-da-propria-org, C3)
--
-- O PROBLEMA: 33 tabelas de tenant guardam `contact_id` com uma chave estrangeira
-- SIMPLES para `contacts(id)`. O banco confere que o contato existe, não de quem ele
-- é: uma linha da organização A podia apontar para um contato da B (provado com
-- `crm_tasks` pelo PostgREST). Não vazava leitura (a RLS de `contacts` esconde o
-- contato alheio), mas envenenava a referência, e a anonimização da B passava a
-- redigir linhas da A.
--
-- A REGRA: uma chave estrangeira COMPOSTA `(contact_id, organization_id) →
-- contacts(id, organization_id)`. Vale para todo caminho de escrita (PostgREST,
-- rota, função, chave de serviço). `contacts` já tem o índice único em
-- `(id, organization_id)` que ela exige. `contact_id` nulo não é conferido
-- (MATCH SIMPLE), como hoje.
--
-- ESTA MIGRATION cobre as 20 tabelas que usuário autenticado consegue gravar. As 13
-- só de service role entram na C5.
--
-- NOT VALID, de propósito: a chave passa a recusar toda gravação NOVA errada já, mas
-- não lê nem toca no que está gravado. A validação dos dados antigos
-- (`alter table … validate constraint …`) só acontece depois do relatório
-- `scripts/relatorio-contato-cruzado.sh` rodar no banco real e der LIMPO, ou de o
-- responsável decidir o que fazer com as linhas cruzadas. Nada é apagado aqui.
--
-- A ação de DELETE espelha a da chave simples que já existe (lida do catálogo):
-- set null → `on delete set null (contact_id)` (só a coluna, nunca organization_id);
-- cascade → cascade; restrict → restrict. Duas chaves com ações diferentes
-- brigariam ao apagar o contato. A chave simples FICA.
--
-- Erro na escrita cruzada: 23503 (foreign_key_violation), o mesmo de contato
-- inexistente. As rotas já traduzem 23503 em "não existe", sem revelar de quem é.
--
-- REVERSÃO: `alter table public.<t> drop constraint if exists <t>_contato_da_mesma_org_fkey;`
-- nas 20 tabelas.
-- ============================================================================

do $contato$
declare
  t text;
  acao "char";
  clausula text;
  nome text;
begin
  foreach t in array array[
    'ai_agent_runs', 'before_send_traces', 'contact_field_proposals', 'conversations',
    'crm_lead_activities', 'crm_tasks', 'cron_jobs', 'demandas', 'followup_enrollments',
    'import_rows', 'lead_checkpoints', 'lead_notes', 'lead_state', 'lead_state_transitions',
    'llm_calls', 'messages', 'orders', 'send_ledger', 'voice_calls', 'webhook_lead_captures'
  ] loop
    -- Tabela ausente nesta instalação (pacote parcial): nada a fazer.
    if to_regclass('public.' || t) is null then
      continue;
    end if;

    nome := t || '_contato_da_mesma_org_fkey';
    if exists (select 1 from pg_constraint where conrelid = ('public.' || t)::regclass and conname = nome) then
      continue;
    end if;

    select c.confdeltype into acao
      from pg_constraint c
     where c.conrelid = ('public.' || t)::regclass
       and c.contype = 'f'
       and c.confrelid = 'public.contacts'::regclass
       and pg_get_constraintdef(c.oid) ~ '^FOREIGN KEY \(contact_id\) '
     limit 1;

    clausula := case acao
      when 'c' then 'on delete cascade'
      when 'r' then 'on delete restrict'
      when 'n' then 'on delete set null (contact_id)'
      else 'on delete no action'
    end;

    execute format(
      'alter table public.%I add constraint %I foreign key (contact_id, organization_id) '
      'references public.contacts (id, organization_id) %s not valid',
      t, nome, clausula);
  end loop;
end
$contato$;
