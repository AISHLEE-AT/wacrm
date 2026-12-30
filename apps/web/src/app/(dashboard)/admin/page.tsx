'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { useAuth } from '@/hooks/use-auth';
import {
  Shield,
  Users,
  ArrowRight,
  Activity,
  CheckCircle,
  BookOpen,
  Layers,
  Award,
  Search,
  Save,
  RefreshCw,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

const API_BASE = 'https://api.aisology.win';

interface CrmUserRow {
  phone: string;
  full_name?: string;
  role?: string;
  app_role?: string;
  main_category?: string;
  staff_role?: string;
  exam_goal?: string;
  academic_class?: string;
  unlocked_day?: number;
  district?: string;
  pincode?: string;
}

export default function AdminOverviewPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-muted-foreground">Loading admin CRM...</div>}>
      <AdminOverviewInner />
    </Suspense>
  );
}

function AdminOverviewInner() {
  const searchParams = useSearchParams();
  const isEmbed = searchParams.get('embed') === 'true';
  const getHref = (path: string) => (isEmbed ? `${path}?embed=true` : path);
  const { user, profile } = useAuth();

  const [stats, setStats] = useState({
    totalProfiles: 0,
    completeProfiles: 0,
    loading: true,
  });
  const [crmStats, setCrmStats] = useState<any>(null);
  const [crmUsers, setCrmUsers] = useState<CrmUserRow[]>([]);
  const [crmLoading, setCrmLoading] = useState(false);
  const [crmError, setCrmError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [drafts, setDrafts] = useState<Record<string, { role: string; staff_authority: string; course_id: string; current_day: string }>>({});
  const [savingPhone, setSavingPhone] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const resolveAdminPhone = useCallback(() => {
    const raw =
      user?.phone ||
      (profile as any)?.phone ||
      (profile as any)?.whatsapp ||
      (typeof window !== 'undefined'
        ? localStorage.getItem('user-phone') || localStorage.getItem('supro_phone') || ''
        : '');
    return String(raw).replace(/\D/g, '').slice(-10);
  }, [user, profile]);

  const loadCrmDirectory = useCallback(async (qStr: string, rFilter: string) => {
    const adminPhone = resolveAdminPhone();
    if (adminPhone.length < 10) {
      setCrmError('Sign in with an authorized Admin phone (e.g. 9486335870) to manage users.');
      return;
    }
    setCrmLoading(true);
    setCrmError(null);
    try {
      const url = `${API_BASE}/api/edu/admin/users?admin_phone=${encodeURIComponent(adminPhone)}&search=${encodeURIComponent(qStr)}&role=${encodeURIComponent(rFilter)}&limit=60`;
      const res = await fetch(url, { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) {
        setCrmError(data?.error || 'Admin permission required to load CRM directory.');
        setCrmUsers([]);
      } else {
        const list: CrmUserRow[] = Array.isArray(data.users) ? data.users : [];
        setCrmUsers(list);
        setCrmStats(data.stats || null);
        const nextDrafts: Record<string, { role: string; staff_authority: string; course_id: string; current_day: string }> = {};
        for (const u of list) {
          nextDrafts[u.phone] = {
            role: String(u.app_role || u.role || 'student').toLowerCase(),
            staff_authority: String(u.staff_role || 'none').toLowerCase(),
            course_id: String(u.exam_goal || u.academic_class || 'class_10'),
            current_day: String(u.unlocked_day || 1),
          };
        }
        setDrafts(nextDrafts);
      }
    } catch {
      setCrmError('Failed to connect to AISOLOGY Admin CRM API.');
    } finally {
      setCrmLoading(false);
    }
  }, [resolveAdminPhone]);

  useEffect(() => {
    async function loadStats() {
      try {
        const supabase = createClient();
        const profilesRes = await supabase.from('profiles').select('id, profile_complete', { count: 'exact' });
        const totalProfiles = profilesRes.count || 0;
        const completeProfiles = profilesRes.data?.filter((p: any) => p.profile_complete).length || 0;
        setStats({ totalProfiles, completeProfiles, loading: false });
      } catch {
        setStats((prev) => ({ ...prev, loading: false }));
      }
    }
    loadStats();
    loadCrmDirectory('', 'all');
  }, [loadCrmDirectory]);

  const handleSaveUser = async (targetPhone: string) => {
    const adminPhone = resolveAdminPhone();
    const d = drafts[targetPhone];
    if (!d || adminPhone.length < 10) return;
    setSavingPhone(targetPhone);
    setToastMsg(null);
    try {
      const roleRes = await fetch(`${API_BASE}/api/edu/admin/users/role`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          admin_phone: adminPhone,
          target_phone: targetPhone,
          app_role: d.role,
          staff_role: d.staff_authority,
          pincode: 'ALL',
        }),
      });
      const roleJson = await roleRes.json();
      if (!roleRes.ok) throw new Error(roleJson?.error || 'Role update failed');

      const courseRes = await fetch(`${API_BASE}/api/edu/admin/users/course`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          admin_phone: adminPhone,
          target_phone: targetPhone,
          track_key: d.course_id,
          unlocked_day: Number(d.current_day) || 1,
        }),
      });
      if (!courseRes.ok) {
        const cJson = await courseRes.json().catch(() => ({}));
        throw new Error(cJson?.error || 'Course update failed');
      }

      setToastMsg(`Saved role (${d.role}) & track (${d.course_id} · Day ${d.current_day}) for @${targetPhone}`);
      await loadCrmDirectory(search, roleFilter);
    } catch (err: any) {
      setToastMsg(`Error: ${err?.message || 'Update failed'}`);
    } finally {
      setSavingPhone(null);
    }
  };

  return (
    <div className="flex h-full flex-col p-6 space-y-6 max-w-6xl mx-auto">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-black tracking-tight flex items-center gap-3">
            <Shield className="w-7 h-7 text-amber-400" />
            AISOLOGY Admin CRM Command Center
          </h1>
          <p className="text-xs text-muted-foreground">
            Manage Course Builder (TutO), Test Builder (TestO), Curriculum &amp; User Roles across Web &amp; Mobile.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadCrmDirectory(search, roleFilter)}
          className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 self-start"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${crmLoading ? 'animate-spin' : ''}`} />
          <span>Refresh CRM</span>
        </button>
      </div>

      {/* Live CRM KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
        <Card className="bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <CardTitle className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              CRM Accounts
            </CardTitle>
            <Users className="w-4 h-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black">{crmStats?.total_users ?? (stats.loading ? '...' : stats.totalProfiles)}</div>
            <p className="text-[11px] text-muted-foreground mt-0.5">Live registered users</p>
          </CardContent>
        </Card>

        <Card className="bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <CardTitle className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              Students
            </CardTitle>
            <CheckCircle className="w-4 h-4 text-emerald-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black text-emerald-400">
              {crmStats?.student_count ?? (stats.loading ? '...' : stats.completeProfiles)}
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">Active learner role</p>
          </CardContent>
        </Card>

        <Card className="bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <CardTitle className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              Educators &amp; Parents
            </CardTitle>
            <Activity className="w-4 h-4 text-sky-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black text-sky-400">
              {crmStats ? (Number(crmStats.educator_count || 0) + Number(crmStats.parent_count || 0)) : '...'}
            </div>
            <p className="text-[11px] text-muted-foreground mt-0.5">Assigned staff &amp; family</p>
          </CardContent>
        </Card>

        <Card className="bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-1.5">
            <CardTitle className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">
              CBT Attempts
            </CardTitle>
            <Award className="w-4 h-4 text-amber-400" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black text-amber-400">{crmStats?.total_cbt_attempts ?? '...'}</div>
            <p className="text-[11px] text-muted-foreground mt-0.5">TestO secure submissions</p>
          </CardContent>
        </Card>
      </div>

      {/* Course Builder, Test Builder & Curriculum Launchers */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Link href={getHref('/admin/tuto')} className="group">
          <Card className="h-full border-emerald-500/35 hover:border-emerald-400/70 bg-emerald-500/5 transition-all">
            <CardHeader>
              <div className="flex items-center justify-between mb-1.5">
                <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-400">
                  <BookOpen className="w-5 h-5" />
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-emerald-400 group-hover:translate-x-1 transition-all" />
              </div>
              <CardTitle className="text-base">Course Builder (TutO)</CardTitle>
              <CardDescription className="text-xs">
                Manage LKG–25 courses, 365×8 daily plans, YouTube links &amp; AI content.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>

        <Link href={getHref('/admin/tuto')} className="group">
          <Card className="h-full border-sky-500/35 hover:border-sky-400/70 bg-sky-500/5 transition-all">
            <CardHeader>
              <div className="flex items-center justify-between mb-1.5">
                <div className="p-2.5 rounded-xl bg-sky-500/15 text-sky-400">
                  <Award className="w-5 h-5" />
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-sky-400 group-hover:translate-x-1 transition-all" />
              </div>
              <CardTitle className="text-base">Test Builder (TestO CBT)</CardTitle>
              <CardDescription className="text-xs">
                Create secure banking/NTA CBT exams, AI series, PYQs &amp; security toggles.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>

        <Link href={getHref('/admin/curriculum')} className="group">
          <Card className="h-full border-purple-500/35 hover:border-purple-400/70 bg-purple-500/5 transition-all">
            <CardHeader>
              <div className="flex items-center justify-between mb-1.5">
                <div className="p-2.5 rounded-xl bg-purple-500/15 text-purple-400">
                  <Layers className="w-5 h-5" />
                </div>
                <ArrowRight className="w-4 h-4 text-muted-foreground group-hover:text-purple-400 group-hover:translate-x-1 transition-all" />
              </div>
              <CardTitle className="text-base">Curriculum Syllabus Registry</CardTitle>
              <CardDescription className="text-xs">
                Inspect official Samacheer, CBSE, Entrance &amp; Degree topic coverage.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
      </div>

      {/* Live Users & Role Management CRM */}
      <Card className="border-amber-500/30 bg-card/90">
        <CardHeader className="space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <CardTitle className="text-lg flex items-center gap-2">
                <Users className="w-5 h-5 text-amber-400" />
                User &amp; Role Management CRM
              </CardTitle>
              <CardDescription className="text-xs">
                Assign Student, Parent, Educator, Counselor, Admin or Pincode Staff authority per registered phone.
              </CardDescription>
            </div>
            {toastMsg ? (
              <span className="text-xs font-bold px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                {toastMsg}
              </span>
            ) : null}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') loadCrmDirectory(search, roleFilter);
                }}
                placeholder="Search by name, phone, course or district..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-background border border-border text-xs"
              />
            </div>
            <select
              value={roleFilter}
              onChange={(e) => {
                setRoleFilter(e.target.value);
                loadCrmDirectory(search, e.target.value);
              }}
              className="px-3 py-2 rounded-xl bg-background border border-border text-xs font-semibold"
            >
              <option value="all">All Roles</option>
              <option value="student">Student</option>
              <option value="parent">Parent</option>
              <option value="educator">Educator</option>
              <option value="counselor">Counselor</option>
              <option value="admin">Admin</option>
            </select>
            <button
              type="button"
              onClick={() => loadCrmDirectory(search, roleFilter)}
              className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-extrabold text-xs"
            >
              Filter
            </button>
          </div>
        </CardHeader>

        <CardContent className="space-y-2.5">
          {crmError ? (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-300">
              {crmError}
            </div>
          ) : crmLoading ? (
            <p className="text-xs text-muted-foreground py-4">Loading live CRM directory...</p>
          ) : crmUsers.length === 0 ? (
            <p className="text-xs text-muted-foreground py-4">No matching users found.</p>
          ) : (
            crmUsers.map((u) => {
              const d = drafts[u.phone] || {
                role: u.app_role || 'student',
                staff_authority: u.staff_role || 'none',
                course_id: u.exam_goal || u.academic_class || 'class_10',
                current_day: String(u.unlocked_day || 1),
              };
              return (
                <div
                  key={u.phone}
                  className="p-3 rounded-xl bg-background/60 border border-border flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-foreground truncate">
                      {u.full_name || 'AISOLOGY User'}{' '}
                      <span className="text-xs font-mono text-emerald-400">@{u.phone}</span>
                    </p>
                    <p className="text-[11px] text-muted-foreground">
                      {u.district || 'Tamil Nadu'} {u.pincode ? `(${u.pincode})` : ''} · Category: {u.main_category || u.app_role || u.role || 'student'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <select
                      aria-label={`Role for ${u.phone}`}
                      value={d.role}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [u.phone]: { ...d, role: e.target.value },
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs font-bold"
                    >
                      <option value="student">Student</option>
                      <option value="parent">Parent</option>
                      <option value="educator">Educator</option>
                      <option value="counselor">Counselor</option>
                      <option value="admin">Admin</option>
                    </select>

                    <select
                      aria-label={`Staff authority for ${u.phone}`}
                      value={d.staff_authority}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [u.phone]: { ...d, staff_authority: e.target.value },
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-background border border-border text-xs"
                    >
                      <option value="none">Staff: None</option>
                      <option value="pincode_manager">Pincode Manager</option>
                      <option value="pincode_admin">Pincode Admin</option>
                      <option value="app_admin">App Admin</option>
                    </select>

                    <input
                      aria-label={`Course for ${u.phone}`}
                      type="text"
                      value={d.course_id}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [u.phone]: { ...d, course_id: e.target.value },
                        }))
                      }
                      className="w-28 px-2 py-1.5 rounded-lg bg-background border border-border text-xs font-mono"
                      placeholder="CLASS_10"
                    />

                    <input
                      aria-label={`Day for ${u.phone}`}
                      type="number"
                      min={1}
                      max={365}
                      value={d.current_day}
                      onChange={(e) =>
                        setDrafts((prev) => ({
                          ...prev,
                          [u.phone]: { ...d, current_day: e.target.value },
                        }))
                      }
                      className="w-16 px-2 py-1.5 rounded-lg bg-background border border-border text-xs text-center"
                    />

                    <button
                      type="button"
                      disabled={savingPhone === u.phone}
                      onClick={() => handleSaveUser(u.phone)}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-extrabold text-xs inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingPhone === u.phone ? '...' : 'Save'}</span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </CardContent>
      </Card>
    </div>
  );
}

