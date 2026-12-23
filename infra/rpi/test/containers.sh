#!/usr/bin/env bash
# Builds and starts the real containers with the real `roam` command, then runs `roam check`. For GitHub Actions
# (.github/workflows/rpi.yml): it uses the same names as the rpi, so there it would replace the running ones.
set -euo pipefail
[[ ${GITHUB_ACTIONS:-} == true ]] || { echo "Only on GitHub Actions. Here, run quick.sh."; exit 1; }
here="$(cd "$(dirname "$0")/.." && pwd)"
roam="$here/roam"
bad() { echo "::error::$1"; exit 1; }
trap '[[ $? == 0 ]] || { podman ps -a; "$roam" logs 80; }' EXIT

# Runs `roam check` and compares its failures with the ones expected here.
expect() { # what is tested, the failures expected (one per line)
  local out failed
  out=$("$roam" check 2>&1) || true
  echo "$out"
  grep -qE '^(All good|[0-9]+ failed)' <<<"$out" || bad "$1: roam check stopped halfway"
  failed=$(sed -n 's/^  FAIL  //p' <<<"$out")
  [[ $failed == "$2" ]] || bad "$1: expected these failures: [$2], got: [$failed]"
}
give_token() { # the job's read-only token stands in for the App's
  printf %s "$GITHUB_TOKEN" | podman exec -i quick-budget sh -c 'umask 077; cat > /home/node/.ssh-server/github-token'
}
# There are no Supabase Dev settings here.
no_dev="Supabase Dev answers"

echo "== Build and start"
"$roam" start
give_token
expect "a fresh start" "$no_dev"

echo "== Roam's page"
curl -fsS -m 20 -o /dev/null http://127.0.0.1:8787/ || bad "Roam's page doesn't answer"
podman exec roam pi-roam --dir /data/pi | grep -q '/sign-in/owner/#' || bad "Roam gives no sign-in link"

echo "== A restart keeps what it must"
keys() { for m in quick-budget web; do podman exec "$m" cat /home/node/.ssh-server/host_key.pub; done; }
before=$(keys)
podman exec quick-budget touch /home/node/quick-budget/kept
"$roam" restart
give_token
[[ $(keys) == "$before" ]] || bad "a machine changed its SSH host key: Roam would refuse it"
podman exec quick-budget test -e /home/node/quick-budget/kept || bad "the clone was lost"
expect "after a restart" "$no_dev"

echo "== The check must notice a proxy that lets private addresses through"
podman build -q -t localhost/web-proxy -f - "$here" <<<"FROM localhost/web-proxy
USER root
RUN sed -i '/^http_access deny private/d' /etc/squid/web.conf
USER proxy"
"$roam" restart
give_token
out=$("$roam" check 2>&1) || true
grep -q 'FAIL  a public name that points to the home network' <<<"$out" || bad "roam check did not notice: $out"
