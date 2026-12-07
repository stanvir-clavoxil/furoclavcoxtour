import { PageHeader } from '../components/Ui';

export default function PrivacyPolicy() {
  return (
    <>
      <PageHeader eyebrow="Privacy" title="Privacy Policy">Furoclav Celebration 2026 campaign portal</PageHeader>
      <article className="mx-auto max-w-3xl px-4 sm:px-6 py-10 space-y-6 leading-relaxed text-ink/85">
        <section>
          <h2 className="font-display text-xl font-semibold text-ink">Your photographs</h2>
          <p className="mt-2">Profile pictures and timeline photos are created entirely inside your own browser. Your photograph is never uploaded, stored or shared by this website — not on our database, not on GitHub, and not on any other server. When you close the page, the photo is gone. We never apply face filters, beautification or any other change to your face.</p>
        </section>
        <section>
          <h2 className="font-display text-xl font-semibold text-ink">T-shirt registration</h2>
          <p className="mt-2">To register a T-shirt size we use the employee information provided by the campaign administrators (DSM/PSO code, full name, designation and region) and store only the size you choose, the time you submitted it, and a history of any corrections. Your information is shown to you only after you enter your code (and verification PIN, when enabled). Other employees cannot see it.</p>
        </section>
        <section>
          <h2 className="font-display text-xl font-semibold text-ink">Who can see the data</h2>
          <p className="mt-2">Only authorised campaign administrators can view the registration list and download reports, for the purpose of ordering T-shirts and organising the celebration. Every administrative change is recorded in an audit log.</p>
        </section>
        <section>
          <h2 className="font-display text-xl font-semibold text-ink">Anonymous statistics</h2>
          <p className="mt-2">If enabled by the administrators, the site counts how many profile pictures and timeline photos are generated per day. These are anonymous totals only — no photo, name or device information is stored.</p>
        </section>
        <section>
          <h2 className="font-display text-xl font-semibold text-ink">Cookies and storage</h2>
          <p className="mt-2">Public pages do not use tracking cookies. Administrators’ sign-in sessions are kept in the browser’s local storage until they log out.</p>
        </section>
        <section>
          <h2 className="font-display text-xl font-semibold text-ink">Questions</h2>
          <p className="mt-2">Please contact your regional campaign administrator for corrections or questions about your information.</p>
        </section>
      </article>
    </>
  );
}
