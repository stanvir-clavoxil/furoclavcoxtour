# Test Report — Hotel Room Booking NID module, 9 December 2026

All times are BST (UTC+6).

## Local (synthetic data and clearly fake NID images only)
| Suite | Result |
|---|---|
| SQL / RLS (`supabase/tests/run_local_tests.sh`) | **62 PASS**, including 9 new NID tests: access matrix, deny-by-default for non-super roles, employee flow, combined PDF, verification and permissions, replacement lock, deadline, admin replace, export jobs, and purge touching NID tables only |
| Full-stack e2e (`tests/local-backend/run-e2e.sh`) | **30/30 passed**, including 9 new `hotel-nid.backend.spec.js` tests (below) |
| UI suite (`npx playwright test`; mobile, tablet, desktop) | **110/110 passed** (home now has 5 cards; new hotel card test) |

New e2e tests:
1. Employee: front JPG + back PNG; invalid files rejected (tiny, corrupted, fake PDF, PDF with JavaScript); Submit disabled until both sides are saved; exact success text.
2. One combined PDF (both sides on one page) and a front-only draft.
3. Mobile layout: no horizontal scroll.
4. Security: other roles and anonymous users cannot sign NID files or call admin RPCs.
5. Super admin: KPIs, table, viewer, generated PDF preview, individual PDF/JPG (1 page A4 landscape; 3508×2480), verify, resubmission, upload on behalf, replace.
6. Bulk downloads: all 4 formats with the exact file names and folder structure, index page, sort order, the Excel report and the pending list.
7. Cancel and error report: missing documents are listed.
8. Settings: verification ON → Under Review, verified-only default, a view-only grant to a viewer.
9. Retention: deletes one employee's NID data only. In tests 8 and 9 the checksum of all non-NID tables is unchanged.

Bugs fixed during testing:
- pdf.js v6 has no `PDFDocumentProxy.destroy` (the combined-PDF save failed).
- The viewer crashed while closing.
- The replace dialog's status did not update after saving.
- Permission checkboxes now update immediately.

## Production
- Migration `hotel_nid` (additive) was applied, and Edge Function `hotel-nid` was deployed (verify_jwt false; it does its own token/JWT checks).
- Buckets `hotel-nid-documents` and `hotel-nid-exports` are private. anon and authenticated have no table privileges on NID tables. A rolled-back probe as the super admin returned 170 rows with full access.
- No production NID submissions were created.
- Preservation: compared with the backup taken at 12:17 BST, these are byte-identical: employees (170), tshirt_submissions (164), employee_photos (178), employee-photos storage objects (158), employee_verification (170), audit_logs (624), admin_profiles, campaign_settings, and the 3 original buckets. campaign_analytics counters and rate_limits (+3 rows from live employee activity) changed as normal traffic.
- Raffle tables (rehearsal-only data at the time of the backup) were found empty at 12:53 BST. That is before the migration ran (13:00 BST), and matches the admin "Reset rehearsal" action. The rows are in the private backup if needed.
- Live site checked at 1440 px and 390 px: 5 cards, "05 Hotel Room Booking", and Upload My NID opens the verification page with no page errors.

---

# Test Report — follow-up fixes, 8 December 2026 (nav labels, Section 33 reports, default gift names)

## Local (synthetic data only)
| Suite | Result |
|---|---|
| SQL / RLS / concurrency | **54 PASS** (includes a new default-gifts test: the stored list prefills new production and rehearsal sessions and can be edited) |
| Full-stack e2e | **21/21 passed** (includes "Section 33 reports: exact filenames, sheet lists and primary columns" and "Default gift names: new session is prefilled") |
| UI suite | **104/104 passed** |

The four reports were downloaded from the local stack (Admin → Reports (Excel)) after a 3-gift production-type session was run on the local test database. They were then opened with openpyxl. All filenames, sheet lists and primary headers match Section 33. Every sheet has a sea-blue #007EA7 bold header, a frozen header row and auto-filters (the T-shirt report's Size Summary had its filter switched off; fixed). Codes are text, and timestamps are BST.

Top menu: screenshots at 1024, 1280 and 1440 px (live-check/nav-local2-*.png). At 1280 and 1440 the labels are single-line; at 1024 the menu collapses to the mobile menu.

## Production
Migration `default_gifts` was applied and checked read-only. The 15 default gift names are stored exactly as given, and there are 0 raffle sessions. The employee checksum is unchanged (168 employees), and there are 0 submissions, 0 photos and no settings audit entry from the migration.

---

