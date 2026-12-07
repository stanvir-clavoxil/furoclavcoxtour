// Text wordmark only. The approved Furoclav logo artwork will replace this
// when supplied (public/assets/logo.webp) — we do not draw a substitute logo.
export default function Logo({ light = false, className = '' }) {
  return (
    <span className={`font-display font-bold tracking-tight leading-none ${light ? 'text-white' : 'text-ocean'} ${className}`}>
      Furoclav<sup className="text-[0.55em] align-super ml-px">®</sup>
    </span>
  );
}
