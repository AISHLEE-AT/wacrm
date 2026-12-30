"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/hooks/use-auth";
import { LogOut, LayoutGrid, User, Shield } from "lucide-react";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { ModeToggle } from "@/components/layout/mode-toggle";
import { useState } from "react";
import { useAppLang } from "@/lib/use-app-lang";
import { AppLauncherModal } from "./app-launcher-modal";

const MODULE_TITLES: Record<string, { name: string; sub: string; icon: string }> = {
  "/dashboard": { name: "Study Home", sub: "AISOLOGY Workspace", icon: "🎯" },
  "/tuto": { name: "TutO 300×8", sub: "Courses & Plans", icon: "🎓" },
  "/admissions": { name: "Admissions Desk", sub: "Cutoffs & Scholarships", icon: "🧭" },
  "/sia": { name: "AI Tutor", sub: "Doubts & Counselling", icon: "🤖" },
  "/ai-assistant": { name: "Snap & Solve", sub: "Photo & Voice AI", icon: "✨" },
  "/profile": { name: "Profile", sub: "Track & Security", icon: "👤" },
  "/admin": { name: "Admin Hub", sub: "Curriculum & Users", icon: "🛡️" },
};

export function Header() {
  const pathname = usePathname();
  const router = useRouter();
  const { profile, signOut } = useAuth();
  const { isTa, toggleLang } = useAppLang();
  const [isLauncherOpen, setIsLauncherOpen] = useState(false);

  const currentMod =
    Object.entries(MODULE_TITLES).find(
      ([path]) => pathname === path || pathname.startsWith(`${path}/`)
    )?.[1] || { name: "AISOLOGY", sub: "Learning OS", icon: "🎓" };

  const isDashboardHome = pathname === "/dashboard";

  return (
    <>
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-border/60 bg-card/80 backdrop-blur-xl sticky top-0 z-40 px-4 sm:px-6">
        <div className="flex items-center gap-3">
          {!isDashboardHome && (
            <>
              <Link href="/dashboard" className="flex items-center gap-2.5 group">
                <div className="w-8 h-8 rounded-xl bg-black border border-primary/40 flex items-center justify-center overflow-hidden">
                  <img src="/logo.png" alt="AISOLOGY" className="w-7 h-7 object-cover rounded-lg" />
                </div>
                <div className="flex flex-col">
                  <span className="text-sm font-black tracking-tight text-foreground leading-none">AISOLOGY</span>
                  <span className="text-[10px] text-emerald-400 font-semibold mt-0.5 truncate max-w-[190px] sm:max-w-none">
                    The Study of Super-Intelligence
                  </span>
                </div>
              </Link>
              <div className="h-5 w-[1px] bg-border/80 hidden sm:block" />
            </>
          )}

          <div className="flex items-center gap-2 px-2.5 py-1 rounded-xl bg-background/80 border border-border/80">
            <span className="text-sm">{currentMod.icon}</span>
            <div className="flex items-baseline gap-1.5">
              <span className="text-xs font-bold text-foreground">{currentMod.name}</span>
              <span className="text-[10px] text-muted-foreground hidden md:inline">· {currentMod.sub}</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleLang}
            aria-pressed={isTa}
            className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-xs font-bold transition ${
              isTa
                ? "bg-emerald-500/20 border-emerald-500/60 text-emerald-300"
                : "bg-muted/70 border-border text-foreground hover:bg-muted"
            }`}
          >
            {isTa ? "தமிழ் ✓ · EN" : "தமிழ் / EN"}
          </button>

          <button
            onClick={() => setIsLauncherOpen(true)}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-primary/10 border border-primary/30 text-primary hover:bg-primary hover:text-primary-foreground text-xs font-bold transition"
          >
            <LayoutGrid className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">{isTa ? "பட்டியல்" : "Menu"}</span>
          </button>

          <ModeToggle />

          <DropdownMenu>
            <DropdownMenuTrigger
              className="flex items-center gap-2 rounded-xl p-1 hover:bg-muted/70 focus:outline-none"
              aria-label="Open user menu"
            >
              <Avatar className="size-8 ring-1 ring-primary/30">
                {profile?.avatar_url ? (
                  <AvatarImage src={profile.avatar_url} alt={profile.full_name ?? "Avatar"} />
                ) : null}
                <AvatarFallback className="bg-emerald-950 text-emerald-300 font-bold text-xs">
                  {profile?.full_name?.charAt(0)?.toUpperCase() || "A"}
                </AvatarFallback>
              </Avatar>
              <span className="hidden text-xs font-bold text-foreground sm:inline max-w-[110px] truncate">
                {profile?.full_name || "Account"}
              </span>
            </DropdownMenuTrigger>

            <DropdownMenuContent align="end" className="w-52 bg-card border border-border rounded-2xl shadow-xl p-1.5">
              <div className="px-3 py-2 border-b border-border/50">
                <p className="text-xs font-bold text-foreground truncate">{profile?.full_name || "Learner"}</p>
                <p className="text-[11px] text-muted-foreground truncate">{profile?.phone || profile?.email || ""}</p>
              </div>

              <DropdownMenuItem onClick={() => router.push("/profile")} className="rounded-xl mt-1 flex items-center gap-2 text-xs font-medium cursor-pointer">
                <User className="w-4 h-4 text-primary" />
                <span>Profile &amp; Track</span>
              </DropdownMenuItem>

              <DropdownMenuItem onClick={() => router.push("/admin")} className="rounded-xl flex items-center gap-2 text-xs font-medium cursor-pointer">
                <Shield className="w-4 h-4 text-indigo-400" />
                <span>Education Admin</span>
              </DropdownMenuItem>

              <DropdownMenuSeparator className="my-1 bg-border/50" />

              <DropdownMenuItem
                onClick={() => signOut()}
                className="rounded-xl text-red-400 focus:text-red-400 focus:bg-red-500/10 cursor-pointer text-xs font-semibold"
              >
                <LogOut className="w-4 h-4 mr-2" />
                <span>Log out</span>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      <AppLauncherModal isOpen={isLauncherOpen} onClose={() => setIsLauncherOpen(false)} />
    </>
  );
}
