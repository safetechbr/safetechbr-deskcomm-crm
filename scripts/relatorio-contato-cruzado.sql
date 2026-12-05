-- Relatório de contatos cruzados entre organizações (spec crm-contato-so-da-propria-org, C2).
--
-- SÓ LEITURA. Nenhum INSERT, UPDATE, DELETE ou DDL; o wrapper ainda abre a sessão com
-- `default_transaction_read_only = on`, então o banco recusaria qualquer escrita.
--
-- A lista de tabelas vem do catálogo: toda tabela de `public` com `contact_id` e
-- `organization_id`. Uma tabela nova entra no relatório sem mudar este arquivo.
--
-- Responde, por tabela:
--   com_contato   linhas com `contact_id` preenchido
--   cruzadas      linhas cujo contato pertence a OUTRA organização (o que a regra proibirá)
--   orfas         linhas cujo `contact_id` aponta para um contato que não existe
--                 (só pode haver em tabela sem chave estrangeira, como `agent_turn_traces`)
--
-- Privacidade: a saída traz contagens e ids (uuid). Nenhum nome, telefone, e-mail ou
-- texto de contato é lido nem impresso.
--
-- Uso: scripts/relatorio-contato-cruzado.sh "<url de conexão>"

\pset footer off
\echo
\echo '== 1) Resumo por tabela (só aparecem tabelas com linha cruzada ou órfã; o total vem no fim)'

with alvo as (
  select c.relname as tabela
    from pg_class c
   where c.relnamespace = 'public'::regnamespace
     and c.relkind in ('r', 'p')
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'contact_id' and not a.attisdropped)
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped)
), medida as (
  select tabela,
    (xpath('/row/n/text()', query_to_xml(format(
      'select count(*) n from public.%I where contact_id is not null', tabela), false, true, '')))[1]::text::bigint as com_contato,
    (xpath('/row/n/text()', query_to_xml(format(
      'select count(*) n from public.%I x join public.contacts c on c.id = x.contact_id where c.organization_id <> x.organization_id', tabela), false, true, '')))[1]::text::bigint as cruzadas,
    (xpath('/row/n/text()', query_to_xml(format(
      'select count(*) n from public.%I x where x.contact_id is not null and not exists (select 1 from public.contacts c where c.id = x.contact_id)', tabela), false, true, '')))[1]::text::bigint as orfas
    from alvo
)
select tabela, com_contato, cruzadas, orfas
  from medida
 where cruzadas > 0 or orfas > 0
 order by cruzadas desc, orfas desc, tabela;

\echo
\echo '== 2) Totais'
with alvo as (
  select c.relname as tabela
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'contact_id' and not a.attisdropped)
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped)
), medida as (
  select tabela,
    (xpath('/row/n/text()', query_to_xml(format(
      'select count(*) n from public.%I where contact_id is not null', tabela), false, true, '')))[1]::text::bigint as com_contato,
    (xpath('/row/n/text()', query_to_xml(format(
      'select count(*) n from public.%I x join public.contacts c on c.id = x.contact_id where c.organization_id <> x.organization_id', tabela), false, true, '')))[1]::text::bigint as cruzadas,
    (xpath('/row/n/text()', query_to_xml(format(
      'select count(*) n from public.%I x where x.contact_id is not null and not exists (select 1 from public.contacts c where c.id = x.contact_id)', tabela), false, true, '')))[1]::text::bigint as orfas
    from alvo
)
select count(*) as tabelas_medidas,
       coalesce(sum(com_contato), 0) as linhas_com_contato,
       coalesce(sum(cruzadas), 0) as linhas_cruzadas,
       coalesce(sum(orfas), 0) as linhas_orfas,
       case when coalesce(sum(cruzadas), 0) + coalesce(sum(orfas), 0) = 0
            then 'LIMPO: a chave composta pode ser validada direto'
            else 'HÁ VIOLAÇÕES: ver a seção 3; a chave entra NOT VALID e a decisão é do responsável' end as veredito
  from medida;

\echo
\echo '== 3) Amostra das linhas cruzadas (até 20 por tabela; só ids)'
\echo '   colunas: tabela | id da linha | organização da linha | organização do contato'

with alvo as (
  select c.relname as tabela
    from pg_class c
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'contact_id' and not a.attisdropped)
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped)
     and exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attname = 'id' and not a.attisdropped)
), amostra as (
  select tabela,
    query_to_xml(format(
      'select x.id::text as id, x.organization_id::text as org_da_linha, c.organization_id::text as org_do_contato
         from public.%I x join public.contacts c on c.id = x.contact_id
        where c.organization_id <> x.organization_id order by x.id limit 20', tabela), false, false, '') as xml
    from alvo
)
select tabela,
       (xpath('/row/id/text()', linha))[1]::text as id_da_linha,
       (xpath('/row/org_da_linha/text()', linha))[1]::text as org_da_linha,
       (xpath('/row/org_do_contato/text()', linha))[1]::text as org_do_contato
  from amostra, unnest(xpath('/table/row', xml)) as linha
 order by tabela, id_da_linha;
