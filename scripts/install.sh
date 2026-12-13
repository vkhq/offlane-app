#!/bin/sh
# SPDX-License-Identifier: GPL-3.0-or-later
# Installs Offlane on a Mac, upgrades it, or removes it.
#
#   curl -fsSL https://github.com/vkhq/offlane-app/releases/latest/download/install.sh | sh
#   sh install.sh [options]          (sh install.sh --help lists them)
#
# When it is piped to sh, options go after sh -s --:
#
#   curl -fsSL https://github.com/vkhq/offlane-app/releases/latest/download/install.sh | sh -s -- --version 1.0.1
#   curl -fsSL https://github.com/vkhq/offlane-app/releases/latest/download/install.sh | sh -s -- --uninstall --zap --yes
#
# That address is the copy attached to the newest release, which the
# install test ran against that release, so people only ever get a script
# that was tested with a release. Each release carries the script as it
# was at its tag; a change here reaches people with the next release.
#
# Offlane needs a Mac with Apple silicon; on any other Mac the script stops
# before it downloads anything. Removing Offlane works on every Mac.
#
# It downloads the release, checks its SHA-256, its signature and Apple's
# notarization, and only then quits a running Offlane and puts the new copy
# in place. The old copy is renamed aside first and put back if anything
# goes wrong, so there is always one.
#
# Where it goes: an Offlane already in /Applications or ~/Applications is
# replaced where it is; otherwise /Applications when this account can write
# to it, else ~/Applications. No password is asked for unless --system is
# given.
#
# Everything is inside main, called on the last line, so a download cut
# off part way runs nothing. POSIX sh: it is piped to sh.

# What the app is called, and where its releases are.
APP_NAME=Offlane.app
BUNDLE_ID=app.offlane.desktop
CORE_JOB=app.offlane.desktop.core
LAUNCHER_PROCESS='Offlane Launcher'
TEAM_ID=JXN3BBVV75
RELEASES=https://github.com/vkhq/offlane-app/releases
MIN_MACOS=13
# The one build there is, for Apple silicon, as releases name it.
ARCH=arm64

usage() {
  cat <<'EOF'
Installs Offlane, or upgrades the copy already installed. Offlane needs a
Mac with Apple silicon and macOS 13 or newer.

Usage: sh install.sh [options]

  --version <x.y.z>  Install this release instead of the newest.
  --dir <folder>     Install into this folder.
  --system           Install into /Applications, asking for an
                     administrator's password if this account can't write
                     there. Needed to run as root.
  --no-open          Don't open Offlane afterwards.
  --yes              Don't ask before going ahead.
  --uninstall        Quit Offlane and remove it. Its data and settings stay.
  --zap              With --uninstall: also delete its data and settings.
  --help             Show this.

When the script is piped to sh, options go after sh -s --:

  curl -fsSL https://github.com/vkhq/offlane-app/releases/latest/download/install.sh | sh -s -- --version 1.0.1
  curl -fsSL https://github.com/vkhq/offlane-app/releases/latest/download/install.sh | sh -s -- --uninstall --zap --yes
EOF
}

# Data and settings that --zap deletes, relative to the home folder. The
# Homebrew cask's zap names the same paths in the same order (sorted, as
# Homebrew's style check wants); keep the two lists the same.
zap_paths() {
  cat <<'EOF'
~/Library/Application Support/Offlane
~/Library/Caches/app.offlane.desktop
~/Library/Caches/app.offlane.desktop.ShipIt
~/Library/Caches/offlane-helper
~/Library/HTTPStorages/app.offlane.desktop
~/Library/Logs/Offlane
~/Library/Preferences/app.offlane.desktop.plist
~/Library/Preferences/app.offlane.launcher.plist
~/Library/Saved Application State/app.offlane.desktop.savedState
EOF
}

