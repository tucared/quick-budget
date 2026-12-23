# rpi roadmap

## Roam

- `web` machine: open internet with private addresses blocked, no repo, no keys
- Chat project with no machine; check which of Roam's own tools the agent keeps there
- Tailscale sign-in plugin: `tailscale serve` tells Roam who is asking (`Tailscale-User-Login`), so cleared browser data needs no new link
- Supabase Dev on `quick-budget` (the removed pi sandbox had it: see `infra/rpi` before the Roam change), to test UI changes there now that the browser is installed
- A second identical machine for parallel work
- Backup, once Roam's own can be turned on

## Version bumps

- `.github/dependabot.yml` with `cooldown: default-days: 7`: `docker` in `/infra/rpi` (base image digests), `npm` and `github-actions` in `/`
- Dependabot can't see the `gh` pin (`ARG`): Renovate, or a weekly workflow that opens an issue

## Later

- Pi-hole admin over Tailscale (`tcp:80` in the policy grant + nftables)
- SSD or Ethernet if `npm ci` gets slow
