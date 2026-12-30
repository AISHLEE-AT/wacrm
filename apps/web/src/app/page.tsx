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

export default function AisologyLandingPage() {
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
                <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  Ages 3–25
                </span>
              </div>
              <p className="text-[10px] text-slate-400">The Study of Super-Intelligence · aisology.win · Aishlee Technology</p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/testo"
              className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition flex items-center gap-1.5"
            >
              <GraduationCap className="w-4 h-4" />
              <span>Mock Tests</span>
            </Link>
            <Link
              href="/login"
              className="px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-200 text-xs font-bold hover:bg-slate-800 transition flex items-center gap-1.5"
            >
              <LogIn className="w-3.5 h-3.5 text-slate-400" />
              <span>Login</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 py-12 flex flex-col justify-center gap-10">
        <section className="max-w-3xl space-y-5">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-bold">
            <span>The Study of Super-Intelligence · Aishlee Technology (aisology.win)</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white leading-tight">
            One fast, lightweight workspace for every student &amp; parent.
          </h1>
          <p className="text-slate-300 text-base sm:text-lg leading-relaxed">
            Structured 300×8 daily classes (LKG–Class 12, College, NEET, JEE, TNPSC, UPSC), timed CBT mock exams, bilingual AI doubt solving, and complete College Admissions &amp; Cutoff consultancy.
          </p>
          <div className="flex flex-wrap gap-3 pt-1">
            <Link
              href="/login"
              className="px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-sm flex items-center gap-2 transition"
            >
              <span>Start Learning / Login</span>
              <ArrowRight className="w-4 h-4" />
            </Link>
            <Link
              href="/tuto"
              className="px-5 py-3 rounded-2xl bg-slate-900 border border-slate-700 hover:bg-slate-800 text-white font-bold text-sm flex items-center gap-2 transition"
            >
              <BookOpen className="w-4 h-4 text-sky-400" />
              <span>Explore 300×8 Courses</span>
            </Link>
          </div>
        </section>

        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2">
            <GraduationCap className="w-6 h-6 text-emerald-400" />
            <h2 className="font-bold text-white text-base">Kids &amp; School (Age 3–17)</h2>
            <p className="text-xs text-slate-400">LKG, UKG &amp; Class 1–12 Samacheer + CBSE daily 300×8 study plans, videos, and board prep.</p>
          </div>
          <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2">
            <Award className="w-6 h-6 text-sky-400" />
            <h2 className="font-bold text-white text-base">Coaching &amp; Mock Exams</h2>
            <p className="text-xs text-slate-400">NEET, JEE, TNPSC &amp; UPSC timed CBT practice tests with speed analytics &amp; revision replay.</p>
          </div>
          <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2">
            <Compass className="w-6 h-6 text-amber-400" />
            <h2 className="font-bold text-white text-base">Admissions Consultancy</h2>
            <p className="text-xs text-slate-400">TNEA Engineering, NEET Medical, College cutoffs &amp; scholarships for youth up to age 25.</p>
          </div>
          <div className="p-5 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2">
            <Bot className="w-6 h-6 text-indigo-400" />
            <h2 className="font-bold text-white text-base">Bilingual AI Tutor</h2>
            <p className="text-xs text-slate-400">Instant photo, voice &amp; text doubt solving in English and Tamil across all subjects.</p>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-800 py-5 px-4 text-xs text-slate-400">
        <div className="max-w-6xl mx-auto flex flex-wrap justify-between gap-2">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
            © 2027 AISOLOGY — The Study of Super-Intelligence · aisology.win · Aishlee Technology
          </span>
          <div className="flex gap-4">
            <Link href="/privacy" className="hover:text-white">Privacy</Link>
            <Link href="/terms" className="hover:text-white">Terms</Link>
            <a href="mailto:support@aisology.win" className="hover:text-white">support@aisology.win</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
