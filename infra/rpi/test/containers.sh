#!/usr/bin/env bash
# Installs the setup as on the rpi (real containers, real systemd units), then runs `roam check`. For GitHub Actions
# only (.github/workflows/check-rpi.yml): it uses the rpi's own names, so on the rpi it would replace what runs.
set -Eeuo pipefail
[[ ${GITHUB_ACTIONS:-} == true ]] || { echo "Only on GitHub Actions. Here, run scripts.sh."; exit 1; }
rpi="$(cd "$(dirname "$0")/.." && pwd)"
roam="$rpi/roam"
config="$HOME/.config/roam"
all=(roam-front roam quick-budget web web-proxy quick-budget-proxy roam-proxy)
# How many tests of `roam check` must pass. Adding or removing one changes this number, on purpose.
passing=37
bad() { echo "::error::$1"; exit 1; }
# A command that fails without bad(): as an annotation too, so it can be read without the log.
errors=$(mktemp)
exec 2> >(tee "$errors" >&2)
trap 'echo "::error::line $LINENO: $BASH_COMMAND: $(tail -n 3 "$errors" | tr "\n" " ")"' ERR
finish() { # exit code
  stage "" || true
  echo "::notice title=Time per stage::$times"
  [[ $1 == 0 ]] || { podman ps -a; journalctl --user -n 80 --no-pager; "$roam" logs 80; }
}
trap 'finish $?' EXIT

# Starts a stage and ends the one before. The times are an annotation too, so they can be read without the log.
current='' times='' began=0
stage() { # name; empty to end the last one
  [[ -z $current ]] || { times+="$current: $((SECONDS - began)) s. "; echo "      took $((SECONDS - began)) s"; }
  current=$1 began=$SECONDS
  [[ -z $1 ]] || echo "== $1"
}

# The failures of `roam check` and their reasons, on one line, without the expected one.
unexpected() { awk '/^  FAIL  /{ show = !/Supabase Dev answers/ } /^  ok  /{ show = 0 } show' <<<"$1" | tr -s '\n ' ' '; }

# `roam check`, which must fail only on Supabase Dev: its settings here are made up.
expect_good() { # what is tested
  local out
  for _ in 1 2; do # some tests need websites that can have a bad moment
    out=$("$roam" check 2>&1) || true
    if [[ $(sed -n 's/^  FAIL  //p' <<<"$out") == "Supabase Dev answers" && $(grep -c '^  ok  ' <<<"$out") == "$passing" ]]; then
      echo "ok    $1: roam check"
      return
    fi
    echo "$out"
    # As an annotation, so it can be read without the log.
    echo "::warning title=$1::$(unexpected "$out")"
    # What GitHub said: the test itself prints only FAIL.
    podman exec roam ssh -o UserKnownHostsFile=/tmp/roam-check-known-hosts quick-budget 'gh api -i installation/repositories' 2>&1 | grep -iE '^HTTP|rate|retry|message|gh:' || true
    sleep 30
  done
  bad "$1: roam check must have $passing ok, and fail only on Supabase Dev"
}
no_warning() { # what is tested, what `roam` printed
  ! grep -q '^Warning' <<<"$2" || bad "$1: $(grep '^Warning' <<<"$2" | tr '\n' ' ')"
}

restart() { # what is tested
  local out
  out=$("$roam" restart 2>&1) || bad "$1: $out"
  echo "$out"
  no_warning "$1" "$out"
}

