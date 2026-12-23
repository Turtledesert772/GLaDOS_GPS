import { CONFIG } from './config.js';
import { getLang } from './i18n.js';
import { logI, logE } from './log.js';
import { EDITION } from './edition.js';

// Synthèse vocale, par ordre de préférence :
//   1. LocalTts  : plugin natif embarqué (Kokoro, hors ligne, FR + EN, effet métallique)
//   2. TextToSpeech : voix standard du téléphone
//   3. speechSynthesis : navigateur (tests sur PC)
// Priorités : 2 = consigne de navigation (coupe une remarque en cours), 1 = remarque.
const cap = typeof window !== 'undefined' ? window.Capacitor : undefined;
const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
const plug = (n) => { try { return native ? cap.Plugins?.[n] || cap.registerPlugin(n) : null; } catch (e) { return null; } };
const LOCAL = plug('LocalTts');
const TTS = plug('TextToSpeech');
let localOk = !!LOCAL;
let robot = CONFIG.voice.robot;
const EKEY = 'glados_engine';
let engine = CONFIG.voice.engine;
try { const e = localStorage.getItem(EKEY); if (e === 'glados' || e === 'kokoro') engine = e; } catch (e) { /* défaut */ }
if (EDITION.share) engine = 'glados'; // édition partagée : Kokoro n'est pas embarqué
export const getEngine = () => engine;
export function setEngine(e) { if (EDITION.share) return; engine = e === 'kokoro' ? 'kokoro' : 'glados'; try { localStorage.setItem(EKEY, engine); } catch (x) { /* facultatif */ } }

let muted = false;
let current = null; // { text, prio }
let queue = [];
const log = [];
export const spokenLog = log;

export const hasLocalVoice = () => localOk;
export const isRobot = () => robot;
export function setRobot(v) { robot = !!v; }
export function setMuted(v) { muted = v; if (v) stop(); }
export function isMuted() { return muted; }

// Charge le moteur de voix à l'avance (quelques secondes la première fois).
export async function warmup() {
  if (!localOk) return false;
  try { await LOCAL.warmup({ lang: getLang(), engine }); return true; } catch (e) { return false; }
}

export function stop() {
  queue = [];
  current = null;
  halt();
}
function halt() {
  if (localOk) LOCAL.stop().catch(() => {});
  if (TTS) TTS.stop().catch(() => {});
  if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
}

// keep : la phrase ne peut pas être coupée par une consigne (les engueulades après une erreur vont jusqu'au bout).
// Une consigne de navigation (prio 2) passe alors devant les autres phrases en attente, juste après celle en cours.
export function speak(text, prio = 1, keep = false) {
  if (!text) return;
  log.push({ t: Date.now(), prio, text });
  if (log.length > 50) log.shift();
  if (muted) return;
  if (current && prio > current.prio && !current.keep) {
    // consigne importante : on coupe la remarque en cours
    queue = queue.filter((q) => q.prio >= prio);
    queue.unshift({ text, prio, keep });
    halt();
    return;
  }
  if (current) {
    if (prio === 1 && !keep && queue.length >= 2) return; // trop de bavardage en attente
    queue.push({ text, prio, keep });
    queue.sort((x, y) => y.prio - x.prio); // tri stable : les consignes d'abord, l'ordre d'arrivée sinon
    return;
  }
  run({ text, prio, keep });
}

function localParams(text) {
  const lang = getLang();
  const v = CONFIG.voice[lang];
  return { text, lang, engine, speaker: v.speaker, speed: engine === 'kokoro' ? v.speed : CONFIG.voice.gladosSpeed, robot };
}

// Prépare une phrase en tâche de fond (cache disque) pour qu'elle parte tout de suite le moment venu.
// Seulement quand la voix est au repos ; abandonné côté natif si une lecture démarre.
export function prefetch(text) {
  if (!localOk || muted || !text || current || queue.length) return false;
  LOCAL.prefetch(localParams(text)).catch(() => {});
  return true;
}

async function say(text) {
  const lang = getLang();
  const v = CONFIG.voice[lang];
  if (localOk) {
    const t0 = Date.now();
    try {
      await LOCAL.speak(localParams(text));
      logI('voix', { moteur: engine, langue: lang, caracteres: text.length, ms: Date.now() - t0 });
      return;
    } catch (e) {
      logE('voix embarquée KO, repli sur la voix du téléphone', { moteur: engine, langue: lang, msg: e && e.message });
      localOk = false;
    }
  }
  if (TTS) {
    await TTS.speak({ text, lang: v.lang, rate: v.rate, pitch: v.pitch, volume: 1.0, category: 'playback' });
  } else if (typeof speechSynthesis !== 'undefined') {
    await new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = v.lang;
      u.rate = v.rate;
      u.pitch = v.pitch;
      u.onend = u.onerror = resolve;
      speechSynthesis.speak(u);
    });
  }
}

async function run(item) {
  current = item;
  try {
    await say(item.text);
  } catch (e) {
    // une synthèse interrompue rejette parfois : sans importance
  }
  current = null;
  const nextItem = queue.shift();
  if (nextItem && !muted) run(nextItem);
}
