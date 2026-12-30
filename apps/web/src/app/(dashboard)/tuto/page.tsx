'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import Link from 'next/link';
import {
  GraduationCap, ArrowLeft, Target, Calendar, Search, ChevronDown,
  CheckCircle2, Clock, ChevronRight, Play, BookOpen, Lock, Zap, Compass, X, Users, Plus, Trash2
} from 'lucide-react';

const OCI_API_BASE = 'https://api.aisology.win';

function courseIdToTrackKey(courseId: string): string {
  const id = String(courseId || '').toLowerCase();
  if (id === 'school-lkg') return 'lkg';
  if (id === 'school-ukg') return 'ukg';
  const stdM = id.match(/^school-std-(\d+)$/);
  if (stdM) return `class_${stdM[1]}`;
  if (id.startsWith('degree-be')) return 'college_engg';
  if (id.startsWith('degree-')) return 'college_ug';
  if (id === 'entrance-neet') return 'neet';
  if (id === 'entrance-jee') return 'jee';
  if (id === 'entrance-gate') return 'gate';
  if (id === 'entrance-cuet') return 'cuet';
  if (id === 'entrance-clat') return 'clat';
  if (id === 'entrance-cat' || id === 'entrance-tancet') return 'mba';
  if (id === 'defense-exams') return 'nda';
  if (id === 'tnpsc-group4') return 'tnpsc_4';
  if (id === 'tnpsc-group2') return 'tnpsc_2';
  if (id === 'tnpsc-group1') return 'tnpsc_1';
  if (id.startsWith('tnusrb')) return 'tnusrb';
  if (id === 'trb-tet') return 'trb_tet';
  if (id === 'tn-forest') return 'ifs';
  if (id === 'upsc-cse') return 'upsc';
  if (id.startsWith('bank-')) return 'banking';
  if (id.startsWith('ssc-') || id.startsWith('rrb-')) return 'ssc';
  return 'class_10';
}

function trackKeyToCourseId(trackKey: string): string {
  const k = String(trackKey || '').toLowerCase();
  if (k === 'lkg') return 'school-lkg';
  if (k === 'ukg') return 'school-ukg';
  const clsM = k.match(/^class_(\d+)$/);
  if (clsM) return `school-std-${clsM[1]}`;
  if (k === 'intl') return 'school-std-10';
  if (k === 'college_engg') return 'degree-be-cse';
  if (k === 'college_ug') return 'degree-bsc-cs';
  if (k === 'neet') return 'entrance-neet';
  if (k === 'jee') return 'entrance-jee';
  if (k === 'gate') return 'entrance-gate';
  if (k === 'cuet') return 'entrance-cuet';
  if (k === 'clat') return 'entrance-clat';
  if (k === 'mba') return 'entrance-cat';
  if (k === 'nda') return 'defense-exams';
  if (k === 'tnpsc_4') return 'tnpsc-group4';
  if (k === 'tnpsc_2') return 'tnpsc-group2';
  if (k === 'tnpsc_1') return 'tnpsc-group1';
  if (k === 'tnusrb') return 'tnusrb-si';
  if (k === 'trb_tet') return 'trb-tet';
  if (k === 'ifs') return 'tn-forest';
  if (k === 'upsc') return 'upsc-cse';
  if (k === 'banking') return 'bank-ibps-sbi-po';
  if (k === 'ssc') return 'ssc-cgl';
  return DEFAULT_COURSE.id;
}

function boardToApi(b: SchoolBoard): string {
  return b === 'ICSE_INTL' ? 'INTL' : b;
}

function apiToBoard(b?: string): SchoolBoard {
  const u = String(b || 'TNSB').toUpperCase();
  if (u === 'CBSE') return 'CBSE';
  if (u === 'INTL' || u === 'ICSE_INTL') return 'ICSE_INTL';
  return 'TNSB';
}

import { ALL_COURSES, DEFAULT_COURSE, CourseOption, SchoolBoard, FEATURED_JUNIOR_COURSES } from '@/data/coursesCatalog';
import { getReleasedDaySummariesForCourse, getCompletedDaysForCourse, DayPlanSummaryItem, getMaxUnlockedDay } from '@/data/curriculum/wholeYearDayPlanEngine';
import { getRegisteredStudentClass, parseAcademicClass } from '@/data/curriculum/studentAcademicHelper';

// Modals & Sub-components
import { StudentOnboardingWebModal } from '@/components/teacho/StudentOnboardingWebModal';
import { TutOOnlineTestWebModal } from '@/components/teacho/TutOOnlineTestWebModal';
import { TutOTopicExplainerWebModal } from '@/components/teacho/TutOTopicExplainerWebModal';
import { TutODayCoursePlayerWebModal } from '@/components/teacho/TutODayCoursePlayerWebModal';
import { TutODailyPlannerCockpit } from '@/components/teacho/TutODailyPlannerCockpit';
import { TNPSCGroup2StudyHub } from '@/components/teacho/TNPSCGroup2StudyHub';
import { ImmersiveVideoWebPlayer } from '@/components/teacho/ImmersiveVideoWebPlayer';

export type LearnerStream = 'school' | 'entrance' | 'career' | 'college';

