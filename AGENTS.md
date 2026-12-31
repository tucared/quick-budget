# Project guidelines

- Read the comments in `supabase/schemas/` when planning for data changes: they carry the invariants and gotchas the schema alone doesn't show
- Use the vocabulary of `GLOSSARY.md`: read it before you name a domain concept in code, UI text or a PR
- Architecture decisions go in `docs/adr/`, which exists once there is one. Read those on your area, and say so when your proposal contradicts one
- Before you change the UI, read `docs/design.md`
- For local setup with Docker, read `docs/development.md`; for CI, backups, adding users, updating dependencies or a Postgres upgrade, `docs/operations.md`; for the Vercel, Supabase or GitHub settings, `docs/deployment.md`
- **Before you run the app, use a browser or touch a database**, read `docs/agents/environments.md`: the tools differ between the Raspberry Pi, Claude Code web and a computer
- Never merge a PR or push to `main`: the owner reviews and merges, and a merge deploys to production
- For anything about the Raspberry Pi, Pi Roam or the `roam` command, use the `rpi-sandbox` skill
- When a change makes a `.md` file of this repo wrong, or you see one that already is, fix it in the same PR. Skills listed in `skills-lock.json` are copies from upstream: leave them as they are. The others are this repo's own, several adapted from `mattpocock/skills`: edit them freely

# Development guidelines

- **Database changes**: use the `supabase-schema-flow` skill before you edit anything under `supabase/`. Look at data with the Supabase MCP of your environment; change the schema only through a PR, with one migration file per PR
- Seeds are committed directly in `supabase/seeds/` with fake data
- `npm run lint` runs Oxlint only (`.oxlintrc.json`). Run `npm run typecheck` too after touching TS types, component props, or memo return shapes
- Vitest (`npm test`) covers pure-logic modules (`src/lib/`) and, as the one exception, the Tricount sync against a fake Supabase client (`src/lib/tricount/sync.test.ts`). Co-locate new tests as `*.test.ts` next to the source. Ask before adding other component or integration tests
- **Check: Dependencies is red**: a new CVE can cause this on an unrelated PR, and it doesn't block the merge. Fix it at the root, in a PR of its own; keep the check as strict as it is

## Testing in the browser

- **Before a PR that changes how the app behaves, run `npm run test:e2e` once.** It clicks through the standard flows, listed in `scripts/e2e/flows.spec.mjs`, and cleans up after itself. Don't repeat those flows by hand: use `agent-browser` only for what your change affects and the suite doesn't cover
- Change a test in it only when your PR changes that flow on purpose, and say so in the PR. Ask before you add a flow. Report a failure you didn't cause: don't skip the test, or retry until it passes
- Use the `dogfood` skill for exploratory UI testing: one viewport in general, both for larger changes
- Run the browser as `npx agent-browser`, everywhere, also where a skill says to avoid `npx`: it is a devDependency, not on the PATH
- Set the viewport after `open`: `npx agent-browser set viewport 402 714` (Safari on iOS) or `427 804` (Firefox on Android)
- Test on `http://localhost:3000`, not the Vercel preview URL: previews lag behind the branch and have Cloudflare in the path
- Sign in through "Use password instead", with `user1@example.com` / `password1` (from `supabase/seeds/01_create_users.sql`), locally and on Dev
- **Close a dialog** with its Cancel/X button or Escape. Its overlay blocks clicks on everything behind it, the backdrop included
- **Remove your test data** right after you verify, preferably with SQL (`execute_sql`): expenses you create change budget summaries and category totals. If a UI action fails or times out, switch to SQL instead of repeating it

## Plans and tasks

GitHub Issues is off, on purpose. Work goes from the conversation to a PR: don't create issues, tickets or triage labels, also where a skill suggests it. What must outlive the conversation goes in the PR body.
