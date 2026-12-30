# Where agents work on this repo

The rules in `AGENTS.md` hold everywhere. The tools don't: find your row first.

| | Raspberry Pi, `quick-budget` (Pi Roam) | Raspberry Pi, `web` (Pi Roam) | Claude Code web | A computer |
|---|---|---|---|---|
| You are here if | your folder is `/home/node/quick-budget` and `git status` works there | your folder is `/home/node`, there is no `quick-budget` folder, and `~/.config/pi/AGENTS.md` starts with "The web machine" | `docs/agents/cloud-environment.md` matches what you see | neither |
| Job | change the repo | research: read the internet, write a document in Roam | | |
| App runs against | Supabase Dev | no app | Supabase Dev | local Supabase (`supabase start`), or Dev through `.env.local` |
| SQL and advisors | Supabase MCP `supabase_dev`, Dev only | none | Supabase MCP, Dev **and** Prod: tell them apart first | MCP `supabase-local` (`.mcp.json`) |
| Supabase CLI, Docker | no | no | no | yes |
| Browser | `npx agent-browser` | no browser | `npx agent-browser` with extra flags | `npx agent-browser` |
| `npm run test:e2e` | yes | no | not set up | yes; the first run downloads a browser |
| Internet | allowlist only | open, private addresses refused; web search through the Parallel MCP | see its doc | open |
| On GitHub you are | the App `tucared-pi-agent`: can't merge | nobody: a public clone, nothing pushed | the owner: could merge | the owner: could merge |
| Details | [infra/rpi/README.md](../../infra/rpi/README.md) | [web-instructions.md](../../infra/rpi/web-instructions.md) | [cloud-environment.md](./cloud-environment.md) | [development.md](../development.md) |

The owner merges, everywhere, also where GitHub would let you.

## Test the Tricount sync

`node scripts/test-tricount.mjs create` makes a Tricount with fake data and prints its link: expenses, income, reimbursements and a foreign currency, paid by either side. Connect it in Settings → Tricount, then use `change` and sync again. At the end, use Unlink & delete in Settings → Tricount, and `delete`.

Never sync a real Tricount into Dev: it holds other people's names and spending. Never write to one either: anyone with the link can, and it changes their balances.

## Database work

| To | Do |
|---|---|
| Change the schema | Edit `supabase/schemas/`, open a PR: CI generates the migration and the types. Exceptions: `supabase-schema-flow` skill |
| Try a schema change on Dev | Label the PR `apply-to-dev`. It works only if the PR touches `supabase/schemas/**` |
| Look at data, or remove your test rows | `execute_sql` in your Supabase MCP. Without one, use the app |
| Check for missing RLS | `get_advisors` |
| Get a clean Dev | It resets daily, often around noon UTC, and at every merge that touches `supabase/`, or the owner runs `dev-reset.yml` |

Never write to Prod. It changes only through migrations merged to `main`.
