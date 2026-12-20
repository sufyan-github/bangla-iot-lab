import type { MailMessage } from './mail';

/**
 * The lab's emails (D-149): each one designed (HTML, laid out with tables and
 * inline styles, as email programs need) and also as plain text, for programs
 * that show no design and for spam filters, which trust a message with both.
 * Bangla first, then English in short. Links carry the token after #, so it
 * never reaches a server log. Names and nicknames are typed by people, so
 * they are escaped before they go into the HTML.
 */

const COLORS = {
  band: '#0e4439',
  chalk: '#f2f6f0',
  ink: '#12211d',
  soft: '#485a54',
  faint: '#5c6d67',
  line: '#e2eee9',
  paper: '#f3f5f2',
  amber: '#f2ac1d',
  amberInk: '#3b2a00',
  link: '#145c4c',
  red: '#d4382c',
  blue: '#2b62c9',
};
const FONT =
  "'Noto Sans Bengali','Hind Siliguri','Noto Sans','Segoe UI',Roboto,Helvetica,Arial,sans-serif";

/** Text made safe to put in HTML. */
export function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface Letter {
  /** The line an inbox shows after the subject. */
  preheader: string;
  heading: string;
  /** Paragraphs in Bangla, as HTML: put names in with escapeHtml. */
  body: string[];
  button?: { label: string; url: string; note: string };
  /** The same in English, short. */
  english: { heading: string; body: string };
  /** The line at the foot: why it came, what to do if it was not asked for. */
  footer: string;
}

