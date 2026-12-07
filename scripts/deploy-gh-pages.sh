#!/usr/bin/env bash
# Build and publish dist/ to the gh-pages branch (used when Actions workflows can't be pushed).
# Public values only: VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY may be set in the environment.
set -euo pipefail
cd "$(dirname "$0")/.."
npm run build
node scripts/guard-bundle.mjs
touch dist/.nojekyll
REMOTE=$(git remote get-url origin)
TMP=$(mktemp -d)
cp -r dist/. "$TMP"/
cd "$TMP"
git init -q -b gh-pages
git add -A
git -c user.name="$(git -C "$OLDPWD" config user.name)" -c user.email="$(git -C "$OLDPWD" config user.email)" commit -q -m "Deploy $(date '+%Y-%m-%d %H:%M %Z')"
git push -q -f "$REMOTE" gh-pages
echo "pushed gh-pages"