# Test Report — Upgrade of 8 December 2026 (photos, roles, Grand Raffle Draw)

All times are BST (UTC+6).

## Local (synthetic data only)
| Suite | Result |
|---|---|
| SQL / RLS (`supabase/tests/run_local_tests.sh`) | **53 PASS**: 35 existing + 15 raffle/photo + 3 concurrency |
| Full-stack e2e (`tests/local-backend/run-e2e.sh`: Postgres + PostgREST + Deno edge functions + storage emulator + browser) | **19/19 passed** |
| UI suite (`npx playwright test`; mobile, tablet, desktop) | **104/104 passed**. One export test timed out once under load (the known font-wait flake) and passed on rerun |

**SQL tests:**
* raffle CSPRNG uniformity: chi-square over 70,000 samples, plus a 500-draw end-to-end fairness check
* unique winners and draw order, idempotent retries, redraw (the voided person is excluded), pause/resume, complete, gift collection
* protection of completed production sessions, anon denial, and role checks for all 5 roles
* photo RPCs and path rules
* concurrency: 12 parallel draws with different keys give exactly 1 winner; 12 parallel retries with the same key give 1 draw and 11 replays

**E2E tests:**
* PIN step (find → verify → details); optional photo during registration; private storage (no public read); replaced photo objects deleted; photo-only update
* admin single upload and bulk ZIP, with ambiguous, unmatched and invalid files
* a full rehearsal with 3 gifts: presentation sync (announce → draw → rolling → reveal), redraw with reason, confirm, top-3 and grand reveals, final screen "3 GIFTS. 3 LUCKY STARS."
* a 1920×1080 PNG winner card, the 4-sheet raffle Excel, gift coordinator collection, operator Reset Rehearsal
* viewer is read-only; anon gets status only
* the existing registration, Excel and settings tests

## Production (live, read-only; no submissions, photos or production sessions created)
* **Database.** Migration `roles_photos_raffle` and `raffle_fk_indexes` applied. The employee table checksum is identical before and after, with 168 employees (126 PSO / 42 DSM); submissions are 0. Sharif remains `super_admin`; there was no `admin` row to convert.
  * Buckets: `employee-photos` is private, `raffle-gifts` is public.
  * Realtime publication: `raffle_live_state`, `raffle_winners`.