# Colour is for someone watching: main turns it on for stdout and stderr
# each only when that one is a terminal and NO_COLOR isn't set, so output
# sent to a pipe or a file stays plain. The codes are written with printf,
# since tput isn't on every Mac's PATH.
say() { printf '%s\n' "$*"; }
warn() { printf '%s\n' "$*" >&2; }
# A secondary line, such as a step on the way: dim.
note() {
  if [ "$colour_out" = 1 ]; then
    printf '\033[2m%s\033[0m\n' "$*"
  else
    say "$*"
  fi
}
# The line that says it worked: green.
success() {
  if [ "$colour_out" = 1 ]; then
    printf '\033[32m%s\033[0m\n' "$*"
  else
    say "$*"
  fi
}
# An error that stops the script: red.
error() {
  if [ "$colour_err" = 1 ]; then
    printf '\033[31m%s\033[0m\n' "$*" >&2
  else
    warn "$*"
  fi
}
die() {
  error "Offlane was not installed: $*"
  exit 1
}
die_uninstall() {
  error "Offlane was not removed: $*"
  exit 1
}

# A release version: digits and dots, then an optional pre-release part
# after a dash, made of letters, digits and dots. Nothing that could name a
# path or reach a shell gets through.
is_version() {
  case $1 in
    '' | *[!0-9A-Za-z.-]* | [!0-9]* | *- | *-*-*) return 1 ;;
  esac
  core=${1%%-*}
  case $core in
    *[!0-9.]* | .* | *. | *..*) return 1 ;;
  esac
  dots=$(printf '%s' "$core" | tr -cd '.')
  [ "$dots" = .. ]
}

is_sha256() {
  [ "${#1}" -eq 64 ] || return 1
  case $1 in *[!0-9a-f]*) return 1 ;; esac
  return 0
}

# Escapes a path for pgrep and pkill, which read a regular expression.
as_pattern() {
  printf '%s' "$1" | sed 's/[][\.*^$+?(){}|]/\\&/g'
}

# Asks before going ahead, but only when someone can answer: when stdin
# isn't a terminal (as with curl | sh), or with --yes, it goes ahead.
confirm() {
  [ "$assume_yes" = 1 ] && return 0
  [ -t 0 ] || return 0
  printf '%s [y/N] ' "$1"
  read -r answer || return 1
  case $answer in
    y | Y | yes | Yes | YES) return 0 ;;
  esac
  return 1
}

# Runs a command as the owner of the install folder: through sudo when
# --system was given and this account can't write there.
privileged() {
  if [ "$use_sudo" = 1 ]; then
    sudo "$@"
  else
    "$@"
  fi
}

# Fetches a small file (latest.json, a .sha256) into a file, refusing
# anything over 1 MiB. Only HTTPS with TLS 1.2 or newer, redirects
# included, unless a test points the script at local files.
fetch() {
  curl -fL --proto "$protocols" --tlsv1.2 --retry 2 -sS --max-filesize 1048576 -o "$2" "$1"
}

# The same for the app's zip, which is far over 1 MiB, so its cap is 2 GiB.
# It shows a progress bar when someone is watching, and is quiet but for
# errors otherwise (in CI, or with stderr sent to a file).
fetch_big() {
  if [ -t 2 ]; then
    curl -fL --proto "$protocols" --tlsv1.2 --retry 2 --progress-bar --max-filesize 2147483648 -o "$2" "$1"
  else
    curl -fL --proto "$protocols" --tlsv1.2 --retry 2 -sS --max-filesize 2147483648 -o "$2" "$1"
  fi
}

# Reads one value from a JSON file with plutil, which every Mac has.
json_value() {
  plutil -extract "$2" raw -o - "$1" 2>/dev/null
}

