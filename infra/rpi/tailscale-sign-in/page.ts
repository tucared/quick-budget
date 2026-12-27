// The page people see, and the script that leads a signed-out Roam page to it.
import { SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";

const KEY = JSON.stringify(SIGN_IN_STORAGE);

/** On a signed-out Roam page: go to the sign-in page, only when this Tailscale account is connected to someone. */
export const signedOutScript = (path: string): string => `(() => {
	if (location.protocol !== "https:" || location.pathname.startsWith("/_pi-roam/")) return;
	fetch(${JSON.stringify(`${path}state`)}, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
		.then((r) => (r.ok ? r.json() : undefined))
		.then((s) => { if (s?.connected) location.replace(${JSON.stringify(path)} + "#" + location.pathname + location.search); })
		.catch(() => {});
})();`;

export const page = (path: string, nonce: string): string => `<!doctype html>
<html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Pi Roam</title>
<link rel="stylesheet" href="/fonts/elanor/niphra-sans.css"><link rel="stylesheet" href="/tokens.css">
<link rel="stylesheet" href="${path}page.css">
<main><p id="text">Checking your Tailscale account…</p><button id="main" hidden></button><button id="other" class="quiet" hidden></button></main>
<script nonce="${nonce}">
const byId = (id) => document.getElementById(id);
const kept = localStorage.getItem(${KEY});
const post = async (act) => {
	const headers = { "content-type": "application/json" };
	if (kept) headers.authorization = "Bearer " + kept;
	const r = await fetch(${JSON.stringify(path)} + act, { method: "POST", headers, body: "{}" });
	if (!r.ok) throw new Error(String(r.status));
	return r.json();
};
// Only a path of this same site: the fragment is anyone's to write.
const back = () => {
	try {
		const to = new URL(location.hash.slice(1) || "/", location.origin);
		return to.origin === location.origin ? to.pathname + to.search : "/";
	} catch { return "/"; }
};
const button = (id, label, run) => {
	const b = byId(id);
	b.hidden = false; b.disabled = false; b.textContent = label;
	b.onclick = async () => { b.disabled = true; try { await run(); } catch { say("That didn't work. Reload the page to try again."); } };
};
const say = (text) => { byId("text").textContent = text; byId("main").hidden = byId("other").hidden = true; };
const open = () => location.replace(back());
const show = async () => {
	const s = await post("state");
	if (!s.account) return say("Tailscale didn't say who you are. Open Roam at its Tailscale address, with Tailscale on.");
	if (s.connected && !s.signedIn) {
		say("Tailscale account: " + s.account);
		return button("main", "Continue as " + s.connected, async () => {
			const { token } = await post("sign-in");
			localStorage.setItem(${KEY}, token);
			open();
		});
	}
	if (!s.signedIn) return say(s.account + " isn't connected to anyone here. Sign in to Roam once with a link, then open this page again.");
	if (s.connected && !s.same) return say(s.account + " is connected to " + s.connected + ", but this browser is signed in as " + s.signedIn + ".");
	if (s.connected) {
		say(s.account + " is connected to you, " + s.signedIn + ". After you clear this browser, open Roam and tap Continue.");
		button("main", "Open Roam", open);
		return button("other", "Disconnect", async () => { await post("disconnect"); await show(); });
	}
	say("Connect " + s.account + " to " + s.signedIn + "? Any device using this Tailscale account can then sign in as you.");
	button("main", "Connect", async () => { await post("connect"); await show(); });
};
show().catch(() => say("Roam didn't answer. Reload the page to try again."));
</script>`;

export const CSS = Buffer.from(`
/* The font of Roam's own pages. */
:root { --semantic-font-family-ui: var(--primitive-font-family-sans-serif); }
body { margin: 0; min-block-size: 100dvh; display: grid; place-items: center; background: var(--semantic-color-background-canvas);
	color: var(--semantic-color-text-primary); font: var(--semantic-typography-ui-primary); }
main { box-sizing: border-box; inline-size: min(100%, 26rem); padding: 1.5rem; display: grid; gap: .75rem; }
p { margin: 0; overflow-wrap: anywhere; }
button { min-block-size: 48px; border: 0; border-radius: var(--semantic-dimension-radius-small); font: inherit; cursor: pointer;
	background: var(--semantic-color-background-fill-primary); color: var(--semantic-color-text-on-primary-fill); }
button.quiet { background: none; color: var(--semantic-color-text-secondary); }
[hidden] { display: none; }
`);
