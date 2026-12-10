#!/usr/bin/env python3
"""Pack the game's Data directory into one blob + index for the web player.

usage: pack-data.py <outdir> <DataDir> [<extra DataDir overlay> ...]
Later directories override earlier ones. Writes three packs so audio is only fetched when wanted:
  hwdata   everything except Music and Sounds
  hwsounds Sounds (effects and voices)
  hwmusic  Music
"""
import json, os, sys
out, roots = sys.argv[1], sys.argv[2:]
AUDIO = {'Sounds': 'hwsounds', 'Music': 'hwmusic'}
packs = {'hwdata': {}, 'hwsounds': {}, 'hwmusic': {}}
for root in roots:
    for d, dirs, names in os.walk(root):
        rel = os.path.relpath(d, root)
        top = rel.split(os.sep)[0]
        for n in names:
            packs[AUDIO.get(top, 'hwdata')][os.path.normpath(os.path.join(rel, n))] = os.path.join(d, n)
os.makedirs(out, exist_ok=True)
for name, files in packs.items():
    index, off = [], 0
    with open(os.path.join(out, name + '.bin'), 'wb') as blob:
        for rel in sorted(files):
            b = open(files[rel], 'rb').read()
            blob.write(b)
            index.append([rel.replace(os.sep, '/'), off, len(b)])
            off += len(b)
    json.dump(index, open(os.path.join(out, name + '.json'), 'w'), separators=(',', ':'))
    print(f'{name}: {len(index)} files, {off/1e6:.1f} MB')
