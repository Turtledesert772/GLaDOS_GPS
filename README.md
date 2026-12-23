# GLaDOS GPS

**[Français](#-français)** · **[English](#-english)**

> ## PROJET NON AFFILIÉ À VALVE — PROJET DE FAN
> ## NOT AFFILIATED WITH VALVE — FAN PROJECT

---

<a id="-français"></a>
# 🇫🇷 Français

> **Projet non affilié à Valve, projet de fan.** GLaDOS, Portal, leurs personnages, leur voix et leurs répliques appartiennent à **Valve Corporation**. Ce projet est un hommage fait par un fan, **gratuit, sans but lucratif**, et ne doit être ni vendu, ni republié, ni redistribué publiquement.

## C'est quoi ?

Une application de navigation GPS pour **Android** dont le copilote est GLaDOS. Elle te guide comme n'importe quel GPS, mais elle commente ta conduite avec sarcasme : virage raté, sortie d'itinéraire, recalcul, trajet sans faute, arrivée.

L'idée vient d'une vidéo de montage où GLaDOS accompagne un trajet. Ici, c'est un vrai GPS qui fonctionne, avec une vraie voix de synthèse.

*Développé par TurtleDesert avec Claude Code.*

## Les parties à connaître

**Navigation**
- Carte OpenStreetMap, recherche d'adresse, itinéraire en voiture ou à pied.
- Départ libre : tu peux choisir un autre point de départ que ta position.
- Trajets alternatifs en pointillés bleus : un appui dessus en fait le trajet choisi.
- Mode guidage : la voiture glisse sur la carte, la caméra suit, la boussole indique le nord.
- Les consignes de virage sont calculées par le moteur d'itinéraire, **jamais par une IA**.

**La voix**
- Voix GLaDOS en français et en anglais, générées **sur le téléphone, hors ligne**.
- Si la voix GLaDOS échoue, l'appli bascule sur la voix standard du téléphone.
- La première phrase peut prendre quelques secondes. Les phrases déjà entendues sont gardées en cache et repartent tout de suite. Sur un téléphone ancien, la synthèse est lente.

**Les remarques**
- Une trentaine de phrases écrites à la main par catégorie de situation, en français et en anglais.
- Optionnel : l'IA **Gemini** (Google) peut en écrire de nouvelles à l'avance. Elle ne répond jamais en direct pendant que tu conduis.
- Pour l'activer, il faut **ta propre clé API Gemini** (gratuite sur Google AI Studio). Elle se saisit dans Paramètres > « Phrases par IA » et reste **uniquement sur ton téléphone**. Gemini ne reçoit ni ta position, ni ton trajet, ni tes recherches.
- La fenêtre « Phrases » permet de relire, d'écouter et de supprimer les phrases générées.

**Pour tester sans conduire**
- Choisis un départ éloigné de toi pour voir un itinéraire en aperçu. Il ne peut pas être suivi, car le guidage a besoin de ta vraie position.
- Le test de la voix (Paramètres > Tester la voix) fait parler GLaDOS tout de suite.

## Obtenir l'appli

**Je ne peux malheureusement pas mettre l'APK compilé en téléchargement direct.** Il contient des voix entraînées sur l'audio du jeu et réutilise l'univers de GLaDOS, qui appartiennent à Valve : le diffuser publiquement ne serait pas respectueux de leurs droits. Ce dépôt ne contient donc que le **code source**.

Deux solutions :
1. **Me demander l'APK.** Écris-moi à **gps.retour@proton.me** et je te l'enverrai par WeTransfer, à titre personnel et non commercial.
2. **Le reconstruire toi-même.** Donne l'adresse de ce dépôt à un assistant de code comme **Claude Code** ou **ChatGPT** et demande-lui de récupérer le code et de reconstruire l'APK. Ce n'est pas clé en main : il faut aller chercher le moteur de voix et les modèles de voix à leurs sources d'origine, et adapter `build.sh`. Les étapes et les liens sont dans [`BUILD.md`](BUILD.md).

## Installation

1. Une fois que tu as le fichier `.apk`, copie-le sur ton téléphone Android (**environ 160 Mo**, à cause des voix).
2. Ouvre-le. Android te demandera d'autoriser l'installation depuis cette source : c'est normal, l'appli n'est pas sur le Play Store.
3. Au premier lancement, accepte la **localisation précise**.
4. Le premier démarrage de la voix copie le modèle dans l'appli : compte une vingtaine de secondes.

Testé sur un Galaxy Note20 (Android 13), puis installé sur un Galaxy S24 Ultra. **Pas de version iPhone.**

## À savoir

- **C'est une version de test (v1.0).** Elle fonctionne, mais elle n'a pas été éprouvée sur beaucoup de téléphones ni de trajets. Ne t'y fie pas seul pour un trajet important.
- **Services publics gratuits.** La carte, les itinéraires et la recherche d'adresse passent par des services publics d'OpenStreetMap et de ses partenaires, prévus pour un usage léger, sans garantie. Il faut une connexion Internet.
- **Pas hors ligne.** Sans réseau, les cartes et les itinéraires ne se chargent pas.
- **Batterie.** Le GPS est interrogé chaque seconde et la carte s'anime en continu pendant le guidage.
- **Sécurité.** Règle les paramètres à l'arrêt. Respecte le code de la route : GLaDOS ne le fera pas pour toi.

## Vie privée

- Aucun compte, aucune publicité, aucun suivi.
- Ta position sert uniquement à afficher la carte et à calculer l'itinéraire auprès du service d'itinéraire public. Ton trajet est envoyé à ce service pour être calculé, comme dans n'importe quelle appli de navigation.
- Cette version ne contient aucune clé, aucune adresse de serveur privé et n'envoie aucun journal d'erreurs.

## Licences et remerciements

- Code du projet : **PolyForm Noncommercial 1.0.0** (usage non commercial uniquement). Voir `LICENSE` et `NOTICE.md`.
- Données de carte : **© les contributeurs d'OpenStreetMap**, licence ODbL.
- Composants libres : MapLibre GL JS (BSD-3), Capacitor (MIT), sherpa-onnx (Apache 2.0).
- Les modèles de voix GLaDOS sont des modèles de fans, entraînés sur la voix du jeu : usage personnel uniquement.
- La liste complète se trouve dans l'appli : Paramètres > À propos et licences.

## J'aimerais avoir tes retours !

Ce projet est fait pour le plaisir, et chaque retour m'aide à l'améliorer. Dis-moi ce qui marche, ce qui plante et ce qui te manque :

- le modèle de ton téléphone et sa version d'Android ;
- ce que tu faisais quand le problème est arrivé ;
- si la voix est trop lente, ou si les remarques tombent à côté ;
- tes idées de répliques ou de fonctionnalités.

**Écris-moi : gps.retour@proton.me**

Merci d'avoir essayé GLaDOS GPS. *Essayez de ne pas vous perdre. Ce serait… décevant.*

---

<a id="-english"></a>
# 🇬🇧 English

> **Not affiliated with Valve. Fan project.** GLaDOS, Portal, their characters, voice and lines belong to **Valve Corporation**. This is a fan tribute, **free and non-commercial**. It must not be sold, republished or redistributed publicly.

## What is it?

A GPS navigation app for **Android** whose co-pilot is GLaDOS. It guides you like any GPS, but it sarcastically comments on your driving: missed turn, leaving the route, rerouting, a flawless trip, arrival.

The idea came from a video edit showing GLaDOS as a travel companion. This one is a real, working GPS with a real synthesized voice.

*Developed by TurtleDesert with Claude Code.*

## The parts worth knowing

**Navigation**
- OpenStreetMap map, address search, driving or walking routes.
- Free start point: you can pick a starting point other than your position.
- Alternative routes appear as dashed blue lines: tap one to make it your route.
- Guidance mode: the car glides along the map, the camera follows, the compass shows north.
- Turn instructions are computed by the routing engine, **never by an AI**.

**The voice**
- GLaDOS voice in French and English, generated **on your phone, offline**.
- If the GLaDOS voice fails, the app falls back to the phone's standard voice.
- The first sentence can take a few seconds. Sentences already heard are cached and play instantly. On an older phone, synthesis is slow.

**The remarks**
- About thirty hand-written lines per kind of situation, in French and English.
- Optional: the **Gemini** AI (Google) can write new ones in advance. It never answers live while you drive.
- To enable it you need **your own Gemini API key** (free on Google AI Studio). Enter it in Settings > "AI lines (Gemini)"; it stays **on your phone only**. Gemini never receives your position, your route or your searches.
- The "Phrases" window lets you read, play and delete the generated lines.

**Trying it without driving**
- Pick a start point far from you to see a route preview. It cannot be followed, because guidance needs your real position.
- The voice test (Settings > Test the voice) makes GLaDOS speak right away.

## Getting the app

**Unfortunately I cannot offer the compiled APK as a direct download.** It contains voices trained on the game's audio and reuses GLaDOS's universe, which belong to Valve: distributing it publicly would not respect their rights. This repository therefore contains the **source code** only.

Two options:
1. **Ask me for the APK.** Write to **gps.retour@proton.me** and I will send it to you through WeTransfer, for personal, non-commercial use.
2. **Rebuild it yourself.** Give this repository's address to a coding assistant such as **Claude Code** or **ChatGPT** and ask it to fetch the code and rebuild the APK. It is not turnkey: the voice engine and voice models must be fetched from their original sources, and `build.sh` must be adapted. The steps and links are in [`BUILD.md`](BUILD.md).

## Installation

1. Once you have the `.apk` file, copy it to your Android phone (**about 160 MB**, because of the voices).
2. Open it. Android will ask you to allow installs from this source: that is normal, the app is not on the Play Store.
3. On first launch, allow **precise location**.
4. The first voice start copies the model into the app: allow about twenty seconds.

Tested on a Galaxy Note20 (Android 13), then installed on a Galaxy S24 Ultra. **No iPhone version.**

## Good to know

- **This is a test version (v1.0).** It works, but it has not been tried on many phones or trips. Do not rely on it alone for an important journey.
- **Free public services.** The map, routing and address search use public OpenStreetMap services and partners, meant for light use and without any guarantee. An Internet connection is required.
- **Not offline.** Without a network, maps and routes will not load.
- **Battery.** The GPS is polled every second and the map animates continuously during guidance.
- **Safety.** Adjust settings while stopped. Follow the rules of the road: GLaDOS will not do that for you.

## Privacy

- No account, no ads, no tracking.
- Your position is only used to show the map and to compute the route with the public routing service. Your route is sent to that service to be calculated, like in any navigation app.
- This version contains no key, no private server address, and sends no error log.

## Licenses and credits

- Project code: **PolyForm Noncommercial 1.0.0** (noncommercial use only). See `LICENSE` and `NOTICE.md`.
- Map data: **© OpenStreetMap contributors**, ODbL license.
- Free components: MapLibre GL JS (BSD-3), Capacitor (MIT), sherpa-onnx (Apache 2.0).
- The GLaDOS voice models are fan-made, trained on the game's voice: personal use only.
- The full list is in the app: Settings > About and licenses.

## I would love your feedback!

This project is made for fun, and every bit of feedback helps me improve it. Tell me what works, what breaks and what is missing:

- your phone model and Android version;
- what you were doing when the problem happened;
- whether the voice is too slow, or the remarks miss the mark;
- your ideas for new lines or features.

**Write to me: gps.retour@proton.me**

Thank you for trying GLaDOS GPS. *Try not to get lost. It would be… disappointing.*