/** One designed email around a letter: the lab's band, the rails, the text, the button. */
function designed(origin: string, letter: Letter): string {
  const p = (html: string) =>
    `<p style="margin:0 0 14px;font-size:15px;line-height:1.7;color:${COLORS.ink};">${html}</p>`;
  const button = letter.button
    ? `<table role="presentation" cellspacing="0" cellpadding="0" border="0" align="center" style="margin:22px auto;">
        <tr><td style="border-radius:8px;background:${COLORS.amber};">
          <a href="${letter.button.url}" target="_blank" style="display:inline-block;padding:13px 30px;font-family:${FONT};font-size:16px;font-weight:700;color:${COLORS.amberInk};text-decoration:none;border-radius:8px;">${letter.button.label}</a>
        </td></tr>
      </table>
      <p style="margin:0 0 6px;font-size:12px;line-height:1.6;color:${COLORS.soft};">${letter.button.note}</p>
      <p style="margin:0 0 4px;font-size:12px;line-height:1.5;word-break:break-all;"><a href="${letter.button.url}" style="color:${COLORS.link};">${letter.button.url}</a></p>`
    : '';
  return `<!doctype html>
<html lang="bn">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${letter.heading}</title>
</head>
<body style="margin:0;padding:0;background:${COLORS.paper};">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${letter.preheader}</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:${COLORS.paper};">
<tr><td align="center" style="padding:24px 12px;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background:#ffffff;border:1px solid #d3dbd6;border-radius:12px;overflow:hidden;font-family:${FONT};">
    <tr><td style="background:${COLORS.band};padding:18px 24px;">
      <a href="${origin}" target="_blank" style="font-size:19px;font-weight:700;color:${COLORS.chalk};text-decoration:none;">⚡ বাংলা IoT ল্যাব</a>
      <div style="font-size:12px;color:#c9d6c9;margin-top:2px;">Bangla IoT Lab</div>
    </td></tr>
    <tr><td style="padding:0;line-height:0;font-size:0;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr>
        <td width="50%" style="height:4px;background:${COLORS.red};"></td>
        <td width="50%" style="height:4px;background:${COLORS.blue};"></td>
      </tr></table>
    </td></tr>
    <tr><td style="padding:26px 24px 8px;">
      <h1 style="margin:0 0 12px;font-size:21px;line-height:1.4;color:${COLORS.ink};">${letter.heading}</h1>
      ${letter.body.map(p).join('\n      ')}
      ${button}
    </td></tr>
    <tr><td style="padding:8px 24px 22px;">
      <div style="border-top:1px solid ${COLORS.line};padding-top:14px;font-size:13px;line-height:1.6;color:${COLORS.faint};">
        <strong style="color:${COLORS.soft};">${letter.english.heading}</strong> ${letter.english.body}
      </div>
    </td></tr>
    <tr><td style="background:${COLORS.paper};padding:14px 24px;font-size:11px;line-height:1.6;color:${COLORS.faint};">
      ${letter.footer}<br>
      <a href="${origin}" style="color:${COLORS.faint};">বাংলা IoT ল্যাব · Bangla IoT Lab</a>
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

/** The lab's emails for an origin (the site's address). */
export function accountEmails(origin: string) {
  const link = (path: string, token: string) => `${origin}/account/${path}#${token}`;

  return {
    verify: (to: string, name: string, token: string): MailMessage => {
      const url = link('verify', token);
      const safe = escapeHtml(name);
      return {
        to,
        subject: 'বাংলা IoT ল্যাব: অ্যাকাউন্ট চালু করো / Confirm your email',
        html: designed(origin, {
          preheader: 'অ্যাকাউন্ট চালু করতে একটা বোতাম চাপো। / One button to start your account.',
          heading: `স্বাগতম, ${safe}!`,
          body: [
            'তোমার বাংলা IoT ল্যাব অ্যাকাউন্ট প্রায় তৈরি। এখানে তুমি সার্কিট বানাবে, প্রোগ্রাম চালাবে আর ধাপে ধাপে পাঠ শেষ করবে। অ্যাকাউন্ট চালু করতে নিচের বোতাম চাপো।',
          ],
          button: {
            label: 'অ্যাকাউন্ট চালু করো',
            url,
            note: 'লিংকটা ৪৮ ঘণ্টা কাজ করবে। বোতাম না চললে এই ঠিকানা খোলো:',
          },
          english: {
            heading: `Welcome, ${safe}!`,
            body: 'Press the button above to start your Bangla IoT Lab account. The link works for 48 hours.',
          },
          footer:
            'তুমি অ্যাকাউন্ট না খুলে থাকলে এই ইমেইল উপেক্ষা করো। / If you did not sign up, ignore this email.',
        }),
        text: [
          `স্বাগতম, ${name}!`,
          'তোমার বাংলা IoT ল্যাব অ্যাকাউন্ট চালু করতে এই লিংক খোলো (৪৮ ঘণ্টা কাজ করবে):',
          url,
          '',
          `Welcome, ${name}! Open this link to start your Bangla IoT Lab account (it works for 48 hours):`,
          url,
          '',
          'তুমি অ্যাকাউন্ট না খুলে থাকলে এই ইমেইল উপেক্ষা করো। / If you did not sign up, ignore this email.',
        ].join('\n'),
      };
    },

    alreadyHave: (to: string): MailMessage => {
      const url = `${origin}/account?start=sign-in`;
      return {
        to,
        subject: 'বাংলা IoT ল্যাব: তোমার অ্যাকাউন্ট আগেই আছে / You already have an account',
        html: designed(origin, {
          preheader: 'এই ইমেইলে অ্যাকাউন্ট আগেই আছে। / This email already has an account.',
          heading: 'তোমার অ্যাকাউন্ট আগেই আছে',
          body: [
            'এই ইমেইল দিয়ে কেউ নতুন অ্যাকাউন্ট খুলতে চেয়েছে, কিন্তু এই ইমেইলে অ্যাকাউন্ট আগে থেকেই আছে। সাইন ইন করো; পাসওয়ার্ড মনে না থাকলে সাইন-ইন পাতায় "পাসওয়ার্ড ভুলে গেছ?" বেছে নাও।',
          ],
          button: { label: 'সাইন ইন করো', url, note: 'বোতাম না চললে এই ঠিকানা খোলো:' },
          english: {
            heading: 'You already have an account.',
            body: 'Someone tried to sign up with this email. Sign in, or choose "Forgot password" on the sign-in page.',
          },
          footer: 'তুমি না হলে কিছু করতে হবে না। / If it was not you, there is nothing to do.',
        }),
        text: [
          'এই ইমেইল দিয়ে কেউ নতুন অ্যাকাউন্ট খুলতে চেয়েছে, কিন্তু অ্যাকাউন্ট আগেই আছে। পাসওয়ার্ড মনে না থাকলে সাইন-ইন পাতায় "পাসওয়ার্ড ভুলে গেছ?" বেছে নাও।',
          url,
          '',
          'Someone tried to sign up with this email, but it already has an account. If you forgot the password, choose "Forgot password" on the sign-in page.',
          '',
          'তুমি না হলে কিছু করতে হবে না। / If it was not you, there is nothing to do.',
        ].join('\n'),
      };
    },

    approve: (to: string, nickname: string, username: string, token: string): MailMessage => {
      const url = link('approve', token);
      const nick = escapeHtml(nickname);
      const user = escapeHtml(username);
      return {
        to,
        subject: `বাংলা IoT ল্যাব: ${nickname}-এর অ্যাকাউন্ট অনুমোদন / Approve ${nickname}'s account`,
        html: designed(origin, {
          preheader: `${nick} বাংলা IoT ল্যাবে অ্যাকাউন্ট খুলতে আপনার অনুমোদন চায়।`,
          heading: `${nick}-এর অ্যাকাউন্ট অনুমোদন`,
          body: [
            `"<strong>${nick}</strong>" (সাইন-ইন নাম <strong>${user}</strong>) বাংলা IoT ল্যাবে নিজের অ্যাকাউন্ট খুলতে চায় এবং আপনাকে অভিভাবক হিসেবে দেখিয়েছে।`,
            'ল্যাব শিক্ষার্থীর ইমেইল, ফোন নম্বর বা আসল নাম রাখে না। আপনার ইমেইল রাখা হয় শুধু এই অনুমোদন আর পাসওয়ার্ড ভুলে গেলে নতুন পাসওয়ার্ডের জন্য।',
          ],
          button: {
            label: 'দেখে অনুমোদন দিন',
            url,
            note: 'লিংকটা ৭ দিন কাজ করবে। বোতাম না চললে এই ঠিকানা খুলুন:',
          },
          english: {
            heading: `Approve ${nick}'s account.`,
            body: `"${nick}" (sign-in name ${user}) wants an account of their own on Bangla IoT Lab and named you as their parent or guardian. The lab keeps no email, phone number or real name of theirs. The link works for 7 days.`,
          },
          footer: `আপনি এই শিক্ষার্থীকে না চিনলে এই ইমেইল উপেক্ষা করুন; অ্যাকাউন্ট চালু হবে না। যেকোনো সময় অ্যাকাউন্টটি বন্ধ করতে: <a href="${origin}/account/guardian" style="color:${COLORS.faint};">${origin}/account/guardian</a>`,
        }),
        text: [
          `"${nickname}" (সাইন-ইন নাম ${username}) বাংলা IoT ল্যাবে নিজের অ্যাকাউন্ট খুলতে চায় এবং আপনাকে অভিভাবক হিসেবে দেখিয়েছে। ল্যাব তার ইমেইল, ফোন নম্বর বা আসল নাম রাখে না; আপনার ইমেইল রাখা হয় শুধু অনুমোদন আর পাসওয়ার্ড ভুলে গেলে নতুন পাসওয়ার্ডের জন্য।`,
          'দেখে অনুমোদন দিতে এই লিংক খুলুন (৭ দিন কাজ করবে):',
          url,
          '',
          `"${nickname}" (sign-in name ${username}) wants an account of their own on Bangla IoT Lab and named you as their parent or guardian. To read more and approve, open this link (it works for 7 days):`,
          url,
          '',
          'আপনি এই শিক্ষার্থীকে না চিনলে এই ইমেইল উপেক্ষা করুন; অ্যাকাউন্ট চালু হবে না। / If you do not know this learner, ignore this email; the account stays closed.',
          `যেকোনো সময় অ্যাকাউন্টটি বন্ধ করতে / To close the account at any time: ${origin}/account/guardian`,
        ].join('\n'),
      };
    },

    reset: (to: string, name: string, token: string, forLearner: boolean): MailMessage => {
      const url = link('reset', token);
      const safe = escapeHtml(name);
      return {
        to,
        subject: 'বাংলা IoT ল্যাব: নতুন পাসওয়ার্ড / Set a new password',
        html: designed(origin, {
          preheader: 'নতুন পাসওয়ার্ড ঠিক করার লিংক, ১ ঘণ্টা কাজ করবে।',
          heading: 'নতুন পাসওয়ার্ড',
          body: [
            forLearner
              ? `আপনি যার অভিভাবক, সেই "<strong>${safe}</strong>"-এর অ্যাকাউন্টের নতুন পাসওয়ার্ড ঠিক করতে নিচের বোতাম চাপুন।`
              : `${safe}, তোমার অ্যাকাউন্টের নতুন পাসওয়ার্ড ঠিক করতে নিচের বোতাম চাপো।`,
          ],
          button: {
            label: 'নতুন পাসওয়ার্ড ঠিক করো',
            url,
            note: 'লিংকটা ১ ঘণ্টা কাজ করবে। বোতাম না চললে এই ঠিকানা খোলো:',
          },
          english: {
            heading: 'Set a new password.',
            body: forLearner
              ? `Press the button above to set a new password for "${safe}", the learner whose guardian you are. The link works for one hour.`
              : 'Press the button above to set a new password. The link works for one hour.',
          },
          footer:
            'তুমি না চাইলে কিছু করতে হবে না; পুরোনো পাসওয়ার্ডই কাজ করবে। / If you did not ask, there is nothing to do; the old password still works.',
        }),
        text: [
          forLearner
            ? `আপনি যার অভিভাবক, সেই "${name}"-এর অ্যাকাউন্টের নতুন পাসওয়ার্ড ঠিক করতে এই লিংক খুলুন (১ ঘণ্টা কাজ করবে):`
            : `${name}, নতুন পাসওয়ার্ড ঠিক করতে এই লিংক খোলো (১ ঘণ্টা কাজ করবে):`,
          url,
          '',
          forLearner
            ? `To set a new password for "${name}", the learner whose guardian you are, open this link (it works for one hour):`
            : `${name}, open this link to set a new password (it works for one hour):`,
          url,
          '',
          'তুমি না চাইলে কিছু করতে হবে না; পুরোনো পাসওয়ার্ডই কাজ করবে। / If you did not ask, there is nothing to do; the old password still works.',
        ].join('\n'),
      };
    },

    close: (to: string, nickname: string, username: string, token: string): MailMessage => {
      const url = link('close', token);
      const nick = escapeHtml(nickname);
      const user = escapeHtml(username);
      return {
        to,
        subject: `বাংলা IoT ল্যাব: ${nickname}-এর অ্যাকাউন্ট বন্ধ করা / Close ${nickname}'s account`,
        html: designed(origin, {
          preheader: `${nick}-এর অ্যাকাউন্ট বন্ধ করার লিংক, ২৪ ঘণ্টা কাজ করবে।`,
          heading: `${nick}-এর অ্যাকাউন্ট বন্ধ করা`,
          body: [
            `"<strong>${nick}</strong>" (সাইন-ইন নাম <strong>${user}</strong>)-এর অ্যাকাউন্ট বন্ধ করতে নিচের বোতাম চাপুন। বন্ধ করলে আর কেউ এতে সাইন ইন করতে পারবে না।`,
          ],
          button: {
            label: 'অ্যাকাউন্ট বন্ধ করুন',
            url,
            note: 'লিংকটা ২৪ ঘণ্টা কাজ করবে। বোতাম না চললে এই ঠিকানা খুলুন:',
          },
          english: {
            heading: `Close ${nick}'s account.`,
            body: `Press the button above to close the account of "${nick}" (sign-in name ${user}). Once closed, no one can sign in to it. The link works for 24 hours.`,
          },
          footer: 'আপনি না চাইলে কিছু করতে হবে না। / If you did not ask, there is nothing to do.',
        }),
        text: [
          `"${nickname}" (সাইন-ইন নাম ${username})-এর অ্যাকাউন্ট বন্ধ করতে এই লিংক খুলুন (২৪ ঘণ্টা কাজ করবে)। বন্ধ করলে আর সাইন ইন করা যাবে না।`,
          url,
          '',
          `To close the account of "${nickname}" (sign-in name ${username}), open this link (it works for 24 hours). Once closed, no one can sign in to it.`,
          url,
          '',
          'আপনি না চাইলে কিছু করতে হবে না। / If you did not ask, there is nothing to do.',
        ].join('\n'),
      };
    },
  };
}
