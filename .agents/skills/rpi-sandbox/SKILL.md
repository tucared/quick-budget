---
name: rpi-sandbox
description: Operate Pi Roam on the Raspberry Pi (`infra/rpi/`) — deploy changes, rebuild images, check health, read proxy denials, bump pinned versions, or rebuild the host from scratch. Use when the user mentions the rpi, Pi Roam, the quick-budget machine or container, the egress allowlist, tinyproxy, `roam.service`, or `infra/rpi/`.
---

# Pi Roam on the rpi

Design, commands and limits: `infra/rpi/README.md`. Full host setup: `infra/rpi/HOST.md`.

## Rules

- **Ask before every `ssh rpi`**, even read-only. The user runs anything needing `sudo` themselves; give the command and what it does.
- If you are an agent on the `quick-budget` machine, you can't reach the rpi host: propose changes in a PR instead.
- Never commit secrets or the tailnet name (the repo is public). The GitHub App's key and the Supabase Dev values live in `~/.config/roam/` on the rpi, the OpenRouter key in Roam's vault.
- Never ask for or print a `roam link`: it signs in as the owner.
- The host runs these files from `~/sandbox-src`, a host-only clone that tracks `main`.
- Never give agents work on "This device": that is Roam's own container, next to the vault key.

## Deploy a change

Merge to `main` first. Then the user runs `roam update` on the rpi: it shows the commits, asks, and rebuilds. A restart stops running work, so ask first. Files under `infra/rpi/host/` go to `/etc` and need `sudo install` by the user (HOST.md §4).

## Health check

`roam status`, `roam check`, `roam logs` (refused websites are at the end). Storage must be overlay, not vfs: `podman info --format '{{.Store.GraphDriverName}}'`.

## Allowing a new host

Add an anchored ERE line to `infra/rpi/allowlist.quick-budget.txt` (e.g. `^example\.com$`), and update `machine-instructions.md` if agents should know. Prefer installing a tool in the image over allowlisting a download host.

## Bumping pins

Only to releases at least 7 days old. Pins live as `ARG`s / digests in the Containerfiles:

- gh: `gh api repos/cli/cli/releases`; sha256 from the asset `digest` field
- images: tag `last_updated` + `digest` from `https://hub.docker.com/v2/repositories/library/<image>/tags/<tag>`
- Pi Roam can't be pinned; `roam upgrade` takes the newest. There is no backup: the user decides when.
