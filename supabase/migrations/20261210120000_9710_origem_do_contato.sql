-- manifest: Etiquetador de origem — catálogo `contact_origins` (anúncio, campanha, site, frase, manual) com nome dado pela loja, e `contacts.origem_id` (primeiro toque) preenchido pelo worker do `message.received`; contatos que já tinham anúncio gravado recebem a origem aqui.
--
-- Por que uma tabela e um ponteiro (doutrina DIRC), e não uma etiqueta em `tags`:
--   * o dado bruto do anúncio JÁ mora em `contacts.source_metadata` (gravado pela
--     ingestão via `fn_estampar_atribuicao_de_anuncio`) — não é copiado aqui;
--   * o que faltava é o NOME que a loja dá ao anúncio. Com o nome numa linha do
--     catálogo, renomear não reescreve contato nenhum; com o nome em `tags`,
--     renomear exigiria reescrever cada contato (anti-pattern 1: string que
--     deveria ser FK).
-- Plano completo: docs/plans/etiquetador-origem-anuncio.md.
--
-- Escrita automática só pelo backend (service_role), por duas funções
-- `security definer` com a organização como parâmetro obrigatório no `where`.
-- Nenhum trigger novo: quem preenche é o handler `origem.etiquetador`
-- (lib/origem/etiquetador.handler.ts), consumidor do `message.received`.

create table if not exists public.contact_origins (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  nome text not null,
  cor text,
  tipo text not null,
  chave_externa text,
  frases text[] not null default '{}',
  mensagem_pronta text,
  junta_em uuid,
  nova boolean not null default false,
  ativa boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  constraint contact_origins_junta_em_fk foreign key (organization_id, junta_em)
    references public.contact_origins (organization_id, id) on delete set null (junta_em),
  constraint contact_origins_junta_em_nao_e_ela_mesma check (junta_em is null or junta_em <> id)
);

alter table public.contact_origins drop constraint if exists contact_origins_tipo_check;
alter table public.contact_origins add constraint contact_origins_tipo_check
  check (tipo = any (array['anuncio_meta', 'anuncio_google', 'site', 'frase', 'manual']));

alter table public.contact_origins drop constraint if exists contact_origins_nome_check;
alter table public.contact_origins add constraint contact_origins_nome_check
  check (char_length(btrim(nome)) between 1 and 120);

-- A mesma chave externa (id do anúncio, campanha) é UMA origem por organização:
-- é o que torna a criação automática idempotente (`on conflict do nothing`).
create unique index if not exists contact_origins_chave_externa_uidx
  on public.contact_origins (organization_id, tipo, chave_externa)
  where chave_externa is not null;

create index if not exists contact_origins_org_ativa_idx
  on public.contact_origins (organization_id, ativa);

alter table public.contact_origins enable row level security;

drop policy if exists tenant_isolation_contact_origins_select on public.contact_origins;
create policy tenant_isolation_contact_origins_select on public.contact_origins
  for select using (
    (organization_id in (select public.fn_user_org_ids())) or (select public.fn_is_platform_admin())
  );

-- Configurar origens é de gerente para cima; ler é de todos da organização.
drop policy if exists tenant_isolation_contact_origins_insert on public.contact_origins;
create policy tenant_isolation_contact_origins_insert on public.contact_origins
  for insert with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_user_role_in_org(organization_id) in ('manager', 'admin')
  );

drop policy if exists tenant_isolation_contact_origins_update on public.contact_origins;
create policy tenant_isolation_contact_origins_update on public.contact_origins
  for update using (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_user_role_in_org(organization_id) in ('manager', 'admin')
  ) with check (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_user_role_in_org(organization_id) in ('manager', 'admin')
  );

drop policy if exists tenant_isolation_contact_origins_delete on public.contact_origins;
create policy tenant_isolation_contact_origins_delete on public.contact_origins
  for delete using (
    organization_id in (select public.fn_user_org_ids())
    and public.fn_user_role_in_org(organization_id) in ('manager', 'admin')
  );

