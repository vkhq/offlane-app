#!/bin/bash
# @offlane.title Stop Offlane Dev App
# @offlane.mode compact
#
# Stops every dev-app process started from this checkout: electron-forge,
# its type-check workers, the dev server and Electron itself, including runs
# paused with Ctrl+Z (they ignore a plain kill, so this uses -9) and workers
# left behind by a forge that already quit. `npm start` runs it first, so a
# run left over from before can't hold the dev server's port.
set -u

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"
PORTS=("${FORGE_PORT:-3000}" 9000)

# This script's own parents (npm, a shell) are never stopped.
ancestors=" $$ "
pid=$$
while [ "$pid" -gt 1 ] 2>/dev/null; do
  pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
  [ -n "$pid" ] || break
  ancestors+="$pid "
done

pids=()
while read -r pid command; do
  [[ "$ancestors" == *" $pid "* ]] && continue
  case "$command" in
    *"$ROOT/node_modules/"*) pids+=("$pid") ;;
  esac
done < <(ps -axo pid=,command=)

# Whatever from this checkout still holds a dev port.
for port in "${PORTS[@]}"; do
  for pid in $(lsof -tnP -iTCP:"$port" -sTCP:LISTEN 2>/dev/null); do
    cwd=$(lsof -a -p "$pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')
    [ "$cwd" = "$ROOT" ] && pids+=("$pid")
  done
done

if [ "${#pids[@]}" -gt 0 ]; then
  kill -9 $(printf '%s\n' "${pids[@]}" | sort -un) 2>/dev/null
  sleep 0.5
fi

busy=()
for port in "${PORTS[@]}"; do
  if lsof -tnP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    busy+=("$port")
  fi
done

stopped=$(printf '%s\n' "${pids[@]+"${pids[@]}"}" | sort -u | grep -c .)
if [ "${#busy[@]}" -gt 0 ]; then
  echo "Stopped $stopped process(es), but port ${busy[*]} is held by another app."
  exit 1
fi
if [ "$stopped" -gt 0 ]; then
  echo "Stopped $stopped leftover Offlane dev process(es)."
else
  echo "No Offlane dev app was running."
fi
