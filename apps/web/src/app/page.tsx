'use client';

export const dynamic = 'force-dynamic';

import Link from 'next/link';
import {
  GraduationCap,
  Bot,
  Award,
  Compass,
  LogIn,
  ArrowRight,
  BookOpen,
  ShieldCheck,
} from 'lucide-react';
import { useAppLang } from '@/lib/use-app-lang';

export default function AisologyLandingPage() {
  const { isTa, toggleLang } = useAppLang();
  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': 'https://aisology.win/#company',
        name: 'Aishlee Technology',
        url: 'https://aisology.win',
        email: 'support@aisology.win',
      },
      {
        '@type': 'EducationalOrganization',
        '@id': 'https://aisology.win/#organization',
        name: 'AISOLOGY',
        alternateName: 'AISOLOGY — The Study of Super-Intelligence',
        url: 'https://aisology.win',
        logo: 'https://cdn.aisology.win/logo.png',
        slogan: 'The Study of Super-Intelligence',
        parentOrganization: { '@id': 'https://aisology.win/#company' },
        description:
          'AISOLOGY — The Study of Super-Intelligence by Aishlee Technology (aisology.win). Education, coaching, teaching, and college admissions consultancy serving learners aged 3 to 25.',
        email: 'support@aisology.win',
        areaServed: { '@type': 'Country', name: 'India' },
        availableLanguage: ['English', 'Tamil'],
      },
      {
        '@type': 'WebSite',
        '@id': 'https://aisology.win/#website',
        name: 'AISOLOGY — The Study of Super-Intelligence',
        url: 'https://aisology.win',
        description: 'AISOLOGY — The Study of Super-Intelligence · aisology.win · Aishlee Technology',
        publisher: { '@id': 'https://aisology.win/#company' },
        inLanguage: ['en-IN', 'ta-IN'],
      },
      {
        '@type': 'MobileApplication',
        name: 'AISOLOGY — The Study of Super-Intelligence',
        operatingSystem: 'Android 8.0+',
        applicationCategory: 'EducationalApplication',
        downloadUrl: 'https://r2.aisology.win/supro-app.apk',
        softwareVersion: '3.3.5',
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'INR' },
        publisher: { '@id': 'https://aisology.win/#company' },
      },
    ],
  };

  return (
    <div className="min-h-screen bg-[#060A14] text-slate-100 flex flex-col selection:bg-emerald-600 selection:text-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <header className="sticky top-0 z-50 bg-[#060A14]/90 backdrop-blur-md border-b border-slate-800">
        <div className="max-w-6xl mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#0a0f1e] border border-emerald-500/40 overflow-hidden">
              <img src="/logo.png" alt="AISOLOGY Logo" className="w-full h-full object-cover" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xl font-black text-white tracking-tight">AISOLOGY</span>
              </div>
              <p className="text-[10px] text-slate-400">The Study of Super-Intelligence</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleLang}
              aria-pressed={isTa}
              className={`px-3 py-2 rounded-xl border text-xs font-bold transition ${
                isTa
                  ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                  : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
              }`}
            >
              {isTa ? 'தமிழ் ✓ · EN' : 'தமிழ் / EN'}
            </button>
            <Link
              href="/testo"
              className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition flex items-center gap-1.5"
            >
              <GraduationCap className="w-4 h-4" />
              <span>{isTa ? 'மாதிரித் தேர்வு' : 'Mock Tests'}</span>
            </Link>
            <Link
              href="/login"
              className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 text-xs font-bold hover:bg-slate-800 transition flex items-center gap-1.5"
            >
              <LogIn className="w-3.5 h-3.5 text-slate-400" />
              <span>{isTa ? 'உள்நுழைக' : 'Login'}</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-10 flex flex-col justify-center gap-8">
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-5">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold">
              <span>The Study of Super-Intelligence</span>
            </div>
            <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white leading-tight">
              {isTa
                ? 'மாணவர் மற்றும் பெற்றோருக்கான வேகமான, எளிய கல்வித் தளம்.'
                : 'One fast, lightweight workspace for every student & parent.'}
            </h1>
            <p className="text-slate-300 text-base sm:text-lg leading-relaxed">
              {isTa
                ? '365×8 தினசரி பாடங்கள் (LKG–12, கல்லூரி, NEET, JEE, TNPSC, UPSC), நேரக் கணக்கு மாதிரித் தேர்வுகள், தமிழ்-ஆங்கில AI சந்தேகத் தீர்வு மற்றும் கல்லூரி சேர்க்கை வழிகாட்டல்.'
                : 'Structured 365×8 daily classes (LKG–Class 12, College, NEET, JEE, TNPSC, UPSC), timed CBT mock exams, bilingual AI doubt solving, and complete Admissions & SWOT consultancy.'}
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                href="/login"
                className="px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm flex items-center gap-2 transition"
              >
                <span>{isTa ? 'படிப்பைத் தொடங்கு / உள்நுழைக' : 'Start Learning / Login'}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/tuto"
                className="px-5 py-3 rounded-2xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-white font-bold text-sm flex items-center gap-2 transition"
              >
                <BookOpen className="w-4 h-4 text-sky-400" />
                <span>{isTa ? '365×8 பாடங்களைப் பார்க்க' : 'Explore 365×8 Courses'}</span>
              </Link>
            </div>
          </div>
          <div className="lg:col-span-5">
            <div className="rounded-3xl overflow-hidden border border-emerald-500/35 bg-[#0d1526] shadow-2xl">
              <div className="relative aspect-video overflow-hidden bg-[#080d1b]">
                <img
                  src="/images/aisology/vis_ecosystem_journey.jpg"
                  alt="AISOLOGY Visual Learning & Admissions Journey"
                  width={768}
                  height={432}
                  className="w-full h-full object-cover object-[50%_24%] block"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0d1526] via-[#0d1526]/35 to-transparent" />
              </div>
              <div className="px-4 pb-3 pt-1 flex items-center justify-between text-[11px] font-bold">
                <span className="text-emerald-300">{isTa ? '🪜 4 எளிய படிகள்: பள்ளி → தேர்வு → AI → கல்லூரி' : '🪜 4 Simple Steps: School → Test → AI → College'}</span>
                <span className="text-amber-300">LKG – Career</span>
              </div>
            </div>
          </div>
        </section>

        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-2xl overflow-hidden bg-[#0d1526] border border-emerald-500/35 flex flex-col">
            <div className="relative h-32 overflow-hidden bg-[#080d1b]">
              <img src="/images/aisology/vis_tuto_study.jpg" alt="TutO Daily Classes" width={768} height={432} loading="lazy" className="w-full h-full object-cover object-[50%_24%]" />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0d1526] via-[#0d1526]/40 to-transparent" />
            </div>
            <div className="px-4 pb-4 pt-1 space-y-1.5">
              <div className="flex items-center gap-2">
                <GraduationCap className="w-4 h-4 text-emerald-400 shrink-0" />
                <h2 className="font-bold text-emerald-300 text-sm">{isTa ? 'பள்ளிப் படிப்பு (LKG–12)' : 'Kids & School (LKG–12)'}</h2>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{isTa ? 'சமச்சீர் மற்றும் CBSE தினசரி 365×8 பாடத் திட்டங்கள் மற்றும் பொதுத்தேர்வுப் பயிற்சி.' : 'LKG, UKG & Class 1–12 Samacheer + CBSE daily 365×8 study plans, videos, and board prep.'}</p>
            </div>
          </div>
          <div className="rounded-2xl overflow-hidden bg-[#0d1526] border border-sky-500/35 flex flex-col">
            <div className="relative h-32 overflow-hidden bg-[#080d1b]">
              <img src="/images/aisology/vis_testo_exam.jpg" alt="TestO CBT Mock Exams" width={768} height={432} loading="lazy" className="w-full h-full object-cover object-[50%_24%]" />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0d1526] via-[#0d1526]/40 to-transparent" />
            </div>
            <div className="px-4 pb-4 pt-1 space-y-1.5">
              <div className="flex items-center gap-2">
                <Award className="w-4 h-4 text-sky-400 shrink-0" />
                <h2 className="font-bold text-sky-300 text-sm">{isTa ? 'பயிற்சி & மாதிரித் தேர்வு' : 'Coaching & Mock Exams'}</h2>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{isTa ? 'NEET, JEE, TNPSC & UPSC நேரக் கணக்கு மாதிரித் தேர்வுகள் மற்றும் வேகப் பகுப்பாய்வு.' : 'NEET, JEE, TNPSC & UPSC timed CBT practice tests with speed analytics & revision replay.'}</p>
            </div>
          </div>
          <div className="rounded-2xl overflow-hidden bg-[#0d1526] border border-amber-500/35 flex flex-col">
            <div className="relative h-32 overflow-hidden bg-[#080d1b]">
              <img src="/images/aisology/vis_admito_pathways.jpg" alt="AdmitO College & Career Guide" width={768} height={432} loading="lazy" className="w-full h-full object-cover object-[50%_24%]" />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0d1526] via-[#0d1526]/40 to-transparent" />
            </div>
            <div className="px-4 pb-4 pt-1 space-y-1.5">
              <div className="flex items-center gap-2">
                <Compass className="w-4 h-4 text-amber-400 shrink-0" />
                <h2 className="font-bold text-amber-300 text-sm">{isTa ? 'கல்லூரி சேர்க்கை வழிகாட்டி' : 'Admissions Consultancy'}</h2>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{isTa ? 'TNEA பொறியியல், NEET, CA, Law, பேஷன், ITI & கல்வி உதவித்தொகை வழிகாட்டல்.' : 'TNEA, NEET, CA, Law, Film, Fashion, ITI, Diploma & PG Admissions Guide.'}</p>
            </div>
          </div>
          <div className="rounded-2xl overflow-hidden bg-[#0d1526] border border-purple-500/35 flex flex-col">
            <div className="relative h-32 overflow-hidden bg-[#080d1b]">
              <img src="/images/aisology/vis_sia_helper.jpg" alt="SIA AI Helper & Daily Tools" width={768} height={432} loading="lazy" className="w-full h-full object-cover object-[50%_24%]" />
              <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0d1526] via-[#0d1526]/40 to-transparent" />
            </div>
            <div className="px-4 pb-4 pt-1 space-y-1.5">
              <div className="flex items-center gap-2">
                <Bot className="w-4 h-4 text-purple-400 shrink-0" />
                <h2 className="font-bold text-purple-300 text-sm">{isTa ? 'தமிழ் / EN AI உதவி' : 'SIA AI & Daily Helper'}</h2>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">{isTa ? 'புகைப்பட சந்தேகம், தினசரி செய்தி, கடிதம் PDF மற்றும் பால்/பூ கணக்கு.' : 'Photo doubt solver, news brief, official letter PDF & live milk/flower ledger.'}</p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-emerald-500/35 bg-gradient-to-r from-emerald-500/15 via-sky-500/15 to-purple-500/15 py-5 px-4 text-xs text-center">
        <div className="max-w-6xl mx-auto flex flex-col items-center justify-center gap-1.5">
          <span className="flex items-center justify-center gap-1.5 font-extrabold bg-gradient-to-r from-emerald-400 via-sky-400 to-purple-400 bg-clip-text text-transparent">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            AISOLOGY — The Study of Super-Intelligence
          </span>
          <span className="font-bold text-amber-400">Powered by Aishlee Technology</span>
          <div className="flex justify-center gap-4 pt-0.5 text-slate-300">
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
            <a href="mailto:support@aisology.win" className="hover:text-white">Support</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
