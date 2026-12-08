import { DEFAULT_ASSETS } from '../config';
import { useSettings } from '../utils/useSettings';

// Official Furoclav® logo — used UNALTERED (no recolour / crop / stretch).
// Only the height is set; the width follows the artwork's own aspect ratio.
// On dark surfaces it sits on a white pill so the teal artwork stays legible.
// Admins can replace the file via Campaign Settings → Logo (logo_url).
export default function Logo({ className = 'h-10', onDark = false, pillClassName = '', alt = 'Furoclav® — Cefuroxime + Clavulanic Acid', testId = 'logo' }) {
  const s = useSettings();
  const png = s.assets?.logo || DEFAULT_ASSETS.logo;
  const webp = s.assets ? s.assets.logoWebp : DEFAULT_ASSETS.logoWebp;
  const img = (
    <picture>
      {webp && <source srcSet={webp} type="image/webp" />}
      <img src={png} alt={alt} data-testid={testId} draggable="false"
           className={`${className} w-auto max-w-full object-contain select-none`} />
    </picture>
  );
  if (!onDark) return img;
  return <span className={`inline-flex items-center rounded-2xl bg-white px-3 py-2 shadow-sm ${pillClassName}`}>{img}</span>;
}