stage "Install"
ln -s "$(cd "$rpi/../.." && pwd)" "$HOME/sandbox-src"
mkdir -p "$config" "$HOME/stand-in"
printf "SUPABASE_DEV_REF='madeupproject'\nSUPABASE_DEV_PUBLISHABLE_KEY='made-up'\n" > "$config/.env"
# The real App key must never be here. This stand-in for GitHub gives the job's read-only token instead of the App's.
openssl genrsa -out "$config/github-app.pem" 2048 2>/dev/null
cat > "$HOME/stand-in/curl" <<'X'
#!/bin/sh
cat >/dev/null # roam sends the header on stdin: leaving before it is read fails roam, now and then
case "$*" in *access_tokens) echo "{ \"token\": \"$GITHUB_TOKEN\" }" ;; *) echo '{ "id": 7 }' ;; esac
X
chmod +x "$HOME/stand-in/curl"
real_curl=$(command -v curl)
export PATH="$HOME/stand-in:$PATH"
page() { "$real_curl" -fsS -m 20 -o /dev/null http://127.0.0.1:8787/; }
systemctl --user import-environment PATH GITHUB_TOKEN
# Some GitHub runners have a DNS server of their own, which sends api.github.com to a relay on the runner's 127.0.0.2.
# In a container that address is the container itself. So containers ask public servers, as squid.conf does.
mkdir -p "$HOME/.config/containers"
printf '[containers]\ndns_servers = ["1.1.1.1", "9.9.9.9"]\n' >> "$HOME/.config/containers/containers.conf"
# Ubuntu 26.04's AppArmor has rules for tinyproxy that also apply in containers: it can't read its allowlist, and podman
# can't stop it. The rpi's kernel runs without AppArmor.
[[ ! -e /etc/apparmor.d/tinyproxy ]] || sudo apparmor_parser -R /etc/apparmor.d/tinyproxy
echo 123 | "$roam" github
systemctl --user enable "$rpi/roam.service"

stage "Start, as after a reboot"
systemctl --user start roam.service || bad "roam.service did not start"
# Only what `roam` says itself, with the time of each build.
started=$(journalctl --user -u roam.service -o cat --no-pager | grep -E '^(Built|First start|Started|Warning|Ready)') || true
echo "$started"
times+="$(grep '^Built' <<<"$started" | tr '\n' ',') " || true
no_warning "the first start" "$started"
stage "Tests after a fresh start"
for name in roam-proxy quick-budget-proxy; do
  [[ $(podman inspect -f '{{.State.Running}}' "$name") == true ]] || bad "$name stopped: $(podman logs --tail 3 "$name" 2>&1 | tr '\n' ' ')"
  address=$(podman exec "$name" getent ahostsv4 api.github.com | awk 'NR == 1 { print $1 }') || true
  [[ -n $address && $address != 127.* ]] || bad "$name: api.github.com is '$address': the containers use the runner's DNS"
done
expect_good "a fresh start"
page || bad "Roam's page doesn't answer"
grep -q '/sign-in/owner/#' <<<"$(podman exec roam pi-roam --dir /data/pi)" || bad "Roam gives no sign-in link"
echo "ok    Roam's page and sign-in link"

stage "Tailscale sign-in: who gets in"
podman run --rm --init --network none -v "$rpi/test/tailscale-sign-in.sh:/test.sh:ro" --entrypoint bash localhost/roam /test.sh ||
  bad "the Tailscale sign-in lets in the wrong person, or not the right one"

stage "What roam check can't see"
[[ $(podman port roam-front) == "8787/tcp -> 127.0.0.1:8787" ]] || bad "Roam's port is open to the network: $(podman port roam-front)"
networks=$(for name in "${all[@]}"; do
  echo "$name: $(podman inspect -f '{{range $n, $_ := .NetworkSettings.Networks}}{{$n}} {{end}}' "$name")"
done)
diff - <(sed 's/ *$//' <<<"$networks") <<'X' || bad "a container is on another network than README.md says"
roam-front: roam-egress roam-internal
roam: quick-budget-internal roam-internal web-internal
quick-budget: quick-budget-internal
web: web-internal
web-proxy: web-egress web-internal
quick-budget-proxy: quick-budget-internal roam-egress
roam-proxy: roam-egress roam-internal
X
for network in roam-internal quick-budget-internal web-internal; do
  [[ $(podman network inspect -f '{{.Internal}}' "$network") == true ]] || bad "$network is not internal"
done
for name in "${all[@]}"; do
  [[ $name == roam-front ]] || [[ -z $(podman port "$name") ]] || bad "$name publishes a port"
  status=$(podman exec "$name" cat /proc/1/status)
  grep -qE '^CapBnd:\s*0+$' <<<"$status" || bad "$name has container privileges"
  grep -qE '^NoNewPrivs:\s*1$' <<<"$status" || bad "$name can gain privileges"
done
podman exec quick-budget cat /home/node/.config/pi/AGENTS.md | cmp - "$rpi/machine-instructions.md" || bad "quick-budget has no instructions"
podman exec web cat /home/node/.config/pi/AGENTS.md | cmp - "$rpi/web-instructions.md" || bad "web has no instructions"
echo "ok    ports, networks, privileges, instructions"

stage "On the host, only root and the owner reach Roam"
command -v nft >/dev/null || sudo apt-get install -y -qq nftables >/dev/null
as_nobody() { sudo -u nobody "$real_curl" -sS -m 10 -o /dev/null http://127.0.0.1:8787/ 2>&1; }
as_nobody || bad "another user can't reach Roam even without the firewall: this test proves nothing"
# Only this chain of the real file: the others would cut the runner off. Its owner is not called max.
{ echo "table inet roam_test {"; sed -n '/chain output/,/^\t}/p' "$rpi/host/nftables.conf" | sed "s/max/$USER/"; echo "}"; } | sudo nft -f -
! as_nobody || bad "another user on the host reaches Roam"
page || bad "the firewall blocks the owner"
sudo "$real_curl" -fsS -m 20 -o /dev/null http://127.0.0.1:8787/ || bad "the firewall blocks root, and so Tailscale"
sudo nft delete table inet roam_test
echo "ok    another user is refused, root and the owner are not"

stage "The timer's unit gives a new GitHub token"
systemctl --user is-active --quiet roam-github-token.timer || bad "the timer is off"
podman exec quick-budget rm /home/node/.ssh-server/github-token
systemctl --user start roam-github-token.service || bad "roam-github-token.service failed"
podman exec quick-budget test -s /home/node/.ssh-server/github-token || bad "no new token"
echo "ok    the token comes back"

stage "A restart keeps conversations, work and keys"
keys() { for name in quick-budget web; do podman exec "$name" cat /home/node/.ssh-server/host_key.pub; done; }
before=$(keys)
# Renaming this volume would start Roam empty on the rpi: the name is written here too, on purpose.
podman volume exists roam-spike-data || bad "Roam's data volume has another name"
podman exec roam touch /data/kept
podman exec quick-budget touch /home/node/quick-budget/kept
restart "a restart"
podman exec roam test -e /data/kept || bad "a restart loses Roam's conversations"
podman exec quick-budget test -e /home/node/quick-budget/kept || bad "a restart loses agents' work"
[[ $(keys) == "$before" ]] || bad "a machine changed its SSH host key: Roam would refuse it"
expect_good "after a restart"

stage "roam check notices broken protections"
podman build -q -t localhost/web-proxy -f - "$rpi" <<'X'
FROM localhost/web-proxy
USER root
RUN sed -i '/^http_access deny private/d' /etc/squid/web.conf
USER proxy
X
podman build -q -t localhost/roam-proxy -f - "$rpi" <<'X'
FROM localhost/roam-proxy
USER root
RUN sed -i '/^FilterDefaultDeny/d; /^Filter /d' /etc/tinyproxy/tinyproxy.conf
USER nobody
X
restart "a restart without protections"
podman network connect roam-egress quick-budget
podman network connect web-egress web
# Only these tests: with the protections gone, each of the others would wait for its time limit. The first `ok` is there
# because a dead proxy would fail the tests below it too, and prove nothing.
out=$("$roam" check "quick-budget to Roam (through its proxy)" "quick-budget to the internet without the proxy" "reaches the internet" \
  "a public name that points to the home network" "the internet without the proxy" 2>&1) || true
diff - <(grep -E '^  (ok|FAIL)  ' <<<"$out") <<'X' || { echo "$out"; bad "roam check does not notice broken protections: $(tr -s '\n ' ' ' <<<"$out")"; }
  FAIL  quick-budget to Roam (through its proxy)
  FAIL  quick-budget to the internet without the proxy
  ok    reaches the internet
  FAIL  a public name that points to the home network (uses nip.io)
  FAIL  the internet without the proxy
X
echo "ok    roam check notices all four"
