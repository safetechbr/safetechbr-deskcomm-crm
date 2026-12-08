#!/usr/bin/env bash
# Mede o custo da RLS de crm_leads na consulta da Lista do funil.
#
# Cria 3.901 negócios numa transação, mede como o papel `authenticated` (a RLS
# vale, igual ao PostgREST) e termina em ROLLBACK: nada fica no banco. Os gatilhos
# ficam desligados na carga (session_replication_role=replica), então nenhum evento
# nem atividade é gerado.
#
# Uso: scripts/medir-lista-rls.sh [conteiner]    (padrão: supabase_db_deskcomm-crm)
# Só roda no Supabase LOCAL de desenvolvimento: recusa outro destino.
set -euo pipefail

CONTEINER="${1:-supabase_db_deskcomm-crm}"
case "$CONTEINER" in supabase_db_*) ;; *) echo "só roda em contêiner supabase_db_* (Supabase local)" >&2; exit 1 ;; esac
ORG="${MEDIR_ORG:-d34b8bd0-9ee8-45bd-bc1f-2bc4fb9a4933}"
FUNIL="${MEDIR_FUNIL:-7acf8751-29fe-4cf2-ad63-4dec0c3e8a61}"
N="${MEDIR_N:-3901}"

psql_() { docker exec -i "$CONTEINER" psql -U postgres -v ON_ERROR_STOP=1 -X -q "$@"; }
papel_da_org() { psql_ -tA -c "select user_id from public.user_organizations where organization_id='$ORG' and role='$1' and revoked_at is null limit 1"; }
GERENTE="${MEDIR_GERENTE:-$(papel_da_org manager)}"
AGENTE="${MEDIR_AGENTE:-$(papel_da_org agent)}"
[ -n "$GERENTE" ] && [ -n "$AGENTE" ] || { echo "a organização de teste precisa de um manager e um agent" >&2; exit 1; }

docker inspect "$CONTEINER" >/dev/null 2>&1 || { echo "contêiner $CONTEINER não existe: suba o Supabase local" >&2; exit 1; }

ANTES=$(psql_ -tA -c "select count(*) from public.crm_leads where organization_id='$ORG'")
[ "$ANTES" = "0" ] || { echo "a organização de teste tem $ANTES negócios; a medida exige 0 para o resultado ser comparável" >&2; exit 1; }

medir() { # papel (uuid) rótulo consulta
  cat <<SQL
select set_config('request.jwt.claims', json_build_object('sub','$1','role','authenticated')::text, true);
set local role authenticated;
\echo MEDIDA|$2
explain (analyze, timing off, costs off) $3;
reset role;
SQL
}

LISTA="select * from public.crm_leads where pipeline_id='$FUNIL'"
CONSULTAS() {
  for papel in "$GERENTE|gerente" "$AGENTE|agente"; do
    id="${papel%%|*}"; nome="${papel##*|}"
    medir "$id" "$nome|ordem do quadro, página 1"      "$LISTA order by position_in_stage limit 50"
    medir "$id" "$nome|ordem do quadro, última página" "$LISTA order by position_in_stage limit 50 offset $((N - 50))"
    medir "$id" "$nome|ordem por valor, página 1"      "$LISTA order by value_cents desc nulls last limit 50"
    medir "$id" "$nome|busca de texto (poucos acertos)" "$LISTA and title ilike '%zzz-raro-7%' order by position_in_stage limit 50"
    medir "$id" "$nome|dono + aberto + 30 dias parado" "$LISTA and owner_user_id='$GERENTE' and status='open' and stage_changed_at <= now() - interval '30 days' order by position_in_stage limit 50"
  done
}

{
  cat <<SQL
begin;
set local session_replication_role = replica;
insert into public.crm_leads (organization_id, pipeline_id, stage_id, title, position_in_stage, source, value_cents, owner_user_id, stage_changed_at)
select '$ORG', '$FUNIL',
       (select id from public.crm_stages where pipeline_id='$FUNIL' order by position limit 1),
       'Medida RLS ' || g || case when g = 7 then ' zzz-raro-7' else '' end,
       g * 1000, 'manual', (g * 37) % 100000,
       case g % 3 when 0 then '$GERENTE'::uuid when 1 then '$AGENTE'::uuid else null end,
       now() - ((g % 60) || ' days')::interval
  from generate_series(1, $N) g;
analyze public.crm_leads;
set local session_replication_role = origin;
SQL
  CONSULTAS
  echo "rollback;"
} | psql_ 2>&1 | awk -F'|' '
  /^MEDIDA\|/ { papel=$2; rotulo=$3; next }
  /Execution Time/ { sub(/.*Execution Time: /,""); printf "%-8s %-42s %s\n", papel, rotulo, $0 }
  /Rows Removed by Filter/ { }
  /ERROR|erro/ { print "ERRO: " $0 }'

DEPOIS=$(psql_ -tA -c "select count(*) from public.crm_leads where organization_id='$ORG'")
[ "$DEPOIS" = "0" ] || { echo "SOBROU DADO: $DEPOIS negócios na organização de teste" >&2; exit 1; }
echo "ok: transação desfeita, organização de teste com $DEPOIS negócios"
