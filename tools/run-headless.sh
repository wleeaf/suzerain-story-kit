#!/bin/bash
# Runs Suzerain with no window, through Proton and gamescope's headless backend, so checks can run while the
# computer is in use. Stops when KitLoader.log (in the game folder) matches STOP_ON, or after TIMEOUT seconds.
#   tools/run-headless.sh [STOP_ON regex] [TIMEOUT seconds]
#   SEED_SAVES="TurnSave_01-12-2026_18-16-48.json /path/to/fixture.json" tools/run-headless.sh ...
#   W=1920 H=1080 tools/run-headless.sh ...   the screen size (default 1280x720); the game runs fullscreen at it
#   GAME_ARGS="-screen-fullscreen 0 -screen-width 1600 -screen-height 900" ...   more arguments for the game
#       (Unity's player options: here a window smaller than the screen)
#   GAME_LANG=Chinese tools/run-headless.sh ...   the game's language for this run (English, Chinese, Japanese, Czech,
#       BrazilianPortuguese), set in the test prefix's settings (tools/test-language.py) and set back to English after
# Linux + Steam only. Steam must be running (the game checks ownership through it). The game folder must be on
# KitLoader (the Suzerain Story Kit): its version.dll and KitLoader/Mods/ModKit.Runtime.dll.
#
# Saves: a test run never writes to the player's Proton prefix or save folder. It runs in its own prefix, TEST_PREFIX
# (STEAM_COMPAT_DATA_PATH; made by Proton on first use, then reused), so the saves it makes land in the test prefix's
# save folder, which Steam Cloud does not track. (Runs in the player's prefix had Steam Cloud upload their saves; when
# they were deleted locally, Steam brought them back at the player's next start, and the player's Continue loaded a
# test save.) Before the game starts, the test prefix's saves from the previous run are cleared (KEEP_SAVES=1 keeps
# them, for a run that continues from them) and SEED_SAVES are copied in: each a path to a save file, or a file name,
# looked up in FIXTURES, then in the player's save folder (only ever read). A save's SuzerainModdingKit file
# (moddingkit/<name> beside it, which a 3.1 save needs to be carried over) is copied with it. The player's save folder
# is checksummed before and after the run, and the run says whether it is unchanged.
set -u
STOP_ON=${1:-'Load report written|story mods failed|Load report failed|starts without mods|continues without mods'}
TIMEOUT=${2:-300}
STEAM=${STEAM:-$HOME/.local/share/Steam}
GAME=${GAME:-$STEAM/steamapps/common/Suzerain}
PROTON=${PROTON:-$STEAM/steamapps/common/Proton 11.0}
RUNTIME=${RUNTIME:-$STEAM/steamapps/common/SteamLinuxRuntime_4}
LOG=$GAME/KitLoader.log
SAVES_IN_PFX="pfx/drive_c/users/steamuser/AppData/LocalLow/Torpor Games/Suzerain"
USER_PREFIX=$STEAM/steamapps/compatdata/1207650
USER_SAVES=${USER_SAVES:-$USER_PREFIX/$SAVES_IN_PFX}
TEST_PREFIX=${TEST_PREFIX:-$HOME/.local/share/modkit/test-prefix}
SAVES=$TEST_PREFIX/$SAVES_IN_PFX
FIXTURES=${FIXTURES:-$HOME/.local/share/modkit/test-fixtures}
SEED_SAVES=${SEED_SAVES:-}
KEEP_SAVES=${KEEP_SAVES:-0}
GAME_LANG=${GAME_LANG:-English}
SETTINGS=$SAVES/playersettings.dat
SET_LANG="$(dirname "$(realpath "$0")")/test-language.py"
W=${W:-1280}
H=${H:-720}
GAME_ARGS=${GAME_ARGS:--screen-fullscreen 1 -screen-width $W -screen-height $H}

pgrep -x steam >/dev/null || { echo "Steam is not running." >&2; exit 2; }
pgrep -x Suzerain.exe >/dev/null && { echo "Suzerain is already running." >&2; exit 2; }
# The test prefix must be its own: never the player's, nor any prefix Steam manages (steamapps/compatdata).
mkdir -p "$TEST_PREFIX"
tp=$(realpath -m "$TEST_PREFIX"); up=$(realpath -m "$USER_PREFIX")
case "$tp/" in "$up/"*|*/steamapps/compatdata/*) echo "TEST_PREFIX ($tp) is a Steam-managed prefix; use a folder of its own." >&2; exit 2 ;; esac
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

export STEAM_COMPAT_DATA_PATH=$TEST_PREFIX
export STEAM_COMPAT_CLIENT_INSTALL_PATH=$STEAM
export SteamAppId=1207650 SteamGameId=1207650
export WINEDLLOVERRIDES="version=n,b"   # load KitLoader's version.dll proxy

# The test prefix, made by Proton on first use (a minute or so), so its save folder can be seeded before the game starts.
if [ ! -d "$TEST_PREFIX/pfx/drive_c/users/steamuser" ]; then
  echo "test prefix: making $TEST_PREFIX (first use)"
  "$RUNTIME/_v2-entry-point" --verb=waitforexitandrun -- "$PROTON/proton" waitforexitandrun wineboot.exe -u \
    >"$TEST_PREFIX/make-prefix.log" 2>&1
  [ -d "$TEST_PREFIX/pfx/drive_c/users/steamuser" ] || { echo "Proton did not make the test prefix; see $TEST_PREFIX/make-prefix.log" >&2; exit 2; }
fi
mkdir -p "$SAVES"

# The game's save files: turn saves, autosaves, manual and final saves, the active save.
save_files() { find "$1" -maxdepth 1 -type f \( -iname '*save_*.json' -o -name 'Active_*.json' \) -printf '%f\n' 2>/dev/null | sort; }
# The player's save folder, every file (saves, SuzerainModdingKit's, settings, logs): name and sha256.
user_sums() { [ -d "$USER_SAVES" ] && ( cd "$USER_SAVES" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum ); }

if [ "$KEEP_SAVES" != 1 ]; then
  n=0
  for f in $(save_files "$SAVES"); do rm -f "$SAVES/$f"; n=$((n+1)); done
  rm -rf "$SAVES/moddingkit"
  [ $n -gt 0 ] && echo "test saves: the previous run's $n saves cleared"
fi
for s in $SEED_SAVES; do
  if [[ $s == */* ]]; then src=$s
  elif [ -f "$FIXTURES/$s" ]; then src=$FIXTURES/$s
  else src=$USER_SAVES/$s; fi
  [ -f "$src" ] || { echo "SEED_SAVES: no save $s (looked in $FIXTURES and $USER_SAVES)" >&2; exit 2; }
  name=$(basename "$src")
  cp -p --reflink=auto "$src" "$SAVES/$name"
  smk=$(dirname "$src")/moddingkit/$name
  if [ -f "$smk" ]; then mkdir -p "$SAVES/moddingkit"; cp -p --reflink=auto "$smk" "$SAVES/moddingkit/$name"; fi
  echo "test saves: seeded $name from $(dirname "$src")$([ -f "$smk" ] && echo " (with its moddingkit file)")"
