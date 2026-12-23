# Reconstruire l'APK / Rebuilding the APK

> **Français d'abord, English below.** Ce guide **n'a pas été testé de bout en bout depuis un dépôt fraîchement cloné** : il décrit le chemin que suit l'auteur, avec les adaptations nécessaires. Un assistant de code (Claude Code, ChatGPT…) peut s'en servir pour t'aider.

## Français

Les voix GLaDOS et le moteur ne sont **pas** dans ce dépôt (voir `NOTICE.md`). Il faut les récupérer à leurs sources d'origine.

**1. Outils.** JDK 21, Node.js (LTS récent), Android SDK avec la plateforme 34 et les build-tools 34, Python 3. `build.sh` suppose les outils dans `~/outils_android/` (variable `TOOLS` en haut du script) et le build dans `~/glados_gps_build/` : adapte ces chemins aux tiens.

**2. Dépendances web.** Dans `~/glados_gps_build/` : `npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/geolocation @capacitor-community/text-to-speech @capacitor-community/keep-awake maplibre-gl`

**3. Moteur de voix.** Télécharge `sherpa-onnx-1.12.20.aar` (Apache 2.0) : <https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.12.20/sherpa-onnx-1.12.20.aar>, puis place-le dans `~/glados_gps_build/voice/`.

**4. Modèles de voix** (modèles de fans entraînés sur l'audio du jeu, usage personnel seulement) :
- anglais : <https://huggingface.co/csukuangfj/vits-piper-en_US-glados> → `en_US-glados.onnx` et `tokens.txt` dans `voice/dl_en/` ;
- français : <https://github.com/TazzerMAN/piper-voice-glados-fr> (MIT) → `fr_FR-glados-medium.onnx` et son `.json` dans `voice/dl_fr/raw/` ;
- données de prononciation : un dossier `espeak-ng-data`, fourni par n'importe quel paquet de modèle sherpa-onnx, à placer dans `voice/kokoro/espeak-ng-data/`.

**5. Préparation et compilation.**
```bash
python3 tools/prepare_glados.py
SHARE=1 ./build.sh apk
```
La commande `setup-voice` de `build.sh` copie depuis un dossier personnel de l'auteur : ne l'utilise pas, la copie manuelle des étapes 3 et 4 la remplace. Le résultat est `~/glados_gps_build/apk/glados_gps_partage_v1.0.apk`.

L'édition `SHARE=1` n'embarque pas Kokoro ni les outils de test. L'icône est dans `assets/`.

## English

The GLaDOS voices and the engine are **not** in this repository (see `NOTICE.md`). They must be fetched from their original sources.

**1. Tools.** JDK 21, Node.js (recent LTS), Android SDK with platform 34 and build-tools 34, Python 3. `build.sh` assumes tools in `~/outils_android/` (`TOOLS` variable at the top) and the build in `~/glados_gps_build/`: adapt these paths.

**2. Web dependencies.** In `~/glados_gps_build/`: `npm install @capacitor/core @capacitor/cli @capacitor/android @capacitor/geolocation @capacitor-community/text-to-speech @capacitor-community/keep-awake maplibre-gl`

**3. Voice engine.** Download `sherpa-onnx-1.12.20.aar` (Apache 2.0): <https://github.com/k2-fsa/sherpa-onnx/releases/download/v1.12.20/sherpa-onnx-1.12.20.aar>, and put it in `~/glados_gps_build/voice/`.

**4. Voice models** (fan-made, trained on the game's audio, personal use only):
- English: <https://huggingface.co/csukuangfj/vits-piper-en_US-glados> → `en_US-glados.onnx` and `tokens.txt` in `voice/dl_en/`;
- French: <https://github.com/TazzerMAN/piper-voice-glados-fr> (MIT) → `fr_FR-glados-medium.onnx` and its `.json` in `voice/dl_fr/raw/`;
- pronunciation data: an `espeak-ng-data` folder, shipped by any sherpa-onnx model package, to put in `voice/kokoro/espeak-ng-data/`.

**5. Prepare and build.**
```bash
python3 tools/prepare_glados.py
SHARE=1 ./build.sh apk
```
`build.sh`'s `setup-voice` command copies from a personal folder of the author: do not use it, the manual copies of steps 3 and 4 replace it. The result is `~/glados_gps_build/apk/glados_gps_partage_v1.0.apk`.

The `SHARE=1` edition ships without Kokoro and without the test tools. The icon is in `assets/`.
