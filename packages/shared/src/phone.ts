/**
 * Mobile numbers, as people type them (D-150): with spaces or dashes, in
 * Bangla digits, and in Bangladesh with or without the country code. Kept in
 * one form, "+8801XXXXXXXXX", so the same number is always the same text.
 */
const BANGLA_DIGITS = '০১২৩৪৫৬৭৮৯';

/** The number in its one form, or null when it is not a mobile number. */
export function normalisePhone(typed: string): string | null {
  const text = typed
    .replace(/[০-৯]/g, (digit) => String(BANGLA_DIGITS.indexOf(digit)))
    .replace(/[\s().-]/g, '');
  const local = /^(?:\+?88|0088)?(01[3-9]\d{8})$/.exec(text);
  if (local) return `+88${local[1]}`;
  // Any other country: with its code, as "+" and 8 to 15 digits. A number of
  // Bangladesh that got this far is a wrong one, not a foreign one.
  return /^\+(?!880)[1-9]\d{7,14}$/.test(text) ? text : null;
}
