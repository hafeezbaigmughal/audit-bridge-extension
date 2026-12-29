'use strict';
/* Audit Bridge Worker v4.1 — dashboard-driven Gemini auditor.
   Rubric/prompt comes WITH each job from the SEO Dashboard (editable
   there per website type); this extension holds no site-specific prompt.
   Flow: poll claim (30s) -> open Gemini tab -> content script selects
   model preference (Neon -> Orca -> Carbon when available), submits
   prompt, waits for JSON report -> validate generic schema -> report
   with claim token. Heartbeat while working; failure requeues job. */
const DEFAULTS = { dashboardUrl: 'https://seo.pakwebzone.com', workerKey: '', enabled: false,
  githubRepo: 'hafeezbaigmughal/audit-bridge-extension', pollSeconds: 30, status: 'not configured', lastJob: null };
let busy = false;

async function cfg() { return { ...DEFAULTS, ...(await chrome.storage.local.get(Object.keys(DEFAULTS))) }; }
async function setStatus(status, extra = {}) {
  await chrome.storage.local.set({ status, statusAt: new Date().toISOString(), ...extra });
}
async function api(pathName, body, claimToken) {
  const c = await cfg();
  const r = await fetch(c.dashboardUrl.replace(/\/+$/, '') + pathName, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + c.workerKey,
      'User-Agent': 'Mozilla/5.0 (compatible; PakWebZoneAgent/1.0)',
      ...(claimToken ? { 'X-Claim-Token': claimToken } : {}) },
    body: JSON.stringify(body || {}),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
  return j;
}
function validateReport(report, job) {
  if (!report || typeof report !== 'object') throw new Error('Gemini reply was not a JSON object');
  if (report.task_token && report.task_token !== job.taskToken) throw new Error('task_token mismatch in Gemini report');
  for (const d of job.dimensions || []) {
    const v = Number((report.scores || {})[d.key]);
    if (!Number.isFinite(v) || v < 0 || v > 10) throw new Error('Missing/invalid score: ' + d.key);
  }
  return report;
}
async function runJob(job, claimToken) {
  const heartbeat = setInterval(() => { api('/api/audit-worker/heartbeat', { jobId: job.id }, claimToken).catch(() => {}); }, 60000);
  try {
    await setStatus('auditing: ' + job.title + ' (round ' + job.round + ')', { lastJob: job.id });
    const tab = await chrome.tabs.create({ url: 'https://gemini.google.com/app', active: false });
    await new Promise(resolve => {
      const listener = (tabId, info) => {
        if (tabId === tab.id && info.status === 'complete') { chrome.tabs.onUpdated.removeListener(listener); resolve(); }
      };
      chrome.tabs.onUpdated.addListener(listener);
      setTimeout(resolve, 20000);
    });
    await new Promise(r => setTimeout(r, 2500));
    const result = await chrome.tabs.sendMessage(tab.id, {
      type: 'AUDIT_RUN', prompt: job.prompt, modelPreference: job.modelPreference || (await cfg()).modelPreference || ['Neon', 'Orca', 'Carbon'],
    });
    if (!result || !result.ok) throw new Error((result && result.error) || 'Gemini content script did not respond. Is Gemini logged in?');
    const report = validateReport(result.report, job);
    const done = await api('/api/audit-worker/report',
      { jobId: job.id, modelUsed: result.modelUsed || 'unknown', report }, claimToken);
    await setStatus('reported: ' + job.title + ' -> ' + (done.verdict || done.status));
    try { await chrome.tabs.remove(tab.id); } catch {}
  } catch (e) {
    await setStatus('error: ' + e.message);
    try { await api('/api/audit-worker/fail', { jobId: job.id, error: e.message }, claimToken); } catch {}
  } finally { clearInterval(heartbeat); }
}
async function poll() {
  if (busy) return;
  const c = await cfg();
  if (!c.enabled || !c.workerKey) { await setStatus(c.workerKey ? 'paused' : 'not configured — paste worker key in side panel'); return; }
  busy = true;
  try {
    const res = await api('/api/audit-worker/claim', {});
    if (!res.job) { await setStatus('idle — no queued jobs'); return; }
    await runJob(res.job, res.claimToken);
  } catch (e) {
    await setStatus('poll error: ' + e.message);
  } finally { busy = false; }
}
chrome.alarms.create('audit-poll', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(a => { if (a.name === 'audit-poll') poll(); });
chrome.runtime.onInstalled.addListener(() => { poll(); });
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'POLL_NOW') { poll().then(() => sendResponse({ ok: true })); return true; }
  if (msg.type === 'CHECK_UPDATE') { checkUpdate().then(sendResponse); return true; }
  return false;
});
/* One-click manual update: unpacked extensions cannot auto-update in
   Chrome. Check GitHub latest release; side panel shows Download button
   (release zip) + reload steps. No copy-paste reinstall of settings:
   dashboard URL/worker key stay in chrome.storage across reloads. */
async function checkUpdate() {
  const c = await cfg();
  const current = chrome.runtime.getManifest().version;
  try {
    const r = await fetch('https://api.github.com/repos/' + c.githubRepo + '/releases/latest',
      { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) return { ok: false, current, error: 'GitHub release check HTTP ' + r.status + ' (repo ' + c.githubRepo + ')' };
    const j = await r.json();
    const latest = String(j.tag_name || '').replace(/^v/, '');
    const asset = (j.assets || []).find(a => /\.zip$/i.test(a.name));
    const newer = latest && latest.localeCompare(current, undefined, { numeric: true }) > 0;
    return { ok: true, current, latest, updateAvailable: !!newer,
      downloadUrl: asset ? asset.browser_download_url : j.html_url, releaseUrl: j.html_url };
  } catch (e) { return { ok: false, current, error: e.message }; }
}
if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}
