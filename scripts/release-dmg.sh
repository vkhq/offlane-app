#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Makes the disk image a release offers beside its zip, and checks one.
#
#   scripts/release-dmg.sh make <Offlane.app> <folder> <version>
#   scripts/release-dmg.sh check <image.dmg> <version> [--signed]
#
# `make` puts Offlane-<version>-mac-arm64.dmg and its .sha256 in the folder
# and prints the image's path last. The image is a compressed, read-only
# volume named "Offlane" that holds the app it is given, copied as it is,
# and a link to /Applications, so the person drags one onto the other. It
# is never a second build: the build workflow hands it the same signed,
# notarized and stapled app its zip holds.
#
# With SIGN=true, `make` also signs the image with APPLE_SIGNING_IDENTITY,
# notarizes it with the App Store Connect API key the app was notarized
# with (APPLE_API_KEY, the .p8 file's path, APPLE_API_KEY_ID and
# APPLE_API_ISSUER), staples the ticket to it, and checks all three. Any of
# them failing stops it. Without SIGN=true the image is left unsigned.
#
# `check` looks at an image as a person would get it: with --signed, the
# image's signature, Gatekeeper's verdict on opening it, and its stapled
# ticket. Then it attaches the image read-only, out of Finder's sight,
# checks what it holds and the app's version, and, with --signed, the same
# three checks on the app inside. Last it copies the app to a temporary
# folder, as a drag-install does, checks the copy's version and signature,
# and detaches the image.
#
# Only hdiutil, codesign, spctl, xcrun, ditto and shasum are used, which
# every Mac with Xcode has, so nothing new enters the build.
set -euo pipefail

VOLUME=Offlane
APP_NAME=Offlane.app
ARCH=arm64

die() {
  echo "release-dmg: $*" >&2
  exit 1
}

usage() {
  sed -n '5,6p' "$0" | sed 's/^# *//' >&2
  exit 2
}

# A release version: digits and dots, then an optional pre-release part
# after a dash. Nothing that could name a path or reach a shell gets
# through, as the version ends up in file names.
check_version() {
  case $1 in
    '' | *[!0-9A-Za-z.-]* | [!0-9]* | *-) die "\"$1\" isn't a release version." ;;
  esac
}

# The version an app's Info.plist gives.
version_of() {
  plutil -extract CFBundleShortVersionString raw -o - "$1/Contents/Info.plist"
}

# Every temporary folder and attached image is undone on the way out,
# whatever stopped the script, so a runner is never left with a mounted
# volume or a half-made staging folder.
work=""
mounted=""
cleanup() {
  if [ -n "$mounted" ]; then
    hdiutil detach "$mounted" -quiet || hdiutil detach "$mounted" -force -quiet || true
  fi
  if [ -n "$work" ]; then
    rm -rf "$work"
  fi
}
trap cleanup EXIT

make_work() {
  work="$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/release-dmg.XXXXXX")"
}

# The three checks a signed image must pass, run again by `check` on what
# was downloaded.
check_signed_image() {
  local dmg=$1
  codesign --verify --strict --verbose=2 "$dmg"
  spctl -a -t open --context context:primary-signature -v "$dmg"
  xcrun stapler validate "$dmg"
}

# Notarizes the image and fails unless Apple accepted it. notarytool can
# end well although the submission was refused, so its answer is read, and
# on a refusal Apple's log is printed to say why.
notarize() {
  # Every name is local: bash lets a function's loop variable overwrite
  # its caller's, and the caller still needs its own `name`.
  local dmg=$1 answer="$work/notary.json" status id variable
  for variable in APPLE_API_KEY APPLE_API_KEY_ID APPLE_API_ISSUER; do
    [ -n "${!variable:-}" ] || die "$variable isn't set, so the image can't be notarized."
  done
  xcrun notarytool submit "$dmg" --key "$APPLE_API_KEY" \
    --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER" \
    --wait --timeout 30m --output-format json >"$answer" || true
  status="$(plutil -extract status raw -o - "$answer" 2>/dev/null || true)"
  id="$(plutil -extract id raw -o - "$answer" 2>/dev/null || true)"
  echo "Notarization of $(basename "$dmg"): ${status:-no answer} (${id:-no id})."
  if [ "$status" != Accepted ]; then
    if [ -n "$id" ]; then
      xcrun notarytool log "$id" --key "$APPLE_API_KEY" \
        --key-id "$APPLE_API_KEY_ID" --issuer "$APPLE_API_ISSUER" >&2 || true
    fi
    die "Apple didn't accept the disk image."
  fi
}

