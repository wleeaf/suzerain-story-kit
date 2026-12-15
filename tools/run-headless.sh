#!/bin/bash
# Runs Suzerain with no window, through Proton and gamescope's headless backend, so checks can run while the
# computer is in use. Stops when KitLoader.log (in the game folder) matches STOP_ON, or after TIMEOUT seconds.
#   tools/run-headless.sh [STOP_ON regex] [TIMEOUT seconds]
# Linux + Steam only. Steam must be running (the game checks ownership through it). The game folder must be on
# KitLoader (the Suzerain Story Kit): its version.dll and KitLoader/Mods/ModKit.Runtime.dll.
#
# Saves: the game keeps one turn save per turn of a campaign, so a run that plays into a turn replaces that turn's
# save. Before the game starts, every save file is copied to a snapshot (SNAPSHOTS/<time>/, a reflink copy where the
# file system has them); when the run ends, however it ends, the saves are put back as they were, and the saves the
# run made or changed are kept in the snapshot's made/ folder. KEEP_SAVES=1 leaves the run's saves in place (the
# snapshot is still taken). The newest KEEP_SNAPSHOTS snapshots are kept.
set -u
STOP_ON=${1:-'Load report written|story mods failed|Load report failed|starts without mods|continues without mods'}
TIMEOUT=${2:-300}
STEAM=${STEAM:-$HOME/.local/share/Steam}
GAME=${GAME:-$STEAM/steamapps/common/Suzerain}
PROTON=${PROTON:-$STEAM/steamapps/common/Proton 11.0}
RUNTIME=${RUNTIME:-$STEAM/steamapps/common/SteamLinuxRuntime_4}
LOG=$GAME/KitLoader.log
SAVES=${SAVES:-$STEAM/steamapps/compatdata/1207650/pfx/drive_c/users/steamuser/AppData/LocalLow/Torpor Games/Suzerain}
SNAPSHOTS=${SNAPSHOTS:-$HOME/.local/share/modkit/save-snapshots}
KEEP_SNAPSHOTS=${KEEP_SNAPSHOTS:-10}
KEEP_SAVES=${KEEP_SAVES:-0}

pgrep -x steam >/dev/null || { echo "Steam is not running." >&2; exit 2; }
pgrep -x Suzerain.exe >/dev/null && { echo "Suzerain is already running." >&2; exit 2; }
# KitLoader's version.dll says so in its version resource (UTF-16 "KitLoader").
if ! { [ -f "$GAME/version.dll" ] && LC_ALL=C grep -qaP 'K\x00i\x00t\x00L\x00o\x00a\x00d\x00e\x00r\x00' "$GAME/version.dll"; }; then
  echo "The game folder is not on KitLoader: $GAME/version.dll is $([ -f "$GAME/version.dll" ] && echo "another loader's" || echo missing)." >&2
  echo "Install the Suzerain Story Kit (version.dll and the KitLoader folder; remove any other loader first). Only KitLoader is supported." >&2
  exit 2
fi
[ -f "$GAME/KitLoader/Mods/ModKit.Runtime.dll" ] \
  || { echo "No ModKit Runtime in $GAME/KitLoader/Mods: install the Suzerain Story Kit, or build it (cd runtime && dotnet build -c Release -t:Deploy)." >&2; exit 2; }

# Memory: the game needs ~4.5 GB and can leak. Refuse to start without MIN_AVAIL_MB free, run it in its own scope
# capped at MEM_MAX RAM plus SWAP_MAX swap (a RAM-only cap let one run push 15 GB into swap), and stop it if the
# machine drops below STOP_AVAIL_MB while it runs (other work on the machine matters more than the run).
MIN_AVAIL_MB=${MIN_AVAIL_MB:-8192}
STOP_AVAIL_MB=${STOP_AVAIL_MB:-1536}
MEM_MAX=${MEM_MAX:-6G}
SWAP_MAX=${SWAP_MAX:-1G}
avail=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
[ "$avail" -ge "$MIN_AVAIL_MB" ] || { echo "Only ${avail} MB available, need ${MIN_AVAIL_MB}." >&2; exit 3; }

