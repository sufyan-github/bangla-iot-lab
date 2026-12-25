/**
 * Settings from the Worker's variables (wrangler.jsonc, or the dashboard).
 * Secrets, such as the email service's key, are Worker secrets, never here.
 */
export interface Config {
  webOrigin: string;
  mailTransport: 'local' | 'resend';
  mailFrom: string;
  /** Development and tests only: GET /v1/dev/mail shows the local mailbox. */
  devMailbox: boolean;
  passwordRounds: number;
  /** Whether teachers may sign up (D-158). Closed until classes are on this server. */
  schoolsOpen: boolean;
  /** Whether a new school waits for the owner ("required") or works at once. */
  schoolApproval: 'required' | 'automatic';
  /** Where programs are compiled (D-154). An empty address: nowhere, and the lab says so. */
  compiler: {
    url: string;
    /** What the compiler's door asks for (the Worker secret COMPILE_SECRET). */
    secret: string;
  };
}

export function loadConfig(env: Env): Config {
  const transport = env.MAIL_TRANSPORT ?? 'local';
  if (transport !== 'local' && transport !== 'resend') {
    throw new Error(`MAIL_TRANSPORT "${transport}" is not supported`);
  }
  return {
    webOrigin: env.WEB_ORIGIN,
    mailTransport: transport,
    mailFrom: env.MAIL_FROM,
    devMailbox: env.DEV_MAILBOX === 'true',
    passwordRounds: Number(env.PASSWORD_ROUNDS ?? 50_000),
    schoolsOpen: (env as { SCHOOLS?: string }).SCHOOLS === 'open',
    schoolApproval:
      (env as { SCHOOL_APPROVAL?: string }).SCHOOL_APPROVAL === 'automatic'
        ? 'automatic'
        : 'required',
    compiler: {
      url: (env.COMPILE_URL ?? '').replace(/\/+$/, ''),
      secret: (env as { COMPILE_SECRET?: string }).COMPILE_SECRET ?? '',
    },
  };
}
