-- manifest: Chave estrangeira composta (contact_id, organization_id) → contacts(id, organization_id) NOT VALID nas 12 tabelas escritas só por service role (agent_turn_traces fica de fora: rastro técnico sem FK, decisão de LGPD). Sem função nova.
-- ============================================================================
-- 9704 — contato só da própria organização, tabelas de service role
-- (spec crm-contato-so-da-propria-org, C5)
--
-- Continuação da 9703, que cobriu as 20 tabelas graváveis por usuário. Estas 12 só
-- são escritas por workers e rotas com a chave de serviço, que ignora a RLS: a
-- chave estrangeira é a única defesa que alcança esse caminho.
--
-- Mesma regra e mesmo desenho da 9703: chave composta `(contact_id, organization_id)
-- → contacts(id, organization_id)`, NOT VALID (não toca no que está gravado; a
-- validação espera o relatório em banco real), ação de DELETE espelhando a chave
-- simples existente.
--
-- `agent_turn_traces` fica FORA, de propósito: é rastro técnico do turno (0721), sem
-- chave estrangeira para o contato por desenho, com poda e leitura próprias, e o
-- catálogo de LGPD exige decisão escrita (redigir ou manter) para toda tabela com FK
-- para `contacts`. Ligar uma chave ali é decisão de LGPD, não desta regra; a cerca do
-- teste a aceita só como exceção declarada.
--
-- REVERSÃO: `alter table public.<t> drop constraint if exists <t>_contato_da_mesma_org_fkey;`
-- nas 12 tabelas.
-- ============================================================================

do $contato_servico$
declare
  t text;
  acao "char";
  clausula text;
  nome text;
begin
  foreach t in array array[
    'agent_case_chat_messages', 'ai_reply_drafts', 'campaign_recipients',
    'campaign_suppressions', 'channel_session_groups', 'google_ads_click_refs', 'job_queue',
    'lgpd_requests', 'meta_ads_click_refs', 'meta_ctwa_click_dispatches',
    'passagens_de_atendimento', 'prospecting_candidates'
  ] loop
    if to_regclass('public.' || t) is null then
      continue;
    end if;

    nome := t || '_contato_da_mesma_org_fkey';
    if exists (select 1 from pg_constraint where conrelid = ('public.' || t)::regclass and conname = nome) then
      continue;
    end if;

    acao := null;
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
$contato_servico$;
