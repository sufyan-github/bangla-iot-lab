# TinyGPSPlus

These files are **not** part of the Apache-2.0 code of this project. They are
unmodified copies of the TinyGPSPlus library (Copyright 2008-2013 Mikal Hart), from the release the Arduino library manager
gives (its SHA-256 checked against the library index on 26 December 2026),
under the LGPL 2.1 or later. The notice stands in `TinyGPS++.h` and
`TinyGPS++.cpp`; the full text is in
[`LICENSES/LGPL-2.1.txt`](../../LICENSES/LGPL-2.1.txt).

| Files | Upstream | Release |
| ----- | -------- | ------- |
| the library's `src` folder, `library.properties` | https://github.com/mikalhart/TinyGPSPlus | 1.0.3 |

The lab builds it only into firmware for a real ESP32, and for the chip
emulator (D-155). The lab's own model of the board has its own implementation of the
same functions, and uses none
of this code.
