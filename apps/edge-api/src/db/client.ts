import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import * as schema from './schema';

export type Db = DrizzleD1Database<typeof schema>;

/** The lab's database for one request. */
export const database = (d1: D1Database): Db => drizzle(d1, { schema });
