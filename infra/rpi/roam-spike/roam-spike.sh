#!/usr/bin/env bash
# Throwaway Pi Roam spike. Usage: ./roam-spike.sh build|up|link|check|logs|shell|down|nuke
# Separate from the pi sandbox: own network (10.89.8.0/24), own proxy and allowlist, own volume. Reuses the
# localhost/pi-proxy image (build.sh) and the pi-egress network (run.sh).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
state="${XDG_DATA_HOME:-$HOME/.local/share}/roam-spike"
proxy=http://10.89.8.2:8888
net=roam-spike-internal

networks() {
  podman network exists "$net" || podman network create --internal --subnet 10.89.8.0/24 "$net"
  podman network exists pi-egress || podman network create pi-egress
}

case "${1:-}" in
build)
  podman image exists localhost/pi-proxy || { echo "Build the sandbox first: ~/sandbox-src/infra/rpi/build.sh" >&2; exit 1; }
  podman build -t localhost/roam-spike -f "$here/Containerfile" "$here"
  ;;
up)
  networks
  mkdir -p "$state"
  cp "$here/allowlist.txt" "$state/allowlist"
  podman rm -f roam-spike-front roam-spike roam-spike-proxy >/dev/null 2>&1 || true

  podman run -d --name roam-spike-proxy \
    --network "$net:ip=10.89.8.2" --network pi-egress \
    --read-only --cap-drop=ALL \
    -v "$here/tinyproxy.conf:/etc/tinyproxy/tinyproxy.conf:ro" \
    -v "$state/allowlist:/etc/tinyproxy/allowlist:ro" \
    localhost/pi-proxy >/dev/null

  # The server and the agents' tools: internal network only, egress through the spike proxy.
  # --init: pi-roam's CLI rejects a server whose pid is 1 (isPid in src/local-socket.ts), so it can't be PID 1.
  podman run -d --name roam-spike --init \
    --network "$net:ip=10.89.8.3" \
    --memory=2g --memory-swap=2g --pids-limit=1024 \
    --cap-drop=ALL --security-opt=no-new-privileges \
    --log-opt max-size=10mb \
    -e HTTPS_PROXY=$proxy -e HTTP_PROXY=$proxy -e https_proxy=$proxy -e http_proxy=$proxy \
    -e NO_PROXY=localhost,127.0.0.1 -e no_proxy=localhost,127.0.0.1 \
    -e NODE_USE_ENV_PROXY=1 \
    -v roam-spike-data:/data \
    localhost/roam-spike >/dev/null

  # Front door: only socat, publishes 127.0.0.1:8787 on the host and forwards to the server container.
  podman run -d --name roam-spike-front \
    --network pi-egress --network "$net:ip=10.89.8.4" \
    -p 127.0.0.1:8787:8787 \
    --read-only --cap-drop=ALL --security-opt=no-new-privileges \
    --entrypoint socat \
    localhost/roam-spike TCP-LISTEN:8787,fork,reuseaddr TCP:10.89.8.3:8788 >/dev/null

  echo "Up. Next: ./roam-spike.sh link (wait ~30 s for the first start)."
  ;;
link)
  # With the server running, plain pi-roam prints its port and a fresh one-time owner link (10 minutes).
  podman exec roam-spike pi-roam --dir /data/pi
  ;;
check)
  podman exec roam-spike sh -c '
    echo "== hostname: $(hostname)"
    echo "== capabilities"; capsh --print | grep -E "^(Current|Bounding)"
    echo "== key-like env vars (expect none)"; env | grep -ciE "openrouter|gh_token|api_key" || true
    echo "== allowed: openrouter.ai (expect 200)"
    curl -sS -m 15 -o /dev/null -w "%{http_code}\n" https://openrouter.ai/api/v1/models || true
    echo "== blocked: example.com (expect a proxy 403 / failure)"
    curl -sS -m 15 -o /dev/null -w "%{http_code}\n" https://example.com || true
    echo "== direct, no proxy (expect failure: internal network)"
    curl -sS -m 10 --noproxy "*" -o /dev/null -w "%{http_code}\n" https://example.com || true'
  podman stats --no-stream roam-spike roam-spike-front roam-spike-proxy
  ;;
logs)
  podman logs --tail "${2:-100}" roam-spike
  echo "== proxy denials"; podman logs --tail 30 roam-spike-proxy 2>&1 | grep -iE "filtered|403" || true
  ;;
shell)
  podman exec -it roam-spike bash
  ;;
down)
  podman rm -f roam-spike-front roam-spike roam-spike-proxy
  ;;
nuke)
  podman rm -f roam-spike-front roam-spike roam-spike-proxy >/dev/null 2>&1 || true
  podman volume rm -f roam-spike-data
  podman network rm -f "$net" || true
  podman rmi -f localhost/roam-spike || true
  rm -rf "$state"
  ;;
*)
  sed -n 2,4p "$0"; exit 1
  ;;
esac
