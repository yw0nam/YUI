#!/usr/bin/env bash
# Cut a release: bump the version in the version files, commit, tag,
# push, and create the GitHub release with generated notes.
#
# Usage: release.sh <major|minor|patch>
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-}" in
  major | minor | patch) bump="$1" ;;
  *)
    echo "usage: release.sh <major|minor|patch>" >&2
    exit 2
    ;;
esac

if [ -n "$(git status --porcelain)" ]; then
  echo "refusing to release: working tree is dirty" >&2
  exit 1
fi
branch=$(git branch --show-current)
if [ "$branch" != main ]; then
  echo "refusing to release: on branch '$branch', expected main" >&2
  exit 1
fi
git fetch origin main
if [ "$(git rev-parse HEAD)" != "$(git rev-parse origin/main)" ]; then
  echo "refusing to release: main is not in sync with origin/main" >&2
  exit 1
fi

cur=$(sed -n 's/^version = "\(.*\)"$/\1/p' src-tauri/Cargo.toml)
if ! printf '%s' "$cur" | grep -qE '^[0-9]+\.[0-9]+\.[0-9]+$'; then
  echo "refusing to release: cannot parse version from src-tauri/Cargo.toml (got '$cur')" >&2
  exit 1
fi
IFS=. read -r major minor patch <<<"$cur"
case "$bump" in
  major) new="$((major + 1)).0.0" ;;
  minor) new="$major.$((minor + 1)).0" ;;
  patch) new="$major.$minor.$((patch + 1))" ;;
esac
if git rev-parse -q --verify "refs/tags/v$new" >/dev/null; then
  echo "refusing to release: v$new already exists" >&2
  exit 1
fi

hermes=integrations/hermes/platform/yui
sed -i '' "s/^version = \"$cur\"\$/version = \"$new\"/" src-tauri/Cargo.toml "$hermes/pyproject.toml"
sed -i '' "s/^version: $cur\$/version: $new/" "$hermes/plugin.yaml"
# The lockfile names the plugin's own version on the line after its name.
sed -i '' -e '/^name = "yui-hermes-platform"$/{' -e n -e "s/^version = \"$cur\"\$/version = \"$new\"/" -e '}' "$hermes/uv.lock"
sed -i '' "s/^  \"version\": \"[^\"]*\",\$/  \"version\": \"$new\",/" src-tauri/tauri.conf.json package.json integrations/openclaw/channel/package.json
# The lockfile names the package version twice, at its top and under packages[""].
sed -i '' "1,10s/^\( *\)\"version\": \"[^\"]*\",\$/\1\"version\": \"$new\",/" integrations/openclaw/channel/package-lock.json
for f in src-tauri/Cargo.toml src-tauri/tauri.conf.json package.json "$hermes/plugin.yaml" "$hermes/pyproject.toml" "$hermes/uv.lock"; do
  if git diff --quiet -- "$f"; then
    echo "refusing to release: $f was not updated" >&2
    exit 1
  fi
done
# The OpenClaw package is published at the app version, so all three places it is written must read $new.
if ! python3 -I -c '
import json, sys
new, package, lock = sys.argv[1:4]
with open(package) as f:
    versions = [json.load(f)["version"]]
with open(lock) as f:
    data = json.load(f)
versions += [data["version"], data["packages"][""]["version"]]
sys.exit(0 if all(v == new for v in versions) else 1)
' "$new" integrations/openclaw/channel/package.json integrations/openclaw/channel/package-lock.json; then
  echo "refusing to release: integrations/openclaw/channel package.json and package-lock.json do not all read $new" >&2
  exit 1
fi
cargo update --workspace --manifest-path src-tauri/Cargo.toml

git add src-tauri/Cargo.toml Cargo.lock src-tauri/tauri.conf.json package.json \
  integrations/openclaw/channel/package.json integrations/openclaw/channel/package-lock.json \
  "$hermes/plugin.yaml" "$hermes/pyproject.toml" "$hermes/uv.lock"
git commit -m "chore: release v$new"
git tag -a "v$new" -m "v$new"
git push --atomic origin main "v$new"
# The Release workflow drafts the release for the tag and uploads the bundles into it —
# creating one here too would race it into a duplicate. Publish the draft from GitHub
# once the builds land.
echo "v$new tagged. The Release workflow is drafting the release; publish it once the builds finish:"
echo "  https://github.com/yw0nam/YUI/releases"
