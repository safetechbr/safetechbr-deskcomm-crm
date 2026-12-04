-- manifest: Tabela `crm_saved_views`: visões salvas (filtros e ordem) da Lista do funil, pessoais por dono, RLS por comando, nome único por pessoa e funil, sem função nova.
-- ============================================================================
-- 9705 — visões salvas da Lista do funil (feature crm-visoes-salvas, V6)
--
-- Uma visão é a combinação de filtros e ordem que a pessoa quer reabrir. A tabela
-- só GUARDA: quem valida o conteúdo é o schema Zod central (`FiltrosDaListaSchema`),
-- na gravação e na leitura — a UI nunca lê caminho do jsonb direto.
--
-- SEGURANÇA: a visão é PESSOAL. A RLS exige `owner_user_id = auth.uid()` em todo
-- comando, então nem um manager lê a visão alheia. Salvar uma visão nunca amplia o
-- que alguém enxerga: a visão guarda só o critério, e a lista continua passando
-- pela RLS de `crm_leads` (`fn_can_view_lead`) a cada abertura.
-- `anon` e PUBLIC sem acesso à tabela. Nenhuma função nova (nada a revogar).
--
-- Idempotente: `create ... if not exists`, `drop policy if exists`, grants repetíveis.
-- ============================================================================

create table if not exists public.crm_saved_views (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  pipeline_id uuid not null references public.crm_pipelines(id) on delete cascade,
  owner_user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  definition jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint crm_saved_views_name_valido check (name = btrim(name) and char_length(name) between 1 and 80),
  constraint crm_saved_views_definition_objeto check (jsonb_typeof(definition) = 'object')
);

-- Nome único por pessoa e funil, sem diferenciar maiúscula (a rota devolve 409).
create unique index if not exists crm_saved_views_nome_unico
  on public.crm_saved_views (organization_id, pipeline_id, owner_user_id, lower(name));
-- O menu lista as visões da pessoa naquele funil.
create index if not exists crm_saved_views_dono_idx
  on public.crm_saved_views (organization_id, pipeline_id, owner_user_id);

alter table public.crm_saved_views enable row level security;

-- Por comando, nunca FOR ALL. Dono = quem chama: ninguém lê, altera ou apaga a
-- visão de outra pessoa, nem manager (compartilhar com a equipe é outra decisão).
-- O funil tem de ser da MESMA organização, senão a visão apontaria para fora.
drop policy if exists crm_saved_views_select on public.crm_saved_views;
create policy crm_saved_views_select on public.crm_saved_views
  for select using (
    owner_user_id = (select auth.uid())
    and organization_id in (select public.fn_user_org_ids())
  );

drop policy if exists crm_saved_views_insert on public.crm_saved_views;
create policy crm_saved_views_insert on public.crm_saved_views
  for insert with check (
    owner_user_id = (select auth.uid())
    and organization_id in (select public.fn_user_org_ids())
    and exists (
      select 1 from public.crm_pipelines p
       where p.id = crm_saved_views.pipeline_id
         and p.organization_id = crm_saved_views.organization_id
    )
  );

drop policy if exists crm_saved_views_update on public.crm_saved_views;
create policy crm_saved_views_update on public.crm_saved_views
  for update using (
    owner_user_id = (select auth.uid())
    and organization_id in (select public.fn_user_org_ids())
  )
  with check (
    owner_user_id = (select auth.uid())
    and organization_id in (select public.fn_user_org_ids())
    and exists (
      select 1 from public.crm_pipelines p
       where p.id = crm_saved_views.pipeline_id
         and p.organization_id = crm_saved_views.organization_id
    )
  );

drop policy if exists crm_saved_views_delete on public.crm_saved_views;
create policy crm_saved_views_delete on public.crm_saved_views
  for delete using (
    owner_user_id = (select auth.uid())
    and organization_id in (select public.fn_user_org_ids())
  );

revoke all on public.crm_saved_views from public, anon;
grant select, insert, update, delete on public.crm_saved_views to authenticated;
grant all on public.crm_saved_views to service_role;

drop trigger if exists trg_crm_saved_views_updated_at on public.crm_saved_views;
create trigger trg_crm_saved_views_updated_at
  before update on public.crm_saved_views
  for each row execute function public.fn_set_updated_at();

comment on table public.crm_saved_views is
  'Visões salvas da Lista do funil: filtros e ordem de UMA pessoa em UM funil. definition guarda ids (nunca rótulos), validada por FiltrosDaListaSchema na gravação e na leitura. Pessoal: RLS por dono. Migration 9705.';

notify pgrst, 'reload schema';
