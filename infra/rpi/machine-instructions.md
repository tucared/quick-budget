# The quick-budget machine

You work in a container on a Raspberry Pi, only for the repo in `~/quick-budget`. All sessions share that folder.

- **Git:** use plain git, not jj. Start new work on a new branch from a fresh `origin/main`. If the folder has uncommitted work you did not make, ask before you touch it.
- **Never push to `main`, and never merge a PR.** Push your branch and open a PR with `gh pr create`: the user reviews and merges. Use `gh api` or the REST forms if a `gh` command fails.
- **GitHub access** is a GitHub App's, through `gh` and git. Its token lasts an hour and is replaced for you, so don't copy it. It can't change `.github/workflows/`: propose those edits to the user.
- End commit messages with `Assisted-by: pi (<model id>)`.
- **Network:** only GitHub, the npm registry, the Dev Supabase project and `api.frankfurter.dev` are reachable, through a proxy. Any other host fails by design: tell the user, don't work around it.
- **npm** runs with `ignore-scripts`. Run `npm ci` when `node_modules` is missing or `package-lock.json` changed.
- **Checks:** `npm run lint`, `npm run typecheck` and `npm test`.
- **Running the app:** `.env.local` points at Supabase Dev. Start it with `nohup npm run dev > /tmp/next.log 2>&1 &`, wait for `curl -s localhost:3000`, and sign in with the test account in the repo's `AGENTS.md`. Remove the test data you create: Dev is shared, and resets daily.
- **No Supabase MCP or SQL here.** Clean up test data in the app, and make schema changes in a PR.
- **Browser:** `npx agent-browser` (the repo's devDependency) runs Debian Chromium; `AGENT_BROWSER_EXECUTABLE_PATH` and `AGENT_BROWSER_PROXY` are already set. Stop `next dev` (`pkill -f "next dev"`) and run `npx agent-browser close` when done: memory is capped at 3 GB.
- Ignore the "Claude Code only" section of the repo's `AGENTS.md`.
