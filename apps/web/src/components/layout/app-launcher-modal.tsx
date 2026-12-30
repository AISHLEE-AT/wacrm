"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  GraduationCap,
  Award,
  Compass,
  Bot,
  Sparkles,
  User,
  Shield,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

export interface ModuleItem {
  id: string;
  href: string;
  name: string;
  icon: any;
  color: string;
  description: string;
}

export const ALL_MODULES: ModuleItem[] = [
  {
    id: "dashboard",
    href: "/dashboard",
    name: "Study Home",
    icon: Home,
    color: "text-emerald-400",
    description: "Daily target, streak, and 5-step study mission",
  },
  {
    id: "tuto",
    href: "/tuto",
    name: "TutO 300×8 Courses",
    icon: GraduationCap,
    color: "text-indigo-400",
    description: "Ages 3–25 LKG, School, Entrance, College & Exam Plans",
  },
  {
    id: "testo",
    href: "/testo",
    name: "TestO CBT Mock Exams",
    icon: Award,
    color: "text-sky-400",
    description: "Timed Board, NEET, JEE & TNPSC tests",
  },
  {
    id: "admissions",
    href: "/admissions",
    name: "Admissions & Cutoffs",
    icon: Compass,
    color: "text-amber-400",
    description: "TNEA, NEET counselling, scholarships & entrance alerts",
  },
  {
    id: "sia",
    href: "/sia",
    name: "AI Tutor & Counselor",
    icon: Bot,
    color: "text-purple-400",
    description: "Bilingual doubt solver & admissions guidance",
  },
  {
    id: "ai-assistant",
    href: "/ai-assistant",
    name: "Snap & Solve Photo Lab",
    icon: Sparkles,
    color: "text-emerald-400",
    description: "Upload textbook pages or ask voice questions",
  },
  {
    id: "profile",
    href: "/profile",
    name: "Profile & Security",
    icon: User,
    color: "text-zinc-300",
    description: "Learning track, Gemini key, location & PIN lock",
  },
  {
    id: "admin",
    href: "/admin",
    name: "Education Admin",
    icon: Shield,
    color: "text-rose-400",
    description: "Curriculum CMS & student submissions",
  },
];

export function AppLauncherModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const pathname = usePathname();
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-card border border-border rounded-3xl shadow-2xl overflow-hidden">
        <div className="px-6 py-4 border-b border-border flex items-center justify-between">
          <div>
            <h2 className="text-base font-black text-foreground">AISOLOGY Workspace Menu</h2>
            <p className="text-xs text-muted-foreground">Focused tools for ages 3–25 learning &amp; admissions</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[75vh] overflow-y-auto">
          {ALL_MODULES.map((mod) => {
            const Icon = mod.icon;
            const isActive = pathname === mod.href || pathname.startsWith(`${mod.href}/`);
            return (
              <Link
                key={mod.id}
                href={mod.href}
                onClick={onClose}
                className={cn(
                  "flex items-start gap-3 p-3.5 rounded-2xl border transition hover:border-primary/50",
                  isActive ? "bg-primary/10 border-primary" : "bg-background/60 border-border"
                )}
              >
                <div className={cn("p-2 rounded-xl bg-card border border-border/70 shrink-0", mod.color)}>
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-foreground truncate">{mod.name}</h3>
                  <p className="text-xs text-muted-foreground mt-0.5 line-clamp-2">{mod.description}</p>
                </div>
              </Link>
            );
          })}
        </div>
      </div>
    </div>
  );
}
