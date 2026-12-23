// Affichage des trajets (style HUD) : trait or avec halo, impulsion, partie parcourue éteinte,
// alternatives bleues en pointillés, tronçons par mode (la forme du trait distingue le mode), bouchons orange,
// onde de calcul, tracé qui se dessine. Aucune dépendance au reste de l'appli.
import { pointAlong, project } from './geo.js';

export const COLORS = { blue: '#2bd9ff', gold: '#ffc857', red: '#ff3b4e', orange: '#ff7a1a', pulse: '#fff4d6' };

// Réduction des animations : réglage de l'appli ('auto' = suit le système, 'on' = réduites, 'off' = normales).
const AKEY = 'glados_anim';
let animSetting = 'auto';
try { const v = localStorage.getItem(AKEY); if (v === 'on' || v === 'off') animSetting = v; } catch (e) { /* défaut */ }
const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const getAnimSetting = () => animSetting;
export function setAnimSetting(v) {
  animSetting = v === 'on' || v === 'off' ? v : 'auto';
  try { localStorage.setItem(AKEY, animSetting); } catch (e) { /* facultatif */ }
  applyMotionClass();
}
export const reducedMotion = () => (animSetting === 'on' ? true : animSetting === 'off' ? false : !!(mq && mq.matches));
export function applyMotionClass() { document.body.classList.toggle('rm', reducedMotion()); }
if (mq && mq.addEventListener) mq.addEventListener('change', applyMotionClass);

// ───────────── géométrie ─────────────
function lowerBound(cum, d) { // premier indice dont cum[i] > d
  let lo = 0, hi = cum.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (cum[m] <= d) lo = m + 1; else hi = m;
  }
  return lo;
}

// Portion du tracé entre les distances d0 et d1 (mètres) : coordonnées [lon, lat].
export function sliceShape(shape, cum, d0, d1) {
  const total = cum[cum.length - 1];
  d0 = Math.max(0, d0);
  d1 = Math.min(total, d1);
  if (d1 - d0 < 0.5) return [];
  const a = pointAlong(shape, cum, d0).p;
  const out = [[a[1], a[0]]];
  for (let i = lowerBound(cum, d0); i < shape.length && cum[i] < d1; i++) out.push([shape[i][1], shape[i][0]]);
  const b = pointAlong(shape, cum, d1).p;
  out.push([b[1], b[0]]);
  return out;
}

// Entités par tronçon (mode) entre d0 et d1.
function features(route, d0, d1) {
  const out = [];
  for (const seg of route.segments) {
    const lo = Math.max(d0, route.cum[seg.a]);
    const hi = Math.min(d1, route.cum[seg.b]);
    if (hi - lo < 0.5) continue;
    out.push({ type: 'Feature', properties: { mode: seg.mode }, geometry: { type: 'LineString', coordinates: sliceShape(route.shape, route.cum, lo, hi) } });
  }
  return { type: 'FeatureCollection', features: out };
}
const EMPTY = { type: 'FeatureCollection', features: [] };
const lineFC = (coords) => ({ type: 'FeatureCollection', features: coords.length > 1 ? [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: coords } }] : [] });

const SVG_WARN = '<svg viewBox="0 0 24 24"><path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/></svg>';

export class RouteView {
  // opts.label(alt, chosen) : texte à côté d'une alternative ; opts.onPick(index) : appui sur une alternative.
  constructor(map, gl, opts) {
    this.map = map;
    this.gl = gl;
    this.opts = opts;
    this.route = null;
    this.alts = [];
    this.markers = [];
    this.progress = 0;
    this.drawing = null;
    this.lastPulse = 0;
    this.lastBlink = 0;
    this.lastProgressDraw = -99;
    this.cycle0 = performance.now();
  }

