# Furoclav Celebration 2026 — Deployment Guide (step by step, no coding needed)

**Live website:** https://stanvir-clavoxil.github.io/furoclavcoxtour/
**Admin portal:** https://stanvir-clavoxil.github.io/furoclavcoxtour/#/admin/login

The website is already published. Two things are still needed before it is fully working:

* **A. The three approved artwork files** (profile frame, timeline frame, T-shirt design).
* **B. A free Supabase database.** It stores employees and T-shirt sizes. Until it is connected, the T-shirt page and admin portal show *"Backend not yet connected"*. Nothing fake is saved.

Parts 1–5 below are the only things **you** must do. When you finish Part 5, send me the two values it asks for and I will connect and redeploy the site.

> 🔒 **Golden rules**
> * Never send anyone, or paste anywhere, the **service_role** / **secret** key. Only the **URL** and the **anon / publishable** key are safe to share.
> * Never upload the employee Excel file to GitHub. Import it only through the admin portal.

---

## Part 1 — Create the Supabase account and project (about 5 minutes)

1. Open https://supabase.com and click **Start your project**.
2. Sign up with your work email (or "Continue with GitHub"). Confirm the email if asked.
3. Click **New project**.
4. Fill in:
   * **Name:** `furoclav-celebration-2026`
   * **Database password:** click **Generate a password**, then save it in a safe place (you will rarely need it).
   * **Region:** **Southeast Asia (Singapore)**, which is closest to Bangladesh.
   * **Plan:** Free is enough.
5. Click **Create new project** and wait 1–2 minutes until the dashboard appears.

## Part 2 — Create the database tables (copy & paste, about 5 minutes)

The project ZIP / GitHub repository has a folder called `supabase/migrations` with **4 files**. You will paste each one into Supabase **in this exact order**:

| # | File |
|---|------|
| 1 | `20261207000100_schema.sql` |
| 2 | `20261207000200_functions.sql` |
| 3 | `20261207000300_views_rls.sql` |
| 4 | `20261207000400_storage.sql` |

1. In Supabase, click **SQL Editor** in the left menu (the `>_` icon).
2. Click **+ New query**.
3. Open file **1** (on GitHub: open the file → click **Raw** → select all → copy). Paste it into the editor.
4. Click **Run** (or press Ctrl + Enter). You should see **"Success. No rows returned."**
5. Repeat steps 2–4 for files **2**, **3** and **4**, one at a time, in order.
6. Check the result: click **Table Editor** in the left menu. You should see tables such as `employees`, `tshirt_submissions`, `campaign_settings` and `audit_logs`.

   *If a run shows a red error,* do not continue. Copy the error text and send it to me.

## Part 3 — Secure the login settings (2 minutes)

1. Go to **Authentication → Sign In / Providers** (or **Providers**). Turn **OFF** "Allow new users to sign up". Admins are added only by you, so strangers can never create accounts.
2. Go to **Authentication → URL Configuration**:
   * **Site URL:** `https://stanvir-clavoxil.github.io/furoclavcoxtour/`
   * Under **Redirect URLs**, click **Add URL** and add `https://stanvir-clavoxil.github.io/furoclavcoxtour/**`
   * Click **Save**.

## Part 4 — Create your Super Admin login (3 minutes)

1. Go to **Authentication → Users → Add user → Create new user**.
2. Enter your email and a strong password (12+ characters). Tick **Auto Confirm User**. Click **Create user**.
3. Go back to **SQL Editor → + New query**, paste the text below, **change the email** to the one you just used, and click **Run**:

   ```sql
   insert into public.admin_profiles (user_id, email, full_name, role)
   select id, email, 'Super Admin', 'super_admin'
   from auth.users where email = 'YOUR-EMAIL@example.com';
   ```

   You should see **"Success. 1 rows affected"** (it may say "INSERT 0 1").

   To add more admins later, repeat steps 1–3 and use `'admin'` (can edit) or `'viewer'` (read-only) in place of `'super_admin'`.

## Part 5 — Send me the two public values

1. In Supabase, open **Project Settings (gear icon) → API** (newer screens: **Project Settings → API Keys** and **Data API**).
2. Copy:
   * **Project URL**, which looks like `https://abcdxyz.supabase.co`
   * **anon public** key (or **Publishable key**, starting with `sb_publishable_`)
3. Send me both values in chat. **Do not send** the `service_role` / `secret` key.

I will then:
* add them to the website build (they are public values),
* redeploy the website,
* test the admin login with you, and test the full registration flow.

---

## After the site is connected (what you do in the admin portal)

### 6. Upload the approved artwork
*Option A (recommended).* Send me the three approved `.webp` files: `profile-frame.webp`, `timeline-frame.webp` and `tshirt-design.webp`. I will place them in `public/assets/`, check that the frame windows are transparent, and redeploy.

*Option B.* Admin portal → **Frame Management** → **Replace**. The portal refuses any frame that has no transparent window. You can go back with **Restore approved default** at any time.

### 7. Import the employee master list
1. Admin portal → **Employee Master** → **Download template**.
2. Fill in the columns `DSM/PSO Code`, `Full Name`, `Designation` (PSO or DSM; the same code may exist once per designation) and `Region Name`. Leave `Size` empty.
   *Tip:* format the Code column as **Text** so leading zeros (e.g. `00123`) are kept.
