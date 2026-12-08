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
1. **Furoclav_Campaign_Master_Report_2026.xlsx** has every employee with size, photo status and raffle result, plus region and designation summaries.
2. **Furoclav_Tshirt_Size_2026.xlsx** is the procurement workbook (under **Excel Export**).
3. **Furoclav_Employee_Photo_Status_2026.xlsx** lists photo status and missing photos, with a region summary.
4. **Furoclav_Grand_Raffle_Results_2026.xlsx** has the winners, every draw attempt (with redraw reasons), the participants and the audit trail.

In every report, codes are stored as text, so leading zeros are kept.

## Dashboard
All figures are live database counts, with no sample data. It shows:
* registrations and sizes
* photos uploaded, missing and completion %, plus a photos-by-region chart
* raffle status, winners confirmed and gifts collected

## Raffle
See **RAFFLE_OPERATOR_GUIDE.md**.
