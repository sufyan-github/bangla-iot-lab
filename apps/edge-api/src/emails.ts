import type { MailMessage } from './mail';

/** Emails, Bangla first, then English. Links carry the token after #, so it never reaches a server log. */
export function accountEmails(origin: string) {
  const link = (path: string, token: string) => `${origin}/account/${path}#${token}`;
  return {
    verify: (to: string, name: string, token: string): MailMessage => ({
      to,
      subject: 'বাংলা IoT ল্যাব: ইমেইল যাচাই করুন / Confirm your email',
      text: [
        `${name}, বাংলা IoT ল্যাবে আপনার অ্যাকাউন্ট চালু করতে এই লিংক খুলুন (৪৮ ঘণ্টা কাজ করবে):`,
        link('verify', token),
        '',
        `${name}, open this link to start your Bangla IoT Lab account (it works for 48 hours):`,
        link('verify', token),
        '',
        'আপনি অ্যাকাউন্ট না খুলে থাকলে এই ইমেইল উপেক্ষা করুন। / If you did not sign up, ignore this email.',
      ].join('\n'),
    }),
    alreadyHave: (to: string): MailMessage => ({
      to,
      subject: 'বাংলা IoT ল্যাব: আপনার অ্যাকাউন্ট আগেই আছে / You already have an account',
      text: [
        'এই ইমেইল দিয়ে কেউ নতুন অ্যাকাউন্ট খুলতে চেয়েছে, কিন্তু অ্যাকাউন্ট আগেই আছে। পাসওয়ার্ড মনে না থাকলে সাইন-ইন পাতায় "পাসওয়ার্ড ভুলে গেছি" বেছে নিন।',
        `${origin}/account`,
        '',
        'Someone tried to sign up with this email, but it already has an account. If you forgot the password, choose "Forgot password" on the sign-in page.',
        '',
        'আপনি না হলে কিছু করতে হবে না। / If it was not you, there is nothing to do.',
      ].join('\n'),
    }),
    approve: (to: string, nickname: string, username: string, token: string): MailMessage => ({
      to,
      subject: `বাংলা IoT ল্যাব: ${nickname}-এর অ্যাকাউন্ট অনুমোদন / Approve ${nickname}'s account`,
      text: [
        `"${nickname}" (সাইন-ইন নাম ${username}) বাংলা IoT ল্যাবে নিজের অ্যাকাউন্ট খুলতে চায় এবং আপনাকে অভিভাবক হিসেবে দেখিয়েছে। ল্যাব তার ইমেইল, ফোন নম্বর বা আসল নাম রাখে না; আপনার ইমেইল রাখা হয় শুধু অনুমোদন আর পাসওয়ার্ড ভুলে গেলে নতুন পাসওয়ার্ডের জন্য।`,
        'দেখে অনুমোদন দিতে এই লিংক খুলুন (৭ দিন কাজ করবে):',
        link('approve', token),
        '',
        `"${nickname}" (sign-in name ${username}) wants an account of their own on Bangla IoT Lab and named you as their parent or guardian. The lab keeps no email, phone number or real name of theirs; your email is kept only for this approval and for password resets.`,
        'To read more and approve, open this link (it works for 7 days):',
        link('approve', token),
        '',
        'আপনি এই শিক্ষার্থীকে না চিনলে এই ইমেইল উপেক্ষা করুন; অ্যাকাউন্ট চালু হবে না। / If you do not know this learner, ignore this email; the account stays closed.',
        '',
        `যেকোনো সময় অ্যাকাউন্টটি বন্ধ করতে: ${origin}/account/guardian / To close the account at any time: ${origin}/account/guardian`,
      ].join('\n'),
    }),
    reset: (to: string, name: string, token: string, forLearner: boolean): MailMessage => ({
      to,
      subject: 'বাংলা IoT ল্যাব: নতুন পাসওয়ার্ড / Set a new password',
      text: [
        forLearner
          ? `আপনি যার অভিভাবক, সেই "${name}"-এর অ্যাকাউন্টের নতুন পাসওয়ার্ড ঠিক করতে এই লিংক খুলুন (১ ঘণ্টা কাজ করবে):`
          : `${name}, নতুন পাসওয়ার্ড ঠিক করতে এই লিংক খুলুন (১ ঘণ্টা কাজ করবে):`,
        link('reset', token),
        '',
        forLearner
          ? `To set a new password for "${name}", the learner whose guardian you are, open this link (it works for one hour):`
          : `${name}, open this link to set a new password (it works for one hour):`,
        link('reset', token),
        '',
        'আপনি না চাইলে কিছু করতে হবে না; পুরোনো পাসওয়ার্ড কাজ করবে। / If you did not ask, there is nothing to do; the old password still works.',
      ].join('\n'),
    }),
    close: (to: string, nickname: string, username: string, token: string): MailMessage => ({
      to,
      subject: `বাংলা IoT ল্যাব: ${nickname}-এর অ্যাকাউন্ট বন্ধ করা / Close ${nickname}'s account`,
      text: [
        `"${nickname}" (সাইন-ইন নাম ${username})-এর অ্যাকাউন্ট বন্ধ করতে এই লিংক খুলুন (২৪ ঘণ্টা কাজ করবে)। বন্ধ করলে আর সাইন ইন করা যাবে না।`,
        link('close', token),
        '',
        `To close the account of "${nickname}" (sign-in name ${username}), open this link (it works for 24 hours). Once closed, no one can sign in to it.`,
        link('close', token),
        '',
        'আপনি না চাইলে কিছু করতে হবে না। / If you did not ask, there is nothing to do.',
      ].join('\n'),
    }),
  };
}
