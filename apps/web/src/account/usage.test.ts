import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAccount, type Me } from './client';
import { pageName, sendUsage, settleUsage, startUsage, track } from './usage';

describe('usage page names', () => {
  it('take out circuit ids and anything that is not a plain path', () => {
    expect(pageName('/lab/01a293ee-fe0f-7284-937a-58ad1653baef')).toBe('/lab/:id');
    expect(pageName('/lessons?q=আলো')).toBe('/lessons');
    expect(pageName('/account/pay')).toBe('/account/pay');
  });
});

/** Use of the lab by two people on one device, one after the other (D-153). */
describe('usage on a shared device', () => {
  type Sent = { by: string; kind: string; detail?: string; seconds?: number };
  let sent: Sent[];
  let online: boolean;
  let store: Map<string, string>;
  const signIn = (id: string | null) =>
    useAccount.setState({
      me: id === null ? null : ({ user: { id }, schools: [], classes: [] } as unknown as Me),
    });
  /** What reached the server under this account. */
  const of = (id: string) => sent.filter((e) => e.by === id).map((e) => e.detail ?? e.kind);

  beforeEach(() => {
    vi.useFakeTimers();
    sent = [];
    online = true;
    store = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
    });
    vi.stubGlobal('document', {
      visibilityState: 'visible',
      addEventListener() {},
      removeEventListener() {},
    });
    vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
      if (!online) throw new TypeError('offline');
      const { events } = JSON.parse(init.body as string) as { events: Record<string, unknown>[] };
      for (const event of events) {
        // The server refuses anything it does not know.
        expect(event).not.toHaveProperty('userId');
        // It counts what it is sent for whoever is signed in.
        sent.push({ ...event, by: useAccount.getState().me!.user.id } as Sent);
      }
      return Response.json({ ok: true });
    });
  });
  afterEach(() => {
    signIn(null);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('waits for its own person when it could not be sent, and never goes under the next', async () => {
    signIn('rahim');
    track('page-open', '/lessons');
    online = false;
    await sendUsage();
    signIn('karim');
    online = true;
    track('page-open', '/logic');
    await sendUsage();
    expect(of('karim')).toEqual(['/logic']);
    signIn('rahim');
    await sendUsage();
    expect(of('rahim')).toEqual(['/lessons']);
  });

  it('sends the time so far before signing out, and counts the next person’s from nothing', async () => {
    signIn('rahim');
    const stopRahim = startUsage('rahim');
    vi.advanceTimersByTime(45_000);
    await settleUsage();
    expect(sent).toMatchObject([{ by: 'rahim', kind: 'time-spent', seconds: 45 }]);

    vi.advanceTimersByTime(10_000);
    signIn('karim');
    stopRahim();
    const stopKarim = startUsage('karim');
    vi.advanceTimersByTime(20_000);
    await settleUsage();
    stopKarim();
    expect(sent.slice(1)).toMatchObject([{ by: 'karim', kind: 'time-spent', seconds: 20 }]);
    signIn('rahim');
    await sendUsage();
    expect(sent.slice(2)).toMatchObject([{ by: 'rahim', kind: 'time-spent', seconds: 10 }]);
  });

  it('drops what was noted before it had a name on it', async () => {
    store.set(
      'banglalab.usage',
      JSON.stringify([{ id: 'x', kind: 'page-open', detail: '/', at: new Date().toISOString() }]),
    );
    signIn('karim');
    await sendUsage();
    expect(sent).toEqual([]);
    expect(store.get('banglalab.usage')).toBe('[]');
  });
});
