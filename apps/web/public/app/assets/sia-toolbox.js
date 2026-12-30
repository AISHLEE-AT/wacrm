/* AISOLOGY SIA AI ToolBox Controller (Web Portal)
 * 1) Role-Split AI Engine (User Profile Gemini Key vs Admin Meta + Baseten + Env Gemini Pool)
 * 2) Doubts, Image/PDF, Public Link Summary & Detailed Explanation
 * 3) Daily News of the Day + 1-Click AI Explainer
 * 4) Official & Personal Letter Generator + A4 PDF Download / WhatsApp Share
 * 5) Milk & Flower Vendor Billing + Instant Real-Time Customer Ledger (SSE Live Sync)
 */
(function () {
  const escHtml = (s) =>
    String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const todayIso = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const monthStartIso = () => `${todayIso().slice(0, 7)}-01`;

  let _activeTab = 'ask';
  let _activeCommodity = 'milk';
  let _activeLedgerView = 'customer'; // 'customer' | 'vendor'
  let _activeLetter = null;
  let _activeBillPartyId = null;
  let _newsCache = [];
  let _sseSource = null;
  let _ssePhone = '';

  function getPhone() {
    return String(window.STATE?.phone || localStorage.getItem('supro_phone') || '')
      .replace(/\D/g, '')
      .slice(-10);
  }

  function getApiBase() {
    return window.API_BASE || window.SUPRO_API_BASE || (location.hostname === 'localhost' || location.hostname === '127.0.0.1' ? 'http://localhost:8080' : 'https://api.aisology.win');
  }

  async function reqJson(path, opts = {}) {
    if (typeof window.api === 'function') {
      return window.api(path, opts);
    }
    const res = await fetch(`${getApiBase()}${path}`, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
    });
    return res.json();
  }

  async function refreshSiaAiStatusBanner() {
    const badge = document.getElementById('siaAiTierBadge');
    const warn = document.getElementById('aiGeminiBanner');
    const phone = getPhone();
    try {
      const st = await reqJson(`/api/sia/toolbox/status?phone=${encodeURIComponent(phone)}`);
      if (badge) {
        badge.textContent = st.mode_label || 'SIA ToolBox';
        badge.className = st.is_admin || st.has_personal_gemini_key ? 'badge ok' : 'badge amber';
      }
      if (warn) {
        warn.classList.toggle('hidden', Boolean(st.is_admin || st.has_personal_gemini_key));
      }
    } catch {}
  }

  function switchSiaToolboxTab(tabKey) {
    _activeTab = tabKey || 'ask';
    ['ask', 'news', 'letter', 'commodity'].forEach((k) => {
      document.getElementById(`siaTabPane_${k}`)?.classList.toggle('hidden', k !== _activeTab);
      const btn = document.getElementById(`siaTabBtn_${k}`);
      if (btn) btn.classList.toggle('active', k === _activeTab);
    });
    if (_activeTab === 'news' && !_newsCache.length) loadSiaNewsUi('all', false);
    if (_activeTab === 'letter') loadSavedLettersUi();
    if (_activeTab === 'commodity') {
      ensureDefaultLedgerDates();
      connectCommodityLiveStream();
      refreshCommodityView();
    }
  }
  window.switchSiaToolboxTab = switchSiaToolboxTab;

  async function askSiaToolboxUi(explicitMode) {
    const inp = document.getElementById('chatInput');
    const urlInp = document.getElementById('siaLinkUrlInp');
    const modeSel = document.getElementById('siaAskModeSel');
    const box = document.getElementById('chatBox');
    const att = window.STATE?.omniAttach || null;

    const query = (inp?.value || '').trim();
    const url = (urlInp?.value || '').trim();
    const mode = explicitMode || modeSel?.value || (url ? 'link' : 'doubt');
    const promptTxt = query || (url ? `Summarize this link (${mode})` : att ? (att.isPdf ? 'Summarize & explain attached PDF cleanly' : 'Solve & explain attached photo cleanly') : '');
    if (!promptTxt && !url && !att) return;

    if (box) {
      box.classList.remove('hidden');
      box.innerHTML += `<div class="msg user">${url ? `[🔗 ${escHtml(url)}] ` : ''}${att ? `[${att.isPdf ? '📄 PDF' : '📸 Photo'}: ${escHtml(att.name)}] ` : ''}${escHtml(promptTxt)}</div>`;
      box.scrollTop = box.scrollHeight;
    }
    if (inp) inp.value = '';
    if (typeof window.clearOmniAttach === 'function') window.clearOmniAttach();

    try {
      const payload = {
        phone: getPhone(),
        query: promptTxt,
        mode,
        url,
        language: localStorage.getItem('supro_lang') === 'ta' ? 'ta' : 'en',
        gemini_api_key: document.getElementById('setupGeminiKey')?.value?.trim() || '',
      };
      if (att?.base64) {
        if (att.isPdf) {
          payload.docBase64 = att.base64;
          payload.docMimeType = att.mime || 'application/pdf';
        } else {
          payload.imageBase64 = att.base64;
          payload.imageMimeType = att.mime || 'image/jpeg';
        }
      }
      const r = await reqJson('/api/sia/toolbox/ask', {
        method: 'POST',
        body: JSON.stringify(payload),
        timeoutMs: 30000,
      });
      if (r.needs_gemini_key) {
        document.getElementById('aiGeminiBanner')?.classList.remove('hidden');
      }
      const reply = r.reply || r.error || 'No response generated.';
      if (box) {
        const idx = (window.STATE?.botReplies ? window.STATE.botReplies.push(reply) - 1 : -1);
        const srcTag = r.ai_tier === 'admin_stack' || r.ai_tier === 'admin_env_gemini_pool'
          ? `🛡️ Admin Super AI (${r.model || r.source || 'multi'})`
          : (r.needs_gemini_key ? '🔑 Gemini Key Needed in Profile' : `⚡ ${r.model || r.source || 'Your Gemini Key'}`);
        const urlMeta = r.fetched_url_meta?.title ? `<div class="sub" style="font-size:11px;margin-bottom:4px;">🌐 Read: ${escHtml(r.fetched_url_meta.title)}</div>` : '';
        box.innerHTML += `<div class="msg bot">${urlMeta}<div style="white-space:pre-line;">${escHtml(reply)}</div><div class="row" style="margin-top:6px;gap:6px;"><span style="font-size:10px;color:var(--muted);">${escHtml(srcTag)}</span>${idx >= 0 ? `<button class="badge" style="cursor:pointer;" onclick="speakBotReply(${idx})">🔊 Listen</button>` : ''}</div></div>`;
        window.renderEduMathIn?.(box);
        box.scrollTop = box.scrollHeight;
      }
      if (r.success && window.loadEduDashboard) window.loadEduDashboard();
    } catch (e) {
      if (box) box.innerHTML += `<div class="msg bot">⚠️ ${escHtml(e.message)}</div>`;
    }
  }
  window.askSiaToolboxUi = askSiaToolboxUi;

  // ─── Daily News of the Day ───
  async function loadSiaNewsUi(cat = 'all', forceRefresh = false) {
    const listEl = document.getElementById('siaNewsListBox');
    if (listEl) listEl.innerHTML = '<p class="sub">Loading News of the Day...</p>';
    try {
      const data = await reqJson(`/api/sia/toolbox/news?category=${encodeURIComponent(cat)}&refresh=${forceRefresh ? '1' : '0'}`);
      _newsCache = Array.isArray(data.articles) ? data.articles : [];
      if (!listEl) return;
      if (!_newsCache.length) {
        listEl.innerHTML = '<p class="sub">No news headlines found right now.</p>';
        return;
      }
      listEl.innerHTML = _newsCache.slice(0, 15).map((n, i) => `
        <div class="tile" style="margin-bottom:8px;">
          <div class="between" style="gap:6px;flex-wrap:wrap;">
            <span class="badge info">${escHtml(n.source || n.category || 'News')}</span>
            <small class="sub">${escHtml(String(n.published_at || '').slice(0, 16))}</small>
          </div>
          <h4 style="margin:6px 0 4px;">${escHtml(n.title)}</h4>
          ${n.title_ta ? `<p class="sub" style="margin:0 0 4px;color:#34d399;">${escHtml(n.title_ta)}</p>` : ''}
          ${n.snippet ? `<p class="sub" style="margin:0 0 8px;">${escHtml(n.snippet)}</p>` : ''}
          <div class="row" style="gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-wa" style="padding:6px 11px;font-size:11.5px;" onclick="explainNewsItemUi(${i}, 'summary')">✨ AI Summary</button>
            <button type="button" class="btn btn-blue" style="padding:6px 11px;font-size:11.5px;" onclick="explainNewsItemUi(${i}, 'detailed')">📖 Detailed Explain</button>
            ${n.link ? `<a class="chip-btn" href="${escHtml(n.link)}" target="_blank" rel="noopener" style="font-size:11px;">Read Link ↗</a>` : ''}
          </div>
          <div id="newsExplain_${i}" class="status-note hidden" style="margin-top:8px;white-space:pre-line;"></div>
        </div>
      `).join('');
    } catch (e) {
      if (listEl) listEl.innerHTML = `<p class="sub">Could not load news: ${escHtml(e.message)}</p>`;
    }
  }
  window.loadSiaNewsUi = loadSiaNewsUi;

  async function explainNewsItemUi(idx, mode = 'summary') {
    const item = _newsCache[idx];
    const box = document.getElementById(`newsExplain_${idx}`);
    if (!item || !box) return;
    box.classList.remove('hidden');
    box.textContent = '✨ Analyzing with SIA AI...';
    try {
      const out = await reqJson('/api/sia/toolbox/news/explain', {
        method: 'POST',
        body: JSON.stringify({
          phone: getPhone(),
          title: item.title,
          link: item.link || '',
          snippet: item.snippet || '',
          mode,
          language: localStorage.getItem('supro_lang') === 'ta' ? 'ta' : 'en',
        }),
      });
      if (out.needs_gemini_key) document.getElementById('aiGeminiBanner')?.classList.remove('hidden');
      box.textContent = out.reply || out.error || 'Done.';
    } catch (e) {
      box.textContent = `Error: ${e.message}`;
    }
  }
  window.explainNewsItemUi = explainNewsItemUi;

  // ─── Letter Generator & PDF Studio ───
  async function generateSiaLetterUi(allowTemplate = false) {
    const statusEl = document.getElementById('siaLetterStatus');
    if (statusEl) statusEl.textContent = '✍️ Generating formatted letter...';
    try {
      const out = await reqJson('/api/sia/toolbox/letter', {
        method: 'POST',
        body: JSON.stringify({
          phone: getPhone(),
          category: document.getElementById('letCategorySel')?.value || 'official',
          letterType: document.getElementById('letTypeSel')?.value || 'leave',
          senderName: document.getElementById('letSenderInp')?.value?.trim() || window.STATE?.data?.profile?.full_name || '',
          senderAddress: document.getElementById('letAddrInp')?.value?.trim() || window.STATE?.data?.geo?.full_address || '',
          recipientName: document.getElementById('letRecipInp')?.value?.trim() || '',
          subject: document.getElementById('letSubjectInp')?.value?.trim() || '',
          keyPoints: document.getElementById('letDetailsInp')?.value?.trim() || '',
          tone: document.getElementById('letToneSel')?.value || 'formal',
          language: document.getElementById('letLangSel')?.value || 'en',
          allowTemplateFallback: Boolean(allowTemplate),
        }),
      });
      if (!out.success && out.needs_gemini_key) {
        if (statusEl) statusEl.innerHTML = `🔑 Add your free Gemini API Key in Profile first (<a href="https://aistudio.google.com/apikey" target="_blank" style="color:#34d399;">Get Key ↗</a>), or <button type="button" class="chip-btn" onclick="generateSiaLetterUi(true)">Use Quick Template Draft</button>.`;
        return;
      }
      _activeLetter = out.letter;
      document.getElementById('letPreviewTitle').value = out.letter.subject || '';
      document.getElementById('letPreviewBody').value = out.letter.body_text || '';
      document.getElementById('siaLetterEditorCard')?.classList.remove('hidden');
      if (statusEl) statusEl.textContent = `✅ Letter ready (${out.source || 'AI'})! Edit if needed, then download PDF or Share.`;
      loadSavedLettersUi();
    } catch (e) {
      if (statusEl) statusEl.textContent = `❌ ${e.message}`;
    }
  }
  window.generateSiaLetterUi = generateSiaLetterUi;

  async function saveEditedSiaLetterUi() {
    if (!_activeLetter?.id) return;
    const statusEl = document.getElementById('siaLetterStatus');
    try {
      const out = await reqJson(`/api/sia/toolbox/letters/${_activeLetter.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          subject: document.getElementById('letPreviewTitle')?.value?.trim() || '',
          body_text: document.getElementById('letPreviewBody')?.value || '',
        }),
      });
      if (out.letter) _activeLetter = out.letter;
      if (statusEl) statusEl.textContent = '💾 Saved letter edits to PDF!';
    } catch {}
  }
  window.saveEditedSiaLetterUi = saveEditedSiaLetterUi;

  async function openLetterPdfUi() {
    if (!_activeLetter?.id) return;
    await saveEditedSiaLetterUi();
    window.open(`${getApiBase()}/api/sia/toolbox/letters/${_activeLetter.id}/pdf`, '_blank');
  }
  window.openLetterPdfUi = openLetterPdfUi;

  function shareLetterWaUi() {
    const subj = document.getElementById('letPreviewTitle')?.value || _activeLetter?.subject || 'Letter';
    const body = document.getElementById('letPreviewBody')?.value || _activeLetter?.body_text || '';
    const pdfLink = _activeLetter?.id ? `\n\n📄 PDF Download: ${getApiBase()}/api/sia/toolbox/letters/${_activeLetter.id}/pdf` : '';
    window.open(`https://api.whatsapp.com/send?text=${encodeURIComponent(`*${subj}*\n\n${body}${pdfLink}`)}`, '_blank');
  }
  window.shareLetterWaUi = shareLetterWaUi;

  async function loadSavedLettersUi() {
    const listEl = document.getElementById('siaSavedLettersList');
    if (!listEl) return;
    const phone = getPhone();
    if (!phone) { listEl.innerHTML = '<p class="sub">Sign in to view saved letters.</p>'; return; }
    try {
      const out = await reqJson(`/api/sia/toolbox/letters?phone=${encodeURIComponent(phone)}`);
      const list = out.letters || [];
      if (!list.length) {
        listEl.innerHTML = '<p class="sub">Generated letters will appear here for instant PDF re-download.</p>';
        return;
      }
      listEl.innerHTML = list.map((l) => `
        <div class="list-row" style="cursor:default;margin-bottom:6px;">
          <div class="between" style="gap:8px;flex-wrap:wrap;">
            <div>
              <strong>✉️ ${escHtml(l.subject || l.letter_type)}</strong>
              <div class="sub" style="font-size:11px;">${escHtml(String(l.category).toUpperCase())} · To: ${escHtml(l.recipient || 'Recipient')}</div>
            </div>
            <div class="row" style="gap:6px;">
              <button type="button" class="chip-btn" style="font-size:11px;" onclick="window._loadLetterIntoEditor(${l.id})">✏️ Edit</button>
              <a class="btn btn-blue" style="padding:5px 10px;font-size:11px;" href="${getApiBase()}/api/sia/toolbox/letters/${l.id}/pdf" target="_blank">📄 PDF</a>
            </div>
          </div>
        </div>
      `).join('');
      window._siaLettersMap = Object.fromEntries(list.map((l) => [l.id, l]));
    } catch {}
  }
  window.loadSavedLettersUi = loadSavedLettersUi;
  window._loadLetterIntoEditor = (id) => {
    const l = window._siaLettersMap?.[id];
    if (!l) return;
    _activeLetter = l;
    document.getElementById('letPreviewTitle').value = l.subject || '';
    document.getElementById('letPreviewBody').value = l.body_text || '';
    document.getElementById('siaLetterEditorCard')?.classList.remove('hidden');
  };

  // ─── Milk & Flower Daily Account + Vendor Billing + Instant Real-Time Sync ───
  function ensureDefaultLedgerDates() {
    const fEl = document.getElementById('siaCommFromInp');
    const tEl = document.getElementById('siaCommToInp');
    const eDateEl = document.getElementById('siaEntryDateInp');
    const rFromEl = document.getElementById('siaRateFromInp');
    const rToEl = document.getElementById('siaRateToInp');
    if (fEl && !fEl.value) fEl.value = monthStartIso();
    if (tEl && !tEl.value) tEl.value = todayIso();
    if (eDateEl && !eDateEl.value) eDateEl.value = todayIso();
    if (rFromEl && !rFromEl.value) rFromEl.value = monthStartIso();
    if (rToEl && !rToEl.value) rToEl.value = todayIso();
  }

  function switchCommodityKindUi(kind) {
    _activeCommodity = kind === 'flower' ? 'flower' : 'milk';
    ['milk', 'flower'].forEach((k) => {
      document.getElementById(`siaCommKind_${k}`)?.classList.toggle('active', k === _activeCommodity);
    });
    const uInp = document.getElementById('siaPartyUnitInp');
    if (uInp) uInp.value = _activeCommodity === 'flower' ? 'Kg' : 'Litre';
    refreshCommodityView();
  }
  window.switchCommodityKindUi = switchCommodityKindUi;

  function switchLedgerRoleViewUi(roleView) {
    _activeLedgerView = roleView === 'vendor' ? 'vendor' : 'customer';
    document.getElementById('siaLedgerCustomerPane')?.classList.toggle('hidden', _activeLedgerView !== 'customer');
    document.getElementById('siaLedgerVendorPane')?.classList.toggle('hidden', _activeLedgerView !== 'vendor');
    document.getElementById('siaRoleBtn_customer')?.classList.toggle('active', _activeLedgerView === 'customer');
    document.getElementById('siaRoleBtn_vendor')?.classList.toggle('active', _activeLedgerView === 'vendor');
    refreshCommodityView();
  }
  window.switchLedgerRoleViewUi = switchLedgerRoleViewUi;

  function connectCommodityLiveStream() {
    const phone = getPhone();
    if (!phone || (typeof EventSource === 'undefined')) return;
    if (_sseSource && _ssePhone === phone) return;
    try {
      if (_sseSource) _sseSource.close();
      _ssePhone = phone;
      const es = new EventSource(`${getApiBase()}/api/sia/toolbox/ledger/stream?phone=${encodeURIComponent(phone)}`);
      const statusDot = document.getElementById('siaLiveStreamBadge');
      es.addEventListener('connected', () => {
        if (statusDot) statusDot.textContent = '🟢 Live Sync Connected';
      });
      es.addEventListener('commodity_sync', (ev) => {
        try {
          const parsed = JSON.parse(ev.data || '{}');
          const d = parsed.data || {};
          const icon = d.commodity_type === 'flower' ? '🌸' : '🥛';
          if (statusDot) {
            statusDot.textContent = d.action === 'rate_updated'
              ? `⚡ ${icon} Vendor Updated Daily Rate! Recalculated Now`
              : `⚡ ${icon} Instant Entry Synced: +${Number(d.entry?.quantity || 0)} ${d.entry?.unit_label || ''}`;
          }
          if (_activeTab === 'commodity') refreshCommodityView();
        } catch {}
      });
      es.onerror = () => {
        if (statusDot) statusDot.textContent = '🔄 Reconnecting Live Sync...';
      };
      _sseSource = es;
    } catch {}
  }

  async function refreshCommodityView() {
    if (_activeLedgerView === 'vendor') return loadMilkFlowerWorkspaceUi();
    return loadCustomerLiveAccountUi();
  }
  window.refreshCommodityView = refreshCommodityView;

  async function loadCustomerLiveAccountUi() {
    ensureDefaultLedgerDates();
    const phone = getPhone();
    const from = document.getElementById('siaCommFromInp')?.value || monthStartIso();
    const to = document.getElementById('siaCommToInp')?.value || todayIso();
    const listEl = document.getElementById('siaCustomerEntriesBox');
    const sumEl = document.getElementById('siaCustomerSummaryRow');
    if (!phone) {
      if (listEl) listEl.innerHTML = '<p class="sub">Sign in via WhatsApp to see your live Milk & Flower account synced from vendors.</p>';
      return;
    }
    try {
      const data = await reqJson(`/api/sia/toolbox/my-account?phone=${encodeURIComponent(phone)}&commodity=${_activeCommodity}&from=${from}&to=${to}`);
      const s = data.summary || {};
      const icon = _activeCommodity === 'flower' ? '🌸' : '🥛';
      const defUnit = _activeCommodity === 'flower' ? 'Kg' : 'Litre';
      if (sumEl) {
        sumEl.innerHTML =
          `<div class="stat-tile"><strong>${Number(s.total_quantity || 0).toFixed(2)} ${defUnit}</strong><span>Total ${_activeCommodity === 'flower' ? 'Flowers' : 'Milk'}</span></div>` +
          `<div class="stat-tile"><strong>₹${Number(s.gross_amount || 0).toFixed(2)}</strong><span>Bill Value</span></div>` +
          `<div class="stat-tile"><strong>₹${Number(s.balance_amount || 0).toFixed(2)}</strong><span>Net Balance (${Number(s.vendor_synced_count || 0)} Live)</span></div>`;
      }
      const rows = data.entries || [];
      if (!listEl) return;
      if (!rows.length) {
        listEl.innerHTML = `<p class="sub">No ${icon} entries in this period yet. When your registered vendor enters daily quantity, it shows here immediately!</p>`;
        return;
      }
      listEl.innerHTML = rows.map((e) => {
        const hasRate = e.rate_per_unit != null && Number(e.rate_per_unit) > 0;
        const srcBadge = e.source === 'vendor_live'
          ? `<span class="badge ok" style="font-size:10px;">⚡ Vendor Live (${escHtml(e.vendor_name || e.vendor_phone)})</span>`
          : `<span class="badge info" style="font-size:10px;">📝 Self Logged</span>`;
        return `
          <div class="list-row" style="cursor:default;margin-bottom:6px;">
            <div class="between" style="gap:6px;flex-wrap:wrap;">
              <div>
                <strong>${icon} ${escHtml(String(e.entry_date || '').slice(0, 10))} · ${escHtml(String(e.session || '').toUpperCase())}</strong>
                <div class="row" style="gap:6px;margin-top:3px;">${srcBadge} <span class="badge info">${Number(e.quantity || 0).toFixed(2)} ${escHtml(e.unit_label || defUnit)}</span></div>
              </div>
              <div style="text-align:right;">
                <strong style="color:${hasRate ? '#34d399' : '#fbbf24'};">${hasRate ? `₹${Number(e.amount || 0).toFixed(2)}` : 'Rate Pending'}</strong>
                <div class="sub" style="font-size:11px;">${hasRate ? `@ ₹${Number(e.rate_per_unit).toFixed(2)}/${escHtml(e.unit_label || defUnit)}` : 'Vendor sets rate later'}</div>
              </div>
            </div>
          </div>
        `;
      }).join('');
    } catch {}
  }

  async function saveSelfCustomerEntryUi() {
    const phone = getPhone();
    const qty = Number(document.getElementById('siaSelfQtyInp')?.value || 0);
    if (!phone || !qty) return;
    try {
      await reqJson('/api/sia/toolbox/my-account/entry', {
        method: 'POST',
        body: JSON.stringify({
          phone,
          vendorName: document.getElementById('siaSelfVendorInp')?.value?.trim() || 'Local Vendor',
          commodityType: _activeCommodity,
          entryDate: todayIso(),
          session: document.getElementById('siaSelfSessionSel')?.value || 'morning',
          quantity: qty,
          ratePerUnit: document.getElementById('siaSelfRateInp')?.value || null,
        }),
      });
      document.getElementById('siaSelfQtyInp').value = '';
      loadCustomerLiveAccountUi();
    } catch {}
  }
  window.saveSelfCustomerEntryUi = saveSelfCustomerEntryUi;

  async function loadMilkFlowerWorkspaceUi() {
    ensureDefaultLedgerDates();
    const phone = getPhone();
    const from = document.getElementById('siaCommFromInp')?.value || monthStartIso();
    const to = document.getElementById('siaCommToInp')?.value || todayIso();
    const partySel = document.getElementById('siaEntryPartySel');
    const partiesBox = document.getElementById('siaVendorPartiesBox');
    const sumBox = document.getElementById('siaVendorSummaryRow');
    if (!phone) {
      if (partiesBox) partiesBox.innerHTML = '<p class="sub">Sign in via WhatsApp to manage Milk / Flower Vendor Billing.</p>';
      return;
    }
    try {
      const data = await reqJson(`/api/sia/toolbox/ledger/vendor?phone=${encodeURIComponent(phone)}&commodity=${_activeCommodity}&from=${from}&to=${to}`);
      const parties = data.parties || [];
      const s = data.summary || {};
      const icon = _activeCommodity === 'flower' ? '🌸' : '🥛';
      const defUnit = _activeCommodity === 'flower' ? 'Kg' : 'Litre';

      if (sumBox) {
        sumBox.innerHTML =
          `<div class="stat-tile"><strong>${Number(s.party_count || 0)}</strong><span>Members / Contacts</span></div>` +
          `<div class="stat-tile"><strong>${Number(s.total_quantity || 0).toFixed(2)} ${defUnit}</strong><span>Total Collected</span></div>` +
          `<div class="stat-tile"><strong>₹${Number(s.gross_amount || 0).toFixed(2)}</strong><span>Total Billed</span></div>` +
          `<div class="stat-tile"><strong>₹${Number(s.balance_amount || 0).toFixed(2)}</strong><span>Net Balance</span></div>`;
      }

      if (partySel) {
        const prev = partySel.value;
        partySel.innerHTML = parties.length
          ? parties.map((p) => `<option value="${p.id}">${escHtml(p.party_name)}${p.party_phone ? ` (+91 ${escHtml(p.party_phone)})` : ' (Offline / Non-App)'}</option>`).join('')
          : '<option value="">-- Add Customer / Farmer below first --</option>';
        if (prev && parties.some((p) => String(p.id) === String(prev))) partySel.value = prev;
      }

      if (partiesBox) {
        if (!parties.length) {
          partiesBox.innerHTML = `<p class="sub">Add your milk/flower suppliers or customers (app users or non-app users by name/phone) to start daily logging & separate billing.</p>`;
        } else {
          partiesBox.innerHTML = parties.map((p) => `
            <div class="tile" style="margin-bottom:8px;">
              <div class="between" style="gap:8px;flex-wrap:wrap;">
                <div>
                  <strong>${icon} ${escHtml(p.party_name)}</strong>
                  <div class="sub" style="font-size:11px;">${p.party_phone ? `📱 +91 ${escHtml(p.party_phone)} (Live App Sync)` : '📋 Non-App Contact'} · ${escHtml(p.vendor_role === 'seller' ? 'Customer' : 'Supplier/Member')} · ${p.entry_count} entries ${p.pending_rate_count > 0 ? `<span class="badge amber">${p.pending_rate_count} pending rate</span>` : ''}</div>
                </div>
                <div style="text-align:right;">
                  <strong style="color:#34d399;">${Number(p.total_quantity || 0).toFixed(2)} ${escHtml(p.unit_label)} · ₹${Number(p.gross_amount || 0).toFixed(2)}</strong>
                  <div class="sub" style="font-size:11px;">Paid: ₹${Number(p.paid_amount || 0).toFixed(2)} · Bal: ₹${Number(p.balance_amount || 0).toFixed(2)}</div>
                </div>
              </div>
              <div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-wa" style="padding:5px 10px;font-size:11px;" onclick="viewIndividualBillUi(${p.id})">🧾 View Bill</button>
                <a class="btn btn-blue" style="padding:5px 10px;font-size:11px;" href="${getApiBase()}/api/sia/toolbox/ledger/bill/${p.id}/pdf?from=${from}&to=${to}" target="_blank">📄 Bill PDF</a>
                <button type="button" class="chip-btn" style="font-size:11px;" onclick="sendBillTelegramUi(${p.id})">✈️ Send Telegram</button>
              </div>
            </div>
          `).join('');
        }
      }
    } catch {}
  }
  window.loadMilkFlowerWorkspaceUi = loadMilkFlowerWorkspaceUi;

  async function saveCommodityPartyUi() {
    const phone = getPhone();
    const name = document.getElementById('siaPartyNameInp')?.value?.trim() || '';
    if (!phone || !name) return;
    const statusEl = document.getElementById('siaVendorStatusMsg');
    try {
      await reqJson('/api/sia/toolbox/ledger/party', {
        method: 'POST',
        body: JSON.stringify({
          vendorPhone: phone,
          commodityType: _activeCommodity,
          vendorRole: document.getElementById('siaPartyRoleSel')?.value || 'collector',
          partyName: name,
          partyPhone: document.getElementById('siaPartyPhoneInp')?.value?.trim() || '',
          unitLabel: document.getElementById('siaPartyUnitInp')?.value?.trim() || (_activeCommodity === 'flower' ? 'Kg' : 'Litre'),
          defaultRate: document.getElementById('siaPartyDefRateInp')?.value || null,
        }),
      });
      document.getElementById('siaPartyNameInp').value = '';
      document.getElementById('siaPartyPhoneInp').value = '';
      if (statusEl) statusEl.textContent = `✅ Added "${name}"! Ready for daily entries.`;
      await loadMilkFlowerWorkspaceUi();
    } catch (e) {
      if (statusEl) statusEl.textContent = `❌ ${e.message}`;
    }
  }
  window.saveCommodityPartyUi = saveCommodityPartyUi;

  async function recordQuickEntryUi() {
    const phone = getPhone();
    const partyId = document.getElementById('siaEntryPartySel')?.value || '';
    const qty = Number(document.getElementById('siaEntryQtyInp')?.value || 0);
    const statusEl = document.getElementById('siaVendorStatusMsg');
    if (!phone || !partyId || !qty) {
      if (statusEl) statusEl.textContent = 'Select contact & enter quantity > 0.';
      return;
    }
    try {
      const out = await reqJson('/api/sia/toolbox/ledger/entry', {
        method: 'POST',
        body: JSON.stringify({
          vendorPhone: phone,
          partyId,
          commodityType: _activeCommodity,
          entryDate: document.getElementById('siaEntryDateInp')?.value || todayIso(),
          session: document.getElementById('siaEntrySessionSel')?.value || 'morning',
          quantity: qty,
          ratePerUnit: document.getElementById('siaEntryRateInp')?.value || null,
        }),
      });
      document.getElementById('siaEntryQtyInp').value = '';
      if (statusEl) {
        const e = out.entry || {};
        statusEl.textContent = e.rate_per_unit
          ? `✅ Saved ${Number(e.quantity).toFixed(2)} ${e.unit_label} = ₹${Number(e.amount).toFixed(2)} (Synced live if app user!)`
          : `✅ Saved ${Number(e.quantity).toFixed(2)} ${e.unit_label} (Rate pending — apply rate anytime later to auto-calculate!)`;
      }
      await loadMilkFlowerWorkspaceUi();
    } catch (e) {
      if (statusEl) statusEl.textContent = `❌ ${e.message}`;
    }
  }
  window.recordQuickEntryUi = recordQuickEntryUi;

  async function saveCommodityDailyRateUi() {
    const phone = getPhone();
    const rate = Number(document.getElementById('siaRateAmountInp')?.value || 0);
    const statusEl = document.getElementById('siaVendorStatusMsg');
    if (!phone || !rate) {
      if (statusEl) statusEl.textContent = 'Enter a valid rate per unit (₹).';
      return;
    }
    try {
      const out = await reqJson('/api/sia/toolbox/ledger/rate', {
        method: 'POST',
        body: JSON.stringify({
          vendorPhone: phone,
          commodityType: _activeCommodity,
          dateFrom: document.getElementById('siaRateFromInp')?.value || monthStartIso(),
          dateTo: document.getElementById('siaRateToInp')?.value || todayIso(),
          session: document.getElementById('siaRateSessionSel')?.value || 'all',
          ratePerUnit: rate,
        }),
      });
      if (statusEl) {
        statusEl.textContent = `✅ Applied ₹${Number(rate).toFixed(2)} across ${out.dates_configured || 1} day(s) -> Recalculated ${out.recalculated_entries || 0} entries & notified ${out.affected_customers || 0} app user(s)!`;
      }
      await loadMilkFlowerWorkspaceUi();
      if (_activeBillPartyId) viewIndividualBillUi(_activeBillPartyId);
    } catch (e) {
      if (statusEl) statusEl.textContent = `❌ ${e.message}`;
    }
  }
  window.saveCommodityDailyRateUi = saveCommodityDailyRateUi;

  async function viewIndividualBillUi(partyId) {
    _activeBillPartyId = partyId;
    const from = document.getElementById('siaCommFromInp')?.value || monthStartIso();
    const to = document.getElementById('siaCommToInp')?.value || todayIso();
    const card = document.getElementById('siaBillDetailCard');
    const bodyEl = document.getElementById('siaBillDetailBody');
    if (!card || !bodyEl) return;
    card.classList.remove('hidden');
    bodyEl.innerHTML = 'Calculating itemized bill...';
    try {
      const stmt = await reqJson(`/api/sia/toolbox/ledger/bill/${partyId}?from=${from}&to=${to}`);
      const t = stmt.totals || {};
      const p = stmt.party || {};
      const pdfUrl = `${getApiBase()}${stmt.pdf_url}`;
      const rowsHtml = (stmt.entries || []).map((e) => `
        <div class="between" style="font-size:12px;padding:4px 0;border-bottom:1px solid rgba(255,255,255,0.06);">
          <span>${escHtml(String(e.entry_date || '').slice(0, 10))} (${escHtml(e.session)}) · ${Number(e.quantity).toFixed(2)} ${escHtml(e.unit_label)}</span>
          <strong>${e.rate_per_unit ? `₹${Number(e.rate_per_unit).toFixed(2)} = ₹${Number(e.amount).toFixed(2)}` : 'Pending'}</strong>
        </div>
      `).join('') || '<p class="sub">No entries in selected date range.</p>';

      bodyEl.innerHTML = `
        <div class="between" style="gap:8px;flex-wrap:wrap;margin-bottom:8px;">
          <div>
            <h4 style="margin:0;">🧾 Separate Bill: ${escHtml(p.party_name)}</h4>
            <div class="sub" style="font-size:11.5px;">Period: ${escHtml(stmt.period_from)} to ${escHtml(stmt.period_to)} · Total: <strong>${t.total_quantity} ${escHtml(p.unit_label)}</strong> · Avg ₹${t.avg_rate}</div>
          </div>
          <div style="text-align:right;">
            <strong style="font-size:16px;color:#34d399;">Net Balance: ₹${Number(t.balance_amount || 0).toFixed(2)}</strong>
            <div class="sub" style="font-size:11px;">Gross: ₹${Number(t.gross_amount || 0).toFixed(2)} · Paid: ₹${Number(t.paid_amount || 0).toFixed(2)}</div>
          </div>
        </div>
        <div style="max-height:200px;overflow-y:auto;margin-bottom:10px;">${rowsHtml}</div>
        <div class="row" style="gap:6px;flex-wrap:wrap;">
          <a class="btn btn-blue" href="${pdfUrl}" target="_blank">📄 Download Separate PDF</a>
          <a class="btn btn-wa" href="https://api.whatsapp.com/send?text=${encodeURIComponent(stmt.whatsapp_share_text || '')}" target="_blank">💬 Share WhatsApp</a>
          <button type="button" class="chip-btn" onclick="sendBillTelegramUi(${partyId})">✈️ Send Telegram</button>
          <input id="siaPayAmtInp" type="number" step="0.01" placeholder="Paid ₹" style="width:95px;" />
          <button type="button" class="btn btn-soft" onclick="recordBillPaymentUi(${partyId})">💰 Mark Paid</button>
        </div>
      `;
    } catch (e) {
      bodyEl.innerHTML = `<p class="sub">Error: ${escHtml(e.message)}</p>`;
    }
  }
  window.viewIndividualBillUi = viewIndividualBillUi;

  async function recordBillPaymentUi(partyId) {
    const phone = getPhone();
    const amt = Number(document.getElementById('siaPayAmtInp')?.value || 0);
    if (!phone || !amt) return;
    await reqJson('/api/sia/toolbox/ledger/payment', {
      method: 'POST',
      body: JSON.stringify({ vendorPhone: phone, partyId, commodityType: _activeCommodity, amount: amt }),
    });
    await viewIndividualBillUi(partyId);
    await loadMilkFlowerWorkspaceUi();
  }
  window.recordBillPaymentUi = recordBillPaymentUi;

  async function sendBillTelegramUi(partyId) {
    const from = document.getElementById('siaCommFromInp')?.value || monthStartIso();
    const to = document.getElementById('siaCommToInp')?.value || todayIso();
    const statusEl = document.getElementById('siaVendorStatusMsg');
    try {
      const out = await reqJson(`/api/sia/toolbox/ledger/bill/${partyId}/send-telegram`, {
        method: 'POST',
        body: JSON.stringify({ from, to }),
      });
      if (statusEl) {
        statusEl.textContent = out.sent
          ? '✈️ Itemized Bill & PDF sent via Telegram!'
          : `ℹ️ ${out.error || 'Could not send via Telegram; use WhatsApp Share button.'}`;
      }
    } catch {}
  }
  window.sendBillTelegramUi = sendBillTelegramUi;

  function initSiaToolboxUi() {
    refreshSiaAiStatusBanner();
    ensureDefaultLedgerDates();
    connectCommodityLiveStream();
    if (_activeTab === 'commodity') refreshCommodityView();
  }
  window.initSiaToolboxUi = initSiaToolboxUi;
})();
