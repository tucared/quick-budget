# Notes: a nicer phone UI for the rpi pi sandbox (context for the next session)

Written for someone (or some agent) who wasn't in the conversation that produced this branch. Plain words first,
details and sources after. Nothing here is secret: no keys, no tailnet name (the repo is public).

## 1. The goal

The owner runs the [pi coding agent](https://github.com/earendil-works/pi) in a hardened rootless podman container on
a Raspberry Pi (`../README.md`), and reaches it from an Android phone over Tailscale with Termux + mosh + tmux. That
works but the UX is a terminal. Goal: a nicer interface on the phone (browser or app), **without weakening the
sandbox**, ideally using an OpenRouter key and keeping pi's simplicity. Secondary goals: reuse the same setup as a
non-coding "web" harness, and contribute something back to Earendil (pi's makers).

## 2. Words used in these notes

- **Harness**: the program that talks to the model and runs its tool calls (pi, Claude Code, Codex…). Avoid "agent".
- **stdio / RPC mode**: `pi --mode rpc` drops the terminal UI and speaks pi's own JSON-lines protocol on
  stdin/stdout. Pi-specific; every client needs custom code.
- **ACP**: Agent Client Protocol, a standard (Zed) for editor ↔ harness, JSON-RPC over stdio. Built for "editor
  starts the harness on the same machine"; its remote transport is still being specified. Pi has only community
  adapters (pi-acp); native ACP in pi was declined once (pi PR #836) and is requested again in pi discussion #4444.
- **Who owns the process**: whoever starts a process owns it; when the owner dies (an SSH session on a phone that
  drops) the process dies. tmux solves this for terminal UIs; nothing generic solves it for RPC streams. That gap is
  why "bridges" exist.
- **Bridge**: always-on program that starts and keeps the harness, lets clients reconnect and catch up, serves the UI.
- **Proxy**: something on the harness's *outgoing* traffic: tinyproxy's allowlist today; a key-injecting proxy idea.
- **Profile**: a hardening template (mounts + allowlist + keys), e.g. `coding` vs `web` (no repo, open internet,
  private IP ranges blocked, separate capped key).

## 3. Earendil's stack (as read on 2026-12-21)

| Layer | What | Notes |
|---|---|---|
| `pi` CLI (`@earendil-works/pi-coding-agent`) | The harness the sandbox runs today | No permission system by design; author says run it in a container |
| `@earendil-works/pi-durable` | Library: durable harness | Every entry committed before shown; resume after crash; `watch()` + `ConversationTranscript` catch-up; steer/follow-up inbox; `env` decides where each tool call runs; model access stays in the host process. Experimental API |
| `@earendil-works/pi-env` | Where tool calls run | Rust daemon over stdio; `Connection({command: [...]})` is free-form, so `podman exec -i <ctr> pi-env` is possible; linux-arm64 builds exist |
| **Pi Roam** (`apps/roam`, MIT) | The product: web UI/PWA, sessions, sharing, roles, apps, plugins, "machines" | Alpha. Server on "This device", tools run on a machine (This device, SSH host, Radius machine). Everything beyond a small base is a plugin, machines and sign-in included |
| Radius | Earendil's hosted relay + accounts | Optional; free in alpha. Not used here: Tailscale does the same job |

Roam facts that mattered (paths in the pi monorepo):

- Server binds **127.0.0.1 only** (`apps/roam/src/server.ts`) and refuses unknown `Host` headers until they're added
  under **Public address** (`plugins/public-address`).
- `pi-roam server` runs in the foreground; `--dir` keeps a whole Pi (data, vault key, plugins) in one folder.
- Model catalog is fetched from `pi.dev`; model calls go to the provider (OpenRouter here).
- Keys go in Roam's encrypted vault (`plugins/secrets`); agents never get a value *through Roam*, but anything running
  as the same OS user can read the vault key file.
- Agents with **Work on This device** can edit and apply plugins, i.e. take over the server. Never grant it when
  This device holds keys.
- Sign-in is bearer tokens in the browser's `localStorage` (no cookie): clearing site data signs you out.
- `CONTRIBUTING.md`: new contributors' PRs/issues are auto-closed; get a maintainer "lgtm" first; issues must not be
  LLM-written; core stays minimal, the rest should be extensions/plugins.

## 4. Options looked at, and why not

| Option | Verdict |
|---|---|
| Better terminal (Termux → mosh + tmux, Termius) | Works today; it's the baseline to beat |
| `ssh rpi pi --mode rpc` | Dies with the SSH connection (stdin EOF / SIGHUP = shutdown) |
| Pi as the container's main process + `podman attach` / `podman logs` | Crude "tmux for RPC"; one shared stdin; time-based catch-up only |
| One-shot `pi -p -c` per message, a fresh container each time | Simple, strongest isolation; no live steering, startup cost per message |
| Pi Mobile (ayagmar/pi-mobile): Android app + Node bridge, `BRIDGE_PI_COMMAND` can wrap podman | Works, maintained, but you build the APK and the UI wasn't liked |
| Pi-Remote (Xpropel): extension + relay + Capacitor apps | Young, AI-written, relay sees content unless E2EE mode, remote shell on by default |
| OpenCode (`opencode serve` + OpenCode Mobile) | Solid, but means leaving pi |
| Hermes (Nous) | Free app for self-hosted servers, but a general assistant, not pi-simple |
| OpenClaw | Popularised "always-on gateway, chat app as window"; runs pi underneath; large, has had security incidents |
| **Pi Roam in a container** | **Chosen for the spike**: official, the right shape (always-on owner, browser as window), plugin system |

## 5. The spike on this branch (works)

See `README.md` here for steps and the results table. Shape:

```
phone (Tailscale app) ─► tailscale serve :8443 ─► host 127.0.0.1:8787 ─► roam-spike-front (socat)
   ─► roam-spike:8788 (socat) ─► pi-roam 127.0.0.1:8787        roam-spike ─► roam-spike-proxy ─► openrouter.ai, pi.dev
```

Everything (Roam server, its agents' bash/files, the vault) is in one container: `--internal` network, cap-drop ALL,
no-new-privileges, its own tinyproxy allowlist, a data volume, no repo, no GitHub token, a throwaway capped key.
Same threat model as today: keys are reachable from inside the box.

Gotchas found: `--init` (pi-roam rejects a server with pid 1); Pi-hole owns host port 443, hence `--https=8443` and the
public address with `:8443`; the tailnet policy only allowed SSH + mosh to `tag:rpi`, so `tcp:8443` was added (remove
after); the phone's browser is on the tailnet only via the Tailscale app, not Termux's userspace `tailscaled`;
first sign-in via `./roam-spike.sh link` with the `ts.net` host swapped in; repeated
`link_closed … heartbeat` log lines, nothing visibly broken.

## 6. "Sign in with Tailscale" plugin (researched, not built)

Problem: every browser-data clear means a fresh owner link over SSH.

- `tailscale serve` adds `Tailscale-User-Login` (and name, picture) for tailnet users, strips client-sent copies,
  adds nothing for tagged devices or Funnel. Docs: https://tailscale.com/kb/1312/serve
- Roam exposes `SignInProviders`, `SignInFlow`, `SignIns.issue` in `/v1/server/sign-in`
  (`apps/roam/plugins/sign-in/contract.server.ts`); Radius already signs people in from proxy headers
  (`plugins/sign-in/relayed.ts`). `PageHeadScripts` with `when: "signedOut"` can auto-redirect to the provider route.
- Minimal plugin: provider `tailscale` with a GET page that POSTs back; the POST checks Host = the public address,
  reads `Tailscale-User-Login`, allows only the owner's login, issues a token; a signed-out head script redirects.
- **Risk**: behind the socat front everything arrives from 127.0.0.1, so anything in the container (agents with bash)
  can forge the header via `curl 127.0.0.1:8787`. Today that grants nothing new (same-user processes can already get
  an owner link via the data dir's socket), and it mostly disappears in phase 2 when agents leave Roam's container.
  Owner login only; Funnel stays off. No existing upstream issue found.

## 7. Phase 2 (not started): keys out of the box, one machine per profile

```
Roam (UI, keys)  ├─ machine "coding" → container: repo + GitHub allowlist
                 └─ machine "web"    → container: open internet (private ranges blocked), no repo
```

Roam keeps the model keys; each profile is a separate "machine" container that only runs tool calls, so no keys
inside any sandbox. Building blocks: Roam's machine contract (`pi.environments.machine`, `MachineHosts`; the SSH
plugin `plugins/ssh` is the model, ~5.7k lines) and pi-env with a `podman exec -i` command.

**The blocker: rootless podman belongs to one OS user.** Whoever can `podman exec` into a container owns it (can rerun
it privileged, mount `$HOME`). So Roam must not run as the user that owns the profile containers. Ideas to test:
profile containers under a separate OS user; Roam reaches them via Roam's existing SSH machine kind to
`sandbox@localhost` with an SSH forced command (`podman exec -i <ctr> pi-env`), which may need no new code but may
clash with the SSH plugin uploading its daemon; or a small podman machine plugin. Roam's own server would still need
its own container + allowlist (it has plugins, nightly upgrades, the keys).

## 8. Credentials hardening (independent of Roam)

Already done per `../HOST.md` §5: OpenRouter key capped ($20), `GH_TOKEN` fine-grained, this repo only, Contents + PRs
+ Issues read/write. Still open:

- Both keys are env vars inside the pi container. Fix shape: real key outside, pi gets a placeholder + a base URL to a
  small key-injecting proxy (NVIDIA OpenShell does this natively; unverified whether pi's OpenRouter provider takes a
  custom base URL). tinyproxy can't inject (it only tunnels TLS).
- Allowed hosts are still exfil channels: the repo is public, so pi could push data (or the token) in a branch, issue or
  PR comment. Options: narrower permissions, push via a host-side step, rulesets.
- NVIDIA OpenShell (policy YAML, provider profiles, credential placeholders, read-only/read-write endpoint presets,
  Docker/Podman) is the "templates" product; ARM64 + rootless podman on a Pi unverified.

## 9. Contribution candidates

1. Issue (write it yourself): `pi-roam` CLI fails when the server is a container's PID 1 (`isPid` in
   `apps/roam/src/local-socket.ts` rejects 1); workaround `--init`.
2. A "run Roam in a container" recipe (127.0.0.1-only bind → forwarder, `--init`, `NODE_USE_ENV_PROXY=1`, `--dir`).
3. The Tailscale sign-in plugin (§6), published to npm first.
4. A podman machine plugin (§7), phase 2.

## 10. Open questions / next steps

- Live with the spike for a few days: stability, the heartbeat log lines, upgrades (`pi-roam upgrade`, unpinned).
- Grill: adopt Roam at all? Which profiles? Keys outside the box: worth the same-user work now?
- Spike next: the Tailscale sign-in plugin (small, useful, contributable).
- Cleanup when done: `./roam-spike.sh nuke`, `sudo tailscale serve reset`, drop `tcp:8443` from the tailnet policy,
  delete the spike OpenRouter key.

## Sources

- Pi Roam: https://pi.dev/roam · https://pi.dev/download · https://docs.earendil.com/pi/latest/roam.md ·
  monorepo https://github.com/earendil-works/pi (`apps/roam`, `packages/durable`, `packages/env`)
- pi security stance: https://mariozechner.at/posts/2025-11-30-pi-coding-agent/ ·
  https://docs.pi.dev/latest/security · https://docs.pi.dev/latest/containerization
- ACP: https://agentclientprotocol.com · pi discussion https://github.com/earendil-works/pi/discussions/4444 ·
  pi PR https://github.com/earendil-works/pi/pull/836
- NVIDIA OpenShell: https://docs.nvidia.com/openshell/latest/about/overview.html
- Tailscale serve identity headers: https://tailscale.com/kb/1312/serve
- Alternatives: https://github.com/ayagmar/pi-mobile · https://github.com/Xpropel/Pi-Remote ·
  https://opencode.ai/docs/cli/web.md · https://docs.openclaw.ai
