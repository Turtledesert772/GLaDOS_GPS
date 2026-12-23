// Journal : garde les erreurs et événements clés, puis les envoie tout seul au PC (tools/log_server.py).
// Rien de personnel : ni coordonnées GPS, ni textes de recherche, ni noms de lieux.
import { LOG_DEFAULT } from './logdefault.js';

const KEY_BUF = 'glados_logbuf';
const KEY_CFG = 'glados_logcfg';
const MAX_BUF = 400;
const cap = typeof window !== 'undefined' ? window.Capacitor : undefined;
const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
const HTTP = native ? cap.Plugins?.CapacitorHttp : null; // requêtes natives : pas de blocage « contenu mixte »

const session = Math.random().toString(36).slice(2, 8);
let buf = [];
let dirty = false;
let sending = false;
const status = { lastOk: 0, lastErr: '', goodUrl: '' };
let cfg = { enabled: LOG_DEFAULT.urls.length > 0, url: '' }; // version partagée : aucune adresse, journal éteint
try { buf = JSON.parse(localStorage.getItem(KEY_BUF) || '[]'); } catch (e) { buf = []; }
try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem(KEY_CFG) || '{}') }; } catch (e) { /* défaut */ }

export function log(l, m, d) {
  buf.push({ t: Date.now(), l, m: String(m).slice(0, 400), d });
  if (buf.length > MAX_BUF) buf.splice(0, buf.length - MAX_BUF);
  dirty = true;
}
export const logI = (m, d) => log('I', m, d);
export const logW = (m, d) => log('W', m, d);
export const logE = (m, d) => log('E', m, d);

export const getLogConfig = () => ({ ...cfg });
export function setLogConfig(patch) {
  cfg = { ...cfg, ...patch };
  try { localStorage.setItem(KEY_CFG, JSON.stringify(cfg)); } catch (e) { /* facultatif */ }
}
export const logStatus = () => ({ ...status, pending: buf.length, enabled: cfg.enabled });

function targets() {
  const list = cfg.url ? [cfg.url] : [...LOG_DEFAULT.urls];
  if (status.goodUrl && list.includes(status.goodUrl)) list.unshift(status.goodUrl); // la dernière qui a marché d'abord
  return [...new Set(list)];
}

async function post(url, body) {
  const headers = { 'Content-Type': 'application/json', 'X-Log-Token': LOG_DEFAULT.token };
  if (HTTP) {
    const r = await HTTP.post({ url, headers, data: body, connectTimeout: 3000, readTimeout: 4000 });
    if (r.status !== 200) throw new Error(`HTTP ${r.status}`);
    return;
  }
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 4000);
  try {
    const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
  } finally { clearTimeout(timer); }
}

export async function flushNow() {
  if (sending || !cfg.enabled || !buf.length) return status.lastOk > 0;
  sending = true;
  try {
    for (let round = 0; round < 5 && buf.length; round++) {
      const batch = buf.slice(0, 100);
      const body = { meta: { session, device: (navigator.userAgent.match(/\(([^)]*)\)/) || [, '?'])[1].slice(0, 80), lang: document.documentElement.lang }, entries: batch };
      let ok = false;
      for (const url of targets()) {
        try { await post(url, body); ok = true; status.goodUrl = url; break; } catch (e) { status.lastErr = `${e.message || e}`.slice(0, 80); }
      }
      if (!ok) return false;
      buf.splice(0, batch.length);
      dirty = true;
      status.lastOk = Date.now();
      status.lastErr = '';
    }
    return true;
  } finally { sending = false; }
}

// ───────────── Capture automatique ─────────────
export function installLogging() {
  window.addEventListener('error', (e) => logE('erreur JS', { msg: e.message, at: `${(e.filename || '').split('/').pop()}:${e.lineno}` }));
  window.addEventListener('unhandledrejection', (e) => logE('promesse rejetée', { msg: String(e.reason && (e.reason.message || e.reason)).slice(0, 200) }));
  for (const [name, lvl] of [['error', 'E'], ['warn', 'W']]) {
    const orig = console[name].bind(console);
    console[name] = (...args) => {
      orig(...args);
      if (args.some((a) => typeof a === 'string' && a.includes('AJAXError'))) return; // les tuiles sont comptées à part
      log(lvl, 'console.' + name, { msg: args.map((a) => (a && a.message) || String(a)).join(' ').slice(0, 250) });
    };
  }
  window.addEventListener('online', () => logI('réseau : en ligne'));
  window.addEventListener('offline', () => logW('réseau : hors ligne'));
  setInterval(() => {
    if (dirty) { try { localStorage.setItem(KEY_BUF, JSON.stringify(buf)); } catch (e) { /* plein */ } dirty = false; }
    flushNow().catch(() => {});
  }, 5000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushNow().catch(() => {}); });
  logI('démarrage', { natif: native, dpr: window.devicePixelRatio, langue: document.documentElement.lang });
}
