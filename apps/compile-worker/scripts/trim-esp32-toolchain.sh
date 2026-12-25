#!/bin/sh
# Copies the parts of the ESP32 toolchain (scripts/fetch-esp32-toolchain.sh)
# that building firmware for the plain ESP32 uses: about a sixth of its
# 1.6 GB, so that it fits on the lab's small server (D-155).
#
#   trim-esp32-toolchain.sh <packages folder> <folder to make>
#
# Left out: other chips and variants, a second C library, link-time
# optimisation, the debugging tools, and esptool's tools for a board's keys.
set -eu
from="$1"
to="$2"
gcc=toolchain-xtensa-esp-elf
target=xtensa-esp-elf
# The variant the core's own flags ask for (gcc -print-multi-directory).
variant=esp32/psram/no-rtti

mkdir -p "$to/$gcc/bin" "$to/$gcc/$target/lib" "$to/$gcc/lib/gcc/$target" "$to/$gcc/libexec/gcc/$target"
for tool in xtensa-esp32-elf-gcc xtensa-esp32-elf-g++ xtensa-esp32-elf-gcc-ar \
  $target-gcc $target-g++ $target-gcc-ar $target-ar $target-as $target-ld $target-ld.bfd; do
  cp -a "$from/$gcc/bin/$tool" "$to/$gcc/bin/"
done
cp -a "$from/$gcc/$target/bin" "$from/$gcc/$target/include" "$from/$gcc/$target/sys-include" "$to/$gcc/$target/"
mkdir -p "$to/$gcc/$target/lib/$variant"
cp -a "$from/$gcc/$target/lib/$variant/." "$to/$gcc/$target/lib/$variant/"
find "$from/$gcc/$target/lib" -maxdepth 1 -type f ! -name '*.a' -exec cp -a {} "$to/$gcc/$target/lib/" \;
[ -d "$from/$gcc/$target/lib/ldscripts" ] && cp -a "$from/$gcc/$target/lib/ldscripts" "$to/$gcc/$target/lib/"
version=$(ls "$from/$gcc/lib/gcc/$target")
library="lib/gcc/$target/$version"
mkdir -p "$to/$gcc/$library/$variant"
cp -a "$from/$gcc/$library/$variant/." "$to/$gcc/$library/$variant/"
cp -a "$from/$gcc/$library/include" "$from/$gcc/$library/include-fixed" "$to/$gcc/$library/"
[ -d "$from/$gcc/lib/dynconfig" ] && cp -a "$from/$gcc/lib/dynconfig" "$to/$gcc/lib/"
find "$from/$gcc/lib" -maxdepth 1 \( -type f -o -type l \) -exec cp -a {} "$to/$gcc/lib/" \;
mkdir -p "$to/$gcc/libexec/gcc/$target/$version"
for tool in cc1 cc1plus collect2 lto-wrapper liblto_plugin.so; do
  cp -a "$from/$gcc/libexec/gcc/$target/$version/$tool" "$to/$gcc/libexec/gcc/$target/$version/"
done

mkdir -p "$to/framework-arduinoespressif32-esp32-libs"
cp -a "$from/framework-arduinoespressif32-esp32-libs/." "$to/framework-arduinoespressif32-esp32-libs/"
mkdir -p "$to/framework-arduinoespressif32/tools" "$to/tool-esptool"
cp -a "$from/framework-arduinoespressif32/tools/gen_esp32part.py" "$to/framework-arduinoespressif32/tools/"
cp -a "$from/tool-esptool/esptool" "$to/tool-esptool/"
find "$to" -type f -perm -u+x -exec sh -c 'for f; do strip --strip-unneeded "$f" 2>/dev/null || true; done' _ {} +
chmod -R a+rX "$to"
du -sh "$to" | cut -f1