check_mac() {
  [ "$(uname -s)" = Darwin ] || die "this script is for macOS only."
  # The hardware is asked, not the shell: in a shell that runs under
  # Rosetta uname says x86_64, on a Mac that is Apple silicon all the same.
  # An Intel Mac answers 0, or has no such value.
  [ "$(sysctl -n hw.optional.arm64 2>/dev/null)" = 1 ] ||
    die "Offlane needs a Mac with Apple silicon; this Mac has an Intel processor."
  macos=$(sw_vers -productVersion 2>/dev/null) || die "couldn't read the macOS version."
  major=${macos%%.*}
  case $major in
    '' | *[!0-9]*) die "couldn't read the macOS version ($macos)." ;;
  esac
  [ "$major" -ge "$MIN_MACOS" ] ||
    die "Offlane needs macOS $MIN_MACOS (Ventura) or newer; this Mac has macOS $macos."
}

# Takes the core's job out of launchd, and waits until it is gone: launchd
# may answer before the core has ended.
remove_core_job() {
  [ "$uid" != 0 ] || return 0
  tries=0
  while launchctl print "gui/$uid/$CORE_JOB" >/dev/null 2>&1; do
    launchctl bootout "gui/$uid/$CORE_JOB" >/dev/null 2>&1 || true
    tries=$((tries + 1))
    [ "$tries" -le 50 ] || break
    sleep 0.2
  done
}

# Quits Offlane: its window, the native launcher, and its core, which runs
# as a launchd job and would otherwise be started again from the old copy.
# Waits until each has exited, then stops whatever is left.
quit_offlane() {
  note "Quitting Offlane…"
  osascript -e "if application id \"$BUNDLE_ID\" is running then tell application id \"$BUNDLE_ID\" to quit" >/dev/null 2>&1 || true
  pkill -x "$LAUNCHER_PROCESS" >/dev/null 2>&1 || true
  remove_core_job
  for running in "$@"; do
    pattern="^$(as_pattern "$running")/Contents/"
    pkill -TERM -f "$pattern" >/dev/null 2>&1 || true
    tries=0
    while pgrep -f "$pattern" >/dev/null 2>&1; do
      tries=$((tries + 1))
      if [ "$tries" -gt 50 ]; then
        pkill -KILL -f "$pattern" >/dev/null 2>&1 || true
        break
      fi
      sleep 0.2
    done
  done
  pkill -KILL -x "$LAUNCHER_PROCESS" >/dev/null 2>&1 || true
  # Offlane may have put the job back while it was quitting.
  remove_core_job
}

# Removed by the trap on exit: the temporary folder, a copy left part way
# into the install folder, and, if the swap was cut short, the old copy put
# back where it was.
cleanup() {
  if [ -n "$aside" ] && [ -d "$aside" ] && [ ! -e "$target" ]; then
    privileged mv "$aside" "$target" 2>/dev/null &&
      warn "Put the old copy back at $target."
  fi
  if [ -n "$staged" ] && [ -e "$staged" ]; then
    privileged rm -rf "$staged" 2>/dev/null || true
  fi
  if [ -n "$work" ] && [ -d "$work" ]; then
    rm -rf "$work"
  fi
}

# The device a folder is on, to tell whether a rename can move it.
device_of() {
  stat -c %d "$1" 2>/dev/null || stat -f %d "$1" 2>/dev/null
}

# An Offlane.app at a path, which must be a real folder: a link there is
# refused rather than followed.
check_not_link() {
  if [ -L "$1" ]; then
    die "$1 is a link, not an app. Remove it, or choose another folder with --dir."
  fi
}

