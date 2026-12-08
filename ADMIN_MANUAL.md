# Furoclav Celebration 2026 — Admin Manual

Admin portal: **https://stanvir-clavoxil.github.io/furoclavcoxtour/#/admin/login**. Every time shown in the portal and in the Excel files is Bangladesh time (BST, UTC+6).

## Roles
| Role | What it can do |
|---|---|
| **Super Admin** | Everything, including **Users & Roles**. |
| **Campaign Admin** | Employees, sizes, PINs, photos, settings, campaign assets (logo/frames/T-shirt), reports. Cannot run the raffle draw. |
| **Raffle Operator** | Creates and runs raffle sessions (draw / confirm / redraw / pause / complete), rehearsals and the gift-collection list. |
| **Gift Coordinator** | Marks gifts as collected. Everything else is read-only. |
| **Viewer** | Read-only dashboards and reports, and can open the presentation screen. |

The database enforces these rules (Row Level Security and role checks inside every function), so hiding a menu item is not the only protection.

**Adding someone:** Admin → **Users & Roles** → enter their email, name and role → **Invite**. They receive an email to set a password. You can change a role or deactivate an account in the same table.

## Employees, sizes and PINs
These work as before: **Employee Master** (Excel import with preview), **T-shirt Submissions**, **Pending Submissions** and **Campaign Settings** (open/close registration, PIN mode, size updates). Each employee's PIN is their own DSM/PSO code unless you generate random PINs.

## Employee photos (optional)
* **What employees see:** after **Yes, this is me**, they can add a photo or skip it. Photos are cropped to a square and shrunk to 800 × 800 in their browser before upload. Employees who registered earlier can come back and use **Add / Update my photo**.
* **Admin → Employee Photos:**
  * **Find people.** Search and filter by *Missing photo*.
  * **One person.** Use **Upload / Replace / Remove** on their card.
  * **Bulk upload.** Choose a **ZIP** file or several images. Each file is matched to an employee by its file name:
    * `PSO_47.jpg` or `DSM-13.png` gives the role and the code.
    * `47.jpg` works only if just one person has code 47.
    * If both a PSO and a DSM have the code, the file is flagged **ambiguous** and skipped; rename it with the `PSO_` or `DSM_` prefix.
    * The preview lists matched, ambiguous, unmatched, duplicate and invalid files. Nothing is uploaded until you confirm.
  * **Photo status report.** Downloads the photo status as Excel.
* **Settings:** **Campaign Settings** has two switches: *photo upload enabled* and *allow employees to replace their photo*.
* **Privacy:** photos are private and are shown through links that expire after a few minutes. Reports never contain photo links.

## Campaign assets
**Campaign Assets** (previously Frame Management) lets you replace the logo, the frames and the T-shirt image, or restore the approved defaults. The official Furoclav logo is the default; use it unaltered.

## Reports (Admin → Reports)
Every report is built live from the latest database data. Codes are stored as text (leading zeros kept) and times are Bangladesh Standard Time (BST). Reports never contain photo links, URLs or credentials. Headers are sea blue (#007EA7) with white bold text, the header row is frozen, and filters are on.

| # | Report | File | Worksheets |
|---|---|---|---|
| 01 | T-shirt registration report | **Furoclav_Tshirt_Size_2026.xlsx** | **T-shirt Registration** (DSM/PSO Code, Full Name, Designation, Region Name, Size; every employee, size blank when pending), Submitted Employees, Pending Employees, Size Summary, Region-wise Summary, Designation-wise Summary, Submission Log |
| 02 | Employee photograph status | **Furoclav_Employee_Photo_Status_2026.xlsx** | Photo Status (DSM/PSO Code, Full Name, Designation, Region Name, Photo Status, Upload Date) |
| 03 | Raffle winner report | **Furoclav_Raffle_Draw_Winners_2026.xlsx** | **Winners** (Gift No., Gift Name, DSM/PSO Code, Full Name, Designation, Region Name, Photo Status, Draw Time, Winner Status, Collection Status), Eligible Participants, Gift Summary, Region-wise Winners, Designation-wise Winners, Gift Collection, Draw Audit Log |
| 04 | Combined campaign report | **Furoclav_Celebration_2026_Master_Report.xlsx** | Employee Master, T-shirt Submissions, Pending T-shirt Submissions, T-shirt Size Summary, Region-wise T-shirt Summary, Employee Photo Status, Raffle Participants, Raffle Winners, Gift Collection, Campaign Summary, Audit Logs |

For reports 03 and 04, choose the raffle session at the top of the Reports page. By default they use the current or latest production session. A rehearsal export adds `_REHEARSAL` to the file name.

Other downloads: winner cards are **Furoclav_Lucky_Winner_Gift_<gift no.>.png** (square; `_portrait` / `_landscape` for the other sizes, `.jpg` for JPG). The profile picture is **Furoclav_Profile_Picture_2026.png** and the timeline photo is **Furoclav_Timeline_Photo_2026.png**.

## Dashboard
All figures are live database counts, with no sample data. It shows:
* registrations and sizes
* photos uploaded, missing and completion %, plus a photos-by-region chart
* raffle status, winners confirmed and gifts collected

## Raffle
See **RAFFLE_OPERATOR_GUIDE.md**.
