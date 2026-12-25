---
name: rpi-sandbox
description: Operate, explain or change Pi Roam on the Raspberry Pi (`infra/rpi/`) and guide the owner through it. Use when the user mentions the rpi, Pi Roam, the `roam` command, the quick-budget machine or container, adding a machine or MCP server, an allowlist, the GitHub App, or when something in that setup doesn't work.
---

# Pi Roam on the rpi

Read `infra/rpi/README.md` first: words, parts, keys, daily use, and a table of symptoms. Then, for the task at hand:

- adding or changing anything: `infra/rpi/CHANGING.md`
- the host, the GitHub App, settings on Roam's page (machines, projects, MCP servers), a lost SD card: `infra/rpi/HOST.md`

## Guide the owner

The owner runs everything on the rpi; you usually can't reach it. They are often on a phone, typing in Termux.

- Say first **where** a command runs: Termux (`~ $`), the rpi (`max@raspberrypi`), the Roam page, or GitHub.
- Give short blocks to paste, one goal each, and what they must print when it worked. Then wait.
- Use plain words and short sentences. Explain a term the first time.
- Verify what you can yourself (is the PR merged? what does the rule on `main` say?) before you give the next step.
- Many problems are a merged change that isn't installed yet. Check that first.
- A key, a token or a `roam link` never goes in the chat. Move files with `ssh rpi '… cat > file' < file`.
- Separate what can't be undone, and say what it deletes.

## Rules

- **Ask before every `ssh rpi`**, even read-only. The owner runs anything with `sudo`.
- Ask before anything that restarts Roam: `rebuild`, `restart` and `upgrade` stop running work, and so does `update` unless only docs, tests or `host/` changed.
- The repo is public: no secrets, and no Tailscale network name.
- Agents never work on "This device": it is Roam's own container, next to the keys.
- Files under `infra/rpi/host/` go to `/etc` by hand (HOST.md §4). `roam update` doesn't install them.

## Bumping pins

Only to releases at least 7 days old. Pins are `ARG`s and digests in the Containerfiles:

- gh: `gh api repos/cli/cli/releases`; sha256 from the asset's `digest`
- `Containerfile.roam-base` is rebuilt by `roam upgrade` only, not by `roam update`
- images: tag `last_updated` and `digest` from `https://hub.docker.com/v2/repositories/library/<image>/tags/<tag>` (blocked on `quick-budget`: ask the owner, or use another environment)
- Pi Roam can't be pinned: `roam upgrade` takes the newest, and there is no backup, so the owner decides when
