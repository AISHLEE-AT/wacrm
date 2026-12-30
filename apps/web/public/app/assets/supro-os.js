const API = 'https://api.aisology.win';
const STATE = {
  token: localStorage.getItem('supro_jwt') || '',
  phone: localStorage.getItem('supro_phone') || '',
  hub: localStorage.getItem('supro_role_hub') || 'student',
  forcedHub: '',
  sessionProfile: null,
  lang: localStorage.getItem('supro_lang') === 'ta' ? 'ta' : 'en',
  theme: localStorage.getItem('supro_theme') || 'dark',
  data: null,
  quickPromptsList: [],
  botReplies: [],
  omniAttach: null,
  pollTimer: null,
  quizCorrect: '',
  quizExplanation: '',
  streak: Number(localStorage.getItem('supro_quiz_streak') || '0'),
};

document.documentElement.setAttribute('data-theme', STATE.theme);

const _apiCache = new Map();
const _inflight = new Map();
let activePinSecurityTicket = '';
let _eduDashCache = null;
let _eduBookmarkFilter = 'all';
let _cbtState = { questions: [], index: 0, answers: {}, subject: 'General', startedAt: 0, timer: null };
let _calWindowStart = 1;
const _tutoState = {
  learnerKey: localStorage.getItem('supro_active_learner_key') || 'primary',
  term: localStorage.getItem('supro_active_term') || '',
  lastTemplate: null,
};
let _mainsImageB64 = '';
let _mainsImageMime = 'image/jpeg';

function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function toggleTheme() {
  STATE.theme = STATE.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem('supro_theme', STATE.theme);
  document.documentElement.setAttribute('data-theme', STATE.theme);
  if (window.updateThemeButtons) window.updateThemeButtons();
}

function syncSuproOsLang(nextLang) {
  STATE.lang = nextLang === 'ta' ? 'ta' : 'en';
  localStorage.setItem('supro_lang', STATE.lang);
  refreshDashboardLanguageLabels();
  if (typeof renderQuickPrompts === 'function') renderQuickPrompts();
  if (!document.getElementById('viewEduLessons')?.classList.contains('hidden')) {
    load300x8Schedule();
  }
}

function toggleLang() {
  if (typeof window.shellToggleLang === 'function') {
    window.shellToggleLang();
    return;
  }
  syncSuproOsLang(STATE.lang === 'ta' ? 'en' : 'ta');
  if (typeof window.applyPortalLanguageCopy === 'function') window.applyPortalLanguageCopy();
}

function refreshDashboardLanguageLabels() {
  const curMode = String(window._activeModeId || STATE.hub || 'student').toLowerCase();
  const isTa = STATE.lang === 'ta';
  const modeLabelMap = isTa
    ? { admin: '🛡️ நிர்வாக CRM', student: '🎓 மாணவர்', parent: '👪 பெற்றோர்', educator: '📘 ஆசிரியர்', counselor: '🧭 வழிகாட்டி' }
    : { admin: '🛡️ Admin CRM', student: '🎓 Student', parent: '👪 Parent Tracker', educator: '📘 Teacher Studio', counselor: '🧭 Guidance Desk' };
  const roleTitle = modeLabelMap[curMode] || (isTa ? '🎓 மாணவர்' : '🎓 Student');
  const pb = document.getElementById('profileActiveModeBadge');
  if (pb) pb.textContent = isTa ? `தற்போதைய நிலை: ${roleTitle}` : `Active Role: ${roleTitle}`;
  const dpm = document.getElementById('dashProfileMode');
  if (dpm) dpm.textContent = roleTitle;
}

function openModal(id) { document.getElementById(id)?.classList.remove('hidden'); }
function closeModal(id) { document.getElementById(id)?.classList.add('hidden'); }

async function api(path, opts = {}) {
  const method = String(opts.method || 'GET').toUpperCase();
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (STATE.token) headers['Authorization'] = 'Bearer ' + STATE.token;

  const ttlMs = Number(opts.cacheTtlMs || 0);
  if (method === 'GET' && ttlMs > 0) {
    const cached = _apiCache.get(path);
    if (cached && (Date.now() - cached.ts) < ttlMs) return cached.data;
    if (_inflight.has(path)) return _inflight.get(path);
  }

  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), opts.timeoutMs || 9000);
  const reqPromise = fetch(API + path, { ...opts, headers, signal: opts.signal || ac.signal })
    .then(async (res) => {
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || ('HTTP ' + res.status));
      if (method === 'GET' && ttlMs > 0) {
        _apiCache.set(path, { ts: Date.now(), data });
      }
      return data;
    })
    .finally(() => {
      clearTimeout(timer);
      _inflight.delete(path);
    });

  if (method === 'GET' && ttlMs > 0) _inflight.set(path, reqPromise);
  return reqPromise;
}

function invalidateCache(prefix) {
  for (const k of _apiCache.keys()) {
    if (!prefix || k.startsWith(prefix)) _apiCache.delete(k);
  }
}

function showLoginMsg(text, isErr = false) {
  const el = document.getElementById('loginMsg');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('hidden', 'status-err');
  if (isErr) el.classList.add('status-err');
}

function stopPoll() {
  if (STATE.pollTimer) { clearInterval(STATE.pollTimer); STATE.pollTimer = null; }
}

async function pinLoginGps() {
  if (!navigator.geolocation) return showLoginMsg('GPS not available in browser', true);
  navigator.geolocation.getCurrentPosition(async (pos) => {
    try {
      const r = await api(`/api/geo/reverse?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`);
      if (r.geo?.pincode) {
        const inp = document.getElementById('loginPinCode');
        if (inp) inp.value = r.geo.pincode;
        showLoginMsg(`📍 Pinned: ${r.geo.location_label}`);
      }
    } catch (e) { showLoginMsg(e.message, true); }
  }, () => showLoginMsg('Location denied — enter 6-digit pincode.', true));
}

async function startWhatsAppLogin() {
  const phoneRaw = (document.getElementById('loginPhone')?.value || '').replace(/\D/g, '');
  const phone = phoneRaw.length >= 10 ? phoneRaw.slice(-10) : '';
  const pincode = (document.getElementById('loginPinCode')?.value || '').replace(/\D/g, '').slice(0, 6);
  try {
    const res = await api('/api/auth/wa/init', {
      method: 'POST',
      body: JSON.stringify({ phone, pincode: pincode || undefined, source: 'oci_2027_os' }),
    });
    if (phone) {
      STATE.phone = phone;
      localStorage.setItem('supro_phone', phone);
    }
    document.getElementById('waWaitBox')?.classList.remove('hidden');
    document.getElementById('pureWaInlineStatus')?.classList.remove('hidden');
    const linkEl = document.getElementById('waDeepLinkBtn');
    const pureLinkEl = document.getElementById('pureWaFallbackLink');
    const linkLabel = res.zero_input
      ? `Open WhatsApp 1-Tap (${res.login_code || 'WIN'}) ↗`
      : 'Open WhatsApp Auto-Verify ↗';
    if (linkEl && res.wa_deep_link) { linkEl.href = res.wa_deep_link; linkEl.textContent = linkLabel; }
    if (pureLinkEl && res.wa_deep_link) { pureLinkEl.href = res.wa_deep_link; pureLinkEl.textContent = linkLabel; }

    if (res.is_whatsapp_session_active) {
      showLoginMsg(`✅ Magic Link & OTP (${res.otp}) sent to your WhatsApp!`);
    } else {
      showLoginMsg(res.zero_input
        ? '⚡ Tap Send in WhatsApp & switch back — AISOLOGY unlocks automatically!'
        : '💬 Tap Open WhatsApp & hit Send to auto-unlock.');
      if (res.wa_deep_link) window.open(res.wa_deep_link, '_blank');
    }

    const pollToken = res.token || '';
    const pollOnce = async () => {
      try {
        const q = pollToken ? `token=${encodeURIComponent(pollToken)}${phone ? `&phone=${phone}` : ''}` : `phone=${phone}`;
        const st = await api(`/api/auth/wa/status?${q}`);
        if (st.authenticated && st.token) {
          stopPoll();
          document.removeEventListener('visibilitychange', onVis);
          applyAuthenticatedSession(st);
        }
      } catch {}
    };
    const onVis = () => { if (document.visibilityState === 'visible') pollOnce(); };
    document.removeEventListener('visibilitychange', onVis);
    document.addEventListener('visibilitychange', onVis);
    stopPoll();
    STATE.pollTimer = setInterval(pollOnce, 1600);
  } catch (e) { showLoginMsg(e.message, true); }
}

async function verifyOtpLogin() {
  const phone = (document.getElementById('loginPhone')?.value || '').replace(/\D/g, '').slice(-10);
  const otp = (document.getElementById('loginOtp')?.value || '').replace(/\D/g, '');
  if (phone.length !== 10 || otp.length !== 6) return showLoginMsg('Enter mobile and 6-digit OTP', true);
  try {
    const res = await api('/api/auth/otp/verify', { method: 'POST', body: JSON.stringify({ phone, otp }) });
    stopPoll();
    applyAuthenticatedSession(res);
  } catch (e) { showLoginMsg(e.message, true); }
}

async function verifyPinLogin() {
  const phone = (document.getElementById('loginPhone')?.value || '').replace(/\D/g, '').slice(-10);
  const pin = (document.getElementById('loginPin4')?.value || '').replace(/\D/g, '');
  if (phone.length !== 10 || pin.length !== 4) return showLoginMsg('Enter mobile and 4-digit PIN', true);
  try {
    const res = await api('/api/auth/pin', { method: 'POST', body: JSON.stringify({ phone, pin }) });
    stopPoll();
    applyAuthenticatedSession(res, { skipPinLock: true });
  } catch (e) { showLoginMsg(e.message, true); }
}

function applyAuthenticatedSession(payload, opts = {}) {
  window._pendingAuthPayload = payload;
  window._suproRegistered = Boolean(payload.onboarding_completed || payload.needs_onboarding === false);
  STATE.token = payload.token || STATE.token;
  STATE.phone = payload.user?.phone || payload.user?.whatsapp || payload.profile?.phone || payload.profile?.whatsapp || STATE.phone;
  STATE.sessionProfile = payload.profile || payload.user || STATE.sessionProfile;
  STATE.hub = String(payload.effective_role_id || payload.active_hub || 'student').toLowerCase();

  if (STATE.token) localStorage.setItem('supro_jwt', STATE.token);
  if (STATE.phone) localStorage.setItem('supro_phone', STATE.phone);
  localStorage.setItem('supro_role_hub', STATE.hub);
  const pinLockOn = payload.pin_lock_enabled !== false && localStorage.getItem('supro_pin_lock_enabled') !== 'false';
  localStorage.setItem('supro_pin_lock_enabled', pinLockOn ? 'true' : 'false');

  document.body.classList.remove('is-pure-home');
  document.getElementById('pureWaInlineStatus')?.classList.add('hidden');
  const cleanUrl = new URL(window.location.href);
  if (cleanUrl.searchParams.has('token')) {
    cleanUrl.searchParams.delete('token');
    window.history.replaceState({}, '', cleanUrl.pathname + (cleanUrl.search || ''));
  }

  const isAlreadyRegistered =
    payload.onboarding_completed === true ||
    payload.needs_onboarding === false ||
    Boolean(payload.profile?.onboarding_completed || payload.profile?.onboarding_complete || payload.profile?.profile_complete);

  if (!isAlreadyRegistered && !opts.skipDrawerGate && ((payload.needs_onboarding && !sessionStorage.getItem('supro_skip_onb')) || payload.needs_pin_setup)) {
    if (typeof window.handlePostAuthTransition === 'function') {
      window.handlePostAuthTransition(payload);
      return;
    }
  }

  if (!opts.skipPinLock && opts.requirePinLock && pinLockOn && (payload.has_pin || payload.hasPin) && !sessionStorage.getItem('aisology_pin_unlocked')) {
    document.getElementById('pinLockUserMeta').textContent = `Username @${STATE.phone || 'User'} · Enter 4-digit App PIN to unlock.`;
    document.getElementById('modalPinLock')?.classList.remove('hidden');
    document.getElementById('modalLockPinInput')?.focus();
    return;
  }

  sessionStorage.setItem('aisology_pin_unlocked', '1');
  document.getElementById('modalPinLock')?.classList.add('hidden');
  window.closeAuthDrawer?.();
  document.getElementById('btnUnlockTop')?.classList.add('hidden');
  document.getElementById('btnCmdKTop')?.classList.remove('hidden');
  document.getElementById('btnAdminAlertsNav')?.classList.remove('hidden');
  document.getElementById('btnTopProfileMenu')?.classList.remove('hidden');
  document.getElementById('portalView')?.classList.add('hidden');
  document.getElementById('appView')?.classList.remove('hidden');

  if (payload?.unlocked_day) {
    _tutoState.lastUnlockedDay = Number(payload.unlocked_day || 1);
    const dEl = document.getElementById('v2DayNum');
    const tdEl = document.getElementById('testoStuDay');
    if (dEl) dEl.value = String(_tutoState.lastUnlockedDay);
    if (tdEl) tdEl.value = String(_tutoState.lastUnlockedDay);
  }
  loadAllData();
  syncPushIfGranted().catch(() => {});
  startAdminAlertPolling();
}

function toggleSetup(show) {
  if (show === false) {
    if (window._activeTileView === 'edu_settings') switchWorkspaceTileView('edu_home');
    return;
  }
  switchWorkspaceTileView('edu_settings');
}

async function logoutSession() {
  stopPoll();
  invalidateCache();
  try { if (STATE.phone) await api('/api/auth/wa/revoke', { method: 'POST', body: JSON.stringify({ phone: STATE.phone }) }); } catch {}
  localStorage.removeItem('supro_jwt');
  STATE.token = '';
  STATE.sessionProfile = null;
  document.body.classList.remove('is-edu-home');
  document.getElementById('appView')?.classList.add('hidden');
  document.getElementById('portalView')?.classList.remove('hidden');
  document.body.classList.add('is-pure-home');
  document.getElementById('btnUnlockTop')?.classList.remove('hidden');
  document.getElementById('btnCmdKTop')?.classList.add('hidden');
  document.getElementById('btnAdminAlertsNav')?.classList.add('hidden');
  document.getElementById('btnTopProfileMenu')?.classList.add('hidden');
  document.getElementById('topProfileDropdown')?.classList.add('hidden');
  document.getElementById('globalAdminAlertBar')?.classList.add('hidden');
  if (_adminAlertPollTimer) { clearInterval(_adminAlertPollTimer); _adminAlertPollTimer = null; }
  document.getElementById('btnPushNotifyModal')?.classList.add('hidden');
}

function toggleTopProfileMenu(ev) {
  ev?.stopPropagation?.();
  document.getElementById('topProfileDropdown')?.classList.toggle('hidden');
}
function closeTopProfileMenu() {
  document.getElementById('topProfileDropdown')?.classList.add('hidden');
}
window.toggleTopProfileMenu = toggleTopProfileMenu;
window.closeTopProfileMenu = closeTopProfileMenu;
if (typeof document !== 'undefined' && !window._topProfOutsideHooked) {
  window._topProfOutsideHooked = true;
  document.addEventListener('click', (e) => {
    const wrap = document.getElementById('btnTopProfileMenu');
    if (wrap && !wrap.contains(e.target)) closeTopProfileMenu();
  });
}

function isCurrentUserAdmin(h, activePhone) {
  const clean10 = String(activePhone || STATE.phone || '').replace(/\D/g, '').slice(-10);
  const p = h?.profile || STATE.sessionProfile || {};
  return Boolean(
    h?.is_admin ||
    h?.staff_authority?.is_app_admin ||
    h?.staff_authority?.is_pincode_admin ||
    String(p.role || '').toLowerCase() === 'admin' ||
    String(p.active_hub || '').toLowerCase() === 'admin' ||
    String(h?.active_hub || '').toLowerCase() === 'admin' ||
    ['6381029380', '9486335870'].includes(clean10)
  );
}

async function loadAllData() {
  const cachedIsAdmin = isCurrentUserAdmin(STATE.data || window._pendingAuthPayload, STATE.phone);
  if (cachedIsAdmin && !window._adminPreviewStudentMode) {
    switchWorkspaceTileView('role_admin');
  } else {
    switchWorkspaceTileView('edu_home');
  }

  if (!STATE.phone) {
    renderProfileState({ phone: '', profile: STATE.sessionProfile || { full_name: 'Learner' } });
    await Promise.allSettled([loadScholarshipsCatalog()]);
    return;
  }

  try {
    const hubData = await api(`/api/family/hub?phone=${encodeURIComponent(STATE.phone)}`, { cacheTtlMs: 30000 }).catch(() => null);
    if (hubData) {
      STATE.data = hubData;
      renderProfileState(hubData);
    }
    const adminActive = isCurrentUserAdmin(hubData || STATE.data, STATE.phone);
    if (adminActive && !window._adminPreviewStudentMode) {
      if (window._activeTileView !== 'role_admin') switchWorkspaceTileView('role_admin');
      await Promise.allSettled([
        loadAdminUsersCrm(),
        loadAdminHourlyStudio(),
        loadAdminBroadcastAlertsUi(true),
      ]);
      return;
    }
  } catch {}

  await Promise.allSettled([
    loadEduDashboard(),
    loadScholarshipsCatalog(),
    loadExamHubSummary(),
    loadAdminBroadcastAlertsUi(),
  ]);
}

function renderQuickPrompts() {
  const items = STATE.lang === 'ta'
    ? ['TNEA இன்ஜினியரிங் கட்-ஆஃப் & கல்லூரிகள்', 'NEET / மருத்துவ சேர்க்கை வழிகாட்டி', '10th/12th முக்கிய வினாக்கள் & படிப்பு திட்டம்', 'தமிழ்ப் புதல்வன் / புதுமைப் பெண் ₹1000']
    : ['TNEA Engineering Cutoff & Colleges', 'NEET UG Admissions & Counselling', 'Samacheer / CBSE 300×8 Study Plan', 'TN Scholarships & Fee Waivers'];
  STATE.quickPromptsList = items;
  const el = document.getElementById('quickPrompts');
  if (el) {
    el.innerHTML = items.map((q, idx) =>
      `<button class="badge" style="cursor:pointer;" onclick="sendChat(STATE.quickPromptsList[${idx}])">✨ ${esc(q)}</button>`
    ).join('');
  }
}

function renderProfileState(h) {
  const profile = h.profile || {};
  const geo = h.geo;
  const hasPin = Boolean(geo?.pincode);
  const hasGem = Boolean(h.setup_status?.has_gemini_key || profile.gemini_api_key);
  const activePhone = h.phone || STATE.phone;
  const pinLockOn = h.pin_lock_enabled !== false && profile.pin_lock_enabled !== false && localStorage.getItem('supro_pin_lock_enabled') !== 'false';
  const displayName = profile.full_name || h.family?.family_name || 'Aisology Learner';

  if (document.getElementById('uName')) document.getElementById('uName').textContent = displayName;
  if (profile.full_name && !/^User\s+\d+$/i.test(profile.full_name) && document.getElementById('setupName')) {
    document.getElementById('setupName').value = profile.full_name;
  }
  if (document.getElementById('setupUsernameKey')) {
    document.getElementById('setupUsernameKey').textContent = activePhone ? `@${activePhone} (+91 ${activePhone})` : 'WhatsApp Linked';
  }
  if (document.getElementById('setupFullAddress')) {
    document.getElementById('setupFullAddress').value = profile.full_address || profile.location || geo?.full_address || geo?.location_label || '';
  }
  if (document.getElementById('togglePinLockChk')) document.getElementById('togglePinLockChk').checked = pinLockOn;
  if (document.getElementById('pinLockStatusText')) {
    document.getElementById('pinLockStatusText').textContent = `App PIN Lock: ${pinLockOn ? 'Enabled (ON)' : 'Disabled (OFF)'}`;
  }
  if (document.getElementById('setupAppPin')) {
    document.getElementById('setupAppPin').placeholder = (h.has_pin || profile.pin_hash) ? 'New 4-digit PIN' : 'Set 4-digit PIN';
  }
  if (document.getElementById('uAvatar')) document.getElementById('uAvatar').src = profile.avatar_url || 'https://cdn.aisology.win/logo.png';
  if (document.getElementById('dashProfileAvatar')) document.getElementById('dashProfileAvatar').src = profile.avatar_url || 'https://cdn.aisology.win/logo.png';
  if (document.getElementById('topNavAvatar')) document.getElementById('topNavAvatar').src = profile.avatar_url || 'https://cdn.aisology.win/logo.png';
  if (document.getElementById('topNavName')) document.getElementById('topNavName').textContent = displayName.split(' ')[0] || 'Account';
  if (document.getElementById('topDropFullName')) document.getElementById('topDropFullName').textContent = displayName;
  if (document.getElementById('dashProfileName')) document.getElementById('dashProfileName').textContent = displayName;
  if (document.getElementById('railAvatar')) document.getElementById('railAvatar').src = profile.avatar_url || 'https://cdn.aisology.win/logo.png';
  if (document.getElementById('railUserName')) document.getElementById('railUserName').textContent = displayName;
  const metaLocation = hasPin ? `📍 ${geo.district || ''} (${geo.pincode})` : (profile.full_address || profile.location || 'Tamil Nadu, India');
  const metaJoined = [activePhone ? `@${activePhone}` : null, metaLocation].filter(Boolean).join(' · ');
  if (document.getElementById('dashProfileMeta')) {
    document.getElementById('dashProfileMeta').textContent = metaJoined;
  }
  if (document.getElementById('topDropMeta')) {
    document.getElementById('topDropMeta').textContent = metaJoined;
  }
  const clean10Phone = String(activePhone || '').replace(/\D/g, '').slice(-10);
  const tgHelp = document.getElementById('dashTgHelperBtn');
  if (tgHelp) {
    tgHelp.href = clean10Phone.length === 10
      ? `https://t.me/Aishleetech_bot?start=link_${clean10Phone}`
      : 'https://t.me/Aishleetech_bot';
  }
  if (document.getElementById('railUserGeo')) {
    document.getElementById('railUserGeo').textContent = hasPin ? `📍 ${geo.district || ''} (${geo.pincode})` : 'The Study of Super-Intelligence';
  }
  if (document.getElementById('uPhoneBadge')) {
    document.getElementById('uPhoneBadge').textContent = activePhone ? `👤 @${activePhone}` : '✈️ Telegram Student';
  }
  if (document.getElementById('uFamilyScore')) {
    document.getElementById('uFamilyScore').textContent = hasGem ? 'Dual AI Active' : 'AI Tutor Active';
  }
  document.getElementById('aiGeminiBanner')?.classList.toggle('hidden', hasGem);
  if (hasPin) {
    if (document.getElementById('hubPincode')) document.getElementById('hubPincode').value = geo.pincode;
    if (document.getElementById('uGeoLabel')) {
      document.getElementById('uGeoLabel').textContent = `📍 ${geo.full_address || geo.location_label || `${geo.district} - ${geo.pincode}`}`;
    }
    if (document.getElementById('aiContextBadge')) document.getElementById('aiContextBadge').textContent = `📍 ${geo.district} (${geo.pincode})`;
  }
  if (document.getElementById('setupStatusBadge')) {
    document.getElementById('setupStatusBadge').textContent = (hasPin && hasGem) ? '✅ Profile & Gemini Ready' : (hasPin ? '⚡ Profile Saved' : 'Setup Ready');
  }
  if (h.registered || h.onboarding_completed) window._suproRegistered = true;

  const isAdmin = isCurrentUserAdmin(h, activePhone);
  document.getElementById('tab-admin')?.classList.toggle('hidden', !isAdmin);
  document.getElementById('dashAdminBtn')?.classList.toggle('hidden', !isAdmin);

  const curMode = (isAdmin && !window._adminPreviewStudentMode)
    ? 'admin'
    : (isAdmin && window._adminPreviewStudentMode)
      ? 'student'
      : String(h.effective_role_id || h.active_hub || STATE.hub || 'student').toLowerCase();
  window._activeModeId = curMode;
  renderRoleBasedHomeLayout(curMode, isAdmin);
  refreshDashboardLanguageLabels();
  if (typeof window.applyPortalLanguageCopy === 'function') window.applyPortalLanguageCopy();
}

function renderRoleBasedHomeLayout(curMode, isAdmin = false) {
  const mode = String(curMode || 'student').toLowerCase();
  const isStudent = mode === 'student';
  const journeyStrip = document.getElementById('dashActiveJourneyStrip');
  const pulseStrip = document.getElementById('dashPulseStrip');
  const focusCard = document.getElementById('dashRoleFocusCard');
  const focusTitle = document.getElementById('dashRoleFocusTitle');
  const focusSub = document.getElementById('dashRoleFocusSub');
  const focusActions = document.getElementById('dashRoleFocusActions');
  const modePill = document.getElementById('dashProfileMode');
  const secHead = document.getElementById('dashRoleSectionHeading');
  const adminBackBtn = document.getElementById('dashAdminPreviewBackBtn');

  const roleLabels = {
    admin: '🛡️ Admin CRM',
    parent: '👪 Parent Tracker',
    educator: '📘 Teacher Studio',
    counselor: '🧭 Guidance Desk',
    student: '🎓 Student',
  };
  if (modePill) modePill.textContent = roleLabels[mode] || roleLabels.student;
  if (adminBackBtn) adminBackBtn.classList.toggle('hidden', !(isAdmin && window._adminPreviewStudentMode));

  if (journeyStrip) journeyStrip.classList.toggle('hidden', !isStudent);
  if (pulseStrip) pulseStrip.classList.remove('hidden');

  if (focusCard) {
    if (isStudent) {
      focusCard.classList.add('hidden');
    } else {
      focusCard.classList.remove('hidden');
      if (mode === 'parent') {
        if (focusTitle) focusTitle.textContent = '👪 Parent Tracker & Weekly Progress Report';
        if (focusSub) focusSub.textContent = 'Monitor child daily study hours, test accuracy & share Sunday reports via ₹0 Telegram or WhatsApp.';
        if (focusActions) {
          focusActions.innerHTML = `
            <button type="button" class="btn btn-wa" style="padding:6px 11px;font-size:11.5px;" onclick="switchWorkspaceTileView('edu_analytics');loadParentWeeklyReportUi()">📊 Weekly Child Report</button>
            <button type="button" class="btn btn-blue" style="padding:6px 11px;font-size:11.5px;" onclick="switchWorkspaceTileView('edu_analytics');sendParentWeeklyTelegramUi()">✈️ Send Telegram</button>
            <button type="button" class="btn btn-soft" style="padding:6px 11px;font-size:11.5px;" onclick="switchWorkspaceTileView('edu_scholarships')">🏅 Scholarships</button>`;
        }
      } else if (mode === 'educator') {
        if (focusTitle) focusTitle.textContent = '📘 Educator & Coach Studio';
        if (focusSub) focusSub.textContent = 'Evaluate handwritten/OMR sheets with AI rubric, review 365×8 lessons & test students.';
        if (focusActions) {
          focusActions.innerHTML = `
            <button type="button" class="btn btn-wa" style="padding:6px 11px;font-size:11.5px;" onclick="switchWorkspaceTileView('edu_mains')">✍️ Mains &amp; OMR Grader</button>
            <button type="button" class="btn btn-blue" style="padding:6px 11px;font-size:11.5px;" onclick="switchWorkspaceTileView('edu_lessons');load300x8Schedule()">📚 365×8 Lessons</button>
            <button type="button" class="btn btn-soft" style="padding:6px 11px;font-size:11.5px;" onclick="switchWorkspaceTileView('edu_mock')">📝 TestO CBT</button>`;
        }
      } else if (mode === 'counselor') {
        if (focusTitle) focusTitle.textContent = '🧭 Admissions & Career Consultancy Desk';
        if (focusSub) focusSub.textContent = 'Predict TNEA, NEET & TNPSC cutoffs, scholarship waivers & guide college admissions.';
        if (focusActions) {
          focusActions.innerHTML = `
            <button type="button" class="btn btn-wa" style="padding:6px 11px;font-size:11.5px;" onclick="switchWorkspaceTileView('edu_analytics')">🎓 Cutoff Calculator</button>
            <button type="button" class="btn btn-blue" style="padding:6px 11px;font-size:11.5px;" onclick="switchWorkspaceTileView('edu_scholarships')">🏅 Scholarships Desk</button>
            <button type="button" class="btn btn-soft" style="padding:6px 11px;font-size:11.5px;" onclick="switchWorkspaceTileView('edu_doubts')">🧰 SIA Advisor</button>`;
        }
      }
    }
  }

  const cardSpecsByRole = {
    parent: [
      { theme: 'ais-theme-sky', img: '/assets/visuals/vis_ecosystem_journey.jpg', ico: '📊', title: 'Child Progress & Reports', sub: 'Weekly Report, Daily Study & Marks', fn: () => { switchWorkspaceTileView('edu_analytics'); loadParentWeeklyReportUi?.(); } },
      { theme: 'ais-theme-emerald', img: '/assets/visuals/vis_tuto_study.jpg', ico: '📚', title: 'TutO Daily Study', sub: 'See Your Child Daily 8-Hour Lessons', fn: () => { switchWorkspaceTileView('edu_lessons'); load300x8Schedule(); } },
      { theme: 'ais-theme-amber', img: '/assets/visuals/vis_admito_pathways.jpg', ico: '🎓', title: 'AdmitO Admission Guide', sub: 'Best Schools (CBSE/IB), Colleges, SWOT & Abroad', fn: () => switchWorkspaceTileView('edu_admito') },
      { theme: 'ais-theme-purple', img: '/assets/visuals/vis_sia_helper.jpg', ico: '🤖', title: 'SIA AI Helper', sub: 'Ask Doubts, News, Letters & Milk/Flower', fn: () => switchWorkspaceTileView('edu_doubts') },
    ],
    educator: [
      { theme: 'ais-theme-sky', img: '/assets/visuals/vis_testo_exam.jpg', ico: '✍️', title: 'Check Answer Sheets & OMR', sub: 'Grade Written Sheets & Bubble OMR Fast', fn: () => switchWorkspaceTileView('edu_mains') },
      { theme: 'ais-theme-emerald', img: '/assets/visuals/vis_tuto_study.jpg', ico: '📚', title: 'TutO Daily Study', sub: 'Course-Wise Teaching Plans & Videos', fn: () => { switchWorkspaceTileView('edu_lessons'); load300x8Schedule(); } },
      { theme: 'ais-theme-purple', img: '/assets/visuals/vis_testo_exam.jpg', ico: '📝', title: 'TestO Mock Tests', sub: 'Online Tests, Series & Student Ranks', fn: () => switchWorkspaceTileView('edu_mock') },
      { theme: 'ais-theme-amber', img: '/assets/visuals/vis_admito_pathways.jpg', ico: '🎓', title: 'AdmitO Admission Guide', sub: 'Student SWOT, Colleges & Video Guidance', fn: () => switchWorkspaceTileView('edu_admito') },
    ],
    counselor: [
      { theme: 'ais-theme-amber', img: '/assets/visuals/vis_admito_pathways.jpg', ico: '🎓', title: 'AdmitO Admission Guide', sub: 'School, UG/PG, SWOT & Recorded Videos', fn: () => switchWorkspaceTileView('edu_admito') },
      { theme: 'ais-theme-emerald', img: '/assets/visuals/vis_ecosystem_journey.jpg', ico: '🏅', title: 'Free Govt Scholarships', sub: 'Tamil Pudhalvan, Pudhumai Penn & Fee Aid', fn: () => switchWorkspaceTileView('edu_scholarships') },
      { theme: 'ais-theme-sky', img: '/assets/visuals/vis_testo_exam.jpg', ico: '📊', title: 'Marks & College Cutoffs', sub: 'TNEA, NEET & Exam Rank Checker', fn: () => switchWorkspaceTileView('edu_analytics') },
      { theme: 'ais-theme-purple', img: '/assets/visuals/vis_sia_helper.jpg', ico: '🤖', title: 'SIA AI Helper', sub: 'Tamil/English Letters, PDF & Counseling', fn: () => switchWorkspaceTileView('edu_doubts') },
    ],
    student: [
      { theme: 'ais-theme-emerald', img: '/assets/visuals/vis_tuto_study.jpg', ico: '📚', title: 'TutO Daily Study', sub: 'LKG–12, College & Exam Videos', fn: () => { switchWorkspaceTileView('edu_lessons'); load300x8Schedule(); } },
      { theme: 'ais-theme-sky', img: '/assets/visuals/vis_testo_exam.jpg', ico: '📝', title: 'TestO Mock Tests', sub: 'Daily Tests: School, NEET, JEE & TNPSC', fn: () => switchWorkspaceTileView('edu_mock') },
      { theme: 'ais-theme-purple', img: '/assets/visuals/vis_sia_helper.jpg', ico: '🤖', title: 'SIA AI Helper', sub: 'Ask Doubts, News, Letters & Milk/Flower', fn: () => switchWorkspaceTileView('edu_doubts') },
      { theme: 'ais-theme-amber', img: '/assets/visuals/vis_admito_pathways.jpg', ico: '🎓', title: 'AdmitO Admission Guide', sub: 'Courses (CA, Law, Film, Fashion, ITI, Diploma), Schools & PG', fn: () => switchWorkspaceTileView('edu_admito') },
    ],
  };
  const specs = cardSpecsByRole[mode] || cardSpecsByRole.student;
  if (secHead) {
    secHead.textContent = mode === 'parent'
      ? 'Parent Home · Check Child Study & School/College Guide'
      : mode === 'educator'
        ? 'Teacher Desk · Teach, Check Sheets & Guide Students'
        : mode === 'counselor'
          ? 'Guidance Desk · Admissions, SWOT & Scholarships'
          : 'Study, Mock Tests, AI Help & Admission Guide';
  }
  specs.forEach((sp, idx) => {
    const card = document.getElementById(`dashSectionCard${idx}`);
    const imgEl = document.getElementById(`dashSectionImg${idx}`);
    const icoEl = document.getElementById(`dashSectionIcon${idx}`);
    const tEl = document.getElementById(`dashSectionTitle${idx}`);
    const sEl = document.getElementById(`dashSectionSub${idx}`);
    if (card && sp.theme) {
      card.classList.remove('ais-theme-emerald', 'ais-theme-sky', 'ais-theme-purple', 'ais-theme-amber');
      card.classList.add('ais-mod-card', sp.theme);
    }
    if (imgEl && sp.img) {
      imgEl.src = sp.img;
      imgEl.alt = sp.title;
    }
    if (icoEl) icoEl.textContent = sp.ico;
    if (tEl) tEl.textContent = sp.title;
    if (sEl) sEl.textContent = sp.sub;
    if (card) card.onclick = sp.fn;
  });
}

window.applyModeSwitchResult = function (res) {
  const nextRole = res?.effective_role_id || res?.role_id || 'student';
  STATE.hub = nextRole;
  localStorage.setItem('supro_role_hub', nextRole);
  invalidateCache();
  if (STATE.phone) loadAllData();
  window.suproToast?.(`Switched to ${nextRole.toUpperCase()} Dashboard!`);
};

window.setWorkspaceRoleMode = async function (hubId) {
  if (STATE.phone && hubId !== 'admin' && typeof window.selectRegisteredMode === 'function') {
    await window.selectRegisteredMode(hubId, false);
    return;
  }
  STATE.hub = hubId;
  localStorage.setItem('supro_role_hub', hubId);
  switchWorkspaceTileView(hubId === 'admin' ? 'role_admin' : 'edu_home');
};

const EDU_VIEW_DOM = {
  edu_home: 'viewEduHome',
  edu_feed: 'viewEduFeed',
  edu_lessons: 'viewEduLessons',
  edu_mock: 'viewEduMock',
  edu_mains: 'viewEduMains',
  edu_doubts: 'viewEduDoubts',
  edu_admito: 'viewEduAdmito',
  edu_analytics: 'viewEduAnalytics',
  edu_vault: 'viewEduVault',
  edu_scholarships: 'viewEduScholarships',
  edu_settings: 'viewEduSettings',
  role_admin: 'panel-admin',
};

