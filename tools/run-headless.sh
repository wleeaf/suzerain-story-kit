#!/bin/bash
# Runs Suzerain with no window, through Proton and gamescope's headless backend, so checks can run while the
# computer is in use. Stops when the MelonLoader log matches STOP_ON, or after TIMEOUT seconds.
#   tools/run-headless.sh [STOP_ON regex] [TIMEOUT seconds]
# Linux + Steam only. Steam must be running (the game checks ownership through it).
set -u
STOP_ON=${1:-'Load report written|story mods failed|Load report failed'}
TIMEOUT=${2:-300}
STEAM=${STEAM:-$HOME/.local/share/Steam}
GAME=${GAME:-$STEAM/steamapps/common/Suzerain}
PROTON=${PROTON:-$STEAM/steamapps/common/Proton 11.0}
RUNTIME=${RUNTIME:-$STEAM/steamapps/common/SteamLinuxRuntime_4}
LOG=$GAME/MelonLoader/Latest.log

pgrep -x steam >/dev/null || { echo "Steam is not running." >&2; exit 2; }
pgrep -x Suzerain.exe >/dev/null && { echo "Suzerain is already running." >&2; exit 2; }

# Memory: the game needs ~4.5 GB and can leak. Refuse to start without MIN_AVAIL_MB free, and run it in its own
# scope capped at MEM_MAX RAM plus SWAP_MAX swap (a RAM-only cap let one run push 15 GB into swap).
MIN_AVAIL_MB=${MIN_AVAIL_MB:-6656}
MEM_MAX=${MEM_MAX:-6G}
SWAP_MAX=${SWAP_MAX:-1G}
avail=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
[ "$avail" -ge "$MIN_AVAIL_MB" ] || { echo "Only ${avail} MB available, need ${MIN_AVAIL_MB}." >&2; exit 3; }

export STEAM_COMPAT_DATA_PATH=$STEAM/steamapps/compatdata/1207650
export STEAM_COMPAT_CLIENT_INSTALL_PATH=$STEAM
export SteamAppId=1207650 SteamGameId=1207650
export WINEDLLOVERRIDES="version=n,b"   # load MelonLoader's version.dll proxy

start=$(date +%s)
cd "$GAME"
# The scope runs the command in place, as its own process group (systemd-run calls setsid), so $! and -$! still work.
systemd-run --user --scope -q -p MemoryMax=$MEM_MAX -p MemorySwapMax=$SWAP_MAX \
  gamescope --backend headless -W 1280 -H 720 -- \
  "$RUNTIME/_v2-entry-point" --verb=waitforexitandrun -- "$PROTON/proton" waitforexitandrun ./Suzerain.exe \
  >/tmp/suzerain-headless.out 2>&1 &
pid=$!
echo "started (gamescope pid $pid)"

result=timeout
while kill -0 $pid 2>/dev/null; do
  if [ -f "$LOG" ] && [ $(stat -c %Y "$LOG") -ge $start ] && grep -qE "$STOP_ON" "$LOG"; then result=matched; break; fi
  [ $(( $(date +%s) - start )) -ge $TIMEOUT ] && break
  sleep 3
done
kill -0 $pid 2>/dev/null || result="exited:$result"

# Stop the whole session: gamescope's process group, then any Wine leftovers of this prefix.
kill -TERM -- -$pid 2>/dev/null; sleep 5; kill -KILL -- -$pid 2>/dev/null
for p in $(pgrep -x Suzerain.exe); do kill -KILL $p; done
WINEPREFIX=$STEAM_COMPAT_DATA_PATH/pfx "$PROTON/files/bin/wineserver" -k 2>/dev/null
echo "result: $result after $(( $(date +%s) - start ))s; log: $LOG"
