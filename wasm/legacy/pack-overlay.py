#!/usr/bin/env python3
"""Pack an older release's game data as an overlay on the 1.0.0 pack (demo/data/hwdata).

usage: pack-overlay.py <outdir> <base pack dir> <DataDir> [<extra DataDir overlay> ...]
Writes <outdir>/hwdata.{bin,json} with every file of the older data (later directories override
earlier ones) that the 1.0.0 pack does not have byte for byte, and, as [path, -1, 0], every file of
the 1.0.0 pack the older data does not have: the engine looks for some files and does otherwise when
they are there (a theme object's _mask.png changes where objects go, and the map then differs).
Sounds, music and shaders are not packed: the 1.0.0 ones are used (the shaders are the same as
0.9.24's but for a WebGL fix, wasm/build/shaders-overlay; 0.9.23's tint-add is patched to use them). The page and the server mount the 1.0.0
pack first and this one over it, which leaves exactly the older data.
"""
import hashlib, json, os, sys
out, base, roots = sys.argv[1], sys.argv[2], sys.argv[3:]
KEEP = ('Sounds', 'Music', 'Shaders')
index = json.load(open(os.path.join(base, 'hwdata.json')))
blob = open(os.path.join(base, 'hwdata.bin'), 'rb').read()
have = {p: hashlib.sha1(blob[o:o + n]).digest() for p, o, n in index}
files = {}
for root in roots:
    for d, dirs, names in os.walk(root):
        rel = os.path.relpath(d, root)
        if rel.split(os.sep)[0] in KEEP:
            continue
        for n in names:
            if n == 'CMakeLists.txt':
                continue
            files[os.path.normpath(os.path.join(rel, n)).replace(os.sep, '/')] = os.path.join(d, n)
os.makedirs(out, exist_ok=True)
idx, off, same = [], 0, 0
with open(os.path.join(out, 'hwdata.bin'), 'wb') as f:
    for rel in sorted(files):
        b = open(files[rel], 'rb').read()
        if have.get(rel) == hashlib.sha1(b).digest():
            same += 1
            continue
        f.write(b)
        idx.append([rel, off, len(b)])
        off += len(b)
gone = sorted(p for p in set(have) - set(files) if p.split('/')[0] not in KEEP)
idx += [[rel, -1, 0] for rel in gone]
json.dump(idx, open(os.path.join(out, 'hwdata.json'), 'w'), separators=(',', ':'))
print(f'{len(idx) - len(gone)} files, {off/1e6:.1f} MB ({same} the same as 1.0.0), {len(gone)} 1.0.0 files taken away')