* **Edge functions.** `employee-photo` v1 is deployed and answers a wrong code with a generic `verification_failed`. `admin-users` v2 is deployed.
* **Site** (https://stanvir-clavoxil.github.io/furoclavcoxtour/), checked on mobile 390×844 and desktop:
  * the logo loads in the header and hero, there are 4 home cards, and the raffle badge says "Coming Soon"
  * `#/raffle` shows "Coming Soon"
  * a PSO lookup with code + PIN reached the details, photo and size steps and stopped **before submit**
  * the admin login renders; the presentation route refuses a signed-in-less visitor
  * no JavaScript errors
* **Anon API.** Raffle tables are refused (401). A public URL for the private photo bucket is not served.
* **Rehearsal.** A full rehearsal was run against the production RPCs as the super admin inside a transaction that was rolled back:
  * 5 gifts, one idempotent replay, one redraw (absent), 5 confirmed, 6 distinct selections, final, complete, gift collected
  * 0 real employees in the rehearsal; Reset Rehearsal removed it
  * nothing persisted
  * The presentation UI on the live site was **not** driven, because no admin password is available to the bot. It is covered by the local e2e.
* **Cleanup.** Rate-limit rows created by these checks were deleted.
* **Advisors.** Security shows only the intended `SECURITY DEFINER` RPC warnings (public lookup/submit/status; admin RPCs that check roles inside) and "leaked password protection" (a dashboard setting). Performance: the 2 unindexed FKs were fixed; only unused-index INFO notes remain.

---

# QA / Test Report — Furoclav Celebration 2026 portal

Date: 7 December 2026 (BST, UTC+6). Every test was run on the build box. All test data is synthetic: test employees are named "Test Employee …", and the test frames are generated in `tests/fixtures/generated/`, which is never shipped.

| Suite | Command | Result |
|---|---|---|
| Install + production build | `npm ci && npm run build` | ✅ success; bundle guard: no service-role key in `dist/` |
| Database / RLS / RPC (local PostgreSQL 17 with Supabase role shim) | `bash supabase/tests/run_local_tests.sh` | ✅ **29 / 29 PASS** |
| UI (backend not configured, assets not yet supplied) at mobile 390×844, tablet 820×1180 and desktop 1440×900 | `npx playwright test` | ✅ **96 passed**, 3 skipped by design (desktop-only/touch-only variants) |
| Full stack: real migrations on Postgres, PostgREST (the Supabase REST layer), the real `registration` Edge Function under Deno, and an emulated Auth/Storage | `bash tests/local-backend/run-e2e.sh` | ✅ **14 / 14 passed** |
| Approved assets | `npm run check-assets` | ⛔ 3 files MISSING. The approved webp files have not been supplied yet. |

## Database tests (29)
- anon cannot SELECT any table or view (13 objects)
- anon cannot INSERT/UPDATE/DELETE
- anon cannot call admin or internal functions (8)
- anon reads safe public settings; default verification_mode = pin
- signed-in non-admin sees nothing, cannot import, cannot self-promote
- import validation: duplicates, missing name, invalid size, invalid PIN, invalid code — nothing saved
- import dry-run previews 12 new employees and writes nothing
- import applied: codes kept as text with leading zeros, spaces removed, size from file saved, audit written, no PIN hashes in audit
- PIN mode lookup: pin_required; same generic failure for wrong PIN / unknown code / no PIN (no enumeration); leading zeros; exact case; alphanumeric; own size only after PIN; invalid code rejected; no internal ids leaked
- 5 wrong PINs lock that code for 15 minutes (even the correct PIN is refused while locked)
- submission: size required, invalid size rejected, wrong PIN rejected, all six sizes S..XXXL saved
- duplicate submission refused (allow_size_update = false); previous size shown only after PIN
- DB constraints: unique employee_id on submissions, size CHECK, designation CHECK (PSO/DSM), unique (designation, employee_code)
- role-scoped codes: PSO 47 vs DSM 47 resolve to different people; RH designation/role rejected, wrong role fails generically, independent submissions, import role+code duplicates, PIN = own code (admin_set_pins_to_code), PIN not in audit logs
- admin correction saved with reason; audit shows public submission (actor null) and admin correction old→new
- admin reset submission + audit
- admin edits employee info and deactivates employee (audited)
- views: size summary, pending list, region completion %, designation totals are correct (inactive excluded)
- re-import: blank Size never clears a saved size; conflicting size kept unless overwrite chosen; new employee added; deactivate-missing previewed
- generate PINs only for active employees without one; stats correct
- viewer role: read-only (cannot edit employees, sizes or settings)
- registration closed blocks lookup + submission
- deadline passed blocks submission
- registration not yet open blocks submission
- allow_size_update = true: verified employee can change size (status updated, audited)
- audit has employee self-update and settings changes
- no-PIN mode: not_found, inactive, duplicate (size hidden because unverified)
- rate limit: 40 lookups / 10 min per IP; anon cannot spoof p_client_ip
- anonymous analytics counters (unknown event types ignored)
- 20 simultaneous submissions for one employee → exactly 1 saved, 19 duplicate

## UI tests: each runs on mobile, tablet and desktop
- countdown.spec.js › after the event shows the thank-you message
- countdown.spec.js › counts down to 14 Dec 2026 00:00 BST
- countdown.spec.js › during the event shows "The Celebration Has Begun!"
- countdown.spec.js › last seconds tick correctly in BST
- generators.spec.js › frame without real alpha is rejected (black is not treated as transparent)
- generators.spec.js › missing frame: clear message, upload disabled (real assets not yet supplied)
- generators.spec.js › profile picture generator › drag repositions the photo but stays clamped (no empty space)
- generators.spec.js › profile picture generator › exports PNG 1080×1080, JPG, and original resolution; artwork preserved on top
- generators.spec.js › profile picture generator › flip, rotate, fit, fill, reset, zoom
- generators.spec.js › profile picture generator › layering: background → photo → locked frame; fill covers the window
- generators.spec.js › profile picture generator › rejects invalid format and oversized images
- generators.spec.js › profile picture generator › remove and replace photo
- generators.spec.js › profile picture generator › touch: one-finger drag and two-finger pinch zoom
- generators.spec.js › timeline photo generator › photo only appears in the transparent right-side window; aspect preserved; all exports
- generators.spec.js › timeline photo generator › warns that Facebook mobile crop hides part of the cover
- registration.spec.js › T-shirt page without backend shows "Backend not yet connected" — never a fake success
- registration.spec.js › admin login without backend shows the notice
- registration.spec.js › built bundle contains no service-role key or secrets
- routes.spec.js › approved frames shown on homepage cards when present (synthetic test frames)
- routes.spec.js › cards are horizontal on desktop and stacked on mobile
- routes.spec.js › every route renders (backend not configured, approved assets not yet supplied) › route admin
- routes.spec.js › every route renders (backend not configured, approved assets not yet supplied) › route admin-login
- routes.spec.js › every route renders (backend not configured, approved assets not yet supplied) › route admin-submissions
- routes.spec.js › every route renders (backend not configured, approved assets not yet supplied) › route home
- routes.spec.js › every route renders (backend not configured, approved assets not yet supplied) › route not-found
- routes.spec.js › every route renders (backend not configured, approved assets not yet supplied) › route privacy
- routes.spec.js › every route renders (backend not configured, approved assets not yet supplied) › route profile
- routes.spec.js › every route renders (backend not configured, approved assets not yet supplied) › route reset-password
- routes.spec.js › every route renders (backend not configured, approved assets not yet supplied) › route timeline
- routes.spec.js › every route renders (backend not configured, approved assets not yet supplied) › route tshirt
- routes.spec.js › homepage: hero text, three module cards, footer, missing-asset placeholders
- routes.spec.js › keyboard: skip link and focusable controls
- routes.spec.js › navigation works (collapsible menu on mobile)

## Full-stack end-to-end tests (14)
- unauthorized: wrong password and non-admin account are refused
- admin login, empty dashboard, template download
- Excel import: validation errors block import; valid file previews then saves
- generate verification PINs (downloaded once, stored hashed)
- employee registration (PIN mode): lookup, confirm, size, review, save, duplicate
- mobile (390×844) registration flow
- simultaneous submissions through the public API save exactly one row
- anonymous API cannot read or modify tables directly
- Edge Function `registration`: lookup/submit with real client IP rate limiting
- dashboard, reports and submissions reflect the database; admin correction is audited
- Excel export: 7 formatted sheets from live data
- settings: registration closed / code-only mode / size chart message
- frame management: rejects a frame without transparency, accepts a real one, restore default
- viewer is read-only; logout ends the session

## Limits of what was tested
- Supabase **Auth and Storage were emulated** in `tests/local-backend/server.mjs`. Database, RLS, RPCs and the Edge Function code are the real ones. The real Supabase login (email/password, reset link) has to be re-checked once the project exists; see DEPLOYMENT_GUIDE Part 5.
- The `admin-users` Edge Function passes type-checking (`deno check`) but was not run end-to-end, because it needs Supabase Auth admin APIs.
- Layering, export sizes and touch gestures were checked with **synthetic** frames. When the approved files arrive, run `npm run check-assets` and do a visual check.

## Screenshots
Saved in `qa-shots/`. Images are git-ignored; they are included in the source ZIP.

## Live site verification (GitHub Pages, gh-pages branch)
Checked on 7 Dec 2026 with `node scripts/live-check.mjs` (Chromium at mobile 390×844 and desktop 1440×900) against https://stanvir-clavoxil.github.io/furoclavcoxtour/:

| Route | HTTP | Renders |
|---|---|---|
| `/` (home) | 200 | ✅ hero, BST countdown, 3 module cards |
| `#/profile-picture` | 200 | ✅ "Missing frame" (approved file not yet supplied) |
| `#/timeline-photo` | 200 | ✅ "Missing frame" |
| `#/tshirt-registration` | 200 | ✅ "Backend not yet connected" |
| `#/privacy` | 200 | ✅ |
| `#/admin/login` | 200 | ✅ "Backend not yet connected" notice |
| `#/admin/reset-password`, `#/admin` | 200 | ✅ "Backend not yet connected" |
| unknown route | 200 | ✅ "Page not found" |

- No horizontal overflow and no JavaScript errors.
- The only 404s are the 3 approved asset files, which have not been supplied yet.
- `templates/Furoclav_Employee_Master_Template.xlsx` returns 200.

## Update — 7 December 2026, ~15:30 BST (UTC+6)

Approved artwork is now shipped (PNG for the two frames, because a lossless WebP decode was not pixel-identical to the originals; T-shirt mockup as original PNG plus a q92 WebP preview).

| Suite | Result |
|---|---|
| `npm run check-assets` | ✅ all 3 OK (profile 1254×1254, window x=169 y=208 w=877 h=725; timeline 2172×724, window x=1403 y=2 w=766 h=690, on the right; t-shirt 1536×1024, no alpha required) |
| UI Playwright (unconfigured backend build) | ✅ **104 passed**, 7 skipped by design (touch/mouse/desktop-only variants) |
| Sample exports (synthetic gradient + sun/wave, real editor export path) | `qa-shots/sample-profile.png` (1254×1254), `qa-shots/sample-timeline.png` (2172×724) |

