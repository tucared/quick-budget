# Operations

Running Quick Budget once it is [deployed](./deployment.md).

## CI/CD pipeline

| Workflow | File | Trigger | What it does |
|---|---|---|---|
| Check: App | `check-app.yml` | Every PR; push to `main` | Required to merge. Lint, type check, unit tests, and `npm run test:db`: builds a database from all migrations and seeds in PGlite, then runs `supabase/tests/`. Also fails if `supabase/schemas/` changed without a new migration |
| Check: Dependencies | `check-dependencies.yml` | Every PR; Mondays; push to `main` that touches `package.json` or `package-lock.json` | Fails on high or critical CVEs in production dependencies. Not required to merge |
| Check: Raspberry Pi | `check-rpi.yml` | PR or push to `main` touching `infra/rpi/**` | Tests and lints the Raspberry Pi's scripts; builds and starts its containers, then runs `roam check` |
| PR: Generate Migration | `pr-generate-migration.yml` | PR touching `supabase/schemas/**`; again when `apply-to-dev` is added | Commits the generated migration and TypeScript types to the PR. With the `apply-to-dev` label, also applies the migration to Dev |
| Dev: Reset | `dev-reset.yml` | Daily; push to `main` touching `supabase/**` | Rebuilds Dev from migrations and seeds |
| Prod: Migrate | `prod-migrate.yml` | Push to `main` touching `supabase/migrations/**` | Applies the migrations to Prod, then fails on advisor errors such as missing RLS |
| Prod: Backup | `prod-backup.yml` | Daily | Encrypted dump of Prod, kept 90 days. Red if a table is missing from it |

The daily runs are scheduled for 03:17 (backup) and 05:17 UTC (reset), but GitHub often starts them hours late.

GitHub turns off the schedules of a public repo after 60 days without activity: no more backups, audits or resets. If it emails you about that, turn them on again under **Actions → the workflow → Enable workflow**.

To reset Dev or back up Prod at any time, use **Actions → the workflow → Run workflow**.

## Review a schema change

Merging applies the migration to Prod. How to write one is in [`supabase-schema-flow`](../.agents/skills/supabase-schema-flow/SKILL.md). As the reviewer:

- Read the SQL the bot produced, especially RLS on any new table, and any `DROP`. A `DROP COLUMN` next to an `ADD COLUMN` may be a rename, which would lose the data.
- GitHub starts no checks on the bot's commit. The PR can merge only after one more push to the branch, even an empty commit.
- Before a risky change, run **Prod: Backup**.

## Add a user

