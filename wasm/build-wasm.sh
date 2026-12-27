#!/bin/bash
# Step 2: compile converted engine + runtime libs with Emscripten. Runs inside the container.
# The engine's C calls fpcrtl_glShaderSource without a declaration; only there it is mapped to the GL call
# (rtl/misc.c defines the wrapper itself and must not see the mapping).
set -e
B=${B:-/wasm/build}; HW=$B/hw; C=$B/c; O=$B/obj; OPT=${OPT:--O3}
mkdir -p $O/engine $O/rtl $O/lua $O/physfs $O/physlayer $B/out

if [ ! -d $B/physfs ]; then
  curl -sL https://github.com/icculus/physfs/archive/refs/tags/release-3.2.0.tar.gz | tar xz -C $B
  mv $B/physfs-release-3.2.0 $B/physfs
fi

PORTS="-sUSE_SDL=2 -sUSE_SDL_IMAGE=2 -sSDL2_IMAGE_FORMATS=[png] -sUSE_SDL_TTF=2 -sUSE_SDL_MIXER=2 -sSDL2_MIXER_FORMATS=[ogg] -sUSE_SDL_NET=2"
INC="-I$HW/project_files/hwc/rtl -I$HW/misc/liblua -I$HW/misc/libphyslayer -I$B/physfs/src -I$C -I/wasm/shim"
CF="$OPT -g1 $PORTS $INC -DPAS2C -DLUA_USE_POSIX -Wno-everything -Werror=implicit-function-declaration"

cc() { # dir src
  local o="$O/$1/$(basename "$2" .c).o"
  if [ ! -f "$o" ] || [ "$2" -nt "$o" ]; then
    emcc $CF $3 -c "$2" -o "$o" 2> "$o.log" || { echo "FAIL $2"; head -40 "$o.log"; return 1; }
  fi
}
export -f cc; export O CF
fail=0
ls $C/*.c                         | xargs -P 12 -I{} bash -c 'cc engine {} -Dfpcrtl_glShaderSource=glShaderSource' || fail=1
ls $HW/project_files/hwc/rtl/*.c  | xargs -P 12 -I{} bash -c 'cc rtl {}' || fail=1
ls $HW/misc/liblua/*.c | grep -v '/print.c\|/lua.c\|/luac.c' | xargs -P 12 -I{} bash -c 'cc lua {}' || fail=1
ls $B/physfs/src/*.c              | xargs -P 12 -I{} bash -c 'cc physfs {}' || fail=1
ls $HW/misc/libphyslayer/*.c      | xargs -P 12 -I{} bash -c 'cc physlayer {} "-UPAS2C -UEMSCRIPTEN"' || fail=1
[ -f /wasm/shim/shim.c ] && { cc engine /wasm/shim/shim.c || fail=1; }
[ $fail = 0 ] || { echo "compile failed"; exit 1; }
[ "$1" = compile ] && exit 0

emcc $OPT -g1 --profiling-funcs $PORTS $O/*/*.o -o $B/out/hwengine.js \
  -sALLOW_MEMORY_GROWTH=1 -sINITIAL_MEMORY=268435456 -sSTACK_SIZE=8388608 \
  -sFULL_ES2=1 -sMAX_WEBGL_VERSION=1 \
  -sMODULARIZE=1 -sEXPORT_NAME=createHWEngine -sENVIRONMENT=web,worker,node \
  -sEXPORTED_RUNTIME_METHODS=ENV,JSEvents,GL,FS,callMain,ccall,cwrap,HEAPU8,UTF8ToString \
  -sEXPORTED_FUNCTIONS=_main,_malloc,_free,_sbrk,_hwengine_HW_Frame,_hwengine_HW_Advance,_hwengine_HW_GameTicks,_hwengine_HW_GameState,_hwengine_HW_HogHealth,_hwengine_HW_LandPreview,_hwengine_HW_Pan,_hwengine_HW_Zoom,_hwengine_HW_SetVolume,_hwengine_HW_Restored,_hwengine_HW_TeamTags,_hwengine_HW_Camera,_hwengine_HW_ChatHistory,_hwengine_HW_TakeOver,_hwengine_HW_Command,_hwengine_HW_AmmoCount,_hwengine_HW_Mouse,_hw_headless $LDEXTRA \
  -sFORCE_FILESYSTEM=1 -sEXIT_RUNTIME=0 -sINVOKE_RUN=0 -lidbfs.js -lnodefs.js
ls -la $B/out
# install into the web page
mkdir -p /wasm/../demo/engine 2>/dev/null || true
