'use strict';
/* Gemini page driver (v4.1): audits ALWAYS run in Task mode (restored
   from the original extension, which verified Task mode before sending).
   Order: select+verify Task mode -> select model (Neon -> Orca -> Carbon)
   -> insert dashboard prompt -> send -> verify sent -> wait JSON report.
   If Task mode cannot be verified, fail closed: never audit in Chat mode. */
const sleep = ms => new Promise(r => setTimeout(r, ms));
function findEditor() {
  return document.querySelector('div[contenteditable="true"][role="textbox"]')
    || document.querySelector('rich-textarea div[contenteditable="true"]')
    || document.querySelector('textarea');
}
function modeToggle(name) {
  const els = [...document.querySelectorAll('button, [role="tab"], [role="radio"], [role="button"]')];
  return els.find(el => (el.innerText || el.textContent || '').trim().toLowerCase() === name.toLowerCase()) || null;
}
function isSelected(el) {
  if (!el) return false;
  if (el.getAttribute('aria-pressed') === 'true') return true;
  if (el.getAttribute('aria-selected') === 'true') return true;
  if (el.getAttribute('aria-checked') === 'true') return true;
  const state = (el.getAttribute('data-state') || '').toLowerCase();
  if (state === 'active' || state === 'selected' || state === 'on' || state === 'checked') return true;
  const cls = String(el.className || '').toLowerCase();
  return /\b(selected|active|checked|mdc-tab--active)\b/.test(cls);
}
async function ensureTaskMode() {
  for (let attempt = 0; attempt < 6; attempt++) {
    const task = modeToggle('Task');
    const chat = modeToggle('Chat');
    if (task && isSelected(task) && !(chat && isSelected(chat))) return true;
    if (task) { task.click(); await sleep(1200); continue; }
    await sleep(1000); // toggle may render late
  }
  const task = modeToggle('Task');
  if (task && isSelected(task)) return true;
  throw new Error('Gemini Task mode could not be selected/verified — audit NOT sent in Chat mode. Open Gemini, check the Chat/Task toggle is visible, then retry.');
}
function currentModelButton(preference) {
  const buttons = [...document.querySelectorAll('button')];
  return buttons.find(b => {
    const t = (b.innerText || '').trim();
    return preference.some(name => new RegExp('^' + name + '$', 'i').test(t));
  }) || null;
}
async function trySelectModel(preference) {
  const shown = currentModelButton(preference);
  if (shown) return (shown.innerText || '').trim(); // already on a preferred model
  const buttons = [...document.querySelectorAll('button')];
  const selector = buttons.find(b => /model|neon|orca|carbon|flash|pro/i.test(b.innerText || ''));
  if (selector) {
    selector.click(); await sleep(1200);
    for (const name of preference) {
      const opt = [...document.querySelectorAll('button, [role="option"], [role="menuitem"]')]
        .find(el => new RegExp('\\b' + name + '\\b', 'i').test(el.innerText || ''));
      if (opt) { opt.click(); await sleep(1000); return name; }
    }
    document.body.click();
  }
  return 'unknown';
}
function extractJson(text) {
  const clean = String(text || '').replace(/```(?:json)?/gi, '');
  const start = clean.indexOf('{'); const end = clean.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try { return JSON.parse(clean.slice(start, end + 1)); } catch { return null; }
}
async function runAudit(prompt, modelPreference) {
  await ensureTaskMode();
  const modelUsed = await trySelectModel(modelPreference || ['Neon', 'Orca', 'Carbon']);
  await ensureTaskMode(); // model picker must not flip the mode back
  const editor = findEditor();
  if (!editor) throw new Error('Gemini editor not found. Open gemini.google.com and log in, then retry.');
  editor.focus();
  document.execCommand('selectAll', false, null);
  document.execCommand('insertText', false, prompt);
  await sleep(800);
  const sendBtn = document.querySelector('button[aria-label*="Send" i], button[aria-label*="Submit" i]')
    || [...document.querySelectorAll('button')].find(b => /send/i.test(b.getAttribute('aria-label') || ''));
  if (sendBtn && !sendBtn.disabled) sendBtn.click();
  else editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await sleep(2500);
  const stillThere = (findEditor() && (findEditor().innerText || findEditor().value || '')).includes('SNAPSHOT END');
  if (stillThere) { // prompt did not send: one retry via Enter
    const ed = findEditor(); ed.focus();
    ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await sleep(2500);
    const again = (findEditor() && (findEditor().innerText || findEditor().value || '')).includes('SNAPSHOT END');
    if (again) throw new Error('Gemini prompt was inserted in Task mode but did not send. Check the Gemini tab and retry.');
  }
  const deadline = Date.now() + 8 * 60000;
  let lastText = ''; let stable = 0;
  while (Date.now() < deadline) {
    await sleep(4000);
    const responses = document.querySelectorAll('message-content, .model-response-text, [data-response-index]');
    const text = responses.length ? responses[responses.length - 1].innerText : '';
    const parsed = extractJson(text);
    if (parsed && parsed.scores) {
      if (text === lastText) { stable += 1; if (stable >= 2) return { report: parsed, modelUsed, mode: 'Task' }; }
      else stable = 0;
    }
    lastText = text;
  }
  throw new Error('Gemini did not return a JSON audit report within 8 minutes');
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type !== 'AUDIT_RUN') return false;
  runAudit(msg.prompt, msg.modelPreference)
    .then(r => sendResponse({ ok: true, report: r.report, modelUsed: r.modelUsed, mode: r.mode }))
    .catch(e => sendResponse({ ok: false, error: e.message }));
  return true;
});