3. Click **Upload Excel** and choose the file. A preview shows new, updated and invalid rows. Nothing is saved yet.
4. Fix any listed errors in Excel and upload again. When the preview is clean, click **Confirm import**.

### 8. Generate verification PINs
> **Role-scoped codes.** An employee is identified by *designation + code* (for example PSO 19 and DSM 19 are two different people). On the public form people tap PSO or DSM first, then type their code.
> **Optional easy PIN.** In the PIN window you can tick *Use each person’s own code as their PIN*. That is convenient but weak: anyone who knows a colleague’s code (and role) can open that colleague’s record. The attempt limit (5 wrong PINs = 15-minute lock) still applies.
1. **Employee Master → Generate PINs → Generate & download**.
2. The PIN file downloads **only once**. The database keeps only an unreadable (hashed) copy. Send each employee their own PIN privately, for example through the regional manager.
3. Store the PIN file safely and delete it when the campaign ends.

   If you prefer employees to enter **only their code**, choose **Campaign Settings → Verification → Code only**. This is less secure: anyone who knows a code could register for that person.

### 9. Open registration and share the links
* **Campaign Settings:** check the event dates, registration open/close times and the "registration enabled" switch, then click **Save**.
* Share the links:
  * Home: `https://stanvir-clavoxil.github.io/furoclavcoxtour/`
  * T-shirt: `https://stanvir-clavoxil.github.io/furoclavcoxtour/#/tshirt-registration`
  * Profile picture: `.../#/profile-picture`
  * Timeline photo: `.../#/timeline-photo`

### 10. Follow progress
* **Dashboard** shows totals, the size distribution and region progress.
* **Pending Submissions** lists who has not registered yet.
* **T-shirt Submissions** lets you correct a size. A reason is required, and every change appears in **Audit Logs**.

### 11. Download the procurement Excel
**Excel Export → Download Furoclav_Tshirt_Size_2026.xlsx.** The file `Furoclav_Tshirt_Size_2026.xlsx` has 7 sheets:
* Complete Master
* Submitted
* Pending
* Size Summary
* Region-wise
* Designation-wise
* Submission Log

### 12. Close registration
**Campaign Settings →** turn off "Registration enabled" (or set a closing date) **→ Save**. Employees then see "Registration closed".

### 13. Backups
Free Supabase projects have no automatic backups you can download. Once a week, and before closing, download the Excel export (step 11) and keep it on a secure company drive.

### 14. Privacy
* Photos used in the profile and timeline generators **never leave the employee's phone**. They are processed in the browser and are never uploaded.
* Only admins can see employee data. The public pages can check only the one code (and PIN) that is typed in.
* Free Supabase projects pause after 7 days without activity. If the site says "Backend not yet connected" after a quiet week, open the Supabase dashboard and click **Restore project**.

### 15. Troubleshooting
| Problem | Fix |
|---|---|
| "Backend not yet connected" | Part 5 is not done yet, or the project is paused (see 14). |
| Admin login says "Unauthorized admin access" | The Part 4 step 3 SQL was not run for that email. |
| "Incorrect email or password" | Supabase → Authentication → Users → … → **Send password recovery**, or use **Forgot password** on the login page. |
| Employee says "Employee not found" | Check the exact code in Employee Master. Codes are case-sensitive and leading zeros matter. |
| Too many attempts | The code locks for 15 minutes after 5 wrong PINs. The lock clears on its own. |
| Frame shows "Missing frame" | The artwork has not been uploaded yet (step 6). |

---

### Optional (technical): Edge Functions
The site works without them. Two Edge Functions are included:
* `supabase/functions/registration` adds per-device rate limiting.
* `supabase/functions/admin-users` lets a super admin invite admins from the portal.

To deploy them with the Supabase CLI:

```bash
npx supabase login
npx supabase link --project-ref YOUR-PROJECT-REF
npx supabase functions deploy registration --no-verify-jwt
npx supabase functions deploy admin-users
npx supabase secrets set ALLOWED_ORIGINS=https://stanvir-clavoxil.github.io
```

Then tell me, and I will rebuild the site with `VITE_REGISTRATION_VIA=edge`.

---

## Upgrade December 2026 — photos, roles and the Grand Raffle Draw

These steps are already done on the live project; they are listed here so the setup can be repeated.

1. **Database.** Apply `supabase/migrations/20261208000800_roles_photos_raffle.sql`. It is additive and does not touch employee rows. It:
   * adds the 5 admin roles and turns the old `admin` role into `campaign_admin`
   * adds the private `employee-photos` and public `raffle-gifts` buckets
   * adds the raffle tables and RPCs, and the Realtime publication for `raffle_live_state` and `raffle_winners`
2. **Edge Functions.** Deploy `employee-photo` (JWT verification **off**; it re-checks the code + PIN itself) and redeploy `admin-users`.
3. **Website.** Run `bash scripts/deploy-gh-pages.sh` with `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` set.
4. **Automatic deploys (optional).** The workflow file is in `ci/github-pages-deploy.yml`, not `.github/workflows/`: the token used to push this repo has no `workflow` scope. Copy the file there from the GitHub web UI if you want deploys on every push.
5. **After deploy.** Open **Admin → Users & Roles** and invite the raffle operator / gift coordinator accounts (see `ADMIN_MANUAL.md`).
