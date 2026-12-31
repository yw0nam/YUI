#!/usr/bin/env bash
# Publishes one built Hermes tree to the mirror repository.
#   scripts/hermes-mirror-publish.sh <tree dir> <mirror clone> <source sha> <subject> [tag]
set -euo pipefail

usage="usage: hermes-mirror-publish.sh <tree dir> <mirror clone> <source sha> <subject> [tag]"
if [ "$#" -lt 4 ] || [ "$#" -gt 5 ]; then
  echo "$usage" >&2
  exit 2
fi

tree="$1"
mirror="$2"
source_sha="$3"
subject="$4"
tag="${5:-}"

if [ -z "$source_sha" ] || [ -z "$subject" ]; then
  echo "$usage" >&2
  exit 2
fi
if [ ! -f "$tree/plugin.yaml" ]; then
  echo "hermes-mirror-publish: plugin.yaml missing in $tree" >&2
  exit 1
fi
git_dir="$(git -C "$mirror" rev-parse --absolute-git-dir 2>/dev/null)" || {
  echo "hermes-mirror-publish: not a git clone: $mirror" >&2
  exit 1
}

bot_name="github-actions[bot]"
bot_email="41898282+github-actions[bot]@users.noreply.github.com"
body="Source: yw0nam/YUI@$source_sha"

if [ -z "$tag" ]; then
  find "$mirror" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
  cp -a "$tree/." "$mirror/"
  git -C "$mirror" add -A -f -- .
  if git -C "$mirror" diff --cached --quiet; then
    echo "hermes-mirror-publish: tree unchanged, nothing to commit"
    exit 0
  fi
  GIT_AUTHOR_NAME="$bot_name" GIT_AUTHOR_EMAIL="$bot_email" \
    GIT_COMMITTER_NAME="$bot_name" GIT_COMMITTER_EMAIL="$bot_email" \
    git -C "$mirror" commit -m "$subject" -m "$body"
  git -C "$mirror" push origin main
  exit 0
fi

tree_id="$(
  index="$(mktemp)"
  trap 'rm -f "$index"' EXIT
  # mktemp creates an empty file, which git rejects as an index.
  rm -f "$index"
  GIT_INDEX_FILE="$index" GIT_DIR="$git_dir" GIT_WORK_TREE="$tree" git -C "$tree" add -A -f -- .
  GIT_INDEX_FILE="$index" GIT_DIR="$git_dir" git write-tree
)"

lookup_status=0
git -C "$mirror" ls-remote --exit-code --tags origin "refs/tags/$tag" >/dev/null 2>&1 || lookup_status=$?
if [ "$lookup_status" -eq 0 ]; then
  git -C "$mirror" fetch --quiet origin "+refs/tags/$tag:refs/tags/$tag"
  remote_tree="$(git -C "$mirror" rev-parse "$tag^{tree}")"
  if [ "$remote_tree" = "$tree_id" ]; then
    echo "hermes-mirror-publish: tag $tag already points at this tree"
    exit 0
  fi
  echo "hermes-mirror-publish: tag $tag points at another tree" >&2
  exit 1
fi
if [ "$lookup_status" -ne 2 ]; then
  echo "hermes-mirror-publish: cannot look up tag $tag on origin (git ls-remote exit $lookup_status)" >&2
  exit "$lookup_status"
fi

target=""
for commit in $(git -C "$mirror" rev-list main); do
  if [ "$(git -C "$mirror" rev-parse "$commit^{tree}")" = "$tree_id" ]; then
    target="$commit"
    break
  fi
done
if [ -z "$target" ]; then
  head="$(git -C "$mirror" rev-parse main)"
  target="$(
    GIT_AUTHOR_NAME="$bot_name" GIT_AUTHOR_EMAIL="$bot_email" \
      GIT_COMMITTER_NAME="$bot_name" GIT_COMMITTER_EMAIL="$bot_email" \
      git -C "$mirror" commit-tree "$tree_id" -p "$head" -m "$subject" -m "$body"
  )"
fi
git -C "$mirror" tag "$tag" "$target"
git -C "$mirror" push origin "refs/tags/$tag"
