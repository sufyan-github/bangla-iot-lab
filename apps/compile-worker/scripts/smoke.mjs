// A quick check of a running compile worker over HTTP, wherever it runs: in
// Docker here, behind the Cloudflare gateway (D-124), or deployed.
//
//   node scripts/smoke.mjs [url]          default http://127.0.0.1:4100
//
// COMPILE_SECRET, when set, is sent as the gateway's shared secret. Exits 1 if
// any check fails. Sends only the lab's own example programs.
import { readFileSync } from 'node:fs';

const url = (process.argv[2] ?? 'http://127.0.0.1:4100').replace(/\/$/, '');
const fixtures = new URL('../../../packages/board-emulators/fixtures/', import.meta.url);
const headers = {
  'content-type': 'application/json',
  ...(process.env.COMPILE_SECRET ? { 'x-compile-secret': process.env.COMPILE_SECRET } : {}),
};

const arduinoBlink = `void setup() { pinMode(13, OUTPUT); }
void loop() { digitalWrite(13, HIGH); delay(500); digitalWrite(13, LOW); delay(500); }
`;

const checks = [
  {
    name: 'UNO, C',
    body: {
      board: 'uno',
      language: 'c',
      source: readFileSync(new URL('blink.c', fixtures), 'utf8'),
    },
  },
  {
    name: 'UNO, Arduino sketch',
    body: { board: 'uno', language: 'arduino', source: arduinoBlink },
  },
  {
    name: 'ESP32, Arduino sketch',
    body: {
      board: 'esp32',
      language: 'arduino',
      source: readFileSync(new URL('esp32-starters/blink.ino', fixtures), 'utf8'),
    },
  },
];

let failed = false;
const health = await fetch(`${url}/health`, { headers });
console.log(`health ${health.status}`, health.ok ? JSON.stringify(await health.json()) : '');
if (!health.ok) failed = true;

for (const check of checks) {
  const started = Date.now();
  const response = await fetch(`${url}/compile`, {
    method: 'POST',
    headers,
    body: JSON.stringify(check.body),
  });
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const body = await response.json().catch(() => ({}));
  const ok = response.ok && body.ok === true;
  if (!ok) failed = true;
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${check.name}: ${response.status} in ${seconds} s` +
      (ok
        ? body.flashBytes
          ? `, ${body.flashBytes} bytes of flash`
          : ''
        : ` ${JSON.stringify(body).slice(0, 300)}`),
  );
}

// A sketch must not be able to read the machine's files through the compiler.
const peek = await fetch(`${url}/compile`, {
  method: 'POST',
  headers,
  body: JSON.stringify({
    board: 'uno',
    language: 'c',
    source: '#include "/etc/passwd"\nint main(void) { return 0; }\n',
  }),
});
const peekBody = await peek.json().catch(() => ({}));
const leaked = JSON.stringify(peekBody).includes('root:');
if (leaked) failed = true;
console.log(
  `${leaked ? 'FAIL' : 'ok  '} a sketch cannot read /etc/passwd: ${leaked ? 'its text came back' : 'nothing came back'}`,
);

process.exit(failed ? 1 : 0);
