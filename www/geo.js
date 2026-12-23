// Outils géographiques (aucune dépendance, utilisable aussi sous Node pour les tests).
const R = 6371000;
const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;

export function haversine(a, b) {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export function bearing(a, b) {
  const y = Math.sin(rad(b[1] - a[1])) * Math.cos(rad(b[0]));
  const x = Math.cos(rad(a[0])) * Math.sin(rad(b[0])) - Math.sin(rad(a[0])) * Math.cos(rad(b[0])) * Math.cos(rad(b[1] - a[1]));
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

export function destination(p, brg, meters) {
  const d = meters / R;
  const t = rad(brg);
  const lat1 = rad(p[0]);
  const lon1 = rad(p[1]);
  const lat2 = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(t));
  const lon2 = lon1 + Math.atan2(Math.sin(t) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat2));
  return [deg(lat2), deg(lon2)];
}

// Décodage polyline à 6 décimales (format Valhalla). Retourne [[lat, lon], ...]
export function decodePolyline6(str) {
  const out = [];
  let i = 0, lat = 0, lon = 0;
  while (i < str.length) {
    for (const axis of [0, 1]) {
      let shift = 0, result = 0, b;
      do {
        b = str.charCodeAt(i++) - 63;
        result |= (b & 0x1f) << shift;
        shift += 5;
      } while (b >= 0x20);
      const delta = result & 1 ? ~(result >> 1) : result >> 1;
      if (axis === 0) lat += delta; else lon += delta;
    }
    out.push([lat / 1e6, lon / 1e6]);
  }
  return out;
}

// Distances cumulées le long du tracé : cum[i] = mètres depuis le départ jusqu'au point i.
export function buildCum(shape) {
  const cum = [0];
  for (let i = 1; i < shape.length; i++) cum.push(cum[i - 1] + haversine(shape[i - 1], shape[i]));
  return cum;
}

// Projette le point p sur le tracé (segments i0..i1). Retourne {dist, along, idx}.
export function project(shape, cum, p, i0 = 0, i1 = shape.length - 2) {
  const kx = 111320 * Math.cos(rad(p[0]));
  const ky = 110540;
  let best = { dist: Infinity, along: 0, idx: 0 };
  i0 = Math.max(0, i0);
  i1 = Math.min(shape.length - 2, i1);
  for (let i = i0; i <= i1; i++) {
    const ax = (shape[i][1] - p[1]) * kx, ay = (shape[i][0] - p[0]) * ky;
    const bx = (shape[i + 1][1] - p[1]) * kx, by = (shape[i + 1][0] - p[0]) * ky;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 > 0 ? (-ax * dx - ay * dy) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    const px = ax + t * dx, py = ay + t * dy;
    const d = Math.hypot(px, py);
    if (d < best.dist) best = { dist: d, along: cum[i] + t * (cum[i + 1] - cum[i]), idx: i };
  }
  return best;
}

// Point situé à la distance `s` le long du tracé, avec le cap du segment.
export function pointAlong(shape, cum, s) {
  if (s <= 0) return { p: shape[0], bearing: bearing(shape[0], shape[1]) };
  const total = cum[cum.length - 1];
  if (s >= total) {
    const n = shape.length;
    return { p: shape[n - 1], bearing: bearing(shape[n - 2], shape[n - 1]) };
  }
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= s) lo = mid; else hi = mid;
  }
  const seg = cum[lo + 1] - cum[lo] || 1;
  const t = (s - cum[lo]) / seg;
  const a = shape[lo], b = shape[lo + 1];
  return { p: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], bearing: bearing(a, b) };
}
