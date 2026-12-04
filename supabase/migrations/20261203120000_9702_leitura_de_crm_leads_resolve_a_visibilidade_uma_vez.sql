-- manifest: Política de leitura de crm_leads em forma de conjunto: papel e modo de visibilidade resolvidos uma vez por consulta (função fn_alcance_de_negocios_por_org), mesma regra de fn_can_view_lead.
-- ============================================================================
-- 9702 — a leitura de crm_leads resolve a visibilidade uma vez por consulta
-- (spec crm-rls-leads-custo, R3)
--
-- ANTES: `crm_leads_select` chamava `fn_can_view_lead(organization_id, owner_user_id)`
-- uma vez por LINHA, e a função consulta papel, administrador de plataforma e a
-- configuração da organização a cada chamada (~1 ms por linha). Num funil de
-- milhares de negócios, toda ordem ou filtro novos custava segundos, porque a
-- função não é LEAKPROOF e o Postgres a avalia antes dos filtros da pessoa.
--
-- AGORA: o que depende só da PESSOA e da ORGANIZAÇÃO é calculado uma vez, numa
-- função de conjunto (`fn_alcance_de_negocios_por_org`), usada em subconsultas que
-- o Postgres resolve uma vez por consulta (InitPlan). Só o dono do negócio varia
-- por linha, e ele é comparado, não consultado.
--
-- A REGRA NÃO MUDA (é a de `fn_can_view_lead`, que continua existindo para as
-- políticas de escrita e para quem a chama):
--   administrador de plataforma         → tudo, em qualquer organização;
--   sem vínculo ativo com a organização → nada (inclusive o negócio de que ainda
--                                          é dono: quem saiu não vê);
--   viewer, manager, admin              → tudo da organização;
--   agent                               → o seu; o resto pelo `visibility_mode`:
--                                          `all` vê tudo; ausente ou
--                                          `own_and_unassigned` vê também os sem dono;
--                                          qualquer outro valor só vê o seu.
-- Prova: tests/invariants/crm-leads-rls-equivalencia.test.ts (regra em palavras,
-- linhas devolvidas e fn_can_view_lead coincidem para 10 condições × 4 modos).
--
-- Só SELECT. INSERT, UPDATE e DELETE ficam como estão: escrita é um negócio por vez.
-- REVERSÃO: recriar a política com `using (public.fn_can_view_lead(organization_id,
-- owner_user_id))` (a forma anterior, em supabase/migrations/…0036_visibility_mode_lead_rls.sql
-- e no corpo do baseline). A função auxiliar pode ficar.
-- ============================================================================

create or replace function public.fn_alcance_de_negocios_por_org()
returns table (organization_id uuid, alcance text)
language sql
stable
security definer
set search_path = public
as $$
  select uo.organization_id,
         case
           when uo.role in ('viewer', 'manager', 'admin') then 'todos'
           when coalesce(o.settings ->> 'visibility_mode', 'own_and_unassigned') = 'all' then 'todos'
           when coalesce(o.settings ->> 'visibility_mode', 'own_and_unassigned') = 'own_and_unassigned' then 'sem_dono'
           else 'proprios'
         end
    from public.user_organizations uo
    join public.organizations o on o.id = uo.organization_id
   where uo.user_id = (select auth.uid())
     and uo.revoked_at is null;
$$;

revoke all on function public.fn_alcance_de_negocios_por_org() from public;
revoke execute on function public.fn_alcance_de_negocios_por_org() from anon;
grant execute on function public.fn_alcance_de_negocios_por_org() to authenticated, service_role;

comment on function public.fn_alcance_de_negocios_por_org() is
  'Por organização em que a pessoa tem vínculo ativo, o alcance dela sobre os negócios: todos, sem_dono (os sem dono, além dos seus) ou proprios. Usada pela política crm_leads_select para resolver a visibilidade uma vez por consulta. Migration 9702.';

drop policy if exists crm_leads_select on public.crm_leads;
create policy crm_leads_select on public.crm_leads
  for select using (
    (select public.fn_is_platform_admin())
    or organization_id in (
      select a.organization_id from public.fn_alcance_de_negocios_por_org() a
       where a.alcance = 'todos')
    or (owner_user_id is null and organization_id in (
      select a.organization_id from public.fn_alcance_de_negocios_por_org() a
       where a.alcance in ('todos', 'sem_dono')))
    or (owner_user_id = (select auth.uid()) and organization_id in (
      select a.organization_id from public.fn_alcance_de_negocios_por_org() a))
  );

notify pgrst, 'reload schema';
