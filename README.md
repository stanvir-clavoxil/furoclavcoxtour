# Furoclav Celebration 2026 — Campaign Portal

Live: **https://stanvir-clavoxil.github.io/furoclavcoxtour/** · Admin: `#/admin/login`

This is a mobile-first campaign site for the Furoclav field force (Cox's Bazar, 14–15 December 2026). It has:

1. **Profile Picture generator.** Builds a 1080 × 1080 PNG/JPG, with the photo placed behind the approved frame.
2. **Timeline Photo generator.** Offers the original frame size, a high-res 3000 × 1000 version, and a Facebook 1702 × 630 version.
3. **T-shirt size registration.** The employee taps their role (PSO / DSM / RH), enters their code (+ PIN), confirms their details, picks a size and confirms. One registration per employee is enforced in the database.
4. **Admin portal.** Includes:
   * dashboard and charts
   * Excel import with a preview
   * PIN generation
   * submissions with audited corrections
   * region, size and designation reports
   * a 7-sheet procurement Excel export
   * campaign settings and frame management
   * audit logs

Images are processed **only in the browser**; photos are never uploaded.

## Stack
* **Frontend:** React 18, Vite 6, Tailwind CSS v4 and HashRouter (works on GitHub Pages). Fonts are self-hosted Poppins/Inter; icons are Lucide.
* **Backend:** Supabase.
  * Postgres with Row Level Security.
  * `SECURITY DEFINER` RPCs for public lookup and submit, with rate limiting, bcrypt PINs and code lockout.
  * Supabase Auth for admins.
  * Storage for optional frame replacement.
  * 2 optional Edge Functions.
* **Excel:** ExcelJS.

## Quick start
```bash
npm ci
cp .env.example .env.local     # add Supabase URL + anon key (never the service-role key)
npm run dev
npm run build                  # → dist/
npm run check-assets           # validate the approved frames in public/assets/
```

## Project layout
```
src/                 React app (pages/, pages/admin/, components/, services/, utils/)
public/assets/       approved artwork goes here (see README inside)
public/templates/    blank employee-master Excel template
supabase/migrations/ schema, functions/RPCs, views + RLS, storage
supabase/functions/  registration (rate-limited proxy), admin-users (invite/roles)
supabase/tests/      SQL/RLS test suite for a local PostgreSQL
tests/               Playwright UI tests; tests/local-backend = full-stack local emulator
QA/TEST_REPORT.md    test results
DEPLOYMENT_GUIDE.md  step-by-step setup for non-technical users
```

## Tests
```bash
npx playwright install chromium
npx playwright test                    # UI suite: mobile 390×844, tablet, desktop
bash supabase/tests/run_local_tests.sh # SQL/RLS/concurrency (needs local PostgreSQL)
bash tests/local-backend/run-e2e.sh    # full stack: Postgres + PostgREST + Deno edge fn + browser
```
The test frames are synthetic. They are generated in `tests/fixtures/generated/` and are never shipped.

## Security
* Never commit `.env*`, employee spreadsheets or PIN files. `.gitignore` blocks `*.xlsx`/`*.csv`; the only exception is the blank template.
* The service-role key is used only inside Edge Functions as a Supabase secret. Deploys run `scripts/guard-bundle.mjs` to fail the build if one ever appears in `dist/`.
* Anonymous users cannot read any table. They can only call `lookup_employee`, `submit_tshirt_size`, `public_campaign_settings` and `track_event`.

## Deploy
The site is published from the `gh-pages` branch: run `bash scripts/deploy-gh-pages.sh`, setting the public `VITE_SUPABASE_*` env vars first.
`ci/github-pages-deploy.yml` is a ready-made GitHub Actions workflow; see `ci/README.md`.