function switchWorkspaceTileView(viewKey) {
  const target = EDU_VIEW_DOM[viewKey] ? viewKey : 'edu_home';
  window._activeTileView = target;
  document.body.classList.toggle('is-edu-home', target === 'edu_home');
  if (target !== 'edu_settings' && target !== 'role_admin') {
    localStorage.setItem('aisology_last_edu_tile', target);
  }
  Object.entries(EDU_VIEW_DOM).forEach(([k, domId]) => {
    document.getElementById(domId)?.classList.toggle('hidden', k !== target);
  });
  const backBar = document.getElementById('eduInnerBackBar');
  if (backBar) {
    backBar.classList.toggle('hidden', target === 'edu_home');
    backBar.style.display = target === 'edu_home' ? 'none' : 'flex';
  }
  document.querySelectorAll('.tile-nav-btn[data-tile-view]').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tile-view') === target);
  });

  if (target === 'edu_lessons') load300x8Schedule();
  if (target === 'role_admin') {
    window._adminPreviewStudentMode = false;
    loadAdminUsersCrm();
    if (_admSubTab === 'testo') loadAdminTestoStudio();
    else if (_admSubTab === 'series') loadAdminSeriesManager();
    else if (_admSubTab === 'media') loadAdminMediaResourcesList();
    else if (_admSubTab === 'alerts') loadAdminBroadcastAlertsUi(true);
    else if (_admSubTab === 'tuto') loadAdminHourlyStudio();
  }
  if (target === 'edu_settings' && STATE.phone) loadTelegramAlertSettingsUi();
  if (target === 'edu_feed') loadCurrentAffairsFeed();
  if (target === 'edu_mock') {
    initTestoSelectors();
    loadTestoDailyCbtSchedule(true);
  }
  if (target === 'edu_mains') loadMainsHistory();
  if (target === 'edu_analytics' && STATE.phone) loadPsychometricStats();
  if (target === 'edu_vault' && STATE.phone) loadRevisionDueQueue();
  if ((target === 'edu_home' || target === 'edu_analytics' || target === 'edu_vault' || target === 'edu_doubts' || target === 'edu_scholarships') && STATE.phone) {
    loadEduDashboard();
  }
  if (target === 'edu_doubts') window.initSiaToolboxUi?.();
  if (target === 'edu_admito') window.initAdmitoCenterUi?.();
}
window.switchWorkspaceTileView = switchWorkspaceTileView;

async function saveQuickSetup(useCoords, lat, lng) {
  const fullName = document.getElementById('setupName')?.value?.trim() || '';
  const pincode = (document.getElementById('hubPincode')?.value || '').replace(/\D/g, '').slice(0, 6);
  const fullAddress = document.getElementById('setupFullAddress')?.value?.trim() || '';
  const geminiKey = document.getElementById('setupGeminiKey')?.value?.trim() || '';
  try {
    invalidateCache('/api/family/hub');
    const res = await api('/api/family/quick-setup', {
      method: 'POST',
      body: JSON.stringify({
        phone: STATE.phone,
        full_name: fullName || undefined,
        pincode: pincode.length === 6 ? pincode : undefined,
        latitude: useCoords ? lat : undefined,
        longitude: useCoords ? lng : undefined,
        full_address: useCoords ? undefined : (fullAddress || undefined),
        hub_category: 'student',
        gemini_api_key: geminiKey || undefined,
      }),
    });
    STATE.data = res;
    renderProfileState(res);
    (window.suproToast || window.alert)('✅ Profile saved!');
  } catch (e) { (window.suproToast || window.alert)(e.message); }
}

async function uploadWorkspacePhoto(inp) {
  const file = inp?.files?.[0];
  if (!file || !STATE.phone) return;
  try {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('phone', STATE.phone);
    const r = await fetch(`${API}/api/profile/photo`, { method: 'POST', body: fd });
    const d = await r.json();
    if (!r.ok || !d.avatar_url) throw new Error(d.error || 'Upload failed');
    if (document.getElementById('uAvatar')) document.getElementById('uAvatar').src = d.avatar_url;
    if (document.getElementById('railAvatar')) document.getElementById('railAvatar').src = d.avatar_url;
    (window.suproToast || window.alert)('✅ Profile photo updated!');
  } catch (e) { (window.suproToast || window.alert)(e.message); }
}

async function toggleAppPinLock(enabled) {
  if (!STATE.phone) return;
  localStorage.setItem('supro_pin_lock_enabled', enabled ? 'true' : 'false');
  try {
    await api('/api/auth/pin/lock', {
      method: 'POST',
      body: JSON.stringify({ phone: STATE.phone, pin_lock_enabled: Boolean(enabled) }),
    });
    if (document.getElementById('pinLockStatusText')) {
      document.getElementById('pinLockStatusText').textContent = `App PIN Lock: ${enabled ? 'Enabled (ON)' : 'Disabled (OFF)'}`;
    }
    (window.suproToast || window.alert)(enabled ? '🔒 App PIN Lock enabled' : '🔓 App PIN Lock turned off');
  } catch (e) { (window.suproToast || window.alert)(e.message); }
}

function openPinLockModal() {
  sessionStorage.removeItem('aisology_pin_unlocked');
  document.getElementById('pinLockUserMeta').textContent = `Username @${STATE.phone || 'User'} · Enter 4-digit App PIN to unlock.`;
  document.getElementById('modalLockPinInput').value = '';
  document.getElementById('modalLockMsg')?.classList.add('hidden');
  document.getElementById('modalPinLock')?.classList.remove('hidden');
  document.getElementById('modalLockPinInput')?.focus();
}

async function unlockWithAppPin() {
  const pin = (document.getElementById('modalLockPinInput')?.value || '').replace(/\D/g, '');
  const msgEl = document.getElementById('modalLockMsg');
  if (pin.length !== 4) {
    if (msgEl) { msgEl.textContent = 'Enter 4-digit PIN'; msgEl.classList.remove('hidden'); }
    return;
  }
  try {
    const res = await api('/api/auth/pin', { method: 'POST', body: JSON.stringify({ phone: STATE.phone, pin }) });
    sessionStorage.setItem('aisology_pin_unlocked', '1');
    document.getElementById('modalPinLock')?.classList.add('hidden');
    applyAuthenticatedSession(res, { skipPinLock: true, skipDrawerGate: true });
  } catch (e) {
    if (msgEl) { msgEl.textContent = e.message || 'Invalid PIN'; msgEl.classList.remove('hidden'); }
  }
}

async function requestPinEditWhatsAppOtp() {
  if (!STATE.phone) return;
  try {
    const res = await api('/api/auth/pin/otp/request', {
      method: 'POST',
      body: JSON.stringify({ phone: STATE.phone }),
    });
    document.getElementById('pinOtpVerifyBox')?.classList.remove('hidden');
    document.getElementById('pinEditUnlockedBox')?.classList.add('hidden');
    const link = document.getElementById('pinOtpWaLink');
    if (link && res.wa_deep_link) { link.href = res.wa_deep_link; link.classList.remove('hidden'); }
    document.getElementById('pinOtpStatusNote').textContent = res.otp_sent_direct
      ? `✅ 6-digit OTP sent to WhatsApp (+91 ${STATE.phone}).`
      : `📱 Enter 6-digit OTP or open WhatsApp (+91 63810 29380).`;
  } catch (e) { (window.suproToast || window.alert)(e.message); }
}

async function verifyPinEditWhatsAppOtp() {
  const otp = (document.getElementById('secWaOtpInput')?.value || '').replace(/\D/g, '');
  if (otp.length !== 6) return (window.suproToast || window.alert)('Enter 6-digit WhatsApp OTP');
  try {
    const res = await api('/api/auth/pin/otp/verify', {
      method: 'POST',
      body: JSON.stringify({ phone: STATE.phone, otp }),
    });
    activePinSecurityTicket = res.security_ticket || '';
    document.getElementById('pinOtpVerifyBox')?.classList.add('hidden');
    document.getElementById('pinEditUnlockedBox')?.classList.remove('hidden');
    document.getElementById('pinViewMetaBadge').textContent =
      `Verified @${res.username || STATE.phone} · PIN: ${res.has_pin ? 'Configured' : 'Not Set'}`;
  } catch (e) { (window.suproToast || window.alert)(e.message); }
}

async function saveNewPinWithOtpTicket() {
  const new_pin = (document.getElementById('setupAppPin')?.value || '').replace(/\D/g, '');
  const confirm_pin = (document.getElementById('setupAppPinConfirm')?.value || '').replace(/\D/g, '');
  const lockEnabled = document.getElementById('togglePinLockChk')?.checked !== false;
  if (new_pin.length !== 4 || new_pin !== confirm_pin) {
    return (window.suproToast || window.alert)('Enter matching 4-digit new PINs');
  }
  try {
    await api('/api/auth/pin/otp/update', {
      method: 'POST',
      body: JSON.stringify({
        phone: STATE.phone,
        security_ticket: activePinSecurityTicket,
        new_pin,
        confirm_pin,
        pin_lock_enabled: lockEnabled,
      }),
    });
    document.getElementById('setupAppPin').value = '';
    document.getElementById('setupAppPinConfirm').value = '';
    document.getElementById('pinEditUnlockedBox')?.classList.add('hidden');
    activePinSecurityTicket = '';
    (window.suproToast || window.alert)('✅ App PIN updated!');
  } catch (e) { (window.suproToast || window.alert)(e.message); }
}

function pinAppGps() {
  if (!navigator.geolocation) return (window.suproToast || window.alert)('GPS not available');
  navigator.geolocation.getCurrentPosition(
    (pos) => saveQuickSetup(true, pos.coords.latitude, pos.coords.longitude),
    () => (window.suproToast || window.alert)('Location denied — enter 6-digit Pincode.')
  );
}

async function loadScholarshipsCatalog() {
  try {
    const schol = await api('/api/student/scholarships', { cacheTtlMs: 300000 });
    window._cachedCatalogScholarships = schol.scholarships || [];
    window._renderScholarshipsWithState?.();
  } catch {}
}

function getSelectedTutoTrack() {
  return document.getElementById('v2DayTrack')?.value || document.getElementById('exLevelSel')?.value || 'class_10';
}

function getSelectedTutoBoard() {
  return document.getElementById('v2DayBoard')?.value || document.getElementById('exBoardSel')?.value || 'TNSB';
}

function toggleAddFamilyLearnerDrawer(forceOpen) {
  const box = document.getElementById('tutoAddLearnerDrawer');
  if (!box) return;
  if (typeof forceOpen === 'boolean') {
    box.classList.toggle('hidden', !forceOpen);
  } else {
    box.classList.toggle('hidden');
  }
}