There is no signup in the app, so you create the user in Supabase. This needs the [access token hook](./deployment.md#access-token-hook).

1. In the project's SQL Editor, insert the `auth.users` row and its matching `auth.identities` row, as in `supabase/seeds/01_create_users.sql`.
2. A trigger creates a household and a `public.users` row. To put users in one household, or in one that isn't in EUR, point them to it and delete the leftover households, as the seed does. Its comments show how to make a GBP household.
3. [Set a password](#set-a-password), and give it to the user.
4. Help them [add a passkey](#add-a-passkey).
5. If they have an allowance, [say that it is theirs](#set-the-owner-of-an-allowance).

## Set the owner of an allowance

Each member sees their own allowance first, and it has a fixed place in the expense form. The app has no screen for this, so run it in the project's SQL Editor, once per member:

```sql
UPDATE categories
   SET owner_id = (SELECT id FROM users WHERE email = '<member email>')
 WHERE name = '<allowance name>'
   AND household_id = (SELECT household_id FROM users WHERE email = '<member email>');
```

A member owns one allowance at most, and a shared category can't have an owner.

## Add a passkey

Passkeys are the main way to sign in, and the password is the fallback. A passkey can only be added by a signed-in member, in the app:

1. On the member's device, in a normal window, sign in with the password.
2. Open **Settings**, then **Passkeys**.
3. **Add a passkey**, and save it in the password manager they use everywhere. It then works on every device that syncs with it, usually in private windows too. A password manager that is a browser extension must be allowed to run in those.

For a lost device, remove its passkey on the same page. If it was synced, that removes it for all devices. Devices that are signed in stay signed in.

## Set a password

The app can't change or recover a password. When someone forgets theirs, run this in the project's SQL Editor:

```sql
UPDATE auth.users
   SET encrypted_password = extensions.crypt('<new password>', extensions.gen_salt('bf', 10))
 WHERE email = '<their email>';
```

It must report one row. Then delete the query from the editor, which saves it with the password in it. Devices that are signed in stay signed in.

## Backups

`prod-backup.yml` encrypts each dump with [`age`](https://age-encryption.org) for the public key in `.github/backup-recipient.txt`, and stores it as a GitHub Actions artifact. The private key is only in 1Password, as "Quick Budget backup key". The workflow can't decrypt its own backups, which is why they can sit in a public repo. Without that key, nobody can restore them.

You need `age` 1.3.0 or later for the steps below: `brew upgrade age`, or its [releases](https://github.com/FiloSottile/age/releases).

### Restore

1. Download the artifact from **Actions → Prod: Backup**, and unzip it.
2. Decrypt it with the private key from 1Password, then restore:
   ```bash
   age -d -i ~/quick-budget-backup-key.txt \
     quick-budget-YYYYMMDD-HHMMSS.sql.age \
     > quick-budget-YYYYMMDD-HHMMSS.sql
   psql "$SUPABASE_DB_URL" < quick-budget-YYYYMMDD-HHMMSS.sql
   ```

### Back up from your computer

```bash
pg_dump "$SUPABASE_DB_URL" --no-owner --no-privileges --clean --if-exists \
  | age -R .github/backup-recipient.txt -o "backup-$(date +%Y%m%d).sql.age"
```

### Rotate the backup key

1. On a computer you trust:
   ```bash
   age-keygen -pq -o ~/quick-budget-backup-key.txt
   ```
2. Save the file in 1Password. Keep the previous key for 90 days, until the last backup made with it is gone.
3. Put the new public key in `.github/backup-recipient.txt`, as its only line: `age1pq1...`, without the `# public key: ` prefix.
4. Open a PR and merge it. The next backup uses the new key.

## Update dependencies

There is no update bot and no fixed rhythm. Update when **Check: Dependencies** is red, or when you want to: ask an agent to follow this section.

**The audit is red:** update only what it reports, in a PR of its own.

**Update everything:** the audit covers only production packages, so go through the whole table. Take releases that are at least 7 days old, except for a security fix.

| What | Where | How |
|---|---|---|
| npm packages | `package.json` | `npm update --min-release-age=7` (`ETARGET`: a package we already have is newer than that, so wait or leave the flag out), then `npm outdated` for major versions: read their breaking changes first |
| Supabase CLI and its action | `package.json`, workflows | [`supabase-schema-flow`](../.agents/skills/supabase-schema-flow/SKILL.md#supabase-cli-version) |
| Other GitHub Actions | `uses:` in `.github/workflows/` | The latest major version |
| `age` | `AGE_VERSION` in `prod-backup.yml` | Its latest release |
| Node.js | `.nvmrc`, `engines`, `@types/node`, `node` images in `infra/rpi/`, Vercel | One major version everywhere |
| Raspberry Pi: base images, `gh` | `infra/rpi/Containerfile.*` | [`rpi-sandbox`](../.agents/skills/rpi-sandbox/SKILL.md#bumping-pins) |
| Playwright | `scripts/e2e/package.json` | Its latest release, then `npm install --prefix scripts/e2e --package-lock-only` |
| PGlite | `scripts/test-database/package.json` | Only with [Postgres](#upgrade-postgres) |

Then:

1. Run `npm audit`, lint, typecheck, Vitest, `npm run test:db`, `npm run test:e2e` and `npm run build`.
2. Look at the screens in a browser: `test:e2e` checks that the standard flows work, not how they look, and a merge deploys to production.
3. Open one PR for the app and one for `infra/rpi/`. Agents on the Raspberry Pi can't change workflows: they give the owner those edits.
4. After the merge, run `Prod: Backup` if `age` changed, and `Dev: Reset` and `Prod: Migrate` if the Supabase CLI or its action changed.

## Upgrade Postgres

Postgres 17 everywhere. Four places decide it, and nothing keeps them equal for you:

| Where | Set by |
|---|---|
| Dev and Prod | Supabase, per project: Dashboard → Settings → General → "Upgrade project". Nothing in this repo changes it |
| Local Supabase and `PR: Generate Migration` | `major_version` in `supabase/config.toml` |
| `npm run test:db` | `@electric-sql/pglite` in `scripts/test-database/package.json`: 0.4 is Postgres 17, 0.5 is 18, 0.6 is 19 |
| Backups | `postgresql-client-17` in `prod-backup.yml`. `pg_dump` refuses a server newer than itself |

**Tests must not run on a newer major version than Prod**: a migration could pass them and then fail on Prod. So PGlite stays on 0.4, although newer ones exist, until Supabase offers the next major version.

An upgrade needs no migration and keeps the data. But every new database replays all migrations, so an old one that the new version refuses has to be edited. Prod never runs it again.

**Minor version** (17.6 → 17.12): press "Upgrade project" on Dev, check the app, then on Prod. The project is offline meanwhile. No change here.

**Major version**, once Supabase offers it. Merge no other database change until the end:

1. In a PR, raise `major_version` and PGlite. From 0.5 on, `pgtap` comes from its own package, `@electric-sql/pglite-pgtap`. Get `npm run test:db` green, and run `PR: Generate Migration` on the branch: it must produce no migration.
2. Upgrade Dev, run `Dev: Reset`, and check the app.
3. Raise the client in `prod-backup.yml` (a newer `pg_dump` reads older servers), then run `Prod: Backup`.
4. Upgrade Prod, run `Prod: Backup` again, and merge the PR.

[Supabase's guide](https://supabase.com/docs/guides/platform/upgrading) lists what blocks an upgrade.

## Database baseline

`20260308171853_baseline.sql` is a dump of Prod, taken once to start the migration history. Leave it as it is: all later changes are migrations. `pg_dump` leaves out triggers on other schemas, so `on_auth_user_created` on `auth.users` was added to it by hand. A new dump would need the same.
