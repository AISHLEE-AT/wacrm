// ═══════════════════════════════════════════════════════════════════════════
// AISOLOGY AdmitO — School (CBSE/IB/TNSB), UG, PG, English & Abroad Center
// Bilingual Low-Literacy Friendly UI + Student/Course/College SWOT + YT Video
// ═══════════════════════════════════════════════════════════════════════════
(function () {
  let _admitoState = {
    tab: 'form', // 'form' | 'swot' | 'colleges' | 'scholarships'
    regionFilter: 'all',
    stageFilter: 'all',
    search: '',
    hubData: null,
    selectedCourseId: 'crs_11_12_pcmb',
    selectedCollegeId: '',
    swotResult: null,
    activeYtId: '',
    activeYtTitle: '',
    cutoffResult: null,
  };

  function getApiBase() {
    return window.API_BASE || window.SUPRO_API_BASE || 'https://api.aisology.win';
  }

  function escHtml(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isTamil() {
    return document.documentElement.lang === 'ta' || window.SUPRO_LANG === 'ta';
  }

  function toast(msg, isErr) {
    if (typeof window.suproToast === 'function') window.suproToast(msg, Boolean(isErr));
    else alert(msg);
  }

  async function apiReq(path, opts) {
    if (typeof window.api === 'function') return window.api(path, opts);
    const res = await fetch(`${getApiBase()}${path}`, {
      headers: { 'Content-Type': 'application/json', ...(opts?.headers || {}) },
      ...opts,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.error || 'Request failed');
    return data;
  }

  function cleanPhone() {
    const p = window.STATE?.phone || localStorage.getItem('supro_phone') || localStorage.getItem('user-phone') || '';
    return String(p).replace(/\D/g, '').slice(-10);
  }

  window.initAdmitoCenterUi = async function () {
    const root = document.getElementById('viewEduAdmito');
    if (!root) return;
    if (!_admitoState.hubData) {
      root.innerHTML = `<div class="glass-card" style="padding:20px;text-align:center;"><p class="sub">🎓 Loading AdmitO Admission &amp; SWOT Guide...</p></div>`;
    }
    try {
      const ph = cleanPhone();
      const data = await apiReq(`/api/edu/admito/hub?phone=${encodeURIComponent(ph)}`);
      _admitoState.hubData = data;
      _admitoState.swotResult = data.swot || null;
      if (!_admitoState.activeYtId && Array.isArray(data.videos) && data.videos.length) {
        const firstVid = data.videos.find((v) => v.youtube_id);
        if (firstVid) {
          _admitoState.activeYtId = firstVid.youtube_id;
          _admitoState.activeYtTitle = firstVid.title;
        }
      }
      renderAdmitoShell();
    } catch (e) {
      root.innerHTML = `<div class="glass-card" style="padding:20px;"><p class="status-note status-err">Could not load AdmitO Center: ${escHtml(e.message)}</p></div>`;
    }
  };

  window.switchAdmitoTab = function (tab) {
    _admitoState.tab = tab;
    renderAdmitoShell();
    if (tab === 'scholarships' && typeof window.loadScholarshipsCatalog === 'function') {
      loadAdmitoScholarshipsIntoPane();
    }
  };

  async function loadAdmitoScholarshipsIntoPane() {
    const box = document.getElementById('admitoScholarshipsBox');
    if (!box) return;
    try {
      const data = await apiReq('/api/student/scholarships');
      const items = data.scholarships || [];
      box.innerHTML = items.length
        ? items.map((s) => `
            <div class="list-row" style="cursor:default;padding:12px;">
              <div class="between" style="gap:8px;flex-wrap:wrap;">
                <div>
                  <strong style="color:#34d399;font-size:13.5px;">🏅 ${escHtml(isTamil() ? (s.name_ta || s.name_en) : s.name_en)}</strong>
                  <p class="sub" style="margin:3px 0 0;font-size:12px;">${escHtml(s.eligibility || '')}</p>
                </div>
                ${s.portal ? `<a href="${escHtml(s.portal)}" target="_blank" rel="noopener" class="btn btn-wa" style="padding:6px 12px;font-size:11.5px;text-decoration:none;">Apply Portal ↗</a>` : ''}
              </div>
            </div>`).join('')
        : '<p class="sub">No scholarships listed yet.</p>';
    } catch {
      box.innerHTML = '<p class="sub">Unable to load scholarships right now.</p>';
    }
  }

  function renderAdmitoShell() {
    const root = document.getElementById('viewEduAdmito');
    if (!root) return;
    const ta = isTamil();
    const t = _admitoState.tab;
    const mod = _admitoState.hubData?.module || {};

    root.innerHTML = `
      <div class="glass-card" style="padding:18px;border:1.5px solid rgba(251,191,36,0.42);">
        <div class="between" style="flex-wrap:wrap;gap:10px;">
          <div>
            <span class="ver-pill" style="background:rgba(245,158,11,0.16);color:#fcd34d;border-color:rgba(245,158,11,0.4);">🎓 ADMITO · SCHOOL, COLLEGE, SWOT &amp; ABROAD GUIDE</span>
            <h2 style="margin:6px 0 2px;font-size:20px;">${escHtml(ta ? (mod.tamil_title || 'AdmitO சேர்க்கை & SWOT வழிகாட்டி') : (mod.title || 'AdmitO — School, College, SWOT & Abroad Guide'))}</h2>
            <p class="sub" style="margin:0;font-size:12.5px;">${escHtml(ta ? 'சரியான பள்ளி (CBSE/IB), கல்லூரி (UG/PG), SWOT பகுப்பாய்வு & தனிப்பட்ட ஆலோசனை வீடியோ.' : (mod.tagline || 'Find Right School (CBSE/IB), UG/PG College, Full SWOT Analysis & Personal Counseling Videos.'))}</p>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn btn-soft" style="padding:7px 12px;font-size:12px;" onclick="switchWorkspaceTileView('edu_doubts')">🤖 ${ta ? 'SIA உதவி கேள்' : 'Ask SIA Helper'}</button>
          </div>
        </div>

        <div class="row" style="margin-top:14px;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn ${t === 'form' ? 'btn-wa' : 'btn-soft'}" style="padding:8px 14px;font-size:12.5px;" onclick="switchAdmitoTab('form')">📝 ${ta ? '1. மாணவர் விவரப் படிவம்' : '1. Student Info Form'}</button>
          <button type="button" class="btn ${t === 'swot' ? 'btn-wa' : 'btn-soft'}" style="padding:8px 14px;font-size:12.5px;" onclick="switchAdmitoTab('swot')">⚖️ ${ta ? '2. SWOT & ஆலோசனை வீடியோ' : '2. SWOT & Video Guide'}</button>
          <button type="button" class="btn ${t === 'colleges' ? 'btn-wa' : 'btn-soft'}" style="padding:8px 14px;font-size:12.5px;" onclick="switchAdmitoTab('colleges')">🏫 ${ta ? '3. பள்ளி, கல்லூரி & வெளிநாடு' : '3. Schools, Colleges & Abroad'}</button>
          <button type="button" class="btn ${t === 'scholarships' ? 'btn-wa' : 'btn-soft'}" style="padding:8px 14px;font-size:12.5px;" onclick="switchAdmitoTab('scholarships')">🏅 ${ta ? '4. அரசு கல்வி உதவித்தொகை' : '4. Free Govt Aid'}</button>
        </div>

        <div id="admitoTabBody" style="margin-top:16px;"></div>
      </div>
    `;

    const body = document.getElementById('admitoTabBody');
    if (!body) return;
    if (t === 'form') renderStudentFormTab(body);
    else if (t === 'swot') renderSwotAndVideosTab(body);
    else if (t === 'colleges') renderInstitutionsTab(body);
    else {
      body.innerHTML = '<div id="admitoScholarshipsBox"><p class="sub">Loading scholarships &amp; fee waivers...</p></div>';
      loadAdmitoScholarshipsIntoPane();
    }
  }

  function renderStudentFormTab(body) {
    const p = _admitoState.hubData?.profile || {};
    const ta = isTamil();
    body.innerHTML = `
      <div class="list-row" style="cursor:default;padding:16px;background:rgba(15,23,42,0.75);border-color:rgba(16,185,129,0.35);">
        <h3 style="margin:0 0 4px;">📝 ${ta ? 'உங்கள் முழுப் படிப்பு & சேர்க்கை விவரங்கள்' : 'Complete Student Admission Profile (Saved to Database)'}</h3>
        <p class="sub" style="margin:0 0 14px;font-size:12px;">${ta ? 'எளிய விவரங்களைப் பதிவு செய்தால் போதும் — சரியான பள்ளி, கல்லூரி, SWOT & YouTube வழிகாட்டி கிடைக்கும்.' : 'Fill these simple details once. AdmitO calculates your Personal SWOT & connects your Counselor YouTube Video.'}</p>

        <div class="bento-2" style="gap:10px;">
          <div>
            <label>${ta ? 'மாணவர் பெயர்' : 'Student Full Name'}</label>
            <input id="admFName" value="${escHtml(p.student_name || '')}" placeholder="e.g. M Deepika / Karthik" />
          </div>
          <div>
            <label>${ta ? 'தற்போதைய நிலை (Stage)' : 'Looking Admission For'}</label>
            <select id="admFStage">
              <option value="school" ${p.stage === 'school' ? 'selected' : ''}>🏫 School (LKG–Class 10: CBSE / IB / Samacheer)</option>
              <option value="plus1_plus2" ${!p.stage || p.stage === 'plus1_plus2' ? 'selected' : ''}>📘 11th / 12th (+1 / +2) &amp; After 12th Plan</option>
              <option value="ug" ${p.stage === 'ug' ? 'selected' : ''}>🎓 UG College (Engg / Medical NEET / Arts / Law / Agri)</option>
              <option value="pg" ${p.stage === 'pg' ? 'selected' : ''}>🏛️ PG After Degree (MBA / MCA / M.Tech / M.Sc / MD)</option>
              <option value="abroad" ${p.stage === 'abroad' ? 'selected' : ''}>✈️ Spoken English / IELTS &amp; Abroad Study</option>
            </select>
          </div>
          <div>
            <label>${ta ? 'தற்போதைய வகுப்பு / பட்டம்' : 'Current Class or Degree'}</label>
            <input id="admFClass" value="${escHtml(p.current_class || '')}" placeholder="e.g. 12th Std / B.Sc Final Year / Class 5" />
          </div>
          <div>
            <label>${ta ? 'பாட வாரியம் (Board)' : 'Board / University'}</label>
            <select id="admFBoard">
              <option value="TNSB" ${p.board === 'TNSB' ? 'selected' : ''}>📗 Tamil Nadu State Board (Samacheer)</option>
              <option value="CBSE" ${p.board === 'CBSE' ? 'selected' : ''}>📘 CBSE / NCERT</option>
              <option value="ICSE" ${p.board === 'ICSE' ? 'selected' : ''}>📙 ICSE / ISC</option>
              <option value="IB_IGCSE" ${p.board === 'IB_IGCSE' ? 'selected' : ''}>🌍 IB / Cambridge IGCSE International</option>
              <option value="COLLEGE" ${p.board === 'COLLEGE' ? 'selected' : ''}>🏛️ College University (UG Completed / Pursuing)</option>
            </select>
          </div>
          <div>
            <label>${ta ? 'முக்கியப் பாடப்பிரிவு' : 'Subject Group / Department'}</label>
            <input id="admFStream" value="${escHtml(p.subject_stream || '')}" placeholder="e.g. Biology-Maths / Computer Science / B.Com" />
          </div>
          <div>
            <label>${ta ? 'மதிப்பெண் (%) அல்லது CGPA' : 'Latest Marks (%) or Score'}</label>
            <input id="admFMarks" value="${escHtml(p.marks_pct || '')}" placeholder="e.g. 88% or 540/600" />
          </div>
          <div>
            <label>${ta ? 'எழுதிய நுழைவுத் தேர்வு' : 'Entrance Exam Written / Target'}</label>
            <input id="admFExam" value="${escHtml(p.entrance_exam || '')}" placeholder="NEET / JEE / TNEA / TANCET / GATE / IELTS / None" />
          </div>
          <div>
            <label>${ta ? 'நுழைவுத் தேர்வு மதிப்பெண்' : 'Entrance Score (Optional)'}</label>
            <input id="admFExamScore" value="${escHtml(p.entrance_score || '')}" placeholder="e.g. NEET 580 or TNEA 188" />
          </div>
          <div>
            <label>${ta ? 'ஆங்கிலப் புலமை நிலை' : 'English Comfort Level'}</label>
            <select id="admFEnglish">
              <option value="beginner" ${p.english_level === 'beginner' ? 'selected' : ''}>🌱 Need Basic Spoken English Help</option>
              <option value="basic_school" ${!p.english_level || p.english_level === 'basic_school' ? 'selected' : ''}>📖 School Level (Can Read, Need Speaking)</option>
              <option value="medium" ${p.english_level === 'medium' ? 'selected' : ''}>💬 Good (Comfortable in Interviews)</option>
              <option value="fluent_ielts" ${p.english_level === 'fluent_ielts' ? 'selected' : ''}>🌍 Strong / Ready for IELTS &amp; Abroad</option>
            </select>
          </div>
          <div>
            <label>${ta ? 'எங்கே படிக்க விருப்பம்?' : 'Preferred Study Location'}</label>
            <select id="admFRegion">
              <option value="tn" ${!p.preferred_region || p.preferred_region === 'tn' ? 'selected' : ''}>🏛️ Within Tamil Nadu (Home District / Chennai / CBE)</option>
              <option value="india" ${p.preferred_region === 'india' ? 'selected' : ''}>🇮🇳 Top All-India Colleges (IIT / NIT / AIIMS / DU)</option>
              <option value="abroad" ${p.preferred_region === 'abroad' ? 'selected' : ''}>✈️ Abroad (Germany Free / Singapore / UK / Canada)</option>
            </select>
          </div>
          <div>
            <label>${ta ? 'பட்ஜெட் / கட்டண விருப்பம்' : 'Fee & Budget Preference'}</label>
            <select id="admFBudget">
              <option value="govt_free" ${p.budget_band === 'govt_free' ? 'selected' : ''}>🆓 Free / Govt Merit Quota Only (₹0–₹20k/yr)</option>
              <option value="govt_aided" ${!p.budget_band || p.budget_band === 'govt_aided' ? 'selected' : ''}>💚 Govt Aided / Merit + Scholarship</option>
              <option value="private_scholarship" ${p.budget_band === 'private_scholarship' ? 'selected' : ''}>🏅 Good Private College / Edu Loan</option>
              <option value="abroad_loan" ${p.budget_band === 'abroad_loan' ? 'selected' : ''}>✈️ Study Abroad (DAAD / Blocked Account / Loan)</option>
            </select>
          </div>
          <div>
            <label>${ta ? 'மாவட்டம் & ஒதுக்கீடு' : 'District & Community Quota'}</label>
            <div class="row" style="gap:6px;">
              <input id="admFDistrict" value="${escHtml(p.district || '')}" placeholder="District" style="flex:1;" />
              <select id="admFCommunity" style="width:95px;">
                ${['OC','BC','BCM','MBC','SC','SCA','ST'].map((c) => `<option value="${c}" ${p.community === c ? 'selected' : ''}>${c}</option>`).join('')}
              </select>
            </div>
          </div>
          <div style="grid-column:1 / -1;">
            <label>${ta ? 'உங்கள் கனவுப் படிப்பு / தொழில் இலக்கு' : 'Desired Course or Career Goal'}</label>
            <input id="admFDream" value="${escHtml(p.career_dream || p.target_goal || '')}" placeholder="e.g. Govt MBBS Doctor, B.Tech AI in IIT/NIT, Good CBSE School, Germany MS..." />
          </div>
          <div style="grid-column:1 / -1;">
            <label>🎥 ${ta ? 'மாணவர் அறிமுக YouTube இணைப்பு (விரும்பினால்)' : 'Student Recorded Video YouTube Link (Optional — Uploaded on YouTube)'}</label>
            <input id="admFStudentVid" type="url" value="${escHtml(p.student_intro_video_url || '')}" placeholder="https://www.youtube.com/watch?v=... (Your YouTube video telling your goal/questions)" />
          </div>
        </div>

        <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-top:14px;">
          <label style="display:flex;align-items:center;gap:6px;margin:0;text-transform:none;font-size:12.5px;color:#e2e8f0;cursor:pointer;">
            <input id="admFFirstGrad" type="checkbox" ${p.first_graduate ? 'checked' : ''} style="width:16px;height:16px;" />
            <span>${ta ? 'முதல் பட்டதாரி (First Graduate Tuition Waiver)' : 'First Graduate in Family (Eligible for Govt Fee Waiver)'}</span>
          </label>
          <button type="button" class="btn btn-wa" style="padding:10px 20px;font-size:13px;" onclick="saveAdmitoProfileFromUi()">✅ ${ta ? 'சேமி & SWOT அறிக்கை பெறுக →' : 'Save Details & Get My SWOT Report →'}</button>
        </div>
      </div>
    `;
  }

  window.saveAdmitoProfileFromUi = async function () {
    const ph = cleanPhone();
    if (!ph) {
      toast('Please login first to save your admission dossier.', true);
      return;
    }
    const payload = {
      phone: ph,
      student_name: document.getElementById('admFName')?.value?.trim() || '',
      stage: document.getElementById('admFStage')?.value || 'plus1_plus2',
      current_class: document.getElementById('admFClass')?.value?.trim() || '',
      board: document.getElementById('admFBoard')?.value || 'TNSB',
      subject_stream: document.getElementById('admFStream')?.value?.trim() || '',
      marks_pct: document.getElementById('admFMarks')?.value?.trim() || '',
      entrance_exam: document.getElementById('admFExam')?.value?.trim() || '',
      entrance_score: document.getElementById('admFExamScore')?.value?.trim() || '',
      english_level: document.getElementById('admFEnglish')?.value || 'basic_school',
      preferred_region: document.getElementById('admFRegion')?.value || 'tn',
      budget_band: document.getElementById('admFBudget')?.value || 'govt_aided',
      district: document.getElementById('admFDistrict')?.value?.trim() || '',
      community: document.getElementById('admFCommunity')?.value || 'BC',
      career_dream: document.getElementById('admFDream')?.value?.trim() || '',
      target_goal: document.getElementById('admFDream')?.value?.trim() || '',
      student_intro_video_url: document.getElementById('admFStudentVid')?.value?.trim() || '',
      first_graduate: Boolean(document.getElementById('admFFirstGrad')?.checked),
    };
    try {
      const res = await apiReq('/api/edu/admito/profile', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      _admitoState.hubData = _admitoState.hubData || {};
      _admitoState.hubData.profile = res.profile;
      _admitoState.swotResult = res.swot;
      toast('✅ Saved to AISOLOGY Admission Database! Opening your SWOT Analysis...');
      _admitoState.tab = 'swot';
      await window.initAdmitoCenterUi();
    } catch (e) {
      toast(e.message, true);
    }
  };

  function renderSwotBlock(title, emoji, items, borderColor, bg) {
    const list = Array.isArray(items) && items.length ? items : ['Complete Student Info Form to generate exact guidance.'];
    return `
      <div class="list-row" style="cursor:default;padding:13px;border-color:${borderColor};background:${bg};">
        <strong style="font-size:13.5px;display:block;margin-bottom:6px;">${emoji} ${escHtml(title)}</strong>
        <ul style="margin:0;padding-left:18px;font-size:12.5px;line-height:1.5;color:#e2e8f0;">
          ${list.map((i) => `<li style="margin-bottom:4px;">${escHtml(i)}</li>`).join('')}
        </ul>
      </div>`;
  }

  function renderSwotAndVideosTab(body) {
    const sw = _admitoState.swotResult || {};
    const courses = _admitoState.hubData?.courses_swot || [];
    const videos = _admitoState.hubData?.videos || [];
    const ytId = _admitoState.activeYtId || '';

    body.innerHTML = `
      <div class="list-row" style="cursor:default;padding:14px;margin-bottom:14px;border-color:rgba(56,189,248,0.4);">
        <div class="between" style="flex-wrap:wrap;gap:8px;">
          <div>
            <h3 style="margin:0;">⚖️ Course + Student SWOT Check (11th, 12th, UG, PG &amp; Abroad)</h3>
            <p class="sub" style="margin:3px 0 0;font-size:12px;">Pick any stream/degree below to test how well it fits YOUR saved marks, budget &amp; English comfort.</p>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap;">
            <select id="admitoSwotCourseSel" style="min-width:210px;">
              ${courses.map((c) => `<option value="${escHtml(c.id)}" ${_admitoState.selectedCourseId === c.id ? 'selected' : ''}>${escHtml(c.title)}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-wa" style="padding:7px 14px;font-size:12px;" onclick="runAdmitoSwotUi(false)">⚡ Check SWOT</button>
            <button type="button" class="btn btn-blue" style="padding:7px 14px;font-size:12px;" onclick="runAdmitoSwotUi(true)">✨ AI Deep Check</button>
          </div>
        </div>
      </div>

      ${sw.tamil_summary ? `<div class="status-note" style="margin-bottom:12px;background:rgba(16,185,129,0.08);border-color:rgba(16,185,129,0.35);">🇮🇳 <strong>தமிழ் சுருக்கம்:</strong> ${escHtml(sw.tamil_summary)}</div>` : ''}

      <div class="bento-2" style="gap:10px;margin-bottom:14px;">
        ${renderSwotBlock('Strengths (உங்கள் பலம்)', '💪', sw.strengths, 'rgba(16,185,129,0.45)', 'rgba(16,185,129,0.07)')}
        ${renderSwotBlock('Weaknesses to Fix (சரி செய்ய வேண்டியவை)', '🌱', sw.weaknesses, 'rgba(245,158,11,0.45)', 'rgba(245,158,11,0.07)')}
        ${renderSwotBlock('Opportunities (சிறந்த வாய்ப்புகள்)', '🚀', sw.opportunities, 'rgba(56,189,248,0.45)', 'rgba(56,189,248,0.07)')}
        ${renderSwotBlock('Risks & Warnings (கவனிக்க வேண்டியவை)', '⚠️', sw.threats, 'rgba(244,63,94,0.45)', 'rgba(244,63,94,0.07)')}
      </div>

      ${sw.ai_counselor_note ? `<div class="list-row" style="cursor:default;padding:13px;margin-bottom:14px;border-color:rgba(168,85,247,0.45);"><strong>🤖 AI Counselor Advice:</strong><p style="margin:6px 0 0;font-size:12.5px;white-space:pre-line;line-height:1.5;">${escHtml(sw.ai_counselor_note)}</p></div>` : ''}

      <div class="list-row" style="cursor:default;padding:15px;border-color:rgba(56,189,248,0.4);">
        <h3 style="margin:0 0 4px;">🎥 Student Counseling Videos (Clean Educational YouTube Player)</h3>
        <p class="sub" style="margin:0 0 10px;font-size:12px;">Your recorded personal guidance videos from counselors + school, +2, UG, PG &amp; Abroad video walkthroughs.</p>
        ${ytId ? `
          <div style="border-radius:14px;overflow:hidden;border:1px solid var(--line);background:#000;aspect-ratio:16/9;max-height:360px;margin-bottom:10px;">
            <iframe src="https://www.youtube-nocookie.com/embed/${escHtml(ytId)}?rel=0&modestbranding=1" title="${escHtml(_admitoState.activeYtTitle)}" style="width:100%;height:100%;border:0;" allow="accelerometer;autoplay;clipboard-write;encrypted-media;gyroscope;picture-in-picture" allowfullscreen></iframe>
          </div>
          <p style="margin:0 0 10px;font-weight:800;font-size:13px;color:#7dd3fc;">▶ Now Playing: ${escHtml(_admitoState.activeYtTitle)}</p>
        ` : ''}
        <div style="display:grid;gap:8px;">
          ${videos.map((v) => `
            <button type="button" class="list-row" style="text-align:left;cursor:pointer;padding:10px 12px;border-color:${v.is_personal ? 'rgba(251,191,36,0.55)' : 'var(--line)'};" onclick="playAdmitoVideo('${escHtml(v.youtube_id)}','${escHtml(v.title)}')">
              <div class="between" style="gap:8px;flex-wrap:wrap;">
                <div>
                  <strong style="font-size:13px;color:${v.is_personal ? '#fcd34d' : '#fff'};">${v.is_personal ? '⭐ PERSONAL VIDEO: ' : '🎥 '}${escHtml(isTamil() && v.tamil_title ? v.tamil_title : v.title)}</strong>
                  <p class="sub" style="margin:2px 0 0;font-size:11.5px;">${escHtml(v.summary || '')}</p>
                </div>
                <span class="badge ok">Play Video ▶</span>
              </div>
            </button>`).join('')}
        </div>
      </div>
    `;
  }

  window.playAdmitoVideo = function (ytId, title) {
    _admitoState.activeYtId = ytId;
    _admitoState.activeYtTitle = title;
    renderAdmitoShell();
  };

  window.runAdmitoSwotUi = async function (useAi) {
    const crsId = document.getElementById('admitoSwotCourseSel')?.value || _admitoState.selectedCourseId;
    _admitoState.selectedCourseId = crsId;
    try {
      const res = await apiReq('/api/edu/admito/swot', {
        method: 'POST',
        body: JSON.stringify({
          phone: cleanPhone(),
          target_course_id: crsId,
          target_college_id: _admitoState.selectedCollegeId,
          use_ai: Boolean(useAi),
        }),
      });
      _admitoState.swotResult = res.swot;
      toast(useAi ? '✨ AI + Student SWOT Updated!' : '⚖️ SWOT Updated!');
      renderAdmitoShell();
    } catch (e) {
      toast(e.message, true);
    }
  };

  function renderInstitutionsTab(body) {
    const list = _admitoState.hubData?.all_institutions || [];
    const ta = isTamil();
    const q = _admitoState.search.toLowerCase();
    const st = _admitoState.stageFilter;
    const reg = _admitoState.regionFilter;

    const filtered = list.filter((item) => {
      if (st !== 'all' && item.stage !== st) return false;
      if (reg !== 'all' && item.region !== reg) return false;
      if (q && !`${item.name} ${item.tamil_name} ${item.city} ${item.board} ${item.fees_band}`.toLowerCase().includes(q)) return false;
      return true;
    });

    body.innerHTML = `
      <div class="list-row" style="cursor:default;padding:13px;margin-bottom:12px;border-color:rgba(16,185,129,0.38);">
        <strong style="font-size:13px;display:block;margin-bottom:6px;">🎯 ${ta ? 'விரைவு மதிப்பெண் கட்-ஆஃப் சரிபார்ப்பு' : 'Quick Cutoff & Seat Eligibility Check (TNEA / NEET / TNPSC)'}</strong>
        <div class="row" style="gap:6px;flex-wrap:wrap;">
          <select id="admCutStream" style="width:165px;">
            <option value="tnea">TNEA Engg (/200)</option>
            <option value="neet">NEET Medical (/720)</option>
            <option value="tnpsc">TNPSC / Competitive</option>
          </select>
          <input id="admCutScore" type="number" placeholder="Your Marks / Cutoff" style="width:155px;" />
          <select id="admCutComm" style="width:90px;">
            ${['OC','BC','BCM','MBC','SC','SCA','ST'].map((c) => `<option value="${c}">${c}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-wa" style="padding:7px 14px;font-size:12px;" onclick="checkAdmitoCutoffUi()">Check Seat Band →</button>
        </div>
        ${_admitoState.cutoffResult ? `<div class="status-note" style="margin-top:8px;">✅ <strong>${escHtml(_admitoState.cutoffResult.exam || '')}:</strong> ${escHtml(_admitoState.cutoffResult.band_recommendation || '')}</div>` : ''}
      </div>

      <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:10px;">
        <input id="admInstSearchInp" value="${escHtml(_admitoState.search)}" placeholder="🔍 Search Schools (CBSE, IB, JNV), AIIMS, IIT, NIT, Law, Germany..." style="flex:2;min-width:220px;" oninput="filterAdmitoInstitutions()" />
        <select id="admInstStageSel" style="width:185px;" onchange="filterAdmitoInstitutions()">
          <option value="all" ${st === 'all' ? 'selected' : ''}>🌐 All Levels (School → Abroad)</option>
          <option value="school" ${st === 'school' ? 'selected' : ''}>🏫 Schools (Samacheer/CBSE/IB)</option>
          <option value="ug" ${st === 'ug' ? 'selected' : ''}>🎓 UG Colleges (Med/Engg/Arts)</option>
          <option value="pg" ${st === 'pg' ? 'selected' : ''}>🏛️ PG (MBA/MCA/M.Tech/MD)</option>
          <option value="english" ${st === 'english' ? 'selected' : ''}>💬 English &amp; IELTS Bridge</option>
          <option value="abroad" ${st === 'abroad' ? 'selected' : ''}>✈️ Abroad Study Options</option>
        </select>
        <select id="admInstRegSel" style="width:155px;" onchange="filterAdmitoInstitutions()">
          <option value="all" ${reg === 'all' ? 'selected' : ''}>All Locations</option>
          <option value="tn" ${reg === 'tn' ? 'selected' : ''}>🏛️ Tamil Nadu</option>
          <option value="india" ${reg === 'india' ? 'selected' : ''}>🇮🇳 All India</option>
          <option value="abroad" ${reg === 'abroad' ? 'selected' : ''}>🌍 Abroad</option>
        </select>
      </div>

      <div style="display:grid;gap:10px;">
        ${filtered.length ? filtered.map((col) => `
          <div class="list-row" style="cursor:default;padding:14px;">
            <div class="between" style="gap:8px;flex-wrap:wrap;">
              <div>
                <span class="badge info" style="font-size:10px;">${escHtml(col.board)}</span>
                <span class="badge amber" style="font-size:10px;">${escHtml(col.region.toUpperCase())}</span>
                <h4 style="margin:5px 0 2px;font-size:14.5px;">${escHtml(ta && col.tamil_name ? col.tamil_name : col.name)}</h4>
                <p class="sub" style="margin:0;font-size:12px;">📍 ${escHtml(col.city)} · 💰 ${escHtml(col.fees_band)}</p>
                <p class="sub" style="margin:3px 0 0;font-size:11.5px;color:#7dd3fc;">🎯 ${escHtml(col.cutoff_or_eligibility)}</p>
              </div>
              <div class="row" style="gap:6px;flex-wrap:wrap;">
                <button type="button" class="btn btn-soft" style="padding:6px 11px;font-size:11.5px;" onclick="compareCollegeSwotUi('${escHtml(col.id)}')">⚖️ College SWOT</button>
                <a href="${escHtml(col.portal_url)}" target="_blank" rel="noopener" class="btn btn-wa" style="padding:6px 11px;font-size:11.5px;text-decoration:none;">Official Portal ↗</a>
              </div>
            </div>
            <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line);font-size:12px;color:#cbd5e1;">
              <strong style="color:#34d399;">💪 Good:</strong> ${escHtml(col.swot?.s?.[0] || '')}<br/>
              <strong style="color:#fca5a5;">⚠️ Watch out:</strong> ${escHtml(col.swot?.t?.[0] || col.swot?.w?.[0] || '')}
            </div>
          </div>`).join('') : '<p class="sub">No colleges matched that filter — switch filter back to All Levels.</p>'}
      </div>
    `;
  }

  window.filterAdmitoInstitutions = function () {
    _admitoState.search = document.getElementById('admInstSearchInp')?.value || '';
    _admitoState.stageFilter = document.getElementById('admInstStageSel')?.value || 'all';
    _admitoState.regionFilter = document.getElementById('admInstRegSel')?.value || 'all';
    renderAdmitoShell();
  };

  window.checkAdmitoCutoffUi = async function () {
    const stream = document.getElementById('admCutStream')?.value || 'tnea';
    const score = Number(document.getElementById('admCutScore')?.value || 0);
    const community = document.getElementById('admCutComm')?.value || 'BC';
    if (!score) {
      toast('Enter your mark or score first.', true);
      return;
    }
    try {
      const res = await apiReq('/api/edu/admito/cutoff', {
        method: 'POST',
        body: JSON.stringify({ stream, score, community }),
      });
      _admitoState.cutoffResult = res.evaluation || res;
      renderAdmitoShell();
    } catch (e) {
      toast(e.message, true);
    }
  };

  window.compareCollegeSwotUi = async function (colId) {
    _admitoState.selectedCollegeId = colId;
    _admitoState.tab = 'swot';
    await window.runAdmitoSwotUi(false);
  };

  // ── ADMIN CRM: STUDENT DOSSIERS & YOUTUBE COUNSELING VIDEO ATTACH ───────────
  window.loadAdminAdmitoDossiers = async function () {
    const box = document.getElementById('admAdmitoDossiersBox');
    if (!box) return;
    const ap = cleanPhone();
    try {
      const res = await apiReq(`/api/edu/admito/admin/students?admin_phone=${encodeURIComponent(ap)}&limit=40`);
      const rows = res.students || [];
      if (!rows.length) {
        box.innerHTML = '<p class="sub">No student admission dossiers saved yet. Students fill this inside AdmitO → 1. Student Info Form.</p>';
        return;
      }
      box.innerHTML = rows.map((r) => `
        <div class="list-row" style="cursor:default;padding:12px;margin-bottom:8px;">
          <div class="between" style="gap:8px;flex-wrap:wrap;">
            <div>
              <strong>${escHtml(r.student_name || 'Student')} <span style="color:#34d399;">@${escHtml(r.user_phone)}</span></strong>
              <p class="sub" style="margin:2px 0;font-size:11.5px;">Stage: ${escHtml(r.stage)} · Board: ${escHtml(r.board)} · Marks: ${escHtml(r.marks_pct || '-')} · Goal: ${escHtml(r.career_dream || r.target_goal || '-')}</p>
            </div>
            <div class="row" style="gap:6px;flex-wrap:wrap;">
              <input id="admVidInp_${escHtml(r.user_phone)}" type="url" value="${escHtml(r.counselor_video_url || '')}" placeholder="YouTube counseling link..." style="width:210px;font-size:11.5px;" />
              <button type="button" class="btn btn-wa" style="padding:5px 10px;font-size:11px;" onclick="attachAdminAdmitoVideoUi('${escHtml(r.user_phone)}')">🎥 Attach Video</button>
            </div>
          </div>
        </div>`).join('');
    } catch (e) {
      box.innerHTML = `<p class="sub">${escHtml(e.message)}</p>`;
    }
  };

  window.attachAdminAdmitoVideoUi = async function (targetPhone) {
    const inp = document.getElementById(`admVidInp_${targetPhone}`);
    const ytUrl = inp?.value?.trim() || document.getElementById('admGlobalAdmitoVidUrl')?.value?.trim() || '';
    if (!ytUrl) {
      toast('Enter a YouTube counseling link first.', true);
      return;
    }
    try {
      await apiReq('/api/edu/admito/admin/video', {
        method: 'POST',
        body: JSON.stringify({
          admin_phone: cleanPhone(),
          target_phone: targetPhone,
          youtube_url: ytUrl,
          title: 'Personal Admission SWOT Counseling Video',
        }),
      });
      toast(`✅ Attached YouTube counseling video to @${targetPhone}!`);
      window.loadAdminAdmitoDossiers?.();
    } catch (e) {
      toast(e.message, true);
    }
  };
})();
