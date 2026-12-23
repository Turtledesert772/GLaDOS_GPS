// Phrases de GLaDOS écrites par un LLM (Gemini).
// Principe : le modèle ne voit JAMAIS la position, le trajet ni les recherches. On lui demande à l'avance
// des réserves de phrases par catégorie (erreur, virage raté, arrivée…), gardées sur l'appareil, puis
// `remarks.js` pioche dedans comme dans les phrases écrites à la main. Hors ligne, rien ne change.
import { getLang } from './i18n.js';
import { logI, logW, logE } from './log.js';

const KEY_CFG = 'glados_llmcfg';
const KEY_POOL = 'glados_llmpool';
const MAX_PER_CAT = 40;
const cap = typeof window !== 'undefined' ? window.Capacitor : undefined;
const HTTP = cap && cap.isNativePlatform && cap.isNativePlatform() ? cap.Plugins?.CapacitorHttp : null;

const DEFAULT = { on: false, key: '', model: 'gemini-flash-lite-latest' };
let cfg = { ...DEFAULT };
let pool = { fr: {}, en: {}, tried: 0, ok: 0, err: '' };
try { cfg = { ...cfg, ...JSON.parse(localStorage.getItem(KEY_CFG) || '{}') }; } catch (e) { /* défaut */ }
try { pool = { ...pool, ...JSON.parse(localStorage.getItem(KEY_POOL) || '{}') }; } catch (e) { /* vide */ }
const save = () => { try { localStorage.setItem(KEY_POOL, JSON.stringify(pool)); } catch (e) { /* facultatif */ } };

export const getLlmConfig = () => ({ ...cfg });
export function setLlmConfig(patch) {
  cfg = { ...cfg, ...patch };
  try { localStorage.setItem(KEY_CFG, JSON.stringify(cfg)); } catch (e) { /* facultatif */ }
}

// catégorie → combien de phrases demander, variables autorisées, contexte donné au modèle
const CATS = {
  start: { n: 6, vars: [], about: 'the trip is starting (route computed, driver about to leave)' },
  offroute: { n: 10, vars: [], about: 'the driver just left the planned route' },
  missed: { n: 10, vars: [], about: 'the driver drove past a turn that was announced' },
  reroute: { n: 8, vars: [], about: 'a new route is being calculated after a mistake' },
  reroute_many: { n: 8, vars: ['n'], about: 'a new mistake; {n} is the number of mistakes so far (must appear exactly as {n})' },
  slow: { n: 6, vars: [], about: 'the driver is driving very slowly (tease the pace, but NEVER urge them to speed up)' },
  perfect: { n: 6, vars: ['km'], about: 'no mistake for {km} kilometres (must appear exactly as {km}); grudging, suspicious praise' },
  arrival: { n: 6, vars: [], about: 'arrival at the destination, with no mistakes' },
  arrival_errors: { n: 6, vars: ['n'], about: 'arrival despite {n} mistakes (must appear exactly as {n})' },
};

let staticSource = () => [];
export const setStaticSource = (fn) => { staticSource = fn; };

export const CAT_KEYS = Object.keys(CATS);
export function removeGenerated(lang, cat, text) {
  pool[lang][cat] = generated(lang, cat).filter((x) => x.t !== text);
  pool.blocked = [...new Set([...(pool.blocked || []), norm(text)])].slice(-400); // pour que Gemini ne la reproduise pas
  save();
}
export function clearGenerated(lang) {
  for (const cat of Object.keys(pool[lang] || {})) {
    for (const x of pool[lang][cat]) pool.blocked = [...(pool.blocked || []), norm(x.t)];
    pool[lang][cat] = [];
  }
  pool.blocked = [...new Set(pool.blocked || [])].slice(-400);
  save();
}

export function generated(lang, cat) { return (pool[lang] && pool[lang][cat]) || []; }
export function markUsed(lang, cat, text) {
  const e = generated(lang, cat).find((x) => x.t === text);
  if (e) { e.u = (e.u || 0) + 1; save(); }
}
export function llmStatus() {
  const lang = getLang();
  const count = Object.values(pool[lang] || {}).reduce((s, a) => s + a.length, 0);
  return { on: cfg.on, hasKey: !!cfg.key, count, lastOk: pool.ok, lastErr: pool.err, busy };
}

const norm = (s) => s.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').replace(/\s+/g, ' ').trim();
const BAD = /(https?:|www\.|\.com\b|tournez|à gauche|à droite|demi-tour|turn left|turn right|\bu-turn\b|plus vite|accélér|foncez|speed up|faster|floor it|pedal to)/i;

