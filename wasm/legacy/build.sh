#!/bin/bash
# Build an older engine for the demo player and install it, with its data overlay.
# usage: wasm/legacy/build.sh <protocol>       (55 = 0.9.24.1, 53 = 0.9.23, 51 = 0.9.22; see README.md)
# Needs wasm/build/hw (the 1.0.0 tree) and wasm/build/bin/pas2c from the main build.
set -e
cd "$(dirname "$0")/.."
P=$1
case $P in
  55) COMMIT=4df07513e VER=0.9.24.1 REV=13337 HASH=bb074fa5c532 EXTRA= ;;
  53) COMMIT=4fea0c071 VER=0.9.23   REV=12836 HASH=8610462e3d33 EXTRA= ;;
  51) COMMIT=9713745c6 VER=0.9.22   REV=11267 HASH=9621fdcad965 EXTRA="-d SDL2" ;;
  *) echo "unknown protocol $P"; exit 1 ;;
esac
B=build$P
[ -d $B/hw ] || { git clone -q --shared ../../hw $B/hw; git -C $B/hw checkout -q $COMMIT; }
mkdir -p $B/bin; cp -n build/bin/pas2c $B/bin/ || true
python3 legacy/p$P.py $B/hw build/hw
python3 legacy/apply-player-patches.py $B/hw --adapt legacy/p${P}_adapt.py
legacy/convert.sh $B $P $VER $REV $HASH $EXTRA
podman run --rm --security-opt label=disable --userns=keep-id -v "$PWD:/wasm" -w /wasm/$B \
  -e HOME=/wasm/build/.home -e EM_CACHE=/wasm/build/.emcache -e B=/wasm/$B \
  localhost/webgewars-toolchain bash /wasm/build-wasm.sh > $B/wasm.log 2>&1 || { grep error $B/wasm.log | head; exit 1; }
mkdir -p ../demo/engine/v$P
cp $B/out/hwengine.js $B/out/hwengine.wasm ../demo/engine/v$P/
cp ../demo/engine/package.json ../demo/engine/v$P/
python3 legacy/pack-overlay.py ../demo/data/v$P ../demo/data $B/hw/share/hedgewars/Data
echo "installed protocol $P ($VER)"
