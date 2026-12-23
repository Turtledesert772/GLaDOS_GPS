#!/usr/bin/env python3
"""Génère les icônes Android (classiques, rondes et adaptatives) depuis une image carrée.
Usage : make_icon.py image.png dossier_res   (ex. .../android/app/src/main/res)"""
import os, sys
from PIL import Image, ImageDraw

src, res = sys.argv[1], sys.argv[2]
img = Image.open(src).convert('RGB')
BG = '#050507'  # noir de l'image : fond des icônes adaptatives
DENS = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

for name, k in DENS.items():
    d = os.path.join(res, f'mipmap-{name}')
    os.makedirs(d, exist_ok=True)
    # Icône classique (48 dp) : l'image entière
    s = int(48 * k)
    img.resize((s, s), Image.LANCZOS).save(os.path.join(d, 'ic_launcher.png'))
    # Icône ronde : même image, découpée en disque
    big = img.resize((s * 4, s * 4), Image.LANCZOS)
    mask = Image.new('L', (s * 4, s * 4), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, s * 4 - 1, s * 4 - 1), fill=255)
    rnd = Image.new('RGBA', (s * 4, s * 4), (0, 0, 0, 0))
    rnd.paste(big, (0, 0), mask)
    rnd.resize((s, s), Image.LANCZOS).save(os.path.join(d, 'ic_launcher_round.png'))
    # Adaptative : calque de 108 dp ; le masque du lanceur ne montre que le centre (~72 dp), on y place l'épingle
    f = int(108 * k)
    inner = int(f * 0.86)
    fg = Image.new('RGBA', (f, f), (0, 0, 0, 0))
    fg.paste(img.resize((inner, inner), Image.LANCZOS).convert('RGBA'), ((f - inner) // 2, (f - inner) // 2))
    fg.save(os.path.join(d, 'ic_launcher_foreground.png'))

with open(os.path.join(res, 'values', 'ic_launcher_background.xml'), 'w') as fh:
    fh.write(f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">{BG}</color>\n</resources>\n')
print('icônes générées')
