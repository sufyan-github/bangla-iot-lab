/**
 * A stand-in for Cloudflare Access, for development and browser tests only
 * (D-175): it publishes a key made for this run, and passes requests on to the
 * office with a token for OFFICE_EMAIL, as Access does once someone has signed
 * in. With OFFICE_EMAIL empty it passes them on with none.
 *
 *   PORT=4190 OFFICE=http://localhost:4191 OFFICE_EMAIL=me@example.com node scripts/access-stand-in.mjs
 */
import { createServer, request as send } from 'node:http';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';

const port = Number(process.env.PORT ?? 4190);
const office = new URL(process.env.OFFICE ?? 'http://localhost:4191');
const address = `http://localhost:${port}`;
const { publicKey, privateKey } = await generateKeyPair('RS256');
const keys = JSON.stringify({
  keys: [{ ...(await exportJWK(publicKey)), kid: 'dev', alg: 'RS256' }],
});

createServer(async (incoming, outgoing) => {
  if (incoming.url === '/cdn-cgi/access/certs') {
    outgoing.writeHead(200, { 'content-type': 'application/json' }).end(keys);
    return;
  }
  const headers = { ...incoming.headers };
  delete headers['cf-access-jwt-assertion'];
  // A test may say who is signed in; otherwise the one this was started for.
  const email = headers['x-stand-in-email'] ?? process.env.OFFICE_EMAIL;
  if (email) {
    headers['cf-access-jwt-assertion'] = await new SignJWT({ email })
      .setProtectedHeader({ alg: 'RS256', kid: 'dev' })
      .setIssuer(address)
      .setAudience('office-in-development')
      .setExpirationTime('5m')
      .sign(privateKey);
  }
  const passed = send(
    {
      host: office.hostname,
      port: office.port,
      path: incoming.url,
      method: incoming.method,
      headers,
    },
    (answer) => {
      outgoing.writeHead(answer.statusCode ?? 502, answer.headers);
      answer.pipe(outgoing);
    },
  );
  passed.on('error', () => outgoing.writeHead(502).end('the office is not running'));
  incoming.pipe(passed);
}).listen(port, () =>
  console.log(`the office, as ${process.env.OFFICE_EMAIL ?? 'no one'}: ${address}`),
);
