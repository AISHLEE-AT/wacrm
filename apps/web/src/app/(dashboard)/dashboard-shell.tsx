"use client";

import { useCallback, useEffect, useState, useRef, Suspense } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import { FloatingDock } from "@/components/layout/floating-dock";
import { Header } from "@/components/layout/header";
import { PresenceHeartbeat } from "@/components/presence/presence-heartbeat";
import { checkIsAdmin } from "@/lib/auth/admin";
import { createClient } from "@/lib/supabase/client";

function DashboardShellInner({ children }: { children: React.ReactNode }) {
  const { user, profile, loading, profileLoading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [isEmbed, setIsEmbed] = useState<boolean>(() => {
    if (typeof window === "undefined") return false;
    return (
      searchParams.get("embed") === "true" ||
      sessionStorage.getItem("supro_is_embed") === "true" ||
      document.documentElement.classList.contains("is-native-app") ||
      document.body.classList.contains("is-native-app") ||
      document.cookie.includes("supro_is_embed=true")
    );
  });

  useEffect(() => {
    if (searchParams.get("embed") === "true") {
      setIsEmbed(true);
      if (typeof window !== "undefined") {
        sessionStorage.setItem("supro_is_embed", "true");
        document.cookie = "supro_is_embed=true; path=/; max-age=86400";
      }
    }
  }, [searchParams]);

  const isAdmin = checkIsAdmin(user, profile ?? undefined);

  useEffect(() => {
    // If not loading, no user/profile, and NOT running inside mobile embed/native app, redirect to login
    if (!loading && !profileLoading && !user && !profile && !isEmbed) {
      const hasToken =
        typeof window !== "undefined" &&
        (Boolean(localStorage.getItem("sb-access-token")) ||
          document.cookie.includes("sb-access-token="));
      if (!hasToken) {
        router.push("/login");
        return;
      }
    }
  }, [user, profile, loading, profileLoading, isAdmin, pathname, router, isEmbed]);

  const supabase = createClient();
  const lastTrackedModuleRef = useRef<string | null>(null);

  useEffect(() => {
    if (!user || !profile || !pathname) return;

    const topLevelModules = ['/dashboard', '/tuto', '/admissions', '/sia', '/ai-assistant', '/profile', '/admin'];
    
    const currentModule = topLevelModules.find(m => pathname === m || pathname.startsWith(`${m}/`));
    
    if (currentModule && lastTrackedModuleRef.current !== currentModule) {
      lastTrackedModuleRef.current = currentModule;
      
      // Fire and forget
      supabase
        .from('profiles')
        .update({ default_module: currentModule })
        .eq('id', user.id)
        .then(({ error }) => {
          if (error) console.error("Failed to update last visited module:", error);
        });
    }
  }, [pathname, user, profile, supabase]);

  if (loading) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <div className="flex flex-col items-center gap-3">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
          <p className="text-sm text-muted-foreground">Loading...</p>
        </div>
      </div>
    );
  }

  if (isEmbed) {
    return (
      <div className="flex h-screen overflow-hidden bg-background">
        <main className="flex-1 overflow-y-auto w-full h-full">{children}</main>
      </div>
    );
  }

  return (
    <div className="flex flex-col min-h-screen w-full bg-background text-foreground relative overflow-x-hidden">
      {/* Headless presence tracker */}
      {user && <PresenceHeartbeat />}

      {/* Modern Top Header */}
      <Header />

      {/* Full-Width Workspace Canvas with bottom padding for Floating Dock */}
      <main className="flex-1 w-full max-w-7xl mx-auto p-4 sm:p-6 pb-28 md:pb-32 overflow-y-auto flex flex-col">
        <div className="flex-1">{children}</div>
        <footer className="mt-8 rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/15 via-sky-500/15 to-purple-500/15 px-4 py-3.5 text-center text-xs flex flex-col items-center justify-center gap-1 shadow-sm">
          <span className="font-extrabold tracking-wide bg-gradient-to-r from-emerald-400 via-sky-400 to-purple-400 bg-clip-text text-transparent">
            AISOLOGY — The Study of Super-Intelligence
          </span>
          <span className="font-bold text-amber-400 text-[11px]">
            Powered by Aishlee Technology
          </span>
        </footer>
      </main>

      {/* Modern Floating Glassmorphic Bottom Dock */}
      <FloatingDock />
    </div>
  );
}

export function DashboardShell({ children }: { children: React.ReactNode }) {
  return (
    <AuthProvider>
      <Suspense fallback={
        <div className="flex h-screen items-center justify-center bg-background">
          <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        </div>
      }>
        <DashboardShellInner>{children}</DashboardShellInner>
      </Suspense>
    </AuthProvider>
  );
}
