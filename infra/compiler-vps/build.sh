#!/usr/bin/env bash
# Builds the compiler's image on its server from the source sent to
# /root/lab-src (docs/deploy-compiler.md), beside the one in use. The server's
# disk is small: it stops itself rather than fill it (D-155).
#
#   build.sh   makes banglalab-compile:next; `banglalab-compiler next` then puts it to use
#
# When only sources changed, they are put on top of the image in use, in some
# minutes. When its Dockerfile, the packages or the ESP32 toolchain's scripts
# changed, the whole image is built again.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd /root/lab-src
live=banglalab-compile:live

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

# The image carries the files it was made by, all but the workspace's own from /app.
same() { docker run --rm --entrypoint cat "$live" "/app/$1" 2>/dev/null | cmp -s - "$1"; }
sources_only=yes
for file in apps/compile-worker/Dockerfile apps/compile-worker/package.json pnpm-lock.yaml \
  apps/compile-worker/scripts/fetch-esp32-toolchain.sh \
  apps/compile-worker/scripts/trim-esp32-toolchain.sh; do
  same "$file" || { echo "changed: $file"; sources_only=no; }
done

if [ "$sources_only" = yes ]; then
  echo "only sources changed: building on the image in use"
  guarded docker build -f "$here/update.Dockerfile" -t banglalab-compile:next .
else
  echo "building the whole image"
  guarded docker build -f apps/compile-worker/Dockerfile -t banglalab-compile:next .
fi
