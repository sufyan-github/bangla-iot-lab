import type { Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { Static, TSchema } from 'typebox';
import { Value } from 'typebox/value';

/**
 * The request's JSON body, checked against a schema (the same TypeBox schemas
 * as apps/api). A body that does not fit is a 400 that says what is wrong.
 * TypeBox's checker runs here without compiling code, which Workers forbid.
 */
export async function body<T extends TSchema>(c: Context, schema: T): Promise<Static<T>> {
  let data: unknown;
  try {
    data = await c.req.json();
  } catch {
    throw new HTTPException(400, { message: 'body must be JSON' });
  }
  if (!Value.Check(schema, data)) {
    const first = Value.Errors(schema, data)[0];
    throw new HTTPException(400, {
      message: first ? `${first.instancePath || 'body'} ${first.message}` : 'body is not valid',
    });
  }
  return data as Static<T>;
}
