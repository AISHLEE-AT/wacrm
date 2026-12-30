"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Flame, Award, ExternalLink } from "lucide-react";

export default function TestOPage() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  return (
    <div className="min-h-screen bg-[#070c18] text-white flex flex-col">
      {/* Top Navigation Bar */}
      <header className="h-14 border-b border-white/10 bg-black/40 backdrop-blur px-4 flex items-center justify-between z-20 sticky top-0">
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="flex items-center gap-1.5 text-xs font-semibold text-zinc-400 hover:text-white transition px-2.5 py-1.5 rounded-lg bg-white/5 border border-white/10"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            AISOLOGY Home
          </Link>
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <h1 className="text-sm font-bold tracking-tight text-white">
              AISOLOGY TestO <span className="text-xs font-normal text-emerald-400 ml-1">The Study of Super-Intelligence · aisology.win · Aishlee Technology</span>
            </h1>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold">
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            5-Day Streak 🔥
          </div>
          <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs font-semibold">
            <Award className="w-3.5 h-3.5 text-emerald-400" />
            250 Coins 🪙
          </div>
          <a
            href="/testo/index.html"
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1 text-xs text-zinc-400 hover:text-white px-2 py-1 rounded bg-white/5 border border-white/10"
          >
            <ExternalLink className="w-3 h-3" />
            Full Screen
          </a>
        </div>
      </header>

      {/* Main Full-Screen TestO App Container */}
      <main className="flex-1 w-full relative">
        {mounted && (
          <iframe
            src="/testo/index.html"
            title="TestO Daily Learning & Skill Development Hub"
            className="w-full h-[calc(100vh-3.5rem)] border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          />
        )}
      </main>
    </div>
  );
}
