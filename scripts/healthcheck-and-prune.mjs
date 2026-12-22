import {
  DATA_PATH,
  appendRunLog,
  daysUntil,
  getKstNow,
  isDryRun,
  propagateEmpCountsByCompany,
  readJson,
  sanitizeSearchUrl,
  writeJson,
  writeOutputs,
} from './common.mjs';

const { today } = getKstNow();
const dryRun = isDryRun();
const liveUrl = (process.env.LIVE_URL || '').trim().replace(/\/+$/, '');

const data = readJson(DATA_PATH);
const items = Array.isArray(data.items) ? data.items : [];
const kept = [];
const removed = [];

for (const it of items) {
  const d = daysUntil(it.deadline, today);
  if (d !== null && d < 0) {
    removed.push(`${it.company} — ${it.title} (${it.deadline})`);
  } else {
    sanitizeSearchUrl(it);
    kept.push(it);
  }
}

const propagated = propagateEmpCountsByCompany(kept);
const changed = removed.length > 0 || propagated > 0;

const details = [];
if (liveUrl) {
  const paths = ['/', '/data.json', '/data/i18n.json', '/data/visa_routes.json', '/data/changelog.json'];
  let okCount = 0;
  for (const p of paths) {
    try {
      const r = await fetch(`${liveUrl}${p}?v=${Date.now()}`, { signal: AbortSignal.timeout(10000) });
      if (r.ok) okCount++;
      else details.push(`HTTP ${r.status}: ${p}`);
    } catch (e) {
      details.push(`연결 실패: ${p} (${e.message})`);
    }
  }
  details.unshift(`라이브 경로 ${okCount}/${paths.length} 정상 (${liveUrl})`);
}
if (propagated > 0) details.push(`동일 기업 사원수 보완: ${propagated}건`);
for (const r of removed.slice(0, 6)) details.push(`삭제: ${r}`);
if (removed.length > 6) details.push(`… 외 마감 삭제 ${removed.length - 6}건`);

if (!dryRun && changed) {
  data.items = kept;
  writeJson(DATA_PATH, data, 2);
}

const summary = removed.length
  ? `마감 공고 ${removed.length}건 정리 (남은 공고 ${kept.length}건)`
  : `마감 공고 변동 없음 (총 ${kept.length}건)`;

const runsChanged = appendRunLog({
  job: 'jobs-healthcheck',
  label: '마감 공고 정리 · 사이트 점검',
  status: 'ok',
  changed,
  summary,
  details,
});

writeOutputs({ changed: String(changed), runs_changed: String(runsChanged) });
console.log(JSON.stringify({ ok: true, dryRun, today, removed: removed.length, propagated, total: kept.length, summary, details }, null, 2));
