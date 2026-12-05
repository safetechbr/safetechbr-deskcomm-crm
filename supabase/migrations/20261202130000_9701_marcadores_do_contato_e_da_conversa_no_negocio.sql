-- manifest: Campos calculados `tags_do_contato(crm_leads)` e `tags_da_conversa(crm_leads)`: a Lista do funil filtra etiqueta nas três caixas (negócio, contato, conversa) no banco, num único or=, sem lista de ids na URL. Só funções, SECURITY INVOKER, sem tabela nem coluna.
-- ============================================================================
-- 9701 — os marcadores do CONTATO e da CONVERSA alcançam o filtro da Lista do funil
--
-- ═══ O QUE ISTO DESTRAVA ═══
--
-- O produto tem três lugares onde se marca: o negócio (`crm_leads.tags`), a
-- pessoa (`contacts.tags`) e a conversa (`conversations.tags`). O quadro do
-- funil junta as três em memória (`lib/kanban/marcadores-do-card.ts`). A Lista
-- do funil é paginada no banco e nunca tem o funil inteiro na memória, então o
-- filtro de etiqueta tem de acontecer na consulta:
--
--   or=(tags.cs.{vip},tags_do_contato.cs.{vip},tags_da_conversa.cs.{vip})
--
-- ═══ POR QUE CAMPO CALCULADO ═══
--
-- Mesma razão e mesmo molde da 0323 (`tags_do_contato(conversations)`): o
-- PostgREST trata `f(public.crm_leads)` como coluna virtual da tabela, e dá para
-- filtrá-la dentro de um `or=`. A alternativa, `contact_id.in.(…)`, leva a lista
-- de ids na URL, que tem teto — acima dele, negócios sumiriam do filtro SEM
-- aviso. `tags_do_contato` é um SOBRECARREGO por tipo de linha: o nome é o
-- mesmo da 0323 e o PostgREST escolhe pela tabela consultada.
--
-- ═══ SEGURANÇA ═══
--
-- SECURITY INVOKER (o padrão): a RLS de `contacts` e de `conversations` vale
-- para quem chama. As duas funções ainda filtram `organization_id` do negócio,
-- então um negócio nunca lê marcador de contato ou de conversa de outra
-- organização, mesmo que o `contact_id` apontasse para lá. As DUAS origens de
-- EXECUTE são revogadas: o grant a PUBLIC da criação e o grant direto a anon do
-- `ALTER DEFAULT PRIVILEGES` do baseline (CLAUDE.md, doutrina de migrations,
-- item 9).
--
-- ═══ SEMÂNTICA (a mesma do quadro) ═══
--
-- · `tags_do_contato`: as etiquetas do contato do negócio; nulo sem contato.
-- · `tags_da_conversa`: a UNIÃO, sem repetição, das etiquetas de TODAS as
--   conversas do contato — é o que `withConversas` faz no quadro. Vazio (nunca
--   nulo) quando o negócio não tem contato ou conversa.
--
-- Idempotente: `create or replace` + revoke/grant repetíveis. Não toca dado.
-- ============================================================================

create or replace function public.tags_do_contato(l public.crm_leads)
  returns text[]
  language sql
  stable
  set search_path = public
as $$
  select ct.tags
    from public.contacts ct
   where ct.id = l.contact_id
     and ct.organization_id = l.organization_id
$$;

comment on function public.tags_do_contato(public.crm_leads) is
  'Campo calculado do PostgREST: os marcadores do contato do negócio. Permite à Lista do funil casar crm_leads.tags, contacts.tags e conversations.tags num único or= (migration 9701).';

revoke execute on function public.tags_do_contato(public.crm_leads) from public, anon;
grant  execute on function public.tags_do_contato(public.crm_leads) to authenticated, service_role;

create or replace function public.tags_da_conversa(l public.crm_leads)
  returns text[]
  language sql
  stable
  set search_path = public
as $$
  select coalesce(
    array(
      select distinct t
        from public.conversations v
        cross join lateral unnest(v.tags) as t
       where v.contact_id = l.contact_id
         and v.organization_id = l.organization_id
    ),
    '{}'::text[]
  )
$$;

comment on function public.tags_da_conversa(public.crm_leads) is
  'Campo calculado do PostgREST: a união dos marcadores de todas as conversas do contato do negócio (a mesma regra do quadro do funil). Migration 9701.';

revoke execute on function public.tags_da_conversa(public.crm_leads) from public, anon;
grant  execute on function public.tags_da_conversa(public.crm_leads) to authenticated, service_role;

notify pgrst, 'reload schema';
