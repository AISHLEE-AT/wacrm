"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Home,
  GraduationCap,
  Award,
  Compass,
  Bot,
  User,
} from "lucide-react";
import { cn } from "@/lib/utils";

const PRIMARY_DOCK_ITEMS = [
  { href: "/dashboard", label: "Home", icon: Home, color: "text-emerald-400" },
  { href: "/tuto", label: "300×8", icon: GraduationCap, color: "text-indigo-400" },
  { href: "/testo", label: "Mocks", icon: Award, color: "text-sky-400" },
  { href: "/admissions", label: "Admissions", icon: Compass, color: "text-amber-400" },
  { href: "/sia", label: "AI Tutor", icon: Bot, color: "text-purple-400" },
  { href: "/profile", label: "Profile", icon: User, color: "text-zinc-300" },
];

export function FloatingDock() {
  const pathname = usePathname();

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 max-w-[96vw]">
      <nav className="flex items-center gap-1 sm:gap-1.5 p-1.5 rounded-2xl bg-card/90 backdrop-blur-xl border border-border/80 shadow-xl">
        {PRIMARY_DOCK_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center justify-center w-14 sm:w-16 h-12 rounded-xl transition-all",
                isActive
                  ? "bg-primary text-primary-foreground shadow-md scale-105"
                  : "text-muted-foreground hover:text-foreground hover:bg-muted/70"
              )}
            >
              <Icon className={cn("w-4 h-4", !isActive && item.color)} />
              <span className="text-[10px] font-bold tracking-tight mt-0.5 truncate">
                {item.label}
              </span>
            </Link>
          );
        })}
      </nav>
    </div>
  );
}