choose_folder() {
  system_apps=${OFFLANE_INSTALL_APPLICATIONS:-/Applications}
  user_apps=$HOME/Applications
  if [ -n "$dir" ]; then
    dest=$dir
  elif [ "$system" = 1 ]; then
    dest=$system_apps
  elif [ -e "$system_apps/$APP_NAME" ] || [ -L "$system_apps/$APP_NAME" ]; then
    dest=$system_apps
    if [ ! -w "$system_apps" ]; then
      die "Offlane is in $system_apps, which this account can't change. Run again with --system to replace it there (an administrator's password is needed), or with --dir \"$user_apps\" to install a copy of your own."
    fi
  elif [ -e "$user_apps/$APP_NAME" ] || [ -L "$user_apps/$APP_NAME" ]; then
    dest=$user_apps
  elif [ -d "$system_apps" ] && [ -w "$system_apps" ]; then
    dest=$system_apps
  else
    dest=$user_apps
  fi
  dest=${dest%/}
  [ -n "$dest" ] || dest=/
  target=$dest/$APP_NAME
  check_not_link "$target"
  use_sudo=0
  if [ "$system" = 1 ] && [ "$uid" != 0 ] && [ ! -w "$dest" ]; then
    use_sudo=1
  fi
}

download_release() {
  if [ -n "$want_version" ]; then
    latest_url=$releases/download/v$want_version/latest.json
  else
    latest_url=$releases/latest/download/latest.json
  fi
  note "Looking for the release: $latest_url"
  fetch "$latest_url" "$work/latest.json" || die "couldn't download $latest_url."

  version=$(json_value "$work/latest.json" version) ||
    die "the release's latest.json has no version."
  is_version "$version" || die "the release's latest.json names an odd version."
  if [ -n "$want_version" ] && [ "$version" != "$want_version" ]; then
    die "asked for $want_version, but the release says it is $version."
  fi
  # Only the Apple silicon build is read: whatever else a latest.json
  # lists, as older releases' do, is ignored.
  file=$(json_value "$work/latest.json" "$ARCH.file") || file=
  sha=$(json_value "$work/latest.json" "$ARCH.sha256") || sha=
  url=$(json_value "$work/latest.json" "$ARCH.url") || url=
  # Only the name and URL the release must have are accepted, so a
  # latest.json can't point anywhere else or name a path.
  expected_file=Offlane-$version-mac-$ARCH.zip
  expected_url=$releases/download/v$version/$expected_file
  [ "$file" = "$expected_file" ] ||
    die "the release's latest.json names an unexpected file for $ARCH."
  [ "$url" = "$expected_url" ] ||
    die "the release's latest.json points at an unexpected address for $ARCH."
  is_sha256 "$sha" || die "the release's latest.json has no SHA-256 for $ARCH."

  zip=$work/$expected_file
  note "Downloading Offlane $version: $url"
  fetch_big "$url" "$zip" || die "couldn't download $url."
  fetch "$url.sha256" "$zip.sha256" || die "couldn't download $url.sha256."
  listed=$(sed -n '1s/[[:space:]].*//p' "$zip.sha256" | tr 'A-F' 'a-f')
  [ "$listed" = "$sha" ] ||
    die "the release's checksum files disagree, so the download can't be trusted."
  actual=$(shasum -a 256 "$zip" | sed 's/[[:space:]].*//')
  [ "$actual" = "$sha" ] ||
    die "the download's SHA-256 doesn't match the release, so it was not used."
  note "SHA-256 checked: $sha"
}

