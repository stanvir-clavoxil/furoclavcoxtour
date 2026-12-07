import { Check } from 'lucide-react';
import { SIZES } from '../config';

// Six large size buttons. Nothing is pre-selected.
export default function SizeSelector({ value, onChange, disabled = false }) {
  return (
    <div role="radiogroup" aria-label="T-shirt size" className="grid grid-cols-3 sm:grid-cols-6 gap-3">
      {SIZES.map((s) => {
        const active = value === s;
        return (
          <button key={s} type="button" role="radio" aria-checked={active} disabled={disabled}
                  data-testid={`size-${s}`} onClick={() => onChange(s)}
                  className={`relative flex h-20 items-center justify-center rounded-2xl border-2 font-display text-2xl font-bold transition
                    ${active ? 'border-sea bg-sky text-ocean shadow-[0_0_0_4px_rgba(0,180,216,.25)]' : 'border-ink/15 bg-white text-ink hover:border-sea/60 hover:bg-sky/40'}
                    disabled:opacity-50`}>
            {s}
            {active && (
              <span className="absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full bg-sea text-white">
                <Check className="h-4 w-4" aria-hidden="true" />
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
