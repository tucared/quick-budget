# rpi host runbook

Fresh SD card → working rpi (Pi-hole for the TV + Pi Roam). Run the host commands on the rpi as `max`. Hardware: Raspberry Pi 5, 8 GB, Raspberry Pi OS Lite (Debian 12 bookworm, arm64), Wi‑Fi.

## 1. Base system

1. Flash Raspberry Pi OS Lite (64-bit) with Raspberry Pi Imager: hostname `raspberrypi`, user `max`, Wi‑Fi, SSH with your public key.
2. Router (Bbox): keep the static DHCP lease `raspberrypi` → `192.168.1.77`. The TV's DNS is set manually to `192.168.1.77`.
3. Locale (mosh refuses to start without a UTF-8 one):
   ```bash
   sudo sed -i 's/^# *en_US.UTF-8 UTF-8/en_US.UTF-8 UTF-8/' /etc/locale.gen
   sudo locale-gen
   ```
4. Memory cgroup (Raspberry Pi kernels boot with `cgroup_disable=memory`; podman's `--memory` needs it). `cmdline.txt` must stay one line:
   ```bash
   sudo sed -i '1 s/$/ cgroup_enable=memory/' /boot/firmware/cmdline.txt
   sudo reboot
   ```
5. Packages:
   ```bash
   sudo apt-get update
   sudo apt-get install -y tmux mosh rsync nftables unattended-upgrades \
     podman netavark aardvark-dns slirp4netns uidmap fuse-overlayfs
   sudo loginctl enable-linger max
   ```
6. Rootless podman storage. Without this, podman 4.3 falls back to `vfs`, which stores every layer as a full copy (tens of GB, builds that saturate the SD card):
   ```bash
   mkdir -p ~/.config/containers
   printf '[storage]\ndriver = "overlay"\n\n[storage.options.overlay]\nmount_program = "/usr/bin/fuse-overlayfs"\n' > ~/.config/containers/storage.conf
   podman info --format '{{.Store.GraphDriverName}}'   # overlay
   ```

## 2. Pi-hole

```bash
curl -sSL https://install.pi-hole.net | bash
```
Restore settings from a Teleporter export (admin → Settings → Teleporter) if you have one; export one after any change.

## 3. Tailscale

```bash
curl -fsSL https://tailscale.com/install.sh | sh
sudo tailscale up --ssh --accept-dns=false --hostname=rpi --advertise-tags=tag:rpi
```
- `--accept-dns=false`: Tailscale must not touch the resolver Pi-hole relies on.
- Tagged nodes don't expire; the tag isn't tied to your login.
- `tcp:8443` in the policy below is Roam's page.

Tailnet policy (admin console → Access controls):
```jsonc
{
  "tagOwners": {
    "tag:rpi": ["autogroup:admin"],
  },
  "grants": [
    {"src": ["autogroup:member"], "dst": ["autogroup:self"], "ip": ["*"]},
    {"src": ["autogroup:member"], "dst": ["tag:rpi"], "ip": ["tcp:22", "tcp:8443", "udp:60000-61000"]},
  ],
  "ssh": [
    {
      "action": "check",
      "src": ["autogroup:member"],
      "dst": ["tag:rpi"],
      "users": ["max"],
      "checkPeriod": "12h",
    },
  ],
}
```
No grant has `tag:rpi` as source, so the rpi can't reach your other devices.

## 4. Host config files

Clone the host-only copy of the repo first (no agent can write to it; see README), then:

```bash
git clone https://github.com/tucared/quick-budget ~/sandbox-src
# Firewall. The timer rolls it back in 2 min unless you cancel it, so a bad rule can't lock you out.
sudo nft -c -f ~/sandbox-src/infra/rpi/host/nftables.conf
sudo systemd-run --unit=nft-rollback --on-active=120 /usr/sbin/nft delete table inet filter
sudo install -m 644 ~/sandbox-src/infra/rpi/host/nftables.conf /etc/nftables.conf
sudo systemctl enable --now nftables && sudo systemctl reload nftables
# Still connected? Open a second session to be sure, then:
sudo systemctl stop nft-rollback.timer

# Pi-hole survives out-of-memory
sudo install -D -m 644 ~/sandbox-src/infra/rpi/host/pihole-FTL-oom.conf /etc/systemd/system/pihole-FTL.service.d/oom.conf
sudo systemctl daemon-reload && sudo systemctl restart pihole-FTL

# Automatic security updates, plus Tailscale and Raspberry Pi packages
sudo install -m 644 ~/sandbox-src/infra/rpi/host/52unattended-upgrades-local /etc/apt/apt.conf.d/
echo 'unattended-upgrades unattended-upgrades/enable_auto_updates boolean true' | sudo debconf-set-selections
sudo dpkg-reconfigure -f noninteractive unattended-upgrades
```

Checks:
```bash
sudo nft list table inet filter | head -5               # policy drop
sudo -u nobody curl -sS http://127.0.0.1:8787/          # with Roam running: must fail, "Couldn't connect" or "reset"
cat /proc/$(pidof pihole-FTL)/oom_score_adj             # -900
sudo unattended-upgrade --dry-run 2>&1 | grep -i 'allowed origins'
```

## 5. Roam

Have ready:

- the GitHub App below: its App ID and private key
- the Supabase Dev project ID and its publishable key (Dev only, never Prod)
- an OpenRouter key with a spending limit; it goes in Roam's page, never in a file here

```bash
~/sandbox-src/infra/rpi/roam setup
```

Copy the App's key to the rpi first (below). Setup asks for the two Supabase values, then the App ID (kept in `~/.config/roam/`), builds, installs `roam.service` and the `roam` command, and runs `roam check`. It ends with the values that section 7 needs; run it again to see them.

Then publish Roam to your phone: `sudo tailscale serve --bg --https=8443 8787`

### GitHub App

Agents act as this App, so the owner's approval means something.

1. GitHub → Settings → Developer settings → GitHub Apps → New. Webhook off, "Only on this account". Repository permissions: Contents, Pull requests and Issues read and write; Actions, Checks and Commit statuses read-only. Nothing else: no Workflows, no Administration.
2. Install it on `quick-budget` only.
3. Generate a private key. From the device that downloaded it, copy it over (never through a chat or the clipboard), then delete the download:
   ```bash
   termux-setup-storage   # Termux only, once: lets it read the phone's downloads
   ssh rpi 'umask 077; mkdir -p ~/.config/roam; cat > ~/.config/roam/github-app.pem' < /storage/emulated/0/Download/<the file>.pem
   ssh rpi 'openssl rsa -in ~/.config/roam/github-app.pem -check -noout'   # RSA key ok
   ```
   On the rpi, `roam github` asks for the App ID and connects it.
4. Repo → Settings → Rules → `main`: 1 required approval, dismiss stale approvals when new commits are pushed. Bypass list: Repository admin, for pull requests only. Never the App.
5. Repo → Settings → Actions → General: GitHub Actions may not create or approve pull requests.

`roam check` tests the token and the approval rule. GitHub shows a private key once. To replace it, or after losing the SD card: do step 3 again, then delete the old key on the App's page.

## 6. First sign-in on a new Roam

A new Roam answers on `localhost` only. From a computer:

1. `ssh -N -L 8787:127.0.0.1:8787 rpi`, and keep it open.
2. On the rpi, run `roam link`. In the link, replace `https://<name>:8443` with `http://localhost:8787`, and open it on the computer.
3. In Roam: Global's Settings → Public address → add `<machine>.<tailnet>.ts.net:8443`.
4. Stop the `ssh` command. From now on, `roam link` works on the phone.

## 7. Settings on Roam's page

A script can't do these. The names are Roam's own, so a `roam upgrade` can change them: correct them here.

1. **Machines.** In Global's Settings (the gear), under Machines, add two SSH hosts, `quick-budget` and `web`:
   - Host: the machine's name. Port becomes 2222 and User becomes `node`.
   - How Pi signs in: This machine's SSH setup. Leave Identity file empty.
   - Tap Test connection. Trust the key only if its fingerprint is the one `roam setup` printed for that machine.
2. **Projects.** Make both, then open each one's Settings and use Disable here on what the last column names:

   | Name | Machine | Folder | Disable here |
   |---|---|---|---|
   | Quick Budget | `quick-budget` | `/home/node/quick-budget` | This device, `web` |
   | Research | `web` | `/home/node` | This device, `quick-budget` |

3. **Model key**, only after every Disable here of step 2. In Global's Settings, open the OpenRouter provider and enter its key. For Anthropic, use an API key from its Console; the plan sign-in uses extra usage.
4. **Test that This device is blocked.** In a session of each project, ask the agent to work on This device: it must be refused. `roam check` can't test this, and the keys are there.
5. **MCP servers.** In the project's Settings, not Global's: + New → MCP server.

   | Project | Name | Web address | Sign in | Its Tools must list |
   |---|---|---|---|---|
   | Quick Budget | `supabase-dev` | the one `roam setup` printed | yes, to the organization that has Dev | `execute_sql` |
   | Research | `parallel-search` | `https://mcp.parallel.ai/mcp` | no, and no key | `web_search`, `web_fetch` |

   If the last page of the sign-in doesn't load, copy its address and paste it in Roam.

## 8. Clients

Mac `~/.ssh/config`, above `Host *` (keeps 1Password out of it; Tailscale SSH needs no key):
```
Host rpi
  HostName rpi
  User max
  IdentityAgent none
```

Phone: the Tailscale app, then `roam link`, connect your Tailscale account (README.md, Clear your browser), and add the page to the home screen. For a shell, Termux with `pkg install openssh` and the same `Host rpi` block without `IdentityAgent`. With the Tailscale app on, `ssh rpi` works, and shows a link to confirm every 12 hours.

## Monthly

```bash
sudo apt-get update && sudo apt-get full-upgrade   # reboot if the kernel changed
pihole -up
roam update
roam upgrade    # optional: the newest Pi Roam, no way back
```

After a `roam upgrade`, repeat step 4 of section 7: the new Roam must still block This device.
