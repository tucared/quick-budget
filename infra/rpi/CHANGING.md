# Changing the setup

Every change: edit this folder in a PR → the owner merges → `roam update` on the rpi → `roam check` → a new session. Two exceptions: files in `host/` are installed by hand (HOST.md §4), and `Containerfile.roam-base` is rebuilt only by `roam upgrade`. A change is done when `roam check` passes and README.md still tells the truth.

## Test a change

- `infra/rpi/test/scripts.sh`, before you push: seconds, no podman. It shows only that the scripts run to the end.
- The **Check: Raspberry Pi** workflow, on every PR that touches this folder: it builds and starts the real containers on GitHub, then runs `roam check`. A PR is ready when this is green. If you can't see the result, say so in the PR.
- A new machine, network or protection needs its test in `test/containers.sh` or `roam check`, and you should see that test fail once without it.
- Not covered: Tailscale, the real GitHub App and Supabase Dev, `roam update` over existing data, and the rpi's older podman (4.3). `roam check` on the rpi, after the merge, is the last word.

If you can't meet a requirement, stop and ask the owner. Writing it down as a known limit is not a fix.

Before adding anything, ask which container needs it. Keys and sign-ins go to Roam or the host; agents get tools, not keys. Whatever an agent can read, it can also leak.

## Let agents reach a website

Add a line to `allowlist.quick-budget.txt`, anchored on both sides (`^example\.com$`), and name the host in `machine-instructions.md`. Use HTTPS on port 443: nothing else gets through reliably. For a one-off download, prefer installing the tool in the image.

For something Roam itself needs, such as a new model provider or MCP server, use `allowlist.roam.txt`.

## Add a tool to the machine

Add it to `Containerfile.quick-budget` (or `Containerfile.web`): a Debian package, or a release checked by sha256 like `gh`. Agents have no root and can't install packages. For a tool of the app, use the repo's `package.json` instead.

## Add an MCP server

Add it on the Roam page, in the Settings of the project that needs it (+ New → MCP server, Web address), and sign in there if it asks for it. Scope its address as narrowly as the service allows. Its host, and the host of its sign-in, go in `allowlist.roam.txt`. `roam mcp` shows how the Supabase one (Quick Budget) and the Parallel one (Research) are set up; add your steps to that function.

A server that fetches any website, such as Parallel, belongs in Research only: in Quick Budget it would be a way around the allowlist.

Never put a server's token in an `mcp.json` on the machine.

## Add a setting or a key

`ask_setting NAME "question"` in `setup` saves it in `~/.config/roam/.env`; `setting NAME` reads it. After the merge the owner runs `roam setup`, which asks for it. It never asks again for a value it has: to change one, edit that file and run `roam restart`. To pass a value on to agents, three places: `podman run` in `start`, the `for name in` list in `start-quick-budget.sh` (SSH sessions don't inherit the container's environment), and the keys table in README.md.

## Add a `roam` command

A function, its name in the `case` at the end, and a line in `help`. Add it to `menu` only if the owner needs it often. If it proves that something works or is blocked, make it a line in `check`.

## Change the rules agents follow

For agents on this machine only: `machine-instructions.md`. For every agent in the repo: `AGENTS.md`.

## Add a machine

Add one when agents need **different trust**: other keys, another repo, or the open internet. For parallel work on this repo, add an identical one. More sessions with the same trust fit on the machine you have.

Rules that keep machines apart:

- Its own volume and its own clone. A shared folder would let one machine plant a file that another one runs, next to its token.
- Its own network and proxy. No key unless the job needs it.
- Its own Roam project, with every other machine and "This device" disabled there.

In this folder, with `NAME` for the machine and the next free network. `10.89.8`, `.9` and `.10` are taken; the steps say `10.89.11.0/24`:

1. `Containerfile.NAME` and `start-NAME.sh`, from the `quick-budget` ones. Keep the SSH server part as it is, and a base image with OpenSSH 9.8 or newer (Debian trixie); change the repo and the variables. For a machine that needs no repo, start from the `web` ones.
2. `allowlist.NAME.txt`, an `Allow 10.89.11.0/24` line in `tinyproxy.conf`, and an instructions file for its agents.
3. `start-roam.sh`: a `Host NAME` block with `HostName 10.89.11.3`, before the line that says `CONFIG`. A mistake here stops Roam itself: run `test/scripts.sh`.
4. `roam`, everywhere `quick-budget` appears (`grep -n quick-budget roam`):
   - `containers`, `build`, and the image list in `start`
   - `start`: create the network with `--internal`, run its proxy on `.2`, add `--network NAME-internal:ip=10.89.11.4` to the `roam` container, run the machine on `.3` with its own volume and memory limit, its proxy variables pointing to `10.89.11.2`, `ROAM_PUBLIC_KEY`, and its instructions file mounted; wait for it
   - `on_machine`: take the machine's name
   - `check`: the same tests, plus one that each machine can't reach the other
   - `github_token` and `mint_token`, only if it may push. `repo` is fixed there, and the App must be installed on another repo
   - `logs`, `shell`, `menu`, and steps 4 and 5 of `setup`, which also print the fingerprint
   - `delete_everything`: its volume, network and images
5. `test/scripts.sh` and `test/containers.sh`: the machine's name in their lists, its networks, and the new number of tests.
6. README.md: the diagram and the tables. `docs/agents/environments.md`: a row. Give the clone another folder name, because agents recognise their row by the folder.

The allowlist needs `github.com`, or the first clone fails. An identical machine can reuse the `quick-budget` image, instructions and allowlist: only names, network and volume differ. The steps above made `web`: a `grep -n web roam` shows each place.

Memory: Roam may use 2 GB, `quick-budget` 3 GB and `web` 1 GB of the rpi's 8. A busy fourth machine needs a lower limit somewhere.

Then the owner, on the Roam page:

1. Global's Settings → new SSH host. Host: `NAME`. How Pi signs in: This machine's SSH setup. Compare the fingerprint with `podman exec NAME ssh-keygen -lf /home/node/.ssh-server/host_key.pub` on the rpi, then trust it.
2. New project on that machine. In its Settings, **Disable here** for "This device" and for every other machine.
3. In every other project: Disable here for the new machine. SSH hosts added at Global show up everywhere.

## A machine with open internet

`web` is the example. Give such a machine no key at all: it reads whatever the internet says, and a page can carry instructions as well as facts.

- **Its proxy must check addresses, not names.** `web-proxy` is Squid (`squid.conf`): it resolves a name, then refuses private addresses. A list of names can't do this: `x.192.168.1.77.nip.io` is a public name for a device at home, and `0300.0250.1.77` is another way to write its address.
- **Its proxy needs its own egress network** (`web-egress`). On `roam-egress` it would sit next to `roam-front`, the door to Roam's page.
- **Public DNS only**, so names of containers and devices at home don't exist for it.
- A second one: its own proxy and egress network, with its own range in `squid.conf`.

`roam check` tests each of these. Change `squid.conf` only together with those tests, then `roam update`: the file is part of the image.
