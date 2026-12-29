#!/usr/bin/env bash
# Toggle a local/custom inference model between TOP priority and FALLBACK priority.
set -euo pipefail

DB="${GATEWAY_DB_PATH:-./data/freeapi.db}"
MODEL_DB_ID="${LOCAL_MODEL_DB_ID:?Set LOCAL_MODEL_DB_ID to the target models.id integer}"
PROFILE_ID="${LOCAL_PROFILE_ID:-1}"
FALLBACK_PRIORITY="${LOCAL_FALLBACK_PRIORITY:-31}"
PROFILE_FALLBACK_PRIORITY="${LOCAL_PROFILE_FALLBACK_PRIORITY:-790}"
CONTAINER_NAME="${GATEWAY_CONTAINER_NAME:-freellm-api-gateway}"
SKIP_RESTART="${SKIP_CONTAINER_RESTART:-0}"
MODE="${1:-}"

if ! [[ "$MODEL_DB_ID" =~ ^[0-9]+$ && "$PROFILE_ID" =~ ^[0-9]+$ && "$FALLBACK_PRIORITY" =~ ^[0-9]+$ && "$PROFILE_FALLBACK_PRIORITY" =~ ^[0-9]+$ ]]; then
  echo "Error: numeric IDs/priorities required." >&2
  exit 1
fi

restart_gateway() {
  if [[ "$SKIP_RESTART" == "1" ]]; then
    return
  fi
  if command -v docker >/dev/null 2>&1; then
    docker restart "$CONTAINER_NAME" >/dev/null
    sleep 2
  fi
}

case "$MODE" in
  top)
    sqlite3 "$DB" "UPDATE fallback_config SET priority=0, enabled=1 WHERE model_db_id=${MODEL_DB_ID};"
    sqlite3 "$DB" "UPDATE profile_models SET priority=0, enabled=1 WHERE profile_id=${PROFILE_ID} AND model_db_id=${MODEL_DB_ID};"
    sqlite3 "$DB" "INSERT OR REPLACE INTO settings (key, value) VALUES ('routing_strategy', 'priority');"
    restart_gateway
    echo "Model id=${MODEL_DB_ID} promoted to TOP priority (routing_strategy=priority)."
    ;;
  fallback)
    sqlite3 "$DB" "UPDATE fallback_config SET priority=${FALLBACK_PRIORITY}, enabled=1 WHERE model_db_id=${MODEL_DB_ID};"
    sqlite3 "$DB" "UPDATE profile_models SET priority=${PROFILE_FALLBACK_PRIORITY}, enabled=1 WHERE profile_id=${PROFILE_ID} AND model_db_id=${MODEL_DB_ID};"
    sqlite3 "$DB" "INSERT OR REPLACE INTO settings (key, value) VALUES ('routing_strategy', 'auto');"
    restart_gateway
    echo "Model id=${MODEL_DB_ID} demoted to FALLBACK priority (routing_strategy=auto)."
    ;;
  status)
    sqlite3 -header -column "$DB" "SELECT model_db_id, priority, enabled FROM fallback_config WHERE model_db_id=${MODEL_DB_ID};"
    sqlite3 -header -column "$DB" "SELECT key, value FROM settings WHERE key='routing_strategy';"
    ;;
  *)
    echo "Usage: LOCAL_MODEL_DB_ID=<id> $0 {top|fallback|status}" >&2
    exit 1
    ;;
esac
