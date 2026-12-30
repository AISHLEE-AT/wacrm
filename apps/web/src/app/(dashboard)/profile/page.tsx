'use client';

import React, { Suspense, useState, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { motion } from 'framer-motion';
import {
  ShieldCheck,
  Award,
  Sparkles,
  QrCode,
  Phone,
  LogOut,
  CheckCircle2,
  KeyRound,
  Lock,
  Palette,
  Edit3,
  Check,
  X,
  User as UserIcon,
  GraduationCap,
  Users,
  BookOpen,
  Compass,
  MapPin,
  Loader2,
  ArrowRight,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import { SecurityPanel } from '@/components/settings/security-panel';
import { AppearancePanel } from '@/components/settings/appearance-panel';

type ProfileTab = 'account' | 'digital_id' | 'crm_security' | 'crm_appearance';

interface EduCategory {
  key: string;
  roleId: 'student' | 'parent' | 'educator' | 'counselor' | 'admin';
  label: string;
  badge: string;
  desc: string;
  path: string;
  specialField?: { key: string; label: string; placeholder: string };
}

const USER_CATEGORIES: EduCategory[] = [
  {
    key: 'Student',
    roleId: 'student',
    label: 'Student / Youth (Ages 3–25)',
    badge: '🎓 TutO & Exams',
    desc: 'LKG–Class 12, College, NEET/JEE, TNPSC/UPSC & Daily 300×8 lessons',
    path: '/tuto',
    specialField: { key: 'exam_track', label: 'Class / Target Exam', placeholder: 'e.g. Class 10, NEET 2027, B.E CSE, TNPSC Group 2' },
  },
  {
    key: 'Parent',
    roleId: 'parent',
    label: 'Parent / Guardian',
    badge: '👨‍👩‍👧 Family Learning',
    desc: 'Track child daily attendance, test scores & age 3–25 admissions',
    path: '/dashboard',
    specialField: { key: 'child_stage', label: 'Child Stage / Class', placeholder: 'e.g. LKG, Class 5, Class 12' },
  },
  {
    key: 'Teacher',
    roleId: 'educator',
    label: 'Teacher / Coaching Mentor',
    badge: '📚 Coach Hub',
    desc: 'Teach batches, assign daily practice & track learner mastery',
    path: '/tuto',
    specialField: { key: 'teaching_subject', label: 'Primary Subject / Stream', placeholder: 'e.g. Mathematics, Physics, NEET Biology' },
  },
  {
    key: 'Counselor',
    roleId: 'counselor',
    label: 'Admissions Counselor',
    badge: '🧭 Admissions',
    desc: 'College cutoff analysis (TNEA / NEET / JoSAA) & scholarship guidance',
    path: '/admissions',
    specialField: { key: 'counseling_focus', label: 'Counseling Focus', placeholder: 'e.g. Engineering TNEA, Medical NEET, Abroad' },
  },
];

function mapCategoryToCanonicalRole(catKey: string): string {
  const k = (catKey || '').toLowerCase();
  if (k === 'admin') return 'admin';
  if (k === 'parent' || k === 'family') return 'parent';
  if (k === 'teacher' || k === 'educator') return 'educator';
  if (k === 'counselor' || k === 'advisor') return 'counselor';
  return 'student';
}

function getEduBadgeIcon(key: string) {
  switch (key) {
    case 'Parent':
      return Users;
    case 'Teacher':
      return BookOpen;
    case 'Counselor':
      return Compass;
    default:
      return GraduationCap;
  }
}

export default function UnifiedProfilePage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-[60vh] items-center justify-center">
          <Loader2 className="h-8 w-8 animate-spin text-emerald-500" />
        </div>
      }
    >
      <ProfilePageInner />
    </Suspense>
  );
}

function ProfilePageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = createClient();
  const { user, profile: authProfile, refreshProfile } = useAuth();

  const initialTabParam = searchParams.get('tab') as ProfileTab | null;
  const [activeTab, setActiveTab] = useState<ProfileTab>(
    initialTabParam && ['account', 'digital_id', 'crm_security', 'crm_appearance'].includes(initialTabParam)
      ? initialTabParam
      : 'account',
  );

  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [isEditingName, setIsEditingName] = useState(false);
  const [editNameVal, setEditNameVal] = useState('');
  const [locationText, setLocationText] = useState('');
  const [pincodeVal, setPincodeVal] = useState('');
  const [isEditingLocation, setIsEditingLocation] = useState(false);
  const [editLocationVal, setEditLocationVal] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [role, setRole] = useState('Student');
  const [isAdmin, setIsAdmin] = useState(false);
  const [roleSwitching, setRoleSwitching] = useState(false);
  const [specialModalCat, setSpecialModalCat] = useState<EduCategory | null>(null);
  const [specialInputVal, setSpecialInputVal] = useState('');
  const [examTrack, setExamTrack] = useState('');

  const [userGeminiKey, setUserGeminiKey] = useState('');
  const [isSavingGemini, setIsSavingGemini] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ text: string; type: 'ok' | 'err' } | null>(null);

  const showToast = (text: string, type: 'ok' | 'err' = 'ok') => {
    setToastMsg({ text, type });
    setTimeout(() => setToastMsg(null), 4000);
  };

  useEffect(() => {
    const tabParam = searchParams.get('tab') as ProfileTab | null;
    if (tabParam && ['account', 'digital_id', 'crm_security', 'crm_appearance'].includes(tabParam)) {
      setActiveTab(tabParam);
    }
  }, [searchParams]);

  useEffect(() => {
    if (authProfile) {
      if (authProfile.full_name && !fullName) setFullName(authProfile.full_name);
      if ((authProfile as any).avatar_url && !avatarUrl) setAvatarUrl((authProfile as any).avatar_url);
      if ((authProfile as any).location && !locationText) setLocationText((authProfile as any).location);
      if ((authProfile as any).pincode && !pincodeVal) setPincodeVal((authProfile as any).pincode);
      if ((authProfile as any).main_category && role === 'Student') {
        const cat = String((authProfile as any).main_category);
        if (USER_CATEGORIES.some((c) => c.key === cat)) setRole(cat);
      }
    }
  }, [authProfile]);

  useEffect(() => {
    let mounted = true;
    const loadProfile = async () => {
      try {
        const lsPhone = typeof window !== 'undefined' ? (localStorage.getItem('user-phone') || '') : '';
        const lsRole = typeof window !== 'undefined' ? (localStorage.getItem('aisology-role') || localStorage.getItem('supro-role') || '') : '';
        const lsName = typeof window !== 'undefined' ? (localStorage.getItem('aisology-name') || localStorage.getItem('supro-name') || '') : '';
        const lsTrack = typeof window !== 'undefined' ? (localStorage.getItem('aisology-edu-track') || '') : '';
        const lsGemini = typeof window !== 'undefined' ? (localStorage.getItem('user_gemini_api_key') || '') : '';

        if (lsTrack && mounted) setExamTrack(lsTrack);
        if (lsGemini && mounted) setUserGeminiKey(lsGemini);
        if (lsName && mounted) setFullName(lsName);
        if (lsRole && USER_CATEGORIES.some((c) => c.key === lsRole) && mounted) setRole(lsRole);

        let cleanPhone = lsPhone.replace(/\D/g, '').slice(-10);
        if (!cleanPhone && user?.phone) cleanPhone = user.phone.replace(/\D/g, '').slice(-10);

        const meRes = await fetch('/api/auth/me', { credentials: 'include' }).catch(() => null);
        if (meRes && meRes.ok && mounted) {
          const meData = await meRes.json().catch(() => null);
          const p = meData?.profile || {};
          const u = meData?.user || {};
          if (p.phone || u.phone) {
            cleanPhone = String(p.phone || u.phone).replace(/\D/g, '').slice(-10);
            if (cleanPhone && typeof window !== 'undefined') localStorage.setItem('user-phone', cleanPhone);
          }
          if (p.full_name) setFullName(p.full_name);
          if (p.avatar_url) setAvatarUrl(p.avatar_url);
          if (p.location) setLocationText(p.location);
          if (p.pincode) setPincodeVal(p.pincode);
          if (p.gemini_api_key) setUserGeminiKey(p.gemini_api_key);
          if (p.role === 'admin' || meData?.is_admin) setIsAdmin(true);
          const cat = p.main_category || '';
          if (USER_CATEGORIES.some((c) => c.key === cat)) setRole(cat);
          if (p.onboarding_data?.exam_track || p.onboarding_data?.teaching_subject) {
            setExamTrack(p.onboarding_data.exam_track || p.onboarding_data.teaching_subject);
          }
        }

        if (cleanPhone && mounted) {
          setPhone(cleanPhone);
          if (cleanPhone === '6381029380') setIsAdmin(true);
          const checkRes = await fetch(`/api/auth/check?phone=${cleanPhone}`).catch(() => null);
          if (checkRes && checkRes.ok && mounted) {
            const d = await checkRes.json().catch(() => ({}));
            if (d.full_name && !fullName) setFullName(d.full_name);
            if (d.location && !locationText) setLocationText(d.location);
            if (d.pincode && !pincodeVal) setPincodeVal(d.pincode);
            if (d.gemini_api_key && !userGeminiKey) setUserGeminiKey(d.gemini_api_key);
            if (d.role === 'admin') setIsAdmin(true);
          }
        }
      } catch {}
    };

    loadProfile();
    return () => {
      mounted = false;
    };
  }, [user]);

  const applyCategorySwitch = async (cat: EduCategory, extraTrack?: string) => {
    setRoleSwitching(true);
    setRole(cat.key);
    try {
      const savedTrack = (extraTrack || examTrack || '').trim();
      if (savedTrack && typeof window !== 'undefined') {
        setExamTrack(savedTrack);
        localStorage.setItem('aisology-edu-track', savedTrack);
      }
      if (typeof window !== 'undefined') {
        localStorage.setItem('aisology-role', cat.key);
        localStorage.setItem('supro-role', cat.key);
        localStorage.setItem('fago_active_role', cat.key);
        document.cookie = `fago_active_role=${encodeURIComponent(cat.key)}; path=/; max-age=${30 * 86400}; SameSite=Lax`;
      }

      const res = await fetch('/api/auth/mode/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          role: mapCategoryToCanonicalRole(cat.key),
          target_role: cat.roleId,
          main_category: cat.key,
          default_module: cat.path,
          ...(cat.specialField && savedTrack ? { [cat.specialField.key]: savedTrack } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        await refreshProfile?.();
        showToast(`Switched mode to ${cat.label} — profile details reused.`);
        router.push(cat.path);
      } else if (data?.needs_extra_input && cat.specialField) {
        setSpecialModalCat(cat);
      } else {
        showToast(data?.error || `Activated ${cat.label}`);
      }
    } catch {
      showToast('Failed to switch mode. Check network and retry.', 'err');
    } finally {
      setRoleSwitching(false);
    }
  };

  const handleSelectCategory = (cat: EduCategory) => {
    // Registered users never re-enter profile/location/PIN when switching modes;
    // only ask a single optional mode-specific academic focus if not yet set.
    if (cat.specialField && !examTrack.trim() && cat.key !== role) {
      setSpecialInputVal('');
      setSpecialModalCat(cat);
      return;
    }
    applyCategorySwitch(cat);
  };

  const handleSaveName = async () => {
    const clean = editNameVal.trim();
    if (!clean) return;
    try {
      const res = await fetch('/api/profile/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ phone, full_name: clean }),
      });
      if (!res.ok) throw new Error('Update failed');
      setFullName(clean);
      setIsEditingName(false);
      if (typeof window !== 'undefined') {
        localStorage.setItem('aisology-name', clean);
        localStorage.setItem('supro-name', clean);
      }
      await refreshProfile?.();
      showToast('Name updated cleanly.');
    } catch {
      showToast('Could not update name right now.', 'err');
    }
  };

  const handleSaveLocation = async () => {
    const clean = editLocationVal.trim();
    if (!clean) return;
    try {
      const res = await fetch('/api/profile/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ phone, location: clean, pincode: pincodeVal }),
      });
      if (!res.ok) throw new Error('Location update failed');
      setLocationText(clean);
      setIsEditingLocation(false);
      await refreshProfile?.();
      showToast('Location updated.');
    } catch {
      showToast('Could not save location right now.', 'err');
    }
  };

  const handleSaveGeminiKey = async () => {
    setIsSavingGemini(true);
    try {
      const cleanKey = userGeminiKey.trim();
      await fetch('/api/profile/update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ phone, gemini_api_key: cleanKey }),
      });
      if (typeof window !== 'undefined') {
        if (cleanKey) localStorage.setItem('user_gemini_api_key', cleanKey);
        else localStorage.removeItem('user_gemini_api_key');
      }
      showToast(cleanKey ? 'Personal Gemini AI Tutor key saved.' : 'Gemini key cleared (using AISOLOGY shared AI quota).');
    } catch {
      showToast('Failed to save Gemini key.', 'err');
    } finally {
      setIsSavingGemini(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => null);
      await supabase.auth.signOut().catch(() => null);
      if (typeof window !== 'undefined') {
        localStorage.removeItem('sb-access-token');
        localStorage.removeItem('sb-refresh-token');
      }
    } finally {
      router.replace('/login');
    }
  };

  const currentCat = USER_CATEGORIES.find((c) => c.key === role) || USER_CATEGORIES[0];

  const tabs: { id: ProfileTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'account', label: 'Learner Profile & Mode', icon: UserIcon },
    { id: 'digital_id', label: 'AISOLOGY Member Pass', icon: QrCode },
    { id: 'crm_security', label: 'PIN & Security', icon: Lock },
    { id: 'crm_appearance', label: 'Theme & Appearance', icon: Palette },
  ];

  return (
    <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 space-y-6">
      {toastMsg && (
        <div
          className={`fixed bottom-24 right-5 z-50 rounded-2xl px-4 py-3 text-xs font-bold shadow-xl border ${
            toastMsg.type === 'ok'
              ? 'bg-emerald-950/95 border-emerald-500/40 text-emerald-200'
              : 'bg-red-950/95 border-red-500/40 text-red-200'
          }`}
        >
          {toastMsg.text}
        </div>
      )}

      {specialModalCat && specialModalCat.specialField && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-emerald-500/30 bg-[#0F172A] p-6 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                  Mode-Specific Academic Input Only
                </span>
                <h3 className="text-lg font-extrabold text-white mt-0.5">
                  Switching to {specialModalCat.label}
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Your name, mobile &amp; location are preserved. Optionally set {specialModalCat.specialField.label.toLowerCase()}:
                </p>
              </div>
              <button
                onClick={() => setSpecialModalCat(null)}
                className="rounded-lg p-1 text-slate-400 hover:text-white"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="text-xs font-bold text-slate-300 block mb-1.5">
                {specialModalCat.specialField.label}
              </label>
              <input
                value={specialInputVal}
                onChange={(e) => setSpecialInputVal(e.target.value)}
                placeholder={specialModalCat.specialField.placeholder}
                className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => {
                  const cat = specialModalCat;
                  setSpecialModalCat(null);
                  applyCategorySwitch(cat);
                }}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300"
              >
                Skip &amp; Switch
              </button>
              <button
                onClick={() => {
                  const cat = specialModalCat;
                  const val = specialInputVal;
                  setSpecialModalCat(null);
                  applyCategorySwitch(cat, val);
                }}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white inline-flex items-center gap-1.5"
              >
                Save &amp; Open <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-3xl border border-emerald-500/20 bg-gradient-to-br from-[#0F172A] to-emerald-950/20 p-5">
        <div className="flex items-center gap-4">
          <div className="h-14 w-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center overflow-hidden shrink-0">
            {avatarUrl ? (
              <img src={avatarUrl} alt={fullName || 'Learner'} className="h-full w-full object-cover" />
            ) : (
              <GraduationCap className="h-7 w-7 text-emerald-400" />
            )}
          </div>
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h1 className="text-xl font-black text-white">{fullName || 'AISOLOGY Learner'}</h1>
              <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                {currentCat.badge}
              </span>
              {isAdmin && (
                <span className="rounded-full bg-amber-500/15 border border-amber-500/30 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                  Admin
                </span>
              )}
            </div>
            <p className="text-xs text-slate-400 mt-1 flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-emerald-400" /> {phone ? `+91 ${phone}` : 'Verified Member'}
              </span>
              {locationText && (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-cyan-400" /> {locationText}
                </span>
              )}
              {examTrack && (
                <span className="inline-flex items-center gap-1 text-emerald-300">
                  <Sparkles className="w-3.5 h-3.5" /> {examTrack}
                </span>
              )}
            </p>
          </div>
        </div>

        <button
          onClick={handleSignOut}
          className="self-start sm:self-center inline-flex items-center gap-1.5 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs font-bold text-red-300 hover:bg-red-500/20"
        >
          <LogOut className="w-3.5 h-3.5" /> Sign Out
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              onClick={() => setActiveTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition ${
                active
                  ? 'bg-emerald-500 text-slate-950 shadow-lg shadow-emerald-500/20'
                  : 'bg-slate-900 border border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'account' && (
        <motion.div initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="space-y-6">
          {/* Core Identity & Location Edit */}
          <div className="rounded-3xl border border-slate-800 bg-[#0F172A] p-5 space-y-4">
            <h2 className="text-sm font-black uppercase tracking-wider text-slate-300">
              Official Identity &amp; Study Profile
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase text-slate-400">Official Full Name</span>
                  {!isEditingName && (
                    <button
                      onClick={() => {
                        setEditNameVal(fullName);
                        setIsEditingName(true);
                      }}
                      className="text-xs font-bold text-emerald-400 inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" /> Edit
                    </button>
                  )}
                </div>
                {isEditingName ? (
                  <div className="flex gap-2">
                    <input
                      value={editNameVal}
                      onChange={(e) => setEditNameVal(e.target.value)}
                      className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white outline-none focus:border-emerald-500"
                    />
                    <button onClick={handleSaveName} className="rounded-xl bg-emerald-600 px-3 text-white">
                      <Check className="w-4 h-4" />
                    </button>
                    <button onClick={() => setIsEditingName(false)} className="rounded-xl bg-slate-800 px-3 text-slate-400">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <p className="text-sm font-bold text-white">{fullName || 'Not set'}</p>
                )}
              </div>

              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase text-slate-400">City / Pincode (Local Consultancy)</span>
                  {!isEditingLocation && (
                    <button
                      onClick={() => {
                        setEditLocationVal(locationText);
                        setIsEditingLocation(true);
                      }}
                      className="text-xs font-bold text-emerald-400 inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3 h-3" /> Edit
                    </button>
                  )}
                </div>
                {isEditingLocation ? (
                  <div className="flex gap-2">
                    <input
                      value={editLocationVal}
                      onChange={(e) => setEditLocationVal(e.target.value)}
                      placeholder="District / Taluk / City"
                      className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm text-white outline-none focus:border-emerald-500"
                    />
                    <button onClick={handleSaveLocation} className="rounded-xl bg-emerald-600 px-3 text-white">
                      <Check className="w-4 h-4" />
                    </button>
                    <button onClick={() => setIsEditingLocation(false)} className="rounded-xl bg-slate-800 px-3 text-slate-400">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ) : (
                  <p className="text-sm font-bold text-white">
                    {locationText || 'Tamil Nadu / India'} {pincodeVal ? `(${pincodeVal})` : ''}
                  </p>
                )}
              </div>
            </div>

            {/* Personal Gemini Key */}
            <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase text-slate-400 flex items-center gap-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-amber-400" /> Personal Gemini AI Tutor Key (Optional)
                </span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="password"
                  value={userGeminiKey}
                  onChange={(e) => setUserGeminiKey(e.target.value)}
                  placeholder="AIza... (optional — AISOLOGY default AI Tutor works out of the box)"
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white outline-none focus:border-emerald-500"
                />
                <button
                  onClick={handleSaveGeminiKey}
                  disabled={isSavingGemini}
                  className="rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 px-4 py-2 text-xs font-bold text-emerald-300"
                >
                  {isSavingGemini ? 'Saving...' : 'Save Key'}
                </button>
              </div>
            </div>
          </div>

          {/* Instant Education Mode Switch (Reuses saved profile, no onboarding repeat) */}
          <div className="rounded-3xl border border-slate-800 bg-[#0F172A] p-5 space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className="text-sm font-black uppercase tracking-wider text-white">
                  Instant Mode Switch (Ages 3–25 Education &amp; Counseling)
                </h2>
                <p className="text-xs text-slate-400">
                  Switch role directly without repeating onboarding — your verified phone, name &amp; city stay intact.
                </p>
              </div>
              {roleSwitching && <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {USER_CATEGORIES.map((cat) => {
                const Icon = getEduBadgeIcon(cat.key);
                const selected = role === cat.key;
                return (
                  <button
                    key={cat.key}
                    disabled={roleSwitching}
                    onClick={() => handleSelectCategory(cat)}
                    className={`rounded-2xl border p-4 text-left transition ${
                      selected
                        ? 'border-emerald-500 bg-emerald-500/10'
                        : 'border-slate-800 bg-slate-900/60 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <span className="inline-flex items-center gap-2 font-bold text-sm text-white">
                        <Icon className="w-4 h-4 text-emerald-400" />
                        {cat.label}
                      </span>
                      {selected && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                    </div>
                    <p className="text-[11px] text-slate-400">{cat.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>
        </motion.div>
      )}

      {activeTab === 'digital_id' && (
        <div className="rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-[#0F172A] via-slate-900 to-emerald-950/30 p-6 max-w-lg space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-widest text-emerald-400">
                AISOLOGY OFFICIAL PASS
              </span>
              <h3 className="text-xl font-black text-white mt-0.5">{fullName || 'AISOLOGY Learner'}</h3>
              <p className="text-xs text-slate-400">{currentCat.badge} · Ages 3–25 Learning &amp; Admissions</p>
            </div>
            <Award className="w-9 h-9 text-amber-400" />
          </div>
          <div className="rounded-2xl bg-slate-950/80 border border-slate-800 p-4 text-xs space-y-1.5 text-slate-300">
            <div>
              <strong className="text-slate-400">Member ID:</strong> @{phone || 'verified'}
            </div>
            <div>
              <strong className="text-slate-400">Primary Track:</strong> {examTrack || 'Daily 300×8 / Admissions'}
            </div>
            <div>
              <strong className="text-slate-400">Center / City:</strong> {locationText || 'India'} {pincodeVal ? `· ${pincodeVal}` : ''}
            </div>
          </div>
          <div className="flex items-center gap-2 text-xs text-emerald-400 font-semibold">
            <ShieldCheck className="w-4 h-4" /> Single Account Verified across Web &amp; Flutter App
          </div>
        </div>
      )}

      {activeTab === 'crm_security' && <SecurityPanel />}
      {activeTab === 'crm_appearance' && <AppearancePanel />}
    </div>
  );
}
