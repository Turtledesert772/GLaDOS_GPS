// Test du moteur de navigation sans réseau ni téléphone : node tests/nav_test.mjs
import assert from 'node:assert/strict';
import { Navigator } from '../www/nav.js';
import { buildCum, destination, pointAlong } from '../www/geo.js';

// Itinéraire synthétique : 2 km vers l'est, virage à gauche, 1 km vers le nord.
const origin = [48.85, 2.3];
const shape = [origin];
for (let i = 1; i <= 100; i++) shape.push(destination(shape[i - 1], 90, 20));
for (let i = 1; i <= 50; i++) shape.push(destination(shape[shape.length - 1], 0, 20));
const cum = buildCum(shape);
const route = {
  shape, cum, distanceM: cum.at(-1), timeS: 300,
  maneuvers: [
    { type: 1, text: 'Départ', spoken: 'Dirigez-vous vers l’est.', beginDist: 0, lengthM: 2000 },
    { type: 15, text: 'Tourner à gauche', spoken: 'Tournez à gauche sur la rue du Test.', beginDist: cum[100], lengthM: 1000 },
    { type: 4, text: 'Destination', spoken: 'Vous êtes arrivé.', beginDist: cum.at(-1), lengthM: 0 },
  ],
};

let clock = 0;
const out = { say: [], remark: [], offRoute: 0, arrived: 0 };
const nav = new Navigator({
  say: (t, p) => out.say.push([Math.round(nav.s), t, p]),
  remark: (c, v, f) => out.remark.push([Math.round(nav.s), c, f]),
  offRoute: () => out.offRoute++,
  state: () => {},
  arrived: () => out.arrived++,
}, () => clock);

// 1) Trajet parfait
nav.start(route);
for (let s = 0; s <= route.distanceM + 10; s += 14) {
  clock += 1000;
  const { p } = pointAlong(shape, cum, s);
  nav.update({ lat: p[0], lon: p[1], speed: 14, accuracy: 5 });
}
console.log('Annonces (trajet parfait) :', out.say);
assert.equal(out.offRoute, 0, 'aucun écart attendu');
assert.equal(out.arrived, 1, 'arrivée détectée');
assert.ok(out.say.some(([, t]) => t.startsWith('Dans 800 mètres')), 'annonce à 800 m');
assert.ok(out.say.some(([, t]) => t.startsWith('Dans 300 mètres')), 'annonce à 300 m');
assert.ok(out.say.some(([, t, p]) => t === 'Tournez à gauche sur la rue du Test.' && p === 2), 'annonce finale à 80 m');
assert.equal(out.remark.at(-1)[1], 'arrival');

// 2) Virage raté : on continue tout droit à l'est
out.say.length = 0; out.remark.length = 0; out.offRoute = 0; out.arrived = 0;
nav.start(route);
let pos = shape[0];
for (let i = 0; i < 160; i++) {
  clock += 1000;
  if (i < 135) pos = pointAlong(shape, cum, i * 14).p; // suit la route jusque vers 1890 m
  else pos = destination(pos, 90, 14); // dépasse le virage tout droit
  nav.update({ lat: pos[0], lon: pos[1], speed: 14, accuracy: 5 });
}
console.log('Remarques (virage raté) :', out.remark, 'recalculs demandés :', out.offRoute);
assert.equal(out.offRoute >= 1, true, 'recalcul demandé');
assert.equal(out.remark.some(([, c]) => c === 'missed'), true, 'virage raté identifié');

// 3) Écart au milieu de nulle part : « offroute » et non « missed »
out.remark.length = 0; out.offRoute = 0;
nav.start(route);
pos = shape[0];
for (let i = 0; i < 40; i++) {
  clock += 1000;
  pos = i < 20 ? pointAlong(shape, cum, i * 14).p : destination(pos, 0, 14); // part vers le nord après 280 m
  nav.update({ lat: pos[0], lon: pos[1], speed: 14, accuracy: 5 });
}
console.log('Remarques (écart simple) :', out.remark);
assert.equal(out.remark[0][1], 'offroute');

console.log('\nOK : tous les tests passent.');
