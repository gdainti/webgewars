"""Shared by legacy/pNN.py: reset an older engine tree and give it the 1.0.0 pas2c runtime.

The 1.0.0 pas2c converts the older sources; it expects its own runtime declarations (pas2cSystem.pas,
pas2cRedo.pas) and C runtime (project_files/hwc/rtl). None of these hold game logic."""
import os, shutil, subprocess, sys

def prepare(HW, NEW):
    subprocess.check_call(['git', '-C', HW, 'checkout', '-q', '--', 'hedgewars', 'project_files/hwc/rtl'])
    P = os.path.join(HW, 'hedgewars')
    for f in ('pas2cSystem.pas', 'pas2cRedo.pas'):
        shutil.copy(os.path.join(NEW, 'hedgewars', f), os.path.join(P, f))
    rtl = os.path.join(HW, 'project_files/hwc/rtl')
    shutil.rmtree(rtl)
    shutil.copytree(os.path.join(NEW, 'project_files/hwc/rtl'), rtl)
    return P

def patcher(P, lenient=False):
    def patch(name, edits):
        path = os.path.join(P, name)
        s = open(path, encoding='latin-1').read()
        for old, new, *cnt in edits:
            n = s.count(old)
            want = cnt[0] if cnt else 1
            if n != want:
                if not lenient: sys.exit(f'{name}: expected {want} match(es), found {n} for:\n{old}')
                print(f'--- {name}: want {want}, found {n}\n{old[:200]}\n'); continue
            s = s.replace(old, new)
        open(path, 'w', encoding='latin-1').write(s)
    return patch
