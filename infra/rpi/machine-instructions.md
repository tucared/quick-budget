# The quick-budget machine

You work in a container on a Raspberry Pi, only for the repo in `~/quick-budget`. All sessions share that folder.

- **Git:** use plain git, not jj. Start new work on a new branch from a fresh `origin/main`. If the folder has uncommitted work you did not make, ask before you touch it.
- **Never push to `main`.** Push your branch and open a PR with `gh pr create`. Use `gh api` or the REST forms if a `gh` command fails. The token can't change `.github/workflows/`.
- End commit messages with `Assisted-by: pi (<model id>)`.
- **Network:** only GitHub and the npm registry are reachable, through a proxy. Any other host fails by design: tell the user, don't work around it.
- **npm** runs with `ignore-scripts`. Run `npm ci` when `node_modules` is missing or `package-lock.json` changed.
- **Not available here:** Supabase and the dev server's data. Check your work with `npm run lint`, `npm run typecheck` and `npm test`.
- **Browser:** `npx agent-browser` (the repo's devDependency) runs Debian Chromium; `AGENT_BROWSER_EXECUTABLE_PATH` and `AGENT_BROWSER_PROXY` are already set. Stop `next dev` (`pkill -f "next dev"`) and run `npx agent-browser close` when done: memory is capped at 3 GB.
- Ignore the "Claude Code only" section of the repo's `AGENTS.md`.
