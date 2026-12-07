#!/usr/bin/env bash
# Full-stack browser test: real PostgreSQL + PostgREST + Deno edge function + production build.
set -euo pipefail
cd "$(dirname "$0")/../.."
bash tests/local-backend/setup-db.sh
ANON=$(node -e "import('./tests/local-backend/jwt.mjs').then(m=>console.log(m.ANON_KEY))")
VITE_SUPABASE_URL=http://localhost:54321 VITE_SUPABASE_ANON_KEY=$ANON npx vite build --outDir dist-e2e >/dev/null
BACKEND=local PW_PORT=4174 npx playwright test "$@"
