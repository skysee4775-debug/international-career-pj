import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_PATH = path.join(REPO_ROOT, 'app', 'data.json');
export const RUNS_PATH = path.join(REPO_ROOT, 'app', 'ops', 'runs.json');
export const CHANGELOG_PATH = path.join(REPO_ROOT, 'app', 'data', 'changelog.json');
export const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** Returns true when DRY_RUN=1 or DRY_RUN=true is set (or --dry-run CLI flag). */
export function isDryRun() {
  return process.env.DRY_RUN === '1' || process.env.DRY_RUN === 'true' || process.argv.includes('--dry-run');
}

/** Returns current date/time parts in Asia/Seoul (UTC+9). */
export function getKstNow(date = new Date()) {
  const dtf = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(dtf.formatToParts(date).map((p) => [p.type, p.value]));
  const today = `${parts.year}-${parts.month}-${parts.day}`;
  const hh = parts.hour === '24' ? '00' : parts.hour;
  const nowStr = `${today} ${hh}:${parts.minute} KST`;
  const [y, m, d] = today.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return { today, nowStr, dow };
}

/** Adds whole calendar days to a YYYY-MM-DD date string. */
export function addDaysIso(isoDate, days) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Returns the next Monday or Thursday YYYY-MM-DD strictly after todayIso. */
export function nextMonOrThuKst(todayIso, dow) {
  const dMon = (1 - dow + 7) % 7 || 7;
  const dThu = (4 - dow + 7) % 7 || 7;
  return addDaysIso(todayIso, Math.min(dMon, dThu));
}

/** Returns calendar days from todayIso to ISO date dl (or null if non-ISO). */
export function daysUntil(dl, todayIso) {
  const s = String(dl || '').trim();
  if (!ISO_DATE_RE.test(s)) return null;
  return Math.round((Date.parse(`${s}T00:00:00Z`) - Date.parse(`${todayIso}T00:00:00Z`)) / 86400000);
}

/** Returns calendar days elapsed from ISO date firstSeen to todayIso (or 999 if non-ISO). */
export function ageDays(firstSeen, todayIso) {
  const s = String(firstSeen || '').trim();
  if (!ISO_DATE_RE.test(s)) return 999;
  return Math.max(0, Math.round((Date.parse(`${todayIso}T00:00:00Z`) - Date.parse(`${s}T00:00:00Z`)) / 86400000));
}

/** Normalizes company names for deduplication across portals. */
export const normCo = (c) => String(c || '').replace(/\s|㈜|\(주\)|\(유\)|주식회사|유한회사/g, '').toLowerCase();

const SEARCH_CO_NOISE_RE = /㈜|\(주\)|\(유\)|\(사\)|\(재\)|주식회사|유한회사|사단법인/g;
const SEARCH_ROLE_STOP_RE = /^(?:모집|채용|구인|사원|직원|정규직|계약직|신입|경력|무관|경력무관|주5일|주간|야간|고정|공고|인재|담당자|담당|부문|가능|우대|급구|및|등|팀|부|점|인원|구함|모집합니다|근무|인근|외국인|유학생)$/;

