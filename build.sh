#!/usr/bin/env bash
# GLaDOS GPS — construction. Les sources restent ici (synchronisées) ; tout ce qui est lourd
# (node_modules, projet Android, gradle, modèle de voix, APK) vit dans ~/glados_gps_build,
# hors de Syncthing.
#
#   ./build.sh setup-voice   copie le moteur et le modèle Kokoro depuis ~/Documents/Portrait3D-NyX0r (une fois)
#   ./build.sh setup-glados  prépare les voix GLaDOS (modèles à télécharger d'abord dans ~/glados_gps_build/voice, voir fiche)
#   ./build.sh logs          lance le serveur de journal (reçoit les erreurs de l'appli → ~/glados_gps_build/logs/phone.log)
#   ./build.sh web           sert l'appli sur http://127.0.0.1:8080 (test PC, sans voix embarquée)
#   ./build.sh apk           construit l'APK de debug  → ~/glados_gps_build/apk/glados_gps_debug.apk
#   ./build.sh install       construit puis installe sur le téléphone branché (adb)
#   SHARE=1 ./build.sh apk   édition à partager → glados_gps_partage_v1.0.apk : sans Kokoro, sans outils de test, sans journal
set -euo pipefail

SRC="$(cd "$(dirname "$0")" && pwd)"
B="$HOME/glados_gps_build"
TOOLS="$HOME/outils_android"
P3D="$HOME/Documents/Portrait3D-NyX0r/android/app"
AAR_NAME="sherpa-onnx-1.12.20.aar"
export JAVA_HOME="$TOOLS/jdk21"
export ANDROID_HOME="$TOOLS/sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$TOOLS/node/bin:$ANDROID_HOME/platform-tools:$PATH"

prepare() {
  rm -rf "$B/www"; mkdir -p "$B/www/vendor"
  cp -r "$SRC/www/." "$B/www/"
  # Édition à partager (SHARE=1) : pas de simulateur ni d'outils de test, voix Kokoro retirée.
  if [ "${SHARE:-0}" = 1 ]; then
    printf 'export const EDITION = { share: true };\n' > "$B/www/edition.js"
    cp "$SRC/tools/share/sim_stub.js" "$B/www/sim.js"
  fi
  local d="$B/node_modules/maplibre-gl/dist"
  cp "$d/maplibre-gl.mjs" "$d/maplibre-gl-shared.mjs" "$d/maplibre-gl-worker.mjs" "$d/maplibre-gl.css" "$B/www/vendor/"
  cp "$SRC/capacitor.config.json" "$B/capacitor.config.json"
  # Adresses du serveur de journal : USB (adb reverse → localhost) d'abord, puis l'IP du PC sur le réseau local.
  mkdir -p "$B/logs"
  [ -f "$B/logs/token" ] || { python3 -c "import secrets; print(secrets.token_urlsafe(16))" > "$B/logs/token"; chmod 600 "$B/logs/token"; }
  local ip urls
  ip=$(hostname -I | tr ' ' '\n' | grep -E '^(192\.168|10\.)' | head -1 || true)
  urls='"http://localhost:8787/log"'
  [ -n "$ip" ] && urls="$urls, \"http://$ip:8787/log\""
  printf 'export const LOG_DEFAULT = { urls: [%s], token: "%s" };\n' "$urls" "$(cat "$B/logs/token")" > "$B/www/logdefault.js"
  # SHARE=1 ./build.sh apk : version à donner à d'autres personnes, sans adresse de PC ni jeton, journal éteint.
  if [ "${SHARE:-0}" = 1 ]; then printf 'export const LOG_DEFAULT = { urls: [], token: "" };\n' > "$B/www/logdefault.js"; fi
}

setup_voice() {
  mkdir -p "$B/voice"
  cp -u "$P3D/libs/$AAR_NAME" "$B/voice/"
  mkdir -p "$B/voice/kokoro"
  cp -ru "$P3D/src/main/assets/kokoro/." "$B/voice/kokoro/"
  echo "Voix prête dans $B/voice ($(du -sh "$B/voice" | cut -f1))"
}

