import * as maplibregl from './vendor/maplibre-gl.mjs';
import { CONFIG } from './config.js';
import { getRoute } from './routing.js';
import { searchPlaces } from './search.js';
import { Navigator, arrowFor, fmtDist } from './nav.js';
import { Simulator } from './sim.js';
import { EDITION } from './edition.js';
import { haversine } from './geo.js';
import { pickRemark, staticLines } from './remarks.js';
import * as voice from './voice.js';
import { getLlmConfig, setLlmConfig, llmStatus, refill, maybeRefill, generated, removeGenerated, clearGenerated } from './llm.js';
import { t, getLang, setLang, applyI18n } from './i18n.js';
import { RouteView, makePositionEl, makeReticle, lockReticle, makeOriginEl, demoRoute, applyMotionClass, getAnimSetting, setAnimSetting } from './routeview.js';
import { installLogging, logI, logW, logE, getLogConfig, setLogConfig, logStatus, flushNow } from './log.js';

installLogging();

const $ = (id) => document.getElementById(id);
const cap = window.Capacitor;
const isNative = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
const plugin = (name) => (isNative ? cap.Plugins?.[name] || cap.registerPlugin(name) : null);

const state = { pos: null, dest: null, origin: null, route: null, alts: [], mode: 'car', navigating: false, follow: true, northUp: false, flat: false, firstFix: false };
applyMotionClass();
let lastRemarkAt = 0;

// ───────────── Carte ─────────────
// Fond sombre : la carte OSM est inversée (clair → sombre) par les réglages du raster, les tracés restent par-dessus.
let dark = true;
try { dark = localStorage.getItem('glados_dark') !== '0'; } catch (e) { /* défaut : sombre */ }
const rasterPaint = (d) => (d
  ? { 'raster-brightness-min': 0.74, 'raster-brightness-max': 0.03, 'raster-hue-rotate': 190, 'raster-saturation': -0.85, 'raster-contrast': 0.12, 'raster-fade-duration': 120 }
  : { 'raster-brightness-min': 0, 'raster-brightness-max': 1, 'raster-hue-rotate': 0, 'raster-saturation': -0.55, 'raster-contrast': 0.1, 'raster-fade-duration': 120 });
function applyMapStyle() {
  if (!map.getLayer('osm')) return;
  for (const [k, v] of Object.entries(rasterPaint(dark))) map.setPaintProperty('osm', k, v);
  map.setPaintProperty('bg', 'background-color', dark ? '#04070d' : '#e9e5dc');
  $('layersBtn').classList.toggle('on', !dark);
}

const map = new maplibregl.Map({
  container: 'map',
  center: CONFIG.startCenter,
  zoom: 11,
  attributionControl: { compact: true },
  style: {
    version: 8,
    sources: {
      // Écran dense (téléphone) : tuiles de 256 px affichées sur 128 px CSS, donc un niveau de zoom plus fin → texte net.
      osm: { type: 'raster', tiles: [CONFIG.tileUrl], tileSize: (window.devicePixelRatio || 1) >= 2 ? 128 : 256, maxzoom: 19, attribution: '© OpenStreetMap' },
    },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': dark ? '#04070d' : '#e9e5dc' } }, // jamais de noir brut pendant le chargement en mode clair
      { id: 'osm', type: 'raster', source: 'osm', paint: rasterPaint(dark) },
    ],
  },
});

const car = new maplibregl.Marker({ element: makePositionEl(), rotationAlignment: 'map', pitchAlignment: 'map' });
const destMarker = new maplibregl.Marker({ element: makeReticle() });
const originMarker = new maplibregl.Marker({ element: makeOriginEl() });

// Trajets : trait or, partie parcourue éteinte, alternatives bleues, impulsion, bouchons (voir routeview.js)
const rv = new RouteView(map, maplibregl, {
  label: (alt, main) => {
    const d = Math.round((alt.timeS - main.timeS) / 60);
    return `${fmtTime(alt.timeS)}${d ? ` (${d > 0 ? '+' : ''}${d})` : ''}`;
  },
  onPick: (i) => pickAlt(i),
});
// Dès que le style est prêt (sans attendre les tuiles : réseau lent ou coupé)
map.on('style.load', () => { rv.init(); applyMapStyle(); });
map.on('dragstart', (e) => {
  if (state.navigating && e.originalEvent) { state.follow = false; syncUi(); }
});

// Boussole : l'aiguille rouge montre toujours le nord, quelle que soit l'orientation de la carte.
const syncCompass = () => { $('needle').style.transform = `rotate(${-map.getBearing()}deg)`; };
map.on('rotate', syncCompass);
map.on('load', syncCompass);
$('compass').onclick = () => {
  if (state.navigating) {
    state.northUp = !state.northUp; // nord en haut <-> carte tournée dans le sens de la route
    state.follow = true;
    if (state.northUp) map.easeTo({ bearing: 0, pitch: 0, duration: 400 });
  } else {
    map.easeTo({ bearing: 0, pitch: 0, duration: 400 });
  }
  syncUi();
};
$('locate').onclick = () => {
  if (!state.pos) return toast(t('gpsSearch'));
  state.follow = true;
  map.easeTo({ center: [state.pos.lon, state.pos.lat], zoom: Math.max(map.getZoom(), 15.5), duration: 600 });
  syncUi();
};
function syncUi() {
  const nv = state.navigating;
  kick();
  document.body.classList.toggle('navmode', nv);
  $('dock').hidden = nv || !$('preview').hidden;
  $('locate').classList.toggle('attn', nv && !state.follow);
  $('compass').classList.toggle('locked', nv && state.northUp);
}

// Tuiles : si le réseau tombe, MapLibre n'en redemande pas. On force un rechargement quand la connexion revient.
let tilesFailed = false;
let tileErrors = 0;
map.on('error', (e) => { if (e.sourceId === 'osm') { tilesFailed = true; tileErrors++; } });
setInterval(() => { if (tileErrors) { logW('cartes : tuiles en échec (60 s)', { n: tileErrors }); tileErrors = 0; } }, 60000);
function kickTiles() {
  if (!tilesFailed || !navigator.onLine) return;
  tilesFailed = false;
  try { map.getSource('osm').setTiles([CONFIG.tileUrl]); } catch (e) { /* carte pas prête */ }
}
window.addEventListener('online', kickTiles);
setInterval(kickTiles, 6000);

