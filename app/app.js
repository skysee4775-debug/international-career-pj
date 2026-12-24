(function () {
  'use strict';

  const LANGS = [['ko', '한국어'], ['en', 'English'], ['vi', 'Tiếng Việt'], ['zh', '中文'], ['ja', '日本語'], ['uz', 'Oʻzbekcha'], ['mn', 'Монгол']];
  const KEYS = {
    theme: 'gc-theme',
    lang: 'gc-lang',
    profile: 'gc-profile-v1',
    saved: 'gc-saved-jobs',
    apps: 'gc-apps-v1',
    checklist: 'gc-checklist-v1',
    resume: 'gc-resume-v1',
    interview: 'gc-interview-v1',
  };
  const AREA_OPTS = ['서울', '경기', '인천', '충남·대전·세종', '충북', '부산·울산·경남', '대구·경북', '호남', '강원', '제주'];
  const APP_STATUSES = [
    ['saved', 'stSaved'],
    ['prep', 'stPrep'],
    ['applied', 'stApplied'],
    ['interview', 'stInterview'],
    ['done', 'stDone'],
  ];
  const VISA_COMPAT = {
    'D-2': ['D-10', 'E-7', 'F-2-R', '비자 지원', '외국인 가능', '외국인 관련(원문확인)'],
    'D-10': ['D-10', 'E-7', 'F-2-R', '비자 지원', '외국인 가능', '외국인 관련(원문확인)'],
    'E-7': ['E-7', 'F-2-R', 'F-2', '비자 지원', '외국인 가능', '외국인 관련(원문확인)'],
    'E-9': ['E-7-4', 'F-2-R', '비자 지원', '외국인 가능', '외국인 관련(원문확인)'],
    'F-2': ['F-2', 'F-2-R', 'E-7', 'E-7-4', '비자 지원', '외국인 가능', '외국인 관련(원문확인)'],
    'F-4': ['F-4', 'F-2', 'F-2-R', 'E-7', 'E-7-4', '비자 지원', '외국인 가능', '외국인 관련(원문확인)'],
  };
  const TOPIK_REQ_LEVEL = {
    'TOPIK 5급↑': 5,
    'TOPIK 4급↑': 4,
    'TOPIK 3급↑': 3,
    'TOPIK 1~2급↑': 1,
  };
  const PAGE_SIZE = 10;
  const EMPTY_RESUME = {
    name_ko: '', name_en: '', nat: '', visa: '', univ: '', dept: '',
    phone: '', contact: '', email: '', sign_date: '',
    edu_type: '', credits: '', gpa: '', enter_date: '', grad_date: '',
    korean: '', english: '', driver: '', cert: '', award: '',
    growth: '', personality: '', major_career: '', aspiration: '', plan: '',
  };
  const COVER_KEYS = ['growth', 'personality', 'major_career', 'aspiration', 'plan'];

  const S = {
    lang: 'ko',
    config: { kakaoMapAppKey: '', siteUrl: '', supportNote: '' },
    i18n: {},
    cats: [],
    visas: null,
    f2r: null,
    e7: null,
    interviewData: null,
    resumeGuide: null,
    visaPerms: null,
    guide: null,
    cl: null,
    runs: null,
    brief: { brief_date: '', round: 0, next_run: '', items: [] },
    scope: 'all',
    q: '',
    sort: 'deadline',
    jobPage: 1,
    vpFilter: 'all',
    filters: {
      category: new Set(),
      area: new Set(),
      visa_tags: new Set(),
      korean_req: new Set(),
      size: new Set(),
      pay: new Set(),
      perks: new Set(),
    },
    saved: new Set(),
    apps: {},
    trFilter: 'all',
    checklist: new Set(),
    profile: { visa: '', topik: '', area: '', cats: [] },
    resume: { ...EMPTY_RESUME },
    // 민감정보(외국인등록번호·여권번호·증명사진)는 메모리에만 보관하고 저장/백업하지 않음
    resumeEphemeral: { arcNo: '', passportNo: '', photo: '' },
    interview: {},
    f2rQuery: '',
    f2rProv: '',
    e7Cat: '',
    activeDlg: null,
    activeJobId: null,
    kakaoLoaded: false,
  };

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = (u) => {
    const raw = String(u || '').trim();
    return /^https?:\/\//i.test(raw) ? raw : '#';
  };
  const t = (k) => (S.i18n[S.lang] && S.i18n[S.lang][k]) || (S.i18n.ko && S.i18n.ko[k]) || k;
  const tFmt = (k, vars) => String(t(k)).replace(/\{(\w+)\}/g, (_, name) => vars[name] ?? '');
  const tVal = (group, val) => (S.i18n[S.lang]?.[group]?.[val]) || (S.i18n.ko?.[group]?.[val]) || val;
  const statusLabel = (st) => {
    const f = APP_STATUSES.find(([k]) => k === st);
    return f ? t(f[1]) : t('stSaved');
  };

  const sizeBucket = (n) => {
    const v = Number(n);
    if (!Number.isFinite(v) || v <= 0) return '미기재';
    if (v >= 500) return '500명 이상';
    if (v >= 100) return '100~499명';
    if (v >= 50) return '50~99명';
    if (v >= 10) return '10~49명';
    return '10명 미만';
  };
  const payBucket = (payStr) => {
    const s = String(payStr || '');
    let m;
    let annual = null;
    if ((m = s.match(/^연(?:봉)?\s*([\d,]+)/))) annual = +m[1].replace(/,/g, '');
    else if ((m = s.match(/^월(?:급)?\s*([\d,]+)/))) annual = +m[1].replace(/,/g, '') * 12;
    if (!annual) return '내규·미기재';
    if (annual >= 4000) return '연 4,000만↑';
    if (annual >= 3600) return '연 3,600~3,999만';
    if (annual >= 3000) return '연 3,000~3,599만';
    return '연 3,000만 미만';
  };
  const getKstTodayIso = () => {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  };
  const dday = (dl) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(dl || ''))) return null;
    const todayIso = getKstTodayIso();
    return Math.round((Date.parse(dl + 'T00:00:00Z') - Date.parse(todayIso + 'T00:00:00Z')) / 86400000);
  };
  const catName = (id) => {
    if (!id || id === 'other') return tVal('areas', '기타');
    const c = S.cats.find((x) => x.id === id);
    if (!c) return tVal('areas', '기타');
    return c[S.lang] || c.en || c.ko;
  };
  const findJobById = (id) => (S.brief.items || []).find((x) => String(x.id) === String(id)) || null;

  const toastTimers = {};
  function showToast(sel, msg, isErr = false) {
    const el = $(sel);
    if (!el) return;
    el.textContent = msg;
    el.classList.toggle('err', !!isErr);
    el.hidden = false;
    clearTimeout(toastTimers[sel]);
    toastTimers[sel] = setTimeout(() => { el.hidden = true; }, 3200);
  }

  function loadLocal() {
    try {
      const l = localStorage.getItem(KEYS.lang);
      if (LANGS.some(([k]) => k === l)) S.lang = l;
      const p = JSON.parse(localStorage.getItem(KEYS.profile) || 'null');
      if (p && typeof p === 'object') {
        S.profile = { visa: p.visa || '', topik: String(p.topik ?? ''), area: p.area || '', cats: Array.isArray(p.cats) ? p.cats : [] };
      }
      const sv = JSON.parse(localStorage.getItem(KEYS.saved) || '[]');
      if (Array.isArray(sv)) S.saved = new Set(sv.map(String));
      const ap = JSON.parse(localStorage.getItem(KEYS.apps) || '{}');
      if (ap && typeof ap === 'object' && !Array.isArray(ap)) S.apps = ap;
      // Ensure saved items appear in tracker map
      S.saved.forEach((id) => {
        if (!S.apps[id]) S.apps[id] = { id, status: 'saved', date: '', memo: '', custom: false, updated: getKstTodayIso() };
      });
      const ck = JSON.parse(localStorage.getItem(KEYS.checklist) || '[]');
      if (Array.isArray(ck)) S.checklist = new Set(ck.map(String));
      const rs = JSON.parse(localStorage.getItem(KEYS.resume) || 'null');
      if (rs && typeof rs === 'object') {
        const migrated = { ...EMPTY_RESUME, ...rs };
        // Migrate legacy v1.0 resume fields if present
        if (rs.name && !migrated.name_ko) migrated.name_ko = rs.name;
        if (rs.major && !migrated.dept) migrated.dept = rs.major;
        if (rs.grad && !migrated.grad_date) migrated.grad_date = rs.grad;
        if (rs.lang && !migrated.korean) migrated.korean = rs.lang;
        if (rs.license && !migrated.cert) migrated.cert = rs.license;
        if (rs.exp && !migrated.major_career) migrated.major_career = rs.exp;
        // Strip any accidentally present sensitive fields
        delete migrated.arcNo; delete migrated.passportNo; delete migrated.photo;
        S.resume = migrated;
      }
      const iq = JSON.parse(localStorage.getItem(KEYS.interview) || '{}');
      if (iq && typeof iq === 'object' && !Array.isArray(iq)) S.interview = iq;
    } catch { /* ignore storage errors */ }
  }
  const persist = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } };
  const saveProfile = () => persist(KEYS.profile, S.profile);
  const saveSaved = () => persist(KEYS.saved, [...S.saved]);
  const saveApps = () => persist(KEYS.apps, S.apps);
  const saveChecklist = () => persist(KEYS.checklist, [...S.checklist]);
  const saveResume = () => persist(KEYS.resume, S.resume);
  const saveInterview = () => persist(KEYS.interview, S.interview);

  function toggleSaved(id) {
    const sid = String(id);
    if (S.saved.has(sid)) {
      S.saved.delete(sid);
      if (S.apps[sid] && !S.apps[sid].custom && S.apps[sid].status === 'saved' && !S.apps[sid].memo && !S.apps[sid].date) {
        delete S.apps[sid];
      }
    } else {
      S.saved.add(sid);
      if (!S.apps[sid]) {
        S.apps[sid] = { id: sid, status: 'saved', date: '', memo: '', custom: false, updated: getKstTodayIso() };
      }
    }
    saveSaved();
    saveApps();
    renderJobs();
    renderTracker();
  }

  function syncThemeBtn() {
    if (!S.i18n[S.lang] && !S.i18n.ko) return;
    const dark = document.documentElement.getAttribute('data-theme') === 'dark';
    $('#theme-btn').textContent = dark ? t('themeLight') : t('themeDark');
  }

  function applyI18n() {
    document.documentElement.lang = S.lang;
    document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
    document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
    const cur = LANGS.find(([k]) => k === S.lang) || LANGS[0];
    $('#lang-btn').textContent = `🌐 ${cur[1]} ▾`;
    $('#lang-btn').setAttribute('aria-label', t('langLabel'));
    $('#sort-select').setAttribute('aria-label', t('sortLabel'));
    $('#lang-menu').querySelectorAll('.lang-opt').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.lang === S.lang)));
    const areaSel = $('#pf-area');
    AREA_OPTS.forEach((a) => {
      const opt = [...areaSel.options].find((o) => o.value === a);
      if (opt) opt.textContent = tVal('areas', a);
    });
    $('#jdlg-status').innerHTML = APP_STATUSES.map(([k, lk]) => `<option value="${k}">${esc(t(lk))}</option>`).join('');
    syncThemeBtn();
  }

  function renderAll() {
    renderJobs();
    renderTracker();
    renderProfile();
    renderVisas();
    renderF2r();
    renderE7();
    renderResume();
    renderInterview();
    renderGuide();
  }

  function initLangAndTheme() {
    const menu = $('#lang-menu');
    menu.innerHTML = LANGS.map(([k, lbl]) => `<button type="button" class="lang-opt" role="option" data-lang="${k}" aria-selected="${k === S.lang}">${lbl}</button>`).join('');
    $('#lang-btn').onclick = () => {
      const open = !menu.hidden;
      menu.hidden = open;
      $('#lang-btn').setAttribute('aria-expanded', String(!open));
    };
    menu.onclick = (e) => {
      const b = e.target.closest('[data-lang]');
      if (!b) return;
      const prevY = window.scrollY;
      S.lang = b.dataset.lang;
      try { localStorage.setItem(KEYS.lang, S.lang); } catch { /* ignore */ }
      menu.hidden = true;
      $('#lang-btn').setAttribute('aria-expanded', 'false');
      applyI18n();
      renderAll();
      requestAnimationFrame(() => window.scrollTo(0, prevY));
    };
    document.addEventListener('click', (e) => {
      if (!e.target.closest('.lang-wrap')) {
        menu.hidden = true;
        $('#lang-btn').setAttribute('aria-expanded', 'false');
      }
    });
    syncThemeBtn();
    $('#theme-btn').onclick = () => {
      const next = document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem(KEYS.theme, next); } catch { /* ignore */ }
      syncThemeBtn();
    };
  }

  const VIEW_ALIAS = {
    'tab-jobs': 'p-jobs',
    'tab-tracker': 'p-tracker',
    'tab-profile': 'p-profile',
    'tab-visa': 'p-visa',
    'tab-guide': 'p-prep',
  };

  function setDrawerOpen(open) {
    const sb = $('#sidebar');
    const bd = $('#sb-backdrop');
    const btn = $('#sb-open');
    if (!sb || !bd || !btn) return;
    sb.classList.toggle('open', !!open);
    bd.hidden = !open;
    btn.setAttribute('aria-expanded', String(!!open));
  }

  function showTab(tabOrViewId) {
    const viewId = VIEW_ALIAS[tabOrViewId] || tabOrViewId;
    document.querySelectorAll('.sb-item[data-view]').forEach((b) => {
      const on = b.dataset.view === viewId;
      b.setAttribute('aria-selected', String(on));
      if (on) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
      const p = document.getElementById(b.dataset.view);
      if (p) p.hidden = !on;
    });
    setDrawerOpen(false);
  }

  function openVisaRoute(code) {
    showTab('tab-visa');
    const target = document.querySelector(`.route[data-code="${CSS.escape(code)}"]`);
    if (target) {
      target.open = true;
      target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function matchesProfile(it) {
    const pf = S.profile;
    if (!pf.visa && pf.topik === '' && !pf.area && !pf.cats.length) return true;
    if (pf.area && it.area && it.area !== pf.area) return false;
    if (pf.cats.length && !pf.cats.includes(it.category)) return false;
    if (pf.visa && VISA_COMPAT[pf.visa]) {
      const allowed = VISA_COMPAT[pf.visa];
      const tags = Array.isArray(it.visa_tags) && it.visa_tags.length ? it.visa_tags : ['외국인 가능'];
      if (!tags.some((tg) => allowed.includes(tg))) return false;
    }
    if (pf.topik !== '') {
      const reqLvl = TOPIK_REQ_LEVEL[it.korean_req];
      if (reqLvl && Number(pf.topik) < reqLvl) return false;
    }
    return true;
  }

  const VISA_OPT_KEY = {
    'D-2': 'visaOpt_D2',
    'D-10': 'visaOpt_D10',
    'E-7': 'visaOpt_E7',
    'E-9': 'visaOpt_E9',
    'F-2': 'visaOpt_F2',
    'F-4': 'visaOpt_F4',
  };
  const visaOptionLabel = (v) => (VISA_OPT_KEY[v] ? t(VISA_OPT_KEY[v]) : tVal('visaTags', v));

  const FILTER_DEFS = [
    ['category', 'fCategory', (it) => [it.category], (v) => catName(v)],
    ['area', 'fArea', (it) => [it.area || '기타'], (v) => tVal('areas', v)],
    ['visa_tags', 'fVisa', (it) => (Array.isArray(it.visa_tags) && it.visa_tags.length ? it.visa_tags : ['외국인 가능']), (v) => visaOptionLabel(v)],
    ['korean_req', 'fKorean', (it) => [it.korean_req || '미기재'], (v) => tVal('koreanReq', v)],
    ['size', 'fSize', (it) => [sizeBucket(it.emp_count)], (v) => tVal('sizes', v)],
    ['pay', 'fPay', (it) => [payBucket(it.pay)], (v) => tVal('pays', v)],
    ['perks', 'fPerks', (it) => (Array.isArray(it.perks) ? it.perks : []), (v) => tVal('perks', v)],
  ];

  function openFilterDlg(key) {
    const def = FILTER_DEFS.find((d) => d[0] === key);
    if (!def) return;
    S.activeDlg = key;
    const allItems = S.brief.items || [];
    const vals = new Set();
    allItems.forEach((it) => def[2](it).forEach((v) => vals.add(v)));
    if (key === 'category') S.cats.forEach((c) => vals.add(c.id));
    if (key === 'visa_tags') ['E-7', 'F-2-R', 'E-7-4', 'D-10', '비자 지원', '외국인 가능'].forEach((v) => vals.add(v));
    if (key === 'korean_req') ['TOPIK 5급↑', 'TOPIK 4급↑', 'TOPIK 3급↑', 'TOPIK 1~2급↑', '한국어 가능', '외국어 우대', '미기재'].forEach((v) => vals.add(v));
    if (key === 'perks') ['기숙사', '통근버스', '식사 제공', '주5일', '정규직'].forEach((v) => vals.add(v));

    $('#fdlg-title').textContent = `${t(def[1])} ${t('dlgMulti')}`;
    const cur = S.filters[key];
    $('#fdlg-opts').innerHTML = [...vals].map((v) => {
      const on = cur.has(v);
      return `<label class="opt${on ? ' on' : ''}"><input type="checkbox" value="${esc(v)}" ${on ? 'checked' : ''}><span>${esc(def[3](v))}</span></label>`;
    }).join('');
    $('#fdlg-opts').onchange = (e) => {
      const inp = e.target;
      if (inp.type !== 'checkbox') return;
      if (inp.checked) cur.add(inp.value); else cur.delete(inp.value);
      inp.closest('.opt').classList.toggle('on', inp.checked);
      S.jobPage = 1;
      renderJobs();
    };
    const dlg = $('#filter-dlg');
    if (!dlg.open) dlg.showModal();
  }

  function renderJobs() {
    const all = (S.brief.items || []).filter((it) => {
      const d = dday(it.deadline);
      return d === null || d >= 0;
    });
    let meta = t('metaWaiting');
    if (S.brief.brief_date) {
      meta = tFmt('metaFormat', { date: S.brief.brief_date, round: S.brief.round || 1 });
      if (S.brief.next_run) meta += tFmt('metaNextPart', { next: S.brief.next_run });
    }
    $('#jobs-meta').textContent = meta;
    const opsPill = $('#ops-pill');
    if (opsPill) {
      opsPill.textContent = S.brief.brief_date
        ? tFmt('opsAlertFmt', { round: S.brief.round || 1, date: S.brief.brief_date, total: all.length })
        : t('metaWaiting');
    }
    const sbBadge = $('#sb-round-badge');
    if (sbBadge) sbBadge.textContent = String(S.brief.round || 0);

    const mineCount = all.filter(matchesProfile).length;
    const savedCount = all.filter((it) => S.saved.has(String(it.id))).length;
    $('#sc-all').textContent = `${t('scopeAll')} ${all.length}`;
    $('#sc-mine').textContent = S.profile.visa
      ? `${t('scopeMine')} (${S.profile.visa}) ${mineCount}`
      : `${t('scopeMine')} ${mineCount}`;
    $('#sc-saved').textContent = `${t('scopeSaved')} ${savedCount}`;
    $('#scope-row').querySelectorAll('[data-scope]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.scope === S.scope)));

    let anyFilter = false;
    const visaPrefix = t('pfVisaSummaryPrefix');
    $('#fbar').innerHTML = FILTER_DEFS.map(([k, lblKey]) => {
      const n = S.filters[k].size;
      if (n) anyFilter = true;
      if (k === 'visa_tags') {
        if (n > 0) {
          const vals = [...S.filters.visa_tags].map((v) => tVal('visaTags', v));
          const titleAttr = ` title="${esc(vals.join(', '))}"`;
          if (n === 1) return `<button type="button" class="fb on" data-fk="${k}"${titleAttr}>${esc(visaPrefix)}: ${esc(vals[0])} ▾</button>`;
          if (n === 2 && `${vals[0]}, ${vals[1]}`.length <= 14) {
            return `<button type="button" class="fb on" data-fk="${k}"${titleAttr}>${esc(visaPrefix)}: ${esc(vals[0])}, ${esc(vals[1])} ▾</button>`;
          }
          return `<button type="button" class="fb on" data-fk="${k}"${titleAttr}>${esc(visaPrefix)}: ${esc(vals[0])} <b>+${n - 1}</b> ▾</button>`;
        }
        if (S.scope === 'mine' && S.profile.visa) {
          return `<button type="button" class="fb on" data-fk="${k}" title="${esc(visaOptionLabel(S.profile.visa))}">${esc(visaPrefix)}: ${esc(S.profile.visa)} ▾</button>`;
        }
      }
      return `<button type="button" class="fb${n ? ' on' : ''}" data-fk="${k}">${esc(t(lblKey))}${n ? ` <b>${n}</b>` : ''} ▾</button>`;
    }).join('');
    const afEl = $('#active-filters');
    if (afEl) {
      const chips = [];
      FILTER_DEFS.forEach(([k, lblKey, , fmt]) => {
        const lbl = k === 'visa_tags' ? visaPrefix : t(lblKey);
        S.filters[k].forEach((v) => {
          chips.push(`<button type="button" class="af-chip" data-rm-fk="${esc(k)}" data-rm-val="${esc(v)}">${esc(lbl)}: <b>${esc(fmt(v))}</b> <span class="af-x" aria-hidden="true">×</span></button>`);
        });
      });
      if (chips.length) {
        afEl.innerHTML = chips.join('');
        afEl.hidden = false;
      } else {
        afEl.innerHTML = '';
        afEl.hidden = true;
      }
    }
    $('#clear-filters').hidden = !anyFilter && !S.q;

    const qLow = S.q.toLowerCase();
    const list = all.filter((it) => {
      if (S.scope === 'mine' && !matchesProfile(it)) return false;
      if (S.scope === 'saved' && !S.saved.has(String(it.id))) return false;
      for (const [k, , getter] of FILTER_DEFS) {
        const sel = S.filters[k];
        if (sel.size && !getter(it).some((v) => sel.has(v))) return false;
      }
      if (qLow) {
        const hay = [it.company, it.title, it.region, it.area, ...(it.visa_tags || []), it.korean_req].join(' ').toLowerCase();
        if (!hay.includes(qLow)) return false;
      }
      return true;
    }).sort((a, b) => {
      if (S.sort === 'recent') {
        const fa = String(a.first_seen || '');
        const fb = String(b.first_seen || '');
        if (fb !== fa) return fb.localeCompare(fa);
      } else if (S.sort === 'size') {
        const sa = Number(a.emp_count) || 0;
        const sb = Number(b.emp_count) || 0;
        if (sb !== sa) return sb - sa;
      }
      return (dday(a.deadline) ?? 9999) - (dday(b.deadline) ?? 9999);
    });

    const totalPages = Math.max(1, Math.ceil(list.length / PAGE_SIZE));
    if (S.jobPage > totalPages) S.jobPage = totalPages;
    if (S.jobPage < 1) S.jobPage = 1;
    const startIdx = (S.jobPage - 1) * PAGE_SIZE;
    const pageItems = list.slice(startIdx, startIdx + PAGE_SIZE);

    $('#jobs-count').textContent = all.length
      ? (list.length ? tFmt('pagerFmt', { from: startIdx + 1, to: startIdx + pageItems.length, total: list.length, page: S.jobPage, pages: totalPages }) : tFmt('jobsCount', { shown: 0, total: all.length }))
      : '';
    const host = $('#jobs-list');
    const pager = $('#jobs-pager');
    if (!all.length) {
      host.style.gridTemplateColumns = '1fr';
      host.innerHTML = `<div class="card empty"><h3>${esc(t('emptyTitle'))}</h3><p class="note">${esc(t('emptyDesc'))}</p></div>`;
      if (pager) pager.innerHTML = '';
      return;
    }
    host.style.gridTemplateColumns = '';
    if (!list.length) {
      host.innerHTML = `<div class="card empty" style="grid-column:1/-1"><p class="note">${esc(t('noMatch'))}</p></div>`;
      if (pager) pager.innerHTML = '';
      return;
    }
    host.innerHTML = pageItems.map((it) => {
      const d = dday(it.deadline);
      const dTxt = d === null ? (it.deadline === '상시' ? t('dOpen') : t('dUnknown')) : (d === 0 ? 'D-day' : 'D-' + d);
      const isSaved = S.saved.has(String(it.id));
      const basisTip = it.intl_basis ? ` title="${esc(it.intl_basis)}"` : '';
      const visas = (it.visa_tags || []).map((v) => {
        const isRoute = ['D-10', 'E-7', 'E-7-4', 'F-2-R'].includes(v);
        const cls = v === '외국인 관련(원문확인)' ? 'chip warn' : 'chip visa';
        return isRoute
          ? `<button type="button" class="${cls}"${basisTip} data-visa-jump="${esc(v)}">${esc(tVal('visaTags', v))}</button>`
          : `<span class="${cls}"${basisTip}>${esc(tVal('visaTags', v))}</span>`;
      }).join('');
      const perks = (it.perks || []).map((p) => `<span class="chip ok">${esc(tVal('perks', p))}</span>`).join('');
      const empTxt = it.emp_count ? (it.emp_count_label || `${Number(it.emp_count).toLocaleString()}명`) : '';
      const langArr = Array.isArray(it.lang_reqs) && it.lang_reqs.length
        ? it.lang_reqs
        : (it.korean_req && it.korean_req !== '미기재' ? [it.korean_req] : []);
      const langChips = langArr.length
        ? langArr.slice(0, 3).map((lr) => `<span class="chip warn">${esc(tVal('koreanReq', lr))}</span>`).join('')
        : `<span class="chip">${esc(t('langNoneChip'))}</span>`;
      const app = S.apps[String(it.id)];
      const stChip = app && app.status !== 'saved' ? `<span class="chip t3">${esc(statusLabel(app.status))}</span>` : '';
      const catChip = it.category && it.category !== 'other' ? `<span class="chip">${esc(catName(it.category))}</span>` : '';
      return `<article class="job-card">
        <div class="job-top">
          <div style="min-width:0">
            <div class="job-co">${esc(it.company)}${empTxt ? ` · ${esc(empTxt)}` : ''}</div>
            <h3 class="job-tit">${esc(it.title)}</h3>
          </div>
          <span class="dday${d !== null && d <= 7 ? ' u' : ''}">${esc(dTxt)}</span>
        </div>
        <div class="badges">${catChip}${visas}${langChips}${perks}${stChip}</div>
        <div class="job-meta"><span>${esc(it.region || t('dUnknown'))}</span><span>${esc(it.career || t('careerAny'))}</span><span>${esc(it.pay || t('payNeg'))}</span><span>${esc(it.source || '')}</span></div>
        <div class="job-acts">
          <a class="btn" href="${esc(safeUrl(it.url))}" target="_blank" rel="noopener noreferrer">${esc(t('viewPost'))}</a>
          <button type="button" class="sbtn" data-detail="${esc(it.id)}">${esc(t('detailBtn'))}</button>
          <button type="button" class="sbtn" data-save="${esc(it.id)}">${esc(isSaved ? t('savedBtn') : t('saveBtn'))}</button>
        </div>
      </article>`;
    }).join('');

    if (pager) {
      if (totalPages <= 1) {
        pager.innerHTML = '';
      } else {
        const nums = [];
        for (let i = 1; i <= totalPages; i++) {
          nums.push(`<button type="button" class="pg-btn" data-page="${i}"${i === S.jobPage ? ' aria-current="page"' : ''}>${i}</button>`);
        }
        pager.innerHTML = `<button type="button" class="pg-btn" data-page="${S.jobPage - 1}"${S.jobPage <= 1 ? ' disabled' : ''}>${esc(t('pagerPrev'))}</button>${nums.join('')}<button type="button" class="pg-btn" data-page="${S.jobPage + 1}"${S.jobPage >= totalPages ? ' disabled' : ''}>${esc(t('pagerNext'))}</button>`;
      }
    }
  }

  function renderGoogleMap(query) {
    const hlMap = { ko: 'ko', en: 'en', vi: 'vi', zh: 'zh-CN', ja: 'ja', uz: 'uz', mn: 'mn' };
    const hl = hlMap[S.lang] || 'ko';
    const q = String(query || '').trim();
    const frame = $('#jdlg-gmap-frame');
    const link = $('#jdlg-gmap-link');
    const note = $('#jdlg-map-note');
    if (frame) frame.src = `https://maps.google.com/maps?q=${encodeURIComponent(q)}&hl=${encodeURIComponent(hl)}&z=15&output=embed`;
    if (link) link.href = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`;
    if (note) note.textContent = `${q ? q + ' — ' : ''}${t('mapEmbedNote')}`;
  }

  function openJobDlg(id) {
    const it = findJobById(id);
    if (!it) return;
    S.activeJobId = String(it.id);
    const empTxt = it.emp_count ? (it.emp_count_label || `${Number(it.emp_count).toLocaleString()}명`) : t('dUnknown');
    $('#jdlg-co').textContent = it.company;
    $('#jdlg-title').textContent = it.title;
    const visas = (it.visa_tags || []).map((v) => `<span class="${v === '외국인 관련(원문확인)' ? 'chip warn' : 'chip visa'}">${esc(tVal('visaTags', v))}</span>`).join('');
    const perks = (it.perks || []).map((p) => `<span class="chip ok">${esc(tVal('perks', p))}</span>`).join('');
    $('#jdlg-badges').innerHTML = `<span class="chip">${esc(catName(it.category))}</span>${visas}${perks}`;
    const langDisplay = Array.isArray(it.lang_reqs) && it.lang_reqs.length
      ? it.lang_reqs.map((lr) => tVal('koreanReq', lr)).join(', ')
      : tVal('koreanReq', it.korean_req || '미기재');
    const rows = [
      [t('metaIntlBasis'), it.intl_basis || '원문 확인 필요'],
      [t('metaLangReqs'), langDisplay],
      [t('fArea'), it.address || it.region || t('dUnknown')],
      [t('metaDetailPay'), it.pay || t('payNeg')],
      [t('metaDetailSize'), empTxt],
      [t('metaDetailEdu'), it.education || t('dUnknown')],
      [t('metaDetailEmp'), it.employment || t('dUnknown')],
      [t('metaDetailDeadline'), it.deadline === '상시' ? t('dOpen') : (it.deadline || t('dUnknown'))],
      [t('metaDetailSource'), `${it.source || ''} · ${it.first_seen || ''}`],
    ];
    $('#jdlg-meta').innerHTML = rows.map(([k, v]) => `<div class="meta-box"><small>${esc(k)}</small>${esc(v)}</div>`).join('');
    $('#jdlg-url').href = safeUrl(it.url);
    $('#jdlg-save').textContent = S.saved.has(S.activeJobId) ? t('savedBtn') : t('saveBtn');

    const mapQuery = it.address || [it.region && it.region !== '미기재' ? it.region : '', it.company].filter(Boolean).join(' ').trim();
    $('#jdlg-copy').dataset.copyText = mapQuery;
    renderGoogleMap(mapQuery);

    const existing = S.apps[S.activeJobId];
    $('#jdlg-status').value = existing?.status || 'saved';
    $('#jdlg-date').value = existing?.date || ( /^\d{4}-\d{2}-\d{2}$/.test(it.deadline || '') ? it.deadline : '');
    $('#jdlg-memo').value = existing?.memo || '';
    $('#jdlg-toast').hidden = true;
    const dlg = $('#job-dlg');
    if (!dlg.open) dlg.showModal();
  }

  // ---------- 2. 내 지원관리 ----------
  function renderTracker() {
    const entries = Object.values(S.apps).sort((a, b) => String(b.updated || '').localeCompare(String(a.updated || '')));
    const counts = { all: entries.length };
    APP_STATUSES.forEach(([k]) => { counts[k] = entries.filter((e) => e.status === k).length; });
    $('#tr-filter-row').innerHTML = [
      `<button type="button" class="sbtn" data-trf="all" aria-pressed="${S.trFilter === 'all'}">${esc(t('trAll'))} ${counts.all}</button>`,
      ...APP_STATUSES.map(([k, lk]) => `<button type="button" class="sbtn" data-trf="${k}" aria-pressed="${S.trFilter === k}">${esc(t(lk))} ${counts[k]}</button>`),
    ].join('');

    const shown = S.trFilter === 'all' ? entries : entries.filter((e) => e.status === S.trFilter);
    const host = $('#tr-list');
    if (!shown.length) {
      host.innerHTML = `<div class="card empty"><p class="note">${esc(t('trEmpty'))}</p></div>`;
      return;
    }
    host.innerHTML = shown.map((app) => {
      const job = findJobById(app.id);
      const company = app.custom ? app.company : (job?.company || app.company || app.id);
      const title = app.custom ? app.title : (job?.title || app.title || '(수집 만료/미표시 공고)');
      const region = app.custom ? (app.region || '') : (job?.region || app.region || '');
      const url = app.custom ? app.url : (job?.url || app.url || '');
      const opts = APP_STATUSES.map(([k, lk]) => `<option value="${k}"${app.status === k ? ' selected' : ''}>${esc(t(lk))}</option>`).join('');
      return `<article class="tr-row" data-appid="${esc(app.id)}">
        <div class="job-top">
          <div style="min-width:0">
            <div class="job-co">${esc(company)}${region ? ` · ${esc(region)}` : ''}</div>
            <h3 class="job-tit">${esc(title)}</h3>
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">
            ${app.custom ? `<span class="chip warn">${esc(t('trExternalBadge'))}</span>` : ''}
            <span class="chip t3">${esc(statusLabel(app.status))}</span>
          </div>
        </div>
        <div class="tr-edit">
          <select data-app-field="status">${opts}</select>
          <input type="date" data-app-field="date" value="${esc(app.date || '')}" aria-label="${esc(t('trDateLabel'))}">
          <textarea data-app-field="memo" placeholder="${esc(t('trMemoPh'))}">${esc(app.memo || '')}</textarea>
        </div>
        <div class="job-acts">
          ${url && /^https?:\/\//i.test(url) ? `<a class="sbtn" href="${esc(safeUrl(url))}" target="_blank" rel="noopener noreferrer">${esc(t('viewPost'))}</a>` : ''}
          ${job ? `<button type="button" class="sbtn" data-detail="${esc(job.id)}">${esc(t('detailBtn'))}</button>` : ''}
          <button type="button" class="sbtn danger" data-app-del="${esc(app.id)}">${esc(t('trRemoveBtn'))}</button>
        </div>
      </article>`;
    }).join('');
  }

  function exportTrackerCsv() {
    const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const rows = [['Company', 'Title', 'Region', 'Status', 'Date', 'Memo', 'URL', 'Source']];
    Object.values(S.apps).forEach((app) => {
      const job = findJobById(app.id);
      rows.push([
        app.custom ? app.company : (job?.company || app.company || ''),
        app.custom ? app.title : (job?.title || app.title || ''),
        app.custom ? (app.region || '') : (job?.region || app.region || ''),
        statusLabel(app.status),
        app.date || '',
        app.memo || '',
        app.custom ? (app.url || '') : (job?.url || app.url || ''),
        app.custom ? 'Custom' : (job?.source || ''),
      ]);
    });
    const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const u = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = u;
    a.download = `global-career-applications-${getKstTodayIso()}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 1000);
  }

  // ---------- 3. 내 진로·비자 진단 ----------
  function localizedRoute(r) {
    const tr = S.lang !== 'ko' ? S.visas?.i18n?.[S.lang]?.routes?.[r.id] : null;
    return {
      code: r.code,
      stage: tr?.stage || r.stage,
      title: tr?.title || r.title,
      summary: tr?.summary || r.summary,
      checks: Array.isArray(tr?.checks) ? tr.checks : (r.checks || []),
      sources: r.sources || [],
    };
  }

  function renderVisaPermBox(v) {
    const tr = v?.i18n?.[S.lang] || v?.i18n?.ko;
    if (!tr) return '';
    const isOk = !!v.can_work_regular;
    const allowedHtml = (tr.allowed || []).map((x) => `<li>${esc(x)}</li>`).join('');
    const restHtml = (tr.restricted || []).map((x) => `<li>${esc(x)}</li>`).join('');
    return `<div class="vp-box ${isOk ? 'ok' : 'warn'}">
      <div class="vp-head">
        <span class="chip visa" style="font-weight:800">${esc(v.code)}</span>
        <span class="vp-badge ${isOk ? 'ok' : 'no'}">${esc(tr.badge)}</span>
      </div>
      <div class="vp-sec"><b>${esc(t('vpAllowed'))}</b><ul>${allowedHtml}</ul></div>
      <div class="vp-sec"><b>${esc(t('vpParttime'))}</b><div>${esc(tr.parttime || '')}</div></div>
      <div class="vp-sec"><b>${esc(t('vpRestricted'))}</b><ul>${restHtml}</ul></div>
    </div>`;
  }

  function renderD2HoursRows() {
    const rows = S.visaPerms?.d2_parttime_table || [];
    return rows.map((r) => {
      const prog = (S.lang !== 'ko' && r.prog_i18n?.[S.lang]) || r.prog_ko;
      return `<tr>
        <td><b>${esc(prog)}</b></td>
        <td>${esc(r.lang)}</td>
        <td>${esc(r.low)}</td>
        <td><b>${esc(r.base)}</b></td>
        <td>${esc(r.bonus)}</td>
        <td>${esc(r.break_time)}</td>
      </tr>`;
    }).join('');
  }

  function renderProfile() {
    $('#pf-visa').value = S.profile.visa;
    $('#pf-topik').value = S.profile.topik;
    $('#pf-area').value = S.profile.area;
    $('#pf-cats').innerHTML = S.cats.map((c) => {
      const on = S.profile.cats.includes(c.id);
      return `<button type="button" class="tag-btn" data-pcat="${esc(c.id)}" aria-pressed="${on}">${esc(catName(c.id))}</button>`;
    }).join('');

    const parts = [];
    if (S.profile.visa) parts.push(`${esc(t('pfVisaSummaryPrefix'))} <b>${esc(S.profile.visa)}</b>`);
    if (S.profile.topik !== '') {
      const tLbl = t(`topikOpt_${S.profile.topik}`);
      parts.push(`${esc(t('pfTopikSummaryPrefix'))} <b>${esc(tLbl)}</b>`);
    }
    if (S.profile.area) parts.push(`${esc(t('pfAreaSummaryPrefix'))} <b>${esc(tVal('areas', S.profile.area))}</b>`);
    if (S.profile.cats.length) parts.push(`${esc(t('pfCatsSummaryPrefix'))} <b>${S.profile.cats.map(catName).map(esc).join(', ')}</b>`);
    $('#pf-summary').innerHTML = parts.length ? parts.join(' · ') : esc(t('pfSummaryEmpty'));

    const vgHost = $('#pf-visa-guide');
    if (vgHost) {
      const vObj = (S.visaPerms?.visas || []).find((x) => x.code === S.profile.visa);
      if (vObj) {
        let extra = '';
        if (vObj.code === 'D-2') {
          extra = `<div class="table-wrap" style="margin-top:8px"><table class="e7-table" style="min-width:440px"><thead><tr><th>${esc(t('vpColProg'))}</th><th>${esc(t('vpColLang'))}</th><th>${esc(t('vpColLow'))}</th><th>${esc(t('vpColBase'))}</th><th>${esc(t('vpColBonus'))}</th><th>${esc(t('vpColBreak'))}</th></tr></thead><tbody>${renderD2HoursRows()}</tbody></table></div><p class="note" style="margin-top:6px">${esc(t('vpD2Note'))}</p>`;
        }
        vgHost.innerHTML = `<div class="note" style="font-weight:700;margin-bottom:6px">${esc(t('vpCardTitle'))}</div>${renderVisaPermBox(vObj)}${extra}`;
      } else {
        vgHost.innerHTML = '';
      }
    }

    const recCodes = new Set();
    if (S.profile.visa === 'D-2') { recCodes.add('D-10'); recCodes.add('E-7'); recCodes.add('F-2-R'); }
    else if (S.profile.visa === 'D-10') { recCodes.add('E-7'); recCodes.add('F-2-R'); }
    else if (S.profile.visa === 'E-9') { recCodes.add('E-7-4'); }
    else S.profile.cats.forEach((cid) => (S.cats.find((x) => x.id === cid)?.visas || []).forEach((v) => recCodes.add(v)));

    const routes = (S.visas?.routes || []).filter((r) => recCodes.has(r.code)).map(localizedRoute);
    $('#pf-visas').innerHTML = routes.length
      ? `<div class="note" style="font-weight:700">${esc(t('pfRecVisas'))}</div>` + routes.map((r) => `<button type="button" class="visa-link-btn" data-open-visa="${esc(r.code)}"><span><b>${esc(r.code)}</b> · ${esc(r.title)}</span><span class="visa-link-hint">${esc(t('pfRecVisasOpenHint'))}</span></button>`).join('')
      : '';
  }

  // ---------- 4. 비자·정주 노선도 · F-2-R · E-7 ----------
  function renderVisas() {
    const filterRow = $('#vp-filter-row');
    const allGrid = $('#vp-all-grid');
    if (S.visaPerms?.visas) {
      if (filterRow) {
        filterRow.innerHTML = [
          `<button type="button" class="sbtn" data-vpf="all" aria-pressed="${S.vpFilter === 'all'}">${esc(t('vpAllOpt'))}</button>`,
          ...S.visaPerms.visas.map((v) => `<button type="button" class="sbtn" data-vpf="${esc(v.code)}" aria-pressed="${S.vpFilter === v.code}">${esc(v.code)}</button>`),
        ].join('');
      }
      if (allGrid) {
        const list = S.vpFilter === 'all' ? S.visaPerms.visas : S.visaPerms.visas.filter((v) => v.code === S.vpFilter);
        allGrid.innerHTML = list.map(renderVisaPermBox).join('');
      }
    }
    const d2Body = $('#vp-d2-tbody');
    if (d2Body && S.visaPerms?.d2_parttime_table) {
      d2Body.innerHTML = renderD2HoursRows();
    }
    if (!S.visas) return;
    const disc = (S.lang !== 'ko' && S.visas.i18n?.[S.lang]?.disclaimer) || S.visas.disclaimer || '';
    $('#visa-disclaimer').textContent = disc;
    const visaListEl = $('#visa-list');
    const prevRouteEls = visaListEl.querySelectorAll('.route[data-code]');
    const hasPrevRoutes = prevRouteEls.length > 0;
    const openRoutes = new Set([...prevRouteEls].filter((el) => el.open).map((el) => el.dataset.code));
    visaListEl.innerHTML = (S.visas.routes || []).map((raw, idx) => {
      const r = localizedRoute(raw);
      const isOpen = hasPrevRoutes ? openRoutes.has(r.code) : idx === 0;
      return `<details class="route" data-code="${esc(r.code)}"${isOpen ? ' open' : ''}>
        <summary><span class="chip visa">${esc(r.code)}</span><span>${esc(r.stage)}</span><span>${esc(r.title)}</span></summary>
        <p class="note" style="margin:6px 0">${esc(r.summary)}</p>
        <ul>${r.checks.map((c) => `<li>${esc(c)}</li>`).join('')}</ul>
        <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px">${r.sources.map((s) => `<a class="sbtn" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer">${esc(s.label)} ↗</a>`).join('')}</div>
      </details>`;
    }).join('');
  }

  function renderF2r() {
    if (!S.f2r) return;
    $('#f2r-disclaimer').textContent = (S.lang !== 'ko' && S.f2r.i18n?.[S.lang]?.disclaimer) || S.f2r.disclaimer || '';
    const groups = S.f2r.groups || [];
    const totalAll = groups.reduce((acc, g) => acc + g.districts.length, 0);
    const provSel = $('#f2r-prov');
    provSel.innerHTML = `<option value="">${esc(t('f2rAllProv'))}</option>` + groups.map((g) => `<option value="${esc(g.id)}"${S.f2rProv === g.id ? ' selected' : ''}>${esc(g.province_ko)} (${g.districts.length})</option>`).join('');

    const q = S.f2rQuery.toLowerCase();
    let shownCount = 0;
    const autoOpen = Boolean(q || S.f2rProv);
    const f2rGridEl = $('#f2r-grid');
    const openF2r = new Set([...f2rGridEl.querySelectorAll('.f2r-acc[data-prov]')].filter((el) => el.open).map((el) => el.dataset.prov));
    const cards = [];
    groups.forEach((g) => {
      if (S.f2rProv && g.id !== S.f2rProv) return;
      const dists = q
        ? g.districts.filter((d) => d.toLowerCase().includes(q) || g.province_ko.toLowerCase().includes(q))
        : g.districts;
      if (!dists.length) return;
      shownCount += dists.length;
      const isOpen = autoOpen || openF2r.has(g.id);
      cards.push(`<details class="f2r-acc" data-prov="${esc(g.id)}"${isOpen ? ' open' : ''}>
        <summary>
          <span>${esc(g.province_ko)} (${dists.length})</span>
          <span style="display:inline-flex;align-items:center;gap:8px">
            <button type="button" class="chip visa" data-f2r-area="${esc(g.area)}">${esc(t('f2rViewJobs'))}</button>
            <span class="acc-chev" aria-hidden="true">▾</span>
          </span>
        </summary>
        <div class="f2r-tags">${dists.map((d) => `<span class="chip">${esc(d)}</span>`).join('')}</div>
      </details>`);
    });
    $('#f2r-count').textContent = tFmt('f2rCount', { n: shownCount, total: totalAll });
    f2rGridEl.innerHTML = cards.length ? cards.join('') : `<p class="note">${esc(t('f2rEmpty'))}</p>`;
    $('#f2r-sources').innerHTML = (S.f2r.sources || []).map((s) => `<a class="sbtn" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer">${esc(s.label)} ↗</a>`).join('');
  }

  function renderE7() {
    if (!S.e7) return;
    const tr = S.lang !== 'ko' ? S.e7.i18n?.[S.lang] : null;
    $('#e7-disclaimer').textContent = tr?.disclaimer || S.e7.disclaimer || '';
    const tips = tr?.tips || S.e7.tips_ko || [];
    $('#e7-tips').innerHTML = tips.map((x) => `<li>${esc(x)}</li>`).join('');
    const catSel = $('#e7-cat');
    catSel.innerHTML = `<option value="">${esc(t('e7AllCat'))}</option>` + S.cats.map((c) => `<option value="${esc(c.id)}"${S.e7Cat === c.id ? ' selected' : ''}>${esc(catName(c.id))}</option>`).join('');
    const items = (S.e7.items || []).filter((x) => !S.e7Cat || x.category === S.e7Cat);
    $('#e7-tbody').innerHTML = items.map((x) => `<tr>
      <td><span class="chip">${esc(catName(x.category))}</span></td>
      <td><span class="chip visa">${esc(x.visa_type)}</span></td>
      <td style="font-family:var(--mono);white-space:nowrap">${esc(x.code)}</td>
      <td><b>${esc(x.title_ko)}</b><div class="note">${esc(x.note_ko)}</div></td>
    </tr>`).join('');
  }

  // ---------- 5. 외국인 유학생 이력서·자기소개서(A4 2페이지) · 면접 · 가이드 ----------
  function formatKrDate(iso) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(iso || ''))) {
      const [y, m, d] = iso.split('-');
      return `${y}년  ${Number(m)}월  ${Number(d)}일`;
    }
    const [y] = getKstTodayIso().split('-');
    return `${y}년     월     일`;
  }

  function buildResumeText() {
    const r = S.resume;
    const lines = [
      '=== 이력서(외국인 유학생) ===',
      `한글성명(KN): ${r.name_ko}`,
      `영문성명(EN): ${r.name_en}`,
      `국적: ${r.nat}`,
      `현재 비자종류: ${r.visa}`,
      `대학교명: ${r.univ}`,
      `학과 전공: ${r.dept}`,
      `핸드폰: ${r.phone}`,
      `관계자연락처: ${r.contact}`,
      `Email: ${r.email}`,
      `학력구분: ${r.edu_type} / 취득학점: ${r.credits} / 평균학점: ${r.gpa}`,
      `입학 년/월/일: ${r.enter_date} / 졸업 년/월/일: ${r.grad_date}`,
      `한국어 역량: ${r.korean}`,
      `영어 역량: ${r.english}`,
      `운전면허취득여부: ${r.driver}`,
      `기술 자격증: ${r.cert}`,
      `수상내역: ${r.award}`,
      '',
      '=== 자기소개서 ===',
    ];
    const sections = S.resumeGuide?.sections || [
      { id: 'growth', title_ko: '성장과정' },
      { id: 'personality', title_ko: '성격의 장단점' },
      { id: 'major_career', title_ko: '전공 및 경력' },
      { id: 'aspiration', title_ko: '지원자 포부' },
      { id: 'plan', title_ko: '채용 후 활동계획' },
    ];
    sections.forEach((s) => {
      lines.push(`\n[${s.title_ko}]`);
      lines.push(String(r[s.id] || '').trim());
    });
    return lines.join('\n');
  }

  function renderResumeSheet() {
    const r = S.resume;
    const ep = S.resumeEphemeral;
    const safePhoto = ep.photo && /^data:image\//i.test(ep.photo) ? ep.photo : '';
    const photoHtml = safePhoto
      ? `<img src="${esc(safePhoto)}" alt="증명사진">`
      : `사진<br>(인쇄 전용)`;
    const signName = r.name_ko || r.name_en || '';
    const dateLine = formatKrDate(r.sign_date);
    const refTxt = '증빙서류 참조';

    const page1 = `
      <div class="a4-page">
        <h2 class="a4-title">이력서(외국인 유학생)</h2>
        <table class="a4-table">
          <tbody>
            <tr><th>한글성명(KN)</th><td>${esc(r.name_ko)}</td><td class="a4-photo" rowspan="7">${photoHtml}</td></tr>
            <tr><th>영문성명(EN)</th><td>${esc(r.name_en)}</td></tr>
            <tr><th>외국인등록번호</th><td>${esc(ep.arcNo)}</td></tr>
            <tr><th>여권번호</th><td>${esc(ep.passportNo)}</td></tr>
            <tr><th>국적</th><td>${esc(r.nat)}</td></tr>
            <tr><th>현재 비자종류</th><td>${esc(r.visa)}</td></tr>
            <tr><th>대학교명</th><td>${esc(r.univ)}</td></tr>
            <tr><th>학과 전공</th><td colspan="2">${esc(r.dept)}</td></tr>
            <tr><th>핸드폰</th><td colspan="2">${esc(r.phone)}</td></tr>
            <tr><th>관계자연락처</th><td colspan="2">${esc(r.contact)}</td></tr>
            <tr><th>Email</th><td colspan="2">${esc(r.email)}</td></tr>
            <tr><th>학력구분</th><td>${esc(r.edu_type)}</td><td class="a4-ref">${refTxt}</td></tr>
            <tr><th>취득학점</th><td>${esc(r.credits)}</td><td class="a4-ref">${refTxt}</td></tr>
            <tr><th>평균학점</th><td>${esc(r.gpa)}</td><td class="a4-ref">${refTxt}</td></tr>
            <tr><th>입학 년/월/일</th><td>${esc(r.enter_date)}</td><td class="a4-ref">${refTxt}</td></tr>
            <tr><th>졸업 년/월/일</th><td>${esc(r.grad_date)}</td><td class="a4-ref">${refTxt}</td></tr>
          </tbody>
        </table>
        <table class="a4-table">
          <tbody>
            <tr><th>한국어 역량</th><td>${esc(r.korean)}</td><td class="a4-ref">${refTxt}</td></tr>
            <tr><th>영어 역량</th><td>${esc(r.english)}</td><td class="a4-ref">${refTxt}</td></tr>
            <tr><th>운전면허취득여부</th><td>${esc(r.driver)}</td><td class="a4-ref">${refTxt}</td></tr>
            <tr><th>기술 자격증</th><td>${esc(r.cert)}</td><td class="a4-ref">${refTxt}</td></tr>
            <tr><th>수상내역</th><td>${esc(r.award)}</td><td class="a4-ref">${refTxt}</td></tr>
          </tbody>
        </table>
        <div class="a4-decl">
          <p>위 내용은 일체의 거짓이 없음 작성하여 제출함을 증명합니다.</p>
          <p>${esc(dateLine)}</p>
          <div class="a4-decl-sign">지원자 : &nbsp;&nbsp;${esc(signName)}&nbsp;&nbsp;&nbsp;&nbsp;(인 or 서명)</div>
        </div>
      </div>`;

    const sections = S.resumeGuide?.sections || [
      { id: 'growth', title_ko: '성장과정' },
      { id: 'personality', title_ko: '성격의 장단점' },
      { id: 'major_career', title_ko: '전공 및 경력' },
      { id: 'aspiration', title_ko: '지원자 포부' },
      { id: 'plan', title_ko: '채용 후 활동계획' },
    ];
    const page2 = `
      <div class="a4-page a4-page-break">
        <table class="a4-cover-top">
          <tbody>
            <tr><th>한글성명(KN) :</th><td>${esc(r.name_ko)}</td></tr>
            <tr><th>영문성명(EN) :</th><td>${esc(r.name_en)}</td></tr>
          </tbody>
        </table>
        <table class="a4-cover-table">
          <tbody>
            ${sections.map((s) => `<tr><th>${esc(s.title_ko)}</th><td>${esc(r[s.id] || '')}</td></tr>`).join('')}
          </tbody>
        </table>
      </div>`;

    $('#resume-print-area').innerHTML = page1 + page2;
  }

  function renderCoverInputs() {
    const host = $('#rs-cover-inputs');
    if (!host) return;
    const sections = S.resumeGuide?.sections || COVER_KEYS.map((id) => ({ id, title_ko: id, i18n: {} }));
    host.innerHTML = sections.map((s) => {
      const tr = s.i18n?.[S.lang] || s.i18n?.ko || {};
      const val = String(S.resume[s.id] || '');
      const label = S.lang !== 'ko' && tr.label ? `${s.title_ko} (${tr.label})` : s.title_ko;
      const bullets = Array.isArray(tr.bullets) && tr.bullets.length
        ? `<ul class="note" style="margin:0;padding-left:18px">${tr.bullets.map((b) => `<li>${esc(b)}</li>`).join('')}</ul>` : '';
      return `<div class="rs-cv-item">
        <div class="rs-cv-head">
          <b>${esc(label)}</b>
          <span class="chip" id="rs-cnt-${esc(s.id)}">${esc(tFmt('rsCharCount', { n: val.length }))}</span>
        </div>
        ${tr.tip ? `<div class="note">${esc(tr.tip)}</div>` : ''}
        ${bullets}
        <textarea data-rs="${esc(s.id)}" placeholder="${esc(s.title_ko)}">${esc(val)}</textarea>
      </div>`;
    }).join('');
  }

  function renderResume() {
    document.querySelectorAll('#resume-card [data-rs]').forEach((el) => {
      const k = el.dataset.rs;
      if (document.activeElement !== el && !el.closest('#rs-cover-inputs')) {
        el.value = S.resume[k] || '';
      }
    });
    const arcEl = $('#rs-arcNo');
    const passEl = $('#rs-passportNo');
    if (arcEl && document.activeElement !== arcEl) arcEl.value = S.resumeEphemeral.arcNo;
    if (passEl && document.activeElement !== passEl) passEl.value = S.resumeEphemeral.passportNo;
    renderCoverInputs();
    renderResumeSheet();
  }

  function renderInterview() {
    const qs = S.interviewData?.questions || [];
    const done = qs.filter((q) => String(S.interview[q.id] || '').trim().length > 0).length;
    $('#iq-prog').textContent = tFmt('iqProgress', { done, total: qs.length });
    const iqListEl = $('#iq-list');
    const prevIqEls = iqListEl.querySelectorAll('.iq-card[data-qid]');
    const hasPrevIq = prevIqEls.length > 0;
    const openIq = new Set([...prevIqEls].filter((el) => el.open).map((el) => el.dataset.qid));
    iqListEl.innerHTML = qs.map((q, idx) => {
      const tr = q.i18n?.[S.lang] || q.i18n?.ko || {};
      const val = String(S.interview[q.id] || '');
      const hasAns = val.trim().length > 0;
      const isOpen = hasPrevIq ? openIq.has(String(q.id)) : idx === 0;
      return `<details class="iq-card" data-qid="${esc(q.id)}"${isOpen ? ' open' : ''}>
        <summary>
          <span>${idx + 1}. ${esc(q.q_ko)}</span>
          <span class="chip ${hasAns ? 'ok' : ''}">${hasAns ? '✓' : '—'}</span>
        </summary>
        ${S.lang !== 'ko' && tr.q ? `<div class="note" style="margin-top:4px;font-weight:600">${esc(tr.q)}</div>` : ''}
        <div class="note" style="margin-top:6px"><b>${esc(t('iqTipLabel'))}:</b> ${esc(tr.tip || '')}</div>
        ${Array.isArray(tr.points) && tr.points.length ? `<ul class="note" style="margin:4px 0 0;padding-left:18px">${tr.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}
        <textarea data-iq="${esc(q.id)}" placeholder="${esc(t('iqAnswerPh'))}">${esc(val)}</textarea>
      </details>`;
    }).join('');
  }

  function renderGuide() {
    if (S.guide) {
      const langPack = S.lang !== 'ko' ? S.guide.i18n?.[S.lang] : null;
      $('#guide-sites').innerHTML = (S.guide.sites || []).map((s) => {
        const tr = langPack?.sites?.[s.id];
        return `<a class="site" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener noreferrer"><b>${esc(tr?.name || s.name)} ↗</b><span class="note">${esc(tr?.desc || s.desc)}</span></a>`;
      }).join('');

      let totalCk = 0, doneCk = 0;
      $('#guide-check').innerHTML = (S.guide.checklist || []).map((g, gIdx) => {
        const tr = langPack?.checklist?.[g.id];
        const groupName = tr?.group || g.group;
        const items = Array.isArray(tr?.items) && tr.items.length === g.items.length ? tr.items : (g.items || []);
        const gid = g.id || `g${gIdx}`;
        const rows = items.map((text, idx) => {
          const cid = `${gid}-${idx}`;
          const checked = S.checklist.has(cid);
          totalCk++;
          if (checked) doneCk++;
          return `<label class="ck-item${checked ? ' done' : ''}"><input type="checkbox" data-ck="${esc(cid)}"${checked ? ' checked' : ''}><span>${esc(text)}</span></label>`;
        }).join('');
        return `<div class="ck-group"><b>${esc(groupName)}</b><div class="ck-list">${rows}</div></div>`;
      }).join('');
      $('#guide-ck-prog').textContent = tFmt('guideCheckProgress', { done: doneCk, total: totalCk });
    }

    const runs = Array.isArray(S.runs?.runs) ? S.runs.runs : [];
    $('#guide-runs-meta').textContent = S.runs?.updated ? `${tFmt('guideRunsUpdated', { updated: S.runs.updated })} ▾` : '▾';
    $('#guide-runs').innerHTML = runs.length
      ? runs.slice(0, 10).map((r) => {
        const isOk = r.status === 'ok';
        const badge = `<span class="chip ${isOk ? 'ok' : 'warn'}">${esc(isOk ? t('statusOk') : t('statusError'))}</span>`;
        const det = Array.isArray(r.details) && r.details.length
          ? `<ul>${r.details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : '';
        return `<div class="run-row"><div style="display:flex;flex-wrap:wrap;gap:6px 8px;align-items:center">${badge}<b>${esc(r.label || r.job)}</b><span class="note">${esc(r.at || '')}</span></div><div>${esc(r.summary || '')}</div>${det}</div>`;
      }).join('')
      : `<p class="note">${esc(t('guideRunsEmpty'))}</p>`;

    if (S.cl) {
      $('#guide-cl').innerHTML = (S.cl.entries || []).map((e) => `<div class="cl-item"><div class="note"><b>v${esc(e.version)}</b> · ${esc(e.date)}</div><h4>${esc(e.title)}</h4><p class="note">${esc(e.summary || '')}</p><ul>${(e.items || []).map((x) => `<li>${esc(x)}</li>`).join('')}</ul></div>`).join('');
    }
  }

  function copyText(txt, toastSel) {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(txt).then(() => showToast(toastSel, t('copied'))).catch(() => {});
    } else {
      const ta = document.createElement('textarea');
      ta.value = txt; document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); showToast(toastSel, t('copied')); } catch { /* ignore */ }
      ta.remove();
    }
  }

  function bindEvents() {
    // Sidebar navigation & mobile drawer
    document.querySelectorAll('.sb-item[data-view]').forEach((b) => {
      b.onclick = () => {
        showTab(b.dataset.view);
        window.scrollTo(0, 0);
      };
    });
    $('#sb-open').onclick = () => setDrawerOpen(true);
    $('#sb-close').onclick = () => setDrawerOpen(false);
    $('#sb-backdrop').onclick = () => setDrawerOpen(false);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    });
    $('#ops-pill').onclick = () => { showTab('p-ops'); window.scrollTo(0, 0); };

    // Jobs
    $('#scope-row').onclick = (e) => {
      const b = e.target.closest('[data-scope]'); if (!b) return;
      S.scope = b.dataset.scope; S.jobPage = 1; renderJobs();
    };
    $('#clear-filters').onclick = () => {
      Object.values(S.filters).forEach((s) => s.clear());
      S.q = ''; $('#q-input').value = ''; S.jobPage = 1; renderJobs();
    };
    $('#q-input').oninput = (e) => { S.q = e.target.value.trim(); S.jobPage = 1; renderJobs(); };
    $('#sort-select').onchange = (e) => { S.sort = e.target.value; S.jobPage = 1; renderJobs(); };
    $('#jobs-pager').onclick = (e) => {
      const b = e.target.closest('[data-page]');
      if (!b || b.disabled) return;
      S.jobPage = Number(b.dataset.page) || 1;
      renderJobs();
      $('#p-jobs')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    };
    $('#fbar').onclick = (e) => { const b = e.target.closest('[data-fk]'); if (b) openFilterDlg(b.dataset.fk); };
    $('#active-filters').onclick = (e) => {
      const b = e.target.closest('[data-rm-fk]');
      if (!b) return;
      const fk = b.dataset.rmFk;
      const val = b.dataset.rmVal;
      if (S.filters[fk]) S.filters[fk].delete(val);
      S.jobPage = 1;
      renderJobs();
    };
    $('#fdlg-close').onclick = () => $('#filter-dlg').close();
    $('#fdlg-ok').onclick = () => $('#filter-dlg').close();
    $('#fdlg-reset').onclick = () => {
      if (S.activeDlg) S.filters[S.activeDlg].clear();
      $('#fdlg-opts').querySelectorAll('input').forEach((i) => { i.checked = false; i.closest('.opt').classList.remove('on'); });
      renderJobs();
    };
    $('#jobs-list').onclick = (e) => {
      const vj = e.target.closest('[data-visa-jump]');
      if (vj) { openVisaRoute(vj.dataset.visaJump); return; }
      const dt = e.target.closest('[data-detail]');
      if (dt) { openJobDlg(dt.dataset.detail); return; }
      const sv = e.target.closest('[data-save]');
      if (sv) toggleSaved(sv.dataset.save);
    };

    // Job detail dialog
    $('#jdlg-close').onclick = () => $('#job-dlg').close();
    $('#jdlg-save').onclick = () => {
      if (!S.activeJobId) return;
      toggleSaved(S.activeJobId);
      $('#jdlg-save').textContent = S.saved.has(S.activeJobId) ? t('savedBtn') : t('saveBtn');
    };
    $('#jdlg-copy').onclick = () => copyText($('#jdlg-copy').dataset.copyText || '', '#jdlg-toast');
    $('#jdlg-save-app').onclick = () => {
      if (!S.activeJobId) return;
      const status = $('#jdlg-status').value;
      const date = $('#jdlg-date').value;
      const memo = $('#jdlg-memo').value;
      S.apps[S.activeJobId] = { id: S.activeJobId, status, date, memo, custom: false, updated: getKstTodayIso() };
      S.saved.add(S.activeJobId);
      saveApps(); saveSaved();
      renderJobs(); renderTracker();
      $('#jdlg-save').textContent = t('savedBtn');
      showToast('#jdlg-toast', t('trAdded'));
    };

    // Tracker
    $('#tr-filter-row').onclick = (e) => {
      const b = e.target.closest('[data-trf]'); if (!b) return;
      S.trFilter = b.dataset.trf; renderTracker();
    };
    $('#tr-add-form').onsubmit = (e) => {
      e.preventDefault();
      const company = $('#tr-co').value.trim();
      const title = $('#tr-role').value.trim();
      const region = $('#tr-region').value.trim();
      const urlRaw = $('#tr-url').value.trim();
      if (!company || !title) { showToast('#tr-toast', t('trNeedFields'), true); return; }
      const id = `CUST-${Date.now()}`;
      S.apps[id] = {
        id, company, title, region,
        url: /^https?:\/\//i.test(urlRaw) ? urlRaw : '',
        status: 'saved', date: '', memo: '', custom: true, updated: getKstTodayIso(),
      };
      saveApps();
      e.target.reset();
      renderTracker();
      showToast('#tr-toast', t('trAdded'));
    };
    $('#tr-list').onclick = (e) => {
      const dt = e.target.closest('[data-detail]');
      if (dt) { openJobDlg(dt.dataset.detail); return; }
      const del = e.target.closest('[data-app-del]');
      if (del) {
        const id = del.dataset.appDel;
        delete S.apps[id];
        S.saved.delete(id);
        saveApps(); saveSaved();
        renderTracker(); renderJobs();
        showToast('#tr-toast', t('trRemoved'));
      }
    };
    $('#tr-list').addEventListener('change', (e) => {
      const fld = e.target.dataset?.appField;
      if (!fld) return;
      const row = e.target.closest('[data-appid]');
      if (!row || !S.apps[row.dataset.appid]) return;
      S.apps[row.dataset.appid][fld] = e.target.value;
      S.apps[row.dataset.appid].updated = getKstTodayIso();
      saveApps();
      if (fld === 'status') { renderTracker(); renderJobs(); }
    });
    $('#tr-export-csv').onclick = exportTrackerCsv;

    // Profile
    $('#pf-visa').onchange = (e) => { S.profile.visa = e.target.value; saveProfile(); renderProfile(); renderJobs(); };
    $('#pf-topik').onchange = (e) => { S.profile.topik = e.target.value; saveProfile(); renderProfile(); renderJobs(); };
    $('#pf-area').onchange = (e) => { S.profile.area = e.target.value; saveProfile(); renderProfile(); renderJobs(); };
    $('#pf-cats').onclick = (e) => {
      const b = e.target.closest('[data-pcat]'); if (!b) return;
      const id = b.dataset.pcat;
      const idx = S.profile.cats.indexOf(id);
      if (idx >= 0) S.profile.cats.splice(idx, 1); else S.profile.cats.push(id);
      saveProfile(); renderProfile(); renderJobs();
    };
    $('#pf-visas').onclick = (e) => {
      const b = e.target.closest('[data-open-visa]'); if (b) openVisaRoute(b.dataset.openVisa);
    };
    $('#pf-go-jobs').onclick = () => { S.scope = 'mine'; showTab('tab-jobs'); renderJobs(); window.scrollTo(0, 0); };
    $('#pf-reset').onclick = () => {
      S.profile = { visa: '', topik: '', area: '', cats: [] };
      saveProfile(); renderProfile(); renderJobs();
      showToast('#pf-toast', t('pfResetDone'));
    };

    // Visa permissions filter, F-2-R & E-7
    $('#vp-filter-row').onclick = (e) => {
      const b = e.target.closest('[data-vpf]'); if (!b) return;
      S.vpFilter = b.dataset.vpf;
      renderVisas();
    };
    $('#f2r-q').oninput = (e) => { S.f2rQuery = e.target.value.trim(); renderF2r(); };
    $('#f2r-prov').onchange = (e) => { S.f2rProv = e.target.value; renderF2r(); };
    $('#f2r-grid').onclick = (e) => {
      const b = e.target.closest('[data-f2r-area]'); if (!b) return;
      e.preventDefault();
      e.stopPropagation();
      Object.values(S.filters).forEach((s) => s.clear());
      S.filters.area.add(b.dataset.f2rArea);
      S.scope = 'all';
      S.jobPage = 1;
      showTab('p-jobs');
      renderJobs();
      window.scrollTo(0, 0);
    };
    $('#e7-cat').onchange = (e) => { S.e7Cat = e.target.value; renderE7(); };

    // Resume & cover letter builder (official A4 2-page form)
    $('#resume-card').addEventListener('input', (e) => {
      const id = e.target.id;
      if (id === 'rs-arcNo') { S.resumeEphemeral.arcNo = e.target.value; renderResumeSheet(); return; }
      if (id === 'rs-passportNo') { S.resumeEphemeral.passportNo = e.target.value; renderResumeSheet(); return; }
      const k = e.target.dataset?.rs;
      if (!k) return;
      S.resume[k] = e.target.value;
      saveResume();
      const cntEl = $(`#rs-cnt-${k}`);
      if (cntEl) cntEl.textContent = tFmt('rsCharCount', { n: e.target.value.length });
      renderResumeSheet();
    });
    $('#rs-photo-file').onchange = (e) => {
      const f = e.target.files?.[0];
      if (!f || !String(f.type || '').startsWith('image/')) return;
      const r = new FileReader();
      r.onload = () => {
        S.resumeEphemeral.photo = String(r.result || '');
        renderResumeSheet();
      };
      r.readAsDataURL(f);
    };
    $('#rs-photo-clear').onclick = () => {
      S.resumeEphemeral.photo = '';
      $('#rs-photo-file').value = '';
      renderResumeSheet();
    };
    $('#rs-sync-profile').onclick = () => {
      if (S.profile.visa) S.resume.visa = S.profile.visa;
      if (S.profile.topik !== '') {
        const koMap = {
          '0': 'TOPIK / KIIP 준비 중',
          '2': 'TOPIK 1~2급 / KIIP 2단계',
          '3': 'TOPIK 3급 / KIIP 3단계',
          '4': 'TOPIK 4급 / KIIP 4단계',
          '5': 'TOPIK 5~6급 / KIIP 5단계',
        };
        S.resume.korean = koMap[S.profile.topik] || `TOPIK ${S.profile.topik}급`;
      }
      saveResume();
      renderResume();
      showToast('#rs-toast', t('rsSyncedProfile'));
    };
    $('#rs-copy').onclick = () => copyText(buildResumeText(), '#rs-toast');
    $('#rs-print').onclick = () => window.print();
    $('#rs-reset').onclick = () => {
      S.resume = { ...EMPTY_RESUME };
      S.resumeEphemeral = { arcNo: '', passportNo: '', photo: '' };
      $('#rs-photo-file').value = '';
      saveResume();
      renderResume();
    };

    // Interview workbook
    $('#iq-list').addEventListener('input', (e) => {
      const id = e.target.dataset?.iq; if (!id) return;
      S.interview[id] = e.target.value;
      saveInterview();
      const qs = S.interviewData?.questions || [];
      const done = qs.filter((q) => String(S.interview[q.id] || '').trim().length > 0).length;
      $('#iq-prog').textContent = tFmt('iqProgress', { done, total: qs.length });
    });
    $('#iq-reset').onclick = () => { S.interview = {}; saveInterview(); renderInterview(); };

    // Guide checklist
    $('#guide-check').onchange = (e) => {
      const inp = e.target;
      if (!inp.matches('[data-ck]')) return;
      const id = inp.dataset.ck;
      if (inp.checked) S.checklist.add(id); else S.checklist.delete(id);
      saveChecklist(); renderGuide();
    };
    $('#guide-ck-reset').onclick = () => { S.checklist.clear(); saveChecklist(); renderGuide(); };
  }

  async function boot() {
    loadLocal();
    initLangAndTheme();
    bindEvents();
    const fetchJson = (u) => fetch(u, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const [config, i18n, cats, visas, visaPerms, f2r, e7, interviewData, resumeGuide, guide, cl, brief, runs] = await Promise.all([
      fetchJson('config.json'),
      fetchJson('data/i18n.json'),
      fetchJson('data/job_categories.json'),
      fetchJson('data/visa_routes.json'),
      fetchJson('data/visa_permissions.json'),
      fetchJson('data/f2r_regions.json'),
      fetchJson('data/e7_occupations.json'),
      fetchJson('data/interview_qa.json'),
      fetchJson('data/resume_guide.json'),
      fetchJson('data/prep_guide.json'),
      fetchJson('data/changelog.json'),
      fetchJson('data.json'),
      fetchJson('ops/runs.json'),
    ]);
    if (config && typeof config === 'object') S.config = config;
    if (i18n) S.i18n = i18n;
    if (cats?.categories) S.cats = cats.categories;
    if (visas) S.visas = visas;
    if (visaPerms) S.visaPerms = visaPerms;
    if (f2r) S.f2r = f2r;
    if (e7) S.e7 = e7;
    if (interviewData) S.interviewData = interviewData;
    if (resumeGuide) S.resumeGuide = resumeGuide;
    if (guide) S.guide = guide;
    if (cl) S.cl = cl;
    if (brief) S.brief = brief;
    if (runs) S.runs = runs;
    applyI18n();
    renderAll();
    if ('serviceWorker' in navigator && location.protocol === 'https:') {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }
  boot();
})();
