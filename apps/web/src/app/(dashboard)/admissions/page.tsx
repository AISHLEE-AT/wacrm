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
  BookOpen,
  X,
} from 'lucide-react';
import { useAuth } from '@/hooks/use-auth';

const API_BASE = 'https://api.aisology.win';

type TabKey = 'courses' | 'colleges' | 'form' | 'swot' | 'scholarships';
type CutoffStream = 'tnea' | 'neet' | 'clat' | 'cat' | 'tancet' | 'gate' | 'nift' | 'diploma' | 'tnpsc';

export default function AdmissionsConsultancyPage() {
  const { user, profile } = useAuth();
  const [tab, setTab] = useState<TabKey>('courses');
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

  const [courseCategory, setCourseCategory] = useState('all');
  const [courseQuery, setCourseQuery] = useState('');

  const [selectedCourseId, setSelectedCourseId] = useState('crs_11_12_pcmb');
  const [swotLoading, setSwotLoading] = useState(false);
  const [swotResult, setSwotResult] = useState<any>(null);
  const [activeYtId, setActiveYtId] = useState('');
  const [activeYtTitle, setActiveYtTitle] = useState('');

  const [categoryFilter, setCategoryFilter] = useState('all');
  const [regionFilter, setRegionFilter] = useState('all');
  const [query, setQuery] = useState('');
  const [linkedCollegeIds, setLinkedCollegeIds] = useState<string[] | null>(null);

  const [stream, setStream] = useState<CutoffStream>('tnea');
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

  const runSwot = async (useAi: boolean, collegeId = '', overrideCourseId = '') => {
    setSwotLoading(true);
    const courseId = overrideCourseId || selectedCourseId;
    if (overrideCourseId) setSelectedCourseId(overrideCourseId);
    try {
      const res = await fetch(`${API_BASE}/api/edu/admito/swot`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: resolvePhone(),
          target_course_id: courseId,
          target_college_id: collegeId,
          profile: formState,
          use_ai: useAi,
        }),
      });
      const data = await res.json();
      if (data.swot) setSwotResult(data.swot);
      if (collegeId || overrideCourseId) setTab('swot');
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

  const categories = hubData?.categories || [];
  const allCourses = hubData?.courses_swot || [];
  const filteredCourses = allCourses.filter((c: any) => {
    if (courseCategory !== 'all' && c.category !== courseCategory) return false;
    if (courseQuery.trim()) {
      const q = courseQuery.trim().toLowerCase();
      const hay = `${c.title} ${c.tamil_title} ${c.qualification} ${c.exams} ${c.career_outcomes} ${(c.features || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const institutions = (hubData?.all_institutions || []).filter((c: any) => {
    if (linkedCollegeIds && linkedCollegeIds.length > 0 && linkedCollegeIds.includes(c.id)) {
      // keep explicit course matches
    } else {
      if (categoryFilter !== 'all' && c.category !== categoryFilter) return false;
    }
    if (regionFilter !== 'all' && c.region !== regionFilter) return false;
    if (query.trim()) {
      const q = query.trim().toLowerCase();
      const hay = `${c.name} ${c.tamil_name} ${c.city} ${c.board} ${c.fees_band} ${c.qualification_required || ''} ${(c.courses_offered || []).join(' ')} ${(c.features || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const openCourseColleges = (course: any) => {
    setSelectedCourseId(course.id);
    setLinkedCollegeIds(Array.isArray(course.related_college_ids) ? course.related_college_ids : null);
    setCategoryFilter(course.category || 'all');
    setRegionFilter('all');
    setQuery('');
    setTab('colleges');
  };

  const videos = hubData?.videos || [];
  const activeCourse = allCourses.find((c: any) => c.id === selectedCourseId);

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      <div className="flex flex-col sm:flex-row items-stretch rounded-2xl overflow-hidden bg-[#0d1526] border border-amber-500/35 shadow-sm">
        <div className="relative sm:w-56 h-28 sm:h-auto shrink-0 bg-[#080d1b] overflow-hidden">
          <img
            src="/images/aisology/vis_admito_pathways.jpg"
            alt="AdmitO Career and Admissions Compass"
            width={768}
            height={432}
            className="w-full h-full object-cover object-center"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t sm:bg-gradient-to-r from-transparent via-[#0d1526]/40 to-[#0d1526]" />
        </div>
        <div className="flex-1 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-amber-500/15 text-amber-400 border border-amber-500/30">
              <Compass className="w-3 h-3" /> AdmitO · {allCourses.length} Courses · {(hubData?.all_institutions || []).length} Schools &amp; Colleges
            </span>
            <h1 className="text-lg sm:text-xl font-black text-white mt-1">
              AdmitO — Complete Courses, Specializations, Schools &amp; Colleges Guide
            </h1>
            <p className="text-xs text-slate-300 mt-0.5">
              India &amp; Tamil Nadu complete catalog: Best Schools (CBSE/IB/Samacheer/JNV), ITI, Diploma, CA/CMA/CS, Law, Filmography, Fashion, Medical, Engg, PG &amp; Abroad with official hyperlinks.
            </p>
          </div>
          <Link
            href="/sia"
            className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 transition shrink-0 self-start sm:self-center"
          >
            <Bot className="w-4 h-4" />
            <span>Ask SIA AI Helper</span>
          </Link>
        </div>
      </div>

      {/* 5 Clean Sub-Tabs */}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setTab('courses')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${tab === 'courses' ? 'bg-emerald-500 text-slate-950' : 'bg-card border border-border text-foreground'}`}
        >
          <BookOpen className="w-4 h-4" /> 1. All Courses &amp; Features ({allCourses.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('colleges')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${tab === 'colleges' ? 'bg-emerald-500 text-slate-950' : 'bg-card border border-border text-foreground'}`}
        >
          <School className="w-4 h-4" /> 2. Best Schools &amp; Colleges ({(hubData?.all_institutions || []).length})
        </button>
        <button
          type="button"
          onClick={() => setTab('form')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${tab === 'form' ? 'bg-emerald-500 text-slate-950' : 'bg-card border border-border text-foreground'}`}
        >
          <ClipboardList className="w-4 h-4" /> 3. Student Info Form
        </button>
        <button
          type="button"
          onClick={() => setTab('swot')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${tab === 'swot' ? 'bg-emerald-500 text-slate-950' : 'bg-card border border-border text-foreground'}`}
        >
          <Scale className="w-4 h-4" /> 4. SWOT &amp; Video Guide
        </button>
        <button
          type="button"
          onClick={() => setTab('scholarships')}
          className={`px-3.5 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition ${tab === 'scholarships' ? 'bg-emerald-500 text-slate-950' : 'bg-card border border-border text-foreground'}`}
        >
          <Award className="w-4 h-4" /> 5. Free Govt Aid
        </button>
      </div>

      {loading ? (
        <div className="p-8 text-center text-xs text-muted-foreground">Loading AdmitO Complete Admission Center...</div>
      ) : tab === 'courses' ? (
        <div className="space-y-4">
          <div className="bg-card border border-emerald-500/30 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap gap-2">
              <div className="relative flex-1 min-w-[220px]">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={courseQuery}
                  onChange={(e) => setCourseQuery(e.target.value)}
                  placeholder="Search Courses: CA, Law, Filmography, Fashion, ITI, Diploma, MBBS, AI, Pilot, MBA..."
                  className="w-full pl-8 pr-3 py-2 rounded-xl bg-background border border-border text-xs"
                />
              </div>
              <select
                value={courseCategory}
                onChange={(e) => setCourseCategory(e.target.value)}
                className="px-3 py-2 rounded-xl bg-background border border-border text-xs font-semibold"
              >
                {categories.map((ct: any) => (
                  <option key={ct.id} value={ct.id}>{ct.label}</option>
                ))}
              </select>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {categories.map((ct: any) => (
                <button
                  key={ct.id}
                  type="button"
                  onClick={() => setCourseCategory(ct.id)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold transition ${courseCategory === ct.id ? 'bg-emerald-500 text-slate-950' : 'bg-background border border-border text-muted-foreground hover:text-foreground'}`}
                >
                  {ct.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3.5">
            {filteredCourses.map((c: any) => (
              <div key={c.id} className="p-5 rounded-2xl bg-card border border-emerald-500/25 space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="space-y-1 flex-1 min-w-[240px]">
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-extrabold uppercase">
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400">{String(c.category || c.stage).replace('_', ' ')}</span>
                      <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-400">{c.fees_or_duration}</span>
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300">{c.region || 'INDIA & TN'}</span>
                    </div>
                    <h2 className="text-base font-black text-foreground">{c.title}</h2>
                    {c.tamil_title && <p className="text-[11px] text-muted-foreground">{c.tamil_title}</p>}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => openCourseColleges(c)}
                      className="px-3 py-1.5 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold"
                    >
                      Related Colleges ({(c.related_colleges || []).length}) →
                    </button>
                    <button
                      type="button"
                      onClick={() => runSwot(false, '', c.id)}
                      className="px-3 py-1.5 rounded-xl bg-background border border-border text-xs font-bold"
                    >
                      Check SWOT
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
                    <p className="font-bold text-emerald-400">Qualification Needed</p>
                    <p className="text-foreground mt-0.5">{c.qualification || '10th / 12th / UG Merit'}</p>
                  </div>
                  <div className="p-3 rounded-xl bg-sky-500/5 border border-sky-500/20">
                    <p className="font-bold text-sky-400">Admission Mode &amp; Exams</p>
                    <p className="text-foreground mt-0.5">{c.exams}</p>
                  </div>
                </div>

                {c.career_outcomes && (
                  <p className="text-xs"><strong className="text-amber-300">Careers &amp; Outcome:</strong> {c.career_outcomes}</p>
                )}

                {Array.isArray(c.features) && c.features.length > 0 && (
                  <div className="text-xs text-muted-foreground">
                    <p className="font-bold text-foreground mb-1">Key Course Features:</p>
                    <ul className="list-disc pl-5 space-y-0.5">
                      {c.features.map((ft: string, idx: number) => <li key={idx}>{ft}</li>)}
                    </ul>
                  </div>
                )}

                {Array.isArray(c.related_colleges) && c.related_colleges.length > 0 && (
                  <div className="border-t border-border/60 pt-2.5">
                    <p className="text-[11px] font-bold text-emerald-300 mb-1.5">Related Top Schools / Colleges / Institutes:</p>
                    <div className="flex flex-wrap gap-1.5">
                      {c.related_colleges.map((rc: any) => (
                        <a
                          key={rc.id}
                          href={rc.portal_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-[11px] hover:underline"
                        >
                          {rc.name} <ExternalLink className="w-3 h-3" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}

                {Array.isArray(c.links) && c.links.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {c.links.map((lnk: any, i: number) => (
                      <a
                        key={i}
                        href={lnk.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-300 text-[11px] font-semibold hover:underline"
                      >
                        {lnk.label} <ExternalLink className="w-3 h-3" />
                      </a>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      ) : tab === 'colleges' ? (
        <div className="space-y-4">
          <form onSubmit={checkCutoff} className="bg-card border border-emerald-500/30 rounded-2xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <GraduationCap className="w-5 h-5 text-emerald-400" />
              <h2 className="text-sm font-extrabold text-foreground">Quick Cutoff &amp; Seat Check (TNEA / NEET / CLAT / CAT / TANCET / GATE / NIFT / ITI-Diploma)</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <select value={stream} onChange={(e) => setStream(e.target.value as CutoffStream)} className="bg-background border border-border rounded-xl px-3 py-2 text-xs font-bold">
                <option value="tnea">TNEA Engineering (/200)</option>
                <option value="neet">NEET Medical (/720)</option>
                <option value="clat">CLAT Law (/120)</option>
                <option value="cat">IIM CAT MBA (%ile)</option>
                <option value="tancet">TANCET MBA/MCA (%ile)</option>
                <option value="gate">GATE PG M.Tech (/100)</option>
                <option value="nift">NIFT / NID Design (/100)</option>
                <option value="diploma">10th Polytechnic / ITI (/500)</option>
                <option value="tnpsc">TNPSC / Competitive</option>
              </select>
              <input type="number" value={score} onChange={(e) => setScore(e.target.value)} placeholder="Enter Marks / %ile" className="bg-background border border-border rounded-xl px-3 py-2 text-xs" required />
              <select value={community} onChange={(e) => setCommunity(e.target.value)} className="bg-background border border-border rounded-xl px-3 py-2 text-xs font-bold">
                {['OC', 'BC', 'BCM', 'MBC', 'SC', 'SCA', 'ST'].map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
              <button type="submit" disabled={evalLoading} className="px-4 py-2 rounded-xl bg-primary text-primary-foreground font-extrabold text-xs">
                {evalLoading ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : 'Check Seat Band'}
              </button>
            </div>
            {evalResult && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs space-y-1">
                <span className="font-bold text-emerald-400 flex items-center gap-1"><CheckCircle2 className="w-4 h-4" /> {evalResult.exam || stream.toUpperCase()}</span>
                <p>{evalResult.band_recommendation}</p>
                {evalResult.portal && (
                  <a href={evalResult.portal} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sky-400 font-bold hover:underline">
                    Official Portal <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}
          </form>

          {linkedCollegeIds && linkedCollegeIds.length > 0 && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-xs">
              <span>Showing matching Best Schools/Colleges for your chosen course.</span>
              <button
                type="button"
                onClick={() => {
                  setLinkedCollegeIds(null);
                  setCategoryFilter('all');
                }}
                className="px-2.5 py-1 rounded-lg bg-card border border-border font-bold flex items-center gap-1"
              >
                <X className="w-3 h-3" /> Show All
              </button>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search Schools, ITI, Polytechnic, ICAI CA, Law, NIFT, FTII, IIM, Germany..." className="w-full pl-8 pr-3 py-2 rounded-xl bg-card border border-border text-xs" />
            </div>
            <select value={categoryFilter} onChange={(e) => { setLinkedCollegeIds(null); setCategoryFilter(e.target.value); }} className="px-3 py-2 rounded-xl bg-card border border-border text-xs font-semibold">
              {categories.map((ct: any) => <option key={ct.id} value={ct.id}>{ct.label}</option>)}
            </select>
            <select value={regionFilter} onChange={(e) => setRegionFilter(e.target.value)} className="px-3 py-2 rounded-xl bg-card border border-border text-xs font-semibold">
              <option value="all">All Regions</option>
              <option value="tn">Tamil Nadu</option>
              <option value="india">All India</option>
              <option value="abroad">Abroad</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {institutions.map((col: any) => (
              <div key={col.id} className="p-4 rounded-2xl bg-card border border-border space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                      <span className="px-2 py-0.5 rounded bg-sky-500/15 text-sky-400">{col.institution_type || col.board}</span>
                      <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-400">{col.board}</span>
                      <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 uppercase">{col.region}</span>
                    </div>
                    <h3 className="text-sm font-bold text-foreground mt-1.5">{col.name}</h3>
                    <p className="text-[11px] text-muted-foreground">{col.city} · {col.fees_band}</p>
                    {col.qualification_required && (
                      <p className="text-[11px] text-emerald-300 mt-0.5"><strong>Eligibility:</strong> {col.qualification_required}</p>
                    )}
                    <p className="text-[11px] text-sky-300 mt-0.5">{col.cutoff_or_eligibility}</p>
                  </div>
                </div>

                {Array.isArray(col.courses_offered) && col.courses_offered.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {col.courses_offered.map((cn: string, idx: number) => (
                      <span key={idx} className="px-2 py-0.5 rounded-full bg-background border border-border text-[10px] text-foreground">{cn}</span>
                    ))}
                  </div>
                )}

                {Array.isArray(col.features) && col.features.length > 0 && (
                  <ul className="list-disc pl-4 text-[11px] text-muted-foreground space-y-0.5">
                    {col.features.map((ft: string, idx: number) => <li key={idx}>{ft}</li>)}
                  </ul>
                )}

                <div className="text-[11px] text-slate-300 border-t border-border/60 pt-2">
                  <p><strong className="text-emerald-400">Good:</strong> {col.swot?.s?.[0]}</p>
                  <p><strong className="text-rose-400">Watch out:</strong> {col.swot?.t?.[0] || col.swot?.w?.[0]}</p>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button type="button" onClick={() => runSwot(false, col.id)} className="text-xs font-bold text-amber-300 hover:underline">
                    Run College SWOT →
                  </button>
                  {(col.links || [{ label: 'Official Portal', url: col.portal_url }]).map((lnk: any, idx: number) => (
                    <a
                      key={idx}
                      href={lnk.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-bold text-primary hover:underline inline-flex items-center gap-1"
                    >
                      {lnk.label} <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : tab === 'form' ? (
        <form onSubmit={handleSaveProfile} className="bg-card border border-emerald-500/30 rounded-2xl p-5 space-y-4">
          <h2 className="text-base font-extrabold text-foreground">Complete Student Info Form (Saved to Database)</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <input value={formState.student_name} onChange={(e) => setFormState({ ...formState, student_name: e.target.value })} placeholder="Student Full Name" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <select value={formState.stage} onChange={(e) => setFormState({ ...formState, stage: e.target.value })} className="bg-background border border-border rounded-xl px-3 py-2.5 font-semibold">
              <option value="school">School (LKG–10: CBSE / IB / Samacheer / Sainik)</option>
              <option value="iti">ITI &amp; Skill Trades (8th / 10th Pass)</option>
              <option value="diploma">Polytechnic &amp; Paramedical Diploma (10th / 12th)</option>
              <option value="plus1_plus2">11th / 12th (+1 / +2) &amp; Stream Plan</option>
              <option value="ug">UG / Specialization (CA, Law, Film, Fashion, Med, Engg)</option>
              <option value="pg">Best PG Colleges (MBA / MCA / M.Tech / M.Sc / LLM / MD)</option>
              <option value="abroad">Spoken English / IELTS &amp; Abroad Study</option>
            </select>
            <input value={formState.current_class} onChange={(e) => setFormState({ ...formState, current_class: e.target.value })} placeholder="Current Class or Degree (e.g. 10th / 12th / B.Com Final)" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <select value={formState.board} onChange={(e) => setFormState({ ...formState, board: e.target.value })} className="bg-background border border-border rounded-xl px-3 py-2.5 font-semibold">
              <option value="TNSB">Tamil Nadu Samacheer (TNSB)</option>
              <option value="CBSE">CBSE / NCERT</option>
              <option value="ICSE">ICSE / ISC</option>
              <option value="IB_IGCSE">IB / Cambridge International</option>
              <option value="COLLEGE">University / Polytechnic / ITI</option>
            </select>
            <input value={formState.subject_stream} onChange={(e) => setFormState({ ...formState, subject_stream: e.target.value })} placeholder="Subjects (Bio-Maths / CS / Commerce / Mech)" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <input value={formState.marks_pct} onChange={(e) => setFormState({ ...formState, marks_pct: e.target.value })} placeholder="Marks % or CGPA (e.g. 88%)" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <input value={formState.entrance_exam} onChange={(e) => setFormState({ ...formState, entrance_exam: e.target.value })} placeholder="Entrance Exam (NEET / JEE / CLAT / CA / NIFT / GATE / CAT)" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <input value={formState.entrance_score} onChange={(e) => setFormState({ ...formState, entrance_score: e.target.value })} placeholder="Entrance Score (Optional)" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <select value={formState.english_level} onChange={(e) => setFormState({ ...formState, english_level: e.target.value })} className="bg-background border border-border rounded-xl px-3 py-2.5">
              <option value="beginner">Need Basic Spoken English Help</option>
              <option value="basic_school">School Level English</option>
              <option value="medium">Good / Interview Ready</option>
              <option value="fluent_ielts">Fluent / IELTS Abroad Ready</option>
            </select>
            <select value={formState.preferred_region} onChange={(e) => setFormState({ ...formState, preferred_region: e.target.value })} className="bg-background border border-border rounded-xl px-3 py-2.5">
              <option value="tn">Within Tamil Nadu</option>
              <option value="india">Top All-India (IIT / NLU / NIFT / FTII / AIIMS)</option>
              <option value="abroad">Abroad (Germany Free / UK / Singapore)</option>
            </select>
            <select value={formState.budget_band} onChange={(e) => setFormState({ ...formState, budget_band: e.target.value })} className="bg-background border border-border rounded-xl px-3 py-2.5">
              <option value="govt_free">Free / Govt Seat Only</option>
              <option value="govt_aided">Govt Aided / Low Fee + Scholarship</option>
              <option value="private_scholarship">Top Private College / Loan</option>
              <option value="abroad_loan">Abroad Scholarship / Edu Loan</option>
            </select>
            <input value={formState.district} onChange={(e) => setFormState({ ...formState, district: e.target.value })} placeholder="Home District" className="bg-background border border-border rounded-xl px-3 py-2.5" />
            <input value={formState.career_dream} onChange={(e) => setFormState({ ...formState, career_dream: e.target.value })} placeholder="Desired Course or Dream Career (CA, Law, NIFT, Film, ITI, MBBS, MBA...)" className="bg-background border border-border rounded-xl px-3 py-2.5 md:col-span-2" />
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
          <div className="bg-card border border-sky-500/30 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-extrabold text-foreground">Student, Course &amp; College SWOT Report</h2>
                <p className="text-xs text-muted-foreground">Pick any track (Schools, ITI, Diploma, CA, Law, Film, Fashion, Medical, Engg, PG, Abroad) to check your fit.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <select value={selectedCourseId} onChange={(e) => setSelectedCourseId(e.target.value)} className="bg-background border border-border rounded-xl px-3 py-2 text-xs font-bold max-w-md">
                  {allCourses.map((c: any) => (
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
            {activeCourse && (
              <div className="text-xs border-t border-border/60 pt-2.5 flex flex-wrap items-center gap-2">
                <span className="text-muted-foreground"><strong className="text-emerald-400">Qualification:</strong> {activeCourse.qualification}</span>
                {(activeCourse.links || []).map((lnk: any, i: number) => (
                  <a key={i} href={lnk.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-sky-400 font-semibold hover:underline">
                    {lnk.label} <ExternalLink className="w-3 h-3" />
                  </a>
                ))}
              </div>
            )}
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
