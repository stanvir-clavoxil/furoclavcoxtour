#!/usr/bin/env bash
# Creates a fresh local database for the browser E2E run (synthetic data only).
set -euo pipefail
cd "$(dirname "$0")/../../supabase"
export PGHOST=${PGHOST:-/tmp} PGPORT=${PGPORT:-54329} PGUSER=${PGUSER:-postgres}
DB=${E2E_DB:-furo_e2e}
P="psql -v ON_ERROR_STOP=1 -q -X"
$P -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB" >/dev/null
$P -d $DB -f tests/00_local_supabase_shim.sql >/dev/null 2>&1
for f in migrations/*.sql seed.sql; do $P -d $DB -f "$f" >/dev/null 2>&1; done
$P -d $DB >/dev/null <<'SQL'
insert into auth.users (id, email) values
 ('11111111-1111-1111-1111-111111111111','super@test.invalid'),
 ('33333333-3333-3333-3333-333333333333','viewer@test.invalid'),
 ('44444444-4444-4444-4444-444444444444','random@test.invalid'),
 ('55555555-5555-5555-5555-555555555555','operator@test.invalid'),
 ('66666666-6666-6666-6666-666666666666','gifts@test.invalid');
insert into public.admin_profiles (user_id, email, full_name, role) values
 ('11111111-1111-1111-1111-111111111111','super@test.invalid','Test Super Admin','super_admin'),
 ('33333333-3333-3333-3333-333333333333','viewer@test.invalid','Test Viewer','viewer'),
 ('55555555-5555-5555-5555-555555555555','operator@test.invalid','Test Raffle Operator','raffle_operator'),
 ('66666666-6666-6666-6666-666666666666','gifts@test.invalid','Test Gift Coordinator','gift_coordinator');
SQL
echo "E2E database $DB ready"
