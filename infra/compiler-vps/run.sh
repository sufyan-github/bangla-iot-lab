#!/usr/bin/env bash
# Starts the compiler from the image last brought over, in place of the one
# running (D-154). It starts again by itself after a restart of the server.
#
# One sketch is compiled at a time, so two students' code never meets; the
# rest wait their turn. The container can write only its cache and /tmp, has
# no rights on the server, and gets no secret.
set -euo pipefail
docker rm -f banglalab-compiler >/dev/null 2>&1 || true
# The libraries built into the image change with it, so its cache starts afresh.
docker volume rm banglalab-cache >/dev/null 2>&1 || true
docker run -d --name banglalab-compiler --restart unless-stopped \
  -p 127.0.0.1:4100:4100 \
  --read-only --tmpfs /tmp:size=64m -v banglalab-cache:/cache \
  --cap-drop ALL --security-opt no-new-privileges:true --pids-limit 128 \
  --memory 320m --memory-swap 1g \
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
