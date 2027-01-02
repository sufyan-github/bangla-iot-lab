import { WorkerEntrypoint } from 'cloudflare:workers';
import { createApp } from './app';
import { loadConfig } from './config';
import { database } from './db/client';
import { mailerFor, type MailMessage } from './mail';
import { cleanAccounts, runRetention } from './retention';

const app = createApp();

/**
 * The lab's post, for the office alone (D-175): reached only by a service
 * binding in the same Cloudflare account, never from the internet. So the
 * email service's key stays in one place.
 */
export class Post extends WorkerEntrypoint<Env> {
  async send(message: MailMessage): Promise<void> {
    await mailerFor(this.env, loadConfig(this.env), database(this.env.DB)).send(message);
  }
}

export default {
  fetch(request, env, ctx) {
    return app.fetch(request, env, ctx);
  },
  /** Once a day (wrangler.jsonc): the 7-day rule (D-146), then closed accounts (D-156). */
  async scheduled(_controller, env, ctx) {
    const db = database(env.DB);
    ctx.waitUntil(runRetention(db).then((counts) => console.log('retention', counts)));
    ctx.waitUntil(cleanAccounts(db).then((counts) => console.log('accounts', counts)));
  },
} satisfies ExportedHandler<Env>;
