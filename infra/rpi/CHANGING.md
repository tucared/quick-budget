# Changing the setup

Every change: edit this folder in a PR → the owner merges → `roam update` on the rpi → `roam check` → a new session. Two exceptions: files in `host/` are installed by hand (HOST.md §4), and `Containerfile.roam-base` is rebuilt only by `roam upgrade`. A change is done when `roam check` passes and README.md still tells the truth.

## Test a change

- `infra/rpi/test/scripts.sh`, before you push: seconds, no podman. It shows only that the scripts run to the end.
- The **Check: Raspberry Pi** workflow, on every PR that touches this folder: it builds and starts the real containers on GitHub, then runs `roam check`. A PR is ready when this is green. If you can't see the result, say so in the PR. On `quick-budget` the logs are blocked, but failures and the time of each stage are annotations: `gh api repos/tucared/quick-budget/check-runs/JOB_ID/annotations`.
- A new machine, network or protection needs its test in `test/containers.sh` or `roam check`, and you should see that test fail once without it: `roam check "start of its name"` runs it alone.
- `test/tailscale-sign-in.sh`, for the plugin: who gets in and who doesn't, on a new Roam. The workflow runs it.
- Not covered: Tailscale, the real GitHub App and Supabase Dev, `roam update` over existing data, and the rpi's older podman (4.3). `roam check` on the rpi, after the merge, is the last word.

If you can't meet a requirement, stop and ask the owner. Writing it down as a known limit is not a fix.

Before adding anything, ask which container needs it. Keys and sign-ins go to Roam or the host; agents get tools, not keys. Whatever an agent can read, it can also leak.

### Try a PR on the rpi before the merge

For what only the rpi can show, such as Tailscale. Read the PR first: its code runs next to the keys. Not for a change to Roam's own version or data, which has no way back.

```bash
cd ~/sandbox-src && git fetch origin BRANCH && git checkout --detach FETCH_HEAD && roam rebuild && roam check
```

After the merge: `git checkout main && roam update`. To drop it instead: `git checkout main && roam rebuild`.

## Let agents reach a website

Add a line to `allowlist.quick-budget.txt`, anchored on both sides (`^example\.com$`), and name the host in `machine-instructions.md`. Use HTTPS on port 443: nothing else gets through reliably. For a one-off download, prefer installing the tool in the image.

For something Roam itself needs, such as a new model provider or MCP server, use `allowlist.roam.txt`.

## Add a tool to the machine

Add it to `Containerfile.quick-budget` (or `Containerfile.web`): a Debian package, or a release checked by sha256 like `gh`. Agents have no root and can't install packages. For a tool of the app, use the repo's `package.json` instead.

## Add an MCP server

Add it on the Roam page, in the Settings of the project that needs it (+ New → MCP server, Web address), and sign in there if it asks for it. Scope its address as narrowly as the service allows. Its host, and the host of its sign-in, go in `allowlist.roam.txt`. HOST.md §7 lists the ones we have; add yours there.

A server that fetches any website, such as Parallel, belongs in Research only: in Quick Budget it would be a way around the allowlist.

Never put a server's token in an `mcp.json` on the machine.

## Add a setting or a key

`ask_setting NAME "question"` in `setup` saves it in `~/.config/roam/.env`; `setting NAME` reads it. After the merge the owner runs `roam setup`, which asks for it. It never asks again for a value it has: to change one, edit that file and run `roam restart`. To pass a value on to agents, three places: the `-e` options of `quick-budget` in `start_quick_budget`, the `for name in` list in `start-quick-budget.sh` (SSH sessions don't inherit the container's environment), and the keys table in README.md.

## Change the Tailscale sign-in

`tailscale-sign-in/` is a Roam plugin. `server.ts` decides who gets in: a new rule needs its test in `test/tailscale-sign-in.sh`. Its types come from npm (`@earendil-works/pi-roam`). A `roam upgrade` can break it: `roam check` says so, and `roam link` keeps working.

## Add a `roam` command

A function, its name in the `case` at the end, and a line in `help`. Steps for a person go in HOST.md: text in the script goes stale unseen. Add it to `menu` only if the owner needs it often. If it proves that something works or is blocked, make it a line in `check`.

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
   - `containers` and `images`
   - `start_NAME`, from `start_quick_budget`: its proxy on `.2`, the machine on `.3` with its own volume, memory limit and instructions file. Use `run_behind_proxy`: it adds the proxy variables, and removes privileges
   - `start_roam`: `--network NAME-internal:ip=10.89.11.4`
   - `start`: create the network with `--internal`, call `start_NAME`, wait until it answers
   - `check`: the same tests, plus one that each machine can't reach the other
   - `github_token` and `mint_token`, only if it may push. `repo` is fixed there, and the App must be installed on another repo
   - `logs`, `menu`, and the fingerprints in `setup`
   - `delete_everything`: its volume and network
5. `test/scripts.sh` and `test/containers.sh`: the machine's name in their lists, its networks, and the new number of tests.
6. README.md: the diagram and the tables. HOST.md §7: its row. `docs/agents/environments.md`: a row. Give the clone another folder name, because agents recognise their row by the folder.

The allowlist needs `github.com`, or the first clone fails. An identical machine can reuse the `quick-budget` image, instructions and allowlist: only names, network and volume differ. The steps above made `web`: a `grep -n web roam` shows each place.

Memory: Roam may use 2 GB, `quick-budget` 3 GB and `web` 1 GB of the rpi's 8. A busy fourth machine needs a lower limit somewhere.

Then the owner, on the Roam page:

1. HOST.md §7, steps 1, 2 and 4, for the new machine and its project. **Disable here** covers "This device" and every other machine.
2. In every other project: Disable here for the new machine. SSH hosts added at Global show up everywhere.

## A machine with open internet

`web` is the example. Give such a machine no key at all: it reads whatever the internet says, and a page can carry instructions as well as facts.

- **Its proxy must check addresses, not names.** `web-proxy` is Squid (`squid.conf`): it resolves a name, then refuses private addresses. A list of names can't do this: `x.192.168.1.77.nip.io` is a public name for a device at home, and `0300.0250.1.77` is another way to write its address.
- **Its proxy needs its own egress network** (`web-egress`). On `roam-egress` it would sit next to `roam-front`, the door to Roam's page.
- **Public DNS only**, so names of containers and devices at home don't exist for it.
- A second one: its own proxy and egress network, with its own range in `squid.conf`.

`roam check` tests each of these. Change `squid.conf` only together with those tests, then `roam update`: the file is part of the image.
