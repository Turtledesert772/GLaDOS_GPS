import { CONFIG } from './config.js';
import { getLang } from './i18n.js';
import { fetchRetry } from './net.js';
import { logW, logE } from './log.js';

// Recherche d'adresse, monde entier. Photon (OpenStreetMap) d'abord, Nominatim en secours :
// l'un ou l'autre répond parfois par une erreur réseau, surtout sur mobile.
export async function searchPlaces(query, near = null, signal = undefined) {
  const q = query.trim();
  if (q.length < 3) return [];
  try {
    return await photon(q, near, signal);
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    logW('recherche : Photon KO, bascule sur Nominatim', { msg: e.message });
    try {
      return await nominatim(q, signal);
    } catch (e2) {
      if (e2.name !== 'AbortError') logE('recherche : Nominatim KO aussi', { msg: e2.message });
      throw e2;
    }
  }
}

// Délai maximum par service : on préfère basculer sur le secours que de laisser l'écran attendre.
function withTimeout(signal, ms) {
  const c = new AbortController();
  const timer = setTimeout(() => c.abort(), ms);
  signal?.addEventListener('abort', () => c.abort());
  return { signal: c.signal, done: () => clearTimeout(timer) };
}

async function getJson(url, signal, ms) {
  const tm = withTimeout(signal, ms);
  try {
    const res = await fetchRetry(url, { signal: tm.signal, tries: 3 });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } catch (e) {
    if (signal?.aborted) { const a = new Error('aborted'); a.name = 'AbortError'; throw a; }
    throw e;
  } finally {
    tm.done();
  }
}

async function photon(q, near, signal) {
  const p = new URLSearchParams({ q, limit: '6', lang: getLang() });
  if (CONFIG.searchBbox) p.set('bbox', CONFIG.searchBbox.join(','));
  if (near) { p.set('lat', String(near[0])); p.set('lon', String(near[1])); }
  const data = await getJson(`${CONFIG.geocoderUrl}?${p}`, signal, 6000);
  return (data.features || []).map((f) => {
    const a = f.properties;
    const street = [a.housenumber, a.street].filter(Boolean).join(' ');
    const title = a.name || street || a.city || '?';
    const rest = [a.name ? street : '', a.postcode, a.city].filter(Boolean).join(', ');
    return { title, subtitle: rest, pos: [f.geometry.coordinates[1], f.geometry.coordinates[0]] };
  });
}

async function nominatim(q, signal) {
  const p = new URLSearchParams({ format: 'jsonv2', q, limit: '6', addressdetails: '1', 'accept-language': getLang() });
  const data = await getJson(`${CONFIG.fallbackGeocoderUrl}?${p}`, signal, 8000);
  return data.map((r) => {
    const a = r.address || {};
    const street = [a.house_number, a.road].filter(Boolean).join(' ');
    const city = a.city || a.town || a.village || a.municipality || '';
    const title = r.name || street || city || r.display_name.split(',')[0];
    const rest = [r.name ? street : '', a.postcode, city].filter(Boolean).join(', ');
    return { title, subtitle: rest, pos: [parseFloat(r.lat), parseFloat(r.lon)] };
  });
}
