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
#   scripts/install-build.sh --download <folder>
#                                            only download the build into
#                                            <folder>, which must be new or
#                                            empty, and check it. The
#                                            installed Offlane is left alone.
#   scripts/install-build.sh --from <folder> install the build downloaded
#                                            into <folder>, with the same
#                                            checks again and no download
#
# The download can take a quarter of an hour, and Offlane is quit as soon as
# it ends. Downloading ahead with --download, then installing with --from
# when it suits whoever uses the Mac, makes that a moment they choose.
# --run goes with --download, or with neither; --unsigned goes with --from,
# or with neither. --download and --from don't go together.
#
# Only the zip, its .sha256 and build-info.json are fetched out of the
# build's artifact (scripts/fetch-build-files.mjs), not the disk image beside
# them. Where that can't be done, the whole artifact is downloaded instead.
#
# Needs Node and, to download, the GitHub CLI (gh), signed in.
set -euo pipefail

REPO=vkhq/offlane-app
APP=/Applications/Offlane.app
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# What --download writes beside the build: the SHA-256 of build-info.json and
# of the zip's .sha256, which nothing else covers, so --from can tell that
# no file has changed since. The zip itself is covered by its .sha256.
MANIFEST=download.sha256
run=""
unsigned=0
download=""
from=""

die() {
  echo "$*" >&2
  exit 1
}

# A wrong use of the options, said before anything is done.
usage() {
  echo "$*" >&2
  exit 2
}

# Stops unless the option ($2) has a value ($3) that isn't another option.
need() {
  if [ $# -lt 3 ] || [ -z "$3" ] || [ "${3#-}" != "$3" ]; then
    usage "$2 needs $1."
  fi
}

while [ $# -gt 0 ]; do
  case "$1" in
    --run) need "a run's id" "$@"; run="$2"; shift 2 ;;
    --unsigned) unsigned=1; shift ;;
    --download) need "a folder" "$@"; download="$2"; shift 2 ;;
    --from) need "a folder" "$@"; from="$2"; shift 2 ;;
    *) usage "Unknown option: $1" ;;
  esac
done

if [ -n "$download" ] && [ -n "$from" ]; then
  usage "Give --download or --from, not both: download first, then install from that folder."
fi
if [ -n "$from" ] && [ -n "$run" ]; then
  usage "--run picks a build to download, and --from installs the one already in its folder: give one or the other."
fi
if [ -n "$download" ] && [ "$unsigned" = 1 ]; then
  usage "--unsigned is for installing: give it with --from."
fi
if [ -n "$run" ] && ! [[ "$run" =~ ^[0-9]+$ ]]; then
  usage "--run needs a run's id, the number in its address."
fi

# Builds are for Apple silicon only. The hardware is asked, not the shell,
# which says x86_64 when it runs under Rosetta.
if [ "$(sysctl -n hw.optional.arm64 2>/dev/null || true)" != 1 ]; then
  echo "Offlane needs a Mac with Apple silicon." >&2
  exit 1
fi
arch=arm64

# The folders are looked at before the long download, not after it.
if [ -n "$from" ]; then
  [ -d "$from" ] || die "There is no folder $from."
  [ -f "$from/$MANIFEST" ] ||
    die "$from doesn't hold a build downloaded with --download: it has no $MANIFEST."
fi
if [ -n "$download" ]; then
  if [ -e "$download" ] || [ -L "$download" ]; then
    [ -d "$download" ] || die "$download isn't a folder."
    [ -z "$(ls -A "$download")" ] ||
      die "$download isn't empty. Give a new or empty folder, so that one build is never mixed with another."
  else
    mkdir "$download" 2>/dev/null ||
      die "Couldn't make the folder $download. Does the folder it goes in exist?"
  fi
fi

# The one Offlane zip in a folder. Fails when there is none, or more.
zip_in() {
  local zips=("$1"/Offlane-*.zip)
  [ "${#zips[@]}" = 1 ] && [ -f "${zips[0]}" ] && echo "${zips[0]}"
}

sha256_of() {
  local sum
  sum="$(shasum -a 256 < "$1")"
  echo "${sum%% *}"
}

# Checks the build in a folder ($1, called $2 in messages): its zip, the
# zip's .sha256 naming that zip, and build-info.json are there, and the zip
# matches its SHA-256.
check_build() {
  local dir="$1" shown="$2" zip name want="" named="" rest=""
  zip="$(zip_in "$dir")" || die "$shown doesn't hold one Offlane zip."
  name="$(basename "$zip")"
  [ -f "$zip.sha256" ] || die "$shown has no $name.sha256."
  [ -f "$dir/build-info.json" ] || die "$shown has no build-info.json."
  read -r want named rest < "$zip.sha256" || true
  if ! [[ "$want" =~ ^[0-9a-f]{64}$ ]] || [ "${named#\*}" != "$name" ] || [ -n "$rest" ]; then
    die "$name.sha256 doesn't hold the SHA-256 of $name."
  fi
  [ "$(sha256_of "$zip")" = "$want" ] ||
    die "$name doesn't match its SHA-256: it has changed, or didn't download whole."
  echo "$name: SHA-256 checked."
}