  init() {
    if (this.ready) return;
    this.ready = true;
    const m = this.map;
    for (const id of ['todo', 'done', 'jam', 'alt', 'pulse']) m.addSource('rv-' + id, { type: 'geojson', data: EMPTY });
    const cap = { 'line-cap': 'round', 'line-join': 'round' };
    const modeLayers = (p, src, op) => {
      const f = (mode) => ['==', ['get', 'mode'], mode];
      m.addLayer({ id: p + '-car', type: 'line', source: src, filter: f('car'), layout: cap, paint: { 'line-color': COLORS.gold, 'line-width': 6, 'line-opacity': op } });
      // Marche : petits points
      m.addLayer({ id: p + '-walk', type: 'line', source: src, filter: f('walk'), layout: cap, paint: { 'line-color': COLORS.gold, 'line-width': 5, 'line-dasharray': [0.01, 2.1], 'line-opacity': op } });
      // Bus : double trait
      m.addLayer({ id: p + '-bus', type: 'line', source: src, filter: f('bus'), layout: cap, paint: { 'line-color': COLORS.gold, 'line-width': 2.2, 'line-gap-width': 3.6, 'line-opacity': op } });
      // Train / RER : trait avec des traverses
      m.addLayer({ id: p + '-rail', type: 'line', source: src, filter: f('rail'), layout: cap, paint: { 'line-color': COLORS.gold, 'line-width': 3, 'line-opacity': op } });
      m.addLayer({ id: p + '-ties', type: 'line', source: src, filter: f('rail'), layout: { 'line-cap': 'butt', 'line-join': 'round' }, paint: { 'line-color': COLORS.gold, 'line-width': 11, 'line-dasharray': [0.16, 1.5], 'line-opacity': op } });
    };
    // Alternatives : bleu fin en pointillés (+ une zone de toucher plus large, invisible)
    m.addLayer({ id: 'rv-alt-hit', type: 'line', source: 'rv-alt', layout: cap, paint: { 'line-color': '#000', 'line-width': 26, 'line-opacity': 0 } });
    m.addLayer({ id: 'rv-alt', type: 'line', source: 'rv-alt', layout: cap, paint: { 'line-color': COLORS.blue, 'line-width': 2.5, 'line-dasharray': [2, 2], 'line-opacity': 0.9 } });
    // Partie déjà parcourue : même ligne, éteinte (30 %), sans halo
    modeLayers('rv-done', 'rv-done', 0.3);
    // Trajet choisi : halo doux puis trait
    m.addLayer({ id: 'rv-halo', type: 'line', source: 'rv-todo', layout: cap, paint: { 'line-color': COLORS.gold, 'line-width': 18, 'line-blur': 12, 'line-opacity': 0.34 } });
    modeLayers('rv-todo', 'rv-todo', 1);
    // Bouchon / retard : orange, clignote lentement
    m.addLayer({ id: 'rv-jam-glow', type: 'line', source: 'rv-jam', layout: cap, paint: { 'line-color': COLORS.orange, 'line-width': 18, 'line-blur': 10, 'line-opacity': 0.4 } });
    m.addLayer({ id: 'rv-jam', type: 'line', source: 'rv-jam', layout: cap, paint: { 'line-color': COLORS.orange, 'line-width': 7, 'line-opacity': 1 } });
    // Impulsion lumineuse qui avance vers la destination
    m.addLayer({ id: 'rv-pulse-glow', type: 'line', source: 'rv-pulse', layout: cap, paint: { 'line-color': COLORS.pulse, 'line-width': 15, 'line-blur': 9, 'line-opacity': 0.55 } });
    m.addLayer({ id: 'rv-pulse', type: 'line', source: 'rv-pulse', layout: cap, paint: { 'line-color': COLORS.pulse, 'line-width': 4.5, 'line-opacity': 0.95 } });

    m.on('click', 'rv-alt-hit', (e) => {
      const i = e.features && e.features[0] && e.features[0].properties.idx;
      if (i != null) this.opts.onPick(Number(i));
    });
    m.on('mouseenter', 'rv-alt-hit', () => { m.getCanvas().style.cursor = 'pointer'; });
    m.on('mouseleave', 'rv-alt-hit', () => { m.getCanvas().style.cursor = ''; });
    requestAnimationFrame((ts) => this.tick(ts));
    if (this.pending) { const [r, a, o] = this.pending; this.pending = null; this.show(r, a, o); }
  }

  src(id) { return this.map.getSource('rv-' + id); }
  get total() { return this.route ? this.route.cum[this.route.cum.length - 1] : 0; }

