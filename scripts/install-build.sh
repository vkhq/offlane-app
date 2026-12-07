#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Installs the newest Offlane.app built by the Build workflow on GitHub into
# /Applications: downloads it, checks its SHA-256, quits the running Offlane
# (its window, its core and the native launcher), puts the new one in place
# and opens it.
#
#   scripts/install-build.sh                 newest successful build of main
#   scripts/install-build.sh --run <id>      that run's build
#   scripts/install-build.sh --unsigned      allow an unsigned build (its
#                                            native launcher can't connect)
#
# Needs the GitHub CLI (gh), signed in.
set -euo pipefail

REPO=vkhq/offlane-app
APP=/Applications/Offlane.app
run=""
unsigned=0
while [ $# -gt 0 ]; do
  case "$1" in
    --run) run="$2"; shift 2 ;;
    --unsigned) unsigned=1; shift ;;
    *) echo "Unknown option: $1" >&2; exit 2 ;;
  esac
done

# Builds are for Apple silicon only. The hardware is asked, not the shell,
# which says x86_64 when it runs under Rosetta.
if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" != 1 ]; then
  echo "Offlane needs a Mac with Apple silicon." >&2
  exit 1
fi
arch=arm64

if [ -z "$run" ]; then
  run="$(gh run list --repo "$REPO" --workflow build.yml --branch main \
    --status success --limit 20 --json databaseId --jq '.[].databaseId' |
    while read -r id; do
      if gh api "repos/$REPO/actions/runs/$id/artifacts" \
        --jq ".artifacts[] | select(.name == \"offlane-mac-$arch\" and (.expired | not)) | .name" |
        grep -q .; then
        echo "$id"
        break
      fi
    done)"
  [ -n "$run" ] || { echo "No successful build of main has an offlane-mac-$arch artifact." >&2; exit 1; }
fi

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
echo "Downloading offlane-mac-$arch from run ${run}…"
gh run download "$run" --repo "$REPO" --name "offlane-mac-$arch" --dir "$work"
(cd "$work" && shasum -a 256 -c ./*.sha256)
node -e 'const i=require(process.argv[1]); console.log(`App ${i.app.version} (${i.app.commit.slice(0,7)}), core ${i.core.version}${i.core.ref ? ` from ${i.core.ref}` : ""}, native launcher ${i.nativeLauncher.version ?? i.nativeLauncher.ref}, ${i.signed ? "signed" : "UNSIGNED"}`)' "$work/build-info.json"

signed="$(node -p 'require(process.argv[1]).signed' "$work/build-info.json")"
if [ "$signed" != true ] && [ "$unsigned" != 1 ]; then
  echo "This build isn't signed, so its native launcher can't connect to its core. Run again with --unsigned to install it anyway." >&2
  exit 1
fi

ditto -x -k "$work"/Offlane-*.zip "$work/unzipped"
[ -d "$work/unzipped/Offlane.app" ] || { echo "The zip holds no Offlane.app." >&2; exit 1; }

echo "Quitting Offlane…"
osascript -e 'tell application "Offlane" to quit' >/dev/null 2>&1 || true
pkill -x "Offlane Launcher" 2>/dev/null || true
# The core outlives the app; it shuts down cleanly on TERM.
pkill -TERM -f "^$APP/Contents/MacOS/Offlane --core" 2>/dev/null || true
for _ in $(seq 1 50); do
  pgrep -f "^$APP/Contents/MacOS/Offlane" >/dev/null || break
  sleep 0.2
done
pkill -KILL -f "^$APP/Contents/MacOS/Offlane" 2>/dev/null || true

if [ -d "$APP" ]; then
  rm -rf "$APP.previous"
  mv "$APP" "$APP.previous"
fi
mv "$work/unzipped/Offlane.app" "$APP"
rm -rf "$APP.previous"
echo "Installed. Opening Offlane…"
open "$APP"