// Filtre appliqué à chaque phrase reçue : le modèle peut se tromper, pas l'appli.
export function sanitize(cat, raw) {
  if (typeof raw !== 'string') return null;
  let s = raw.replace(/^[\s"'«»“”*\-–•\d.)]+|[\s"'«»“”*]+$/g, '').replace(/\s+/g, ' ').trim();
  if (s.length < 12 || s.length > 150) return null;
  const allowed = CATS[cat].vars;
  const found = s.match(/\{[^}]*\}/g) || [];
  if (found.some((v) => !allowed.includes(v.slice(1, -1)))) return null;
  if (allowed.some((v) => !s.includes(`{${v}}`))) return null;
  if (/\d/.test(s.replace(/\{\w+\}/g, ''))) return null; // pas de chiffres inventés
  if (BAD.test(s)) return null;
  return s;
}

const SYSTEM = `You write short spoken lines for GLaDOS, the passive-aggressive AI from Portal, who acts as a sarcastic GPS companion in a car.
Style: cold, dry, deadpan, clinical, quietly cruel humour about the driver's navigation. Think understatement, fake concern, "for the record", mock science.
Hard rules:
- Each line is ONE or TWO short sentences, at most 18 words, easy to read aloud.
- Never give driving or turn instructions, never mention left/right/directions, street names, places or numbers (except the given placeholders, written exactly as {n} or {km}).
- Never encourage speeding, haste or risky driving.
- Tease only the driver's navigation. No slurs, no threats of harm, no sexual, political or personal content, no profanity.
- Every line must be different in structure and wording. No emojis, no quotes, no numbering.`;

function prompt(lang) {
  const language = lang === 'fr' ? 'French, addressing the driver formally with "vous"' : 'English';
  const lines = Object.entries(CATS).map(([k, c]) => `- "${k}": ${c.n} lines. Situation: ${c.about}.`).join('\n');
  return `Write the lines in ${language}. Return JSON: an object whose keys are the categories below and whose values are arrays of strings.\n${lines}`;
}

function schema() {
  const props = {};
  for (const k of Object.keys(CATS)) props[k] = { type: 'ARRAY', items: { type: 'STRING' } };
  return { type: 'OBJECT', properties: props, required: Object.keys(CATS) };
}

async function callGemini(body) {
  const model = String(cfg.model || DEFAULT.model).replace(/^models\//, '').trim();
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
  const headers = { 'Content-Type': 'application/json', 'x-goog-api-key': cfg.key };
  let status, data;
  if (HTTP) {
    const r = await HTTP.post({ url, headers, data: body, connectTimeout: 8000, readTimeout: 40000 });
    status = r.status; data = typeof r.data === 'string' ? JSON.parse(r.data) : r.data;
  } else {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 45000);
    try {
      const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body), signal: ctl.signal });
      status = r.status; data = await r.json().catch(() => ({}));
    } finally { clearTimeout(timer); }
  }
  if (status !== 200) {
    const e = new Error((data && data.error && data.error.message ? data.error.message : `HTTP ${status}`).slice(0, 160));
    e.status = status;
    throw e;
  }
  return data;
}

let busy = false;
export async function refill({ lang = getLang() } = {}) {
  if (busy) return { added: 0, error: 'busy' };
  if (!cfg.key) return { added: 0, error: 'nokey' };
  busy = true;
  pool.tried = Date.now();
  const t0 = performance.now();
  try {
    const data = await callGemini({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: prompt(lang) }] }],
      generationConfig: { temperature: 1.1, responseMimeType: 'application/json', responseSchema: schema(), maxOutputTokens: 8192 },
    });
    const cand = data.candidates && data.candidates[0];
    const text = cand && cand.content && cand.content.parts ? cand.content.parts.map((p) => p.text || '').join('') : '';
    if (!text) throw new Error(data.promptFeedback && data.promptFeedback.blockReason ? `bloqué : ${data.promptFeedback.blockReason}` : 'réponse vide');
    const out = JSON.parse(text);
    pool[lang] = pool[lang] || {};
    let added = 0, rejected = 0;
    for (const cat of Object.keys(CATS)) {
      const list = pool[lang][cat] || (pool[lang][cat] = []);
      const known = new Set([...staticSource(lang, cat), ...list.map((x) => x.t)].map(norm));
      for (const b of pool.blocked || []) known.add(b);
      for (const raw of Array.isArray(out[cat]) ? out[cat] : []) {
        const s = sanitize(cat, raw);
        if (!s || known.has(norm(s))) { rejected++; continue; }
        known.add(norm(s));
        list.push({ t: s, u: 0 });
        added++;
      }
      if (list.length > MAX_PER_CAT) { // on garde les plus récentes, et on jette d'abord celles déjà entendues
        list.sort((a, b) => (a.u ? 1 : 0) - (b.u ? 1 : 0));
        list.length = MAX_PER_CAT;
      }
    }
    pool.ok = Date.now();
    pool.err = '';
    save();
    logI('llm : génération', { modele: cfg.model, langue: lang, ajoutees: added, rejetees: rejected, ms: Math.round(performance.now() - t0) });
    return { added, rejected };
  } catch (e) {
    pool.err = e.status ? `${e.status} ${e.message}` : e.message || String(e);
    save();
    logE('llm : échec', { modele: cfg.model, status: e.status, msg: String(e.message).slice(0, 120) });
    return { added: 0, error: pool.err };
  } finally { busy = false; }
}

// Relance une génération seulement si la réserve de phrases neuves s'épuise (et pas plus d'une fois par 6 h).
export function maybeRefill() {
  if (!cfg.on || !cfg.key || busy) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const lang = getLang();
  const fresh = (cat) => generated(lang, cat).filter((x) => !x.u).length;
  const low = Object.keys(CATS).some((cat) => fresh(cat) < 3);
  const wait = pool.ok ? 6 * 3600e3 : 10 * 60e3; // pas encore réussi : on réessaie toutes les 10 min
  if (low && Date.now() - pool.tried > wait) refill({ lang }).then((r) => { if (r.error) logW('llm : réserve non remplie', { e: r.error.slice(0, 80) }); });
}
