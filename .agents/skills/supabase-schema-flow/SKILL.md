---
name: supabase-schema-flow
description: "Change the database: schema, RLS, views, functions, grants or migrations. Use before editing anything under `supabase/`, or when a database workflow or the `apply-to-dev` label is involved."
---

# Supabase schema flow

## Default: edit `supabase/schemas/`

The `PR: Generate Migration` workflow runs `supabase db diff --schema public` on every PR touching `supabase/schemas/**`, applies the diff against a local Postgres, runs lint/typecheck/test, and auto-commits both the generated migration and the regenerated `src/lib/database.types.ts` back to your PR branch.

Steps:

1. Edit a file under `supabase/schemas/`.
2. Push your branch and open a PR. The workflow commits the migration and the types to it.
3. Pull the bot's commit. Read the generated SQL: every new table in `public` needs RLS and policies.
4. Squash the PR's migrations into one file, named after what it does, when there is more than one: the bot's and those [written by hand](#when-you-need-a-hand-authored-migration). Keep the newest timestamp, and remove the `apply-to-dev` label first: Dev has the old files recorded, and refuses the new one until its next reset.
5. Get `npm run test:db` green (see [Tests](#tests)). It also fails when `supabase/schemas/` changed and no migration was added.
6. Push again, with `git commit --allow-empty` if nothing changed: GitHub starts no checks on the bot's own commit, and the PR can't merge without them. Done when the checks on your last commit are green.

On these PRs the workflow owns `src/lib/database.types.ts`. **A PR with only hand-authored migrations doesn't start it**, so if the migration changes a type (a view's columns, for example), ask the owner to run `PR: Generate Migration` on your branch from the Actions tab. With Docker, do it yourself: `supabase db reset`, then `npm run types:generate`.

Claude Code asks before every edit under `supabase/migrations/**` (`.claude/settings.json`). Other agents get no such prompt: write there only to squash, and for the hand-authored cases below.

### Files in `supabase/schemas/`

| File | Purpose |
|---|---|
| `00_setup.sql` | Default privileges on `public`, the `private` schema and USAGE on it. **Informational only** |
| `01_functions.sql` | Functions used by triggers |
| `02_tables.sql` | Tables with their indexes, triggers and grants, and the `private` schema's functions |
| `03_rls.sql` | RLS policies |
| `05_rpcs.sql` | Stored procedures called via `supabase.rpc()` |

They are read in name order, so dependencies come first (function before trigger, table before policy). **Informational only** means the source of truth is a hand-authored migration: the declaration shows the full picture and keeps `db diff` from emitting a phantom `DROP`. Inline comments explain why.

Keep docs out of `supabase/`: any change there resets Dev on merge, and under `schemas/` it also starts `PR: Generate Migration`.

## When you need a hand-authored migration

`db diff` does track tables, columns, indexes, constraints, function bodies, triggers, grants on tables and policy `CREATE` / `DROP`: leave those to the workflow. Migra, which powers it (`[experimental.pgdelta] enabled = false` in `supabase/config.toml` keeps it on), can't reliably track the following. Edit `supabase/migrations/` directly:

### Cross-schema or non-public objects

- `realtime.messages` policies and any cross-schema policy reference
- Storage schema policies
- Anything in the `private` schema (the workflow's `--schema public` scope intentionally doesn't diff it; declarations in `supabase/schemas/` for `private` are informational stubs only)

### Cluster-level / GRANT-shaped objects migra ignores

- `ALTER POLICY` (only `CREATE` / `DROP` are tracked)
- Default privileges (`ALTER DEFAULT PRIVILEGES`) and column-level privileges
- Comments, partitions, `CREATE DOMAIN`, extension state
- `ALTER PUBLICATION` and `REPLICA IDENTITY` statements
- Schema-level grants (`GRANT USAGE ON SCHEMA <custom>`)
- **Function-level `REVOKE EXECUTE` / `GRANT EXECUTE`** — `db diff` silently strips these, so declaring grants only in `supabase/schemas/05_rpcs.sql` lands a fresh DB with PostgreSQL's default of `EXECUTE TO PUBLIC`. Write them by hand for every new RPC. Pattern: `supabase/migrations/20260514175900_grant_get_expenses_and_categories_to_authenticated.sql`.

### Data migrations

- Custom DML that can't be expressed declaratively (backfills, one-shot data corrections, seed corrections that need to survive `db reset`).

### Views (`budget_summary` and any future view)

Views are NOT declared in `supabase/schemas/`. The body, options, and grants all live in hand-authored migrations. Migra has too many bugs around views to use the declarative flow productively for them:

- It doesn't read `pg_class.reloptions`, so it never sees `security_invoker = true` on the source and silently strips it on every recreate ([supabase/cli#3973](https://github.com/supabase/cli/issues/3973), [#792](https://github.com/supabase/cli/issues/792)).
- It doesn't diff `GRANT/REVOKE`, and Postgres drops a view's grants when the view is dropped — so any recreate leaves the view with only the owner's grants.
- It emits an unconditional `DROP VIEW + CREATE OR REPLACE VIEW` on every `db diff` run regardless of whether anything actually changed, and again whenever a column is added/dropped/renamed on a referenced table (even when Postgres doesn't require the recreate).

`pr-generate-migration.yml` strips any `budget_summary` view DDL migra emits from the auto-migration before counting `REAL_LINES`. For pure no-op emissions, the file becomes empty and gets dropped. For "side-effect" emissions (column add + view recreate), the column add survives but the recreate is removed — Postgres allows `ALTER TABLE ADD COLUMN` without touching dependent views, so skipping the recreate is safe AND preserves the view's options and grants. No manual follow-up migration needed for column adds.

Steady-state options and grants are owned by `supabase/migrations/20260515190000_pin_budget_summary_view_options_and_grants.sql`: an idempotent block that applies `ALTER VIEW SET (security_invoker = true)` and its grants (`SELECT` to `authenticated` and `service_role`, revoked from `anon`). Run once at chain apply, never touched by migra again.

Real body changes (new columns exposed, join restructured, etc.) are hand-authored: write a migration that does `CREATE OR REPLACE VIEW … WITH (security_invoker = true) AS …` plus the grant statements of that file. Column drops or renames on view-referenced columns also need a hand-authored migration that drops the view first (or modifies it to no longer reference the column) — Postgres will error during `migration up` if the dependency is left dangling, which is loud and correct.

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

The `get_my_household_id()` helper used by every household-scoped RLS policy lives in the `private` schema (so PostgREST does not expose it as an RPC). It reads `household_id` from the JWT custom claim `app_metadata.household_id` populated by the `private.custom_access_token_hook` auth hook. There is no fallback: a token without the claim gets `NULL`, so every household-scoped policy matches zero rows. Both live in hand-authored migrations:

- `supabase/migrations/20260514120000_add_household_id_to_jwt_claims.sql` — the hook, and the first version of the function
- `supabase/migrations/20260514163400_drop_users_fallback_from_get_my_household_id.sql` — the function as it is now
- `supabase/schemas/02_tables.sql` — the **informational** `private.get_my_household_id` declaration (for self-documentation, `--schema public` doesn't actually diff it)

The auth hook must be enabled in the Supabase dashboard (Authentication → Hooks → Custom Access Token → `private.custom_access_token_hook`) on Dev and Prod; `supabase/config.toml` only covers local dev.

## Realtime triggers

The `expenses`, `budget_allocations` and `monthly_budget_targets` tables publish changes via a `SECURITY DEFINER` trigger that calls `realtime.broadcast_changes()` on a household-scoped topic. The targets go out on the topic of `budget_allocations`. Source of truth is hand-authored:

- `supabase/migrations/20260513235951_decouple_realtime_from_declarative_schemas.sql`: the first two triggers, publication membership, replica identity, `realtime.messages` policy
- `supabase/migrations/20261231120216_lighter_budget_updates.sql`: the function body and the trigger on the targets

The matching `CREATE FUNCTION` and `CREATE TRIGGER` declarations in `supabase/schemas/02_tables.sql` are informational stubs that exist only so `supabase db diff --schema public` treats the triggers as known state and does not emit phantom `DROP TRIGGER` statements.

## CI

Every workflow, its trigger and what it does: [operations.md](../../../docs/operations.md#cicd-pipeline). On merge, `Prod: Migrate` applies the migrations to production and `Dev: Reset` rebuilds Dev.

## Supabase CLI version

Pinned in `package.json` (`devDependencies.supabase`). `supabase/setup-cli` auto-detects it from `package-lock.json` in every workflow. Bump via `npm install supabase@<version> --save-dev` and commit. Before a major version, read its breaking changes: the workflows run on the new version as soon as the PR merges, Prod migrations included.

The action itself is pinned to a commit, because it runs next to the Prod secrets, and nothing updates that hash for you. With each CLI upgrade, compare it with the [latest release](https://github.com/supabase/setup-cli/releases) and update it, with its version comment, in every workflow that uses it.
