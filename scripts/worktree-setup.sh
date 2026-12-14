#!/usr/bin/env bash
# Links gitignored runtime assets (VRM, purchased motions, a local .claude/ and .agents/), copies .env.local
# from the main checkout, and installs node_modules from the lockfile. Idempotent; missing sources are
# skipped with a warning. Run it after `git worktree add`:
#   bash scripts/worktree-setup.sh <worktree-path> [main-checkout-path]
set -u

if [ $# -lt 1 ]; then
  echo "usage: worktree-setup.sh <worktree-path> [main-checkout-path]" >&2
  exit 64
fi

WT="$1"
MAIN="${2:-}"
if [ -z "$MAIN" ]; then
  MAIN="$(git -C "$WT" worktree list --porcelain 2>/dev/null | head -1 | sed 's/^worktree //')"
fi
if [ -z "$MAIN" ] || [ ! -d "$MAIN" ]; then
  echo "worktree-setup: cannot resolve main checkout (pass it as 2nd arg)" >&2
  exit 65
fi

# Absolutize both paths — symlink targets resolve relative to the link's own
# directory, so relative arguments would produce dangling links.
WT=$(cd "$WT" 2>/dev/null && pwd) || {
  echo "worktree-setup: worktree path not found: $1" >&2
  exit 65
}
MAIN=$(cd "$MAIN" 2>/dev/null && pwd) || {
  echo "worktree-setup: main checkout not found: $MAIN" >&2
  exit 65
}

link_asset() {
  src="$1"
  dst="$2"
  if [ ! -e "$src" ]; then
    echo "worktree-setup: skip (missing): $src" >&2
    return 0
  fi
  mkdir -p "$(dirname "$dst")"
  ln -sfn "$src" "$dst"
  if [ -L "$dst" ]; then
    echo "worktree-setup: linked $dst -> $src"
  else
    echo "worktree-setup: copied $src to $dst (symbolic links are unavailable)"
  fi
}

# Link every bundled VRM (configs/avatar.json lists several; a worktree missing any
# selectable VRM serves index.html for it and boot fails on the VRM parse).
if [ -d "$MAIN/resources/vrms" ]; then
  mkdir -p "$WT/resources/vrms"
  for f in "$MAIN/resources/vrms"/*.vrm; do
    [ -e "$f" ] || continue
    rel="resources/vrms/$(basename "$f")"
    if git -C "$WT" ls-files --error-unmatch "$rel" >/dev/null 2>&1; then
      echo "worktree-setup: skip (tracked): $rel"
      continue
    fi
    link_asset "$f" "$WT/$rel"
  done
fi
# Purchased motions: AGENTS.md is tracked but the .vrma files are gitignored, so the
# directory already exists in the worktree — link each .vrma individually rather than
# the whole directory (a dir symlink would nest under the tracked dir).
if [ -d "$MAIN/public/purchased_motions" ]; then
  mkdir -p "$WT/public/purchased_motions"
  for f in "$MAIN/public/purchased_motions"/*.vrma; do
    [ -e "$f" ] && link_asset "$f" "$WT/public/purchased_motions/$(basename "$f")"
  done
fi

# Local-only Claude Code and external-agent (.agents/) setup; an existing real directory is left in place.
if [ -d "$MAIN/.claude" ] && { [ ! -e "$WT/.claude" ] || [ -L "$WT/.claude" ]; }; then
  link_asset "$MAIN/.claude" "$WT/.claude"
fi
if [ -d "$MAIN/.agents" ] && { [ ! -e "$WT/.agents" ] || [ -L "$WT/.agents" ]; }; then
  link_asset "$MAIN/.agents" "$WT/.agents"
fi

if [ -f "$MAIN/.env.local" ]; then
  cp "$MAIN/.env.local" "$WT/.env.local"
  echo "worktree-setup: copied .env.local"
else
  echo "worktree-setup: skip (missing): $MAIN/.env.local" >&2
fi

# A new worktree has no node_modules; tests and gates need them.
if [ -f "$WT/package.json" ] && [ ! -d "$WT/node_modules" ]; then
  if ! command -v pnpm >/dev/null 2>&1; then
    echo "worktree-setup: skip (pnpm not found): node_modules" >&2
  elif (cd "$WT" && pnpm install --frozen-lockfile --prefer-offline >/dev/null); then
    echo "worktree-setup: installed node_modules"
  else
    echo "worktree-setup: pnpm install failed in $WT" >&2
  fi
fi

exit 0
