import { LESSONS, type Lesson } from '@banglalab/lessons';

/**
 * The lessons as a path (D-168): four stages of parts, then projects. A stage
 * has the lessons to take, and more for those who want them; nothing is locked.
 * The digital logic lessons are beside the path, a course of their own.
 */
export const STAGE_IDS = ['display', 'sensors', 'motors', 'comms', 'projects'] as const;
export type StageId = (typeof STAGE_IDS)[number] | 'logic';
export interface Stage {
  id: StageId;
  core: readonly Lesson[];
  more: readonly Lesson[];
}

const named = (ids: string) =>
  ids.split(' ').map((id) => {
    const lesson = LESSONS.find((l) => l.id === id);
    if (!lesson) throw new Error(`the path names no lesson: ${id}`);
    return lesson;
  });
const stage = (id: StageId, core: string, more = ''): Stage => ({
  id,
  core: named(core),
  more: more ? named(more) : [],
});

export const STAGES: readonly Stage[] = [
  stage(
    'display',
    'esp32-blink led-resistor push-button rgb-led buzzer oled-display',
    'led-ring colour-display',
  ),
  stage(
    'sensors',
    'ldr-module dht11 soil-moisture ultrasonic pir-motion',
    'rain-sensor mq135-gas ir-obstacle water-quality weather-station temperature-probe tank-level dust-sensor',
  ),
  stage(
    'motors',
    'servo motor-driver relay-module',
    'measuring-power step-down solar-charging current-monitor',
  ),
  stage('comms', 'bluetooth-light sms-light gps-location', 'mp3-player lora-radio saved-settings'),
  stage(
    'projects',
    'street-light security-alarm plant-monitor air-quality rain-alert smart-dustbin smart-parking obstacle-robot auto-watering',
  ),
];

export const LOGIC_STAGE = stage(
  'logic',
  'logic-gates flip-flop counter-display shift-register half-adder binary-counter majority-vote count-to-nine nand-only four-bit-adder',
);

export const lessonsOf = (s: Stage): readonly Lesson[] => [...s.core, ...s.more];
export const stageById = (id: string | null): Stage | undefined =>
  [...STAGES, LOGIC_STAGE].find((s) => s.id === id);
/** The stage a lesson is in. */
export const stageOf = (lessonId: string): Stage | undefined =>
  [...STAGES, LOGIC_STAGE].find((s) => lessonsOf(s).some((l) => l.id === lessonId));

const MAIN = STAGES.flatMap((s) => s.core);

/** The first lesson of the path itself that is not finished. */
export const firstLeft = (isDone: (id: string) => boolean): Lesson | undefined =>
  MAIN.find((lesson) => !isDone(lesson.id));

/**
 * The lesson after this one: along the path; of a stage's further lessons the
 * next of them, and from the last of those on to the next stage.
 */
export function lessonAfter(lesson: Lesson): Lesson | undefined {
  const here = stageOf(lesson.id);
  if (!here) return undefined;
  const row = here.id === 'logic' ? here.core : here.core.includes(lesson) ? MAIN : here.more;
  const next = row[row.indexOf(lesson) + 1];
  return next ?? (row === here.more ? STAGES[STAGES.indexOf(here) + 1]?.core[0] : undefined);
}

/** Projects not made yet whose lessons are all finished. */
export const projectsReady = (isDone: (id: string) => boolean): Lesson[] =>
  lessonsOf(stageById('projects')!).filter(
    (project) => !isDone(project.id) && (project.after ?? []).every(isDone),
  );
