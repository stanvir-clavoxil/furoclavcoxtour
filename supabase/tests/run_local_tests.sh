#!/usr/bin/env bash
# Runs the database test-suite on a LOCAL PostgreSQL (never on production).
# Usage: PGHOST=/tmp PGPORT=54329 bash supabase/tests/run_local_tests.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export PGUSER=${PGUSER:-postgres} PGHOST=${PGHOST:-/tmp} PGPORT=${PGPORT:-54329}
DB=furo_test
P="psql -v ON_ERROR_STOP=1 -q -X"
$P -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
$P -d $DB -f tests/00_local_supabase_shim.sql >/dev/null
for f in migrations/*.sql seed.sql; do $P -d $DB -f "$f" >/dev/null 2>&1 || { echo "FAIL applying $f"; $P -d $DB -f "$f"; exit 1; }; done
echo "Migrations applied OK"
$P -d $DB -f tests/10_rls_api_tests.sql 2>&1 | grep -E "PASS|ERROR|FAIL|assert" | sed 's/^psql:[^ ]* //'

# ---- concurrency: 20 simultaneous (per-code limit is 20 per 10 min) submissions for the same employee ----
$P -d $DB -c "truncate public.rate_limits" >/dev/null
$P -d $DB -c "truncate public.rate_limits" >/dev/null
seq 1 20 | xargs -P 20 -I{} $P -d $DB -At -c "set role anon; select set_config('request.jwt.claims','{\"role\":\"anon\"}',false); select set_config('request.headers','{\"x-forwarded-for\":\"10.1.1.{}\"}',false); select public.submit_tshirt_size('PSO','RACE01', (array['S','M','L','XL','XXL','XXXL'])[1 + ({} % 6)], '9999')->>'status';" 2>&1 | grep -vE '^$|^anon|\{' | sort | uniq -c > /tmp/furo_race.txt || true
ROWS=$($P -d $DB -At -c "select count(*) from tshirt_submissions t join employees e on e.id=t.employee_id where e.employee_code='RACE01'")
OKS=$(grep -cE ' ok$' /tmp/furo_race.txt || true)
cat /tmp/furo_race.txt
if [ "$ROWS" = "1" ] && grep -qE '^ +1 ok$' /tmp/furo_race.txt && grep -qE '^ +19 duplicate$' /tmp/furo_race.txt; then
  echo "PASS: 20 simultaneous submissions for one employee → exactly 1 saved, 19 duplicate"
else
  echo "FAIL: concurrency rows=$ROWS"; exit 1
fi
