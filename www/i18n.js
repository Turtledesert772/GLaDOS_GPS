// Langue de l'appli : textes de l'interface, consignes, répliques et voix suivent ce réglage.
const KEY = 'glados_lang';
let current = 'fr';
try {
  const saved = localStorage.getItem(KEY);
  if (saved === 'fr' || saved === 'en') current = saved;
} catch (e) { /* stockage indisponible : français par défaut */ }

export const getLang = () => current;
export function setLang(l) {
  current = l === 'en' ? 'en' : 'fr';
  try { localStorage.setItem(KEY, current); } catch (e) { /* facultatif */ }
  applyI18n();
}

const T = {
  fr: {
    secLlm: 'Phrases par IA (Gemini)', mLlmOn: 'Phrases IA : {v}', llmKeyPh: 'Clé API Gemini', llmModelPh: 'Modèle (ex. gemini-flash-lite-latest)', mLlmNow: 'Générer de nouvelles phrases',
    llmInfo: 'Le modèle ne reçoit ni ta position, ni ton trajet, ni tes recherches : seulement une consigne fixe pour écrire des phrases. La clé reste sur ce téléphone.',
    llmState: '{n} phrases générées · {s}', llmBusy: 'génération en cours…', llmOkAt: 'dernière génération : {h}', llmNever: 'aucune génération pour l’instant', llmErr: 'erreur : {e}',
    llmNoKey: 'Entre d’abord une clé API Gemini.', llmAdded: '{n} nouvelles phrases ajoutées.', llmFail: 'Échec : {e}',
    goPreview: 'Aperçu', goFar: 'Le départ est ailleurs : cet itinéraire est un aperçu, il ne peut pas être suivi.',
    secAbout: 'À propos', mAbout: 'À propos et licences', abTitle: 'À propos',
    abIntro: 'Un GPS qui commente ta conduite, à la manière de GLaDOS. Les consignes de virage sont calculées par le moteur d’itinéraire, jamais par l’IA : elle n’écrit que les remarques.',
    abFan: 'Projet de fan, non commercial, sans lien avec Valve. GLaDOS, sa voix et ses répliques appartiennent à Valve Corporation. Ne pas redistribuer ni vendre.',
    abOsm: 'Données de carte', abOsmTxt: '© les contributeurs d’OpenStreetMap, licence ODbL (openstreetmap.org/copyright). Fond de carte, itinéraires (FOSSGIS Valhalla) et recherche (Photon, Nominatim) sont des services publics gratuits, à usage léger.',
    abLibs: 'Composants', abPriv: 'Vie privée', abPrivTxt: 'La clé Gemini reste sur le téléphone. L’IA ne reçoit jamais ta position, ton trajet ni tes recherches : seulement une consigne fixe pour écrire des phrases. Le journal d’erreurs, s’il est activé, ne contient aucune coordonnée.',
    abEgg: 'Développé par TurtleDesert avec Claude Code.', abEggSay: 'Développé par TurtleDesert, avec Claude Code. Je n’y suis pour rien. Évidemment.',
    phTitle: 'Phrases', mPhrases: 'Voir les phrases ({n} générées)', phGen: 'Générées', phHand: 'Écrites à la main', phAll: 'Toutes', phNone: 'Aucune phrase ici.', phClear: 'Tout effacer', phSure: 'Confirmer ?', phNew: 'neuve', phPlay: 'Écouter', phDel: 'Supprimer',
    cat_start: 'Départ', cat_offroute: 'Sortie d’itinéraire', cat_missed: 'Virage raté', cat_reroute: 'Recalcul', cat_reroute_many: 'Erreurs répétées', cat_slow: 'Lenteur', cat_perfect: 'Sans faute', cat_arrival: 'Arrivée', cat_arrival_errors: 'Arrivée avec erreurs', cat_no_gps: 'Pas de GPS', cat_no_route: 'Aucun itinéraire',
    searchHere: 'Où allons-nous ?', sector: 'SECTEUR ACTUEL', tabExplore: 'EXPLORER', tabTrips: 'TRAJETS', tabFavs: 'FAVORIS', home: 'Domicile', work: 'Travail', add: 'Ajouter', mDemo: 'Démo des modes de trajet', mAnim: 'Animations : {v}', animAuto: 'selon le système', animOn: 'réduites', animOff: 'normales', mMap: 'Carte : {v}', mapDark: 'sombre', mapLight: 'claire', listTrips: 'Trajets récents', listFavs: 'Favoris', emptyTrips: 'Aucun trajet pour le moment.', emptyFavs: 'Aucun favori. Touchez « Ajouter » ou l’étoile d’un trajet.', assignHome: 'Adresse du domicile', assignWork: 'Adresse du travail', assignFav: 'Nouveau favori', saved: 'Enregistré : {n}', altsN: '{n} alternative(s)', fav: 'Favori', toPh: 'Où allez-vous ? Je jugerai.', settings: 'Paramètres', close: 'Fermer', secGeneral: 'Général', secVoice: 'Voix', secTools: 'Outils de test', secLog: 'Dernières répliques', secDebug: 'Journal d’erreurs', mLogOn: 'Envoi automatique vers le PC : {v}', logUrlPh: 'Adresse du serveur (vide = automatique)', mLogNow: 'Envoyer le journal maintenant', logState: 'En attente : {n} · {s}', logOk: 'dernier envoi OK à {h}', logNever: 'jamais envoyé', logErr: 'échec : {e}', logSent: 'Journal envoyé.', logFail: 'Envoi impossible (serveur du PC injoignable).', searching: 'Recherche…', retrying: 'Connexion instable, nouvelle tentative…', netFail: 'Pas de connexion. Touchez ici pour réessayer.', searchFail: 'Recherche indisponible pour le moment, réessayez.', fromLabel: 'Départ :', myPos: 'Ma position', goSim: 'Simuler',
    go: 'Démarrer', cancel: 'Annuler', stop: 'Arrêter', recenter: 'Recentrer',
    mMuteOn: 'Voix : active', mMuteOff: 'Voix : coupée', mTest: 'Tester la voix',
    mSim: 'Simuler le trajet', mDev: 'Dévier (erreur garantie)', mSpeed: 'Vitesse simulée : ×{n}',
    mLang: 'Langue : Français', mEngine: 'Voix : {v}', engGlados: 'GLaDOS', engKokoro: 'Standard', mRobot: 'Effet métallique : {v}', on: 'oui', off: 'non',
    computing: 'Calcul de l’itinéraire…', fromCenter: ' · départ : centre de la carte',
    rerouting: 'Recalcul de l’itinéraire…', arrived: 'Vous êtes arrivé.',
    errs1: '{n} erreur', errsN: '{n} erreurs',
    nothing: 'Rien trouvé.', mapPoint: 'Point sur la carte',
    pickFirst: 'Choisissez d’abord une destination.', simFirst: 'Lancez d’abord la simulation.',
    rerouteFail: 'Recalcul impossible : {e}',
    gpsSearch: 'RECHERCHE DU SIGNAL…', gpsOff: 'SIGNAL GPS : INDISPONIBLE', gpsSim: 'SIGNAL : SIMULÉ', gpsAcc: 'SIGNAL GPS : OK · ±{m} m', gpsWeak: 'SIGNAL GPS : FAIBLE · ±{m} m',
    inLead: 'Dans {d}, ', meters: 'mètres', km1: 'kilomètre', kmN: 'kilomètres', dec: ',',
    voiceLoading: 'Chargement de la voix…',
  },
  en: {
    secLlm: 'AI lines (Gemini)', mLlmOn: 'AI lines: {v}', llmKeyPh: 'Gemini API key', llmModelPh: 'Model (e.g. gemini-flash-lite-latest)', mLlmNow: 'Generate new lines',
    llmInfo: 'The model never receives your position, route or searches: only a fixed prompt to write lines. The key stays on this phone.',
    llmState: '{n} generated lines · {s}', llmBusy: 'generating…', llmOkAt: 'last generation: {h}', llmNever: 'nothing generated yet', llmErr: 'error: {e}',
    llmNoKey: 'Enter a Gemini API key first.', llmAdded: '{n} new lines added.', llmFail: 'Failed: {e}',
    goPreview: 'Preview', goFar: 'The start is elsewhere: this route is a preview, it cannot be followed.',
    secAbout: 'About', mAbout: 'About and licenses', abTitle: 'About',
    abIntro: 'A GPS that comments on your driving, GLaDOS style. Turn instructions come from the routing engine, never from the AI: it only writes the remarks.',
    abFan: 'Non-commercial fan project, not affiliated with Valve. GLaDOS, her voice and her lines belong to Valve Corporation. Do not redistribute or sell.',
    abOsm: 'Map data', abOsmTxt: '© OpenStreetMap contributors, ODbL license (openstreetmap.org/copyright). Base map, routing (FOSSGIS Valhalla) and search (Photon, Nominatim) are free public services meant for light use.',
    abLibs: 'Components', abPriv: 'Privacy', abPrivTxt: 'The Gemini key stays on the phone. The AI never receives your position, route or searches: only a fixed prompt to write lines. The error log, if enabled, holds no coordinates.',
    abEgg: 'Developed by TurtleDesert with Claude Code.', abEggSay: 'Developed by TurtleDesert, with Claude Code. I had nothing to do with it. Obviously.',
    phTitle: 'Lines', mPhrases: 'View lines ({n} generated)', phGen: 'Generated', phHand: 'Hand-written', phAll: 'All', phNone: 'No lines here.', phClear: 'Clear all', phSure: 'Confirm?', phNew: 'new', phPlay: 'Play', phDel: 'Delete',
    cat_start: 'Start', cat_offroute: 'Off route', cat_missed: 'Missed turn', cat_reroute: 'Reroute', cat_reroute_many: 'Repeated mistakes', cat_slow: 'Slow', cat_perfect: 'No mistakes', cat_arrival: 'Arrival', cat_arrival_errors: 'Arrival with mistakes', cat_no_gps: 'No GPS', cat_no_route: 'No route',
    searchHere: 'Where to?', sector: 'CURRENT SECTOR', tabExplore: 'EXPLORE', tabTrips: 'TRIPS', tabFavs: 'FAVORITES', home: 'Home', work: 'Work', add: 'Add', mDemo: 'Trip mode demo', mAnim: 'Animations: {v}', animAuto: 'follow the system', animOn: 'reduced', animOff: 'normal', mMap: 'Map: {v}', mapDark: 'dark', mapLight: 'light', listTrips: 'Recent trips', listFavs: 'Favorites', emptyTrips: 'No trips yet.', emptyFavs: 'No favorites. Tap “Add” or the star on a trip.', assignHome: 'Home address', assignWork: 'Work address', assignFav: 'New favorite', saved: 'Saved: {n}', altsN: '{n} alternative(s)', fav: 'Favorite', toPh: 'Where to? I will judge.', settings: 'Settings', close: 'Close', secGeneral: 'General', secVoice: 'Voice', secTools: 'Test tools', secLog: 'Latest remarks', secDebug: 'Error log', mLogOn: 'Auto-send to the PC: {v}', logUrlPh: 'Server address (empty = automatic)', mLogNow: 'Send the log now', logState: 'Pending: {n} · {s}', logOk: 'last sent OK at {h}', logNever: 'never sent', logErr: 'failed: {e}', logSent: 'Log sent.', logFail: 'Could not send (PC server unreachable).', searching: 'Searching…', retrying: 'Unstable connection, retrying…', netFail: 'No connection. Tap here to retry.', searchFail: 'Search is unavailable right now, please retry.', fromLabel: 'From:', myPos: 'My location', goSim: 'Simulate',
    go: 'Start', cancel: 'Cancel', stop: 'Stop', recenter: 'Recenter',
    mMuteOn: 'Voice: on', mMuteOff: 'Voice: muted', mTest: 'Test the voice',
    mSim: 'Simulate the trip', mDev: 'Take a wrong turn (guaranteed mistake)', mSpeed: 'Simulation speed: ×{n}',
    mLang: 'Language: English', mEngine: 'Voice: {v}', engGlados: 'GLaDOS', engKokoro: 'Standard', mRobot: 'Metallic effect: {v}', on: 'on', off: 'off',
    computing: 'Computing the route…', fromCenter: ' · starting from the map center',
    rerouting: 'Recalculating…', arrived: 'You have arrived.',
    errs1: '{n} mistake', errsN: '{n} mistakes',
    nothing: 'Nothing found.', mapPoint: 'Point on the map',
    pickFirst: 'Pick a destination first.', simFirst: 'Start the simulation first.',
    rerouteFail: 'Could not reroute: {e}',
    gpsSearch: 'SEARCHING FOR SIGNAL…', gpsOff: 'GPS SIGNAL: UNAVAILABLE', gpsSim: 'SIGNAL: SIMULATED', gpsAcc: 'GPS SIGNAL: OK · ±{m} m', gpsWeak: 'GPS SIGNAL: WEAK · ±{m} m',
    inLead: 'In {d}, ', meters: 'meters', km1: 'kilometer', kmN: 'kilometers', dec: '.',
    voiceLoading: 'Loading the voice…',
  },
};

export function t(key, vars = {}) {
  const s = T[current][key] ?? T.fr[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] !== undefined ? vars[k] : ''));
}

// Textes statiques du HTML : <x data-i18n="clé"> et <input data-i18n-ph="clé">
export function applyI18n() {
  document.documentElement.lang = current;
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-ph]').forEach((el) => { el.placeholder = t(el.dataset.i18nPh); });
}
