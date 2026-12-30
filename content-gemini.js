'use strict';
/* Gemini driver v4.2 — Task selection ported EXACTLY from original
   working extension v2.1.7: visible controls only, selected state from
   node+parent+mat-button-toggle, composer hint / "Submit task" confirm.
   v4.1 checked only the button itself, so it believed Task was selected
   while visible toggle showed Chat, inserted prompt unsent.
   Fail closed: never insert/send in Chat mode. */
const sleep = ms => new Promise(r => setTimeout(r, ms));
const CONTROL = "button,[role='button'],[role='combobox'],[role='tab'],[role='radio'],[role='option'],[role='menuitem'],[role='menuitemradio'],mat-option";
const USER_MESSAGE = "user-query, .user-query, [data-message-author-role='user'], [data-test-id='user-query']";
const RESPONSE = "model-response, [data-message-author-role='assistant'], [data-test-id='model-response']";
const visible = n => Boolean(n && n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden');
const controls = () => [...document.querySelectorAll(CONTROL)].filter(visible);
const labels = n => [n.getAttribute('aria-label'), n.getAttribute('title'), n.innerText].filter(Boolean).map(v => v.trim().replace(/\s+/g, ' '));
const named = (items, re) => items.find(n => labels(n).some(l => re.test(l)));
const enabled = n => n && !n.disabled && n.getAttribute('aria-disabled') !== 'true';
async function waitFor(find, timeout = 12000) {
  const deadline = Date.now() + timeout;
  do { const r = find(); if (r) return r; await sleep(200); } while (Date.now() < deadline);
  return null;
}
function composer() {
  return [...document.querySelectorAll("rich-textarea [contenteditable='true'], .ql-editor[contenteditable='true'], [role='textbox'][contenteditable='true'], textarea")].find(visible);
}
function selected(node) {
  return [node, node && node.parentElement, node && node.closest('mat-button-toggle')].filter(Boolean).some(el =>
    ['aria-selected', 'aria-pressed', 'aria-checked'].some(k => el.getAttribute(k) === 'true') ||
    ['checked', 'selected', 'active'].includes(el.getAttribute('data-state')) ||
    [...el.classList].some(c => /^(?:(?:is-|mode-)?(?:selected|active)|mat-button-toggle-checked|mdc-segmented-button__segment--selected)$/.test(c)));
}
const taskControl = () => named(controls(), /^(?:task|task mode|switch to task mode)$/i);
const chatControl = () => named(controls(), /^(?:chat|chat mode|switch to chat mode)$/i);
function taskSelected() {
  const editor = composer();
  const hint = editor && ['aria-label', 'placeholder', 'data-placeholder'].map(a => editor.getAttribute(a) || '').join(' ');
  if (selected(chatControl()) && !selected(taskControl())) return false;
  return selected(taskControl()) ||
    Boolean(hint && /\b(?:describe|create|start|assign)\b.{0,35}\btask\b/i.test(hint)) ||
    Boolean(named(controls(), /^submit task$/i));
}
function realClick(el) {
  if (!el) return;
  for (const t of [el.closest('mat-button-toggle'), el.parentElement, el].filter(Boolean)) {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
      t.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    }
  }
  el.click();
}
async function ensureTaskMode() {
  for (let attempt = 0; attempt < 4; attempt++) {
    if (taskSelected()) return true;
    const mode = await waitFor(() => taskSelected() || taskControl(), 8000);
    if (!mode) throw new Error('Gemini Task Mode toggle not found. Check signed-in Gemini account.');
    if (mode === true) return true;
    realClick(mode);
    if (await waitFor(taskSelected, 6000)) return true;
    await sleep(800);
  }
  throw new Error('Gemini did not confirm Task Mode selected — audit NOT sent in Chat mode. Click Task manually once, retry.');
}
function modelPicker() {
  const items = controls().filter(n => !n.closest("[role='menu'],[role='listbox'],mat-option,nav,aside," + RESPONSE + ',' + USER_MESSAGE));
  return named(items, /^(?:select|choose|change|current)?\s*(?:gemini )?model\b/i) ||
    named(items.filter(n => n.hasAttribute('aria-haspopup') || /model/i.test(n.getAttribute('data-test-id') || '')), /\b(?:neon|orca|carbon|argon|hydrogen|flash|pro|auto)\b/i) ||
    named(items, /^(?:(?:gemini(?:\s+4)?|4)\s+)?(?:neon|orca|carbon|argon|hydrogen|flash|pro|auto)$/i);
}
function modelOption(name) {
  const items = controls().filter(n => n !== modelPicker() && !n.closest('nav,aside,' + RESPONSE + ',' + USER_MESSAGE));
  const options = items.filter(n => n.closest("[role='menu'],[role='listbox'],[role='dialog'],mat-option") ||
    ['option', 'menuitemradio', 'menuitem', 'radio'].includes(n.getAttribute('role')));
  return named(options.length ? options : items, new RegExp('\\b' + name + '\\b', 'i')) ||
    named([...document.querySelectorAll("[role='menu'] span, [role='listbox'] span, .cdk-overlay-pane span, .mat-mdc-menu-panel span")].filter(visible),
      new RegExp('^(?:(?:gemini(?:\\s+4)?|4)\\s+)?' + name + '$', 'i'));
}
async function selectModel(preference) {
  for (const name of preference) {
    const p = modelPicker();
    if (p && named([p], new RegExp('\\b' + name + '\\b', 'i'))) return name;
  }
  for (const name of preference) {
    for (let attempt = 0; attempt < 2; attempt++) {
      let option = modelOption(name);
      if (!option) {
        const picker = await waitFor(modelPicker, 6000);
        if (!enabled(picker)) break;
        realClick(picker);
        option = await waitFor(() => modelOption(name), 6000);
      }
      if (option && enabled(option)) {
        realClick(option);
        const ok = await waitFor(() => { const p = modelPicker(); return p && named([p], new RegExp('\\b' + name + '\\b', 'i')); }, 6000);
        if (ok) return name;
      }
    }
  }
  const p = modelPicker();
  return p ? (labels(p)[0] || 'unknown') : 'unknown';
}
function insertText(editor, prompt) {
  editor.focus();
  if (editor instanceof HTMLTextAreaElement) {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(editor, prompt);
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, data: prompt }));
    return;
  }
  document.execCommand('selectAll', false, null);
  if (!document.execCommand('insertText', false, prompt)) {
    editor.textContent = prompt;
    editor.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: prompt }));
  }
}
function extractJson(text) {
  const clean = String(text || '').replace(/```(?:json)?/gi, '');
  const s = clean.indexOf('{'); const e = clean.lastIndexOf('}');
  if (s < 0 || e <= s) return null;
  try { return JSON.parse(clean.slice(s, e + 1)); } catch { return null; }
}
async function runAudit(prompt, modelPreference) {
  await ensureTaskMode();
  const modelUsed = await selectModel(modelPreference || ['Neon', 'Orca', 'Carbon']);
  await ensureTaskMode();
  const editor = await waitFor(composer);
  if (!editor) throw new Error('Gemini task composer could not be identified.');
  const existing = (editor.value || editor.innerText || '').trim();
  if (existing && !existing.includes('SNAPSHOT END')) throw new Error('Gemini composer already contains a draft — clear it and retry.');
  insertText(editor, prompt);
  await sleep(600);
  if (!taskSelected()) throw new Error('Task Mode lost after inserting prompt — NOT sent in Chat mode.');
  if (!(editor.value || editor.innerText || '').includes('SNAPSHOT END')) throw new Error('Prompt did not insert into Gemini composer.');
  let sent = false;
  for (let attempt = 0; attempt < 3 && !sent; attempt++) {
    const send = await waitFor(() => {
      const b = named(controls(), /^(?:submit(?: task)?|send message|send task|send)$/i) ||
        document.querySelector("button[aria-label*='Send' i], button[aria-label*='Submit' i]");
      return enabled(b) && visible(b) && b;
    }, 8000);
    if (!send) throw new Error('Gemini send/submit button not found or disabled.');
    realClick(send);
    sent = Boolean(await waitFor(() => {
      const ed = composer();
      const left = ed ? (ed.value || ed.innerText || '') : '';
      return !left.includes('SNAPSHOT END') ||
        [...document.querySelectorAll(USER_MESSAGE)].some(n => (n.innerText || '').includes('SNAPSHOT END'));
    }, 6000));
  }
  if (!sent) throw new Error('Prompt inserted in Task mode but did not send after 3 attempts. Check Gemini tab.');
  const deadline = Date.now() + 8 * 60000;
  let lastText = ''; let stable = 0;
  while (Date.now() < deadline) {
    await sleep(4000);
    const last = [...document.querySelectorAll(RESPONSE)].filter(visible).at(-1);
    const body = last && (last.querySelector('.model-response-text, message-content .markdown, .markdown') || last);
    const text = body ? (body.innerText || '') : '';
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
