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

The image is built on the server, which has the faster connection. From the
repository's root, with the change committed:

```bash
git archive HEAD package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json apps/compile-worker packages/board-emulators spikes/esp32-api third_party | gzip | ssh root@SERVER 'rm -rf /root/lab-src && mkdir /root/lab-src && tar -xz -C /root/lab-src'
```

```bash
ssh root@SERVER /root/compiler-vps/build.sh
```

```bash
ssh root@SERVER banglalab-compiler next
```

The first takes some minutes; the compiler in use goes on meanwhile. A change
to sources alone is put on top of the image in use; a change to the
Dockerfile, the packages or the ESP32 toolchain builds the whole image again,
which may need `banglalab-compile:before` deleted first for room. The second puts the new one to use and
prints its health. The one before stays as `banglalab-compile:before`; delete
it when the new one has proved itself, as the disk is small:
`ssh root@SERVER docker rmi banglalab-compile:before`.

## Looking after it

Ubuntu's security updates install themselves, and the compiler starts again
by itself after a restart. To see how it is: `ssh root@SERVER docker logs
--tail 50 banglalab-compiler`. To change the secret: delete
`/etc/banglalab/secret`, run `setup.sh` again, and send it across again.
