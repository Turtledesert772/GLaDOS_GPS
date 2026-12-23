// Réglages de GLaDOS GPS. Tout ce qui est modifiable sans toucher à la logique.
export const CONFIG = {
  // Services (publics pour le prototype ; à remplacer par nos propres serveurs ensuite)
  routingUrl: 'https://valhalla1.openstreetmap.de/route',
  geocoderUrl: 'https://photon.komoot.io/api/',
  fallbackGeocoderUrl: 'https://nominatim.openstreetmap.org/search', // secours si Photon échoue
  tileUrl: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',

  // Monde entier (services publics). Pour restreindre la recherche : [minLon, minLat, maxLon, maxLat]
  // (Île-de-France : [1.44, 48.12, 3.56, 49.24]).
  searchBbox: null,
  startCenter: [2.3522, 48.8566], // lon, lat : carte affichée tant qu'il n'y a pas de GPS

  // Navigation
  offRouteMeters: 40, // écart toléré (agrandi si le GPS est imprécis)
  offRouteFixes: 3, // nombre de positions consécutives hors route avant de réagir
  rerouteMinIntervalMs: 8000,
  announceAt: [800, 300, 80], // distances (m) des annonces avant une manœuvre
  arrivalMeters: 30,

  // Remarques
  remarkMinIntervalMs: 45000, // délai mini entre deux remarques « gratuites »
  slowMinMs: 60000,
  slowCooldownMs: 300000,
  perfectEveryMeters: 6000,

  // Voix. `local` = moteur embarqué (Kokoro, hors ligne) ; sinon synthèse standard du téléphone.
  // speaker : numéro de voix Kokoro (30 = ff_siwis, 6 = af_nicole, 3 = af_heart, 21 = bf_emma).
  voice: {
    fr: { lang: 'fr-FR', rate: 0.92, pitch: 0.85, speaker: 30, speed: 0.95 },
    en: { lang: 'en-US', rate: 0.92, pitch: 0.85, speaker: 6, speed: 0.95 },
    engine: 'glados', // 'glados' (modèles GLaDOS FR/EN) ou 'kokoro' (voix standard, effet métallique en option)
    gladosSpeed: 1.0,
    robot: true, // effet métallique léger, voix standard seulement
  },
};
