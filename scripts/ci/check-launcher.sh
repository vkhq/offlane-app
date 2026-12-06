#!/bin/bash
# SPDX-License-Identifier: GPL-3.0-or-later
# Checks, on a Mac where Offlane was just installed, that its launcher is
# connected to the core. The install tests run it; it changes which
# launcher is chosen, so it isn't for a Mac someone uses.
#
#   check-launcher.sh default [/Applications/Offlane.app]
#   check-launcher.sh native  [/Applications/Offlane.app]
#
# "default" opens Offlane as installed and checks the launcher that a new
# install uses. That is the app's own (Classic) unless the choice file says
# native: it is drawn by the app's process and talks to the core on the
# app's connection, so the proof is that connection.
#
# "native" chooses the native launcher the way Settings › Launcher keeps
# the choice (the word "native" in the file launcher-kind in Offlane's data
# folder, which the app reads as it starts), starts the app again, and
# checks the native launcher's own connection.
#
# The proof, either way: the process has a Unix socket whose peer is a
# socket of the core's on core.sock, as lsof shows it (the launcher's
# socket is named "->" and the peer's address; a socket of the core's
# carries that address and core.sock's path). It has to come within 60 s
# and then stay for 10 s, since a core that doesn't trust a launcher lets
# it connect and then closes the connection.
#
# What this can't see: that the panel opens on its hotkey, which needs a
# person. And nothing here answers a dialog, so an install whose first
# open asks a question (a download macOS still holds in quarantine does)
# never starts, and this fails saying so.

set -u

CONNECT_WAIT=60
HOLD=10
LAUNCHER_NAME='Offlane Launcher'

mode=${1:-}
app=${2:-/Applications/Offlane.app}
app=${app%/}

data="$HOME/Library/Application Support/Offlane"
sock="$data/run/core.sock"
kind_file="$data/launcher-kind"
core_log="$HOME/Library/Logs/Offlane/core.log"
app_program="$app/Contents/MacOS/Offlane"
launcher_bundle="$app/Contents/Library/LoginItems/$LAUNCHER_NAME.app"
launcher_program="$launcher_bundle/Contents/MacOS/$LAUNCHER_NAME"
uid=$(id -u)

say() { printf '%s\n' "$*"; }

# Escapes a path for pgrep, which reads a regular expression.
as_pattern() {
  printf '%s' "$1" | sed 's/[][\.*^$+?(){}|]/\\&/g'
}

# This person's processes running exactly this program, one id a line.
pids_of() {
  pgrep -U "$uid" -f "^$(as_pattern "$1")( |\$)" 2>/dev/null || true
}

# The app's own process: the same program also runs the core, started
# with --core, which is left out.
app_pids() {
  local pid
  for pid in $(pids_of "$app_program"); do
    case " $(ps -o command= -p "$pid" 2>/dev/null) " in
      *' --core '*) ;;
      *) say "$pid" ;;
    esac
  done
}

launcher_pids() {
  pids_of "$launcher_program"
}

# Every Unix socket of this person's processes, a line each: the process,
# the socket's address, and its name (a path, or "->" and its peer's
# address). lsof writes a space in a name as \x20 in some versions.
all_sockets() {
  lsof -n -P -a -U -u "$uid" -F pdn 2>/dev/null | awk '
    function out() { if (file) print pid "\t" dev "\t" name }
    /^p/ { out(); pid = substr($0, 2); file = 0; next }
    /^f/ { out(); file = 1; dev = ""; name = ""; next }
    /^d/ { dev = substr($0, 2); next }
    /^n/ { name = substr($0, 2); gsub(/\\x20/, " ", name); next }
    END { out() }'
}

# The connections to the core of the processes given, a line each:
# "<process> <its socket> -> <the core's socket> (core <process>)". A
# connection counts when its peer is another process's socket named
# core.sock's path, which only the process listening there has.
links_of() {
  all_sockets | awk -F '\t' -v wanted=" $* " -v sock="$sock" '
    { pid[NR] = $1; dev[NR] = $2; name[NR] = $3 }
    END {
      for (i = 1; i <= NR; i++) if (name[i] == sock) core[dev[i]] = pid[i]
      for (i = 1; i <= NR; i++) {
        if (index(wanted, " " pid[i] " ") == 0) continue
        if (substr(name[i], 1, 2) != "->") continue
        peer = substr(name[i], 3)
        if (peer in core && core[peer] != pid[i])
          print pid[i] " " dev[i] " -> " peer " (core " core[peer] ")"
      }
    }'
}

