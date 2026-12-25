import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { TypeBoxTypeProvider } from '@fastify/type-provider-typebox';
import Fastify from 'fastify';
import { Type } from 'typebox';
import { Compiler, QueueFullError } from './compiler';
import { MAX_SKETCH_FILES, sketchFilesProblem } from './sketch';
import type { WorkerConfig } from './config';
import { findEsp32FirmwareToolchain } from './esp32-firmware';
import { settleSandbox } from './sandbox';

export async function detectToolchain(): Promise<string> {
  const { stdout } = await promisify(execFile)('avr-gcc', ['-dumpfullversion']).catch(() => {
    throw new Error('avr-gcc is not installed (needed: avr-gcc, avr-libc, binutils-avr)');
  });
  return `avr-gcc ${stdout.trim()}`;
}

/**
 * The compile worker: turns submitted source into firmware. It holds no
 * secrets and no database access, and is only ever called by the API.
 */
export async function buildServer(configured: WorkerConfig) {
  const toolchain = await detectToolchain();
  const { config, bubblewrap } = await settleSandbox(configured);

  const compiler = new Compiler(config, toolchain);
  const app = Fastify({
    logger: { level: config.logLevel },
    bodyLimit: config.maxSourceBytes * 2,
  }).withTypeProvider<TypeBoxTypeProvider>();

  if (configured.sandbox === 'auto' && config.sandbox === 'container') {
    app.log.warn(
      `COMPILE_SANDBOX=auto: bubblewrap does not work here (${bubblewrap}); ` +
        'jobs share this container, which must be the boundary.',
    );
  }
  if (config.sandbox === 'none') {
    app.log.warn(
      'COMPILE_SANDBOX=none: submitted code is compiled WITHOUT isolation. Development only.',
    );
  }

  // Build the Arduino core before accepting requests, so the first sketch is not slow.
  // Without the core the worker still serves plain C and says why sketches cannot build.
  const arduino = await compiler.prepareArduino().then(
    () => 'ready' as const,
    (error: Error) => {
      app.log.warn(error.message);
      return 'unavailable' as const;
    },
  );

  // The ESP32 board library is experimental and needs its own toolchain; the worker runs without it.
  const esp32 = await compiler.prepareEsp32().then(
    () => 'ready' as const,
    (error: Error) => {
      app.log.warn(error.message);
      return 'unavailable' as const;
    },
  );

  // Real ESP32 firmware, for a real board (D-155) and the chip emulator: another toolchain
  // again, and optional too.
  const esp32Firmware = () =>
    'missing' in findEsp32FirmwareToolchain() ? ('unavailable' as const) : ('ready' as const);
  // Building its core and libraries takes half a minute the first time (the image has them
  // built): begun now, so that the first student waits less, but not waited for.
  if (esp32Firmware() === 'ready') {
    compiler.prepareEsp32Firmware().catch((error: Error) => app.log.warn(error.message));
  }

  app.get('/health', async () => ({
    status: 'ok',
    sandbox: config.sandbox,
    // Whether bubblewrap was tried, and what it said: how a new host is checked (D-124).
    ...(bubblewrap === null ? {} : { bubblewrap }),
    toolchain,
    arduino,
    esp32,
    esp32Firmware: esp32Firmware(),
  }));

  app.post(
    '/compile',
    {
      schema: {
        body: Type.Object(
          {
            board: Type.Union([Type.Literal('uno'), Type.Literal('esp32')]),
            language: Type.Union([Type.Literal('c'), Type.Literal('arduino')]),
            engine: Type.Optional(Type.Union([Type.Literal('library'), Type.Literal('emulator')])),
            source: Type.String({ minLength: 1, maxLength: config.maxSourceBytes }),
            /** The sketch's other files: its tabs besides the main one. */
            files: Type.Optional(
              Type.Array(
                Type.Object(
                  {
                    name: Type.String({ minLength: 3, maxLength: 44 }),
                    content: Type.String({ maxLength: config.maxSourceBytes }),
                  },
                  { additionalProperties: false },
                ),
                { maxItems: MAX_SKETCH_FILES },
              ),
            ),
          },
          { additionalProperties: false },
        ),
      },
    },
    async (request, reply) => {
      if (request.body.board === 'esp32' && request.body.language !== 'arduino') {
        return reply.code(400).send({ error: 'the ESP32 board takes Arduino sketches only' });
      }
      if (request.body.engine && request.body.board !== 'esp32') {
        return reply.code(400).send({ error: 'only the ESP32 board has a choice of engine' });
      }
      if (request.body.engine === 'emulator' && esp32Firmware() !== 'ready') {
        return reply.code(501).send({ error: 'engine-unavailable' });
      }
      const files = request.body.files ?? [];
      if (files.length > 0) {
        if (request.body.language !== 'arduino') {
          return reply.code(400).send({ error: 'only Arduino sketches have other files' });
        }
        const problem = sketchFilesProblem(files);
        if (problem) return reply.code(400).send({ error: problem });
        // All the files together are held to the size one source may have.
        const total = files.reduce(
          (sum, file) => sum + file.content.length,
          request.body.source.length,
        );
        if (total > config.maxSourceBytes) {
          return reply.code(400).send({ error: 'the sketch and its files are too large' });
        }
      }
      try {
        return await compiler.compile(request.body);
      } catch (error) {
        if (error instanceof QueueFullError) {
          return reply.code(503).header('retry-after', '5').send({ error: 'busy' });
        }
        throw error;
      }
    },
  );

  return app;
}