drop trigger if exists trg_contact_origins_updated_at on public.contact_origins;
create trigger trg_contact_origins_updated_at
  before update on public.contact_origins
  for each row execute function public.fn_set_updated_at();

-- ---- o ponteiro no contato ----

alter table public.contacts add column if not exists origem_id uuid;
alter table public.contacts add column if not exists origem_definida_por text;
alter table public.contacts add column if not exists origem_definida_em timestamptz;

alter table public.contacts drop constraint if exists contacts_origem_definida_por_check;
alter table public.contacts add constraint contacts_origem_definida_por_check
  check (origem_definida_por is null or origem_definida_por = any (array['automatico', 'manual']));

-- FK COMPOSTA: o contato só aponta para origem da PRÓPRIA organização — a
-- barreira mora no schema, não no chamador. `set null (origem_id)` (Postgres 15+)
-- zera só o ponteiro, nunca o `organization_id` do contato.
do $$
begin
  if not exists (
    select 1 from pg_constraint
     where conname = 'contacts_origem_fk' and conrelid = 'public.contacts'::regclass
  ) then
    alter table public.contacts add constraint contacts_origem_fk
      foreign key (organization_id, origem_id)
      references public.contact_origins (organization_id, id)
      on delete set null (origem_id);
  end if;
end $$;

create index if not exists contacts_org_origem_idx
  on public.contacts (organization_id, origem_id);

-- ---- funções do etiquetador (só service_role) ----

-- A origem automática de uma chave externa: cria na primeira vez (`nova = true`,
-- nome provisório), devolve a existente nas seguintes. Origem JUNTADA a outra
-- devolve o destino da junção (um salto). Organização no `where`: chave de outra
-- organização nunca casa.
create or replace function public.fn_origem_automatica(
  p_org uuid,
  p_tipo text,
  p_chave text,
  p_nome text
) returns uuid
  language plpgsql
  security definer
  set search_path to 'public'
as $$
declare
  v_id uuid;
  v_junta uuid;
begin
  if p_org is null or p_tipo is null or nullif(btrim(p_chave), '') is null then
    return null;
  end if;

  insert into public.contact_origins (organization_id, nome, tipo, chave_externa, nova)
  values (
    p_org,
    left(coalesce(nullif(btrim(p_nome), ''), 'Origem ' || right(p_chave, 6)), 120),
    p_tipo,
    p_chave,
    true
  )
  on conflict (organization_id, tipo, chave_externa) where chave_externa is not null do nothing;

  select id, junta_em into v_id, v_junta
    from public.contact_origins
   where organization_id = p_org and tipo = p_tipo and chave_externa = p_chave;

  return coalesce(v_junta, v_id);
end;
$$;

revoke execute on function public.fn_origem_automatica(uuid, text, text, text) from public, anon, authenticated;
grant  execute on function public.fn_origem_automatica(uuid, text, text, text) to service_role;

-- Grava a origem AUTOMÁTICA no contato — só se ele ainda não tem nenhuma
-- (primeiro toque, atômico como `fn_estampar_atribuicao_de_anuncio`). A troca
-- manual pelo operador não passa por aqui. Devolve se gravou.
create or replace function public.fn_definir_origem_do_contato(
  p_org uuid,
  p_contact uuid,
  p_origem uuid
) returns boolean
  language plpgsql
  security definer
  set search_path to 'public'
as $$
begin
  update public.contacts
     set origem_id = p_origem,
         origem_definida_por = 'automatico',
         origem_definida_em = now()
   where id = p_contact
     and organization_id = p_org
     and origem_id is null
     and exists (
       select 1 from public.contact_origins o
        where o.id = p_origem and o.organization_id = p_org and o.ativa
     );
  return found;
end;
$$;

