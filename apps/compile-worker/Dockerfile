# Compile worker image, for Docker here and Cloudflare Containers (D-124). It
# holds the toolchains and nothing else, runs as an unprivileged user, and is
# never given secrets. Each job runs in a bubblewrap sandbox when the host
# allows one (COMPILE_SANDBOX=auto); where it does not, the container itself is
# the boundary, and must be started with the restrictions shown in
# infra/docker/compose.dev.yml.
#
# Debian 13 (trixie), for a clang new enough to build the ESP32 board library
# for WebAssembly (bookworm's clang 14 is not).
FROM node:22-trixie-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      gcc-avr avr-libc binutils-avr git ca-certificates bubblewrap \
 && rm -rf /var/lib/apt/lists/* \
 && corepack enable

# For ESP32 sketches: clang for WebAssembly, its C and C++ libraries, and
# binaryen. Without them the worker still starts, serves the UNO, and reports
# "esp32": "unavailable" on /health.
RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      clang-19 lld-19 wasi-libc libc++-19-dev-wasm32 libc++abi-19-dev-wasm32 \
      libclang-rt-19-dev-wasm32 binaryen \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/compile-worker/package.json apps/compile-worker/
COPY packages/board-emulators/package.json packages/board-emulators/
RUN pnpm install --frozen-lockfile --filter @banglalab/compile-worker --prod

COPY apps/compile-worker apps/compile-worker
# The ESP32 board library the sketches are built against.
COPY spikes/esp32-api/include spikes/esp32-api/include
COPY spikes/esp32-api/src spikes/esp32-api/src
COPY spikes/esp32-api/wasm/entry.cpp spikes/esp32-api/wasm/entry.cpp
# Other people's libraries built into sketches for both boards, with their licences.
COPY third_party third_party
# Pinned Arduino core; the script verifies the commit it fetched.
RUN bash apps/compile-worker/scripts/fetch-arduino-core.sh

# The Arduino core and the ESP32 board library, built now rather than at every start.
RUN cd apps/compile-worker && COMPILE_CACHE_DIR=/cache node --import tsx scripts/warm-cache.ts
RUN useradd --system --no-create-home worker && chown -R worker /cache
USER worker
ENV NODE_ENV=production COMPILE_SANDBOX=auto COMPILE_WORKER_HOST=0.0.0.0 COMPILE_CACHE_DIR=/cache
EXPOSE 4100
WORKDIR /app/apps/compile-worker
CMD ["node", "--import", "tsx", "src/main.ts"]
