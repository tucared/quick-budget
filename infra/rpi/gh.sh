#!/bin/sh
# `gh` on the machine, also used by git. The token lasts an hour and is replaced from the host, so it is read each time.
if ! GH_TOKEN=$(cat "$HOME/.ssh-server/github-token" 2>/dev/null); then
  echo "gh: no GitHub token on this machine. Ask the user to run 'roam github-token' on the Raspberry Pi." >&2
  exit 1
fi
export GH_TOKEN
exec /usr/local/libexec/gh "$@"
