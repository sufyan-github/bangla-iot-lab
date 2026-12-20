import { createApp } from './app';
import { database } from './db/client';
import { runRetention } from './retention';

const app = createApp();

export default {
  fetch: app.fetch,
  /** Once a day (wrangler.jsonc): the 7-day rule for free accounts (D-146). */
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(
      runRetention(database(env.DB)).then((counts) => console.log('retention', counts)),
    );
  },
} satisfies ExportedHandler<Env>;
