-- manifest: Chave estrangeira composta (contact_id, organization_id) → contacts(id, organization_id) NOT VALID em contact_documents e negociacoes_de_veiculo, as tabelas da loja que a 9703/9704 não conheciam. Sem função nova.
-- ============================================================================
-- 9706 — contato só da própria organização, tabelas da loja de veículos
--
-- A 9703 e a 9704 vieram de uma cópia do projeto sem o módulo da loja. Aqui
-- existem mais duas tabelas que guardam contact_id ao lado de organization_id:
-- `contact_documents` (documentos do cliente) e `negociacoes_de_veiculo` (PDV).
-- Mesma regra e mesmo desenho: chave composta NOT VALID (não toca no que está
-- gravado), ação de DELETE espelhando a chave simples existente.
--
-- REVERSÃO: `alter table public.<t> drop constraint if exists <t>_contato_da_mesma_org_fkey;`
-- nas 2 tabelas.
-- ============================================================================

do $contato_loja$
declare
  t text;
  acao "char";
  clausula text;
  nome text;
begin
  foreach t in array array['contact_documents', 'negociacoes_de_veiculo'] loop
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
$contato_loja$;
