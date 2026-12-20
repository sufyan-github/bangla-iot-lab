# Deploying the lab-only build

The lab-only build (D-145) is the lab with no server: circuits, the simulation
and its instruments, the logic sheet, every lesson and the ready-made programs,
all kept on the student's device and working offline. It has no sign-in, no
classes and no compiling of one's own code. It fits Cloudflare's free plan:
static files only, no Worker code, no database.

## What you need

- A Cloudflare account (the free plan is enough).
- Wrangler signed in to it: `pnpm --filter @banglalab/web exec wrangler login`,
  then check with `... wrangler whoami`.

## Build

From the repository root:

```bash
VITE_LAB_ONLY=1 pnpm --filter @banglalab/web build:cloudflare
```

The build stops if any private handbook text on the computer would end up in
it, and writes `apps/web/dist/_headers`, whose content security policy lets the
pages talk to the site alone.

The build is about 115 files and 12 MB; the largest file, the ESP32 chip
emulator, is under 5 MB. Cloudflare's limits are 20,000 files a version and
25 MiB a file.

## Try it first

```bash
pnpm --filter @banglalab/web preview:cloudflare
```

This serves the build at http://localhost:4175 in Cloudflare's own runtime,
with the same headers it will have once deployed.

## Deploy

```bash
pnpm --filter @banglalab/web exec wrangler deploy
```

The Worker is named `bangla-iot-lab-web` (in `apps/web/wrangler.jsonc`), so the
first deploy gives an address of the form
`https://bangla-iot-lab-web.<your-subdomain>.workers.dev`. A domain of your own
can be added later in the Cloudflare dashboard, under the Worker's
**Settings → Domains & Routes**.

## After deploying

- Open the address on a computer and on a phone; open the UNO example and press
  Run.
- Load the site once, turn off the network and reload: the lab should still
  open (this is the service worker; some embedded browsers block service
  workers, so check in an ordinary browser).
- To take it down: `wrangler delete bangla-iot-lab-web`, or roll back to an
  earlier version with `wrangler rollback`.
