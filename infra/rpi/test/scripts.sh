#!/usr/bin/env bash
# Runs the scripts of this folder with stand-ins for podman, ssh and the rest: seconds, on any Linux, no containers.
# It proves they run to the end. Whether the containers work is containers.sh, on GitHub.
set -euo pipefail
here="$(cd "$(dirname "$0")/.." && pwd)"
t=$(mktemp -d)
trap 'rm -rf "$t"' EXIT
mkdir -p "$t/bin" "$t/home/.config/roam" "$t/data"
ok() { echo "ok    $1"; }
bad() { echo "FAIL  $1"; exit 1; }
stub() { cat > "$t/bin/$1"; chmod +x "$t/bin/$1"; }

for f in "$here"/roam "$here"/start-*.sh "$here"/gh.sh "$here"/test/*.sh; do bash -n "$f" || bad "syntax of $f"; done
ok "syntax"

# ssh-keygen makes the files it is asked for; servers say that they started.
stub ssh-keygen <<'X'
#!/bin/sh
while [ $# -gt 0 ]; do [ "$1" != -f ] || { echo key > "$2"; echo "ssh-ed25519 AAAA" > "$2.pub"; }; shift; done
X
for server in socat pi-roam; do printf '#!/bin/sh\necho "%s started"\n' "$server" | stub "$server"; done

run() { env -i HOME="$t/home" PATH="$t/bin:$PATH" STUB="$t" "$@"; }

sed "s#/data#$t/data#g; s#/usr/local/share#$here#" "$here/start-roam.sh" > "$t/start-roam.sh"
out=$(run sh "$t/start-roam.sh" 2>&1) || bad "start-roam.sh: $out"
grep -q 'pi-roam started' <<<"$out" || bad "start-roam.sh never starts Roam: $out"
for machine in quick-budget web; do grep -qx "Host $machine" "$t/home/.ssh/config" || bad "no SSH host $machine"; done
[[ -f $t/data/pi/plugins/tailscale-sign-in/plugin.json ]] || bad "start-roam.sh doesn't install the Tailscale sign-in"
ok "start-roam.sh"

stub git <<'X'
#!/bin/sh
for last; do :; done; mkdir -p "$last"
X
for machine in quick-budget web; do
  sed 's#^exec /usr/sbin/sshd.*#echo sshd started#' "$here/start-$machine.sh" > "$t/start.sh"
  out=$(run ROAM_PUBLIC_KEY=k HTTPS_PROXY=http://p:1 bash "$t/start.sh" 2>&1) || bad "start-$machine.sh: $out"
  grep -q 'sshd started' <<<"$out" || bad "start-$machine.sh never starts sshd: $out"
  grep -q '^SetEnv .*HTTPS_PROXY=http://p:1' "$t/home/.ssh-server/sshd_config" || bad "start-$machine.sh: sessions get no proxy"
done
rm "$t/bin/git"
ok "start-quick-budget.sh and start-web.sh"

# podman remembers what runs. A file it should mount or build from must exist.
stub podman <<'X'
#!/bin/bash
last=${*: -1}
case $1 in
inspect) [[ -e $STUB/c_$last ]] && echo true ;;
container) [[ -e $STUB/c_$3 ]] ;;
image) [[ -e $STUB/i_${3##*/} ]] ;;
network) [[ $2 != exists ]] ;;
build) [[ ! -e $STUB/no_build ]] || exit 1
  while (($#)); do
    [[ $1 != -t ]] || touch "$STUB/i_${2##*/}"
    [[ $1 != -f || -f $2 ]] || { echo "no file $2"; exit 1; }
    shift
  done ;;
run) for a; do [[ $a != *:ro || -f ${a%%:*} ]] || { echo "no file ${a%%:*}"; exit 1; }; done
  while (($#)); do [[ $1 != --name ]] || touch "$STUB/c_$2"; shift; done ;;
rm) rm -f "$STUB/c_$3" ;;
exec) case "$*" in
  *id_ed25519.pub*) echo "ssh-ed25519 AAAA roam" ;;
  *github-token.new*) cat > "$STUB/token" ;;
  *"roam ssh "*) [[ ! -e $STUB/down_${*: -2:1} ]] ;;
  esac ;;
