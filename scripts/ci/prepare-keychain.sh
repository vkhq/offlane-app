#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Shows the Keychain that Offlane will use on a Mac that runs the install
# tests, so that a launcher the core turns away for its proof explains
# itself, and makes one Offlane can use where the Mac has none. The tests
# run it; it is not for a Mac someone uses.
#
#   prepare-keychain.sh prepare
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
# "prepare" prints the state, and changes something only where Offlane
# couldn't keep its secrets: when the default keychain is missing, locked,
# or not among those searched, as on a Mac nobody logged in to at its
# screen. Then the login keychain is made the default if it can be used;
# if not, a new keychain is made with a random password that is kept
# nowhere, unlocked, set never to lock by itself, and made the login and
# default keychain, first among those searched. A default keychain that
# works is left exactly as it is. It does this only in a test run (CI is
# set), never on a Mac someone uses, and never touches Offlane's proof:
# the core checks it just the same.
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
# The keychain made when the Mac has none that can be used.
MADE_KEYCHAIN="$HOME/Library/Keychains/offlane-install-test.keychain-db"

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

default_keychain() {
  within "$ANSWER_WITHIN" security default-keychain -d user 2>/dev/null | path_in
}

# The keychains searched for this user, a path a line.
searched_keychains() {
  within "$ANSWER_WITHIN" security list-keychains -d user 2>/dev/null |
    sed -n 's/^[[:space:]]*"\(.*\)"[[:space:]]*$/\1/p'
}

is_searched() {
  searched_keychains | grep -Fxq "$1"
}

# Whether a keychain is there and unlocked: its settings can only be read
# then. One that would ask for its password gives no answer, and is ended.
is_usable() {
  [ -n "$1" ] && [ -f "$1" ] &&
    within "$ANSWER_WITHIN" security show-keychain-info "$1" >/dev/null 2>&1
}

# Runs security quietly, since its arguments may hold the new keychain's
# password; says only that it failed.
quietly() {
  local what=$1
  shift
  within "$ANSWER_WITHIN" security "$@" >/dev/null 2>&1 || {
    say "Failed: $what."
    return 1
  }
}

# Puts a keychain first among those searched, keeping the others.
search_first() {
  local first=$1 line
  local -a list
  list=("$first")
  while IFS= read -r line; do
    if [ -n "$line" ] && [ "$line" != "$first" ]; then list+=("$line"); fi
  done <<LINES
$(searched_keychains)
LINES
  quietly "putting $first among the keychains searched" \
    list-keychains -d user -s "${list[@]}"
}

# Makes a keychain of the tests' own, unlocked and never locking by
# itself, and makes it the login and default keychain.
make_keychain() {
  local password
  password=$(openssl rand -hex 24) || return 1
  [ ${#password} -eq 48 ] || return 1
  if [ -n "${GITHUB_ACTIONS:-}" ]; then say "::add-mask::$password"; fi
  # One left by an earlier run has a password nobody knows.
  if [ -e "$MADE_KEYCHAIN" ]; then
    within "$ANSWER_WITHIN" security delete-keychain "$MADE_KEYCHAIN" >/dev/null 2>&1
    rm -f "$MADE_KEYCHAIN"
  fi
  mkdir -p "$(dirname "$MADE_KEYCHAIN")" || return 1
  quietly "making a keychain" create-keychain -p "$password" "$MADE_KEYCHAIN" || return 1
  # No -l and no -t: it locks neither on sleep nor after a time.
  quietly "turning off its locking" set-keychain-settings "$MADE_KEYCHAIN" || return 1
  quietly "unlocking it" unlock-keychain -p "$password" "$MADE_KEYCHAIN" || return 1
  search_first "$MADE_KEYCHAIN" || return 1
  quietly "making it the login keychain" login-keychain -d user -s "$MADE_KEYCHAIN" || return 1
  quietly "making it the default keychain" default-keychain -d user -s "$MADE_KEYCHAIN" || return 1
  say "Made $MADE_KEYCHAIN, unlocked and never locking by itself, the login and default keychain."
}

# Leaves a default keychain Offlane can use: the one there if it works,
# else the login keychain, else a new one.
prepare() {
  local default login
  show_state
  default=$(default_keychain)
  login=$(login_keychain)
  say "--- What is done about it"
  if is_usable "$default" && is_searched "$default"; then
    say "Nothing: the default keychain ($default) is there, unlocked and searched."
    return 0
  fi
  if [ -z "${CI:-}" ]; then
    say "The default keychain (${default:-none}) is missing, locked or not searched, but this isn't a test run (CI isn't set), so nothing is changed." >&2
    return 1
  fi
  say "The default keychain (${default:-none}) is missing, locked or not searched."
  if is_usable "$login"; then
    if search_first "$login" &&
      quietly "making the login keychain the default" default-keychain -d user -s "$login"; then
      say "Made the login keychain ($login) the default, first among those searched."
    else
      return 1
    fi
  else
    say "The login keychain (${login:-none}) is missing or locked too."
    make_keychain || return 1
  fi
  say "--- The Keychain now"
  show_state
  default=$(default_keychain)
  is_usable "$default" && is_searched "$default"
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
  prepare)
    # Without a keychain the launcher's check fails and says why itself, so
    # this only warns: the steps after still run and show what they find.
    prepare || {
      say "No keychain Offlane can use could be prepared." >&2
      if [ -n "${GITHUB_ACTIONS:-}" ]; then
        say "::warning::No keychain Offlane can use could be prepared: its launcher's proof will be refused."
      fi
    }
    ;;
  state)
    show_state
    ;;
  items)
    show_item "The launcher's secret, which the core makes for itself and the native launcher" \
      -s "$LAUNCHER_SERVICE" -a "$LAUNCHER_ACCOUNT"
    show_item "The key that seals the app's secret" -s "$SAFE_STORAGE_SERVICE"
    ;;
  *)
    say "Usage: prepare-keychain.sh prepare|state|items" >&2
    exit 2
    ;;
esac
