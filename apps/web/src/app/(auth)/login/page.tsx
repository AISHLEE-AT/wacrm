"use client";

import { Suspense, useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { motion, AnimatePresence } from "framer-motion";
import { Smartphone, Lock, ShieldCheck, Loader2, Sparkles, MessageCircle, KeyRound, UserCheck, Eye, EyeOff } from "lucide-react";
import DailyDeepamWebPlayer from "@/components/DailyDeepamWebPlayer";
import { useAppLang } from "@/lib/use-app-lang";

export default function LoginPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen flex items-center justify-center bg-[#0a0f1e]">
        <div className="animate-spin h-10 w-10 border-4 border-emerald-500 border-t-transparent rounded-full" />
      </div>
    }>
      <LoginPageInner />
    </Suspense>
  );
}

const CATEGORIES = [
  { key: 'Admin',     label: '👑 Admin (TutO & Syllabus)',   route: '/admin/tuto' },
  { key: 'Student',   label: '🎓 Student / Learner (TutO)', route: '/tuto' },
  { key: 'Parent',    label: '👨‍👩‍👧 Parent (Track Progress)',  route: '/dashboard' },
  { key: 'Teacher',   label: '👨‍🏫 Teacher / Coach',          route: '/tuto' },
  { key: 'Counselor', label: '🧭 Admissions Counselor',     route: '/admissions' },
];

const EDU_ALLOWED_PREFIXES = ['/dashboard', '/tuto', '/admissions', '/sia', '/ai-assistant', '/profile', '/admin'];
function sanitizeEduRoute(route?: string | null): string {
  const r = String(route || '').trim();
  if (!r || r === '/teacho') return '/dashboard';
  if (EDU_ALLOWED_PREFIXES.some((p) => r === p || r.startsWith(`${p}/`))) return r;
  return '/dashboard';
}

