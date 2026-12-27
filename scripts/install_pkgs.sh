#!/bin/bash

# Activate the Node version pinned by .nvmrc so npm ci, the dev server, and
# subsequent tool calls run on the same major as CI and Vercel. The Claude Code
# cloud env preinstalls nvm system-wide at /opt/nvm and ships an older default
# Node on PATH; user installs typically live in ~/.nvm.
if [ -z "$NVM_DIR" ]; then
  for candidate in "/opt/nvm" "$HOME/.nvm"; do
    if [ -s "$candidate/nvm.sh" ]; then
      export NVM_DIR="$candidate"
      break
    fi
  done
fi
if [ -n "$NVM_DIR" ] && [ -s "$NVM_DIR/nvm.sh" ]; then
  # shellcheck source=/dev/null
  . "$NVM_DIR/nvm.sh"
  nvm install --no-progress < /dev/null
  nvm use < /dev/null
  if [ -n "$CLAUDE_ENV_FILE" ]; then
    NODE_BIN_DIR="$(dirname "$(nvm which current)")"
    echo "PATH=$NODE_BIN_DIR:\$PATH" >> "$CLAUDE_ENV_FILE"
  fi
fi

echo "Installing npm dependencies..."
npm ci

if [ "$CLAUDE_CODE_REMOTE" = "true" ]; then
  # Install gh CLI so we can read GitHub Actions logs (the Anthropic-hosted
  # GitHub MCP server doesn't expose workflow run tools). Auth is picked up
  # from the GH_TOKEN env var set in the Claude Code web environment config.
  if ! command -v gh > /dev/null 2>&1; then
    echo "Installing gh CLI..."
    apt-get install -y gh > /dev/null 2>&1 || echo "gh install failed (continuing)"
  fi
  # The cloud env rewrites the git remote to a local proxy, so gh can't
  # auto-detect owner/repo. Pin it via GH_REPO so `-R` isn't needed.
  if [ -n "$CLAUDE_ENV_FILE" ]; then
    echo "GH_REPO=tucared/quick-budget" >> "$CLAUDE_ENV_FILE"
  fi

  # Write .env.local from Claude Code web environment settings
  if [ ! -f .env.local ] && [ -n "$NEXT_PUBLIC_SUPABASE_URL" ]; then
    printf "NEXT_PUBLIC_SUPABASE_URL=%s\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY=%s\n" \
      "$NEXT_PUBLIC_SUPABASE_URL" \
      "$NEXT_PUBLIC_SUPABASE_PUBLISHABLE_DEFAULT_KEY" > .env.local
    echo ".env.local written from environment variables."
  fi

  # Allow Node.js to accept proxy TLS certificates
  if [ -n "$CLAUDE_ENV_FILE" ] && [ -n "$HTTPS_PROXY" ]; then
    echo "NODE_TLS_REJECT_UNAUTHORIZED=0" >> "$CLAUDE_ENV_FILE"
  fi

  # Start Next.js dev server in background
  echo "Starting Next.js dev server..."
  NODE_TLS_REJECT_UNAUTHORIZED=0 npm run dev > /tmp/nextjs.log 2>&1 &

  echo "Waiting for app on port 3000..."
  for i in $(seq 1 30); do
    curl -s http://localhost:3000 > /dev/null 2>&1 && echo "App ready." && break
    sleep 1
  done
fi

exit 0
