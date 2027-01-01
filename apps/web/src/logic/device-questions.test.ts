import { describe, expect, it } from 'vitest';
import { translate, type MessageKey } from '@banglalab/i18n';
import { DEVICE_ASKS, LEVEL_ASKS, deviceQuestion, type DeviceAsk } from './device-questions';

const seeded = (seed: number) => {
  let state = seed;
  return (n: number) => {
    state = (state * 48271) % 2147483647;
    return state % n;
  };
};
const asks = Object.values(DEVICE_ASKS).flat() as DeviceAsk[];

describe('questions on digital devices (D-167)', () => {
  it('has four different choices, the right one among them, and its reason in both languages', () => {
    const random = seeded(5);
    for (const ask of asks)
      for (let i = 0; i < 200; i++) {
        const q = deviceQuestion(ask, random);
        expect(new Set(q.choices).size, `${ask} ${q.choices}`).toBe(4);
        expect(q.choices).toContain(q.answer);
        for (const choice of q.choices) expect(choice).not.toMatch(/NaN|undefined|-|\./);
        for (const locale of ['bn', 'en'] as const)
          for (const part of ['ask', 'why']) {
            const key = `practice.${part}.${ask}`;
            const text = translate(locale, key as MessageKey, q.values);
            expect(text).not.toBe(key);
            expect(text, key).not.toMatch(/[{}]/);
          }
      }
  });

  it('answers as the devices do', () => {
    const random = seeded(8);
    for (let i = 0; i < 200; i++) {
      const after = deviceQuestion('counterAfter', random);
      const { bits, pulses } = after.values;
      expect(parseInt(after.answer, 2)).toBe((parseInt(String(bits), 2) + Number(pulses)) % 16);
      const flops = Number(deviceQuestion('counterFlops', random).answer);
      expect(flops).toBeGreaterThan(2);
      const shift = deviceQuestion('shiftAfter', random);
      expect(shift.answer).toBe(`${shift.values.d}${String(shift.values.bits).slice(0, 3)}`);
      const mod = deviceQuestion('counterFlops', random);
      const states = Number(String(mod.values.mod).slice(4));
      expect(2 ** Number(mod.answer)).toBeGreaterThanOrEqual(states);
      expect(2 ** (Number(mod.answer) - 1)).toBeLessThan(states);
    }
  });

  it('asks every kind at some level of the practice page', () => {
    expect(Object.values(LEVEL_ASKS).flat().toSorted()).toEqual(asks.toSorted());
  });
});
