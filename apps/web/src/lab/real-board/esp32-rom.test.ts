import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { flashParts, uploadToEsp32, type Esp32Port, type FlashPart } from './esp32-rom';
import { md5 } from './md5';

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString('hex');
const unframed = (frame: Uint8Array) => {
  const out: number[] = [];
  for (let i = 1; i < frame.length - 1; i++) {
    if (frame[i] !== 0xdb) out.push(frame[i]!);
    else out.push(frame[++i] === 0xdc ? 0xc0 : 0xdb);
  }
  return Buffer.from(out);
};
const frame = (packet: Buffer) =>
  Buffer.concat([
    Buffer.of(0xc0),
    ...[...packet].map((b) =>
      b === 0xc0 ? Buffer.of(0xdb, 0xdc) : b === 0xdb ? Buffer.of(0xdb, 0xdd) : Buffer.of(b),
    ),
    Buffer.of(0xc0),
  ]);

/**
 * Stands in for the bootloader in an ESP32's ROM: listens only once its lines
 * have been moved as a development board's reset circuit needs, unpacks what
 * it is sent into a pretend flash, and answers as Espressif documents.
 */
class PretendEsp32 implements Esp32Port {
  readonly flash = new Uint8Array(4 * 1024 * 1024).fill(0x5a);
  readonly sent: Uint8Array[] = [];
  chip = 0x00f01d83;
  /** The board has no reset circuit, and nobody holds its button. */
  deaf = false;
  /** Flash that does not keep one of its bytes. */
  worn: number | null = null;
  running = false;
  private lines = { dtr: false, rts: false };
  private listening = false;
  private incoming = Buffer.alloc(0);
  private writing: { at: number; size: number; blocks: number; got: Buffer[] } | null = null;

  async signals(dtr: boolean, rts: boolean) {
    const wasInReset = this.lines.rts && !this.lines.dtr;
    const inReset = rts && !dtr;
    // Coming out of reset, GPIO0 (held low by DTR alone) says which program starts.
    if (wasInReset && !inReset) {
      this.listening = dtr && !rts && !this.deaf;
      this.running = !this.listening;
      this.say('ets Jul 29 2019 12:21:46\r\n');
    }
    this.lines = { dtr, rts };
  }
  private say(text: string) {
    this.incoming = Buffer.concat([this.incoming, Buffer.from(text)]);
  }
  private answer(command: number, value = 0, extra = Buffer.alloc(0), status = 0) {
    const body = Buffer.concat([extra, Buffer.of(status, status ? 5 : 0, 0, 0)]);
    const head = Buffer.alloc(8);
    head.writeUInt8(1, 0);
    head.writeUInt8(command, 1);
    head.writeUInt16LE(body.length, 2);
    head.writeUInt32LE(value, 4);
    this.incoming = Buffer.concat([this.incoming, frame(Buffer.concat([head, body]))]);
  }
  async write(bytes: Uint8Array) {
    this.sent.push(bytes);
    if (!this.listening) return;
    const packet = unframed(bytes);
    const command = packet[1]!;
    const data = packet.subarray(8);
    if (packet.readUInt16LE(2) !== data.length) return this.answer(command, 0, undefined, 1);
    const word = (i: number) => data.readUInt32LE(i * 4);
    switch (command) {
      case 0x08:
        for (let i = 0; i < 8; i++) this.answer(command, 0x20120707);
        return;
      case 0x0a:
        return this.answer(command, word(0) === 0x40001000 ? this.chip : 0);
      case 0x10:
        this.writing = { at: word(3), size: word(0), blocks: word(1), got: [] };
        this.flash.fill(0xff, word(3), word(3) + word(0));
        return this.answer(command);
      case 0x11: {
        const block = data.subarray(16);
        const sum = block.reduce((x, b) => x ^ b, 0xef);
        const job = this.writing!;
        const fits = word(0) === block.length && word(1) === job.got.length;
        if (!fits || sum !== packet.readUInt32LE(4)) return this.answer(command, 0, undefined, 1);
        job.got.push(block);
        if (job.got.length === job.blocks) {
          const whole = inflateSync(Buffer.concat(job.got));
          if (whole.length > job.size) return this.answer(command, 0, undefined, 1);
          this.flash.set(whole, job.at);
          if (this.worn !== null) this.flash[this.worn] = 0;
        }
        return this.answer(command);
      }
      case 0x13: {
        const part = this.flash.subarray(word(0), word(0) + word(1));
        const sum = createHash('md5').update(part).digest('hex');
        return this.answer(command, 0, Buffer.from(sum));
      }
      default:
        return this.answer(command);
    }
  }
  async read(count: number) {
    if (this.incoming.length < count) return null;
    const out = this.incoming.subarray(0, count);
    this.incoming = this.incoming.subarray(count);
    return new Uint8Array(out);
  }
  async drain() {
    this.incoming = Buffer.alloc(0);
  }
}

