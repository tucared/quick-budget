// PROTOTYPE, not installed anywhere. The question: can Tailscale sign a person back in as who they already are here,
// the owner included, after they cleared their browser?
//
// `tailscale serve` puts the visitor's account in Tailscale-User-Login and drops one the visitor sent. So the header is
// true only because nothing but `tailscale serve` reaches Roam's port: whoever else could, could claim any account.
// Nobody is made here: a person signed in to Roam connects their own account, once.
import { contribute, type Ctx, defineFacet, PersonId, type PiRoamPrincipal, str } from "@earendil-works/pi-roam/v1";
import { type HttpRequest, type HttpResponse, PageHeadScripts, People } from "@earendil-works/pi-roam/v1/server";
import { SIGN_IN_PREFIX, SignInFlow, SignInProviders } from "@earendil-works/pi-roam/v1/server/sign-in";
import { messages } from "./messages.ts";
import { CSS, page, signedOutScript } from "./page.ts";
import { tailscalePlugin } from "./plugin.ts";

const NAME = "tailscale";
const PATH = `${SIGN_IN_PREFIX}${NAME}/`;

/** Which person each Tailscale account is. */
const Accounts = tailscalePlugin.table("accounts", {
	version: 1,
	columns: { account: str(), person: PersonId },
	key: ["account"],
});

/** The visitor's Tailscale account; none on localhost (an SSH tunnel), through another relay, or from a tagged device. */
function accountOf(request: HttpRequest): string | undefined {
	if (!request.origin.startsWith("https://") || request.provenance.kind !== "remote") return undefined;
	const login = request.headers.get("tailscale-user-login")?.trim().toLowerCase();
	// Two headers join as "a, b": never a login.
	return login !== undefined && /^[^\s,]{1,200}$/.test(login) ? login : undefined;
}

/** The page's own posts only: another site's page in the same browser would get the header too. */
const ownPage = (request: HttpRequest) => request.headers.get("origin") === request.origin;

const refused: HttpResponse = { kind: "error", status: 403 };

export default defineFacet((host) => {
	contribute(host, tailscalePlugin.id("provider"), (self) => {
		const accounts = self.table(Accounts);
		const named = async (person: PersonId, ctx: Ctx) => (await ctx.get(People, {})).named({ person }, ctx);
		const linkedTo = async (account: string, ctx: Ctx) => {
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
				return account === undefined || !ownPage(request) ? refused : run(account, ctx, request);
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
					if (!ownPage(request)) return refused;
					const account = accountOf(request);
					if (account === undefined) return { kind: "json", value: { account: null } };
					const [linked, me] = [await linkedTo(account, ctx), await signedIn(ctx)];
					return {
						kind: "json",
						value: {
							account,
							linked: linked?.name ?? null,
							signedIn: me?.name ?? null,
							same: linked !== null && linked.person === me?.person,
						},
					};
				},
				"POST /connect": act(async (account, ctx) => {
					const me = await signedIn(ctx);
					const linked = await linkedTo(account, ctx);
					// Never take over an account connected to someone else.
					if (me === null || (linked !== null && linked.person !== me.person)) return refused;
					await self.tx(async (tx) => {
						tx.put(accounts, { account, person: me.person });
						return null;
					}, ctx);
					return { kind: "json", value: {} };
				}),
				"POST /disconnect": act(async (account, ctx) => {
					const me = await signedIn(ctx);
					if (me === null || (await linkedTo(account, ctx))?.person !== me.person) return refused;
					await self.tx(async (tx) => {
						tx.delete(accounts, { account });
						return null;
					}, ctx);
					return { kind: "json", value: {} };
				}),
				"POST /sign-in": act(async (account, ctx, request) => {
					const person = await linkedTo(account, ctx);
					if (person === null) return refused;
					const flow = await ctx.get(SignInFlow, {});
					await flow.identify({ provider: NAME, subject: account, person: person.person }, ctx);
					const agent = request.headers.get("user-agent") ?? "";
					const label = /Android|iPhone|iPad|Mac OS X|Windows|Linux/.exec(agent)?.[0] ?? "";
					const done = await flow.complete(
						{ provider: NAME, subject: account, name: person.name, makes: "none", label, kind: "browser" },
						ctx,
					);
					return done.kind === "signed-in" ? { kind: "json", value: { token: done.issued.token } } : refused;
				}),
			},
		});
	});
});
