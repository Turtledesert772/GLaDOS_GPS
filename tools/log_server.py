#!/usr/bin/env python3
"""Serveur de journal de GLaDOS GPS : reçoit les erreurs et événements envoyés par l'appli du téléphone
et les écrit dans ~/glados_gps_build/logs/phone.log (lisible tel quel).

Lancement : ./build.sh logs   (port 8787, Ctrl+C pour arrêter)
Sécurité  : un jeton partagé (X-Log-Token, fichier logs/token) est exigé ; taille des requêtes limitée ;
            le fichier tourne à 5 Mo. Aucune coordonnée GPS ni texte de recherche n'est envoyé par l'appli.
"""
import json, os, secrets, sys, threading, time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = int(os.environ.get('GLADOS_LOG_PORT', '8787'))
DIR = os.path.expanduser('~/glados_gps_build/logs')
LOG = os.path.join(DIR, 'phone.log')
TOKEN_FILE = os.path.join(DIR, 'token')
MAX_BYTES = 5_000_000
MAX_BODY = 262_144
os.makedirs(DIR, exist_ok=True)
if not os.path.exists(TOKEN_FILE):
    with open(TOKEN_FILE, 'w') as f:
        f.write(secrets.token_urlsafe(16))
    os.chmod(TOKEN_FILE, 0o600)
TOKEN = open(TOKEN_FILE).read().strip()
lock = threading.Lock()
last_session = None
LEVEL = {'E': 'ERREUR', 'W': 'ALERTE', 'I': 'info  ', 'D': 'debug '}


def write_entries(meta, entries):
    global last_session
    with lock:
        if os.path.exists(LOG) and os.path.getsize(LOG) > MAX_BYTES:
            os.replace(LOG, LOG + '.1')
        with open(LOG, 'a', encoding='utf-8') as f:
            sid = meta.get('session')
            if sid != last_session:
                last_session = sid
                f.write(f"\n=== session {sid} · {meta.get('device', '?')} · langue {meta.get('lang', '?')} ===\n")
            for e in entries:
                ts = time.strftime('%Y-%m-%d %H:%M:%S', time.localtime(e.get('t', 0) / 1000)) + f".{int(e.get('t', 0)) % 1000:03d}"
                data = e.get('d')
                tail = f" | {json.dumps(data, ensure_ascii=False)}" if data not in (None, {}, []) else ''
                f.write(f"{ts} [{LEVEL.get(e.get('l'), e.get('l'))}] {e.get('m', '')}{tail}\n")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *a):  # silence
        pass

    def _send(self, code, body=b'', ctype='text/plain; charset=utf-8'):
        self.send_response(code)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, X-Log-Token')
        self.send_header('Access-Control-Allow-Methods', 'POST, GET, OPTIONS')
        self.send_header('Access-Control-Allow-Private-Network', 'true')
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self._send(204)

    def do_GET(self):
        self._send(200, b'glados-log-server ok\n')

    def do_POST(self):
        if self.path != '/log':
            return self._send(404, b'not found')
        if not secrets.compare_digest(self.headers.get('X-Log-Token', ''), TOKEN):
            return self._send(403, b'bad token')
        try:
            n = int(self.headers.get('Content-Length', '0'))
            if n <= 0 or n > MAX_BODY:
                return self._send(413, b'bad size')
            payload = json.loads(self.rfile.read(n).decode('utf-8'))
            entries = payload.get('entries', [])
            if not isinstance(entries, list):
                raise ValueError('entries')
            write_entries(payload.get('meta', {}) or {}, entries[:500])
        except Exception as ex:  # requête mal formée : on le dit, sans planter
            return self._send(400, f'bad request: {ex}'.encode())
        self._send(200, json.dumps({'ok': True, 'n': len(entries)}).encode(), 'application/json')


if __name__ == '__main__':
    print(f'Journal : {LOG}\nÉcoute sur 0.0.0.0:{PORT} (jeton dans {TOKEN_FILE})', flush=True)
    try:
        ThreadingHTTPServer(('0.0.0.0', PORT), Handler).serve_forever()
    except KeyboardInterrupt:
        sys.exit(0)
