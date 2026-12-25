import { describe, expect, it } from 'vitest';
import { cornersTo, cornerAt } from './geometry';
import { squareRoute } from './parts';

const at = (x: number, y: number) => ({ x, y });

/** How right-angle wires turn at the places clicked on their way (D-152). */
describe('corners of a right-angle wire', () => {
  it('goes across first, then up or down', () => {
    expect(squareRoute([at(0, 0), at(50, 90)])).toEqual([at(0, 0), at(50, 0), at(50, 90)]);
  });

  it('never runs back over itself', () => {
    // Across to 200, and on to a place up and to the left: up first, not back.
    expect(squareRoute([at(0, 0), at(200, 0), at(120, -90)])).toEqual([
      at(0, 0),
      at(200, 0),
      at(200, -90),
      at(120, -90),
    ]);
  });

  it('lines up with the place before it, and with the end it goes to, when nearly there', () => {
    expect(cornerAt(at(105, 60), at(100, 0), 'square')).toEqual(at(100, 60));
    expect(cornerAt(at(105, 60), at(100, 0), 'jumper')).toEqual(at(105, 60));
    // Came across, and the hole is a little to the left: turn right under it.
    expect(cornersTo(at(0, 0), [at(110, 0)], at(100, -90), 'square')).toEqual([at(100, 0)]);
    // Came down, and the terminal is a little higher: turn level with it.
    expect(cornersTo(at(0, 0), [at(0, 100)], at(90, 92), 'square')).toEqual([at(0, 92)]);
    expect(cornersTo(at(0, 0), [at(160, 0)], at(100, -90), 'square')).toEqual([at(160, 0)]);
  });
});
