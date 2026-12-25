# The lab's compiler on a small server

Decision D-154. The lab's server (`apps/edge-api`, on Cloudflare) passes a
signed-in student's own program to the compiler (`apps/compile-worker`), on a
server with Ubuntu 24.04 and 512 MB. Below, `SERVER` is its address and
`compiler.example.org` a name that points at it (a DNS record of type A; on
Cloudflare, "DNS only").

## Once

```bash
scp -r infra/compiler-vps root@SERVER:/root/
```

```bash
ssh root@SERVER /root/compiler-vps/setup.sh compiler.example.org
```

The lab's server must show the secret that `setup.sh` made. It goes straight
from the one to the other, without being shown. From `apps/edge-api`:

```bash
ssh root@SERVER cat /etc/banglalab/secret | pnpm exec wrangler secret put COMPILE_SECRET -c wrangler.deploy.jsonc
```

And in the live settings of `apps/edge-api`: `COMPILE_URL`, as
`https://compiler.example.org`.

## Each time the compiler changes

```bash
docker build -f apps/compile-worker/Dockerfile -t banglalab-compile:live .
```

```bash
docker save banglalab-compile:live | gzip -1 | ssh root@SERVER 'gunzip | docker load'
```

```bash
ssh root@SERVER banglalab-compiler
```

The last one starts the new compiler and prints its health.

## Looking after it

Ubuntu's security updates install themselves, and the compiler starts again
by itself after a restart. To see how it is: `ssh root@SERVER docker logs
--tail 50 banglalab-compiler`. To change the secret: delete
`/etc/banglalab/secret`, run `setup.sh` again, and send it across again.
