#!/bin/bash
# Entrypoint of the web machine: an SSH server as the user node. Nothing else is kept between starts but its host key.
set -euo pipefail
umask 077
state=$HOME/.ssh-server
mkdir -p "$state"

# Kept on a small volume, so Roam sees the same host key after a rebuild.
[[ -f $state/host_key ]] || ssh-keygen -q -t ed25519 -N '' -C web -f "$state/host_key"
printf '%s\n' "${ROAM_PUBLIC_KEY:?set by the roam script}" > "$state/authorized_keys"

# SSH sessions don't inherit the container's environment. sshd reads only its first SetEnv line: one line for all.
setenv=SetEnv
for name in HTTPS_PROXY HTTP_PROXY https_proxy http_proxy NO_PROXY no_proxy; do
  [[ -z ${!name:-} ]] || setenv+=" \"$name=${!name}\""
done

cat > "$state/sshd_config" <<CONFIG
Port 2222
HostKey $state/host_key
AuthorizedKeysFile $state/authorized_keys
PidFile none
AllowUsers node
AuthenticationMethods publickey
PasswordAuthentication no
KbdInteractiveAuthentication no
# One user owns everything here, and node can't change what root owns above it.
StrictModes no
DisableForwarding yes
PermitUserRC no
PrintMotd no
# Every connection comes from Roam's one address: penalties or a low limit would lock it out.
PerSourcePenalties no
MaxStartups 50
$setenv
CONFIG
umask 022

exec /usr/sbin/sshd -D -e -f "$state/sshd_config"
