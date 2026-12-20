/**
 * True when D1 refused a row for breaking a unique index. Drizzle wraps D1's
 * error in its own, so the cause is looked at too.
 */
export function isUniqueViolation(error: unknown): boolean {
  for (let e: unknown = error, depth = 0; e && depth < 4; depth++) {
    if (/UNIQUE constraint failed/i.test(String((e as { message?: unknown }).message ?? ''))) {
      return true;
    }
    e = (e as { cause?: unknown }).cause;
  }
  return false;
}