/** Normalizes a company name into a clean search keyword without legal suffixes or trailing branch tokens. */
export function cleanSearchCompany(company) {
  return String(company || '')
    .replace(SEARCH_CO_NOISE_RE, ' ')
    .replace(/\s+[^\s]+점$/u, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Builds a clean whole-word search query without slicing mid-word. */
export function buildCleanSearchQuery(company, title, maxKeywords = 1) {
  const co = cleanSearchCompany(company);
  const coNorm = co.replace(/\s+/g, '').toLowerCase();
  const stripped = String(title || '')
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/[\/·,&+|~!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const kws = [];
  for (const raw of stripped.split(' ')) {
    const tok = raw.trim();
    if (!tok || tok.length < 2) continue;
    if (SEARCH_ROLE_STOP_RE.test(tok)) continue;
    const tokLow = tok.toLowerCase();
    if (coNorm && (coNorm.includes(tokLow) || tokLow.includes(coNorm))) continue;
    if (!kws.includes(tok)) kws.push(tok);
    if (kws.length >= maxKeywords) break;
  }
  return [co, ...kws].filter(Boolean).join(' ').trim();
}

/** Fixes truncated or noisy Saramin search fallback URLs in-place. Returns true if changed. */
export function sanitizeSearchUrl(item) {
  const rawUrl = String(item?.url || '').trim();
  if (!/^https?:\/\/(?:www\.)?saramin\.co\.kr\/zf_user\/search\/recruit\b/i.test(rawUrl)) return false;
  let u;
  try {
    u = new URL(rawUrl);
  } catch {
    return false;
  }
  const sw = String(u.searchParams.get('searchword') || '').trim();
  const co = cleanSearchCompany(item?.company);
  if (sw && sw === co) return false;
  const tokens = sw ? sw.split(/\s+/) : [];
  const lastTok = tokens[tokens.length - 1] || '';
  const titleWords = String(item?.title || '').split(/[\s\/·,&()[\]]+/).filter(Boolean);
  const looksTruncated = Boolean(
    lastTok &&
    !titleWords.includes(lastTok) &&
    titleWords.some((w) => w.startsWith(lastTok) && w.length > lastTok.length),
  );
  const needsClean = !sw || /\(주\)|\(유\)|㈜|\[|\]|&\s*$/.test(sw) || tokens.length > 2 || looksTruncated;
  if (!needsClean) return false;
  const cleanQ = buildCleanSearchQuery(item?.company, item?.title, 1) || co;
  if (!cleanQ || cleanQ === sw) return false;
  u.searchParams.set('searchword', cleanQ);
  const nextUrl = u.toString();
  if (nextUrl === rawUrl) return false;
  item.url = nextUrl;
  return true;
}

/** Parses pay string into normalized unit and KRW 10k amounts (monthly, annual). */
export function parsePayInfo(p) {
  const s = String(p || '').trim();
  let m;
  if ((m = s.match(/^월(?:급)?\s*([\d,]+)(?:\s*~\s*[\d,]+)?\s*(만)?원?/))) {
    let n = +m[1].replace(/,/g, '');
    if (!m[2] && n >= 10000) n /= 10000;
    return { unit: 'monthly', monthly: Math.round(n), annual: Math.round(n * 12) };
  }
  if ((m = s.match(/^연(?:봉)?\s*([\d,]+)(?:\s*~\s*[\d,]+)?\s*(만)?원?/))) {
    let n = +m[1].replace(/,/g, '');
    if (!m[2] && n >= 10000) n /= 10000;
    return { unit: 'annual', monthly: Math.round(n / 12), annual: Math.round(n) };
  }
  if ((m = s.match(/^시급\s*([\d,]+)/))) {
    const h = +m[1].replace(/,/g, '');
    return { unit: 'hourly', monthly: Math.round((h * 209) / 10000), annual: Math.round((h * 209 * 12) / 10000) };
  }
  if ((m = s.match(/^일급\s*([\d,]+)/))) {
    const d = +m[1].replace(/,/g, '');
    return { unit: 'daily', monthly: Math.round((d * 22) / 10000), annual: Math.round((d * 22 * 12) / 10000) };
  }
  return { unit: 'none', monthly: null, annual: null };
}

/** Maps a region string into a broad Korean province/metro bucket. */
export function parseArea(region) {
  const r = String(region || '').trim();
  if (/^서울|^서울특별시/.test(r)) return '서울';
  if (/^인천|^인천광역시/.test(r)) return '인천';
  if (/^경기|^경기도/.test(r)) return '경기';
  if (/^충남|^충청남도|^대전|^세종/.test(r)) return '충남·대전·세종';
  if (/^충북|^충청북도/.test(r)) return '충북';
  if (/^부산|^울산|^경남|^경상남도/.test(r)) return '부산·울산·경남';
  if (/^대구|^경북|^경상북도/.test(r)) return '대구·경북';
  if (/^광주|^전남|^전북|^전라/.test(r)) return '호남';
  if (/^강원/.test(r)) return '강원';
  if (/^제주/.test(r)) return '제주';
  return '기타';
}

// ---------- 유학생 전용 신규 파서 ----------

/** Removes nav/header/footer/script/style boilerplate and portal footer tails before text extraction. */
export function stripBoilerplateHtml(html) {
  let s = String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ');
  const cutIdx = s.search(/패밀리\s*사이트|family\s*site/i);
  if (cutIdx > 200) s = s.slice(0, cutIdx);
  return s
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extracts street address near 근무지역/근무지 labels in posting body text. */
export function extractAddressFromText(text) {
  const s = String(text || '').replace(/\s+/g, ' ');
  const m = s.match(/근무(?:지역|지)\s*[:：]?\s*((?:서울|경기|인천|충남|충북|충청남?도?|충청북?도?|대전|세종|부산|울산|경남|경북|경상남?도?|경상북?도?|대구|광주|전남|전북|전라남?도?|전라북?도?|강원|제주)[^\nㆍ·|]{4,55}?(?:\d+(?:-\d+)?(?:\s*번길\s*\d+)?|\d+층|\d+호))/);
  if (!m) return '';
  return m[1].replace(/\s*급여.*$/,'').replace(/\s*고용형태.*$/,'').trim().slice(0, 70);
}

/** Extracts visa & foreigner-eligibility tags ONLY when explicitly mentioned in text. */
export function extractVisaTags(text) {
  const s = String(text || '');
  const tags = [];
  const push = (t) => { if (!tags.includes(t)) tags.push(t); };
  if (/\bE-?7-?4\b/i.test(s)) push('E-7-4');
  if (/(?<![A-Za-z0-9])E-?7(?!-?4)\b/i.test(s) || /특정활동/.test(s)) push('E-7');
  if (/\bF-?2-?R\b/i.test(s) || /지역특화형/.test(s)) push('F-2-R');
  if (/\bD-?10\b/i.test(s) || /구직\s*비자/.test(s)) push('D-10');
  if (/(?<![A-Za-z0-9])F-?2(?!-?R)\b/i.test(s)) push('F-2');
  if (/(?<![A-Za-z0-9])F-?4\b/i.test(s)) push('F-4');
  if (/(?<![A-Za-z0-9])F-?5\b/i.test(s)) push('F-5');
  if (/(?<![A-Za-z0-9])F-?6\b/i.test(s)) push('F-6');
  if (/비자\s*(?:지원|발급|전환|스폰|갱신|가능)/.test(s)) push('비자 지원');
  if (/외국인\s*(?:가능|우대|채용|모집|전용|환영|근로자\s*채용)|유학생\s*(?:가능|우대|채용|모집)/.test(s)) push('외국인 가능');
  return tags;
}

const STRICT_INTL_RE = /외국인|유학생|E-?7|E-?7-?4|F-?2-?R|D-?10|비자\s*(?:지원|발급|전환|가능|스폰|갱신)|TOPIK|토픽|KIIP|사회통합프로그램|다문화/i;

/** Returns explicit evidence summary explaining why a posting was included as foreigner-friendly, or null. */
export function extractIntlEvidence(title, bodyText = '') {
  const t = String(title || '');
  const b = String(bodyText || '');
  const reasons = [];
  const tMatch = t.match(STRICT_INTL_RE);
  if (tMatch) reasons.push(`제목: "${tMatch[0].trim()}"`);
  const bMatch = b.match(STRICT_INTL_RE);
  if (bMatch && (!tMatch || bMatch[0].trim().toLowerCase() !== tMatch[0].trim().toLowerCase())) {
    reasons.push(`본문: "${bMatch[0].trim()}"`);
  }
  const visaTags = extractVisaTags(`${t} ${b}`);
  if (!reasons.length && !visaTags.length) return null;
  if (!visaTags.length) {
    return {
      tags: ['외국인 관련(원문확인)'],
      basis: reasons.join(' · ') || '원문 확인 필요',
    };
  }
  const basisParts = [...reasons];
  if (visaTags.length) basisParts.push(`비자/표기: ${visaTags.join(', ')}`);
  return { tags: visaTags, basis: basisParts.join(' · ') };
}

/** Extracts stated Korean/TOPIK/KIIP language requirements from posting text (strict, separated from foreign languages). */
export function extractKoreanReq(text) {
  const s = String(text || '');
  if (/TOPIK\s*[56]\s*급|토픽\s*[56]\s*급/i.test(s)) return 'TOPIK 5급↑';
  if (/TOPIK\s*4\s*급|토픽\s*4\s*급/i.test(s)) return 'TOPIK 4급↑';
  if (/TOPIK\s*3\s*급|토픽\s*3\s*급/i.test(s)) return 'TOPIK 3급↑';
  if (/TOPIK\s*[12]\s*급|토픽\s*[12]\s*급/i.test(s)) return 'TOPIK 1~2급↑';
  if (/TOPIK|토픽/i.test(s)) return 'TOPIK(급수 원문확인)';
  if (/KIIP|사회통합프로그램/i.test(s)) return 'KIIP(사회통합)';
  if (/한국어\s*(?:가능|능통|소통|원활|필수|우수|중급|상급|기본|회화)/.test(s)) return '한국어 가능';
  return '미기재';
}

/** Extracts all explicitly stated language / exam requirements (TOPIK, KIIP, TOEIC, JLPT, HSK, specific languages). */
export function extractLangTags(text) {
  const s = String(text || '');
  const out = [];
  const push = (t) => { if (!out.includes(t)) out.push(t); };
  const kor = extractKoreanReq(s);
  if (kor !== '미기재') push(kor);

  const toeicM = s.match(/TOEIC\s*(\d{3})\s*(?:점|\+|이상)?/i);
  if (toeicM) push(`TOEIC ${toeicM[1]}↑`);
  else if (/\bTOEIC\b|토익/i.test(s)) push('TOEIC');

  if (/\bOPIc\b|오픽/i.test(s)) push('OPIc');
  if (/\bTOEFL\b|토플/i.test(s)) push('TOEFL');
  if (/\bIELTS\b|아이엘츠/i.test(s)) push('IELTS');

  const jlptM = s.match(/JLPT\s*N([1-5])/i);
  if (jlptM) push(`JLPT N${jlptM[1]}`);
  else if (/\bJLPT\b/i.test(s)) push('JLPT');

  const hskM = s.match(/HSK\s*([1-6])\s*급/i);
  if (hskM) push(`HSK ${hskM[1]}급`);
  else if (/\bHSK\b/i.test(s)) push('HSK');

  const langs = [
    ['영어', /영어\s*(?:가능|능통|우대|필수|회화|비즈니스|우수|원어민|상급|중급)|영문/],
    ['중국어', /중국어\s*(?:가능|능통|우대|필수|회화|우수|원어민|상급|중급)|중문/],
    ['일본어', /일본어\s*(?:가능|능통|우대|필수|회화|우수|원어민|상급|중급)|일어\s*(?:가능|능통|우대|필수)/],
    ['베트남어', /베트남어\s*(?:가능|능통|우대|필수|회화)/],
    ['러시아어', /러시아어\s*(?:가능|능통|우대|필수|회화)/],
    ['우즈베크어', /우즈베크?어\s*(?:가능|능통|우대|필수|회화)/],
    ['몽골어', /몽골어\s*(?:가능|능통|우대|필수|회화)/],
    ['태국어', /태국어\s*(?:가능|능통|우대|필수|회화)/],
    ['인도네시아어', /인도네시아어\s*(?:가능|능통|우대|필수|회화)/],
    ['스페인어', /스페인어\s*(?:가능|능통|우대|필수|회화)/],
    ['아랍어', /아랍어\s*(?:가능|능통|우대|필수|회화)/],
  ];
  for (const [label, re] of langs) if (re.test(s)) push(label);
  if (!out.length && /외국어\s*(?:가능|능통|우대|필수)|어학\s*(?:우수|가능|우대|계열)/.test(s)) push('외국어 우대');
  return out;
}

/** Extracts settlement-friendly welfare perks from posting text. */
export function extractPerks(text, employment = '') {
  const s = `${text || ''} ${employment || ''}`;
  const out = [];
  const push = (t) => { if (!out.includes(t)) out.push(t); };
  if (/기숙사|사택|숙소|주거\s*지원/.test(s)) push('기숙사');
  if (/통근\s*버스|셔틀|통근\s*차량/.test(s)) push('통근버스');
  if (/중식|식사\s*제공|구내식당|조식|석식/.test(s)) push('식사 제공');
  if (/주\s*5일/.test(s)) push('주5일');
  if (/정규직|기간의 정함 없음/.test(s)) push('정규직');
  return out;
}

const INTL_CATEGORIES = [
  ['trade', /무역|해외\s*영업|해외영업|Global\s*Sales|수출|수입|포워딩|통번역|통역|번역|글로벌\s*영업|바이어|영업지원/i],
  ['care', /병원|의원|성형외과|안과|치과|환자\s*유치|의료\s*관광|의료\s*통역|의료\s*코디|코디네이터|요양|돌봄|간호|복지|보육|헬스케어|상담실장/i],
  ['it', /개발자|소프트웨어|\bSW\b|프로그래머|프론트엔드|백엔드|풀스택|웹\s*개발|앱\s*개발|데이터\s*(?:분석|엔지니어|사이언티)|클라우드|시스템\s*엔지니어|네트워크|전산\s*유지/i],
  ['design', /설계|\bCAD\b|\bCAE\b|\bCAM\b|CATIA|모델링|3D|(?<!마|시|군|읍)도면|기구\s*설계|금형\s*설계|디자인|디자이너|영상\s*편집/i],
  ['quality', /품질|HACCP|검사원|검수|\bQC\b|\bQA\b|시험\s*평가|신뢰성|인증|성능\s*점검/i],
  ['hospitality', /호텔|리조트|관광|여행사|여행\s*플랫폼|투어|인바운드|\bOTA\b|가이드|프런트|프론트|리셉션|컨시어지|셰프|조리|주방|바리스타|외식|객실|식음|VIP\s*의전/i],
  ['logistics', /물류|창고|유통|입출고|재고|배차|배송|운송|지게차|포장/i],
  ['mech', /자동차\s*(?:부품|정비|엔진)|정비|기계|설비|보전|전기\s*엔지니어|전자\s*엔지니어|반도체|PLC|자동화|로봇|용접|CNC|MCT|전문기술인력/i],
  ['mfg', /생산직|생산|제조|조립|가공|사출|프레스|현장직|오퍼레이터|육가공|라인작업|사상작업|공장/i],
  ['office', /마케팅|마케터|콘텐츠|\bSNS\b|홍보|인사|회계|경리|총무|행정|기획|CS|고객\s*상담|고객\s*안내|판매사원|영업|파트타이머|금융|은행|세무|여신|취업지원|국제교류|학사관리|유학생\s*관리|근로자\s*관리|교원|교수|강사|커뮤니티\s*PM|액티비티|케어\/액티비티|비자발급\s*담당/i],
];

/** Extracts a normalized Korean pay string from posting body text, or null if absent. */
export function extractPayFromText(text) {
  const s = String(text || '').replace(/,/g, '').replace(/\s+/g, ' ');
  let m;
  if ((m = s.match(/연봉\s*(\d{4,5})(?:\s*~\s*(\d{4,5}))?\s*만\s*원?/))) {
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : null;
    if (a >= 1500 && a <= 30000) {
      return `연봉 ${a.toLocaleString()}${b && b >= a ? '~' + b.toLocaleString() : ''}만원`;
    }
  }
  if ((m = s.match(/월급\s*(\d{3,4})(?:\s*~\s*(\d{3,4}))?\s*만\s*원?/))) {
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : null;
    if (a >= 100 && a <= 2000) {
      return `월 ${a.toLocaleString()}${b && b >= a ? '~' + b.toLocaleString() : ''}만원`;
    }
  }
  if ((m = s.match(/시급\s*(\d{4,6})\s*원/))) {
    const h = Number(m[1]);
    if (h >= 9000 && h <= 100000) {
      return `시급 ${h.toLocaleString()}원`;
    }
  }
  return null;
}

/** Classifies a posting using weighted title (3) + portal sector (1) matching; returns 'other' when uncertain (no forced mfg fallback). */
export function classifyIntlCategory(title, _note = '', sector = '') {
  const t = String(title || '').replace(/\[일자리매칭플랫폼\]/g, ' ').trim();
  const s = String(sector || '').trim();
  let bestId = 'other';
  let bestScore = 0;
  for (const [id, re] of INTL_CATEGORIES) {
    let score = 0;
    if (re.test(t)) score += 3;
    if (s && re.test(s)) score += 1;
    if (score > bestScore) {
      bestScore = score;
      bestId = id;
    }
  }
  return bestScore > 0 ? bestId : 'other';
}

// ---------- HTML & 사원수 파서 (AMC 검증 자산 그대로 추출) ----------

/** Strips script/style tags and HTML markup into collapsed plain text. */
export function stripHtmlForText(html) {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function validEmpCount(n) {
  return Number.isFinite(n) && n >= 1 && n <= 500000 ? Math.round(n) : null;
}

function parseLabeledEmpCount(html, labelRe) {
  const plain = stripHtmlForText(html);
  const m = plain.match(labelRe);
  if (!m) return null;
  const n = validEmpCount(Number(String(m[1]).replace(/,/g, '')));
  return n ? { emp_count: n } : null;
}

export function parseEmpCountFromWork24(html) {
  return parseLabeledEmpCount(html, /근로자수\s*[:：]?\s*(\d[\d,]*)\s*명/);
}

export function parseEmpCountFromSaraminAjax(html) {
  return parseLabeledEmpCount(html, /사원수\s*[:：]?\s*(\d[\d,]*)\s*명/);
}

export function parseEmpCountFromJobKorea(html) {
  const raw = String(html || '');
  let desc = '';
  const rscM =
    raw.match(/\\"사원수-0\\",\{[^}]*\\"description\\":\\"([^"\\]+)\\"/)
    || raw.match(/"사원수-0",\{[^}]*"description":"([^"]+)"/);
  if (rscM) {
    desc = rscM[1].trim();
  } else {
    const plain = stripHtmlForText(raw);
    const pm = plain.match(/사원수\s*[:：]?\s*([0-9,]+\s*~\s*[0-9,]+\s*명(?:\s*이하)?|[0-9,]+\s*명(?:\s*이상|\s*이하|\s*미만)?)/);
    if (pm) desc = pm[1].trim();
  }
  if (!desc || desc === '-') return null;
  const rangeM = desc.match(/(\d[\d,]*)\s*~\s*(\d[\d,]*)\s*명/);
  if (rangeM) {
    const a = validEmpCount(Number(rangeM[1].replace(/,/g, '')));
    const b = validEmpCount(Number(rangeM[2].replace(/,/g, '')));
    if (a && b && b >= a) {
      return { emp_count: a, emp_count_label: `${a.toLocaleString()}~${b.toLocaleString()}명` };
    }
    return null;
  }
  if (/이하|미만/.test(desc)) return null;
  const singleM = desc.match(/(\d[\d,]*)\s*명/);
  if (!singleM) return null;
  const n = validEmpCount(Number(singleM[1].replace(/,/g, '')));
  if (!n) return null;
  if (/이상/.test(desc)) return { emp_count: n, emp_count_label: `${n.toLocaleString()}명↑` };
  return { emp_count: n };
}

export function extractIncruitCompanyUrl(jobpostHtml) {
  const m = String(jobpostHtml || '').match(/https?:\/\/(?:www\.)?incruit\.com\/company\/\d+/i);
  return m ? m[0] : null;
}

export function parseEmpCountFromIncruitCompany(html) {
  return parseLabeledEmpCount(html, /사원수\s*[:：]?\s*(\d[\d,]*)\s*명/);
}

export function applyEmpInfo(target, info) {
  if (!target || !info) return false;
  const n = validEmpCount(Number(info.emp_count));
  if (!n) return false;
  const hasExistingExact = validEmpCount(Number(target.emp_count)) !== null && !target.emp_count_label;
  if (hasExistingExact && info.emp_count_label) return false;
  target.emp_count = n;
  if (info.emp_count_label) target.emp_count_label = String(info.emp_count_label);
  else delete target.emp_count_label;
  return true;
}

export function propagateEmpCountsByCompany(items, normCoFn = normCo) {
  const byCo = new Map();
  for (const it of Array.isArray(items) ? items : []) {
    const n = validEmpCount(Number(it?.emp_count));
    if (!n) continue;
    const key = normCoFn(it.company);
    if (key.length < 2) continue;
    const label = it.emp_count_label ? String(it.emp_count_label) : '';
    const prev = byCo.get(key);
    if (!prev || (prev.emp_count_label && !label)) {
      byCo.set(key, label ? { emp_count: n, emp_count_label: label } : { emp_count: n });
    }
  }
  let updated = 0;
  for (const it of Array.isArray(items) ? items : []) {
    const key = normCoFn(it?.company);
    const info = key.length >= 2 ? byCo.get(key) : null;
    if (info && applyEmpInfo(it, info)) updated++;
  }
  return updated;
}

// ---------- 파일·로그·GitHub Actions 출력 유틸 ----------

export function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function writeJson(filePath, data, indent = 2) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(data, null, indent)}\n`, 'utf8');
}

export function appendRunLog({ job, label, status, changed, summary, details = [] }) {
  if (isDryRun()) return false;
  let store = { updated: '', runs: [] };
  try {
    const existing = readJson(RUNS_PATH);
    if (existing && Array.isArray(existing.runs)) store = existing;
  } catch {
    // fresh log
  }
  const { nowStr } = getKstNow();
  const runUrl = (process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID)
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : '';
  const entry = {
    at: nowStr,
    job: String(job || ''),
    label: String(label || job || '자동 작업'),
    status: String(status || 'ok'),
    changed: !!changed,
    summary: String(summary || ''),
    details: Array.isArray(details) ? details.map((d) => String(d)).filter(Boolean).slice(0, 12) : [],
    run_url: runUrl,
  };
  store.updated = nowStr;
  store.runs = [entry, ...store.runs].slice(0, 30);
  writeJson(RUNS_PATH, store, 2);
  return true;
}

export function writeOutputs(outputs) {
  const outPath = process.env.GITHUB_OUTPUT;
  if (!outPath) return;
  const lines = Object.entries(outputs).map(([k, v]) => `${k}=${String(v).replace(/\r?\n/g, ' ')}`);
  fs.appendFileSync(outPath, `${lines.join('\n')}\n`, 'utf8');
}

export function getTempReportPath(name = 'global_career_report.md') {
  return path.join(os.tmpdir(), name);
}
