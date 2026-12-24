# Declarative schemas

This directory describes the **desired database state**. On a PR, CI diffs it against the migration chain and generates the missing migration.

**To change anything here, follow [`supabase-schema-flow`](../../.agents/skills/supabase-schema-flow/SKILL.md)**: the steps, the tests, and what `db diff` can't track and needs a hand-authored migration.

Some declarations are **informational only**: their source of truth is a hand-authored migration. They are here so a reader sees the full picture, and so `supabase db diff` treats the object as known instead of emitting a phantom `DROP`. Inline comments mark each one.

## Files

| File | Purpose |
|---|---|
| `00_setup.sql` | Schema-wide setup: revokes default privileges on `public`, creates the `private` schema and grants USAGE on it. **Informational only** |
| `01_functions.sql` | Functions used by triggers (`handle_new_user`, `update_updated_at_column`) |
| `02_tables.sql` | All tables with their indexes, triggers and grants, and the `private` schema's functions (RLS helper, auth hook, realtime broadcast) |
| `03_rls.sql` | All RLS policies (uses `private.get_my_household_id()`) |
| `05_rpcs.sql` | Stored procedures called via `supabase.rpc()` |

Files are read in name order, so dependencies must come first (function before trigger, table before policy).

Views are absent on purpose: `budget_summary` lives in migrations only.

## Useful links

- [Declarative schemas guide](https://supabase.com/docs/guides/local-development/declarative-database-schemas) and its [known caveats](https://supabase.com/docs/guides/local-development/declarative-database-schemas#known-caveats)
- [Postgres roles](https://supabase.com/docs/guides/database/postgres/roles)
- [Custom Access Token hook](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook)
