-- manifest: Correções do módulo fiscal: token de homologação da Focus separado do de produção (`provider_token_homolog_*`, cifrado, invisível ao browser), numeração própria da homologação (`proximo_numero_nfe_homologacao`, para os testes não abrirem buracos na produção), `fn_nfe_cancelada(doc)`, que desfaz no veículo o que a autorização da nota tinha gravado, e `set search_path` na trava de retenção de 5 anos. Aditiva e idempotente.
-- ============================================================================
-- 9061 — FISCAL: CORREÇÕES
--
--  * A Focus devolve um token por ambiente (token_producao / token_homologacao).
--    As colunas `provider_token_*` antigas passam a ser o de produção; o de
--    homologação ganha colunas próprias. Fora do grant por coluna de 9049:
--    `authenticated` não lê.
--  * Numeração por ambiente: a homologação tem contador próprio. Na primeira
--    aplicação ele herda o contador atual (é o que a homologação vinha usando).
--  * Cancelamento: a nota cancelada deixa de valer como entrada/saída do carro.
-- ============================================================================

alter table public.config_fiscal_loja add column if not exists provider_token_homolog_cifrado bytea;
alter table public.config_fiscal_loja add column if not exists provider_token_homolog_iv bytea;
alter table public.config_fiscal_loja add column if not exists provider_token_homolog_tag bytea;

do $$
begin
  if not exists (
    select 1 from information_schema.columns
     where table_schema = 'public' and table_name = 'config_fiscal_loja'
       and column_name = 'proximo_numero_nfe_homologacao'
  ) then
    alter table public.config_fiscal_loja add column proximo_numero_nfe_homologacao bigint not null default 1;
    update public.config_fiscal_loja set proximo_numero_nfe_homologacao = proximo_numero_nfe;
  end if;
end $$;

alter table public.config_fiscal_loja drop constraint if exists config_fiscal_numero_homolog_valido;
alter table public.config_fiscal_loja add constraint config_fiscal_numero_homolog_valido
  check (proximo_numero_nfe_homologacao >= 1);

grant select (proximo_numero_nfe_homologacao) on public.config_fiscal_loja to authenticated;

create or replace function public.fn_nfe_cancelada(p_doc uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  d public.documentos_fiscais;
begin
  select * into d from public.documentos_fiscais where id = p_doc;
  if not found or d.status <> 'cancelada' then
    return false;
  end if;

  update public.veiculos
     set nfe_entrada_id = null, custo_aquisicao = null, origem = null
   where nfe_entrada_id = d.id and organization_id = d.organization_id;
  update public.veiculos
     set nfe_saida_id = null
   where nfe_saida_id = d.id and organization_id = d.organization_id;
  return true;
end;
$$;
revoke all on function public.fn_nfe_cancelada(uuid) from public, anon, authenticated;
grant execute on function public.fn_nfe_cancelada(uuid) to service_role;

-- 9054 nasceu sem `set search_path`; redefine com ele (mesmo corpo).
create or replace function public.fn_fiscal_bloqueia_delete()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if old.autorizada_em is not null
     and old.autorizada_em > now() - interval '5 years'
     and exists (select 1 from public.organizations o where o.id = old.organization_id) then
    raise exception 'documento fiscal autorizado não pode ser apagado antes de 5 anos'
      using errcode = 'P0001';
  end if;
  return old;
end $$;
