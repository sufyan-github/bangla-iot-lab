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

/** Typed text on one line, for a subject or plain text. */
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Where someone may write to the lab, as in the site's footer. */
const CONTACT = 'sufyan.tech.nexus@gmail.com';

interface Letter {
  /** The line an inbox shows after the subject. */
  preheader: string;
  heading: string;
  /** Facts set out above the paragraphs, as an HTML table. */
  table?: string;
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
      ${letter.table ?? ''}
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

    /** `asTeacher`: they asked for classes, which an account they have can ask for too. */
    alreadyHave: (to: string, asTeacher = false): MailMessage => {
      const url = `${origin}/account?start=sign-in`;
      const classes = 'ক্লাস খুলতে চাইলে সাইন ইন করে নিজের পাতায় “আমি শিক্ষক, ক্লাস খুলতে চাই” চাপুন।';
      return {
        to,
        subject: 'বাংলা IoT ল্যাব: তোমার অ্যাকাউন্ট আগেই আছে / You already have an account',
        html: designed(origin, {
          preheader: 'এই ইমেইলে অ্যাকাউন্ট আগেই আছে। / This email already has an account.',
          heading: 'তোমার অ্যাকাউন্ট আগেই আছে',
          body: [
            'এই ইমেইল দিয়ে কেউ নতুন অ্যাকাউন্ট খুলতে চেয়েছে, কিন্তু এই ইমেইলে অ্যাকাউন্ট আগে থেকেই আছে। সাইন ইন করো; পাসওয়ার্ড মনে না থাকলে সাইন-ইন পাতায় "পাসওয়ার্ড ভুলে গেছ?" বেছে নাও।',
            ...(asTeacher ? [classes] : []),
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
          ...(asTeacher ? [classes] : []),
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

    /** After a password was changed (D-174): to its holder, or a learner's guardian. */
    passwordChanged: (to: string, name: string, forLearner: boolean): MailMessage => {
      const url = `${origin}/account?start=sign-in`;
      const who = forLearner
        ? `আপনি যার অভিভাবক, সেই “${name}”-এর অ্যাকাউন্টের`
        : `${name}, তোমার অ্যাকাউন্টের`;
      const done = 'পাসওয়ার্ড এইমাত্র বদলানো হয়েছে। অন্য সব ডিভাইস থেকে সাইন আউট হয়ে গেছে।';
      const ifNot = forLearner
        ? 'কাজটা আপনাদের না হলে এখনই সাইন-ইন পাতায় “পাসওয়ার্ড ভুলে গেছ?” চেপে নতুন পাসওয়ার্ড ঠিক করুন।'
        : 'তুমি বদলে থাকলে আর কিছু করতে হবে না। তুমি না হলে এখনই সাইন-ইন পাতায় “পাসওয়ার্ড ভুলে গেছ?” চেপে নতুন পাসওয়ার্ড ঠিক করো।';
      const english =
        'If it was not you, choose “Forgot password” on the sign-in page now and set a new one.';
      return {
        to,
        subject: 'বাংলা IoT ল্যাব: পাসওয়ার্ড বদলানো হয়েছে / Your password was changed',
        html: designed(origin, {
          preheader: 'তুমি না বদলালে এখনই নতুন পাসওয়ার্ড ঠিক করো।',
          heading: 'পাসওয়ার্ড বদলানো হয়েছে',
          body: [`${escapeHtml(who)} ${done}`, ifNot],
          button: { label: 'সাইন-ইন পাতা', url, note: 'বোতাম না চললে এই ঠিকানা খোলো:' },
          english: { heading: 'The password was changed.', body: english },
          footer: `সাহায্য লাগলে লেখো: ${CONTACT} / If you need help, write to us.`,
        }),
        text: [
          `${oneLine(who)} ${done}`,
          ifNot,
          url,
          '',
          `The password was changed. ${english}`,
        ].join('\n'),
      };
    },

    /** To the lab's owner: a school waits for approval (D-173). */
    schoolAsked: (
      to: string,
      school: { name: string; district: string | null },
      teacher: { name: string; email: string | null },
      office: string | null,
    ): MailMessage => {
      const rows = [
        ['বিদ্যালয়', school.name],
        ['জেলা', school.district],
        ['শিক্ষক', teacher.name],
        ['ইমেইল', teacher.email],
      ].filter((row): row is [string, string] => Boolean(row[1]));
      const cells = rows.map(
        ([label, value]) =>
          `<tr><td style="padding:5px 14px 5px 0;color:${COLORS.soft};white-space:nowrap;vertical-align:top;">${label}</td><td style="padding:5px 0;font-weight:600;word-break:break-word;">${escapeHtml(value)}</td></tr>`,
      );
      const about =
        'শিক্ষক তাঁর ইমেইল নিশ্চিত করেছেন। আপনি অনুমোদন দিলে তিনি ক্লাস খুলতে আর অন্য শিক্ষককে ডাকতে পারবেন। চেনা না লাগলে আগে ইমেইলে যাচাই করে নিন।';
      return {
        to,
        subject: `নতুন বিদ্যালয় অনুমোদন চেয়েছে: ${oneLine(school.name)}`,
        html: designed(origin, {
          preheader: `${escapeHtml([school.name, school.district].filter(Boolean).join(', '))}। দেখে অনুমোদন দিন।`,
          heading: 'নতুন বিদ্যালয় অনুমোদন চেয়েছে',
          table: `<table role="presentation" cellspacing="0" cellpadding="0" border="0" style="margin:0 0 14px;font-size:15px;line-height:1.5;color:${COLORS.ink};">${cells.join('')}</table>`,
          body: [about],
          ...(office && {
            button: {
              label: 'দপ্তরে গিয়ে দেখুন',
              url: office,
              note: 'অনুমোদন দিতে দপ্তরের “বিদ্যালয়” পাতা খুলুন। বোতাম না চললে এই ঠিকানা:',
            },
          }),
          english: {
            heading: 'A school is waiting for approval.',
            body: `${escapeHtml(school.name)}, asked by ${escapeHtml(teacher.name)}. Open the lab office to look and approve.`,
          },
          footer: 'ল্যাবের মালিক বলে এই ইমেইল পেয়েছেন। / You get this as the lab’s owner.',
        }),
        text: [
          'নতুন বিদ্যালয় অনুমোদন চেয়েছে।',
          ...rows.map(([label, value]) => `${label}: ${oneLine(value)}`),
          '',
          about,
          'অনুমোদন দিতে দপ্তরের “বিদ্যালয়” পাতা খুলুন।',
          ...(office ? [office] : []),
          '',
          `A school is waiting for approval: ${oneLine(school.name)}, asked by ${oneLine(teacher.name)}. Open the lab office to look and approve.`,
        ].join('\n'),
      };
    },

    /** To the school's admin, once, when the owner approves it (D-173). */
    schoolApproved: (to: string, name: string, school: string): MailMessage => {
      const url = `${origin}/account`;
      const steps = [
        '“নতুন ক্লাস”-এ ক্লাসের নাম আর শ্রেণি দিন।',
        'যে কোড আসবে সেটা বোর্ডে লিখে দিন।',
        'আজকের পাঠ বেছে দিন। কে কোন ধাপে আছে, আপনার পাতায় দেখা যাবে।',
      ];
      const nothingElse = 'ছাত্রদের ইমেইল, ফোন নম্বর বা আসল নাম লাগে না, শুধু একটা ডাকনাম।';
      const english =
        'You can now open a class, write its code on the board and choose today’s lesson. Learners need only the code and a nickname.';
      return {
        to,
        subject: 'বাংলা IoT ল্যাব: আপনার বিদ্যালয় অনুমোদন পেয়েছে / Your school is approved',
        html: designed(origin, {
          preheader: 'এখন ক্লাস খুলে ছাত্রদের কোড দিতে পারবেন।',
          heading: 'আপনার বিদ্যালয় অনুমোদন পেয়েছে',
          body: [
            `${escapeHtml(name)}, “<strong>${escapeHtml(school)}</strong>” এখন বাংলা IoT ল্যাবে চালু। প্রথম ক্লাসটা এভাবে শুরু করুন:`,
            steps.map((step, i) => `<strong>${'১২৩'[i]}.</strong> ${step}`).join('<br>'),
            nothingElse,
          ],
          button: { label: 'ক্লাস খুলুন', url, note: 'বোতাম না চললে এই ঠিকানা খুলুন:' },
          english: { heading: 'Your school is approved.', body: english },
          footer: `আপনি এই বিদ্যালয়ের জন্য আবেদন না করে থাকলে আমাদের জানান: ${CONTACT} / If you did not ask for this, please tell us.`,
        }),
        text: [
          `${oneLine(name)}, “${oneLine(school)}” এখন বাংলা IoT ল্যাবে চালু। প্রথম ক্লাসটা এভাবে শুরু করুন:`,
          ...steps.map((step, i) => `${'১২৩'[i]}. ${step}`),
          nothingElse,
          url,
          '',
          `Your school is approved. ${english}`,
          '',
          `আপনি এই বিদ্যালয়ের জন্য আবেদন না করে থাকলে আমাদের জানান / If you did not ask for this, please tell us: ${CONTACT}`,
        ].join('\n'),
      };
    },
  };
}
