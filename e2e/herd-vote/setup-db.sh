#!/usr/bin/env bash
# Naplní lokálnu databázu (kontajner supabase_db_herdvote-local). Predtým: npx supabase start
set -euo pipefail
cd "$(dirname "$0")/../.."
{
  echo 'set check_function_bodies = off;' # stará migrácia tvorí funkciu skôr než jej tabuľku
  cat e2e/herd-vote/schema.sql
  for m in 20250806200000_herd_games_owner_rounds 20250807100000_question_usage_tracking 20260525_user_entitlements; do
    sed '1s/^\xEF\xBB\xBF//' "supabase/migrations/$m.sql"; echo ';'
  done
  # Nová migrácia Herd Vote (zabezpečenie); vynechá sa pri HV_BASELINE=1
  if [ -z "${HV_BASELINE:-}" ]; then for m in supabase/migrations/*herd_vote_hardening.sql; do cat "$m"; done; fi
  echo "notify pgrst, 'reload schema';"
} | docker exec -i supabase_db_herdvote-local psql -q -v ON_ERROR_STOP=1 -U postgres -d postgres
echo "Databáza pripravená."
