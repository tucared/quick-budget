#!/bin/sh
# Container entrypoint. Roam binds 127.0.0.1:8787 inside the container; socat forwards the container's own
# address on 8788 to it, so the front container can reach it. --dir keeps the whole Pi (config, data, vault key,
# plugins) under the /data volume.
set -eu
socat TCP-LISTEN:8788,fork,reuseaddr TCP:127.0.0.1:8787 &
exec pi-roam server --dir /data/pi --port 8787
