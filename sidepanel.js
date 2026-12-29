'use strict';
const $ = id => document.getElementById(id);
async function load() {
  const c = await chrome.storage.local.get(['dashboardUrl', 'workerKey', 'githubRepo', 'enabled', 'modelPreference', 'status', 'statusAt']);
  $('dashboardUrl').value = c.dashboardUrl || 'https://seo.pakwebzone.com';
  $('workerKey').value = c.workerKey || '';
  $('githubRepo').value = c.githubRepo || 'hafeezbaigmughal/audit-bridge-extension';
  $('enabled').checked = !!c.enabled;
  if (c.modelPreference) $('modelPreference').value = c.modelPreference.join(',');
  $('status').textContent = 'Status: ' + (c.status || 'not configured') + (c.statusAt ? ' (' + c.statusAt + ')' : '');
}
$('save').addEventListener('click', async () => {
  await chrome.storage.local.set({ dashboardUrl: $('dashboardUrl').value.trim(),
    workerKey: $('workerKey').value.trim(), githubRepo: $('githubRepo').value.trim(),
    enabled: $('enabled').checked, modelPreference: $('modelPreference').value.split(',') });
  $('status').textContent = 'Saved. Polling…';
  await chrome.runtime.sendMessage({ type: 'POLL_NOW' }).catch(() => {});
  setTimeout(load, 1500);
});
$('update').addEventListener('click', async () => {
  await chrome.storage.local.set({ githubRepo: $('githubRepo').value.trim() });
  $('status').textContent = 'Checking GitHub latest release…';
  const r = await chrome.runtime.sendMessage({ type: 'CHECK_UPDATE' }).catch(e => ({ ok: false, error: e.message }));
  if (!r || !r.ok) { $('status').textContent = 'Update check failed: ' + ((r && r.error) || 'unknown'); return; }
  if (!r.updateAvailable) { $('status').textContent = 'Up to date: v' + r.current + ' (latest v' + r.latest + ')'; return; }
  $('status').innerHTML = 'Update available: v' + r.current + ' → v' + r.latest +
    '<br><a href="' + r.downloadUrl + '" target="_blank" rel="noopener"><button class="primary">Download latest zip</button></a>' +
    '<br>Zip ki files extension folder mein replace karke chrome://extensions par Reload dabayein. Settings save rehti hain.';
});
load();
setInterval(load, 10000);
