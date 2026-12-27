#!/bin/sh
# Entrypoint of the Roam container.
set -eu
umask 077

# Roam's own key for the machines, kept on the data volume. In Roam: "This machine's SSH setup".
mkdir -p /data/machine-ssh "$HOME/.ssh"
[ -f /data/machine-ssh/id_ed25519 ] || ssh-keygen -q -t ed25519 -N '' -C roam -f /data/machine-ssh/id_ed25519
cat > "$HOME/.ssh/config" <<CONFIG
Host quick-budget
  HostName 10.89.9.3
  Port 2222
  User node
  IdentityFile /data/machine-ssh/id_ed25519
  IdentitiesOnly yes

Host web
  HostName 10.89.10.3
  Port 2222
  User node
  IdentityFile /data/machine-ssh/id_ed25519
  IdentitiesOnly yes
CONFIG

# Our plugin, new at each start: Roam loads what is in this folder. A broken one doesn't stop Roam or `roam link`.
mkdir -p /data/pi/plugins
rm -rf /data/pi/plugins/tailscale-sign-in
cp -r /usr/local/share/tailscale-sign-in /data/pi/plugins/
umask 022

# Roam listens on 127.0.0.1 only. The forwarder listens on the front network's address alone, never on the
# machine's network: a machine must not reach Roam's page.
socat TCP-LISTEN:8788,bind=10.89.8.3,fork,reuseaddr TCP:127.0.0.1:8787 &
exec pi-roam server --dir /data/pi --port 8787
