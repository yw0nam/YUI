#!/usr/bin/env bash
# Builds the published yui-hermes tree from one commit's files and prints the tree id.
#   scripts/hermes-mirror.sh <commit> <out dir>
set -euo pipefail

usage="usage: hermes-mirror.sh <commit> <out dir>"
if [ "$#" -ne 2 ]; then
  echo "$usage" >&2
  exit 2
fi

root="$(git rev-parse --show-toplevel)"
git_dir="$(git -C "$root" rev-parse --absolute-git-dir)"
case "$2" in
  /*) out="$2" ;;
  *) out="$PWD/$2" ;;
esac
commit="$(git -C "$root" rev-parse --verify --quiet "$1^{commit}")" || {
  echo "hermes-mirror: unknown commit: $1" >&2
  exit 1
}

if [ -e "$out" ]; then
  if [ ! -d "$out" ] || [ -n "$(ls -A "$out")" ]; then
    echo "hermes-mirror: output folder exists and is not empty: $out" >&2
    exit 1
  fi
fi

plugin="integrations/hermes/platform/yui"
skills="yui-speaking yui-control yui-routine yui-own-time yui-daily-briefing thread-producer"

for path in "$plugin" LICENSE; do
  git -C "$root" cat-file -e "$commit:$path" 2>/dev/null || {
    echo "hermes-mirror: $path missing in $1" >&2
    exit 1
  }
done
for name in $skills; do
  if [ "$(git -C "$root" cat-file -t "$commit:skills/$name" 2>/dev/null || true)" != tree ]; then
    echo "hermes-mirror: skills/$name missing in $1" >&2
    exit 1
  fi
done

mkdir -p "$out"
git -C "$root" archive "$commit" "$plugin" | tar -x --strip-components=4 -C "$out"
rm -rf "$out/tests" "$out/docs" "$out/scripts" "$out/uv.lock" "$out"/skills/yui-platform-*

for name in $skills; do
  git -C "$root" archive "$commit" "skills/$name" | tar -x -C "$out"
done
git -C "$root" archive "$commit" LICENSE | tar -x -C "$out"

cat > "$out/README.md" <<'MD'
# yui-hermes

The YUI platform plugin for Hermes Agent, with YUI's shared skills.

This repository is generated from [yw0nam/YUI](https://github.com/yw0nam/YUI) and takes no pull
requests. Open issues and pull requests at https://github.com/yw0nam/YUI.

- Install skill: [yui-platform-install](https://github.com/yw0nam/YUI/blob/main/integrations/hermes/platform/yui/skills/yui-platform-install/SKILL.md)
- Plugin source: [integrations/hermes/platform/yui](https://github.com/yw0nam/YUI/tree/main/integrations/hermes/platform/yui)

Licensed under the [PolyForm Noncommercial License 1.0.0](LICENSE).
MD

tree_id="$(
  index="$(mktemp)"
  trap 'rm -f "$index"' EXIT
  # mktemp creates an empty file, which git rejects as an index.
  rm -f "$index"
  GIT_INDEX_FILE="$index" GIT_DIR="$git_dir" GIT_WORK_TREE="$out" git -C "$out" add -A -f -- .
  GIT_INDEX_FILE="$index" GIT_DIR="$git_dir" git write-tree
)"
echo "$tree_id"