function LoginPageInner() {
  const { isTa, toggleLang } = useAppLang();
  const router = useRouter();
  const searchParams = useSearchParams();
  const inviteToken = searchParams.get("invite");

  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState("");
  const [pin, setPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [fullName, setFullName] = useState("");
  const [category, setCategory] = useState("Student");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isExistingUser, setIsExistingUser] = useState<boolean | null>(null);
  const [isChecking, setIsChecking] = useState(false);
  const [isWhatsAppActive, setIsWhatsAppActive] = useState<boolean>(false);
  const [whatsAppHoursRemaining, setWhatsAppHoursRemaining] = useState<number>(0);
  const [pendingSession, setPendingSession] = useState<any>(null);
  const [pendingRedirect, setPendingRedirect] = useState<string>('/dashboard');
  const [is23hSyncRequired, setIs23hSyncRequired] = useState(false);

  // Daily Deepam Video Player states
  const [isDailyVideoRequired, setIsDailyVideoRequired] = useState(false);
  const [dailyVideoInfo, setDailyVideoInfo] = useState<{ videoId: string; title: string } | null>(null);
  const [isDailyVideoFinished, setIsDailyVideoFinished] = useState(false);

  // Steps: 'phone' → 'otp' → 'set-pin' (if no PIN set) → done
  //        'phone' → 'pin' (fallback)
  const [step, setStep] = useState<'phone' | 'otp' | 'set-pin' | 'pin'>('phone');
  // ⚠️ CRITICAL: This MUST always be the SuprO WhatsApp CRM Business number.
  // Never set this to a personal/admin phone number!
  const SUPRO_CRM_PHONE = "916381029380";
  const [wabaPhone, setWabaPhone] = useState(process.env.NEXT_PUBLIC_WABA_PHONE || SUPRO_CRM_PHONE);

  const supabase = createClient();

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (session) {
        const phone = session.user?.phone || session.user?.email || '';
        const cleanPhone = phone.replace(/\D/g, '').slice(-10);
        let isAdmin = false;

        const isBootstrapAdmin = ['6381029380'].some(num => cleanPhone.includes(num));

        const { data: profileData } = await supabase
          .from('profiles')
          .select('role, main_category, default_module')
          .eq('id', session.user.id)
          .maybeSingle();

        const role = (profileData?.role || '').toLowerCase();
        if (role === 'admin' || isBootstrapAdmin) {
          isAdmin = true;
        }

        if (isAdmin) {
          router.replace('/dashboard');
        } else {
          router.replace('/dashboard');
        }
      }
    });

    fetch('/api/auth/otp/waba')
      .then(res => res.json())
      .then(data => {
        // Enforce official Aishlee Technologies WhatsApp CRM number (6381029380) ONLY
        if (data?.phone && data.phone.includes('6381029380')) {
          setWabaPhone(data.phone);
        } else {
          setWabaPhone(SUPRO_CRM_PHONE);
        }
      })
      .catch(() => {
        setWabaPhone(SUPRO_CRM_PHONE);
      });

    checkDailyVideo();
  }, [router, supabase]);

  const checkDailyVideo = async () => {
    try {
      const today = new Date().toISOString().split('T')[0];
      const savedDate = typeof window !== 'undefined' ? localStorage.getItem('supro_daily_video_date') : null;
      if (savedDate !== today) {
        setIsDailyVideoRequired(true);
        const res = await fetch('/api/deepam-video');
        const data = await res.json();
        setDailyVideoInfo(data);
      } else {
        setIsDailyVideoRequired(false);
        setIsDailyVideoFinished(true);
      }
    } catch {
      setIsDailyVideoFinished(true);
      setIsDailyVideoRequired(false);
    }
  };

  const handleDailyVideoEnded = () => {
    const today = new Date().toISOString().split('T')[0];
    if (typeof window !== 'undefined') {
      localStorage.setItem('supro_daily_video_date', today);
    }
    setIsDailyVideoFinished(true);
    setIsDailyVideoRequired(false);
  };

  const handlePhoneChange = async (val: string) => {
    const cleaned = val.replace(/\D/g, "").slice(0, 10);
    setPhone(cleaned);
    setError(null);
    setIsExistingUser(null);

    if (cleaned.length === 10) {
      setIsChecking(true);
      try {
        const res = await fetch(`/api/auth/check?phone=${cleaned}`);
        if (!res.ok) {
          setIsExistingUser(false);
          return;
        }
        const data = await res.json();

        if (data.exists) {
          setIsExistingUser(true);
          setFullName(data.name || data.full_name || "");
          if (data.category) setCategory(data.category);
          const activeSession = !!data.is_whatsapp_session_active;
          setIsWhatsAppActive(activeSession);
          setWhatsAppHoursRemaining(data.whatsapp_hours_remaining || 0);
          if (data.has_pin) {
            setStep('pin');
          }
        } else {
          setIsExistingUser(false);
          setIsWhatsAppActive(false);
        }
      } catch (err) {
        console.error("Profile check error:", err);
        setIsExistingUser(false);
      } finally {
        setIsChecking(false);
      }
    }
  };

  const handleDailyWhatsAppSync = () => {
    const text = encodeURIComponent(
      `SuprO 24h Daily Sync for +91${phone} 🔔`
    );
    // ⚠️ Always open official Aishlee Technologies / SuprO WhatsApp CRM number (6381029380)
    window.open(`https://wa.me/${SUPRO_CRM_PHONE}?text=${text}`, "_blank");
    setIsWhatsAppActive(true);
    setWhatsAppHoursRemaining(24);
  };

  const requestOtp = async () => {
    if (phone.length !== 10) {
      setError("Please enter a valid 10-digit mobile number");
      return;
    }
    if (isExistingUser === false && !fullName.trim()) {
      setError("Please enter your full name to create an account");
      return;
    }
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, fullName: fullName.trim() || undefined, category, inviteToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to request OTP");

      setStep("otp");

      const text = encodeURIComponent(
        `🔐 SuprO Login Verification\n\nMobile: ${phone}\nAction: Request OTP\n\nPlease send my 6-digit login OTP.`
      );
      // ⚠️ Always open official Aishlee Technologies / SuprO WhatsApp CRM number (6381029380)
      window.open(`https://wa.me/${SUPRO_CRM_PHONE}?text=${text}`, "_blank");
    } catch (err: any) {
      setError(err.message || "Failed to send OTP. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleOtpVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (otp.length !== 6) {
      setError("Please enter the 6-digit OTP received on WhatsApp");
      return;
    }
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, otp, fullName, category, inviteToken }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Invalid or expired OTP");

      const token = data.session?.access_token || data.token;
      if (token) {
        try {
          localStorage.setItem("sb-access-token", token);
          if (data.session?.refresh_token) {
            localStorage.setItem("sb-refresh-token", data.session.refresh_token);
          }
          localStorage.setItem("user-phone", phone);
          document.cookie = `sb-access-token=${token}; path=/; max-age=${30 * 86400}; SameSite=Lax`;
        } catch (_) {}
      }

      if (data.session && data.session.access_token !== data.session.refresh_token) {
        try {
          await supabase.auth.setSession(data.session);
        } catch (_) {}
      }

      if (data.hasPin === false || data.needs_pin_setup === true) {
        setPendingSession(data.session);
        setPendingRedirect(sanitizeEduRoute(data.redirectUrl || data.redirect_to));
        setStep("set-pin");
        setLoading(false);
        return;
      }

      window.location.href = sanitizeEduRoute(data.redirectUrl || data.redirect_to);
    } catch (err: any) {
      setError(err.message || "Verification failed. Please try again.");
      setLoading(false);
    }
  };

  const handleSetPin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPin.length !== 4) {
      setError("PIN must be exactly 4 digits");
      return;
    }
    if (newPin !== confirmPin) {
      setError("PINs do not match. Please re-enter.");
      return;
    }
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/pin/set", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, pin: newPin, confirmPin }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "Failed to set PIN");

      window.location.href = sanitizeEduRoute(pendingRedirect);
    } catch (err: any) {
      setError(err.message || "Failed to save PIN");
      setLoading(false);
    }
  };

  const handlePinLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phone.length !== 10) {
      setError("Please enter your 10-digit mobile number");
      return;
    }
    if (pin.length !== 4) {
      setError("Please enter your 4-digit PIN");
      return;
    }
    setError(null);
    setLoading(true);

    try {
      const res = await fetch("/api/auth/pin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone, pin }),
      });
      
      const contentType = res.headers.get("content-type") || "";
      let data: any = {};
      if (contentType.includes("application/json")) {
        data = await res.json().catch(() => ({}));
      } else {
        const text = await res.text().catch(() => "");
        throw new Error("Unable to verify PIN. Please verify your PIN or log in with WhatsApp OTP.");
      }

      if (!res.ok) throw new Error(data.error || "Invalid PIN. If forgotten, login via WhatsApp OTP.");

      const token = data.session?.access_token || data.token;
      if (token) {
        try {
          localStorage.setItem("sb-access-token", token);
          if (data.session?.refresh_token) {
            localStorage.setItem("sb-refresh-token", data.session.refresh_token);
          }
          localStorage.setItem("user-phone", phone);
          document.cookie = `sb-access-token=${token}; path=/; max-age=${30 * 86400}; SameSite=Lax`;
        } catch (_) {}
      }

      if (data.session && data.session.access_token !== data.session.refresh_token) {
        try {
          await supabase.auth.setSession(data.session);
        } catch (_) {}
      }

      const targetUrl = sanitizeEduRoute(data.redirectUrl || data.redirect_to);
      window.location.href = targetUrl;
    } catch (err: any) {
      setError(err.message || "PIN login failed");
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0a0f1e] flex flex-col justify-center items-center px-4 py-8 relative overflow-hidden selection:bg-emerald-500 selection:text-white">
      {/* Background ambient lighting */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-emerald-600/10 rounded-full blur-[140px] pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-72 h-72 bg-amber-500/5 rounded-full blur-[100px] pointer-events-none" />

      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.5 }}
        className="w-full max-w-md relative z-10"
      >
        <div className="bg-[#0d1526]/90 backdrop-blur-xl border border-emerald-500/20 rounded-3xl shadow-2xl shadow-emerald-500/10 overflow-hidden">
          {/* Header */}
          <div className="bg-gradient-to-b from-emerald-900/30 via-[#0d1526] to-[#0d1526] border-b border-emerald-500/20 px-8 py-8 text-center relative overflow-hidden">
            {/* Background glow ring */}
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="w-48 h-48 rounded-full border border-emerald-500/10 animate-ping" style={{ animationDuration: '3s' }} />
            </div>
            <div className="absolute top-0 left-1/2 -translate-x-1/2 w-64 h-px bg-gradient-to-r from-transparent via-emerald-500/40 to-transparent" />

            <div className="flex justify-end relative z-20 mb-2">
              <button
                type="button"
                onClick={toggleLang}
                aria-pressed={isTa}
                className={`px-3 py-1 rounded-xl border text-xs font-bold transition ${
                  isTa
                    ? 'bg-emerald-500/20 border-emerald-500/60 text-emerald-300'
                    : 'bg-[#111c35] border-emerald-500/30 text-slate-200 hover:border-emerald-400'
                }`}
              >
                {isTa ? 'தமிழ் ✓ · EN' : 'தமிழ் / EN'}
              </button>
            </div>
            {/* Deepam Logo with golden glow ring */}
            <div className="flex flex-col items-center gap-3 mb-4 relative z-10">
              <div className="relative">
                <div className="absolute inset-0 rounded-2xl bg-emerald-400/20 blur-xl scale-110" />
                <div className="relative w-20 h-20 rounded-2xl bg-[#0a0f1e] flex items-center justify-center shadow-[0_0_30px_rgba(52,211,153,0.4),0_0_60px_rgba(52,211,153,0.15)] border-2 border-emerald-500/40 overflow-hidden">
                  <img src="/logo.png" alt="AISOLOGY Logo" className="w-full h-full object-cover" />
                </div>
                {/* Golden shimmer dot */}
                <div className="absolute -top-1 -right-1 w-4 h-4 rounded-full bg-gradient-to-br from-amber-400 to-yellow-500 shadow-[0_0_8px_rgba(251,191,36,0.8)] flex items-center justify-center">
                  <Sparkles className="w-2.5 h-2.5 text-white" />
                </div>
              </div>

              <div>
                <h1 className="text-4xl font-black tracking-tight text-transparent bg-clip-text bg-gradient-to-r from-emerald-300 via-green-300 to-amber-300 drop-shadow-[0_0_20px_rgba(52,211,153,0.5)] leading-tight">
                  AISOLOGY
                </h1>
                <p className="text-emerald-300/95 text-[11px] font-bold tracking-wider uppercase mt-1">
                  The Study of Super-Intelligence
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
                <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-500/15 border border-emerald-500/35 text-emerald-300">
                  {isTa ? '📚 TutO பாடங்கள்' : '📚 TutO Smart Courses'}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-sky-500/15 border border-sky-500/35 text-sky-300">
                  {isTa ? '📝 TestO தேர்வுகள்' : '📝 TestO Exam Lab'}
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-purple-500/15 border border-purple-500/35 text-purple-300">
                  {isTa ? '🤖 SIA AI ஆசிரியர்' : '🤖 SIA AI Tutor'}
                </span>
              </div>
            </div>

            <p className="text-gray-400 text-sm relative z-10">
              {step === 'set-pin'
                ? isTa ? '🔐 உங்கள் 4-இலக்க PIN-ஐ அமைக்கவும்' : '🔐 Set Your 4-Digit Secret PIN'
                : isTa ? '🔒 வாட்ஸ்அப் வழியாக பாதுகாப்பான உள்நுழைவு' : '🔒 Secure Authentication via WhatsApp'}
            </p>
          </div>

          <div className="px-8 py-7 space-y-5">
            <AnimatePresence mode="wait">

              {/* ── Step: PHONE ── */}
              {step === 'phone' && (
                <motion.div key="phone" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="space-y-4">
                  <div className="flex items-stretch rounded-xl overflow-hidden bg-[#10192d] border border-emerald-500/30">
                    <div className="relative w-28 shrink-0 bg-[#080d1b] overflow-hidden">
                      <img
                        src="/images/aisology/vis_wa_tg_connect.jpg"
                        alt="WhatsApp and Telegram Quick Connect"
                        width={768}
                        height={432}
                        className="w-full h-full object-cover object-center"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-[#10192d]/45 to-[#10192d]" />
                    </div>
                    <div className="py-2.5 px-3 text-[11px] leading-snug flex flex-col justify-center">
                      <p className="font-extrabold text-emerald-300">{isTa ? '💬 WhatsApp / ✈️ Telegram இணைப்பு' : '💬 WhatsApp / ✈️ Telegram 1-Tap Login'}</p>
                      <p className="text-slate-300">{isTa ? 'கீழே எண் உள்ளிட்டு OTP அல்லது 4-இலக்க PIN மூலம் திறக்கவும்.' : 'Quick OTP unlock & daily ₹0 study notifications.'}</p>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Mobile Number</label>
                    <div className="relative flex items-center">
                      <div className="absolute left-4 flex items-center gap-2">
                        <Smartphone className="h-4 w-4 text-emerald-400" />
                        <span className="text-emerald-400 font-bold text-sm">+91</span>
                        <div className="w-px h-4 bg-emerald-500/30" />
                      </div>
                      <input
                        type="tel"
                        value={phone}
                        onChange={e => handlePhoneChange(e.target.value)}
                        placeholder="10-digit mobile number"
                        maxLength={10}
                        className="w-full bg-[#111c35] border border-emerald-500/30 rounded-xl text-white pl-28 pr-4 py-3.5 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/50 transition-all text-base placeholder:text-gray-600 font-semibold"
                        required
                      />
                    </div>
                  </div>

                  {/* New user: name + category */}
                  {phone.length === 10 && isExistingUser === false && !isChecking && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="space-y-3 pt-1 overflow-hidden">
                      <div className="bg-blue-500/10 border border-blue-500/20 rounded-xl p-4 flex items-center gap-3 mb-2">
                        <div className="w-10 h-10 rounded-full bg-blue-500/20 flex items-center justify-center flex-shrink-0">
                          <UserCheck className="w-5 h-5 text-blue-400" />
                        </div>
                        <div>
                          <p className="text-blue-400 text-xs font-bold uppercase tracking-wider">Create New Account</p>
                          <p className="text-white text-sm mt-0.5">Looks like you&apos;re new! Let&apos;s set up your profile.</p>
                        </div>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Full Name</label>
                        <input type="text" value={fullName} onChange={e => setFullName(e.target.value)} placeholder="Your Full Name"
                          className="w-full bg-[#111c35] border border-emerald-500/30 rounded-xl text-white px-4 py-3 focus:outline-none focus:border-emerald-500 placeholder:text-gray-600 text-sm font-semibold" />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Primary Role</label>
                        <select value={category} onChange={e => setCategory(e.target.value)}
                          className="w-full bg-[#111c35] border border-emerald-500/30 rounded-xl text-white px-4 py-3 focus:outline-none focus:border-emerald-500 text-sm font-semibold">
                          {CATEGORIES.map(c => <option key={c.key} value={c.key}>{c.label}</option>)}
                        </select>
                      </div>
                    </motion.div>
                  )}

                  {/* Existing user welcome */}
                  {phone.length === 10 && isExistingUser === true && !isChecking && (
                    <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} className="overflow-hidden">
                      <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-4 flex items-center gap-3">
                        <div className="w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center flex-shrink-0">
                          <UserCheck className="w-5 h-5 text-emerald-400" />
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className="text-emerald-400 text-xs font-bold uppercase tracking-wider">Welcome Back</p>
                          <p className="text-white font-black truncate">{fullName}</p>
                          <p className="text-gray-400 text-xs">{CATEGORIES.find(c => c.key === category)?.label || category}</p>
                        </div>
                      </div>
                      {!isWhatsAppActive && (
                        <div className="mt-2 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3 flex items-center justify-between text-xs">
                          <div className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-amber-400 animate-pulse shrink-0" />
                            <span className="text-amber-300 font-bold">24h WhatsApp Session Closed</span>
                          </div>
                          <span className="text-amber-400 text-[11px] font-semibold">Login with OTP to renew</span>
                        </div>
                      )}
                    </motion.div>
                  )}

                  {phone.length === 10 && isChecking && (
                    <div className="flex items-center justify-center gap-2 text-emerald-500 text-sm py-2">
                      <Loader2 className="w-4 h-4 animate-spin" /> Checking profile...
                    </div>
                  )}

                  {/* Primary Action Button */}
                  <button
                    type="button"
                    onClick={requestOtp}
                    disabled={phone.length !== 10 || isChecking || (isDailyVideoRequired && !isDailyVideoFinished)}
                    className="w-full bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-white font-bold py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 disabled:opacity-50 text-base"
                  >
                    {isChecking ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : isDailyVideoRequired && !isDailyVideoFinished ? (
                      <Sparkles className="h-5 w-5 text-amber-300 animate-pulse" />
                    ) : (
                      <MessageCircle className="h-5 w-5" />
                    )}
                    {isDailyVideoRequired && !isDailyVideoFinished
                      ? '▶ Watching Daily Message...'
                      : 'Send OTP via WhatsApp'}
                  </button>

                  {/* Secondary PIN Action Button */}
                  <button
                    type="button"
                    onClick={() => { setError(null); setStep('pin'); }}
                    disabled={phone.length !== 10 || (isDailyVideoRequired && !isDailyVideoFinished)}
                    className="w-full bg-[#111c35] border border-emerald-500/20 hover:border-emerald-500/40 text-emerald-400 font-semibold py-3 rounded-xl transition-all flex items-center justify-center gap-2 text-sm disabled:opacity-40"
                  >
                    <KeyRound className="h-4 w-4" />
                    {isDailyVideoRequired && !isDailyVideoFinished
                      ? 'Complete daily message to login'
                      : 'Use Fallback PIN Instead'}
                  </button>
                </motion.div>
              )}

              {/* ── Step: OTP ── */}
              {step === 'otp' && (
                <motion.form key="otp" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onSubmit={handleOtpVerify} className="space-y-5">
                  <div>
                    <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">6-Digit WhatsApp OTP</label>
                    <div className="relative flex items-center">
                      <div className="absolute left-4"><Lock className="h-4 w-4 text-emerald-400" /></div>
                      <input type="text" value={otp} onChange={e => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="••••••" maxLength={6}
                        className="w-full bg-[#111c35] border border-emerald-500/30 rounded-xl text-white pl-12 pr-4 py-3.5 focus:outline-none focus:border-emerald-500 focus:ring-1 focus:ring-emerald-500/50 transition-all text-xl font-bold tracking-[0.5rem] placeholder:text-gray-600 placeholder:tracking-normal"
                        required />
                    </div>
                    <p className="text-xs text-gray-500 mt-2">We opened WhatsApp for you. Hit send and we&apos;ll immediately reply with your OTP.</p>
                  </div>
                  <button type="submit" disabled={loading || otp.length !== 6}
                    className="w-full bg-gradient-to-r from-emerald-500 to-green-600 hover:from-emerald-400 hover:to-green-500 text-white font-bold py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 disabled:opacity-50 text-base">
                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ShieldCheck className="h-5 w-5" />}
                    Verify OTP & Continue
                  </button>
                  <button type="button" onClick={() => setStep('phone')} className="w-full text-center text-sm text-gray-400 hover:text-white transition-colors">
                    ← Go back
                  </button>
                </motion.form>
              )}

              {/* ── Step: SET-PIN (mandatory after OTP for users with no PIN) ── */}
              {step === 'set-pin' && (
                <motion.form key="set-pin" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onSubmit={handleSetPin} className="space-y-5">
                  <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl p-4 text-center">
                    <p className="text-amber-400 font-bold text-sm">🔐 One Last Step!</p>
                    <p className="text-gray-400 text-xs mt-1">Set a 4-digit PIN for quick future logins when WhatsApp OTP is unavailable.</p>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">New 4-Digit PIN</label>
                    <div className="relative flex items-center">
                      <div className="absolute left-4"><KeyRound className="h-4 w-4 text-amber-400" /></div>
                      <input
                        type={showPin ? "text" : "password"}
                        inputMode="numeric"
                        value={newPin}
                        onChange={e => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="••••" maxLength={4}
                        className="w-full bg-[#111c35] border border-amber-500/30 rounded-xl text-white pl-12 pr-12 py-3.5 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/50 transition-all text-xl font-bold tracking-[0.5rem] placeholder:text-gray-600 placeholder:tracking-normal font-mono"
                        required />
                      <button type="button" onClick={() => setShowPin(v => !v)} className="absolute right-4 text-gray-500 hover:text-gray-300">
                        {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Confirm PIN</label>
                    <div className="relative flex items-center">
                      <div className="absolute left-4"><KeyRound className="h-4 w-4 text-amber-400" /></div>
                      <input
                        type={showPin ? "text" : "password"}
                        inputMode="numeric"
                        value={confirmPin}
                        onChange={e => setConfirmPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="••••" maxLength={4}
                        className={`w-full bg-[#111c35] border rounded-xl text-white pl-12 pr-4 py-3.5 focus:outline-none transition-all text-xl font-bold tracking-[0.5rem] placeholder:text-gray-600 placeholder:tracking-normal font-mono ${
                          confirmPin.length === 4
                            ? confirmPin === newPin ? 'border-emerald-500 focus:ring-1 focus:ring-emerald-500/50' : 'border-red-500 focus:ring-1 focus:ring-red-500/50'
                            : 'border-amber-500/30 focus:border-amber-500 focus:ring-1 focus:ring-amber-500/50'
                        }`}
                        required />
                    </div>
                    {confirmPin.length === 4 && confirmPin !== newPin && (
                      <p className="text-red-400 text-xs mt-1">⚠ PINs don&apos;t match</p>
                    )}
                    {confirmPin.length === 4 && confirmPin === newPin && (
                      <p className="text-emerald-400 text-xs mt-1">✓ PINs match</p>
                    )}
                  </div>

                  <button type="submit" disabled={loading || newPin.length !== 4 || newPin !== confirmPin}
                    className="w-full bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white font-bold py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 disabled:opacity-50 text-base">
                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ShieldCheck className="h-5 w-5" />}
                    Save PIN & Enter App
                  </button>

                  <p className="text-center text-xs text-gray-600">Your PIN is encrypted and stored securely. Never share it.</p>
                </motion.form>
              )}

              {/* ── Step: PIN (fallback login) ── */}
              {step === 'pin' && (
                <motion.form key="pin" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onSubmit={handlePinLogin} className="space-y-5">
                  {isExistingUser === true && (
                    <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-xl p-4 flex items-center gap-3">
                      <div className="w-10 h-10 rounded-full bg-emerald-500/20 flex items-center justify-center flex-shrink-0">
                        <UserCheck className="w-5 h-5 text-emerald-400" />
                      </div>
                      <div>
                        <p className="text-emerald-400 text-xs font-bold uppercase tracking-wider">Welcome Back</p>
                        <p className="text-white font-bold">{fullName}</p>
                        <p className="text-gray-400 text-xs">{CATEGORIES.find(c => c.key === category)?.label || category}</p>
                      </div>
                    </div>
                  )}

                  {/* 24-Hour WhatsApp Session Status / Daily Check-in */}
                  {isWhatsAppActive ? (
                    <div className="flex items-center justify-between p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span className="text-emerald-300 font-bold">WhatsApp 24h Active Session</span>
                      </div>
                      <span className="text-emerald-400 font-mono text-[11px] font-semibold">{whatsAppHoursRemaining}h remaining</span>
                    </div>
                  ) : isExistingUser ? (
                    <button
                      type="button"
                      onClick={handleDailyWhatsAppSync}
                      className="w-full py-2.5 px-3 rounded-xl bg-gradient-to-r from-emerald-500/20 to-teal-500/20 hover:from-emerald-500/30 hover:to-teal-500/30 border border-emerald-500/40 text-emerald-300 text-xs font-bold flex items-center justify-center gap-2 transition shadow-sm"
                    >
                      <MessageCircle className="w-4 h-4 text-emerald-400" />
                      <span>📲 1-Tap WhatsApp Daily Check-in (Keep 24h CRM Active)</span>
                    </button>
                  ) : null}

                  <div>
                    <label className="block text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">4-Digit Secure PIN</label>
                    <div className="relative flex items-center">
                      <div className="absolute left-4"><Lock className="h-4 w-4 text-amber-400" /></div>
                      <input type="password" value={pin}
                        onChange={e => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        placeholder="••••" maxLength={4}
                        className="w-full bg-[#111c35] border border-amber-500/30 rounded-xl text-white pl-12 pr-4 py-3.5 focus:outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500/50 transition-all text-xl font-bold tracking-[0.5rem] placeholder:text-gray-600 placeholder:tracking-normal font-mono"
                        required />
                    </div>
                    <p className="text-xs text-gray-500 mt-2">Use your secret 4-digit PIN for instant access.</p>
                  </div>
                  <button type="submit" disabled={loading || pin.length !== 4}
                    className="w-full bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-400 hover:to-orange-500 text-white font-bold py-3.5 rounded-xl transition-all flex items-center justify-center gap-2 shadow-lg shadow-amber-500/20 disabled:opacity-50 text-base">
                    {loading ? <Loader2 className="h-5 w-5 animate-spin" /> : <ShieldCheck className="h-5 w-5" />}
                    Sign In with PIN
                  </button>
                  <button type="button" onClick={() => { setError(null); requestOtp(); }} className="w-full text-center text-xs text-gray-500 hover:text-emerald-400 transition-colors">
                    Forgot PIN? Login via WhatsApp OTP instead
                  </button>
                  <button type="button" onClick={() => { setError(null); setStep('phone'); }} className="w-full text-center text-sm text-gray-400 hover:text-white transition-colors">
                    ← Change Number
                  </button>
                </motion.form>
              )}

            </AnimatePresence>

            {error && (
              <motion.p initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-red-400 text-xs bg-red-500/10 border border-red-500/20 rounded-lg p-3">
                {error}
              </motion.p>
            )}

            {/* Daily Deepam Video Player Broadcast Footer */}
            {isDailyVideoRequired && dailyVideoInfo ? (
              <DailyDeepamWebPlayer
                videoId={dailyVideoInfo.videoId}
                videoTitle={dailyVideoInfo.title}
                onVideoEnded={handleDailyVideoEnded}
              />
            ) : (
              <div className="mt-2 rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/15 via-sky-500/15 to-purple-500/15 px-3 py-3 text-center flex flex-col items-center">
                <p className="bg-gradient-to-r from-emerald-400 via-sky-400 to-purple-400 bg-clip-text text-transparent font-extrabold text-[11px] tracking-wider uppercase">AISOLOGY — The Study of Super-Intelligence</p>
                <p className="text-amber-400 font-bold text-[11px] mt-0.5">Powered by Aishlee Technology</p>
                <p className="text-gray-400 text-xs mt-1">வாழ்க • வளர்க • வெல்க 🌿</p>
              </div>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