  // Affiche un trajet (et ses alternatives). animate : le tracé se dessine du départ à l'arrivée (~1 s).
  show(route, alts = [], opts = {}) {
    const { animate = false } = opts;
    if (!this.ready) { this.pending = [route, alts, opts]; return; } // la carte n'est pas encore prête : on dessinera dès qu'elle l'est
    this.route = route;
    this.alts = alts;
    this.progress = 0;
    this.lastProgressDraw = -99;
    this.clearMarkers();
    this.src('done').setData(EMPTY);
    this.src('pulse').setData(EMPTY);
    this.src('alt').setData(EMPTY);
    this.src('jam').setData(EMPTY);
    this.cycle0 = performance.now();
    if (animate && !reducedMotion()) {
      this.drawing = { t0: performance.now(), dur: 1000 };
      this.src('todo').setData(EMPTY);
    } else {
      this.drawing = null;
      this.src('todo').setData(features(route, 0, this.total));
      this.addDecor();
    }
  }

  // Fin du dessin : alternatives, bouchons, correspondances.
  addDecor() {
    const route = this.route;
    if (!route) return;
    this.src('todo').setData(features(route, this.progress, this.total));
    // alternatives
    const alts = this.alts || [];
    this.src('alt').setData({
      type: 'FeatureCollection',
      features: alts.map((a, i) => ({ type: 'Feature', properties: { idx: i }, geometry: { type: 'LineString', coordinates: a.shape.map((p) => [p[1], p[0]]) } })),
    });
    alts.forEach((a, i) => this.addAltLabel(a, i));
    // bouchons
    const jams = route.jams || [];
    this.src('jam').setData({
      type: 'FeatureCollection',
      features: jams.map((j) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: sliceShape(route.shape, route.cum, j.from, j.to) } })),
    });
    for (const j of jams) {
      const mid = pointAlong(route.shape, route.cum, (j.from + j.to) / 2).p;
      const el = document.createElement('div');
      el.className = 'jamicon';
      el.innerHTML = `${SVG_WARN}<b>+${Math.round(j.lostMin)} min</b>`;
      this.markers.push(new this.gl.Marker({ element: el }).setLngLat([mid[1], mid[0]]).addTo(this.map));
    }
    // correspondances : losange + heure de départ
    route.segments.forEach((seg, i) => {
      if (i === 0 || !seg.dep) return;
      const p = route.shape[seg.a];
      const el = document.createElement('div');
      el.className = 'conn';
      el.innerHTML = `<i></i><b>${seg.dep}</b>`;
      this.markers.push(new this.gl.Marker({ element: el }).setLngLat([p[1], p[0]]).addTo(this.map));
    });
  }

  // Étiquette de durée d'une alternative, placée là où elle s'écarte le plus du trajet choisi.
  addAltLabel(alt, i) {
    const main = this.route;
    let best = null;
    const n = 24;
    for (let k = 3; k <= n - 3; k++) {
      const p = pointAlong(alt.shape, alt.cum, (alt.cum[alt.cum.length - 1] * k) / n).p;
      const d = project(main.shape, main.cum, p).dist;
      if (!best || d > best.d) best = { d, p };
    }
    if (!best) return;
    const el = document.createElement('button');
    el.className = 'altlabel';
    el.textContent = this.opts.label(alt, main);
    el.onclick = (e) => { e.stopPropagation(); this.opts.onPick(i); };
    this.markers.push(new this.gl.Marker({ element: el }).setLngLat([best.p[1], best.p[0]]).addTo(this.map));
  }

  clearMarkers() { this.markers.forEach((m) => m.remove()); this.markers = []; }

  clear() {
    this.pending = null;
    this.route = null;
    this.alts = [];
    this.drawing = null;
    this.clearMarkers();
    if (!this.ready) return;
    for (const id of ['todo', 'done', 'jam', 'alt', 'pulse']) this.src(id).setData(EMPTY);
  }

  // Pendant le guidage : la partie parcourue s'éteint.
  setProgress(s) {
    if (!this.route || this.drawing) return;
    this.progress = Math.max(0, Math.min(this.total, s));
    if (Math.abs(this.progress - this.lastProgressDraw) < 4) return;
    this.lastProgressDraw = this.progress;
    this.src('todo').setData(features(this.route, this.progress, this.total));
    this.src('done').setData(features(this.route, 0, this.progress));
  }

  // Onde qui balaie la carte depuis le départ ; la promesse se résout quand elle est passée.
  wave(lngLat) {
    if (reducedMotion()) return Promise.resolve();
    const pt = this.map.project(lngLat);
    const el = document.createElement('div');
    el.className = 'wave';
    el.style.left = `${pt.x}px`;
    el.style.top = `${pt.y}px`;
    this.map.getContainer().appendChild(el);
    return new Promise((resolve) => setTimeout(() => { el.remove(); resolve(); }, 900));
  }

  tick(ts) {
    requestAnimationFrame((t2) => this.tick(t2));
    const route = this.route;
    if (!route) return;
    // tracé qui se dessine
    if (this.drawing) {
      const u = Math.min(1, (ts - this.drawing.t0) / this.drawing.dur);
      const e = 1 - (1 - u) ** 3;
      this.src('todo').setData(features(route, 0, this.total * e));
      if (u >= 1) { this.drawing = null; this.cycle0 = ts; this.addDecor(); }
      return;
    }
    if (reducedMotion()) {
      if (this.lastBlink !== -1) { this.lastBlink = -1; this.src('pulse').setData(EMPTY); this.setBlink(1); }
      return;
    }
    // impulsion : part de la position actuelle (ou du départ), file vers l'arrivée, puis pause
    if (ts - this.lastPulse > 66) {
      this.lastPulse = ts;
      const remaining = this.total - this.progress;
      const horizon = Math.min(remaining, this.progress > 0 ? 900 : remaining);
      if (horizon > 30) {
        const period = 3400;
        const u = Math.min(1, ((ts - this.cycle0) % period) / 2600);
        const e = u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) ** 2;
        const half = Math.max(18, horizon * 0.045);
        const c = this.progress + horizon * e;
        this.src('pulse').setData(lineFC(sliceShape(route.shape, route.cum, Math.max(this.progress, c - half), Math.min(this.total, c + half))));
      }
    }
    // bouchon : clignote lentement
    if (route.jams && route.jams.length && ts - this.lastBlink > 100) {
      this.lastBlink = ts;
      this.setBlink(0.55 + 0.45 * Math.sin((ts / 1700) * Math.PI * 2));
    }
  }

  setBlink(o) {
    if (!this.map.getLayer('rv-jam')) return;
    this.map.setPaintProperty('rv-jam', 'line-opacity', o);
    this.map.setPaintProperty('rv-jam-glow', 'line-opacity', 0.4 * o);
  }
}

