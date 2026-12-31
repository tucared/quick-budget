---
name: supabase-schema-flow
description: "Change the database: schema, RLS, views, functions, grants or migrations. Use before editing anything under `supabase/`, or when a database workflow or the `apply-to-dev` label is involved."
---

# Supabase schema flow

## Default: edit `supabase/schemas/`

The `PR: Generate Migration` workflow runs on every PR touching `supabase/schemas/**`. It runs `supabase db schema declarative sync`, which compares `supabase/migrations/` with `supabase/schemas/` and writes the difference as a migration. It applies that to a local Postgres, runs lint/typecheck/test, and commits the migration and the regenerated `src/lib/database.types.ts` to your PR branch.

Steps:

1. Edit a file under `supabase/schemas/`.
2. Push your branch and open a PR. The workflow commits the migration and the types to it.
3. Pull the bot's commit. Read the generated SQL: every new table in `public` needs RLS and policies, and a `DROP` must be one you meant. A changed view is dropped and created again, with its options and grants.
4. Squash the PR's migrations into one file, named after what it does, when there is more than one: the bot's and those [written by hand](#when-you-need-a-hand-authored-migration). Keep the newest timestamp, and remove the `apply-to-dev` label first: Dev has the old files recorded, and refuses the new one until its next reset.
5. Get `npm run test:db` green (see [Tests](#tests)). It also fails when `supabase/schemas/` changed and no migration was added.
6. Push again, with `git commit --allow-empty` if nothing changed: GitHub starts no checks on the bot's own commit, and the PR can't merge without them. Done when the checks on your last commit are green.

On these PRs the workflow owns `src/lib/database.types.ts`. **A PR with only hand-authored migrations doesn't start it**, so if the migration changes a type (a view's columns, for example), ask the owner to run `PR: Generate Migration` on your branch from the Actions tab. With Docker, do it yourself: `supabase db reset`, then `npm run types:generate`.

Claude Code asks before every edit under `supabase/migrations/**` (`.claude/settings.json`). Other agents get no such prompt: write there only to squash, and for the hand-authored cases below.

### Files in `supabase/schemas/`

| File | Purpose |
|---|---|
| `00_setup.sql` | Extensions, default privileges, the `private` schema and USAGE on it |
| `01_functions.sql` | Functions used by triggers |
| `02_tables.sql` | Tables with their indexes, triggers and grants, and the `private` schema's functions |
| `03_rls.sql` | RLS policies, also on Supabase's own tables |
| `04_views.sql` | Views with their grants |
| `05_rpcs.sql` | Stored procedures called via `supabase.rpc()`, with their grants |

They are read in name order, so dependencies come first (function before trigger, table before policy). They declare everything we own, in every schema: **what you remove from them, the migration drops**.

- **Function**: next to it, `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated, service_role`, then `GRANT EXECUTE` to who needs it. Postgres lets everyone run a new function.
- **View**: `WITH (security_invoker = true)`, or it shows every household's rows.
- **Trigger that calls a function in `public` or `private`, or a policy, on a table of Supabase's** (`auth`, `storage`, `realtime`): declare it too.

Keep docs out of `supabase/`: any change there resets Dev on merge, and under `schemas/` it also starts `PR: Generate Migration`.

## When you need a hand-authored migration

pg-delta, the engine behind `sync`, tracks all we use: also grants, policies, views and the `private` schema. Write a file in `supabase/migrations/` only for:

- **Data**: backfills, one-off corrections, and seed corrections that need to survive `db reset`.
- **Renames**: `sync` sees a dropped and a new column or table, and the data would be lost. Write the `RENAME`.
- **Default privileges `FOR ROLE supabase_admin`**: `sync` leaves out what belongs to Supabase's own roles. Declare them in `00_setup.sql` too, to show the full picture.
- **Kinds pg-delta doesn't know**, such as casts, operators, text search configurations and extended statistics.

Make a rename in `supabase/schemas/` too: otherwise the next generated migration undoes it. When the two match, the workflow adds no migration.

Older migrations say that migra can't track something. That was the previous engine.

## Tests

`npm run test:db` builds a database from the migrations and seeds, then runs `supabase/tests/` (pgTAP). It reads `supabase/migrations/`, not `supabase/schemas/`: a schema edit is tested only once its migration exists.

- **New table**: give households A and B a row in `01_household_isolation`, or add the table to `shared_tables` if every signed-in user may read it.
- **New or changed function**: add its case to `02_budget_math` (budgets) or to the function's own file, such as `03_save_expense`.
- **Red**: fix the migration. If the expected behaviour itself changed, edit the test and name that change in the PR.
- **Red because a Supabase object is missing**: the database is PGlite, with Supabase's own objects stubbed. Add it to `scripts/test-database/supabase-stub.sql`.

Green leaves two things for you to check by reading the migration:

- **Prod's rows**: the seeds are fake, so a new `NOT NULL` or `CHECK` can still fail on real data.
- **Rights**: PGlite runs as superuser, Supabase doesn't. `PR: Generate Migration` covers this on PRs that touch `supabase/schemas/`; a PR with only hand-authored migrations has no such cover.

## Dogfooding on Dev

Add the `apply-to-dev` label to your PR if you want the workflow to also push the resulting migration chain to the Dev Supabase project. Without the label, schema PRs only generate the migration; Dev stays at `main`'s state until merge or the daily `Dev: Reset` run.

Adding the label later on an existing PR triggers the Dev push immediately, with no new commit. The PR must touch `supabase/schemas/**`: a PR with only hand-authored migrations never starts the workflow, so it reaches Dev only after merge.

Multiple labeled PRs open at once will share Dev — the daily reset cleans up.

## RLS helper and JWT claim

The `get_my_household_id()` helper used by every household-scoped RLS policy lives in the `private` schema (so PostgREST does not expose it as an RPC). It reads `household_id` from the JWT custom claim `app_metadata.household_id` populated by the `private.custom_access_token_hook` auth hook. There is no fallback: a token without the claim gets `NULL`, so every household-scoped policy matches zero rows. Both are in `supabase/schemas/02_tables.sql`.

The auth hook must be enabled in the Supabase dashboard (Authentication → Hooks → Custom Access Token → `private.custom_access_token_hook`) on Dev and Prod; `supabase/config.toml` only covers local dev.

## Realtime triggers

The `expenses`, `budget_allocations` and `monthly_budget_targets` tables publish changes via a `SECURITY DEFINER` trigger that calls `realtime.broadcast_changes()` on a household-scoped topic. The targets go out on the topic of `budget_allocations`. The function and triggers are in `supabase/schemas/02_tables.sql`, and the policy that lets members read the topics is in `03_rls.sql`. A new topic needs a trigger, and its name in the policy.

## CI

Every workflow, its trigger and what it does: [operations.md](../../../docs/operations.md#cicd-pipeline). On merge, `Prod: Migrate` applies the migrations to production and `Dev: Reset` rebuilds Dev.

## Supabase CLI version

Pinned in `package.json` (`devDependencies.supabase`). `supabase/setup-cli` auto-detects it from `package-lock.json` in every workflow. Bump via `npm install supabase@<version> --save-dev` and commit. Before a major version, read its breaking changes: the workflows run on the new version as soon as the PR merges, Prod migrations included.

The action itself is pinned to a commit, because it runs next to the Prod secrets, and nothing updates that hash for you. With each CLI upgrade, compare it with the [latest release](https://github.com/supabase/setup-cli/releases) and update it, with its version comment, in every workflow that uses it.
