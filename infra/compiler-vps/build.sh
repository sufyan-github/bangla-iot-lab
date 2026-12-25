#!/usr/bin/env bash
# Builds the compiler's image on its server from the source sent to
# /root/lab-src (docs/deploy-compiler.md), beside the one in use, whose parts
# it builds on. The server's disk is small: it stops itself rather than fill
# it (D-155).
#
#   build.sh   makes banglalab-compile:next; `banglalab-compiler next` then puts it to use
set -uo pipefail
cd /root/lab-src
dockerfile=apps/compile-worker/Dockerfile
known=()
for image in banglalab-esp32-toolchain:live banglalab-compile:live; do
  docker image inspect "$image" >/dev/null 2>&1 && known+=(--cache-from "$image")
done
guarded() {
  "$@" &
  local job=$! free
  while kill -0 "$job" 2>/dev/null; do
    free=$(df -m --output=avail / | tail -1)
    if [ "$free" -lt 450 ]; then
      kill "$job"
      echo "stopped: only $free MB of disk left" >&2
    fi
    sleep 3
  done
  wait "$job"
}
# The toolchain's stage is kept under a name, or its 1.6 GB would be fetched each time.
guarded docker build "${known[@]}" --target esp32-toolchain -f "$dockerfile" -t banglalab-esp32-toolchain:live . &&
  guarded docker build "${known[@]}" --cache-from banglalab-esp32-toolchain:live -f "$dockerfile" -t banglalab-compile:next .
