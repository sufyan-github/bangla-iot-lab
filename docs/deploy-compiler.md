# Putting the compiler on Google Cloud Run

Decision D-154. The lab's server (`apps/edge-api`, on Cloudflare) passes a
signed-in student's own program to the compiler (`apps/compile-worker`), which
runs on Google Cloud Run and sleeps when nobody compiles.

## Once, by the owner

1. At <https://console.cloud.google.com>: accept the terms, add a payment
   method (a billing account), and make a project. Note its **project ID**.
2. Under Billing, Budgets & alerts: a budget of $1 for the project, with an
   email at 50%, 90% and 100%. It warns; it does not stop anything.
3. Install the [gcloud command](https://cloud.google.com/sdk/docs/install-sdk)
   and sign in with `gcloud auth login`.

## Each time the compiler changes

```bash
docker build -f apps/compile-worker/Dockerfile -t banglalab-compile:cloudrun .
apps/compile-worker/scripts/deploy-cloud-run.sh <project-id>
```

The last line it prints is the compiler's address. It goes in `COMPILE_URL`, in
the live settings of `apps/edge-api`, with `COMPILE_MONTH_SECONDS`.

## The lab server's key, once

The key goes straight from Google into the Worker's secret, without being
shown or saved in a file. From `apps/edge-api`:

```bash
gcloud iam service-accounts keys create /dev/stdout --project <project-id> --iam-account banglalab-lab@<project-id>.iam.gserviceaccount.com | pnpm exec wrangler secret put COMPILE_KEY -c wrangler.deploy.jsonc
```

If it ever leaks: delete it in the console under IAM, Service accounts, Keys,
and run the line again. All it can do is ask the compiler to compile.

## Checking

Sign in to the lab, change a line of a program and press upload. The month's
use is in the table `compile_months`. Old images can be deleted in Artifact
Registry; the first 0.5 GB is free.
