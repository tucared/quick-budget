#!/usr/bin/env bash
# Tests who the Tailscale sign-in lets in, on a new Roam that is thrown away. containers.sh runs it in Roam's image.
# To run it elsewhere: `pi-roam` on the PATH, and PLUGIN=the plugin's folder.
set -euo pipefail
plugin=${PLUGIN:-/usr/local/share/tailscale-sign-in}
port=18787
site=https://roam.test:8443
path=/_pi-roam/sign-in/tailscale
t=$(mktemp -d)
trap 'pi-roam stop --dir "$t/pi" >/dev/null 2>&1 || true; rm -rf "$t"' EXIT
bad() { echo "FAIL  $1"; cat "$t/log"; exit 1; }

mkdir -p "$t/pi/plugins/friend"
cp -r "$plugin" "$t/pi/plugins/tailscale-sign-in"
# A second person, who is not the owner. Making one with an invite needs a browser.
cat > "$t/pi/plugins/friend/plugin.json" <<'X'
{ "name": "test.friend", "version": "1.0.0", "title": "Friend", "description": "Makes a person, for a test." }
X
cat > "$t/pi/plugins/friend/server.ts" <<'X'
import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { People } from "@earendil-works/pi-roam/v1/server";
import { SignIns, SignInProviders } from "@earendil-works/pi-roam/v1/server/sign-in";
const friend = plugin("test.friend");
const messages = friend.messages({ en: { title: "Friend" } });
export default defineFacet((host) => {
	contribute(host, friend.id("provider"), (self) => {
		self.contribute(SignInProviders, {
			name: "friend",
			title: messages.message("title"),
			routes: {
				"POST /": async (_request, ctx) => {
					const madeBy = { kind: "plugin", plugin: friend.name, name: "friend" } as never;
					const person = await (await ctx.get(People, {})).createPerson({ name: "Friend", madeBy }, ctx);
					const made = { person, name: "Friend", provider: "friend", subject: person, label: "", kind: "browser" } as const;
					return { kind: "json", value: { token: (await (await ctx.get(SignIns, {})).issue(made, ctx)).token } };
				},
			},
		});
	});
});
X

start() {
  pi-roam server --dir "$t/pi" --port "$port" --public-host roam.test:8443 >> "$t/log" 2>&1 &
  for _ in {1..90}; do
    [[ $(curl -s --noproxy '*' -o /dev/null -w '%{http_code}' "http://127.0.0.1:$port$path/") != 200 ]] || return 0
    sleep 1
  done
  bad "Roam doesn't start with the plugin"
}
# A request as it arrives after `tailscale serve`. An empty account: Tailscale named nobody.
post() { # path, Tailscale account, Roam token, page that sends it, then curl's options
  local to=$1 account=$2 token=$3 from=${4:-$site} body=${body:-'{}'}
  shift $(($# < 4 ? $# : 4))
  curl -s --noproxy '*' -m 20 -w ' %{http_code}' -X POST -d "$body" -H 'Content-Type: application/json' -H "Host: ${site#https://}" \
    -H "Origin: $from" ${account:+-H "Tailscale-User-Login: $account"} ${token:+-H "Authorization: Bearer $token"} "$@" "http://127.0.0.1:$port$to"
}
token_in() { sed -nE 's/.*"token":"([^"]+)".*/\1/p' <<<"$1"; }
expect() { # what, what the answer must contain, the answer
  [[ $3 == *"$2"* ]] || bad "$1: expected $2, got $(sed -E 's/"token":"[^"]+"/"token":"..."/' <<<"$3")"
  echo "  ok    $1"
}

start
link=$(pi-roam login --link --dir "$t/pi" | grep -oE 'sign-in/owner/#[^[:space:]]+' | head -n 1)
owner=$(token_in "$(body="{\"token\":\"${link#*#}\"}" post /_pi-roam/sign-in/owner/ "" "")")
friend=$(token_in "$(post /_pi-roam/sign-in/friend/ "" "")")
[[ -n $owner && -n $friend ]] || bad "the test has no owner or no friend"

expect "an account nobody connected doesn't get in" 403 "$(post $path/sign-in owner@example.com "")"
expect "a signed-out browser can't connect an account" 403 "$(post $path/connect owner@example.com "")"
expect "the owner connects" 200 "$(post $path/connect owner@example.com "$owner")"
expect "someone else can't take over that account" 403 "$(post $path/connect owner@example.com "$friend")"
expect "someone else can't disconnect it" 403 "$(post $path/disconnect owner@example.com "$friend")"
expect "a friend connects" 200 "$(post $path/connect friend@example.com "$friend")"

back=$(token_in "$(post $path/sign-in owner@example.com "")")
expect "the owner comes back as the same person" '"same":true' "$(post $path/state owner@example.com "${back:-none}")"
expect "that person is the owner, not the friend" '"same":false' "$(post $path/state friend@example.com "${back:-none}")"
back=$(token_in "$(post $path/sign-in Friend@Example.com "")")
expect "the friend comes back as the friend" '"signedIn":"Friend","same":true' "$(post $path/state friend@example.com "${back:-none}")"

expect "another account doesn't get in" 403 "$(post $path/sign-in eve@example.com "")"
expect "no account doesn't get in" 403 "$(post $path/sign-in "" "")"
expect "two accounts at once don't get in" 403 "$(post $path/sign-in eve@example.com "" "$site" -H "Tailscale-User-Login: owner@example.com")"
expect "another website can't sign in" 403 "$(post $path/sign-in owner@example.com "" https://evil.example)"
expect "a page without an address can't sign in" 403 "$(post $path/sign-in owner@example.com "" null)"
expect "localhost doesn't get in by account" 403 "$(curl -s --noproxy '*' -w ' %{http_code}' -X POST -d '{}' -H 'Content-Type: application/json' \
  -H "Origin: http://127.0.0.1:$port" -H 'Tailscale-User-Login: owner@example.com' "http://127.0.0.1:$port$path/sign-in")"

pi-roam stop --dir "$t/pi" >/dev/null
start
expect "a restart keeps who is connected" '"token"' "$(post $path/sign-in owner@example.com "")"
expect "the owner disconnects" 200 "$(post $path/disconnect owner@example.com "$owner")"
expect "a disconnected account doesn't get in" 403 "$(post $path/sign-in owner@example.com "")"
