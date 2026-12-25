# DFRobotDFPlayerMini

These files are **not** part of the Apache-2.0 code of this project. They are
unmodified copies of DFRobot's DFPlayer Mini library (Copyright 2016 DFRobot, written by
Angelo Qiao), from the release the Arduino library manager
gives (its SHA-256 checked against the library index on 26 December 2026),
under the GNU Lesser General Public License. The library names no version of
it, so any may be used; the lab goes by 2.1, whose text is in
[`LICENSES/LGPL-2.1.txt`](../../LICENSES/LGPL-2.1.txt).

| Files | Upstream | Release |
| ----- | -------- | ------- |
| `DFRobotDFPlayerMini.cpp`, `DFRobotDFPlayerMini.h`, `library.properties` | https://github.com/DFRobot/DFRobotDFPlayerMini | 1.0.6 |

The lab builds it only into firmware for a real ESP32, and for the chip
emulator (D-155). The lab's own model of the board has its own implementation of the
same functions, and uses none
of this code.
