# The compiler in use, with newer sources (D-155): for a change that needs no
# other tools or packages. build.sh chooses between this and the whole image.
FROM banglalab-compile:live
USER root
WORKDIR /app
COPY apps/compile-worker apps/compile-worker
COPY packages/board-emulators/package.json packages/board-emulators/
COPY spikes/esp32-api/include spikes/esp32-api/include
COPY spikes/esp32-api/src spikes/esp32-api/src
COPY spikes/esp32-api/wasm/entry.cpp spikes/esp32-api/wasm/entry.cpp
COPY third_party third_party
RUN rm -rf /cache/* && cd apps/compile-worker \
 && COMPILE_CACHE_DIR=/cache node --import tsx scripts/warm-cache.ts && chown -R worker /cache
USER worker
WORKDIR /app/apps/compile-worker
