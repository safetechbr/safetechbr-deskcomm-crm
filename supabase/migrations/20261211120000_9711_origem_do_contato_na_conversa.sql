-- manifest: Campo calculado `origem_do_contato(conversations)` — a origem do contato da conversa, para o filtro "Origem" da Central filtrar e contar no próprio WHERE (mesmo desenho do `tags_do_contato`, 0323).
--
-- Por que campo calculado e não um join: a lista da Central filtra `conversations`
-- e o badge das abas conta `conversations` com `head: true`. Um `contacts!inner`
-- na lista e nada na contagem faria o badge dizer um número e a aba listar outro.
-- Com o campo calculado, lista e contagem aplicam o MESMO `eq`/`is null` na mesma
-- tabela. Roda como o chamador (SECURITY INVOKER): a RLS de `contacts` continua
-- valendo, e a conversa de outra organização nunca chega aqui.

create or replace function public.origem_do_contato(c public.conversations)
  returns uuid
  language sql
  stable
  set search_path = public
as $$
  select ct.origem_id
    from public.contacts ct
   where ct.id = c.contact_id
     and ct.organization_id = c.organization_id
$$;

comment on function public.origem_do_contato(public.conversations) is
  'Campo calculado do PostgREST: a origem (contact_origins) do contato da conversa. Permite ao filtro ?origem= do Inbox filtrar e contar no próprio WHERE (migration 9711).';

revoke execute on function public.origem_do_contato(public.conversations) from public, anon;
grant  execute on function public.origem_do_contato(public.conversations) to authenticated, service_role;

notify pgrst, 'reload schema';
