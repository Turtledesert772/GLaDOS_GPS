#!/usr/bin/env python3
"""Prépare les voix GLaDOS pour le moteur sherpa-onnx de l'appli.

Entrées (téléchargées à la main, voir fiche projet) dans ~/glados_gps_build/voice :
  dl_en/en_US-glados.onnx + tokens.txt       (déjà converti pour sherpa-onnx)
  dl_fr/raw/fr_FR-glados-medium.onnx(.json)  (format Piper brut)
Sorties dans ~/glados_gps_build/voice/kokoro-like layout :
  assets/glados_en/{model.onnx,tokens.txt,files.json}
  assets/glados_fr/{model.onnx,tokens.txt,files.json}
  assets/espeak/espeak-ng-data/... + files.json
Aucune dépendance : les métadonnées ONNX sont ajoutées en bout de fichier (champ protobuf 14).
"""
import json, os, shutil, sys

V = os.path.expanduser('~/glados_gps_build/voice')
OUT = os.path.join(V, 'assets')


def varint(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        out.append(b | (0x80 if n else 0))
        if not n:
            return bytes(out)


def meta_entry(key, value):
    k, v = key.encode(), value.encode()
    body = b'\x0a' + varint(len(k)) + k + b'\x12' + varint(len(v)) + v
    return b'\x72' + varint(len(body)) + body  # ModelProto.metadata_props = champ 14


def write_manifest(folder):
    files = []
    for root, _, names in os.walk(folder):
        for n in sorted(names):
            if n == 'files.json':
                continue
            p = os.path.join(root, n)
            files.append({'name': os.path.relpath(p, folder), 'bytes': os.path.getsize(p)})
    files.sort(key=lambda f: f['name'])
    json.dump(files, open(os.path.join(folder, 'files.json'), 'w'))


# ---- anglais : déjà au bon format
en = os.path.join(OUT, 'glados_en')
os.makedirs(en, exist_ok=True)
shutil.copyfile(os.path.join(V, 'dl_en/en_US-glados.onnx'), os.path.join(en, 'model.onnx'))
shutil.copyfile(os.path.join(V, 'dl_en/tokens.txt'), os.path.join(en, 'tokens.txt'))
write_manifest(en)

# ---- français : Piper brut -> métadonnées sherpa-onnx + tokens.txt
fr = os.path.join(OUT, 'glados_fr')
os.makedirs(fr, exist_ok=True)
raw = os.path.join(V, 'dl_fr/raw')
cfg = json.load(open(os.path.join(raw, 'fr_FR-glados-medium.onnx.json')))
data = open(os.path.join(raw, 'fr_FR-glados-medium.onnx'), 'rb').read()
if b'has_espeak' in data[-2000:]:
    print('métadonnées déjà présentes, rien à ajouter')
else:
    meta = {
        'model_type': 'vits',
        'comment': 'piper',
        'language': 'French',
        'voice': cfg['espeak']['voice'],
        'has_espeak': '1',
        'n_speakers': str(cfg.get('num_speakers', 1)),
        'sample_rate': str(cfg['audio']['sample_rate']),
    }
    data += b''.join(meta_entry(k, v) for k, v in meta.items())
open(os.path.join(fr, 'model.onnx'), 'wb').write(data)
with open(os.path.join(fr, 'tokens.txt'), 'w', encoding='utf-8') as f:
    for sym, ids in cfg['phoneme_id_map'].items():
        f.write(f'{sym} {ids[0]}\n')
write_manifest(fr)

# ---- données espeak partagées (celles de Kokoro, identiques)
esp = os.path.join(OUT, 'espeak')
if not os.path.isdir(os.path.join(esp, 'espeak-ng-data')):
    shutil.copytree(os.path.join(V, 'kokoro/espeak-ng-data'), os.path.join(esp, 'espeak-ng-data'))
write_manifest(esp)
print('OK :', sorted(os.listdir(OUT)))
