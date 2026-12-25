import { translate } from '@banglalab/i18n';
import {
  esp32CircuitExample,
  ledCircuitExample,
  unoCircuitExample,
  type CircuitDocument,
} from '@banglalab/shared';
import { useLocale } from '../i18n';
import { starterProgram } from '../lab/starters';
import type { ProjectContent } from '../storage/projects';

/** The circuits the home page offers to start from, and visitors to run (D-150). */
export const EXAMPLES = {
  led: {
    testId: 'open-example',
    title: 'home.exampleName',
    kind: 'home.exampleKind.battery',
    circuit: ledCircuitExample,
    programs: async () => ({}),
  },
  uno: {
    testId: 'open-example-uno',
    title: 'home.exampleUnoName',
    kind: 'home.exampleKind.uno',
    circuit: unoCircuitExample,
    programs: async () => ({ UNO1: await starterProgram('blink') }),
  },
  esp32: {
    testId: 'open-example-esp32',
    title: 'home.exampleEsp32Name',
    kind: 'home.exampleKind.esp32',
    circuit: esp32CircuitExample,
    programs: async () => ({ ESP1: await starterProgram('blink', 'esp32') }),
  },
} as const satisfies Record<
  string,
  {
    testId: string;
    title: Parameters<typeof translate>[1];
    kind: Parameters<typeof translate>[1];
    circuit: () => CircuitDocument;
    programs: () => Promise<ProjectContent['programs']>;
  }
>;

export type ExampleId = keyof typeof EXAMPLES;
export const isExample = (id: string | undefined): id is ExampleId =>
  id !== undefined && Object.hasOwn(EXAMPLES, id);

/** An example as a circuit to open, with its ready-made program on its board. */
export async function exampleContent(id: ExampleId): Promise<ProjectContent> {
  const example = EXAMPLES[id];
  return {
    name: translate(useLocale.getState().locale, example.title),
    circuit: example.circuit(),
    programs: await example.programs(),
  };
}
