import { md5 } from './md5';
import { UploadError, type UploadStage } from './stk500';

/**
 * Putting a program on a real ESP32 (D-155): the protocol of the bootloader in
 * the chip's own ROM, which needs nothing on the board beforehand.
 *
 * VERIFIED from Espressif's uploader (esptool 4.7.0) and its serial protocol
 * documentation: packets framed as in SLIP; a request is 0, the command, the
 * data's length, a checksum and the data; an answer is 1, the command, a
 * length, a value, and data that ends in four status bytes, the first of them
 * 0 when all is well. The ROM takes zlib-compressed data in blocks of 1024
 * bytes, erases before the first and writes each before it answers. A register
 * at 0x40001000 tells the plain ESP32 from its relatives. The bytes sent are
 * compared with esptool's own in the tests. Not yet checked on a real board.
 *
 * All at 115 200 baud: a faster rate would mean opening the port again, and
 * the control lines that reset the board move when a port is opened.
 */
export const ESP32_BAUD = 115_200;
const BLOCK = 1024;
const CHIP_REGISTER = 0x40001000;
const ESP32_MAGIC = 0x00f01d83;
/** The kit's board has 4 MB of flash. */
const FLASH_BYTES = 4 * 1024 * 1024;

const COMMAND = {
  SYNC: 0x08,
  READ_REG: 0x0a,
  SPI_SET_PARAMS: 0x0b,
  SPI_ATTACH: 0x0d,
  FLASH_DEFL_BEGIN: 0x10,
  FLASH_DEFL_DATA: 0x11,
  SPI_FLASH_MD5: 0x13,
} as const;

/** The board's serial port, as this uploader needs it. */
export interface Esp32Port {
  write(bytes: Uint8Array): Promise<void>;
  /** Exactly `count` bytes, or null if they have not all come within `timeoutMs`. */
  read(count: number, timeoutMs: number): Promise<Uint8Array | null>;
  drain(): Promise<void>;
  /** The two control lines a development board's reset circuit is wired to. */
  signals(dtr: boolean, rts: boolean): Promise<void>;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const END = 0xc0;
const ESCAPE = 0xdb;
/** A packet between two end marks, with marks inside it written another way. */
export function framed(packet: Uint8Array): Uint8Array {
  const out = [END];
  for (const byte of packet) {
    if (byte === END) out.push(ESCAPE, 0xdc);
    else if (byte === ESCAPE) out.push(ESCAPE, 0xdd);
    else out.push(byte);
  }
  out.push(END);
  return Uint8Array.from(out);
}

/** The next whole packet that arrives, or null when none does in time. */
async function nextPacket(port: Esp32Port, deadline: number): Promise<Uint8Array | null> {
  const packet: number[] = [];
  let inside = false;
  for (;;) {
    const byte = (await port.read(1, deadline - Date.now()))?.[0];
    if (byte === undefined) return null;
    if (byte === END) {
      // Two marks together are the end of one packet and the start of the next.
      if (inside && packet.length > 0) return Uint8Array.from(packet);
      inside = true;
    } else if (inside && byte === ESCAPE) {
      const next = (await port.read(1, deadline - Date.now()))?.[0];
      if (next === undefined) return null;
      packet.push(next === 0xdc ? END : ESCAPE);
    } else if (inside) {
      packet.push(byte);
    }
  }
}

const words = (...values: number[]): Uint8Array => {
  const view = new DataView(new ArrayBuffer(values.length * 4));
  values.forEach((value, i) => view.setUint32(i * 4, value, true));
  return new Uint8Array(view.buffer);
};
const joined = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

/** Sends a command and waits for its own answer. Null when none came. */
async function ask(
  port: Esp32Port,
  command: number,
  data: Uint8Array,
  timeoutMs: number,
  checksum = 0,
): Promise<{ value: number; data: Uint8Array } | null> {
  const head = new DataView(new ArrayBuffer(8));
  head.setUint8(1, command);
  head.setUint16(2, data.length, true);
  head.setUint32(4, checksum, true);
  await port.write(framed(joined(new Uint8Array(head.buffer), data)));
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const packet = await nextPacket(port, deadline);
    if (!packet) return null;
    // Left over from the greeting, or something the board printed: not this answer.
    if (packet.length < 12 || packet[0] !== 1 || packet[1] !== command) continue;
    const value = new DataView(packet.buffer).getUint32(4, true);
    if (packet[packet.length - 4] !== 0) {
      throw new UploadError('write-failed', `${command.toString(16)}/${packet[packet.length - 3]}`);
    }
    return { value, data: packet.subarray(8, -4) };
  }
}

async function must(
  ...request: Parameters<typeof ask>
): Promise<{ value: number; data: Uint8Array }> {
  const answer = await ask(...request);
  if (!answer) throw new UploadError('out-of-sync');
  return answer;
}

/**
 * Restarts the chip into its bootloader: held in reset by one line, then let
 * go while the other holds GPIO0 low. Boards without the circuit for it need
 * their BOOT button held, which the lab says when no answer comes.
 */
