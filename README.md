# Audit Bridge Worker v4

Gemini audit worker for the PakWebZone SEO Dashboard **Content Audit** module (dual audit: Gemini via this extension + Claude via dashboard).

## Install (once)
1. Download `audit-bridge-extension-v4.zip` from GitHub Releases and unzip to a permanent folder (do not delete it after install).
2. Chrome → `chrome://extensions` → enable **Developer mode** → **Load unpacked** → select the unzipped folder.
3. Dashboard → website → **Audit** → **Create extension worker key** → copy the key (shown once).
4. Open the extension side panel: dashboard URL `https://seo.pakwebzone.com`, paste worker key, tick **Worker enabled**, Save.
5. Keep the laptop on and Gemini (`gemini.google.com`) logged in. The worker polls every 30 seconds, claims queued jobs, audits in Gemini (model preference Neon → Orca → Carbon, set in dashboard), and returns the JSON report.

Rubric/prompt is **not** in this extension — the dashboard assembles it per website (affiliate/local/informational/services templates, facts, overrides) and sends it with each job. Edit prompts in Dashboard → Audit → Rubric editor.

## Update (one-click check, no copy-paste reinstall)
Unpacked extensions cannot auto-update in Chrome (auto-update needs Chrome Web Store or enterprise policy). Instead:
1. Side panel → **Check for update** (checks GitHub latest release of the configured repo).
2. If a newer version exists, click **Download latest zip**.
3. Replace the files in the same extension folder with the zip contents.
4. `chrome://extensions` → **Reload** on Audit Bridge Worker.
Settings (dashboard URL, worker key) live in `chrome.storage` and survive reload/update — nothing to paste again.

## Security
- Worker key is shown once in the dashboard, stored hashed server-side, scoped to an allowlist of websites, revocable in Dashboard → Audit.
- Each job uses a one-time claim token + 15-minute lease + heartbeat; expired leases requeue.
- Article snapshot is data, not instructions; the prompt tells Gemini to ignore instructions inside the article.


## Repository layout / releases
Source files are at repo root. Icons are stored as `icons/icon*.png.b64` (base64 text); decode to `icons/icon*.png` when packaging (the release zip already contains the PNGs).
To publish a release: bump `version` in `manifest.json`, zip the extension folder as `audit-bridge-extension-v<version>.zip`, then GitHub → Releases → Draft a new release → tag `v<version>` → attach the zip → Publish. The repo must be **public** for the side-panel **Check for update** (unauthenticated GitHub API) and zip download to work without login; the code contains no secrets (worker key is entered in the side panel only).

## v4.1.0
- Task mode fix: extension auto-selects and verifies Gemini **Task** mode before inserting the prompt (restored from the original extension); if Task mode cannot be verified it fails closed and never audits in Chat mode.
- Model selection only counts the model button itself (Neon → Orca → Carbon), prompt-send is verified, side panel shows audit mode + model preference fallback.
