#!/bin/sh
# Fetches the real ESP32 toolchain the compile worker builds firmware with
# (experimental, for the chip-emulator engine): the compiler, Espressif's
# precompiled ESP-IDF libraries, the partition table tool and esptool.
#
#   apps/compile-worker/scripts/fetch-esp32-toolchain.sh
#
# It uses PlatformIO to fetch the packages below, those its ESP32 platform 8.0.0
# is made with, into PlatformIO's own folder (~/.platformio/packages, about
# 1.6 GB), and not the rest of that platform: the compiler for Espressif's
# other chips alone is 3 GB. The worker reads them from there, or from
# ESP32_FIRMWARE_ROOT.
#
#   toolchain-xtensa-esp-elf                 14.2.0+20260121
#   framework-arduinoespressif32-esp32-libs  3.3.12
#   framework-arduinoespressif32             4.30312.261113 (Arduino core 3.3.12)
#   tool-esptool                             2.50400.0 (esptool 5.4.0)
#
# The Arduino core the firmware is built from is not taken from there: it is the
# copy in third_party/arduino-esp32, and a test checks the two are the same.
set -e
PIO=${PIO:-pio}
command -v "$PIO" >/dev/null 2>&1 || {
  python3 -m pip install --user --quiet "platformio==6.2.0"
  PIO="$HOME/.local/bin/pio"
}

"$PIO" pkg install --global --silent \
  --tool "platformio/toolchain-xtensa-esp-elf@14.2.0+20260121" \
  --tool "platformio/framework-arduinoespressif32-esp32-libs@3.3.12" \
  --tool "platformio/framework-arduinoespressif32@4.30312.261113" \
  --tool "platformio/tool-esptool@2.50400.0"

PACKAGES="${PLATFORMIO_CORE_DIR:-$HOME/.platformio}/packages"
for package in toolchain-xtensa-esp-elf framework-arduinoespressif32-esp32-libs framework-arduinoespressif32 tool-esptool; do
  [ -d "$PACKAGES/$package" ] || { echo "$package was not installed under $PACKAGES" >&2; exit 1; }
done
echo "ESP32 toolchain is in $PACKAGES"
