import {
  DATA_PATH,
  ISO_DATE_RE,
  addDaysIso,
  appendRunLog,
  applyEmpInfo,
  classifyIntlCategory,
  daysUntil,
  extractAddressFromText,
  extractIncruitCompanyUrl,
  extractIntlEvidence,
  extractKoreanReq,
  extractLangTags,
  extractPayFromText,
  extractPerks,
  getKstNow,
  isDryRun,
  nextMonOrThuKst,
  normCo,
  parseArea,
  parseEmpCountFromIncruitCompany,
  parseEmpCountFromJobKorea,
  parseEmpCountFromSaraminAjax,
  parseEmpCountFromWork24,
  propagateEmpCountsByCompany,
  readJson,
  sanitizeSearchUrl,
  stripBoilerplateHtml,
  writeJson,
  writeOutputs,
} from './common.mjs';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const { today, dow } = getKstNow();
const dryRun = isDryRun();
const freshRun = process.argv.includes('--fresh');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const EXCLUDE_RE = /재개발|재건축|불법|도박|성인|유흥|다단계|대리운전|택배\s*지입/i;
const OVERSEAS_WORK_RE = /필리핀\s*\/?\s*세부|태국\s*방[콕콬]\s*근무|미국\s*현장|해외\s*현장\s*(?:기술|플랜트)|해외\s*주재원/i;

function decodeHtml(str) {
  return String(str || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\s+/g, ' ').trim();
}

