import { getLang } from './i18n.js';
import { generated, markUsed, setStaticSource } from './llm.js';
// Les répliques de GLaDOS : écrites pour ce projet, en français, au vouvoiement glacial.
// {n} = nombre d'erreurs depuis le départ, {km} = distance sans erreur.
const FR = {
  start: [
    "Itinéraire calculé. Je vous laisse quelques minutes de confiance avant la première erreur.",
    "C'est parti. Je vais vous guider avec la plus grande patience. Elle est limitée, mais elle existe.",
    "Trajet prêt. Je précise qu'il a été tracé par quelqu'un de compétent. Moi.",
  ],
  offroute: [
    "Vous avez quitté l'itinéraire. C'était volontaire ? Non. Évidemment.",
    "Intéressant. Vous roulez dans une direction que je n'ai jamais recommandée.",
    "Ah. Vous suivez votre propre chemin. J'espère qu'il mène quelque part.",
    "Ce n'est pas la route. Je le précise pour le dossier.",
  ],
  missed: [
    "Il fallait tourner. C'était indiqué. Par moi. Distinctement.",
    "Vous venez de dépasser le virage que je vous annonçais depuis dix secondes.",
    "Le virage était là. Il vous attendait. Il est probablement vexé.",
    "Félicitations, vous avez réussi à ignorer une instruction parfaitement claire.",
  ],
  reroute: [
    "Je recalcule. Une fois de plus. Je ne me plains pas, je constate.",
    "Nouvel itinéraire. Le précédent était pourtant excellent.",
    "Recalcul terminé. Essayez de le suivre, cette fois. C'est une suggestion, pas un espoir.",
  ],
  reroute_many: [
    "Erreur numéro {n}. Je tiens le compte. Vous, visiblement, non.",
    "Déjà {n} écarts. Je commence à croire que vous le faites exprès.",
    "{n} erreurs depuis le départ. Un record, mais pas de ceux qu'on affiche.",
  ],
  slow: [
    "À cette vitesse, nous arriverons juste après la fin de l'univers.",
    "Vous savez que l'accélérateur est la pédale de droite ? Je dis ça au hasard.",
    "Je ne veux pas vous brusquer, mais les escargots commencent à vous doubler.",
  ],
  perfect: [
    "{km} kilomètres sans erreur. Je suis presque déçue.",
    "Aucune erreur depuis {km} kilomètres. Je note ça avec une certaine suspicion.",
  ],
  arrival: [
    "Vous êtes arrivé. Contre toute attente.",
    "Destination atteinte. Je n'avais aucun doute. Enfin, si. Beaucoup.",
  ],
  arrival_errors: [
    "Vous êtes arrivé, malgré {n} erreurs. Je vous félicite pour votre persévérance.",
    "Destination atteinte après {n} erreurs. Ce n'est pas un exploit. C'est un constat.",
  ],
  no_gps: [
    "Je ne sais pas où vous êtes. Vous non plus, probablement. Nous avons ça en commun.",
  ],
  no_route: [
    "Aucun itinéraire. Soit la destination n'existe pas, soit vous avez réussi à la perdre.",
  ],
};


const EN = {
  start: [
    "Route calculated. I'll give you a few minutes of misplaced confidence before the first mistake.",
    "Let's begin. I will guide you with the utmost patience. It is limited, but it exists.",
    "Route ready. I should mention it was drawn by someone competent. Me.",
  ],
  offroute: [
    "You've left the route. Was that deliberate? No. Of course not.",
    "Interesting. You're heading in a direction I never recommended.",
    "Ah. You're following your own path. I hope it leads somewhere.",
    "That is not the route. I'm only mentioning it for the record.",
  ],
  missed: [
    "You were supposed to turn. It was announced. By me. Clearly.",
    "You just drove past the turn I had been announcing for ten seconds.",
    "The turn was right there. It was waiting for you. It's probably offended.",
    "Congratulations. You managed to ignore a perfectly clear instruction.",
  ],
  reroute: [
    "Recalculating. Again. I'm not complaining, merely observing.",
    "New route. The previous one was excellent, by the way.",
    "Recalculation complete. Try to follow it this time. A suggestion, not an expectation.",
  ],
  reroute_many: [
    "Mistake number {n}. I'm keeping count. You, apparently, are not.",
    "That's {n} detours already. I'm starting to think you're doing it on purpose.",
    "{n} mistakes since departure. A record, but not the kind you put on a wall.",
  ],
  slow: [
    "At this speed we will arrive shortly after the heat death of the universe.",
    "You do know the accelerator is the pedal on the right? Just a random thought.",
    "I don't want to rush you, but snails are starting to overtake us.",
  ],
  perfect: [
    "{km} kilometers without a mistake. I'm almost disappointed.",
    "No errors for {km} kilometers. I'm noting that with some suspicion.",
  ],
  arrival: [
    "You have arrived. Against all odds.",
    "Destination reached. I never doubted you. Well, I did. Extensively.",
  ],
  arrival_errors: [
    "You have arrived, despite {n} mistakes. I commend your perseverance.",
    "Destination reached after {n} mistakes. Not an achievement. An observation.",
  ],
  no_gps: [
    "I don't know where you are. Neither do you, probably. We have that in common.",
  ],
  no_route: [
    "No route found. Either the destination doesn't exist, or you've managed to lose it.",
  ],
};

const REMARKS = { fr: FR, en: EN };
export const staticLines = (lang, cat) => REMARKS[lang][cat] || [];
setStaticSource((lang, cat) => REMARKS[lang][cat] || []);
const last = {};

// Phrases écrites à la main + phrases générées par le LLM (si activé). Les générées jamais entendues passent en priorité.
export function pickRemark(cat, vars = {}) {
  const lang = getLang();
  const stat = REMARKS[lang][cat] || [];
  const gen = generated(lang, cat);
  if (!stat.length && !gen.length) return null;
  const fresh = gen.filter((g) => !g.u);
  let text;
  if (fresh.length && Math.random() < 0.7) {
    text = fresh[Math.floor(Math.random() * fresh.length)].t;
  } else {
    const all = [...stat, ...gen.map((g) => g.t)];
    const k = lang + cat;
    let i = Math.floor(Math.random() * all.length);
    if (all.length > 1 && all[i] === last[k]) i = (i + 1) % all.length;
    text = all[i];
  }
  last[lang + cat] = text;
  markUsed(lang, cat, text);
  return text.replace(/\{(\w+)\}/g, (_, key) => (vars[key] !== undefined ? vars[key] : ''));
}
