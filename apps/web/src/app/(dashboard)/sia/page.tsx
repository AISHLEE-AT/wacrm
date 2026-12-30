'use client';

export const dynamic = 'force-dynamic';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Bot,
  GraduationCap,
  Compass,
  Award,
  Send,
  Loader2,
  Sparkles,
  BookOpen,
} from 'lucide-react';

interface ChatMessage {
  sender: 'user' | 'sia';
  text: string;
  time: string;
  source?: string;
}

const STUDY_PROMPTS = [
  { label: 'Kids & School (LKG–12)', prompt: '10th & 12th Maths / Science முக்கிய வினாக்கள் & 300x8 படிப்பு திட்டம் தருக' },
  { label: 'TNEA Engineering Cutoff', prompt: 'TNEA Engineering cutoff calculation and top TN college counselling guide' },
  { label: 'NEET Medical Counselling', prompt: 'NEET UG Tamil Nadu state quota and AIQ admission counselling steps' },
  { label: 'TNPSC / UPSC Coaching', prompt: 'TNPSC Group 2 & 4 daily preparation strategy and booklist' },
  { label: 'Scholarships', prompt: 'Pudhumai Penn, Tamil Pudhalvan & First Graduate scholarship eligibility' },
];

export default function SiaEducationTutorPage() {
  const [userPhone, setUserPhone] = useState('');
  const [inputMsg, setInputMsg] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      sender: 'sia',
      text: 'வணக்கம்! நான் AISOLOGY AI Tutor & Admissions Advisor. LKG–Class 12 பாடங்கள், NEET/JEE/TNPSC பயிற்சி, கல்லூரி சேர்க்கை (Admissions & Cutoffs) மற்றும் உதவித்தொகை குறித்து கேளுங்கள்.',
      time: 'Now',
      source: 'AISOLOGY AI',
    },
  ]);

  useEffect(() => {
    (async () => {
      try {
        const res = await fetch('/api/auth/me');
        if (res.ok) {
          const data = await res.json();
          const p = String(data?.user?.phone || data?.profile?.phone || data?.profile?.whatsapp || '').replace(/\D/g, '').slice(-10);
          if (p.length === 10) setUserPhone(p);
        }
      } catch {}
    })();
  }, []);

  const handleSendMessage = async (customText?: string) => {
    const textToSend = (customText || inputMsg).trim();
    if (!textToSend || chatLoading) return;

    const userMessage: ChatMessage = {
      sender: 'user',
      text: textToSend,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    setMessages((prev) => [...prev, userMessage]);
    if (!customText) setInputMsg('');
    setChatLoading(true);

    try {
      const res = await fetch('/api/sia/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: textToSend,
          phone: userPhone || '6381029380',
          active_hub: 'student',
        }),
      });
      const data = await res.json();
      setMessages((prev) => [
        ...prev,
        {
          sender: 'sia',
          text: data.reply || 'தகவல் பெறப்பட்டது.',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
          source: data.source || 'AISOLOGY AI',
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          sender: 'sia',
          text: 'Network error connecting to AI Tutor. Please try again.',
          time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        },
      ]);
    } finally {
      setChatLoading(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      <div className="flex flex-col sm:flex-row items-stretch rounded-2xl overflow-hidden bg-[#0d1526] border border-purple-500/35">
        <div className="relative sm:w-52 h-24 sm:h-auto shrink-0 bg-[#080d1b] overflow-hidden">
          <img
            src="/images/aisology/vis_sia_helper.jpg"
            alt="SIA 4 Daily Tools: Photo Doubt, News, Letter PDF, Milk & Flower"
            width={768}
            height={432}
            className="w-full h-full object-cover object-center"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t sm:bg-gradient-to-r from-transparent via-[#0d1526]/45 to-[#0d1526]" />
        </div>
        <div className="flex-1 p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-purple-500/15 border border-purple-500/30 text-purple-300">
              <Bot className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg sm:text-xl font-black text-white">AI Tutor &amp; Admissions Counselor</h1>
              <p className="text-xs text-slate-300">
                Photo doubts, daily news, letter PDFs, study roadmaps &amp; admissions help (English &amp; தமிழ்)
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link href="/admissions" className="px-3 py-1.5 rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/30 text-xs font-bold flex items-center gap-1.5">
              <Compass className="w-3.5 h-3.5" />
              <span>Cutoffs &amp; Admissions</span>
            </Link>
            <Link href="/tuto" className="px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-xs font-bold flex items-center gap-1.5">
              <BookOpen className="w-3.5 h-3.5" />
              <span>365×8 Courses</span>
            </Link>
          </div>
        </div>
      </div>

      {/* Quick Educational Topic Chips */}
      <div className="flex flex-wrap gap-2">
        {STUDY_PROMPTS.map((item) => (
          <button
            key={item.label}
            type="button"
            onClick={() => handleSendMessage(item.prompt)}
            className="px-3 py-1.5 rounded-full bg-card border border-border hover:border-primary/50 text-xs font-semibold text-foreground transition flex items-center gap-1.5"
          >
            <Sparkles className="w-3 h-3 text-emerald-400" />
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {/* Chat Feed */}
      <div className="bg-card border border-border rounded-2xl flex flex-col h-[58vh] min-h-[380px] overflow-hidden">
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {messages.map((m, i) => (
            <div key={i} className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                  m.sender === 'user'
                    ? 'bg-emerald-600 text-white'
                    : 'bg-background border border-border text-foreground'
                }`}
              >
                <p>{m.text}</p>
                <p className={`text-[10px] mt-1.5 ${m.sender === 'user' ? 'text-emerald-100' : 'text-muted-foreground'}`}>
                  {m.time} {m.source ? `· ${m.source}` : ''}
                </p>
              </div>
            </div>
          ))}
          {chatLoading && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground px-2">
              <Loader2 className="w-4 h-4 animate-spin text-primary" />
              <span>Synthesizing explanation...</span>
            </div>
          )}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSendMessage();
          }}
          className="p-3 border-t border-border bg-background/60 flex items-center gap-2"
        >
          <input
            type="text"
            value={inputMsg}
            onChange={(e) => setInputMsg(e.target.value)}
            placeholder="Ask Maths/Science doubt, NEET/TNEA admission cutoff, or study strategy..."
            className="flex-1 bg-card border border-border rounded-xl px-3.5 py-2.5 text-sm text-foreground focus:outline-none focus:border-primary"
          />
          <button
            type="submit"
            disabled={chatLoading || !inputMsg.trim()}
            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 text-slate-950 font-extrabold text-xs flex items-center gap-1.5 transition"
          >
            <Send className="w-4 h-4" />
            <span>Ask</span>
          </button>
        </form>
      </div>

      {/* Quick Educational Links */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Link href="/testo" className="p-4 rounded-2xl bg-card border border-border hover:border-sky-500/50 flex items-center gap-3 transition">
          <Award className="w-5 h-5 text-sky-400 shrink-0" />
          <div>
            <h3 className="text-sm font-bold text-foreground">Practice Timed CBT Mock Tests</h3>
            <p className="text-xs text-muted-foreground">Samacheer, NEET, JEE &amp; TNPSC question bank</p>
          </div>
        </Link>
        <Link href="/ai-assistant" className="p-4 rounded-2xl bg-card border border-border hover:border-indigo-500/50 flex items-center gap-3 transition">
          <GraduationCap className="w-5 h-5 text-indigo-400 shrink-0" />
          <div>
            <h3 className="text-sm font-bold text-foreground">Snap &amp; Solve Photo / Voice Lab</h3>
            <p className="text-xs text-muted-foreground">Upload textbook page or question photo for step-by-step help</p>
          </div>
        </Link>
      </div>
    </div>
  );
}
