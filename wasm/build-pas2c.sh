#!/bin/sh
# Step 1: build pas2c and convert the Pascal engine to C. Runs inside the container.
set -e
export LANG=C.UTF-8 LC_ALL=C.UTF-8
B=${B:-/wasm/build}; HW=$B/hw; OUT=$B/c
mkdir -p $B/pas2c-obj $OUT $B/bin
[ -x $B/bin/pas2c ] || ghc --make $HW/tools/pas2c/Main.hs -i$HW/tools/pas2c/ -O1 \
    -o $B/bin/pas2c -odir $B/pas2c-obj -hidir $B/pas2c-obj
sed -e "s/\${HEDGEWARS_PROTO_VER}/${PROTO:-59}/" -e "s/\${HEDGEWARS_VERSION}/${HWVER:-1.0.0}/" \
    -e "s/\${HEDGEWARS_REVISION}/${HWREV:-15451}/" -e "s/\${HEDGEWARS_HASH}/${HWHASH:-3102d95a870e}/" \
    -e 's|${HEDGEWARS_FULL_DATADIR}/Data|/Data|' \
    -e 's/${FONTS_DIRS_ARRAY}/array [0..1] of PChar = (nil, nil);/' \
    $HW/hedgewars/config.inc.in > $OUT/config.inc
cd $OUT
$B/bin/pas2c -n hwengine -i $HW/hedgewars -o $OUT -a $OUT \
    -d ENDIAN_LITTLE -d WEBGL -d HWLIBRARY -d GL2 "$@"