export default function TutOWebPage() {
  // Global State
  const [isOnboardingModalOpen, setIsOnboardingModalOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<'daily_mission' | 'tnpsc_plan' | 'curriculum_grid' | 'ambitions'>('daily_mission');
  const [activeStream, setActiveStream] = useState<LearnerStream>('career');
  const [userPhone, setUserPhone] = useState<string>('anonymous');
  
  // Course & Academic Class State
  const [registeredAcademicClass, setRegisteredAcademicClass] = useState<string>('class_10');
  const [selectedCourse, setSelectedCourse] = useState<CourseOption>(DEFAULT_COURSE);
  const [selectedBoard, setSelectedBoard] = useState<SchoolBoard>('TNSB');
  const [activeAmbitionId, setActiveAmbitionId] = useState<string>('jr-ias');
  const [isCoursePickerOpen, setIsCoursePickerOpen] = useState(false);
  const [courseSearchQuery, setCourseSearchQuery] = useState('');

  // Multi-learner Family State + Adaptive Syllabus Template
  const [activeLearnerKey, setActiveLearnerKey] = useState<string>('primary');
  const [familyLearners, setFamilyLearners] = useState<any[]>([]);
  const [isAddLearnerOpen, setIsAddLearnerOpen] = useState(false);
  const [newLearnerName, setNewLearnerName] = useState('');
  const [newLearnerTrack, setNewLearnerTrack] = useState('lkg');
  const [newLearnerBoard, setNewLearnerBoard] = useState<SchoolBoard>('TNSB');
  const [activeTermKey, setActiveTermKey] = useState<string>('');
  const [adaptiveTemplate, setAdaptiveTemplate] = useState<any | null>(null);
  const [dailySchedule, setDailySchedule] = useState<any | null>(null);
  const [selectedHourPreview, setSelectedHourPreview] = useState<any | null>(null);
  const [selectedHourVideo, setSelectedHourVideo] = useState<any | null>(null);

  const storageCourseKey = useMemo(
    () => (activeLearnerKey === 'primary' ? selectedCourse.id : `${activeLearnerKey}::${selectedCourse.id}`),
    [activeLearnerKey, selectedCourse.id]
  );

  const registeredAcademicInfo = useMemo(() => parseAcademicClass(registeredAcademicClass), [registeredAcademicClass]);

  // Days Engine State
  const [completedDays, setCompletedDays] = useState<Set<number>>(new Set());
  const [maxUnlockedDay, setMaxUnlockedDay] = useState<number>(1);
  const [adminReleasedDays, setAdminReleasedDays] = useState<DayPlanSummaryItem[]>([]);
  const [isLoadingDays, setIsLoadingDays] = useState(true);

  // Modal State
  const [isOnlineTestModalOpen, setIsOnlineTestModalOpen] = useState(false);
  const [isExplainerModalOpen, setIsExplainerModalOpen] = useState(false);
  const [explainerDayNumber, setExplainerDayNumber] = useState(1);
  const [isCoursePlayerOpen, setIsCoursePlayerOpen] = useState(false);
  const [playerDayNumber, setPlayerDayNumber] = useState(1);

  const refreshReleasedDays = useCallback(async (courseId: string, courseTitle: string, board: SchoolBoard, doneSet: Set<number>) => {
    setIsLoadingDays(true);
    try {
      const list = await getReleasedDaySummariesForCourse(courseId, courseTitle, board, doneSet);
      setAdminReleasedDays(list);
    } catch (e) {
      console.warn(e);
    } finally {
      setIsLoadingDays(false);
    }
  }, []);

  useEffect(() => {
    const loadSavedState = async () => {
      let course = DEFAULT_COURSE;
      let board: SchoolBoard = 'TNSB';
      let ambition = 'jr-ias';
      let phone = 'anonymous';
      let academicClass = 'class_10';
      
      if (typeof window !== 'undefined') {
        const onboardingDone = window.localStorage.getItem('tuto_student_onboarding_completed');
        if (!onboardingDone) {
          try {
            const meRes = await fetch('/api/auth/me', { cache: 'no-store' });
            const meData = meRes.ok ? await meRes.json() : null;
            const hasStudentMeta = Boolean(
              meData?.onboarding_answers?.academic_class ||
              meData?.onboarding_answers?.exam_goal ||
              meData?.profile?.academic_class
            );
            if (meData?.onboarding_completed && hasStudentMeta) {
              window.localStorage.setItem('tuto_student_onboarding_completed', 'true');
              if (meData.onboarding_answers?.academic_class || meData.profile?.academic_class) {
                const cls = meData.onboarding_answers?.academic_class || meData.profile?.academic_class;
                window.localStorage.setItem('student-academic-class', cls);
                academicClass = cls;
                setRegisteredAcademicClass(cls);
              }
            } else if (!meData?.onboarding_completed) {
              setIsOnboardingModalOpen(true);
            }
          } catch {
            setIsOnboardingModalOpen(true);
          }
        }

        const savedClass =
          window.localStorage.getItem('student-academic-class') ||
          window.localStorage.getItem('tuto_student_registered_class');
        if (savedClass) {
          academicClass = savedClass;
          setRegisteredAcademicClass(savedClass);
        }

        const savedCourseId = window.localStorage.getItem('tuto_active_course_id');
        if (savedCourseId) {
          const matched = ALL_COURSES.find(c => c.id === savedCourseId);
          if (matched) course = matched;
          
          const savedBoard = window.localStorage.getItem(`tuto_selected_board_${savedCourseId}`);
          if (savedBoard) board = savedBoard as SchoolBoard;
        } else if (savedClass) {
          const parsed = parseAcademicClass(savedClass);
          const matched = ALL_COURSES.find(c => c.id === parsed.schoolCourseId);
          if (matched) course = matched;
        }

        const savedAmbition = window.localStorage.getItem('tuto_active_ambition_id');
        if (savedAmbition) ambition = savedAmbition;

        const savedPhone = window.localStorage.getItem('user_phone') || window.localStorage.getItem('supro_phone') || window.localStorage.getItem('tuto_phone');
        if (savedPhone) phone = savedPhone;
      }

      setSelectedCourse(course);
      setSelectedBoard(board);
      setActiveAmbitionId(ambition);
      setUserPhone(phone);

      // Deduce stream from course
      if (course.category.includes('school')) setActiveStream('school');
      else if (course.category.includes('entrance')) setActiveStream('entrance');
      else if (course.category.includes('tnpsc') || course.category.includes('upsc') || course.category.includes('banking') || course.category.includes('ssc')) setActiveStream('career');
      else if (course.category.includes('college')) setActiveStream('college');

      const savedLearnerKey = typeof window !== 'undefined' ? (window.localStorage.getItem('tuto_active_learner_key') || 'primary') : 'primary';
      setActiveLearnerKey(savedLearnerKey);
      const storageKey = savedLearnerKey === 'primary' ? course.id : `${savedLearnerKey}::${course.id}`;

      const doneSet = await getCompletedDaysForCourse(storageKey);
      setCompletedDays(doneSet);
      const maxDay = await getMaxUnlockedDay(storageKey);
      setMaxUnlockedDay(maxDay);
      await refreshReleasedDays(course.id, course.title, board, doneSet);
    };
    
    loadSavedState();
  }, [refreshReleasedDays]);

  const loadAdaptiveTemplate = useCallback(async (courseId: string, board: SchoolBoard, learnerKey: string, term: string, dayNum: number, phoneVal: string) => {
    try {
      const track = courseIdToTrackKey(courseId);
      const apiBoard = boardToApi(board);
      const cleanPhone = phoneVal && phoneVal !== 'anonymous' ? phoneVal : '';
      const q = new URLSearchParams({
        phone: cleanPhone,
        track,
        board: apiBoard,
        learner_key: learnerKey || 'primary',
        day: String(dayNum || 1),
      });
      if (term) q.set('term', term);
      const res = await fetch(`${OCI_API_BASE}/api/edu/tuto/template?${q.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      if (data?.template) setAdaptiveTemplate(data.template);
      if (data?.schedule) setDailySchedule(data.schedule);
      if (Array.isArray(data?.family_learners)) setFamilyLearners(data.family_learners);
    } catch {}
  }, []);

  useEffect(() => {
    loadAdaptiveTemplate(selectedCourse.id, selectedBoard, activeLearnerKey, activeTermKey, playerDayNumber, userPhone);
  }, [selectedCourse.id, selectedBoard, activeLearnerKey, activeTermKey, playerDayNumber, userPhone, loadAdaptiveTemplate]);

  const handleSelectCourse = async (course: CourseOption, explicitLearnerKey?: string, explicitBoard?: SchoolBoard) => {
    const lKey = explicitLearnerKey || activeLearnerKey;
    setSelectedCourse(course);
    setIsCoursePickerOpen(false);
    setActiveTermKey('');
    if (!course.id.startsWith('tnpsc') && activeTab === 'tnpsc_plan') {
      setActiveTab('daily_mission');
    }
    
    let board: SchoolBoard = explicitBoard || 'TNSB';
    if (!explicitBoard && typeof window !== 'undefined') {
      window.localStorage.setItem('tuto_active_course_id', course.id);
      const savedBoard = window.localStorage.getItem(`tuto_selected_board_${course.id}`);
      if (savedBoard) board = savedBoard as SchoolBoard;
    }
    
    setSelectedBoard(board);
    const sKey = lKey === 'primary' ? course.id : `${lKey}::${course.id}`;
    const doneSet = await getCompletedDaysForCourse(sKey);
    setCompletedDays(doneSet);
    const maxDay = await getMaxUnlockedDay(sKey);
    setMaxUnlockedDay(maxDay);
    setPlayerDayNumber(maxDay);
    await refreshReleasedDays(course.id, course.title, board, doneSet);
  };

  const handleSwitchBoard = async (board: SchoolBoard) => {
    setSelectedBoard(board);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(`tuto_selected_board_${selectedCourse.id}`, board);
    }
    await refreshReleasedDays(selectedCourse.id, selectedCourse.title, board, completedDays);
  };

  const handleSwitchFamilyLearner = async (learner: any) => {
    const nextKey = String(learner?.learner_key || 'primary');
    setActiveLearnerKey(nextKey);
    if (typeof window !== 'undefined') window.localStorage.setItem('tuto_active_learner_key', nextKey);
    const cleanPhone = userPhone && userPhone !== 'anonymous' ? userPhone : '';
    if (cleanPhone) {
      fetch(`${OCI_API_BASE}/api/edu/family-learners/switch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phone: cleanPhone, learner_key: nextKey }),
      }).catch(() => {});
    }
    const targetCourseId = trackKeyToCourseId(learner?.track_key || 'class_10');
    const matchedCourse = ALL_COURSES.find((c) => c.id === targetCourseId) || selectedCourse;
    await handleSelectCourse(matchedCourse, nextKey, apiToBoard(learner?.school_board));
  };

  const handleAddFamilyLearner = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLearnerName.trim()) return;
    const cleanPhone = userPhone && userPhone !== 'anonymous' ? userPhone : '';
    const apiBoard = boardToApi(newLearnerBoard);
    if (cleanPhone) {
      const res = await fetch(`${OCI_API_BASE}/api/edu/family-learners`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone: cleanPhone,
          learner_name: newLearnerName.trim(),
          track_key: newLearnerTrack,
          school_board: apiBoard,
          set_active: true,
        }),
      }).then((r) => r.json()).catch(() => null);
      if (res?.learners) setFamilyLearners(res.learners);
      if (res?.active_learner_key) {
        const added = res.learners.find((l: any) => l.learner_key === res.active_learner_key);
        if (added) await handleSwitchFamilyLearner(added);
      }
    } else {
      const localKey = `child_${Date.now()}`;
      const localObj = { learner_key: localKey, learner_name: newLearnerName.trim(), track_key: newLearnerTrack, school_board: apiBoard, unlocked_day: 1, is_active: true };
      setFamilyLearners((prev) => [...prev.map((p) => ({ ...p, is_active: false })), localObj]);
      await handleSwitchFamilyLearner(localObj);
    }
    setNewLearnerName('');
    setIsAddLearnerOpen(false);
  };

  const handleDeleteFamilyLearner = async (learnerKey: string) => {
    if (!learnerKey || learnerKey === 'primary') return;
    const cleanPhone = userPhone && userPhone !== 'anonymous' ? userPhone : '';
    if (cleanPhone) {
      await fetch(`${OCI_API_BASE}/api/edu/family-learners/${encodeURIComponent(learnerKey)}?phone=${encodeURIComponent(cleanPhone)}`, { method: 'DELETE' }).catch(() => {});
    }
    const nextList = familyLearners.filter((l) => l.learner_key !== learnerKey);
    setFamilyLearners(nextList);
    if (activeLearnerKey === learnerKey && nextList[0]) {
      await handleSwitchFamilyLearner(nextList[0]);
    }
  };

  const handleSelectAmbition = (ambitionId: string) => {
    setActiveAmbitionId(ambitionId);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem('tuto_active_ambition_id', ambitionId);
    }
  };

  const handleOpenDay = (dayNum: number) => {
    setPlayerDayNumber(dayNum);
    setIsCoursePlayerOpen(true);
  };

  // Filter courses for modal picker
  const filteredCourses = useMemo(() => {
    return ALL_COURSES.filter(c => {
      const matchQuery = courseSearchQuery.trim() === '' ||
        c.title.toLowerCase().includes(courseSearchQuery.toLowerCase()) ||
        c.subtitle.toLowerCase().includes(courseSearchQuery.toLowerCase());
      
      if (!matchQuery) return false;

      if (activeStream === 'school') return c.category.includes('school') || c.category.includes('featured_junior');
      if (activeStream === 'entrance') return c.category.includes('entrance');
      if (activeStream === 'career') return c.category.includes('tnpsc') || c.category.includes('upsc') || c.category.includes('banking') || c.category.includes('ssc');
      if (activeStream === 'college') return c.category.includes('college') || c.category.includes('skills');
      return true;
    });
  }, [activeStream, courseSearchQuery]);

  const currentAmbitionObj = FEATURED_JUNIOR_COURSES.find(c => c.id === activeAmbitionId) || FEATURED_JUNIOR_COURSES[0];

  return (
    <div className="max-w-7xl mx-auto p-3 sm:p-5 md:p-8 space-y-6 pb-44 md:pb-40 text-foreground">
      
      {/* 1. TOP APP BAR (Tactile 3D, Theme-Aware, Safe Navigation) */}
      <div className="bg-card border border-border/80 border-b-[3px] border-b-slate-800 rounded-3xl p-4 md:p-5 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        
        {/* Left: Active Course & Stream Badge with Tactile Modules Back Button */}
        <div className="flex items-center gap-3 w-full md:w-auto">
          <Link
            href="/dashboard"
            className="flex items-center gap-1.5 px-3 py-2 bg-slate-800/80 hover:bg-slate-700/80 text-slate-100 rounded-2xl border border-slate-700 border-b-[3px] border-b-slate-900 font-extrabold text-xs shadow-md transition-all active:translate-y-0.5"
            title="Back to Study Home"
          >
            <ArrowLeft className="w-3.5 h-3.5 text-slate-200" />
            <span>Home</span>
          </Link>

          <div className="p-2.5 bg-primary/10 text-primary rounded-2xl shrink-0 border border-primary/20 border-b-2 border-b-primary/40">
            <GraduationCap className="w-6 h-6" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] uppercase font-bold tracking-wider px-2.5 py-0.5 bg-emerald-500/15 text-emerald-400 border border-emerald-500/25 rounded-full">
                🎒 {registeredAcademicInfo.displayName}
              </span>
              <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 bg-primary/10 text-primary rounded-full">
                {selectedCourse.category.replace(/_/g, ' ')}
              </span>
              <span className="text-xs text-muted-foreground font-medium">
                Board: {selectedBoard}
              </span>
            </div>
            <h1 className="text-lg md:text-xl font-black text-foreground truncate mt-0.5">
              {selectedCourse.title}
            </h1>
          </div>
        </div>

        {/* Right: Actions & Switchers with Tactile 3D Styling */}
        <div className="flex flex-wrap items-center gap-2 w-full md:w-auto justify-start md:justify-end">
          <button
            onClick={() => setIsCoursePickerOpen(true)}
            className="px-3.5 py-2.5 bg-muted hover:bg-muted/80 text-foreground rounded-2xl font-bold text-xs flex items-center gap-1.5 border border-border/80 border-b-2 border-b-slate-700 transition-all active:translate-y-0.5"
          >
            <span>Change Course</span>
            <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />
          </button>

          <button 
            onClick={() => {
              setExplainerDayNumber(1);
              setIsExplainerModalOpen(true);
            }}
            className="px-3.5 py-2.5 bg-card hover:bg-muted text-foreground border border-border border-b-2 border-b-slate-700 rounded-2xl font-bold text-xs flex items-center gap-1.5 transition-all shadow-sm active:translate-y-0.5"
          >
            <BookOpen className="w-3.5 h-3.5 text-primary" />
            <span>Daily Explainer</span>
          </button>

          <button 
            onClick={() => setIsOnlineTestModalOpen(true)}
            className="px-4 py-2.5 bg-gradient-to-r from-indigo-600 via-violet-600 to-indigo-700 hover:opacity-90 text-white rounded-2xl font-bold text-xs flex items-center gap-1.5 shadow-md shadow-indigo-500/20 border border-indigo-500/30 border-b-[3px] border-b-indigo-900 transition-all active:translate-y-0.5"
          >
            <Zap className="w-3.5 h-3.5 fill-amber-300 text-amber-300" />
            <span>Online Test</span>
            <span className="bg-white/20 text-white text-[9px] px-1.5 py-0.2 rounded-full font-black uppercase">
              30K
            </span>
          </button>
        </div>
      </div>

      {/* 1.5 TACTILE 3D QUICK ACTIONS HERO BAR + VISUAL CLASSROOM BANNER */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 items-stretch">
        <div className="lg:col-span-5 flex items-stretch overflow-hidden bg-[#0d1526] border border-emerald-500/35 rounded-2xl">
          <div className="relative w-32 sm:w-36 shrink-0 bg-[#080d1b] overflow-hidden">
            <img
              src="/images/aisology/vis_tuto_study.jpg"
              alt="TutO 365x8 Visual Study Plan"
              width={768}
              height={432}
              className="w-full h-full object-cover object-[50%_22%]"
            />
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-[#0d1526]/45 to-[#0d1526]" />
          </div>
          <div className="min-w-0 p-3 flex flex-col justify-center">
            <p className="text-[10px] font-black uppercase tracking-wider text-emerald-400">365×8 Visual Study</p>
            <p className="text-xs font-extrabold text-white mt-0.5">Clean Videos + Sequential Day Lock</p>
            <p className="text-[11px] text-slate-300 line-clamp-2">Finish Day N work to automatically unlock Day N+1.</p>
          </div>
        </div>
        <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3">
        <button
          onClick={() => {
            setActiveTab('daily_mission');
            setPlayerDayNumber(playerDayNumber);
            setIsCoursePlayerOpen(true);
          }}
          className="flex items-center justify-between p-3.5 bg-emerald-950/30 hover:bg-emerald-900/40 border border-emerald-500/40 border-b-[3.5px] border-b-emerald-600 rounded-2xl text-left transition-all group shadow-md active:translate-y-0.5"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-500/30 group-hover:scale-105 transition-transform">
              <Play className="w-4 h-4 fill-emerald-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-foreground truncate flex items-center gap-2">
                <span>Start Today&apos;s Lesson</span>
                <span className="text-[10px] px-1.5 py-0.2 bg-emerald-500/20 text-emerald-300 rounded font-black uppercase">
                  10 Classes
                </span>
              </h3>
              <p className="text-xs text-muted-foreground font-medium mt-0.5">
                Day {playerDayNumber} Structured Pedagogical Flow
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-emerald-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
        </button>

        <button
          onClick={() => setIsOnlineTestModalOpen(true)}
          className="flex items-center justify-between p-3.5 bg-sky-950/30 hover:bg-sky-900/40 border border-sky-500/40 border-b-[3.5px] border-b-sky-600 rounded-2xl text-left transition-all group shadow-md active:translate-y-0.5"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-400 flex items-center justify-center shrink-0 border border-sky-500/30 group-hover:scale-105 transition-transform">
              <Zap className="w-4 h-4 fill-sky-400" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-black text-foreground truncate flex items-center gap-2">
                <span>5-Min Quick Mock</span>
                <span className="text-[10px] px-1.5 py-0.2 bg-sky-500/20 text-sky-300 rounded font-black uppercase">
                  Quiz & XP
                </span>
              </h3>
              <p className="text-xs text-muted-foreground font-medium mt-0.5">
                Targeted Concept Evaluation Test
              </p>
            </div>
          </div>
          <ChevronRight className="w-4 h-4 text-sky-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
        </button>
        </div>
      </div>

      {/* 2. FAMILY LEARNERS + ADAPTIVE SYLLABUS & EXAM TEMPLATE */}
      <div className="bg-card border border-border/80 rounded-3xl p-4 space-y-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-400" />
            <span className="text-xs font-black uppercase tracking-wider text-emerald-400">
              Family Learners · Independent 365×8 Progress
            </span>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            {(['TNSB', 'CBSE', 'ICSE_INTL'] as SchoolBoard[]).map((b) => (
              <button
                key={b}
                type="button"
                onClick={() => handleSwitchBoard(b)}
                className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all ${
                  selectedBoard === b
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                    : 'bg-muted/60 text-muted-foreground border-border/70 hover:text-foreground'
                }`}
              >
                {b === 'ICSE_INTL' ? 'International' : b}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setIsAddLearnerOpen((v) => !v)}
              className="px-3 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-xl text-xs font-bold flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Learner / Child</span>
            </button>
          </div>
        </div>

        {/* Switcher Pills */}
        <div className="flex flex-wrap gap-2">
          {familyLearners.length > 0 ? familyLearners.map((l) => (
            <div key={l.learner_key} className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleSwitchFamilyLearner(l)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all ${
                  activeLearnerKey === l.learner_key
                    ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                    : 'bg-muted/50 text-foreground border-border hover:bg-muted'
                }`}
              >
                {l.learner_name} · {String(l.track_key || '').toUpperCase()} ({l.school_board || 'TNSB'}) · D{l.unlocked_day || 1}
              </button>
              {l.learner_key !== 'primary' && (
                <button
                  type="button"
                  onClick={() => handleDeleteFamilyLearner(l.learner_key)}
                  className="p-1.5 text-rose-400 hover:bg-rose-500/10 rounded-lg"
                  title="Remove family learner"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          )) : (
            <span className="text-xs text-muted-foreground">
              Primary Profile Active · Add LKG, 10th, NEET, or TNPSC siblings on one family account.
            </span>
          )}
        </div>

        {/* Inline Add Learner Form */}
        {isAddLearnerOpen && (
          <form onSubmit={handleAddFamilyLearner} className="p-3 rounded-2xl bg-muted/50 border border-sky-500/30 grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input
              type="text"
              value={newLearnerName}
              onChange={(e) => setNewLearnerName(e.target.value)}
              placeholder="Child / Learner Name (e.g. Kavya)"
              className="px-3 py-2 rounded-xl bg-background border border-border text-xs font-medium"
              required
            />
            <select
              value={newLearnerTrack}
              onChange={(e) => setNewLearnerTrack(e.target.value)}
              className="px-3 py-2 rounded-xl bg-background border border-border text-xs font-medium"
            >
              <option value="lkg">LKG Foundation</option>
              <option value="ukg">UKG Mastery</option>
              <option value="class_1">1st Standard</option>
              <option value="class_5">5th Standard</option>
              <option value="class_8">8th Standard</option>
              <option value="class_10">10th Board</option>
              <option value="class_12">12th Board (+2)</option>
              <option value="college_ug">College UG Degree</option>
              <option value="college_engg">College Engg (B.E/B.Tech)</option>
              <option value="neet">NEET UG</option>
              <option value="jee">JEE Main &amp; Adv</option>
              <option value="tnpsc_4">TNPSC Group 4</option>
              <option value="tnpsc_2">TNPSC Group 2/2A</option>
              <option value="tnpsc_1">TNPSC Group 1</option>
              <option value="tnusrb">TNUSRB SI / PC</option>
              <option value="trb_tet">TRB / TNTET</option>
              <option value="upsc">UPSC CSE</option>
              <option value="banking">Banking / SSC / RRB</option>
            </select>
            <select
              value={newLearnerBoard}
              onChange={(e) => setNewLearnerBoard(e.target.value as SchoolBoard)}
              className="px-3 py-2 rounded-xl bg-background border border-border text-xs font-medium"
            >
              <option value="TNSB">TNSB Samacheer Kalvi</option>
              <option value="CBSE">CBSE NCERT</option>
              <option value="ICSE_INTL">International (ICSE/IB)</option>
            </select>
            <button type="submit" className="px-3 py-2 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black rounded-xl text-xs">
              Save &amp; Switch
            </button>
          </form>
        )}

        {/* Adaptive Level Syllabus Blueprint & Term Exam Strip */}
        {adaptiveTemplate && (
          <div className="pt-2 border-t border-border/60 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-foreground">
                📘 {adaptiveTemplate.label} · ⏱️ {adaptiveTemplate.exam_pattern?.duration} · 📊 {adaptiveTemplate.exam_pattern?.marks} · {adaptiveTemplate.exam_pattern?.marking}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(adaptiveTemplate.term_options || []).map((term: any) => (
                  <button
                    key={term.key}
                    type="button"
                    onClick={() => {
                      setActiveTermKey(term.key);
                      const target = Math.min(Math.max(1, Number(term.start_day || 1)), maxUnlockedDay);
                      setPlayerDayNumber(target);
                    }}
                    className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-all ${
                      adaptiveTemplate.active_term?.key === term.key
                        ? 'bg-sky-500/20 text-sky-300 border-sky-500/50'
                        : 'bg-muted/40 text-muted-foreground border-border/60 hover:text-foreground'
                    }`}
                  >
                    {term.label} (D{term.start_day}–{term.end_day})
                  </button>
                ))}
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {(adaptiveTemplate.syllabus_units || []).map((u: any) => (
                <div key={u.code} className="p-2.5 rounded-2xl bg-muted/35 border border-border/70">
                  <div className="flex items-center justify-between gap-1 text-xs font-extrabold text-foreground">
                    <span className="truncate">{u.code}: {u.title}</span>
                    {u.weightage && <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 shrink-0">{u.weightage}</span>}
                  </div>
                  <div className="flex flex-wrap gap-1 mt-1.5">
                    {(Array.isArray(u.key_topics) ? u.key_topics : String(u.key_topics || '').split(/\s*,\s*/).filter(Boolean)).map((kt: string) => (
                      <span key={kt} className="text-[10px] px-1.5 py-0.5 rounded bg-background/80 text-muted-foreground border border-border/50">
                        {kt}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 2.5 4-PERSONA LEARNER STREAM SELECTOR BAR */}
      <div className="bg-muted/40 p-1.5 rounded-2xl border border-border/60 flex items-center gap-1 overflow-x-auto">
        {[
          { id: 'school', label: '🎒 School (1st to 12th)', desc: 'Samacheer Kalvi & CBSE' },
          { id: 'entrance', label: '🎯 NEET & JEE Entrances', desc: 'Medical & Engineering' },
          { id: 'career', label: '🏛️ TNPSC & Govt Career', desc: 'Group 1/2/4 & UPSC' },
          { id: 'college', label: '🎓 College & Skills', desc: 'Degree & Tech Programs' },
        ].map((st) => (
          <button
            key={st.id}
            onClick={() => {
              setActiveStream(st.id as LearnerStream);
              // Auto pick first course of stream if current does not match
              const match = ALL_COURSES.find(c => {
                if (st.id === 'school') return c.category.includes('school');
                if (st.id === 'entrance') return c.category.includes('entrance');
                if (st.id === 'career') return c.category.includes('tnpsc') || c.category.includes('upsc');
                if (st.id === 'college') return c.category.includes('college');
                return false;
              });
              if (match) handleSelectCourse(match);
            }}
            className={`flex-1 min-w-[140px] px-4 py-2 rounded-xl text-xs font-bold transition-all text-center ${
              activeStream === st.id
                ? 'bg-card text-primary shadow-sm border border-border/80'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            <div className="truncate">{st.label}</div>
          </button>
        ))}
      </div>

      {/* 3. PRIMARY VIEW MODE TABS */}
      <div className="flex border-b border-border/80 gap-3 overflow-x-auto pb-0.5">
        <button
          onClick={() => setActiveTab('daily_mission')}
          className={`pb-3 font-extrabold text-sm flex items-center gap-2 border-b-2 transition-all shrink-0 ${
            activeTab === 'daily_mission'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Calendar className="w-4 h-4" />
          <span>📅 Today&apos;s Mission (365×8 Cockpit)</span>
        </button>

        <button
          onClick={() => setActiveTab('curriculum_grid')}
          className={`pb-3 font-extrabold text-sm flex items-center gap-2 border-b-2 transition-all shrink-0 ${
            activeTab === 'curriculum_grid'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <BookOpen className="w-4 h-4" />
          <span>📚 365-Day Sequential Roadmap</span>
        </button>

        {selectedCourse.id.startsWith('tnpsc') && (
          <button
            onClick={() => setActiveTab('tnpsc_plan')}
            className={`pb-3 font-extrabold text-sm flex items-center gap-2 border-b-2 transition-all shrink-0 ${
              activeTab === 'tnpsc_plan'
                ? 'border-indigo-500 text-indigo-400'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Target className="w-4 h-4 text-indigo-400" />
            <span>🏛️ TNPSC Centum Plan</span>
          </button>
        )}

        <button
          onClick={() => setActiveTab('ambitions')}
          className={`pb-3 font-extrabold text-sm flex items-center gap-2 border-b-2 transition-all shrink-0 ${
            activeTab === 'ambitions'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Compass className="w-4 h-4" />
          <span>⭐ Career Ambitions</span>
          <span className="text-[10px] px-2 py-0.5 bg-amber-500/10 text-amber-500 border border-amber-500/30 rounded-full font-bold">
            {currentAmbitionObj.short}
          </span>
        </button>
      </div>

      {/* 3.5. TNPSC GROUP 2 MASTER FOCUS HUB */}
      {activeTab === 'tnpsc_plan' && (
        <TNPSCGroup2StudyHub
          onOpenTest={() => setIsOnlineTestModalOpen(true)}
          onOpenExplainer={(day) => {
            setExplainerDayNumber(day);
            setIsExplainerModalOpen(true);
          }}
        />
      )}

      {/* 4. TAB 1: Today's Mission (8-Hour Curated Plan + Daily Cockpit) */}
      {activeTab === 'daily_mission' && (
        <div className="space-y-5">
          {Array.isArray(dailySchedule?.sessions) && dailySchedule.sessions.length > 0 && (
            <div className="bg-card border border-border/80 rounded-3xl p-4 space-y-3 shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-[10px] font-black uppercase tracking-wider text-emerald-400">
                    365×8 Hourly Plan · Day {dailySchedule.day_number} of 365
                  </span>
                  <h3 className="text-sm md:text-base font-black text-foreground">
                    {dailySchedule.theme_of_day || selectedCourse.title}
                  </h3>
                </div>
                {dailySchedule.is_admin_customized && (
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                    ☁️ Admin Curated Schedule
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {dailySchedule.sessions.map((s: any) => (
                  <div key={s.session_number} className="p-3 rounded-2xl bg-muted/40 border border-border/70 flex flex-col justify-between gap-2">
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
                        <span className="text-primary">Hour {s.session_number} ({s.time_window || s.slot_time}) · {s.subject}</span>
                        {s.is_admin_customized && (
                          <span className="text-[9px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-400 font-bold">CURATED</span>
                        )}
                      </div>
                      <p className="text-xs font-bold text-foreground mt-1">{s.topic_title}</p>
                      <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">{s.micro_note}</p>
                    </div>
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {s.youtube_url && (
                        <button
                          type="button"
                          onClick={() => setSelectedHourVideo(s)}
                          className="px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[11px] font-bold hover:bg-rose-500/25 transition"
                        >
                          ▶ Watch Focus Video
                        </button>
                      )}
                      {s.content_url && (
                        <a
                          href={s.content_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2.5 py-1 rounded-lg bg-sky-500/15 text-sky-300 border border-sky-500/30 text-[11px] font-bold"
                        >
                          📄 Study Content ↗
                        </a>
                      )}
                      {(s.has_ai_content || s.ai_content_markdown || s.ai_content_json) && (
                        <button
                          type="button"
                          onClick={() => setSelectedHourPreview(s)}
                          className="px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-bold"
                        >
                          🤖 Read AI Notes
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {selectedHourPreview && (
            <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4" onClick={() => setSelectedHourPreview(null)}>
              <div className="bg-card border border-border rounded-3xl max-w-2xl w-full max-h-[85vh] overflow-y-auto p-5 space-y-3" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[10px] font-black uppercase text-emerald-400">
                      Hour {selectedHourPreview.session_number} · {selectedHourPreview.subject}
                    </span>
                    <h3 className="text-base font-black text-foreground">{selectedHourPreview.topic_title}</h3>
                  </div>
                  <button type="button" className="px-3 py-1 rounded-xl bg-muted text-xs font-bold" onClick={() => setSelectedHourPreview(null)}>
                    Close
                  </button>
                </div>
                {selectedHourPreview.ai_content_json?.overview && (
                  <div className="p-3 rounded-2xl bg-muted/40 text-xs whitespace-pre-line">
                    <strong className="block mb-1 text-primary">Overview</strong>
                    {selectedHourPreview.ai_content_json.overview}
                  </div>
                )}
                {selectedHourPreview.ai_content_json?.tamilExplanation && (
                  <div className="p-3 rounded-2xl bg-muted/40 text-xs whitespace-pre-line">
                    <strong className="block mb-1 text-emerald-400">தமிழ் விளக்கம்</strong>
                    {selectedHourPreview.ai_content_json.tamilExplanation}
                  </div>
                )}
                {!selectedHourPreview.ai_content_json && selectedHourPreview.ai_content_markdown && (
                  <div className="p-3 rounded-2xl bg-muted/40 text-xs whitespace-pre-line">
                    {selectedHourPreview.ai_content_markdown}
                  </div>
                )}
              </div>
            </div>
          )}

          {selectedHourVideo && (
            <div className="fixed inset-0 z-50 bg-black/80 flex items-center justify-center p-4" onClick={() => setSelectedHourVideo(null)}>
              <div className="max-w-3xl w-full space-y-2" onClick={(e) => e.stopPropagation()}>
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    className="px-3 py-1 rounded-xl bg-slate-800 text-slate-200 text-xs font-bold hover:bg-slate-700"
                    onClick={() => setSelectedHourVideo(null)}
                  >
                    ✕ Close Video
                  </button>
                </div>
                <ImmersiveVideoWebPlayer
                  videoId={selectedHourVideo.youtube_url}
                  title={`Hour ${selectedHourVideo.session_number} · ${selectedHourVideo.topic_title || selectedHourVideo.subject || 'Lesson'}`}
                  channelName="AISOLOGY Focus Classroom"
                  summary={selectedHourVideo.micro_note}
                  durationMinutes={60}
                />
              </div>
            </div>
          )}

          <TutODailyPlannerCockpit 
            course={selectedCourse}
            selectedBoard={selectedBoard}
            activeAmbitionId={activeAmbitionId}
            onSelectAmbition={handleSelectAmbition}
            dayNumber={playerDayNumber}
            onChangeDayNumber={(newDay) => setPlayerDayNumber(newDay)}
            onOpenExplainer={(day, topic) => {
              setExplainerDayNumber(day);
              setIsExplainerModalOpen(true);
            }}
            onOpenTest={(category, subject) => {
              setIsOnlineTestModalOpen(true);
            }}
            onOpenCoursePlayer={(day) => {
              setPlayerDayNumber(day);
              setIsCoursePlayerOpen(true);
            }}
            userPhone={userPhone}
            registeredAcademicClass={registeredAcademicClass}
          />
        </div>
      )}

      {/* 5. TAB 2: 365-Day Curriculum Roadmap Grid */}
      {activeTab === 'curriculum_grid' && (
        <div className="space-y-4">
          <div className="flex justify-between items-end mb-2">
            <div>
              <h2 className="text-xl md:text-2xl font-black text-foreground">Whole Year Academic Roadmap</h2>
              <p className="text-muted-foreground text-xs">365 progressive daily missions aligned with official syllabus.</p>
            </div>
            <div className="text-right">
              <span className="bg-primary/10 text-primary text-xs font-bold px-3 py-1.5 rounded-full border border-primary/20">
                {completedDays.size} / {adminReleasedDays.length} Days Completed
              </span>
            </div>
          </div>

          {isLoadingDays ? (
            <div className="text-center py-24 text-primary font-bold flex flex-col items-center gap-3">
              <div className="w-8 h-8 border-3 border-primary border-t-transparent rounded-full animate-spin" />
              <span className="text-xs text-muted-foreground">Loading OCI Curriculum Roadmap...</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {adminReleasedDays.map((day) => {
                const isDone = completedDays.has(day.dayNumber);
                const isLocked = day.dayNumber > maxUnlockedDay;
                return (
                  <div 
                    key={day.dayNumber}
                    onClick={() => !isLocked && handleOpenDay(day.dayNumber)}
                    className={`rounded-3xl p-5 border transition-all flex flex-col justify-between ${
                      isLocked
                        ? 'border-border/60 bg-muted/40 opacity-60 cursor-not-allowed'
                        : isDone 
                        ? 'border-emerald-500/30 bg-card hover:border-emerald-500/50 cursor-pointer shadow-sm' 
                        : 'border-border bg-card hover:border-primary/50 shadow-sm cursor-pointer'
                    }`}
                  >
                    <div>
                      <div className="flex justify-between items-start mb-3">
                        <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-black text-sm ${
                          isDone ? 'bg-emerald-500/20 text-emerald-500' : 'bg-primary/10 text-primary'
                        }`}>
                          D{day.dayNumber}
                        </div>
                        {isDone ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                        ) : isLocked ? (
                          <Lock className="w-4 h-4 text-muted-foreground" />
                        ) : (
                          <div className="px-2 py-0.5 bg-muted text-muted-foreground rounded-lg text-[11px] font-bold flex items-center gap-1">
                            <Clock className="w-3 h-3" /> ~45m
                          </div>
                        )}
                      </div>
                      
                      <h3 className="font-bold text-foreground mb-1 line-clamp-1 text-sm">{day.chapterTitle}</h3>
                      <p className="text-xs text-muted-foreground line-clamp-2 mb-3">{day.topicTitle}</p>
                      {isLocked && (
                        <p className="text-[11px] text-amber-500 font-bold mb-2">🔒 Complete Day {day.dayNumber - 1} to unlock</p>
                      )}
                      
                      <div className="flex gap-2 mb-3">
                        <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 bg-muted text-muted-foreground rounded">
                          {day.subject}
                        </span>
                        <span className="text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 bg-primary/10 text-primary rounded">
                          {day.totalXpReward} XP
                        </span>
                      </div>
                    </div>

                    {/* Quick Action Footer: Topic Notes & Start Day */}
                    <div className="mt-2 pt-3 border-t border-border flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setExplainerDayNumber(day.dayNumber);
                          setIsExplainerModalOpen(true);
                        }}
                        className="text-xs font-bold text-primary hover:underline flex items-center gap-1 px-2 py-1 rounded"
                        title="Read daily topic notes & micro-quiz"
                      >
                        <BookOpen className="w-3.5 h-3.5" />
                        <span>Notes</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          if (!isLocked) handleOpenDay(day.dayNumber);
                        }}
                        disabled={isLocked}
                        className={`text-xs font-bold flex items-center gap-1 py-1 px-2.5 rounded-xl transition-colors ${
                          isLocked 
                            ? 'text-muted-foreground/60 cursor-not-allowed' 
                            : 'text-foreground hover:bg-muted'
                        }`}
                      >
                        <span>Start</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 6. TAB 3: Futuristic Ambition Tracks Hub */}
      {activeTab === 'ambitions' && (
        <div className="space-y-6">
          <div>
            <h2 className="text-xl md:text-2xl font-black text-foreground">Futuristic Career Ambition Tracks</h2>
            <p className="text-muted-foreground text-xs">
              Early foundational reasoning, governance, robotics, medicine, and deep science alongside your school curriculum.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {FEATURED_JUNIOR_COURSES.map((amb) => {
              const isSelected = amb.id === activeAmbitionId;
              return (
                <div
                  key={amb.id}
                  onClick={() => handleSelectAmbition(amb.id)}
                  className={`rounded-3xl p-6 border-2 transition-all cursor-pointer flex flex-col justify-between bg-card ${
                    isSelected
                      ? 'border-primary shadow-lg ring-2 ring-primary/20'
                      : 'border-border hover:border-border/80'
                  }`}
                >
                  <div>
                    <div className="flex justify-between items-start mb-4">
                      <span className="text-4xl">{amb.icon || '⭐'}</span>
                      {isSelected ? (
                        <span className="bg-primary text-primary-foreground text-xs font-bold px-3 py-1 rounded-full flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Active Aim
                        </span>
                      ) : (
                        <span className="text-xs font-bold text-muted-foreground bg-muted px-2.5 py-1 rounded-full">
                          Select
                        </span>
                      )}
                    </div>

                    <h3 className="text-lg font-black text-foreground mb-1">
                      {amb.short}
                    </h3>
                    <p className="text-xs text-primary font-bold mb-2">
                      {amb.title}
                    </p>
                    <p className="text-xs text-muted-foreground line-clamp-2 mb-4">
                      {amb.subtitle}
                    </p>

                    <div className="space-y-1.5 mb-4">
                      <p className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider">Key Foundation Units:</p>
                      {amb.subjects?.slice(0, 3).map((sub, i) => (
                        <div key={i} className="flex items-center gap-1.5 text-xs text-foreground/80">
                          <span>{sub.icon}</span>
                          <span className="truncate">{sub.name}</span>
                        </div>
                      ))}
                    </div>
                  </div>

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      handleSelectAmbition(amb.id);
                      setActiveTab('daily_mission');
                    }}
                    className={`w-full py-2.5 rounded-xl font-bold text-xs flex items-center justify-center gap-2 transition-all ${
                      isSelected
                        ? 'bg-primary text-primary-foreground'
                        : 'bg-muted text-foreground hover:bg-muted/80'
                    }`}
                  >
                    <span>{isSelected ? 'Open in Daily Planner' : 'Set as My Ambition'}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 7. COURSE SELECTION MODAL (Comprehensive & Clean) */}
      {isCoursePickerOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-background/80 backdrop-blur-md animate-in fade-in duration-150">
          <div className="relative w-full max-w-2xl bg-card border border-border rounded-3xl p-6 shadow-2xl space-y-4 max-h-[85vh] flex flex-col">
            <div className="flex justify-between items-center">
              <div>
                <h3 className="text-lg font-black text-foreground">Select Course or Exam Track</h3>
                <p className="text-xs text-muted-foreground">Pick from School standards, Competitive exams, or College degrees.</p>
              </div>
              <button
                onClick={() => setIsCoursePickerOpen(false)}
                className="p-2 text-muted-foreground hover:text-foreground rounded-full hover:bg-muted"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Search Input */}
            <div className="relative">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-3" />
              <input
                type="text"
                value={courseSearchQuery}
                onChange={(e) => setCourseSearchQuery(e.target.value)}
                placeholder="Search by class, exam or subject (e.g. 10th, NEET, TNPSC, Physics)..."
                className="w-full pl-9 pr-4 py-2.5 bg-muted/60 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-primary"
              />
            </div>

            {/* Courses List */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {filteredCourses.map((c) => (
                <div
                  key={c.id}
                  onClick={() => handleSelectCourse(c)}
                  className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                    c.id === selectedCourse.id
                      ? 'border-primary bg-primary/5'
                      : 'border-border/60 bg-muted/20 hover:border-border hover:bg-muted/50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 mb-0.5">
                      <span className="text-xs font-bold text-foreground truncate">{c.title}</span>
                      <span className="text-[10px] px-2 py-0.2 bg-muted text-muted-foreground rounded uppercase font-bold">
                        {c.board}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground truncate">{c.subtitle}</p>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 8. Modals */}
      {isOnboardingModalOpen && (
        <StudentOnboardingWebModal 
          isOpen={isOnboardingModalOpen}
          onClose={() => setIsOnboardingModalOpen(false)}
          onComplete={(course, board, profile) => {
            setSelectedCourse(course);
            setSelectedBoard(board);
            if (profile.academicClass) {
              setRegisteredAcademicClass(profile.academicClass);
            }
            if (profile.areaOfInterest) {
              const matched = FEATURED_JUNIOR_COURSES.find(c => c.id.includes(profile.areaOfInterest));
              if (matched) handleSelectAmbition(matched.id);
            }
            setIsOnboardingModalOpen(false);
          }}
        />
      )}

      {isOnlineTestModalOpen && (
        <TutOOnlineTestWebModal 
          isOpen={isOnlineTestModalOpen}
          onClose={() => setIsOnlineTestModalOpen(false)}
          course={selectedCourse}
        />
      )}

      {isExplainerModalOpen && (
        <TutOTopicExplainerWebModal 
          isOpen={isExplainerModalOpen}
          onClose={() => setIsExplainerModalOpen(false)}
          course={selectedCourse}
          initialDayNumber={explainerDayNumber}
          onOpenTest={(category, subject) => {
            setIsExplainerModalOpen(false);
            setIsOnlineTestModalOpen(true);
          }}
        />
      )}

      {isCoursePlayerOpen && (
        <TutODayCoursePlayerWebModal 
          isOpen={isCoursePlayerOpen}
          onClose={() => setIsCoursePlayerOpen(false)}
          dayNumber={playerDayNumber}
          course={selectedCourse}
          onDayComplete={async (d) => {
            if (activeLearnerKey !== 'primary') {
              const { toggleDayCompletion } = await import('@/data/curriculum/wholeYearDayPlanEngine');
              await toggleDayCompletion(storageCourseKey, d);
            }
            const newDoneSet = new Set([...completedDays, d]);
            setCompletedDays(newDoneSet);
            await refreshReleasedDays(selectedCourse.id, selectedCourse.title, selectedBoard, newDoneSet);
            const maxDay = await getMaxUnlockedDay(storageCourseKey);
            setMaxUnlockedDay(maxDay);
          }}
        />
      )}
    </div>
  );
}
