import { LESSONS, lessonKind } from '@banglalab/lessons';
import { describe, expect, it } from 'vitest';
import {
  LOGIC_STAGE,
  STAGES,
  firstLeft,
  lessonAfter,
  lessonsOf,
  projectsReady,
  stageOf,
} from './path';

const all = [...STAGES, LOGIC_STAGE].flatMap(lessonsOf).map((l) => l.id);

describe('the path of the lessons (D-168)', () => {
  it('has every lesson, once', () => {
    expect(all.toSorted()).toEqual(LESSONS.map((l) => l.id).toSorted());
  });

  it('has projects only at its end, and what a project asks for comes before it', () => {
    for (const stage of STAGES)
      for (const lesson of lessonsOf(stage))
        expect(lessonKind(lesson) === 'project', lesson.id).toBe(stage.id === 'projects');
    for (const lesson of LESSONS)
      for (const before of lesson.after ?? [])
        expect(all.indexOf(before), `${before} before ${lesson.id}`).toBeLessThan(
          all.indexOf(lesson.id),
        );
  });

  it('shows at most ten lessons of a stage at first', () => {
    for (const stage of [...STAGES, LOGIC_STAGE]) expect(stage.core.length).toBeLessThanOrEqual(10);
  });

  it('goes on from each lesson to another, and ends', () => {
    for (const first of LESSONS) {
      const seen = new Set<string>();
      for (let at: typeof first | undefined = first; at; at = lessonAfter(at)) {
        expect(seen.has(at.id), at.id).toBe(false);
        seen.add(at.id);
      }
    }
    const next = (id: string) => lessonAfter(LESSONS.find((l) => l.id === id)!)?.id;
    expect(next('oled-display')).toBe('ldr-module');
    expect(next('led-ring')).toBe('colour-display');
    expect(next('colour-display')).toBe('ldr-module');
    expect(next('auto-watering')).toBeUndefined();
    expect(next('four-bit-adder')).toBeUndefined();
  });

  it('knows what is left, and which projects one is ready for', () => {
    const done =
      (...ids: string[]) =>
      (id: string) =>
        ids.includes(id);
    expect(firstLeft(done())?.id).toBe('esp32-blink');
    expect(firstLeft(done('esp32-blink', 'push-button'))?.id).toBe('led-resistor');
    expect(projectsReady(done())).toEqual([]);
    const three = ['ldr-module', 'pir-motion', 'led-resistor'];
    expect(projectsReady(done(...three)).map((l) => l.id)).toEqual(['street-light']);
    expect(projectsReady(done(...three, 'street-light'))).toEqual([]);
    expect(stageOf('no-such-lesson')).toBeUndefined();
  });
});
