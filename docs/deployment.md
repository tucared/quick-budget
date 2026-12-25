# Deployment

How to set up Quick Budget on Vercel and Supabase Cloud, once. For what comes after (CI, backups, adding users, upgrades), see [operations.md](./operations.md).

## Environments

| Environment | Frontend | Database | Branch |
|---|---|---|---|
| **Local** | `npm run dev` (localhost:3000) | `supabase start` (Docker) | any |
| **Dev** | Vercel preview | Supabase Cloud, Dev project | PR branches |
| **Prod** | Vercel production (`quick-budget-xi.vercel.app`) | Supabase Cloud, Prod project | `main` |

## 1. Create the Supabase projects

Create one project for Dev and one for Prod at https://supabase.com/dashboard, both on Postgres 17. Then, for each:

```bash
supabase link --project-ref <project-ref>
supabase db push --linked                  # Prod
supabase db push --linked --include-seed   # Dev
```

The seeds are for Dev only: they create users whose passwords are public in this repo.

## 2. Configure authentication

These settings live in each project's dashboard, under **Authentication**. Do them in both projects, before the app points at them.

### Redirect URLs

URL Configuration:

| | Site URL | Redirect URLs |
|---|---|---|
| **Prod** | `https://quick-budget-xi.vercel.app` | `https://quick-budget-xi.vercel.app/**` |
| **Dev** | `https://quick-budget-tucareds-projects.vercel.app` | `https://*-tucareds-projects.vercel.app/**` (covers every preview) |

Password recovery returns to `/auth/callback`. If you narrow the redirect URLs, keep that path in them: otherwise Supabase silently sends the link to the Site URL, and recovery breaks. `localhost` isn't allowed by default: to test recovery from a local app against Dev, add `http://localhost:3000/**` there.

### Signing keys

Signing Keys → rotate the active key to **ES256** (P-256). The app rejects every token signed with the older HMAC keys, because they have no public key to check against (`src/lib/server/jwt-verify.ts`).

Check that `https://<project-ref>.supabase.co/auth/v1/.well-known/jwks.json` returns the new key. Tokens signed with the previous key stay valid until they expire, an hour at most.

### Access token hook

Hooks → **Customize Access Token (JWT) Claims** → enable it with:

| Field | Value |
|---|---|
| Hook type | Postgres |
| Schema | `private` |
| Function | `custom_access_token_hook` |

The hook adds `household_id` to the token. The app and the row-level security policies read it from there, and nothing replaces it: without the hook, users see an empty app and are sent back to `/login`. Users who signed in before you enabled it must sign in again.

- **The function isn't in the list?** The migrations aren't applied to that project yet: do step 1 first.
- The setting survives the daily Dev reset.

[Supabase's guide](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook) describes the hook in full.

### Email

SMTP Settings → add a custom provider on Prod (Resend, SendGrid, SES, Postmark…), with a sender your domain may use. Password recovery and new users depend on these emails. Supabase's built-in sender allows only a few an hour: adding two users can be enough to hit `429 over_email_send_rate_limit`.

### Signups

Turn signups off for the whole project, but leave the **Email** provider's own signup setting on. Since GoTrue 2.189, turning that one off disables sign-in by email too. `supabase/config.toml` does the same for local.

## 3. Configure Vercel

Connect the project to the GitHub repo. A push to `main` then deploys to production, and a PR gets a preview.

Project Settings → Environment Variables:

| Variable | Production | Preview |
|---|---|---|
| `NEXT_PUBLIC_SUPABASE_URL` | Prod project URL | Dev project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY` | Prod publishable key | Dev publishable key |

`vercel.json` runs the functions in Paris (`cdg1`), next to the Prod database (`eu-west-3`). If the database moves to another region, change it to match: the distance adds to every request.

## 4. Configure GitHub

The workflows need access to both databases.

1. Create two scoped tokens at https://supabase.com/dashboard/account/tokens, not legacy full-access ones. All permissions are Read:
   - `gh-actions-supabase-prod`, Prod only: Project Settings, API Keys, API Key Secrets, Connection Pooling, Advisors
   - `gh-actions-supabase-dev`, Dev only: the same without Advisors
2. In the repo's **Settings → Environments**, use the two that Vercel created:
   - **`Production`** is Prod. Limit its deployment branches to `main`, so no other branch gets Prod secrets.
   - **`Preview`** is Dev. Leave it unrestricted: the `apply-to-dev` job runs on PR branches.
3. Add these to **each** environment, with that project's values. Keep them out of the repository-level secrets.

| Name | Kind | Used by | What |
|---|---|---|---|
| `SUPABASE_ACCESS_TOKEN` | secret | migrate-prod, reset-dev, apply-to-dev | The token from step 1 |
| `SUPABASE_PROJECT_REF` | secret | all | Project ref (Project Settings) |
| `SUPABASE_DB_PASSWORD` | secret | all | Database password |
| `SUPABASE_POOLER_HOST` | variable | backup-prod, reset-dev | Pooler host, e.g. `aws-0-eu-west-3.pooler.supabase.com` (Connect) |
| `DEV_SEED_PASSWORD` | secret, `Preview` only | reset-dev | Optional: replaces the public password of the Dev users after each reset |

## 5. Set up backups

Supabase's free tier has none, so `backup-prod.yml` makes them. Create a key pair as in [Rotate the backup key](./operations.md#rotate-the-backup-key), then run **Actions → Backup Prod → Run workflow** and check that it uploads a file.
