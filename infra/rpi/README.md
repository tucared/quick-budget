# Pi Roam on the Raspberry Pi

A coding agent for this repo, used from a phone. [Pi Roam](https://pi.dev/roam) is a web page for the [pi](https://pi.dev) coding agent. It runs on a Raspberry Pi at home and is reached over Tailscale.

| To | Read |
|---|---|
| Use it, understand it, fix it | this file |
| Add a website, tool, MCP server, setting or whole machine | [CHANGING.md](./CHANGING.md) |
| Rebuild the Pi from an empty SD card, or replace a key | [HOST.md](./HOST.md) |
| See what is planned | [ROADMAP.md](./ROADMAP.md) |
| Compare with the other places agents work | [docs/agents/environments.md](../../docs/agents/environments.md) |

## Words

- **rpi**, or the host: the Raspberry Pi itself. Only the owner logs in to it.
- **Roam**: the server and its page. It runs the sessions, calls the model and keeps the conversations and the model key.
- **Machine**: where a session's `read`, `write`, `edit` and `bash` run. For Roam each is a computer reached over SSH; here they are containers. `quick-budget` holds the repo and the keys that change it; `web` has the open internet and nothing else.
- **Project**: groups sessions on the Roam page and decides which machine and tools they get.
- **This device**: Roam's word for its own container. Agents must never work there: the keys are in it.
- **`roam`**: our own command on the rpi (the script in this folder). Roam's own is `pi-roam`, inside its container.

## Daily use

1. Phone: Tailscale app on, open Roam from the home screen.
2. Start a session **inside the Quick Budget project**, and ask for a change.
3. The agent opens a PR as `tucared-pi-agent`. Read it on GitHub, approve, merge.

All sessions share the folder `~/quick-budget`, so let one at a time change files. Ask for "a fresh main" before new work.

For **research**, on this repo or anything else, start a session in the **Research** project instead. Its machine, `web`, reads the open internet and GitHub, has no key, and can change nothing. It writes its findings as a document in Roam; you bring them to a Quick Budget session, which reads the document and makes the change.

To manage it: `ssh rpi`, then `roam`. Without a word after it, it shows a menu.

| Command | What it does |
|---|---|
| `roam start` / `stop` / `restart` | Conversations and files are kept |
| `roam status` | What runs, memory, disk |
| `roam check` | Tests what must work, and what must be blocked. With names after it, only the tests that start with them |
| `roam logs` | What went wrong, refused websites included |
| `roam update` | Shows what changed in this folder on `main` and installs it. Restarts only if something that runs changed |
| `roam link` | Signs in a new browser. The link works once, for 10 minutes. Never share it |
| `roam upgrade` | Newest Pi Roam. No way back, and there is no backup |
| `roam github` | Connects the GitHub App, or its new key |
| `roam github-token` | Renews the agents' GitHub token now. A timer does it every 30 minutes |
| `roam setup` | First-time setup, and the values for Roam's page (HOST.md §7). Safe to repeat |
| `roam rebuild` / `shell` | Build the containers again / a shell in `quick-budget` (`roam shell web` for `web`) |
| `roam delete-everything` | Conversations, settings, keys and unpushed files, after you type `DELETE` |

**Merging a change to this folder does nothing on the rpi until `roam update`.**

### Clear your browser without a new link

Each person does this once, in a browser signed in to Roam: open Roam's address with `/_pi-roam/sign-in/tailscale/` after it, and tap **Connect**. From then on, a browser that lost its data shows **Continue as** your name when you open Roam. The same page disconnects.

Clearing a browser doesn't end its sign-in on the server: sign out first, or end old ones in Your settings → Sign-ins and security. Lost a device: remove it in the Tailscale admin console too.

## How it fits together

```
phone
  │ Tailscale, :8443
  ▼
rpi host ─ 127.0.0.1:8787 ─► roam-front ─► roam ──────────► roam-proxy ─────────► model, Supabase and Parallel MCP
  │                                         │ SSH
  │ new GitHub token every 30 min           ├──────────────────────► web ──────────────────► web-proxy ────────────► the internet, minus private addresses
  │                                         ▼
  └──────────────────────────────────► quick-budget ──────► quick-budget-proxy ─► GitHub, npm, Supabase Dev
```

Seven rootless podman containers. `roam` and each machine have no way out except their own proxy. No machine can reach Roam or another machine.

| | `roam` | `quick-budget` | `web` |
|---|---|---|---|
| Job | page, sessions, model calls | the agents' files and commands | research: reads the internet, changes nothing |
| Volume | `roam-spike-data`: conversations, settings, vault and its key | `quick-budget-home`: the clone, SSH host key | `web-ssh`: the SSH host key only |
| Reaches | `allowlist.roam.txt` | `allowlist.quick-budget.txt`, plus the one Supabase Dev project | the public internet on ports 80 and 443 (`squid.conf`). Not this Pi, the other containers, Tailscale or the home network |
| Keys | OpenRouter, Supabase sign-in, Anthropic | the App's GitHub token (an hour), Supabase Dev's public values | none. It reads the repo from GitHub like anyone |
| Memory limit | 2 GB | 3 GB | 1 GB |

### Keys

| Key | Kept | Can an agent read it? | Limits |
|---|---|---|---|
| OpenRouter | Roam's vault | no | spending limit on OpenRouter |
| Anthropic | Roam's vault | no | Console key with a spending limit, or the plan's usage limits / extra usage |
| Supabase sign-in (MCP) | Roam's vault | no, only use its tools | the server address allows Dev only; the sign-in itself covers the organization |
| GitHub App key | `~/.config/roam/` on the host | no | |
| Roam's SSH key for the machines | `roam-spike-data` | no | opens the machines only |
| GitHub token | `quick-budget` | **yes** | one hour, this repo, no merge to `main`, no workflow files |
| Supabase Dev address and publishable key | `~/.config/roam/.env`, `.env.local` | yes | public: the app sends them to every browser |

### Files here

| | |
|---|---|
| `roam` | everything the command does |
| `Containerfile.*`, `start-*.sh` | the images and what they run |
| `allowlist.*.txt`, `tinyproxy.conf` | what the `roam` and `quick-budget` proxies let through |
| `squid.conf` | what the `web` proxy refuses |
| `tailscale-sign-in/` | our Roam plugin: signs people in by their Tailscale account. `start-roam.sh` installs it |
| `machine-instructions.md`, `web-instructions.md` | rules for agents, mounted read-only as each machine's `~/.config/pi/AGENTS.md` |
| `gh.sh`, `roam-github-token.*` | `gh` with the current token, and the timer that renews it |
| `roam.service` | starts everything after a reboot |
| `host/` | firewall, updates and Pi-hole settings for the host |

The host runs them from `~/sandbox-src`, a clone of `main` that no agent can write to.

## Why it is built this way

- **Agents work outside Roam's container.** Whoever runs commands as Roam's user can read its vault.
- **Agents act as a GitHub App.** `main` needs one approval and an author can't approve their own PR, so an agent can't merge into production, or into the scripts the host runs.
- **SSH, not podman.** Access to podman is access to the host user's files. So Roam can't create machines: the `roam` script does.
- **The Supabase MCP is added in Roam, not on the machine.** The sign-in stays in the vault. The CLI would need a powerful token on the machine, and database ports the proxy blocks. A local Supabase needs Docker.
- **Web search is Parallel's MCP, added in Roam for the Research project only.** It needs no account or key, so there is none to leak or spend. In Quick Budget it would be a way around the allowlist.
- **One shared clone, no worktrees.** Simplest with one session at a time. For parallel work, add a second identical machine.
- **The machine that reads the internet has no key.** Web pages carry instructions for agents; on `web` they can reach nothing but more web pages. The machine with the token, `quick-budget`, reaches a short allowlist. A person carries findings from one to the other, and reads them first.
- **Squid for `web`, tinyproxy for the rest.** An allowlist can go by names. "Everything but the home network" can't: any public name may point to a private address. Squid resolves the name, then checks the address.
- **Tailscale may sign people in, but makes no one.** `tailscale serve` names the visitor's account in a header, and drops a forged one. Each person connects their own account, so no list of accounts is kept here, and an unknown account gets nothing.
- **Port 8443**, because Pi-hole has 443. **`--init`**, because Roam's command line refuses a server whose pid is 1.

## When something is wrong

Start with `roam check`.

| You see | Do |
|---|---|
| The page doesn't open | Tailscale app on? Then `roam status`, `roam start` |
| Roam asks you to sign in | Tap **Continue as** your name. No such button: the owner runs `roam link`, then connects their Tailscale account ([how](#clear-your-browser-without-a-new-link)) |
| A merged change to this folder has no effect | `roam update`, then a **new** session. If it says "Already the latest version": `roam rebuild` |
| An agent quotes old rules or limits | Same: its machine or its session is older than the change |
| An agent can't reach a website | Expected if it isn't on the allowlist: `roam logs` names it, CHANGING.md adds it |
| `gh: no GitHub token` or 401 | `roam github-token`. If that fails: `roam github` |
| Supabase tools are missing | Open the MCP server in the project's Settings: sign in again or Reconnect |
| Web search is missing or refused in Research | Missing: HOST.md §7. Refused: probably the free rate limit; wait, or let the agent open pages with `curl` |
| The machine is "Unavailable" | `roam start`, then `roam logs` |
| `web` can't open a website | Expected for a private address, or a port other than 80 and 443. Anything else: `roam check`, then `roam logs` |
| `ssh rpi` shows a link | Normal: Tailscale asks you to confirm every 12 hours |

## Known limits

- **"This device" is blocked per project**, by "Disable here" in the project's Settings. A session started outside the project can still work there, next to the keys. `roam check` can't test this: do it by hand, as in HOST.md §7.
- **A connected Tailscale account is a key to Roam.** Whoever holds an unlocked device of yours gets in, also after its browser was cleared. A program that reaches port 8787 could send the header itself, so the machines can't (`roam check`), and on the host only root and the owner can (`host/nftables.conf`, tested in HOST.md §4). Those two can read Roam's data anyway. Pi-hole may change the firewall, so a hacked Pi-hole could still undo this.
- An agent can misuse the GitHub token: push branches, edit PRs and issues, and label a PR `apply-to-dev`, which runs its migrations on Supabase Dev. Any host it reaches can receive data.
- The approval rule covers the App only. Claude Code sessions act as the owner.
- Agents can change Supabase Dev. It resets daily, and at every merge that touches `supabase/`.
- `web` keeps nothing an agent makes. A document written in Roam survives; a clone in `/tmp` doesn't.
- Web searches go to Parallel, a company outside: don't research anything private with them. It doesn't publish its free limits.
- No backup. A dead SD card loses the conversations, unpushed work, Roam's settings and sign-ins, and the App key. HOST.md rebuilds the rest, with a new App key. A copy of `roam-spike-data` would hold the vault key.
- Pi Roam can't be pinned (`Containerfile.roam-base`): its image is built once and kept. Base images and `gh` are pinned; Debian packages, Chromium included, are as new as the last time their image layer was built.
