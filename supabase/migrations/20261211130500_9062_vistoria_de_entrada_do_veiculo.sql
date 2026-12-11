-- manifest: Vistoria de entrada do veículo: coluna `veiculos.vistoria_entrada` (jsonb, mesmo formato do laudo do contrato) e a função do gatilho da conclusão passa a copiar a vistoria da compra/troca para o estoque. Aditiva e idempotente.
-- ============================================================================
-- 9062 — VISTORIA DE ENTRADA DO VEÍCULO
--
-- Para a venda ser rápida, o laudo de vistoria não precisa nascer do zero: o
-- carro já foi vistoriado quando entrou (compra, troca ou cadastro no estoque).
-- Guardamos essa vistoria no veículo; na venda o vendedor a confirma (ou corrige
-- só o que mudou) e a cópia vai para o contrato com origem e data.
-- ============================================================================

alter table public.veiculos add column if not exists vistoria_entrada jsonb;
alter table public.veiculos drop constraint if exists veiculos_vistoria_entrada_objeto;
alter table public.veiculos add constraint veiculos_vistoria_entrada_objeto
  check (vistoria_entrada is null or jsonb_typeof(vistoria_entrada) = 'object');
comment on column public.veiculos.vistoria_entrada is
  'Vistoria feita quando o carro entrou na loja (compra, troca ou cadastro do estoque). Mesmo formato de contrato.vistoria (lib/pdv/laudo-vistoria.ts); a data da vistoria fica em vistoria_entrada.data. Serve de ponto de partida do laudo da venda, que o vendedor confirma.';

-- A conclusão da negociação já completa os dados contratuais do carro que entra;
-- aqui a vistoria de entrada da compra / da troca vai junto para o estoque.
create or replace function public.fn_dados_contratuais_do_veiculo_recebido()
returns trigger language plpgsql security invoker set search_path = public, pg_temp as $$
begin
  if new.status = 'concluida' and old.status = 'rascunho' then
    if new.tipo = 'compra' and new.veiculo_id is not null then
      update public.veiculos set condicao = nullif(new.veiculo->>'condicao', ''),
        regularizacao = coalesce(new.veiculo->'regularizacao', '[]'::jsonb),
        vistoria_entrada = case when jsonb_typeof(new.veiculo->'vistoria_entrada') = 'object'
                                then new.veiculo->'vistoria_entrada' end
        where id = new.veiculo_id and organization_id = new.organization_id;
    end if;
    if new.tipo = 'venda' and new.troca_veiculo_id is not null then
      update public.veiculos set condicao = nullif(new.troca->>'condicao', ''),
        regularizacao = coalesce(new.troca->'regularizacao', '[]'::jsonb),
        vistoria_entrada = case when jsonb_typeof(new.troca->'vistoria_entrada') = 'object'
                                then new.troca->'vistoria_entrada' end
        where id = new.troca_veiculo_id and organization_id = new.organization_id;
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function public.fn_dados_contratuais_do_veiculo_recebido() from public, anon;
grant execute on function public.fn_dados_contratuais_do_veiculo_recebido() to authenticated, service_role;
