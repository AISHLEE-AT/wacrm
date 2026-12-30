'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Loader2,
  MapPin,
  Users,
  GraduationCap,
  BookOpen,
  Compass,
  ShieldCheck,
  CheckCircle2,
  Smartphone,
  Navigation,
  ArrowRight,
  Lock,
  type LucideIcon,
} from 'lucide-react';

function markOnboardedCookie() {
  if (typeof document !== 'undefined') {
    document.cookie = 'fago_onboarded=1; path=/; max-age=31536000';
  }
}

interface GeoInfo {
  pincode?: string;
  village?: string;
  taluk?: string;
  district?: string;
}

interface NextStepItem {
  id?: string;
  title_en?: string;
  title_ta?: string;
  desc_en?: string;
  web_url?: string;
}

interface RoleOption {
  id: string;
  hub_key: string;
  main_category: string;
  default_module: string;
  title_en: string;
  title_ta: string;
  subtitle_en: string;
  chip_groups?: {
    key: string;
    label_en: string;
    label_ta: string;
    options: { id: string; label_en: string; label_ta: string }[];
  }[];
  dropdown?: {
    key: string;
    label_en: string;
    label_ta: string;
    options: { id: string; label: string }[];
  } | null;
  extra_input?: {
    key: string;
    label_en: string;
    label_ta: string;
    placeholder: string;
  } | null;
  upi_input?: {
    key: string;
    label_en: string;
    label_ta: string;
    placeholder: string;
  } | null;
}

const ROLE_ICONS: Record<string, LucideIcon> = {
  student: GraduationCap,
  parent: Users,
  educator: BookOpen,
  counselor: Compass,
  admin: ShieldCheck,
  family: Users,
};