revoke execute on function public.fn_definir_origem_do_contato(uuid, uuid, uuid) from public, anon, authenticated;
grant  execute on function public.fn_definir_origem_do_contato(uuid, uuid, uuid) to service_role;

-- ---- backfill: quem já chegou com anúncio gravado ----
--
-- Genérico para qualquer clone, sem id fixo. Reaplicado (update.sh) não duplica:
-- o índice único segura a origem e `origem_id is null` segura o contato.

insert into public.contact_origins (organization_id, nome, tipo, chave_externa, nova)
select distinct on (c.organization_id, btrim(c.source_metadata->>'ad_id'))
       c.organization_id,
       left(coalesce(nullif(btrim(c.source_metadata->>'ad_title'), ''),
                     'Anúncio ' || right(btrim(c.source_metadata->>'ad_id'), 6)), 120),
       'anuncio_meta',
       btrim(c.source_metadata->>'ad_id'),
       true
  from public.contacts c
 where c.source_metadata->>'ad_platform' = 'meta_ads'
   and nullif(btrim(c.source_metadata->>'ad_id'), '') is not null
 order by c.organization_id, btrim(c.source_metadata->>'ad_id'), c.created_at
on conflict (organization_id, tipo, chave_externa) where chave_externa is not null do nothing;

-- Anúncio pago sem id do anúncio no payload: uma origem genérica por organização.
insert into public.contact_origins (organization_id, nome, tipo, chave_externa, nova)
select distinct c.organization_id, 'Anúncio Facebook/Instagram', 'anuncio_meta', 'meta_ads', true
  from public.contacts c
 where c.source_metadata->>'ad_platform' = 'meta_ads'
   and nullif(btrim(c.source_metadata->>'ad_id'), '') is null
on conflict (organization_id, tipo, chave_externa) where chave_externa is not null do nothing;

insert into public.contact_origins (organization_id, nome, tipo, chave_externa, nova)
select distinct c.organization_id, 'Google Ads', 'anuncio_google', 'google_ads', true
  from public.contacts c
 where c.source_metadata->>'ad_platform' = 'google_ads'
on conflict (organization_id, tipo, chave_externa) where chave_externa is not null do nothing;

insert into public.contact_origins (organization_id, nome, tipo, chave_externa, nova)
select distinct on (c.organization_id, coalesce(nullif(btrim(c.source_metadata->>'utm_campaign'), ''), 'site'))
       c.organization_id,
       left(coalesce(nullif(btrim(c.source_metadata->>'utm_campaign'), ''), 'Site'), 120),
       'site',
       coalesce(nullif(btrim(c.source_metadata->>'utm_campaign'), ''), 'site'),
       true
  from public.contacts c
 where c.source_metadata->>'ad_platform' = 'site'
 order by c.organization_id, coalesce(nullif(btrim(c.source_metadata->>'utm_campaign'), ''), 'site'), c.created_at
on conflict (organization_id, tipo, chave_externa) where chave_externa is not null do nothing;

update public.contacts c
   set origem_id = coalesce(o.junta_em, o.id),
       origem_definida_por = 'automatico',
       origem_definida_em = c.created_at
  from public.contact_origins o
 where c.origem_id is null
   and o.organization_id = c.organization_id
   and o.chave_externa is not null
   and (
        (o.tipo = 'anuncio_meta' and c.source_metadata->>'ad_platform' = 'meta_ads'
           and o.chave_externa = coalesce(nullif(btrim(c.source_metadata->>'ad_id'), ''), 'meta_ads'))
     or (o.tipo = 'anuncio_google' and c.source_metadata->>'ad_platform' = 'google_ads'
           and o.chave_externa = 'google_ads')
     or (o.tipo = 'site' and c.source_metadata->>'ad_platform' = 'site'
           and o.chave_externa = coalesce(nullif(btrim(c.source_metadata->>'utm_campaign'), ''), 'site'))
   );

notify pgrst, 'reload schema';