make_image() {
  [ $# -eq 3 ] || usage
  local app=$1 out=$2 version=$3
  check_version "$version"
  [ -d "$app/Contents" ] || die "$app isn't an app."
  [ "$(basename "$app")" = "$APP_NAME" ] || die "$app isn't $APP_NAME."
  [ "$(version_of "$app")" = "$version" ] ||
    die "$app is version $(version_of "$app"), not $version."
  mkdir -p "$out"
  local name="Offlane-$version-mac-$ARCH.dmg"
  local dmg="$out/$name"
  make_work

  # ditto keeps the app exactly as it was signed and stapled: its links,
  # extended attributes and resource forks.
  local stage="$work/$VOLUME"
  mkdir "$stage"
  ditto "$app" "$stage/$APP_NAME"
  ln -s /Applications "$stage/Applications"

  # ULFO (LZFSE) opens on every macOS Offlane runs on, 13 and later, and is
  # smaller than UDZO. The volume is HFS+, which hdiutil sizes to fit.
  rm -f "$dmg" "$dmg.sha256"
  hdiutil create -volname "$VOLUME" -srcfolder "$stage" -fs HFS+ \
    -format ULFO -ov "$dmg" >/dev/null

  if [ "${SIGN:-}" = true ]; then
    [ -n "${APPLE_SIGNING_IDENTITY:-}" ] ||
      die "APPLE_SIGNING_IDENTITY isn't set, so the image can't be signed."
    codesign --sign "$APPLE_SIGNING_IDENTITY" --timestamp "$dmg"
    notarize "$dmg"
    xcrun stapler staple "$dmg"
    check_signed_image "$dmg"
  else
    echo "The disk image is unsigned, as this build is."
  fi

  # The checksum is taken last, of the stapled image, in the form shasum
  # writes, so `shasum -a 256 -c` reads it.
  (cd "$out" && shasum -a 256 "$name" >"$name.sha256")
  echo "$dmg"
}

check_image() {
  [ $# -ge 2 ] && [ $# -le 3 ] || usage
  local dmg=$1 version=$2 signed=0
  if [ $# -eq 3 ]; then
    [ "$3" = --signed ] || usage
    signed=1
  fi
  check_version "$version"
  [ -f "$dmg" ] || die "$dmg isn't there."
  make_work

  if [ "$signed" = 1 ]; then
    check_signed_image "$dmg"
  fi

  # Read-only and hidden from Finder, at a mount point of its own, so
  # nothing on the runner can change it or be confused with it.
  local point="$work/volume"
  mkdir "$point"
  hdiutil attach "$dmg" -nobrowse -readonly -noautoopen -mountpoint "$point" >/dev/null
  mounted=$point

  # The app and the link to /Applications, and nothing else that a person
  # would see (Finder hides the volume's own dot files).
  local found
  found="$(cd "$point" && find . -mindepth 1 -maxdepth 1 ! -name '.*' | sort | tr '\n' ' ')"
  [ "$found" = "./Applications ./$APP_NAME " ] ||
    die "the image holds $found rather than the app and a link to Applications."
  if [ ! -L "$point/Applications" ] || [ "$(readlink "$point/Applications")" != /Applications ]; then
    die "Applications in the image isn't a link to /Applications."
  fi
  local app="$point/$APP_NAME"
  [ "$(version_of "$app")" = "$version" ] ||
    die "the app in the image is version $(version_of "$app"), not $version."
  [ "$(lipo -archs "$app/Contents/MacOS/Offlane")" = "$ARCH" ] ||
    die "the app in the image isn't built for Apple silicon alone."
  if [ "$signed" = 1 ]; then
    codesign --verify --deep --strict --verbose=2 "$app"
    spctl -a -t exec -vv "$app"
    xcrun stapler validate "$app"
  fi

  # A drag-install, done the way Finder copies.
  local copy="$work/Applications/$APP_NAME"
  mkdir -p "$work/Applications"
  ditto "$app" "$copy"
  [ "$(version_of "$copy")" = "$version" ] ||
    die "the copied app is version $(version_of "$copy"), not $version."
  if [ "$signed" = 1 ]; then
    codesign --verify --deep --strict "$copy"
  fi

  hdiutil detach "$point" -quiet
  mounted=""
  echo "The disk image holds Offlane $version and installs by dragging."
}

[ $# -ge 1 ] || usage
command=$1
shift
case $command in
  make) make_image "$@" ;;
  check) check_image "$@" ;;
  *) usage ;;
esac
