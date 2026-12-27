#!/bin/sh
# usage: legacy/convert.sh <build dir name> <proto> <version> <rev> <hash> [extra pas2c args, e.g. -d SDL2]
here="$(cd "$(dirname "$0")/.." && pwd)"
dir=$1 proto=$2 ver=$3 rev=$4 hash=$5; shift 5
rm -f "$here/$dir"/c/*.c "$here/$dir"/c/*.h  # no stale units from an earlier run
timeout 900 podman run --rm --security-opt label=disable --userns=keep-id -v "$here:/wasm" -w /wasm/$dir \
  -e HOME=/wasm/build/.home -e EM_CACHE=/wasm/build/.emcache -e B=/wasm/$dir -e PROTO=$proto -e HWVER=$ver -e HWREV=$rev -e HWHASH=$hash \
  localhost/webgewars-toolchain sh /wasm/build-pas2c.sh "$@" > "$here/$dir/pas2c.log" 2>&1
rc=$?; echo rc=$rc; grep -B1 -A3 "^pas2c:" "$here/$dir/pas2c.log" | head -12; grep "^Rendering" "$here/$dir/pas2c.log" | tail -1
exit $rc
