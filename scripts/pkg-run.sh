#!/usr/bin/env bash
# Runs a command inside a package that keeps its own package-lock.json (integrations/openclaw/channel),
# under the Node major its .nvmrc names, switching through nvm when the current node differs, and
# installs the package's node_modules first when they are missing:
#   bash scripts/pkg-run.sh <package-dir> <command...>
set -eu

usage="usage: pkg-run.sh <package-dir> <command...>"
[ "$#" -ge 2 ] || { echo "$usage" >&2; exit 2; }
dir="$1"
shift
cd "$dir"
# .nvmrc holds a Node major (24).
[ -f .nvmrc ] || { echo "pkg-run: $dir has no .nvmrc naming its Node major" >&2; exit 2; }
want="$(tr -d 'v \n' < .nvmrc)"
if [ "$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)" != "$want" ]; then
  nvm_sh="${NVM_DIR:-$HOME/.nvm}/nvm.sh"
  if [ ! -s "$nvm_sh" ]; then
    echo "pkg-run: $dir needs Node $want (.nvmrc); install nvm, then: nvm install $want" >&2
    exit 2
  fi
  set +u
  . "$nvm_sh" >/dev/null
  nvm use --silent "$want" >/dev/null || { echo "pkg-run: $dir needs Node $want (.nvmrc): nvm install $want" >&2; exit 2; }
  set -u
fi
[ -d node_modules ] || npm ci --silent
exec "$@"
