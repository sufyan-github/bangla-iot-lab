#!/usr/bin/env bash
# Starts the compiler from the image last built, in place of the one
# running (D-154). It starts again by itself after a restart of the server.
#
# One sketch is compiled at a time, so two students' code never meets; the
# rest wait their turn. The container can write only its cache and /tmp, has
# no rights on the server, and gets no secret. Programs may run from its /tmp, as
# Espressif's image tool unpacks itself there; a sketch is compiled, never run.
#
#   banglalab-compiler        starts the one in use again
#   banglalab-compiler next   puts the image just built to use; the one before is kept as
#                             banglalab-compile:before, for going back
set -euo pipefail
if [ "${1:-}" = next ]; then
  docker image inspect banglalab-compile:next >/dev/null
  docker tag banglalab-compile:live banglalab-compile:before 2>/dev/null || true
  docker tag banglalab-compile:next banglalab-compile:live
  docker rmi banglalab-compile:next >/dev/null
fi
docker rm -f banglalab-compiler >/dev/null 2>&1 || true
# The libraries built into the image change with it, so its cache starts afresh.
docker volume rm banglalab-cache >/dev/null 2>&1 || true
docker run -d --name banglalab-compiler --restart unless-stopped \
  -p 127.0.0.1:4100:4100 \
  --read-only --tmpfs /tmp:size=96m,exec -v banglalab-cache:/cache \
  --cap-drop ALL --security-opt no-new-privileges:true --pids-limit 128 \
  --memory 340m --memory-swap 1g \
  --log-opt max-size=5m --log-opt max-file=2 \
  -e COMPILE_SANDBOX=container -e COMPILE_MAX_CONCURRENT=1 -e COMPILE_TIMEOUT_MS=20000 \
  -e LOG_LEVEL=warn \
  banglalab-compile:live >/dev/null
for _ in $(seq 60); do
  if curl -fs http://127.0.0.1:4100/health; then echo; exit 0; fi
  sleep 1
done
docker logs --tail 20 banglalab-compiler
exit 1
