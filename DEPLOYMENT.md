# Deployment Guide

Guide for deploying Quick Budget using Vercel + Supabase Cloud.

> **Note:** For local development, see [README.md](./README.md).

## Environments

| Environment | Frontend | Database | Branch |
|---|---|---|---|
| **Local** | `npm run dev` (localhost:3000) | `supabase start` (Docker) | any |
| **Dev** | Vercel preview deployment | Supabase Cloud (dev project) | PR branches |
| **Prod** | Vercel production (`quick-budget-xi.vercel.app`) | Supabase Cloud (prod project) | `main` |

## Vercel Setup

The Vercel project `quick-budget` is connected to GitHub. Deployments are automatic:
- Push to `main` → **production** deployment (→ Supabase prod)
- Open a PR → **preview** deployment (→ Supabase dev)

### Function region

`vercel.json` pins serverless functions to `cdg1` (Paris) so they co-locate with Supabase Prod, which lives in `eu-west-3` (Paris). If the Supabase project ever moves region, update `vercel.json` to match — Frankfurt/Dublin/etc. add a transatlantic-irrelevant but in-region hop that shows up directly in p95.

### Environment Variables

Set these in Vercel → Project Settings → Environment Variables:

| Variable | Production | Preview |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | prod project URL | dev project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY` | prod publishable key | dev publishable key |

This ensures preview deployments (PRs) use the dev Supabase project while production uses prod.

### Supabase Auth Configuration

In each Supabase project's Dashboard → Authentication → URL Configuration:

**Prod project:**
- **Site URL**: `https://quick-budget-xi.vercel.app`
- **Redirect URLs**: `https://quick-budget-xi.vercel.app/**`

**Dev project:**
- **Site URL**: `https://quick-budget-tucareds-projects.vercel.app`
- **Redirect URLs**: `https://*-tucareds-projects.vercel.app/**` (wildcard covers all preview URLs)

The self-service password flow returns to `/auth/callback`, which is already
covered by the `/**` redirect entries above — no extra entry needed. If you ever
narrow those wildcards, keep `<app-url>/auth/callback` allow-listed or Supabase
silently rewrites the recovery link to the Site URL and the flow breaks.
`localhost`/`127.0.0.1` are always implicitly allowed, so local dev needs no entry.

### Email / SMTP for password recovery (manual, both projects)

