# Running the lab on Cloudflare

The plan (D-118) moves the lab to Cloudflare in five stages, each tested here
first and deployed only on the owner's approval:

1. **The web app on Workers**, as static files. Built.
2. The compile service in Cloudflare Containers. Built and tested here (D-124);
   waits for the owner's account for a test on Cloudflare itself.
3. The server on Workers and D1. Not started; waits for the owner's choice of
   where children's data is stored, and of password hashing.
4. Email through Cloudflare's email service. Not started.
5. A staging site, then production. Not started.

## Stage 1: the web app

From `apps/web`:

```sh
VITE_API_URL=https://api.example.org pnpm build:cloudflare
pnpm preview:cloudflare   # Cloudflare's own runtime, on http://localhost:4175
```

`build:cloudflare` is the ordinary build with two steps around it:

- **Before**, it refuses to run with `BANGLALAB_PRIVATE_LESSONS=1`, which would
  put the handbook in the build.
- **After**, it writes `dist/_headers`, then looks through the build for any
  passage of the private material on this computer (`private/lessons`,
  `data/private`) and stops if it finds one.

The headers it writes:

| Path                                                           | Headers                                                                                                                                                                                                                                                                            |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Everything                                                     | A content security policy (scripts only from the site, WebAssembly allowed for the chip emulator, requests only to the site and the server at `VITE_API_URL`, never in a frame), `nosniff`, a referrer policy, and a permissions policy that allows serial ports to this site only |
| `index.html`, `sw.js`, `registerSW.js`, `manifest.webmanifest` | `no-cache`, so a new version reaches students on their next visit                                                                                                                                                                                                                  |
| `/assets/*`                                                    | Cached for a year: their names change whenever they do                                                                                                                                                                                                                             |

`wrangler.jsonc` serves `dist` with single-page routing: an address that is not
a file is one of the app's own pages.

The browser tests run against this build, served by Cloudflare's runtime:

```sh
pnpm build:cloudflare
pnpm exec playwright test -c playwright.cloudflare.config.ts
```

### The lab alone, with no server

For a free static host (D-145): the lab with no server, no sign-in and no
compiling of the student's own code. Everything else works as usual.

```sh
VITE_LAB_ONLY=1 pnpm build:cloudflare
pnpm e2e:lab-only   # its own browser tests, with no API started
```

Its headers let the pages talk to the site alone.

## Stage 2: the compile service

`apps/compile-gateway` is a Worker with the compile worker's image behind it
as a Cloudflare Container. From `apps/compile-gateway`, with Docker running:

```sh
printf 'COMPILE_SECRET=%s\n' "$(openssl rand -hex 24)" > .dev.vars   # git-ignored
pnpm dev                       # builds the image and starts it, on http://localhost:4180
COMPILE_SECRET=... node ../compile-worker/scripts/smoke.mjs http://localhost:4180
```

To compile through it from the API, start the API with
`COMPILE_WORKER_URL=http://localhost:4180` and `COMPILE_WORKER_SECRET` set to
the same secret.

| What                  | How                                                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| The image             | Debian 13, avr-gcc 14 and clang 19 for the ESP32; the Arduino core and ESP32 board library built in; 2.1 GB                                            |
| Isolation of each job | `COMPILE_SANDBOX=auto`: bubblewrap where the host allows it, else the container; `/health` says which                                                  |
| Between students      | `ISOLATION=student`: a container each, named by a hash of the account; `pool` once bubblewrap works on Cloudflare                                      |
| The gateway           | Only with the shared secret (else 404); only `POST /compile` and `GET /health`; at most 256 KiB; no internet for the container; sleeps after 5 minutes |
| Size                  | `basic`: 1/4 vCPU, 1 GiB, 4 GB disk; at most 20 at once                                                                                                |

Not in the image: real ESP32 firmware for the chip emulator (the emulator
engine), which needs the 1.3 GB ESP32 toolchain.

Deploying needs the owner's Cloudflare account (Workers Paid, for stages 2 to 4) and the owner's approval. No script here deploys.
