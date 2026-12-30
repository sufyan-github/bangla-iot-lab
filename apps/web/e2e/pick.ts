import type { Page } from '@playwright/test';

/** The parts that stand beside the breadboards: picked up from the list, then put down. */
const BESIDE = ['battery', 'supply', 'generator', 'uno', 'esp32', 'l298n'];

/**
 * Picks a tool or part. Select, wire and probe are always on screen; the parts
 * are in the rail beside the board, or on a phone in a sheet that is opened first.
 *
 * A part that stands beside the breadboards is picked up by one press and goes
 * to its usual place on a second (D-108), which is what tests of the lab want:
 * `workspace.spec.ts` tests putting one down by hand. A breadboard is the half
 * size, as it always was here.
 */
export async function pick(page: Page, item: string): Promise<void> {
  // The lab has loaded once its tools are there.
  await page.getByTestId('tool-select').waitFor();
  const open = page.getByTestId('parts-open');
  // On a phone the parts are in a sheet, which goes away each time one is picked.
  const press = async (name: string) => {
    const part = page.getByTestId(`tool-${name}`);
    if ((await open.isVisible()) && !(await part.isVisible())) await open.click();
    await part.click();
  };
  await press(item);
  if (item === 'breadboard') {
    await press('breadboard-half');
    await press('breadboard-half');
  } else if (BESIDE.includes(item)) {
    await press(item);
  }
}

/** Shows the breadboard, the diagram or the logic sheet: on a phone, behind the three dots (D-164). */
export async function showView(page: Page, view: 'board' | 'diagram' | 'sheet'): Promise<void> {
  const button = page.getByTestId(`view-${view}`);
  const more = page.getByTestId('lab-more');
  await button.or(more).first().waitFor();
  if (await more.isVisible()) await more.click();
  await button.click();
}
