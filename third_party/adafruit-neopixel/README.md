# Adafruit NeoPixel

These files are **not** part of the Apache-2.0 code of this project. They are
unmodified copies of Adafruit's NeoPixel library (written by Phil "Paint Your Dragon" Burgess and
others), from the release the Arduino library manager
gives (its SHA-256 checked against the library index on 26 December 2026),
under the LGPL 3 or later (`COPYING`), which adds to the GPL 3, whose text is in
[`LICENSES/GPL-3.0.txt`](../../LICENSES/GPL-3.0.txt). `esp.c` has parts by
Espressif under Apache-2.0.

| Files | Upstream | Release |
| ----- | -------- | ------- |
| `Adafruit_NeoPixel.cpp`, `Adafruit_NeoPixel.h`, `esp.c`, `COPYING`, `library.properties` | https://github.com/adafruit/Adafruit_NeoPixel | 1.16.0 |

The lab builds it only into firmware for a real ESP32, and for the chip
emulator (D-155). The lab's own model of the board has its own implementation of the
same functions, and uses none
of this code.

Only the files the ESP32 needs are copied; those for other chips are left out.
