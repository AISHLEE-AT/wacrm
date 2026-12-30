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
  Users,
  BookOpen,
  Layers,
  Eye,
  Compass,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';
import { useAppLang } from '@/lib/use-app-lang';

export default function EducationDashboardPage() {
  const { user, profile } = useAuth();
  const { isTa } = useAppLang();
  const [hubInfo, setHubInfo] = useState<any>(null);
  const [previewStudent, setPreviewStudent] = useState(false);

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
    hubInfo?.is_admin === true ||
    String(prof.role || '').toLowerCase() === 'admin' ||
    roleKey.includes('admin') ||
    phone.endsWith('6381029380') ||
    phone.endsWith('9486335870');
  const activeRoleKey = isAdmin && previewStudent ? 'student' : roleKey;

  const roleCards = (() => {
    if (activeRoleKey.includes('parent')) {
      return [
        {
          href: '/tuto',
          icon: GraduationCap,
          color: 'emerald',
          img: '/images/aisology/vis_tuto_study.jpg',
          title: isTa ? 'குழந்தையின் TutO பாடங்கள்' : 'TutO Daily Study',
          desc: isTa ? 'தினசரி படிப்பு & வீடியோ பாடங்கள்' : 'Monitor Child Daily 8-Hour Lessons',
        },
        {
          href: '/testo',
          icon: Award,
          color: 'sky',
          img: '/images/aisology/vis_testo_exam.jpg',
          title: isTa ? 'தேர்வு மதிப்பெண் & அறிக்கை' : 'Family Progress Report',
          desc: isTa ? 'மதிப்பெண், தவறுகள் & வாராந்திர அறிக்கை' : 'Check Marks, Mistakes & Progress',
        },
        {
          href: '/admissions',
          icon: Compass,
          color: 'amber',
          img: '/images/aisology/vis_admito_pathways.jpg',
          title: isTa ? 'AdmitO சேர்க்கை வழிகாட்டி' : 'AdmitO Admission Guide',
          desc: isTa ? 'பள்ளி (CBSE/IB), கல்லூரி, SWOT & வெளிநாடு' : 'Schools (CBSE/IB), Colleges, SWOT & Abroad',
        },
        {
          href: '/sia',
          icon: Bot,
          color: 'purple',
          img: '/images/aisology/vis_sia_helper.jpg',
          title: isTa ? 'SIA AI உதவி' : 'SIA AI Helper',
          desc: isTa ? 'கடிதங்கள், செய்திகள் & தினசரி உதவி' : 'Letters, News & Daily Help Tools',
        },
      ];
    }
    if (activeRoleKey.includes('educator') || activeRoleKey.includes('teacher')) {
      return [
        {
          href: '/tuto',
          icon: BookOpen,
          color: 'emerald',
          img: '/images/aisology/vis_tuto_study.jpg',
          title: isTa ? 'ஆசிரியர் பாடத் தொகுப்பு' : 'TutO Daily Study',
          desc: isTa ? 'LKG–25 பாடங்கள் & பயிற்சி' : 'Course-Wise Lessons & Teaching Plans',
        },
        {
          href: '/testo',
          icon: Award,
          color: 'sky',
          img: '/images/aisology/vis_testo_exam.jpg',
          title: isTa ? 'TestO தேர்வு & விடைத்தாள்' : 'TestO Mock Tests',
          desc: isTa ? 'பயிற்சித் தேர்வுகள் & OMR மதிப்பீடு' : 'Online Tests & OMR Evaluation',
        },
        {
          href: '/admissions',
          icon: Compass,
          color: 'amber',
          img: '/images/aisology/vis_admito_pathways.jpg',
          title: isTa ? 'AdmitO சேர்க்கை வழிகாட்டி' : 'AdmitO Admission Guide',
          desc: isTa ? 'மாணவர் SWOT, கல்லூரிகள் & வீடியோ' : 'Student SWOT, Colleges & Video Guide',
        },
        {
          href: '/sia',
          icon: Bot,
          color: 'purple',
          img: '/images/aisology/vis_sia_helper.jpg',
          title: isTa ? 'SIA AI உதவி' : 'SIA AI Helper',
          desc: isTa ? 'வினாத்தாள் தயாரிப்பு & PDF சுருக்கம்' : 'Notes, Question Prep & Utility Tools',
        },
      ];
    }
    if (activeRoleKey.includes('counselor')) {
      return [
        {
          href: '/admissions',
          icon: Compass,
          color: 'amber',
          img: '/images/aisology/vis_admito_pathways.jpg',
          title: isTa ? 'AdmitO சேர்க்கை வழிகாட்டி' : 'AdmitO Admission Guide',
          desc: isTa ? 'பள்ளி, கல்லூரி (UG/PG) SWOT & வீடியோ' : 'School (CBSE/IB), UG/PG SWOT & Videos',
        },
        {
          href: '/tuto',
          icon: Layers,
          color: 'emerald',
          img: '/images/aisology/vis_tuto_study.jpg',
          title: isTa ? 'பாடப்பிரிவு வழிகாட்டி' : 'TutO Daily Study',
          desc: isTa ? 'LKG முதல் கல்லூரி & போட்டித் தேர்வுகள்' : 'School, College & Entrance Pathways',
        },
        {
          href: '/testo',
          icon: Award,
          color: 'sky',
          img: '/images/aisology/vis_testo_exam.jpg',
          title: isTa ? 'TestO தேர்வு & கட்-ஆஃப்' : 'TestO Mock Tests',
          desc: isTa ? 'NEET, JEE, TNPSC மதிப்பெண் கணிப்பு' : 'Rank & Score Checks',
        },
        {
          href: '/sia',
          icon: Bot,
          color: 'purple',
          img: '/images/aisology/vis_sia_helper.jpg',
          title: isTa ? 'SIA AI உதவி' : 'SIA AI Helper',
          desc: isTa ? 'சேர்க்கை ஆலோசனை & அதிகாரப்பூர்வ கடிதம்' : 'Counseling AI, Letters & PDF Briefs',
        },
      ];
    }
    return [
      {
        href: '/tuto',
        icon: GraduationCap,
        color: 'emerald',
        img: '/images/aisology/vis_tuto_study.jpg',
        title: isTa ? 'TutO தினசரி பாடம்' : 'TutO Daily Study',
        desc: isTa ? 'பள்ளி, கல்லூரி & தேர்வுப் பாடங்கள்' : 'LKG–12, College & Exam Videos',
      },
      {
        href: '/testo',
        icon: Award,
        color: 'sky',
        img: '/images/aisology/vis_testo_exam.jpg',
        title: isTa ? 'TestO தேர்வு பயிற்சி' : 'TestO Mock Tests',
        desc: isTa ? 'பள்ளி, NEET, JEE & TNPSC மாதிரித் தேர்வு' : 'Daily Tests: School, NEET, JEE & TNPSC',
      },
      {
        href: '/sia',
        icon: Bot,
        color: 'purple',
        img: '/images/aisology/vis_sia_helper.jpg',
        title: isTa ? 'SIA AI உதவி' : 'SIA AI Helper',
        desc: isTa ? 'சந்தேகம், செய்தி, கடிதம் & பால்/பூ கணக்கு' : 'Doubts, News, Letters & Milk/Flower',
      },
      {
        href: '/admissions',
        icon: Compass,
        color: 'amber',
        img: '/images/aisology/vis_admito_pathways.jpg',
        title: isTa ? 'AdmitO சேர்க்கை வழிகாட்டி' : 'AdmitO Admission Guide',
        desc: isTa ? 'படிப்புகள் (CA, Law, ITI, பேஷன்), பள்ளி & PG' : 'Courses (CA, Law, Film, Fashion, ITI, Diploma), Schools & PG',
      },
    ];
  })();

  return (
    <div className="max-w-6xl mx-auto flex flex-col gap-5 py-3">
      {/* 1. Slim Top Greeting Strip (Pro Workspace Header Bar) */}
      <div className="bg-card/90 border border-emerald-500/30 rounded-2xl p-4 sm:px-5 shadow-md flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-full p-0.5 bg-gradient-to-br from-emerald-400 to-sky-500 shrink-0">
            <img
              src={avatarUrl}
              alt={fullName}
              className="w-full h-full rounded-full object-cover bg-[#0A0F1E]"
            />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-foreground truncate">{fullName}</h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                <Sparkles className="w-3 h-3" /> {roleLabel}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground mt-0.5">
              {phone ? (
                <span className="inline-flex items-center gap-1">
                  <Phone className="w-3 h-3 text-emerald-400" /> +91 {phone}
                </span>
              ) : null}
              <span className="inline-flex items-center gap-1">
                <MapPin className="w-3 h-3 text-sky-400" /> {locationText}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/profile"
            className="px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 transition"
          >
            <Pencil className="w-3.5 h-3.5" />
            <span>{isTa ? 'சுயவிவரம்' : 'Edit Profile'}</span>
          </Link>
          <Link
            href="/onboarding"
            className="px-3.5 py-2 rounded-xl bg-muted hover:bg-muted/80 border border-border text-foreground font-bold text-xs flex items-center gap-1.5 transition"
          >
            <RefreshCw className="w-3.5 h-3.5 text-sky-400" />
            <span>{isTa ? 'நிலை மாற்று' : 'Switch Mode'}</span>
          </Link>
          {isAdmin ? (
            <button
              type="button"
              onClick={() => setPreviewStudent((v) => !v)}
              className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-300 font-bold text-xs flex items-center gap-1.5 transition"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>
                {previewStudent
                  ? isTa
                    ? 'நிர்வாக CRM-க்கு திரும்பு'
                    : 'Back to Admin CRM'
                  : isTa
                    ? 'மாணவர் பார்வை'
                    : 'Preview Student'}
              </span>
            </button>
          ) : null}
        </div>
      </div>

      {/* 2. Support Quick Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 bg-card/60 border border-border/70 rounded-2xl px-4 py-2.5">
        <span className="text-xs font-semibold text-muted-foreground">
          {isTa ? 'உடனடி கல்வி & சேர்க்கை உதவி:' : 'Need fast guidance for School, College or Exams?'}
        </span>
        <div className="flex flex-wrap items-center gap-2">
          <a
            href="https://wa.me/916381029380?text=Hi%20AISOLOGY%20Helper%2C%20I%20need%20study%20%26%20admissions%20help."
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-1.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/40 text-emerald-300 font-bold text-xs flex items-center gap-1.5 transition"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>{isTa ? 'வாட்ஸ்அப்' : 'WhatsApp Helper'}</span>
          </a>
          <a
            href={
              phone.length === 10
                ? `https://t.me/Aishleetech_bot?start=link_${phone}`
                : 'https://t.me/Aishleetech_bot'
            }
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-500/40 text-sky-300 font-bold text-xs flex items-center gap-1.5 transition"
          >
            <Send className="w-3.5 h-3.5" />
            <span>{isTa ? 'டெலிகிராம்' : 'Telegram Helper'}</span>
          </a>
        </div>
      </div>

      {/* 3. Role-Based Sections (Admin CRM Command Center OR Student/Parent/Educator/Counselor Modules) */}
      {isAdmin && !previewStudent ? (
        <div className="space-y-3 pt-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <p className="text-[11px] font-black uppercase tracking-widest bg-gradient-to-r from-amber-300 via-emerald-400 to-sky-400 bg-clip-text text-transparent">
              {isTa
                ? 'AISOLOGY நிர்வாக CRM · பாடத்திட்டம், தேர்வு & பயனர் மேலாண்மை'
                : 'AISOLOGY ADMIN CRM · COURSE BUILDER, TEST BUILDER & USER ROLES'}
            </p>
            <Link
              href="/admin"
              className="text-xs font-bold text-amber-300 hover:underline flex items-center gap-1"
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>{isTa ? 'முழு CRM திறக்க →' : 'Open Full CRM →'}</span>
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Link
              href="/admin/tuto"
              className="p-4 rounded-2xl bg-gradient-to-br from-emerald-500/20 via-emerald-500/5 to-card border border-emerald-500/45 hover:border-emerald-400 transition flex items-center gap-3.5 shadow-sm"
            >
              <BookOpen className="w-6 h-6 text-emerald-400 shrink-0" />
              <div className="min-w-0">
                <p className="font-bold text-sm text-emerald-300 truncate">
                  {isTa ? 'TutO பாட உருவாக்கி (Course Builder)' : 'Course Builder (TutO 365×8)'}
                </p>
                <p className="text-xs text-slate-300 truncate">
                  {isTa ? 'LKG–25 பாடங்கள், YouTube & AI உள்ளடக்கம்' : 'Edit daily hourly plans, YouTube & AI notes'}
                </p>
              </div>
            </Link>
            <Link
              href="/admin/tuto"
              className="p-4 rounded-2xl bg-gradient-to-br from-sky-500/20 via-sky-500/5 to-card border border-sky-500/45 hover:border-sky-400 transition flex items-center gap-3.5 shadow-sm"
            >
              <Award className="w-6 h-6 text-sky-400 shrink-0" />
              <div className="min-w-0">
                <p className="font-bold text-sm text-sky-300 truncate">
                  {isTa ? 'TestO தேர்வு உருவாக்கி (Test Builder)' : 'Test Builder (TestO Secure CBT)'}
                </p>
                <p className="text-xs text-slate-300 truncate">
                  {isTa ? 'AI வினாக்கள், தேர்வுத் தொடர் & பாதுகாப்பு' : 'AI CBT exams, test series & proctoring toggles'}
                </p>
              </div>
            </Link>
            <Link
              href="/admin"
              className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/20 via-amber-500/5 to-card border border-amber-500/45 hover:border-amber-400 transition flex items-center gap-3.5 shadow-sm"
            >
              <Users className="w-6 h-6 text-amber-300 shrink-0" />
              <div className="min-w-0">
                <p className="font-bold text-sm text-amber-300 truncate">
                  {isTa ? 'பயனர் & பங்கு மேலாண்மை CRM' : 'User & Role Management CRM'}
                </p>
                <p className="text-xs text-slate-300 truncate">
                  {isTa ? 'மாணவர், பெற்றோர், ஆசிரியர், நிர்வாகி பங்குகள்' : 'Assign Student, Parent, Educator & Staff roles'}
                </p>
              </div>
            </Link>
            <Link
              href="/admin/curriculum"
              className="p-4 rounded-2xl bg-gradient-to-br from-purple-500/20 via-purple-500/5 to-card border border-purple-500/45 hover:border-purple-400 transition flex items-center gap-3.5 shadow-sm"
            >
              <Layers className="w-6 h-6 text-purple-400 shrink-0" />
              <div className="min-w-0">
                <p className="font-bold text-sm text-purple-300 truncate">
                  {isTa ? 'பாடத்திட்டப் பதிவேடு & AI' : 'Curriculum Registry & AI Desk'}
                </p>
                <p className="text-xs text-slate-300 truncate">
                  {isTa ? 'Samacheer, CBSE, NEET & TNPSC விவரங்கள்' : 'Official Samacheer, CBSE & Entrance registry'}
                </p>
              </div>
            </Link>
          </div>
        </div>
      ) : (
        <div className="space-y-3 pt-2">
          <p className="text-[11px] font-black uppercase tracking-widest text-center bg-gradient-to-r from-emerald-400 via-sky-400 to-purple-400 bg-clip-text text-transparent">
            {isTa
              ? `AISOLOGY · ${roleLabel} டாஷ்போர்டு`
              : `Explore AISOLOGY · ${roleLabel} Dashboard`}
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {roleCards.map((card) => {
              const Icon = card.icon;
              const palette =
                card.color === 'emerald'
                  ? 'from-emerald-500/20 via-emerald-500/5 border-emerald-500/45 hover:border-emerald-400 text-emerald-300'
                  : card.color === 'sky'
                    ? 'from-sky-500/20 via-sky-500/5 border-sky-500/45 hover:border-sky-400 text-sky-300'
                    : card.color === 'amber'
                      ? 'from-amber-500/20 via-amber-500/5 border-amber-500/45 hover:border-amber-400 text-amber-300'
                      : 'from-purple-500/20 via-purple-500/5 border-purple-500/45 hover:border-purple-400 text-purple-300';
              const iconColor =
                card.color === 'emerald'
                  ? 'text-emerald-400'
                  : card.color === 'sky'
                    ? 'text-sky-400'
                    : card.color === 'amber'
                      ? 'text-amber-400'
                      : 'text-purple-400';
              return (
                <Link
                  key={card.title}
                  href={card.href}
                  className={`rounded-2xl bg-[#0d1526] bg-gradient-to-b ${palette} border transition flex flex-col shadow-sm overflow-hidden group`}
                >
                  <div className="relative h-28 w-full overflow-hidden bg-[#080d1b]">
                    <img
                      src={card.img}
                      alt={card.title}
                      width={768}
                      height={432}
                      loading="lazy"
                      className="w-full h-full object-cover object-[50%_24%] transition-transform duration-300 group-hover:scale-105"
                    />
                    <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0d1526] via-[#0d1526]/40 to-transparent" />
                  </div>
                  <div className="px-3.5 pb-3.5 pt-0.5 flex items-center gap-3">
                    <Icon className={`w-5 h-5 ${iconColor} shrink-0`} />
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{card.title}</p>
                      <p className="text-xs text-slate-300 truncate">{card.desc}</p>
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

