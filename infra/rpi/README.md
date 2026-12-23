# Pi Roam on the Raspberry Pi

[Pi Roam](https://pi.dev/roam) is a web page for the [pi](https://pi.dev) coding agent. It runs here in rootless podman containers and is used from the phone over Tailscale. Setting up the host from scratch: [HOST.md](./HOST.md). What's next: [ROADMAP.md](./ROADMAP.md).

## Commands

On the rpi (`tailscale ssh max@rpi`), type `roam` for a menu.

| Command | What it does |
|---|---|
| `roam start` / `roam stop` | Start or stop everything. Conversations and files are kept |
| `roam link` | A sign-in link for a new browser, ready to open |
| `roam status` | What runs, memory, disk |
| `roam check` | Test that everything works, and that what must be blocked is blocked |
| `roam logs` | What went wrong, refused websites included |
| `roam update` | Show new changes to this folder on `main`, then install them. Roam keeps its version |
| `roam upgrade` | Install the newest Pi Roam. No way back, and there is no backup |
| `roam setup` | The first-time steps, one by one |
| `roam github` | Connect the GitHub App the agents act as |
| `roam restart`, `rebuild`, `shell` | Less often needed |
| `roam delete-everything` | Deletes conversations and unpushed files, after you type `DELETE` |

`roam.service` starts everything after a reboot.

## Shape

```
phone ─► tailscale serve :8443 ─► host 127.0.0.1:8787 ─► roam-front ─► roam (page, agents, vault) ─► roam-proxy ─► openrouter.ai, pi.dev
                                                                        │ SSH
                                                                        ▼
                                                                   quick-budget (read, write, edit, bash) ─► quick-budget-proxy ─► GitHub, npm
```

| | `roam` | `quick-budget` |
|---|---|---|
| In Roam's words | the server, "This device" | an SSH host, the agents' machine |
| Keys | OpenRouter key, in Roam's vault | a GitHub App token that lasts an hour, readable by agents |
| Volume | `roam-spike-data`: conversations, settings, vault and its key | `quick-budget-home`: the clone, the SSH host key |
| Reaches | `allowlist.roam.txt`, `quick-budget` | `allowlist.quick-budget.txt` and the Supabase Dev project |

Both have no route out except their proxy, no capabilities, and a memory limit. The host never runs scripts an agent can write: these files run from `~/sandbox-src`, a host-only clone of `main`.

## Why this shape

- **Agents work outside Roam's container.** Whoever runs commands as Roam's user can read the vault key, and so the OpenRouter key. On `quick-budget` there is only a short-lived GitHub token.
- **Agents act as a GitHub App, not as you.** `main` needs one approval, and an author can't approve their own PR, so an agent can't merge its work into production or into the scripts the host runs. The App's key stays on the host, which gives the machine a new token every 30 minutes (`roam-github-token.timer`).
- **SSH, not podman.** Access to podman is access to the host user's files. Roam only sees a machine it can reach over SSH.
- **Roam can't be reached from `quick-budget`.** Its forwarder listens on the front network only.
- **`--init`:** Roam's command line refuses a server whose pid is 1.
- **Port 8443:** Pi-hole has 443.

## Use

- Start sessions inside the **Quick Budget** project. All its sessions share one folder, `~/quick-budget`: let one at a time change files, and ask the agent for a fresh `origin/main` when you want one.
- [machine-instructions.md](./machine-instructions.md) is mounted read-only as the machine's `~/.config/pi/AGENTS.md`. Only sessions on this machine read it.
- Use a browser that keeps its data. Roam's sign-in lives there, and clearing it means a new `roam link`.

## Dogfooding

At each start, `roam` writes the repo's `.env.local` with the Supabase Dev address and publishable key, and allows that one project in the proxy. Both values are public ones, kept in `~/.config/roam/.env`. Agents sign in to the app with the seeded test account.

The image ships Debian's Chromium (Chrome for Testing has no Linux ARM build). `AGENT_BROWSER_EXECUTABLE_PATH` and `AGENT_BROWSER_PROXY` point agent-browser at it and the proxy, and `chromium-policy.json` turns off its Google background services. agent-browser comes from the repo's devDependencies, so run it as `npx agent-browser` in `~/quick-budget`. The machine is capped at 3 GB: stop `next dev` and run `npx agent-browser close` when done.

## Known limits

- **"This device" is blocked per project.** "Disable here" in the Quick Budget project stops its agents from using it. A session started outside the project can still use it, next to the vault key.
- Agents can read and misuse the GitHub token while it lasts: push branches, open and edit PRs and issues. Labels too, so a PR labelled `apply-to-dev` can run its migrations on Supabase Dev. The hosts they reach can receive data.
- The approval rule only holds for agents that act as the App. Claude Code sessions act as the owner.
- Agents can change data in Supabase Dev through the app. It resets daily. There is no Supabase MCP or SQL access.
- There is no backup. A dead SD card loses the conversations and any unpushed work. A copy of `roam-spike-data` would hold the vault key: treat it as a secret.
- Roam itself is not pinned (`Containerfile.roam-base`). Its image is built once and kept. If it is deleted, the next build takes the newest Roam.

## Pins

Everything else is pinned in the Containerfiles: base images by digest, gh by sha256. Only bump to releases at least 7 days old.

## Storage

Rootless podman must use `overlay` via `fuse-overlayfs` (HOST.md §1.6). The `vfs` fallback copies every layer in full: tens of GB on the SD card, and builds that stall the whole host, Pi-hole included.
