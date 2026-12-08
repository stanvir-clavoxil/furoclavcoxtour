import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { Menu, X, Lock } from 'lucide-react';
import Logo from './Logo';

const NAV = [
  { to: '/', label: 'Home', end: true },
  { to: '/profile-picture', label: 'Profile Picture' },
  { to: '/timeline-photo', label: 'Timeline Photo' },
  { to: '/tshirt-registration', label: 'T-shirt & Photo' },
  { to: '/raffle', label: 'Grand Raffle Draw' },
];

export default function Header() {
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  useEffect(() => setOpen(false), [loc.pathname]);

  const linkCls = ({ isActive }) =>
    `whitespace-nowrap rounded-lg px-2.5 py-2 text-[15px] font-medium transition ${isActive ? 'text-ocean bg-sky' : 'text-ink/80 hover:text-ocean hover:bg-sky/60'}`;

  return (
    <header className="sticky top-0 z-40 border-b border-ocean/10 bg-white/90 backdrop-blur supports-[backdrop-filter]:bg-white/80">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 btn btn-primary">Skip to content</a>
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link to="/" className="flex items-center gap-3 min-w-0" aria-label="Furoclav Celebration 2026 — Home">
          <Logo className="h-9 sm:h-10" />
          <span className="hidden lg:inline whitespace-nowrap shrink-0 text-xs font-semibold uppercase tracking-[0.18em] text-sea">Celebration 2026</span>
        </Link>
        <nav className="hidden xl:flex items-center gap-1" aria-label="Main">
          {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={linkCls}>{n.label}</NavLink>)}
          <NavLink to="/admin/login" className={({ isActive }) => `ml-2 whitespace-nowrap btn btn-secondary min-h-[40px] py-2 ${isActive ? 'border-ocean' : ''}`}>
            <Lock className="h-4 w-4" aria-hidden="true" /> Admin Login
          </NavLink>
        </nav>
        <button type="button" className="xl:hidden btn-icon shrink-0" aria-expanded={open} aria-controls="mobile-nav"
                aria-label={open ? 'Close menu' : 'Open menu'} onClick={() => setOpen((o) => !o)}>
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Mobile" className="xl:hidden border-t border-ocean/10 bg-white fade-up">
          <div className="mx-auto max-w-6xl px-4 py-3 flex flex-col gap-1">
            {NAV.map((n) => <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `${linkCls({ isActive })} py-3 text-base`}>{n.label}</NavLink>)}
            <NavLink to="/admin/login" className="btn btn-secondary mt-2"><Lock className="h-4 w-4" aria-hidden="true" /> Admin Login</NavLink>
          </div>
        </nav>
      )}
    </header>
  );
}
