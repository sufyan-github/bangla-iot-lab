#!/usr/bin/env bash
# Makes a fresh Ubuntu 24.04 server (512 MB is enough) into the lab's compiler
# (D-154). Run on the server, as root; running it again is safe:
#
#   setup.sh <host name>
#
# The host name, such as compiler.example.org, must already point at the
# server, or Caddy cannot get its certificate. The image is brought over
# separately (docs/deploy-compiler.md).
set -euo pipefail
host="${1:?usage: setup.sh <host name>}"
here="$(cd "$(dirname "$0")" && pwd)"
export DEBIAN_FRONTEND=noninteractive

cloud-init status --wait >/dev/null 2>&1 || true

# Room for a burst of compiling on a small server.
if [ ! -e /swapfile ]; then
  fallocate -l 1G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null
  echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi
swapon --show=NAME --noheadings | grep -qx /swapfile || swapon /swapfile
echo 'vm.swappiness=20' >/etc/sysctl.d/60-lab.conf && sysctl -q -p /etc/sysctl.d/60-lab.conf

apt-get -q -y -o DPkg::Lock::Timeout=300 update >/dev/null
apt-get -q -y -o DPkg::Lock::Timeout=300 install docker.io caddy ufw unattended-upgrades >/dev/null

# Only SSH and the web are reached from outside; the compiler listens on the server alone.
ufw allow 22/tcp >/dev/null && ufw allow 80/tcp >/dev/null && ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

# What the lab's server shows at the door. Caddy keeps it: the compiler never sees it,
# so a sketch that includes files cannot find it.
install -d -m 755 /etc/banglalab
[ -s /etc/banglalab/secret ] || (umask 077 && openssl rand -hex 32 >/etc/banglalab/secret)
sed -e "s|HOST_NAME|${host}|" -e "s|DOOR_SECRET|$(cat /etc/banglalab/secret)|" \
  "$here/Caddyfile" >/etc/caddy/Caddyfile
chown root:caddy /etc/caddy/Caddyfile && chmod 640 /etc/caddy/Caddyfile
systemctl enable -q caddy docker && systemctl restart caddy

install -m 755 "$here/run.sh" /usr/local/sbin/banglalab-compiler
# Built programs are kept a week, so that the disk does not fill.
cat >/etc/cron.daily/banglalab-compiler <<'CRON'
#!/bin/sh
docker exec banglalab-compiler find /cache -path '/cache/??/*.json' -mtime +7 -delete
docker image prune -f >/dev/null
CRON
chmod 755 /etc/cron.daily/banglalab-compiler
echo "ready for the image"
