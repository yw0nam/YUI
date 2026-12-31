#!/usr/bin/env bash
# Runs every app check CI runs, one line per gate with its exit code; a failed gate names its log ($GATES_LOG_DIR, else a temp dir).
set -u
cd "$(dirname "$0")/../.."
# One run per machine: parallel runs from several worktrees starve each other into test timeouts.
lock="/tmp/yui-gates-$(id -u).lock"
until mkdir "$lock" 2>/dev/null; do
  holder="$(cat "$lock/pid" 2>/dev/null)"
  if [ -n "$holder" ] && ! kill -0 "$holder" 2>/dev/null; then
    rm -rf "$lock"
    continue
  fi
  if [ -z "${waiting:-}" ]; then
    echo "wait    another gates run holds the lock (pid ${holder:-?})"
    waiting=1
  fi
  sleep 5
done
echo $$ >"$lock/pid"
trap 'rm -rf "$lock"' EXIT
gates=(
  "pnpm test"
  "pnpm typecheck:test"
  "pnpm build"
  "pnpm lint"
  "pnpm map:check"
  "pnpm css:check"
  "pnpm logger:check"
  "pnpm commands:check"
  "pnpm timers:check"
  "pnpm style-attrs:check"
  "pnpm docs:check"
  "pnpm docs:build"
  "cargo fmt --manifest-path src-tauri/Cargo.toml --check"
)
# Like CI's `rust` path filter: clippy and test build the crate only when the branch touches it.
base="$(git merge-base origin/main HEAD)"
if ! git diff --quiet "$base" -- src-tauri fixtures src/contract/builtin-client-tools.json Cargo.toml Cargo.lock 'plugins/*/Cargo.toml' plugins/catalog.json .github/workflows/ci.yml ||
  [ -n "$(git ls-files --others --exclude-standard -- src-tauri fixtures src/contract/builtin-client-tools.json Cargo.toml Cargo.lock 'plugins/*/Cargo.toml' plugins/catalog.json)" ]; then
  gates+=(
    "cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets --locked -- -D warnings"
    "cargo test --manifest-path src-tauri/Cargo.toml --locked"
  )
else
  echo "skip    cargo clippy, cargo test (no Rust change since origin/main)"
fi
# Like CI's python and python-lint jobs, for each tracked Python project the branch touches.
while IFS= read -r project; do
  if ! git diff --quiet "$base" -- "$project" || [ -n "$(git ls-files --others --exclude-standard -- "$project")" ]; then
    gates+=("cd '$project' && uv sync --frozen --quiet && uv run ruff format --check . && uv run ruff check . && uv run pytest -q")
  else
    echo "skip    ruff, pytest in $project (no change since origin/main)"
  fi
done < <(git ls-files -z -- ':(glob)**/pyproject.toml' | xargs -0 -n1 dirname)
gates+=(
  "bash scripts/ci/test-guard.sh origin/main"
  "bash scripts/ci/rule-tests.sh origin/main"
  "node scripts/ci/concept-rules.mjs origin/main"
  "node scripts/ci/feature-slices.mjs origin/main"
  "bash scripts/ci/readme-pair.sh origin/main"
)
logs="${GATES_LOG_DIR:-$(mktemp -d "${TMPDIR:-/tmp}/yui-gates.XXXXXX")}"
mkdir -p "$logs"
failed=0
i=0
for gate in "${gates[@]}"; do
  i=$((i + 1))
  log="$logs/$(printf '%02d-' "$i")$(printf '%s' "$gate" | tr -c 'A-Za-z0-9' '_' | cut -c1-60).log"
  bash -c "$gate" >"$log" 2>&1
  code=$?
  if [ "$code" -eq 0 ]; then
    printf 'exit 0  %s\n' "$gate"
  else
    failed=1
    printf 'exit %d  %s  (%s)\n' "$code" "$gate" "$log"
  fi
done
exit "$failed"
