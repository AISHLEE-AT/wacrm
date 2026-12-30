'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Maximize2,
  Minimize2,
  CheckCircle2,
  Sparkles,
  ShieldCheck,
  RotateCcw,
  RotateCw,
  Play,
  Pause,
  Clock,
} from 'lucide-react';

declare global {
  interface Window {
    YT?: any;
    onYouTubeIframeAPIReady?: () => void;
    _suproYtReadyPromise?: Promise<any>;
  }
}

interface ImmersiveVideoWebPlayerProps {
  videoId: string;
  title: string;
  channelName?: string;
  summary?: string;
  durationMinutes?: number;
  isCompleted?: boolean;
  onMarkComplete?: () => void;
  xpReward?: number;
}

export function extractYouTubeVideoId(rawInput: string): string {
  const s = String(rawInput || '').trim();
  if (!s) return '';
  const m = s.match(
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^\s&#]*&)*v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i
  );
  if (m && m[1]) return m[1];
  const fallback = s.replace(/[^a-zA-Z0-9_-]/g, '').trim();
  return /^[A-Za-z0-9_-]{11}$/.test(fallback) ? fallback : '';
}

function formatTimer(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m}:${r < 10 ? '0' : ''}${r}`;
}

function loadYouTubeIframeApi(): Promise<any> {
  if (typeof window === 'undefined') return Promise.resolve(null);
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (window._suproYtReadyPromise) return window._suproYtReadyPromise;

  window._suproYtReadyPromise = new Promise((resolve) => {
    const prev = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      try {
        if (typeof prev === 'function') prev();
      } catch {
        // Ignore downstream readiness listener failure
      }
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => resolve(null);
    document.head.appendChild(script);
    setTimeout(() => resolve(window.YT && window.YT.Player ? window.YT : null), 4500);
  });

  return window._suproYtReadyPromise;
}

export const ImmersiveVideoWebPlayer: React.FC<ImmersiveVideoWebPlayerProps> = ({
  videoId,
  title,
  channelName = 'TutO Learning Academy',
  summary,
  durationMinutes = 15,
  isCompleted = false,
  onMarkComplete,
  xpReward = 30,
}) => {
  const reactId = useId().replace(/:/g, '_');
  const stageDomId = `yt_edu_stage_${reactId}`;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<any>(null);

  const [isFullscreen, setIsFullscreen] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [playerState, setPlayerState] = useState<'ready' | 'playing' | 'paused' | 'ended' | 'error'>('ready');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playbackRate, setPlaybackRate] = useState(1);

  const cleanId = extractYouTubeVideoId(videoId);
  const isOfficial =
    (channelName || '').toLowerCase().includes('tuto') ||
    (channelName || '').toLowerCase().includes('aisology') ||
    (channelName || '').toLowerCase().includes('academy');

  useEffect(() => {
    let active = true;
    let pollHandle: ReturnType<typeof setInterval> | null = null;

    if (!cleanId) {
      setPlayerState('error');
      return () => {};
    }

    setPlayerState('ready');
    setCurrentTime(0);
    setDuration(0);

    loadYouTubeIframeApi().then((YT) => {
      if (!active || !YT || typeof YT.Player !== 'function') return;
      try {
        playerRef.current?.destroy?.();
      } catch {
        // Ignore cleanup errors
      }

      playerRef.current = new YT.Player(stageDomId, {
        host: 'https://www.youtube-nocookie.com',
        videoId: cleanId,
        playerVars: {
          controls: 0,
          rel: 0,
          modestbranding: 1,
          iv_load_policy: 3,
          playsinline: 1,
          fs: 0,
          disablekb: 1,
          origin: typeof window !== 'undefined' ? window.location.origin : '',
        },
        events: {
          onReady: (ev: any) => {
            if (!active) return;
            const d = Number(ev?.target?.getDuration?.() || 0);
            if (d > 0) setDuration(d);
            setPlayerState('ready');
          },
          onStateChange: (ev: any) => {
            if (!active) return;
            if (ev.data === YT.PlayerState.PLAYING) setPlayerState('playing');
            else if (ev.data === YT.PlayerState.PAUSED) setPlayerState('paused');
            else if (ev.data === YT.PlayerState.ENDED) setPlayerState('ended');
          },
          onError: () => {
            if (active) setPlayerState('error');
          },
        },
      });

      pollHandle = setInterval(() => {
        if (!active || !playerRef.current || typeof playerRef.current.getCurrentTime !== 'function') return;
        const cur = Number(playerRef.current.getCurrentTime() || 0);
        const dur = Number(playerRef.current.getDuration?.() || 0);
        setCurrentTime(cur);
        if (dur > 0) setDuration(dur);
      }, 500);
    });

    return () => {
      active = false;
      if (pollHandle) clearInterval(pollHandle);
      try {
        playerRef.current?.destroy?.();
      } catch {
        // Ignore unmount player destroy errors
      }
      playerRef.current = null;
    };
  }, [cleanId, reloadKey, stageDomId]);

  const handleTogglePlay = () => {
    const p = playerRef.current;
    if (!p || typeof p.playVideo !== 'function') return;
    if (playerState === 'playing') {
      p.pauseVideo();
    } else {
      if (playerState === 'ended') p.seekTo(0, true);
      p.playVideo();
    }
  };

  const handleSeekDelta = (deltaSec: number) => {
    const p = playerRef.current;
    if (!p || typeof p.getCurrentTime !== 'function') return;
    const cur = Number(p.getCurrentTime() || 0);
    const dur = Number(p.getDuration?.() || duration || 0);
    const next = Math.max(0, dur > 0 ? Math.min(dur, cur + deltaSec) : cur + deltaSec);
    p.seekTo(next, true);
    setCurrentTime(next);
  };

  const handleRateChange = (rate: number) => {
    setPlaybackRate(rate);
    playerRef.current?.setPlaybackRate?.(rate);
  };

  const handleToggleFullscreen = () => {
    const el = containerRef.current;
    if (!el) {
      setIsFullscreen((v) => !v);
      return;
    }
    if (typeof document !== 'undefined' && el.requestFullscreen) {
      if (!document.fullscreenElement) {
        el.requestFullscreen().then(() => setIsFullscreen(true)).catch(() => setIsFullscreen((v) => !v));
      } else {
        document.exitFullscreen().then(() => setIsFullscreen(false)).catch(() => setIsFullscreen(false));
      }
    } else {
      setIsFullscreen((v) => !v);
    }
  };

  const progressPct = duration > 0 ? Math.min(100, Math.round((currentTime / duration) * 100)) : 0;

  return (
    <div className="bg-[#0F172A] border border-slate-800 rounded-2xl p-4 space-y-3.5 shadow-xl">
      <div className="space-y-1">
        <h4 className="text-sm md:text-base font-bold text-white leading-snug">{title}</h4>
        {summary && <p className="text-xs text-slate-400 leading-relaxed">{summary}</p>}
      </div>

      <div
        ref={containerRef}
        className={`bg-[#070C18] border border-slate-800 rounded-xl overflow-hidden shadow-2xl transition-all flex flex-col ${
          isFullscreen ? 'fixed inset-0 z-50 rounded-none bg-black' : ''
        }`}
      >
        <div className="px-3.5 py-2.5 bg-[#090E1A] border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {isOfficial ? (
              <span className="flex items-center gap-1.5 bg-emerald-500/10 border border-emerald-500/30 text-[#00D084] text-[10px] font-black px-2.5 py-1 rounded-md tracking-wide">
                <ShieldCheck className="w-3.5 h-3.5" />
                AISOLOGY FOCUS MODE
              </span>
            ) : (
              <span className="flex items-center gap-1.5 bg-sky-500/10 border border-sky-500/30 text-sky-400 text-[10px] font-extrabold px-2.5 py-1 rounded-md">
                <Sparkles className="w-3.5 h-3.5" />
                {channelName.toUpperCase()}
              </span>
            )}
            <span className="flex items-center gap-1 bg-slate-800/80 text-slate-400 text-[10px] font-bold px-2 py-0.5 rounded">
              <Clock className="w-3 h-3" />
              {durationMinutes} Min
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              title="Reload Lesson"
              className="p-1.5 rounded-lg bg-slate-800/60 hover:bg-slate-800 text-slate-400 hover:text-white transition"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleToggleFullscreen}
              title={isFullscreen ? 'Exit Fullscreen' : 'Focus Fullscreen'}
              className="p-1.5 rounded-lg bg-slate-800/60 hover:bg-slate-800 text-slate-400 hover:text-white transition"
            >
              {isFullscreen ? (
                <Minimize2 className="w-3.5 h-3.5 text-emerald-400" />
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* 16:9 Distraction-Free Video Stage */}
        <div className={`w-full bg-black relative select-none ${isFullscreen ? 'flex-1 h-full' : 'aspect-video'}`}>
          <div id={stageDomId} className="w-full h-full" />

          {/* Blocks YouTube top channel bar, title link, and share button */}
          <div className="absolute top-0 left-0 right-0 h-14 z-10 bg-transparent" />
          {/* Blocks bottom-right Watch on YouTube watermark */}
          <div className="absolute bottom-0 right-0 w-28 h-11 z-10 bg-transparent" />

          {/* Complete Pause / End Shield hiding YouTube suggested video grids */}
          {playerState !== 'playing' && (
            <div className="absolute inset-0 z-20 bg-[#040914]/92 backdrop-blur-sm flex flex-col items-center justify-center text-center p-5 gap-3">
              <span className="text-[10px] font-black tracking-widest uppercase px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                AISOLOGY Distraction-Free Classroom
              </span>
              <h5 className="text-sm md:text-base font-extrabold text-white max-w-md">
                {playerState === 'ended'
                  ? '🎉 Lesson Complete — Ready for the Next Step!'
                  : playerState === 'error'
                    ? '⚠️ Video Cannot Be Embedded Here'
                    : playerState === 'paused'
                      ? '⏸ Lesson Paused (No Suggested Videos)'
                      : '▶ Start Your Focused Video Lesson'}
              </h5>
              <div className="flex flex-wrap items-center justify-center gap-2.5">
                {playerState !== 'error' && (
                  <button
                    type="button"
                    onClick={handleTogglePlay}
                    className="flex items-center gap-2 px-4 py-2 rounded-xl bg-[#00D084] hover:bg-[#00B774] text-[#070C18] text-xs font-black transition shadow-lg"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>
                      {playerState === 'ended'
                        ? 'Replay Lesson'
                        : playerState === 'paused'
                          ? 'Resume Lesson'
                          : 'Start Lesson'}
                    </span>
                  </button>
                )}
                {onMarkComplete && !isCompleted && (
                  <button
                    type="button"
                    onClick={onMarkComplete}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-emerald-300 border border-emerald-500/30 text-xs font-bold transition"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Mark Complete (+{xpReward} XP)</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Custom AISOLOGY Educational Control Strip */}
        <div className="px-3.5 py-2.5 bg-[#090E1A] border-t border-slate-800 space-y-2">
          <input
            type="range"
            min={0}
            max={100}
            value={progressPct}
            aria-label="Lesson progress"
            onChange={(e) => {
              const pct = Number(e.target.value);
              if (duration > 0 && playerRef.current?.seekTo) {
                const sec = (pct / 100) * duration;
                playerRef.current.seekTo(sec, true);
                setCurrentTime(sec);
              }
            }}
            className="w-full h-1.5 accent-[#00D084] cursor-pointer"
          />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#00D084] hover:bg-[#00B774] text-[#070C18] font-black text-[11px]"
              >
                {playerState === 'playing' ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{playerState === 'playing' ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSeekDelta(-10)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>10s</span>
              </button>
              <button
                type="button"
                onClick={() => handleSeekDelta(10)}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold text-[11px]"
              >
                <span>10s</span>
                <RotateCw className="w-3 h-3" />
              </button>
              <span className="text-[11px] font-mono text-slate-400 ml-1">
                {formatTimer(currentTime)} / {formatTimer(duration)}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="text-[10px] font-bold text-slate-400">Speed</span>
              <select
                value={playbackRate}
                onChange={(e) => handleRateChange(Number(e.target.value))}
                className="bg-slate-800 border border-slate-700 text-slate-200 text-[11px] font-bold rounded-lg px-2 py-1"
              >
                {[0.75, 1, 1.25, 1.5, 2].map((r) => (
                  <option key={r} value={r}>
                    {r}x
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      </div>

      {onMarkComplete && (
        <div className="flex items-center justify-end pt-1">
          <button
            type="button"
            onClick={onMarkComplete}
            disabled={isCompleted}
            className={`flex items-center gap-2 text-xs font-black px-4 py-2 rounded-xl transition shadow-md ${
              isCompleted
                ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 cursor-default'
                : 'bg-[#00D084] hover:bg-[#00B774] text-[#070C18] hover:scale-[1.02]'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{isCompleted ? 'Completed (+XP Earned)' : `Mark Complete (+${xpReward} XP)`}</span>
          </button>
        </div>
      )}
    </div>
  );
};