# Checks that build-info.json and the zip's .sha256 in a folder ($1, called
# $2 in messages) are as they were when it was downloaded.
check_manifest() {
  local dir="$1" shown="$2" name file want
  name="$(basename "$(zip_in "$dir")")"
  for file in build-info.json "$name.sha256"; do
    want="$(awk -v f="$file" '$2 == f { print $1; exit }' "$dir/$MANIFEST")"
    if [ -z "$want" ] || [ "$(sha256_of "$dir/$file")" != "$want" ]; then
      die "$file in $shown has changed since it was downloaded. Download the build again."
    fi
  done
}

# Fetches the run's build into a new folder: build-info.json, the zip and
# its .sha256. The zip alone is fetched where it can be, else the whole
# artifact, of which only those files are kept.
fetch_build() {
  local into="$1" id files zip
  id="$(gh api "repos/$REPO/actions/runs/$run/artifacts" \
    --jq ".artifacts[] | select(.name == \"offlane-mac-$arch\" and (.expired | not)) | .id" |
    head -n 1)"
  [ -n "$id" ] || die "Run $run has no offlane-mac-$arch artifact, or it has expired."
  echo "Downloading offlane-mac-$arch from run ${run}…"
  mkdir -p "$into/part"
  if node "$HERE/fetch-build-files.mjs" "$REPO" "$id" "$into/part"; then
    files="$into/part"
  else
    echo "Downloading the whole artifact instead, disk image and all…"
    gh run download "$run" --repo "$REPO" --name "offlane-mac-$arch" --dir "$into/whole"
    files="$into/whole"
  fi
  zip="$(zip_in "$files")" || die "The artifact doesn't hold one Offlane zip."
  [ -f "$zip.sha256" ] && [ -f "$files/build-info.json" ] ||
    die "The artifact doesn't hold the zip's .sha256 and build-info.json."
  mv "$zip" "$zip.sha256" "$files/build-info.json" "$into/"
  rm -rf "$into/part" "$into/whole"
}

# Says what the build is, from its build-info.json.
describe_build() {
  # shellcheck disable=SC2016 # The backticks are JavaScript's, not the shell's.
  node -e 'const i=require(process.argv[1]); console.log(`App ${i.app.version} (${i.app.commit.slice(0,7)}), core ${i.core.version}${i.core.ref ? ` from ${i.core.ref}` : ""}, native launcher ${i.nativeLauncher.version ?? i.nativeLauncher.ref}, ${i.signed ? "signed" : "UNSIGNED"}`)' "$1/build-info.json" ||
    die "$1/build-info.json can't be read."
}

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

build="$work/build"
if [ -n "$from" ]; then
  # The build is copied out of the folder and checked there, so what is
  # installed is what was checked, and the folder is only read. The braces
  # end the name before the ellipsis, which some shells and locales would
  # otherwise read as part of it, and set -u would stop on.
  echo "Installing the build in ${from}…"
  zip="$(zip_in "$from")" || die "$from doesn't hold one Offlane zip."
  for file in "$zip.sha256" "$from/build-info.json"; do
    [ -f "$file" ] || die "$from has no $(basename "$file")."
  done
  mkdir "$build"
  cp "$zip" "$zip.sha256" "$from/build-info.json" "$from/$MANIFEST" "$build/"
  shown="$from"
else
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
  fetch_build "$build"
  shown="The download"
fi

check_build "$build" "$shown"
[ -z "$from" ] || check_manifest "$build" "$shown"
describe_build "$build"
signed="$(node -p 'require(process.argv[1]).signed' "$build/build-info.json")"

if [ -n "$download" ]; then
  zip="$(zip_in "$build")"
  name="$(basename "$zip")"
  (cd "$build" && shasum -a 256 build-info.json "$name.sha256" > "$MANIFEST")
  mv "$zip" "$zip.sha256" "$build/build-info.json" "$build/$MANIFEST" "$download/"
  echo "Downloaded. Offlane hasn't been touched. To install this build:"
  if [ "$signed" = true ]; then
    printf '  %q --from %q\n' "$0" "$download"
  else
    printf '  %q --from %q --unsigned\n' "$0" "$download"
    echo "It isn't signed, so its native launcher won't connect to its core."
  fi
  exit 0
fi

if [ "$signed" != true ] && [ "$unsigned" != 1 ]; then
  echo "This build isn't signed, so its native launcher can't connect to its core. Run again with --unsigned to install it anyway." >&2
  exit 1
fi

ditto -x -k "$(zip_in "$build")" "$work/unzipped"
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
