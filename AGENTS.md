# Project guidelines

- Read the comments in `supabase/schemas/` when planning for data changes: they carry the invariants and gotchas the schema alone doesn't show
- Use the vocabulary of `GLOSSARY.md`: read it before you name a domain concept in code, UI text, an issue or a PR
- Before you work on the full ledger (pots, transactions, month close) or one of its stages, read `docs/plans/ledger.md`, and tick the stage's checkbox in the PR that ships it
- For the stack, local setup with Docker, or the visual design rules, read `README.md`
- **Before you run the app, use a browser or touch a database**, read `docs/agents/environments.md`: the tools differ between the Raspberry Pi, Claude Code web and a computer
- Never merge a PR or push to `main`: the owner reviews and merges, and a merge deploys to production
- For anything about the Raspberry Pi, Pi Roam or the `roam` command, use the `rpi-sandbox` skill
- When a change makes a `.md` file of this repo wrong, or you see one that already is, fix it in the same PR. Skills listed in `skills-lock.json` are copies from upstream: leave them as they are

# Development guidelines

- **Database changes**: use the `supabase-schema-flow` skill before you edit anything under `supabase/`. Look at data with the Supabase MCP of your environment; change the schema only through a PR
- Seeds are committed directly in `supabase/seeds/` with fake data
- `npm run lint` runs Oxlint only (`.oxlintrc.json`). Run `npm run typecheck` too after touching TS types, component props, or memo return shapes
- Vitest (`npm test`) covers pure-logic modules only (`src/lib/`). Co-locate new tests as `*.test.ts` next to the source. Ask before adding component or integration tests
- **Audit Packages is red**: a new CVE can cause this on an unrelated PR, and it doesn't block the merge. Fix it at the root, in a PR of its own; keep the check as strict as it is

## Testing in the browser

- Use the `dogfood` skill for exploratory UI testing: one viewport in general, both for larger changes
- Run the browser as `npx agent-browser`, everywhere, also where a skill says to avoid `npx`: it is a devDependency, not on the PATH
- Set the viewport after `open`: `npx agent-browser set viewport 402 714` (Safari on iOS) or `427 804` (Firefox on Android)
- Test on `http://localhost:3000`, not the Vercel preview URL: previews lag behind the branch and have Cloudflare in the path
- Sign in with `user1@example.com` / `password1` (from `supabase/seeds/01_create_users.sql`), locally and on Dev
- **Close a dialog** with its Cancel/X button or Escape. Its overlay blocks clicks on everything behind it, the backdrop included
- **Remove your test data** right after you verify, preferably with SQL (`execute_sql`): expenses you create change budget summaries and category totals. If a UI action fails or times out, switch to SQL instead of repeating it

## Agent skills

- **Issue tracker**: GitHub Issues. Before you read or write one, see `docs/agents/issue-tracker.md`
- **Triage labels**: before you label an issue, see `docs/agents/triage-labels.md`
- **Domain docs**: before you explore an area or record a decision, see `docs/agents/domain.md`
