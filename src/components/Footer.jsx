import { Link } from 'react-router-dom';
import { CalendarDays, MapPin } from 'lucide-react';
import Logo from './Logo';

export default function Footer() {
  return (
    <footer className="mt-16 bg-navy text-white">
      <svg viewBox="0 0 1440 60" className="block w-full -mt-px text-white" preserveAspectRatio="none" aria-hidden="true">
        <path fill="currentColor" d="M0,32 C240,64 480,0 720,24 C960,48 1200,8 1440,32 L1440,0 L0,0 Z" />
      </svg>
      <div className="mx-auto max-w-6xl px-4 sm:px-6 pb-10 pt-6 grid gap-8 sm:grid-cols-3">
        <div>
          <Logo onDark className="h-10" testId="footer-logo" />
          <p className="mt-3 font-display font-semibold">Furoclav Celebration 2026</p>
          <p className="mt-1 text-sm text-white/80">Celebrate Success. Create Memories. Together.</p>
        </div>
        <div className="space-y-2 text-sm">
          <p className="flex items-center gap-2"><CalendarDays className="h-4 w-4 text-gold" aria-hidden="true" /> 14–15 December 2026</p>
          <p className="flex items-center gap-2"><MapPin className="h-4 w-4 text-gold" aria-hidden="true" /> Cox’s Bazar, Bangladesh</p>
        </div>
        <nav aria-label="Footer" className="flex flex-col gap-2 text-sm sm:items-end">
          <Link to="/raffle" className="underline-offset-4 hover:underline">Grand Raffle Draw</Link>
          <Link to="/privacy" className="underline-offset-4 hover:underline">Privacy Policy</Link>
          <Link to="/admin/login" className="underline-offset-4 hover:underline">Admin Login</Link>
        </nav>
      </div>
      <div className="border-t border-white/15">
        <p className="mx-auto max-w-6xl px-4 sm:px-6 py-4 text-xs text-white/75">
          © 2026 Furoclav® Celebration 2026. For internal field force use only. Furoclav® (Cefuroxime + Clavulanic Acid).
        </p>
      </div>
    </footer>
  );
}
