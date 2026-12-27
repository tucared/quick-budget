// Signs a person back in to Roam after they cleared their browser, by their Tailscale account.
//
// `tailscale serve` puts the visitor's account in Tailscale-User-Login, and drops one that the visitor sent. The header
// is true only because nothing else reaches Roam's port: whoever does can claim to be anyone. `roam check` tests that
// the machines can't, and host/nftables.conf lets only root and the owner on the host.
// Nobody is made here, and no account is written in this repo: a person signed in to Roam connects their own, once.
import { contribute, type Ctx, defineFacet, PersonId, type PiRoamPrincipal, str } from "@earendil-works/pi-roam/v1";
import { type HttpRequest, type HttpResponse, PageHeadScripts, People } from "@earendil-works/pi-roam/v1/server";
import { SIGN_IN_PREFIX, SignInFlow, SignInProviders } from "@earendil-works/pi-roam/v1/server/sign-in";
import { CSS, page, signedOutScript } from "./page.ts";
import { messages, tailscalePlugin } from "./plugin.ts";

const NAME = "tailscale";
const PATH = `${SIGN_IN_PREFIX}${NAME}/`;

/** Which person each Tailscale account is. */
const Accounts = tailscalePlugin.table("accounts", {
	version: 1,
	columns: { account: str(), person: PersonId },
	key: ["account"],
});

/** The visitor's Tailscale account. None on localhost (an SSH tunnel) or from a tagged device: it has no person. */
function accountOf(request: HttpRequest): string | undefined {
	if (request.provenance.kind !== "remote") return undefined;
	const login = request.headers.get("tailscale-user-login")?.trim().toLowerCase();
	// Two headers arrive joined as "a, b": never one account.
	return login !== undefined && /^[^\s,]{1,200}$/.test(login) ? login : undefined;
}

/** Only this site's own page may post: another site open in the same browser gets the header too. */
const fromOwnPage = (request: HttpRequest) => request.headers.get("origin") === request.origin;

const refused: HttpResponse = { kind: "error", status: 403 };
const done: HttpResponse = { kind: "json", value: {} };

/** The browser and system as the list of sign-ins shows them; nothing decides by it. */
const labelOf = (agent: string) =>
	[/Edg|Firefox|FxiOS|CriOS|Chrome|Safari/, /Android|iPhone|iPad|Mac|Windows|Linux/]
		.flatMap((names) => names.exec(agent)?.[0] ?? [])
		.join(" · ");

export default defineFacet((host) => {
	contribute(host, tailscalePlugin.id("provider"), (self) => {
		const accounts = self.table(Accounts);
		const named = async (person: PersonId, ctx: Ctx) => (await ctx.get(People, {})).named({ person }, ctx);
		/** The person an account is; none once they were removed from Roam. */
		const connectedTo = async (account: string, ctx: Ctx) => {
			const row = await self.tx((tx) => tx.get(accounts, { account }), ctx);
			return row === undefined ? null : named(row.person, ctx);
		};
		const signedIn = async (ctx: Ctx) => {
			const me = ctx.principal as PiRoamPrincipal | undefined;
			return me?.kind === "person" ? named(me.person, ctx) : null;
		};
		const act =
			(run: (account: string, ctx: Ctx, request: HttpRequest) => Promise<HttpResponse>) =>
			async (request: HttpRequest, ctx: Ctx): Promise<HttpResponse> => {
				const account = accountOf(request);
				return account === undefined || !fromOwnPage(request) ? refused : run(account, ctx, request);
			};

		self.contribute(PageHeadScripts, { source: signedOutScript(PATH), when: "signedOut" });
		self.contribute(SignInProviders, {
			name: NAME,
			title: messages.message("title"),
			routes: {
				"GET /": async (request) => ({ kind: "html", body: page(PATH, request.nonce) }),
				"GET /page.css": async () => ({
					kind: "bytes",
					mime: "text/css; charset=utf-8",
					size: CSS.length,
					inline: true,
					read: async (offset, length) => CSS.subarray(offset, offset + length),
				}),
				"POST /state": async (request, ctx): Promise<HttpResponse> => {
					if (!fromOwnPage(request)) return refused;
					const account = accountOf(request);
					if (account === undefined) return { kind: "json", value: { account: null } };
					const connected = await connectedTo(account, ctx);
					const me = await signedIn(ctx);
					return {
						kind: "json",
						value: {
							account,
							connected: connected?.name ?? null,
							signedIn: me?.name ?? null,
							same: connected !== null && connected.person === me?.person,
						},
					};
				},
				"POST /connect": act(async (account, ctx) => {
					const me = await signedIn(ctx);
					const before = await connectedTo(account, ctx);
					if (me === null || (before !== null && before.person !== me.person)) return refused;
					await self.tx(async (tx) => {
						tx.put(accounts, { account, person: me.person });
						return null;
					}, ctx);
					return done;
				}),
				"POST /disconnect": act(async (account, ctx) => {
					const me = await signedIn(ctx);
					if (me === null || (await connectedTo(account, ctx))?.person !== me.person) return refused;
					await self.tx(async (tx) => {
						tx.delete(accounts, { account });
						return null;
					}, ctx);
					return done;
				}),
				"POST /sign-in": act(async (account, ctx, request) => {
					const person = await connectedTo(account, ctx);
					if (person === null) return refused;
					const flow = await ctx.get(SignInFlow, {});
					// Our table decides who an account is: a disconnected one may be connected to someone else since.
					await flow.identify({ provider: NAME, subject: account, person: person.person }, ctx);
					const signed = await flow.complete(
						{
							provider: NAME,
							subject: account,
							name: person.name,
							makes: "none",
							label: labelOf(request.headers.get("user-agent") ?? ""),
							kind: "browser",
						},
						ctx,
					);
					return signed.kind === "signed-in" ? { kind: "json", value: { token: signed.issued.token } } : refused;
				}),
			},
		});
	});
});
