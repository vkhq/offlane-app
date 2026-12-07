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
# A connection alone proves too little: a hello the core turns away has a
# socket for a moment too. So the core's log is read as well, from where
# it ended before Offlane was opened: any line it gains saying a hello
# "was refused" fails the check, and is printed. One refusal is expected
# and let through, and printed too: on a Mac where the core has not yet
# made the app's secret (no core/app-secret in the data folder), the app's
# first hello can't carry a proof, the core makes the secret as it turns
# that hello away, and the app's next one is let in. That is one line,
# from the app's own process, for want of a proof, and nothing more.
#
# Offlane's core is a process of the app's own program, so while it runs
# macOS takes Offlane as open already, and a plain "open" of the app starts
# nothing: it only brings the "running" one forward, and that is the core.
# The core is left running here, as it is when a person quits the app, so
# the app is opened as a new process (open -n) whenever no process of its
# own runs, as the core itself does when it opens the app at login. The
# app's process is then waited for, so that "nothing started" is told
# apart from "started, and the launcher didn't connect".
#
# What this can't see: that the panel opens on its hotkey, which needs a
# person. And nothing here answers a dialog, so an install whose first
# open asks a question (a download macOS still holds in quarantine does)
# never starts, and this fails saying so.

set -u

CONNECT_WAIT=60
START_WAIT=30
HOLD=10
LAUNCHER_NAME='Offlane Launcher'

mode=${1:-}
app=${2:-/Applications/Offlane.app}
app=${app%/}

data="$HOME/Library/Application Support/Offlane"
sock="$data/run/core.sock"
kind_file="$data/launcher-kind"
core_log="$HOME/Library/Logs/Offlane/core.log"
app_secret="$data/core/app-secret"
# What the app writes as it runs, which it keeps nowhere itself: kept here
# when this check is what starts it.
app_log="${RUNNER_TEMP:-${TMPDIR:-/tmp}}/offlane-check-launcher-app.log"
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

# The size of the core's log in bytes; 0 while there is none.
log_size() {
  local size=
  if [ -f "$core_log" ]; then
    size=$(wc -c <"$core_log" | tr -d '[:space:]')
  fi
  say "${size:-0}"
}

# Where the core's log ended before Offlane was opened, whether the app's
# secret was there then, and the app's own processes seen since.
log_mark=0
secret_before=no
app_seen=

mark_log() {
  log_mark=$(log_size)
  if [ -e "$app_secret" ]; then secret_before=yes; else secret_before=no; fi
  app_seen=
}

# Remembers the app's own processes, so a line of the log naming one that
# has gone since is still known to be the app's.
note_app() {
  local pid
  for pid in $(app_pids); do
    case " $app_seen " in
      *" $pid "*) ;;
      *) app_seen="$app_seen $pid" ;;
    esac
  done
}

# What the core's log gained since the mark. A log smaller than it was has
# been started afresh, so all of it is new.
new_log() {
  [ -f "$core_log" ] || return 0
  if [ "$(log_size)" -lt "$log_mark" ]; then
    cat "$core_log"
  else
    tail -c "+$((log_mark + 1))" "$core_log"
  fi
}

# The hellos the core refused since the mark, a line each.
refusals() {
  new_log | grep 'was refused' || true
}

# The one refusal a first start is allowed, if it is among them: the first
# for want of a proof, from the app's own process, and only when the app's
# secret wasn't there before Offlane was opened.
expected_refusal() {
  [ "$secret_before" = no ] || return 0
  refusals | awk -v pids=" $app_seen " '
    /A hello from pid [0-9]+ was refused: proof\.$/ {
      pid = $0
      sub(/^.*A hello from pid /, "", pid)
      sub(/ was refused: proof\.$/, "", pid)
      if (index(pids, " " pid " ") > 0) { print; exit }
    }'
}

