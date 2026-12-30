'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { createClient } from '@/lib/supabase/client';
import { Shield, Users, ArrowRight, Activity, CheckCircle, BookOpen, Layers } from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';

export default function AdminOverviewPage() {
  return (
    <Suspense fallback={<div className="p-6 text-xs text-muted-foreground">Loading admin overview...</div>}>
      <AdminOverviewInner />
    </Suspense>
  );
}

function AdminOverviewInner() {
  const searchParams = useSearchParams();
  const isEmbed = searchParams.get('embed') === 'true';
  const getHref = (path: string) => (isEmbed ? `${path}?embed=true` : path);

  const [stats, setStats] = useState({
    totalProfiles: 0,
    completeProfiles: 0,
    loading: true,
  });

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
  }, []);

  return (
    <div className="flex h-full flex-col p-6 space-y-6 max-w-5xl mx-auto">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-black tracking-tight flex items-center gap-3">
          <Shield className="w-7 h-7 text-primary" />
          AISOLOGY Education Admin
        </h1>
        <p className="text-xs text-muted-foreground">
          Manage courses, 300×8 daily plans, student submissions, and registered learner accounts.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <Card className="bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Registered Learners
            </CardTitle>
            <Users className="w-4 h-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold">{stats.loading ? '...' : stats.totalProfiles}</div>
            <p className="text-xs text-muted-foreground mt-1">Active student &amp; educator profiles</p>
          </CardContent>
        </Card>

        <Card className="bg-card border-border">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
              Completed Onboarding
            </CardTitle>
            <CheckCircle className="w-4 h-4 text-emerald-500" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold text-emerald-500">
              {stats.loading ? '...' : stats.completeProfiles}
            </div>
            <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1">
              <Activity className="w-3 h-3" /> Track &amp; PIN verified
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <Link href={getHref('/admin/tuto')} className="group">
          <Card className="h-full border-emerald-500/30 hover:border-emerald-400/60 bg-emerald-500/5 transition-all">
            <CardHeader>
              <div className="flex items-center justify-between mb-2">
                <div className="p-3 rounded-xl bg-emerald-500/10 text-emerald-400">
                  <BookOpen className="w-6 h-6" />
                </div>
                <ArrowRight className="w-5 h-5 text-muted-foreground group-hover:text-emerald-400 group-hover:translate-x-1 transition-all" />
              </div>
              <CardTitle className="text-lg">TutO Content Studio &amp; Submissions</CardTitle>
              <CardDescription>
                Manage LKG–25 courses, review student task submissions, edit day plans &amp; question banks.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>

        <Link href={getHref('/admin/curriculum')} className="group">
          <Card className="h-full border-border hover:border-primary/50 transition-all">
            <CardHeader>
              <div className="flex items-center justify-between mb-2">
                <div className="p-3 rounded-xl bg-primary/10 text-primary">
                  <Layers className="w-6 h-6" />
                </div>
                <ArrowRight className="w-5 h-5 text-muted-foreground group-hover:text-primary group-hover:translate-x-1 transition-all" />
              </div>
              <CardTitle className="text-lg">Curriculum Syllabus Registry</CardTitle>
              <CardDescription>
                Inspect official Samacheer, CBSE, Entrance &amp; Degree topic coverage.
              </CardDescription>
            </CardHeader>
          </Card>
        </Link>
      </div>
    </div>
  );
}
