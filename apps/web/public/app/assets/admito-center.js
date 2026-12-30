// ═══════════════════════════════════════════════════════════════════════════
// AISOLOGY AdmitO — Complete India & Tamil Nadu Courses, Specializations,
// Qualifications, Features, Hyperlinks, Best Schools/Colleges/PG & SWOT Guide
// ═══════════════════════════════════════════════════════════════════════════
(function () {
  let _admitoState = {
    tab: 'courses', // 'form' | 'courses' | 'colleges' | 'swot' | 'scholarships'
    courseCategoryFilter: 'all',
    courseSearch: '',
    categoryFilter: 'all',
    regionFilter: 'all',
    stageFilter: 'all',
    search: '',
    linkedCourseId: '',
    linkedCollegeIds: null, // array of IDs when user clicks "View Matching Colleges" from a course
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

  function renderExternalLinksRow(links, fallbackUrl) {
    const list = Array.isArray(links) && links.length
      ? links
      : (fallbackUrl ? [{ label: 'Official Portal', url: fallbackUrl }] : []);
    if (!list.length) return '';
    return `
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:8px;">
        ${list.map((lnk) => `
          <a href="${escHtml(lnk.url)}" target="_blank" rel="noopener noreferrer"
             class="chip-btn" style="text-decoration:none;font-size:11px;padding:4px 10px;border-color:rgba(56,189,248,0.45);color:#7dd3fc;background:rgba(56,189,248,0.08);">
            🔗 ${escHtml(lnk.label)} ↗
          </a>`).join('')}
      </div>`;
  }

  window.initAdmitoCenterUi = async function () {
    const root = document.getElementById('viewEduAdmito');
    if (!root) return;
    if (!_admitoState.hubData) {
      root.innerHTML = `<div class="glass-card" style="padding:20px;text-align:center;"><p class="sub">🎓 Loading AdmitO Complete Courses, Colleges &amp; SWOT Guide...</p></div>`;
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
    if (tab === 'scholarships') {
      loadAdmitoScholarshipsIntoPane();
    }
  };

  window.openCourseRelatedColleges = function (courseId) {
    const courses = _admitoState.hubData?.courses_swot || [];
    const crs = courses.find((c) => c.id === courseId);
    _admitoState.selectedCourseId = courseId;
    _admitoState.linkedCourseId = courseId;
    _admitoState.linkedCollegeIds = Array.isArray(crs?.related_college_ids) ? crs.related_college_ids : null;
    _admitoState.categoryFilter = crs?.category || 'all';
    _admitoState.stageFilter = 'all';
    _admitoState.regionFilter = 'all';
    _admitoState.search = '';
    _admitoState.tab = 'colleges';
    renderAdmitoShell();
  };

  window.clearLinkedCourseFilter = function () {
    _admitoState.linkedCourseId = '';
    _admitoState.linkedCollegeIds = null;
    _admitoState.categoryFilter = 'all';
    renderAdmitoShell();
  };

  window.openCourseSwotCheck = async function (courseId) {
    _admitoState.selectedCourseId = courseId;
    _admitoState.tab = 'swot';
    await window.runAdmitoSwotUi(false);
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
                ${s.portal ? `<a href="${escHtml(s.portal)}" target="_blank" rel="noopener noreferrer" class="btn btn-wa" style="padding:6px 12px;font-size:11.5px;text-decoration:none;">Apply Portal ↗</a>` : ''}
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
    const totalCourses = (_admitoState.hubData?.courses_swot || []).length;
    const totalInst = (_admitoState.hubData?.all_institutions || []).length;

    root.innerHTML = `
      <div class="glass-card" style="padding:18px;border:1.5px solid rgba(251,191,36,0.42);">
        <div class="ais-hero-banner" style="background:linear-gradient(135deg,rgba(245,158,11,0.14),rgba(15,23,42,0.94));border-color:rgba(251,191,36,0.4);margin-bottom:14px;">
          <img src="/assets/visuals/vis_admito_pathways.jpg" alt="AdmitO Career and Admissions Compass" width="768" height="432" loading="lazy" />
          <div>
            <span class="ver-pill" style="background:rgba(245,158,11,0.16);color:#fcd34d;border-color:rgba(245,158,11,0.4);">🎓 ADMITO · ${totalCourses} COURSES · ${totalInst} SCHOOLS &amp; COLLEGES · TN &amp; INDIA</span>
            <h2 style="margin:6px 0 3px;font-size:19px;">${escHtml(ta ? (mod.tamil_title || 'AdmitO சேர்க்கை & படிப்புகள் வழிகாட்டி') : (mod.title || 'AdmitO — Complete Courses, Specializations, Schools & Colleges Guide'))}</h2>
            <p class="sub" style="margin:0;font-size:12px;">${escHtml(ta ? 'பள்ளி (CBSE/IB), ITI, டிப்ளமோ, CA, Law, திரைப்படம், பேஷன், UG/PG & வெளிநாடு — தகுதி, சிறப்பம்சம் & நேரடி இணைப்புகள்.' : 'Visual Compass: Schools (CBSE/IB/Samacheer/JNV), ITI, Diploma, CA/CMA/CS, Law, Filmography, Fashion, Medical, Engg, PG & Abroad with official links.')}</p>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap;grid-column:1 / -1;justify-content:flex-end;">
            <button type="button" class="btn btn-soft" style="padding:7px 12px;font-size:12px;" onclick="switchWorkspaceTileView('edu_doubts')">🤖 ${ta ? 'SIA உதவி கேள்' : 'Ask SIA Helper'}</button>
          </div>
        </div>

        <div class="row" style="margin-top:14px;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn ${t === 'courses' ? 'btn-wa' : 'btn-soft'}" style="padding:8px 13px;font-size:12px;" onclick="switchAdmitoTab('courses')">📚 ${ta ? '1. அனைத்துப் படிப்புகள் & தகுதி' : `1. All Courses & Features (${totalCourses})`}</button>
          <button type="button" class="btn ${t === 'colleges' ? 'btn-wa' : 'btn-soft'}" style="padding:8px 13px;font-size:12px;" onclick="switchAdmitoTab('colleges')">🏫 ${ta ? '2. சிறந்த பள்ளிகள் & கல்லூரிகள்' : `2. Best Schools & Colleges (${totalInst})`}</button>
          <button type="button" class="btn ${t === 'form' ? 'btn-wa' : 'btn-soft'}" style="padding:8px 13px;font-size:12px;" onclick="switchAdmitoTab('form')">📝 ${ta ? '3. மாணவர் விவரப் படிவம்' : '3. Student Info Form'}</button>
          <button type="button" class="btn ${t === 'swot' ? 'btn-wa' : 'btn-soft'}" style="padding:8px 13px;font-size:12px;" onclick="switchAdmitoTab('swot')">⚖️ ${ta ? '4. SWOT & ஆலோசனை வீடியோ' : '4. SWOT & Video Guide'}</button>
          <button type="button" class="btn ${t === 'scholarships' ? 'btn-wa' : 'btn-soft'}" style="padding:8px 13px;font-size:12px;" onclick="switchAdmitoTab('scholarships')">🏅 ${ta ? '5. அரசு கல்வி உதவி' : '5. Free Govt Aid'}</button>
        </div>

        <div id="admitoTabBody" style="margin-top:16px;"></div>
      </div>
    `;

    const body = document.getElementById('admitoTabBody');
    if (!body) return;
    if (t === 'courses') renderCoursesCatalogTab(body);
    else if (t === 'colleges') renderInstitutionsTab(body);
    else if (t === 'form') renderStudentFormTab(body);
    else if (t === 'swot') renderSwotAndVideosTab(body);
    else {
      body.innerHTML = '<div id="admitoScholarshipsBox"><p class="sub">Loading scholarships &amp; fee waivers...</p></div>';
      loadAdmitoScholarshipsIntoPane();
    }
  }

  // ── TAB 1: COMPLETE COURSES, QUALIFICATIONS, FEATURES & RELATED COLLEGES ────
  function renderCoursesCatalogTab(body) {
    const courses = _admitoState.hubData?.courses_swot || [];
    const cats = _admitoState.hubData?.categories || [];
    const ta = isTamil();
    const catF = _admitoState.courseCategoryFilter;
    const q = _admitoState.courseSearch.toLowerCase();

    const filtered = courses.filter((c) => {
      if (catF !== 'all' && c.category !== catF) return false;
      if (q) {
        const hay = `${c.title} ${c.tamil_title} ${c.qualification} ${c.exams} ${c.career_outcomes} ${(c.features || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    body.innerHTML = `
      <div class="list-row" style="cursor:default;padding:13px;margin-bottom:12px;border-color:rgba(16,185,129,0.35);">
        <div class="row" style="gap:8px;flex-wrap:wrap;">
          <input id="admCrsSearchInp" value="${escHtml(_admitoState.courseSearch)}"
                 placeholder="🔍 Search Courses: CA, Law, Filmography, Fashion, ITI, Diploma, MBBS, AI, Pilot, MBA..."
                 style="flex:2;min-width:230px;" oninput="filterAdmitoCourses(false)" />
          <select id="admCrsCatSel" style="min-width:210px;" onchange="filterAdmitoCourses(true)">
            ${cats.map((ct) => `<option value="${escHtml(ct.id)}" ${catF === ct.id ? 'selected' : ''}>${escHtml(ta && ct.tamil_label ? ct.tamil_label : ct.label)}</option>`).join('')}
          </select>
        </div>
        <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:10px;">
          ${cats.map((ct) => `
            <button type="button" class="chip-btn ${catF === ct.id ? 'active' : ''}" style="font-size:11px;padding:5px 10px;"
                    onclick="setAdmitoCourseCat('${escHtml(ct.id)}')">
              ${escHtml(ta && ct.tamil_label ? ct.tamil_label : ct.label)}
            </button>`).join('')}
        </div>
      </div>

      <div id="admCoursesCardsWrap" style="display:grid;gap:12px;">
        ${renderCourseCardsHtml(filtered, ta)}
      </div>
    `;
  }

  function renderCourseCardsHtml(filtered, ta) {
    if (!filtered.length) {
      return '<p class="sub">No courses matched that search — try clearing search or choosing All Tracks.</p>';
    }
    return filtered.map((c) => {
      const feats = Array.isArray(c.features) ? c.features : [];
      const relCols = Array.isArray(c.related_colleges) ? c.related_colleges : [];
      return `
        <div class="list-row" style="cursor:default;padding:15px;border-color:rgba(16,185,129,0.28);background:rgba(13,21,38,0.86);">
          <div class="between" style="gap:8px;flex-wrap:wrap;align-items:flex-start;">
            <div style="flex:1;min-width:250px;">
              <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:5px;">
                <span class="badge ok" style="font-size:10px;">${escHtml(String(c.category || c.stage || '').toUpperCase().replace('_', ' '))}</span>
                <span class="badge info" style="font-size:10px;">⏳ ${escHtml(c.fees_or_duration || '')}</span>
                <span class="badge amber" style="font-size:10px;">🌐 ${escHtml(String(c.region || 'INDIA & TN').toUpperCase())}</span>
              </div>
              <h3 style="margin:2px 0 4px;font-size:15.5px;color:#fff;">${escHtml(ta && c.tamil_title ? c.tamil_title : c.title)}</h3>
              ${ta && c.title ? `<p class="sub" style="margin:0 0 6px;font-size:11.5px;">${escHtml(c.title)}</p>` : ''}
            </div>
            <div class="row" style="gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-wa" style="padding:6px 12px;font-size:11.5px;" onclick="openCourseRelatedColleges('${escHtml(c.id)}')">🏫 Related Colleges (${relCols.length}) →</button>
              <button type="button" class="btn btn-soft" style="padding:6px 12px;font-size:11.5px;" onclick="openCourseSwotCheck('${escHtml(c.id)}')">⚖️ Check SWOT</button>
            </div>
          </div>

          <div class="bento-2" style="gap:8px;margin-top:8px;font-size:12px;">
            <div style="padding:8px 10px;border-radius:10px;background:rgba(16,185,129,0.08);border:1px solid rgba(16,185,129,0.25);">
              <strong style="color:#34d399;">🎓 Qualification Needed:</strong><br/>
              <span style="color:#e2e8f0;">${escHtml(c.qualification || '10th / 12th / UG Merit')}</span>
            </div>
            <div style="padding:8px 10px;border-radius:10px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.25);">
              <strong style="color:#7dd3fc;">🎯 Admission &amp; Exams:</strong><br/>
              <span style="color:#e2e8f0;">${escHtml(c.exams || 'Direct Merit / Entrance')}</span>
            </div>
          </div>

          ${c.career_outcomes ? `<p style="margin:8px 0 4px;font-size:12px;color:#fcd34d;"><strong>💼 Careers &amp; Outcome:</strong> <span style="color:#f1f5f9;">${escHtml(c.career_outcomes)}</span></p>` : ''}

          ${feats.length ? `
            <div style="margin-top:6px;">
              <strong style="font-size:11.5px;color:#cbd5e1;">✨ Key Course Features &amp; Highlights:</strong>
              <ul style="margin:4px 0 0;padding-left:18px;font-size:12px;color:#cbd5e1;line-height:1.45;">
                ${feats.map((f) => `<li style="margin-bottom:2px;">${escHtml(f)}</li>`).join('')}
              </ul>
            </div>` : ''}

          ${relCols.length ? `
            <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line);">
              <strong style="font-size:11.5px;color:#a7f3d0;">🏛️ Top Related Schools / Colleges / Institutes:</strong>
              <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:5px;">
                ${relCols.map((rc) => `
                  <a href="${escHtml(rc.portal_url)}" target="_blank" rel="noopener noreferrer"
                     style="display:inline-flex;align-items:center;gap:4px;padding:4px 9px;border-radius:999px;font-size:11px;text-decoration:none;background:rgba(16,185,129,0.12);border:1px solid rgba(16,185,129,0.35);color:#6ee7b7;">
                    🏫 ${escHtml(rc.name)} ↗
                  </a>`).join('')}
              </div>
            </div>` : ''}

          ${renderExternalLinksRow(c.links, '')}
        </div>`;
    }).join('');
  }

  window.setAdmitoCourseCat = function (catId) {
    _admitoState.courseCategoryFilter = catId;
    renderAdmitoShell();
  };

  window.filterAdmitoCourses = function (reRenderAll) {
    _admitoState.courseSearch = document.getElementById('admCrsSearchInp')?.value || '';
    if (reRenderAll) {
      _admitoState.courseCategoryFilter = document.getElementById('admCrsCatSel')?.value || 'all';
      renderAdmitoShell();
      return;
    }
    const wrap = document.getElementById('admCoursesCardsWrap');
    if (!wrap) return;
    const courses = _admitoState.hubData?.courses_swot || [];
    const catF = _admitoState.courseCategoryFilter;
    const q = _admitoState.courseSearch.toLowerCase();
    const filtered = courses.filter((c) => {
      if (catF !== 'all' && c.category !== catF) return false;
      if (q) {
        const hay = `${c.title} ${c.tamil_title} ${c.qualification} ${c.exams} ${c.career_outcomes} ${(c.features || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    wrap.innerHTML = renderCourseCardsHtml(filtered, isTamil());
  };

  // ── TAB 3: STUDENT ADMISSION PROFILE FORM ───────────────────────────────────
  function renderStudentFormTab(body) {
    const p = _admitoState.hubData?.profile || {};
    const ta = isTamil();
    body.innerHTML = `
      <div class="list-row" style="cursor:default;padding:16px;background:rgba(15,23,42,0.75);border-color:rgba(16,185,129,0.35);">
        <h3 style="margin:0 0 4px;">📝 ${ta ? 'உங்கள் முழுப் படிப்பு & சேர்க்கை விவரங்கள்' : 'Complete Student Admission Profile (Saved to Database)'}</h3>
        <p class="sub" style="margin:0 0 14px;font-size:12px;">${ta ? 'எளிய விவரங்களைப் பதிவு செய்தால் போதும் — சரியான பள்ளி, கல்லூரி, SWOT & YouTube வழிகாட்டி கிடைக்கும்.' : 'Fill these simple details once. AdmitO calculates your Personal SWOT & matches courses, colleges & counseling videos.'}</p>

        <div class="bento-2" style="gap:10px;">
          <div>
            <label>${ta ? 'மாணவர் பெயர்' : 'Student Full Name'}</label>
            <input id="admFName" value="${escHtml(p.student_name || '')}" placeholder="e.g. M Deepika / Karthik" />
          </div>
          <div>
            <label>${ta ? 'தற்போதைய நிலை (Stage)' : 'Looking Admission For'}</label>
            <select id="admFStage">
              <option value="school" ${p.stage === 'school' ? 'selected' : ''}>🏫 School (LKG–Class 10: CBSE / IB / Samacheer / Sainik)</option>
              <option value="iti" ${p.stage === 'iti' ? 'selected' : ''}>🔧 ITI &amp; Industrial Skill Trades (8th / 10th Pass)</option>
              <option value="diploma" ${p.stage === 'diploma' ? 'selected' : ''}>🛠️ Polytechnic &amp; Paramedical Diploma (10th / 12th)</option>
              <option value="plus1_plus2" ${!p.stage || p.stage === 'plus1_plus2' ? 'selected' : ''}>📘 11th / 12th (+1 / +2) &amp; Stream Selection</option>
              <option value="ug" ${p.stage === 'ug' ? 'selected' : ''}>🎓 UG / Specialization (Engg / Medical / CA / Law / Film / Fashion)</option>
              <option value="pg" ${p.stage === 'pg' ? 'selected' : ''}>🏛️ Best PG Colleges (MBA / MCA / M.Tech / M.Sc / MD / LLM)</option>
              <option value="abroad" ${p.stage === 'abroad' ? 'selected' : ''}>✈️ Spoken English / IELTS &amp; Abroad Study</option>
            </select>
          </div>
          <div>
            <label>${ta ? 'தற்போதைய வகுப்பு / பட்டம்' : 'Current Class or Degree'}</label>
            <input id="admFClass" value="${escHtml(p.current_class || '')}" placeholder="e.g. 10th / 12th Std / B.Com Final Year" />
          </div>
          <div>
            <label>${ta ? 'பாட வாரியம் (Board)' : 'Board / University'}</label>
            <select id="admFBoard">
              <option value="TNSB" ${p.board === 'TNSB' ? 'selected' : ''}>📗 Tamil Nadu State Board (Samacheer)</option>
              <option value="CBSE" ${p.board === 'CBSE' ? 'selected' : ''}>📘 CBSE / NCERT</option>
              <option value="ICSE" ${p.board === 'ICSE' ? 'selected' : ''}>📙 ICSE / ISC</option>
              <option value="IB_IGCSE" ${p.board === 'IB_IGCSE' ? 'selected' : ''}>🌍 IB / Cambridge IGCSE International</option>
              <option value="COLLEGE" ${p.board === 'COLLEGE' ? 'selected' : ''}>🏛️ College University / Diploma / ITI</option>
            </select>
          </div>
          <div>
            <label>${ta ? 'முக்கியப் பாடப்பிரிவு' : 'Subject Group / Department'}</label>
            <input id="admFStream" value="${escHtml(p.subject_stream || '')}" placeholder="e.g. Bio-Maths / CS / Commerce / Diploma Mech" />
          </div>
          <div>
            <label>${ta ? 'மதிப்பெண் (%) அல்லது CGPA' : 'Latest Marks (%) or Score'}</label>
            <input id="admFMarks" value="${escHtml(p.marks_pct || '')}" placeholder="e.g. 88% or 540/600" />
          </div>
          <div>
            <label>${ta ? 'எழுதிய நுழைவுத் தேர்வு' : 'Entrance Exam Written / Target'}</label>
            <input id="admFExam" value="${escHtml(p.entrance_exam || '')}" placeholder="NEET / JEE / TNEA / CLAT / CA / NIFT / GATE / CAT / IELTS" />
          </div>
          <div>
            <label>${ta ? 'நுழைவுத் தேர்வு மதிப்பெண்' : 'Entrance Score (Optional)'}</label>
            <input id="admFExamScore" value="${escHtml(p.entrance_score || '')}" placeholder="e.g. NEET 580 or TNEA 188 or CAT 94" />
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
              <option value="india" ${p.preferred_region === 'india' ? 'selected' : ''}>🇮🇳 Top All-India Colleges (IIT / NLU / NIFT / FTII / AIIMS)</option>
              <option value="abroad" ${p.preferred_region === 'abroad' ? 'selected' : ''}>✈️ Abroad (Germany Free / Singapore / UK / Canada)</option>
            </select>
          </div>
          <div>
            <label>${ta ? 'பட்ஜெட் / கட்டண விருப்பம்' : 'Fee & Budget Preference'}</label>
            <select id="admFBudget">
              <option value="govt_free" ${p.budget_band === 'govt_free' ? 'selected' : ''}>🆓 Free / Govt Merit Quota Only (₹0–₹20k/yr)</option>
              <option value="govt_aided" ${!p.budget_band || p.budget_band === 'govt_aided' ? 'selected' : ''}>💚 Govt Aided / Merit + Scholarship</option>
              <option value="private_scholarship" ${p.budget_band === 'private_scholarship' ? 'selected' : ''}>🏅 Top Private / Edu Loan</option>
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
            <input id="admFDream" value="${escHtml(p.career_dream || p.target_goal || '')}" placeholder="e.g. CA, NLU Law, NIFT Fashion, FTII Film, ITI Electrician, Govt MBBS, IIM MBA..." />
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

  // ── TAB 4: SWOT ANALYSIS & COUNSELING VIDEO GUIDE ───────────────────────────
  function renderSwotAndVideosTab(body) {
    const sw = _admitoState.swotResult || {};
    const courses = _admitoState.hubData?.courses_swot || [];
    const videos = _admitoState.hubData?.videos || [];
    const ytId = _admitoState.activeYtId || '';
    const activeCourse = courses.find((c) => c.id === _admitoState.selectedCourseId);

    body.innerHTML = `
      <div class="list-row" style="cursor:default;padding:14px;margin-bottom:14px;border-color:rgba(56,189,248,0.4);">
        <div class="between" style="flex-wrap:wrap;gap:8px;">
          <div>
            <h3 style="margin:0;">⚖️ Course + Student SWOT Check (All Tracks &amp; Specializations)</h3>
            <p class="sub" style="margin:3px 0 0;font-size:12px;">Pick ANY course (School, ITI, Diploma, CA, Law, Film, Fashion, Medical, Engg, PG, Abroad) to check your exact fit.</p>
          </div>
          <div class="row" style="gap:6px;flex-wrap:wrap;">
            <select id="admitoSwotCourseSel" style="min-width:240px;max-width:420px;">
              ${courses.map((c) => `<option value="${escHtml(c.id)}" ${_admitoState.selectedCourseId === c.id ? 'selected' : ''}>${escHtml(c.title)}</option>`).join('')}
            </select>
            <button type="button" class="btn btn-wa" style="padding:7px 14px;font-size:12px;" onclick="runAdmitoSwotUi(false)">⚡ Check SWOT</button>
            <button type="button" class="btn btn-blue" style="padding:7px 14px;font-size:12px;" onclick="runAdmitoSwotUi(true)">✨ AI Deep Check</button>
          </div>
        </div>
        ${activeCourse ? `
          <div style="margin-top:10px;padding-top:10px;border-top:1px solid var(--line);font-size:12px;">
            <strong>🎓 Qualification:</strong> ${escHtml(activeCourse.qualification || '')} &nbsp;·&nbsp;
            <strong>⏳ Duration/Fees:</strong> ${escHtml(activeCourse.fees_or_duration || '')}
            ${renderExternalLinksRow(activeCourse.links, '')}
          </div>` : ''}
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
        <p class="sub" style="margin:0 0 10px;font-size:12px;">Your recorded personal guidance videos from counselors + school, ITI/Diploma, UG, PG &amp; Abroad walkthroughs.</p>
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

  // ── TAB 2: BEST SCHOOLS, ITI, DIPLOMA, COLLEGES & PG DIRECTORY ──────────────
  function renderInstitutionsTab(body) {
    const list = _admitoState.hubData?.all_institutions || [];
    const cats = _admitoState.hubData?.categories || [];
    const ta = isTamil();
    const q = _admitoState.search.toLowerCase();
    const cat = _admitoState.categoryFilter;
    const reg = _admitoState.regionFilter;
    const linkedIds = _admitoState.linkedCollegeIds;

    const filtered = list.filter((item) => {
      if (Array.isArray(linkedIds) && linkedIds.length > 0 && linkedIds.includes(item.id)) {
        // Explicit course-linked college match stays visible if search also matches
      } else {
        if (cat !== 'all' && item.category !== cat) return false;
      }
      if (reg !== 'all' && item.region !== reg) return false;
      if (q) {
        const hay = `${item.name} ${item.tamil_name} ${item.city} ${item.board} ${item.fees_band} ${item.qualification_required || ''} ${(item.courses_offered || []).join(' ')} ${(item.features || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    body.innerHTML = `
      <div class="list-row" style="cursor:default;padding:13px;margin-bottom:12px;border-color:rgba(16,185,129,0.38);">
        <strong style="font-size:13px;display:block;margin-bottom:6px;">🎯 ${ta ? 'விரைவு மதிப்பெண் & கட்-ஆஃப் சரிபார்ப்பு' : 'Quick Cutoff & Seat Eligibility Check (TNEA / NEET / CLAT / CAT / TANCET / GATE / NIFT / Diploma)'}</strong>
        <div class="row" style="gap:6px;flex-wrap:wrap;">
          <select id="admCutStream" style="width:190px;">
            <option value="tnea">TNEA Engg (/200)</option>
            <option value="neet">NEET Medical (/720)</option>
            <option value="clat">CLAT Law (/120)</option>
            <option value="cat">IIM CAT MBA (%ile)</option>
            <option value="tancet">TANCET MBA/MCA (%ile)</option>
            <option value="gate">GATE PG M.Tech (/100)</option>
            <option value="nift">NIFT / NID Design (/100)</option>
            <option value="diploma">10th Polytechnic / ITI (/500)</option>
            <option value="tnpsc">TNPSC Group Exams</option>
          </select>
          <input id="admCutScore" type="number" placeholder="Your Marks / %ile" style="width:155px;" />
          <select id="admCutComm" style="width:90px;">
            ${['OC','BC','BCM','MBC','SC','SCA','ST'].map((c) => `<option value="${c}">${c}</option>`).join('')}
          </select>
          <button type="button" class="btn btn-wa" style="padding:7px 14px;font-size:12px;" onclick="checkAdmitoCutoffUi()">Check Seat Band →</button>
        </div>
        ${_admitoState.cutoffResult ? `<div class="status-note" style="margin-top:8px;">✅ <strong>${escHtml(_admitoState.cutoffResult.exam || '')}:</strong> ${escHtml(_admitoState.cutoffResult.band_recommendation || '')} ${_admitoState.cutoffResult.portal ? `<a href="${escHtml(_admitoState.cutoffResult.portal)}" target="_blank" rel="noopener noreferrer" style="color:#7dd3fc;margin-left:8px;">Official Portal ↗</a>` : ''}</div>` : ''}
      </div>

      ${Array.isArray(linkedIds) && linkedIds.length ? `
        <div class="status-note" style="margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;">
          <span>🔗 Showing matching Schools/Colleges for your chosen course.</span>
          <button type="button" class="chip-btn" onclick="clearLinkedCourseFilter()">✕ Show All Schools &amp; Colleges</button>
        </div>` : ''}

      <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:10px;">
        <input id="admInstSearchInp" value="${escHtml(_admitoState.search)}" placeholder="🔍 Search: NIFT, ICAI CA, TNDALU Law, MGR Film, FTII, ITI, Polytechnic, IIM, JNV, CBSE, Germany..." style="flex:2;min-width:220px;" oninput="filterAdmitoInstitutions(false)" />
        <select id="admInstCatSel" style="width:210px;" onchange="filterAdmitoInstitutions(true)">
          ${cats.map((ct) => `<option value="${escHtml(ct.id)}" ${cat === ct.id ? 'selected' : ''}>${escHtml(ta && ct.tamil_label ? ct.tamil_label : ct.label)}</option>`).join('')}
        </select>
        <select id="admInstRegSel" style="width:155px;" onchange="filterAdmitoInstitutions(true)">
          <option value="all" ${reg === 'all' ? 'selected' : ''}>All Locations</option>
          <option value="tn" ${reg === 'tn' ? 'selected' : ''}>🏛️ Tamil Nadu</option>
          <option value="india" ${reg === 'india' ? 'selected' : ''}>🇮🇳 All India</option>
          <option value="abroad" ${reg === 'abroad' ? 'selected' : ''}>🌍 Abroad</option>
        </select>
      </div>

      <div id="admInstCardsWrap" style="display:grid;gap:10px;">
        ${renderInstitutionCardsHtml(filtered, ta)}
      </div>
    `;
  }

  function renderInstitutionCardsHtml(filtered, ta) {
    if (!filtered.length) {
      return '<p class="sub">No colleges matched that filter — switch filter back to All Tracks or clear search.</p>';
    }
    return filtered.map((col) => {
      const coursesOff = Array.isArray(col.courses_offered) ? col.courses_offered : [];
      const feats = Array.isArray(col.features) ? col.features : [];
      return `
        <div class="list-row" style="cursor:default;padding:15px;">
          <div class="between" style="gap:8px;flex-wrap:wrap;align-items:flex-start;">
            <div style="flex:1;min-width:240px;">
              <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:4px;">
                <span class="badge info" style="font-size:10px;">${escHtml(col.institution_type || col.board)}</span>
                <span class="badge ok" style="font-size:10px;">${escHtml(col.board)}</span>
                <span class="badge amber" style="font-size:10px;">${escHtml(String(col.region || '').toUpperCase())}</span>
              </div>
              <h4 style="margin:5px 0 2px;font-size:15px;color:#fff;">${escHtml(ta && col.tamil_name ? col.tamil_name : col.name)}</h4>
              <p class="sub" style="margin:0;font-size:12px;">📍 ${escHtml(col.city)} · 💰 ${escHtml(col.fees_band)}</p>
              ${col.qualification_required ? `<p class="sub" style="margin:3px 0 0;font-size:12px;color:#6ee7b7;"><strong>🎓 Eligibility / Qualification:</strong> ${escHtml(col.qualification_required)}</p>` : ''}
              <p class="sub" style="margin:3px 0 0;font-size:11.5px;color:#7dd3fc;"><strong>🎯 Admission / Cutoff:</strong> ${escHtml(col.cutoff_or_eligibility)}</p>
            </div>
            <div class="row" style="gap:6px;flex-wrap:wrap;">
              <button type="button" class="btn btn-soft" style="padding:6px 11px;font-size:11.5px;" onclick="compareCollegeSwotUi('${escHtml(col.id)}')">⚖️ College SWOT</button>
              <a href="${escHtml(col.portal_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-wa" style="padding:6px 11px;font-size:11.5px;text-decoration:none;">Official Portal ↗</a>
            </div>
          </div>

          ${coursesOff.length ? `
            <div class="row" style="gap:5px;flex-wrap:wrap;margin-top:8px;">
              <span style="font-size:11px;color:#94a3b8;font-weight:700;">📚 Courses:</span>
              ${coursesOff.map((cName) => `<span style="padding:2px 8px;border-radius:999px;font-size:10.5px;background:rgba(255,255,255,0.06);border:1px solid rgba(255,255,255,0.12);color:#e2e8f0;">${escHtml(cName)}</span>`).join('')}
            </div>` : ''}

          ${feats.length ? `
            <div style="margin-top:8px;padding-top:8px;border-top:1px solid var(--line);font-size:12px;color:#cbd5e1;">
              <strong style="color:#fcd34d;font-size:11.5px;">✨ Campus Features &amp; Benefits:</strong>
              <ul style="margin:4px 0 6px;padding-left:18px;line-height:1.45;">
                ${feats.map((ft) => `<li>${escHtml(ft)}</li>`).join('')}
              </ul>
            </div>` : ''}

          <div style="margin-top:6px;padding-top:6px;border-top:1px solid var(--line);font-size:12px;color:#cbd5e1;">
            <strong style="color:#34d399;">💪 Good:</strong> ${escHtml(col.swot?.s?.[0] || '')}<br/>
            <strong style="color:#fca5a5;">⚠️ Watch out:</strong> ${escHtml(col.swot?.t?.[0] || col.swot?.w?.[0] || '')}
          </div>

          ${renderExternalLinksRow(col.links, col.portal_url)}
        </div>`;
    }).join('');
  }

  window.filterAdmitoInstitutions = function (reRenderAll) {
    _admitoState.search = document.getElementById('admInstSearchInp')?.value || '';
    if (reRenderAll) {
      _admitoState.linkedCollegeIds = null;
      _admitoState.linkedCourseId = '';
      _admitoState.categoryFilter = document.getElementById('admInstCatSel')?.value || 'all';
      _admitoState.regionFilter = document.getElementById('admInstRegSel')?.value || 'all';
      renderAdmitoShell();
      return;
    }
    const wrap = document.getElementById('admInstCardsWrap');
    if (!wrap) return;
    const list = _admitoState.hubData?.all_institutions || [];
    const cat = _admitoState.categoryFilter;
    const reg = _admitoState.regionFilter;
    const q = _admitoState.search.toLowerCase();
    const linkedIds = _admitoState.linkedCollegeIds;
    const filtered = list.filter((item) => {
      if (Array.isArray(linkedIds) && linkedIds.length > 0 && linkedIds.includes(item.id)) {
        // match
      } else {
        if (cat !== 'all' && item.category !== cat) return false;
      }
      if (reg !== 'all' && item.region !== reg) return false;
      if (q) {
        const hay = `${item.name} ${item.tamil_name} ${item.city} ${item.board} ${item.fees_band} ${item.qualification_required || ''} ${(item.courses_offered || []).join(' ')} ${(item.features || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    wrap.innerHTML = renderInstitutionCardsHtml(filtered, isTamil());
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
        box.innerHTML = '<p class="sub">No student admission dossiers saved yet. Students fill this inside AdmitO → Student Info Form.</p>';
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
