/**
 * Builds the Arduino core and the ESP32 board library into the cache, so a
 * worker starting from this image is ready at once (D-124). Run while the
 * image is built: on Cloudflare a container starts afresh after sleeping, and
 * building these at start-up took about half a minute.
 *
 * They are the lab's own sources, not a student's, so they are built without
 * a sandbox; the cache keys do not depend on it.
 */
import { Compiler } from '../src/compiler';
import { loadConfig } from '../src/config';
import { detectToolchain } from '../src/server';

const config = { ...loadConfig(), sandbox: 'none' as const };
const compiler = new Compiler(config, await detectToolchain());
await compiler.prepareArduino();
console.log(`warm-cache: Arduino core ready in ${config.cacheDir}`);
await compiler.prepareEsp32().then(
  () => console.log('warm-cache: ESP32 board library ready'),
  (error: Error) => console.log(`warm-cache: no ESP32 board library: ${error.message}`),
);
await compiler.prepareEsp32Firmware().then(
  () => console.log('warm-cache: ESP32 core and libraries for real boards ready'),
  (error: Error) => console.log(`warm-cache: no firmware for real ESP32 boards: ${error.message}`),
);