# The game's save files: turn saves, autosaves, manual and final saves, the active save.
save_files() { find "$1" -maxdepth 1 -type f \( -iname '*save_*.json' -o -name 'Active_*.json' \) -printf '%f\n' 2>/dev/null | sort; }
snap=
if [ -d "$SAVES" ]; then
  snap=$SNAPSHOTS/$(date +%Y%m%d-%H%M%S)
  mkdir -p "$snap/saves" "$snap/made"
  save_files "$SAVES" | while read -r f; do cp -p --reflink=auto "$SAVES/$f" "$snap/saves/$f"; done
  echo "saves: snapshot of $(ls "$snap/saves" | wc -l) files in $snap"
  ls -1d "$SNAPSHOTS"/*/ 2>/dev/null | head -n -"$KEEP_SNAPSHOTS" | while read -r d; do rm -rf "$d"; done
fi
restored=
restore_saves() {
  [ -n "$snap" ] && [ -z "$restored" ] || return 0
  restored=1
  local f n=0 c=0
  # what the run made or changed, kept aside
  for f in $(save_files "$SAVES"); do
    if [ ! -f "$snap/saves/$f" ]; then cp -p --reflink=auto "$SAVES/$f" "$snap/made/$f"; n=$((n+1))
    elif ! cmp -s "$SAVES/$f" "$snap/saves/$f"; then cp -p --reflink=auto "$SAVES/$f" "$snap/made/$f"; c=$((c+1)); fi
  done
  if [ "$KEEP_SAVES" = 1 ]; then echo "saves: the run's $n new and $c changed saves left in place (also in $snap/made)"; return 0; fi
  for f in $(save_files "$SAVES"); do [ -f "$snap/saves/$f" ] || rm -f "$SAVES/$f"; done
  for f in $(save_files "$snap/saves"); do cmp -s "$SAVES/$f" "$snap/saves/$f" || cp -p --reflink=auto "$snap/saves/$f" "$SAVES/$f"; done
  echo "saves: put back as before the run; the run's $n new and $c changed saves are in $snap/made"
}

export STEAM_COMPAT_DATA_PATH=$STEAM/steamapps/compatdata/1207650
export STEAM_COMPAT_CLIENT_INSTALL_PATH=$STEAM
export SteamAppId=1207650 SteamGameId=1207650
export WINEDLLOVERRIDES="version=n,b"   # load KitLoader's version.dll proxy

start=$(date +%s)
cd "$GAME"
# The scope runs the command in place, as its own process group (systemd-run calls setsid), so $! and -$! still work.
systemd-run --user --scope -q -p MemoryMax=$MEM_MAX -p MemorySwapMax=$SWAP_MAX \
  gamescope --backend headless -W 1280 -H 720 -- \
  "$RUNTIME/_v2-entry-point" --verb=waitforexitandrun -- "$PROTON/proton" waitforexitandrun ./Suzerain.exe \
  >/tmp/suzerain-headless.out 2>&1 &
pid=$!
sleep 1
# The run's cgroup (the scope): only processes in it are this run's. A game the player starts meanwhile is never touched.
cg=$(cat /proc/$pid/cgroup 2>/dev/null)
echo "started (gamescope pid $pid)"
stop_game() {
  kill -TERM -- -$pid 2>/dev/null; sleep 5; kill -KILL -- -$pid 2>/dev/null
  local p other=0
  for p in $(pgrep -x Suzerain.exe); do
    case "$(cat /proc/$p/cgroup 2>/dev/null)" in "${cg:-none}"*) kill -KILL $p ;; *) other=1 ;; esac
  done
  # wineserver -k ends every Wine process of the prefix: only when no other game runs in it.
  [ $other = 0 ] && WINEPREFIX=$STEAM_COMPAT_DATA_PATH/pfx "$PROTON/files/bin/wineserver" -k 2>/dev/null
}
# Interrupted: stop the game first (it may still be writing a save), then put the saves back.
trap 'stop_game; restore_saves; exit 130' INT TERM HUP

result=timeout
while kill -0 $pid 2>/dev/null; do
  if [ -f "$LOG" ] && [ $(stat -c %Y "$LOG") -ge $start ] && grep -qE "$STOP_ON" "$LOG"; then result=matched; break; fi
  [ $(( $(date +%s) - start )) -ge $TIMEOUT ] && break
  avail=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
  if [ "$avail" -lt "$STOP_AVAIL_MB" ]; then echo "Only ${avail} MB available: stopping the game." >&2; result=low-memory; break; fi
  sleep 3
done
kill -0 $pid 2>/dev/null || result="exited:$result"

# Stop the whole session: gamescope's process group, then any Wine leftovers of this prefix.
stop_game
trap - INT TERM HUP
restore_saves
echo "result: $result after $(( $(date +%s) - start ))s; log: $LOG"
