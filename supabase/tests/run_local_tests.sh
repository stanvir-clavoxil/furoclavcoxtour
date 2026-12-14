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

# ---- roles, photos, raffle engine ----
$P -d $DB -f tests/20_raffle_photo_tests.sql 2>&1 | grep -E "PASS|ERROR|FAIL|assert" | sed 's/^psql:[^ ]* //'
SID=$($P -d $DB -At -c "select id from public.raffle_sessions where session_name='Race'")
AS_OP="set role authenticated; select set_config('request.jwt.claims','{\"role\":\"authenticated\",\"sub\":\"55555555-5555-5555-5555-555555555555\"}',false);"
# 12 operators press Draw at the same moment with DIFFERENT keys → exactly one winner
seq 1 12 | xargs -P 12 -I{} $P -d $DB -At -c "$AS_OP select public.raffle_draw('$SID', 3, 'race-key-{}')->>'status';" 2>&1 | grep -E '^[a-z_]+$' | sort | uniq -c > /tmp/furo_draw_race.txt || true
W=$($P -d $DB -At -c "select count(*) from public.raffle_winners where session_id='$SID' and gift_number=3 and winner_status <> 'voided'")
cat /tmp/furo_draw_race.txt
if [ "$W" = "1" ] && grep -qE '^ +1 ok$' /tmp/furo_draw_race.txt && grep -qE '^ +11 already_drawn$' /tmp/furo_draw_race.txt; then
  echo "PASS: 12 simultaneous draws (different keys) → exactly 1 winner, 11 already_drawn"
else echo "FAIL: draw race winners=$W"; exit 1; fi
WID=$($P -d $DB -At -c "select id from public.raffle_winners where session_id='$SID' and gift_number=3")
$P -d $DB -At -c "$AS_OP select public.raffle_confirm_winner('$WID');" >/dev/null
# 12 retries of the SAME request (network retry) → one winner, 11 replays
seq 1 12 | xargs -P 12 -I{} $P -d $DB -At -c "$AS_OP select coalesce(r->>'replayed', r->>'status') from (select public.raffle_draw('$SID', 2, 'same-key-retry') r) z;" 2>&1 | grep -E '^[a-z_]+$' | sort | uniq -c > /tmp/furo_draw_idem.txt || true
W=$($P -d $DB -At -c "select count(*) from public.raffle_winners where session_id='$SID' and gift_number=2")
cat /tmp/furo_draw_idem.txt
if [ "$W" = "1" ] && grep -qE '^ +1 ok$' /tmp/furo_draw_idem.txt && grep -qE '^ +11 true$' /tmp/furo_draw_idem.txt; then
  echo "PASS: 12 simultaneous retries with the same idempotency key → 1 winner, 11 replays"
else echo "FAIL: idempotency race winners=$W"; exit 1; fi

# ---- hotel room booking – NID module ----
$P -d $DB -c "truncate public.rate_limits" >/dev/null
$P -d $DB -f tests/30_hotel_nid_tests.sql 2>&1 | grep -E "PASS|ERROR|FAIL|assert" | sed 's/^psql:[^ ]* //'

# ---- default gifts with images/details ----
$P -d $DB -f tests/40_default_gifts_details_tests.sql 2>&1 | grep -E "PASS|ERROR|FAIL|assert" | sed 's/^psql:[^ ]* //'
