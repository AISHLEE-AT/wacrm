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

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-12 flex flex-col justify-center gap-10">
        <section className="max-w-3xl space-y-5">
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
              ? '300×8 தினசரி பாடங்கள் (LKG–12, கல்லூரி, NEET, JEE, TNPSC, UPSC), நேரக் கணக்கு மாதிரித் தேர்வுகள், தமிழ்-ஆங்கில AI சந்தேகத் தீர்வு மற்றும் கல்லூரி சேர்க்கை வழிகாட்டல்.'
              : 'Structured 300×8 daily classes (LKG–Class 12, College, NEET, JEE, TNPSC, UPSC), timed CBT mock exams, bilingual AI doubt solving, and complete College Admissions & Cutoff consultancy.'}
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
              <span>{isTa ? '300×8 பாடங்களைப் பார்க்க' : 'Explore 300×8 Courses'}</span>
            </Link>
          </div>
        </section>

        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-gradient-to-br from-emerald-500/15 to-slate-900/80 border border-emerald-500/35 space-y-2">
            <GraduationCap className="w-6 h-6 text-emerald-400" />
            <h2 className="font-bold text-white text-base">{isTa ? 'பள்ளிப் படிப்பு (LKG–12)' : 'Kids & School (LKG–12)'}</h2>
            <p className="text-xs text-slate-300">{isTa ? 'சமச்சீர் மற்றும் CBSE தினசரி 300×8 பாடத் திட்டங்கள் மற்றும் பொதுத்தேர்வுப் பயிற்சி.' : 'LKG, UKG & Class 1–12 Samacheer + CBSE daily 300×8 study plans, videos, and board prep.'}</p>
          </div>
          <div className="p-5 rounded-2xl bg-gradient-to-br from-sky-500/15 to-slate-900/80 border border-sky-500/35 space-y-2">
            <Award className="w-6 h-6 text-sky-400" />
            <h2 className="font-bold text-white text-base">{isTa ? 'பயிற்சி & மாதிரித் தேர்வு' : 'Coaching & Mock Exams'}</h2>
            <p className="text-xs text-slate-300">{isTa ? 'NEET, JEE, TNPSC & UPSC நேரக் கணக்கு மாதிரித் தேர்வுகள் மற்றும் வேகப் பகுப்பாய்வு.' : 'NEET, JEE, TNPSC & UPSC timed CBT practice tests with speed analytics & revision replay.'}</p>
          </div>
          <div className="p-5 rounded-2xl bg-gradient-to-br from-amber-500/15 to-slate-900/80 border border-amber-500/35 space-y-2">
            <Compass className="w-6 h-6 text-amber-400" />
            <h2 className="font-bold text-white text-base">{isTa ? 'கல்லூரி சேர்க்கை வழிகாட்டி' : 'Admissions Consultancy'}</h2>
            <p className="text-xs text-slate-300">{isTa ? 'TNEA பொறியியல், NEET மருத்துவக் கட்ஆஃப் மற்றும் கல்வி உதவித்தொகை வழிகாட்டல்.' : 'TNEA Engineering, NEET Medical, College cutoffs & scholarships for learners & graduates.'}</p>
          </div>
          <div className="p-5 rounded-2xl bg-gradient-to-br from-purple-500/15 to-slate-900/80 border border-purple-500/35 space-y-2">
            <Bot className="w-6 h-6 text-purple-400" />
            <h2 className="font-bold text-white text-base">{isTa ? 'தமிழ் / EN AI ஆசிரியர்' : 'Bilingual AI Tutor'}</h2>
            <p className="text-xs text-slate-300">{isTa ? 'புகைப்படம், குரல் மற்றும் உரை மூலம் உடனடி சந்தேகத் தீர்வு.' : 'Instant photo, voice & text doubt solving in English and Tamil across all subjects.'}</p>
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
