#!/usr/bin/env bash
# Puts the compiler on Google Cloud Run (D-154), or updates it.
#
#   scripts/deploy-cloud-run.sh <google-project-id>
#
# Needs gcloud signed in (gcloud auth login), billing on for the project, and
# the image built from the repository's root:
#   docker build -f apps/compile-worker/Dockerfile -t banglalab-compile:cloudrun .
#
# It makes no key: that is a step of its own, for the owner (docs/deploy-compiler.md).
set -euo pipefail

project="${1:?usage: deploy-cloud-run.sh <google-project-id>}"
# Priced in the tier the free allowance is counted in.
region="us-central1"
service="banglalab-compile"
caller="banglalab-lab@${project}.iam.gserviceaccount.com"
image="${region}-docker.pkg.dev/${project}/lab/compile:$(git rev-parse --short HEAD)"

run() { gcloud --project "$project" --quiet "$@"; }

run services enable run.googleapis.com artifactregistry.googleapis.com iam.googleapis.com
run artifacts repositories describe lab --location "$region" >/dev/null 2>&1 ||
  run artifacts repositories create lab --location "$region" --repository-format docker

run auth configure-docker "${region}-docker.pkg.dev"
docker tag banglalab-compile:cloudrun "$image"
docker push "$image"

# One sketch at a time in a container, so two students' code never share one;
# at most ten at once; asleep, and free, when nobody compiles. No public access.
run run deploy "$service" --region "$region" --image "$image" --port 4100 \
  --no-allow-unauthenticated --execution-environment gen2 \
  --cpu 1 --memory 1Gi --cpu-throttling --concurrency 1 \
  --min-instances 0 --max-instances 10 --timeout 60

# Who may call it: the lab's server alone, and it may do nothing else.
run iam service-accounts describe "$caller" >/dev/null 2>&1 ||
  run iam service-accounts create banglalab-lab --display-name "Bangla IoT Lab server"
run run services add-iam-policy-binding "$service" --region "$region" \
  --member "serviceAccount:${caller}" --role roles/run.invoker

run run services describe "$service" --region "$region" --format 'value(status.url)'
