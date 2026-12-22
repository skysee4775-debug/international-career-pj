import { spawnSync } from 'node:child_process';
import {
  DATA_PATH,
  REPO_ROOT,
  RUNS_PATH,
  getKstNow,
  readJson,
} from './common.mjs';

function runCmd(cmd, args = [], opts = {}) {
  const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cmd);
  const res = spawnSync(cmd, args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    windowsHide: true,
    shell: isWinCmd,
    timeout: opts.timeout || 180000,
    env: { ...process.env, ...(opts.env || {}) },
  });
  return {
    status: res.status ?? -1,
    stdout: (res.stdout || '').trim(),
    stderr: (res.stderr || '').trim(),
    error: res.error ? res.error.message : '',
  };
}

function daysBetweenIso(fromIso, toIso) {
  const a = Date.parse(`${fromIso || '2000-01-01'}T00:00:00Z`);
  const b = Date.parse(`${toIso}T00:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.floor((b - a) / 86400000) : 999;
}

const result = { ok: true, skipped: false, today: '', dow: 0, warnings: [], actions: {}, git: { pulled: false, committed: false, pushed: false }, deployed: false };

const stClean = runCmd('git', ['status', '--porcelain', '--', 'app/data.json', 'app/ops/runs.json']);
if (stClean.status === 0 && !stClean.stdout) {
  const ft = runCmd('git', ['fetch', 'origin', 'main'], { timeout: 60000 });
  if (ft.status === 0) {
    const pl = runCmd('git', ['pull', '--ff-only', 'origin', 'main'], { timeout: 60000 });
    if (pl.status === 0) result.git.pulled = true;
    else result.warnings.push(`git pull --ff-only 건너뜀: ${pl.stderr || pl.stdout}`);
  }
}

const { today, dow } = getKstNow();
result.today = today;
result.dow = dow;

const data = readJson(DATA_PATH);
const runs = readJson(RUNS_PATH);
const runList = Array.isArray(runs?.runs) ? runs.runs : [];
const daysSinceBrief = daysBetweenIso(data.brief_date, today);

const needCollect = (dow === 1 || dow === 4 || daysSinceBrief >= 3) && data.brief_date !== today;
const needHealthcheck = !needCollect && data.brief_date !== today && !runList.some(
  (r) => (r.job === 'jobs-healthcheck' || r.job === 'jobs-collect') && String(r.at || '').startsWith(today),
);

if (!needCollect && !needHealthcheck) {
  result.skipped = true;
  result.message = `오늘(${today}) 유학생 채용공고 동기화가 이미 완료되어 건너뜁니다.`;
  console.log(JSON.stringify(result, null, 2));
  process.exit(0);
}

if (needCollect) {
  const col = runCmd(process.execPath, ['scripts/collect-intl-jobs.mjs'], { timeout: 300000 });
  result.actions.collect = { status: col.status, tail: col.stdout.slice(-400), error: col.status !== 0 ? col.stderr.slice(-400) : '' };
  if (col.status !== 0) result.ok = false;
}
if (needHealthcheck) {
  const hc = runCmd(process.execPath, ['scripts/healthcheck-and-prune.mjs'], { timeout: 120000 });
  result.actions.healthcheck = { status: hc.status, tail: hc.stdout.slice(-400), error: hc.status !== 0 ? hc.stderr.slice(-400) : '' };
  if (hc.status !== 0) result.ok = false;
}

readJson(DATA_PATH);
readJson(RUNS_PATH);

const diff = runCmd('git', ['diff', '--quiet', '--', 'app/data.json', 'app/ops/runs.json']);
if (diff.status !== 0) {
  runCmd('git', ['add', '--', 'app/data.json', 'app/ops/runs.json']);
  const cm = runCmd('git', ['commit', '-m', 'Auto: sync international student jobs & run log']);
  if (cm.status === 0) {
    result.git.committed = true;
    const rb = runCmd('git', ['pull', '--rebase', '--autostash', 'origin', 'main'], { timeout: 90000 });
    if (rb.status !== 0) {
      runCmd('git', ['rebase', '--abort']);
      result.ok = false;
      result.warnings.push(`git pull --rebase 실패: ${rb.stderr || rb.stdout}`);
    } else {
      const ps = runCmd('git', ['push', 'origin', 'main'], { timeout: 90000 });
      if (ps.status === 0) result.git.pushed = true;
      else { result.ok = false; result.warnings.push(`git push 실패: ${ps.stderr || ps.stdout}`); }
    }
  }
  if (process.env.SKIP_DEPLOY !== '1') {
    const dep = runCmd('npx.cmd', ['-y', 'firebase-tools@latest', 'deploy', '--only', 'hosting'], { timeout: 180000 });
    if (dep.status === 0) result.deployed = true;
    else result.warnings.push('Firebase Hosting 배포 건너뜀/실패 (프로젝트 설정 확인)');
  }
}

console.log(JSON.stringify(result, null, 2));
process.exit(result.ok ? 0 : 1);
