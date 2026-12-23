// Moteur de navigation : suit la position sur l'itinéraire, annonce les manœuvres,
// détecte les écarts. Aucune dépendance au DOM : testable sous Node.
import { CONFIG } from './config.js';
import { project, haversine } from './geo.js';
import { t } from './i18n.js';

const LEFT = new Set([14, 15, 16, 19, 21, 24, 3, 6, 13]);
const RIGHT = new Set([9, 10, 11, 18, 20, 23, 2, 5, 12]);
export function arrowFor(type) {
  if (type === 12 || type === 13) return '↶';
  if (type >= 4 && type <= 6) return '⚑';
  if (type === 26) return '⟳';
  if (LEFT.has(type)) return '←';
  if (RIGHT.has(type)) return '→';
  return '↑';
}

export function fmtDist(m) {
  if (m >= 1000) return `${(m / 1000).toFixed(m >= 10000 ? 0 : 1).replace('.', t('dec'))} km`;
  return `${Math.max(10, Math.round(m / 10) * 10)} m`;
}
function spokenDist(m) {
  if (m >= 1000) {
    const km = Math.round(m / 100) / 10;
    return `${String(km).replace('.', t('dec'))} ${km >= 2 ? t('kmN') : t('km1')}`;
  }
  return `${Math.round(m / 50) * 50} ${t('meters')}`;
}
const lowerFirst = (s) => (s ? s[0].toLowerCase() + s.slice(1) : s);

export class Navigator {
  // hooks : say(text, prio), remark(cat, vars, force), offRoute(fix, missed), state(snapshot), arrived()
  constructor(hooks, now = () => Date.now()) {
    this.h = hooks;
    this.now = now;
    this.route = null;
  }

  start(route) {
    this.route = route;
    this.s = 0;
    this.idx = 0;
    this.mi = route.maneuvers.length > 1 ? 1 : 0; // la manœuvre 0 est le « départ »
    this.announced = new Set();
    this.lastAnnouncedMi = -1;
    this.offCount = 0;
    this.offRoute = false;
    this.rerouting = false;
    this.lastRerouteAt = 0;
    this.errors = 0;
    this.sinceError = 0;
    this.lastS = 0;
    this.slowSince = null;
    this.lastSlowAt = 0;
    this.lastPerfectAt = 0;
    this.done = false;
  }

  // Nouvel itinéraire après un recalcul : on garde le compteur d'erreurs.
  replaceRoute(route) {
    const errors = this.errors;
    this.start(route);
    this.errors = errors;
  }

  update(fix) {
    if (!this.route || this.done) return null;
    const { shape, cum, maneuvers } = this.route;
    const p = [fix.lat, fix.lon];
    const total = cum[cum.length - 1];

    // Projection : fenêtre autour de la position connue, sinon recherche globale.
    let pr = project(shape, cum, p, this.idx - 3, this.idx + 150);
    if (pr.dist > 60) {
      const g = project(shape, cum, p);
      if (g.dist < pr.dist) pr = g;
    }
    const tol = Math.min(80, Math.max(CONFIG.offRouteMeters, (fix.accuracy || 0) * 1.2));
    const onRoute = pr.dist <= tol;

    if (onRoute) {
      this.idx = pr.idx;
      if (pr.along > this.s) {
        this.sinceError += pr.along - this.s;
        this.s = pr.along;
      }
      this.offCount = 0;
      this.offRoute = false;
    } else {
      this.offCount++;
    }

    // Écart confirmé : remarque + demande de recalcul.
    if (
      this.offCount >= CONFIG.offRouteFixes &&
      !this.rerouting &&
      this.now() - this.lastRerouteAt > CONFIG.rerouteMinIntervalMs
    ) {
      this.offRoute = true;
      this.rerouting = true;
      this.lastRerouteAt = this.now();
      this.errors++;
      this.sinceError = 0;
      // Virage raté = une manœuvre annoncée juste devant nous, ou que nous venons de dépasser.
      const cur = maneuvers[this.mi];
      const prev = this.mi >= 2 ? maneuvers[this.mi - 1] : null;
      const missed =
        (!!cur && this.lastAnnouncedMi === this.mi && cur.beginDist - this.s < 150) ||
        (!!prev && this.lastAnnouncedMi === this.mi - 1 && this.s - prev.beginDist < 150);
      this.h.remark(missed ? 'missed' : 'offroute', { n: this.errors }, true);
      this.h.offRoute(fix, missed);
    }

    if (onRoute) this._announce(fix);
    this._advance(p, total);
    this._chatter(fix, onRoute);

    const next = maneuvers[this.mi];
    const snap = {
      s: this.s,
      remainingM: Math.max(0, total - this.s),
      remainingS: this.route.timeS * (1 - this.s / (total || 1)),
      distToNext: next ? Math.max(0, next.beginDist - this.s) : 0,
      next,
      offRoute: this.offRoute,
      errors: this.errors,
      distFromRoute: pr.dist,
    };
    this.lastSnap = snap;
    this.h.state(snap);
    return snap;
  }

