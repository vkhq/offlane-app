#!/usr/bin/env bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Builds Offlane's extension for Shortcuts (native/shortcuts) with
# xcodebuild, for Apple silicon, named after this app's identifier and
# version, and signed ad hoc: no signing identity or secret is needed.
# Packaging (forge.config.mts) puts it in the app and, on a signed build,
# signs it again with the app's identity. Needs a Mac with Xcode 16 or
# later. Prints where the extension is, on its last line.
#
#   scripts/build-shortcuts.sh [out-folder]   (default: out/shortcuts)
set -euo pipefail

cd "$(dirname "$0")/.."
out="$(mkdir -p "${1:-out/shortcuts}" && cd "${1:-out/shortcuts}" && pwd)"

app_id="$(npx --no-install tsx -e "import { brand } from 'offlane-core/shared/brand'; console.log(brand.appBundleId)")"
version="$(node -p "require('./package.json').version")"

# Built afresh each time, so nothing of an earlier version is kept, and
# nothing half-built is left where packaging looks for it.
rm -rf "$out/build" "$out/obj"
trap 'rm -rf "$out/build"' ERR
xcodebuild \
  -project native/shortcuts/OfflaneShortcuts.xcodeproj \
  -target "Offlane Shortcuts" \
  -configuration Release \
  SYMROOT="$out/build" \
  OBJROOT="$out/obj" \
  PRODUCT_BUNDLE_IDENTIFIER="$app_id.shortcuts" \
  MARKETING_VERSION="$version" \
  CURRENT_PROJECT_VERSION="$version" \
  build >&2

appex="$out/build/Release/Offlane Shortcuts.appex"
test -x "$appex/Contents/MacOS/Offlane Shortcuts"
echo "$appex"
