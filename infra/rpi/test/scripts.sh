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

sed "s#/data#$t/data#g" "$here/start-roam.sh" > "$t/start-roam.sh"
out=$(run sh "$t/start-roam.sh" 2>&1) || bad "start-roam.sh: $out"
grep -q 'pi-roam started' <<<"$out" || bad "start-roam.sh never starts Roam: $out"
for machine in quick-budget web; do grep -qx "Host $machine" "$t/home/.ssh/config" || bad "no SSH host $machine"; done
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
build) while (($#)); do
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
ok "roam check runs only the tests it is asked for"

touch "$t/down_web"
rm "$t/token"
out=$(roam restart) || bad "roam restart with web down: $out"
[[ -e $t/token ]] || bad "with web down, quick-budget got no GitHub token"
ok "a broken web machine doesn't hold back quick-budget"

for command in status logs help stop; do out=$(roam "$command") || bad "roam $command: $out"; done
out=$(roam menu <<<q) || bad "roam menu: $out"
ok "status, logs, help, stop, menu"
