// Updates, as reported by the Android side (Updater.kt): it checks GitHub in the background and
// downloads whatever is new by itself. This module keeps the state and shows the banner for it.

import { html, useEffect, useState } from './vendor/preact-htm.js';
import { Modal } from './ui/components.js';

const android = () => window.KeyglowAndroid;
let state = { state: 'none' };
const listeners = new Set();
function set(s) { state = { ...state, ...s }; for (const fn of listeners) fn(state); }

window.__kgUpdate = (r) => set({ ...r, checking: false, failed: null });
window.__kgUpdateFailed = (msg) => set({ failed: msg || 'The install did not go through', installing: false });

export const updateState = () => state;
export function onUpdate(fn) { listeners.add(fn); return () => listeners.delete(fn); }
export const canUpdate = () => !!(android() && android().checkForUpdates);

export function checkNow() {
  if (!canUpdate()) return;
  set({ checking: true });
  android().checkForUpdates();
}

/** {native, web}: short codes for what is running, for Settings. */
export function buildInfo() {
  try { return JSON.parse(android().buildInfo()); } catch (e) { return null; }
}

export function restartIntoUpdate() { android()?.applyUpdate(); }

/** Returns 'ok' or 'permission' (Android needs a one-time switch first). */
export function installUpdate() {
  if (!canUpdate()) return 'unavailable';
  const r = android().installUpdate();
  if (r === 'ok') set({ installing: true, failed: null });
  return r;
}
export function openInstallSettings() { android()?.openInstallSettings(); }

export function useUpdate() {
  const [s, setS] = useState(state);
  useEffect(() => onUpdate(setS), []);
  return s;
}

/** A quiet banner at the bottom of the menu screens when an update is ready. */
export function UpdateBanner({ screen }) {
  const s = useUpdate();
  const [hidden, setHidden] = useState(null);
  const [askPermission, setAskPermission] = useState(false);
  // Never interrupt playing, lessons or calibration.
  if (!['home', 'songs', 'practice', 'path', 'profile', 'settings'].includes(screen)) return null;
  const ready = s.state === 'web' || s.state === 'apk';
  if (!ready || hidden === s.state) return null;
  const install = () => {
    const r = installUpdate();
    if (r === 'permission') setAskPermission(true);
  };
  return html`<div class="update-banner">
    <span class="update-dot"></span>
    <div class="update-text">
      ${s.state === 'web'
        ? html`<b>Keyglow has been updated.</b> Restart to use the new version (or it starts next time).`
        : s.failed ? html`<b>The update didn’t install.</b> ${s.failed}`
        : s.installing ? html`<b>Installing…</b> Keyglow will close for a moment — open it again afterwards.`
        : html`<b>A new version of Keyglow is ready.</b> It has been downloaded.`}
    </div>
    ${s.state === 'web'
      ? html`<button class="btn small" onClick=${restartIntoUpdate}>Restart</button>`
      : html`<button class="btn small" disabled=${s.installing && !s.failed} onClick=${install}>${s.failed ? 'Try again' : 'Install'}</button>`}
    <button class="update-close" title="Later" onClick=${() => setHidden(s.state)}>✕</button>
    ${askPermission ? html`<${Modal} onClose=${() => setAskPermission(false)}>
      <h2>One switch, once</h2>
      <p class="muted" style="font-size:17px;line-height:1.5">Android asks you to allow Keyglow to install its own updates. On the next screen, turn on <b>Allow from this source</b>, then come back and tap <b>Install</b> again.</p>
      <div class="row" style="justify-content:flex-end"><button class="btn ghost" onClick=${() => setAskPermission(false)}>Not now</button>
        <button class="btn" onClick=${() => { openInstallSettings(); setAskPermission(false); }}>Open settings</button></div>
    </${Modal}>` : null}
  </div>`;
}
