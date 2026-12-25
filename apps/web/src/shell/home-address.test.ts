import { describe, expect, it } from 'vitest';
import { mayBeElsewhere, sameSpot } from './home-address';

const at = (url: string) => new URL(url) as unknown as Location;
const home = 'https://lab.example.org';

describe('the lab’s own address (D-159)', () => {
  it('asks only at one of Cloudflare’s addresses or over plain http, never on a computer’s own', () => {
    expect(mayBeElsewhere(at('https://lab.someone.workers.dev/'))).toBe(true);
    expect(mayBeElsewhere(at('https://lab.pages.dev/'))).toBe(true);
    expect(mayBeElsewhere(at('http://lab.example.org/'))).toBe(true);
    expect(mayBeElsewhere(at('https://lab.example.org/'))).toBe(false);
    expect(mayBeElsewhere(at('http://localhost:4177/'))).toBe(false);
    expect(mayBeElsewhere(at('http://127.0.0.1:4001/'))).toBe(false);
  });

  it('keeps the page, what was asked of it and an emailed link’s token', () => {
    expect(sameSpot(at('https://lab.someone.workers.dev/logic?eq=A%2BB#x'), home)).toBe(
      `${home}/logic?eq=A%2BB#x`,
    );
    expect(sameSpot(at('http://lab.example.org/account/verify#token'), home)).toBe(
      `${home}/account/verify#token`,
    );
  });

  it('stays when this is the address, or the server names none fit to go to', () => {
    expect(sameSpot(at(`${home}/lessons`), home)).toBeNull();
    for (const bad of [undefined, null, '', 'http://localhost:4001', 'javascript:alert(1)', 5]) {
      expect(sameSpot(at('https://lab.someone.workers.dev/'), bad)).toBeNull();
    }
  });
});
