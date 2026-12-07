import { DatabaseZap } from 'lucide-react';

export default function BackendNotice({ area = 'This feature' }) {
  return (
    <div data-testid="backend-not-connected" role="status" className="card border-sea/30 bg-sky/60 p-6 sm:p-8 text-center">
      <DatabaseZap className="mx-auto h-10 w-10 text-sea" aria-hidden="true" />
      <h2 className="mt-3 font-display text-xl font-semibold text-ink">Backend not yet connected</h2>
      <p className="mx-auto mt-2 max-w-md text-ink/75">
        {area} needs the campaign database, which has not been connected yet. Nothing can be saved until it is.
        Please check back soon.
      </p>
    </div>
  );
}
