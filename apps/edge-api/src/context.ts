import type { Config } from './config';
import type { Db } from './db/client';
import type { Mailer } from './mail';

/** What every route can reach: the Worker's bindings, and per-request helpers. */
export interface AppEnv {
  Bindings: Env;
  Variables: {
    db: Db;
    config: Config;
    mailer: Mailer;
    /** Set only by the lab office, for the owner who is there (D-175). */
    owner?: { userId: string };
  };
}