async function fetchHtml(url, encoding = 'utf-8') {
  const res = await fetch(url, {
    headers: { 'User-Agent': UA, Accept: 'text/html,application/xhtml+xml,*/*;q=0.8', 'Accept-Language': 'ko-KR,ko;q=0.9,en;q=0.5' },
    redirect: 'follow',
    signal: AbortSignal.timeout(12000),
  });
  if (res.status === 403 || res.status === 429) {
    const err = new Error(`HTTP ${res.status}`);
    err.rateLimited = true;
    throw err;
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = await res.arrayBuffer();
  return new TextDecoder(encoding).decode(buf);
}

function normalizeEdu(raw) {
  const s = String(raw || '').trim();
  if (!s || /무관/.test(s)) return '학력무관';
  if (/전문|초대졸|2~3년|2년/.test(s)) return '초대졸↑';
  if (/대졸|학사|4년/.test(s)) return '대졸↑';
  if (/고졸|고등/.test(s)) return '고졸↑';
  return s.slice(0, 20);
}

function parseMonthDayDeadline(mm, dd) {
  const m = parseInt(mm, 10), d = parseInt(dd, 10);
  if (!m || !d || m > 12 || d > 31) return '미기재';
  const [curY, curM] = today.split('-').map(Number);
  const y = curM >= 11 && m <= 2 ? curY + 1 : curY;
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

function parseWork24Pay(raw) {
  const s = String(raw || '').replace(/,/g, '').replace(/\s+/g, ' ').trim();
  let m;
  if ((m = s.match(/월급?\s*(\d+)(?:\s*~\s*(\d+))?\s*만원(\s*이상)?/))) {
    return `월 ${Number(m[1]).toLocaleString()}${m[2] ? '~' + Number(m[2]).toLocaleString() : ''}만원${m[3] ? '↑' : ''}`;
  }
  if ((m = s.match(/연봉\s*(\d+)(?:\s*~\s*(\d+))?\s*만원(\s*이상)?/))) {
    return `연봉 ${Number(m[1]).toLocaleString()}${m[2] ? '~' + Number(m[2]).toLocaleString() : ''}만원${m[3] ? '↑' : ''}`;
  }
  if ((m = s.match(/시급\s*(\d+)\s*원(\s*이상)?/))) {
    return `시급 ${Number(m[1]).toLocaleString()}원${m[2] ? ' 이상' : ''}`;
  }
  return s || '미기재';
}

function enrichPosting(c, detailText = '') {
  const full = `${c.company} ${c.title} ${c.sector || ''} ${c.note || ''} ${detailText}`;
  if (EXCLUDE_RE.test(full) || OVERSEAS_WORK_RE.test(`${c.company} ${c.title} ${c.region}`)) return null;
  const ev = extractIntlEvidence(`${c.company} ${c.title}`, `${c.sector || ''} ${c.note || ''} ${detailText}`);
  if (!ev) return null;
  if ((!c.pay || c.pay === '내규' || c.pay === '미기재') && detailText) {
    const foundPay = extractPayFromText(detailText);
    if (foundPay) c.pay = foundPay;
  }
  const addr = extractAddressFromText(detailText);
  if (addr) c.address = addr;
  c.area = parseArea(c.region);
  c.category = classifyIntlCategory(c.title, '', c.sector);
  c.visa_tags = ev.tags;
  c.intl_basis = ev.basis;
  c.korean_req = extractKoreanReq(full);
  c.lang_reqs = extractLangTags(full);
  c.perks = extractPerks(full, c.employment);
  c.first_seen = c.first_seen || today;
  delete c.sector;
  return c;
}

async function collectWork24(existingIds, checks) {
  const keywords = ['외국인', '유학생', 'E-7', 'F-2-R', 'TOPIK', '비자 지원'];
  const rawList = [];
  let okQ = 0;
  for (const kw of keywords) {
    const url = `https://www.work24.go.kr/wk/a/b/1200/retriveDtlEmpSrchList.do?srcKeyword=${encodeURIComponent(kw)}&resultCnt=50&sortField=DATE&sortOrderBy=DESC`;
    try {
      const html = await fetchHtml(url);
      okQ++;
      const rows = html.match(/<tr[^>]*id="list\d+"[\s\S]*?<\/tr>/gi) || [];
      for (const tr of rows) {
        const chk = tr.match(/id="chkboxWantedAuthNo\d+"\s+value="([^"]+)"/);
        const hrefM = tr.match(/href="(\/wk\/a\/b\/1500\/empDetailAuthView\.do\?[^"]+)"/);
        if (!chk || !hrefM) continue;
        const parts = decodeHtml(chk[1]).split('|');
        const authNo = (parts[0] || '').trim();
        if (!authNo) continue;
        const memM = tr.match(/<li class="member">([\s\S]*?)<\/li>/i);
        const mems = memM ? [...memM[1].matchAll(/<span class="item sm">([\s\S]*?)<\/span>/gi)].map((m) => decodeHtml(m[1])) : [];
        const payM = tr.match(/<li class="dollar">[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/i);
        const siteM = tr.match(/<li class="site">\s*<p>([\s\S]*?)<\/p>/i);
        const dlM = tr.match(/마감일\s*:\s*(\d{4}-\d{2}-\d{2})/);
        const isOpen = /var wantedYn = 'Y'/.test(tr) || /var date = '2099/.test(tr);
        rawList.push({
          id: `W24-${authNo}`,
          company: (parts[2] || '').trim(),
          title: parts.slice(3).join('|').trim(),
          region: siteM ? decodeHtml(siteM[1]) : '미기재',
          career: mems[0] || '경력무관',
          education: normalizeEdu(mems[1] || '학력무관'),
          employment: '정규직',
          pay: parseWork24Pay(payM ? decodeHtml(payM[1]) : ''),
          deadline: isOpen ? '상시' : (dlM ? dlM[1] : '미기재'),
          note: '',
          verified: false,
          source: '고용24',
          url: `https://www.work24.go.kr${hrefM[1].replace(/&amp;/g, '&')}`,
        });
      }
      await sleep(300);
    } catch (e) {
      checks.push(`고용24(${kw}) 실패: ${e.message}`);
    }
  }
  const uniq = new Map();
  for (const c of rawList) if (!uniq.has(c.id)) uniq.set(c.id, c);
  const items = [];
  let detailCount = 0;
  for (const c of uniq.values()) {
    let detailTxt = '';
    if (!existingIds.has(c.id) && detailCount < 30) {
      try {
        const h = await fetchHtml(c.url);
        detailCount++;
        applyEmpInfo(c, parseEmpCountFromWork24(h));
        if (/기간의 정함이 없는/.test(h)) c.employment = '정규직(기간의 정함 없음)';
        detailTxt = stripBoilerplateHtml(h).slice(0, 6000);
        c.verified = true;
        await sleep(200);
      } catch {
        // leave unverified
      }
    }
    const enriched = enrichPosting(c, detailTxt);
    if (enriched) items.push(enriched);
  }
  checks.push(`고용24: 검색 ${okQ}/${keywords.length} 성공, 상세 ${detailCount}건 확인, 채택 ${items.length}건`);
  return { ok: okQ > 0, items };
}

async function collectJobKorea(existingIds, checks) {
  const keywords = ['외국인 채용', '유학생 E-7', 'F-2-R', 'TOPIK', '비자 지원', '외국인 제조 생산', '외국인 해외영업', '호텔 외국인'];
  const rawList = [];
  let okQ = 0;
  for (const kw of keywords) {
    const url = `https://www.jobkorea.co.kr/Search/?tabType=recruit&stext=${encodeURIComponent(kw)}`;
    try {
      const html = await fetchHtml(url);
      okQ++;
      const cards = html.split('data-sentry-component="CardJob"').slice(1);
      for (const card of cards) {
        const idM = card.match(/GI_Read\/(\d+)/);
        if (!idM) continue;
        const id = `JK-${idM[1]}`;
        const links = [...card.matchAll(/<a[^>]+href="https?:\/\/www\.jobkorea\.co\.kr\/Recruit\/GI_Read\/\d+[^"]*"[^>]*>([\s\S]*?)<\/a>/gi)]
          .map((m) => decodeHtml(m[1])).filter(Boolean);
        const title = links[0] || '', company = links[1] || '';
        if (!title || !company) continue;
        const spans = [...card.matchAll(/<span[^>]*>([^<]+)<\/span>/gi)].map((m) => decodeHtml(m[1])).filter(Boolean);
        const region = spans.find((s) => /^(서울|경기|인천|충남|충북|대전|세종|부산|대구|광주|울산|강원|전북|전남|경북|경남|제주)/.test(s)) || '미기재';
        const career = spans.find((s) => /^(신입|경력)/.test(s)) || '경력무관';
        rawList.push({
          id, company, title, region, career, education: '학력무관', employment: '정규직',
          pay: '내규', deadline: '미기재', note: '', verified: false, source: '잡코리아',
          url: `https://www.jobkorea.co.kr/Recruit/GI_Read/${idM[1]}`,
        });
      }
      await sleep(450);
    } catch (e) {
      checks.push(`잡코리아(${kw}) 실패: ${e.message}`);
      if (e.rateLimited) break;
    }
  }
  const uniq = new Map();
  for (const c of rawList) if (!uniq.has(c.id)) uniq.set(c.id, c);
  const items = [];
  let detailCount = 0;
  for (const c of uniq.values()) {
    let detailTxt = '';
    if (!existingIds.has(c.id) && detailCount < 25) {
      try {
        const h = await fetchHtml(c.url);
        detailCount++;
        applyEmpInfo(c, parseEmpCountFromJobKorea(h));
        const ld = [...h.matchAll(/<script[^>]+type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
        for (const blk of ld) {
          if (!/"JobPosting"/.test(blk)) continue;
          try {
            const jp = JSON.parse(blk);
            if (jp.educationRequirements) c.education = normalizeEdu(jp.educationRequirements);
            const vt = String(jp.validThrough || '').slice(0, 10);
            if (ISO_DATE_RE.test(vt)) c.deadline = vt >= addDaysIso(today, 180) ? '상시' : vt;
            detailTxt += ' ' + stripBoilerplateHtml(String(jp.description || '')).slice(0, 2500);
          } catch { /* ignore */ }
        }
        if (!detailTxt.trim()) detailTxt = stripBoilerplateHtml(h).slice(0, 4000);
        c.verified = true;
        await sleep(250);
      } catch { /* ignore */ }
    }
    const enriched = enrichPosting(c, detailTxt);
    if (enriched) items.push(enriched);
  }
  checks.push(`잡코리아: 검색 ${okQ}/${keywords.length} 성공, 상세 ${detailCount}건 확인, 채택 ${items.length}건`);
  return { ok: okQ > 0, items };
}

async function collectSaramin(existingIds, checks) {
  const keywords = ['외국인 채용', '유학생', 'E-7 비자', 'F-2-R', '비자지원', 'TOPIK', '외국인 기숙사'];
  const rawList = [];
  let okQ = 0;
  for (const kw of keywords) {
    const url = `https://www.saramin.co.kr/zf_user/search/recruit?searchword=${encodeURIComponent(kw)}&recruitSort=reg_dt`;
    try {
      const html = await fetchHtml(url);
      okQ++;
      const cards = html.split('<div class="item_recruit"').slice(1);
      for (const card of cards) {
        const idM = card.match(/value="(\d+)"/);
        if (!idM) continue;
        const recIdx = idM[1];
        const titM = card.match(/<h2 class="job_tit"[\s\S]*?<a[^>]*title="([^"]+)"/i) || card.match(/<h2 class="job_tit"[\s\S]*?<span>([\s\S]*?)<\/span>/i);
        const corpM = card.match(/<strong class="corp_name"[\s\S]*?<a[^>]*>([\s\S]*?)<\/a>/i);
        if (!titM || !corpM) continue;
        const dlM = card.match(/<div class="job_date"[\s\S]*?<span class="date">([\s\S]*?)<\/span>/i);
        const dlRaw = dlM ? decodeHtml(dlM[1]) : '';
        const mdM = dlRaw.match(/(\d{1,2})\/(\d{1,2})/);
        const deadline = mdM ? parseMonthDayDeadline(mdM[1], mdM[2]) : (/상시|채용시/.test(dlRaw) ? '상시' : '미기재');
        const condM = card.match(/<div class="job_condition">([\s\S]*?)<\/div>/i);
        const conds = condM ? [...condM[1].matchAll(/<span[^>]*>([\s\S]*?)<\/span>/gi)].map((m) => decodeHtml(m[1])).filter(Boolean) : [];
        const sectorM = card.match(/<div class="job_sector">([\s\S]*?)<\/div>/i);
        const region = conds[0] || '미기재';
        const career = conds.find((s) => /신입|경력/.test(s)) || '경력무관';
        const eduRaw = conds.find((s) => /학력|고졸|초대졸|대졸|무관/.test(s)) || '학력무관';
        const employment = conds.find((s) => /정규직|계약직|인턴|아르바이트|파견/.test(s)) || '미기재';
        rawList.push({
          id: `SRI-${recIdx}`,
          company: decodeHtml(corpM[1]),
          title: decodeHtml(titM[1]),
          sector: sectorM ? decodeHtml(sectorM[1]) : '',
          region, career, education: normalizeEdu(eduRaw), employment,
          pay: '내규', deadline, note: '',
          verified: Boolean(region !== '미기재' && employment !== '미기재' && deadline !== '미기재'),
          source: '사람인',
          url: `https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=${recIdx}`,
        });
      }
      await sleep(450);
    } catch (e) {
      checks.push(`사람인(${kw}) 실패: ${e.message}`);
      if (e.rateLimited) break;
    }
  }
  const uniq = new Map();
  for (const c of rawList) if (!uniq.has(c.id)) uniq.set(c.id, c);
  const items = [];
  let empCount = 0;
  for (const c of uniq.values()) {
    let detailTxt = '';
    const recM = c.url.match(/rec_idx=(\d+)/);
    if (!existingIds.has(c.id) && empCount < 25 && recM) {
      try {
        const res = await fetch('https://www.saramin.co.kr/zf_user/jobs/relay/view-ajax', {
          method: 'POST',
          headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8', 'X-Requested-With': 'XMLHttpRequest', Referer: c.url },
          body: `rec_idx=${recM[1]}&rec_seq=0`,
          signal: AbortSignal.timeout(10000),
        });
        if (res.status === 403 || res.status === 429) break;
        if (res.ok) {
          empCount++;
          const ajaxHtml = await res.text();
          applyEmpInfo(c, parseEmpCountFromSaraminAjax(ajaxHtml));
          detailTxt = stripBoilerplateHtml(ajaxHtml).slice(0, 6000);
        }
        await sleep(200);
      } catch { /* ignore */ }
    }
    const enriched = enrichPosting(c, detailTxt);
    if (enriched) items.push(enriched);
  }
  checks.push(`사람인: 검색 ${okQ}/${keywords.length} 성공, 사원수 ${empCount}건 확인, 채택 ${items.length}건`);
  return { ok: okQ > 0, items };
}

async function collectIncruit(existingIds, checks) {
  const keywords = ['외국인 채용', '유학생', 'E-7 비자', '비자지원', '외국인 생산'];
  const rawList = [];
  let okQ = 0;
  for (const kw of keywords) {
    const url = `https://search.incruit.com/list/search.asp?col=job&kw=${encodeURIComponent(kw)}`;
    try {
      const html = await fetchHtml(url, 'euc-kr');
      okQ++;
      const rows = html.match(/<ul class="c_row"[\s\S]*?<\/ul>/gi) || [];
      for (const row of rows) {
        const jobnoM = row.match(/jobno="(\d+)"/i);
        const coM = row.match(/class="cpname"[^>]*>([\s\S]*?)<\/a>/i);
        const titM = row.match(/href="https?:\/\/job\.incruit\.com\/jobdb_info\/jobpost\.asp\?job=\d+[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
        if (!jobnoM || !coM || !titM) continue;
        const mdM = row.match(/<div class="cl_md">([\s\S]*?)<\/div>/i);
        const spans = mdM ? [...mdM[1].matchAll(/<span>([\s\S]*?)<\/span>/gi)].map((m) => decodeHtml(m[1])).filter(Boolean) : [];
        const lastM = row.match(/<div class="cell_last">([\s\S]*?)<\/div>/i);
        const lastTxt = lastM ? decodeHtml(lastM[1]) : '';
        const mdDl = lastTxt.match(/(\d{1,2})\/(\d{1,2})/);
        rawList.push({
          id: `INC-${jobnoM[1]}`,
          company: decodeHtml(coM[1]),
          title: decodeHtml(titM[1]),
          region: spans[0] || '미기재',
          career: spans[1] || '경력무관',
          education: normalizeEdu(spans[2] || ''),
          employment: spans[3] || '미기재',
          pay: '내규',
          deadline: mdDl ? parseMonthDayDeadline(mdDl[1], mdDl[2]) : (/상시|채용시/.test(lastTxt) ? '상시' : '미기재'),
          note: '',
          verified: true,
          source: '인크루트',
          url: `https://job.incruit.com/jobdb_info/jobpost.asp?job=${jobnoM[1]}`,
        });
      }
      await sleep(400);
    } catch (e) {
      checks.push(`인크루트(${kw}) 실패: ${e.message}`);
      if (e.rateLimited) break;
    }
  }
  const uniq = new Map();
  for (const c of rawList) if (!uniq.has(c.id)) uniq.set(c.id, c);
  const items = [];
  let empCount = 0;
  for (const c of uniq.values()) {
    let detailTxt = '';
    if (!existingIds.has(c.id) && empCount < 15) {
      try {
        const h = await fetchHtml(c.url, 'euc-kr');
        detailTxt = stripBoilerplateHtml(h).slice(0, 6000);
        const coUrl = extractIncruitCompanyUrl(h);
        if (coUrl) {
          const ch = await fetchHtml(coUrl, 'euc-kr');
          empCount++;
          applyEmpInfo(c, parseEmpCountFromIncruitCompany(ch));
        }
        await sleep(200);
      } catch { /* ignore */ }
    }
    const enriched = enrichPosting(c, detailTxt);
    if (enriched) items.push(enriched);
  }
  checks.push(`인크루트: 검색 ${okQ}/${keywords.length} 성공, 사원수 ${empCount}건 확인, 채택 ${items.length}건`);
  return { ok: okQ > 0, items };
}

// ---------- 실행 ----------
const data = readJson(DATA_PATH);
const existing = freshRun ? [] : (Array.isArray(data.items) ? data.items : []);
const existingIds = new Set(existing.map((x) => String(x.id)));
const existingKeys = new Set(existing.map((x) => `${normCo(x.company)}|${String(x.title || '').replace(/\s+/g, '')}`));
const checks = [];

const results = await Promise.all([
  collectWork24(existingIds, checks),
  collectJobKorea(existingIds, checks),
  collectSaramin(existingIds, checks),
  collectIncruit(existingIds, checks),
]);

const kept = existing.filter((it) => {
  const d = daysUntil(it.deadline, today);
  return d === null || d >= 0;
});
for (const it of kept) {
  it.category = classifyIntlCategory(it.title, it.note || '');
}
const expiredRemoved = existing.length - kept.length;

let added = 0;
for (const r of results) {
  for (const it of r.items) {
    sanitizeSearchUrl(it);
    const key = `${normCo(it.company)}|${String(it.title || '').replace(/\s+/g, '')}`;
    if (existingIds.has(it.id) || existingKeys.has(key)) continue;
    existingIds.add(it.id);
    existingKeys.add(key);
    kept.push(it);
    added++;
  }
}

propagateEmpCountsByCompany(kept);

const okSources = results.filter((r) => r.ok).length;
const nextRound = (data.round || 0) + 1;
const nextRun = `${nextMonOrThuKst(today, dow)} 10:00`;

if (!dryRun && (added > 0 || expiredRemoved > 0 || okSources > 0)) {
  data.brief_date = today;
  data.brief_label = `${today} (${nextRound}회차)`;
  data.round = nextRound;
  data.next_run = nextRun;
  data.sources_checked = checks;
  data.items = kept;
  writeJson(DATA_PATH, data, 2);
}

const summary = `${nextRound}회차(${today}) 수집 완료 · 신규 ${added}건 추가, 마감 ${expiredRemoved}건 정리 (총 ${kept.length}건 · 출처 ${okSources}/4곳)`;
const changed = added > 0 || expiredRemoved > 0;
const runsChanged = appendRunLog({
  job: 'jobs-collect',
  label: '유학생 채용공고 정기 수집 (4대 출처)',
  status: okSources > 0 ? 'ok' : 'error',
  changed,
  summary,
  details: checks,
});

writeOutputs({ changed: String(changed), runs_changed: String(runsChanged) });
console.log(JSON.stringify({ ok: okSources > 0, dryRun, today, round: nextRound, added, expiredRemoved, total: kept.length, okSources, checks }, null, 2));
