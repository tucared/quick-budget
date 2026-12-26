# Development

To install and start the app, follow [Run it locally](../README.md#run-it-locally). The first `supabase start` downloads its images, which takes about 3 minutes.

## Local URLs

| URL | What |
|---|---|
| http://localhost:3000 | App |
| http://localhost:54323 | Supabase Studio (database UI) |

## Commands

```bash
npm run lint             # Oxlint
npm run typecheck        # TypeScript
npm test                 # Unit tests
npm run test:db          # Tests the migrations and seeds, no Docker needed
npm run test:e2e         # Clicks through the standard flows in a browser
npm run types:generate   # TypeScript types from the local database. CI does it on PRs
supabase db reset        # Rebuilds the local database from migrations and seeds
supabase stop
```

## Database

The schema is declared in `supabase/schemas/`, and CI generates most migrations from it. To change it, follow [`supabase-schema-flow`](../.agents/skills/supabase-schema-flow/SKILL.md).

The seeds in `supabase/seeds/` give two users a shared household with about 3 months of fake data.

## Signing keys

The app checks session tokens against public keys (`src/lib/server/jwt-verify.ts`). Local Supabase signs with HS256 by default, which has no public key, so sign-in seems to work and then sends you back to `/login`.

`npm run setup:signing-keys` writes an ES256 key to `signing_keys.json`, which git ignores. Local Supabase uses it once `signing_keys_path` is uncommented in `supabase/config.toml`. After changing that line, run `supabase stop && supabase start`.
