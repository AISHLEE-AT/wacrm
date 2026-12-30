/* ============================================================================
 * AISOLOGY — The Study of Super-Intelligence (aisology.win · Aishlee Technology)
 * Shared Portal Shell & Service Worker Bootstrap
 * Shared across /, /solvers, /download, /privacy, /terms, /sia, /testo, /crm
 * ============================================================================ */
(function () {
  const SUPRO_API = 'https://api.aisology.win';

  // Ensure Obsidian Dark is the 2027 default unless user chose Daylight Paper ('light')
  const savedTheme = localStorage.getItem('supro_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);

  // ── Telegram Mini App Full-Screen Viewport & Zero-Friction Auto-Auth ──────
  function isTelegramMiniContext() {
    const q = window.location.search || '';
    const h = window.location.hash || '';
    return Boolean(
      window.Telegram?.WebApp?.initData ||
      q.includes('tg_mini=1') ||
      h.includes('tgWebAppData') ||
      h.includes('tgWebAppPlatform') ||
      h.includes('tgWebAppVersion')
    );
  }

  window.requestAisologyTgFullscreen = function () {
    const tg = window.Telegram?.WebApp;
    if (!tg) return;
    try {
      tg.ready?.();
      tg.expand?.();
      tg.setHeaderColor?.('#060A14');
      tg.setBackgroundColor?.('#060A14');
      tg.disableVerticalSwipes?.();
      if (typeof tg.requestFullscreen === 'function' && !tg.isFullscreen) {
        tg.requestFullscreen();
      }
    } catch (_) {}
  };

  function applyTelegramSdkSetup() {
    const tg = window.Telegram?.WebApp;
    if (!tg && !isTelegramMiniContext()) return;
    document.documentElement.classList.add('is-tg-mini');
    window.requestAisologyTgFullscreen();

    if (tg) {
      const syncFsUi = () => {
        const btn = document.getElementById('btnTgFullscreen');
        if (btn) btn.classList.toggle('hidden', Boolean(tg.isFullscreen));
      };
      syncFsUi();
      tg.onEvent?.('fullscreenChanged', syncFsUi);
      tg.onEvent?.('viewportChanged', () => {
        try { if (!tg.isExpanded) tg.expand?.(); } catch (_) {}
        syncFsUi();
      });

      // Fallback first-gesture fullscreen request if pre-gesture call is blocked by desktop/mobile WebView
      const onFirstTap = () => {
        if (typeof tg.requestFullscreen === 'function' && !tg.isFullscreen) {
          try { tg.requestFullscreen(); } catch (_) {}
        }
        window.removeEventListener('pointerdown', onFirstTap, true);
      };
      window.addEventListener('pointerdown', onFirstTap, { capture: true, passive: true });

      const initData = tg.initData || '';
      if (initData && !localStorage.getItem('supro_jwt')) {
        fetch(`${SUPRO_API}/api/auth/telegram/miniapp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ initData }),
        })
          .then((r) => (r.ok ? r.json() : null))
          .then((payload) => {
            if (payload?.authenticated && payload?.token) {
              localStorage.setItem('supro_jwt', payload.token);
              if (payload.user?.phone || payload.profile?.phone) {
                localStorage.setItem('supro_phone', payload.user?.phone || payload.profile?.phone);
              }
              if (typeof window.applyAuthenticatedSession === 'function') {
                window.applyAuthenticatedSession(payload, { skipPinLock: true });
              }
            }
          })
          .catch(() => {});
      }
    }
  }

  if (isTelegramMiniContext()) {
    document.documentElement.classList.add('is-tg-mini');
    if (window.Telegram?.WebApp) {
      applyTelegramSdkSetup();
    } else {
      const tgScript = document.createElement('script');
      tgScript.src = 'https://telegram.org/js/telegram-web-app.js';
      tgScript.async = false;
      tgScript.onload = applyTelegramSdkSetup;
      document.head.appendChild(tgScript);
    }
  }

  window.getSuproLang = function () {
    return localStorage.getItem('supro_lang') === 'ta' ? 'ta' : 'en';
  };
  let portalLang = window.getSuproLang();
  let guestPollTimer = null;
  let guestOmniAttach = null;
  let liveQuizState = null;

  function escHtml(s) {
    return String(s ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  window.updateThemeButtons = function () {
    const mode = document.documentElement.getAttribute('data-theme') || 'dark';
    const isLight = mode === 'light';
    document.querySelectorAll('[data-supro-theme-btn]').forEach((btn) => {
      const label = btn.querySelector('[data-theme-label]');
      if (label) label.textContent = isLight ? 'Obsidian' : 'Daylight';
      else btn.textContent = isLight ? 'Obsidian' : 'Daylight';
    });
  };

  window.shellToggleTheme = function () {
    if (typeof window.toggleTheme === 'function') {
      window.toggleTheme();
    } else {
      const cur = document.documentElement.getAttribute('data-theme') || 'dark';
      const next = cur === 'dark' ? 'light' : 'dark';
      localStorage.setItem('supro_theme', next);
      document.documentElement.setAttribute('data-theme', next);
    }
    window.updateThemeButtons();
  };

  window.shellToggleLang = function () {
    portalLang = window.getSuproLang() === 'ta' ? 'en' : 'ta';
    localStorage.setItem('supro_lang', portalLang);
    if (typeof window.syncSuproOsLang === 'function') {
      window.syncSuproOsLang(portalLang);
    }
    applyPortalLanguageCopy();
    try {
      window.dispatchEvent(new CustomEvent('supro:langchange', { detail: { lang: portalLang } }));
    } catch (_) {}
  };

  function applyPortalLanguageCopy() {
    portalLang = window.getSuproLang();
    document.documentElement.setAttribute('lang', portalLang === 'ta' ? 'ta' : 'en');
    document.documentElement.setAttribute('data-lang', portalLang);
    document.querySelectorAll('[data-ta][data-en]').forEach((el) => {
      const txt = portalLang === 'ta' ? el.getAttribute('data-ta') : el.getAttribute('data-en');
      if (txt !== null) el.textContent = txt;
    });
    document.querySelectorAll('[data-ta-placeholder][data-en-placeholder]').forEach((el) => {
      const ph = portalLang === 'ta'
        ? el.getAttribute('data-ta-placeholder')
        : el.getAttribute('data-en-placeholder');
      if (ph !== null) el.placeholder = ph;
    });
    const guestInput = document.getElementById('guestOmniInput');
    if (guestInput && !guestInput.hasAttribute('data-ta-placeholder')) {
      guestInput.placeholder =
        portalLang === 'ta'
          ? 'தமிழ் / English: கணிதம், அறிவியல், NEET, கல்லூரி சேர்க்கை...'
          : 'Ask in English / Tamil: Maths, Science, NEET, College Admissions...';
    }
    document.querySelectorAll('[data-supro-lang-btn]').forEach((b) => {
      b.textContent = portalLang === 'ta' ? 'தமிழ் ✓ · EN' : 'தமிழ் / EN';
      b.classList.toggle('is-lang-ta', portalLang === 'ta');
      b.setAttribute('aria-pressed', portalLang === 'ta' ? 'true' : 'false');
    });
  }
  window.applyPortalLanguageCopy = applyPortalLanguageCopy;
  if (document.readyState !== 'loading') applyPortalLanguageCopy();

  // ── Slide-Over Auth, 4-Digit PIN & Role Onboarding Engine ───────────────────
  let cachedOnbSchema = null;
  let selectedOnbRoleId = 'student';
  let onbSelections = {};
  let activeCheckState = { has_pin: false, exists: false };

  function setDrawerPanel(panelId) {
    ['authStepPhone', 'authStepSetPin', 'authStepOnboard'].forEach((id) => {
      document.getElementById(id)?.classList.toggle('hidden', id !== panelId);
    });
  }

  window.openAuthDrawer = function (hint) {
    const backdrop = document.getElementById('authDrawerBackdrop');
    if (!backdrop) {
      window.location.href = '/?unlock=1';
      return;
    }
    backdrop.classList.remove('hidden');
    setDrawerPanel('authStepPhone');
    if (hint) {
      showDrawerNote(hint, false);
    }
    const phoneInput = document.getElementById('loginPhone');
    if (phoneInput && !phoneInput.value) {
      const savedPhone = localStorage.getItem('supro_phone') || '';
      if (savedPhone) phoneInput.value = savedPhone;
    }
    if (phoneInput?.value?.replace(/\D/g, '').length === 10) {
      window.onAuthPhoneChanged(phoneInput.value);
    }
  };

  window.closeAuthDrawer = function () {
    const backdrop = document.getElementById('authDrawerBackdrop');
    if (backdrop) backdrop.classList.add('hidden');
  };

  window.revealFirstTimeOtpOptions = function () {
    document.getElementById('authFirstTimeOtpCard')?.classList.remove('hidden');
    document.getElementById('authReturningPinCard')?.classList.remove('highlight');
  };

  window.onAuthPhoneChanged = async function (raw) {
    const clean = String(raw || '').replace(/\D/g, '').slice(-10);
    const badge = document.getElementById('authCheckBadge');
    const pinCard = document.getElementById('authReturningPinCard');
    const otpCard = document.getElementById('authFirstTimeOtpCard');
    const tgBtn = document.getElementById('btnTgFallback');
    const forgotBtn = document.getElementById('btnForgotPinToggle');
    if (clean.length !== 10) {
      badge?.classList.add('hidden');
      pinCard?.classList.remove('highlight');
      otpCard?.classList.remove('hidden');
      tgBtn?.classList.remove('hidden');
      forgotBtn?.classList.add('hidden');
      return;
    }
    try {
      const data = await standaloneApi(`/api/auth/check?phone=${clean}`);
      activeCheckState = data || {};
      if (data.has_pin) {
        if (badge) {
          badge.textContent = `Welcome back ${data.full_name || clean} · Enter your 4-digit PIN to unlock.`;
          badge.className = 'status-note';
          badge.classList.remove('hidden');
        }
        pinCard?.classList.add('highlight');
        otpCard?.classList.add('hidden');
        tgBtn?.classList.add('hidden'); // Telegram fallback is first-time setup only
        forgotBtn?.classList.remove('hidden');
        document.getElementById('loginPin4')?.focus();
      } else {
        if (badge) {
          badge.textContent = 'First-time setup: verify via WhatsApp (or Telegram OTP fallback), then set your 4-digit PIN.';
          badge.className = 'status-note';
          badge.classList.remove('hidden');
        }
        pinCard?.classList.remove('highlight');
        otpCard?.classList.remove('hidden');
        tgBtn?.classList.remove('hidden');
        forgotBtn?.classList.add('hidden');
      }
      if (data.pincode && document.getElementById('loginPinCode') && !document.getElementById('loginPinCode').value) {
        document.getElementById('loginPinCode').value = data.pincode;
      }
    } catch (_) {}
  };

  window.startTelegramOtpLogin = async function () {
    const phone = (document.getElementById('loginPhone')?.value || '').replace(/\D/g, '').slice(-10);
    if (phone.length !== 10) return showDrawerNote('Enter valid 10-digit mobile number first.', true);
    localStorage.setItem('supro_phone', phone);
    try {
      const res = await standaloneApi('/api/auth/telegram/otp/init', {
        method: 'POST',
        body: JSON.stringify({ phone, source: 'web' }),
      });
      document.getElementById('waWaitBox')?.classList.remove('hidden');
      const tgMeta = window.buildSuproTelegramUrls(
        res.tg_app_link || res.tg_deep_link || `https://t.me/Aishleetech_bot?start=otp_${phone}`
      );
      const btn = document.getElementById('waDeepLinkBtn');
      if (btn) {
        btn.href = tgMeta.tgUrl;
        btn.textContent = 'Open @Aishleetech_bot (Get OTP) ↗';
        btn.onclick = (ev) => {
          ev.preventDefault();
          window.launchSuproTelegram(tgMeta.tmeUrl);
        };
      }
      if (!res.delivered_direct) window.launchSuproTelegram(tgMeta.tmeUrl);
      showDrawerNote(
        res.delivered_direct
          ? 'First-Time 6-digit OTP sent to your linked Telegram! Enter OTP below.'
          : 'Tap Start in Telegram (@Aishleetech_bot) to receive your 6-digit OTP & auto-unlock.'
      );
      if (guestPollTimer) clearInterval(guestPollTimer);
      let ticks = 0;
      guestPollTimer = setInterval(async () => {
        ticks++;
        if (ticks > 45) return clearInterval(guestPollTimer);
        try {
          const st = await standaloneApi(`/api/auth/wa/status?phone=${phone}`);
          if (st.authenticated && st.token) {
            clearInterval(guestPollTimer);
            window.handlePostAuthTransition(st);
          }
        } catch {}
      }, 2000);
    } catch (e) {
      if (e.payload?.has_pin) {
        document.getElementById('btnTgFallback')?.classList.add('hidden');
        document.getElementById('authReturningPinCard')?.classList.add('highlight');
      }
      showDrawerNote(e.message, true);
    }
  };

  let onbWizardState = {
    phone: '',
    full_name: '',
    pincode: '',
    latitude: null,
    longitude: null,
    full_address: '',
    avatar_url: '',
    gemini_api_key: '',
  };

  window.handlePostAuthTransition = function (payload) {
    if (!payload) return;
    if (payload.token) localStorage.setItem('supro_jwt', payload.token);
    sessionStorage.setItem('aisology_pin_unlocked', '1');
    const ph = payload.user?.phone || payload.profile?.phone || localStorage.getItem('supro_phone') || '';
    if (ph) localStorage.setItem('supro_phone', ph);
    if (payload.pin_lock_enabled !== undefined) {
      localStorage.setItem('supro_pin_lock_enabled', payload.pin_lock_enabled === false ? 'false' : 'true');
    }

    const isAlreadyRegistered =
      payload.onboarding_completed === true ||
      payload.needs_onboarding === false ||
      Boolean(payload.profile?.onboarding_completed || payload.profile?.onboarding_complete || payload.profile?.profile_complete);

    if (!isAlreadyRegistered && payload.needs_onboarding && document.getElementById('authStepOnboard') && !sessionStorage.getItem('supro_skip_onb')) {
      document.getElementById('authDrawerBackdrop')?.classList.remove('hidden');
      setDrawerPanel('authStepOnboard');
      window.initOnboardingWizard(payload);
      return;
    }

    if (payload.needs_pin_setup && document.getElementById('authStepSetPin')) {
      document.getElementById('authDrawerBackdrop')?.classList.remove('hidden');
      setDrawerPanel('authStepSetPin');
      showDrawerNote('Almost done! Set your 4-digit App PIN & PIN Lock to finish.', false);
      return;
    }

    window.closeAuthDrawer();
    if (typeof window.applyAuthenticatedSession === 'function') {
      window.applyAuthenticatedSession(payload, { skipDrawerGate: true });
    } else {
      window.location.href = '/app';
    }
  };

  window.goOnbWizardStep = function (stepNum) {
    const titles = {
      1: 'STEP 1 OF 6 · OFFICIAL IDENTITY',
      2: 'STEP 2 OF 6 · LOCATION & ADDRESS',
      3: 'STEP 3 OF 6 · PROFILE PHOTO',
      4: 'STEP 4 OF 6 · CHOOSE MODULE',
      5: 'STEP 4 OF 6 · SELECT COURSE',
      6: 'STEP 5 OF 6 · GEMINI AI KEY',
    };
    const pill = document.getElementById('onbStepPill');
    if (pill) pill.textContent = titles[stepNum] || `STEP ${stepNum} OF 6`;
    for (let i = 1; i <= 6; i++) {
      document.getElementById(`onbStep${i}`)?.classList.toggle('hidden', i !== stepNum);
    }
    const errEl = document.getElementById('loginMsg');
    if (errEl) errEl.classList.add('hidden');
  };

  window.verifyOnbGeminiKey = async function () {
    const key = document.getElementById('onbGeminiKey')?.value?.trim() || '';
    const msg = document.getElementById('onbGemVerifyMsg');
    if (msg) {
      msg.textContent = 'Checking Gemini API key...';
      msg.style.color = '#94a3b8';
    }
    try {
      const res = await standaloneApi('/api/sia/toolbox/verify-key', {
        method: 'POST',
        body: JSON.stringify({ geminiApiKey: key }),
      });
      if (res.valid) {
        if (msg) {
          msg.textContent = `✅ ${res.message || 'Key verified!'}`;
          msg.style.color = '#34d399';
        }
      } else {
        if (msg) {
          msg.textContent = `⚠️ ${res.error || 'Invalid Gemini key'}`;
          msg.style.color = '#fb7185';
        }
      }
    } catch (e) {
      if (msg) {
        msg.textContent = `⚠️ ${e.message}`;
        msg.style.color = '#fb7185';
      }
    }
  };

  window.onbNextFromName = function () {
    const name = document.getElementById('onbFullName')?.value?.trim() || '';
    if (name.length < 2) return showDrawerNote('Please enter your official name to continue.', true);
    onbWizardState.full_name = name;
    window.goOnbWizardStep(2);
  };

  window.onbNextFromLocation = function () {
    const pin = (document.getElementById('onbPincode')?.value || '').replace(/\D/g, '').slice(0, 6);
    if (pin.length !== 6) return showDrawerNote('Please enter or fetch a valid 6-digit PIN code.', true);
    onbWizardState.pincode = pin;
    onbWizardState.full_address = document.getElementById('onbFullAddress')?.value?.trim() || '';
    window.goOnbWizardStep(3);
  };

  window.lookupOnbPincode = async function (rawPin) {
    const pin = String(rawPin || '').replace(/\D/g, '').slice(0, 6);
    if (pin.length !== 6) return showDrawerNote('Enter a 6-digit PIN code.', true);
    try {
      const g = await standaloneApi(`/api/geo/pincode/${pin}`);
      const geo = g.geo || {};
      onbWizardState.pincode = geo.pincode || pin;
      onbWizardState.full_address = geo.full_address || geo.location_label || '';
      const card = document.getElementById('onbGeoCard');
      if (card) {
        card.textContent = `📍 Area: ${geo.area || geo.village || ''} · Taluk: ${geo.taluk || ''} · District: ${geo.district || ''} (${pin})`;
        card.className = 'status-note';
        card.classList.remove('hidden');
      }
      if (document.getElementById('onbFullAddress') && onbWizardState.full_address) {
        document.getElementById('onbFullAddress').value = onbWizardState.full_address;
      }
    } catch (e) {
      showDrawerNote(e.message, true);
    }
  };

  window.uploadOnbPhoto = async function (inp) {
    const file = inp?.files?.[0];
    if (!file) return;
    const phone = onbWizardState.phone || localStorage.getItem('supro_phone') || '';
    const statusEl = document.getElementById('onbPhotoStatus');
    if (statusEl) statusEl.textContent = 'Uploading photo...';
    try {
      const fd = new FormData();
      fd.append('file', file);
      if (phone) fd.append('phone', phone);
      const res = await fetch(`${SUPRO_API}/api/profile/photo`, { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok || !data.avatar_url) throw new Error(data.error || 'Upload failed');
      onbWizardState.avatar_url = data.avatar_url;
      const prev = document.getElementById('onbPhotoPreview');
      if (prev) prev.src = data.avatar_url;
      if (statusEl) statusEl.textContent = '✅ Photo saved cleanly!';
    } catch (e) {
      if (statusEl) statusEl.textContent = 'Upload retry needed';
      showDrawerNote(e.message, true);
    }
  };

  window.finishOnbGoToPin = function (allowSkip = false) {
    const name = document.getElementById('onbFullName')?.value?.trim() || onbWizardState.full_name;
    const pin = (document.getElementById('onbPincode')?.value || onbWizardState.pincode || '').replace(/\D/g, '').slice(0, 6);
    if (!name || pin.length !== 6) return showDrawerNote('Name and 6-digit PIN code are required.', true);
    const gemKey = document.getElementById('onbGeminiKey')?.value?.trim() || onbWizardState.gemini_api_key || '';
    if (!allowSkip && !gemKey) {
      return showDrawerNote('Tap "Get Free Gemini API Key Online ↗" to copy your key and paste it, or tap "Skip for now →".', true);
    }
    onbWizardState.full_name = name;
    onbWizardState.pincode = pin;
    onbWizardState.full_address = document.getElementById('onbFullAddress')?.value?.trim() || onbWizardState.full_address;
    onbWizardState.gemini_api_key = gemKey;
    setDrawerPanel('authStepSetPin');
    showDrawerNote('Final Step: Set your 4-Digit App PIN & enable App PIN Lock.', false);
  };

  window.submitDrawerSetPin = async function () {
    const phone = onbWizardState.phone || localStorage.getItem('supro_phone') || (document.getElementById('loginPhone')?.value || '').replace(/\D/g, '').slice(-10);
    const pin = (document.getElementById('setPinNew')?.value || '').replace(/\D/g, '');
    const confirmPin = (document.getElementById('setPinConfirm')?.value || '').replace(/\D/g, '');
    const pinLockEnabled = document.getElementById('setPinLockEnabled') ? document.getElementById('setPinLockEnabled').checked : true;
    if (pin.length !== 4) return showDrawerNote('PIN must be exactly 4 digits.', true);
    if (pin !== confirmPin) return showDrawerNote('PIN confirmation does not match.', true);

    try {
      let res;
      if (onbWizardState.pincode && onbWizardState.pincode.length === 6) {
        res = await standaloneApi('/api/auth/onboarding/complete', {
          method: 'POST',
          body: JSON.stringify({
            phone,
            full_name: onbWizardState.full_name || undefined,
            pincode: onbWizardState.pincode,
            latitude: onbWizardState.latitude || undefined,
            longitude: onbWizardState.longitude || undefined,
            full_address: onbWizardState.full_address || undefined,
            avatar_url: onbWizardState.avatar_url || undefined,
            gemini_api_key: onbWizardState.gemini_api_key || undefined,
            role_id: selectedOnbRoleId || 'student',
            selections: onbSelections || {},
            pin,
            pin_lock_enabled: pinLockEnabled,
          }),
        });
      } else {
        res = await standaloneApi('/api/auth/pin/set', {
          method: 'POST',
          body: JSON.stringify({ phone, pin, confirmPin, pin_lock_enabled: pinLockEnabled }),
        });
      }
      localStorage.setItem('supro_pin_lock_enabled', pinLockEnabled ? 'true' : 'false');
      sessionStorage.setItem('aisology_pin_unlocked', '1');
      const selTrack = res?.selected_track || onbSelections?.academic_class || '';
      const selBoard = res?.selected_board || onbSelections?.school_board || '';
      if (selTrack) localStorage.setItem('supro_edu_track', selTrack);
      if (selBoard) localStorage.setItem('supro_edu_board', selBoard);
      localStorage.setItem('supro_active_learner_key', 'primary');
      localStorage.setItem('supro_unlocked_day', String(Number(res?.unlocked_day || 1)));
      window.suproToast?.('Student Profile & Course saved — Starting Day 1!');
      window.handlePostAuthTransition({ ...res, needs_pin_setup: false, needs_onboarding: false });
    } catch (e) {
      showDrawerNote(e.message, true);
    }
  };

  async function ensureOnbSchema() {
    if (cachedOnbSchema) return cachedOnbSchema;
    const res = await standaloneApi('/api/auth/onboarding/schema');
    cachedOnbSchema = res.schema;
    return cachedOnbSchema;
  }

  window.initOnboardingWizard = async function (payload) {
    try {
      const schema = await ensureOnbSchema();
      const prof = payload?.profile || payload?.user || {};
      const phone = payload?.user?.phone || prof.phone || localStorage.getItem('supro_phone') || '';
      onbWizardState.phone = phone;
      if (document.getElementById('onbUsernameBadge')) {
        document.getElementById('onbUsernameBadge').textContent = phone ? `@${phone}` : '@WhatsApp';
      }
      if (document.getElementById('onbLockedWaPhone')) {
        document.getElementById('onbLockedWaPhone').textContent = phone ? `+91 ${phone}` : 'Verified WhatsApp';
      }
      if (document.getElementById('onbFullName') && prof.full_name && !/^(User\s+\d+|Aisology User|SuprO User)/i.test(prof.full_name)) {
        document.getElementById('onbFullName').value = prof.full_name;
        onbWizardState.full_name = prof.full_name;
      }
      const pinVal = payload?.pincode || prof.pincode || document.getElementById('loginPinCode')?.value || '';
      if (document.getElementById('onbPincode') && pinVal) {
        document.getElementById('onbPincode').value = pinVal;
        onbWizardState.pincode = pinVal;
        window.lookupOnbPincode?.(pinVal);
      }
      if (prof.avatar_url && document.getElementById('onbPhotoPreview')) {
        document.getElementById('onbPhotoPreview').src = prof.avatar_url;
        onbWizardState.avatar_url = prof.avatar_url;
      }
      window.goOnbWizardStep(1);
      const list = document.getElementById('onbRolesList');
      if (list && schema?.roles) {
        list.innerHTML = schema.roles
          .map(
            (r) => `
          <button type="button" class="role-option-btn ${r.id === selectedOnbRoleId ? 'active' : ''}" onclick="window.pickOnbRole('${r.id}')">
            <div>
              <strong style="font-size:14px;display:block;">${escHtml(r.title_en)}</strong>
              <span class="sub" style="font-size:11.5px;">${escHtml(r.title_ta)} · ${escHtml(r.subtitle_en)}</span>
            </div>
            <span class="ver-pill">Select →</span>
          </button>`
          )
          .join('');
      }
    } catch (e) {
      showDrawerNote('Could not load onboarding modules: ' + e.message, true);
    }
  };

  window.openRoleOnboardingEditor = function (targetRoleId, forceShowFields) {
    const isRegisteredUser = Boolean(
      localStorage.getItem('supro_jwt') ||
      window._pendingAuthPayload?.onboarding_completed ||
      window._pendingAuthPayload?.needs_onboarding === false ||
      window._suproRegistered === true
    );
    if (isRegisteredUser && document.getElementById('modalSwitchMode')) {
      window.openModeSwitchModal(targetRoleId, Boolean(forceShowFields));
      return;
    }
    document.getElementById('authDrawerBackdrop')?.classList.remove('hidden');
    setDrawerPanel('authStepOnboard');
    window.initOnboardingWizard(window._pendingAuthPayload || {});
  };

  let modeSwitchTargetRole = 'student';
  let modeSwitchInputs = {};

  function showModeSwitchMsg(txt, isErr = true) {
    const el = document.getElementById('modeSwitchMsg');
    if (!el) return;
    if (!txt) {
      el.classList.add('hidden');
      return;
    }
    el.textContent = txt;
    el.className = isErr ? 'status-note status-err' : 'status-note';
    el.classList.remove('hidden');
  }

  function renderModeSpecialFieldsForm(ctx) {
    const box = document.getElementById('modeSwitchDynamicFields');
    const roleCfg = ctx?.role_cfg;
    const fields = ctx?.special_fields || {};
    const existing = ctx?.existing_mode_values || {};
    if (!box || !roleCfg) return;

    modeSwitchTargetRole = roleCfg.id;
    modeSwitchInputs = { ...existing };

    document.getElementById('modeSwitchBadge').textContent = `MODE DETAILS · ${roleCfg.main_category?.toUpperCase() || roleCfg.id.toUpperCase()}`;
    document.getElementById('modeSwitchTitle').textContent = roleCfg.title_en;
    document.getElementById('modeSwitchSub').textContent = 'Only mode-specific details are needed — your profile name, location & PIN are already saved.';

    let html = '';
    (fields.chip_groups || []).forEach((grp) => {
      const curVal = existing[grp.key] || grp.options?.[0]?.id || '';
      modeSwitchInputs[grp.key] = curVal;
      html += `<label>${escHtml(grp.label_en)} (${escHtml(grp.label_ta)})</label><div class="chip-select-wrap">`;
      html += grp.options
        .map(
          (opt) =>
            `<button type="button" class="choice-chip ${opt.id === curVal ? 'active' : ''}" onclick="window.selectModeSwitchChip('${escHtml(grp.key)}','${escHtml(opt.id)}',this)">${escHtml(opt.label_en)}</button>`
        )
        .join('');
      html += '</div>';
    });

    if (fields.dropdown) {
      const d = fields.dropdown;
      const curVal = existing[d.key] || d.options?.[0]?.id || '';
      modeSwitchInputs[d.key] = curVal;
      html += `<label for="modeSwitchDrop_${escHtml(d.key)}">${escHtml(d.label_en)}</label>`;
      html += `<select id="modeSwitchDrop_${escHtml(d.key)}" onchange="window.setModeSwitchInput('${escHtml(d.key)}', this.value)">`;
      html += d.options.map((o) => `<option value="${escHtml(o.id)}" ${o.id === curVal ? 'selected' : ''}>${escHtml(o.label)}</option>`).join('');
      html += '</select>';
    }

    if (fields.extra_input) {
      const ex = fields.extra_input;
      const curVal = existing[ex.key] || '';
      html += `<label for="modeSwitchExtra_${escHtml(ex.key)}">${escHtml(ex.label_en)}</label>`;
      html += `<input id="modeSwitchExtra_${escHtml(ex.key)}" type="text" value="${escHtml(curVal)}" placeholder="${escHtml(ex.placeholder || '')}" oninput="window.setModeSwitchInput('${escHtml(ex.key)}', this.value)" />`;
    }

    if (fields.upi_input) {
      const u = fields.upi_input;
      const curVal = existing[u.key] || '';
      html += `<label for="modeSwitchExtra_${escHtml(u.key)}">${escHtml(u.label_en)}</label>`;
      html += `<input id="modeSwitchExtra_${escHtml(u.key)}" type="text" value="${escHtml(curVal)}" placeholder="${escHtml(u.placeholder || '')}" oninput="window.setModeSwitchInput('${escHtml(u.key)}', this.value)" />`;
    }

    box.innerHTML = html || '<p class="sub">No extra input required for this mode.</p>';
    document.getElementById('modeSwitchListView')?.classList.add('hidden');
    document.getElementById('modeSwitchSpecialView')?.classList.remove('hidden');
    showModeSwitchMsg('', false);
  }

  window.selectModeSwitchChip = function (key, val, btn) {
    modeSwitchInputs[key] = val;
    btn?.parentElement?.querySelectorAll('.choice-chip').forEach((b) => b.classList.remove('active'));
    btn?.classList.add('active');
  };

  window.setModeSwitchInput = function (key, val) {
    modeSwitchInputs[key] = val;
  };

  window.backToModeSwitchList = function () {
    document.getElementById('modeSwitchSpecialView')?.classList.add('hidden');
    document.getElementById('modeSwitchListView')?.classList.remove('hidden');
    document.getElementById('modeSwitchBadge').textContent = 'SWITCH APP MODE';
    document.getElementById('modeSwitchTitle').textContent = 'Choose Your Active Mode';
    document.getElementById('modeSwitchSub').textContent = 'Reuses your existing profile data — no onboarding needed.';
    showModeSwitchMsg('', false);
  };

  window.openModeSwitchModal = async function (targetRoleId = null, forceShowFields = false) {
    const modal = document.getElementById('modalSwitchMode');
    if (!modal) return;
    modal.classList.remove('hidden');
    window.backToModeSwitchList();

    const phone = localStorage.getItem('supro_phone') || window._pendingAuthPayload?.user?.phone || '';
    try {
      const [schema, statusRes] = await Promise.all([
        ensureOnbSchema(),
        phone ? standaloneApi(`/api/auth/mode/status?phone=${encodeURIComponent(phone)}&role_id=${encodeURIComponent(targetRoleId || localStorage.getItem('supro_role_hub') || 'student')}`).catch(() => null) : Promise.resolve(null),
      ]);

      const prof = statusRes?.profile_summary || window._pendingAuthPayload?.profile || {};
      const activeRole = prof.active_role_id || localStorage.getItem('supro_role_hub') || 'student';
      const summaryEl = document.getElementById('modeSwitchProfileSummary');
      if (summaryEl) {
        const parts = [
          prof.full_name || 'Member',
          phone ? `@${phone}` : '',
          prof.pincode ? `${prof.district ? prof.district + ' ' : ''}(${prof.pincode})` : '',
        ].filter(Boolean);
        summaryEl.textContent = `Saved Profile: ${parts.join(' · ')}`;
      }

      const list = document.getElementById('modeSwitchRolesList');
      if (list && schema?.roles) {
        list.innerHTML = schema.roles
          .map((r) => {
            const isCur = r.id === activeRole;
            return `<button type="button" class="role-option-btn ${isCur ? 'active' : ''}" onclick="window.selectRegisteredMode('${escHtml(r.id)}', false)">
              <div>
                <strong style="font-size:14px;display:block;">${escHtml(r.title_en)}</strong>
                <span class="sub" style="font-size:11.5px;">${escHtml(r.title_ta)} · ${escHtml(r.subtitle_en)}</span>
              </div>
              <span class="ver-pill">${isCur ? 'Active' : 'Switch →'}</span>
            </button>`;
          })
          .join('');
      }

      if (targetRoleId) {
        if (forceShowFields && statusRes) {
          renderModeSpecialFieldsForm(statusRes);
        } else {
          await window.selectRegisteredMode(targetRoleId, forceShowFields);
        }
      }
    } catch (e) {
      showModeSwitchMsg('Could not load modes: ' + e.message, true);
    }
  };

  window.selectRegisteredMode = async function (roleId, forceShowFields = false) {
    const phone = localStorage.getItem('supro_phone') || window._pendingAuthPayload?.user?.phone || '';
    if (!phone) {
      if (typeof window.applyModeSwitchResult === 'function') {
        window.applyModeSwitchResult({ role_id: roleId, hub: roleId === 'driver' ? 'entrepreneur' : roleId, switched: true });
      }
      document.getElementById('modalSwitchMode')?.classList.add('hidden');
      return;
    }

    try {
      if (forceShowFields) {
        const ctx = await standaloneApi(`/api/auth/mode/status?phone=${encodeURIComponent(phone)}&role_id=${encodeURIComponent(roleId)}`);
        renderModeSpecialFieldsForm(ctx);
        return;
      }

      const res = await standaloneApi('/api/auth/mode/switch', {
        method: 'POST',
        body: JSON.stringify({
          phone,
          role_id: roleId,
          check_special_inputs: true,
        }),
      });

      if (res.needs_special_input && !res.switched) {
        document.getElementById('modalSwitchMode')?.classList.remove('hidden');
        renderModeSpecialFieldsForm(res);
        return;
      }

      document.getElementById('modalSwitchMode')?.classList.add('hidden');
      if (typeof window.applyModeSwitchResult === 'function') {
        window.applyModeSwitchResult(res);
      }
    } catch (e) {
      showModeSwitchMsg(e.message, true);
    }
  };

  window.submitModeSwitchSpecialInputs = async function () {
    const phone = localStorage.getItem('supro_phone') || window._pendingAuthPayload?.user?.phone || '';
    if (!phone) return showModeSwitchMsg('Missing phone session', true);
    try {
      const res = await standaloneApi('/api/auth/mode/switch', {
        method: 'POST',
        body: JSON.stringify({
          phone,
          role_id: modeSwitchTargetRole,
          mode_inputs: modeSwitchInputs,
          check_special_inputs: false,
        }),
      });
      document.getElementById('modalSwitchMode')?.classList.add('hidden');
      if (typeof window.applyModeSwitchResult === 'function') {
        window.applyModeSwitchResult(res);
      }
    } catch (e) {
      showModeSwitchMsg(e.message, true);
    }
  };

  window.backToOnbRoleList = function () {
    window.goOnbWizardStep(4);
  };

  window.goToStudentCourseOnboardingStep = async function () {
    selectedOnbRoleId = 'student';
    await window.pickOnbRole('student');
  };

  window.pickOnbRole = async function (roleId) {
    selectedOnbRoleId = roleId || 'student';
    onbSelections = {};
    const schema = await ensureOnbSchema();
    const roleCfg = schema?.roles?.find((r) => r.id === selectedOnbRoleId) || schema?.roles?.[0];
    if (!roleCfg) return;
    window.goOnbWizardStep(5);
    const badge = document.getElementById('onbChosenRoleBadge');
    if (badge) badge.textContent = selectedOnbRoleId === 'student' ? 'SELECT YOUR COURSE · STEP 4' : roleCfg.title_en.toUpperCase();

    const box = document.getElementById('onbDynamicQuestions');
    if (!box) return;
    let html = '';
    if (roleCfg.dropdown) {
      const d = roleCfg.dropdown;
      let opts = Array.isArray(d.options) ? [...d.options] : [];
      try {
        const cRes = await standaloneApi('/api/testo/courses');
        const customCourses = (cRes?.courses || []).filter((c) => c && c.key && !opts.some((o) => o.id === c.key));
        customCourses.forEach((c) => opts.push({ id: c.key, label: `⭐ ${c.label || c.key}` }));
      } catch {}
      window._onbAllDropdownOpts = opts;
      window._onbActiveCourseCat = 'all';
      const defOpt = opts.find((o) => o.id === 'class_10') ? 'class_10' : (opts[0]?.id || 'class_10');
      onbSelections[d.key] = defOpt;
      html += `<label for="onbDropdown_${escHtml(d.key)}">${escHtml(d.label_en)} *</label>`;
      if (opts.length > 8) {
        html += `<div class="row" style="gap:5px;flex-wrap:wrap;margin:4px 0 6px;">` +
          [
            ['all', 'All'],
            ['school', 'School LKG–12'],
            ['college', 'College'],
            ['entrance', 'NEET / JEE'],
            ['govt', 'TNPSC / Govt'],
          ]
            .map(
              ([catId, lbl], idx) =>
                `<button type="button" class="choice-chip ${idx === 0 ? 'active' : ''}" data-onb-cat="${catId}" style="padding:5px 9px;font-size:11px;" onclick="window.filterOnbCourses('${escHtml(d.key)}','${catId}',this)">${lbl}</button>`
            )
            .join('') +
          `</div>`;
        html += `<input id="onbCourseSearch" type="text" placeholder="🔍 Search course (e.g. Class 10, NEET, TNPSC, LKG, B.E)..." style="margin-bottom:6px;" oninput="window.filterOnbCourses('${escHtml(d.key)}', window._onbActiveCourseCat || 'all')" />`;
      }
      html += `<select id="onbDropdown_${escHtml(d.key)}" onchange="window.setOnbDropdown('${escHtml(d.key)}', this.value)">`;
      html += opts.map((o) => `<option value="${escHtml(o.id)}" ${o.id === defOpt ? 'selected' : ''}>${escHtml(o.label)}</option>`).join('');
      html += '</select>';
    }
    (roleCfg.chip_groups || []).forEach((grp) => {
      const def = grp.options?.[0]?.id || '';
      onbSelections[grp.key] = def;
      html += `<label>${escHtml(grp.label_en)} (${escHtml(grp.label_ta)})</label><div class="chip-select-wrap">`;
      html += grp.options
        .map(
          (opt, idx) =>
            `<button type="button" class="choice-chip ${idx === 0 ? 'active' : ''}" data-chip-group="${escHtml(grp.key)}" data-chip-val="${escHtml(opt.id)}" onclick="window.selectOnbChip('${escHtml(grp.key)}','${escHtml(opt.id)}',this)">${escHtml(opt.label_en)}</button>`
        )
        .join('');
      html += '</div>';
    });
    if (roleCfg.extra_input) {
      const ex = roleCfg.extra_input;
      html += `<label for="onbExtra_${escHtml(ex.key)}">${escHtml(ex.label_en)}</label>`;
      html += `<input id="onbExtra_${escHtml(ex.key)}" type="text" placeholder="${escHtml(ex.placeholder || '')}" oninput="window.setOnbDropdown('${escHtml(ex.key)}', this.value)" />`;
    }
    box.innerHTML = html;
  };

  window.selectOnbChip = function (key, val, btn) {
    onbSelections[key] = val;
    btn?.parentElement?.querySelectorAll('.choice-chip').forEach((b) => b.classList.remove('active'));
    btn?.classList.add('active');
  };

  window.setOnbDropdown = function (key, val) {
    onbSelections[key] = val;
  };

  window.filterOnbCourses = function (dropKey, cat, chipBtn) {
    if (cat) window._onbActiveCourseCat = cat;
    const activeCat = window._onbActiveCourseCat || 'all';
    if (chipBtn) {
      chipBtn.parentElement?.querySelectorAll('[data-onb-cat]').forEach((b) => b.classList.remove('active'));
      chipBtn.classList.add('active');
    }
    const sel = document.getElementById(`onbDropdown_${dropKey}`);
    const q = (document.getElementById('onbCourseSearch')?.value || '').trim().toLowerCase();
    const all = Array.isArray(window._onbAllDropdownOpts) ? window._onbAllDropdownOpts : [];
    if (!sel || !all.length) return;
    const matchCat = (o) => {
      const txt = `${o.id || ''} ${o.label || ''}`.toLowerCase();
      if (activeCat === 'all') return true;
      if (activeCat === 'school') return /lkg|ukg|class_|10th|12th|11th|board|sslc|hsc|primary|middle|high/.test(txt);
      if (activeCat === 'college') return /college|semester|b\.e|b\.tech|bsc|ba |bcom|mba|mca|degree|ug|pg/.test(txt);
      if (activeCat === 'entrance') return /neet|jee|cuet|clat|gate|cat|entrance/.test(txt);
      if (activeCat === 'govt') return /tnpsc|upsc|ssc|rrb|bank|ibps|sbi|tet|trb|police|si|govt/.test(txt);
      return true;
    };
    const filtered = all.filter((o) => matchCat(o) && (!q || `${o.id} ${o.label}`.toLowerCase().includes(q)));
    const list = filtered.length ? filtered : all;
    const prevVal = onbSelections[dropKey];
    const nextVal = list.some((o) => o.id === prevVal) ? prevVal : list[0].id;
    onbSelections[dropKey] = nextVal;
    sel.innerHTML = list.map((o) => `<option value="${escHtml(o.id)}" ${o.id === nextVal ? 'selected' : ''}>${escHtml(o.label)}</option>`).join('');
  };

  window.pinOnbGps = function () {
    if (!navigator.geolocation) return showDrawerNote('GPS unavailable — type 6-digit pincode.', true);
    showDrawerNote('Fetching live GPS & full postal address...', false);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          onbWizardState.latitude = pos.coords.latitude;
          onbWizardState.longitude = pos.coords.longitude;
          const g = await standaloneApi(`/api/geo/reverse?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`);
          const geo = g.geo || {};
          onbWizardState.pincode = geo.pincode || '';
          onbWizardState.full_address = geo.full_address || geo.location_label || '';
          if (geo.pincode && document.getElementById('onbPincode')) {
            document.getElementById('onbPincode').value = geo.pincode;
          }
          if (document.getElementById('onbFullAddress') && onbWizardState.full_address) {
            document.getElementById('onbFullAddress').value = onbWizardState.full_address;
          }
          const card = document.getElementById('onbGeoCard');
          if (card) {
            card.textContent = `📍 Area: ${geo.area || geo.village || ''} · Taluk: ${geo.taluk || ''} · District: ${geo.district || ''} (${geo.pincode || ''})`;
            card.className = 'status-note';
            card.classList.remove('hidden');
          }
          showDrawerNote(`Fetched: ${geo.district || ''} (${geo.pincode || ''})`, false);
        } catch (e) { showDrawerNote(e.message, true); }
      },
      () => showDrawerNote('GPS denied — enter 6-digit pincode.', true)
    );
  };

  window.skipDrawerOnboarding = function () {
    sessionStorage.setItem('supro_skip_onb', '1');
    window.closeAuthDrawer();
    if (typeof window.applyAuthenticatedSession === 'function' && window._pendingAuthPayload) {
      window.applyAuthenticatedSession(window._pendingAuthPayload, { skipDrawerGate: true });
    }
  };

  window.submitDrawerOnboarding = window.finishOnbGoToPin;

  window.renderNextStepsBanner = function (payload) {
    const card = document.getElementById('nextStepsCard');
    const grid = document.getElementById('nextStepsGrid');
    const pill = document.getElementById('nextStepsRolePill');
    const steps = payload?.next_steps;
    if (!card || !grid || !Array.isArray(steps) || !steps.length) return;
    const roleId = String(payload?.effective_role_id || payload?.onboarding_answers?.role_id || payload?.active_hub || 'student').toLowerCase();
    const roleTitleMap = {
      student: 'EDUCATION & EXAM WORKFLOW',
      agriculture: 'FARM APP WORKFLOW',
      entrepreneur: 'BUSINESS & STORE WORKFLOW',
      driver: 'DRIVEO FLEET WORKFLOW',
      family: 'FAMILY & CIVIC WORKFLOW',
    };
    if (pill) pill.textContent = roleTitleMap[roleId] || 'RECOMMENDED WORKFLOW';
    grid.innerHTML = steps
      .map(
        (s) => `
      <div class="tile" style="padding:12px;">
        <h3 style="font-size:14px;margin:0 0 4px;">${escHtml(s.title_en)}</h3>
        <p class="sub" style="margin:0 0 8px;font-size:12px;">${escHtml(s.desc_en || s.title_ta || '')}</p>
        <button type="button" class="btn btn-soft" style="padding:6px 11px;font-size:11.5px;" onclick="window.launchNextStep('${escHtml(s.web_url || '/app')}','${escHtml(roleId === 'driver' ? 'driver' : (s.web_hub || roleId))}')">Open Now →</button>
      </div>`
      )
      .join('');
    card.classList.remove('hidden');
  };

  window.launchNextStep = function (url, hub) {
    if (url.startsWith('http') || url === '/testo' || url === '/sia' || url === '/download') {
      window.open(url, url.startsWith('http') ? '_blank' : '_self');
      return;
    }
    if (typeof window.switchWorkspaceTileView === 'function') {
      window.switchWorkspaceTileView('edu_home');
    } else if (typeof window.switchHub === 'function') {
      window.switchHub(hub, true);
    }
  };

  // Fallback drawer handlers for subpages (/solvers, /download, /sia, /testo) where supro-os.js isn't loaded
  async function standaloneApi(path, opts = {}) {
    const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
    const jwt = localStorage.getItem('supro_jwt') || '';
    if (jwt) headers['Authorization'] = 'Bearer ' + jwt;
    const res = await fetch(SUPRO_API + path, { ...opts, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error || data.message || `HTTP ${res.status}`);
      err.payload = data;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  function showDrawerNote(txt, isErr) {
    const el = document.getElementById('loginMsg');
    if (!el) return;
    el.textContent = txt;
    el.className = isErr ? 'status-note status-err' : 'status-note';
    el.classList.remove('hidden');
  }

  if (typeof window.startWhatsAppLogin !== 'function') {
    window.pinLoginGps = async function () {
      if (!navigator.geolocation) return showDrawerNote('GPS unavailable — enter 6-digit pincode.', true);
      navigator.geolocation.getCurrentPosition(
        async (pos) => {
          try {
            const g = await standaloneApi(`/api/geo/reverse?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`);
            if (g.geo?.pincode && document.getElementById('loginPinCode')) {
              document.getElementById('loginPinCode').value = g.geo.pincode;
            }
            showDrawerNote(`Pinned: ${g.geo?.village || ''} ${g.geo?.district || ''} (${g.geo?.pincode || ''})`);
          } catch (e) {
            showDrawerNote(e.message, true);
          }
        },
        () => showDrawerNote('GPS permission denied — type 6-digit pincode.', true)
      );
    };

    window.startWhatsAppLogin = async function () {
      const phoneRaw = (document.getElementById('loginPhone')?.value || '').replace(/\D/g, '');
      const phone = phoneRaw.length >= 10 ? phoneRaw.slice(-10) : '';
      const pincode = (document.getElementById('loginPinCode')?.value || '').replace(/\D/g, '').slice(0, 6);
      if (phone) localStorage.setItem('supro_phone', phone);
      try {
        const res = await standaloneApi('/api/auth/wa/init', {
          method: 'POST',
          body: JSON.stringify({ phone, pincode: pincode.length === 6 ? pincode : undefined, source: 'web' }),
        });
        document.getElementById('waWaitBox')?.classList.remove('hidden');
        const link = document.getElementById('waDeepLinkBtn');
        if (link && res.wa_deep_link) {
          link.href = res.wa_deep_link;
          link.textContent = res.zero_input
            ? `Open WhatsApp 1-Tap (${res.login_code || 'WIN'}) ↗`
            : 'Open WhatsApp Auto-Verify ↗';
        }
        if (res.wa_deep_link) window.open(res.wa_deep_link, '_blank');
        showDrawerNote(
          res.zero_input
            ? 'Just tap Send in WhatsApp and return — Aisology unlocks automatically without typing any number or OTP!'
            : 'Tap Send in WhatsApp to auto-unlock, or enter your 6-digit OTP.'
        );
        const pollToken = res.token || '';
        const pollOnce = async () => {
          try {
            const q = pollToken
              ? `token=${encodeURIComponent(pollToken)}${phone ? `&phone=${phone}` : ''}`
              : `phone=${phone}`;
            const st = await standaloneApi(`/api/auth/wa/status?${q}`);
            if (st.authenticated && st.token) {
              if (guestPollTimer) clearInterval(guestPollTimer);
              document.removeEventListener('visibilitychange', onVis);
              window.handlePostAuthTransition(st);
            }
          } catch {}
        };
        const onVis = () => {
          if (document.visibilityState === 'visible') pollOnce();
        };
        document.removeEventListener('visibilitychange', onVis);
        document.addEventListener('visibilitychange', onVis);
        if (guestPollTimer) clearInterval(guestPollTimer);
        let ticks = 0;
        guestPollTimer = setInterval(() => {
          ticks++;
          if (ticks > 90) {
            clearInterval(guestPollTimer);
            document.removeEventListener('visibilitychange', onVis);
            return;
          }
          pollOnce();
        }, 1600);
      } catch (e) {
        showDrawerNote(e.message, true);
      }
    };

    window.verifyOtpLogin = async function () {
      const phone = (document.getElementById('loginPhone')?.value || '').replace(/\D/g, '').slice(-10);
      const otp = (document.getElementById('loginOtp')?.value || '').trim();
      if (phone.length !== 10 || otp.length < 4) return showDrawerNote('Enter 10-digit number and OTP.', true);
      try {
        const res = await standaloneApi('/api/auth/otp/verify', { method: 'POST', body: JSON.stringify({ phone, otp }) });
        window.handlePostAuthTransition({ ...res, user: res.user || { phone } });
      } catch (e) {
        showDrawerNote(e.message, true);
      }
    };

    window.verifyPinLogin = async function () {
      const phone = (document.getElementById('loginPhone')?.value || '').replace(/\D/g, '').slice(-10);
      const pin = (document.getElementById('loginPin4')?.value || '').trim();
      if (phone.length !== 10 || pin.length !== 4) return showDrawerNote('Enter 10-digit mobile and 4-digit PIN.', true);
      try {
        const res = await standaloneApi('/api/auth/login-pin', { method: 'POST', body: JSON.stringify({ phone, pin }) });
        window.handlePostAuthTransition({ ...res, user: res.user || { phone } });
      } catch (e) {
        showDrawerNote(e.message, true);
      }
    };
  }

  // ── Command-K Spotlight Launcher ───────────────────────────────────────────
  const CMD_ROUTES = [
    { title: '📚 TutO Smart Courses (365×8)', desc: 'Daily Video Lessons, NCERT/TNSB Plan & Capacity Progress', tile: 'edu_lessons', href: '/' },
    { title: '📝 TestO Exam Lab (Secure CBT)', desc: 'NEET, JEE, TNPSC & Board Proctored Online Tests', tile: 'edu_mock', href: '/testo' },
    { title: '🤖 SIA AI ToolBox — Ask / Link / PDF / Photo', desc: 'Instant Doubts, Webpage/YouTube Summary & Detailed Explanation', tile: 'edu_doubts', siaTab: 'ask', href: '/sia' },
    { title: '📰 SIA News of the Day', desc: 'Live Headlines & 1-Tap Bilingual AI Explainer', tile: 'edu_doubts', siaTab: 'news', href: '/sia' },
    { title: '✉️ SIA Official & Personal Letter PDF', desc: 'Generate Formal / Personal Letters & Download A4 PDF', tile: 'edu_doubts', siaTab: 'letter', href: '/sia' },
    { title: '🥛 Milk & Flower Vendor / Customer Ledger', desc: 'Live Daily Litres/Flowers, Rate Settlement & WhatsApp/PDF Bills', tile: 'edu_doubts', siaTab: 'commodity', href: '/sia' },
    { title: '🎓 AdmitO Admission Guide (Schools, Colleges & Abroad)', desc: 'School CBSE/IB, UG/PG SWOT Analysis, Top Colleges & Counseling Videos', tile: 'edu_admito', href: '/admissions' },
    { title: '🔁 Revise Wrong Questions', desc: 'Practice Questions You Missed & Saved Formulas', tile: 'edu_vault', href: '/' },
    { title: '✏️ Profile & Gemini AI Key Settings', desc: 'Update Course, Family Children, Photo & Gemini API Key', tile: 'edu_settings', href: '/' },
    { title: '📲 Download Native Android APK', desc: 'AISOLOGY Android App (Direct Download)', href: '/download' },
  ];

  window.jumpCmdTarget = function (idx) {
    const r = CMD_ROUTES[Number(idx)];
    if (!r) return;
    window.closeCmdK();
    if (r.tile && typeof window.switchWorkspaceTileView === 'function' && localStorage.getItem('supro_jwt')) {
      window.switchWorkspaceTileView(r.tile);
      if (r.tile === 'edu_lessons') window.load300x8Schedule?.();
      if (r.siaTab) setTimeout(() => window.switchSiaToolboxTab?.(r.siaTab), 60);
      return;
    }
    window.location.href = r.href || '/';
  };

  window.openCmdK = function () {
    const m = document.getElementById('cmdkModal');
    if (!m) return;
    m.classList.remove('hidden');
    const inp = document.getElementById('cmdkInput');
    if (inp) {
      inp.value = '';
      renderCmdK('');
      setTimeout(() => inp.focus(), 40);
    }
  };

  window.closeCmdK = function () {
    document.getElementById('cmdkModal')?.classList.add('hidden');
  };

  window.renderEduMathIn = function (rootEl) {
    if (!rootEl || typeof window.renderMathInElement !== 'function') return;
    try {
      window.renderMathInElement(rootEl, {
        delimiters: [
          { left: '$$', right: '$$', display: true },
          { left: '$', right: '$', display: false },
          { left: '\\(', right: '\\)', display: false },
          { left: '\\[', right: '\\]', display: true },
        ],
        throwOnError: false,
      });
    } catch (_) {}
  };

  let _guestSampleQs = [];
  let _guestSampleAns = {};

  window.openGuestSampleCbtModal = async function () {
    const modal = document.getElementById('modalGuestPreview');
    const title = document.getElementById('guestPreviewTitle');
    const body = document.getElementById('guestPreviewBody');
    if (!modal || !body) return;
    if (title) title.textContent = '📝 Try 3-Question Verified PYQ Sample';
    body.innerHTML = '<p class="sub">Loading real NCERT / TNPSC / Board sample questions...</p>';
    modal.classList.remove('hidden');
    _guestSampleAns = {};
    try {
      const res = await fetch(`${SUPRO_API}/api/edu/pyq?count=3`).then((r) => r.json());
      _guestSampleQs = (res?.questions || []).slice(0, 3);
      if (!_guestSampleQs.length) throw new Error('No sample questions loaded right now.');
      body.innerHTML =
        _guestSampleQs
          .map((q, idx) => {
            const opts = q.options || {};
            return `<div class="list-row" style="cursor:default;margin-bottom:8px;">
              <strong>Q${idx + 1}. ${escHtml(q.question_text || q.question_en || '')}</strong>
              <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px;">
                ${['A', 'B', 'C', 'D']
                  .filter((k) => opts[k])
                  .map(
                    (k) =>
                      `<button type="button" class="choice-chip" data-gsq="${idx}" data-gsk="${k}" onclick="window.pickGuestSampleOpt(${idx},'${k}',this)"><strong>${k}.</strong> ${escHtml(opts[k])}</button>`
                  )
                  .join('')}
              </div>
              <div id="guestSampleExp_${idx}" class="sub hidden" style="margin-top:6px;color:#6ee7b7;font-size:12px;"></div>
            </div>`;
          })
          .join('') +
        `<div class="row" style="gap:8px;margin-top:10px;flex-wrap:wrap;">
          <button type="button" class="btn btn-wa" onclick="window.gradeGuestSampleCbt()">✅ Check Score &amp; Explanations</button>
          <button type="button" class="btn btn-blue" onclick="document.getElementById('modalGuestPreview').classList.add('hidden');openAuthDrawer();">⚡ Login 1-Tap for All 365 Days</button>
        </div>
        <div id="guestSampleScoreOut" class="status-note hidden" style="margin-top:8px;"></div>`;
      window.renderEduMathIn(body);
    } catch (e) {
      body.innerHTML = `<p class="sub">${escHtml(e.message)}</p>`;
    }
  };

  window.pickGuestSampleOpt = function (idx, opt, btn) {
    _guestSampleAns[idx] = opt;
    btn?.parentElement?.querySelectorAll('.choice-chip').forEach((b) => b.classList.remove('active'));
    btn?.classList.add('active');
  };

  window.gradeGuestSampleCbt = function () {
    let right = 0;
    _guestSampleQs.forEach((q, idx) => {
      const ans = String(q.correct_option || 'A').toUpperCase();
      const picked = _guestSampleAns[idx] || '-';
      if (picked === ans) right += 1;
      const expEl = document.getElementById(`guestSampleExp_${idx}`);
      if (expEl) {
        expEl.textContent = `${picked === ans ? '✅' : '❌'} Ans: ${ans} · ${q.explanation || q.explanation_en || ''} (${q.book_source_ref || 'NCERT/Samacheer'})`;
        expEl.classList.remove('hidden');
      }
    });
    const out = document.getElementById('guestSampleScoreOut');
    if (out) {
      out.textContent = `Score: ${right} / ${_guestSampleQs.length} · Unlock full 365×8 TestO Mock Tests, Mistake Revision & Rank Comparison via 1-Tap WhatsApp Login!`;
      out.classList.remove('hidden');
    }
    window.renderEduMathIn(document.getElementById('guestPreviewBody'));
  };

  window.openGuestSiaSampleModal = function () {
    const modal = document.getElementById('modalGuestPreview');
    const title = document.getElementById('guestPreviewTitle');
    const body = document.getElementById('guestPreviewBody');
    if (!modal || !body) return;
    if (title) title.textContent = '🧰 SIA AI ToolBox — Live Guest Preview';
    body.innerHTML = `
      <p class="sub" style="margin-top:0;">Try asking a quick study question, college cutoff doubt, or sample formal letter preview before signing in:</p>
      <div class="row" style="gap:6px;margin-bottom:8px;">
        <input id="guestSiaPromptInp" placeholder="e.g. Explain Einstein photoelectric equation or draft a leave letter" style="flex:1;" />
        <button type="button" class="btn btn-wa" onclick="window.runGuestSiaSample()">Ask SIA →</button>
      </div>
      <div id="guestSiaReplyOut" class="list-row hidden" style="cursor:default;"></div>
      <button type="button" class="btn btn-blue" style="width:100%;margin-top:10px;" onclick="document.getElementById('modalGuestPreview').classList.add('hidden');openAuthDrawer();">⚡ Login 1-Tap for Unlimited PDF/Image/Milk Ledger →</button>
    `;
    modal.classList.remove('hidden');
  };

  window.runGuestSiaSample = async function () {
    const q = document.getElementById('guestSiaPromptInp')?.value?.trim();
    const out = document.getElementById('guestSiaReplyOut');
    if (!q || !out) return;
    out.textContent = 'Thinking...';
    out.classList.remove('hidden');
    try {
      const r = await fetch(`${SUPRO_API}/api/sia/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, language: localStorage.getItem('supro_lang') === 'ta' ? 'ta' : 'en' }),
      }).then((x) => x.json());
      out.innerHTML = `<div style="white-space:pre-line;">${escHtml(r.reply || r.error || 'Preview unavailable right now — login with 1-Tap WhatsApp!')}</div>`;
      window.renderEduMathIn(out);
    } catch (e) {
      out.textContent = e.message;
    }
  };

  window.renderCmdK = function (q) {
    const box = document.getElementById('cmdkResults');
    if (!box) return;
    const term = String(q || '').trim().toLowerCase();
    const hits = CMD_ROUTES.map((r, i) => ({ r, i })).filter(
      ({ r }) => !term || r.title.toLowerCase().includes(term) || r.desc.toLowerCase().includes(term)
    );
    box.innerHTML = hits
      .map(
        ({ r, i }) => `
      <button type="button" class="list-row" onclick="window.jumpCmdTarget(${i})" style="width:100%;display:block;text-align:left;cursor:pointer;background:transparent;">
        <h4>${escHtml(r.title)}</h4>
        <p>${escHtml(r.desc)}</p>
      </button>`
      )
      .join('') || '<p class="sub" style="padding:8px;">No matching feature found.</p>';
  };

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      window.openCmdK();
    } else if (e.key === 'Escape') {
      window.closeCmdK();
      window.closeAuthDrawer();
    }
  });

  // ── Guest Live Pincode & Assembly/Collector Locator ─────────────────────────
  window.resolveGuestPincode = async function (pinOverride) {
    const pinEl = document.getElementById('guestPinInput');
    const pin = String(pinOverride || pinEl?.value || '').replace(/\D/g, '').slice(0, 6);
    const out = document.getElementById('guestGeoResult');
    if (pin.length !== 6) {
      if (out) {
        out.textContent = 'Enter a 6-digit Tamil Nadu pincode (e.g. 606703 or 600001).';
        out.classList.remove('hidden');
      }
      return;
    }
    if (pinEl) pinEl.value = pin;
    if (out) {
      out.textContent = 'Resolving Tamil Nadu Taluk, Assembly & Collector desk...';
      out.classList.remove('hidden');
    }
    try {
      const [geoRes, mlaRes] = await Promise.allSettled([
        standaloneApi(`/api/geo/resolve?pincode=${pin}`),
        standaloneApi('/api/mla/resolve', { method: 'POST', body: JSON.stringify({ pincode: pin }) }),
      ]);
      const g = geoRes.status === 'fulfilled' ? geoRes.value.geo || geoRes.value : {};
      const mla = mlaRes.status === 'fulfilled' ? mlaRes.value : {};
      const village = g.village || g.locality || 'Citizen Circle';
      const taluk = g.taluk || g.block || '';
      const dist = g.district || 'Tamil Nadu';
      const mlaName = mla.mla_name || mla.constituency || `${dist} Assembly`;
      const collector = mla.collector_office || `District Collectorate, ${dist}`;
      if (out) {
        out.innerHTML = `<strong>${escHtml(village)}${taluk ? ', ' + escHtml(taluk) : ''}, ${escHtml(dist)} (${pin})</strong> · Assembly: ${escHtml(mlaName)} · ${escHtml(collector)}`;
      }
    } catch (e) {
      if (out) out.textContent = `Could not resolve pincode ${pin}: ${e.message}`;
    }
  };

  window.pinGuestGps = function () {
    const out = document.getElementById('guestGeoResult');
    if (!navigator.geolocation) {
      if (out) {
        out.textContent = 'GPS unavailable — enter 6-digit TN pincode.';
        out.classList.remove('hidden');
      }
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const g = await standaloneApi(`/api/geo/reverse?lat=${pos.coords.latitude}&lng=${pos.coords.longitude}`);
          const pin = g.geo?.pincode || '';
          if (pin) await window.resolveGuestPincode(pin);
        } catch (e) {
          if (out) {
            out.textContent = e.message;
            out.classList.remove('hidden');
          }
        }
      },
      () => {
        if (out) {
          out.textContent = 'Location permission declined — type any 6-digit TN pincode.';
          out.classList.remove('hidden');
        }
      }
    );
  };

  // ── Guest SIA Multimodal Omnibox ───────────────────────────────────────────
  window.onGuestOmniFile = function (inp) {
    const file = inp?.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      const idx = s.indexOf('base64,');
      guestOmniAttach = {
        base64: idx >= 0 ? s.slice(idx + 7) : s,
        mimeType: file.type || 'image/jpeg',
        name: file.name,
      };
      const tag = document.getElementById('guestAttachLabel');
      if (tag) {
        tag.textContent = `Attached: ${file.name}`;
        tag.classList.remove('hidden');
      }
    };
    reader.readAsDataURL(file);
  };

  window.startGuestVoice = function () {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return alert('Voice recognition is supported in Chrome / Edge / Android WebView.');
    const rec = new SR();
    rec.lang = portalLang === 'ta' ? 'ta-IN' : 'en-IN';
    rec.onresult = (ev) => {
      const transcript = ev.results?.[0]?.[0]?.transcript || '';
      const inp = document.getElementById('guestOmniInput');
      if (inp && transcript) {
        inp.value = transcript;
        window.sendGuestOmni();
      }
    };
    rec.start();
  };

  function formatSiaHtml(rawText) {
    let html = escHtml(rawText);
    html = html.replace(/^###\s+(.+)$/gm, '<strong style="color:var(--brand);display:block;margin-top:8px;">$1</strong>');
    html = html.replace(/^##\s+(.+)$/gm, '<strong style="color:var(--ink);display:block;font-size:15px;margin-top:8px;">$1</strong>');
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    return html;
  }

  window.sendGuestOmni = async function (presetPrompt) {
    const inp = document.getElementById('guestOmniInput');
    const prompt = String(presetPrompt || inp?.value || '').trim();
    if (!prompt && !guestOmniAttach) return;
    if (inp && !presetPrompt) inp.value = '';

    const replyWrap = document.getElementById('guestOmniReplyWrap');
    const replyBody = document.getElementById('guestOmniReplyText');
    const quotaBadge = document.getElementById('guestQuotaNote');
    if (replyWrap && replyBody) {
      replyWrap.classList.remove('hidden');
      replyBody.textContent = portalLang === 'ta' ? 'SIA சிந்திக்கிறது...' : 'SIA is synthesizing live TN answer...';
    }

    const pin = (document.getElementById('guestPinInput')?.value || '').replace(/\D/g, '').slice(0, 6);
    const body = {
      prompt: prompt || 'Analyze this uploaded photo for a Tamil Nadu citizen.',
      lang: portalLang,
      pincode: pin.length === 6 ? pin : undefined,
      hub: localStorage.getItem('supro_guest_pillar') || 'family',
    };
    if (guestOmniAttach) {
      body.imageBase64 = guestOmniAttach.base64;
      body.imageMimeType = guestOmniAttach.mimeType;
      guestOmniAttach = null;
      document.getElementById('guestAttachLabel')?.classList.add('hidden');
    }

    try {
      const headers = { 'Content-Type': 'application/json' };
      const jwt = localStorage.getItem('supro_jwt');
      if (jwt) headers['Authorization'] = 'Bearer ' + jwt;
      const res = await fetch(SUPRO_API + '/api/ai', {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
      const rem = res.headers.get('X-Supro-Guest-Remaining');
      const data = await res.json().catch(() => ({}));
      if (res.status === 429 && data.needs_unlock) {
        if (replyBody) {
          replyBody.textContent = data.error;
        }
        window.openAuthDrawer('Unlock free unlimited SIA AI runs with your WhatsApp number.');
        return;
      }
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      const answer = data.reply || data.ai_reply || data.result || data.answer || data.text || JSON.stringify(data);
      if (replyBody) replyBody.innerHTML = formatSiaHtml(answer);
      if (quotaBadge && rem !== null) {
        quotaBadge.textContent = `Guest AI Showcase · ${rem} free prompts left this hour`;
      }
    } catch (e) {
      if (replyBody) replyBody.textContent = `Unable to reach SIA Engine: ${e.message}`;
    }
  };

  window.speakGuestReply = function () {
    const txt = document.getElementById('guestOmniReplyText')?.textContent || '';
    if (!txt || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(txt.slice(0, 320));
    u.lang = portalLang === 'ta' ? 'ta-IN' : 'en-US';
    window.speechSynthesis.speak(u);
  };

  // ── Education Pillar Data ────────────────────────────────────────────────────
  const PILLAR_DATA = {
    student: {
      badge: 'AISOLOGY · THE STUDY OF SUPER-INTELLIGENCE',
      title: 'The Study of Super-Intelligence · LKG–12, College & Admissions',
      desc: 'Structured 300×8 daily study plans, timed CBT mocks, photo/voice AI doubt solving, and TNEA/NEET college admissions counseling in English and Tamil.',
      bullets: ['Timed NEET, JEE, TNPSC G1–G4 & 10th/12th Board CBT Mocks (+4/-1)', 'Unified Curriculum: LKG–Class 12, College UG/Engg & Skills', 'College Admissions Cutoff Evaluator + Scholarship Alerts'],
      primaryText: 'Launch TestO 300×8 Arena',
      primaryAction: () => (window.location.href = '/testo'),
      secondaryHref: 'https://t.me/Aishleetech_bot',
      secondaryText: 'Open @Aishleetech_bot Study Alerts',
      omniPlaceholder: 'Ask Aisology Tutor: NEET Biology, Maths step-by-step, TNEA Cutoff, Admissions...',
    },
  };

  window.selectPillar = function (key) {
    const p = PILLAR_DATA[key] || PILLAR_DATA.student;
    localStorage.setItem('supro_guest_pillar', key);
    document.querySelectorAll('[data-pillar-btn]').forEach((b) => {
      b.classList.toggle('active', b.getAttribute('data-pillar-btn') === key);
    });
    const badge = document.getElementById('pillarPreviewBadge');
    const title = document.getElementById('pillarPreviewTitle');
    const desc = document.getElementById('pillarPreviewDesc');
    const list = document.getElementById('pillarPreviewBullets');
    const btn1 = document.getElementById('pillarPrimaryBtn');
    const btn2 = document.getElementById('pillarSecondaryLink');
    const omni = document.getElementById('guestOmniInput');
    if (badge) badge.textContent = p.badge;
    if (title) title.textContent = p.title;
    if (desc) desc.textContent = p.desc;
    if (list) list.innerHTML = p.bullets.map((x) => `<li>${escHtml(x)}</li>`).join('');
    if (omni && p.omniPlaceholder) omni.placeholder = p.omniPlaceholder;
    if (btn1) {
      btn1.textContent = p.primaryText;
      btn1.onclick = p.primaryAction;
    }
    if (btn2) {
      btn2.href = p.secondaryHref;
      btn2.textContent = p.secondaryText;
    }
  };

  window.loadPortalSampleQuiz = async function (topic) {
    const box = document.getElementById('portalQuizBody');
    if (!box) return;
    box.innerHTML = '<div class="sub">Loading live Tamil Nadu practice question...</div>';
    try {
      const data = await standaloneApi(`/api/360/quiz?topic=${encodeURIComponent(topic || 'TNPSC')}`);
      const q = data.question || {};
      liveQuizState = q;

      let optPairs = [];
      if (Array.isArray(q.options)) {
        optPairs = q.options.map((v, i) => [String.fromCharCode(65 + i), v]);
      } else if (q.options && typeof q.options === 'object') {
        optPairs = Object.entries(q.options);
      } else {
        optPairs = ['a', 'b', 'c', 'd']
          .map((k, i) => (q[k] ? [String.fromCharCode(65 + i), q[k]] : null))
          .filter(Boolean);
      }

      const qText =
        (portalLang === 'ta' && q.question_text_ta) ||
        q.question_text ||
        q.question ||
        q.q ||
        'Practice Question';

      box.innerHTML = `
        <div class="sub" style="margin-bottom:6px;font-size:11px;color:var(--blue);font-weight:700;">${escHtml(q.exam_category || q.subject || topic || 'TNPSC')}</div>
        <div style="font-size:13.5px;font-weight:700;line-height:1.55;margin-bottom:8px;white-space:pre-line;">${escHtml(qText)}</div>
        <div id="portalQuizOpts">${optPairs
          .map(
            ([key, val]) =>
              `<button type="button" class="quiz-opt" data-opt-key="${escHtml(key)}" onclick="window.answerPortalQuiz('${escHtml(key)}')"><span class="ver-pill">${escHtml(key)}</span><span style="white-space:pre-line;">${escHtml(val)}</span></button>`
          )
          .join('')}</div>
        <div id="portalQuizExplain" class="status-note hidden" style="margin-top:10px;white-space:pre-line;"></div>
      `;
    } catch (e) {
      box.innerHTML = `<div class="status-note">Could not load live quiz (${escHtml(e.message)}). <a href="/testo" style="color:var(--brand);font-weight:700;">Open Full TestO CBT</a></div>`;
    }
  };

  window.answerPortalQuiz = function (pickedKey) {
    if (!liveQuizState) return;
    const correctKey = String(liveQuizState.correct_option || liveQuizState.answer || liveQuizState.correct || '').trim().toUpperCase();
    const expl =
      (portalLang === 'ta' && liveQuizState.explanation_ta) ||
      liveQuizState.explanation ||
      'Practice 300×8 daily capsules inside TestO for full district rankings.';
    const btns = document.querySelectorAll('#portalQuizOpts .quiz-opt');
    btns.forEach((b) => {
      const k = String(b.getAttribute('data-opt-key') || '').trim().toUpperCase();
      b.classList.remove('correct', 'wrong');
      if (k === correctKey) b.classList.add('correct');
      else if (k === String(pickedKey).toUpperCase()) b.classList.add('wrong');
    });
    const out = document.getElementById('portalQuizExplain');
    if (out) {
      out.textContent = `Answer: Option ${correctKey || 'Verified'}\n${expl}`;
      out.classList.remove('hidden');
    }
  };

  window.suproToast = function (msg, isErr) {
    document.querySelectorAll('.supro-toast').forEach((t) => t.remove());
    const el = document.createElement('div');
    el.className = isErr ? 'supro-toast err' : 'supro-toast';
    el.textContent = msg;
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 4200);
  };

  // ── Direct Native Telegram (tg://) + India ISP t.me Block Fallback ───────────
  window.buildSuproTelegramUrls = function (rawUrl, startParam) {
    let username = 'Aishleetech_bot';
    let start = startParam ? String(startParam).trim() : '';
    try {
      if (rawUrl) {
        const u = new URL(String(rawUrl), window.location.origin);
        if (u.protocol === 'tg:') {
          const d = (u.searchParams.get('domain') || '').replace(/^@/, '').trim();
          if (d) username = d;
          if (!start && u.searchParams.get('start')) start = u.searchParams.get('start');
        } else {
          const seg = u.pathname.replace(/^\/+/, '').split('/')[0] || '';
          if (seg && seg !== 'joinchat' && !seg.startsWith('+') && seg !== 'share') {
            username = seg.replace(/^@/, '').trim();
          }
          if (!start && u.searchParams.get('start')) start = u.searchParams.get('start');
        }
      }
    } catch (_) {}
    username = username.replace(/[^A-Za-z0-9_]/g, '') || 'Aishleetech_bot';
    const qsStart = start ? `&start=${encodeURIComponent(start)}` : '';
    const webStart = start ? `?start=${encodeURIComponent(start)}` : '';
    return {
      username,
      start,
      tgUrl: `tg://resolve?domain=${encodeURIComponent(username)}${qsStart}`,
      mirrorUrl: `https://telegram.me/${encodeURIComponent(username)}${webStart}`,
      tmeUrl: `https://t.me/${encodeURIComponent(username)}${webStart}`,
    };
  };

  window.openSuproTelegramModal = function (rawUrl, startParam) {
    const meta = window.buildSuproTelegramUrls(rawUrl, startParam);
    const handle = `@${meta.username}`;
    let modal = document.getElementById('suproTelegramModal');
    if (modal) modal.remove();
    modal = document.createElement('div');
    modal.id = 'suproTelegramModal';
    modal.className = 'modal-bg';
    modal.onclick = (e) => {
      if (e.target === modal) modal.remove();
    };
    const safeHandle = escHtml(handle);
    const safeTg = escHtml(meta.tgUrl);
    const safeMirror = escHtml(meta.mirrorUrl);
    const safeTme = escHtml(meta.tmeUrl);
    const otpLine = meta.start
      ? `<div class="status-note" style="margin-top:8px;">Session parameter: <span class="mono">${escHtml(meta.start)}</span></div>`
      : '';
    modal.innerHTML = `
      <div class="modal-box" style="max-width:460px;">
        <div class="between" style="margin-bottom:8px;">
          <div>
            <span class="ver-pill">TELEGRAM ₹0 BOT</span>
            <h3 style="margin:6px 0 0;">Open ${safeHandle}</h3>
          </div>
          <button type="button" class="chip-btn" onclick="document.getElementById('suproTelegramModal')?.remove()">✕</button>
        </div>
        <p class="sub" style="line-height:1.5;">Many Indian ISPs block <span class="mono">t.me</span> in web browsers (<span class="mono">ERR_NAME_NOT_RESOLVED</span>). Opening via direct <span class="mono">tg://</span> launches Telegram app directly — or copy <span class="mono">${safeHandle}</span> to search inside Telegram.</p>
        ${otpLine}
        <div style="display:flex;flex-direction:column;gap:8px;margin-top:14px;">
          <a class="btn btn-wa" href="${safeTg}">Open Telegram App Directly (tg://) ↗</a>
          <button type="button" class="btn btn-blue" onclick="navigator.clipboard?.writeText('${safeHandle}').then(()=>window.suproToast?.('Copied ${safeHandle} — paste in Telegram search!'))">Copy ${safeHandle} Username</button>
          <div class="row" style="gap:8px;">
            <a class="btn btn-soft" style="flex:1;" href="${safeMirror}" target="_blank" rel="noopener">Try telegram.me Mirror</a>
            <a class="btn btn-soft" style="flex:1;" href="${safeTme}" target="_blank" rel="noopener">Try t.me Link</a>
          </div>
          <a class="chip-btn" style="text-align:center;" href="https://wa.me/916381029380?text=Hi%20AISOLOGY" target="_blank" rel="noopener">Or Use WhatsApp AI (+91 63810 29380) ↗</a>
        </div>
      </div>`;
    document.body.appendChild(modal);
  };

  window.launchSuproTelegram = function (rawUrl, startParam) {
    const meta = window.buildSuproTelegramUrls(rawUrl, startParam);
    try {
      const a = document.createElement('a');
      a.href = meta.tgUrl;
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => a.remove(), 250);
    } catch (_) {}
    window.openSuproTelegramModal(meta.tmeUrl, meta.start);
  };

  document.addEventListener('click', (ev) => {
    if (ev.defaultPrevented) return;
    const anchor = ev.target?.closest?.('a[href]');
    if (!anchor) return;
    if (anchor.closest('#suproTelegramModal')) return;
    const href = anchor.getAttribute('href') || '';
    if (/^https?:\/\/(www\.)?(t\.me|telegram\.me)\//i.test(href) && !/\/share\//i.test(href)) {
      ev.preventDefault();
      window.launchSuproTelegram(href);
    }
  });

  document.addEventListener('DOMContentLoaded', () => {
    window.updateThemeButtons();
    applyPortalLanguageCopy();
    if (isTelegramMiniContext()) {
      setTimeout(() => applyTelegramSdkSetup(), 50);
    }
    if (!localStorage.getItem('supro_edu_revamp_v1')) {
      localStorage.setItem('supro_guest_pillar', 'student');
      localStorage.setItem('supro_edu_revamp_v1', '1');
    }
    if (document.getElementById('pillarPreviewTitle')) {
      window.selectPillar(localStorage.getItem('supro_guest_pillar') || 'student');
    }
    if (document.getElementById('portalQuizBody')) window.loadPortalSampleQuiz('TNPSC');
    const pSearch = new URLSearchParams(window.location.search);
    const hasJwt = Boolean(localStorage.getItem('supro_jwt'));
      if (!hasJwt && (pSearch.get('unlock') === '1' || window.location.pathname.startsWith('/app'))) {
      if (!document.body.classList.contains('is-pure-home')) {
        window.openAuthDrawer?.('Sign in with 1-Tap WhatsApp Login to open your Role Workspace.');
      }
    }
    // Gentle pointer-reactive 3D tilt for sculpted AISOLOGY hero sculpture
    const stage = document.getElementById('aisology3dStage');
    if (stage && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      stage.addEventListener('pointermove', (ev) => {
        const rect = stage.getBoundingClientRect();
        if (!rect.width || !rect.height) return;
        const dx = ((ev.clientX - rect.left) / rect.width) - 0.5;
        const dy = ((ev.clientY - rect.top) / rect.height) - 0.5;
        stage.style.setProperty('--rx', `${(-dy * 12).toFixed(2)}deg`);
        stage.style.setProperty('--ry', `${(dx * 14).toFixed(2)}deg`);
      });
      stage.addEventListener('pointerleave', () => {
        stage.style.setProperty('--rx', '7deg');
        stage.style.setProperty('--ry', '-3deg');
      });
    }
  });
})();