# What helps to see why it failed: the processes, their sockets, the
# core's launchd job and the end of the core's log.
show_state() {
  say "--- Offlane's processes"
  # The bracket keeps grep from finding itself.
  # shellcheck disable=SC2009 # pgrep doesn't show whose each one is.
  ps -axo pid,user,command | grep '[O]fflane' || say "(none)"
  say "--- Their Unix sockets (process, address, name)"
  local pid
  for pid in $(pgrep -U "$uid" -f 'Offlane' 2>/dev/null || true); do
    all_sockets | awk -F '\t' -v pid="$pid" '$1 == pid'
  done
  say "--- The core's launchd job"
  launchctl print "gui/$uid/app.offlane.desktop.core" 2>&1 | head -20
  say "--- The choice of launcher: $(cat "$kind_file" 2>/dev/null || say '(no file: the default)')"
  say "--- Quarantine on the app: $(xattr -p com.apple.quarantine "$app" 2>/dev/null || say none)"
  say "--- The end of $core_log"
  tail -n 40 "$core_log" 2>/dev/null || say "(no log)"
}

fail() {
  say "FAILED: $*" >&2
  if [ -n "${GITHUB_ACTIONS:-}" ]; then say "::error::$*"; fi
  show_state
  exit 1
}

# The launcher a start of the app uses, by the app's own rule: the native
# one only when the file says exactly that and this copy has it.
kind_in_use() {
  local text
  text=$(head -c 32 "$kind_file" 2>/dev/null | tr -d '[:space:]')
  if [ "$text" = native ] && [ -d "$launcher_bundle" ] && [ ! -L "$kind_file" ]; then
    say native
  else
    say classic
  fi
}

# The processes that should hold the connection for this kind of launcher.
holders() {
  if [ "$1" = native ]; then launcher_pids; else app_pids; fi
}

# Waits for the launcher's connection, then watches that it stays.
check_connected() {
  local kind=$1 what links held kept line start
  if [ "$kind" = native ]; then
    what="The native launcher"
  else
    what="The app, which draws its own launcher,"
  fi

  links=
  start=$SECONDS
  while :; do
    # shellcheck disable=SC2046 # One argument for each process.
    links=$(links_of $(holders "$kind"))
    [ -n "$links" ] && break
    if [ $((SECONDS - start)) -ge "$CONNECT_WAIT" ]; then
      if [ -z "$(holders "$kind")" ]; then
        fail "$what isn't running $CONNECT_WAIT s after Offlane was opened."
      fi
      fail "$what runs, but has no connection to the core's socket ($sock) after $CONNECT_WAIT s."
    fi
    sleep 1
  done
  say "$what is connected to the core after $((SECONDS - start)) s:"
  say "$links"

  # At least one of the connections seen first has to be there at every
  # look: one that is closed and made again is a launcher being refused.
  held=$links
  start=$SECONDS
  while [ $((SECONDS - start)) -lt "$HOLD" ]; do
    sleep 1
    # shellcheck disable=SC2046
    links=$(links_of $(holders "$kind"))
    kept=
    while IFS= read -r line; do
      [ -n "$line" ] || continue
      case "
$links
" in
        *"
$line
"*) kept="$kept$line
" ;;
      esac
    done <<EOF
$held
EOF
    held=${kept%
}
    if [ -z "$held" ]; then
      fail "$what connected to the core, but the connection was closed within $HOLD s."
    fi
  done
  say "Still connected after $HOLD s:"
  say "$held"
}

open_app() {
  open -g "$app" || fail "Offlane couldn't be opened."
}

# Ends the app's own process, so the next start reads the choice again.
# The core is left running, as it is when a person quits the app.
stop_app() {
  local pids pid tries
  pids=$(app_pids)
  [ -n "$pids" ] || return 0
  for pid in $pids; do kill -TERM "$pid" 2>/dev/null || true; done
  tries=0
  while [ -n "$(app_pids)" ]; do
    tries=$((tries + 1))
    if [ "$tries" -gt 10 ]; then
      for pid in $(app_pids); do kill -KILL "$pid" 2>/dev/null || true; done
      sleep 1
      break
    fi
    sleep 1
  done
  [ -z "$(app_pids)" ] || fail "Offlane's own process couldn't be stopped."
}

[ "$(uname -s)" = Darwin ] || {
  say "This check is for macOS only." >&2
  exit 1
}
[ -x "$app_program" ] || {
  say "There is no Offlane at $app." >&2
  exit 1
}

case $mode in
  default)
    kind=$(kind_in_use)
    say "A start of this install uses the $kind launcher."
    open_app
    check_connected "$kind"
    ;;
  native)
    [ -d "$launcher_bundle" ] ||
      fail "This copy of Offlane has no native launcher at $launcher_bundle."
    [ -d "$data" ] ||
      fail "Offlane has no data folder yet ($data): open it once first."
    stop_app
    # The file as the app writes it: the one word, for this person alone.
    rm -f "$kind_file"
    (umask 077 && printf native >"$kind_file") ||
      fail "The choice of launcher couldn't be written to $kind_file."
    say "Chose the native launcher in $kind_file."
    open_app
    check_connected native
    ;;
  *)
    say "Usage: check-launcher.sh default|native [path to Offlane.app]" >&2
    exit 2
    ;;
esac
say "PASSED: the launcher is connected to the core."