esac
X
stub systemctl <<<'#!/bin/sh'
stub sleep <<<'#!/bin/sh'
# GitHub: checks the App's signature with a real key, then hands out a token.
stub curl <<'X'
#!/bin/bash
IFS=. read -r head body signature <<<"$(sed 's/.*Bearer //')"
decode() { local x; x=$(tr '_-' '/+' <<<"$1"); while ((${#x} % 4)); do x+==; done; base64 -d <<<"$x"; }
decode "$signature" > "$STUB/signature"
printf %s "$head.$body" | openssl dgst -sha256 -verify "$STUB/public.pem" -signature "$STUB/signature" >/dev/null || exit 22
case "$*" in *access_tokens) echo '{ "token": "ghs_test" }' ;; *) echo '{ "id": 7 }' ;; esac
X
openssl genrsa -out "$t/home/.config/roam/github-app.pem" 2048 2>/dev/null
openssl rsa -in "$t/home/.config/roam/github-app.pem" -pubout -out "$t/public.pem" 2>/dev/null
printf "SUPABASE_DEV_REF='madeupproject'\nSUPABASE_DEV_PUBLISHABLE_KEY='made-up'\n" > "$t/home/.config/roam/.env"
roam() { run "$here/roam" "$@" 2>&1; }

out=$(echo 123 | roam github) || bad "roam github: $out"
out=$(roam start) || bad "roam start: $out"
grep -q '^Ready' <<<"$out" || bad "roam start: $out"
[[ $(cat "$t/token") == ghs_test ]] || bad "quick-budget got no GitHub token"
grep -qF '^madeupproject\.supabase\.co$' "$t/home/.local/share/roam/allowlist.quick-budget" || bad "the Dev project is not on the allowlist"
ok "roam start, with a GitHub token"

out=$(roam check) || true
grep -qE '^(All good|[0-9]+ failed)' <<<"$out" || bad "roam check stops halfway: $out"
ok "roam check runs to the end"

out=$(roam check "npm registry" "reaches the internet") || bad "roam check with names: $out"
[[ $(grep -cE '^  (ok|FAIL)  ' <<<"$out") == 2 ]] || bad "roam check with two names must run two tests: $out"
out=$(roam check "npm registry" "no such test") && bad "roam check accepts a name that no test has: $out"
grep -q 'FAIL  no test has a name that starts with: no such test' <<<"$out" || bad "roam check doesn't say which name is wrong: $out"
ok "roam check runs only the tests it is asked for"

out=$(roam setup) || bad "roam setup: $out"
grep -q 'project_ref=madeupproject&' <<<"$out" || bad "roam setup doesn't print the values for Roam's page: $out"
ok "roam setup"

# A clone that is behind, as on the rpi.
mkdir -p "$t/origin/infra"
cp -R "$here" "$t/origin/infra/rpi"
commit() { git -C "$t/origin" add -A && git -C "$t/origin" -c user.name=t -c user.email=t@t commit -qm "$1"; }
git init -q -b main "$t/origin"
commit first
git clone -q "$t/origin" "$t/clone"
update() { run "$t/clone/infra/rpi/roam" update 2>&1; }
up_to_date() { [[ $(git -C "$t/clone" rev-parse HEAD) == $(git -C "$t/origin" rev-parse HEAD) ]]; }
echo more | tee -a "$t/origin/infra/rpi/README.md" "$t/origin/infra/rpi/test/scripts.sh" "$t/origin/infra/rpi/host/nftables.conf" >/dev/null
commit "docs, tests and host files"
out=$(printf 'n\nn\n' | update) || bad "roam update with new docs, refused: $out"
! up_to_date || bad "roam update installs docs and host files that the owner refused"
out=$(printf 'y\ny\n' | update) || bad "roam update with new docs: $out"
grep -q '^Updated' <<<"$out" && ! grep -q '^Ready' <<<"$out" && up_to_date || bad "roam update with new docs must not restart: $out"
grep -q '^+more' <<<"$out" || bad "roam update doesn't show the changes: $out"
grep -q '^host/ changed' <<<"$out" || bad "roam update doesn't mention the files to install by hand: $out"
echo more >> "$t/origin/infra/rpi/web-instructions.md"
commit "a file that a container mounts"
out=$(printf 'n\nn\n' | update) || bad "roam update, refused: $out"
! up_to_date || bad "roam update installs what the owner refused"
out=$(printf 'n\ny\n' | update) || bad "roam update: $out"
grep -q '^Ready' <<<"$out" && up_to_date || bad "roam update must restart for a mounted file: $out"
out=$(update </dev/null) || bad "roam update with nothing new: $out"
grep -q '^Already' <<<"$out" || bad "roam update with nothing new: $out"
ok "roam update restarts only when it must"

echo more >> "$t/origin/infra/rpi/web-instructions.md"
commit "a change whose build fails"
touch "$t/no_build"
out=$(printf 'n\ny\n' | update) && bad "roam update hides a failed build: $out"
rm "$t/no_build"
echo more >> "$t/origin/infra/rpi/README.md"
commit "docs, after the failed build"
out=$(printf 'n\ny\n' | update) || bad "roam update after a failed build: $out"
grep -q '^Ready' <<<"$out" || bad "roam update after a failed build must rebuild: $out"
out=$(update </dev/null) || bad "roam update after the rebuild: $out"
grep -q '^Already' <<<"$out" || bad "roam update still sees an unfinished rebuild: $out"
ok "roam update finishes an update that failed"

touch "$t/down_web"
rm "$t/token"
out=$(roam restart) || bad "roam restart with web down: $out"
[[ -e $t/token ]] || bad "with web down, quick-budget got no GitHub token"
ok "a broken web machine doesn't hold back quick-budget"

out=$(roam check "npm registry") || bad "with web down, a test of quick-budget fails: $out"
out=$(roam check "the internet without the proxy") && bad "a machine that is down looks blocked: $out"
grep -q 'why: web does not answer' <<<"$out" || bad "roam check doesn't say that web is down: $out"
ok "roam check with web down"

for command in status logs help stop; do out=$(roam "$command") || bad "roam $command: $out"; done
out=$(roam menu <<<q) || bad "roam menu: $out"
ok "status, logs, help, stop, menu"