# The refusals that fail the check: all of them but the expected one.
bad_refusals() {
  local expected
  expected=$(expected_refusal)
  refusals | awk -v expected="$expected" '
    expected != "" && $0 == expected && !skipped { skipped = 1; next }
    { print }'
}

# What helps to see why it failed: the processes, their sockets, the
# core's launchd job, the refusals, and the ends of the core's log and
# the app's.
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
  say "--- The app's secret before Offlane was opened: $secret_before ($app_secret)"
  say "--- Hellos the core refused since Offlane was opened"
  refusals | grep . || say "(none)"
  say "--- The end of $core_log"
  tail -n 40 "$core_log" 2>/dev/null || say "(no log)"
  say "--- The end of what the app wrote ($app_log)"
  if [ -s "$app_log" ]; then
    tail -n 40 "$app_log"
  else
    say "(nothing: the app keeps no log of its own, and wrote nothing here)"
  fi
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

# Fails if the core's log has gained a refusal that isn't the expected one.
check_refusals() {
  local bad
  note_app
  bad=$(bad_refusals)
  [ -n "$bad" ] || return 0
  say "The core refused a hello after Offlane was opened:"
  say "$bad"
  fail "The core's log ($core_log) gained a refused hello after Offlane was opened."
}

# The connections in $1 that are still among those in $2, a line each.
still_there() {
  local line
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    case "
$2
" in
      *"
$line
"*) say "$line" ;;
    esac
  done <<LINES
$1
LINES
}

# Waits for the launcher's connection, then watches that it stays, and
# that the core refuses no hello meanwhile.
check_connected() {
  local kind=$1 what links held start again expected
  if [ "$kind" = native ]; then
    what="The native launcher"
  else
    what="The app, which draws its own launcher,"
  fi

  # The connection of a first start's refused hello may be the one seen
  # first: when it goes, the next is waited for, once.
  again=yes
  start=$SECONDS
  while :; do
    while :; do
      check_refusals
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
      check_refusals
      # shellcheck disable=SC2046
      held=$(still_there "$held" "$(links_of $(holders "$kind"))")
      [ -n "$held" ] || break
    done
    [ -n "$held" ] && break
    if [ "$again" = yes ] && [ -n "$(expected_refusal)" ]; then
      again=no
      say "That was the connection of the first start's refused hello; waiting for the next."
      start=$SECONDS
      continue
    fi
    fail "$what connected to the core, but the connection was closed within $HOLD s."
  done
  say "Still connected after $HOLD s:"
  say "$held"

  # The log is read once more, in case the core wrote a refusal down late.
  sleep 1
  check_refusals
  expected=$(expected_refusal)
  if [ -n "$expected" ]; then
    say "One hello was refused, as on any first start: the core had no secret for the app yet ($app_secret), made it, and let the app's next hello in:"
    say "$expected"
  else
    say "The core refused no hello."
  fi
}

# Opens Offlane, noting first where the core's log ends, and waits for the
# app's own process. With none running it is opened as a new process: the
# core alone makes macOS take Offlane as open, and open would start nothing.
# With one running, open is left to bring that one forward, as for a person.
# What the app writes is kept in a file, where this macOS's open can do that.
open_app() {
  local start
  mark_log
  : >"$app_log" 2>/dev/null || true
  if [ -n "$(app_pids)" ]; then
    say "Offlane's own process runs already: $(app_pids | tr '\n' ' ')"
    open -g "$app" || fail "Offlane couldn't be opened."
  else
    open -n -g --stdout "$app_log" --stderr "$app_log" "$app" 2>/dev/null ||
      open -n -g "$app" || fail "Offlane couldn't be opened."
  fi
  start=$SECONDS
  while [ -z "$(app_pids)" ]; do
    if [ $((SECONDS - start)) -ge "$START_WAIT" ]; then
      fail "Offlane was opened, but no process of the app's own started within $START_WAIT s."
    fi
    sleep 1
  done
  note_app
  say "Offlane's own process: $(app_pids | tr '\n' ' ')"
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
