'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Compass,
  GraduationCap,
  Award,
  ExternalLink,
  Search,
  Bot,
  Loader2,
  CheckCircle2,
} from 'lucide-react';

interface ScholarshipItem {
  id?: string;
  name_en: string;
  name_ta?: string;
  eligibility: string;
  portal: string;
}

interface CareerExamAlert {
  id: string;
  title: string;
  org: string;
  location: string;
  category?: string;
  vacancies?: string;
  deadline?: string;
  qualification?: string;
  apply_url?: string;
  url?: string;
}

export default function AdmissionsConsultancyPage() {
  const [stream, setStream] = useState<'tnea' | 'neet' | 'tnpsc'>('tnea');
  const [score, setScore] = useState('');
  const [community, setCommunity] = useState('BC');
  const [evalLoading, setEvalLoading] = useState(false);
  const [evalResult, setEvalResult] = useState<any>(null);

  const [scholarships, setScholarships] = useState<ScholarshipItem[]>([]);
  const [alerts, setAlerts] = useState<CareerExamAlert[]>([]);
  const [query, setQuery] = useState('');

  useEffect(() => {
    Promise.allSettled([
      fetch('https://api.aisology.win/api/student/scholarships').then((r) => (r.ok ? r.json() : null)),
      fetch('https://api.aisology.win/api/career/jobs').then((r) => (r.ok ? r.json() : null)),
    ]).then(([sRes, jRes]) => {
      if (sRes.status === 'fulfilled' && sRes.value?.scholarships) {
        setScholarships(sRes.value.scholarships);
      }
      if (jRes.status === 'fulfilled' && jRes.value?.jobs) {
        setAlerts(jRes.value.jobs);
      }
    });
  }, []);

  const checkCutoff = async (e: React.FormEvent) => {
    e.preventDefault();
    const numScore = Number(score);
    if (!numScore) return;
    setEvalLoading(true);
    try {
      const res = await fetch('https://api.aisology.win/api/360/cutoff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stream, score: numScore, community }),
      });
      const data = await res.json();
      setEvalResult(data.evaluation || data);
    } catch {
      setEvalResult({ exam: stream.toUpperCase(), band_recommendation: 'Could not reach cutoff server.' });
    } finally {
      setEvalLoading(false);
    }
  };

  const filteredAlerts = alerts.filter((a) => {
    if (!query.trim()) return true;
    const t = `${a.title} ${a.org} ${a.qualification || ''} ${a.category || ''}`.toLowerCase();
    return t.includes(query.trim().toLowerCase());
  });

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div>
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <Compass className="w-3 h-3" /> Educational Consultancy (Ages 15–25)
          </span>
          <h1 className="text-2xl font-black text-foreground mt-1">
            College Admissions, Cutoffs &amp; Scholarships
          </h1>
          <p className="text-xs text-muted-foreground">
            TNEA Engineering, NEET Medical, College Counseling, Entrance Alerts &amp; Financial Aid.
          </p>
        </div>
        <Link
          href="/sia"
          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 transition"
        >
          <Bot className="w-4 h-4" />
          <span>Ask Admissions Counselor AI</span>
        </Link>
      </div>

      {/* Cutoff & College Band Evaluator */}
      <form onSubmit={checkCutoff} className="bg-card border border-emerald-500/30 rounded-2xl p-5 space-y-4">
        <div className="flex items-center gap-2">
          <GraduationCap className="w-5 h-5 text-emerald-400" />
          <h2 className="text-base font-extrabold text-foreground">
            Admission Cutoff &amp; College Eligibility Evaluator
          </h2>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <select
            value={stream}
            onChange={(e) => setStream(e.target.value as 'tnea' | 'neet' | 'tnpsc')}
            className="bg-background border border-border rounded-xl px-3 py-2.5 text-xs font-bold text-foreground"
          >
            <option value="tnea">TNEA Engineering (/200)</option>
            <option value="neet">NEET Medical (/720)</option>
            <option value="tnpsc">TNPSC / Competitive (/200)</option>
          </select>

          <input
            type="number"
            value={score}
            onChange={(e) => setScore(e.target.value)}
            placeholder="Enter score or cutoff"
            className="bg-background border border-border rounded-xl px-3 py-2.5 text-xs text-foreground"
            required
          />

          <select
            value={community}
            onChange={(e) => setCommunity(e.target.value)}
            className="bg-background border border-border rounded-xl px-3 py-2.5 text-xs font-bold text-foreground"
          >
            <option value="OC">OC</option>
            <option value="BC">BC</option>
            <option value="BCM">BCM</option>
            <option value="MBC">MBC</option>
            <option value="SC">SC</option>
            <option value="SCA">SCA</option>
            <option value="ST">ST</option>
          </select>

          <button
            type="submit"
            disabled={evalLoading}
            className="px-4 py-2.5 rounded-xl bg-primary text-primary-foreground font-extrabold text-xs hover:opacity-90 flex items-center justify-center gap-2 transition"
          >
            {evalLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Check Admissions Band'}
          </button>
        </div>

        {evalResult && (
          <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
            <div className="flex items-center gap-2 text-emerald-400 font-bold text-xs">
              <CheckCircle2 className="w-4 h-4" />
              <span>{evalResult.exam || stream.toUpperCase()} ({evalResult.community || community})</span>
            </div>
            <p className="text-sm font-semibold text-foreground">{evalResult.band_recommendation}</p>
            {evalResult.scholarships_hint && (
              <p className="text-xs text-muted-foreground">{evalResult.scholarships_hint}</p>
            )}
          </div>
        )}
      </form>

      {/* Scholarships & Stipends */}
      <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Award className="w-5 h-5 text-amber-400" />
          <h2 className="text-base font-extrabold text-foreground">
            Government Scholarships &amp; Fee Waivers
          </h2>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {scholarships.length === 0 ? (
            <p className="text-xs text-muted-foreground">Loading scholarship directory...</p>
          ) : (
            scholarships.map((s, idx) => (
              <div key={s.id || idx} className="p-3.5 rounded-xl bg-background/70 border border-border/70 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-foreground">{s.name_ta || s.name_en}</p>
                  <p className="text-[11px] text-muted-foreground">{s.name_en} · {s.eligibility}</p>
                </div>
                <a
                  href={s.portal}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary text-[11px] font-bold shrink-0 flex items-center gap-1 hover:bg-primary/20"
                >
                  <span>Apply</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Entrance Exams & Youth Admissions/Career Feed */}
      <div className="bg-card border border-border rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-base font-extrabold text-foreground">
            Entrance Exams, Notifications &amp; Youth Opportunities
          </h2>
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter exams or notifications..."
              className="w-full pl-8 pr-3 py-2 rounded-xl bg-background border border-border text-xs text-foreground"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {filteredAlerts.map((item) => (
            <div key={item.id} className="p-4 rounded-xl bg-background/70 border border-border/70 flex flex-col justify-between gap-2">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-sky-500/15 text-sky-400">
                    {item.category || 'Exam'}
                  </span>
                  <span className="text-[11px] text-muted-foreground">{item.deadline || 'Open'}</span>
                </div>
                <h3 className="text-sm font-bold text-foreground mt-1.5">{item.title}</h3>
                <p className="text-xs text-muted-foreground">{item.org} · {item.qualification || item.location}</p>
              </div>
              <a
                href={item.apply_url || item.url || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-bold text-primary hover:underline flex items-center gap-1 pt-1"
              >
                <span>Official Portal</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