# Every name in the zip must be inside Offlane.app (or the __MACOSX folder
# a Mac's own zips add), with no absolute path and no "..", so unpacking
# can't write anywhere but the temporary folder.
check_zip_names() {
  zipinfo -1 "$1" >"$work/names" 2>/dev/null || return 1
  [ -s "$work/names" ] || return 1
  while IFS= read -r name; do
    case $name in
      Offlane.app/* | __MACOSX/*) ;;
      *) return 1 ;;
    esac
    case /$name/ in
      */../* | */./*) return 1 ;;
    esac
  done <"$work/names"
  return 0
}

# Unpacks with ditto, which keeps the signature, permissions and extended
# attributes, then checks that the app is Offlane, at the version asked
# for, signed by Offlane's developer and notarized by Apple. Nothing in any
# Applications folder has been touched yet.
unpack_and_check() {
  check_zip_names "$zip" || die "the download holds files outside $APP_NAME."
  ditto -x -k "$zip" "$work/unpacked" || die "couldn't unpack the download."
  new_app=$work/unpacked/$APP_NAME
  if [ -L "$new_app" ] || [ ! -d "$new_app/Contents" ]; then
    die "the download holds no $APP_NAME."
  fi
  plist=$new_app/Contents/Info.plist
  [ "$(json_value "$plist" CFBundleIdentifier)" = "$BUNDLE_ID" ] ||
    die "the download isn't Offlane."
  [ "$(json_value "$plist" CFBundleShortVersionString)" = "$version" ] ||
    die "the app in the download isn't version $version."
  codesign --verify --deep --strict \
    -R "=anchor apple generic and identifier \"$BUNDLE_ID\" and certificate leaf[subject.OU] = \"$TEAM_ID\"" \
    "$new_app" >/dev/null 2>&1 ||
    die "the app's signature didn't check out, so it was not installed."
  spctl -a -t exec "$new_app" >/dev/null 2>&1 ||
    die "macOS didn't accept the app as notarized, so it was not installed."
  note "Signature and notarization checked."
}

# Puts the new copy in place without ever leaving the folder without one:
# the new copy is first moved next to the old one, the old one is renamed
# aside, the new one renamed into place, and only then the old one deleted.
# If the rename fails, the old one is renamed back.
swap_in() {
  if [ ! -d "$dest" ]; then
    note "Creating $dest"
    privileged mkdir -p "$dest" || die "couldn't create $dest."
  fi
  staged=$dest/.$APP_NAME.new-$$
  aside_name=$dest/$APP_NAME.old-$$
  if [ -e "$staged" ] || [ -L "$staged" ] || [ -e "$aside_name" ] || [ -L "$aside_name" ]; then
    die "$staged or $aside_name is in the way; remove it and run again."
  fi

  note "Copying the new Offlane to $staged"
  if [ "$use_sudo" = 0 ] && [ "$(device_of "$work")" = "$(device_of "$dest")" ]; then
    mv "$new_app" "$staged" || die "couldn't move the new copy to $dest."
  else
    privileged ditto "$new_app" "$staged" || die "couldn't copy the new copy to $dest."
  fi
  if [ -L "$staged" ] || [ ! -d "$staged/Contents" ]; then
    die "the copy at $staged isn't an app."
  fi

  quit_offlane "$target"

  if [ -e "$target" ]; then
    note "Moving the old copy aside to $aside_name"
    privileged mv "$target" "$aside_name" || die "couldn't move the old copy aside."
    aside=$aside_name
  fi
  note "Putting the new copy at $target"
  if privileged mv "$staged" "$target" && [ ! -L "$target" ] && [ -d "$target/Contents" ]; then
    staged=
    if [ -n "$aside" ]; then
      note "Deleting the old copy at $aside"
      privileged rm -rf "$aside" || warn "Couldn't delete the old copy at $aside; you can delete it yourself."
      aside=
    fi
  else
    if [ -n "$aside" ]; then
      # Whatever reached the app's place is the new copy, or part of it.
      if [ -e "$target" ] || [ -L "$target" ]; then
        privileged rm -rf "$target"
      fi
      if privileged mv "$aside" "$target"; then
        aside=
        die "couldn't put the new copy in place; the old copy is back at $target."
      fi
      die "couldn't put the new copy in place, and the old copy is still at $aside."
    fi
    die "couldn't put the new copy at $target."
  fi
}

install_offlane() {
  check_mac
  choose_folder
  work=$(mktemp -d "${TMPDIR:-/tmp}/offlane-install.XXXXXX") ||
    die "couldn't make a temporary folder."

  download_release
  unpack_and_check

  if [ -e "$target" ]; then
    old=$(json_value "$target/Contents/Info.plist" CFBundleShortVersionString) || old=
    say "Offlane ${old:-(unknown version)} is at $target; it will be replaced by $version."
  else
    say "Offlane $version will be installed at $target"
  fi
  other=
  for folder in "$system_apps" "$user_apps"; do
    if [ "$folder" != "$dest" ] && [ -d "$folder/$APP_NAME" ]; then
      other=$folder/$APP_NAME
    fi
  done
  confirm "Go ahead?" || die "you said no."

  swap_in

  opened=0
  if [ "$open_after" = 1 ] && [ "$uid" != 0 ]; then
    note "Opening Offlane…"
    if open "$target"; then
      opened=1
    else
      warn "Couldn't open Offlane; open it from $dest."
    fi
  fi
  success "Offlane $version is installed at $target"
  if [ -n "$other" ]; then
    say "There is another copy at $other; it was left as it is."
  fi
  # What to do next. The launcher comes with the app and is on until the
  # person turns it off; ⌥Space is its shortcut until they pick another.
  if [ "$opened" = 1 ]; then
    say "Next: Offlane is open now. Press ⌥Space to open its launcher from any app."
  elif [ "$open_after" = 1 ] && [ "$uid" = 0 ]; then
    say "Next: open Offlane from $dest as yourself (it wasn't opened as root), then press ⌥Space to open its launcher from any app."
  else
    say "Next: open Offlane from $dest, then press ⌥Space to open its launcher from any app."
  fi
}

uninstall_offlane() {
  [ "$(uname -s)" = Darwin ] || die_uninstall "this script is for macOS only."
  system_apps=${OFFLANE_INSTALL_APPLICATIONS:-/Applications}
  user_apps=$HOME/Applications
  if [ -n "$dir" ]; then
    folders=${dir%/}
  else
    folders="$system_apps
$user_apps"
  fi
  if [ "$zap" = 1 ] && [ "$assume_yes" != 1 ] && [ ! -t 0 ]; then
    die_uninstall "--zap deletes Offlane's data and settings; add --yes to do that without being asked."
  fi

  found=
  say "This removes:"
  old_ifs=$IFS
  IFS='
'
  for folder in $folders; do
    if [ -e "$folder/$APP_NAME" ] || [ -L "$folder/$APP_NAME" ]; then
      say "  $folder/$APP_NAME"
      found=1
    fi
  done
  IFS=$old_ifs
  agent=$HOME/Library/LaunchAgents/$CORE_JOB.plist
  [ -e "$agent" ] && say "  $agent"
  if [ "$zap" = 1 ]; then
    zap_paths | while IFS= read -r path; do
      full=$HOME/${path#\~/}
      if [ -e "$full" ] || [ -L "$full" ]; then
        say "  $full"
      fi
    done
  fi
  [ -n "$found" ] || say "  (no Offlane.app in $(printf '%s' "$folders" | tr '\n' ',' | sed 's/,/, /g'))"
  confirm "Go ahead?" || die_uninstall "you said no."

  IFS='
'
  apps=
  for folder in $folders; do
    [ -e "$folder/$APP_NAME" ] && [ ! -L "$folder/$APP_NAME" ] && apps="$apps$folder/$APP_NAME
"
  done
  IFS=$old_ifs
  # Each copy's processes are named by path; read the list a line at a
  # time so paths with spaces stay whole.
  set --
  while IFS= read -r app; do
    [ -n "$app" ] && set -- "$@" "$app"
  done <<EOF
$apps
EOF
  quit_offlane "$@"

  if [ "$uid" != 0 ] && [ -e "$agent" ]; then
    note "Deleting $agent"
    rm -f "$agent" || warn "Couldn't delete $agent."
  fi
  failed=
  IFS='
'
  for folder in $folders; do
    app=$folder/$APP_NAME
    if [ -e "$app" ] || [ -L "$app" ]; then
      use_sudo=0
      if [ ! -w "$folder" ] && [ "$system" = 1 ] && [ "$uid" != 0 ]; then
        use_sudo=1
      fi
      note "Deleting $app"
      if ! privileged rm -rf "$app"; then
        warn "Couldn't delete $app. If it is in /Applications, run again with --system."
        failed=1
      fi
    fi
  done
  IFS=$old_ifs
  if [ "$zap" = 1 ]; then
    zap_paths | while IFS= read -r path; do
      full=$HOME/${path#\~/}
      if [ -e "$full" ] || [ -L "$full" ]; then
        note "Deleting $full"
        rm -rf "$full" || warn "Couldn't delete $full."
      fi
    done
  fi
  [ -z "$failed" ] || die_uninstall "some copies couldn't be deleted."
  if [ -n "$found" ] && [ "$zap" = 1 ]; then
    success "Offlane is removed, with its data and settings."
  elif [ -n "$found" ]; then
    success "Offlane is removed."
  else
    say "Offlane wasn't installed."
  fi
  if [ -n "$found" ] && [ "$zap" != 1 ]; then
    note "Its data and settings were kept; --uninstall --zap also deletes them."
  fi
}

main() {
  set -u
  colour_out=0
  colour_err=0
  if [ -z "${NO_COLOR:-}" ]; then
    [ -t 1 ] && colour_out=1
    [ -t 2 ] && colour_err=1
  fi
  want_version=
  dir=
  system=0
  open_after=1
  assume_yes=0
  uninstall=0
  zap=0
  aside=
  staged=
  target=
  work=
  use_sudo=0
  while [ $# -gt 0 ]; do
    case $1 in
      --version)
        [ $# -ge 2 ] || die "--version needs a version, such as --version 1.2.3."
        want_version=$2
        shift 2
        ;;
      --version=*)
        want_version=${1#--version=}
        shift
        ;;
      --dir)
        [ $# -ge 2 ] || die "--dir needs a folder."
        dir=$2
        shift 2
        ;;
      --dir=*)
        dir=${1#--dir=}
        shift
        ;;
      --system) system=1 && shift ;;
      --no-open) open_after=0 && shift ;;
      --yes | -y) assume_yes=1 && shift ;;
      --uninstall) uninstall=1 && shift ;;
      --zap) zap=1 && shift ;;
      --help | -h)
        usage
        return 0
        ;;
      *)
        usage >&2
        die "unknown option $1."
        ;;
    esac
  done

  want_version=${want_version#v}
  if [ -n "$want_version" ] && ! is_version "$want_version"; then
    die "$want_version isn't a version, such as 1.2.3."
  fi
  if [ -n "$dir" ]; then
    [ "$system" = 0 ] || die "use --dir or --system, not both."
    case $dir in
      /*) ;;
      *) dir=$(pwd)/$dir ;;
    esac
  fi
  [ "$zap" = 0 ] || [ "$uninstall" = 1 ] || die "--zap goes with --uninstall."
  uid=$(id -u)
  if [ -z "${HOME:-}" ]; then
    # sudo can clear HOME; root's own is the only sensible one then.
    [ "$uid" = 0 ] || die "HOME isn't set."
    HOME=/var/root
  fi
  if [ "$uid" = 0 ] && [ "$system" = 0 ]; then
    die "don't run this as root. Run it as yourself; add --system to install into /Applications for everyone."
  fi
  if [ "$uid" = 0 ] && [ "$zap" = 1 ]; then
    die_uninstall "run --zap as the person whose data it is, not as root."
  fi

  # For tests only: another releases address, which may be a local folder.
  releases=${OFFLANE_INSTALL_RELEASES:-$RELEASES}
  protocols='=https'
  case $releases in
    https://*) ;;
    file://*) [ -n "${OFFLANE_INSTALL_RELEASES:-}" ] && protocols='=https,file' ;;
    *) die "the releases address must start with https://." ;;
  esac

  trap cleanup EXIT
  trap 'exit 130' INT
  trap 'exit 143' TERM HUP

  if [ "$uninstall" = 1 ]; then
    uninstall_offlane
  else
    install_offlane
  fi
}

main "$@"
