# Older engines for older demos

A demo replays only on the engine version that recorded it (protocol number in the file name, `*.55.hwd`).
These scripts build older releases to WebAssembly the same way as 1.0.0, each in its own build folder.

| protocol | release  | git commit of `../hw` | build folder | script | checked |
|---------:|----------|-----------------------|--------------|--------|---------|
| 55 | 0.9.24.1 | `4df07513e` | `wasm/build55` | `p55.py` | 70 of 70 demos replay to the end, no desync |
| 53 | 0.9.23   | `4fea0c071` | `wasm/build53` | `p53.py` | 90 of 90 demos replay to the end, no desync |
| 51 | 0.9.22   | `9713745c6` | `wasm/build51` | `p51.py` | 191 of 195 replay to the end, no desync; 4 stop with "queue error" |

Each is the exact build the demos name (`…_13337-bb074fa5c532.55.hwd`: Mercurial revision and hash).
Mercurial hashes are not in the git mirror, but every tag left a commit "Added tag … for changeset
<hash>", whose parent is that changeset: 0.9.23 is `8610462e3d33`, 0.9.22 `9621fdcad965` (the
tag was moved later; git's `0.9.22-release` has the same engine and data). 0.9.24.1's demos name
`bb074fa5c532`, which no tag names; `4df07513e` is the last change before the final 0.9.24.1 tag,
with no engine or data change after it.

The 1.0.0 pas2c (`wasm/build/bin/pas2c`) converts the older sources; the old ones no longer build with
today's GHC. `pNN.py` resets the tree, gives it the 1.0.0 pas2c runtime (`common.py`) and makes the edits
the converter needs: renames, string types, missing helpers, the way 1.0.0 itself was later changed.
None of them changes the simulation, except the original developers' own fix for queued messages
in 0.9.23 (see `p53.py`), without which replays stopped with "queue error" or "Desync".
`pNN_adapt.py` says how `wasm/patch-engine.py`'s edits look in that version.

Build and install one (needs the 1.0.0 build in `wasm/build`, and `wasm/build55/hw` or
`wasm/build53/hw` is cloned from `../hw` if missing):

    wasm/legacy/build.sh 55      # or 53, 51

It runs `pNN.py`, `apply-player-patches.py --adapt pNN_adapt.py`, `convert.sh` and the WebAssembly
build, copies the engine to `demo/engine/vNN/` and writes the data overlay `demo/data/vNN/` with
`pack-overlay.py`: the release's own files that differ from the 1.0.0 pack, and the 1.0.0 files the
release did not have, marked as taken away. Sounds, music and shaders come from 1.0.0 (the shaders
are 0.9.24's with a WebGL fix).

What only the browser needs (no effect on the simulation): the mouse no longer moves the camera
(these releases put the pointer back in the middle of the screen, which a browser cannot do, so the
camera ran off the map; the page moves it), the map bounds `leftX`, `rightX` … as LongInt like
1.0.0, no texture priority (WebGL refuses it) and, in 0.9.23 and 0.9.22, the shader attribute slots
0.9.24 sets. 0.9.22 also needed what its desktop game took from SDL 1.2 (a GL context, key state,
window icon) done the SDL 2 way, and `SDL_GL_SwapWindow` declared as it is (the linker put a trap
in place of a call with the wrong type).

Sync check: these versions compare a checksum of all gears at every turn end with the one the demo
recorded and print "Desync detected" when they differ (a demo with one checksum altered shows it).
