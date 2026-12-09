import { Link } from 'react-router-dom';
import { ArrowRight, BedDouble, CalendarDays, Gift, IdCard, Image as ImageIcon, MapPin, PanelsTopLeft, Shirt, Megaphone } from 'lucide-react';
import CampaignCard from '../components/CampaignCard';
import Countdown from '../components/Countdown';
import Logo from '../components/Logo';
import HotelArt from '../components/HotelArt';
import RaffleArt from '../components/RaffleArt';
import { raffleStatusInfo } from '../utils/raffleStatus';
import { useSettings } from '../utils/useSettings';

export default function Home() {
  const s = useSettings();
  const raffle = raffleStatusInfo(s.raffle?.status);
  return (
    <>
      {/* HERO */}
      <section className="relative overflow-hidden hero-ocean text-white" aria-labelledby="hero-title">
        <svg className="pointer-events-none absolute -right-24 -top-24 h-96 w-96 text-white/10" viewBox="0 0 200 200" aria-hidden="true">
          <circle cx="100" cy="100" r="60" fill="currentColor" />
        </svg>
        <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-4 sm:px-6 pt-12 pb-24 sm:pt-16 sm:pb-32 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <h1 id="hero-title" className="fade-up">
              <Logo onDark className="h-14 sm:h-20" pillClassName="px-4 py-3 sm:px-6 sm:py-4 rounded-3xl" testId="hero-logo" alt="Furoclav® — Cefuroxime + Clavulanic Acid" />
              <span className="mt-5 block text-sm font-semibold uppercase tracking-[0.25em] text-gold">Furoclav Celebration 2026</span>
              <span className="mt-2 block font-display text-3xl sm:text-5xl font-bold tracking-tight">We Are Coming to Celebrate!</span>
            </h1>
            <p className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2 text-lg sm:text-xl font-semibold fade-up">
              <span className="inline-flex items-center gap-2"><CalendarDays className="h-5 w-5 text-gold" aria-hidden="true" /> 14–15 December 2026</span>
              <span className="hidden sm:inline text-white/50" aria-hidden="true">|</span>
              <span className="inline-flex items-center gap-2"><MapPin className="h-5 w-5 text-gold" aria-hidden="true" /> Cox’s Bazar</span>
            </p>
            <p className="mt-3 text-white/90 text-lg fade-up">Celebrate Success. Create Memories. Together.</p>
          </div>
          <div className="rounded-3xl border border-white/20 bg-white/10 p-4 sm:p-6 backdrop-blur-sm fade-up">
            <p className="mb-3 text-center text-xs font-semibold uppercase tracking-[0.2em] text-white/85">Countdown to Cox’s Bazar</p>
            <Countdown start={s.event_start_date} end={s.event_end_date} offsetMs={s.serverOffsetMs} />
          </div>
        </div>
        <svg viewBox="0 0 1440 120" className="absolute bottom-0 left-0 block w-full text-white" preserveAspectRatio="none" aria-hidden="true">
          <path fill="currentColor" fillOpacity=".35" d="M0,64 C180,96 360,32 540,48 C720,64 900,112 1080,96 C1260,80 1350,48 1440,56 L1440,120 L0,120 Z" />
          <path fill="currentColor" d="M0,88 C240,120 480,56 720,72 C960,88 1200,120 1440,92 L1440,120 L0,120 Z" />
        </svg>
      </section>

      {s.homepage_announcement && (
        <div className="mx-auto max-w-6xl px-4 sm:px-6 -mt-4 relative z-10">
          <div className="card flex items-start gap-3 border-gold/40 bg-[#FFF8E6] p-4" role="status" data-testid="announcement">
            <Megaphone className="h-5 w-5 shrink-0 text-[#B07A00]" aria-hidden="true" />
            <p className="text-ink">{s.homepage_announcement}</p>
          </div>
        </div>
      )}

      {/* MODULES */}
      <section className="mx-auto max-w-6xl px-4 sm:px-6 py-12 sm:py-16" aria-labelledby="modules-title">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-[0.2em] text-sea">Get ready</p>
          <h2 id="modules-title" className="section-title mt-1">Your celebration toolkit</h2>
          <p className="mt-2 text-ink/70">Create your Facebook images in seconds — your photo never leaves your phone — register your T-shirt size and photo, follow the Grand Raffle Draw, and submit your NID for hotel room booking.</p>
        </div>
        <div className="mt-8 grid gap-6 md:grid-cols-2 xl:grid-cols-4">
          <CampaignCard number="01" testId="card-tshirt" Icon={Shirt} title="T-shirt Size & Photo"
            description="Confirm your T-shirt size and, if you like, add your photograph for the celebration."
            to="/tshirt-registration" button="Submit My T-shirt Size" aspect="aspect-[3/2]"
            image={s.assets.tshirt} imageAlt="Approved Furoclav Beach Wave Polo mockup" placeholder="Design image coming soon" />
          <CampaignCard number="02" testId="card-raffle" Icon={Gift} title="Grand Raffle Draw"
            description="15 gifts. 15 lucky stars. Follow the live status of the Grand Raffle Draw at the event."
            to="/raffle" button="View Raffle Status"
            media={<RaffleArt className="aspect-[3/2] w-full rounded-xl" />}
            badge={<span className={`chip ${raffle.cls}`} data-testid="raffle-badge">{raffle.label}</span>} />
          <CampaignCard number="03" testId="card-profile" Icon={ImageIcon} title="Create Profile Picture"
            description="Celebrate your achievement with a personalized Facebook profile picture."
            to="/profile-picture" button="Create My Profile Picture"
            image={s.assets.profileFrame} imageAlt="Approved Furoclav circular profile frame" placeholder="Profile frame coming soon" />
          <CampaignCard number="04" testId="card-timeline" Icon={PanelsTopLeft} title="Create Timeline Photo"
            description="Personalize your Facebook cover photo and celebrate with Team Furoclav."
            to="/timeline-photo" button="Create My Timeline Photo" aspect="aspect-[3/1]"
            image={s.assets.timelineFrame} imageAlt="Approved Furoclav timeline photo frame" placeholder="Timeline frame coming soon" />
          {/* 05 — Hotel Room Booking: full-width so the four existing cards keep their layout */}
          <article data-testid="card-hotel" className="card group flex flex-col overflow-hidden transition hover:-translate-y-1 hover:shadow-xl focus-within:ring-2 focus-within:ring-turq/50 md:col-span-2 xl:col-span-4 md:flex-row">
            <div className="relative bg-sky/60 p-4 md:w-2/5 xl:w-1/3">
              <span className="absolute left-4 top-4 z-10 chip bg-ocean text-white">05</span>
              <span className="absolute right-4 top-4 z-10 chip bg-red-600 text-white">Mandatory</span>
              <HotelArt className="aspect-[3/2] w-full rounded-xl" />
            </div>
            <div className="flex flex-1 flex-col justify-center p-5 sm:p-6">
              <h3 className="flex items-center gap-2 font-display text-xl font-semibold text-ink">
                <BedDouble className="h-5 w-5 text-sea" aria-hidden="true" /> Hotel Room Booking
              </h3>
              <p className="mt-1 flex items-center gap-1.5 text-sm font-semibold uppercase tracking-wide text-sea"><IdCard className="h-4 w-4" aria-hidden="true" /> Mandatory NID Submission</p>
              <p className="mt-2 text-ink/75 leading-relaxed">Upload both sides of your NID card for hotel room booking at Cox&apos;s Bazar.</p>
              <Link to="/hotel-nid" className="btn btn-primary mt-5 w-full md:w-auto md:self-start">
                Upload My NID <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" aria-hidden="true" />
              </Link>
            </div>
          </article>
        </div>
      </section>
    </>
  );
}
