import { spawnSync } from 'node:child_process';
import { CHANGELOG_PATH, REPO_ROOT, addDaysIso, getKstNow, readJson } from './common.mjs';

const DATA_ONLY_FILES = new Set(['app/data.json', 'app/ops/runs.json']);
const AUTO_SUBJECT_RE = /^(Auto:|Draft:|docs\(changelog\):)/i;

const runGit = (args) => {
  const res = spawnSync('git', args, { cwd: REPO_ROOT, encoding: 'utf8', windowsHide: true, timeout: 60000 });
  return { status: res.status ?? -1, stdout: (res.stdout || '').trim(), stderr: (res.stderr || '').trim() };
};

const { today, dow } = getKstNow();
const weekAgo = addDaysIso(today, -7);
const cl = readJson(CHANGELOG_PATH);
const entries = Array.isArray(cl?.entries) ? cl.entries : [];
const latestEntryDate = entries[0]?.date || '';
const alreadyDone = entries.some((e) => e?.date === today);
const sinceDate = latestEntryDate && latestEntryDate > weekAgo ? latestEntryDate : weekAgo;

const logRes = runGit(['log', `--after=${sinceDate} 17:00:00 +0900`, '--no-merges', '--date=short', '--format=%H%x1f%h%x1f%ad%x1f%s']);
const commits = [];
if (logRes.status === 0 && logRes.stdout) {
  for (const line of logRes.stdout.split('\n')) {
    if (!line.trim()) continue;
    const [fullHash, hash, date, subject] = line.split('\x1f');
    if (!fullHash || !subject || AUTO_SUBJECT_RE.test(subject.trim())) continue;
    const filesRes = runGit(['show', '--pretty=', '--name-only', fullHash]);
    const files = filesRes.stdout ? filesRes.stdout.split('\n').map((f) => f.trim()).filter(Boolean) : [];
    if (files.length && files.every((f) => DATA_ONLY_FILES.has(f))) continue;
    commits.push({ hash, date, subject: subject.trim(), files: files.slice(0, 12) });
  }
}

console.log(JSON.stringify({ ok: true, today, dow, sinceDate, latestEntryDate, alreadyDone, hasChanges: commits.length > 0, count: commits.length, commits }, null, 2));