done
# The language: this run's, and English again after it (other runs, with older copies of this script, expect English).
python3 "$SET_LANG" "$SETTINGS" "$GAME_LANG" || exit 2
if [ "$GAME_LANG" != English ]; then echo "language: $GAME_LANG (set back to English after the run)"; fi
before=$(save_files "$SAVES" | while read -r f; do echo "$f $(stat -c %Y "$SAVES/$f")"; done)
usum0=$(user_sums | sha256sum | cut -c1-16)

start=$(date +%s)
cd "$GAME"
# The scope runs the command in place, as its own process group (systemd-run calls setsid), so $! and -$! still work.
systemd-run --user --scope -q -p MemoryMax=$MEM_MAX -p MemorySwapMax=$SWAP_MAX \
  gamescope --backend headless -w "$W" -h "$H" -W "$W" -H "$H" -- \
  "$RUNTIME/_v2-entry-point" --verb=waitforexitandrun -- "$PROTON/proton" waitforexitandrun ./Suzerain.exe $GAME_ARGS \
  >/tmp/suzerain-headless.out 2>&1 &
pid=$!
sleep 1
# The run's cgroup (the scope): only processes in it are this run's. A game the player starts meanwhile is never touched.
cg=$(cat /proc/$pid/cgroup 2>/dev/null)
echo "started (gamescope pid $pid; prefix $TEST_PREFIX)"
stop_game() {
  kill -TERM -- -$pid 2>/dev/null; sleep 5; kill -KILL -- -$pid 2>/dev/null
  local p
  for p in $(pgrep -x Suzerain.exe); do
    case "$(cat /proc/$p/cgroup 2>/dev/null)" in "${cg:-none}"*) kill -KILL $p ;; esac
  done
  # The test prefix's Wine processes only: no game of the player's runs in this prefix.
  WINEPREFIX=$TEST_PREFIX/pfx "$PROTON/files/bin/wineserver" -k 2>/dev/null
  if [ "$GAME_LANG" != English ]; then python3 "$SET_LANG" "$SETTINGS" English; fi
}
report_saves() {
  local f n=0 c=0
  for f in $(save_files "$SAVES"); do
    case "$before" in *"$f "*) [ "$(stat -c %Y "$SAVES/$f")" = "$(echo "$before" | awk -v f="$f" '$1==f{print $2}')" ] || c=$((c+1)) ;; *) n=$((n+1)) ;; esac
  done
  echo "test saves: the run made $n and changed $c (in $SAVES; cleared at the next run unless KEEP_SAVES=1)"
  local usum1; usum1=$(user_sums | sha256sum | cut -c1-16)
  if [ "$usum0" = "$usum1" ]; then echo "player's saves: unchanged (sha256 of every file in $USER_SAVES: $usum1)"
  else echo "player's saves: CHANGED during the run ($usum0 -> $usum1): $USER_SAVES. The run never writes there; did the player play meanwhile?" >&2; fi
}
# Interrupted: stop the game first.
trap 'stop_game; report_saves; exit 130' INT TERM HUP

result=timeout
while kill -0 $pid 2>/dev/null; do
  if [ -f "$LOG" ] && [ $(stat -c %Y "$LOG") -ge $start ] && grep -qE "$STOP_ON" "$LOG"; then result=matched; break; fi
  [ $(( $(date +%s) - start )) -ge $TIMEOUT ] && break
  avail=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
  if [ "$avail" -lt "$STOP_AVAIL_MB" ]; then echo "Only ${avail} MB available: stopping the game." >&2; result=low-memory; break; fi
  sleep 3
done
kill -0 $pid 2>/dev/null || result="exited:$result"

# Stop the whole session: gamescope's process group, then any Wine leftovers of the test prefix.
stop_game
trap - INT TERM HUP
report_saves
echo "result: $result after $(( $(date +%s) - start ))s; log: $LOG"
