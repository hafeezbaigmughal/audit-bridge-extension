'use strict';
/* Gemini page driver: pick preferred model when a selector exposes it,
   submit the dashboard prompt, wait for a JSON report in the reply. */
const sleep = ms => new Promise(r => setTimeout(r, ms));
function findEditor() {
  return document.querySelector('div[contenteditable="true"][role="textbox"]')
    || document.querySelector('rich-textarea div[contenteditable="true"]')
    || document.querySelector('textarea');
}
async function trySelectModel(preference) {
  const text = () => document.body.innerText || '';
  for (const name of preference) {
    if (new RegExp('\\b' + name + '\\b').test(text())) return name; // already shown/selected
  }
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
  const modelUsed = await trySelectModel(modelPreference || ['Neon', 'Orca', 'Carbon']);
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
  const deadline = Date.now() + 8 * 60000;
  let lastText = ''; let stable = 0;
  while (Date.now() < deadline) {
    await sleep(4000);
    const responses = document.querySelectorAll('message-content, .model-response-text, [data-response-index]');
    const text = responses.length ? responses[responses.length - 1].innerText : '';
    const parsed = extractJson(text);
    if (parsed && parsed.scores) {
      if (text === lastText) { stable += 1; if (stable >= 2) return { report: parsed, modelUsed }; }
      else stable = 0;
    }
    lastText = text;
  }
  throw new Error('Gemini did not return a JSON audit report within 8 minutes');
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type !== 'AUDIT_RUN') return false;
  runAudit(msg.prompt, msg.modelPreference)
    .then(r => sendResponse({ ok: true, report: r.report, modelUsed: r.modelUsed }))
    .catch(e => sendResponse({ ok: false, error: e.message }));
  return true;
});
