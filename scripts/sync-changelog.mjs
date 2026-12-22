import { spawnSync } from 'node:child_process';
import { CHANGELOG_PATH, ISO_DATE_RE, REPO_ROOT, readJson } from './common.mjs';
import { notifyWindows } from './notify-windows.mjs';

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
  return { status: res.status ?? -1, stdout: (res.stdout || '').trim(), stderr: (res.stderr || '').trim() };
}

const cl = readJson(CHANGELOG_PATH);
if (!cl || !Array.isArray(cl.entries) || !cl.entries.length) throw new Error('changelog.json entries가 비어 있습니다.');
const versions = new Set();
for (const e of cl.entries) {
  if (!e?.version || versions.has(e.version)) throw new Error(`version 누락/중복: ${e?.version}`);
  versions.add(e.version);
  if (!ISO_DATE_RE.test(String(e.date || ''))) throw new Error(`잘못된 date(${e.version})`);
  if (e.kind !== 'major' && e.kind !== 'minor') throw new Error(`잘못된 kind(${e.version})`);
  if (!e.title || !Array.isArray(e.items) || !e.items.length) throw new Error(`title/items 누락(${e.version})`);
}

const latest = cl.entries[0];
const result = { ok: true, changed: false, latest: { version: latest.version, date: latest.date, title: latest.title }, git: { committed: false, pushed: false }, deployed: false };
const diff = runCmd('git', ['diff', '--quiet', '--', 'app/data/changelog.json']);
if (diff.status !== 0) {
  result.changed = true;
  runCmd('git', ['add', '--', 'app/data/changelog.json']);
  const cm = runCmd('git', ['commit', '-m', `docs(changelog): publish weekly patch notes (${latest.date})`]);
  if (cm.status === 0) {
    result.git.committed = true;
    const rb = runCmd('git', ['pull', '--rebase', '--autostash', 'origin', 'main']);
    if (rb.status === 0) {
      const ps = runCmd('git', ['push', 'origin', 'main']);
      if (ps.status === 0) result.git.pushed = true;
      else result.ok = false;
    } else {
      runCmd('git', ['rebase', '--abort']);
      result.ok = false;
    }
  }
  if (process.env.SKIP_DEPLOY !== '1') {
    const dep = runCmd('npx.cmd', ['-y', 'firebase-tools@latest', 'deploy', '--only', 'hosting']);
    result.deployed = dep.status === 0;
  }
  notifyWindows({ title: 'Global Career Map · 주간 패치노트 발행', body: `v${latest.version} · ${latest.title}` });
}
console.log(JSON.stringify(result, null, 2));
process.exit(result.ok ? 0 : 1);
