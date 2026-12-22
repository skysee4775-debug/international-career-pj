import { spawnSync } from 'node:child_process';

const APP_ID = '{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe';

const cleanText = (str, maxLen) => String(str || '').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, maxLen);
const escapeXml = (str) => String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const psSingleQuote = (str) => `'${String(str || '').replace(/'/g, "''")}'`;

export function notifyWindows({ title, body, url = 'http://localhost:4173', level = 'info' } = {}) {
  if (process.platform !== 'win32' || process.env.CI === 'true' || process.env.NO_NOTIFY === '1') {
    return { ok: false, skipped: true, reason: 'env_or_platform' };
  }
  const safeTitle = cleanText(title || 'Global Career Map 알림', 80);
  const safeBody = cleanText(body || '', 240);
  const safeUrl = /^https?:\/\//i.test(String(url || '').trim()) ? String(url).trim() : 'http://localhost:4173';
  const toastXml =
    `<toast activationType="protocol" launch="${escapeXml(safeUrl)}">` +
    `<visual><binding template="ToastGeneric"><text>${escapeXml(safeTitle)}</text>` +
    (safeBody ? `<text>${escapeXml(safeBody)}</text>` : '') +
    `</binding></visual></toast>`;
  const sysIcon = level === 'error' ? 'Error' : level === 'warn' ? 'Warning' : 'Information';
  const psScript = [
    `$ErrorActionPreference = 'Stop'`,
    `$toastXml = ${psSingleQuote(toastXml)}`,
    `try {`,
    `  [void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]`,
    `  [void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]`,
    `  $doc = New-Object Windows.Data.Xml.Dom.XmlDocument`,
    `  $doc.LoadXml($toastXml)`,
    `  $toast = [Windows.UI.Notifications.ToastNotification]::new($doc)`,
    `  $notifier = [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier(${psSingleQuote(APP_ID)})`,
    `  $notifier.Show($toast)`,
    `  Write-Output 'toast'`,
    `} catch {`,
    `  Add-Type -AssemblyName System.Windows.Forms`,
    `  Add-Type -AssemblyName System.Drawing`,
    `  $n = New-Object System.Windows.Forms.NotifyIcon`,
    `  $n.Icon = [System.Drawing.SystemIcons]::${sysIcon}`,
    `  $n.BalloonTipTitle = ${psSingleQuote(safeTitle)}`,
    `  $n.BalloonTipText = ${psSingleQuote(safeBody || safeTitle)}`,
    `  $n.Visible = $true`,
    `  $n.ShowBalloonTip(7000)`,
    `  Start-Sleep -Milliseconds 3500`,
    `  $n.Dispose()`,
    `  Write-Output 'balloon'`,
    `}`,
  ].join('\n');
  const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
  const res = spawnSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
    { timeout: 10000, windowsHide: true, encoding: 'utf8' },
  );
  return { ok: res.status === 0, method: (res.stdout || '').trim(), status: res.status };
}