async function intoBootloader(port: Esp32Port, holdMs: number): Promise<void> {
  await port.signals(false, false);
  await port.signals(true, true);
  await port.signals(false, true);
  await sleep(100);
  await port.signals(true, false);
  await sleep(holdMs);
  await port.signals(false, false);
}

/** Restarts the chip into the program on it. */
export async function restart(port: Esp32Port): Promise<void> {
  await port.signals(false, true);
  await sleep(100);
  await port.signals(false, false);
}

const GREETING = joined(Uint8Array.of(7, 7, 0x12, 0x20), new Uint8Array(32).fill(0x55));

async function greet(port: Esp32Port): Promise<void> {
  for (let attempt = 0; attempt < 7; attempt++) {
    // A board with a larger capacitor on its reset line needs GPIO0 held longer.
    await intoBootloader(port, attempt % 2 === 0 ? 50 : 550);
    await port.drain();
    for (let i = 0; i < 5; i++) {
      if (await ask(port, COMMAND.SYNC, GREETING, 100).catch(() => null)) {
        // It answers a greeting several times over.
        await sleep(50);
        await port.drain();
        return;
      }
    }
  }
  throw new UploadError('no-reply');
}

async function deflated(bytes: Uint8Array): Promise<Uint8Array> {
  // "deflate" here is the zlib form (RFC 1950), which is what the ROM unpacks.
  const stream = new Blob([bytes as BlobPart])
    .stream()
    .pipeThrough(new CompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Something to write, and where in the flash. */
export interface FlashPart {
  address: number;
  bytes: Uint8Array;
}

/** What the compile server built, as the parts of the board's flash. */
export function flashParts(firmware: string): FlashPart[] {
  const images = JSON.parse(firmware) as Record<'bootloader' | 'partitions' | 'app', string>;
  const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return [
    { address: 0x1000, bytes: bytes(images.bootloader) },
    { address: 0x8000, bytes: bytes(images.partitions) },
    // Which of two programs to start, left blank: the first, which is the one written next.
    // A board updated over Wi-Fi before might otherwise go on starting its second.
    { address: 0xe000, bytes: new Uint8Array(0x2000).fill(0xff) },
    { address: 0x10000, bytes: bytes(images.app) },
  ];
}

const perMegabyte = (seconds: number, bytes: number) =>
  Math.max(3000, (seconds * 1000 * bytes) / 1e6);

/**
 * Writes the parts to the board, has the board check each, and starts the
 * program. `progress` is told the stage, and how far through it is, from 0 to 1.
 */
export async function uploadToEsp32(
  port: Esp32Port,
  parts: readonly FlashPart[],
  progress: (stage: UploadStage, fraction: number) => void = () => {},
): Promise<{ bytes: number }> {
  progress('connecting', 0);
  const packed = await Promise.all(parts.map((part) => deflated(part.bytes)));
  await greet(port);
  const chip = (await must(port, COMMAND.READ_REG, words(CHIP_REGISTER), 3000)).value;
  if (chip !== ESP32_MAGIC) {
    throw new UploadError('wrong-chip', chip.toString(16).padStart(8, '0'));
  }
  await must(port, COMMAND.SPI_ATTACH, words(0, 0), 3000);
  await must(
    port,
    COMMAND.SPI_SET_PARAMS,
    words(0, FLASH_BYTES, 64 * 1024, 4 * 1024, 256, 0xffff),
    3000,
  );

  const total = packed.reduce((sum, data) => sum + data.length, 0);
  let sent = 0;
  for (const [i, part] of parts.entries()) {
    const data = packed[i]!;
    const room = Math.ceil(part.bytes.length / BLOCK) * BLOCK;
    progress('writing', sent / total);
    await must(
      port,
      COMMAND.FLASH_DEFL_BEGIN,
      words(room, Math.ceil(data.length / BLOCK), BLOCK, part.address),
      perMegabyte(30, room),
    );
    for (let at = 0, sequence = 0; at < data.length; at += BLOCK, sequence++) {
      const block = data.subarray(at, at + BLOCK);
      const checksum = block.reduce((sum, byte) => sum ^ byte, 0xef);
      await must(
        port,
        COMMAND.FLASH_DEFL_DATA,
        joined(words(block.length, sequence, 0, 0), block),
        // A block of blank flash unpacks to a great deal, and it is written before the answer.
        perMegabyte(40, part.bytes.length),
        checksum,
      );
      sent += block.length;
      progress('writing', sent / total);
    }
  }
  for (const [i, part] of parts.entries()) {
    progress('checking', i / parts.length);
    const answer = await must(
      port,
      COMMAND.SPI_FLASH_MD5,
      words(part.address, part.bytes.length, 0, 0),
      perMegabyte(8, part.bytes.length),
    );
    if (new TextDecoder().decode(answer.data).toLowerCase() !== md5(part.bytes)) {
      throw new UploadError('verify-failed', part.address.toString(16));
    }
  }
  await restart(port);
  progress('done', 1);
  return { bytes: parts.at(-1)!.bytes.length };
}
