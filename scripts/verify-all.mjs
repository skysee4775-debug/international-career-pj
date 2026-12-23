import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LANGS = ['ko', 'en', 'vi', 'zh', 'ja', 'uz', 'mn'];

const assert = (cond, msg) => {
  if (!cond) throw new Error(msg);
};

const readJson = (rel) => {
  const full = path.join(ROOT, rel);
  const raw = fs.readFileSync(full, 'utf8');
  return JSON.parse(raw);
};

// 1. Parse all JSON files
const jsonFiles = [
  'package.json',
  'firebase.json',
  '.firebaserc.example',
  'app/config.json',
  'app/manifest.webmanifest',
  'app/data.json',
  'app/ops/runs.json',
  ...fs.readdirSync(path.join(ROOT, 'app/data'))
    .filter((f) => f.endsWith('.json'))
    .map((f) => `app/data/${f}`),
];

const parsed = {};
for (const f of jsonFiles) {
  parsed[f] = readJson(f);
  console.log('JSON OK:', f);
}

// 2. Verify i18n.json 7-language key parity
const i18n = parsed['app/data/i18n.json'];
const koKeys = Object.keys(i18n.ko).sort();
for (const l of LANGS) {
  assert(i18n[l], `i18n missing lang: ${l}`);
  const lk = Object.keys(i18n[l]).sort();
  assert(
    JSON.stringify(koKeys) === JSON.stringify(lk),
    `i18n key mismatch (${l}): extra=[${lk.filter((x) => !koKeys.includes(x)).join(',')}] missing=[${koKeys.filter((x) => !lk.includes(x)).join(',')}]`,
  );
  for (const mapKey of ['areas', 'visaTags', 'koreanReq', 'perks', 'sizes', 'pays']) {
    const baseSub = Object.keys(i18n.ko[mapKey]).sort();
    const curSub = Object.keys(i18n[l][mapKey]).sort();
    assert(JSON.stringify(baseSub) === JSON.stringify(curSub), `i18n submap mismatch: ${l}.${mapKey}`);
  }
}
console.log(`i18n parity OK: ${LANGS.length} langs x ${koKeys.length} keys`);

// 3. job_categories.json
const cats = parsed['app/data/job_categories.json'].categories;
assert(Array.isArray(cats) && cats.length === 10, 'Expected 10 job categories');
for (const c of cats) {
  for (const l of LANGS) assert(typeof c[l] === 'string' && c[l].trim(), `job_categories missing ${c.id}.${l}`);
}
console.log(`job_categories OK: ${cats.length} categories x 7 langs`);

// 4. visa_routes.json
const vr = parsed['app/data/visa_routes.json'];
for (const l of LANGS.slice(1)) {
  assert(vr.i18n?.[l]?.disclaimer, `visa_routes missing disclaimer (${l})`);
  for (const r of vr.routes) {
    const tr = vr.i18n[l].routes?.[r.id];
    assert(
      tr && tr.stage && tr.title && tr.summary && Array.isArray(tr.checks) && tr.checks.length === r.checks.length,
      `visa_routes mismatch: ${l}.${r.id}`,
    );
  }
}
console.log(`visa_routes OK: ${vr.routes.length} routes x 7 langs`);

// 4b. visa_permissions.json
const vp = parsed['app/data/visa_permissions.json'];
assert(Array.isArray(vp.visas) && vp.visas.length === 6, 'visa_permissions expected 6 visas');
assert(Array.isArray(vp.d2_parttime_table) && vp.d2_parttime_table.length === 3, 'visa_permissions expected 3 D-2 rows');
for (const v of vp.visas) {
  assert(typeof v.can_work_regular === 'boolean', `visa_permissions missing boolean can_work_regular: ${v.code}`);
  for (const l of LANGS) {
    const tr = v.i18n?.[l];
    assert(tr && tr.badge && Array.isArray(tr.allowed) && tr.parttime && Array.isArray(tr.restricted), `visa_permissions mismatch: ${v.code}.${l}`);
  }
}
console.log(`visa_permissions OK: ${vp.visas.length} visas x 7 langs, ${vp.d2_parttime_table.length} D-2 rows`);

// 5. f2r_regions.json (89 MOIS depopulation districts)
const f2r = parsed['app/data/f2r_regions.json'];
const totalDistricts = f2r.groups.reduce((acc, g) => acc + g.districts.length, 0);
assert(totalDistricts === 89, `f2r_regions expected 89 districts, got ${totalDistricts}`);
for (const l of LANGS.slice(1)) assert(f2r.i18n?.[l]?.disclaimer, `f2r_regions missing disclaimer (${l})`);
console.log(`f2r_regions OK: ${f2r.groups.length} groups, ${totalDistricts} districts x 7 langs`);

