# Older engines for older demos

A demo replays only on the engine version that recorded it (protocol number in the file name, `*.55.hwd`).
These scripts build older releases to WebAssembly the same way as 1.0.0, each in its own build folder.

| protocol | release  | git commit of `../hw` | build folder | script | checked |
|---------:|----------|-----------------------|--------------|--------|---------|
| 55 | 0.9.24.1 | `4df07513e` | `wasm/build55` | `p55.py` | 70 of 70 demos replay to the end, no desync |
| 53 | 0.9.23   | `4fea0c071` | `wasm/build53` | `p53.py` | 90 of 90 demos replay to the end, no desync |

The 1.0.0 pas2c (`wasm/build/bin/pas2c`) converts the older sources; the old ones no longer build with
today's GHC. `pNN.py` resets the tree, gives it the 1.0.0 pas2c runtime (`common.py`) and makes the edits
the converter needs: renames, string types, missing helpers, the way 1.0.0 itself was later changed.
None of them changes the simulation, except the original developers' own fix for queued messages
in 0.9.23 (see `p53.py`), without which replays stopped with "queue error" or "Desync".
`pNN_adapt.py` says how `wasm/patch-engine.py`'s edits look in that version.

Build 0.9.24.1 (likewise 53 with `4fea0c071`, `0.9.23 12836 8610462e3d33`):

    git clone --shared ../hw wasm/build55/hw && git -C wasm/build55/hw checkout 4df07513e
    mkdir -p wasm/build55/bin && cp wasm/build/bin/pas2c wasm/build55/bin/
    python3 wasm/legacy/p55.py wasm/build55/hw wasm/build/hw
    python3 wasm/legacy/apply-player-patches.py wasm/build55/hw --adapt wasm/legacy/p55_adapt.py
    wasm/legacy/convert.sh build55 55 0.9.24.1 13337 bb074fa5c532
    podman run ... -e B=/wasm/build55 localhost/webgewars-toolchain bash /wasm/build-wasm.sh   # as run.sh, plus B

Data: the release's own `share/hedgewars/Data` (0.9.23 with 0.9.24's `Shaders/`, for the additive tint).

Sync check: these versions compare a checksum of all gears at every turn end with the one the demo
recorded and print "Desync detected" when they differ (a demo with one checksum altered shows it).