const noise = (length: number, seed: number) =>
  Uint8Array.from({ length }, (_, i) => (Math.imul(i + seed, 2654435761) >>> 13) & 0xff);
const base64 = (bytes: Uint8Array) => Buffer.from(bytes).toString('base64');
const app = noise(150_000, 7);
const firmware = JSON.stringify({
  format: 'esp32-firmware-1',
  bootloader: base64(noise(20_000, 1)),
  partitions: base64(noise(3072, 2)),
  app: base64(app),
});

describe('MD5', () => {
  it('agrees with another implementation at every length around a block', () => {
    for (const length of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000, 70_000]) {
      const bytes = noise(length, 3);
      expect(md5(bytes), String(length)).toBe(createHash('md5').update(bytes).digest('hex'));
    }
  });
});

describe('putting a program on a real ESP32', () => {
  it('writes every part where the chip looks for it, and starts the program', async () => {
    const board = new PretendEsp32();
    const stages: string[] = [];
    const result = await uploadToEsp32(board, flashParts(firmware), (stage) => {
      if (stages.at(-1) !== stage) stages.push(stage);
    });
    expect(result.bytes).toBe(app.length);
    expect(stages).toEqual(['connecting', 'writing', 'checking', 'done']);
    expect(board.running).toBe(true);
    const at = (address: number, length: number) =>
      hex(board.flash.subarray(address, address + length));
    expect(at(0x1000, 20_000)).toBe(hex(noise(20_000, 1)));
    expect(at(0x8000, 3072)).toBe(hex(noise(3072, 2)));
    expect(at(0xe000, 0x2000)).toBe('ff'.repeat(0x2000));
    expect(hex(board.flash.subarray(0x10000, 0x10000 + app.length))).toBe(hex(app));
    // What the board keeps of its own between programs is left alone.
    expect(at(0x9000, 0x5000)).toBe('5a'.repeat(0x5000));
  });

  it('sends byte for byte what Espressif’s esptool sends', async () => {
    const board = new PretendEsp32();
    const part: FlashPart = { address: 0x10000, bytes: new Uint8Array(3000).fill(1) };
    await uploadToEsp32(board, [part]);
    const sent = [...new Set(board.sent.map(hex))];
    // Recorded from esptool 4.7.0's own ESP32 code, talking to a pretend port.
    expect(sent.slice(0, 4)).toEqual([
      'c0000824000000000007071220' + '55'.repeat(32) + 'c0',
      'c0000a04000000000000100040c0',
      'c0000d0800000000000000000000000000c0',
      'c0000b1800000000000000000000004000000001000010000000010000ffff0000c0',
    ]);
    // Room for 3000 bytes in blocks of 1024 is 3072; here all fits in one compressed block.
    expect(sent[4]).toBe('c00010100000000000000c0000010000000004000000000100c0');
    expect(sent.at(-1)).toBe('c0001310000000000000000100b80b00000000000000000000c0');
  });

  it('says what is wrong, and writes nothing to a chip it does not know', async () => {
    const other = new PretendEsp32();
    other.chip = 0x6921506f; // an ESP32-C3
    await expect(uploadToEsp32(other, flashParts(firmware))).rejects.toMatchObject({
      problem: 'wrong-chip',
      detail: '6921506f',
    });
    expect(other.flash.every((byte) => byte === 0x5a)).toBe(true);

    const worn = new PretendEsp32();
    worn.worn = 0x10020;
    await expect(uploadToEsp32(worn, flashParts(firmware))).rejects.toMatchObject({
      problem: 'verify-failed',
    });
  });

  it('gives up on a board that does not answer', async () => {
    const deaf = new PretendEsp32();
    deaf.deaf = true;
    await expect(uploadToEsp32(deaf, flashParts(firmware))).rejects.toMatchObject({
      problem: 'no-reply',
    });
  }, 15_000);
});
