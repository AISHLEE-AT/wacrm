'use client';

import { useCallback, useEffect, useState } from 'react';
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
  PlayCircle,
  ClipboardList,
  Scale,
  School,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';

const API_BASE = 'https://api.aisology.win';

export default function AdmissionsConsultancyPage() {
  const { user, profile } = useAuth();
  const [tab, setTab] = useState<'form' | 'swot' | 'colleges' | 'scholarships'>('form');
  const [hubData, setHubData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [formState, setFormState] = useState({
    student_name: '',
    stage: 'plus1_plus2',
    current_class: '',
    board: 'TNSB',
    subject_stream: '',
    marks_pct: '',
    entrance_exam: '',
    entrance_score: '',
    english_level: 'basic_school',
    preferred_region: 'tn',
    budget_band: 'govt_aided',
    district: '',
    community: 'BC',
    career_dream: '',
    student_intro_video_url: '',
    first_graduate: false,
  });
  const [savingForm, setSavingForm] = useState(false);
  const [formStatus, setFormStatus] = useState('');

  const [selectedCourseId, setSelectedCourseId] = useState('crs_11_12_pcmb');
  const [swotLoading, setSwotLoading] = useState(false);
  const [swotResult, setSwotResult] = useState<any>(null);
  const [activeYtId, setActiveYtId] = useState('');
  const [activeYtTitle, setActiveYtTitle] = useState('');

  const [stageFilter, setStageFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');
  const [query, setQuery] = useState('');

  const [stream, setStream] = useState<'tnea' | 'neet' | 'tnpsc'>('tnea');
  const [score, setScore] = useState('');
  const [community, setCommunity] = useState('BC');
  const [evalLoading, setEvalLoading] = useState(false);
  const [evalResult, setEvalResult] = useState<any>(null);

  const [scholarships, setScholarships] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);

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

  const loadHub = useCallback(async () => {
    setLoading(true);
    const phone = resolvePhone();
    try {
      const [hubRes, sRes, jRes] = await Promise.allSettled([
        fetch(`${API_BASE}/api/edu/admito/hub?phone=${encodeURIComponent(phone)}`, { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)),
        fetch(`${API_BASE}/api/student/scholarships`).then((r) => (r.ok ? r.json() : null)),
        fetch(`${API_BASE}/api/career/jobs`).then((r) => (r.ok ? r.json() : null)),
      ]);
      if (hubRes.status === 'fulfilled' && hubRes.value) {
        const d = hubRes.value;
        setHubData(d);
        if (d.swot) setSwotResult(d.swot);
        if (d.profile) {
          const p = d.profile;
          setFormState((prev) => ({
            ...prev,
            student_name: p.student_name || prev.student_name,
            stage: p.stage || prev.stage,
            current_class: p.current_class || prev.current_class,
            board: p.board || prev.board,
            subject_stream: p.subject_stream || prev.subject_stream,
            marks_pct: p.marks_pct || prev.marks_pct,
            entrance_exam: p.entrance_exam || prev.entrance_exam,
            entrance_score: p.entrance_score || prev.entrance_score,
            english_level: p.english_level || prev.english_level,
            preferred_region: p.preferred_region || prev.preferred_region,
            budget_band: p.budget_band || prev.budget_band,
            district: p.district || prev.district,
            community: p.community || prev.community,
            career_dream: p.career_dream || p.target_goal || prev.career_dream,
            student_intro_video_url: p.student_intro_video_url || prev.student_intro_video_url,
            first_graduate: Boolean(p.first_graduate),
          }));
        }
        const vids = Array.isArray(d.videos) ? d.videos : [];
        const firstYt = vids.find((v: any) => v.youtube_id);
        if (firstYt) {
          setActiveYtId(firstYt.youtube_id);
          setActiveYtTitle(firstYt.title || '');
        }
      }
      if (sRes.status === 'fulfilled' && sRes.value?.scholarships) setScholarships(sRes.value.scholarships);
      if (jRes.status === 'fulfilled' && jRes.value?.jobs) setAlerts(jRes.value.jobs);
    } finally {
      setLoading(false);
    }
  }, [resolvePhone]);

  useEffect(() => {
    loadHub();
  }, [loadHub]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const phone = resolvePhone();
    if (phone.length < 10) {
      setFormStatus('Please login first so we can save your admission dossier.');
      return;
    }
    setSavingForm(true);
    setFormStatus('');
    try {
      const res = await fetch(`${API_BASE}/api/edu/admito/profile`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone, ...formState, target_goal: formState.career_dream }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not save admission dossier');
      if (data.swot) setSwotResult(data.swot);
      setFormStatus('Saved to database & SWOT ready!');
      setTab('swot');
      await loadHub();
    } catch (err: any) {
      setFormStatus(`Error: ${err?.message || 'Save failed'}`);
    } finally {
      setSavingForm(false);
    }
  };

  const runSwot = async (useAi: boolean, collegeId = '') => {
    setSwotLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/edu/admito/swot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: resolvePhone(),
          target_course_id: selectedCourseId,
          target_college_id: collegeId,
          profile: formState,
          use_ai: useAi,
        }),
      });
      const data = await res.json();
      if (data.swot) setSwotResult(data.swot);
      if (collegeId) setTab('swot');
    } finally {
      setSwotLoading(false);
    }
  };

  const checkCutoff = async (e: React.FormEvent) => {
    e.preventDefault();
    const numScore = Number(score);
    if (!numScore) return;
    setEvalLoading(true);
    try {
      const res = await fetch(`${API_BASE}/api/edu/admito/cutoff`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ stream, score: numScore, community }),
      });
      const data = await res.json();
      setEvalResult(data.evaluation || data);
    } catch {
      setEvalResult({ exam: stream.toUpperCase(), band_recommendation: 'Saved for counselor review.' });
    } finally {
      setEvalLoading(false);
    }
  };

  const institutions = (hubData?.all_institutions || []).filter((c: any) => {
    if (stageFilter !== 'all' && c.stage !== stageFilter) return false;
    if (regionFilter !== 'all' && c.region !== regionFilter) return false;
    if (query.trim() && !`${c.name} ${c.tamil_name} ${c.city} ${c.board}`.toLowerCase().includes(query.trim().toLowerCase())) {
      return false;
    }
    return true;
  });

  const coursesSwot = hubData?.courses_swot || [];
  const videos = hubData?.videos || [];

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 pb-4">
        <div>
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500/15 text-amber-400 border border-amber-500/30">
            <Compass className="w-3 h-3" /> AdmitO · School, UG, PG &amp; Abroad Center
          </span>
          <h1 className="text-2xl font-black text-foreground mt-1">
            AdmitO — School (CBSE/IB), College, SWOT &amp; Counseling Guide
          </h1>
          <p className="text-xs text-muted-foreground">
            Simple bilingual guide for LKG–12 Schools, 11th/12th/UG/PG SWOT Analysis, TN/India Colleges, English &amp; Abroad Study.
          </p>
        </div>
        <Link
          href="/sia"
          className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 transition"
        >
          <Bot className="w-4 h-4" />
          <span>Ask SIA AI Helper</span>
        </Link>
      </div>

      {/* 4 Clean Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('form')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${tab === 'form' ? 'bg-emerald-500 text-slate-950' : 'bg-card border border-border text-foreground'}`}
        >
          <ClipboardList className="w-4 h-4" /> 1. Student Info Form
        </button>
        <button
          type="button"
          onClick={() => setTab('swot')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${tab === 'swot' ? 'bg-emerald-500 text-slate-950' : 'bg-card border border-border text-foreground'}`}
        >
          <Scale className="w-4 h-4" /> 2. SWOT &amp; Video Guide
        </button>
        <button
          type="button"
          onClick={() => setTab('colleges')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${tab === 'colleges' ? 'bg-emerald-500 text-slate-950' : 'bg-card border border-border text-foreground'}`}
        >
          <School className="w-4 h-4" /> 3. Schools, Colleges &amp; Abroad
        </button>
        <button
          type="button"
          onClick={() => setTab('scholarships')}
          className={`px-4 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${tab === 'scholarships' ? 'bg-emerald-500 text-slate-950' : 'bg-card border border-border text-foreground'}`}
        >
          <Award className="w-4 h-4" /> 4. Free Govt Aid
        </button>
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-muted-foreground">Loading AdmitO Admission Center...</div>
      ) : tab === 'form' ? (
        <form onSubmit={handleSaveProfile} className="bg-card border border-emerald-500/30 rounded-2xl p-5 space-y-4">
          <h2 className="text-base font-extrabold text-foreground">Complete Student Info Form (Saved to Database)</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <input value={formState.student_name} onChange={(e) => setFormState({ ...formState, student_name: e.target.value })} placeholder="Student Full Name" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <select value={formState.stage} onChange={(e) => setFormState({ ...formState, stage: e.target.value })} className="bg-background border border-border rounded-xl px-3 py-2.5 font-semibold">
              <option value="school">School (LKG–10: CBSE / IB / Samacheer)</option>
              <option value="plus1_plus2">11th / 12th (+1 / +2) &amp; After 12th</option>
              <option value="ug">UG College (NEET Med / Engg / Arts / Law)</option>
              <option value="pg">PG After Degree (MBA / MCA / M.Tech / M.Sc)</option>
              <option value="abroad">Spoken English / IELTS &amp; Abroad Study</option>
            </select>
            <input value={formState.current_class} onChange={(e) => setFormState({ ...formState, current_class: e.target.value })} placeholder="Current Class or Degree (e.g. 12th / B.Sc Final)" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <select value={formState.board} onChange={(e) => setFormState({ ...formState, board: e.target.value })} className="bg-background border border-border rounded-xl px-3 py-2.5 font-semibold">
              <option value="TNSB">Tamil Nadu Samacheer (TNSB)</option>
              <option value="CBSE">CBSE / NCERT</option>
              <option value="ICSE">ICSE / ISC</option>
              <option value="IB_IGCSE">IB / Cambridge International</option>
              <option value="COLLEGE">University / Degree</option>
            </select>
            <input value={formState.subject_stream} onChange={(e) => setFormState({ ...formState, subject_stream: e.target.value })} placeholder="Subjects (Bio-Maths / CS / Commerce)" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <input value={formState.marks_pct} onChange={(e) => setFormState({ ...formState, marks_pct: e.target.value })} placeholder="Marks % or CGPA (e.g. 88%)" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <input value={formState.entrance_exam} onChange={(e) => setFormState({ ...formState, entrance_exam: e.target.value })} placeholder="Entrance Exam (NEET / JEE / TNEA / GATE / None)" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <input value={formState.entrance_score} onChange={(e) => setFormState({ ...formState, entrance_score: e.target.value })} placeholder="Entrance Score (Optional)" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <select value={formState.english_level} onChange={(e) => setFormState({ ...formState, english_level: e.target.value })} className="bg-background border border-border rounded-xl px-3 py-2.5">
              <option value="beginner">Need Basic Spoken English Help</option>
              <option value="basic_school">School Level English</option>
              <option value="medium">Good / Interview Ready</option>
              <option value="fluent_ielts">Fluent / IELTS Abroad Ready</option>
            </select>
            <select value={formState.preferred_region} onChange={(e) => setFormState({ ...formState, preferred_region: e.target.value })} className="bg-background border border-border rounded-xl px-3 py-2.5">
              <option value="tn">Within Tamil Nadu</option>
              <option value="india">Top All-India (IIT / NIT / AIIMS / DU)</option>
              <option value="abroad">Abroad (Germany Free / UK / Singapore)</option>
            </select>
            <select value={formState.budget_band} onChange={(e) => setFormState({ ...formState, budget_band: e.target.value })} className="bg-background border border-border rounded-xl px-3 py-2.5">
              <option value="govt_free">Free / Govt Seat Only</option>
              <option value="govt_aided">Govt Aided / Low Fee + Scholarship</option>
              <option value="private_scholarship">Private College / Loan</option>
              <option value="abroad_loan">Abroad Scholarship / Edu Loan</option>
            </select>
            <input value={formState.district} onChange={(e) => setFormState({ ...formState, district: e.target.value })} placeholder="Home District" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <input value={formState.career_dream} onChange={(e) => setFormState({ ...formState, career_dream: e.target.value })} placeholder="Desired Course or Dream Career" className="bg-background border border-border rounded-xl px-3 py-2.5 md:col-span-2" />
            <input type="url" value={formState.student_intro_video_url} onChange={(e) => setFormState({ ...formState, student_intro_video_url: e.target.value })} placeholder="Your Recorded YouTube Video Link (Optional)" className="bg-background border border-border rounded-xl px-3 py-2.5 md:col-span-2" />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <label className="flex items-center gap-2 text-xs text-foreground cursor-pointer">
              <input type="checkbox" checked={formState.first_graduate} onChange={(e) => setFormState({ ...formState, first_graduate: e.target.checked })} />
              <span>First Graduate in Family (Govt Fee Waiver Eligible)</span>
            </label>
            <button type="submit" disabled={savingForm} className="px-5 py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-extrabold text-xs">
              {savingForm ? 'Saving...' : 'Save Info & View SWOT Report →'}
            </button>
          </div>
          {formStatus && <p className="text-xs font-bold text-emerald-400">{formStatus}</p>}
        </form>
      ) : tab === 'swot' ? (
        <div className="space-y-4">
          <div className="bg-card border border-sky-500/30 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-foreground">Student, Course &amp; College SWOT Report</h2>
              <p className="text-xs text-muted-foreground">Pick any 11th, 12th, UG, PG or Abroad path to test your exact fit.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <select value={selectedCourseId} onChange={(e) => setSelectedCourseId(e.target.value)} className="bg-background border border-border rounded-xl px-3 py-2 text-xs font-bold">
                {coursesSwot.map((c: any) => (
                  <option key={c.id} value={c.id}>{c.title}</option>
                ))}
              </select>
              <button type="button" onClick={() => runSwot(false)} disabled={swotLoading} className="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold">
                Check SWOT
              </button>
              <button type="button" onClick={() => runSwot(true)} disabled={swotLoading} className="px-3.5 py-2 rounded-xl bg-sky-500 text-slate-950 text-xs font-extrabold">
                AI Deep Advice
              </button>
            </div>
          </div>

          {swotResult?.tamil_summary && (
            <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-300">
              {swotResult.tamil_summary}
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 text-xs">
            <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/35 space-y-1.5">
              <h3 className="font-black text-emerald-400 text-sm">Strengths</h3>
              {(swotResult?.strengths || []).map((x: string, i: number) => <p key={i}>• {x}</p>)}
            </div>
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/35 space-y-1.5">
              <h3 className="font-black text-amber-300 text-sm">Weaknesses to Fix</h3>
              {(swotResult?.weaknesses || []).map((x: string, i: number) => <p key={i}>• {x}</p>)}
            </div>
            <div className="p-4 rounded-2xl bg-sky-500/10 border border-sky-500/35 space-y-1.5">
              <h3 className="font-black text-sky-400 text-sm">Opportunities</h3>
              {(swotResult?.opportunities || []).map((x: string, i: number) => <p key={i}>• {x}</p>)}
            </div>
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/35 space-y-1.5">
              <h3 className="font-black text-rose-400 text-sm">Risks &amp; Warnings</h3>
              {(swotResult?.threats || []).map((x: string, i: number) => <p key={i}>• {x}</p>)}
            </div>
          </div>

          {swotResult?.ai_counselor_note && (
            <div className="p-4 rounded-2xl bg-purple-500/10 border border-purple-500/35 text-xs whitespace-pre-line">
              {swotResult.ai_counselor_note}
            </div>
          )}

          <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
            <h3 className="text-base font-extrabold text-foreground flex items-center gap-2">
              <PlayCircle className="w-5 h-5 text-sky-400" /> Recorded Student Counseling Videos (YouTube)
            </h3>
            {activeYtId && (
              <div className="aspect-video max-h-[360px] w-full rounded-xl overflow-hidden bg-black border border-border">
                <iframe
                  src={`https://www.youtube-nocookie.com/embed/${activeYtId}?rel=0&modestbranding=1`}
                  title={activeYtTitle}
                  className="w-full h-full border-0"
                  allowFullScreen
                />
              </div>
            )}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {videos.map((v: any, idx: number) => (
                <button
                  type="button"
                  key={v.id || idx}
                  onClick={() => {
                    setActiveYtId(v.youtube_id);
                    setActiveYtTitle(v.title);
                  }}
                  className="p-3 rounded-xl bg-background/70 border border-border text-left hover:border-sky-400 transition"
                >
                  <p className="text-xs font-bold text-foreground">{v.is_personal ? 'Personal Counseling Video: ' : ''}{v.title}</p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">{v.summary}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : tab === 'colleges' ? (
        <div className="space-y-4">
          <form onSubmit={checkCutoff} className="bg-card border border-emerald-500/30 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <GraduationCap className="w-5 h-5 text-emerald-400" />
              <h2 className="text-sm font-extrabold text-foreground">Quick Cutoff &amp; Seat Check (TNEA / NEET / TNPSC)</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <select value={stream} onChange={(e) => setStream(e.target.value as 'tnea' | 'neet' | 'tnpsc')} className="bg-background border border-border rounded-xl px-3 py-2 text-xs font-bold">
                <option value="tnea">TNEA Engineering (/200)</option>
                <option value="neet">NEET Medical (/720)</option>
                <option value="tnpsc">TNPSC / Competitive</option>
              </select>
              <input type="number" value={score} onChange={(e) => setScore(e.target.value)} placeholder="Enter Marks" className="bg-background border border-border rounded-xl px-3 py-2 text-xs" required />
              <select value={community} onChange={(e) => setCommunity(e.target.value)} className="bg-background border border-border rounded-xl px-3 py-2 text-xs font-bold">
                {['OC', 'BC', 'BCM', 'MBC', 'SC', 'SCA', 'ST'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <button type="submit" disabled={evalLoading} className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-extrabold text-xs">
                {evalLoading ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : 'Check Seat Band'}
              </button>
            </div>
            {evalResult && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs">
                <span className="font-bold text-emerald-400 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" /> {evalResult.exam || stream.toUpperCase()}</span>
                <p className="mt-1">{evalResult.band_recommendation}</p>
              </div>
            )}
          </form>

          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search Schools (CBSE, IB), Colleges, PG, Abroad..." className="w-full pl-8 pr-3 py-2 rounded-xl bg-card border border-border text-xs" />
            </div>
            <select value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} className="px-3 py-2 rounded-xl bg-card border border-border text-xs font-semibold">
              <option value="all">All Levels</option>
              <option value="school">Schools (CBSE / IB / JNV)</option>
              <option value="ug">UG (Med / Engg / Arts)</option>
              <option value="pg">PG (MBA / GATE / TANCET)</option>
              <option value="english">English Bridge</option>
              <option value="abroad">Abroad Study</option>
            </select>
            <select value={regionFilter} onChange={(e) => setRegionFilter(e.target.value)} className="px-3 py-2 rounded-xl bg-card border border-border text-xs font-semibold">
              <option value="all">All Regions</option>
              <option value="tn">Tamil Nadu</option>
              <option value="india">All India</option>
              <option value="abroad">Abroad</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {institutions.map((col: any) => (
              <div key={col.id} className="p-4 rounded-2xl bg-card border border-border space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-sky-500/15 text-sky-400">{col.board}</span>
                    <h3 className="text-sm font-bold text-foreground mt-1">{col.name}</h3>
                    <p className="text-[11px] text-muted-foreground">{col.city} · {col.fees_band}</p>
                    <p className="text-[11px] text-sky-300 mt-0.5">{col.cutoff_or_eligibility}</p>
                  </div>
                </div>
                <div className="text-[11px] text-slate-300 border-t border-border/60 pt-2">
                  <p><strong className="text-emerald-400">Good:</strong> {col.swot?.s?.[0]}</p>
                  <p><strong className="text-rose-400">Watch out:</strong> {col.swot?.t?.[0] || col.swot?.w?.[0]}</p>
                </div>
                <div className="flex items-center gap-3 pt-1">
                  <button type="button" onClick={() => runSwot(false, col.id)} className="text-xs font-bold text-amber-300 hover:underline">
                    Run College SWOT →
                  </button>
                  <a href={col.portal_url} target="_blank" rel="noopener noreferrer" className="text-xs font-bold text-primary hover:underline flex items-center gap-1">
                    Portal <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
            <h2 className="text-base font-extrabold text-foreground">Government Scholarships &amp; Free Fee Waivers</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {scholarships.map((s: any, idx: number) => (
                <div key={s.id || idx} className="p-3.5 rounded-xl bg-background/70 border border-border flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-foreground">{s.name_ta || s.name_en}</p>
                    <p className="text-[11px] text-muted-foreground">{s.name_en} · {s.eligibility}</p>
                  </div>
                  <a href={s.portal} target="_blank" rel="noopener noreferrer" className="px-2.5 py-1.5 rounded-lg bg-primary/10 text-primary text-[11px] font-bold shrink-0">
                    Apply
                  </a>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-card border border-border rounded-2xl p-5 space-y-3">
            <h2 className="text-base font-extrabold text-foreground">Live Exam &amp; Counseling Dates</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {alerts.slice(0, 8).map((item: any) => (
                <div key={item.id} className="p-3.5 rounded-xl bg-background/70 border border-border">
                  <p className="text-xs font-bold text-foreground">{item.title}</p>
                  <p className="text-[11px] text-muted-foreground">{item.org} · Deadline: {item.deadline || 'Open'}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