The app has a self-service password-recovery flow (`/auth/callback` →
`/auth/update-password`) used for both forgotten passwords and for onboarding
users provisioned **without** a password (see [Onboarding users](#onboarding-users-password-free)).
It depends on recovery emails actually being delivered:

- Recovery mail is sent by the project's email provider. Supabase's **built-in
  sender is rate-limited** (a few emails/hour on shared infra) and is **not for
  production** — even onboarding two users can hit `429 over_email_send_rate_limit`.
- Configure **custom SMTP** on Prod: Dashboard → **Authentication → SMTP Settings**
  (Resend / SendGrid / SES / Postmark, etc.). Set a sender the domain is allowed
  to send as.
- Locally, recovery mail lands in Mailpit (http://localhost:54324) — see
  [README: Password recovery / onboarding](./README.md#password-recovery--onboarding).

### Customize Access Token (JWT) Claims hook (manual, both projects)

Dashboard → **Authentication → Hooks**. Find the **"Customize Access Token (JWT) Claims"** hook (also linked as `/dashboard/project/<ref>/auth/hooks`). The hook ships in the migration chain, but enabling it is a project-level setting with no SQL knob and no Management API surface — it must be toggled in the dashboard for each project.

Click **Enable Customize Access Token (JWT) Claims hook**, then:

| Field | Value |
|---|---|
| Hook type | **Postgres** (not HTTPS) |
| Schema where the function is defined | `private` |
| Select a function | `custom_access_token_hook` |

Save.

**Prerequisite**: the function must exist in the project's database before the dropdown can show it. The function lives in [`supabase/migrations/20260514120000_add_household_id_to_jwt_claims.sql`](./supabase/migrations/20260514120000_add_household_id_to_jwt_claims.sql) and ships with the regular migration chain — it lands on Prod via `migrate-prod.yml` on merge to `main`, and on Dev via either the `apply-to-dev` label or the daily 05:00 UTC `reset-dev.yml` cron.

> If the "Select a function" dropdown says **"No function with a single JSON/B argument and JSON/B return type found in this schema"**, the migration hasn't been applied to that project yet. Trigger `reset-dev.yml` from **Actions → Reset Dev → Run workflow** for Dev, or merge to `main` for Prod.

**What the hook does**: injects `household_id` into the JWT's `app_metadata`, so server- and client-side code read it from the token instead of hitting `public.users`, and the `private.get_my_household_id()` RLS helper can read it on every household-scoped query.

**NOT safe to ship without it**: there is no fallback. `private.get_my_household_id()` returns `NULL` for a token without the claim (the original `public.users` fallback was removed in `20260514163400_drop_users_fallback_from_get_my_household_id.sql`), so every household-scoped RLS policy matches zero rows, and `getServerUser()` treats a claim-less token as unauthenticated — users get an empty app and a bounce to `/login`. Enable the hook (and have users re-login so their tokens carry the claim) before pointing the app at a project.

The hook setting is project-level, not schema-level, so the daily Dev reset doesn't clear it — no need to re-toggle after a reset.

See [Supabase: Custom Access Token Auth Hook](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook) for the full hook contract.

### Signing Keys (asymmetric JWT, manual, both projects)

The app verifies JWT signatures locally against the project's JWKS endpoint (`<project>/auth/v1/.well-known/jwks.json`). This requires asymmetric signing keys (ES256/RS256) — legacy HMAC projects can't expose a public key, so the verifier (`src/lib/server/jwt-verify.ts`) will reject every token.

Dashboard → **Authentication → Signing Keys** → rotate the active key to **ES256** (P-256). The previous HMAC key remains usable until existing tokens expire (≤1h with default `jwt_expiry`), so the cutover is non-disruptive. Verify `https://<project>.supabase.co/auth/v1/.well-known/jwks.json` returns the new public key before merging app-side changes that depend on it.

> **Merge-order requirement.** App code in `main` (after [PR #128](https://github.com/tucared/quick-budget/pull/128)) requires the Prod project to be on asymmetric keys. **Rotate Prod first, then merge** — merging while Prod is still HMAC will lock everyone out until the rotation lands.

Local dev needs the same — see [README: Quick Start](./README.md#quick-start) for the `npm run setup:signing-keys` bootstrap.

### GoTrue 2.189+ `enable_signup` quirk

`supabase/config.toml` keeps `[auth.email] enable_signup = true` even though the global `[auth] enable_signup = false` already blocks new registrations. GoTrue 2.189+ repurposed the per-provider `enable_signup` flag — setting it to `false` disables email **login** entirely, not just signup. If you ever tighten that config, leave the email-scoped flag alone and rely on the global one. The same applies to the dashboard equivalent on Dev/Prod.

## CI/CD Pipeline

The workflows that check a PR, and those that run after a merge or on a schedule:

| Workflow | Trigger | What it does |
|---|---|---|
| `checks.yml` | Every PR; push to `main` | `npm run lint` + `npm run typecheck` + `npm test` (Vitest) |
| `database.yml` | Every PR | `npm run test:db`: builds a database from all migrations and seeds in PGlite, then runs `supabase/tests/` |
| `audit-packages.yml` | Every PR; Mondays; push to `main` that touches `package.json`/`package-lock.json`. Not required to merge | `npm audit --omit=dev --audit-level=high` (fails on high/critical CVEs in prod deps; devDeps intentionally excluded) |
| `generate-migration.yml` | PR touching `supabase/schemas/**`; again when `apply-to-dev` is added | Boots a local Postgres (via `supabase db start`), runs `supabase db diff`, auto-commits the generated migration and the TypeScript types back to the PR branch. No migration if schemas are in sync; types are refreshed either way. With the `apply-to-dev` label, a separate job runs `supabase db push` on Dev |
| `rpi.yml` | PR or push to `main` touching `infra/rpi/**` | Builds and starts the Raspberry Pi's containers, then runs `roam check` |
| `migrate-prod.yml` | Push to `main` touching `supabase/migrations/**` | `supabase db push` to prod, then `supabase db advisors --level error --fail-on error` to catch missing RLS |
| `reset-dev.yml` | Daily 05:00 UTC; push to `main` touching `supabase/**` | `supabase db reset --linked` against the Dev project |
| `backup-prod.yml` | Daily 03:00 UTC | `pg_dump` of prod, uploaded as a GitHub Actions artifact (90-day retention) |

## Supabase Setup

### Initial Setup (New Project)

1. Go to https://app.supabase.com → "New Project"
2. Set name, database password, and region
3. Wait ~2 minutes for provisioning

```bash
# Link and push schema + seeds
supabase link --project-ref <project-ref>
supabase db push --remote --include-seed
```

Seeds create two test users, categories, budget allocations, expenses, and exchange rates with fake data. Verify in Supabase Dashboard → Table Editor.

### Onboarding users (password-free)

There is no in-app signup (`[auth] enable_signup = false`). Provision each real
user directly in the project, then let them set their own password via the
recovery flow — no plaintext password ever leaves the SQL:

1. Insert the `auth.users` row **without a usable password** —
   `encrypted_password = extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf'))`,
   `email_confirmed_at = NOW()` — plus the matching `auth.identities` row
   (mirror `supabase/seeds/01_create_users.sql`). The `on_auth_user_created`
   trigger auto-creates a household + `public.users` row; repoint and delete the
   orphan(s) to merge users into a shared or non-EUR household (same pattern the
   seed uses for its GBP example).
2. The user opens `/login` → **Forgot password?** → gets a link →
   `/auth/callback` (exchanges the code) → `/auth/update-password` (sets the
   password) → `/expenses`.

Requires the [JWT claims hook](#customize-access-token-jwt-claims-hook-manual-both-projects)
(so the new token carries `household_id`) and working [SMTP](#email--smtp-for-password-recovery-manual-both-projects).
`resetPasswordForEmail` only mails **existing** users and never reveals whether
an address is registered — a stranger entering an unknown email gets a neutral
confirmation, no account, and no email sent. Use a real, deliverable domain;
Supabase rejects obviously-invalid addresses (e.g. `example.com`) with
`email_address_invalid`. Note providers that pre-scan links (e.g. DuckDuckGo
Email) can consume the one-time token before the user clicks, showing "link
invalid or expired" — request a fresh link and click promptly.

### Database Baseline

`supabase/migrations/20260308171853_baseline.sql` was generated from prod via `supabase db dump` as a one-time bootstrap. All subsequent changes go through the schema-driven flow described below — the baseline is frozen.

**Limitation:** `pg_dump` doesn't capture cross-schema triggers (e.g., the `on_auth_user_created` trigger on `auth.users`). These were added manually to the baseline.

#### Regenerating the baseline from prod (only if you must reset history)

```bash
supabase link --project-ref <prod-project-ref>
supabase db dump --remote -f supabase/migrations/<timestamp>_baseline.sql
# Manually add the auth trigger (see comment in the file)
supabase db reset  # Verify locally
```

## Postgres Version

Postgres 17 everywhere. Four places decide it, and nothing keeps them equal for you:

| Where | Set by |
|---|---|
| Dev and Prod | Supabase, per project: Dashboard → Settings → General → "Upgrade project". Nothing in this repo changes it |
| Local Supabase and `Generate Migration` | `major_version` in `supabase/config.toml` |
| `npm run test:db` | `@electric-sql/pglite` in `scripts/test-database/package.json`: 0.4 is Postgres 17, 0.5 is 18, 0.6 is 19 |
| Backups | `postgresql-client-17` in `backup-prod.yml`. `pg_dump` refuses a server newer than itself |

**Tests must not run on a newer major version than Prod**: a migration could pass them and then fail on Prod. So PGlite stays on 0.4, although newer ones exist, until Supabase offers the next major version.

Migrations and the Postgres version are separate. No migration upgrades Postgres, and an upgrade needs no migration and keeps the data. But every new database replays all migrations, so an old one that the new version refuses has to be edited. Prod never runs it again.

**Minor version** (17.6 → 17.12): press "Upgrade project" on Dev, check the app, then on Prod. The project is offline meanwhile. No change here.

**Major version**, once Supabase offers it. Merge no other database change until the end:

1. In a PR, raise `major_version` and PGlite. From 0.5 on, `pgtap` comes from its own package, `@electric-sql/pglite-pgtap`. Get `npm run test:db` green, and run `Generate Migration` on the branch: it must produce no migration.
2. Upgrade Dev, run `Reset Dev`, and check the app.
3. Raise the client in `backup-prod.yml` (a newer `pg_dump` reads older servers), then run `Backup Prod`.
4. Upgrade Prod, run `Backup Prod` again, and merge the PR.

[Supabase's guide](https://supabase.com/docs/guides/platform/upgrading) lists what blocks an upgrade.

## Deploying Schema Changes

Edit `supabase/schemas/**` and open a PR: CI generates the migration, and merging to `main` applies it to Prod. The steps, the cases that need a hand-authored migration, and how to try a change on Dev first (`apply-to-dev` label) are in [`supabase-schema-flow`](./.agents/skills/supabase-schema-flow/SKILL.md).

Two things to know as the reviewer:

- Read the SQL the bot produced, especially RLS on any new table.
- GitHub starts no checks on the bot's commit. The PR can merge only after one more push to the branch, even an empty commit.

### Prod migration setup (one-time)

1. Create two scoped access tokens at https://supabase.com/dashboard/account/tokens, one per project (not Legacy full-access):
   - `gh-actions-supabase-prod` — Prod only: Project Settings, API Keys, API Key Secrets, Connection Pooling, Advisors (all Read)
   - `gh-actions-supabase-dev` — Dev only: Project Settings, API Keys, API Key Secrets, Connection Pooling (all Read)
2. In your GitHub repo, go to **Settings → Environments**. Vercel's GitHub integration already creates two environments named after its own (`Production`, `Preview`), so CI reuses those rather than adding parallel ones — **Production = Prod Supabase, Preview = Dev Supabase**, mirroring Vercel's own mapping:
   - **`Production`** — Deployment branches: **Selected branches → `main`** only, so a dispatch on another branch gets no Prod secrets. Vercel's production deploys come from `main`, so they're unaffected.
   - **`Preview`** — no branch restriction (the `apply-to-dev` job runs on PR branches).
3. In **each** environment, add the same names with that project's values (no Supabase secrets at repository level):

| Name | Kind | Used by | What |
|---|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | secret | migrate-prod, reset-dev, apply-to-dev | That environment's scoped token (from step 1) |
| `SUPABASE_PROJECT_REF` | secret | all | Project ref (Supabase Dashboard → Project Settings) |
| `SUPABASE_DB_PASSWORD` | secret | all | Database password |
| `SUPABASE_POOLER_HOST` | variable | backup-prod, reset-dev (seed rotation) | Pooler host, e.g. `aws-0-eu-west-3.pooler.supabase.com` (Dashboard → Connect) |
| `DEV_SEED_PASSWORD` | secret, `Preview` only | reset-dev (optional seed rotation) | Private password for Dev seed users |

The connection URL is built from ref + pooler host, with the password passed via `PGPASSWORD`.

### Manually resetting Dev

Outside the daily cron:
```bash
supabase link --project-ref <dev-project-ref>
supabase db reset --linked
```
Or trigger `reset-dev.yml` from **Actions → Reset Dev → Run workflow**.

## Backups

Supabase Free tier has **no built-in backups**. `backup-prod.yml` runs `pg_dump` daily, encrypts the dump with [`age`](https://age-encryption.org) to a post-quantum hybrid (ML-KEM-768 + X25519) recipient committed at `.github/backup-recipient.txt`, and stores the ciphertext as a GitHub Actions artifact (retained 90 days). The matching private key lives only in 1Password — the workflow can produce backups but cannot decrypt them, which is what makes it safe to keep the artifacts in a public repo.

### Setup (one-time, after creating Supabase project)

1. Make sure `SUPABASE_PROJECT_REF`, `SUPABASE_DB_PASSWORD` and the `SUPABASE_POOLER_HOST` variable are set in the `Production` environment (see Prod migration setup above). The workflow connects through the transaction pooler (port 6543).
2. Confirm the recipient public key is in place: `.github/backup-recipient.txt` should contain a single `age1pq1...` line. The matching private key is in 1Password as "Quick Budget backup key" — without it backups cannot be restored.
3. The backup runs automatically at 03:00 UTC daily. You can also trigger it manually from **Actions → Backup Prod → Run workflow**.

### Restoring from backup

Requires `age` ≥ 1.3.0 on the decrypting machine (native PQ-hybrid support landed in 1.3.0; older versions need the separate `age-plugin-pq`). On macOS: `brew upgrade age`. On Linux: download from <https://github.com/FiloSottile/age/releases>.

1. Go to **Actions → Backup Prod** and download the artifact for the desired date
2. Unzip it to get the `.sql.age` file
3. Decrypt with the private key from 1Password, then restore:
   ```bash
   age -d -i ~/quick-budget-backup-key.txt \
     quick-budget-YYYYMMDD-HHMMSS.sql.age \
     > quick-budget-YYYYMMDD-HHMMSS.sql
   psql "$SUPABASE_DB_URL" < quick-budget-YYYYMMDD-HHMMSS.sql
   ```

### Rotating the backup key

If the private key is suspected compromised or you want to roll it for hygiene:

1. On a trusted laptop with `age` ≥ 1.3.0 installed:
   ```bash
   age-keygen -pq -o ~/quick-budget-backup-key.txt
   ```
2. Stash the new file in 1Password (replace the previous entry).
3. Replace the single line in `.github/backup-recipient.txt` with the new `age1pq1...` public key (strip the `# public key: ` prefix from the keygen output).
4. Commit, push, merge. From the next scheduled run, new backups are encrypted to the new key.
5. Keep the old private key in 1Password until the 90-day retention window has expired on the last artifact encrypted to it, then delete.

### Before risky operations

Always run a manual backup before migrations or schema changes. Easiest path: trigger the workflow manually from **Actions → Backup Prod → Run workflow** so the ciphertext goes through the same encrypt-and-upload path. For a fully local backup:
```bash
pg_dump "$SUPABASE_DB_URL" --no-owner --no-privileges --clean --if-exists \
  | age -R .github/backup-recipient.txt -o "backup-$(date +%Y%m%d).sql.age"
```

## Other Notes

Exchange rates are fetched from [Frankfurter](https://www.frankfurter.dev) — free, no API key required.
