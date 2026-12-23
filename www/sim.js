// Simulateur de conduite : permet de tester la navigation sans bouger (ni risquer sa vie).
import { pointAlong, project, destination } from './geo.js';

export class Simulator {
  constructor(onFix) {
    this.onFix = onFix;
    this.timer = null;
    this.mult = 1;
    this.route = null;
    this.mode = 'route'; // 'route' | 'free'
  }

  start(route, startAlong = 0) {
    this.stop();
    this.route = route;
    this.along = startAlong;
    this.mode = 'route';
    const { p, bearing } = pointAlong(route.shape, route.cum, this.along);
    this.pos = p;
    this.brg = bearing;
    this.speed = route.mode === 'walk' ? 1.4 : 14; // m/s : marche ≈ 5 km/h, voiture ≈ 50 km/h
    this.timer = setInterval(() => this.tick(), 1000);
    this.tick();
  }

  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; }
  get running() { return !!this.timer; }

  // Tourne à angle droit hors de l'itinéraire : une « erreur » garantie.
  deviate() { this.mode = 'free'; this.brg = (this.brg + 90) % 360; }

  // Un nouvel itinéraire est arrivé : on le suit à partir du point le plus proche.
  setRoute(route) {
    this.route = route;
    const pr = project(route.shape, route.cum, this.pos);
    this.along = pr.along;
    this.mode = 'route';
  }

  tick() {
    const step = this.speed * this.mult;
    if (this.mode === 'route') {
      this.along = Math.min(this.route.cum[this.route.cum.length - 1], this.along + step);
      const r = pointAlong(this.route.shape, this.route.cum, this.along);
      this.pos = r.p;
      this.brg = r.bearing;
    } else {
      this.pos = destination(this.pos, this.brg, step);
    }
    this.onFix({ lat: this.pos[0], lon: this.pos[1], speed: this.speed * this.mult, heading: this.brg, accuracy: 5, sim: true });
  }
}
