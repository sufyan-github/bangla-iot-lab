# OneWire

These files are **not** part of the Apache-2.0 code of this project. They are
unmodified copies of the OneWire library, as the Arduino library manager gives
it, under the MIT licence. Its notices stand in `OneWire.cpp` and are repeated
in `LICENSE.txt`.

| File | Upstream | Release |
| ---- | -------- | ------- |
| `OneWire.cpp`, `OneWire.h`, `util/`, `library.properties` | https://github.com/PaulStoffregen/OneWire | 2.3.8 |

The lab builds it only into firmware for a real ESP32 (D-155), where
DallasTemperature needs it. The lab's own model of the board has its own
implementation of the same functions, and uses none of this code.