async function saveNewFamilyLearnerUi() {
  if (!STATE.phone) return (window.suproToast || window.alert)('Sign in first');
  const learnerName = (document.getElementById('newLearnerName')?.value || '').trim();
  const trackKey = document.getElementById('newLearnerTrack')?.value || 'lkg';
  const schoolBoard = document.getElementById('newLearnerBoard')?.value || 'TNSB';
  const examTerm = document.getElementById('newLearnerTerm')?.value || 'auto';
  if (!learnerName) return (window.suproToast || window.alert)('Enter child / learner name (e.g. Kavya)');
  try {
    invalidateCache('/api/edu/');
    invalidateCache('/api/360/education/');
    const res = await api('/api/edu/family-learners', {
      method: 'POST',
      body: JSON.stringify({
        phone: STATE.phone,
        learner_name: learnerName,
        track_key: trackKey,
        school_board: schoolBoard,
        exam_term: examTerm,
        set_active: true,
      }),
    });
    _tutoState.learnerKey = res.active_learner_key || 'primary';
    _tutoState.term = examTerm === 'auto' ? '' : examTerm;
    localStorage.setItem('supro_active_learner_key', _tutoState.learnerKey);
    if (document.getElementById('newLearnerName')) document.getElementById('newLearnerName').value = '';
    if (document.getElementById('v2DayTrack')) document.getElementById('v2DayTrack').value = trackKey;
    if (document.getElementById('v2DayBoard')) document.getElementById('v2DayBoard').value = schoolBoard;
    _calWindowStart = 1;
    toggleAddFamilyLearnerDrawer(false);
    (window.suproToast || window.alert)(`✅ Added ${learnerName} (${trackKey.toUpperCase()} · ${schoolBoard})`);
    await load300x8Schedule(1);
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

async function switchFamilyLearnerUi(learnerKey) {
  if (!STATE.phone || !learnerKey) return;
  try {
    invalidateCache('/api/edu/');
    invalidateCache('/api/360/education/');
    const res = await api('/api/edu/family-learners/switch', {
      method: 'POST',
      body: JSON.stringify({ phone: STATE.phone, learner_key: learnerKey }),
    });
    _tutoState.learnerKey = res.active_learner_key || learnerKey;
    localStorage.setItem('supro_active_learner_key', _tutoState.learnerKey);
    const matched = (res.learners || []).find((l) => l.learner_key === _tutoState.learnerKey);
    if (matched) {
      if (document.getElementById('v2DayTrack')) document.getElementById('v2DayTrack').value = matched.track_key || 'class_10';
      if (document.getElementById('v2DayBoard')) document.getElementById('v2DayBoard').value = matched.school_board || 'TNSB';
      if (document.getElementById('testoTrackSel')) document.getElementById('testoTrackSel').value = matched.track_key || 'class_10';
      if (document.getElementById('testoBoardSel')) document.getElementById('testoBoardSel').value = matched.school_board || 'TNSB';
      _tutoState.term = matched.exam_term && matched.exam_term !== 'auto' ? matched.exam_term : '';
      const unlockDay = Math.max(1, Number(matched.unlocked_day || 1));
      if (document.getElementById('testoStuDay')) document.getElementById('testoStuDay').value = String(unlockDay);
      _calWindowStart = Math.floor((unlockDay - 1) / 30) * 30 + 1;
      if (window._activeTileView === 'edu_home') {
        await loadEduDashboard();
        return;
      }
      if (window._activeTileView === 'edu_mock') {
        await loadTestoDailyCbtSchedule();
      } else {
        await load300x8Schedule(unlockDay);
      }
      return;
    }
    if (window._activeTileView === 'edu_mock') await loadTestoDailyCbtSchedule();
    else await load300x8Schedule();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

async function deleteFamilyLearnerUi(learnerKey) {
  if (!STATE.phone || !learnerKey || learnerKey === 'primary') return;
  try {
    invalidateCache('/api/edu/');
    invalidateCache('/api/360/education/');
    const res = await api(`/api/edu/family-learners/${encodeURIComponent(learnerKey)}?phone=${encodeURIComponent(STATE.phone)}`, {
      method: 'DELETE',
    });
    _tutoState.learnerKey = res.active_learner_key || 'primary';
    localStorage.setItem('supro_active_learner_key', _tutoState.learnerKey);
    const active = (res.learners || []).find((l) => l.learner_key === _tutoState.learnerKey);
    if (active && document.getElementById('v2DayTrack')) document.getElementById('v2DayTrack').value = active.track_key;
    if (active && document.getElementById('v2DayBoard')) document.getElementById('v2DayBoard').value = active.school_board;
    if (active && document.getElementById('testoTrackSel')) document.getElementById('testoTrackSel').value = active.track_key;
    if (active && document.getElementById('testoBoardSel')) document.getElementById('testoBoardSel').value = active.school_board;
    if (window._activeTileView === 'edu_mock') await loadTestoDailyCbtSchedule();
    else await load300x8Schedule(active?.unlocked_day || 1);
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

function renderTutoFamilyBar(learners, activeKey, tpl) {
  const active = (learners || []).find((l) => l.learner_key === activeKey) || learners?.[0];
  const badgeText = active
    ? `${active.learner_name || 'Primary'} · ${tpl?.label || active.track_key} · Day ${active.unlocked_day || 1}/365`
    : 'Primary · Class 10';
  ['tutoActiveLearnerBadge', 'testoActiveLearnerBadge'].forEach((id) => {
    const bEl = document.getElementById(id);
    if (bEl && active) bEl.textContent = badgeText;
  });

  const chipsHtml = (learners || []).map((l) => {
    const isAct = l.learner_key === activeKey;
    const activeStyle = isAct
      ? 'background:rgba(16,185,129,0.22);border-color:var(--brand);color:#fff;font-weight:700;'
      : 'opacity:0.85;';
    const delBtn = l.learner_key !== 'primary'
      ? `<span style="margin-left:6px;color:#fda4af;font-weight:700;" title="Remove learner" onclick="event.stopPropagation();deleteFamilyLearnerUi('${esc(l.learner_key)}')">×</span>`
      : '';
    return `<button type="button" class="chip-btn" style="padding:6px 11px;font-size:12px;${activeStyle}" onclick="switchFamilyLearnerUi('${esc(l.learner_key)}')">` +
      `${l.learner_key === 'primary' ? '👤' : '🎓'} ${esc(l.learner_name)} · ${esc(String(l.track_key || '').toUpperCase())} (${esc(l.school_board || 'TNSB')}) · D${Number(l.unlocked_day || 1)}${delBtn}</button>`;
  }).join('');

  const tutoRow = document.getElementById('tutoFamilyLearnersRow');
  if (tutoRow) {
    tutoRow.innerHTML = chipsHtml || '<p class="sub">Primary learner active. Use "+ Add Learner / Child" to toggle multiple family profiles.</p>';
  }
  const testoRow = document.getElementById('testoFamilyLearnersRow');
  if (testoRow) {
    testoRow.innerHTML = (chipsHtml || '<span class="sub">Primary profile active</span>') +
      `<button type="button" class="chip-btn" style="padding:5px 10px;font-size:11.5px;border-color:rgba(56,189,248,.45);color:#7dd3fc;" onclick="switchWorkspaceTileView('edu_lessons');toggleAddFamilyLearnerDrawer(true)">+ Manage / Add Profile</button>`;
  }
}

function renderAdaptiveTutOTemplate(tpl) {
  const isTa = STATE.lang === 'ta';
  const heading = document.getElementById('tutoTemplateHeading');
  if (heading && tpl) {
    heading.textContent = isTa
      ? `🎯 ${tpl.label} · 365×8 பாடத்திட்ட அமைப்பு`
      : `🎯 ${tpl.label} · Adaptive Syllabus & 365×8 Blueprint`;
  }
  const trackBadge = document.getElementById('examTrackBadge');
  if (trackBadge && tpl) {
    trackBadge.textContent = `${tpl.portal_tag || tpl.school_board} • ${tpl.active_term?.label || '365-Day Plan'}`;
  }

  const boardSel = document.getElementById('v2DayBoard');
  if (boardSel && tpl?.supported_boards?.length) {
    const canChooseBoard = tpl.supported_boards.length > 1;
    boardSel.disabled = !canChooseBoard;
    boardSel.title = canChooseBoard ? 'Select Board (TNSB / CBSE / INTL)' : 'National / Standard Exam Blueprint';
    if (!tpl.supported_boards.includes(boardSel.value)) {
      boardSel.value = tpl.school_board || tpl.supported_boards[0];
    }
  }

  const termSel = document.getElementById('v2DayTerm');
  if (termSel && Array.isArray(tpl?.term_options)) {
    const curVal = tpl.active_term?.key || _tutoState.term || tpl.term_options[0]?.key || '';
    termSel.innerHTML = tpl.term_options.map((t) =>
      `<option value="${esc(t.key)}" ${t.key === curVal ? 'selected' : ''}>${esc(isTa && t.label_ta ? t.label_ta : t.label)} (D${t.start_day}–${t.end_day})</option>`
    ).join('');
  }

  const box = document.getElementById('tutoAdaptiveTemplateBox');
  if (!box || !tpl) return;
  const pat = tpl.exam_pattern || {};
  const termTabs = (tpl.term_options || []).map((t) => {
    const isAct = t.key === tpl.active_term?.key;
    return `<button type="button" class="chip-btn" style="padding:5px 10px;font-size:11.5px;${isAct ? 'background:rgba(56,189,248,0.22);border-color:#38bdf8;color:#fff;font-weight:700;' : ''}" onclick="jumpToTermStartDay('${esc(t.key)}', ${Number(t.start_day)})">${esc(isTa && t.label_ta ? t.label_ta : t.label)} · D${t.start_day}–${t.end_day}</button>`;
  }).join('');

  const unitsHtml = (tpl.syllabus_units || []).map((u) => `
    <div class="list-row" style="cursor:default;padding:9px 11px;">
      <div class="between" style="gap:6px;flex-wrap:wrap;">
        <strong style="font-size:12.5px;">${esc(u.code)} · ${esc(isTa && u.title_ta ? u.title_ta : u.title)}</strong>
        ${u.weightage ? `<span class="badge ok" style="font-size:10px;">${esc(u.weightage)}</span>` : ''}
      </div>
      <div class="row" style="margin-top:5px;gap:5px;flex-wrap:wrap;">
        ${(Array.isArray(u.key_topics) ? u.key_topics : String(u.key_topics || '').split(/\s*,\s*/).filter(Boolean)).map((kt) => `<span class="badge info" style="font-size:10.5px;">${esc(kt)}</span>`).join('')}
      </div>
    </div>
  `).join('');

  box.innerHTML = `
    <div class="list-row" style="cursor:default;border-color:rgba(16,185,129,0.35);background:rgba(16,185,129,0.06);">
      <div class="between" style="flex-wrap:wrap;gap:6px;">
        <div>
          <strong style="font-size:13.5px;">${esc(tpl.label)} (${esc(tpl.portal_tag)})</strong>
          <div style="font-size:11.5px;color:var(--muted);margin-top:2px;">
            ⏱️ ${esc(pat.duration || '3 Hrs')} · 📊 ${esc(pat.marks || '100 Marks')} · 📝 ${esc(pat.marking || 'Official Pattern')} · 📅 ${Number(tpl.total_days || 365)} Days × ${Number(tpl.hours_per_day || 8)} Hrs (${Number(tpl.total_hours_plan || 2920)} Hrs)
          </div>
        </div>
        <span class="badge ok">${esc(String(tpl.domain || 'school').toUpperCase())}</span>
      </div>
      <div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap;">${termTabs}</div>
    </div>
    <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:8px;margin-top:8px;">
      ${unitsHtml}
    </div>
  `;
}

function jumpToTermStartDay(termKey, startDay) {
  _tutoState.term = termKey || '';
  if (_tutoState.term) localStorage.setItem('supro_active_term', _tutoState.term);
  if (document.getElementById('v2DayTerm')) document.getElementById('v2DayTerm').value = _tutoState.term;
  const maxUnlocked = Number(_tutoState.lastTemplate?.unlocked_day || _tutoState.lastUnlockedDay || 1);
  const targetDay = Math.min(Math.max(1, Number(startDay || 1)), maxUnlocked);
  _calWindowStart = Math.floor((targetDay - 1) / 30) * 30 + 1;
  load300x8Schedule(targetDay);
}

function onTutoTrackOrBoardChange() {
  _tutoState.term = '';
  localStorage.removeItem('supro_active_term');
  load300x8Schedule();
}

function onTutoTermChange() {
  const termVal = document.getElementById('v2DayTerm')?.value || '';
  const opt = (_tutoState.lastTemplate?.term_options || []).find((t) => t.key === termVal);
  jumpToTermStartDay(termVal, opt ? opt.start_day : 1);
}

async function load300x8Schedule(dayOverride) {
  try {
    const track = getSelectedTutoTrack();
    const board = getSelectedTutoBoard();
    const dayInputEl = document.getElementById('v2DayNum');
    if (dayOverride !== undefined && dayInputEl) dayInputEl.value = String(dayOverride);
    const day = Math.max(1, Math.min(365, Number(dayInputEl?.value || 1)));
    const learnerKey = _tutoState.learnerKey || 'primary';
    const termQ = _tutoState.term ? `&term=${encodeURIComponent(_tutoState.term)}` : '';

    const data = await api(
      `/api/edu/tuto/template?phone=${encodeURIComponent(STATE.phone || '')}&track=${encodeURIComponent(track)}&board=${encodeURIComponent(board)}&learner_key=${encodeURIComponent(learnerKey)}&day=${day}&cal_start=${_calWindowStart}${termQ}`,
      { cacheTtlMs: 12000 }
    );

    const tpl = data.template || {};
    const res = data.schedule || {};
    const calRes = data.year_overview || null;
    _tutoState.lastTemplate = tpl;
    _tutoState.lastUnlockedDay = Number(res.unlocked_day || 1);
    if (data.active_learner_key) {
      _tutoState.learnerKey = data.active_learner_key;
      localStorage.setItem('supro_active_learner_key', _tutoState.learnerKey);
    }

    renderTutoFamilyBar(data.family_learners || [], _tutoState.learnerKey, tpl);
    renderAdaptiveTutOTemplate(tpl);

    const reqHrs = Number(res.required_hours || 6);
    const doneHrs = Number(res.hours_done_today ?? (res.completed_today || []).length);
    const badge = document.getElementById('v2Day300Badge');
    if (badge) badge.textContent = `Day ${res.day_number || day}/365 · Unlocked Day ${res.unlocked_day || 1} · ${doneHrs}/${reqHrs} Hrs`;

    const calBox = document.getElementById('v5CalendarOverviewBox');
    if (calBox && calRes && Array.isArray(calRes.days)) {
      const cDay = res.calendar_day || {};
      const holBanner = cDay.is_holiday
        ? `<div class="list-row" style="margin-bottom:8px;border-color:rgba(245,158,11,0.5);background:rgba(245,158,11,0.08);cursor:default;">` +
          `<div class="between" style="flex-wrap:wrap;gap:6px;"><strong>🎉 ${esc(cDay.festival_name || 'Holiday Light Study')}</strong><span class="badge amber">Light Day</span></div>` +
          `<p style="margin:4px 0 0;">${esc(cDay.light_theme || 'Gentle revision day.')}</p></div>`
        : '';
      const dayButtons = calRes.days.map((d) => {
        const locked = Boolean(d.locked);
        const icon = d.completed ? '✅' : (d.is_active ? '▶️' : (locked ? '🔒' : '○'));
        const bg = d.day_number === day ? 'background:var(--brand);color:#062319;border-color:var(--brand);font-weight:700;' : (locked ? 'opacity:0.5;' : '');
        return `<button type="button" class="chip-btn" style="padding:4px 8px;font-size:11px;${bg}" ${locked ? 'title="Complete previous days first"' : ''} onclick="selectCalendarDay(${Number(d.day_number)})">D${Number(d.day_number)} ${icon}</button>`;
      }).join('');
      const windowEnd = Math.min(365, _calWindowStart + 29);
      calBox.innerHTML = `${holBanner}<div class="list-row" style="cursor:default;padding:10px 12px;">` +
        `<div class="between" style="flex-wrap:wrap;gap:6px;margin-bottom:8px;">` +
        `<span style="font-size:12px;font-weight:700;">📅 Days ${_calWindowStart}–${windowEnd} (${(calRes.completed_days || []).length}/365 Completed)</span>` +
        `<div class="row" style="gap:5px;"><button type="button" class="chip-btn" onclick="shiftCalendarWindow(-30)">◀ Prev</button><button type="button" class="chip-btn" onclick="shiftCalendarWindow(30)">Next ▶</button>` +
        `${res.day_completed ? '<span class="badge ok">✅ Day Completed</span>' : (res.day_locked ? '<span class="badge amber">🔒 Day Locked</span>' : `<button type="button" class="btn btn-wa" style="padding:4px 10px;font-size:11px;" onclick="completeAndUnlockDayUi('${esc(res.course_id)}', ${Number(res.day_number)})">🔓 Finish Day &amp; Unlock Next</button>`)}</div></div>` +
        `<div class="row" style="gap:5px;flex-wrap:wrap;">${dayButtons}</div></div>`;
    }

    const doneSet = new Set((res.completed_today || []).map((c) => Number(c.session_number)));
    _tutoState.currentSessions = res.sessions || [];
    _tutoState.lastCourseId = res.course_id || 'school-std-10';
    _tutoState.lastDayNumber = Number(res.day_number || 1);
    if (Array.isArray(data.catalog_groups)) {
      const customGrp = data.catalog_groups.find((g) => g.group_id === 'custom');
      if (customGrp?.items?.length) syncDynamicCatalogSelectors(customGrp.items);
    }
    const box = document.getElementById('v2Day300Box');
    const isLockedView = Boolean(res.day_locked);
    if (box) {
      if (isLockedView) {
        box.innerHTML = `<div class="list-row" style="cursor:default;border-color:rgba(244,63,94,0.45);background:rgba(244,63,94,0.08);">` +
          `<h4>🔒 Day ${Number(res.day_number || day)} is Locked</h4>` +
          `<p>Complete Day ${Number(res.unlocked_day || 1)} work (${reqHrs} hrs/day) first to automatically unlock Day ${Number((res.unlocked_day || 1) + 1)}.</p>` +
          `<button type="button" class="btn btn-wa" style="margin-top:6px;padding:6px 12px;" onclick="selectCalendarDay(${Number(res.unlocked_day || 1)})">▶ Go to Active Day ${Number(res.unlocked_day || 1)}</button></div>`;
      } else {
        box.innerHTML = (res.sessions || []).map((s, idx) => {
          const ytUrl = String(s.youtube_url || '').trim();
          const cUrl = String(s.content_url || '').trim();
          const hasAi = Boolean(s.has_ai_content || s.ai_content_markdown || s.ai_content_json);
          const tl = s.testo_link || null;
          const tAtt = tl?.attempt || null;
          const hrNum = Number(s.session_number || idx + 1);
          return `
          <div class="list-row" style="cursor:default;${s.is_admin_customized ? 'border-color:rgba(16,185,129,0.42);' : ''}">
            <div class="between" style="gap:6px;flex-wrap:wrap;">
              <h4>Hour ${esc(hrNum)} (${esc(s.time_window || s.slot_time)}) • ${esc(s.subject)} — ${esc(s.mode)} ${s.is_admin_customized ? '<span class="badge ok" style="font-size:10px;margin-left:4px;">☁️ Curated</span>' : ''}</h4>
              ${(s.completed || doneSet.has(hrNum))
                ? '<span class="badge ok">✓ Completed</span>'
                : `<button class="btn btn-soft" style="padding:4px 9px;font-size:11px;" onclick="complete300x8SessionUI('${esc(res.course_id)}', ${Number(res.day_number)}, ${hrNum})">✓ Complete (+20 XP)</button>`}
            </div>
            <p>${esc(s.topic_title)} — ${esc(s.micro_note)}</p>
            <div class="row" style="margin-top:6px;gap:6px;flex-wrap:wrap;">
              ${ytUrl ? `<button type="button" class="chip-btn" style="padding:4px 9px;font-size:11px;border-color:rgba(244,63,94,0.45);color:#fda4af;" onclick="openTutOHourViewer(${idx}, 'youtube')">▶ Watch YouTube</button>` : ''}
              ${cUrl ? `<a href="${esc(cUrl)}" target="_blank" rel="noopener" class="chip-btn" style="padding:4px 9px;font-size:11px;text-decoration:none;border-color:rgba(56,189,248,0.45);color:#7dd3fc;">📄 Study Content ↗</a>` : ''}
              ${hasAi ? `<button type="button" class="chip-btn" style="padding:4px 9px;font-size:11px;border-color:rgba(16,185,129,0.45);color:#6ee7b7;" onclick="openTutOHourViewer(${idx}, 'ai')">🤖 Open AI Lesson &amp; Quiz</button>` : ''}
              ${tAtt
                ? `<button type="button" class="chip-btn" style="padding:4px 9px;font-size:11px;border-color:rgba(16,185,129,0.6);background:rgba(16,185,129,0.14);color:#6ee7b7;font-weight:700;" onclick="openSubmittedCbtReview(${JSON.stringify(tAtt.session_token)})">✅ CBT ${Number(tAtt.net_marks)}/${Number(tAtt.max_marks)} (${Number(tAtt.accuracy_pct)}%) · Review</button>`
                : `<button type="button" class="chip-btn" style="padding:4px 9px;font-size:11px;border-color:rgba(245,158,11,0.5);color:#fde68a;font-weight:700;" onclick="jumpFromTutoToTesto(${JSON.stringify(res.track_key || track)}, ${JSON.stringify(res.school_board || board)}, ${Number(res.day_number || day)}, ${hrNum})">📝 Take Hour ${hrNum} CBT →</button>`}
            </div>
          </div>`;
        }).join('');
      }
    }
    renderCuratedResourcesInto('tutoCuratedResourcesBox', data.course_resources || [], '📣 Course Media, Social Posts & Study PDFs (FB / IG / YT / AI)');
  } catch {}
}
window.load300x8Schedule = load300x8Schedule;

function shiftCalendarWindow(delta) {
  _calWindowStart = Math.max(1, Math.min(336, _calWindowStart + Number(delta || 0)));
  load300x8Schedule();
}
window.shiftCalendarWindow = shiftCalendarWindow;

function selectCalendarDay(d) {
  const targetDay = Math.max(1, Math.min(365, Number(d || 1)));
  _calWindowStart = Math.floor((targetDay - 1) / 30) * 30 + 1;
  load300x8Schedule(targetDay);
}
window.selectCalendarDay = selectCalendarDay;

async function completeAndUnlockDayUi(courseId, dayNumber) {
  if (!STATE.phone) return (window.suproToast || window.alert)('Sign in first');
  try {
    invalidateCache('/api/edu/');
    invalidateCache('/api/360/education/300x8');
    const res = await api('/api/edu/day/unlock-next', {
      method: 'POST',
      body: JSON.stringify({
        phone: STATE.phone,
        course_id: courseId,
        day_number: dayNumber,
        learner_key: _tutoState.learnerKey || 'primary',
      }),
    });
    if (res.day_completed && res.unlocked_next) {
      (window.suproToast || window.alert)(`🎉 Day ${res.day_number} Completed! Day ${res.unlocked_day} Unlocked!`);
      selectCalendarDay(res.unlocked_day);
    } else {
      (window.suproToast || window.alert)(`Complete ${res.required_hours} hours on Day ${dayNumber} first (${res.completed_hours}/${res.required_hours} done).`);
    }
  } catch (e) { (window.suproToast || window.alert)(e.message, true); }
}
window.completeAndUnlockDayUi = completeAndUnlockDayUi;

async function complete300x8SessionUI(courseId, dayNumber, sessionNumber) {
  if (!STATE.phone) return (window.suproToast || window.alert)('Sign in first');
  try {
    invalidateCache('/api/edu/');
    invalidateCache('/api/360/education/300x8');
    const out = await api('/api/360/education/300x8/complete', {
      method: 'POST',
      body: JSON.stringify({
        phone: STATE.phone,
        courseId,
        dayNumber,
        sessionNumber,
        scorePct: 95,
        learnerKey: _tutoState.learnerKey || 'primary',
      }),
    });
    if (out?.day_completed && out?.unlocked_next) {
      const dayEl = document.getElementById('v2DayNum');
      if (dayEl) dayEl.value = String(out.unlocked_day);
      (window.suproToast || window.alert)(`🎉 Day ${dayNumber} Complete! Day ${out.unlocked_day} Unlocked!`);
    }
    load300x8Schedule();
    loadExamHubSummary();
  } catch (e) { (window.suproToast || window.alert)(e.message); }
}

async function loadExamHubSummary() {
  if (!STATE.phone) return;
  try {
    const rep = await api(`/api/360/exam/report?phone=${encodeURIComponent(STATE.phone)}`, { cacheTtlMs: 30000 });
    const p = rep.profile || {};
    if (document.getElementById('examTrackBadge')) {
      document.getElementById('examTrackBadge').textContent = `${p.school_board || 'TNSB'} • ${p.track?.label || p.academic_class || 'Class 10'} • ${p.tests_taken || 0} Tests`;
    }
    if (p.track?.key && (_tutoState.learnerKey || 'primary') === 'primary') {
      if (document.getElementById('v2DayTrack')) document.getElementById('v2DayTrack').value = p.track.key;
      if (document.getElementById('testoTrackSel')) document.getElementById('testoTrackSel').value = p.track.key;
    }
    if (p.school_board && (_tutoState.learnerKey || 'primary') === 'primary') {
      if (document.getElementById('v2DayBoard')) document.getElementById('v2DayBoard').value = p.school_board;
      if (document.getElementById('testoBoardSel')) document.getElementById('testoBoardSel').value = p.school_board;
    }
  } catch {}
}

async function enrollExamTrack() {
  const track = getSelectedTutoTrack();
  const board = getSelectedTutoBoard();
  const term = document.getElementById('v2DayTerm')?.value || 'auto';
  invalidateCache('/api/edu/');
  invalidateCache('/api/360/exam/');
  if ((_tutoState.learnerKey || 'primary') === 'primary') {
    const res = await api('/api/360/exam/enroll', { method: 'POST', body: JSON.stringify({ phone: STATE.phone, track, board }) });
    (window.suproToast || window.alert)(`✅ Enrolled: ${res.profile?.track?.label || track} (${res.profile?.school_board || board})`);
  } else {
    await api('/api/edu/family-learners', {
      method: 'POST',
      body: JSON.stringify({
        phone: STATE.phone,
        learner_key: _tutoState.learnerKey,
        track_key: track,
        school_board: board,
        exam_term: term,
        set_active: true,
      }),
    });
    (window.suproToast || window.alert)(`✅ Updated learner track: ${track.toUpperCase()} (${board})`);
  }
  loadExamHubSummary();
  loadEduDashboard();
  load300x8Schedule();
}

async function loadDailyTutoCapsule() {
  const box = document.getElementById('tutoLessonBox');
  if (!box) return;
  const r = await api(`/api/360/exam/lesson?phone=${encodeURIComponent(STATE.phone)}&track=${encodeURIComponent(getSelectedTutoTrack())}&board=${encodeURIComponent(getSelectedTutoBoard())}`);
  const l = r.lesson;
  box.classList.remove('hidden');
  box.innerHTML =
    `<div class="between" style="flex-wrap:wrap;gap:6px;"><h4>📚 Day ${esc(l.day_number)}: ${esc(l.chapter_title)} (${esc(l.track_label)} • ${esc(l.school_board)})</h4>` +
    `<button class="badge ok" style="cursor:pointer;" onclick="markTutoDayComplete('${esc(l.course_id)}',${Number(l.day_number)})">✅ Complete (+${esc(l.xp_reward)} XP)</button></div>` +
    `<p style="margin-top:4px;white-space:pre-line;">${esc(l.summary_lines)}</p>`;
}

async function markTutoDayComplete(course_id, day_number) {
  invalidateCache('/api/edu/');
  const res = await api('/api/360/exam/lesson/complete', { method: 'POST', body: JSON.stringify({ phone: STATE.phone, course_id, day_number }) });
  (window.suproToast || window.alert)(`🎉 Day ${res.day_number} Completed! +${res.xp_earned} XP!`);
  loadExamHubSummary();
  loadEduDashboard();
}

async function checkMarksCutoff() {
  const box = document.getElementById('cutResult');
  const score = Number(document.getElementById('cutScore')?.value || 0);
  if (!score) return (window.suproToast || window.alert)('Enter marks or cutoff');
  const r = await api('/api/360/cutoff', {
    method: 'POST',
    body: JSON.stringify({
      stream: document.getElementById('cutExam')?.value || 'tnea',
      score,
      community: document.getElementById('cutComm')?.value || 'BC',
    }),
  });
  const ev = r.evaluation || {};
  box.classList.remove('hidden');
  box.innerHTML = `<h4>🎯 ${esc(ev.exam)} (${esc(ev.community)})</h4><p>${esc(ev.band_recommendation)}</p><p style="margin-top:4px;">${esc(ev.scholarships_hint)}</p>`;
}

async function loadQuiz() {
  const el = document.getElementById('quizCard');
  if (!el) return;
  if (document.getElementById('quizStreakBadge')) {
    document.getElementById('quizStreakBadge').textContent = `🔥 Streak: ${STATE.streak}`;
  }
  try {
    const topic = document.getElementById('quizTopic')?.value || '';
    const r = await api(`/api/360/quiz?topic=${encodeURIComponent(topic)}`);
    const q = r.question;
    if (!q) { el.innerHTML = 'No question available.'; return; }
    const opts = q.options || {};
    STATE.quizCorrect = String(q.correct_option || '').trim().toUpperCase();
    STATE.quizExplanation = q.explanation_ta || q.explanation || '';
    el.innerHTML = `<span class="badge info">${esc(q.subject)}</span><p style="margin:8px 0;font-size:13.5px;font-weight:600;">${esc(q.question_text_ta || q.question_text)}</p>` +
      ['A', 'B', 'C', 'D'].filter((k) => opts[k]).map((k) =>
        `<button class="btn btn-soft" style="width:100%;margin-top:5px;justify-content:flex-start;" onclick="checkQuiz('${k}')">${k}) ${esc(opts[k])}</button>`
      ).join('') + `<div id="quizRes" style="margin-top:8px;font-size:12.5px;"></div>`;
  } catch { el.innerHTML = 'Could not load quiz'; }
}

function checkQuiz(picked) {
  const box = document.getElementById('quizRes');
  if (!box) return;
  if (picked === STATE.quizCorrect) {
    STATE.streak += 1;
    localStorage.setItem('supro_quiz_streak', String(STATE.streak));
    if (document.getElementById('quizStreakBadge')) {
      document.getElementById('quizStreakBadge').textContent = `🔥 Streak: ${STATE.streak}`;
    }
    box.innerHTML = `✅ <strong>Correct! (+15 XP)</strong> ${esc(STATE.quizExplanation)}`;
    if (STATE.phone) {
      api('/api/360/quiz/xp', { method: 'POST', body: JSON.stringify({ phone: STATE.phone, xp: 15 }) })
        .then(() => loadEduDashboard())
        .catch(() => {});
    }
  } else {
    box.innerHTML = `ℹ️ Correct Answer: <strong>${esc(STATE.quizCorrect)}</strong>. ${esc(STATE.quizExplanation)}`;
  }
}

async function askStudentTutor() {
  const q = document.getElementById('stuQuestion')?.value?.trim() || '';
  const box = document.getElementById('stuAnswer');
  if (!q || !box) return;
  box.classList.remove('hidden');
  box.textContent = 'Solving via AI Tutor...';
  try {
    const r = await api('/api/education/learn', {
      method: 'POST',
      body: JSON.stringify({ question: q, phone: STATE.phone, pincode: STATE.data?.geo?.pincode, district: STATE.data?.geo?.district }),
    });
    box.textContent = r.reply;
    if (STATE.phone && r.reply) {
      invalidateCache('/api/edu/dashboard');
      api('/api/edu/doubts', {
        method: 'POST',
        body: JSON.stringify({
          phone: STATE.phone,
          subject: document.getElementById('cbtSubjectSel')?.value || 'Admissions / Study',
          question_text: q,
          ai_answer: r.reply,
          provider: r.source || 'dual_ai',
        }),
      }).then(() => loadEduDashboard()).catch(() => {});
    }
  } catch (e) { box.textContent = e.message; }
}

function fileToBase64(file) {
  return new Promise((resolve) => {
    if (!file) return resolve('');
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.readAsDataURL(file);
  });
}

async function onOmniFilePicked(inp) {
  const file = inp.files?.[0];
  if (!file) return;
  const b64 = await fileToBase64(file);
  STATE.omniAttach = { name: file.name, mime: file.type || 'image/jpeg', base64: b64, isPdf: file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf') };
  document.getElementById('omniAttachLabel').textContent = `${STATE.omniAttach.isPdf ? '📄 PDF' : '📸 Photo'}: ${file.name}`;
  document.getElementById('omniAttachRow').classList.remove('hidden');
}

function clearOmniAttach() {
  STATE.omniAttach = null;
  const f = document.getElementById('omniFile');
  if (f) f.value = '';
  document.getElementById('omniAttachRow')?.classList.add('hidden');
}

async function speakBotReply(idx) {
  const text = STATE.botReplies[idx];
  if (!text) return;
  try {
    const r = await api('/api/ai/tts', { method: 'POST', body: JSON.stringify({ text, lang: STATE.lang }) });
    if (r.voiceUrl) {
      const aud = new Audio(r.voiceUrl);
      aud.play().catch(() => {});
      return;
    }
  } catch {}
  if (window.speechSynthesis) {
    const u = new SpeechSynthesisUtterance(text.replace(/[*_`#]/g, ' '));
    u.lang = /[\u0B80-\u0BFF]/.test(text) ? 'ta-IN' : 'en-IN';
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
  }
}

function startVoiceInput() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) return (window.suproToast || window.alert)('Voice recognition is supported in Chrome / Edge.');
  const activeLang = localStorage.getItem('supro_lang') === 'ta' ? 'ta' : 'en';
  const rec = new SR();
  rec.lang = activeLang === 'ta' ? 'ta-IN' : 'en-IN';
  rec.onresult = (e) => {
    const txt = e.results?.[0]?.[0]?.transcript || '';
    if (txt) {
      const inp = document.getElementById('chatInput');
      if (inp) inp.value = txt;
      if (typeof window.askSiaToolboxUi === 'function') window.askSiaToolboxUi('doubt');
      else sendChat(txt);
    }
  };
  rec.start();
}

async function sendChat(quickText) {
  if (typeof window.askSiaToolboxUi === 'function' && typeof quickText !== 'string') {
    return window.askSiaToolboxUi();
  }
  if (typeof window.askSiaToolboxUi === 'function' && typeof quickText === 'string') {
    const inp = document.getElementById('chatInput');
    if (inp) inp.value = quickText;
    return window.askSiaToolboxUi();
  }
  const inp = document.getElementById('chatInput');
  const att = STATE.omniAttach;
  const typed = (typeof quickText === 'string' ? quickText : inp?.value || '').trim();
  const txt = typed || (att ? (att.isPdf ? 'Summarize & explain this textbook/admission PDF cleanly' : 'Solve this study question or admission sheet cleanly in Tamil + English') : '');
  if (!txt && !att) return;
  const box = document.getElementById('chatBox');
  box.classList.remove('hidden');
  box.innerHTML += `<div class="msg user">${att ? `[${att.isPdf ? '📄 PDF' : '📸 Photo'}: ${esc(att.name)}] ` : ''}${esc(txt)}</div>`;
  if (typeof quickText !== 'string' && inp) inp.value = '';
  clearOmniAttach();
  box.scrollTop = box.scrollHeight;
  try {
    const payload = {
      prompt: txt,
      phone: STATE.phone,
      active_hub: 'student',
      pincode: STATE.data?.geo?.pincode,
      district: STATE.data?.geo?.district,
      channel: 'web',
    };
    if (att?.base64) {
      if (att.isPdf) { payload.docBase64 = att.base64; payload.docMimeType = att.mime || 'application/pdf'; }
      else { payload.imageBase64 = att.base64; payload.imageMimeType = att.mime || 'image/jpeg'; }
    }
    const r = await api('/api/ai', { method: 'POST', body: JSON.stringify(payload), timeoutMs: 25000 });
    const replyText = r.reply || r.result || '';
    const rIdx = STATE.botReplies.push(replyText) - 1;
    box.innerHTML += `<div class="msg bot">${esc(replyText)}<div class="row" style="margin-top:6px;gap:6px;"><span style="font-size:10px;color:var(--muted);">⚡ ${esc(r.source || r.provider || 'ai_tutor')}</span><button class="badge" style="cursor:pointer;" onclick="speakBotReply(${rIdx})">🔊 Listen</button></div></div>`;
    if (STATE.phone && replyText) {
      invalidateCache('/api/edu/dashboard');
      api('/api/edu/doubts', {
        method: 'POST',
        body: JSON.stringify({ phone: STATE.phone, subject: 'AISOLOGY AI', question_text: txt, ai_answer: replyText, provider: r.source || 'ai_tutor' }),
      }).then(() => loadEduDashboard()).catch(() => {});
    }
  } catch (e) {
    box.innerHTML += `<div class="msg bot">${esc(e.message)}</div>`;
  }
  box.scrollTop = box.scrollHeight;
}

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

async function subscribeWebPush(requestPermissionIfNeeded) {
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return;
  const btn = document.getElementById('btnPushNotifyModal');
  try {
    const st = await api(`/api/auth/push/status?phone=${encodeURIComponent(STATE.phone || '')}`);
    if (!st?.enabled || !st?.vapid_public_key) return;
    if (Notification.permission === 'denied' || Notification.permission === 'granted') { btn?.classList.add('hidden'); if (Notification.permission === 'denied') return; }
    if (btn && Notification.permission !== 'granted') {
      btn.classList.remove('hidden');
      btn.textContent = '📲 Enable Phone Alerts';
    }
    if (Notification.permission !== 'granted') {
      if (!requestPermissionIfNeeded) return;
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') return;
    }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(st.vapid_public_key) });
    }
    if (sub) {
      await api('/api/auth/push/subscribe', {
        method: 'POST',
        body: JSON.stringify({ phone: STATE.phone || '', subscription: sub.toJSON ? sub.toJSON() : sub }),
      });
      if (btn) btn.textContent = '📲 Phone Alerts On ✓';
    }
  } catch {}
}
function syncPushIfGranted() { return subscribeWebPush(false); }
function enableFreeWebPush() { return subscribeWebPush(true); }

async function loadEduDashboard() {
  if (!STATE.phone) return;
  const cacheKey = `supro_dash_cache_${STATE.phone}`;
  try {
    const rawCached = localStorage.getItem(cacheKey);
    if (rawCached) {
      const parsed = JSON.parse(rawCached);
      if (parsed && typeof parsed === 'object') {
        _eduDashCache = parsed;
        renderEduDashboard(parsed);
      }
    }
  } catch {}
  try {
    const [res] = await Promise.all([
      api(`/api/edu/dashboard?phone=${encodeURIComponent(STATE.phone)}`, { cacheTtlMs: 25000 }),
      loadSpoonfeedMission(),
    ]);
    _eduDashCache = res;
    try { localStorage.setItem(cacheKey, JSON.stringify(res)); } catch {}
    renderEduDashboard(res);
    // Optional live Milk/Flower ToolBox glance badge
    api(`/api/sia/toolbox/my-account?phone=${encodeURIComponent(STATE.phone)}&commodity=milk`, { cacheTtlMs: 20000 })
      .then((acc) => {
        const pill = document.getElementById('dashToolboxGlancePill');
        if (!pill || !acc?.summary) return;
        const cnt = Number(acc.summary.entry_count || 0);
        if (cnt > 0) {
          pill.textContent = `🥛 ${Number(acc.summary.total_quantity || 0)}L (₹${Number(acc.summary.gross_amount || 0)})`;
          pill.classList.remove('hidden');
        }
      })
      .catch(() => {});
  } catch {}
}
window.loadEduDashboard = loadEduDashboard;

function renderEduDashboard(d) {
  if (!d) return;
  const p = d.student || d.profile || {};
  const todayMins = Number(p.today_minutes ?? 0);
  const targetMins = Number(p.daily_target_minutes ?? 45);
  const goalPct = Number(p.today_goal_pct ?? (targetMins > 0 ? Math.round((todayMins / targetMins) * 100) : 0));
  const pctRank = Number(p.leaderboard_percentile ?? d.leaderboard_percentile ?? 50);

  if (document.getElementById('eduHeroGreeting')) document.getElementById('eduHeroGreeting').textContent = `Welcome, ${p.full_name || STATE.data?.profile?.full_name || 'Learner'}`;
  if (document.getElementById('eduTrackBadge')) document.getElementById('eduTrackBadge').textContent = `AISOLOGY · ${(p.exam_goal || p.academic_class || 'Class 10').toUpperCase()} (${p.school_board || 'TNSB'})`;

  const unDay = Math.max(1, Number(d.unlocked_day || p.unlocked_day || 1));
  _tutoState.lastUnlockedDay = unDay;
  localStorage.setItem('supro_unlocked_day', String(unDay));
  if (p.exam_goal && !document.getElementById('v2DayTrack')?.dataset.userChanged) {
    if (document.getElementById('v2DayTrack') && document.getElementById('v2DayTrack').querySelector(`option[value="${p.exam_goal}"]`)) {
      document.getElementById('v2DayTrack').value = p.exam_goal;
    }
    if (document.getElementById('testoTrackSel') && document.getElementById('testoTrackSel').querySelector(`option[value="${p.exam_goal}"]`)) {
      document.getElementById('testoTrackSel').value = p.exam_goal;
    }
  }
  const jTitle = document.getElementById('dashJourneyTitle');
  const jSub = document.getElementById('dashJourneySub');
  const dStartEl = document.getElementById('dashStartDayNum');
  const dCbtEl = document.getElementById('dashCbtDayNum');
  if (jTitle) jTitle.textContent = `🚀 ${(p.track?.label || p.exam_goal || 'Class 10')} · Day ${unDay} / 365 Active`;
  if (jSub) jSub.textContent = `${Number(p.completed_days_count || 0)} Days Finished · Complete Day ${unDay} to unlock Day ${Math.min(365, unDay + 1)} anytime (same-day capacity advancement!)`;
  if (dStartEl) dStartEl.textContent = String(unDay);
  if (dCbtEl) dCbtEl.textContent = String(unDay);
  const hrsDone = Number(d.hours_done_today ?? p.hours_done_today ?? 0);
  const reqHrs = Math.max(1, Number(d.required_hours ?? p.required_hours ?? 6));
  const capPct = Math.min(100, Math.round((hrsDone / reqHrs) * 100));
  const capTxtEl = document.getElementById('dashCapacityText');
  const capBarEl = document.getElementById('dashCapacityBar');
  if (capTxtEl) capTxtEl.textContent = `${hrsDone} / ${reqHrs} hrs to Day ${Math.min(365, unDay + 1)}`;
  if (capBarEl) capBarEl.style.width = `${Math.max(4, capPct)}%`;
  const streakChipEl = document.getElementById('dashStreakChip');
  const xpChipEl = document.getElementById('dashXpChip');
  const dueChipEl = document.getElementById('dashDueReplayChip');
  const weakChipEl = document.getElementById('dashWeakChip');
  if (streakChipEl) streakChipEl.textContent = `🔥 ${Number(p.current_streak || 0)} Days Active`;
  if (xpChipEl) xpChipEl.textContent = `⭐ ${Number(p.total_xp || 100)} Points`;
  const dueCount = Number(d.due_revision_count ?? p.due_revision_count ?? 0);
  if (dueChipEl) dueChipEl.textContent = dueCount > 0 ? `🔁 Revise (${dueCount} Wrong)` : '🔁 Revise Mistakes';
  if (weakChipEl && d.weakest_subject?.subject_name) {
    weakChipEl.textContent = `🎯 Practice ${d.weakest_subject.subject_name}`;
  }
  const famSwitchRow = document.getElementById('dashLearnerSwitcherRow');
  const learnersList = Array.isArray(d.family_learners) ? d.family_learners : [];
  const activeLKey = d.active_learner_key || p.active_learner_key || 'primary';
  if (famSwitchRow) {
    if (learnersList.length > 1) {
      famSwitchRow.classList.remove('hidden');
      famSwitchRow.innerHTML = learnersList
        .map((l) => {
          const isAct = l.learner_key === activeLKey;
          const st = isAct ? 'background:rgba(16,185,129,0.22);border-color:#10b981;color:#fff;font-weight:800;' : 'opacity:0.86;';
          return `<button type="button" class="chip-btn" style="padding:4px 9px;font-size:11px;${st}" onclick="switchFamilyLearnerUi('${esc(l.learner_key)}')">🎓 ${esc(l.learner_name)} · D${Number(l.unlocked_day || 1)}</button>`;
        })
        .join('');
    } else {
      famSwitchRow.classList.add('hidden');
      famSwitchRow.innerHTML = '';
    }
  }
  if (Array.isArray(d.admin_alerts)) {
    _adminAlertsCache = { alerts: d.admin_alerts, unread_count: Number(d.admin_alerts_unread || 0), latest_alert: d.latest_admin_alert || d.admin_alerts[0] || null };
    renderGlobalAdminAlertBar();
  }
  if (document.getElementById('eduDailyMinutesText')) document.getElementById('eduDailyMinutesText').textContent = `Today's Target: ${todayMins} / ${targetMins} mins (${goalPct}%)`;
  if (document.getElementById('eduDailyGoalBar')) document.getElementById('eduDailyGoalBar').style.width = `${Math.max(4, Math.min(100, goalPct))}%`;
  if (document.getElementById('eduStatStreak')) document.getElementById('eduStatStreak').textContent = `${p.current_streak || 0} Days`;
  if (document.getElementById('eduStatXp')) document.getElementById('eduStatXp').textContent = `${p.total_xp || 100} XP`;
  if (document.getElementById('eduStatAccuracy')) document.getElementById('eduStatAccuracy').textContent = `${p.avg_accuracy || p.avg_accuracy_pct || 0}%`;
  if (document.getElementById('eduRankBadge')) document.getElementById('eduRankBadge').textContent = `Top ${Math.max(1, Math.round(100 - pctRank))}% Cohort · ${p.tests_taken || 0} Tests`;
  if (document.getElementById('eduGoalMinsSel') && targetMins) document.getElementById('eduGoalMinsSel').value = String(targetMins);
  if (document.getElementById('stuXpBadge')) document.getElementById('stuXpBadge').textContent = `🏆 ${p.total_xp || 100} XP`;
  if (document.getElementById('stuProgressSummary')) {
    document.getElementById('stuProgressSummary').textContent = `XP: ${p.total_xp || 100} • Tests: ${p.tests_taken || 0} • Avg Accuracy: ${p.avg_accuracy || 0}%`;
  }

  const nextL = d.next_lesson || {};
  if (document.getElementById('eduNextLessonTitle')) document.getElementById('eduNextLessonTitle').textContent = `Day ${nextL.day_number || 1} · ${nextL.chapter_title || nextL.subject || 'Core Track'}`;
  if (document.getElementById('eduNextLessonSub')) document.getElementById('eduNextLessonSub').textContent = `${nextL.topic_title || 'Structured 300×8 Daily Plan'} (${nextL.school_board || p.school_board || 'TNSB'})`;

  const weakEl = document.getElementById('eduWeakTopicText');
  if (weakEl) {
    const ws = d.weakest_subject;
    weakEl.textContent = ws?.subject_name ? `${ws.subject_name} (${ws.accuracy_pct || 0}% accuracy) — 5-Q boost ready` : 'Take a quick 5-Q diagnostic to find focus topics.';
  }

  const heatEl = document.getElementById('eduHeatmapGrid');
  if (heatEl) {
    heatEl.innerHTML = (d.activity_7d || []).map((cell) => {
      const mins = Number(cell.minutes_spent ?? cell.minutes ?? 0);
      const lbl = cell.label || String(cell.date || '').slice(5);
      const cls = mins >= 30 ? 'done-2' : (mins > 0 ? 'done-1' : '');
      return `<div class="heat-cell ${cls}"><span>${esc(lbl)}</span><strong>${mins}m</strong></div>`;
    }).join('');
  }

  const mHtml = (d.subject_mastery || []).map((m) => {
    const subj = m.subject_name || m.subject || 'General';
    const pct = Number(m.accuracy_pct ?? m.mastery_pct ?? 0);
    return `<div class="mastery-card"><div class="between"><strong>${esc(subj)}</strong><span class="badge ${pct >= 70 ? 'ok' : 'info'}">${pct}%</span></div><div class="mastery-track"><div class="mastery-fill" style="width:${Math.max(4, pct)}%;"></div></div><div class="between"><small class="sub">${m.attempted_count || 0} attempted</small><button type="button" class="chip-btn" style="padding:3px 8px;font-size:11px;" onclick="practiceSubject('${esc(subj)}')">Practice →</button></div></div>`;
  }).join('') || '<p class="sub">Complete a mock test to track subject mastery.</p>';
  if (document.getElementById('eduMasteryGrid')) document.getElementById('eduMasteryGrid').innerHTML = mHtml;
  if (document.getElementById('eduAnalyticsMastery')) document.getElementById('eduAnalyticsMastery').innerHTML = mHtml;

  const rtEl = document.getElementById('eduRecentTestsBox');
  if (rtEl) {
    rtEl.innerHTML = (d.recent_tests || []).map((t) =>
      `<div class="list-row" style="cursor:default;"><div class="between"><h4>📝 ${esc(t.test_title)}</h4><span class="badge ok">${esc(t.accuracy_percentage)}% (${esc(t.score)} pts)</span></div><p>Correct: ${esc(t.correct_count)} · Wrong: ${esc(t.wrong_count)}</p></div>`
    ).join('') || `<div class="list-row" style="cursor:pointer;" onclick="switchWorkspaceTileView('edu_mock');launchSecureCbtBriefing(Number(document.getElementById('testoStuDay')?.value||1),1,'')"><h4>🚀 No mock tests yet</h4><p>Open TestO Dashboard & start Hour 1 CBT &rarr;</p></div>`;
  }

  const dbEl = document.getElementById('eduDoubtsHistoryList');
  if (dbEl) {
    const doubtsList = d.doubts || d.recent_doubts || [];
    dbEl.innerHTML = doubtsList.map((x) => {
      const ans = String(x.ai_answer || x.answer_text || '');
      return `<div class="list-row" style="cursor:default;"><div class="between"><h4>💬 ${esc(x.subject || 'AI Tutor')}</h4><small class="sub">${esc(String(x.created_at || '').slice(0, 10))}</small></div><p><strong>Q:</strong> ${esc((x.question_text || '').slice(0, 110))}</p><p style="margin-top:3px;"><strong>A:</strong> ${esc(ans.slice(0, 180))}${ans.length > 180 ? '...' : ''}</p></div>`;
    }).join('') || '<p class="sub">Saved AI doubts appear here.</p>';
  }

  renderEduBookmarksList();
  window._renderScholarshipsWithState?.();
}

function practiceWeakestSubject() {
  practiceSubject(_eduDashCache?.weakest_subject?.subject_name || 'General');
}
window.practiceWeakestSubject = practiceWeakestSubject;

function practiceSubject(subj) {
  switchWorkspaceTileView('edu_mock');
  launchSecureCbtBriefing(Number(document.getElementById('testoStuDay')?.value || 1), 1, subj || '');
}
window.practiceSubject = practiceSubject;

async function logEduMinutesQuick(mins) {
  if (!STATE.phone) return;
  invalidateCache('/api/edu/dashboard');
  await api('/api/edu/activity', {
    method: 'POST',
    body: JSON.stringify({ phone: STATE.phone, activity_type: 'study', minutes: mins || 15, xp: Math.max(10, Math.round((mins || 15) * 1.5)) }),
  });
  (window.suproToast || window.alert)(`✅ Logged +${mins || 15} mins!`);
  loadEduDashboard();
}
window.logEduMinutesQuick = logEduMinutesQuick;

async function saveEduGoalFromUi() {
  if (!STATE.phone) return;
  const mins = Number(document.getElementById('eduGoalMinsSel')?.value || 45);
  invalidateCache('/api/edu/dashboard');
  await api('/api/edu/goal', { method: 'POST', body: JSON.stringify({ phone: STATE.phone, daily_target_minutes: mins }) });
  (window.suproToast || window.alert)(`🎯 Daily goal updated to ${mins} mins!`);
  loadEduDashboard();
}
window.saveEduGoalFromUi = saveEduGoalFromUi;

function filterEduBookmarks(kind, btn) {
  _eduBookmarkFilter = kind || 'all';
  if (btn) {
    btn.parentElement?.querySelectorAll('.chip-btn').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
  }
  renderEduBookmarksList();
}
window.filterEduBookmarks = filterEduBookmarks;

function renderEduBookmarksList() {
  const box = document.getElementById('eduBookmarksList');
  if (!box) return;
  const items = (_eduDashCache?.bookmarks || []).filter((b) => _eduBookmarkFilter === 'all' || b.item_type === _eduBookmarkFilter);
  box.innerHTML = items.map((b) => {
    const bodyTxt = b.content_text || (typeof b.content_json === 'object' ? (b.content_json?.text || b.content_json?.explanation || '') : String(b.content_json || ''));
    return `<div class="list-row" style="cursor:default;"><div class="between" style="gap:8px;flex-wrap:wrap;"><h4>${b.item_type === 'formula' ? '📐' : '🔖'} ${esc(b.title)} <span class="badge info">${esc(b.subject)}</span></h4><button type="button" class="chip-btn" style="padding:3px 9px;font-size:11px;" onclick="deleteEduBookmark('${esc(b.id)}')">🗑 Delete</button></div><p style="margin-top:4px;white-space:pre-wrap;">${esc(bodyTxt)}</p></div>`;
  }).join('') || '<p class="sub">No saved items yet.</p>';
}

async function saveVaultNoteFromUi() {
  if (!STATE.phone) return;
  const subject = document.getElementById('vaultSubjectInp')?.value?.trim() || 'General';
  const title = document.getElementById('vaultTitleInp')?.value?.trim() || '';
  const content_text = document.getElementById('vaultNoteInp')?.value?.trim() || '';
  if (!title || !content_text) return (window.suproToast || window.alert)('Enter both Title and Note', true);
  invalidateCache('/api/edu/dashboard');
  await api('/api/edu/bookmarks', {
    method: 'POST',
    body: JSON.stringify({ phone: STATE.phone, item_type: 'formula', item_ref_id: `formula_${Date.now()}`, subject, title, content_json: { text: content_text } }),
  });
  document.getElementById('vaultTitleInp').value = '';
  document.getElementById('vaultNoteInp').value = '';
  (window.suproToast || window.alert)('🔖 Saved to Vault!');
  loadEduDashboard();
}
window.saveVaultNoteFromUi = saveVaultNoteFromUi;

async function deleteEduBookmark(id) {
  if (!STATE.phone || !id) return;
  invalidateCache('/api/edu/dashboard');
  await api(`/api/edu/bookmarks/${encodeURIComponent(id)}?phone=${encodeURIComponent(STATE.phone)}`, { method: 'DELETE' });
  loadEduDashboard();
}
window.deleteEduBookmark = deleteEduBookmark;

window._renderScholarshipsWithState = function () {
  const box = document.getElementById('scholarshipsList');
  if (!box) return;
  const list = (_eduDashCache?.scholarships?.length ? _eduDashCache.scholarships : window._cachedCatalogScholarships) || [];
  box.innerHTML = list.map((s) => {
    const code = String(s.id || s.portal || s.name_en || s.name_ta).slice(0, 64);
    const st = s.saved_status || '';
    const nextSt = st === 'applied' ? 'remove' : 'applied';
    return `<div class="list-row" style="cursor:default;"><div class="between" style="gap:8px;flex-wrap:wrap;">` +
      `<div><h4>🏅 ${esc(s.name_ta)}</h4><p>${esc(s.name_en)} • ${esc(s.eligibility)}</p></div>` +
      `<div class="row" style="gap:6px;"><a class="badge info" href="${esc(s.portal)}" target="_blank" rel="noopener">Portal ↗</a>` +
      `<button type="button" class="badge ${st === 'applied' ? 'ok' : ''}" style="cursor:pointer;" onclick="toggleEduScholarship(${JSON.stringify(code)}, ${JSON.stringify(nextSt)})">${st === 'applied' ? '✅ Applied' : '🔖 Track'}</button></div></div></div>`;
  }).join('') || '<p class="sub">Loading scholarships...</p>';
};

async function toggleEduScholarship(scholarship_code, status) {
  if (!STATE.phone) return;
  invalidateCache('/api/edu/dashboard');
  await api('/api/edu/scholarships/toggle', { method: 'POST', body: JSON.stringify({ phone: STATE.phone, scholarship_code, status }) });
  loadEduDashboard();
}
window.toggleEduScholarship = toggleEduScholarship;

async function startInlineMockExam() {
  const box = document.getElementById('inlineCbtRunnerBox');
  if (!box) return;
  const track = getSelectedTutoTrack();
  const board = getSelectedTutoBoard();
  const subject = document.getElementById('cbtSubjectSel')?.value || 'General';
  const count = Number(document.getElementById('cbtCountSel')?.value || 5);
  box.classList.remove('hidden');
  box.innerHTML = '<p class="sub">Generating questions...</p>';
  try {
    const res = await api('/api/360/exam/mock/generate', {
      method: 'POST',
      body: JSON.stringify({ phone: STATE.phone, track, board, count, subject }),
    });
    const qs = res.questions || [];
    if (!qs.length) { box.innerHTML = '<p class="sub">No questions available.</p>'; return; }
    _cbtState = {
      questions: qs, index: 0, answers: {}, subject, track,
      positiveMark: Number(res.track?.marks_right || 4), negativeMark: Number(res.track?.marks_wrong || 1),
      startedAt: Date.now(), qEnteredAt: Date.now(), qTimesMs: {}, changedFlags: {},
    };
    renderInlineCbtStep();
  } catch (e) { box.innerHTML = `<p class="sub">${esc(e.message)}</p>`; }
}
window.startInlineMockExam = startInlineMockExam;

function recordInlineCbtTime() {
  const now = Date.now();
  const idx = _cbtState.index;
  if (idx !== undefined && _cbtState.qEnteredAt) {
    _cbtState.qTimesMs[idx] = (_cbtState.qTimesMs[idx] || 0) + Math.max(200, now - _cbtState.qEnteredAt);
  }
  _cbtState.qEnteredAt = now;
}
window.recordInlineCbtTime = recordInlineCbtTime;

function renderInlineCbtStep() {
  const box = document.getElementById('inlineCbtRunnerBox');
  const qs = _cbtState.questions || [];
  const idx = _cbtState.index;
  const q = qs[idx];
  if (!box || !q) return;
  const opts = q.options || {};
  const picked = _cbtState.answers[idx] || '';
  const pct = Math.round(((idx + 1) / qs.length) * 100);
  box.innerHTML =
    `<div class="between" style="flex-wrap:wrap;gap:6px;"><span class="badge ok">Q ${idx + 1} / ${qs.length} · ${esc(q.subject || _cbtState.subject)}</span>` +
    `<button type="button" class="chip-btn" style="padding:4px 9px;font-size:11px;" onclick="bookmarkCurrentCbtQuestion()">🔖 Bookmark</button></div>` +
    `<div class="mastery-track" style="margin-top:8px;"><div class="mastery-fill" style="width:${pct}%;"></div></div>` +
    `<p style="margin:12px 0;font-size:14.5px;font-weight:700;line-height:1.5;white-space:pre-line;">${esc(q.question_text_ta || q.question_text)}</p>` +
    ['A', 'B', 'C', 'D'].filter((k) => opts[k]).map((k) =>
      `<button type="button" class="cbt-opt ${picked === k ? 'selected' : ''}" onclick="pickInlineCbtAnswer('${k}')"><span class="key-badge">${k}</span><span>${esc(opts[k])}</span></button>`
    ).join('') +
    `<div class="between" style="margin-top:14px;"><button type="button" class="btn btn-soft" ${idx === 0 ? 'disabled' : ''} onclick="recordInlineCbtTime();_cbtState.index--;renderInlineCbtStep()">← Prev</button>` +
    (idx + 1 < qs.length
      ? `<button type="button" class="btn btn-blue" onclick="recordInlineCbtTime();_cbtState.index++;renderInlineCbtStep()">Next →</button>`
      : `<button type="button" class="btn btn-wa" onclick="recordInlineCbtTime();submitInlineMockExam()">✅ Finish Exam</button>`) +
    `</div>`;
}
window.renderInlineCbtStep = renderInlineCbtStep;

function pickInlineCbtAnswer(k) {
  if (_cbtState.answers[_cbtState.index] && _cbtState.answers[_cbtState.index] !== k) _cbtState.changedFlags[_cbtState.index] = true;
  _cbtState.answers[_cbtState.index] = k;
  renderInlineCbtStep();
}
window.pickInlineCbtAnswer = pickInlineCbtAnswer;

async function bookmarkCurrentCbtQuestion() {
  if (!STATE.phone) return;
  const q = _cbtState.questions[_cbtState.index];
  if (!q) return;
  invalidateCache('/api/edu/dashboard');
  const qTitle = q.question_text || q.question_text_ta || 'Question';
  await api('/api/edu/bookmarks', {
    method: 'POST',
    body: JSON.stringify({
      phone: STATE.phone, item_type: 'question', item_ref_id: String(q.id || `q_${_cbtState.index}`),
      subject: q.subject || _cbtState.subject, title: qTitle.slice(0, 120),
      content_json: { text: `${qTitle}\nAnswer: ${q.correct_option}\n${q.explanation || ''}`, correct_option: q.correct_option },
    }),
  });
  (window.suproToast || window.alert)('🔖 Bookmarked!');
  loadEduDashboard();
}
window.bookmarkCurrentCbtQuestion = bookmarkCurrentCbtQuestion;

async function submitInlineMockExam() {
  const box = document.getElementById('inlineCbtRunnerBox');
  const qs = _cbtState.questions || [];
  let correct = 0; let wrong = 0;
  const detailedAnswers = [];
  const reviewHtml = qs.map((q, idx) => {
    const picked = _cbtState.answers[idx] || '';
    const ans = String(q.correct_option || '').trim().toUpperCase();
    const isOk = picked && picked === ans;
    if (picked) { if (isOk) correct++; else wrong++; }
    detailedAnswers.push({
      question_id: String(q.id || `q_${idx}`), subject: q.subject || _cbtState.subject,
      picked_option: picked, correct_option: ans, time_spent_ms: _cbtState.qTimesMs?.[idx] || 12000,
      changed_answer: Boolean(_cbtState.changedFlags?.[idx]), question_text: q.question_text_ta || q.question_text,
      explanation: q.explanation_ta || q.explanation || '', book_source_ref: q.book_source_ref || '',
    });
    return `<div class="list-row" style="cursor:default;"><div class="between"><strong>Q${idx + 1}. ${isOk ? '✅' : (picked ? '❌' : '⏭️')} ${esc((q.question_text_ta || q.question_text || '').slice(0, 110))}</strong><span class="badge ${isOk ? 'ok' : 'amber'}">Ans: ${esc(ans)}</span></div><p style="margin-top:4px;font-size:12px;">${esc(q.explanation_ta || q.explanation || '')}</p></div>`;
  }).join('');
  if (STATE.phone) {
    invalidateCache('/api/edu/');
    await api('/api/edu/test/submit-detailed', {
      method: 'POST',
      body: JSON.stringify({
        phone: STATE.phone, test_title: _cbtState.seriesTitle || `${_cbtState.track} · ${_cbtState.subject}`,
        track: _cbtState.track || 'class_10', subject: _cbtState.subject,
        positive_mark: _cbtState.positiveMark, negative_mark: _cbtState.negativeMark,
        complete_step: true, answers: detailedAnswers,
      }),
    }).catch(() => {});
    loadEduDashboard();
    loadExamHubSummary();
  }
  const acc = Math.round((correct / Math.max(1, qs.length)) * 100);
  box.innerHTML = `<div class="between" style="flex-wrap:wrap;gap:8px;margin-bottom:10px;"><h4 style="margin:0;">🏁 Score: ${correct}/${qs.length} (${acc}%)</h4><button type="button" class="btn btn-wa" style="padding:6px 12px;font-size:12px;" onclick="startInlineMockExam()">🔄 Retake</button></div>${reviewHtml}`;
}
window.submitInlineMockExam = submitInlineMockExam;

async function loadSpoonfeedMission() {
  if (!STATE.phone) return;
  try {
    const res = await api(`/api/edu/spoonfeed/today?phone=${encodeURIComponent(STATE.phone)}`, { cacheTtlMs: 25000 });
    const m = res.mission;
    if (!m) return;
    const badge = document.getElementById('eduSpoonfeedPctBadge');
    if (badge) badge.textContent = `${(m.completed_step_keys || []).length} / ${(m.steps || []).length} Done`;
    const box = document.getElementById('eduSpoonfeedList');
    if (box) {
      box.innerHTML = (m.steps || []).map((st) =>
        `<div class="list-row" style="cursor:default;margin-bottom:8px;border-color:${st.completed ? 'rgba(16,185,129,0.55)' : 'var(--line)'};"><div class="between" style="gap:8px;flex-wrap:wrap;"><div style="flex:1;min-width:200px;"><h4 style="margin:0;">${st.completed ? '✅' : `Step ${st.step_number}.`} ${esc(st.title)}</h4><p style="margin:3px 0 0;">${esc(st.subtitle)}</p></div><div class="row" style="gap:6px;"><button type="button" class="btn ${st.completed ? 'btn-soft' : 'btn-wa'}" style="padding:6px 11px;font-size:12px;" onclick="switchWorkspaceTileView('${esc(st.target_view)}')">${esc(st.cta_label)}</button>${!st.completed ? `<button type="button" class="chip-btn" style="padding:5px 9px;font-size:11px;" onclick="completeSpoonfeedStepUi('${esc(st.key)}')">✓ Done</button>` : ''}</div></div></div>`
      ).join('');
    }
    const wp = m.today_writing_prompt;
    if (document.getElementById('mainsDailyPromptCard') && wp) {
      document.getElementById('mainsDailyPromptCard').innerHTML = `<span class="badge ok">${esc(wp.paper_code)} · ${esc(wp.max_marks)} Marks</span><p style="margin:6px 0 0;font-weight:700;">${esc(wp.prompt_en)}</p>`;
    }
  } catch {}
}
window.loadSpoonfeedMission = loadSpoonfeedMission;

async function completeSpoonfeedStepUi(stepKey) {
  if (!STATE.phone || !stepKey) return;
  invalidateCache('/api/edu/');
  await api('/api/edu/spoonfeed/complete', { method: 'POST', body: JSON.stringify({ phone: STATE.phone, step_key: stepKey }) });
  (window.suproToast || window.alert)(`✅ Step "${stepKey}" complete!`);
  loadEduDashboard();
}
window.completeSpoonfeedStepUi = completeSpoonfeedStepUi;

async function loadCurrentAffairsFeed() {
  const box = document.getElementById('eduCurrentAffairsList');
  if (!box) return;
  try {
    const track = _eduDashCache?.student?.exam_goal || 'class_10';
    const scope = document.getElementById('caScopeSel')?.value || '';
    const res = await api(`/api/edu/current-affairs?track=${encodeURIComponent(track)}&scope=${encodeURIComponent(scope)}`, { cacheTtlMs: 60000 });
    box.innerHTML = (res.items || []).map((it) => {
      const bits = (it.prelim_bits_json || []).map((b) => `<li>${esc(b)}</li>`).join('');
      return `<div class="tile" style="margin-bottom:12px;"><div class="between" style="flex-wrap:wrap;gap:6px;"><span class="badge amber">${esc(it.category_tag)}</span><span class="badge info">${esc(it.feed_date?.slice(0, 10) || res.date)}</span></div><h4 style="margin:8px 0 3px;font-size:15.5px;">${esc(it.title_en)}</h4><ul style="margin:5px 0 0 18px;padding:0;line-height:1.55;">${bits}</ul></div>`;
    }).join('') || '<p class="sub">No digests published today.</p>';
  } catch (e) { box.innerHTML = `<p class="sub">${esc(e.message)}</p>`; }
}
window.loadCurrentAffairsFeed = loadCurrentAffairsFeed;

async function loadTestSeriesAndPyq() {
  const box = document.getElementById('eduTestSeriesBox');
  if (!box) return;
  try {
    const track = _eduDashCache?.student?.exam_goal || 'class_10';
    const res = await api(`/api/edu/test-series?track=${encodeURIComponent(track)}&phone=${encodeURIComponent(STATE.phone || '')}`, { cacheTtlMs: 60000 });
    box.innerHTML = (res.series || []).map((ser) => {
      const cards = (ser.items || []).map((it) =>
        `<div class="list-row" style="cursor:default;margin-top:8px;"><div class="between" style="flex-wrap:wrap;gap:6px;"><div><h4 style="margin:0;">#${esc(it.test_number)} · ${esc(it.title_en)}</h4><p style="margin:2px 0 0;">${esc(it.syllabus_scope || '')}</p></div><button type="button" class="btn btn-wa" style="padding:6px 11px;font-size:12px;" onclick="startSeriesMock(${JSON.stringify(it.subject_filter || '')}, ${Number(it.question_count || 10)}, ${Number(it.positive_mark || 2)}, ${Number(it.negative_mark || 0.66)}, ${JSON.stringify(it.title_en)})">Start (${esc(it.question_count)} Qs) →</button></div></div>`
      ).join('');
      return `<div style="padding:12px;border-radius:14px;border:1px solid var(--line);margin-bottom:10px;"><div class="between"><strong>${esc(ser.title_en)}</strong><span class="badge ok">${esc(ser.series_type)}</span></div>${cards}</div>`;
    }).join('') || '<p class="sub">No test series available.</p>';
  } catch (e) { box.innerHTML = `<p class="sub">${esc(e.message)}</p>`; }
}
window.loadTestSeriesAndPyq = loadTestSeriesAndPyq;

async function startSeriesMock(subjFilter, count, pos, neg, title) {
  const box = document.getElementById('inlineCbtRunnerBox');
  if (!box) return;
  const track = _eduDashCache?.student?.exam_goal || getSelectedTutoTrack();
  const board = _eduDashCache?.student?.school_board || getSelectedTutoBoard();
  box.classList.remove('hidden');
  box.innerHTML = '<p class="sub">Loading series...</p>';
  try {
    const res = await api('/api/360/exam/mock/generate', {
      method: 'POST',
      body: JSON.stringify({ phone: STATE.phone, track, board, count: count || 10, subject: subjFilter || '' }),
    });
    _cbtState = {
      questions: res.questions || [], index: 0, answers: {}, subject: subjFilter || 'General',
      track, seriesTitle: title, positiveMark: pos || 2, negativeMark: neg || 0,
      startedAt: Date.now(), qEnteredAt: Date.now(), qTimesMs: {}, changedFlags: {},
    };
    renderInlineCbtStep();
    box.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (e) { box.innerHTML = `<p class="sub">${esc(e.message)}</p>`; }
}
window.startSeriesMock = startSeriesMock;

async function loadPyqPracticeSet() {
  const box = document.getElementById('inlineCbtRunnerBox');
  if (!box) return;
  const exam = document.getElementById('pyqExamSel')?.value || '';
  const track = _eduDashCache?.student?.exam_goal || 'class_10';
  box.classList.remove('hidden');
  box.innerHTML = '<p class="sub">Loading PYQs...</p>';
  try {
    const res = await api(`/api/edu/pyq?exam=${encodeURIComponent(exam)}&track=${encodeURIComponent(track)}&count=5`, { cacheTtlMs: 60000 });
    _cbtState = {
      questions: res.questions || [], index: 0, answers: {}, subject: exam || 'PYQ Bank',
      track, seriesTitle: `PYQ (${exam || 'Mixed'})`, positiveMark: 2, negativeMark: 0.66,
      startedAt: Date.now(), qEnteredAt: Date.now(), qTimesMs: {}, changedFlags: {},
    };
    renderInlineCbtStep();
  } catch (e) { box.innerHTML = `<p class="sub">${esc(e.message)}</p>`; }
}
window.loadPyqPracticeSet = loadPyqPracticeSet;

async function loadPsychometricStats() {
  const box = document.getElementById('eduPsychoStatsBox');
  if (!box || !STATE.phone) return;
  try {
    const res = await api(`/api/edu/analytics/psychometric?phone=${encodeURIComponent(STATE.phone)}`, { cacheTtlMs: 25000 });
    const s = res.summary || {};
    box.innerHTML =
      `<div class="goal-stat-row" style="margin-top:0;"><div class="goal-stat-pill"><small>⏱️ Avg Time / Q</small><strong>${esc(s.avg_seconds_per_question || 0)}s</strong></div>` +
      `<div class="goal-stat-pill"><small>⚠️ Neg Marks Lost</small><strong style="color:#f87171;">-${esc(s.negative_marks_lost || 0)}</strong></div>` +
      `<div class="goal-stat-pill"><small>🎯 Accuracy</small><strong>${esc(s.overall_accuracy_pct || 0)}%</strong></div></div>`;
  } catch {}
}
window.loadPsychometricStats = loadPsychometricStats;

async function onMainsCopyPicked(inp) {
  const f = inp?.files?.[0];
  if (!f) return;
  _mainsImageMime = f.type || 'image/jpeg';
  _mainsImageB64 = await fileToBase64(f);
  if (document.getElementById('mainsPhotoName')) document.getElementById('mainsPhotoName').textContent = `📸 ${f.name}`;
}
window.onMainsCopyPicked = onMainsCopyPicked;

async function submitMainsForEvaluation() {
  if (!STATE.phone) return;
  const question_text = document.getElementById('mainsQuestionInp')?.value?.trim() || '';
  const max_marks = Number(document.getElementById('mainsMarksSel')?.value || 15);
  const answer_text = document.getElementById('mainsAnswerText')?.value?.trim() || '';
  const evaluation_mode = document.getElementById('mainsModeSel')?.value || 'descriptive';
  const answer_key = document.getElementById('mainsAnswerKeyInp')?.value?.trim() || '';
  const outBox = document.getElementById('mainsEvalOut');
  if (!answer_text && !_mainsImageB64) return (window.suproToast || window.alert)('Enter answer or attach photo', true);
  if (outBox) { outBox.classList.remove('hidden'); outBox.innerHTML = '<p class="sub">Evaluating...</p>'; }
  try {
    const res = await api('/api/edu/mains/evaluate', {
      method: 'POST',
      body: JSON.stringify({
        phone: STATE.phone, track: _eduDashCache?.student?.exam_goal || 'class_10',
        question_text, max_marks, answer_text, image_base64: _mainsImageB64, image_mime_type: _mainsImageMime,
        evaluation_mode, answer_key,
      }),
    });
    const sub = res.submission || {};
    _mainsImageB64 = '';
    if (document.getElementById('mainsPhotoName')) document.getElementById('mainsPhotoName').textContent = 'No photo attached';
    if (outBox) {
      outBox.innerHTML = `<h4>✅ ${esc(sub.score_awarded)} / ${esc(sub.max_marks)} Marks</h4><pre style="white-space:pre-wrap;font-family:inherit;font-size:12.5px;margin:6px 0;">${esc(sub.ai_feedback)}</pre>`;
      window.renderEduMathIn?.(outBox);
    }
    loadMainsHistory();
    loadSpoonfeedMission();
  } catch (e) { if (outBox) outBox.innerHTML = `<p class="sub">${esc(e.message)}</p>`; }
}
window.submitMainsForEvaluation = submitMainsForEvaluation;

async function loadParentWeeklyReportUi() {
  const box = document.getElementById('parentWeeklyReportBox');
  if (!box || !STATE.phone) return;
  box.classList.remove('hidden');
  box.innerHTML = '<p class="sub">Compiling 7-day Parent Report...</p>';
  try {
    const res = await api(`/api/edu/parent-report?phone=${encodeURIComponent(STATE.phone)}`);
    const rep = res.report || {};
    window._lastParentRepText = rep.whatsapp_share_text || rep.report_en || '';
    box.innerHTML = `<pre style="white-space:pre-wrap;font-family:inherit;font-size:12.5px;margin:0;">${esc(rep.report_en || '')}\n\n${esc(rep.report_ta || '')}</pre>`;
  } catch (e) {
    box.innerHTML = `<p class="sub">${esc(e.message)}</p>`;
  }
}
window.loadParentWeeklyReportUi = loadParentWeeklyReportUi;

async function sendParentWeeklyTelegramUi() {
  if (!STATE.phone) return;
  try {
    const res = await api('/api/edu/parent-report/send-telegram', {
      method: 'POST',
      body: JSON.stringify({ phone: STATE.phone, force: true }),
    });
    (window.suproToast || window.alert)(res.sent ? '✅ Weekly Parent Report sent free (₹0) via Telegram!' : (res.error || 'Telegram not linked yet'));
    loadParentWeeklyReportUi();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}
window.sendParentWeeklyTelegramUi = sendParentWeeklyTelegramUi;

async function shareParentWeeklyWhatsAppUi() {
  if (!window._lastParentRepText && STATE.phone) await loadParentWeeklyReportUi();
  const txt = window._lastParentRepText || 'AISOLOGY Weekly Student Report';
  window.open(`https://wa.me/?text=${encodeURIComponent(txt)}`, '_blank');
}
window.shareParentWeeklyWhatsAppUi = shareParentWeeklyWhatsAppUi;

async function loadMainsHistory() {
  const box = document.getElementById('mainsHistoryList');
  if (!box || !STATE.phone) return;
  try {
    const res = await api(`/api/edu/mains/history?phone=${encodeURIComponent(STATE.phone)}`, { cacheTtlMs: 30000 });
    box.innerHTML = (res.submissions || []).map((s) =>
      `<div class="list-row" style="cursor:default;"><div class="between"><h4>✍️ ${esc(s.paper_code)} — ${esc(s.score_awarded)}/${esc(s.max_marks)}</h4><small class="sub">${esc(String(s.created_at || '').slice(0, 10))}</small></div><p>${esc((s.question_text || '').slice(0, 110))}</p></div>`
    ).join('') || '<p class="sub">No evaluated copies yet.</p>';
  } catch {}
}
window.loadMainsHistory = loadMainsHistory;

async function loadRevisionDueQueue() {
  const box = document.getElementById('eduRevisionDueBox');
  if (!box || !STATE.phone) return;
  try {
    const res = await api(`/api/edu/revision/due?phone=${encodeURIComponent(STATE.phone)}`);
    box.innerHTML = (res.items || []).map((r) => `
      <div class="list-row" style="cursor:default;">
        <div class="between"><strong>🔁 ${esc(r.subject)} · ${esc(r.interval_days)}d</strong></div>
        <p style="margin:6px 0;font-weight:700;">${esc(r.front_text)}</p>
        <div class="row" style="margin-top:8px;gap:6px;">
          <button type="button" class="chip-btn" style="padding:4px 10px;font-size:11.5px;" onclick="reviewRevisionCard('${esc(r.id)}','hard')">Hard</button>
          <button type="button" class="chip-btn" style="padding:4px 10px;font-size:11.5px;" onclick="reviewRevisionCard('${esc(r.id)}','good')">Good</button>
          <button type="button" class="btn btn-wa" style="padding:4px 10px;font-size:11.5px;" onclick="reviewRevisionCard('${esc(r.id)}','easy')">Easy</button>
        </div>
      </div>
    `).join('') || '<p class="sub">Zero revision cards due right now.</p>';
  } catch {}
}
window.loadRevisionDueQueue = loadRevisionDueQueue;

async function reviewRevisionCard(revision_id, quality) {
  if (!STATE.phone || !revision_id) return;
  await api('/api/edu/revision/review', { method: 'POST', body: JSON.stringify({ phone: STATE.phone, revision_id, quality }) });
  loadRevisionDueQueue();
  loadSpoonfeedMission();
}
window.reviewRevisionCard = reviewRevisionCard;

async function loadTelegramAlertSettingsUi() {
  if (!STATE.phone) return;
  try {
    const res = await api(`/api/edu/telegram-alerts?phone=${encodeURIComponent(STATE.phone)}`);
    const badge = document.getElementById('tgAlertLinkBadge');
    if (badge) {
      badge.className = `badge ${res.telegram_linked ? 'ok' : 'amber'}`;
      badge.textContent = res.telegram_linked ? `Linked (@${res.telegram_username || 'Telegram'})` : 'Not Linked';
    }
    const linkEl = document.getElementById('tgAlertConnectLink');
    if (linkEl && res.connect_url) linkEl.href = res.connect_url;
    if (document.getElementById('tgHourlyChk')) document.getElementById('tgHourlyChk').checked = res.settings?.tg_hourly_alerts !== false;
    if (document.getElementById('tgDailyChk')) document.getElementById('tgDailyChk').checked = res.settings?.tg_daily_alerts !== false;
  } catch {}
}
window.loadTelegramAlertSettingsUi = loadTelegramAlertSettingsUi;

async function saveTelegramAlertSettingsUi() {
  if (!STATE.phone) return;
  const tg_hourly_alerts = Boolean(document.getElementById('tgHourlyChk')?.checked);
  const tg_daily_alerts = Boolean(document.getElementById('tgDailyChk')?.checked);
  await api('/api/edu/telegram-alerts', {
    method: 'POST',
    body: JSON.stringify({ phone: STATE.phone, tg_alerts_enabled: tg_hourly_alerts || tg_daily_alerts, tg_hourly_alerts, tg_daily_alerts }),
  });
  (window.suproToast || window.alert)('✅ Telegram alert settings saved');
}
window.saveTelegramAlertSettingsUi = saveTelegramAlertSettingsUi;

async function testTelegramAlertUi() {
  if (!STATE.phone) return;
  const res = await api('/api/edu/telegram-alerts', { method: 'POST', body: JSON.stringify({ phone: STATE.phone, test: true }) });
  (window.suproToast || window.alert)(res.test?.sent ? '✅ Sent Telegram study reminder!' : 'Tap Connect @Aishleetech_bot first.');
}
window.testTelegramAlertUi = testTelegramAlertUi;

async function pauseTelegramAlertsTodayUi() {
  if (!STATE.phone) return;
  await api('/api/edu/telegram-alerts', { method: 'POST', body: JSON.stringify({ phone: STATE.phone, pause_today: true }) });
  (window.suproToast || window.alert)('🔕 Study alerts paused for today');
  loadTelegramAlertSettingsUi();
}
window.pauseTelegramAlertsTodayUi = pauseTelegramAlertsTodayUi;

(async function boot() {
  renderQuickPrompts();
  if ('serviceWorker' in navigator) {
    const swPath = window.location.pathname.startsWith('/app') ? '/app/sw.js' : '/sw.js';
    navigator.serviceWorker.register(swPath).catch(() => {});
  }

  const params = new URLSearchParams(window.location.search);
  const magicToken = params.get('token');
  if (magicToken) {
    try {
      const payload = await api(`/api/auth/magic?token=${encodeURIComponent(magicToken)}`);
      applyAuthenticatedSession(payload);
      return;
    } catch (e) { showLoginMsg(e.message, true); }
  }

  if (STATE.token && STATE.phone) {
    try {
      const me = await api('/api/auth/me');
      if (me.authenticated) {
        applyAuthenticatedSession(me, { requirePinLock: true });
        return;
      }
    } catch {}
  }

  if (STATE.phone && document.getElementById('loginPhone')) {
    document.getElementById('loginPhone').value = STATE.phone;
  }
  if (window.location.pathname.startsWith('/app') || params.get('unlock') === '1') {
    window.openAuthDrawer?.('Sign in with WhatsApp OTP or 4-digit PIN.');
  }
})();

window.toggleTheme = toggleTheme;
window.toggleLang = toggleLang;
window.syncSuproOsLang = syncSuproOsLang;
window.refreshDashboardLanguageLabels = refreshDashboardLanguageLabels;
window.toggleSetup = toggleSetup;
window.openModal = openModal;
window.closeModal = closeModal;
window.startWhatsAppLogin = startWhatsAppLogin;
window.verifyOtpLogin = verifyOtpLogin;
window.verifyPinLogin = verifyPinLogin;
window.pinLoginGps = pinLoginGps;
window.logoutSession = logoutSession;
window.uploadWorkspacePhoto = uploadWorkspacePhoto;
window.toggleAppPinLock = toggleAppPinLock;
window.openPinLockModal = openPinLockModal;
window.unlockWithAppPin = unlockWithAppPin;
window.requestPinEditWhatsAppOtp = requestPinEditWhatsAppOtp;
window.verifyPinEditWhatsAppOtp = verifyPinEditWhatsAppOtp;
window.saveNewPinWithOtpTicket = saveNewPinWithOtpTicket;
window.pinAppGps = pinAppGps;
window.saveQuickSetup = saveQuickSetup;
window.enrollExamTrack = enrollExamTrack;
window.loadDailyTutoCapsule = loadDailyTutoCapsule;
window.markTutoDayComplete = markTutoDayComplete;
window.checkMarksCutoff = checkMarksCutoff;
window.loadQuiz = loadQuiz;
window.checkQuiz = checkQuiz;
window.askStudentTutor = askStudentTutor;
window.onOmniFilePicked = onOmniFilePicked;
window.clearOmniAttach = clearOmniAttach;
window.speakBotReply = speakBotReply;
window.startVoiceInput = startVoiceInput;
window.sendChat = sendChat;
window.enableFreeWebPush = enableFreeWebPush;
window.toggleAddFamilyLearnerDrawer = toggleAddFamilyLearnerDrawer;
window.saveNewFamilyLearnerUi = saveNewFamilyLearnerUi;
window.switchFamilyLearnerUi = switchFamilyLearnerUi;
window.deleteFamilyLearnerUi = deleteFamilyLearnerUi;
window.onTutoTrackOrBoardChange = onTutoTrackOrBoardChange;
window.onTutoTermChange = onTutoTermChange;
window.jumpToTermStartDay = jumpToTermStartDay;

let _eduYtPlayer = null;
let _eduYtPollTimer = null;

function extractYoutubeVideoId(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const m = s.match(/(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^\s&#]*&)*v=|embed\/|shorts\/|live\/|v\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i);
  if (m && m[1]) return m[1];
  return /^[A-Za-z0-9_-]{11}$/.test(s) ? s : '';
}

function toYoutubeEmbedUrl(rawUrl) {
  const vid = extractYoutubeVideoId(rawUrl);
  return vid ? `https://www.youtube-nocookie.com/embed/${vid}?enablejsapi=1&controls=0&rel=0&modestbranding=1&iv_load_policy=3&playsinline=1&fs=0&disablekb=1` : '';
}

function fmtEduTime(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function destroyEduYtPlayer() {
  if (_eduYtPollTimer) {
    clearInterval(_eduYtPollTimer);
    _eduYtPollTimer = null;
  }
  if (_eduYtPlayer && typeof _eduYtPlayer.destroy === 'function') {
    try { _eduYtPlayer.destroy(); } catch {}
  }
  _eduYtPlayer = null;
}

function closeTutOHourModal() {
  destroyEduYtPlayer();
  closeModal('modalTutOHourViewer');
}

function ensureYouTubeIframeApi() {
  if (window.YT && typeof window.YT.Player === 'function') {
    return Promise.resolve(window.YT);
  }
  if (window._suproYtApiPromise) return window._suproYtApiPromise;
  window._suproYtApiPromise = new Promise((resolve) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      try { if (typeof prevReady === 'function') prevReady(); } catch {}
      resolve(window.YT);
    };
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    tag.async = true;
    tag.onerror = () => resolve(null);
    document.head.appendChild(tag);
    setTimeout(() => resolve(window.YT && window.YT.Player ? window.YT : null), 4500);
  });
  return window._suproYtApiPromise;
}

async function mountCleanEduYoutubePlayer(videoId, sessionIdx) {
  destroyEduYtPlayer();
  const wrap = document.getElementById('eduYtWrapper');
  const stage = document.getElementById('eduYtStage');
  const shield = document.getElementById('eduYtOverlayShield');
  const shieldTitle = document.getElementById('eduYtShieldTitle');
  const shieldSub = document.getElementById('eduYtShieldSub');
  const shieldBtn = document.getElementById('eduYtShieldBtn');
  const playBtn = document.getElementById('eduYtPlayBtn');
  const seekInp = document.getElementById('eduYtSeek');
  const timeLbl = document.getElementById('eduYtTimeLbl');
  if (!wrap || !stage || !videoId) return;

  const showShield = (mode) => {
    if (!shield) return;
    if (mode === 'playing') {
      shield.style.display = 'none';
      if (playBtn) playBtn.textContent = '⏸ Pause';
      return;
    }
    shield.style.display = 'flex';
    if (playBtn) playBtn.textContent = '▶ Play';
    if (mode === 'ended') {
      if (shieldTitle) shieldTitle.textContent = '🎉 Lesson Complete!';
      if (shieldSub) shieldSub.textContent = 'Stay focused — no distracting suggestions shown.';
      if (shieldBtn) shieldBtn.textContent = '🔁 Replay Video';
    } else if (mode === 'error') {
      if (shieldTitle) shieldTitle.textContent = '⚠️ Video Restricted in Embedded View';
      if (shieldSub) shieldSub.textContent = 'This creator disabled educational embeds. Contact Admin to replace link.';
      if (shieldBtn) shieldBtn.textContent = 'Retry';
    } else {
      if (shieldTitle) shieldTitle.textContent = '⏸ Lesson Paused · Focus Mode';
      if (shieldSub) shieldSub.textContent = 'Ad-free educational player · Tap below to continue';
      if (shieldBtn) shieldBtn.textContent = '▶ Resume Lesson';
    }
  };

  const YT = await ensureYouTubeIframeApi();
  if (!YT || typeof YT.Player !== 'function') {
    const cleanSrc = toYoutubeEmbedUrl(videoId);
    stage.innerHTML = `<iframe src="${esc(cleanSrc)}" style="position:absolute;inset:0;width:100%;height:100%;border:0;" allow="autoplay; encrypted-media; picture-in-picture"></iframe>`;
    showShield('playing');
    return;
  }

  _eduYtPlayer = new YT.Player('eduYtStage', {
    host: 'https://www.youtube-nocookie.com',
    videoId,
    playerVars: {
      controls: 0,
      rel: 0,
      modestbranding: 1,
      iv_load_policy: 3,
      playsinline: 1,
      fs: 0,
      disablekb: 1,
      origin: window.location.origin,
    },
    events: {
      onReady: () => {
        showShield('paused');
        if (shieldBtn) shieldBtn.textContent = '▶ Start Focus Lesson';
      },
      onStateChange: (ev) => {
        if (ev.data === YT.PlayerState.PLAYING) showShield('playing');
        else if (ev.data === YT.PlayerState.PAUSED) showShield('paused');
        else if (ev.data === YT.PlayerState.ENDED) showShield('ended');
      },
      onError: () => showShield('error'),
    },
  });

  window._eduYtTogglePlay = () => {
    if (!_eduYtPlayer || typeof _eduYtPlayer.getPlayerState !== 'function') return;
    const st = _eduYtPlayer.getPlayerState();
    if (st === 1) _eduYtPlayer.pauseVideo();
    else {
      if (st === 0 && typeof _eduYtPlayer.seekTo === 'function') _eduYtPlayer.seekTo(0, true);
      _eduYtPlayer.playVideo();
    }
  };
  window._eduYtSeekDelta = (delta) => {
    if (!_eduYtPlayer || typeof _eduYtPlayer.getCurrentTime !== 'function') return;
    const cur = _eduYtPlayer.getCurrentTime() || 0;
    const dur = _eduYtPlayer.getDuration() || 0;
    const target = Math.max(0, Math.min(dur || cur + delta, cur + delta));
    _eduYtPlayer.seekTo(target, true);
  };
  window._eduYtSetRate = (rate) => {
    if (_eduYtPlayer && typeof _eduYtPlayer.setPlaybackRate === 'function') {
      _eduYtPlayer.setPlaybackRate(Number(rate) || 1);
    }
  };
  window._eduYtToggleFullscreen = () => {
    if (!document.fullscreenElement) {
      wrap.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  };
  window._eduYtScrubTo = (pct) => {
    if (!_eduYtPlayer || typeof _eduYtPlayer.getDuration !== 'function') return;
    const dur = _eduYtPlayer.getDuration() || 0;
    if (dur > 0) _eduYtPlayer.seekTo((Number(pct) / 100) * dur, true);
  };

  _eduYtPollTimer = setInterval(() => {
    if (!_eduYtPlayer || typeof _eduYtPlayer.getCurrentTime !== 'function') return;
    const cur = _eduYtPlayer.getCurrentTime() || 0;
    const dur = _eduYtPlayer.getDuration() || 0;
    if (timeLbl) timeLbl.textContent = `${fmtEduTime(cur)} / ${fmtEduTime(dur)}`;
    if (seekInp && dur > 0 && document.activeElement !== seekInp) {
      seekInp.value = String(Math.round((cur / dur) * 100));
    }
  }, 500);
}

function openTutOHourViewer(sessionIdx, mode) {
  const s = (_tutoState.currentSessions || [])[sessionIdx];
  if (!s) return;
  const badge = document.getElementById('hourViewBadge');
  const title = document.getElementById('hourViewTitle');
  const sub = document.getElementById('hourViewSub');
  const body = document.getElementById('hourViewBody');
  if (!body) return;

  if (badge) badge.textContent = `HOUR ${s.session_number} · ${s.time_window || s.slot_time || ''}`;
  if (title) title.textContent = `${s.subject || 'Lesson'}: ${s.topic_title || ''}`;
  if (sub) sub.textContent = `${s.mode || ''} · Clean Distraction-Free Focus Player`;

  const ytUrl = String(s.youtube_url || '').trim();
  const vid = extractYoutubeVideoId(ytUrl);
  const cUrl = String(s.content_url || '').trim();
  const aiJson = s.ai_content_json && typeof s.ai_content_json === 'object' ? s.ai_content_json : null;
  const aiMd = String(s.ai_content_markdown || '').trim();

  let html = '';
  if ((mode === 'youtube' || ytUrl) && vid) {
    html += `
      <div id="eduYtWrapper" style="background:#050b16;border:1px solid rgba(56,189,248,.24);border-radius:14px;overflow:hidden;margin-bottom:12px;">
        <div style="position:relative;padding-bottom:56.25%;height:0;background:#000;user-select:none;">
          <div id="eduYtStage" style="position:absolute;inset:0;width:100%;height:100%;"></div>
          <!-- Blocks YouTube upper chrome / share / channel redirect taps -->
          <div style="position:absolute;top:0;left:0;right:0;height:56px;z-index:4;background:transparent;" title="Distraction-Free AISOLOGY Classroom"></div>
          <!-- Blocks bottom-right YouTube logo redirect -->
          <div style="position:absolute;bottom:0;right:0;width:110px;height:44px;z-index:4;background:transparent;"></div>
          <!-- Center Focus Shield when paused/ended (completely hides suggested videos) -->
          <div id="eduYtOverlayShield" style="position:absolute;inset:0;z-index:5;background:rgba(4,10,22,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:18px;gap:10px;">
            <span class="ver-pill">AISOLOGY FOCUS CLASSROOM</span>
            <h4 id="eduYtShieldTitle" style="margin:0;font-size:17px;">▶ Ready to Learn</h4>
            <p id="eduYtShieldSub" class="sub" style="margin:0;max-width:340px;">Zero suggested videos · Zero distracting controls</p>
            <div class="row" style="gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px;">
              <button type="button" class="btn btn-wa" id="eduYtShieldBtn" onclick="window._eduYtTogglePlay?.()">▶ Start Focus Lesson</button>
              <button type="button" class="btn btn-soft" onclick="closeTutOHourModal();complete300x8SessionUI?.(_tutoState.lastCourseId||'school-std-10',Number(_tutoState.lastDayNumber||1),${Number(s.session_number || sessionIdx + 1)})">✅ Mark Hour ${Number(s.session_number || sessionIdx + 1)} Done</button>
            </div>
          </div>
        </div>
        <div style="padding:10px 12px;background:#0b1324;border-top:1px solid rgba(148,163,184,.18);display:flex;flex-direction:column;gap:8px;">
          <input id="eduYtSeek" type="range" min="0" max="100" value="0" style="width:100%;accent-color:#10b981;cursor:pointer;" oninput="window._eduYtScrubTo?.(this.value)" />
          <div class="between" style="gap:6px;flex-wrap:wrap;">
            <div class="row" style="gap:5px;flex-wrap:wrap;">
              <button type="button" class="btn btn-wa" style="padding:5px 10px;font-size:12px;" id="eduYtPlayBtn" onclick="window._eduYtTogglePlay?.()">▶ Play</button>
              <button type="button" class="chip-btn" style="padding:5px 9px;font-size:11.5px;" onclick="window._eduYtSeekDelta?.(-10)">↺ 10s</button>
              <button type="button" class="chip-btn" style="padding:5px 9px;font-size:11.5px;" onclick="window._eduYtSeekDelta?.(10)">10s ↻</button>
              <span id="eduYtTimeLbl" style="font-size:11.5px;color:#cbd5e1;font-variant-numeric:tabular-nums;margin-left:4px;">0:00 / 0:00</span>
            </div>
            <div class="row" style="gap:6px;">
              <select style="padding:4px 8px;font-size:11.5px;border-radius:8px;background:#111c33;color:#e2e8f0;border:1px solid rgba(148,163,184,.25);" onchange="window._eduYtSetRate?.(this.value)" title="Playback Speed">
                <option value="0.75">0.75×</option>
                <option value="1" selected>1.0×</option>
                <option value="1.25">1.25×</option>
                <option value="1.5">1.5×</option>
                <option value="2">2.0×</option>
              </select>
              <button type="button" class="chip-btn" style="padding:5px 9px;font-size:11.5px;" onclick="window._eduYtToggleFullscreen?.()">⛶ Focus Fullscreen</button>
            </div>
          </div>
        </div>
      </div>
    `;
  } else if (mode === 'youtube' && !ytUrl) {
    html += `<div class="status-note status-warn" style="margin-bottom:10px;">⏳ Admin video for Hour ${Number(s.session_number || sessionIdx + 1)} is being updated. Study the AI notes below in the meantime!</div>`;
  }
  if (cUrl) {
    html += `<div class="list-row" style="cursor:default;margin-bottom:10px;"><div class="between" style="flex-wrap:wrap;gap:6px;"><span>📄 External Study Content</span><a href="${esc(cUrl)}" target="_blank" rel="noopener" class="btn btn-blue" style="padding:5px 11px;font-size:11.5px;text-decoration:none;">Open Content Link ↗</a></div></div>`;
  }
  if (aiJson) {
    html += `<div class="list-row" style="cursor:default;">` +
      (aiJson.overview ? `<h4 style="margin-top:0;">📘 Concept Overview</h4><p style="white-space:pre-line;">${esc(aiJson.overview)}</p>` : '') +
      (aiJson.tamilExplanation ? `<h4>🇮🇳 தமிழ் விளக்கம்</h4><p style="white-space:pre-line;">${esc(aiJson.tamilExplanation)}</p>` : '') +
      (Array.isArray(aiJson.studyNotes) && aiJson.studyNotes.length
        ? `<h4>📝 Key Notes</h4>${aiJson.studyNotes.map((n) => `<p><strong>${esc(n.sectionTitle)}:</strong> ${esc(n.content)}</p>`).join('')}`
        : '') +
      (Array.isArray(aiJson.practiceQuiz) && aiJson.practiceQuiz.length
        ? `<h4>⚡ Quick Check</h4>${aiJson.practiceQuiz.map((q, qi) => `<div style="margin-top:8px;padding-top:6px;border-top:1px solid var(--line);"><strong>Q${qi + 1}. ${esc(q.question)}</strong><p style="margin:3px 0 0;color:var(--brand);">Answer: ${esc((q.options || [])[q.correctIndex ?? 0] || '')} — ${esc(q.explanation || '')}</p></div>`).join('')}`
        : '') +
      (aiJson.bedtimeRecap ? `<h4>🌙 Rapid Recap</h4><p style="white-space:pre-line;">${esc(aiJson.bedtimeRecap)}</p>` : '') +
      `</div>`;
  } else if (aiMd) {
    html += `<div class="list-row" style="cursor:default;"><h4 style="margin-top:0;">🤖 AI Study Content</h4><p style="white-space:pre-line;">${esc(aiMd)}</p></div>`;
  } else if (s.micro_note) {
    html += `<div class="list-row" style="cursor:default;"><p>${esc(s.micro_note)}</p></div>`;
  }
  html += `<div style="margin-top:12px;padding:10px 12px;border-radius:12px;background:rgba(168,85,247,0.10);border:1px solid rgba(168,85,247,0.32);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
    <span class="sub" style="font-size:11.5px;color:#e9d5ff;">💡 Highlight any line above or tap to get instant Tamil/English AI explanation:</span>
    <button type="button" class="btn btn-blue" style="padding:6px 12px;font-size:11.5px;" onclick="window.explainHighlightedLessonText?.('${esc(`${s.subject || 'Topic'}: ${s.topic_title || ''}`)}')">🧰 Explain Selection with SIA →</button>
  </div>`;
  body.innerHTML = html || '<p class="sub">No extra content attached for this hour yet.</p>';
  openModal('modalTutOHourViewer');
  window.renderEduMathIn?.(body);
  if ((mode === 'youtube' || ytUrl) && vid) {
    mountCleanEduYoutubePlayer(vid, sessionIdx).catch(() => {});
  }
}

window.explainHighlightedLessonText = function (fallbackTopic) {
  let selText = '';
  try { selText = String(window.getSelection?.()?.toString() || '').trim(); } catch {}
  const query = selText.length >= 4
    ? `Explain this concept simply with examples:\n"${selText.slice(0, 600)}"`
    : `Teach me step-by-step with key formulas and examples: ${fallbackTopic || 'Current Lesson'}`;
  closeTutOHourModal();
  switchWorkspaceTileView('edu_doubts');
  window.switchSiaToolboxTab?.('ask');
  const inp = document.getElementById('chatInput');
  if (inp) inp.value = query;
  window.askSiaToolboxUi?.('detailed');
};

const _admStudioState = {
  slots: [],
  track: 'class_10',
  board: 'ALL',
  day: 1,
};

async function loadAdminHourlyStudio() {
  const box = document.getElementById('admHourlyCardsBox');
  if (!box) return;
  const track = document.getElementById('admHourTrack')?.value || 'class_10';
  const board = document.getElementById('admHourBoard')?.value || 'ALL';
  const day = Math.max(1, Math.min(365, Number(document.getElementById('admHourDay')?.value || 1)));
  _admStudioState.track = track;
  _admStudioState.board = board;
  _admStudioState.day = day;

  box.innerHTML = '<p class="sub">Loading 8-hour curriculum studio...</p>';
  try {
    const res = await api(
      `/api/tuto/admin/hourly-plan?track=${encodeURIComponent(track)}&board=${encodeURIComponent(board)}&day=${day}&phone=${encodeURIComponent(STATE.phone || '')}`
    );
    _admStudioState.slots = res.hourly_slots || [];
    const gemBadge = document.getElementById('adminGeminiStatusBadge');
    if (gemBadge) {
      gemBadge.textContent = res.has_admin_gemini_key
        ? `✅ Admin Gemini Key Active (${res.gemini_key_source || 'mapped'})`
        : '⚠️ Map Gemini Key in Profile';
      gemBadge.className = res.has_admin_gemini_key ? 'badge ok' : 'badge amber';
    }
    const statBadge = document.getElementById('admHourStatusBadge');
    if (statBadge) {
      statBadge.textContent = res.is_custom
        ? `☁️ Customized & Live (${res.course_id})`
        : `📘 365 Baseline (${res.course_id})`;
      statBadge.className = res.is_custom ? 'badge ok' : 'badge info';
    }
    renderAdminHourlyStudioCards();
  } catch (e) {
    box.innerHTML = `<p class="sub">Failed to load day plan: ${esc(e.message)}</p>`;
  }
}

function renderAdminHourlyStudioCards() {
  const box = document.getElementById('admHourlyCardsBox');
  if (!box) return;
  box.innerHTML = (_admStudioState.slots || []).map((s, idx) => {
    const h = Number(s.hour_number || idx + 1);
    return `
      <div class="list-row" style="cursor:default;padding:12px;">
        <div class="between" style="gap:6px;flex-wrap:wrap;margin-bottom:6px;">
          <strong style="font-size:13px;">⏰ Hour ${h}/8 · ${esc(s.time_window || s.slot_time)}</strong>
          <button type="button" class="btn btn-blue" style="padding:4px 9px;font-size:11px;" id="admAiBtn_${h}" onclick="aiGenerateSingleAdminHour(${h})">✨ AI Create (Gemini)</button>
        </div>
        <div class="row" style="gap:6px;margin-bottom:6px;flex-wrap:wrap;">
          <input id="admSubj_${h}" type="text" value="${esc(s.subject || '')}" placeholder="Subject" style="flex:1;min-width:120px;font-size:12px;" />
          <input id="admMode_${h}" type="text" value="${esc(s.mode || '')}" placeholder="Focus Mode" style="flex:1;min-width:130px;font-size:12px;" />
        </div>
        <label style="font-size:11px;">Topic Title</label>
        <input id="admTopic_${h}" type="text" value="${esc(s.topic_title || '')}" placeholder="Hourly lesson topic" style="margin-bottom:6px;font-size:12.5px;" />
        <label style="font-size:11px;">Micro-Note / Summary</label>
        <textarea id="admNote_${h}" rows="2" placeholder="Hourly teaching summary..." style="margin-bottom:6px;font-size:12px;">${esc(s.micro_note || '')}</textarea>
        <label style="font-size:11px;">🎬 YouTube Video Link (Watch / Shorts / Embed URL)</label>
        <div class="row" style="gap:5px;margin-bottom:6px;">
          <input id="admYt_${h}" type="url" value="${esc(s.youtube_url || '')}" placeholder="https://www.youtube.com/watch?v=..." style="flex:1;font-size:12px;" />
          <button type="button" class="chip-btn" style="padding:5px 8px;font-size:11px;" onclick="const u=document.getElementById('admYt_${h}').value.trim();if(u)window.open(u,'_blank');">▶</button>
        </div>
        <label style="font-size:11px;">📄 Content / PDF / Textbook URL</label>
        <div class="row" style="gap:5px;margin-bottom:6px;">
          <input id="admContent_${h}" type="url" value="${esc(s.content_url || '')}" placeholder="https://..." style="flex:1;font-size:12px;" />
          <button type="button" class="chip-btn" style="padding:5px 8px;font-size:11px;" onclick="const u=document.getElementById('admContent_${h}').value.trim();if(u)window.open(u,'_blank');">📄</button>
        </div>
        <label style="font-size:11px;">🤖 AI Study Notes (English + தமிழ் · Shown to Students)</label>
        <textarea id="admAi_${h}" rows="3" placeholder="Click '✨ AI Create (Gemini)' or write detailed bilingual study notes..." style="font-size:11.5px;">${esc(s.ai_content_markdown || '')}</textarea>
      </div>
    `;
  }).join('');
}

function collectAdminHourlySlotsFromDom() {
  return (_admStudioState.slots || []).map((orig, idx) => {
    const h = Number(orig.hour_number || idx + 1);
    return {
      ...orig,
      hour_number: h,
      session_number: h,
      subject: document.getElementById(`admSubj_${h}`)?.value?.trim() || orig.subject || '',
      mode: document.getElementById(`admMode_${h}`)?.value?.trim() || orig.mode || '',
      topic_title: document.getElementById(`admTopic_${h}`)?.value?.trim() || orig.topic_title || '',
      micro_note: document.getElementById(`admNote_${h}`)?.value?.trim() ?? orig.micro_note ?? '',
      youtube_url: document.getElementById(`admYt_${h}`)?.value?.trim() || '',
      content_url: document.getElementById(`admContent_${h}`)?.value?.trim() || '',
      ai_content_markdown: document.getElementById(`admAi_${h}`)?.value?.trim() || '',
    };
  });
}

async function aiGenerateSingleAdminHour(hourNumber, quiet = false) {
  const btn = document.getElementById(`admAiBtn_${hourNumber}`);
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Gemini...'; }
  try {
    const curSlots = collectAdminHourlySlotsFromDom();
    const cur = curSlots[hourNumber - 1] || {};
    const res = await api('/api/tuto/admin/hourly-plan/ai-generate', {
      method: 'POST',
      timeoutMs: 28000,
      body: JSON.stringify({
        track: _admStudioState.track,
        board: _admStudioState.board,
        dayNumber: _admStudioState.day,
        hourNumber,
        subject: cur.subject,
        mode: cur.mode,
        topicTitle: cur.topic_title,
        microNote: cur.micro_note,
        youtubeUrl: cur.youtube_url,
        contentUrl: cur.content_url,
        phone: STATE.phone || '',
      }),
    });
    const genHour = res.hour || {};
    _admStudioState.slots[hourNumber - 1] = {
      ...cur,
      ...genHour,
      youtube_url: cur.youtube_url || genHour.youtube_url || '',
    };
    if (document.getElementById(`admTopic_${hourNumber}`) && genHour.topic_title) {
      document.getElementById(`admTopic_${hourNumber}`).value = genHour.topic_title;
    }
    if (document.getElementById(`admNote_${hourNumber}`) && genHour.micro_note) {
      document.getElementById(`admNote_${hourNumber}`).value = genHour.micro_note;
    }
    if (document.getElementById(`admAi_${hourNumber}`) && (res.ai_content_markdown || genHour.ai_content_markdown)) {
      document.getElementById(`admAi_${hourNumber}`).value = res.ai_content_markdown || genHour.ai_content_markdown;
    }
    if (!quiet) {
      (window.suproToast || window.alert)(`✨ Hour ${hourNumber} AI content generated (${res.source || 'Gemini'})! Click Save & Publish to push live.`);
    }
  } catch (e) {
    if (!quiet) (window.suproToast || window.alert)(e.message, true);
    throw e;
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✨ AI Create (Gemini)'; }
  }
}

async function aiGenerateMissingAdminHours() {
  const mainBtn = document.getElementById('admAiAllBtn');
  if (mainBtn) { mainBtn.disabled = true; mainBtn.textContent = '⏳ Generating Missing Hours...'; }
  try {
    const curSlots = collectAdminHourlySlotsFromDom();
    let count = 0;
    for (let i = 0; i < curSlots.length; i++) {
      if (!curSlots[i].ai_content_markdown) {
        await aiGenerateSingleAdminHour(i + 1, true);
        count++;
      }
    }
    (window.suproToast || window.alert)(count > 0 ? `✨ Generated Gemini AI content for ${count} hours! Now click Save & Publish.` : 'All 8 hours already have AI study content.');
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  } finally {
    if (mainBtn) { mainBtn.disabled = false; mainBtn.textContent = '✨ AI Create Missing Hours (Gemini)'; }
  }
}

async function saveAdminHourlyStudio() {
  const btn = document.getElementById('admSaveBtn');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Publishing...'; }
  try {
    const hourlySlots = collectAdminHourlySlotsFromDom();
    const res = await api('/api/tuto/admin/hourly-plan/save', {
      method: 'POST',
      body: JSON.stringify({
        track: _admStudioState.track,
        board: _admStudioState.board,
        dayNumber: _admStudioState.day,
        hourlySlots,
        updatedBy: STATE.phone || 'admin',
      }),
    });
    _admStudioState.slots = res.hourly_slots || hourlySlots;
    invalidateCache('/api/edu/');
    invalidateCache('/api/360/education/');
    const statBadge = document.getElementById('admHourStatusBadge');
    if (statBadge) {
      statBadge.textContent = `☁️ Customized & Live (${res.course_id})`;
      statBadge.className = 'badge ok';
    }
    (window.suproToast || window.alert)(`✅ ${res.message || 'Day plan published live to all learners!'}`);
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '💾 Save & Publish All 8 Hours'; }
  }
}

async function resetAdminHourlyStudio() {
  try {
    await api('/api/tuto/admin/hourly-plan/reset', {
      method: 'POST',
      body: JSON.stringify({
        track: _admStudioState.track,
        board: _admStudioState.board,
        dayNumber: _admStudioState.day,
      }),
    });
    invalidateCache('/api/edu/');
    invalidateCache('/api/360/education/');
    (window.suproToast || window.alert)(`↺ Day ${_admStudioState.day} reset to baseline 365 syllabus.`);
    await loadAdminHourlyStudio();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

function shiftAdminDay(delta) {
  const inp = document.getElementById('admHourDay');
  if (!inp) return;
  const next = Math.max(1, Math.min(365, (Number(inp.value) || 1) + Number(delta || 0)));
  inp.value = String(next);
  if (_admSubTab === 'testo') loadAdminTestoStudio();
  else loadAdminHourlyStudio();
}

function openAdminTelegramLink() {
  const cleanPhone = String(STATE.phone || '').replace(/\D/g, '').slice(-10);
  const arg = cleanPhone ? `admin_link_${cleanPhone}` : 'admin_link';
  window.open(`https://t.me/Aishleetech_bot?start=${encodeURIComponent(arg)}`, '_blank', 'noopener');
}

async function triggerAdminMissingVideosAlertUi() {
  const btn = document.getElementById('admCheckMissingBtn');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Checking...'; }
  try {
    const res = await api('/api/tuto/admin/check-missing-videos', {
      method: 'POST',
      body: JSON.stringify({ force: true }),
    });
    const list = res.courses || [];
    if (!list.length) {
      (window.suproToast || window.alert)('✅ All active learners already have curated Next-Day videos!');
    } else if (res.alertedCount > 0) {
      (window.suproToast || window.alert)(`📢 Sent Telegram alert to Admin for ${list.length} upcoming course plan(s)! Open @Aishleetech_bot to paste YouTube links.`);
    } else {
      (window.suproToast || window.alert)(`Found ${list.length} course(s) missing Next-Day videos. Connect Admin Telegram first!`, true);
    }
  } catch (e) {
    (window.suproToast || window.alert)(e.message || 'Failed to check missing videos', true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '📢 Alert Missing Next-Day Videos'; }
  }
}

let _admSubTab = 'tuto';
const _admTestoState = { slots: [], track: 'class_10', board: 'ALL', day: 1 };
let _admMediaImgB64 = '';
let _admMediaImgMime = 'image/jpeg';

function syncDynamicCatalogSelectors(customItems = []) {
  const adhoc = (customItems || []).filter((c) => Boolean(c && c.key));
  if (!adhoc.length) return;
  ['v2DayTrack', 'testoTrackSel', 'admHourTrack', 'newLearnerTrack'].forEach((id) => {
    const sel = document.getElementById(id);
    if (!sel) return;
    const prev = sel.value;
    let grp = sel.querySelector('optgroup[data-custom-group="1"]');
    if (!grp) {
      grp = document.createElement('optgroup');
      grp.label = '⭐ Custom & Ad-Hoc Courses';
      grp.dataset.customGroup = '1';
      sel.appendChild(grp);
    }
    grp.innerHTML = adhoc
      .map((c) => `<option value="${esc(c.key)}">${esc(c.label || c.key)}</option>`)
      .join('');
    if (prev && sel.querySelector(`option[value="${prev}"]`)) sel.value = prev;
  });
}

function switchAdminStudioSubTab(tab) {
  const allowed = ['users', 'tuto', 'testo', 'series', 'media', 'alerts', 'admito'];
  _admSubTab = allowed.includes(tab) ? tab : 'users';
  document.getElementById('admUsersPane')?.classList.toggle('hidden', _admSubTab !== 'users');
  document.getElementById('admTutOPane')?.classList.toggle('hidden', _admSubTab !== 'tuto');
  document.getElementById('admTestOPane')?.classList.toggle('hidden', _admSubTab !== 'testo');
  document.getElementById('admSeriesPane')?.classList.toggle('hidden', _admSubTab !== 'series');
  document.getElementById('admMediaPane')?.classList.toggle('hidden', _admSubTab !== 'media');
  document.getElementById('admAlertsPane')?.classList.toggle('hidden', _admSubTab !== 'alerts');
  document.getElementById('admAdmitoPane')?.classList.toggle('hidden', _admSubTab !== 'admito');

  const btnMap = {
    users: 'admSubTabUsers',
    tuto: 'admSubTabTutO',
    testo: 'admSubTabTestO',
    series: 'admSubTabSeries',
    media: 'admSubTabMedia',
    alerts: 'admSubTabAlerts',
    admito: 'admSubTabAdmito',
  };
  Object.entries(btnMap).forEach(([k, id]) => {
    const b = document.getElementById(id);
    if (b) b.className = `btn ${_admSubTab === k ? 'btn-wa' : 'btn-soft'}`;
  });
  if (_admSubTab === 'users') loadAdminUsersCrm();
  else if (_admSubTab === 'testo') loadAdminTestoStudio();
  else if (_admSubTab === 'series') loadAdminSeriesManager();
  else if (_admSubTab === 'media') loadAdminMediaResourcesList();
  else if (_admSubTab === 'alerts') loadAdminBroadcastAlertsUi(true);
  else if (_admSubTab === 'admito') window.loadAdminAdmitoDossiers?.();
  else loadAdminHourlyStudio();
}

let _crmSearchTimer = null;
function debounceLoadAdminUsersCrm() {
  clearTimeout(_crmSearchTimer);
  _crmSearchTimer = setTimeout(() => loadAdminUsersCrm(), 260);
}
window.debounceLoadAdminUsersCrm = debounceLoadAdminUsersCrm;

async function loadAdminUsersCrm() {
  const box = document.getElementById('admUsersListBox');
  const q = document.getElementById('admCrmSearchInp')?.value?.trim() || '';
  const roleF = document.getElementById('admCrmRoleFilter')?.value || 'all';
  const adminPhone = String(STATE.phone || '').replace(/\D/g, '').slice(-10);
  if (!adminPhone) return;
  try {
    const res = await api(
      `/api/edu/admin/users?admin_phone=${encodeURIComponent(adminPhone)}&search=${encodeURIComponent(q)}&role=${encodeURIComponent(roleF)}`
    );
    const st = res.stats || {};
    if (document.getElementById('crmStatTotalUsers')) document.getElementById('crmStatTotalUsers').textContent = String(st.total_users ?? 0);
    if (document.getElementById('crmStatStudents')) document.getElementById('crmStatStudents').textContent = String(st.student_count ?? 0);
    if (document.getElementById('crmStatRoles')) {
      document.getElementById('crmStatRoles').textContent = `${Number(st.educator_count || 0)}T / ${Number(st.parent_count || 0)}P / ${Number(st.counselor_count || 0)}C`;
    }
    if (document.getElementById('crmStatCbts')) document.getElementById('crmStatCbts').textContent = String(st.total_cbt_attempts ?? 0);
    if (document.getElementById('crmStatStaff')) {
      document.getElementById('crmStatStaff').textContent = `${Number(st.active_staff_count || 0)} Staff · ${Number(st.custom_courses_count || 0)} Custom`;
    }
    if (!box) return;
    const users = res.users || [];
    if (!users.length) {
      box.innerHTML = '<p class="sub">No matching users found.</p>';
      return;
    }
    box.innerHTML = users.map((u) => {
      const ph = esc(u.phone);
      const roleSelId = `crmRoleSel_${ph}`;
      const staffSelId = `crmStaffSel_${ph}`;
      const pinInpId = `crmPinInp_${ph}`;
      const trkInpId = `crmTrkSel_${ph}`;
      const dayInpId = `crmDayInp_${ph}`;
      return `
        <div class="list-row" style="cursor:default;padding:12px;">
          <div class="between" style="gap:8px;flex-wrap:wrap;">
            <div>
              <strong style="font-size:14px;">${u.is_admin ? '🛡️ ' : ''}${esc(u.full_name)}</strong>
              <span class="badge ok" style="font-size:10.5px;margin-left:4px;">@${ph}</span>
              <span class="badge ${u.is_admin ? 'amber' : 'info'}" style="font-size:10.5px;margin-left:4px;">${esc(String(u.app_role || 'student').toUpperCase())}</span>
              ${u.staff_role ? `<span class="badge" style="font-size:10px;margin-left:4px;border-color:rgba(56,189,248,.4);color:#7dd3fc;">Staff: ${esc(u.staff_role)} (${esc(u.staff_pincode || 'ALL')})</span>` : ''}
            </div>
            <div class="row" style="gap:5px;flex-wrap:wrap;">
              <small class="sub">📍 ${esc(u.district || 'TN')} ${esc(u.pincode ? `(${u.pincode})` : '')} · ${esc(String(u.exam_goal || 'class_10').toUpperCase())} (${esc(u.school_board || 'TNSB')}) · Day ${Number(u.unlocked_day || 1)} · ${Number(u.total_xp || 0)} XP</small>
            </div>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px;align-items:center;">
            <select id="${roleSelId}" style="width:155px;font-size:11.5px;" title="App Role">
              ${[
                ['student', '🎓 Student'],
                ['parent', '👪 Parent / Guardian'],
                ['educator', '📘 Teacher / Coach'],
                ['counselor', '🧭 Counselor'],
                ['admin', '🛡️ Admin'],
              ]
                .map(([val, lbl]) => `<option value="${val}" ${u.app_role === val ? 'selected' : ''}>${lbl}</option>`)
                .join('')}
            </select>
            <select id="${staffSelId}" style="width:165px;font-size:11.5px;" title="Management Authority">
              <option value="none" ${!u.staff_role ? 'selected' : ''}>Standard User</option>
              <option value="pincode_manager" ${u.staff_role === 'pincode_manager' ? 'selected' : ''}>Pincode Manager</option>
              <option value="pincode_admin" ${u.staff_role === 'pincode_admin' ? 'selected' : ''}>Pincode Admin</option>
              <option value="app_admin" ${u.staff_role === 'app_admin' ? 'selected' : ''}>App Super Admin</option>
            </select>
            <input id="${pinInpId}" type="text" value="${esc(u.staff_pincode || u.pincode || 'ALL')}" placeholder="Pincode / ALL" style="width:92px;font-size:11.5px;" />
            <button type="button" class="btn btn-wa" style="padding:5px 11px;font-size:11.5px;" onclick="saveCrmUserRoleUi('${ph}')">💾 Update Role</button>
            <select id="${trkInpId}" style="width:130px;font-size:11.5px;" title="Assigned Course">
              ${['lkg', 'ukg', 'class_6', 'class_8', 'class_10', 'class_11', 'class_12', 'college_ug', 'college_engg', 'neet', 'jee', 'tnpsc_4', 'tnpsc_2', 'upsc']
                .map((tk) => `<option value="${tk}" ${String(u.exam_goal || '').toLowerCase() === tk ? 'selected' : ''}>${tk.toUpperCase()}</option>`)
                .join('')}
            </select>
            <input id="${dayInpId}" type="number" min="1" max="365" value="${Number(u.unlocked_day || 1)}" style="width:64px;font-size:11.5px;text-align:center;" title="Unlocked Day" />
            <button type="button" class="btn btn-blue" style="padding:5px 10px;font-size:11.5px;" onclick="saveCrmUserCourseUi('${ph}')">📚 Set Day/Track</button>
          </div>
        </div>
      `;
    }).join('');
  } catch (e) {
    if (box) box.innerHTML = `<p class="sub">${esc(e.message)}</p>`;
  }
}
window.loadAdminUsersCrm = loadAdminUsersCrm;

async function saveCrmUserRoleUi(targetPhone) {
  const appRole = document.getElementById(`crmRoleSel_${targetPhone}`)?.value || 'student';
  const staffRole = document.getElementById(`crmStaffSel_${targetPhone}`)?.value || 'none';
  const pincode = document.getElementById(`crmPinInp_${targetPhone}`)?.value?.trim() || 'ALL';
  try {
    await api('/api/edu/admin/users/role', {
      method: 'POST',
      body: JSON.stringify({
        admin_phone: STATE.phone,
        target_phone: targetPhone,
        app_role: appRole,
        staff_role: staffRole,
        pincode,
      }),
    });
    (window.suproToast || window.alert)(`✅ Updated @${targetPhone} -> ${appRole.toUpperCase()}`);
    loadAdminUsersCrm();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}
window.saveCrmUserRoleUi = saveCrmUserRoleUi;

async function saveCrmUserCourseUi(targetPhone) {
  const trackKey = document.getElementById(`crmTrkSel_${targetPhone}`)?.value || 'class_10';
  const unlockedDay = Number(document.getElementById(`crmDayInp_${targetPhone}`)?.value || 1);
  try {
    await api('/api/edu/admin/users/course', {
      method: 'POST',
      body: JSON.stringify({
        admin_phone: STATE.phone,
        target_phone: targetPhone,
        track_key: trackKey,
        unlocked_day: unlockedDay,
      }),
    });
    (window.suproToast || window.alert)(`✅ Updated @${targetPhone} course (${trackKey}) to Day ${unlockedDay}`);
    loadAdminUsersCrm();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}
window.saveCrmUserCourseUi = saveCrmUserCourseUi;

function setAdminDayPreset(dayNum) {
  const inp = document.getElementById('admHourDay');
  if (inp) inp.value = String(dayNum);
  if (_admSubTab === 'testo') loadAdminTestoStudio();
  else loadAdminHourlyStudio();
}

function openAdminTestoTelegramCommand() {
  const cleanPhone = String(STATE.phone || '').replace(/\D/g, '').slice(-10);
  const arg = cleanPhone ? `admin_link_${cleanPhone}` : 'admintesto';
  window.open(`https://t.me/Aishleetech_bot?start=${encodeURIComponent(arg)}`, '_blank', 'noopener');
}

async function triggerAdminTestoMissingAlertUi() {
  const btn = document.getElementById('admTestoAlertBtn');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Checking...'; }
  try {
    const res = await api('/api/testo/admin/check-missing', { method: 'POST', body: JSON.stringify({ force: true }) });
    const list = res.courses || [];
    if (!list.length) {
      (window.suproToast || window.alert)('✅ All Next-Day TestO CBT exams & explainer videos are configured!');
    } else if (res.alertedCount > 0) {
      (window.suproToast || window.alert)(`📢 Sent TestO Next-Day Telegram alert for ${list.length} course(s)! Check @Aishleetech_bot.`);
    } else {
      (window.suproToast || window.alert)(`Found ${list.length} course(s) needing TestO setup. Connect Admin Telegram first.`, true);
    }
  } catch (e) {
    (window.suproToast || window.alert)(e.message || 'Alert failed', true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '📢 Alert Missing Next-Day TestO'; }
  }
}

async function loadAdminTestoStudio() {
  const box = document.getElementById('admTestoCardsBox');
  if (!box) return;
  const track = document.getElementById('admHourTrack')?.value || 'class_10';
  const board = document.getElementById('admHourBoard')?.value || 'ALL';
  const day = Math.max(1, Math.min(365, Number(document.getElementById('admHourDay')?.value || 1)));
  _admTestoState.track = track;
  _admTestoState.board = board;
  _admTestoState.day = day;

  box.innerHTML = '<p class="sub">Loading 8-Hour Secure CBT Exams...</p>';
  try {
    const res = await api(
      `/api/testo/admin/day-plan?track=${encodeURIComponent(track)}&board=${encodeURIComponent(board)}&day=${day}&phone=${encodeURIComponent(STATE.phone || '')}`
    );
    _admTestoState.slots = res.slots || [];
    const gemBadge = document.getElementById('adminGeminiStatusBadge');
    if (gemBadge) {
      gemBadge.textContent = res.has_admin_gemini_key
        ? `✅ Admin Gemini Key Active (${res.gemini_key_source || 'mapped'})`
        : '⚠️ Map Gemini Key in Profile';
      gemBadge.className = res.has_admin_gemini_key ? 'badge ok' : 'badge amber';
    }
    renderAdminTestoCards();
  } catch (e) {
    box.innerHTML = `<p class="sub">Failed to load TestO CBT studio: ${esc(e.message)}</p>`;
  }
}

function renderAdminTestoCards() {
  const box = document.getElementById('admTestoCardsBox');
  if (!box) return;
  box.innerHTML = (_admTestoState.slots || []).map((s) => {
    const h = Number(s.hour_number);
    const isStrict = s.strict_cbt !== false;
    const isFs = s.enforce_fullscreen !== false;
    const isCopy = s.block_copy_paste !== false;
    const isTab = s.track_tab_switches !== false;
    const isShufQ = s.shuffle_questions !== false;
    const isShufO = s.shuffle_options !== false;
    return `
      <div class="list-row" style="cursor:default;padding:12px;">
        <div class="between" style="gap:6px;flex-wrap:wrap;margin-bottom:6px;">
          <strong style="font-size:13px;">📝 Hour ${h}/8 · ${esc(s.slot_time)} ${s.has_custom_questions ? `<span class="badge ok" style="font-size:10px;">☁️ ${Number(s.question_count)} Qs Live</span>` : '<span class="badge info" style="font-size:10px;">Bank Fallback</span>'} ${isStrict ? '<span class="badge amber" style="font-size:10px;">🔒 Strict</span>' : '<span class="badge info" style="font-size:10px;">🔓 Open</span>'}</strong>
          <button type="button" class="btn btn-blue" style="padding:4px 9px;font-size:11px;" id="admTestoAiBtn_${h}" onclick="aiGenerateAdminTestoHour(${h})">✨ AI Create CBT (Gemini)</button>
        </div>
        <div class="row" style="gap:6px;margin-bottom:6px;">
          <input id="admTestoTitle_${h}" type="text" value="${esc(s.exam_title || '')}" placeholder="Exam Title" style="flex:1;font-size:12px;" />
          <input id="admTestoSubj_${h}" type="text" value="${esc(s.subject || '')}" placeholder="Subject" style="width:125px;font-size:12px;" />
        </div>
        <input id="admTestoScope_${h}" type="text" value="${esc(s.syllabus_scope || '')}" placeholder="Syllabus scope / topic" style="margin-bottom:6px;font-size:11.5px;" />
        <div class="row" style="gap:6px;margin-bottom:6px;flex-wrap:wrap;">
          <label style="font-size:10.5px;">Mins <input id="admTestoMin_${h}" type="number" min="3" max="180" value="${Number(s.duration_minutes || 20)}" style="width:52px;padding:3px;" /></label>
          <label style="font-size:10.5px;">+Mark <input id="admTestoPos_${h}" type="number" step="0.25" value="${Number(s.positive_mark || 1)}" style="width:50px;padding:3px;" /></label>
          <label style="font-size:10.5px;">-Neg <input id="admTestoNeg_${h}" type="number" step="0.25" value="${Number(s.negative_mark || 0)}" style="width:50px;padding:3px;" /></label>
          <label style="font-size:10.5px;">MaxViol <input id="admTestoMaxViol_${h}" type="number" min="0" max="15" value="${Number(s.max_violations ?? (isStrict ? 3 : 0))}" style="width:46px;padding:3px;" /></label>
          <label style="font-size:10.5px;display:flex;align-items:center;gap:4px;"><input id="admTestoCalc_${h}" type="checkbox" ${s.allow_calculator ? 'checked' : ''} /> 🧮 Calc</label>
        </div>
        <div class="row" style="gap:8px;margin-bottom:6px;padding:6px 8px;border-radius:8px;background:rgba(15,23,42,.5);border:1px solid var(--line);flex-wrap:wrap;">
          <label style="font-size:10.5px;display:flex;align-items:center;gap:4px;font-weight:700;color:${isStrict ? '#fde68a' : '#7dd3fc'};"><input id="admTestoStrict_${h}" type="checkbox" ${isStrict ? 'checked' : ''} onchange="toggleAdminTestoMasterSecurity(${h}, this.checked)" /> 🔒 Strict Security</label>
          <label style="font-size:10.5px;display:flex;align-items:center;gap:4px;"><input id="admTestoFs_${h}" type="checkbox" ${isFs ? 'checked' : ''} onchange="syncAdminTestoStrictCheckbox(${h})" /> ⛶ Fullscrn Lock</label>
          <label style="font-size:10.5px;display:flex;align-items:center;gap:4px;"><input id="admTestoCopy_${h}" type="checkbox" ${isCopy ? 'checked' : ''} onchange="syncAdminTestoStrictCheckbox(${h})" /> 🚫 Block Copy</label>
          <label style="font-size:10.5px;display:flex;align-items:center;gap:4px;"><input id="admTestoTab_${h}" type="checkbox" ${isTab ? 'checked' : ''} onchange="syncAdminTestoStrictCheckbox(${h})" /> 👁️ Tab Auto-Submit</label>
          <label style="font-size:10.5px;display:flex;align-items:center;gap:4px;"><input id="admTestoShufQ_${h}" type="checkbox" ${isShufQ ? 'checked' : ''} /> 🔀 Shuf Q</label>
          <label style="font-size:10.5px;display:flex;align-items:center;gap:4px;"><input id="admTestoShufO_${h}" type="checkbox" ${isShufO ? 'checked' : ''} /> 🎲 Shuf Opt</label>
        </div>
        <label style="font-size:11px;">🎥 Exam Explainer / Solution YouTube Link</label>
        <div class="row" style="gap:5px;margin-bottom:6px;">
          <input id="admTestoYt_${h}" type="url" value="${esc(s.youtube_url || '')}" placeholder="https://youtu.be/... or https://youtube.com/watch?v=..." style="flex:1;font-size:12px;" />
          <button type="button" class="chip-btn" style="padding:5px 8px;font-size:11px;" onclick="const u=document.getElementById('admTestoYt_${h}').value.trim();if(u)previewAdminVideoUrl(u,'Hour ${h} TestO Video')">▶</button>
        </div>
        <label style="font-size:11px;">📋 Google Form Exam Link (Optional)</label>
        <input id="admTestoForm_${h}" type="url" value="${esc(s.google_form_url || '')}" placeholder="https://docs.google.com/forms/... or https://forms.gle/..." style="margin-bottom:8px;font-size:12px;" />
        <div class="between" style="gap:6px;flex-wrap:wrap;">
          <span class="sub" style="font-size:11px;">Pattern: ${esc(s.mode || 'Standard')} · Pass ${Number(s.passing_pct || 40)}%</span>
          <button type="button" class="btn btn-wa" style="padding:5px 12px;font-size:11.5px;" onclick="saveAdminTestoHour(${h})">💾 Save &amp; Publish Hour ${h}</button>
        </div>
      </div>
    `;
  }).join('');
}

function previewAdminVideoUrl(url, title) {
  const vid = extractYoutubeVideoId(url);
  if (!vid) return (window.suproToast || window.alert)('Enter a valid YouTube URL first', true);
  const badge = document.getElementById('hourViewBadge');
  const tEl = document.getElementById('hourViewTitle');
  const sEl = document.getElementById('hourViewSub');
  const body = document.getElementById('hourViewBody');
  if (badge) badge.textContent = 'ADMIN VIDEO PREVIEW';
  if (tEl) tEl.textContent = title || 'Exam Discussion Video';
  if (sEl) sEl.textContent = 'Clean Educational Player Preview (No Suggested Videos)';
  if (body) {
    body.innerHTML = buildCleanYoutubePlayerMarkup(vid, 0, false);
  }
  openModal('modalTutOHourViewer');
  mountCleanEduYoutubePlayer(vid, 0).catch(() => {});
}

function toggleAdminTestoMasterSecurity(h, checked) {
  const isStrict = Boolean(checked);
  ['Fs', 'Copy', 'Tab'].forEach((k) => {
    const el = document.getElementById(`admTesto${k}_${h}`);
    if (el) el.checked = isStrict;
  });
  const mv = document.getElementById(`admTestoMaxViol_${h}`);
  if (mv) mv.value = isStrict ? String(Math.max(1, Number(mv.value || 3))) : '0';
}

function syncAdminTestoStrictCheckbox(h) {
  const fs = Boolean(document.getElementById(`admTestoFs_${h}`)?.checked);
  const cp = Boolean(document.getElementById(`admTestoCopy_${h}`)?.checked);
  const tb = Boolean(document.getElementById(`admTestoTab_${h}`)?.checked);
  const master = document.getElementById(`admTestoStrict_${h}`);
  const mv = document.getElementById(`admTestoMaxViol_${h}`);
  const anyStrict = fs || cp || tb;
  if (master) master.checked = anyStrict;
  if (mv) mv.value = anyStrict ? String(Math.max(1, Number(mv.value || 3))) : '0';
}

function readAdminTestoHourSecurityPayload(h) {
  const strictCbt = Boolean(document.getElementById(`admTestoStrict_${h}`)?.checked);
  return {
    durationMinutes: Number(document.getElementById(`admTestoMin_${h}`)?.value || 20),
    positiveMark: Number(document.getElementById(`admTestoPos_${h}`)?.value || 1),
    negativeMark: Number(document.getElementById(`admTestoNeg_${h}`)?.value || 0),
    strictCbt,
    enforceFullscreen: Boolean(document.getElementById(`admTestoFs_${h}`)?.checked),
    blockCopyPaste: Boolean(document.getElementById(`admTestoCopy_${h}`)?.checked),
    trackTabSwitches: Boolean(document.getElementById(`admTestoTab_${h}`)?.checked),
    shuffleQuestions: Boolean(document.getElementById(`admTestoShufQ_${h}`)?.checked),
    shuffleOptions: Boolean(document.getElementById(`admTestoShufO_${h}`)?.checked),
    allowCalculator: Boolean(document.getElementById(`admTestoCalc_${h}`)?.checked),
    maxViolations: strictCbt ? Math.max(1, Number(document.getElementById(`admTestoMaxViol_${h}`)?.value || 3)) : 0,
  };
}

async function applyAdminTestoSecurityPreset(preset) {
  const slots = _admTestoState.slots || [];
  if (!slots.length) return;
  const presets = {
    open_practice: { strict: false, fs: false, copy: false, tab: false, mv: 0, calc: true, shufQ: false, shufO: false },
    board_standard: { strict: true, fs: true, copy: true, tab: true, mv: 5, calc: false, shufQ: true, shufO: true },
    banking_strict: { strict: true, fs: true, copy: true, tab: true, mv: 3, calc: true, shufQ: true, shufO: true },
  };
  const cfg = presets[preset] || presets.board_standard;
  slots.forEach((s) => {
    const h = Number(s.hour_number);
    const setChk = (id, v) => { const el = document.getElementById(id); if (el) el.checked = v; };
    setChk(`admTestoStrict_${h}`, cfg.strict);
    setChk(`admTestoFs_${h}`, cfg.fs);
    setChk(`admTestoCopy_${h}`, cfg.copy);
    setChk(`admTestoTab_${h}`, cfg.tab);
    setChk(`admTestoShufQ_${h}`, cfg.shufQ);
    setChk(`admTestoShufO_${h}`, cfg.shufO);
    setChk(`admTestoCalc_${h}`, cfg.calc);
    const mv = document.getElementById(`admTestoMaxViol_${h}`);
    if (mv) mv.value = String(cfg.mv);
  });
  try {
    await Promise.all(
      slots.map((s) => {
        const h = Number(s.hour_number);
        const sec = readAdminTestoHourSecurityPayload(h);
        return api('/api/testo/admin/day-plan/save', {
          method: 'POST',
          body: JSON.stringify({
            track: _admTestoState.track,
            board: _admTestoState.board,
            dayNumber: _admTestoState.day,
            hourNumber: h,
            examTitle: document.getElementById(`admTestoTitle_${h}`)?.value?.trim() || s.exam_title,
            subject: document.getElementById(`admTestoSubj_${h}`)?.value?.trim() || s.subject || 'General',
            syllabusScope: document.getElementById(`admTestoScope_${h}`)?.value?.trim() || s.syllabus_scope || '',
            ...sec,
            youtubeUrl: document.getElementById(`admTestoYt_${h}`)?.value?.trim() || s.youtube_url || '',
            googleFormUrl: document.getElementById(`admTestoForm_${h}`)?.value?.trim() || s.google_form_url || '',
            questions: s.questions || [],
            updatedBy: STATE.phone || 'admin',
          }),
        });
      })
    );
    (window.suproToast || window.alert)(`✅ Applied & Published '${preset}' security policy across all 8 Hours for Day ${_admTestoState.day}!`);
    await loadAdminTestoStudio();
  } catch (e) {
    (window.suproToast || window.alert)(e.message || 'Preset update failed', true);
  }
}

async function aiGenerateAdminTestoHour(h) {
  const btn = document.getElementById(`admTestoAiBtn_${h}`);
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Gemini...'; }
  try {
    const sec = readAdminTestoHourSecurityPayload(h);
    const res = await api('/api/testo/admin/day-plan/ai-generate', {
      method: 'POST',
      timeoutMs: 32000,
      body: JSON.stringify({
        track: _admTestoState.track,
        board: _admTestoState.board,
        dayNumber: _admTestoState.day,
        hourNumber: h,
        subject: document.getElementById(`admTestoSubj_${h}`)?.value?.trim() || 'General',
        topicTitle: document.getElementById(`admTestoScope_${h}`)?.value?.trim() || document.getElementById(`admTestoTitle_${h}`)?.value?.trim() || '',
        youtubeUrl: document.getElementById(`admTestoYt_${h}`)?.value?.trim() || '',
        questionCount: 10,
        ...sec,
        phone: STATE.phone || '',
        autoPublish: true,
      }),
    });
    (window.suproToast || window.alert)(`✨ Generated & Published ${res.question_count} Bilingual CBT Qs via ${res.model}!`);
    await loadAdminTestoStudio();
  } catch (e) {
    (window.suproToast || window.alert)(e.message || 'AI CBT generation failed', true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✨ AI Create CBT (Gemini)'; }
  }
}

async function saveAdminTestoHour(h) {
  try {
    const existing = (_admTestoState.slots || []).find((x) => Number(x.hour_number) === Number(h)) || {};
    const sec = readAdminTestoHourSecurityPayload(h);
    await api('/api/testo/admin/day-plan/save', {
      method: 'POST',
      body: JSON.stringify({
        track: _admTestoState.track,
        board: _admTestoState.board,
        dayNumber: _admTestoState.day,
        hourNumber: h,
        examTitle: document.getElementById(`admTestoTitle_${h}`)?.value?.trim() || existing.exam_title,
        subject: document.getElementById(`admTestoSubj_${h}`)?.value?.trim() || existing.subject || 'General',
        syllabusScope: document.getElementById(`admTestoScope_${h}`)?.value?.trim() || '',
        ...sec,
        youtubeUrl: document.getElementById(`admTestoYt_${h}`)?.value?.trim() || '',
        googleFormUrl: document.getElementById(`admTestoForm_${h}`)?.value?.trim() || '',
        questions: existing.questions || [],
        updatedBy: STATE.phone || 'admin',
      }),
    });
    (window.suproToast || window.alert)(`✅ Published Day ${_admTestoState.day} Hour ${h} TestO CBT live to all logged-in learners!`);
    await loadAdminTestoStudio();
  } catch (e) {
    (window.suproToast || window.alert)(e.message || 'Save failed', true);
  }
}

async function syncAdminTutoTopicsToTestoUi() {
  try {
    const track = document.getElementById('admHourTrack')?.value || 'class_10';
    const board = document.getElementById('admHourBoard')?.value || 'ALL';
    const dayNumber = Math.max(1, Math.min(365, Number(document.getElementById('admHourDay')?.value || 1)));
    const res = await api('/api/testo/admin/sync-from-tuto', {
      method: 'POST',
      body: JSON.stringify({ track, board, dayNumber, updatedBy: STATE.phone || 'admin' }),
    });
    (window.suproToast || window.alert)(`🔗 Synced ${res.synced_hours || 8} TutO Hour topics into TestO CBTs for Day ${dayNumber}!`);
    await loadAdminTestoStudio();
  } catch (e) {
    (window.suproToast || window.alert)(e.message || 'Sync failed', true);
  }
}

async function loadAdminSeriesManager() {
  const track = document.getElementById('admHourTrack')?.value || 'class_10';
  const board = document.getElementById('admHourBoard')?.value || 'ALL';
  const box = document.getElementById('admSeriesManagerBox');
  const coursesBox = document.getElementById('admCustomCoursesList');
  if (!box) return;
  box.innerHTML = '<p class="sub">Loading Separate Test Series &amp; Custom Courses...</p>';
  try {
    const [serRes, courseRes] = await Promise.all([
      api(`/api/testo/admin/series?track=${encodeURIComponent(track)}&board=${encodeURIComponent(board)}&allTracks=1&phone=${encodeURIComponent(STATE.phone || '')}`),
      api('/api/testo/courses?includeUnpublished=1').catch(() => ({ courses: [] })),
    ]);
    const customCourses = (courseRes.courses || []).filter((c) => c.is_adhoc);
    syncDynamicCatalogSelectors(customCourses);
    if (coursesBox) {
      coursesBox.innerHTML = customCourses.length
        ? `<div class="row" style="gap:5px;flex-wrap:wrap;">${customCourses.map((c) => `<span class="badge info">⭐ ${esc(c.label)} (${esc(c.key)}) <button type="button" style="border:0;background:transparent;color:#fda4af;cursor:pointer;margin-left:4px;" onclick="deleteAdminAdhocCourseUi(${JSON.stringify(c.key)})">✕</button></span>`).join('')}</div>`
        : '<span class="sub" style="font-size:11px;">No custom ad-hoc courses added yet.</span>';
    }
    const list = serRes.series || [];
    if (!list.length) {
      box.innerHTML = '<p class="sub">No test series found. Create one above!</p>';
      return;
    }
    box.innerHTML = list.map((ser) => {
      const itemsHtml = (ser.items || []).map((it) => `
        <div class="list-row" style="cursor:default;margin-top:6px;padding:9px;background:rgba(15,23,42,.55);">
          <div class="between" style="gap:6px;flex-wrap:wrap;">
            <strong>#${Number(it.test_number)} · ${esc(it.title_en)} <span class="badge ${it.has_custom_questions ? 'ok' : 'info'}" style="font-size:10px;">${Number(it.question_count)} Qs</span> <span class="badge ${it.strict_cbt ? 'amber' : 'info'}" style="font-size:10px;">${it.strict_cbt ? '🔒 Strict' : '🔓 Open'}</span></strong>
            <div class="row" style="gap:5px;">
              <button type="button" class="btn btn-blue" style="padding:3px 8px;font-size:10.5px;" onclick="aiGenerateSeriesItemUi(${JSON.stringify(ser.id)}, ${JSON.stringify(it.id)}, ${Number(it.test_number)}, ${JSON.stringify(it.title_en)}, ${JSON.stringify(it.subject_filter || '')})">✨ AI Qs</button>
              <button type="button" class="chip-btn" style="padding:3px 8px;font-size:10.5px;color:#fda4af;" onclick="deleteAdminSeriesItemUi(${JSON.stringify(it.id)})">🗑️</button>
            </div>
          </div>
          <p class="sub" style="margin:3px 0 0;font-size:11px;">${esc(it.syllabus_scope || '')} · ${Number(it.duration_minutes)}m · +${Number(it.positive_mark)}/-${Number(it.negative_mark)} · Unlock ${esc(it.unlock_date)}${it.google_form_url ? ' · 📋 Google Form Linked' : ''}</p>
        </div>
      `).join('');
      return `
        <div class="list-row" style="cursor:default;margin-bottom:10px;padding:12px;">
          <div class="between" style="gap:6px;flex-wrap:wrap;">
            <div>
              <strong>📚 ${esc(ser.title_en)} <span class="badge info" style="font-size:10px;">${esc(ser.track_key)} · ${esc(ser.school_board)}</span> <span class="badge ok" style="font-size:10px;">${esc(ser.series_type)}</span></strong>
              <p class="sub" style="margin:2px 0 0;font-size:11px;">${esc(ser.description || '')}</p>
            </div>
            <button type="button" class="chip-btn" style="padding:4px 9px;font-size:11px;color:#fda4af;" onclick="deleteAdminSeriesUi(${JSON.stringify(ser.id)})">🗑️ Delete Series</button>
          </div>
          ${itemsHtml}
          <div style="margin-top:10px;padding-top:8px;border-top:1px solid var(--line);">
            <div class="row" style="gap:6px;flex-wrap:wrap;">
              <input id="serNewTitle_${esc(ser.id)}" type="text" placeholder="New Test Paper Title..." style="flex:2;min-width:160px;font-size:11.5px;" />
              <input id="serNewSubj_${esc(ser.id)}" type="text" placeholder="Subject" style="width:105px;font-size:11.5px;" />
              <input id="serNewMin_${esc(ser.id)}" type="number" min="3" max="180" value="20" style="width:60px;font-size:11.5px;" title="Mins" />
              <input id="serNewPos_${esc(ser.id)}" type="number" step="0.25" value="1" style="width:55px;font-size:11.5px;" title="+Mark" />
              <input id="serNewNeg_${esc(ser.id)}" type="number" step="0.25" value="0" style="width:55px;font-size:11.5px;" title="-Neg" />
              <label style="font-size:11px;display:flex;align-items:center;gap:4px;"><input id="serNewStrict_${esc(ser.id)}" type="checkbox" checked /> 🔒 Strict</label>
            </div>
            <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px;">
              <input id="serNewYt_${esc(ser.id)}" type="url" placeholder="YouTube Solution URL (optional)" style="flex:1;min-width:150px;font-size:11.5px;" />
              <input id="serNewForm_${esc(ser.id)}" type="url" placeholder="Google Form Exam URL (optional)" style="flex:1;min-width:150px;font-size:11.5px;" />
              <button type="button" class="btn btn-blue" style="padding:5px 10px;font-size:11px;" onclick="addSeriesItemUi(${JSON.stringify(ser.id)}, ${Number((ser.items || []).length + 1)}, true)">✨ AI Create &amp; Add Test</button>
              <button type="button" class="btn btn-wa" style="padding:5px 10px;font-size:11px;" onclick="addSeriesItemUi(${JSON.stringify(ser.id)}, ${Number((ser.items || []).length + 1)}, false)">➕ Add Test Paper</button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  } catch (e) {
    box.innerHTML = `<p class="sub">${esc(e.message)}</p>`;
  }
}

async function saveAdminAdhocCourseUi() {
  const label = document.getElementById('admCourseTitleInp')?.value?.trim() || '';
  if (!label) return (window.suproToast || window.alert)('Enter a Course Title first', true);
  try {
    const res = await api('/api/testo/admin/course/save', {
      method: 'POST',
      body: JSON.stringify({
        trackKey: document.getElementById('admCourseKeyInp')?.value?.trim() || '',
        label,
        boardDefault: document.getElementById('admCourseBoardInp')?.value || 'ALL',
        domain: document.getElementById('admCourseDomainInp')?.value || 'career',
        marksRight: Number(document.getElementById('admCoursePosInp')?.value || 1),
        marksWrong: Number(document.getElementById('admCourseNegInp')?.value || 0),
        updatedBy: STATE.phone || 'admin',
      }),
    });
    if (document.getElementById('admCourseTitleInp')) document.getElementById('admCourseTitleInp').value = '';
    if (document.getElementById('admCourseKeyInp')) document.getElementById('admCourseKeyInp').value = '';
    syncDynamicCatalogSelectors([res.catalog_entry]);
    (window.suproToast || window.alert)(`✅ Course "${label}" (${res.catalog_entry?.key}) is now live across TutO & TestO!`);
    await loadAdminSeriesManager();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

async function deleteAdminAdhocCourseUi(trackKey) {
  if (!trackKey) return;
  try {
    await api(`/api/testo/admin/course/${encodeURIComponent(trackKey)}`, { method: 'DELETE' });
    (window.suproToast || window.alert)(`Removed ad-hoc course "${trackKey}"`);
    await loadAdminSeriesManager();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

async function saveAdminSeparateSeriesUi() {
  const titleEn = document.getElementById('admSerTitleEn')?.value?.trim() || '';
  if (!titleEn) return (window.suproToast || window.alert)('Enter a Test Series Title', true);
  try {
    await api('/api/testo/admin/series/save', {
      method: 'POST',
      body: JSON.stringify({
        track: document.getElementById('admHourTrack')?.value || 'class_10',
        board: document.getElementById('admHourBoard')?.value || 'ALL',
        titleEn,
        titleTa: document.getElementById('admSerTitleTa')?.value?.trim() || '',
        seriesType: document.getElementById('admSerTypeSel')?.value || 'custom_series',
        description: document.getElementById('admSerDescInp')?.value?.trim() || '',
        scheduleStart: document.getElementById('admSerStartInp')?.value || '',
        isPublished: Boolean(document.getElementById('admSerPubChk')?.checked),
        updatedBy: STATE.phone || 'admin',
      }),
    });
    document.getElementById('admSerTitleEn').value = '';
    if (document.getElementById('admSerTitleTa')) document.getElementById('admSerTitleTa').value = '';
    if (document.getElementById('admSerDescInp')) document.getElementById('admSerDescInp').value = '';
    (window.suproToast || window.alert)(`✅ Test Series "${titleEn}" created!`);
    await loadAdminSeriesManager();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

async function addSeriesItemUi(seriesId, nextNum, useAi = false) {
  const titleEn = document.getElementById(`serNewTitle_${seriesId}`)?.value?.trim() || `Mock Test #${nextNum}`;
  const subjectFilter = document.getElementById(`serNewSubj_${seriesId}`)?.value?.trim() || 'General';
  const durationMinutes = Number(document.getElementById(`serNewMin_${seriesId}`)?.value || 20);
  const positiveMark = Number(document.getElementById(`serNewPos_${seriesId}`)?.value || 1);
  const negativeMark = Number(document.getElementById(`serNewNeg_${seriesId}`)?.value || 0);
  const strictCbt = Boolean(document.getElementById(`serNewStrict_${seriesId}`)?.checked);
  const youtubeUrl = document.getElementById(`serNewYt_${seriesId}`)?.value?.trim() || '';
  const googleFormUrl = document.getElementById(`serNewForm_${seriesId}`)?.value?.trim() || '';
  try {
    const endpoint = useAi ? '/api/testo/admin/series/item/ai-generate' : '/api/testo/admin/series/item/save';
    await api(endpoint, {
      method: 'POST',
      timeoutMs: 32000,
      body: JSON.stringify({
        seriesId,
        testNumber: nextNum,
        titleEn,
        subjectFilter,
        durationMinutes,
        positiveMark,
        negativeMark,
        strictCbt,
        enforceFullscreen: strictCbt,
        blockCopyPaste: strictCbt,
        trackTabSwitches: strictCbt,
        youtubeUrl,
        googleFormUrl,
        questionCount: 10,
        phone: STATE.phone || '',
      }),
    });
    (window.suproToast || window.alert)(useAi ? `✨ AI Test "${titleEn}" generated & published!` : `✅ Test "${titleEn}" added to Series!`);
    await loadAdminSeriesManager();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

async function aiGenerateSeriesItemUi(seriesId, itemId, testNumber, titleEn, subjectFilter) {
  try {
    const res = await api('/api/testo/admin/series/item/ai-generate', {
      method: 'POST',
      timeoutMs: 32000,
      body: JSON.stringify({
        seriesId,
        itemId,
        testNumber,
        titleEn,
        subjectFilter: subjectFilter || 'General',
        questionCount: 10,
        phone: STATE.phone || '',
      }),
    });
    (window.suproToast || window.alert)(`✨ Generated ${res.question_count} MCQs for "${titleEn}" via ${res.model}!`);
    await loadAdminSeriesManager();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

async function deleteAdminSeriesUi(seriesId) {
  try {
    await api(`/api/testo/admin/series/${encodeURIComponent(seriesId)}`, { method: 'DELETE' });
    (window.suproToast || window.alert)('Deleted Test Series');
    await loadAdminSeriesManager();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

async function deleteAdminSeriesItemUi(itemId) {
  try {
    await api(`/api/testo/admin/series/item/${encodeURIComponent(itemId)}`, { method: 'DELETE' });
    (window.suproToast || window.alert)('Deleted Test Item');
    await loadAdminSeriesManager();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

async function onAdminMediaImagePicked(input) {
  const f = input?.files?.[0];
  if (!f) return;
  _admMediaImgMime = f.type || 'image/jpeg';
  _admMediaImgB64 = await fileToBase64(f);
  const b = document.getElementById('admMediaImgBadge');
  if (b) {
    b.classList.remove('hidden');
    b.textContent = `📷 ${f.name}`;
  }
}

async function runAdminMediaStudioUi() {
  const btn = document.getElementById('admMediaRunBtn');
  const outBox = document.getElementById('admMediaResultBox');
  const track = document.getElementById('admHourTrack')?.value || 'class_10';
  const board = document.getElementById('admHourBoard')?.value || 'ALL';
  const dayNumber = Math.max(1, Math.min(365, Number(document.getElementById('admHourDay')?.value || 1)));
  const hourNumber = Math.max(1, Math.min(8, Number(document.getElementById('admMediaHour')?.value || 1)));
  const mode = document.getElementById('admMediaMode')?.value || 'all_in_one';
  const title = document.getElementById('admMediaTitle')?.value?.trim() || '';
  const sourceUrl = document.getElementById('admMediaUrl')?.value?.trim() || '';
  const promptText = document.getElementById('admMediaPrompt')?.value?.trim() || '';
  if (!title && !sourceUrl && !promptText && !_admMediaImgB64) {
    return (window.suproToast || window.alert)('Paste a URL, attach a photo, or enter a topic first', true);
  }
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Creating & Publishing...'; }
  try {
    if (mode === 'save_only') {
      const res = await api('/api/testo/admin/resource/save', {
        method: 'POST',
        body: JSON.stringify({
          track, board, dayNumber, hourNumber, title, url: sourceUrl,
          imageDataUrl: _admMediaImgB64 ? `data:${_admMediaImgMime};base64,${_admMediaImgB64}` : '',
          notes: promptText, targetApp: 'both', updatedBy: STATE.phone || 'admin',
        }),
      });
      if (outBox) {
        outBox.classList.remove('hidden');
        outBox.innerHTML = `✅ Saved resource <strong>${esc(res.resource?.title)}</strong> for learners.`;
      }
    } else {
      const res = await api('/api/testo/admin/resource/ai-generate', {
        method: 'POST',
        timeoutMs: 36000,
        body: JSON.stringify({
          track, board, dayNumber, hourNumber, mode, title, sourceUrl, promptText,
          imageBase64: _admMediaImgB64, imageMimeType: _admMediaImgMime,
          questionCount: 8, phone: STATE.phone || '', autoPublish: true,
        }),
      });
      const pdfUrl = res.pdf_download_path ? `${API_BASE}${res.pdf_download_path}` : '';
      const printUrl = res.print_sheet_path ? `${API_BASE}${res.print_sheet_path}` : '';
      if (outBox) {
        outBox.classList.remove('hidden');
        outBox.innerHTML =
          `✅ <strong>${esc(res.title_en)}</strong> (${esc(res.model)})` +
          (res.one_liners?.length ? `<div style="margin-top:6px;">⚡ ${res.one_liners.length} One-Liners · 📝 ${res.questions?.length || 0} MCQs</div>` : '') +
          `<div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap;">` +
          (pdfUrl ? `<a class="btn btn-wa" href="${esc(pdfUrl)}" target="_blank" style="padding:5px 10px;font-size:11.5px;text-decoration:none;">📥 Download Study PDF</a>` : '') +
          (printUrl ? `<a class="btn btn-blue" href="${esc(printUrl)}" target="_blank" style="padding:5px 10px;font-size:11.5px;text-decoration:none;">🖨️ Bilingual Print Sheet</a>` : '') +
          `</div>`;
      }
    }
    _admMediaImgB64 = '';
    document.getElementById('admMediaImgBadge')?.classList.add('hidden');
    await loadAdminMediaResourcesList();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '✨ Generate & Publish to Course →'; }
  }
}

async function loadAdminMediaResourcesList() {
  const box = document.getElementById('admMediaResourcesList');
  if (!box) return;
  const track = document.getElementById('admHourTrack')?.value || 'class_10';
  const board = document.getElementById('admHourBoard')?.value || 'ALL';
  try {
    const res = await api(`/api/testo/resources?track=${encodeURIComponent(track)}&board=${encodeURIComponent(board)}&includeUnpublished=1`);
    const list = res.resources || [];
    box.innerHTML = list.length
      ? list.map((r) => `
          <div class="list-row" style="cursor:default;padding:10px;margin-bottom:6px;">
            <div class="between" style="gap:6px;flex-wrap:wrap;">
              <strong>${esc(r.resource_kind?.toUpperCase())} · ${esc(r.title)} <span class="badge info" style="font-size:10px;">D${r.day_number || '-'}·H${r.hour_number || '-'}</span></strong>
              <div class="row" style="gap:6px;">
                ${r.study_payload?.one_liners?.length || r.study_payload?.questions?.length ? `<a class="chip-btn" href="${esc(API_BASE)}/api/testo/resources/${esc(r.id)}/pdf" target="_blank" style="font-size:11px;text-decoration:none;">📥 PDF</a><a class="chip-btn" href="${esc(API_BASE)}/api/testo/resources/${esc(r.id)}/print" target="_blank" style="font-size:11px;text-decoration:none;">🖨️ Print</a>` : ''}
                ${r.url ? `<a class="chip-btn" href="${esc(r.url)}" target="_blank" rel="noopener" style="font-size:11px;text-decoration:none;">🔗 Open</a>` : ''}
                <button type="button" class="chip-btn" style="font-size:11px;color:#fda4af;" onclick="deleteAdminResourceUi(${JSON.stringify(r.id)})">🗑️</button>
              </div>
            </div>
            ${r.ai_summary_en ? `<p class="sub" style="margin:4px 0 0;font-size:11.5px;">${esc(r.ai_summary_en)}</p>` : ''}
          </div>
        `).join('')
      : '<p class="sub">No shared social/media resources published for this course yet.</p>';
  } catch (e) {
    box.innerHTML = `<p class="sub">${esc(e.message)}</p>`;
  }
}

async function deleteAdminResourceUi(id) {
  try {
    await api(`/api/testo/admin/resource/${encodeURIComponent(id)}`, { method: 'DELETE' });
    (window.suproToast || window.alert)('Deleted Resource');
    await loadAdminMediaResourcesList();
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  }
}

function renderCuratedResourcesInto(boxId, resources = [], headingText = '') {
  const box = document.getElementById(boxId);
  if (!box) return;
  const list = Array.isArray(resources) ? resources : [];
  if (!list.length) {
    box.innerHTML = '';
    if (boxId === 'testoCourseResourcesBox') document.getElementById('testoCourseResourcesCard')?.classList.add('hidden');
    return;
  }
  if (boxId === 'testoCourseResourcesBox') document.getElementById('testoCourseResourcesCard')?.classList.remove('hidden');
  const iconMap = {
    youtube: '🎬',
    facebook: '📘',
    instagram: '📸',
    google_form: '📋',
    image: '🖼️',
    pdf: '📄',
    article: '🌐',
    ai_lesson: '🤖',
  };
  box.innerHTML =
    (headingText ? `<h4 style="margin:0 0 8px;">${esc(headingText)}</h4>` : '') +
    list.map((r) => {
      const ico = iconMap[r.resource_kind] || '📌';
      const hasSheet = Boolean(r.study_payload?.one_liners?.length || r.study_payload?.questions?.length);
      return `
        <div class="list-row" style="cursor:default;margin-bottom:8px;padding:10px;">
          <div class="between" style="gap:6px;flex-wrap:wrap;">
            <strong>${ico} ${esc(r.title)} ${r.day_number ? `<span class="badge info" style="font-size:10px;">D${r.day_number}${r.hour_number ? `·H${r.hour_number}` : ''}</span>` : ''}</strong>
            <div class="row" style="gap:5px;flex-wrap:wrap;">
              ${r.url ? `<a class="btn btn-blue" href="${esc(r.url)}" target="_blank" rel="noopener" style="padding:4px 9px;font-size:11px;text-decoration:none;">Open ${esc(r.resource_kind === 'google_form' ? 'Form Test' : 'Link')} ↗</a>` : ''}
              ${hasSheet ? `<a class="chip-btn" href="${esc(API_BASE)}/api/testo/resources/${esc(r.id)}/pdf" target="_blank" style="padding:4px 9px;font-size:11px;text-decoration:none;">📥 PDF</a><a class="chip-btn" href="${esc(API_BASE)}/api/testo/resources/${esc(r.id)}/print" target="_blank" style="padding:4px 9px;font-size:11px;text-decoration:none;">🖨️ Bilingual Sheet</a>` : ''}
            </div>
          </div>
          ${r.image_data_url ? `<img src="${esc(r.image_data_url)}" alt="${esc(r.title)}" style="max-height:150px;border-radius:8px;margin-top:6px;object-fit:contain;" />` : ''}
          ${r.ai_summary_en ? `<p class="sub" style="margin:5px 0 0;font-size:12px;">${esc(r.ai_summary_en)}</p>` : ''}
        </div>
      `;
    }).join('');
}

function jumpFromTutoToTesto(track, board, day, hour) {
  if (track && document.getElementById('testoTrackSel')) document.getElementById('testoTrackSel').value = track;
  if (board && document.getElementById('testoBoardSel')) document.getElementById('testoBoardSel').value = board;
  if (day && document.getElementById('testoStuDay')) document.getElementById('testoStuDay').value = String(day);
  switchWorkspaceTileView('edu_mock');
  loadTestoDailyCbtSchedule(false, false);
}

function openLinkedTutoLessonFromTesto(day, hour) {
  const dEl = document.getElementById('v2DayNum');
  if (dEl) dEl.value = String(day || 1);
  if (document.getElementById('v2DayTrack') && document.getElementById('testoTrackSel')?.value) {
    document.getElementById('v2DayTrack').value = document.getElementById('testoTrackSel').value;
  }
  switchWorkspaceTileView('edu_lessons');
  load300x8Schedule(day || 1).then(() => {
    const idx = Math.max(0, Math.min(7, Number(hour || 1) - 1));
    const slot = (_tutoState.currentSessions || [])[idx];
    if (slot && (slot.youtube_url || slot.has_ai_content || slot.content_url)) {
      openTutOHourViewer(idx, slot.youtube_url ? 'youtube' : 'ai');
    }
  });
}

function buildCleanYoutubePlayerMarkup(vid, sessionIdx = 0, showMarkDone = false) {
  return `
    <div id="eduYtWrapper" style="background:#050b16;border:1px solid rgba(56,189,248,.24);border-radius:14px;overflow:hidden;margin-bottom:12px;">
      <div style="position:relative;padding-bottom:56.25%;height:0;background:#000;user-select:none;">
        <div id="eduYtStage" style="position:absolute;inset:0;width:100%;height:100%;"></div>
        <div style="position:absolute;top:0;left:0;right:0;height:56px;z-index:4;background:transparent;"></div>
        <div style="position:absolute;bottom:0;right:0;width:110px;height:44px;z-index:4;background:transparent;"></div>
        <div id="eduYtOverlayShield" style="position:absolute;inset:0;z-index:5;background:rgba(4,10,22,.92);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:18px;gap:10px;">
          <span class="ver-pill">AISOLOGY FOCUS CLASSROOM</span>
          <h4 id="eduYtShieldTitle" style="margin:0;font-size:17px;">▶ Ready to Watch</h4>
          <p id="eduYtShieldSub" class="sub" style="margin:0;max-width:340px;">Zero suggested videos · Zero distracting controls</p>
          <div class="row" style="gap:8px;flex-wrap:wrap;justify-content:center;margin-top:4px;">
            <button type="button" class="btn btn-wa" id="eduYtShieldBtn" onclick="window._eduYtTogglePlay?.()">▶ Start Video</button>
            ${showMarkDone ? `<button type="button" class="btn btn-soft" onclick="closeTutOHourModal();complete300x8SessionUI?.(_tutoState.lastCourseId||'school-std-10',Number(_tutoState.lastDayNumber||1),${Number(sessionIdx) + 1})">✅ Mark Hour Done</button>` : ''}
          </div>
        </div>
      </div>
      <div style="padding:10px 12px;background:#0b1324;border-top:1px solid rgba(148,163,184,.18);display:flex;flex-direction:column;gap:8px;">
        <input id="eduYtSeek" type="range" min="0" max="100" value="0" style="width:100%;accent-color:#10b981;cursor:pointer;" oninput="window._eduYtScrubTo?.(this.value)" />
        <div class="between" style="gap:6px;flex-wrap:wrap;">
          <div class="row" style="gap:5px;flex-wrap:wrap;">
            <button type="button" class="btn btn-wa" style="padding:5px 10px;font-size:12px;" id="eduYtPlayBtn" onclick="window._eduYtTogglePlay?.()">▶ Play</button>
            <button type="button" class="chip-btn" style="padding:5px 9px;font-size:11.5px;" onclick="window._eduYtSeekDelta?.(-10)">↺ 10s</button>
            <button type="button" class="chip-btn" style="padding:5px 9px;font-size:11.5px;" onclick="window._eduYtSeekDelta?.(10)">10s ↻</button>
            <span id="eduYtTimeLbl" style="font-size:11.5px;color:#cbd5e1;font-variant-numeric:tabular-nums;margin-left:4px;">0:00 / 0:00</span>
          </div>
          <div class="row" style="gap:6px;">
            <select style="padding:4px 8px;font-size:11.5px;border-radius:8px;background:#111c33;color:#e2e8f0;border:1px solid rgba(148,163,184,.25);" onchange="window._eduYtSetRate?.(this.value)" title="Playback Speed">
              <option value="0.75">0.75×</option>
              <option value="1" selected>1.0×</option>
              <option value="1.25">1.25×</option>
              <option value="1.5">1.5×</option>
              <option value="2">2.0×</option>
            </select>
            <button type="button" class="chip-btn" style="padding:5px 9px;font-size:11.5px;" onclick="window._eduYtToggleFullscreen?.()">⛶ Focus Fullscreen</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function initTestoSelectors() {
  const src = document.getElementById('v2DayTrack');
  const dst = document.getElementById('testoTrackSel');
  if (src && dst && !dst.options.length) {
    dst.innerHTML = src.innerHTML;
    const initialTrack = src.value || _eduDashCache?.student?.exam_goal || 'class_10';
    if (dst.querySelector(`option[value="${initialTrack}"]`)) dst.value = initialTrack;
  }
  const brdSrc = document.getElementById('v2DayBoard');
  const brdDst = document.getElementById('testoBoardSel');
  if (brdSrc && brdDst && brdSrc.value && !brdDst.dataset.userPicked) {
    brdDst.value = brdSrc.value;
  }
}

function getSelectedTestoTrack() {
  const val = document.getElementById('testoTrackSel')?.value;
  if (val) return val === 'intl' ? 'international' : val;
  return getSelectedTutoTrack() || _eduDashCache?.student?.exam_goal || 'class_10';
}

function getSelectedTestoBoard() {
  return document.getElementById('testoBoardSel')?.value || getSelectedTutoBoard() || _eduDashCache?.student?.school_board || 'TNSB';
}

function onTestoTrackOrBoardChange(changedSource = 'track') {
  const tSel = document.getElementById('testoTrackSel');
  const bSel = document.getElementById('testoBoardSel');
  if (bSel && changedSource === 'board') bSel.dataset.userPicked = '1';
  else if (bSel) delete bSel.dataset.userPicked;
  if (tSel && document.getElementById('v2DayTrack') && document.getElementById('v2DayTrack').querySelector(`option[value="${tSel.value}"]`)) {
    document.getElementById('v2DayTrack').value = tSel.value;
  }
  if (bSel && changedSource === 'board' && document.getElementById('v2DayBoard') && document.getElementById('v2DayBoard').querySelector(`option[value="${bSel.value}"]`)) {
    document.getElementById('v2DayBoard').value = bSel.value;
  }
  loadTestoDailyCbtSchedule(false, changedSource === 'track');
}

function jumpTestoTermDay(startDay) {
  const dEl = document.getElementById('testoStuDay');
  if (dEl) dEl.value = String(Math.max(1, Math.min(365, Number(startDay) || 1)));
  loadTestoDailyCbtSchedule(false, false);
}

async function openSubmittedCbtReview(sessionToken) {
  if (!sessionToken) return;
  const modal = document.getElementById('modalSecureCbt');
  const body = document.getElementById('secureCbtBody');
  if (modal) modal.classList.remove('hidden');
  if (body) body.innerHTML = '<p class="sub">Loading verified scorecard &amp; solution review...</p>';
  try {
    const out = await api(`/api/testo/cbt/review/${encodeURIComponent(sessionToken)}`);
    _secCbt.token = out.session_token || sessionToken;
    _secCbt.exam = out.exam || {};
    _secCbt.strictCbt = Boolean(out.exam?.strict_cbt);
    _secCbt.submitted = true;
    renderSecureCbtScorecard(out);
  } catch (e) {
    if (body) body.innerHTML = `<p class="sub">${esc(e.message)}</p><button class="btn btn-soft" onclick="closeSecureCbtModal()">Close</button>`;
  }
}

async function enrollExamTrackFromTesto() {
  if (!STATE.phone) return (window.suproToast || window.alert)('Sign in first');
  const track = getSelectedTestoTrack();
  const board = getSelectedTestoBoard();
  invalidateCache('/api/edu/');
  invalidateCache('/api/360/exam/');
  if ((_tutoState.learnerKey || 'primary') === 'primary') {
    await api('/api/360/exam/enroll', { method: 'POST', body: JSON.stringify({ phone: STATE.phone, track, board }) });
  } else {
    await api('/api/edu/family-learners', {
      method: 'POST',
      body: JSON.stringify({
        phone: STATE.phone,
        learner_key: _tutoState.learnerKey,
        track_key: track,
        school_board: board,
        set_active: true,
      }),
    });
  }
  (window.suproToast || window.alert)(`✅ Saved default TestO course: ${track.toUpperCase()} (${board})`);
  loadExamHubSummary();
  loadEduDashboard();
  loadTestoDailyCbtSchedule(true);
}

function shiftTestoStudentDay(delta) {
  const inp = document.getElementById('testoStuDay');
  if (!inp) return;
  inp.value = String(Math.max(1, Math.min(365, (Number(inp.value) || 1) + Number(delta || 0))));
  loadTestoDailyCbtSchedule(false);
}

async function loadTestoDailyCbtSchedule(syncFromProfile = false, trackJustChanged = false) {
  const box = document.getElementById('eduTesto365Box');
  if (!box) return;
  initTestoSelectors();
  const learnerKey = _tutoState.learnerKey || localStorage.getItem('supro_active_learner_key') || 'primary';
  let track = getSelectedTestoTrack();
  let board = getSelectedTestoBoard();
  let day = Math.max(1, Math.min(365, Number(document.getElementById('testoStuDay')?.value || 1)));

  box.innerHTML = '<p class="sub">Loading Selected Course &amp; Profile CBT Dashboard...</p>';
  try {
    const qsParams = new URLSearchParams();
    if (!syncFromProfile || !STATE.phone) {
      qsParams.set('track', track);
      if (!trackJustChanged) qsParams.set('board', board);
      qsParams.set('day', String(day));
    }
    if (STATE.phone) {
      qsParams.set('phone', STATE.phone);
      qsParams.set('learnerKey', learnerKey);
    }

    const res = await api(`/api/testo/schedule?${qsParams.toString()}`);
    if (res.active_learner_key) {
      _tutoState.learnerKey = res.active_learner_key;
      localStorage.setItem('supro_active_learner_key', _tutoState.learnerKey);
    }
    const learners = res.family_learners || [];
    const activeLearner = learners.find((l) => l.learner_key === (_tutoState.learnerKey || 'primary')) || learners[0];

    // Auto-configure & lock Board selector for national / single-board tracks
    const bEl = document.getElementById('testoBoardSel');
    const supBoards = Array.isArray(res.supported_boards) ? res.supported_boards : [];
    const boardLocked = Boolean(res.board_locked || supBoards.length <= 1);
    if (bEl && supBoards.length) {
      bEl.innerHTML = supBoards
        .map((b) => `<option value="${esc(b.id)}">${boardLocked ? '🔒 ' : ''}${esc(STATE.lang === 'ta' && b.label_ta ? b.label_ta : b.label)}</option>`)
        .join('');
      bEl.disabled = boardLocked;
      bEl.title = boardLocked ? 'Locked to official national/standard syllabus for this course' : 'Select school board (TNSB / CBSE / INTL)';
      const preferredBoard = boardLocked
        ? (res.recommended_board || supBoards[0].id)
        : (supBoards.some((b) => b.id === (syncFromProfile ? res.board : board)) ? (syncFromProfile ? res.board : board) : supBoards[0].id);
      bEl.value = preferredBoard;
      board = preferredBoard;
    } else {
      board = res.board || board;
    }

    // Sync track/day selectors cleanly with active profile or track switch
    if (syncFromProfile && res.track?.key) {
      const tEl = document.getElementById('testoTrackSel');
      const vKey = tEl?.querySelector(`option[value="${res.track.key}"]`) ? res.track.key : (res.track.key === 'international' ? 'intl' : res.track.key);
      if (tEl && tEl.querySelector(`option[value="${vKey}"]`)) tEl.value = vKey;
      const dEl = document.getElementById('testoStuDay');
      if (dEl && res.day_number) dEl.value = String(res.day_number);
    }

    track = res.track?.key || track;
    day = Number(res.day_number || day);

    // Render Term / Exam Phase quick-jump pills
    const termRow = document.getElementById('testoTermPillsRow');
    if (termRow) {
      const terms = Array.isArray(res.term_options) ? res.term_options : [];
      const isTa = STATE.lang === 'ta';
      const pillButtons = terms.map((t) => {
        const isAct = day >= Number(t.start_day) && day <= Number(t.end_day);
        const lbl = isTa && t.label_ta ? t.label_ta : t.label;
        return `<button type="button" class="chip-btn" style="padding:4px 10px;font-size:11px;${isAct ? 'background:rgba(16,185,129,0.22);border-color:var(--brand);color:#fff;font-weight:700;' : ''}" onclick="jumpTestoTermDay(${Number(t.start_day)})">${esc(lbl)} (D${Number(t.start_day)})</button>`;
      });
      pillButtons.push(
        `<button type="button" class="chip-btn" style="padding:4px 10px;font-size:11px;${day === 365 ? 'background:rgba(245,158,11,0.22);border-color:#f59e0b;color:#fde68a;font-weight:700;' : ''}" onclick="jumpTestoTermDay(365)">🏆 Grand Revision (D365)</button>`
      );
      termRow.innerHTML = `<span class="sub" style="font-size:11px;font-weight:700;">Term Jump:</span>${pillButtons.join('')}`;
    }

    if (learners.length) {
      renderTutoFamilyBar(learners, _tutoState.learnerKey || 'primary', res.track);
    } else if (document.getElementById('testoFamilyLearnersRow')) {
      document.getElementById('testoFamilyLearnersRow').innerHTML =
        `<span class="badge info">👤 ${esc(STATE.data?.profile?.full_name || 'Learner')} · ${esc(res.track?.label || track)}</span>`;
    }

    const histBox = document.getElementById('testoCourseHistoryBox');
    const scopeBadge = document.getElementById('testoHistoryScopeBadge');
    if (scopeBadge) {
      scopeBadge.textContent = `${activeLearner?.learner_name || 'Primary'} · ${res.track?.label || track} (${board})`;
    }

    let histData = { history: [], summary: { attempts: 0, avg_accuracy: 0, best_accuracy: 0 } };
    if (STATE.phone) {
      histData = await api(
        `/api/testo/history?phone=${encodeURIComponent(STATE.phone)}&track=${encodeURIComponent(track)}&learnerKey=${encodeURIComponent(_tutoState.learnerKey || 'primary')}&limit=8`
      ).catch(() => histData);
    }

    const slots = res.slots || [];
    const pat = res.pattern || {};
    if (Array.isArray(res.catalog)) {
      syncDynamicCatalogSelectors(res.catalog.filter((c) => c.is_adhoc));
    }
    const doneDayHours = Number(res.day_completed_hours || slots.filter((s) => Boolean(s.attempt)).length);
    const strictCount = slots.filter((s) => s.strict_cbt !== false).length;
    const statsEl = document.getElementById('testoProfileCourseStats');
    if (statsEl) {
      const hSum = histData.summary || {};
      statsEl.innerHTML =
        `<div class="goal-stat-pill"><small>Day ${day} Progress</small><strong>${doneDayHours} / ${slots.length || 8} Hrs</strong></div>` +
        `<div class="goal-stat-pill"><small>Course Attempts</small><strong>${Number(hSum.attempts || 0)}</strong></div>` +
        `<div class="goal-stat-pill"><small>Course Accuracy</small><strong>${Number(hSum.avg_accuracy || 0)}%</strong></div>` +
        `<div class="goal-stat-pill"><small>Security Mode</small><strong>${strictCount === 0 ? '🔓 Open Practice' : (strictCount === slots.length ? '🔒 Strict CBT' : `🛡️ Mixed (${strictCount}/8 Strict)`)}</strong></div>`;
    }

    const intBanner = document.getElementById('testoIntegrityBanner');
    const intSum = res.integrity_summary || {};
    if (intBanner && intSum.recommended_next_step) {
      const ns = intSum.recommended_next_step;
      intBanner.classList.remove('hidden');
      intBanner.innerHTML =
        `<div class="between" style="gap:8px;flex-wrap:wrap;align-items:center;">` +
        `<span>🎓 <strong>TuTo ↔ TestO Path:</strong> TuTo ${Number(intSum.tuto_completed_hours || 0)}/8 Studied · CBT ${Number(intSum.cbt_completed_hours || 0)}/8 Done — ${esc(ns.message || '')}</span>` +
        (ns.action === 'study_tuto'
          ? `<button type="button" class="chip-btn" style="padding:4px 10px;font-size:11px;" onclick="openLinkedTutoLessonFromTesto(${Number(day)}, ${Number(ns.hour_number || 1)})">📚 Open TuTo H${Number(ns.hour_number || 1)} →</button>`
          : (ns.action === 'take_cbt'
              ? `<button type="button" class="btn btn-wa" style="padding:4px 10px;font-size:11px;" onclick="launchSecureCbtBriefing(${Number(day)}, ${Number(ns.hour_number || 1)}, ${JSON.stringify(ns.subject || '')})">🛡️ Start H${Number(ns.hour_number || 1)} CBT →</button>`
              : '')) +
        `</div>`;
    } else if (intBanner) {
      intBanner.classList.add('hidden');
    }

    const testoCalBox = document.getElementById('testoCalendarOverviewBox');
    const daysWin = Array.isArray(res.days_window) ? res.days_window : [];
    const unlockedTestoDay = Math.max(1, Number(res.unlocked_day || 1));
    if (testoCalBox && daysWin.length) {
      const btns = daysWin.map((dw) => {
        const icon = dw.completed ? '✅' : (dw.is_active ? '▶️' : (dw.locked ? '🔒' : '○'));
        const actStyle = dw.day_number === day ? 'background:var(--brand);color:#062319;border-color:var(--brand);font-weight:700;' : (dw.locked ? 'opacity:0.5;' : '');
        return `<button type="button" class="chip-btn" style="padding:4px 8px;font-size:11px;${actStyle}" ${dw.locked ? `title="Finish Day ${unlockedTestoDay} first"` : ''} onclick="jumpTestoTermDay(${Number(dw.day_number)})">D${Number(dw.day_number)} ${icon}</button>`;
      }).join('');
      testoCalBox.innerHTML = `<div class="list-row" style="cursor:default;padding:9px 12px;"><div class="between" style="gap:6px;flex-wrap:wrap;margin-bottom:6px;"><span style="font-size:12px;font-weight:700;">🔒 Sequential TestO Flow · Active Day ${unlockedTestoDay}/365</span><span class="sub" style="font-size:11px;">Finish Day ${day} (TutO or Hour 8 Grand CBT) to unlock Day ${Math.min(365, day + 1)} immediately — same-day allowed!</span></div><div class="row" style="gap:5px;flex-wrap:wrap;">${btns}</div></div>`;
    }

    if (histBox) {
      const list = histData.history || [];
      histBox.innerHTML = list.length
        ? list.map((h) => {
            const sc = h.score_summary || {};
            const isOpen = sc.proctor_status === 'open_practice';
            const badgeCls = isOpen ? 'info' : (Number(h.violation_count || 0) === 0 ? 'ok' : 'amber');
            const badgeTxt = isOpen ? 'Open Practice' : (Number(h.violation_count || 0) === 0 ? 'Clean CBT' : `${Number(h.violation_count)} Viol`);
            return `<div class="list-row" style="cursor:pointer;" onclick="openSubmittedCbtReview(${JSON.stringify(h.session_token)})"><div class="between" style="gap:6px;flex-wrap:wrap;"><strong>Day ${Number(h.day_number || 1)} · H${Number(h.hour_number || 1)} · ${esc(h.exam_title)}</strong><div class="row" style="gap:6px;"><span class="badge ${badgeCls}">${sc.net_marks ?? 0}/${sc.max_marks ?? 0} (${sc.accuracy_pct ?? 0}%) · ${badgeTxt}</span><span class="chip-btn" style="padding:3px 8px;font-size:11px;">📊 Review →</span></div></div></div>`;
          }).join('')
        : `<p class="sub">No CBT attempts yet for <strong>${esc(activeLearner?.learner_name || 'this profile')}</strong> in <strong>${esc(res.track?.label || track)}</strong>. Start Hour 1 above!</p>`;
    }

    box.innerHTML = res.day_locked
      ? `<div class="list-row" style="cursor:default;border-color:rgba(244,63,94,0.48);background:rgba(244,63,94,0.08);padding:16px;"><h4 style="margin:0 0 4px;">🔒 Day ${day} CBT is Locked</h4><p class="sub" style="margin:0 0 10px;">Sequential Student Rule: Finish Day ${Number(res.unlocked_day || 1)} first to unlock Day ${day} immediately (fast learners can finish multiple days in a single day!).</p><button type="button" class="btn btn-wa" style="padding:7px 14px;" onclick="jumpTestoTermDay(${Number(res.unlocked_day || 1)})">▶ Go to Active Day ${Number(res.unlocked_day || 1)}</button></div>`
      : (`<div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:10px;">` +
      `<span class="badge ok">${esc(res.track?.label || track)} (${esc(board)})</span>` +
      `<span class="badge info">Pattern: ${esc(pat.patternName || 'CBT')}</span>` +
      `<span class="badge amber">+${Number(pat.positiveMark || 1)} / -${Number(pat.negativeMark || 0)}</span>` +
      `<span class="badge ${doneDayHours === slots.length && slots.length > 0 ? 'ok' : 'info'}">✅ ${doneDayHours}/${slots.length || 8} Completed Today</span>` +
      `</div>` +
      `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(275px,1fr));gap:10px;">` +
      slots.map((s) => {
        const hasYt = Boolean(extractYoutubeVideoId(s.youtube_url || ''));
        const hasForm = Boolean(s.google_form_url);
        const att = s.attempt || null;
        const tLink = s.tuto_link || null;
        const borderStyle = att
          ? 'border-color:rgba(16,185,129,.75);background:rgba(16,185,129,.05);'
          : (s.is_admin_published ? 'border-color:rgba(56,189,248,.45);' : '');
        return `
          <div class="list-row" style="cursor:default;padding:12px;${borderStyle}">
            <div class="between" style="gap:4px;margin-bottom:4px;flex-wrap:wrap;">
              <strong style="font-size:12.5px;">⏰ Hour ${s.hour_number}/8 · ${esc(s.slot_time)}</strong>
              <span>${att ? `<span class="badge ok" style="font-size:10px;">✅ ${Number(att.net_marks)}/${Number(att.max_marks)} (${Number(att.accuracy_pct)}%)</span>` : (s.has_custom_questions ? '<span class="badge ok" style="font-size:10px;">☁️ Admin CBT</span>' : '<span class="badge info" style="font-size:10px;">QBank CBT</span>')} ${s.strict_cbt !== false ? '<span class="badge amber" style="font-size:10px;">🔒 Strict</span>' : '<span class="badge info" style="font-size:10px;">🔓 Open</span>'}</span>
            </div>
            <h4 style="margin:2px 0;font-size:13.5px;">${esc(s.exam_title)}</h4>
            <p class="sub" style="margin:0 0 6px;font-size:11.5px;">${esc(s.subject)} · ${Number(s.question_count)} Qs · ${Number(s.duration_minutes)}m · ${s.strict_cbt !== false ? '🛡️ Strict Proctored CBT' : '🔓 Open Practice Mode'}</p>
            ${tLink ? `<div class="sub" style="font-size:11px;margin-bottom:8px;padding:4px 7px;border-radius:7px;background:rgba(56,189,248,.07);border:1px solid rgba(56,189,248,.2);">📘 TuTo: ${esc(tLink.topic_title)} · ${tLink.tuto_completed ? '<strong style="color:#6ee7b7;">✓ Studied</strong>' : '<span>Study first</span>'} <button type="button" style="border:0;background:transparent;color:#7dd3fc;font-weight:700;cursor:pointer;padding:0 4px;" onclick="openLinkedTutoLessonFromTesto(${Number(day)}, ${Number(s.hour_number)})">Open Lesson ↗</button></div>` : ''}
            <div class="row" style="gap:6px;flex-wrap:wrap;">
              ${att
                ? `<button type="button" class="btn btn-blue" style="padding:5px 11px;font-size:11.5px;" onclick="openSubmittedCbtReview(${JSON.stringify(att.session_token)})">📊 Review Scorecard</button><button type="button" class="chip-btn" style="padding:5px 9px;font-size:11.5px;" onclick="launchSecureCbtBriefing(${Number(day)}, ${Number(s.hour_number)}, ${JSON.stringify(s.subject || '')})">↺ Retake</button>`
                : `<button type="button" class="btn btn-wa" style="padding:5px 11px;font-size:11.5px;" onclick="launchSecureCbtBriefing(${Number(day)}, ${Number(s.hour_number)}, ${JSON.stringify(s.subject || '')})">${s.strict_cbt !== false ? '🛡️ Start Secure CBT →' : '📝 Start Practice CBT →'}</button>`}
              ${hasForm ? `<a href="${esc(s.google_form_url)}" target="_blank" rel="noopener" class="chip-btn" style="padding:5px 9px;font-size:11.5px;text-decoration:none;border-color:rgba(168,85,247,.5);color:#d8b4fe;">📋 Google Form ↗</a>` : ''}
              ${hasYt ? `<button type="button" class="chip-btn" style="padding:5px 9px;font-size:11.5px;border-color:rgba(244,63,94,.4);color:#fda4af;" onclick="previewAdminVideoUrl(${JSON.stringify(s.youtube_url)}, ${JSON.stringify(`Hour ${s.hour_number} Solution: ${s.exam_title}`)})">🎥 Video Solution</button>` : ''}
            </div>
          </div>
        `;
      }).join('') +
      `</div>`);

    const serBox = document.getElementById('testoSeparateSeriesBox');
    const serScope = document.getElementById('testoSeriesScopeBadge');
    if (serScope) serScope.textContent = `${res.track?.label || track} (${board})`;
    if (serBox) {
      const seriesList = Array.isArray(res.separate_series) ? res.separate_series : [];
      serBox.innerHTML = seriesList.length
        ? seriesList.map((ser) => {
            const itemsHtml = (ser.items || []).map((it) => {
              const sAtt = it.attempt || null;
              const sYt = Boolean(extractYoutubeVideoId(it.youtube_url || ''));
              return `
                <div class="list-row" style="cursor:default;padding:10px;margin-top:6px;${sAtt ? 'border-color:rgba(16,185,129,.7);background:rgba(16,185,129,.05);' : ''}">
                  <div class="between" style="gap:6px;flex-wrap:wrap;">
                    <strong>#${Number(it.test_number)} · ${esc(it.title_en)} <span class="badge ${sAtt ? 'ok' : (it.has_custom_questions ? 'ok' : 'info')}" style="font-size:10px;">${sAtt ? `✅ ${Number(sAtt.net_marks)}/${Number(sAtt.max_marks)} (${Number(sAtt.accuracy_pct)}%)` : `${Number(it.question_count)} Qs`}</span> <span class="badge ${it.strict_cbt !== false ? 'amber' : 'info'}" style="font-size:10px;">${it.strict_cbt !== false ? '🔒 Strict' : '🔓 Open'}</span></strong>
                    <span class="sub" style="font-size:11px;">${Number(it.duration_minutes)}m · +${Number(it.positive_mark)}/-${Number(it.negative_mark)}</span>
                  </div>
                  ${it.syllabus_scope ? `<p class="sub" style="margin:3px 0 6px;font-size:11.5px;">${esc(it.syllabus_scope)}</p>` : ''}
                  <div class="row" style="gap:6px;flex-wrap:wrap;">
                    ${it.is_locked
                      ? `<span class="badge amber">🔒 Unlocks ${esc(it.unlock_date)}</span>`
                      : (sAtt
                          ? `<button type="button" class="btn btn-blue" style="padding:5px 10px;font-size:11px;" onclick="openSubmittedCbtReview(${JSON.stringify(sAtt.session_token)})">📊 Review Scorecard</button><button type="button" class="chip-btn" style="padding:5px 9px;font-size:11px;" onclick="launchSecureSeriesCbtBriefing(${JSON.stringify(it.id)}, ${JSON.stringify(it.subject_filter || '')})">↺ Retake</button>`
                          : `<button type="button" class="btn btn-wa" style="padding:5px 10px;font-size:11px;" onclick="launchSecureSeriesCbtBriefing(${JSON.stringify(it.id)}, ${JSON.stringify(it.subject_filter || '')})">${it.strict_cbt !== false ? '🛡️ Start Series CBT →' : '📝 Start Practice →'}</button>`)}
                    ${it.google_form_url ? `<a href="${esc(it.google_form_url)}" target="_blank" rel="noopener" class="chip-btn" style="padding:5px 9px;font-size:11px;text-decoration:none;">📋 Google Form ↗</a>` : ''}
                    ${sYt ? `<button type="button" class="chip-btn" style="padding:5px 9px;font-size:11px;border-color:rgba(244,63,94,.4);color:#fda4af;" onclick="previewAdminVideoUrl(${JSON.stringify(it.youtube_url)}, ${JSON.stringify(it.title_en)})">🎥 Solution Video</button>` : ''}
                  </div>
                </div>
              `;
            }).join('');
            return `<div style="padding:12px;border-radius:12px;border:1px solid var(--line);margin-bottom:10px;"><div class="between" style="gap:6px;flex-wrap:wrap;"><strong>${ser.is_admin_created ? '⭐ ' : ''}${esc(ser.title_en)}</strong><span class="badge ok">${esc(ser.series_type)} · ${(ser.items || []).length} Tests</span></div>${ser.description ? `<p class="sub" style="margin:3px 0 0;font-size:11.5px;">${esc(ser.description)}</p>` : ''}${itemsHtml}</div>`;
          }).join('')
        : '<p class="sub">No separate test series posted for this course yet.</p>';
    }

    renderCuratedResourcesInto('testoCourseResourcesBox', res.course_resources || [], '');
    try { localStorage.setItem(`supro_testo_sched_${track}_${day}`, JSON.stringify(res)); } catch {}
    loadTestoLeaderboard?.();
  } catch (e) {
    box.innerHTML = `<p class="sub">${esc(e.message)}</p>`;
  }
}

const _secCbt = {
  token: '',
  exam: null,
  questions: [],
  idx: 0,
  responses: {},
  qEnteredAt: 0,
  lang: 'en',
  activeSection: 'ALL',
  timeLeft: 0,
  timerHandle: null,
  violations: 0,
  maxViolations: 3,
  strictCbt: true,
  enforceFullscreen: true,
  blockCopyPaste: true,
  trackTabSwitches: true,
  proctorBound: false,
  scratchText: '',
  calcExpr: '',
  submitted: false,
};

function openSecureCbtModalWithData(startPayload) {
  const modal = document.getElementById('modalSecureCbt');
  if (!modal) return;
  const ex = startPayload.exam || {};
  const secObj = ex.security || {};
  _secCbt.token = startPayload.session_token;
  _secCbt.exam = ex;
  _secCbt.questions = startPayload.questions || [];
  _secCbt.idx = 0;
  _secCbt.responses = {};
  _secCbt.questions.forEach((_, i) => {
    _secCbt.responses[i] = { answer: '', status: i === 0 ? 'NOT_ANSWERED' : 'NOT_VISITED', time_ms: 0, changed: false };
  });
  _secCbt.timeLeft = Number(ex.duration_seconds || 900);
  _secCbt.violations = 0;
  _secCbt.strictCbt = ex.strict_cbt !== undefined ? Boolean(ex.strict_cbt) : true;
  _secCbt.enforceFullscreen = _secCbt.strictCbt && Boolean(secObj.enforce_fullscreen ?? ex.enforce_fullscreen ?? true);
  _secCbt.blockCopyPaste = _secCbt.strictCbt && Boolean(secObj.block_copy_paste ?? ex.block_copy_paste ?? true);
  _secCbt.trackTabSwitches = _secCbt.strictCbt && Boolean(secObj.track_tab_switches ?? ex.track_tab_switches ?? true);
  _secCbt.maxViolations = _secCbt.strictCbt ? Number(ex.max_violations || 3) : 0;
  _secCbt.submitted = false;
  _secCbt.activeSection = 'ALL';
  _secCbt.lang = STATE.lang === 'ta' ? 'ta' : 'en';

  const box = document.getElementById('modalSecureCbtBox');
  if (box) box.style.userSelect = _secCbt.blockCopyPaste ? 'none' : 'text';

  modal.classList.remove('hidden');
  renderSecureCbtInstructions();
}

async function launchSecureSeriesCbtBriefing(seriesItemId, subject = '') {
  const modal = document.getElementById('modalSecureCbt');
  const body = document.getElementById('secureCbtBody');
  if (modal) modal.classList.remove('hidden');
  if (body) body.innerHTML = '<p class="sub">Initializing Test Series CBT session from server...</p>';
  try {
    const track = getSelectedTestoTrack();
    const board = getSelectedTestoBoard();
    const res = await api('/api/testo/cbt/start', {
      method: 'POST',
      body: JSON.stringify({
        phone: STATE.phone || '',
        learnerKey: _tutoState.learnerKey || 'primary',
        userName: STATE.data?.profile?.full_name || 'AISOLOGY Scholar',
        track,
        board,
        seriesItemId,
        subject,
      }),
    });
    openSecureCbtModalWithData(res);
  } catch (e) {
    if (body) body.innerHTML = `<p class="sub">${esc(e.message)}</p><button class="btn btn-soft" onclick="closeSecureCbtModal()">Close</button>`;
  }
}

async function launchSecureCbtBriefing(day, hour, subject) {
  const modal = document.getElementById('modalSecureCbt');
  const body = document.getElementById('secureCbtBody');
  if (modal) modal.classList.remove('hidden');
  if (body) body.innerHTML = '<p class="sub">Initializing encrypted CBT session from server...</p>';
  try {
    const track = getSelectedTestoTrack();
    const board = getSelectedTestoBoard();
    const res = await api('/api/testo/cbt/start', {
      method: 'POST',
      body: JSON.stringify({
        phone: STATE.phone || '',
        learnerKey: _tutoState.learnerKey || 'primary',
        userName: STATE.data?.profile?.full_name || 'AISOLOGY Scholar',
        track,
        board,
        dayNumber: day,
        hourNumber: hour,
        subject,
      }),
    });
    openSecureCbtModalWithData(res);
  } catch (e) {
    if (body) body.innerHTML = `<p class="sub">${esc(e.message)}</p><button class="btn btn-soft" onclick="closeSecureCbtModal()">Close</button>`;
  }
}

function renderSecureCbtInstructions() {
  const body = document.getElementById('secureCbtBody');
  const ex = _secCbt.exam || {};
  if (!body) return;
  const instList = Array.isArray(ex.instructions) ? ex.instructions : [];
  const isStrict = _secCbt.strictCbt;
  const declText = isStrict && _secCbt.trackTabSwitches
    ? `I have read all instructions. Active security checks (${[_secCbt.enforceFullscreen ? 'Fullscreen' : '', _secCbt.blockCopyPaste ? 'Anti-Copy' : '', _secCbt.trackTabSwitches ? `Tab-Switch Auto-Submit after ${Number(_secCbt.maxViolations || 3)} violations` : ''].filter(Boolean).join(', ')}) apply.`
    : 'I have read all instructions. This assessment runs in Open Practice Mode (proctoring lock disabled) so learners can practice comfortably.';
  body.innerHTML = `
    <div class="between" style="gap:8px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:10px;">
      <div>
        <span class="ver-pill">${isStrict ? 'BANKING / NTA PROCTORED CBT BRIEFING' : 'OPEN PRACTICE CBT BRIEFING (PROCTORING OFF)'}</span>
        <h3 style="margin:6px 0 2px;">${esc(ex.exam_title || 'CBT Exam')}</h3>
        <p class="sub" style="margin:0;">${esc(ex.track_label || '')} (${esc(ex.board || '')}) · Day ${Number(ex.day_number || 1)} Hour ${Number(ex.hour_number || 1)}</p>
      </div>
      <button type="button" class="chip-btn" onclick="closeSecureCbtModal()">✕ Cancel</button>
    </div>
    <div class="goal-stat-row" style="margin:12px 0;">
      <div class="goal-stat-pill"><small>Questions</small><strong>${Number(ex.total_questions || 0)}</strong></div>
      <div class="goal-stat-pill"><small>Duration</small><strong>${Math.round(Number(ex.duration_seconds || 900) / 60)} Mins</strong></div>
      <div class="goal-stat-pill"><small>Marking</small><strong>+${Number(ex.positive_mark || 1)} / -${Number(ex.negative_mark || 0)}</strong></div>
      <div class="goal-stat-pill"><small>Security Mode</small><strong style="color:${isStrict ? '#fda4af' : '#7dd3fc'};">${isStrict && _secCbt.trackTabSwitches ? `${Number(_secCbt.maxViolations || 3)} Max Viol` : 'Open (No Lock)'}</strong></div>
    </div>
    <div class="list-row" style="cursor:default;margin-bottom:10px;">
      <h4 style="margin-top:0;">General Instructions &amp; CBT Security Protocol</h4>
      <ul style="margin:6px 0 0 18px;line-height:1.65;font-size:12.5px;">
        ${instList.map((t) => `<li>${esc(t)}</li>`).join('')}
        <li>Server-side grading active (answer keys unlock only after submission).</li>
        <li>Palette Legend: <span class="badge ok">Green = Answered</span> <span class="badge amber">Purple = Marked for Review</span> <span class="badge info">Purple+Dot = Answered &amp; Marked (Evaluated)</span></li>
      </ul>
    </div>
    <label style="display:flex;align-items:center;gap:8px;padding:10px;border-radius:10px;background:rgba(16,185,129,.08);border:1px solid rgba(16,185,129,.3);cursor:pointer;font-size:12.5px;margin-bottom:12px;">
      <input type="checkbox" id="cbtAgreeChk" onchange="document.getElementById('cbtBeginBtn').disabled=!this.checked" />
      <span><strong>Declaration:</strong> ${esc(declText)}</span>
    </label>
    <div class="between" style="gap:8px;flex-wrap:wrap;">
      ${ex.youtube_url ? `<button type="button" class="chip-btn" onclick="previewAdminVideoUrl(${JSON.stringify(ex.youtube_url)}, 'Pre-Exam Guidance Video')">🎥 Watch Pre-Exam Video</button>` : '<span></span>'}
      <button type="button" class="btn btn-wa" id="cbtBeginBtn" disabled onclick="beginActiveSecureCbt()">${_secCbt.enforceFullscreen ? '🚀 Enter Fullscreen &amp; Start CBT →' : '📝 Start Open Practice CBT →'}</button>
    </div>
  `;
}

function beginActiveSecureCbt() {
  const box = document.getElementById('modalSecureCbtBox');
  if (box && box.requestFullscreen && _secCbt.enforceFullscreen) {
    box.requestFullscreen().catch(() => {});
  }
  _secCbt.qEnteredAt = Date.now();
  attachCbtProctoringListeners();
  clearInterval(_secCbt.timerHandle);
  _secCbt.timerHandle = setInterval(() => {
    if (_secCbt.submitted) return clearInterval(_secCbt.timerHandle);
    _secCbt.timeLeft = Math.max(0, _secCbt.timeLeft - 1);
    const tEl = document.getElementById('secCbtTimer');
    if (tEl) tEl.textContent = fmtEduTime(_secCbt.timeLeft);
    if (_secCbt.timeLeft <= 0) {
      clearInterval(_secCbt.timerHandle);
      finalizeSecureCbt('timeout_auto_submit');
    }
  }, 1000);
  renderActiveSecureCbtScreen();
}

function recordSecureCbtQuestionTime() {
  const now = Date.now();
  const cur = _secCbt.responses[_secCbt.idx] || { answer: '', status: 'NOT_ANSWERED', time_ms: 0, changed: false };
  cur.time_ms = (cur.time_ms || 0) + Math.max(200, now - (_secCbt.qEnteredAt || now));
  _secCbt.responses[_secCbt.idx] = cur;
  _secCbt.qEnteredAt = now;
}

function syncCbtHeartbeat() {
  if (!_secCbt.token || _secCbt.submitted) return;
  api('/api/testo/cbt/heartbeat', {
    method: 'POST',
    body: JSON.stringify({ session_token: _secCbt.token, responses: _secCbt.responses }),
  }).catch(() => {});
}

async function handleCbtViolationEvent(type, detail) {
  if (_secCbt.submitted || !_secCbt.token || !_secCbt.strictCbt || !_secCbt.trackTabSwitches) return;
  _secCbt.violations += 1;
  const badge = document.getElementById('secCbtViolBadge');
  if (badge) {
    badge.textContent = `🚨 Violations: ${_secCbt.violations}/${_secCbt.maxViolations}`;
    badge.className = 'badge amber';
  }
  const warnBox = document.getElementById('secCbtProctorBanner');
  if (warnBox) {
    warnBox.classList.remove('hidden');
    warnBox.textContent = `⚠️ Proctoring Alert (${type}): Warning ${_secCbt.violations} of ${_secCbt.maxViolations}. Exceeding limit auto-submits exam!`;
  }
  const res = await api('/api/testo/cbt/violation', {
    method: 'POST',
    body: JSON.stringify({ session_token: _secCbt.token, violation_type: type, detail }),
  }).catch(() => null);
  if (res?.should_auto_submit || (_secCbt.maxViolations > 0 && _secCbt.violations >= _secCbt.maxViolations)) {
    finalizeSecureCbt('violation_auto_submit');
  }
}

function attachCbtProctoringListeners() {
  if (_secCbt.proctorBound) return;
  if (!_secCbt.strictCbt && !_secCbt.blockCopyPaste) return;
  _secCbt.proctorBound = true;
  if (_secCbt.strictCbt && _secCbt.trackTabSwitches) {
    window._secCbtVisHandler = () => {
      if (document.hidden && !_secCbt.submitted) handleCbtViolationEvent('tab_switch', 'Document hidden');
    };
    window._secCbtBlurHandler = () => {
      if (!_secCbt.submitted) handleCbtViolationEvent('window_blur', 'Lost focus');
    };
    document.addEventListener('visibilitychange', window._secCbtVisHandler);
    window.addEventListener('blur', window._secCbtBlurHandler);
  }
  if (_secCbt.blockCopyPaste) {
    window._secCbtKeyHandler = (e) => {
      if (_secCbt.submitted) return;
      if ((e.ctrlKey || e.metaKey) && ['c', 'v', 'x', 'u', 'p', 's'].includes(String(e.key || '').toLowerCase())) {
        e.preventDefault();
        if (_secCbt.trackTabSwitches) handleCbtViolationEvent('copy_shortcut_blocked', e.key);
      } else if (e.key === 'F12' || e.key === 'PrintScreen') {
        e.preventDefault();
        if (_secCbt.trackTabSwitches) handleCbtViolationEvent('restricted_key', e.key);
      }
    };
    window._secCbtCtxHandler = (e) => { if (!_secCbt.submitted) e.preventDefault(); };
    document.addEventListener('keydown', window._secCbtKeyHandler, true);
    document.addEventListener('contextmenu', window._secCbtCtxHandler, true);
  }
}

function detachCbtProctoringListeners() {
  if (!_secCbt.proctorBound) return;
  _secCbt.proctorBound = false;
  if (window._secCbtVisHandler) document.removeEventListener('visibilitychange', window._secCbtVisHandler);
  if (window._secCbtBlurHandler) window.removeEventListener('blur', window._secCbtBlurHandler);
  if (window._secCbtKeyHandler) document.removeEventListener('keydown', window._secCbtKeyHandler, true);
  if (window._secCbtCtxHandler) document.removeEventListener('contextmenu', window._secCbtCtxHandler, true);
  window._secCbtVisHandler = null;
  window._secCbtBlurHandler = null;
  window._secCbtKeyHandler = null;
  window._secCbtCtxHandler = null;
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
}

function renderActiveSecureCbtScreen() {
  const body = document.getElementById('secureCbtBody');
  const q = _secCbt.questions[_secCbt.idx];
  const ex = _secCbt.exam || {};
  if (!body || !q) return;

  const isTa = _secCbt.lang === 'ta';
  const curResp = _secCbt.responses[_secCbt.idx] || {};
  if (curResp.status === 'NOT_VISITED') curResp.status = curResp.answer ? 'ANSWERED' : 'NOT_ANSWERED';
  const opts = isTa && q.options_ta ? q.options_ta : (q.options || {});
  const secs = Array.isArray(ex.sections) ? ex.sections : [];

  const palButtons = _secCbt.questions.map((qq, i) => {
    const st = _secCbt.responses[i]?.status || 'NOT_VISITED';
    let bg = '#1e293b'; let brd = '1px solid #334155'; let dot = '';
    if (st === 'ANSWERED') { bg = 'rgba(16,185,129,.28)'; brd = '1px solid #10b981'; }
    else if (st === 'NOT_ANSWERED') { bg = 'rgba(244,63,94,.24)'; brd = '1px solid #f43f5e'; }
    else if (st === 'REVIEW') { bg = 'rgba(168,85,247,.28)'; brd = '1px solid #a855f7'; }
    else if (st === 'ANSWERED_REVIEW') { bg = 'rgba(168,85,247,.32)'; brd = '1px solid #10b981'; dot = '•'; }
    if (i === _secCbt.idx) brd = '2px solid #fff';
    return `<button type="button" onclick="recordSecureCbtQuestionTime();_secCbt.idx=${i};renderActiveSecureCbtScreen()" style="width:34px;height:34px;border-radius:8px;background:${bg};border:${brd};color:#fff;font-weight:800;font-size:12px;cursor:pointer;">${i + 1}${dot}</button>`;
  }).join('');

  body.innerHTML = `
    <div class="between" style="gap:8px;flex-wrap:wrap;padding-bottom:8px;border-bottom:1px solid var(--line);">
      <div class="row" style="gap:6px;flex-wrap:wrap;">
        <span class="badge ok">${esc(ex.exam_title)}</span>
        ${_secCbt.strictCbt && _secCbt.trackTabSwitches
          ? `<span class="badge amber" id="secCbtViolBadge">🛡️ Violations: ${_secCbt.violations}/${_secCbt.maxViolations}</span>`
          : `<span class="badge info" id="secCbtViolBadge">${_secCbt.strictCbt ? '🛡️ Guarded Mode' : '🔓 Open Practice'}</span>`}
      </div>
      <div class="row" style="gap:6px;flex-wrap:wrap;">
        <span class="badge info mono" style="font-size:13px;">⏳ <strong id="secCbtTimer">${fmtEduTime(_secCbt.timeLeft)}</strong></span>
        <button type="button" class="chip-btn" style="padding:4px 9px;font-size:11px;" onclick="_secCbt.lang=_secCbt.lang==='ta'?'en':'ta';renderActiveSecureCbtScreen()">${isTa ? 'EN' : 'தமிழ்'}</button>
        <button type="button" class="chip-btn" style="padding:4px 9px;font-size:11px;" onclick="document.getElementById('secCbtToolsBox').classList.toggle('hidden')">🧮 Calc / Rough</button>
        <button type="button" class="btn btn-dark" style="background:#e11d48;color:#fff;padding:5px 11px;font-size:11.5px;" onclick="if(confirm('Submit CBT exam now?'))finalizeSecureCbt('user_submit')">Finish CBT</button>
      </div>
    </div>

    <div id="secCbtProctorBanner" class="status-note status-err ${_secCbt.violations > 0 ? '' : 'hidden'}" style="margin:8px 0;">
      ⚠️ Proctoring Alert: ${_secCbt.violations} / ${_secCbt.maxViolations} violations logged.
    </div>

    ${secs.length > 1 ? `<div class="row" style="gap:5px;flex-wrap:wrap;margin:8px 0;">${secs.map((sec) => `<button type="button" class="chip-btn" style="font-size:11px;" onclick="jumpSecureCbtSection(${JSON.stringify(sec)})">${esc(sec)}</button>`).join('')}</div>` : ''}

    <div id="secCbtToolsBox" class="list-row hidden" style="cursor:default;margin:8px 0;background:#081020;">
      <div class="row" style="gap:10px;flex-wrap:wrap;">
        <div style="flex:1;min-width:200px;">
          <small class="sub">📝 Rough Sheet Pad</small>
          <textarea rows="2" placeholder="Rough calculations..." oninput="_secCbt.scratchText=this.value" style="font-size:12px;">${esc(_secCbt.scratchText)}</textarea>
        </div>
        ${ex.allow_calculator ? `<div style="min-width:210px;"><small class="sub">🧮 Quick Calculator (Enter e.g. 24*15/100)</small><div class="row" style="gap:4px;"><input id="secCbtCalcInp" type="text" value="${esc(_secCbt.calcExpr)}" style="font-size:12px;" /><button type="button" class="chip-btn" onclick="evalSecCbtCalc()">=</button></div><div id="secCbtCalcOut" class="sub" style="margin-top:4px;color:#6ee7b7;"></div></div>` : ''}
      </div>
    </div>

    <div style="display:grid;grid-template-columns:1fr 240px;gap:14px;margin-top:10px;" class="cbt-active-grid">
      <div>
        <div class="between" style="margin-bottom:8px;">
          <strong>Question ${_secCbt.idx + 1} of ${_secCbt.questions.length} · ${esc(q.section)}</strong>
          <span class="sub">+${Number(ex.positive_mark || 1)} / -${Number(ex.negative_mark || 0)}</span>
        </div>
        <div class="list-row" style="cursor:default;padding:14px;margin-bottom:10px;">
          <p style="margin:0;font-size:14.5px;font-weight:700;line-height:1.55;white-space:pre-line;">${esc(isTa && q.question_ta ? q.question_ta : q.question_en)}</p>
        </div>
        ${['A', 'B', 'C', 'D'].filter((k) => opts[k]).map((k) =>
          `<button type="button" class="cbt-opt ${curResp.answer === k ? 'selected' : ''}" onclick="pickSecureCbtOpt('${k}')"><span class="key-badge">${k}</span><span>${esc(opts[k])}</span></button>`
        ).join('')}
        <div class="between" style="margin-top:12px;gap:6px;flex-wrap:wrap;">
          <div class="row" style="gap:6px;">
            <button type="button" class="chip-btn" onclick="markSecureCbtReview()">🚩 Mark for Review &amp; Next</button>
            <button type="button" class="btn btn-soft" style="padding:6px 10px;" onclick="clearSecureCbtOpt()">Clear</button>
          </div>
          <div class="row" style="gap:6px;">
            <button type="button" class="btn btn-soft" ${_secCbt.idx === 0 ? 'disabled' : ''} onclick="recordSecureCbtQuestionTime();_secCbt.idx--;renderActiveSecureCbtScreen()">← Prev</button>
            <button type="button" class="btn btn-wa" onclick="saveAndNextSecureCbt()">${_secCbt.idx + 1 < _secCbt.questions.length ? 'Save &amp; Next →' : '✅ Save &amp; Submit CBT'}</button>
          </div>
        </div>
      </div>
      <div class="list-row" style="cursor:default;padding:12px;">
        <h4 style="margin:0 0 8px;">Question Palette</h4>
        <div style="display:flex;flex-wrap:wrap;gap:6px;">${palButtons}</div>
      </div>
    </div>
  `;
  window.renderEduMathIn?.(body);
}

function jumpSecureCbtSection(sec) {
  const i = _secCbt.questions.findIndex((q) => q.section === sec);
  if (i >= 0) { recordSecureCbtQuestionTime(); _secCbt.idx = i; renderActiveSecureCbtScreen(); }
}

function evalSecCbtCalc() {
  const inp = document.getElementById('secCbtCalcInp')?.value || '';
  _secCbt.calcExpr = inp;
  if (!/^[0-9+\-*/().\s%]+$/.test(inp)) {
    document.getElementById('secCbtCalcOut').textContent = 'Invalid expression';
    return;
  }
  try {
    const val = Function(`"use strict"; return (${inp})`)();
    document.getElementById('secCbtCalcOut').textContent = `= ${Number(val).toFixed(4).replace(/\.?0+$/, '')}`;
  } catch { document.getElementById('secCbtCalcOut').textContent = 'Error'; }
}

function pickSecureCbtOpt(k) {
  const cur = _secCbt.responses[_secCbt.idx] || { answer: '', status: 'NOT_ANSWERED', time_ms: 0, changed: false };
  if (cur.answer && cur.answer !== k) cur.changed = true;
  cur.answer = k;
  cur.status = cur.status === 'REVIEW' || cur.status === 'ANSWERED_REVIEW' ? 'ANSWERED_REVIEW' : 'ANSWERED';
  _secCbt.responses[_secCbt.idx] = cur;
  renderActiveSecureCbtScreen();
}

function clearSecureCbtOpt() {
  const cur = _secCbt.responses[_secCbt.idx] || {};
  cur.answer = '';
  cur.status = 'NOT_ANSWERED';
  _secCbt.responses[_secCbt.idx] = cur;
  renderActiveSecureCbtScreen();
}

function markSecureCbtReview() {
  recordSecureCbtQuestionTime();
  const cur = _secCbt.responses[_secCbt.idx] || {};
  cur.status = cur.answer ? 'ANSWERED_REVIEW' : 'REVIEW';
  _secCbt.responses[_secCbt.idx] = cur;
  syncCbtHeartbeat();
  if (_secCbt.idx + 1 < _secCbt.questions.length) _secCbt.idx++;
  renderActiveSecureCbtScreen();
}

function saveAndNextSecureCbt() {
  recordSecureCbtQuestionTime();
  syncCbtHeartbeat();
  if (_secCbt.idx + 1 < _secCbt.questions.length) {
    _secCbt.idx++;
    renderActiveSecureCbtScreen();
  } else {
    finalizeSecureCbt('user_submit');
  }
}

async function finalizeSecureCbt(reason = 'user_submit') {
  if (_secCbt.submitted) return;
  _secCbt.submitted = true;
  clearInterval(_secCbt.timerHandle);
  recordSecureCbtQuestionTime();
  detachCbtProctoringListeners();

  const body = document.getElementById('secureCbtBody');
  if (body) body.innerHTML = '<p class="sub">Computing server-verified scorecard &amp; solution analysis...</p>';
  try {
    const out = await api('/api/testo/cbt/submit', {
      method: 'POST',
      body: JSON.stringify({ session_token: _secCbt.token, responses: _secCbt.responses, reason }),
    });
    renderSecureCbtScorecard(out);
    invalidateCache('/api/edu/');
    if (STATE.phone) { loadEduDashboard(); loadExamHubSummary(); }
    if (window._activeTileView === 'edu_mock') loadTestoDailyCbtSchedule(false);
  } catch (e) {
    if (body) body.innerHTML = `<p class="sub">${esc(e.message)}</p><button class="btn btn-soft" onclick="closeSecureCbtModal()">Close</button>`;
  }
}

function renderSecureCbtScorecard(out) {
  const body = document.getElementById('secureCbtBody');
  if (!body) return;
  const s = out.score_summary || {};
  const rev = out.review || [];
  const ytVid = extractYoutubeVideoId(out.youtube_url || _secCbt.exam?.youtube_url || '');

  body.innerHTML = `
    <div class="between" style="gap:8px;flex-wrap:wrap;border-bottom:1px solid var(--line);padding-bottom:10px;">
      <div>
        <span class="badge ${s.proctor_status === 'open_practice' ? 'info' : s.proctor_status === 'verified_clean' ? 'ok' : 'amber'}">${s.proctor_status === 'open_practice' ? '📘 Open Practice Attempt (Proctoring Off)' : s.proctor_status === 'verified_clean' ? '🛡️ Verified Clean CBT (0 Violations)' : `⚠️ Proctored Flag (${Number(s.violation_count || 0)} Violation)`}</span>
        <h3 style="margin:6px 0 2px;">🏆 ${esc(s.exam_title || 'CBT Scorecard')}</h3>
      </div>
      <button type="button" class="btn btn-wa" onclick="closeSecureCbtModal()">Done &amp; Return</button>
    </div>
    <div class="goal-stat-row" style="margin:12px 0;">
      <div class="goal-stat-pill"><small>Net Score</small><strong>${s.net_marks} / ${s.max_marks}</strong></div>
      <div class="goal-stat-pill"><small>Accuracy</small><strong>${s.accuracy_pct}%</strong></div>
      <div class="goal-stat-pill"><small>Cohort Rank</small><strong style="color:#38bdf8;">${s.cohort_percentile != null ? `${Number(s.cohort_percentile).toFixed(1)}%ile` : 'Calibrating'}</strong></div>
      <div class="goal-stat-pill"><small>Speed &amp; Mistakes</small><strong>${s.avg_seconds_per_question || 0}s/Q · ${Number(s.sm2_queued_count ?? s.wrong_count ?? 0)} To Revise</strong></div>
      <div class="goal-stat-pill"><small>Negative Lost</small><strong style="color:#fda4af;">-${s.negative_marks_deducted} (${Number(s.rushed_errors_count || 0)} Rushed)</strong></div>
    </div>
    ${s.cutoff_prediction?.band ? `<div class="status-note" style="margin-bottom:10px;border-color:rgba(56,189,248,0.45);background:rgba(56,189,248,0.08);">🎯 <strong>${esc(s.cutoff_prediction.band)}</strong> — ${esc(s.cutoff_prediction.detail || '')}</div>` : ''}
    ${out.day_unlock?.unlocked_next ? `<div class="status-note" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;border-color:rgba(16,185,129,0.55);background:rgba(16,185,129,0.10);"><span>🎉 <strong>Day ${Number(out.day_unlock.day_number || s.day_number || 1)} Completed!</strong> Day <strong>${Number(out.day_unlock.unlocked_day)}</strong> is now UNLOCKED — keep going at your capacity today!</span><div class="row" style="gap:6px;"><button type="button" class="btn btn-wa" style="padding:5px 12px;font-size:11.5px;" onclick="closeSecureCbtModal();jumpTestoTermDay(${Number(out.day_unlock.unlocked_day)})">🚀 Start Day ${Number(out.day_unlock.unlocked_day)} CBT →</button><button type="button" class="chip-btn" style="padding:5px 10px;font-size:11.5px;" onclick="closeSecureCbtModal();switchWorkspaceTileView('edu_lessons');selectCalendarDay(${Number(out.day_unlock.unlocked_day)})">📘 Day ${Number(out.day_unlock.unlocked_day)} TutO</button></div></div>` : ''}
    ${(!s.passed || Number(s.wrong_count || 0) > 0) && (out.exam?.session_kind || _secCbt.exam?.session_kind || 'hourly') === 'hourly' ? `<div class="status-note" style="margin-bottom:12px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;"><span>📘 <strong>Weak Concept Remediation:</strong> Revise Day ${Number(s.day_number || out.exam?.day_number || 1)} Hour ${Number(s.hour_number || out.exam?.hour_number || 1)} in TuTo to strengthen missed concepts.</span><button type="button" class="btn btn-blue" style="padding:5px 11px;font-size:11.5px;" onclick="closeSecureCbtModal();openLinkedTutoLessonFromTesto(${Number(s.day_number || out.exam?.day_number || 1)}, ${Number(s.hour_number || out.exam?.hour_number || 1)})">📚 Revise TuTo Lesson →</button></div>` : ''}
    ${ytVid ? `<h4>🎥 Exam Discussion &amp; Solution Video</h4>${buildCleanYoutubePlayerMarkup(ytVid, 0, false)}` : ''}
    <h4>📝 Solution &amp; Explanation Review</h4>
    <div style="display:grid;gap:8px;margin-top:8px;">
      ${rev.map((r) => `
        <div class="list-row" style="cursor:default;border-color:${r.status === 'correct' ? 'rgba(16,185,129,.45)' : r.status === 'wrong' ? 'rgba(244,63,94,.45)' : 'var(--line)'};">
          <div class="between" style="gap:6px;flex-wrap:wrap;">
            <strong>Q${r.index + 1}. ${r.status === 'correct' ? '✅' : r.status === 'wrong' ? '❌' : '⏭️'} ${esc(r.question_en)}</strong>
            <span class="badge ${r.status === 'correct' ? 'ok' : 'amber'}">Your: ${esc(r.picked_option || '-')} | Ans: ${esc(r.correct_option)}</span>
          </div>
          <p class="sub" style="margin:6px 0 0;font-size:12px;">${esc(r.explanation_en || '')}${r.book_source_ref ? ` · 📖 ${esc(r.book_source_ref)}` : ''}</p>
        </div>
      `).join('')}
    </div>
  `;
  window.renderEduMathIn?.(body);
  if (ytVid) mountCleanEduYoutubePlayer(ytVid, 0).catch(() => {});
  loadTestoLeaderboard?.();
}

async function loadTestoLeaderboard() {
  const box = document.getElementById('testoLeaderboardBox');
  const winLbl = document.getElementById('testoSundayWindowText');
  if (!box) return;
  const track = document.getElementById('testoTrackSel')?.value || _eduDashCache?.student?.exam_goal || 'class_10';
  try {
    const res = await api(`/api/testo/leaderboard?track=${encodeURIComponent(track)}&phone=${encodeURIComponent(STATE.phone || '')}`);
    if (winLbl && res.sunday_mega_test) {
      winLbl.textContent = `${res.sunday_mega_test.title} · Next: ${res.sunday_mega_test.next_date_ist} (${res.sunday_mega_test.window_ist})`;
    }
    const leaders = res.leaders || [];
    box.innerHTML = leaders.length
      ? leaders.map((l) => `<div class="list-row" style="cursor:default;${l.is_me ? 'border-color:#10b981;background:rgba(16,185,129,0.10);' : ''}"><div class="between"><strong>#${l.rank} ${esc(l.learner_name)} (${esc(l.phone_masked)}) ${l.is_me ? '· YOU' : ''}</strong><span class="badge ok">${esc(l.avg_accuracy)}% (${esc(l.tests_taken)} tests)</span></div></div>`).join('')
      : '<p class="sub">Complete today’s CBT to enter your course cohort leaderboard!</p>';
  } catch (e) {
    box.innerHTML = `<p class="sub">${esc(e.message)}</p>`;
  }
}
window.loadTestoLeaderboard = loadTestoLeaderboard;

function closeSecureCbtModal() {
  clearInterval(_secCbt.timerHandle);
  _secCbt.submitted = true;
  detachCbtProctoringListeners();
  destroyEduYtPlayer();
  closeModal('modalSecureCbt');
}

function jumpDashStartDay(target) {
  const unDay = Math.max(1, Number(_tutoState.lastUnlockedDay || localStorage.getItem('supro_unlocked_day') || 1));
  if (target === 'testo') {
    const td = document.getElementById('testoStuDay');
    if (td) td.value = String(unDay);
    switchWorkspaceTileView('edu_mock');
  } else {
    const dEl = document.getElementById('v2DayNum');
    if (dEl) dEl.value = String(unDay);
    switchWorkspaceTileView('edu_lessons');
    load300x8Schedule(unDay);
  }
}

let _adminAlertsCache = { alerts: [], unread_count: 0, latest_alert: null };
let _adminAlertPollTimer = null;

function renderGlobalAdminAlertBar() {
  const bar = document.getElementById('globalAdminAlertBar');
  const titleEl = document.getElementById('globalAdminAlertTitle');
  const textEl = document.getElementById('globalAdminAlertText');
  const badgeEl = document.getElementById('globalAdminAlertBadge');
  const unreadEl = document.getElementById('adminAlertUnreadBadge');
  const alerts = _adminAlertsCache.alerts || [];
  const unread = Number(_adminAlertsCache.unread_count || 0);
  if (unreadEl) {
    unreadEl.textContent = String(unread);
    unreadEl.classList.toggle('hidden', unread <= 0);
  }
  const latest = _adminAlertsCache.latest_alert || alerts[0];
  if (bar && latest) {
    const prio = String(latest.priority || 'important').toUpperCase();
    if (badgeEl) badgeEl.textContent = prio === 'URGENT' ? '🚨 URGENT ADMIN ALERT' : prio === 'INFO' ? 'ℹ️ NOTICE' : '📢 ADMIN NOTICE';
    if (titleEl) titleEl.textContent = latest.title || 'Announcement';
    if (textEl) textEl.textContent = String(latest.message || '').slice(0, 120);
    bar.classList.remove('hidden');
  } else if (bar) {
    bar.classList.add('hidden');
  }
}

async function loadAdminBroadcastAlertsUi(renderAdminList = false) {
  try {
    const track = getSelectedTutoTrack() || localStorage.getItem('supro_edu_track') || 'ALL';
    const res = await api(`/api/edu/alerts?phone=${encodeURIComponent(STATE.phone || '')}&track=${encodeURIComponent(track)}&limit=20`);
    _adminAlertsCache = {
      alerts: res.alerts || [],
      unread_count: Number(res.unread_count || 0),
      latest_alert: res.latest_alert || res.alerts?.[0] || null,
    };
    renderGlobalAdminAlertBar();
    if (renderAdminList) {
      const box = document.getElementById('admAlertsActiveList');
      if (box) {
        box.innerHTML = (_adminAlertsCache.alerts || []).length
          ? _adminAlertsCache.alerts.map((a) => `
              <div class="list-row" style="cursor:default;padding:10px;margin-bottom:6px;">
                <div class="between" style="gap:6px;flex-wrap:wrap;">
                  <strong>${esc(String(a.priority || 'important').toUpperCase())} · ${esc(a.title)} <span class="badge info" style="font-size:10px;">${esc(a.target_track || 'ALL')}</span></strong>
                  <button type="button" class="chip-btn" style="font-size:11px;color:#fda4af;" onclick="deactivateAdminAlertUi(${JSON.stringify(a.id)})">🗑️ Archive</button>
                </div>
                <p class="sub" style="margin:4px 0 0;font-size:12px;">${esc(a.message)}</p>
              </div>
            `).join('')
          : '<p class="sub">No active broadcast alerts right now.</p>';
      }
    }
  } catch {}
}

function startAdminAlertPolling() {
  if (_adminAlertPollTimer) clearInterval(_adminAlertPollTimer);
  _adminAlertPollTimer = setInterval(() => {
    if (STATE.phone || !document.getElementById('appView')?.classList.contains('hidden')) {
      loadAdminBroadcastAlertsUi(false);
    }
  }, 45000);
}

function openAdminAlertsModal() {
  openModal('modalAdminAlerts');
  loadAdminBroadcastAlertsUi().then(() => {
    const body = document.getElementById('adminAlertsModalBody');
    const alerts = _adminAlertsCache.alerts || [];
    if (!body) return;
    body.innerHTML = alerts.length
      ? alerts.map((a) => `
          <div class="list-row" style="cursor:default;padding:12px;margin-bottom:8px;${!a.is_read ? 'border-color:rgba(245,158,11,0.55);background:rgba(245,158,11,0.06);' : ''}">
            <div class="between" style="gap:6px;flex-wrap:wrap;">
              <strong>${a.priority === 'urgent' ? '🚨' : '📢'} ${esc(a.title)}</strong>
              <span class="badge ${a.is_read ? 'info' : 'amber'}" style="font-size:10px;">${a.is_read ? 'Read' : 'NEW'} · ${esc(a.target_track || 'ALL')}</span>
            </div>
            <p style="margin:6px 0 4px;font-size:13px;line-height:1.45;">${esc(a.message)}</p>
            <div class="between" style="gap:6px;flex-wrap:wrap;">
              <small class="sub">${esc(String(a.created_at || '').slice(0, 16).replace('T', ' '))}</small>
              ${a.action_url ? `<a href="${esc(a.action_url)}" target="_blank" rel="noopener" class="chip-btn" style="padding:3px 9px;font-size:11px;text-decoration:none;">Open Link ↗</a>` : ''}
            </div>
          </div>
        `).join('')
      : '<p class="sub">No announcements from Admin yet.</p>';
  });
}

async function markAdminAlertsReadUi() {
  if (!STATE.phone) return;
  try {
    await api('/api/edu/alerts/read', {
      method: 'POST',
      body: JSON.stringify({ phone: STATE.phone, markAll: true }),
    });
    await loadAdminBroadcastAlertsUi();
    openAdminAlertsModal();
  } catch {}
}

async function sendAdminAlertUi() {
  const btn = document.getElementById('admSendAlertBtn');
  const title = document.getElementById('admAlertTitleInp')?.value?.trim() || 'Important Admin Announcement';
  const message = document.getElementById('admAlertMsgInp')?.value?.trim() || '';
  const priority = document.getElementById('admAlertPrioritySel')?.value || 'important';
  const targetTrack = document.getElementById('admAlertTargetSel')?.value || 'ALL';
  const actionUrl = document.getElementById('admAlertUrlInp')?.value?.trim() || '';
  const sendTelegram = Boolean(document.getElementById('admAlertTgChk')?.checked);
  if (!message) return (window.suproToast || window.alert)('Enter alert message first', true);
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Broadcasting...'; }
  try {
    const out = await api('/api/edu/admin/alerts/send', {
      method: 'POST',
      body: JSON.stringify({ title, message, priority, targetTrack, targetModule: 'all', actionUrl, sendTelegram, sentBy: STATE.phone || 'admin' }),
    });
    if (document.getElementById('admAlertTitleInp')) document.getElementById('admAlertTitleInp').value = '';
    if (document.getElementById('admAlertMsgInp')) document.getElementById('admAlertMsgInp').value = '';
    if (document.getElementById('admAlertUrlInp')) document.getElementById('admAlertUrlInp').value = '';
    (window.suproToast || window.alert)(`📢 Broadcast live across all modules! Telegram alerts: ${Number(out.telegram_notified_count || 0)}`);
    await loadAdminBroadcastAlertsUi(true);
  } catch (e) {
    (window.suproToast || window.alert)(e.message, true);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '📢 Publish Alert to All Modules'; }
  }
}

async function deactivateAdminAlertUi(id) {
  try {
    await api(`/api/edu/admin/alerts/${encodeURIComponent(id)}`, { method: 'DELETE' });
    await loadAdminBroadcastAlertsUi(true);
  } catch (e) { (window.suproToast || window.alert)(e.message, true); }
}

window.jumpDashStartDay = jumpDashStartDay;
window.openAdminAlertsModal = openAdminAlertsModal;
window.markAdminAlertsReadUi = markAdminAlertsReadUi;
window.loadAdminBroadcastAlertsUi = loadAdminBroadcastAlertsUi;
window.sendAdminAlertUi = sendAdminAlertUi;
window.deactivateAdminAlertUi = deactivateAdminAlertUi;

window.openTutOHourViewer = openTutOHourViewer;
window.closeTutOHourModal = closeTutOHourModal;
window.openAdminTelegramLink = openAdminTelegramLink;
window.triggerAdminMissingVideosAlertUi = triggerAdminMissingVideosAlertUi;
window.loadAdminHourlyStudio = loadAdminHourlyStudio;
window.saveAdminHourlyStudio = saveAdminHourlyStudio;
window.aiGenerateSingleAdminHour = aiGenerateSingleAdminHour;
window.aiGenerateMissingAdminHours = aiGenerateMissingAdminHours;
window.resetAdminHourlyStudio = resetAdminHourlyStudio;
window.shiftAdminDay = shiftAdminDay;
window.switchAdminStudioSubTab = switchAdminStudioSubTab;
window.setAdminDayPreset = setAdminDayPreset;
window.openAdminTestoTelegramCommand = openAdminTestoTelegramCommand;
window.triggerAdminTestoMissingAlertUi = triggerAdminTestoMissingAlertUi;
window.loadAdminTestoStudio = loadAdminTestoStudio;
window.toggleAdminTestoMasterSecurity = toggleAdminTestoMasterSecurity;
window.syncAdminTestoStrictCheckbox = syncAdminTestoStrictCheckbox;
window.applyAdminTestoSecurityPreset = applyAdminTestoSecurityPreset;
window.aiGenerateAdminTestoHour = aiGenerateAdminTestoHour;
window.saveAdminTestoHour = saveAdminTestoHour;
window.syncAdminTutoTopicsToTestoUi = syncAdminTutoTopicsToTestoUi;
window.loadAdminSeriesManager = loadAdminSeriesManager;
window.saveAdminAdhocCourseUi = saveAdminAdhocCourseUi;
window.deleteAdminAdhocCourseUi = deleteAdminAdhocCourseUi;
window.saveAdminSeparateSeriesUi = saveAdminSeparateSeriesUi;
window.addSeriesItemUi = addSeriesItemUi;
window.aiGenerateSeriesItemUi = aiGenerateSeriesItemUi;
window.deleteAdminSeriesUi = deleteAdminSeriesUi;
window.deleteAdminSeriesItemUi = deleteAdminSeriesItemUi;
window.onAdminMediaImagePicked = onAdminMediaImagePicked;
window.runAdminMediaStudioUi = runAdminMediaStudioUi;
window.loadAdminMediaResourcesList = loadAdminMediaResourcesList;
window.deleteAdminResourceUi = deleteAdminResourceUi;
window.jumpFromTutoToTesto = jumpFromTutoToTesto;
window.openLinkedTutoLessonFromTesto = openLinkedTutoLessonFromTesto;
window.launchSecureSeriesCbtBriefing = launchSecureSeriesCbtBriefing;
window.previewAdminVideoUrl = previewAdminVideoUrl;
window.shiftTestoStudentDay = shiftTestoStudentDay;
window.onTestoTrackOrBoardChange = onTestoTrackOrBoardChange;
window.jumpTestoTermDay = jumpTestoTermDay;
window.openSubmittedCbtReview = openSubmittedCbtReview;
window.enrollExamTrackFromTesto = enrollExamTrackFromTesto;
window.loadTestoDailyCbtSchedule = loadTestoDailyCbtSchedule;
window.launchSecureCbtBriefing = launchSecureCbtBriefing;
window.beginActiveSecureCbt = beginActiveSecureCbt;
window.recordSecureCbtQuestionTime = recordSecureCbtQuestionTime;
window.renderActiveSecureCbtScreen = renderActiveSecureCbtScreen;
window.jumpSecureCbtSection = jumpSecureCbtSection;
window.evalSecCbtCalc = evalSecCbtCalc;
window.pickSecureCbtOpt = pickSecureCbtOpt;
window.clearSecureCbtOpt = clearSecureCbtOpt;
window.markSecureCbtReview = markSecureCbtReview;
window.saveAndNextSecureCbt = saveAndNextSecureCbt;
window.finalizeSecureCbt = finalizeSecureCbt;
window.closeSecureCbtModal = closeSecureCbtModal;
