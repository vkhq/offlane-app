#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Shows the Keychain that Offlane will use on a Mac that runs the install
# tests, so that a launcher the core turns away for its proof explains
# itself. The tests run it; it is not for a Mac someone uses.
#
#   prepare-keychain.sh state
#   prepare-keychain.sh items
#
# Offlane keeps two secrets with the Keychain, both in the person's
# default keychain, which is the login keychain unless they chose another:
# the key that seals the app's secret (an item named "Offlane Safe
# Storage", made by the core and opened by the app, which is the same
# signed program), and the launcher's secret (service
# app.offlane.launcher-secret, account launcher), which the core makes to
# trust itself and the native launcher. Neither can be made or read while
# that keychain is locked, missing, or not in the search list.
#
# "state" prints which keychains are searched, which is the default, which
# is the login keychain, and that one's settings, which also tells whether
# it is locked. It is for before Offlane is opened.
#
# "items" prints the two items' attributes (names, dates, which keychain
# holds them), or that there are none. It is for after a failure. It never
# asks for an item's secret, so nothing secret can be printed and no
# dialog is shown.

set -u

# The longest one question to the Keychain is waited for. On a Mac with a
# screen a locked keychain may ask for its password in a dialog, which
# nothing here answers.
ANSWER_WITHIN=15
SAFE_STORAGE_SERVICE='Offlane Safe Storage'
LAUNCHER_SERVICE='app.offlane.launcher-secret'
LAUNCHER_ACCOUNT='launcher'

mode=${1:-}

say() { printf '%s\n' "$*"; }

# Runs a command, ending it if it hasn't answered in time. Answers with
# the command's own code, or 124 when it was ended.
within() {
  local seconds=$1 pid watcher code
  shift
  "$@" &
  pid=$!
  # Nothing of the watcher's is waited for by whatever reads this output.
  (
    sleep "$seconds"
    kill -TERM "$pid" 2>/dev/null
  ) >/dev/null 2>&1 &
  watcher=$!
  wait "$pid"
  code=$?
  if kill -TERM "$watcher" 2>/dev/null; then
    wait "$watcher" 2>/dev/null
  else
    code=124
  fi
  return "$code"
}

# Runs security with these arguments and prints what it said, and its code
# when it failed.
show() {
  local code
  say "\$ security $*"
  within "$ANSWER_WITHIN" security "$@" 2>&1
  code=$?
  case $code in
    0) ;;
    124) say "(no answer in $ANSWER_WITHIN s: ended)" ;;
    *) say "(failed: $code)" ;;
  esac
  return "$code"
}

# The path in security's answer to "which keychain": it is in quotes.
path_in() {
  sed -n 's/^[[:space:]]*"\(.*\)"[[:space:]]*$/\1/p' | head -n 1
}

login_keychain() {
  within "$ANSWER_WITHIN" security login-keychain 2>/dev/null | path_in
}

show_state() {
  local login
  say "--- The keychains searched for this user"
  show list-keychains -d user
  say "--- The default keychain, where Offlane's items are made"
  show default-keychain -d user
  say "--- The login keychain"
  show login-keychain
  login=$(login_keychain)
  if [ -z "$login" ]; then
    say "(security named no login keychain)"
    return 0
  fi
  if [ -e "$login" ]; then
    ls -l "$login"
  else
    say "(there is no file at $login)"
  fi
  say "--- Its settings; a locked keychain answers with an error instead"
  show show-keychain-info "$login"
  return 0
}

# One item's attributes. Never with -g or -w, which would ask for the
# secret itself.
show_item() {
  local what=$1 code
  shift
  say "--- $what"
  show find-generic-password "$@"
  code=$?
  if [ "$code" = 44 ]; then say "(there is no such item)"; fi
  return 0
}

[ "$(uname -s)" = Darwin ] || {
  say "This is for macOS only." >&2
  exit 1
}

case $mode in
  state)
    show_state
    ;;
  items)
    show_item "The launcher's secret, which the core makes for itself and the native launcher" \
      -s "$LAUNCHER_SERVICE" -a "$LAUNCHER_ACCOUNT"
    show_item "The key that seals the app's secret" -s "$SAFE_STORAGE_SERVICE"
    ;;
  *)
    say "Usage: prepare-keychain.sh state|items" >&2
    exit 2
    ;;
esac