  _announce(fix) {
    const m = this.route.maneuvers[this.mi];
    if (!m) return;
    const d = m.beginDist - this.s;
    const prevBegin = this.route.maneuvers[this.mi - 1]?.beginDist ?? 0;
    const legLen = m.beginDist - prevBegin;
    // La destination ne s'annonce qu'au dernier moment (« dans 300 m, vous êtes arrivé » n'a pas de sens).
    const ths = m.type >= 4 && m.type <= 6 ? [Math.min(...CONFIG.announceAt)] : CONFIG.announceAt;
    // plus petit seuil déjà franchi = celui qu'on annonce
    let hit = null;
    for (const th of [...ths].sort((a, b) => a - b)) if (d <= th) { hit = th; break; }
    if (hit === null) return;
    const key = `${this.mi}:${hit}`;
    if (this.announced.has(key)) return;
    for (const th of ths) if (th >= hit) this.announced.add(`${this.mi}:${th}`);
    if (hit >= legLen && hit !== Math.min(...ths)) return; // tronçon trop court pour cette annonce
    this.lastAnnouncedMi = this.mi;
    const text = m.spoken;
    if (!text) return;
    const lead = hit === Math.min(...ths) ? '' : t('inLead', { d: spokenDist(d) });
    this.h.say(lead ? lead + lowerFirst(text) : text, 2);
  }

  _advance(p, total) {
    const { maneuvers, shape } = this.route;
    const m = maneuvers[this.mi];
    if (!m) return;
    const isLast = this.mi === maneuvers.length - 1;
    if (isLast) {
      const dest = shape[shape.length - 1];
      if (haversine(p, dest) < CONFIG.arrivalMeters || total - this.s < CONFIG.arrivalMeters / 2) {
        this.done = true;
        this.h.remark(this.errors ? 'arrival_errors' : 'arrival', { n: this.errors }, true);
        this.h.arrived();
      }
    } else if (this.s >= m.beginDist - 15) {
      this.mi++;
    }
  }

  _chatter(fix, onRoute) {
    const t = this.now();
    const speed = fix.speed; // m/s, peut être null
    // Roule lentement (mais roule) pendant longtemps
    if (onRoute && this.route.mode !== 'walk' && speed != null && speed > 1.5 && speed < 6) {
      if (this.slowSince == null) this.slowSince = t;
      if (t - this.slowSince > CONFIG.slowMinMs && t - this.lastSlowAt > CONFIG.slowCooldownMs) {
        this.lastSlowAt = t;
        this.h.remark('slow', {}, false);
      }
    } else {
      this.slowSince = null;
    }
    if (this.sinceError > CONFIG.perfectEveryMeters && t - this.lastPerfectAt > 60000) {
      this.lastPerfectAt = t;
      this.sinceError = 0;
      this.h.remark('perfect', { km: Math.round(CONFIG.perfectEveryMeters / 1000) }, false);
    }
  }
}
