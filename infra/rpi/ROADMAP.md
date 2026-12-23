# rpi roadmap

## Roam

- Supabase MCP for Dev, added in Roam (sign-in in its vault, not on the machine)
- `web` machine: open internet with private addresses blocked (tinyproxy can't do that reliably), no keys, its own clone of the repo and never a shared folder
- Chat project with no machine; check which of Roam's own tools the agent keeps there
- Tailscale sign-in plugin: `tailscale serve` tells Roam who is asking (`Tailscale-User-Login`), so cleared browser data needs no new link
- A second identical machine for parallel work
- Backup, once Roam's own can be turned on

## Version bumps

- `.github/dependabot.yml` with `cooldown: default-days: 7`: `docker` in `/infra/rpi` (base image digests), `npm` and `github-actions` in `/`
- Dependabot can't see the `gh` pin (`ARG`): Renovate, or a weekly workflow that opens an issue

## Later

- Pi-hole admin over Tailscale (`tcp:80` in the policy grant + nftables)
- SSD or Ethernet if `npm ci` gets slow
