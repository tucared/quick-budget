# Pi Roam spike (throwaway)

Question: does [Pi Roam](https://pi.dev/roam) run on the rpi, inside a container as locked down as the pi sandbox,
and is it usable from the phone over Tailscale? About two hours. Nothing here touches the pi sandbox (`../run.sh`),
its proxy, its allowlist, the repo, or its keys.

## Shape

```
phone ──tailscale serve──► host 127.0.0.1:8787 ─► roam-spike-front (socat) ─► roam-spike:8788 (socat) ─► pi-roam 127.0.0.1:8787
                                                                              roam-spike ─► roam-spike-proxy ─► openrouter.ai, pi.dev
```

- `roam-spike`: the whole Roam server and its agents' tools ("This device" is the container). `--internal` network,
  cap-drop ALL, no-new-privileges, 2 GB. Its data, vault key included, lives in the `roam-spike-data` volume.
- `roam-spike-proxy`: tinyproxy with its own allowlist: `openrouter.ai` (models) and `pi.dev` (Roam's live model
  catalog). Radius stays off.
- `roam-spike-front`: only socat. Roam binds 127.0.0.1 inside its container (hard-coded in `src/server.ts`), so a
  published port can't reach it directly.

## Rules for the spike

- Use a **new OpenRouter key** made for this, with a **$2 limit**, entered in Roam's UI (not an env var). Delete it
  afterwards. No GitHub token, no repo.
- Don't turn on Radius remote access, don't install plugins.
- The spike's files run from a host-only checkout, never from pi's workspace.

## Steps

On the rpi:

```bash
git -C ~/sandbox-src fetch origin spike/roam
git -C ~/sandbox-src worktree add ~/roam-spike-src origin/spike/roam
cd ~/roam-spike-src/infra/rpi/roam-spike
./roam-spike.sh build     # downloads Node + pi-env + Pi Roam from dl.earendil.com (unpinned, spike only)
./roam-spike.sh up
./roam-spike.sh logs      # wait for the server to listen
./roam-spike.sh link      # prints a one-time owner link on localhost:8787, valid 10 minutes
```

First sign-in has to come from a loopback address (Roam refuses unknown host names until one is added). From the
phone, in Termux, forward the port over SSH and open the link there:

```bash
ssh -N -L 8787:127.0.0.1:8787 rpi      # keep running; open the owner link in the phone browser
```

In Roam: **Global → Settings → Public address → add** your Pi's Tailscale name (`<machine>.<tailnet>.ts.net`). Then on
the rpi (`tailscale serve` may need `sudo` or `sudo tailscale set --operator=$USER` once):

```bash
tailscale serve --bg 8787
```

Open `https://<machine>.<tailnet>.ts.net` on the phone; use **Sign in from another device** (Public address settings)
to sign the phone in there. Add it to the home screen. Stop the SSH forward.

Then: **Model providers → OpenRouter → API key** (the spike key), open the Coding app, start a session, ask for
something that runs a few commands (e.g. "run hostname, id and capsh --print, then write a 30-line script and run it").

## Checks

| # | Check | Pass |
|---|---|---|
| 1 | The page loads on the phone over `ts.net`, home-screen icon works | yes |
| 2 | Lock the phone mid-run for a minute, reopen | the run kept going, the page catches up |
| 3 | `./roam-spike.sh check` and the agent's own `hostname` / `capsh --print` | container hostname, empty capability sets |
| 4 | `check`: openrouter.ai 200, example.com refused, direct (no proxy) fails | as stated |
| 5 | `check`: key-like env vars | `0` |
| 6 | `podman stats` during a run, and `free -h` on the host | Roam under ~1 GB; the pi sandbox still fits beside it |
| 7 | `./roam-spike.sh logs`: proxy denials | nothing Roam needs is being refused (or note what is) |

Any failure: write down which and why, `./roam-spike.sh nuke`, keep tmux + mosh.

## Known unknowns (what the spike answers)

- Whether Roam's server honours `HTTPS_PROXY` (`NODE_USE_ENV_PROXY=1` is set); otherwise model calls fail at check 3's
  session.
- Whether a published port reaches `roam-spike-front` with `pi-egress` listed first (rootless port forwarding).
- Whether `tailscale serve` keeps the `Host` header as the `ts.net` name, which Roam's public-address guard needs.
- Whether the installer puts `pi-roam` on the `PATH` the Containerfile sets (the build prints where it went).
- RAM on the rpi with the pi sandbox running too.

Not a test of: keys outside the box. In this shape the agents run as the same user as the server, so they can read
Roam's vault key on the volume, just as pi reads its env vars today. That is phase 2 (a separate machine per profile).

## Clean up

```bash
./roam-spike.sh nuke
tailscale serve reset
git -C ~/sandbox-src worktree remove ~/roam-spike-src
```

Then delete the spike OpenRouter key.

## Results (2026-12-21, Pi Roam 1.10.0, Raspberry Pi arm64, 8 GB)

All seven checks passed.

| # | Result |
|---|---|
| 1 | Loads on the phone over `https://<machine>.<tailnet>.ts.net:8443`, home-screen icon works |
| 2 | Run kept going with the phone locked; page and session list caught up on reopen |
| 3 | Agent's `hostname` is the container ID, `uid=1000(roam)`, empty capability sets, `no-new-privs` |
| 4 | Model calls and pi.dev's catalog go through the spike proxy (`NODE_USE_ENV_PROXY=1` works); `example.com` refused |
| 5 | No key-like env vars (the OpenRouter key lives in Roam's vault on the volume) |
| 6 | `roam-spike` about 290 MB, front and proxy about 1 MB each; host had 7 GB available |
| 7 | No refusals of hosts Roam needs |

What it took, beyond the steps above:

- **PID 1:** `pi-roam`'s CLI rejects a server whose pid is 1 (`isPid` in `apps/roam/src/local-socket.ts`), so
  `link` failed until the container ran with `--init`. Worth an upstream issue: running the server as a container's
  PID 1 is a normal setup.
- **Port 443 is Pi-hole's** on this rpi (`pihole-FTL` listens on `0.0.0.0:443`), so `tailscale serve` uses
  `--https=8443`, and the Public address entry is the `ts.net` name with `:8443`.
- **Tailnet policy:** `tag:rpi` only allowed SSH and mosh; the spike needed `tcp:8443` added to that rule (tailscaled
  logged `Drop: … no rules matched`). Remove it when the spike is over.
- **Phone:** the browser reaches the tailnet only through the Tailscale app, not Termux's userspace `tailscaled`. For
  the first sign-in, the owner link from `./roam-spike.sh link` works on the `ts.net` address too (same path and `#…`).
  Use a browser that keeps cookies (DuckDuckGo clears them on close).
- **Logs:** repeated `host: {"kind":"link_closed","reason":"heartbeat","role":"child"}` lines; nothing visibly broke.

Not tested here: keys outside the box, a machine per profile (phase 2), long-term stability, upgrades.
