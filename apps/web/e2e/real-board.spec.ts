import { createHash } from 'node:crypto';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { pick } from './pick';

/**
 * Putting the program on a real UNO-compatible board (D-117) or ESP32 (D-155),
 * with the USB port played by a stand-in for the board's bootloader. No real
 * board is involved; that is still to be checked by hand.
 */

/** Gives the page a serial port whose board answers as Optiboot does. */
function fakeUno() {
  const STK = { OK: 0x10, INSYNC: 0x14 };
  const board = {
    flash: new Uint8Array(32768).fill(0xff),
    written: 0,
    started: false,
    listening: false,
    address: 0,
  };
  (window as unknown as { fakeUno: typeof board }).fakeUno = board;
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const reply = (...data: number[]) =>
    controller.enqueue(Uint8Array.from([STK.INSYNC, ...data, STK.OK]));
  const port = {
    readable: new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) }),
    writable: new WritableStream<Uint8Array>({
      write(bytes) {
        if (!board.listening) return;
        switch (bytes[0]) {
          case 0x30:
          case 0x50:
            return reply();
          case 0x41:
            return reply(8);
          case 0x75:
            return reply(0x1e, 0x95, 0x0f);
          case 0x55:
            board.address = (bytes[1]! | (bytes[2]! << 8)) * 2;
            return reply();
          case 0x64: {
            const length = (bytes[1]! << 8) | bytes[2]!;
            board.flash.set(bytes.subarray(4, 4 + length), board.address);
            board.written += length;
            return reply();
          }
          case 0x74: {
            const length = (bytes[1]! << 8) | bytes[2]!;
            return reply(...board.flash.subarray(board.address, board.address + length));
          }
          case 0x51:
            board.listening = false;
            board.started = true;
            return reply();
        }
      },
    }),
    async open() {},
    async close() {},
    async setSignals(signals: { dataTerminalReady?: boolean }) {
      // The reset pulse starts the bootloader.
      if (signals.dataTerminalReady) board.listening = true;
    },
  };
  Object.defineProperty(navigator, 'serial', {
    value: { requestPort: async () => port },
    configurable: true,
  });
}

async function unoWithBlink(page: Page) {
  await page.goto('/');
  await page.getByTestId('new-project').click();
  await expect(page).toHaveURL(/\/lab\//);
  await pick(page, 'uno');
  await page.getByTestId('tab-code').click();
  await page.getByTestId('starter').selectOption('blink');
  await expect(page.getByTestId('upload-status').locator('[data-uploaded]')).toBeVisible();
}

test('the program goes onto a real board, is checked, and starts', async ({ page }) => {
  await page.addInitScript(fakeUno);
  await unoWithBlink(page);
  await page.getByTestId('real-board-upload').click();
  await expect(page.getByTestId('real-board-status')).toHaveAttribute('data-status', 'done', {
    timeout: 20_000,
  });
  const board = await page.evaluate(() => {
    const fake = (window as unknown as { fakeUno: { written: number; started: boolean } }).fakeUno;
    return { written: fake.written, started: fake.started };
  });
  expect(board.started).toBe(true);
  expect(board.written % 128).toBe(0);
  expect(board.written).toBeGreaterThan(0);
});

test('a browser that cannot reach USB boards says where it can be done', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'serial', { value: undefined, configurable: true });
  });
  await unoWithBlink(page);
  await expect(page.getByTestId('real-board-unsupported')).toBeVisible();
  await expect(page.getByTestId('real-board-upload')).toHaveCount(0);
});

/**
 * Gives the page a serial port whose board answers as the bootloader in an
 * ESP32's ROM does. The page's side only carries bytes; what they mean is
 * worked out here. Returns the pretend flash, as it stands.
 */
