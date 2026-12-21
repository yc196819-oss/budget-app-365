import { installMode, iconNotice, isIOS, isMobile } from '../domain/install.js';
import { readLocal, writeLocal } from './storage.js';

// Installing the app on the device. Chrome and Edge offer their own install
// dialog through "beforeinstallprompt", which fires once, early: it is kept
// here (this module is loaded at startup) until the person asks to install.

let deferred = null;
let installed = false;
const listeners = new Set();
const emit = () => listeners.forEach((fn) => fn());

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; emit(); });
  window.addEventListener('appinstalled', () => { deferred = null; installed = true; emit(); });
}

export function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }

export function env() {
  const ua = navigator.userAgent;
  const touch = navigator.maxTouchPoints || 0;
  const standalone = installed || matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  return { standalone, ios: isIOS(ua, touch), hasPrompt: !!deferred, mobile: isMobile(ua, touch) };
}

export const mode = () => installMode(env());

// Opens the browser's install dialog. true when the person accepted.
export async function promptInstall() {
  if (!deferred) return false;
  const e = deferred;
  deferred = null;
  emit();
  e.prompt();
  const choice = await e.userChoice.catch(() => null);
  return !!choice && choice.outcome === 'accepted';
}

const KEY = 'install:dismissed';
export const dismissedAt = () => readLocal(KEY, '');
export function dismiss() { writeLocal(KEY, String(Date.now())); emit(); }

// The home-screen icon this iPhone has. Its version is in the address of the
// page's own icon (scripts/icon-version.mjs). iOS never tells which icon is on
// the home screen, so the first opening from it is remembered; an app added
// again starts with empty storage, so it begins from the new icon by itself.
const ICON_KEY = 'install:icon';
function iconNow() {
  const link = document.querySelector('link[rel="apple-touch-icon"]');
  return link ? new URL(link.href).searchParams.get('v') || '' : '';
}
export function iconChanged() {
  const e = env();
  const seen = readLocal(ICON_KEY, '');
  if (e.standalone && e.ios && !seen) { writeLocal(ICON_KEY, iconNow()); return false; }
  return iconNotice(e, seen, iconNow());
}
export function iconSeen() { writeLocal(ICON_KEY, iconNow()); emit(); }
