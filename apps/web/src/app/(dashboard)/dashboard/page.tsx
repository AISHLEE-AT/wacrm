'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  GraduationCap,
  Award,
  Compass,
  Bot,
  Flame,
  Zap,
  Target,
  CheckCircle2,
  Circle,
  Clock,
  ArrowRight,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';

interface MissionStep {
  key: string;
  step_number: number;
  title: string;
  subtitle: string;
  completed?: boolean;
  target_view?: string;
}

export default function EducationDashboardPage() {
  const { user, profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [dash, setDash] = useState<any>(null);
  const [steps, setSteps] = useState<MissionStep[]>([]);

  const resolvePhone = useCallback(() => {
    const raw =
      user?.phone ||
      (profile as any)?.phone ||
      (profile as any)?.whatsapp ||
      (typeof window !== 'undefined' ? localStorage.getItem('user-phone') || localStorage.getItem('supro_phone') || '' : '');
    return String(raw).replace(/\D/g, '').slice(-10);
  }, [user, profile]);

  const loadStudyOverview = useCallback(async () => {
    const phone = resolvePhone();
    if (phone.length < 10) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [dRes, sRes] = await Promise.allSettled([
        fetch(`https://api.aisology.win/api/edu/dashboard?phone=${encodeURIComponent(phone)}`, { cache: 'no-store' }),
        fetch(`https://api.aisology.win/api/edu/spoonfeed/today?phone=${encodeURIComponent(phone)}`, { cache: 'no-store' }),
      ]);
      if (dRes.status === 'fulfilled' && dRes.value.ok) {
        setDash(await dRes.value.json());
      }
      if (sRes.status === 'fulfilled' && sRes.value.ok) {
        const sJson = await sRes.value.json();
        setSteps(sJson?.mission?.steps || []);
      }
    } catch {
      // Lightweight fallback without noisy errors
    } finally {
      setLoading(false);
    }
  }, [resolvePhone]);

  useEffect(() => {
    loadStudyOverview();
  }, [loadStudyOverview]);

  const student = dash?.student || dash?.profile || {};
  const todayMins = Number(student.today_minutes ?? 0);
  const targetMins = Number(student.daily_target_minutes ?? 45);
  const goalPct = targetMins > 0 ? Math.min(100, Math.max(4, Math.round((todayMins / targetMins) * 100))) : 4;
  const trackLabel = String(student.exam_goal || student.academic_class || 'Class 10').toUpperCase();

  const routeForTarget = (target?: string) => {
    if (target === 'edu_mock') return '/testo';
    if (target === 'edu_doubts') return '/sia';
    if (target === 'edu_analytics') return '/admissions';
    return '/tuto';
  };

  return (
    <div className="max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            AISOLOGY · AGES 3–25 STUDY OS
          </span>
          <h1 className="text-2xl font-black text-foreground mt-1">
            Welcome, {profile?.full_name || student.full_name || 'Learner'}
          </h1>
          <p className="text-xs text-muted-foreground">
            Focused daily lessons, mock exams, AI doubt solver &amp; college admissions consultancy.
          </p>
        </div>
        <button
          onClick={loadStudyOverview}
          className="px-3.5 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-bold flex items-center gap-1.5 transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {/* Compact Study Progress & Quick Launch */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 bg-card border border-emerald-500/30 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                {trackLabel} · {student.school_board || 'TNSB'}
              </p>
              <h2 className="text-lg font-extrabold text-foreground mt-0.5">
                Today&apos;s Study Goal: {todayMins} / {targetMins} mins
              </h2>
            </div>
            <Link href="/profile" className="text-xs font-bold text-primary hover:underline">
              Edit Track →
            </Link>
          </div>

          <div className="h-2.5 rounded-full bg-muted overflow-hidden">
            <div className="h-full bg-emerald-500 transition-all duration-300" style={{ width: `${goalPct}%` }} />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="p-3 rounded-xl bg-background/70 border border-border/70">
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <Flame className="w-3.5 h-3.5 text-amber-400" /> Streak
              </div>
              <p className="text-base font-black text-foreground mt-0.5">{student.current_streak || 0} Days</p>
            </div>
            <div className="p-3 rounded-xl bg-background/70 border border-border/70">
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <Zap className="w-3.5 h-3.5 text-sky-400" /> Total XP
              </div>
              <p className="text-base font-black text-foreground mt-0.5">{student.total_xp || 100} XP</p>
            </div>
            <div className="p-3 rounded-xl bg-background/70 border border-border/70">
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <Target className="w-3.5 h-3.5 text-emerald-400" /> Accuracy
              </div>
              <p className="text-base font-black text-foreground mt-0.5">{student.avg_accuracy || 0}%</p>
            </div>
          </div>
        </div>

        <div className="bg-card border border-border rounded-2xl p-5 flex flex-col justify-between space-y-4">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-amber-400">
              <Clock className="w-3.5 h-3.5" /> Next Lesson Ready
            </span>
            <h3 className="text-base font-bold text-foreground">
              Day {dash?.next_lesson?.day_number || 1} · {dash?.next_lesson?.chapter_title || 'Structured 300×8 Plan'}
            </h3>
            <p className="text-xs text-muted-foreground">
              {dash?.next_lesson?.topic_title || 'Open today’s curriculum videos, notes & practice quiz.'}
            </p>
          </div>
          <Link
            href="/tuto"
            className="w-full py-2.5 px-4 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2 transition"
          >
            <span>Continue 300×8 Plan</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </div>

      {/* 4 Core Focus Cards (Zero Non-Educational Noise) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Link href="/tuto" className="p-4 rounded-2xl bg-card border border-border hover:border-emerald-500/50 transition space-y-2">
          <GraduationCap className="w-6 h-6 text-emerald-400" />
          <h3 className="font-bold text-sm text-foreground">TutO 300×8 Courses</h3>
          <p className="text-xs text-muted-foreground">LKG–Class 12, College, Entrance &amp; Coaching plans</p>
        </Link>
        <Link href="/testo" className="p-4 rounded-2xl bg-card border border-border hover:border-sky-500/50 transition space-y-2">
          <Award className="w-6 h-6 text-sky-400" />
          <h3 className="font-bold text-sm text-foreground">TestO CBT Mock Exams</h3>
          <p className="text-xs text-muted-foreground">Timed NEET, JEE, TNPSC, UPSC &amp; Board tests</p>
        </Link>
        <Link href="/admissions" className="p-4 rounded-2xl bg-card border border-border hover:border-amber-500/50 transition space-y-2">
          <Compass className="w-6 h-6 text-amber-400" />
          <h3 className="font-bold text-sm text-foreground">Admissions &amp; Cutoffs</h3>
          <p className="text-xs text-muted-foreground">TNEA, NEET counselling, college ranks &amp; scholarships</p>
        </Link>
        <Link href="/sia" className="p-4 rounded-2xl bg-card border border-border hover:border-indigo-500/50 transition space-y-2">
          <Bot className="w-6 h-6 text-indigo-400" />
          <h3 className="font-bold text-sm text-foreground">AI Tutor &amp; Advisor</h3>
          <p className="text-xs text-muted-foreground">Photo, voice &amp; text doubt solving in EN &amp; தமிழ்</p>
        </Link>
      </div>

      {/* Daily Guided Checklist */}
      {steps.length > 0 && (
        <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
          <h2 className="text-sm font-extrabold text-foreground">Today&apos;s Guided Study Mission</h2>
          <div className="space-y-2">
            {steps.map((s) => (
              <Link
                key={s.key}
                href={routeForTarget(s.target_view)}
                className="flex items-center justify-between gap-3 p-3 rounded-xl bg-background/60 border border-border/70 hover:border-primary/40 transition"
              >
                <div className="flex items-center gap-3 min-w-0">
                  {s.completed ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <Circle className="w-4 h-4 text-sky-400 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground truncate">
                      Step {s.step_number}: {s.title}
                    </p>
                    <p className="text-[11px] text-muted-foreground truncate">{s.subtitle}</p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
              </Link>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