function drawRoute(route, opts = {}) {
  if (!route) rv.clear();
  else rv.show(route, opts.alts || [], { animate: !!opts.animate });
}
function fitRoute(route) {
  const b = new maplibregl.LngLatBounds();
  route.shape.forEach((p) => b.extend([p[1], p[0]]));
  map.fitBounds(b, { padding: { top: 130, bottom: 260, left: 50, right: 50 }, duration: 800 });
}

// ───────────── Utilitaires UI ─────────────
let toastTimer;
function toast(msg, ms = 3500) {
  const t = $('toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}
const fmtTime = (s) => { const m = Math.round(s / 60); return m >= 60 ? `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `${Math.max(1, m)} min`; };

// Pastille d'état du GPS : permet de vérifier d'un coup d'œil que la position est bien réelle.
let gpsErr = false;
function updateGps() {
  const el = $('gps');
  const p = state.pos;
  let txt, cls;
  if (p && p.sim) { txt = t('gpsSim'); cls = 'sim'; }
  else if (p) { cls = p.accuracy > 50 ? 'weak' : 'ok'; txt = t(cls === 'weak' ? 'gpsWeak' : 'gpsAcc', { m: Math.round(p.accuracy || 0) }); }
  else if (gpsErr) { txt = t('gpsOff'); cls = 'bad'; }
  else { txt = t('gpsSearch'); cls = 'weak'; }
  el.textContent = txt;
  el.className = cls;
  if (cls !== lastGpsCls) {
    lastGpsCls = cls;
    if (cls === 'bad') logE('GPS : indisponible');
    else logI('GPS : ' + cls, p && !p.sim ? { precision_m: Math.round(p.accuracy || 0) } : undefined);
  }
}
let lastGpsCls = '';

// ───────────── Navigation ─────────────
const nav = new Navigator({
  say: (text, prio) => voice.speak(text, prio),
  remark(cat, vars, force) {
    const now = Date.now();
    if (!force && now - lastRemarkAt < CONFIG.remarkMinIntervalMs) return;
    lastRemarkAt = now;
    voice.speak(pickRemark(cat, vars), 1, !!force); // erreur ou arrivée : la remarque va jusqu'au bout
  },
  offRoute: (fix, missed) => { logW(missed ? 'virage raté' : 'écart d’itinéraire', { distance_m: Math.round(nav.lastSnap?.distFromRoute || 0) }); doReroute(fix); },
  state: (s) => { updateBanner(s); prefetchNext(); },
  arrived() {
    logI('navigation : arrivée', { erreurs: nav.errors });
    $('banner').querySelector('#btext').textContent = t('arrived');
    setTimeout(stopNav, 8000);
  },
});

// Prépare à l'avance la voix des deux prochaines consignes (cache disque) : elles partent sans attendre la synthèse.
const prefetched = new Set();
function prefetchNext() {
  if (!nav.route) return;
  for (const m of [nav.route.maneuvers[nav.mi], nav.route.maneuvers[nav.mi + 1]]) {
    if (!m || !m.spoken || prefetched.has(m.spoken)) continue;
    if (voice.prefetch(m.spoken)) prefetched.add(m.spoken);
    break; // une phrase à la fois : la suivante au prochain point GPS
  }
}

async function doReroute(fix) {
  $('banner').classList.add('lost');
  try {
    const route = await getRoute([fix.lat, fix.lon], state.dest.pos, fix.heading);
    state.route = route;
    nav.replaceRoute(route);
    sim.running && sim.setRoute(route);
    drawRoute(route);
    rv.setProgress(0);
    $('banner').classList.remove('lost');
    voice.speak(pickRemark(nav.errors >= 3 ? 'reroute_many' : 'reroute', { n: nav.errors }), 1, true);
    lastRemarkAt = Date.now();
  } catch (e) {
    nav.errors = Math.max(0, nav.errors - 1);
    nav.rerouting = false;
    logE('recalcul impossible', { msg: e.message });
    toast(t('rerouteFail', { e: e.message }));
  }
}

function updateBanner(s) {
  if (!state.navigating) return;
  const b = $('banner');
  b.hidden = false;
  if (s.next) {
    $('arrow').textContent = arrowFor(s.next.type);
    $('bdist').textContent = fmtDist(s.distToNext);
    $('btext').textContent = s.offRoute ? t('rerouting') : s.next.text;
  }
  $('rem').textContent = `${fmtDist(s.remainingM)} · ${fmtTime(s.remainingS)}`;
  $('errs').textContent = s.errors ? t(s.errors > 1 ? 'errsN' : 'errs1', { n: s.errors }) : '';
}

function startNav() {
  if (!state.route) return;
  logI('navigation : départ', { km: Math.round(state.route.distanceM / 100) / 10, simule: !!state.origin });
  state.navigating = true;
  state.follow = true;
  state.northUp = false;
  nav.start(state.route);
  state.alts = [];
  drawRoute(state.route); // plus d'alternatives pendant le guidage
  addHistory(state.dest);
  $('navbar').hidden = false;
  showPreview(false);
  lastRemarkAt = Date.now();
  voice.speak(state.route.maneuvers[0]?.spoken, 1);
  voice.speak(pickRemark('start'), 1);
  keepAwake();
  syncUi();
  const p0 = state.origin || !state.pos ? { lat: state.route.shape[0][0], lon: state.route.shape[0][1] } : state.pos;
  updateBanner(nav.update({ lat: p0.lat, lon: p0.lon, speed: null, accuracy: 5 }) || {});
}

function stopNav() {
  logI('navigation : arrêt', { erreurs: nav.errors });
  state.navigating = false;
  sim.stop();
  voice.stop();
  nav.route = null;
  $('banner').hidden = true;
  $('banner').classList.remove('lost');
  $('navbar').hidden = true;
  showPreview(false);
  drawRoute(null);
  destMarker.remove();
  originMarker.remove();
  state.route = null;
  state.alts = [];
  state.dest = null;
  state.origin = null;
  state.northUp = false;
  endCam();
  syncUi();
  map.easeTo({ pitch: 0, bearing: 0, duration: 600 });
}

// ───────────── Position ─────────────
const sim = new Simulator((fix) => onFix(fix));

let gpsLast = 0;
function onFix(fix) {
  state.pos = fix;
  gpsLast = Date.now();
  updateGps();
  pushGlide(fix);
  if (!state.firstFix && !state.navigating) {
    state.firstFix = true;
    map.easeTo({ center: [fix.lon, fix.lat], zoom: 14, duration: 800 });
  }
  if (state.navigating) {
    nav.update(fix);
    if (nav.lastSnap) rv.setProgress(nav.lastSnap.s);
  }
}

// ───────────── Glissement de la voiture et de la caméra ─────────────
// Le GPS donne une position par seconde environ : on anime la voiture (et la caméra en guidage)
// de la position affichée vers la nouvelle, sur la durée moyenne entre deux positions.
const glide = { lat: null, lon: null, hdg: 0, hTo: 0, from: null, to: null, t0: 0, dur: 1000 };
let fixIv = 1000; // intervalle moyen entre deux positions (ms)
let lastFixAt = 0, fixCount = 0, fixSum = 0;
let raf = 0, lastFrame = 0, cam = null;
const angDiff = (a, b) => ((b - a + 540) % 360) - 180;
const GAIN_PAD = { top: 280, bottom: 0, left: 0, right: 0 }; // la voiture reste dans le bas de l'écran
const NO_PAD = { top: 0, bottom: 0, left: 0, right: 0 };

function pushGlide(fix) {
  const now = performance.now();
  if (lastFixAt) {
    const dt = now - lastFixAt;
    fixIv = Math.min(3000, Math.max(400, fixIv * 0.6 + dt * 0.4));
    fixCount++; fixSum += dt;
    if (fixCount >= 40) { logI('gps cadence', { moyenne_ms: Math.round(fixSum / fixCount) }); fixCount = 0; fixSum = 0; }
  }
  lastFixAt = now;
  const hOk = fix.heading != null && !Number.isNaN(fix.heading) && (fix.speed == null || fix.speed > 1);
  if (hOk) glide.hTo = fix.heading;
  if (glide.lat == null || haversine([glide.lat, glide.lon], [fix.lat, fix.lon]) > 400) {
    // première position ou saut (nouveau simulateur, téléportation) : pas de glissement
    glide.lat = fix.lat; glide.lon = fix.lon; glide.hdg = hOk ? fix.heading : glide.hdg;
    car.setLngLat([fix.lon, fix.lat]);
    if (!car._map) car.addTo(map);
  }
  glide.from = { lat: glide.lat, lon: glide.lon };
  glide.to = { lat: fix.lat, lon: fix.lon };
  glide.t0 = now;
  glide.dur = fixIv;
  kick();
}

const following = () => state.navigating && state.follow;
function kick() { if (!raf) { lastFrame = performance.now(); raf = requestAnimationFrame(frame); } }

function frame() {
  raf = 0;
  const now = performance.now();
  const dt = Math.min(0.1, Math.max(0.001, (now - lastFrame) / 1000));
  lastFrame = now;
  if (glide.to) {
    const p = Math.min(1, (now - glide.t0) / glide.dur);
    glide.lat = glide.from.lat + (glide.to.lat - glide.from.lat) * p;
    glide.lon = glide.from.lon + (glide.to.lon - glide.from.lon) * p;
    glide.hdg = (glide.hdg + angDiff(glide.hdg, glide.hTo) * (1 - Math.exp(-dt / 0.3)) + 360) % 360;
    car.setLngLat([glide.lon, glide.lat]);
    car.setRotation(glide.hdg);
  }
  let busy = glide.to && (now - glide.t0 < glide.dur + 50 || Math.abs(angDiff(glide.hdg, glide.hTo)) > 0.5);
  if (following() && glide.to) {
    const tgt = { zoom: 17, pitch: state.northUp || state.flat ? 0 : 55, bearing: state.northUp ? 0 : glide.hdg };
    if (!cam) { // prise en main : on part de la vue actuelle et on la ramène en douceur
      const c = map.getCenter();
      cam = { zoom: map.getZoom(), pitch: map.getPitch(), bearing: map.getBearing(), dLng: c.lng - glide.lon, dLat: c.lat - glide.lat };
    }
    const k = 1 - Math.exp(-dt / 0.3), kc = 1 - Math.exp(-dt / 0.35);
    cam.zoom += (tgt.zoom - cam.zoom) * k;
    cam.pitch += (tgt.pitch - cam.pitch) * k;
    cam.bearing = (cam.bearing + angDiff(cam.bearing, tgt.bearing) * k + 360) % 360;
    cam.dLng *= 1 - kc; cam.dLat *= 1 - kc;
    map.jumpTo({ center: [glide.lon + cam.dLng, glide.lat + cam.dLat], zoom: cam.zoom, pitch: cam.pitch, bearing: cam.bearing, padding: GAIN_PAD });
    busy = true;
  } else {
    cam = null;
  }
  if (busy) raf = requestAnimationFrame(frame);
}

// Fin du guidage : on retire le décalage de la caméra sans faire sauter la vue.
function endCam() {
  cam = null;
  const c = map.unproject([map.getContainer().clientWidth / 2, map.getContainer().clientHeight / 2]);
  map.jumpTo({ center: c, padding: NO_PAD });
}

async function startGps() {
  const toFix = (p) => ({
    lat: p.coords.latitude, lon: p.coords.longitude, speed: p.coords.speed,
    heading: p.coords.heading, accuracy: p.coords.accuracy,
  });
  const handler = (p) => { if (!sim.running) onFix(toFix(p)); };
  try {
    const Geo = plugin('Geolocation');
    if (Geo) {
      await Geo.requestPermissions();
      await Geo.watchPosition({ enableHighAccuracy: true, timeout: 15000, maximumAge: 0, interval: 1000, minimumUpdateInterval: 500 }, (p, err) => {
        if (p) { gpsErr = false; handler(p); } else if (err) { gpsErr = true; updateGps(); }
      });
    } else if (navigator.geolocation) {
      navigator.geolocation.watchPosition(handler, () => { gpsErr = true; updateGps(); }, { enableHighAccuracy: true, maximumAge: 0 });
    } else { gpsErr = true; updateGps();
    }
  } catch (e) {
    gpsErr = true;
    updateGps();
    toast(`GPS : ${e.message || e}`);
  }
}

async function keepAwake() {
  try {
    const KA = plugin('KeepAwake');
    if (KA) await KA.keepAwake();
    else if (navigator.wakeLock) await navigator.wakeLock.request('screen');
  } catch (e) { /* facultatif */ }
}

// ───────────── Écrans : recherche et paramètres ─────────────
// Chaque écran ajoute une entrée à l'historique : le bouton « retour » d'Android le ferme au lieu de quitter l'appli.
function showOverlay(id) { $(id).hidden = false; history.pushState({ ov: id }, ''); }
function hideOverlays() {
  $('planner').hidden = true;
  $('settings').hidden = true;
  $('lists').hidden = true;
  plannerAssign = null;
  setTab('explore');
}
function closeOverlay() { if (history.state && history.state.ov) history.back(); else hideOverlays(); }
// La fenêtre des phrases s'ouvre par-dessus les paramètres : « retour » ne ferme qu'elle.
window.addEventListener('popstate', () => { if (!$('about').hidden) { $('about').hidden = true; return; } if (!$('phrases').hidden) { $('phrases').hidden = true; return; } hideOverlays(); });

// Recherche : ligne 1 = départ (Ma position par défaut), ligne 2 = arrivée (le clavier s'ouvre dessus).
let plannerAssign = null; // 'home' | 'work' | 'fav' : la recherche sert à enregistrer une adresse, pas à partir
let active = 'to';
let seq = 0;
let typeTimer;
let ctl = null;

// Champ actif : détermine si un lieu choisi devient le départ ou l'arrivée.
function setActive(which) {
  active = which;
  seq++;
  if (ctl) ctl.abort();
  listPlaces(null);
}

function openPlanner(focus = 'to') {
  $('planner').classList.toggle('assign', !!plannerAssign);
  $('assignTitle').hidden = !plannerAssign;
  if (plannerAssign) $('assignTitle').textContent = t('assign' + plannerAssign[0].toUpperCase() + plannerAssign.slice(1));
  $('fFrom').value = state.origin ? state.origin.title : t('myPos');
  $('fTo').value = !plannerAssign && state.dest ? state.dest.title : '';
  $('plResults').innerHTML = '';
  showOverlay('planner');
  setActive(focus);
  setTimeout(() => { (focus === 'from' ? $('fFrom') : $('fTo')).focus(); }, 60);
}

function listPlaces(items, { error = false, busy = false } = {}) {
  const ul = $('plResults');
  ul.innerHTML = '';
  if (active === 'from') {
    const me = document.createElement('li');
    me.className = 'me';
    me.innerHTML = '<b></b>';
    me.querySelector('b').textContent = '📍 ' + t('myPos');
    me.onclick = () => pickPlace(null);
    ul.appendChild(me);
  }
  const note = (cls, key) => ul.insertAdjacentHTML('beforeend', `<li class="${cls}">${t(key)}</li>`);
  if (busy) note('empty', 'searching');
  else if (error) note('err', 'searchFail');
  else if (items && !items.length) note('empty', 'nothing'); // items === null : liste vide sans message
  (items || []).forEach((it) => {
    const li = document.createElement('li');
    li.innerHTML = '<b></b><span></span>';
    li.querySelector('b').textContent = it.title;
    li.querySelector('span').textContent = it.subtitle;
    li.onclick = () => pickPlace(it);
    ul.appendChild(li);
  });
}

function pickPlace(it) {
  if (plannerAssign && it) { assignTo(plannerAssign, it); return; }
  if (active === 'from') {
    state.origin = it; // null = ma position
    $('fFrom').value = it ? it.title : t('myPos');
    if (state.dest) { closeOverlay(); previewTo(state.dest); } else $('fTo').focus();
  } else {
    state.dest = it;
    $('fTo').value = it.title;
    closeOverlay();
    previewTo(it);
  }
}

function onType(field) {
  clearTimeout(typeTimer);
  if (ctl) ctl.abort();
  const q = field.value;
  if (q.trim().length < 3) { seq++; listPlaces(null); return; }
  const my = ++seq;
  listPlaces(null, { busy: true });
  typeTimer = setTimeout(async () => {
    ctl = new AbortController();
    try {
      const near = state.pos ? [state.pos.lat, state.pos.lon] : [map.getCenter().lat, map.getCenter().lng];
      const items = await searchPlaces(q, near, ctl.signal);
      if (my === seq) listPlaces(items);
    } catch (e) {
      if (my === seq && e.name !== 'AbortError') listPlaces(null, { error: true });
    }
  }, 450);
}

for (const [id, which] of [['fFrom', 'from'], ['fTo', 'to']]) {
  const el = $(id);
  el.addEventListener('focus', () => { setActive(which); setTimeout(() => el.select(), 0); });
  el.addEventListener('input', () => { active = which; onType(el); });
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      const first = [...$('plResults').children].find((li) => !li.className);
      if (first) first.click(); else onType(el);
    }
  });
}
$('searchBtn').onclick = () => openPlanner('to');
$('fromBtn').onclick = () => openPlanner('from');
$('plBack').onclick = closeOverlay;

function showPreview(v) { $('preview').hidden = !v; syncUi(); }
let previewSeq = 0;
async function previewTo(dest) {
  const my = ++previewSeq;
  state.dest = dest;
  const here = state.pos ? [state.pos.lat, state.pos.lon] : [map.getCenter().lat, map.getCenter().lng];
  const from = state.origin ? state.origin.pos : here;
  $('ptitle').textContent = dest.title;
  $('fromName').textContent = state.origin ? state.origin.title : t('myPos');
  $('pinfo').textContent = t('computing');
  $('pinfo').onclick = null;
  showPreview(true);
  $('go').disabled = true;
  $('go').textContent = t(state.origin ? (EDITION.share ? 'goPreview' : 'goSim') : 'go');
  syncPreviewButtons();
  rv.clear();
  state.route = null;
  state.alts = [];
  destMarker.setLngLat([dest.pos[1], dest.pos[0]]).addTo(map);
  lockReticle(destMarker.getElement()); // le réticule se « verrouille »
  if (state.origin) originMarker.setLngLat([from[1], from[0]]).addTo(map); else originMarker.remove();
  const wave = rv.wave([from[1], from[0]]); // onde de calcul, puis le tracé se dessine
  try {
    const [route] = await Promise.all([
      getRoute(from, dest.pos, null, () => { $('pinfo').textContent = t('retrying'); }, { mode: state.mode, alternates: true }),
      wave,
    ]);
    if (my !== previewSeq || state.dest !== dest) return; // une autre demande a pris le relais
    state.route = route;
    state.alts = route.alts || [];
    drawRoute(route, { alts: state.alts, animate: true });
    fitRoute(route);
    showRouteInfo();
    $('go').disabled = false;
  } catch (e) {
    if (my !== previewSeq) return;
    if (!e.isNetwork && !/itinéraire|route|Routage|No suitable|Cannot/i.test(e.message)) logE('aperçu : erreur inattendue', { msg: e.message, at: String(e.stack || '').split('\n').slice(0, 3).join(' | ').slice(0, 300) });
    if (e.isNetwork) {
      $('pinfo').textContent = t('netFail');
      $('pinfo').onclick = () => previewTo(dest);
    } else {
      $('pinfo').textContent = pickRemark('no_route');
      toast(e.message);
    }
  }
}
function showRouteInfo() {
  const r = state.route;
  if (!r) return;
  const extra = state.alts.length ? ` · ${t('altsN', { n: state.alts.length })}` : '';
  $('pinfo').textContent = `${fmtDist(r.distanceM)} · ${fmtTime(r.timeS)}${state.pos || state.origin ? '' : t('fromCenter')}${extra}`;
}
// Un appui sur une alternative (trait bleu ou sa durée) en fait le trajet choisi.
function pickAlt(i) {
  if (state.navigating || !state.route || !state.alts[i]) return;
  const chosen = state.alts[i];
  const others = [state.route, ...state.alts.filter((_, k) => k !== i)];
  state.route = chosen;
  state.alts = others;
  drawRoute(chosen, { alts: others });
  showRouteInfo();
  logI('alternative choisie', { km: Math.round(chosen.distanceM / 100) / 10 });
}
function syncPreviewButtons() {
  $('modeCar').classList.toggle('on', state.mode === 'car');
  $('modeWalk').classList.toggle('on', state.mode === 'walk');
  $('favBtn').classList.toggle('on', !!state.dest && isFav(state.dest));
}
$('modeCar').onclick = () => { if (state.mode !== 'car') { state.mode = 'car'; if (state.dest) previewTo(state.dest); } };
$('modeWalk').onclick = () => { if (state.mode !== 'walk') { state.mode = 'walk'; if (state.dest) previewTo(state.dest); } };
$('favBtn').onclick = () => {
  if (!state.dest) return;
  if (isFav(state.dest)) places.favs = places.favs.filter((f) => !samePlace(f, state.dest));
  else places.favs.unshift({ title: state.dest.title, subtitle: state.dest.subtitle || '', pos: state.dest.pos });
  savePlaces();
  syncPreviewButtons();
};
$('cancel').onclick = () => { previewSeq++; showPreview(false); drawRoute(null); destMarker.remove(); originMarker.remove(); state.route = null; state.alts = []; state.dest = null; state.origin = null; };
$('go').onclick = () => { const custom = !!state.origin; if (custom && EDITION.share) return toast(t('goFar')); startNav(); if (custom) sim.start(state.route); };
$('stop').onclick = stopNav;
map.on('contextmenu', (e) => previewTo({ title: t('mapPoint'), pos: [e.lngLat.lat, e.lngLat.lng] }));

// ───────────── Lieux enregistrés, trajets récents, onglets ─────────────
const PKEY = 'glados_places';
const HKEY = 'glados_history';
let places = { home: null, work: null, favs: [] };
let tripLog = [];
try { places = { ...places, ...JSON.parse(localStorage.getItem(PKEY) || '{}') }; } catch (e) { /* vide */ }
try { tripLog = JSON.parse(localStorage.getItem(HKEY) || '[]'); } catch (e) { tripLog = []; }
if (!Array.isArray(places.favs)) places.favs = [];
if (!Array.isArray(tripLog)) tripLog = [];
const savePlaces = () => { try { localStorage.setItem(PKEY, JSON.stringify(places)); } catch (e) { /* facultatif */ } refreshChips(); };
const samePlace = (a, b) => !!a && !!b && Math.abs(a.pos[0] - b.pos[0]) + Math.abs(a.pos[1] - b.pos[1]) < 2e-4;
const isFav = (d) => places.favs.some((f) => samePlace(f, d)) || samePlace(places.home, d) || samePlace(places.work, d);
function addHistory(dest) {
  if (!dest) return;
  tripLog = tripLog.filter((h) => !samePlace(h, dest));
  tripLog.unshift({ title: dest.title, subtitle: dest.subtitle || '', pos: dest.pos, t: Date.now() });
  tripLog = tripLog.slice(0, 25);
  try { localStorage.setItem(HKEY, JSON.stringify(tripLog)); } catch (e) { /* facultatif */ }
}

function refreshChips() {
  $('chipHome').classList.toggle('empty', !places.home);
  $('chipWork').classList.toggle('empty', !places.work);
}
// Appui court : y aller (ou l'enregistrer s'il est vide) ; appui long : le redéfinir.
function onPress(el, tap, hold) {
  let timer = null;
  let held = false;
  el.addEventListener('pointerdown', () => { held = false; timer = setTimeout(() => { held = true; hold(); }, 650); });
  for (const ev of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(ev, () => clearTimeout(timer));
  el.addEventListener('click', () => { if (!held) tap(); });
}
function assignPlace(kind) { plannerAssign = kind; openPlanner('to'); }
function assignTo(kind, it) {
  const place = { title: it.title, subtitle: it.subtitle || '', pos: it.pos };
  if (kind === 'fav') { if (!isFav(place)) places.favs.unshift(place); } else places[kind] = place;
  savePlaces();
  logI('lieu enregistré', { type: kind });
  closeOverlay();
  toast(t('saved', { n: it.title }));
}
for (const kind of ['home', 'work']) {
  onPress($(kind === 'home' ? 'chipHome' : 'chipWork'), () => (places[kind] ? previewTo({ ...places[kind] }) : assignPlace(kind)), () => assignPlace(kind));
}
$('chipAdd').onclick = () => assignPlace('fav');

function setTab(tab) {
  document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
}
function renderList(kind) {
  $('listTitle').textContent = t(kind === 'trips' ? 'listTrips' : 'listFavs');
  const body = $('listBody');
  body.innerHTML = '';
  const row = (item, label, onRemove) => {
    const b = document.createElement('button');
    b.className = 'row';
    b.textContent = (label ? label + ' · ' : '') + item.title;
    if (item.subtitle) { const sm = document.createElement('small'); sm.textContent = item.subtitle; b.appendChild(sm); }
    if (onRemove) {
      const x = document.createElement('span');
      x.className = 'rx';
      x.textContent = '✕';
      x.onclick = (e) => { e.stopPropagation(); onRemove(); renderList(kind); };
      b.prepend(x);
    }
    b.onclick = () => { closeOverlay(); previewTo({ title: item.title, subtitle: item.subtitle, pos: item.pos }); };
    body.appendChild(b);
  };
  if (kind === 'trips') {
    tripLog.forEach((h) => row(h, '', () => { tripLog = tripLog.filter((x) => x !== h); try { localStorage.setItem(HKEY, JSON.stringify(tripLog)); } catch (e) { /* facultatif */ } }));
    if (!tripLog.length) body.innerHTML = `<div class="row empty">${t('emptyTrips')}</div>`;
  } else {
    if (places.home) row(places.home, t('home'), () => { places.home = null; savePlaces(); });
    if (places.work) row(places.work, t('work'), () => { places.work = null; savePlaces(); });
    places.favs.forEach((f) => row(f, '', () => { places.favs = places.favs.filter((x) => x !== f); savePlaces(); }));
    if (!places.home && !places.work && !places.favs.length) body.innerHTML = `<div class="row empty">${t('emptyFavs')}</div>`;
  }
}
function gotoTab(tab) {
  if (tab === 'explore') { if (!$('lists').hidden) closeOverlay(); setTab('explore'); return; }
  renderList(tab);
  if ($('lists').hidden) showOverlay('lists');
  setTab(tab);
}
document.querySelectorAll('.tab').forEach((b) => { b.onclick = () => gotoTab(b.dataset.tab); });
$('listClose').onclick = closeOverlay;
setTab('explore');
refreshChips();

// Boutons latéraux : calques (carte sombre / claire) et vue 3D
$('layersBtn').onclick = () => {
  dark = !dark;
  try { localStorage.setItem('glados_dark', dark ? '1' : '0'); } catch (e) { /* facultatif */ }
  applyMapStyle();
};
$('pitchBtn').onclick = () => {
  if (state.navigating) { state.flat = !state.flat; state.follow = true; syncUi(); return; }
  map.easeTo({ pitch: map.getPitch() > 10 ? 0 : 60, duration: 500 });
};

// ───────────── Paramètres ─────────────
$('menuBtn').onclick = () => { refreshMenu(); renderLog(); showOverlay('settings'); };
$('stClose').onclick = closeOverlay;
// Journal vers le PC
function refreshLog() {
  const c = getLogConfig();
  const s = logStatus();
  $('mLog').textContent = t('mLogOn', { v: t(c.enabled ? 'on' : 'off') });
  $('logUrl').value = c.url;
  const when = s.lastOk ? t('logOk', { h: new Date(s.lastOk).toLocaleTimeString() }) : t('logNever');
  $('logState').textContent = t('logState', { n: s.pending, s: s.lastErr ? t('logErr', { e: s.lastErr }) : when });
}
$('mLog').onclick = () => { setLogConfig({ enabled: !getLogConfig().enabled }); refreshLog(); };
$('logUrl').onchange = () => { setLogConfig({ url: $('logUrl').value.trim() }); refreshLog(); };
$('mLogNow').onclick = async () => { const ok = await flushNow(); refreshLog(); toast(t(ok ? 'logSent' : 'logFail')); };

// Phrases générées par un LLM (Gemini)
function refreshLlm() {
  const c = getLlmConfig();
  const s = llmStatus();
  $('mLlm').textContent = t('mLlmOn', { v: t(c.on ? 'on' : 'off') });
  if (document.activeElement !== $('llmKey')) $('llmKey').value = c.key;
  if (document.activeElement !== $('llmModel')) $('llmModel').value = c.model;
  const st = s.busy ? t('llmBusy') : s.lastErr ? t('llmErr', { e: s.lastErr }) : s.lastOk ? t('llmOkAt', { h: new Date(s.lastOk).toLocaleString() }) : t('llmNever');
  $('llmState').textContent = t('llmState', { n: s.count, s: st });
  $('mPhrases').textContent = t('mPhrases', { n: s.count });
}
$('mLlm').onclick = () => { setLlmConfig({ on: !getLlmConfig().on }); refreshLlm(); maybeRefill(); };
$('llmKey').onchange = () => { setLlmConfig({ key: $('llmKey').value.trim() }); refreshLlm(); maybeRefill(); };
$('llmModel').onchange = () => { setLlmConfig({ model: $('llmModel').value.trim() || 'gemini-flash-lite-latest' }); refreshLlm(); };
$('mLlmNow').onclick = async () => {
  if (!getLlmConfig().key) return toast(t('llmNoKey'));
  const p = refill();
  refreshLlm();
  const r = await p;
  refreshLlm();
  toast(r.error ? t('llmFail', { e: r.error }) : t('llmAdded', { n: r.added }));
};

// Fenêtre « Phrases » : lire, écouter, supprimer (texte inséré en textContent : jamais de HTML venant du modèle)
const PH_CATS = ['start', 'offroute', 'missed', 'reroute', 'reroute_many', 'slow', 'perfect', 'arrival', 'arrival_errors', 'no_gps', 'no_route'];
let phSrc = 'gen', phCat = 'all', phArmed = false;
function phItems() {
  const lang = getLang();
  const out = [];
  for (const cat of PH_CATS) {
    if (phSrc === 'gen') generated(lang, cat).forEach((g) => out.push({ cat, text: g.t, fresh: !g.u }));
    else staticLines(lang, cat).forEach((x) => out.push({ cat, text: x, fresh: false }));
  }
  return out;
}
function renderPhrases() {
  const all = phItems();
  $('phGen').classList.toggle('on', phSrc === 'gen');
  $('phHand').classList.toggle('on', phSrc === 'hand');
  const cats = $('phCats');
  cats.textContent = '';
  const mk = (key, label, n) => {
    const b = document.createElement('button');
    b.className = 'mchip' + (phCat === key ? ' on' : '');
    b.append(label + ' ');
    const sm = document.createElement('small');
    sm.textContent = n;
    b.append(sm);
    b.onclick = () => { phCat = key; phArmed = false; renderPhrases(); };
    cats.append(b);
  };
  mk('all', t('phAll'), all.length);
  for (const cat of PH_CATS) { const n = all.filter((x) => x.cat === cat).length; if (n) mk(cat, t('cat_' + cat), n); }
  if (phCat !== 'all' && !all.some((x) => x.cat === phCat)) phCat = 'all';
  const list = $('phList');
  list.textContent = '';
  const shown = all.filter((x) => phCat === 'all' || x.cat === phCat);
  if (!shown.length) { const d = document.createElement('div'); d.className = 'ph-empty'; d.textContent = t('phNone'); list.append(d); }
  for (const it of shown) {
    const row = document.createElement('div');
    row.className = 'ph-item';
    const pt = document.createElement('div');
    pt.className = 'pt';
    if (phCat === 'all') { const sm = document.createElement('small'); sm.textContent = t('cat_' + it.cat); pt.append(sm); }
    pt.append(it.text);
    if (it.fresh) { const nw = document.createElement('span'); nw.className = 'nw'; nw.textContent = '● ' + t('phNew'); pt.append(nw); }
    const play = document.createElement('button');
    play.textContent = '▶';
    play.setAttribute('aria-label', t('phPlay'));
    play.onclick = () => voice.speak(it.text.replace('{n}', '3').replace('{km}', '12'), 1, true);
    row.append(pt, play);
    if (phSrc === 'gen') {
      const del = document.createElement('button');
      del.className = 'rm';
      del.textContent = '✕';
      del.setAttribute('aria-label', t('phDel'));
      del.onclick = () => { removeGenerated(getLang(), it.cat, it.text); refreshLlm(); renderPhrases(); };
      row.append(del);
    }
    list.append(row);
  }
  const foot = document.querySelector('.ph-foot');
  foot.hidden = phSrc !== 'gen' || !all.length;
  $('phClear').textContent = t(phArmed ? 'phSure' : 'phClear');
}
$('mPhrases').onclick = () => { phSrc = 'gen'; phCat = 'all'; phArmed = false; renderPhrases(); showOverlay('phrases'); };
$('phClose').onclick = closeOverlay;

// Écran « À propos » : attributions et licences (lecture seule) + signature cachée (7 appuis sur la version).
const APP_VERSION = '1.0';
const ABOUT_LIBS = [
  ['OpenStreetMap', 'ODbL', { fr: 'Données de carte, routes et adresses. Mention © obligatoire.', en: 'Map, road and address data. © credit required.' }],
  ['MapLibre GL JS', 'BSD-3', { fr: 'Affichage de la carte.', en: 'Map rendering.' }],
  ['Capacitor', 'MIT', { fr: 'Transforme la page web en application Android (GPS, écran allumé).', en: 'Turns the web page into an Android app (GPS, keep-awake).' }],
  ['sherpa-onnx', 'Apache 2.0', { fr: 'Moteur de voix embarqué, hors ligne.', en: 'Embedded offline voice engine.' }],
  ['Kokoro', 'Apache 2.0', { fr: 'Voix standard.', en: 'Standard voice.' }],
  ['Piper / voix GLaDOS', { fr: 'voix de fan', en: 'fan voice' }, { fr: 'Modèles entraînés sur la voix du jeu (Valve). Usage personnel uniquement.', en: 'Models trained on the in-game voice (Valve). Personal use only.' }],
  ['Valhalla (FOSSGIS)', 'MIT', { fr: 'Calcul d’itinéraire, service public.', en: 'Routing, public service.' }],
  ['Photon / Nominatim', 'Apache 2.0 / GPL', { fr: 'Recherche d’adresses, services publics.', en: 'Address search, public services.' }],
  ['Gemini (Google)', { fr: 'clé personnelle', en: 'personal key' }, { fr: 'Écrit les phrases à l’avance, selon les conditions de Google.', en: 'Writes lines in advance, under Google’s terms.' }],
  ['AndroidX', 'Apache 2.0', { fr: 'Bibliothèques Android incluses dans l’APK.', en: 'Android libraries bundled in the APK.' }],
];
let abTaps = 0, abTimer;
function renderAbout() {
  const lang = getLang();
  const pick = (v) => (typeof v === 'string' ? v : v[lang] || v.fr);
  $('abVer').textContent = 'v' + APP_VERSION;
  const list = $('abList');
  list.textContent = '';
  for (const [name, lic, note] of ABOUT_LIBS) {
    if (EDITION.share && name === 'Kokoro') continue; // non embarqué dans cette édition
    const row = document.createElement('div'); row.className = 'ab-item';
    const top = document.createElement('div'); top.className = 'an';
    const b = document.createElement('b'); b.textContent = name;
    const l = document.createElement('span'); l.textContent = pick(lic);
    top.append(b, l);
    const s = document.createElement('small'); s.textContent = pick(note);
    row.append(top, s);
    list.append(row);
  }
  $('abSign').className = ''; $('abSign').textContent = '';
}
function aboutEgg() {
  abTaps++; clearTimeout(abTimer); abTimer = setTimeout(() => { abTaps = 0; }, 2500);
  if (abTaps < 7) return;
  abTaps = 0;
  $('abSign').textContent = t('abEgg'); $('abSign').className = 'egg';
  toast(t('abEgg'), 5000);
  voice.warmup(); voice.speak(t('abEggSay'), 1, true);
  logI('à propos : signature');
}
$('abVer').onclick = aboutEgg;
$('mAbout').onclick = () => { renderAbout(); showOverlay('about'); };
$('abClose').onclick = closeOverlay;
console.info('%cGLaDOS GPS — développé par TurtleDesert avec Claude Code', 'color:#ffc857;font-weight:600');
$('phGen').onclick = () => { phSrc = 'gen'; phCat = 'all'; phArmed = false; renderPhrases(); };
$('phHand').onclick = () => { phSrc = 'hand'; phCat = 'all'; phArmed = false; renderPhrases(); };
$('phClear').onclick = () => {
  if (!phArmed) { phArmed = true; renderPhrases(); return; } // deuxième appui pour confirmer
  clearGenerated(getLang());
  phArmed = false;
  refreshLlm();
  renderPhrases();
};

function refreshMenu() {
  refreshLog();
  refreshLlm();
  $('mLang').textContent = t('mLang');
  $('mMute').textContent = t(voice.isMuted() ? 'mMuteOff' : 'mMuteOn');
  $('mRobot').textContent = t('mRobot', { v: t(voice.isRobot() ? 'on' : 'off') });
  $('mEngine').textContent = t('mEngine', { v: t(voice.getEngine() === 'glados' ? 'engGlados' : 'engKokoro') });
  $('mEngine').hidden = EDITION.share || !voice.hasLocalVoice();
  $('mRobot').hidden = EDITION.share || !voice.hasLocalVoice() || voice.getEngine() !== 'kokoro';
  $('mSpeed').textContent = t('mSpeed', { n: sim.mult });
  $('mAnim').textContent = t('mAnim', { v: t({ auto: 'animAuto', on: 'animOn', off: 'animOff' }[getAnimSetting()]) });
  $('mMap').textContent = t('mMap', { v: t(dark ? 'mapDark' : 'mapLight') });
  updateGps();
  if (state.navigating) updateBanner(nav.lastSnap || {});
}
$('mLang').onclick = () => {
  setLang(getLang() === 'fr' ? 'en' : 'fr');
  logI('réglage : langue', { langue: getLang() });
  voice.stop();
  refreshMenu();
  voice.warmup();
  maybeRefill(); // réserve de phrases dans la nouvelle langue
  voice.speak(pickRemark('offroute'), 1);
  if (state.dest && !state.navigating && state.route) previewTo(state.dest); // consignes dans la nouvelle langue
};
$('mEngine').onclick = () => {
  voice.setEngine(voice.getEngine() === 'glados' ? 'kokoro' : 'glados');
  logI('réglage : voix', { moteur: voice.getEngine() });
  voice.stop();
  refreshMenu();
  voice.warmup();
  voice.speak(pickRemark('offroute'), 1);
};
$('mMute').onclick = () => { voice.setMuted(!voice.isMuted()); refreshMenu(); };
$('mRobot').onclick = () => { voice.setRobot(!voice.isRobot()); refreshMenu(); voice.speak(pickRemark('offroute'), 1); };
$('mTest').onclick = () => voice.speak(pickRemark('offroute'), 1);
$('mSim').onclick = () => {
  if (!state.route) return toast(t('pickFirst'));
  closeOverlay();
  if (!state.navigating) startNav();
  sim.start(state.route);
};
$('mDev').onclick = () => { if (sim.running) { closeOverlay(); sim.deviate(); } else toast(t('simFirst')); };
$('mAnim').onclick = () => {
  setAnimSetting({ auto: 'on', on: 'off', off: 'auto' }[getAnimSetting()]);
  logI('réglage : animations', { mode: getAnimSetting() });
  refreshMenu();
};
$('mMap').onclick = () => { $('layersBtn').click(); refreshMenu(); };
// Démo : applique marche / bus / train / voiture, une correspondance et un bouchon au trajet affiché (vraies rues).
$('mDemo').onclick = () => {
  if (!state.route || state.navigating) return toast(t('pickFirst'));
  closeOverlay();
  const d = demoRoute(state.route);
  state.route = d;
  state.alts = [];
  drawRoute(d, { animate: true });
  fitRoute(d);
};
$('mSpeed').onclick = () => { sim.mult = sim.mult === 1 ? 3 : 1; refreshMenu(); };
function renderLog() {
  $('log').innerHTML = '';
  voice.spokenLog.slice(-8).reverse().forEach((l) => {
    const d = document.createElement('div');
    d.className = l.prio === 2 ? 'nav' : 'rem';
    d.textContent = l.text;
    $('log').appendChild(d);
  });
}
setInterval(() => { if (!$('settings').hidden) { renderLog(); refreshLog(); refreshLlm(); } }, 1500);

applyI18n();
refreshMenu();
updateGps();
syncUi();
setInterval(() => { if (!sim.running && state.pos && Date.now() - gpsLast > 8000) { state.pos = null; updateGps(); } }, 3000);
voice.warmup();
startGps();
setTimeout(maybeRefill, 6000); // réserve de phrases : seulement si elle s'épuise
if (EDITION.share) {
  // Édition à partager : ni outils de test, ni journal, ni accès de débogage.
  for (const id of ['mEngine', 'mRobot', 'mSim', 'mDev', 'mSpeed', 'mDemo', 'log', 'logUrl', 'mLog', 'mLogNow', 'logState']) $(id).hidden = true;
  document.querySelectorAll('#settings h3').forEach((h) => { if (['secTools', 'secLog', 'secDebug'].includes(h.dataset.i18n)) h.hidden = true; });
} else {
  window.__glados = { state, nav, sim, voice, map, rv, places }; // pour le débogage
}
