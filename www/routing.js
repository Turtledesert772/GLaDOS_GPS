import { CONFIG } from './config.js';
import { decodePolyline6, buildCum } from './geo.js';
import { getLang } from './i18n.js';
import { fetchRetry } from './net.js';
import { logI, logE } from './log.js';

// Calcule un itinéraire voiture avec Valhalla. from/to : [lat, lon].
// heading (optionnel) : cap actuel, pour éviter le demi-tour absurde lors d'un recalcul.
// opts.mode : 'car' (défaut) ou 'walk' ; opts.alternates : demande jusqu'à 2 itinéraires de remplacement (voiture).
// Le résultat porte `alts` : les alternatives éventuelles (le serveur public n'en renvoie pas toujours).
export async function getRoute(from, to, heading = null, onRetry = undefined, opts = {}) {
  const mode = opts.mode === 'walk' ? 'walk' : 'car';
  const start = { lat: from[0], lon: from[1], type: 'break' };
  if (heading != null && !Number.isNaN(heading)) {
    start.heading = Math.round(heading);
    start.heading_tolerance = 60;
  }
  const req = {
    locations: [start, { lat: to[0], lon: to[1], type: 'break' }],
    costing: mode === 'walk' ? 'pedestrian' : 'auto',
    directions_options: { language: getLang() === 'en' ? 'en-US' : 'fr-FR', units: 'kilometers' },
  };
  if (opts.alternates && mode === 'car') req.alternates = 2;
  // GET avec ?json= : pas de requête de pré-vérification CORS.
  const url = `${CONFIG.routingUrl}?json=${encodeURIComponent(JSON.stringify(req))}`;
  const t0 = Date.now();
  let retries = 0;
  try {
    const res = await fetchRetry(url, { tries: 6, onRetry: (i) => { retries = i; onRetry?.(i); } });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.trip) {
      throw new Error(data.error || `Routage impossible (HTTP ${res.status})`);
    }
    const route = parseValhalla(data, mode);
    route.alts = (data.alternates || []).filter((a) => a && a.trip && a.trip.legs && a.trip.legs[0]).map((a) => parseValhalla({ trip: a.trip }, mode));
    logI('itinéraire ok', { km: Math.round(route.distanceM / 100) / 10, ms: Date.now() - t0, tentatives: retries + 1, mode, alternatives: route.alts.length });
    return route;
  } catch (e) {
    logE('itinéraire échec', { msg: e.message, reseau: !!e.isNetwork, ms: Date.now() - t0, tentatives: retries + 1 });
    throw e;
  }
}

export function parseValhalla(data, mode = 'car') {
  const leg = data.trip.legs[0];
  const shape = decodePolyline6(leg.shape);
  const cum = buildCum(shape);
  const maneuvers = leg.maneuvers.map((m) => ({
    type: m.type,
    text: m.instruction || '',
    spoken: lowerChain(m.verbal_pre_transition_instruction || m.instruction || ''),
    beginDist: cum[Math.min(m.begin_shape_index, cum.length - 1)],
    lengthM: (m.length || 0) * 1000,
    streets: m.street_names || [],
  }));
  return {
    mode,
    shape,
    cum,
    maneuvers,
    distanceM: cum[cum.length - 1],
    timeS: data.trip.summary?.time ?? 0,
    // Tronçons par mode de transport (voiture, marche, bus, train) : le tracé dépend de la forme, pas seulement de la couleur.
    segments: [{ mode, a: 0, b: shape.length - 1 }],
    // Bouchons / retards : [{ from, to, lostMin }] en mètres le long du tracé (le serveur public n'en fournit pas).
    jams: [],
  };
}

// « Ensuite, Tournez… » / « Then Turn… » : la deuxième consigne ne prend pas de majuscule.
function lowerChain(t) {
  return t.replace(/(Ensuite, |Then )([A-ZÀ-Ý])/g, (_, a, b) => a + b.toLowerCase());
}
