# Where agents work on this repo

The rules in `AGENTS.md` hold everywhere. The tools don't: find your row first.

| | Raspberry Pi (Pi Roam) | Claude Code web | A computer |
|---|---|---|---|
| You are here if | your folder is `/home/node/quick-budget` | `docs/agents/cloud-environment.md` matches what you see | neither |
| App runs against | Supabase Dev | Supabase Dev | local Supabase (`supabase start`), or Dev through `.env.local` |
| SQL and advisors | Supabase MCP `supabase_dev`, Dev only | Supabase MCP, Dev **and** Prod: tell them apart first | MCP `supabase-local` (`.mcp.json`) |
| Supabase CLI, Docker | no | no | yes |
| Browser | `npx agent-browser` | `npx agent-browser` with extra flags | `agent-browser` |
| Internet | allowlist only | see its doc | open |
| On GitHub you are | the App `tucared-pi-agent`: can't merge | the owner: could merge | the owner: could merge |
| Details | [infra/rpi/README.md](../../infra/rpi/README.md) | [cloud-environment.md](./cloud-environment.md) | [README.md](../../README.md) |

The owner merges, everywhere, also where GitHub would let you.

## Database work

| To | Do |
|---|---|
| Change the schema | Edit `supabase/schemas/`, open a PR: CI generates the migration and the types. Exceptions: `supabase-schema-flow` skill |
| Try a schema change on Dev | Label the PR `apply-to-dev`. It works only if the PR touches `supabase/schemas/**` |
| Look at data, or remove your test rows | `execute_sql` in your Supabase MCP. Without one, use the app |
| Check for missing RLS | `get_advisors` |
| Get a clean Dev | It resets at 05:00 UTC and at every merge that touches `supabase/`, or the owner runs `reset-dev.yml` |

Never write to Prod. It changes only through migrations merged to `main`.