async function fakeEsp32(page: Page) {
  const board = { flash: new Map<number, Buffer>(), listening: false, restarted: false };
  let job: { at: number; blocks: number; got: Buffer[] } | null = null;
  let wasInReset = false;
  const marks = (bytes: number[]) => [
    0xc0,
    ...bytes.flatMap((b) => (b === 0xc0 ? [0xdb, 0xdc] : b === 0xdb ? [0xdb, 0xdd] : [b])),
    0xc0,
  ];
  await page.exposeFunction('boardLines', (dtr: boolean, rts: boolean) => {
    const inReset = rts && !dtr;
    if (wasInReset && !inReset) {
      board.listening = dtr && !rts;
      board.restarted = !board.listening;
    }
    wasInReset = inReset;
  });
  await page.exposeFunction('boardHears', (frame: number[]): number[] => {
    if (!board.listening) return [];
    const packet = Buffer.from(
      Buffer.from(frame.slice(1, -1))
        .toString('latin1')
        .replaceAll('\xdb\xdc', '\xc0')
        .replaceAll('\xdb\xdd', '\xdb'),
      'latin1',
    );
    const command = packet[1]!;
    const data = packet.subarray(8);
    const word = (i: number) => data.readUInt32LE(i * 4);
    let value = 0;
    let extra: number[] = [];
    if (command === 0x0a) value = 0x00f01d83;
    if (command === 0x10) job = { at: word(3), blocks: word(1), got: [] };
    if (command === 0x11) {
      job!.got.push(Buffer.from(data.subarray(16)));
      if (job!.got.length === job!.blocks) {
        board.flash.set(job!.at, inflateSync(Buffer.concat(job!.got)));
      }
    }
    if (command === 0x13) {
      const part = board.flash.get(word(0))!.subarray(0, word(1));
      extra = [...Buffer.from(createHash('md5').update(part).digest('hex'))];
    }
    const head = Buffer.alloc(8);
    head.writeUInt8(1, 0);
    head.writeUInt8(command, 1);
    head.writeUInt16LE(extra.length + 4, 2);
    head.writeUInt32LE(value, 4);
    return marks([...head, ...extra, 0, 0, 0, 0]);
  });
  await page.addInitScript(() => {
    const outside = window as unknown as {
      boardLines(dtr: boolean, rts: boolean): Promise<void>;
      boardHears(bytes: number[]): Promise<number[]>;
    };
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const port = {
      readable: new ReadableStream<Uint8Array>({ start: (c) => void (controller = c) }),
      writable: new WritableStream<Uint8Array>({
        async write(bytes) {
          const answer = await outside.boardHears([...bytes]);
          if (answer.length) controller.enqueue(Uint8Array.from(answer));
        },
      }),
      async open() {},
      async close() {},
      setSignals: (s: { dataTerminalReady: boolean; requestToSend: boolean }) =>
        outside.boardLines(s.dataTerminalReady, s.requestToSend),
    };
    Object.defineProperty(navigator, 'serial', {
      value: { requestPort: async () => port },
      configurable: true,
    });
  });
  return board;
}

test('an ESP32 program is built for the real chip and goes onto the board (D-155)', async ({
  page,
  isMobile,
}) => {
  test.skip(isMobile, 'boards are plugged into laptops');
  test.setTimeout(120_000);
  const board = await fakeEsp32(page);
  await page.goto('/');
  await page.getByTestId('open-example-esp32').click();
  await expect(page).toHaveURL(/\/lab\//);
  await page.getByTestId('tab-code').click();
  await expect(page.getByTestId('upload-status').locator('[data-uploaded]')).toBeVisible();
  await expect(page.getByTestId('real-board-kind')).toHaveCount(0);

  await page.getByTestId('real-board-upload').click();
  await expect(page.getByTestId('real-board-status')).toHaveAttribute('data-status', 'done', {
    timeout: 100_000,
  });
  expect(board.restarted).toBe(true);
  expect([...board.flash.keys()].sort((a, b) => a - b)).toEqual([0x1000, 0x8000, 0xe000, 0x10000]);
  // The bootloader and the program both begin with the mark of an ESP32 image.
  expect(board.flash.get(0x1000)![0]).toBe(0xe9);
  expect(board.flash.get(0x10000)![0]).toBe(0xe9);
  expect(board.flash.get(0x10000)!.length).toBeGreaterThan(200_000);
});
