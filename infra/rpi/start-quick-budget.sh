#!/bin/bash
# Entrypoint of the quick-budget machine: clone the repo once, then run an SSH server as the user node.
set -euo pipefail
umask 077
state=$HOME/.ssh-server
repo=$HOME/quick-budget
mkdir -p "$state"

# Kept on the volume, so Roam sees the same host key after a rebuild.
[[ -f $state/host_key ]] || ssh-keygen -q -t ed25519 -N '' -C quick-budget -f "$state/host_key"
printf '%s\n' "${ROAM_PUBLIC_KEY:?set by the roam script}" > "$state/authorized_keys"

# SSH sessions don't inherit the container's environment. sshd reads only its first SetEnv line: one line for all.
setenv=SetEnv
for name in GH_TOKEN HTTPS_PROXY HTTP_PROXY https_proxy http_proxy NO_PROXY no_proxy \
  NODE_USE_ENV_PROXY npm_config_ignore_scripts NEXT_TELEMETRY_DISABLED \
  AGENT_BROWSER_EXECUTABLE_PATH AGENT_BROWSER_PROXY AGENT_BROWSER_PROXY_BYPASS; do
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

if [[ ! -e $repo ]]; then
  rm -rf "$repo.partial"
  if git clone https://github.com/tucared/quick-budget "$repo.partial"; then
    mv "$repo.partial" "$repo"
  else
    echo "quick-budget: the clone failed; it is tried again at the next start" >&2
  fi
fi

# Both values are public: the app sends them to every browser. Rewritten at each start, so a new key is picked up.
if [[ -d $repo && -n ${SUPABASE_DEV_URL:-} ]]; then
  printf 'NEXT_PUBLIC_SUPABASE_URL=%s\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY=%s\n' \
    "$SUPABASE_DEV_URL" "$SUPABASE_DEV_PUBLISHABLE_KEY" > "$repo/.env.local"
fi

exec /usr/sbin/sshd -D -e -f "$state/sshd_config"
