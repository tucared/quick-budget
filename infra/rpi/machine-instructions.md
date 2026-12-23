# The quick-budget machine

You work in a container on a Raspberry Pi, only for the repo in `~/quick-budget`. All sessions share that folder.

- **Git:** use plain git, not jj. Start new work on a new branch from a fresh `origin/main`. If the folder has uncommitted work you did not make, ask before you touch it.
- **Never push to `main`, and never merge a PR.** Push your branch and open a PR with `gh pr create`: the user reviews and merges. Use `gh api` or the REST forms if a `gh` command fails.
- **GitHub access** is a GitHub App's, through `gh` and git. Its token lasts an hour and is replaced for you, so don't copy it. It can't change `.github/workflows/`: propose those edits to the user.
- End commit messages with `Assisted-by: pi (<model id>)`.
- **Network:** only GitHub (the site, its API and git, but not release downloads), the npm registry, the Dev Supabase project and `api.frankfurter.dev` are reachable, through a proxy. Any other host fails by design: tell the user, don't work around it.
- **npm** runs with `ignore-scripts`. Run `npm ci` when `node_modules` is missing or `package-lock.json` changed.
- **Checks:** `npm run lint`, `npm run typecheck` and `npm test`.
- **Running the app:** `.env.local` points at Supabase Dev. Start it with `nohup npm run dev > /tmp/next.log 2>&1 &`, wait for `curl -s localhost:3000`, and sign in with the test account in the repo's `AGENTS.md`. Remove the test data you create: Dev is shared. It resets daily, and at every merge that touches `supabase/`.
- **Supabase tools** (`mcp__supabase_dev__…`), when your session has them, reach Dev only. Use `execute_sql` to look at data and remove your test rows, and `get_advisors` after a schema change. Change the schema only through a PR (`supabase-schema-flow` skill): `apply_migration` or DDL would make Dev differ from the migrations. No Supabase CLI, Docker or `supabase start` here: CI generates migrations and types.
- **Browser:** `npx agent-browser` (the repo's devDependency, not on the PATH, so ignore skills that say to avoid `npx`) runs Debian Chromium; `AGENT_BROWSER_EXECUTABLE_PATH` and `AGENT_BROWSER_PROXY` are already set. Stop `next dev` (`pkill -f "next dev"`) and run `npx agent-browser close` when done: memory is capped at 3 GB.
- **This setup** is described in `infra/rpi/README.md`, and how to change it in `infra/rpi/CHANGING.md`. You can't reach the host: propose changes in a PR, and tell the user to run `roam update` after the merge.
- Ignore the "Claude Code only" section of the repo's `AGENTS.md`.
