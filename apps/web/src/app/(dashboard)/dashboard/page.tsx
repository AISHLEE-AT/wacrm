'use client';

import { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import {
  GraduationCap,
  Award,
  Bot,
  Pencil,
  RefreshCw,
  ShieldCheck,
  MapPin,
  Phone,
  Sparkles,
  MessageCircle,
  Send,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useAppLang } from '@/lib/use-app-lang';

export default function EducationDashboardPage() {
  const { user, profile } = useAuth();
  const { isTa } = useAppLang();
  const [hubInfo, setHubInfo] = useState<any>(null);

  const resolvePhone = useCallback(() => {
    const raw =
      user?.phone ||
      (profile as any)?.phone ||
      (profile as any)?.whatsapp ||
      (typeof window !== 'undefined'
        ? localStorage.getItem('user-phone') || localStorage.getItem('supro_phone') || ''
        : '');
    return String(raw).replace(/\D/g, '').slice(-10);
  }, [user, profile]);

  useEffect(() => {
    const phone = resolvePhone();
    if (phone.length < 10) return;
    fetch(`https://api.aisology.win/api/family/hub?phone=${encodeURIComponent(phone)}`, {
      cache: 'no-store',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setHubInfo(data);
      })
      .catch(() => {});
  }, [resolvePhone]);

  const prof = hubInfo?.profile || profile || {};
  const geo = hubInfo?.geo || {};
  const phone = resolvePhone();
  const avatarUrl = prof.avatar_url || '/logo.png';
  const fullName = prof.full_name || 'AISOLOGY Learner';
  const locationText =
    geo?.district && geo?.pincode
      ? `${geo.district} (${geo.pincode})`
      : prof.district && prof.pincode
        ? `${prof.district} (${prof.pincode})`
        : prof.location || 'Tamil Nadu, India';
  const rawRole = String(
    hubInfo?.effective_role_id || prof.main_category || prof.category || 'Learner'
  );
  const roleKey = rawRole.toLowerCase();
  const roleLabel = isTa
    ? roleKey.includes('parent')
      ? 'பெற்றோர் / பாதுகாவலர்'
      : roleKey.includes('educator') || roleKey.includes('teacher')
        ? 'ஆசிரியர் / பயிற்சியாளர்'
        : roleKey.includes('counselor')
          ? 'சேர்க்கை ஆலோசகர்'
          : roleKey.includes('admin')
            ? 'நிர்வாகி'
            : 'மாணவர்'
    : roleKey.includes('parent')
      ? 'Parent / Guardian'
      : roleKey.includes('educator') || roleKey.includes('teacher')
        ? 'Educator / Coach'
        : roleKey.includes('counselor')
          ? 'Admission Counselor'
          : roleKey.includes('admin')
            ? 'Admin'
            : 'Learner';
  const isAdmin =
    String(prof.role || '').toLowerCase() === 'admin' || phone.endsWith('6381029380');

  return (
    <div className="max-w-4xl mx-auto min-h-[calc(100vh-14rem)] flex flex-col justify-between gap-8 py-4">
      {/* 1. App Logo, Brand Name & Official Tagline */}
      <div className="flex flex-col items-center text-center gap-3 pt-2">
        <div className="w-16 h-16 rounded-2xl bg-[#0A0F1E] border border-emerald-500/40 shadow-[0_0_28px_rgba(16,185,129,0.22)] overflow-hidden p-1.5">
          <img
            src="https://cdn.aisology.win/logo.png"
            alt="AISOLOGY Logo"
            className="w-full h-full object-cover rounded-xl"
          />
        </div>
        <div>
          <h1 className="text-3xl font-black tracking-tight text-foreground">AISOLOGY</h1>
          <p className="text-xs font-bold tracking-widest uppercase text-emerald-400 mt-1">
            The Study of Super-Intelligence
          </p>
        </div>
      </div>

      {/* 2. Profile Area: Photo, Profile Name & Edit Options */}
      <div className="w-full max-w-lg mx-auto bg-card/90 border border-emerald-500/30 rounded-3xl p-6 shadow-xl flex flex-col items-center text-center gap-4">
        <div className="w-24 h-24 rounded-full p-1 bg-gradient-to-br from-emerald-400 to-sky-500 shadow-lg">
          <img
            src={avatarUrl}
            alt={fullName}
            className="w-full h-full rounded-full object-cover bg-[#0A0F1E]"
          />
        </div>

        <div className="space-y-1.5">
          <h2 className="text-xl font-extrabold text-foreground">{fullName}</h2>
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-muted-foreground">
            {phone ? (
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3 h-3 text-emerald-400" /> +91 {phone}
              </span>
            ) : null}
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3 h-3 text-sky-400" /> {locationText}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <Sparkles className="w-3 h-3" /> {roleLabel}
          </span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2 w-full">
          <Link
            href="/profile"
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 transition"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>{isTa ? 'சுயவிவரம் & புகைப்படம்' : 'Edit Profile & Photo'}</span>
          </Link>
          <Link
            href="/onboarding"
            className="px-4 py-2.5 rounded-xl bg-muted hover:bg-muted/80 border border-border text-foreground font-bold text-xs flex items-center gap-1.5 transition"
          >
            <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
            <span>{isTa ? 'நிலை மாற்று' : 'Switch Mode'}</span>
          </Link>
          {isAdmin ? (
            <Link
              href="/admin/tuto"
              className="px-3.5 py-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-300 font-bold text-xs flex items-center gap-1.5 transition"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isTa ? 'நிர்வாகம்' : 'Admin'}</span>
            </Link>
          ) : null}
        </div>

        {/* Instant WhatsApp & Telegram Helper Buttons */}
        <div className="flex flex-wrap items-center justify-center gap-2.5 pt-3 border-t border-border/60 w-full">
          <a
            href="https://wa.me/916381029380?text=Hi%20AISOLOGY%20Helper%2C%20I%20need%20study%20%26%20admissions%20help."
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-bold text-xs flex items-center gap-1.5 transition"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>{isTa ? 'வாட்ஸ்அப் உதவி' : 'WhatsApp Helper'}</span>
          </a>
          <a
            href={
              phone.length === 10
                ? `https://t.me/Aishleetech_bot?start=link_${phone}`
                : 'https://t.me/Aishleetech_bot'
            }
            target="_blank"
            rel="noopener noreferrer"
            className="px-4 py-2 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-bold text-xs flex items-center gap-1.5 transition"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isTa ? 'டெலிகிராம் உதவி' : 'Telegram Helper'}</span>
          </a>
        </div>
      </div>

      {/* 3. Bottom Branding App Sections */}
      <div className="space-y-3 pt-2">
        <p className="text-[11px] font-black uppercase tracking-widest text-center bg-gradient-to-r from-emerald-400 via-sky-400 to-purple-400 bg-clip-text text-transparent">
          {isTa
            ? 'AISOLOGY — கற்று, பயிற்சி செய்து உயர்ந்திட'
            : 'Explore AISOLOGY · Study, Practice & Grow'}
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Link
            href="/tuto"
            className="p-4 rounded-2xl bg-gradient-to-br from-emerald-500/20 via-emerald-500/5 to-card border border-emerald-500/45 hover:border-emerald-400 transition flex items-center gap-3.5 shadow-sm"
          >
            <GraduationCap className="w-6 h-6 text-emerald-400 shrink-0" />
            <div className="min-w-0">
              <p className="font-bold text-sm text-emerald-300 truncate">
                {isTa ? 'TutO ஸ்மார்ட் பாடங்கள்' : 'TutO Smart Courses'}
              </p>
              <p className="text-xs text-slate-300 truncate">
                {isTa ? 'பள்ளி, கல்லூரி & நுழைவுத் தேர்வுப் பயிற்சி' : 'LKG–12, College & Entrance Prep'}
              </p>
            </div>
          </Link>
          <Link
            href="/testo"
            className="p-4 rounded-2xl bg-gradient-to-br from-sky-500/20 via-sky-500/5 to-card border border-sky-500/45 hover:border-sky-400 transition flex items-center gap-3.5 shadow-sm"
          >
            <Award className="w-6 h-6 text-sky-400 shrink-0" />
            <div className="min-w-0">
              <p className="font-bold text-sm text-sky-300 truncate">
                {isTa ? 'TestO தேர்வு ஆய்வகம்' : 'TestO Exam Lab'}
              </p>
              <p className="text-xs text-slate-300 truncate">
                {isTa ? 'NEET, JEE, TNPSC & பொதுத் தேர்வு' : 'Mock Tests: NEET, JEE, TNPSC & Boards'}
              </p>
            </div>
          </Link>
          <Link
            href="/sia"
            className="p-4 rounded-2xl bg-gradient-to-br from-purple-500/20 via-purple-500/5 to-card border border-purple-500/45 hover:border-purple-400 transition flex items-center gap-3.5 shadow-sm"
          >
            <Bot className="w-6 h-6 text-purple-400 shrink-0" />
            <div className="min-w-0">
              <p className="font-bold text-sm text-purple-300 truncate">
                {isTa ? 'SIA AI ஆசிரியர்' : 'SIA AI Tutor'}
              </p>
              <p className="text-xs text-slate-300 truncate">
                {isTa ? 'உடனடி சந்தேகங்கள் & புகைப்படத் தீர்வு' : 'Instant Doubts & Snap-to-Solve'}
              </p>
            </div>
          </Link>
        </div>
      </div>
    </div>
  );
}

