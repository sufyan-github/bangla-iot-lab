# PubSubClient

These files are **not** part of the Apache-2.0 code of this project. They are
unmodified copies of the PubSubClient library for MQTT (Copyright 2008-2020 Nicholas
O'Leary), from the release the Arduino library manager
gives (its SHA-256 checked against the library index on 26 December 2026),
under the MIT licence (`LICENSE.txt`).

| Files | Upstream | Release |
| ----- | -------- | ------- |
| the library's `src` folder, `LICENSE.txt`, `library.properties` | https://github.com/knolleary/pubsubclient | 2.8.0 |

The lab builds it only into firmware for a real ESP32, and for the chip
emulator (D-155). The lab's own model of the board has its own implementation of the
same functions, and uses none
of this code.
