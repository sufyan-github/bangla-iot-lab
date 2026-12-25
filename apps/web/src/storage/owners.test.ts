import 'fake-indexeddb/auto';
import { emptyCircuit } from '@banglalab/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useAccount, type Me } from '../account/client';
import { projectStore } from './projects';

/** Circuits of several people on one device (D-151). */

const signIn = (id: string | null) =>
  useAccount.setState({
    me: id === null ? null : ({ user: { id }, schools: [], classes: [] } as unknown as Me),
  });
const content = (name: string) => ({ name, circuit: emptyCircuit(), programs: {} });
const names = async () => (await projectStore.list()).map((p) => p.name).sort();
/** What the server says is kept in the account signed in, or null for no connection. */
let inAccount: string[] | null = [];
const raw = (id: string, more: object = {}) =>
  projectStore.putRaw({ id, createdAt: 1, updatedAt: 1, ...content(id), ...more });

beforeEach(() => {
  inAccount = [];
  vi.stubGlobal('fetch', async () => {
    if (inAccount === null) throw new TypeError('offline');
    return Response.json({ projects: inAccount.map((id) => ({ id })) });
  });
});
afterEach(async () => {
  for (const id of ['rahim', 'karim', null]) {
    signIn(id);
    for (const project of await projectStore.list()) await projectStore.remove(project.id);
  }
  vi.unstubAllGlobals();
});

describe('circuits of two people on one device', () => {
  it('lists, opens and removes only one’s own', async () => {
    signIn('rahim');
    const his = await projectStore.create(content('রহিমের'));
    signIn('karim');
    await projectStore.create(content('করিমের'));
    expect(await names()).toEqual(['করিমের']);
    expect(await projectStore.get(his.id)).toBeUndefined();
    await projectStore.remove(his.id);

    signIn(null);
    expect(await names()).toEqual([]);
    signIn('rahim');
    expect(await names()).toEqual(['রহিমের']);
    expect((await projectStore.get(his.id))!.name).toBe('রহিমের');
  });

  it('takes one person’s circuits off the device when their account is closed', async () => {
    signIn('rahim');
    await projectStore.create(content('রহিমের'));
    signIn('karim');
    await projectStore.create(content('করিমের'));
    await projectStore.removeAll();
    expect(await names()).toEqual([]);
    signIn('rahim');
    expect(await names()).toEqual(['রহিমের']);
  });

  it('still keeps the last change to an open circuit when its owner is signed out', async () => {
    signIn('rahim');
    const his = await projectStore.create(content('আগে'));
    signIn(null);
    await projectStore.save(his.id, content('পরে'));
    signIn('rahim');
    expect(await names()).toEqual(['পরে']);
  });
});

describe('circuits saved before they had owners', () => {
  it('go to the account that keeps them, and to nobody else', async () => {
    await raw('of-rahim', { cloudId: 'c1' });
    signIn('karim');
    inAccount = ['c2'];
    expect(await names()).toEqual([]);
    expect(await projectStore.get('of-rahim')).toBeUndefined();
    signIn('rahim');
    inAccount = ['c1'];
    expect(await names()).toEqual(['of-rahim']);
  });

  it('wait out of sight without a connection, and come once it is back', async () => {
    await raw('of-rahim', { cloudId: 'c1' });
    signIn('rahim');
    inAccount = null;
    expect(await names()).toEqual([]);
    inAccount = ['c1'];
    expect((await projectStore.get('of-rahim'))!.name).toBe('of-rahim');
  });

  it('kept in no account, go to the first who signs in, and only to them', async () => {
    await raw('made-without-account');
    signIn('rahim');
    expect(await names()).toEqual(['made-without-account']);
    signIn('karim');
    expect(await names()).toEqual([]);
  });
});