// ───────────── marqueurs ─────────────
// Position : flèche rouge avec onde circulaire.
export function makePositionEl() {
  const el = document.createElement('div');
  el.className = 'me';
  el.innerHTML = '<i class="ring"></i><i class="ring r2"></i><i class="arrow"></i>';
  return el;
}

// Destination : réticule rouge et or qui se « verrouille » à la sélection.
export function makeReticle() {
  const el = document.createElement('div');
  el.className = 'reticle';
  el.innerHTML = '<svg viewBox="0 0 64 64"><circle class="r-out" cx="32" cy="32" r="22"/><circle class="r-in" cx="32" cy="32" r="9"/>'
    + '<path class="r-tick" d="M32 4v14M32 46v14M4 32h14M46 32h14"/><circle class="r-dot" cx="32" cy="32" r="2.6"/></svg>';
  return el;
}
export function lockReticle(el) {
  el.classList.remove('lock');
  void el.offsetWidth; // relance l'animation
  el.classList.add('lock');
}

export function makeOriginEl() {
  const el = document.createElement('div');
  el.className = 'origin';
  el.innerHTML = '<i></i>';
  return el;
}

// ───────────── démonstration des modes (réglages) ─────────────
// Applique à un vrai trajet (donc aux vraies rues) un découpage marche / bus / train / voiture, une correspondance et un bouchon.
export function demoRoute(route) {
  const n = route.shape.length - 1;
  const at = (f) => Math.max(1, Math.min(n - 1, Math.round(n * f)));
  const i1 = at(0.14), i2 = at(0.42), i3 = at(0.7);
  const total = route.cum[n];
  const demo = { ...route, mode: 'car' };
  demo.segments = [
    { mode: 'walk', a: 0, b: i1 },
    { mode: 'bus', a: i1, b: i2, dep: '08:42' },
    { mode: 'rail', a: i2, b: i3, dep: '08:57' },
    { mode: 'car', a: i3, b: n, dep: '09:20' },
  ];
  demo.jams = [{ from: total * 0.24, to: total * 0.33, lostMin: 6 }]; // sur le tronçon bus
  demo.alts = [];
  return demo;
}
