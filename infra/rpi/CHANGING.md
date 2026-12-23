# Changing the setup

Every change: edit this folder in a PR → the owner merges → `roam update` on the rpi → `roam check` → a new session. Two exceptions: files in `host/` are installed by hand (HOST.md §4), and `Containerfile.roam-base` is rebuilt only by `roam upgrade`. A change is done when `roam check` passes and README.md still tells the truth.

Before adding anything, ask which container needs it. Keys and sign-ins go to Roam or the host; agents get tools, not keys. Whatever an agent can read, it can also leak.

## Let agents reach a website

Add a line to `allowlist.quick-budget.txt`, anchored on both sides (`^example\.com$`), and name the host in `machine-instructions.md`. Use HTTPS on port 443: nothing else gets through reliably. For a one-off download, prefer installing the tool in the image.

For something Roam itself needs, such as a new model provider or MCP server, use `allowlist.roam.txt`.

## Add a tool to the machine

Add it to `Containerfile.quick-budget` (or `Containerfile.web`): a Debian package, or a release checked by sha256 like `gh`. Agents have no root and can't install packages. For a tool of the app, use the repo's `package.json` instead.

## Add an MCP server

Add it on the Roam page, in the Quick Budget project's Settings (+ New → MCP server, Web address), and sign in there. Scope its address as narrowly as the service allows. Its host, and the host of its sign-in, go in `allowlist.roam.txt`. `roam mcp` shows how the Supabase one is set up; add your steps to that function.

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

In this folder, with `NAME` for the machine and the next free network, `10.89.10.0/24`:

1. `Containerfile.NAME` and `start-NAME.sh`, from the `quick-budget` ones. Keep the SSH server part as it is; change the repo and the variables. For a machine that needs no repo, start from the `web` ones.
2. `allowlist.NAME.txt`, an `Allow 10.89.10.0/24` line in `tinyproxy.conf`, and an instructions file for its agents.
3. `start-roam.sh`: a `Host NAME` block with `HostName 10.89.10.3`.
4. `roam`, everywhere `quick-budget` appears (`grep -n quick-budget roam`):
   - `containers`, `build`, and the image list in `start`
   - `start`: create the network with `--internal`, run its proxy on `.2`, add `--network NAME-internal:ip=10.89.10.4` to the `roam` container, run the machine on `.3` with its own volume and memory limit, its proxy variables pointing to `10.89.10.2`, `ROAM_PUBLIC_KEY`, and its instructions file mounted; wait for it
   - `on_machine`: take the machine's name
   - `check`: the same tests, plus one that each machine can't reach the other
   - `github_token` and `mint_token`, only if it may push. `repo` is fixed there, and the App must be installed on another repo
   - `logs`, `shell`, `menu`, and steps 4 and 5 of `setup`, which also print the fingerprint
   - `delete_everything`: its volume, network and images
5. README.md: the diagram and the tables. `docs/agents/environments.md`: a row. Give the clone another folder name, because agents recognise their row by the folder.

The allowlist needs `github.com`, or the first clone fails. An identical machine can reuse the `quick-budget` image, instructions and allowlist: only names, network and volume differ. The steps above made `web`: a `grep -n web roam` shows each place.

Memory: Roam may use 2 GB, `quick-budget` 3 GB and `web` 1 GB of the rpi's 8. A busy fourth machine needs a lower limit somewhere.

Then the owner, on the Roam page:

1. Global's Settings → new SSH host. Host: `NAME`. How Pi signs in: This machine's SSH setup. Compare the fingerprint with `podman exec NAME ssh-keygen -lf /home/node/.ssh-server/host_key.pub` on the rpi, then trust it.
2. New project on that machine. In its Settings, **Disable here** for "This device" and for every other machine.
3. In every other project: Disable here for the new machine. SSH hosts added at Global show up everywhere.

## A machine with open internet

`web` is the one machine that reaches everything. Its proxy (`web-proxy`) runs the same tinyproxy image with `tinyproxy-open.conf`: every host is allowed except the names in `denylist.web.txt`. To refuse more, add a line there (anchored on both ends), then `roam restart`. Give such a machine no key at all: it reads whatever the internet says, and a page can carry instructions as well as facts.

Known gap: tinyproxy filters the **name** asked for, never the address it resolves to, so a public name that points to a private address would reach Pi-hole and the home network. `roam check` tests names and addresses as written, not this case. Closing it means a proxy that checks the address it connects to (Squid's `dst` rules, for example), with its own image and a test in `check`.
