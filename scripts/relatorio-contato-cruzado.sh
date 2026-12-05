#!/usr/bin/env bash
# Roda scripts/relatorio-contato-cruzado.sql em modo SOMENTE LEITURA.
# Uso: scripts/relatorio-contato-cruzado.sh "<url de conexão do Postgres>"
#      scripts/relatorio-contato-cruzado.sh --local   (Supabase local de desenvolvimento)
set -euo pipefail
AQUI="$(cd "$(dirname "$0")" && pwd)"
SQL="$AQUI/relatorio-contato-cruzado.sql"

if [ "${1:-}" = "--local" ]; then
  docker exec -i -e PGOPTIONS='-c default_transaction_read_only=on' supabase_db_deskcomm-crm \
    psql -U postgres -v ON_ERROR_STOP=1 -X < "$SQL"
elif [ -n "${1:-}" ]; then
  # A URL fica só no argumento do psql; não é impressa.
  PGOPTIONS='-c default_transaction_read_only=on' psql "$1" -v ON_ERROR_STOP=1 -X -f "$SQL"
else
  echo "uso: $0 \"<url de conexão>\" | --local" >&2
  exit 2
fi
