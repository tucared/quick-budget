# rpi roadmap

How to add any of these: [CHANGING.md](./CHANGING.md).

## Roam

- A way to carry a Research document into a Quick Budget session without retyping it
- Chat project with no machine; check which of Roam's own tools the agent keeps there
- Tailscale sign-in plugin: `tailscale serve` tells Roam who is asking (`Tailscale-User-Login`), so cleared browser data needs no new link
- A second identical machine for parallel work
- A machine for another repo, to build a second app with someone invited to its project (CHANGING.md, Add a machine)
- Backup, once Roam's own can be turned on

## Tests

- Start `main`, then `roam rebuild` with the PR: catches a change that breaks existing volumes and networks
- The same tests on Debian 12 with podman 4.3, as on the rpi

## Version bumps

- `.github/dependabot.yml` with `cooldown: default-days: 7`: `docker` in `/infra/rpi` (base image digests), `npm` and `github-actions` in `/`
- Dependabot can't see the `gh` pin (`ARG`): Renovate, or a weekly workflow that opens an issue

## Later

- Pi-hole admin over Tailscale (`tcp:80` in the policy grant + nftables)
- SSD or Ethernet if `npm ci` gets slow
