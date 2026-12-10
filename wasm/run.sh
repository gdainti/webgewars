#!/bin/sh
# Run a command inside the toolchain container; wasm/ is mounted at /wasm.
here="$(cd "$(dirname "$0")" && pwd)"
exec podman run --rm --security-opt label=disable --userns=keep-id \
  -v "$here:/wasm" -w /wasm/build -e HOME=/wasm/build/.home \
  -e EM_CACHE=/wasm/build/.emcache \
  localhost/webgewars-toolchain "$@"