# Branche le plugin de voix embarquée dans le projet Android généré (idempotent).
patch_android() {
  local A="$B/android/app" J="$B/android/app/src/main/java/fr/nyx0r/gladosgps"
  [ -f "$B/voice/$AAR_NAME" ] || { echo "Voix absente : lance d'abord ./build.sh setup-voice"; exit 1; }
  cp "$SRC/android_extra/LocalTtsPlugin.java" "$SRC/android_extra/MainActivity.java" "$J/"
  mkdir -p "$A/libs"
  if [ -d "$B/voice/assets" ]; then cp -ru "$B/voice/assets/." "$A/src/main/assets/"; fi
  cp -u "$B/voice/$AAR_NAME" "$A/libs/"
  if [ "${SHARE:-0}" = 1 ]; then
    rm -rf "$A/src/main/assets/kokoro"   # ~356 Mo de moins : l'édition partagée n'a que les voix GLaDOS
  else
    mkdir -p "$A/src/main/assets/kokoro"; cp -ru "$B/voice/kokoro/." "$A/src/main/assets/kokoro/"
  fi
  # Icône : fournie par l'utilisateur dans assets/icone_glados_v1.0.png (générée par l'utilisateur, publiée dans le dépôt) ; sinon icône Capacitor par défaut.
  if [ -f "$SRC/assets/icone_glados_v1.0.png" ]; then python3 -I "$SRC/tools/make_icon.py" "$SRC/assets/icone_glados_v1.0.png" "$A/src/main/res"; fi
  python3 - "$A/src/main/AndroidManifest.xml" <<'PY'
import sys
p = sys.argv[1]
s = open(p).read()
if 'usesCleartextTraffic' not in s:  # journal vers le PC en HTTP local
    s = s.replace('<application', '<application android:usesCleartextTraffic="true"', 1)
    open(p, 'w').write(s)
add = ''
for perm in ('ACCESS_FINE_LOCATION', 'ACCESS_COARSE_LOCATION'):
    if perm not in s:
        add += '    <uses-permission android:name="android.permission.%s" />\n' % perm
if 'hardware.location.gps' not in s:
    add += '    <uses-feature android:name="android.hardware.location.gps" android:required="false" />\n'
if add:
    s = s.replace('</manifest>', add + '</manifest>')
    open(p, 'w').write(s)
PY
  python3 - "$A/build.gradle" "$AAR_NAME" <<'PY'
import sys
p, aar = sys.argv[1], sys.argv[2]
s = open(p).read()
if aar not in s:
    s = s.replace("implementation fileTree(include: ['*.jar'], dir: 'libs')",
                  "implementation fileTree(include: ['*.jar'], dir: 'libs')\n    implementation files('libs/%s')" % aar)
if 'abiFilters' not in s:
    s = s.replace('versionName "1.0"', 'versionName "1.0"\n        ndk { abiFilters "arm64-v8a" }')
open(p, 'w').write(s)
PY
}

case "${1:-apk}" in
  logs) exec python3 -I "$SRC/tools/log_server.py" ;;
  setup-voice) setup_voice ;;
  setup-glados) python3 -I "$SRC/tools/prepare_glados.py" ;;
  web)
    prepare
    echo "→ http://127.0.0.1:8080  (Ctrl+C pour arrêter)"
    cd "$B/www" && exec python3 -m http.server 8080 --bind 127.0.0.1
    ;;
  apk|install)
    prepare
    cd "$B"
    [ -d android ] || { npx cap add android; echo "org.gradle.jvmargs=-Xmx1536m" >> android/gradle.properties; }
    patch_android
    npx cap sync android
    # Édition partagée : compilation propre, sinon l'ancien empaquetage laisse de l'espace mort dans l'APK (Kokoro retiré mais fichier toujours gros).
    if [ "${SHARE:-0}" = 1 ]; then (cd android && ./gradlew --no-daemon clean); fi
    (cd android && ./gradlew --no-daemon assembleDebug)
    APK="$B/android/app/build/outputs/apk/debug/app-debug.apk"
    mkdir -p "$B/apk"
    if [ "${SHARE:-0}" = 1 ]; then OUT="$B/apk/glados_gps_partage_v1.0.apk"; else OUT="$B/apk/glados_gps_debug.apk"; fi
    cp "$APK" "$OUT"
    echo "APK : $OUT ($(du -h "$APK" | cut -f1))"
    if [ "$1" = install ]; then adb install -r "$APK"; fi
    ;;
  *) echo "usage: $0 setup-voice|setup-glados|logs|web|apk|install"; exit 1 ;;
esac
