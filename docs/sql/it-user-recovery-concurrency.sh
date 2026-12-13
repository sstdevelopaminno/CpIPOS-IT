#!/usr/bin/env bash
set -euo pipefail
name="$1"
work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
target=00000000-0000-4000-8000-000000000022
actor=00000000-0000-4000-8000-000000000023
first=00000000-0000-4000-8000-000000000021
second=00000000-0000-4000-8000-000000000024
# Hold a committed-winner candidate in an open transaction, then contend
# from another connection. Verify the second session really waits on a lock.
docker exec -i "$name" psql -X -U postgres -v ON_ERROR_STOP=1 >"$work/first" 2>&1 <<SQL &
SET application_name='cpi_recovery_winner';
SET ROLE service_role;
BEGIN;
SELECT public.it_reserve_user_recovery_intent('$first','$target','$actor','patch');
SELECT pg_sleep(8);
COMMIT;
SQL
winner=$!
ready=0
for i in {1..50}; do
  if [[ "$(docker exec "$name" psql -XAt -U postgres -c "SELECT count(*) FROM pg_stat_activity WHERE application_name='cpi_recovery_winner' AND wait_event='PgSleep'")" == 1 ]]; then ready=1; break; fi
  sleep 0.1
done
test "$ready" = 1
docker exec -i "$name" psql -X -U postgres -v ON_ERROR_STOP=1 >"$work/second" 2>&1 <<SQL &
\set VERBOSITY verbose
SET application_name='cpi_recovery_contender';
SET ROLE service_role;
SELECT public.it_reserve_user_recovery_intent('$second','$target','$actor','archive');
SQL
contender=$!
blocked=0
for i in {1..40}; do
  if [[ "$(docker exec "$name" psql -XAt -U postgres -c "SELECT count(*) FROM pg_stat_activity WHERE application_name='cpi_recovery_contender' AND wait_event_type='Lock'")" == 1 ]]; then blocked=1; break; fi
  sleep 0.1
done
wait "$winner"
if wait "$contender"; then echo "ERROR: competing reservation succeeded"; exit 1; fi
test "$blocked" = 1
grep -q '23505' "$work/second"
test "$(docker exec "$name" psql -XAt -U postgres -c "SELECT count(*) FROM cpi_it_recovery.user_intents WHERE target_user_id='$target' AND intent_id='$first' AND state='pending'")" = 1
test "$(docker exec "$name" psql -XAt -U postgres -c "SELECT count(*) FROM cpi_it_recovery.user_intents WHERE target_user_id='$target'")" = 1
echo CPI_IT_RECOVERY_CONCURRENT_WRITER_SYNTHETIC_PASS