// 6. e7_occupations.json
const e7 = parsed['app/data/e7_occupations.json'];
assert(Array.isArray(e7.items) && e7.items.length >= 10, 'e7_occupations too few items');
for (const l of LANGS.slice(1)) {
  assert(e7.i18n?.[l]?.disclaimer && Array.isArray(e7.i18n[l].tips), `e7_occupations mismatch (${l})`);
}
console.log(`e7_occupations OK: ${e7.items.length} items x 7 langs`);

// 7. interview_qa.json
const iq = parsed['app/data/interview_qa.json'];
assert(Array.isArray(iq.questions) && iq.questions.length === 10, 'interview_qa expected 10 questions');
for (const q of iq.questions) {
  for (const l of LANGS) {
    const tr = q.i18n?.[l];
    assert(tr && tr.tip && Array.isArray(tr.points) && tr.points.length > 0, `interview_qa mismatch: ${q.id}.${l}`);
    if (l !== 'ko') assert(tr.q, `interview_qa missing translation q: ${q.id}.${l}`);
  }
}
console.log(`interview_qa OK: ${iq.questions.length} questions x 7 langs`);

// 7b. resume_guide.json (official 5 cover letter prompts)
const rg = parsed['app/data/resume_guide.json'];
assert(Array.isArray(rg.sections) && rg.sections.length === 5, 'resume_guide expected 5 sections');
for (const s of rg.sections) {
  for (const l of LANGS) {
    const tr = s.i18n?.[l];
    assert(tr && tr.label && tr.tip && Array.isArray(tr.bullets) && tr.bullets.length > 0, `resume_guide mismatch: ${s.id}.${l}`);
  }
}
console.log(`resume_guide OK: ${rg.sections.length} sections x 7 langs`);

// 8. prep_guide.json
const pg = parsed['app/data/prep_guide.json'];
assert(pg.sites.length === 9, `prep_guide expected 9 sites, got ${pg.sites.length}`);
for (const l of LANGS.slice(1)) {
  for (const s of pg.sites) {
    assert(pg.i18n?.[l]?.sites?.[s.id]?.name && pg.i18n[l].sites[s.id].desc, `prep_guide site mismatch: ${l}.${s.id}`);
  }
  for (const g of pg.checklist) {
    assert(
      pg.i18n?.[l]?.checklist?.[g.id]?.group && pg.i18n[l].checklist[g.id].items?.length === g.items.length,
      `prep_guide checklist mismatch: ${l}.${g.id}`,
    );
  }
}
console.log(`prep_guide OK: ${pg.sites.length} sites, ${pg.checklist.length} groups x 7 langs`);

// 9. changelog.json schema
const cl = parsed['app/data/changelog.json'];
const vers = new Set();
for (const e of cl.entries) {
  assert(e.version && !vers.has(e.version), `changelog dup/missing version: ${e.version}`);
  vers.add(e.version);
  assert(/^\d{4}-\d{2}-\d{2}$/.test(e.date), `changelog bad date: ${e.date}`);
  assert(e.kind === 'major' || e.kind === 'minor', `changelog bad kind: ${e.kind}`);
  assert(e.title && Array.isArray(e.items) && e.items.length > 0, `changelog bad entry: ${e.version}`);
}
console.log(`changelog OK: ${cl.entries.length} entries`);

// 10. data.json quality check
const data = parsed['app/data.json'];
const ids = new Set();
for (const it of data.items || []) {
  assert(it.id && !ids.has(it.id), `data.json dup/missing id: ${it.id}`);
  ids.add(it.id);
  assert(/^https?:\/\//.test(it.url || ''), `data.json invalid url for ${it.id}: ${it.url}`);
}
console.log(`data.json OK: ${(data.items || []).length} unique postings, all URLs valid`);

// 11. JS syntax checks (node --check)
const jsTargets = [
  'app/app.js',
  'app/sw.js',
  ...fs.readdirSync(path.join(ROOT, 'scripts'))
    .filter((f) => f.endsWith('.mjs'))
    .map((f) => `scripts/${f}`),
];
for (const rel of jsTargets) {
  const res = spawnSync(process.execPath, ['--check', path.join(ROOT, rel)], { encoding: 'utf8' });
  if (res.status !== 0) {
    throw new Error(`JS syntax error in ${rel}: ${res.stderr}`);
  }
}
console.log(`JS syntax OK: ${jsTargets.length} files`);
console.log('ALL CHECKS PASSED');