export default function OnboardingPage() {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [loading, setLoading] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');

  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [isRegisteredUser, setIsRegisteredUser] = useState(false);
  const [phone, setPhone] = useState('');
  const [fullName, setFullName] = useState('');
  const [pincode, setPincode] = useState('');
  const [pinCode4, setPinCode4] = useState('');
  const [needsPin, setNeedsPin] = useState(false);
  const [needsUpiInput, setNeedsUpiInput] = useState(false);
  const [coords, setCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [resolvedGeo, setResolvedGeo] = useState<GeoInfo | null>(null);
  const [selectedRoleId, setSelectedRoleId] = useState('student');
  const [selections, setSelections] = useState<Record<string, string>>({});
  const [nextSteps, setNextSteps] = useState<NextStepItem[]>([]);

  const lookupPincode = async (pin: string) => {
    const clean = pin.replace(/\D/g, '').slice(0, 6);
    setPincode(clean);
    if (clean.length !== 6) {
      setResolvedGeo(null);
      return;
    }
    try {
      const res = await fetch(`/api/geo/resolve?pincode=${clean}`);
      if (res.ok) {
        const d = await res.json();
        if (d?.geo) setResolvedGeo(d.geo);
      }
    } catch {}
  };

  useEffect(() => {
    (async () => {
      try {
        const [meRes, schemaRes] = await Promise.all([
          fetch('/api/auth/me'),
          fetch('/api/auth/onboarding/schema'),
        ]);
        if (schemaRes.ok) {
          const sd = await schemaRes.json();
          if (sd?.schema?.roles) {
            setRoles(sd.schema.roles);
          }
        }
        if (meRes.ok) {
          const data = await meRes.json();
          const p = data?.user?.phone || data?.profile?.phone || data?.profile?.whatsapp || '';
          const clean = String(p).replace(/\D/g, '').slice(-10);
          if (clean) setPhone(clean);
          if (data?.profile?.full_name) setFullName(data.profile.full_name);
          if (data?.pincode || data?.profile?.pincode) {
            const pcode = data.pincode || data.profile.pincode;
            setPincode(pcode);
            lookupPincode(pcode);
          }
          if (data?.needs_pin_setup) setNeedsPin(true);
          if (data?.effective_role_id || data?.active_hub) {
            setSelectedRoleId(data.effective_role_id || data.active_hub);
          }
          if (data?.authenticated && (data?.onboarding_completed || data?.needs_onboarding === false)) {
            setIsRegisteredUser(true);
          }
        }
      } catch {}
    })();
  }, []);

  const handlePinLocation = () => {
    if (!navigator.geolocation) {
      setError('GPS unavailable — enter your 6-digit TN Pincode.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        setCoords({ lat, lng });
        try {
          const res = await fetch(`/api/geo/reverse?lat=${lat}&lng=${lng}`);
          if (res.ok) {
            const data = await res.json();
            if (data?.geo) {
              setResolvedGeo(data.geo);
              if (data.geo.pincode) setPincode(data.geo.pincode);
            }
          }
        } catch {}
        setLocating(false);
      },
      () => {
        setLocating(false);
        setError('Could not read GPS. Please enter your 6-digit Pincode.');
      },
      { timeout: 6000 }
    );
  };

  const activeRole = roles.find((r) => r.id === selectedRoleId) || roles[0];

  const selectRole = async (role: RoleOption) => {
    setSelectedRoleId(role.id);
    setError('');
    const defaults: Record<string, string> = {};
    (role.chip_groups || []).forEach((g) => {
      if (g.options?.[0]?.id) defaults[g.key] = g.options[0].id;
    });
    if (role.dropdown?.options?.[0]?.id) {
      defaults[role.dropdown.key] = role.dropdown.options[0].id;
    }

    if (isRegisteredUser && phone.replace(/\D/g, '').length === 10) {
      setLoading(true);
      try {
        const res = await fetch('/api/auth/mode/switch', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            phone: phone.replace(/\D/g, '').slice(-10),
            role_id: role.id,
            check_special_inputs: true,
          }),
        });
        const data = await res.json();
        if (res.ok && data?.switched) {
          markOnboardedCookie();
          setNextSteps(data.next_steps || []);
          setStep(3);
          return;
        }
        if (res.ok && data?.needs_special_input) {
          setSelections({ ...defaults, ...(data.existing_mode_values || {}) });
          setNeedsUpiInput(Boolean(data.special_fields?.upi_input));
          setStep(2);
          return;
        }
      } catch {}
      finally {
        setLoading(false);
      }
    }

    setSelections(defaults);
    setNeedsUpiInput(false);
    setStep(2);
  };

  const handleComplete = async () => {
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    if (cleanPhone.length !== 10) {
      setError('Please enter your 10-digit Mobile / WhatsApp number.');
      return;
    }
    if (!isRegisteredUser && !coords && pincode.length !== 6) {
      setError('Tap "Pin Location" or enter a 6-digit Tamil Nadu Pincode.');
      return;
    }
    if (!isRegisteredUser && needsPin && pinCode4 && !/^\d{4}$/.test(pinCode4)) {
      setError('Quick PIN must be exactly 4 digits.');
      return;
    }

    setError('');
    setLoading(true);
    try {
      const res = isRegisteredUser
        ? await fetch('/api/auth/mode/switch', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              phone: cleanPhone,
              role_id: selectedRoleId,
              mode_inputs: selections,
              check_special_inputs: false,
            }),
          })
        : await fetch('/api/auth/onboarding/complete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              phone: cleanPhone,
              full_name: fullName.trim() || undefined,
              pincode: pincode || undefined,
              latitude: coords?.lat,
              longitude: coords?.lng,
              role_id: selectedRoleId,
              selections,
              ...(pinCode4.length === 4 ? { pin: pinCode4 } : {}),
            }),
          });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not save setup');
      markOnboardedCookie();
      setNextSteps(data.next_steps || []);
      setStep(3);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Setup failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#060A14] text-white flex flex-col items-center justify-center p-5">
      <div className="w-full max-w-2xl bg-[#0A0F1E]/95 border border-slate-800 rounded-3xl p-6 md:p-8 shadow-2xl space-y-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5 text-emerald-400 text-xs font-bold tracking-wider">
            <img src="https://cdn.aisology.win/logo.png" alt="AISOLOGY Logo" className="w-8 h-8 rounded-lg border border-emerald-500/40 object-cover" />
            <div className="flex flex-col">
              <span className="uppercase">AISOLOGY · Step {step} of 3</span>
              <span className="text-[10px] text-slate-400 font-medium">The Study of Super-Intelligence</span>
            </div>
          </div>
          <div className="flex gap-1.5">
            {[1, 2, 3].map((s) => (
              <span key={s} className={`h-1.5 w-8 rounded-full ${step >= s ? 'bg-emerald-500' : 'bg-slate-700'}`} />
            ))}
          </div>
        </div>

        {step === 1 && (
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3 flex-wrap">
              <div>
                <h1 className="text-2xl font-extrabold tracking-tight">
                  {isRegisteredUser ? 'Switch Your AISOLOGY Role' : 'Choose Your Learning Focus'}
                </h1>
                <p className="text-xs text-slate-400 mt-1">
                  {isRegisteredUser
                    ? `Using your saved profile (${fullName || phone}${pincode ? ` · ${pincode}` : ''}) — no onboarding needed.`
                    : "Tap your primary role below — we'll ask only relevant quick choices next."}
                </p>
              </div>
              {isRegisteredUser && (
                <button
                  type="button"
                  onClick={() => router.push('/profile')}
                  className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 text-xs font-bold text-emerald-400 hover:bg-slate-700"
                >
                  Edit in Profile ↗
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {roles.map((r) => {
                const Icon = ROLE_ICONS[r.id] || Users;
                const active = selectedRoleId === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => selectRole(r)}
                    className={`p-4 rounded-2xl border text-left transition ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-500 shadow-lg'
                        : 'bg-[#0F172A] border-slate-800 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-2">
                      <Icon className="w-5 h-5 text-emerald-400" />
                      {active && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}
                    </div>
                    <div className="font-bold text-sm text-white">{r.title_en}</div>
                    <div className="text-[11px] font-semibold text-emerald-400 mt-0.5">{r.title_ta}</div>
                    <div className="text-[11px] text-slate-400 mt-1">{r.subtitle_en}</div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 2 && activeRole && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-xl font-extrabold">{activeRole.title_en}</h1>
                <p className="text-xs text-slate-400 mt-0.5">
                  {isRegisteredUser
                    ? 'Only mode-specific details are needed — your profile & location are already saved.'
                    : 'Quick button selections & location setup'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 text-xs font-bold hover:bg-slate-700"
              >
                ← Change Role
              </button>
            </div>

            {isRegisteredUser ? (
              <div className="p-3 rounded-xl bg-emerald-950/35 border border-emerald-500/30 flex items-center justify-between gap-2 text-xs text-emerald-200 flex-wrap">
                <span>
                  Saved Profile: <strong>{fullName || 'Member'}</strong> · @{phone}
                  {pincode ? ` · PIN ${pincode}` : ''}
                </span>
                <button
                  type="button"
                  onClick={() => router.push('/profile')}
                  className="text-emerald-400 font-bold underline"
                >
                  Edit in Profile
                </button>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-300">Mobile / WhatsApp (10 Digits) *</label>
                    <div className="relative mt-1">
                      <Smartphone className="w-4 h-4 text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="tel"
                        maxLength={10}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                        placeholder="9876543210"
                        className="w-full bg-[#060A14] border border-slate-700 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-semibold text-slate-300">Your Name</label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Sundarraj K"
                      className="w-full mt-1 bg-[#060A14] border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate-300">Tamil Nadu Pincode or GPS *</label>
                  <div className="flex gap-2 mt-1">
                    <input
                      type="tel"
                      maxLength={6}
                      value={pincode}
                      onChange={(e) => lookupPincode(e.target.value)}
                      placeholder="e.g. 606703"
                      className="flex-1 bg-[#060A14] border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                    />
                    <button
                      type="button"
                      onClick={handlePinLocation}
                      disabled={locating}
                      className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold flex items-center gap-1.5"
                    >
                      {locating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Navigation className="w-4 h-4" />}
                      <span>Pin GPS</span>
                    </button>
                  </div>
                  {resolvedGeo && (
                    <div className="mt-2 p-2.5 rounded-xl bg-emerald-950/40 border border-emerald-500/30 flex items-center gap-2 text-xs text-emerald-300">
                      <MapPin className="w-4 h-4 shrink-0" />
                      <span>{resolvedGeo.village}, {resolvedGeo.taluk}, {resolvedGeo.district} ({resolvedGeo.pincode})</span>
                    </div>
                  )}
                </div>
              </>
            )}

            {(activeRole.chip_groups || []).map((grp) => (
              <div key={grp.key} className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-300">
                  {grp.label_en} ({grp.label_ta})
                </label>
                <div className="flex flex-wrap gap-2">
                  {grp.options.map((opt) => {
                    const active = selections[grp.key] === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setSelections((prev) => ({ ...prev, [grp.key]: opt.id }))}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold border transition ${
                          active
                            ? 'bg-emerald-500/20 border-emerald-500 text-emerald-300'
                            : 'bg-[#0F172A] border-slate-700 text-slate-300 hover:border-slate-500'
                        }`}
                      >
                        {opt.label_en}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}

            {activeRole.dropdown && (
              <div>
                <label className="text-xs font-semibold text-slate-300">{activeRole.dropdown.label_en}</label>
                <select
                  value={selections[activeRole.dropdown.key] || activeRole.dropdown.options[0]?.id}
                  onChange={(e) => setSelections((prev) => ({ ...prev, [activeRole.dropdown!.key]: e.target.value }))}
                  className="w-full mt-1 bg-[#060A14] border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                >
                  {activeRole.dropdown.options.map((o) => (
                    <option key={o.id} value={o.id}>{o.label}</option>
                  ))}
                </select>
              </div>
            )}

            {activeRole.extra_input && (
              <div>
                <label className="text-xs font-semibold text-slate-300">{activeRole.extra_input.label_en}</label>
                <input
                  type="text"
                  value={selections[activeRole.extra_input.key] || ''}
                  onChange={(e) => setSelections((prev) => ({ ...prev, [activeRole.extra_input!.key]: e.target.value }))}
                  placeholder={activeRole.extra_input.placeholder}
                  className="w-full mt-1 bg-[#060A14] border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                />
              </div>
            )}

            {needsUpiInput && isRegisteredUser && (
              <div>
                <label className="text-xs font-semibold text-slate-300">Direct Payout UPI ID (Optional)</label>
                <input
                  type="text"
                  value={selections.upi_id || ''}
                  onChange={(e) => setSelections((prev) => ({ ...prev, upi_id: e.target.value }))}
                  placeholder="e.g. name@okaxis or 9876543210@upi"
                  className="w-full mt-1 bg-[#060A14] border border-slate-700 rounded-xl px-3.5 py-2.5 text-sm text-white outline-none focus:border-emerald-500"
                />
              </div>
            )}

            {!isRegisteredUser && needsPin && (
              <div>
                <label className="text-xs font-semibold text-amber-300 flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5" /> Set 4-Digit Quick PIN (Mobile &amp; Web Access)
                </label>
                <input
                  type="password"
                  maxLength={4}
                  value={pinCode4}
                  onChange={(e) => setPinCode4(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="4-digit PIN"
                  className="w-full mt-1 bg-[#060A14] border border-amber-500/40 rounded-xl px-3.5 py-2.5 text-sm text-white tracking-widest outline-none"
                />
              </div>
            )}

            {error && <p className="text-xs text-rose-400">{error}</p>}

            <button
              type="button"
              disabled={loading}
              onClick={handleComplete}
              className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-bold text-sm flex items-center justify-center gap-2 transition"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <><span>Save &amp; Show What To Do Next</span><ArrowRight className="w-4 h-4" /></>}
            </button>
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div>
              <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold">SETUP COMPLETE</span>
              <h1 className="text-2xl font-extrabold mt-2">Recommended Next Steps For You</h1>
              <p className="text-xs text-slate-400 mt-0.5">Everything is synced across aisology.win Web, WhatsApp &amp; Android App.</p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {nextSteps.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => router.push(s.web_url || '/dashboard')}
                  className="p-4 rounded-2xl border border-slate-800 bg-[#0F172A] hover:border-emerald-500 text-left space-y-2 transition"
                >
                  <div className="font-bold text-sm text-white">{s.title_en}</div>
                  <div className="text-[11px] text-emerald-400 font-semibold">{s.title_ta}</div>
                  <div className="text-[11px] text-slate-400">{s.desc_en}</div>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => router.push(activeRole?.default_module || '/dashboard')}
              className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-bold text-sm"
            >
              Open My Workspace →
            </button>
          </div>
        )}

        <div className="rounded-2xl border border-emerald-500/35 bg-gradient-to-r from-emerald-500/15 via-sky-500/15 to-purple-500/15 px-4 py-3 text-center text-xs flex flex-col items-center gap-0.5">
          <span className="font-extrabold bg-gradient-to-r from-emerald-400 via-sky-400 to-purple-400 bg-clip-text text-transparent">AISOLOGY — The Study of Super-Intelligence</span>
          <span className="font-bold text-amber-400 text-[11px]">Powered by Aishlee Technology</span>
        </div>
      </div>
    </div>
  );
}
