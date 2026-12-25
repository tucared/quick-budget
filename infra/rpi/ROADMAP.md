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

## Decided against

- Dependabot, Renovate, or a weekly issue for updates (December 2026). The Monday audit reports security holes in production packages, and an agent session can fix and try the app before the PR. How: [Update dependencies](../../docs/operations.md#update-dependencies)

## Later

- Pi-hole admin over Tailscale (`tcp:80` in the policy grant + nftables)
- SSD or Ethernet if `npm ci` gets slow
