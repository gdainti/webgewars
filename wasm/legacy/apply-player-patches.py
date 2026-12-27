#!/usr/bin/env python3
"""Apply wasm/patch-engine.py to an older engine tree that legacy/pNN.py already prepared.
usage: apply-player-patches.py <hw> [--adapt legacy/pNN_adapt.py] [--lenient]
No reset (that would undo pNN.py). An edit that does not match fails the run, or is listed with --lenient."""
import os, sys
HW = sys.argv[1]; lenient = '--lenient' in sys.argv
P = os.path.join(HW, 'hedgewars')
failed = []
ADAPT = {}
if '--adapt' in sys.argv:
    ns = {}; exec(open(sys.argv[sys.argv.index('--adapt') + 1]).read(), ns); ADAPT = ns['ADAPT']
def patch(name, edits):
    path = os.path.join(P, name)
    s = open(path, encoding='latin-1').read()
    for old, new, *cnt in edits:
        want = cnt[0] if cnt else 1
        if old in ADAPT:
            if ADAPT[old] is None: continue
            old, new, want = ADAPT[old]
        n = s.count(old)
        if n != want:
            if not lenient: sys.exit(f'{name}: expected {want} match(es), found {n} for:\n{old}')
            failed.append((name, want, n, old)); continue
        s = s.replace(old, new)
    open(path, 'w', encoding='latin-1').write(s)
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'patch-engine.py')).read()
body = src[src.index('\n# ---'):]
exec(compile(body, 'patch-engine.py', 'exec'), {'patch': patch, 'os': os, 'sys': sys, 'P': P, 'HW': HW, '__name__': 'patches'})
for name, want, n, old in failed:
    print(f'--- {name}: want {want}, found {n}\n{old}\n')
print(len(failed), 'failed')
