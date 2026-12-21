#!/usr/bin/env bash
# Builds the player release from committed sources (see docs/release.md):
#   dist/Suzerain-Story-Kit-<kit>.zip            KitLoader + ModKit Runtime (+ its stand-in loaders) + an empty StoryMods folder
#   dist/Suzerain-The-Zille-War-<mod>.zip        the Zille War story mod (StoryMods/zille-war), from zille-war's kit-port
# Both extract into the game folder. Each zip, its unpacked folder and a .sha256 of every file land in dist/.
# Same inputs give the same zips byte for byte: the sources come from git (KIT_REF, ZILLE_REF), binaries are built
# deterministically, and zip entries carry the time of the last commit that changed what is in that zip.
#
# Usage: release/build.sh
# Env:   KIT_REF (HEAD)       modkit commit for the runtime, the compiler and these release files
#        LOADER (../loader)   KitLoader repo; built from its working tree by its own tools/package.sh, which must be clean
#        ZILLE (../zille-war) ZILLE_REF (kit-port): the Zille War's editor project, kit-port/project.modkit.json
#        GAME                 Suzerain folder (Steam default); only read
#        INDEX_DIR            game-index.json and dialogue-index-StoryPack_Rizia.json ($GAME/StoryMods): the runtime writes
#                             them from the game at every start with the kit; they pin the game version the mod is
#                             compiled for. The war index is not read from there (the game writes it only once a Pales
#                             war table has opened, from that war's state): the build makes it from the game's files with
#                             tools/war-index.py, in a venv of pinned packages (WAR_INDEX_VENV, ~/.cache/modkit/war-index-venv,
#                             made on first use from tools/war-index-requirements.txt)
#        IL2CPP_DIR           the game's interop assemblies to compile against ($GAME/KitLoader/Interop: KitLoader
#                             generates them at its first start; any machine's set gives the same binaries)
set -euo pipefail
KIT="$(cd "$(dirname "$0")/.." && pwd)"
SUZ="$(dirname "$KIT")"
KIT_REF="${KIT_REF:-HEAD}"
LOADER="${LOADER:-$SUZ/loader}"
ZILLE="${ZILLE:-$SUZ/zille-war}"
ZILLE_REF="${ZILLE_REF:-kit-port}"
GAME="${GAME:-$HOME/.local/share/Steam/steamapps/common/Suzerain}"
INDEX_DIR="${INDEX_DIR:-$GAME/StoryMods}"
IL2CPP_DIR="${IL2CPP_DIR:-$GAME/KitLoader/Interop}"
[ -f "$IL2CPP_DIR/Assembly-CSharp.dll" ] || { echo "No interop assemblies in $IL2CPP_DIR. KitLoader generates them from the game:
install the Suzerain Story Kit (or KitLoader) in $GAME and start the game once, or without starting it:
  dotnet \"$GAME/KitLoader/core/KitLoader.Core.dll\" --generate \"$GAME\"
Or set IL2CPP_DIR to a folder with KitLoader's interop set." >&2; exit 2; }
export IL2CPP_DIR
DIST="$KIT/dist"
VENV="${WAR_INDEX_VENV:-$HOME/.cache/modkit/war-index-venv}"
CAP=(systemd-run --user --scope -q -p MemoryMax=3G -p MemorySwapMax=512M)

die() { echo "$*" >&2; exit 1; }
# The game in $GAME must not be running (the build reads the files it writes at start); a test copy elsewhere may be.
for p in $(pgrep -x Suzerain.exe); do
  [ "$(readlink -f /proc/$p/cwd 2>/dev/null)" = "$(readlink -f "$GAME")" ] && die "Suzerain is running from $GAME; close it first (the build reads the game's files)."
done
mapfile -t LOADER_INPUTS < <("$LOADER/tools/package.sh" --inputs)
[ -z "$(git -C "$LOADER" status --porcelain -- "${LOADER_INPUTS[@]}")" ] \
  || die "The KitLoader repo has uncommitted changes in what its package is built from."
epoch() { git -C "$1" log -1 --format=%ct "$2" -- "${@:3}"; }
max() { printf '%s\n' "$@" | sort -n | tail -1; }

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
git -C "$KIT" archive "$KIT_REF" LICENSE api runtime compat editor/src/lib release tools/war-index.py tools/war-index-requirements.txt | tar -x -C "$WORK"
mkdir -p "$DIST"

# 0. The game indexes the mod is compiled against: the two the runtime writes at every start, and the war index made here
#    from the game's own files (deterministic: the same game files give the same index).
mkdir -p "$WORK/index"
for f in game-index.json dialogue-index-StoryPack_Rizia.json records-StoryPack_Rizia.json; do
  [ -f "$INDEX_DIR/$f" ] || die "Missing $INDEX_DIR/$f: start the game once with the kit installed (the runtime writes it), or set INDEX_DIR."
  cp "$INDEX_DIR/$f" "$WORK/index/"
done
GAMEVER="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["gameVersion"])' "$WORK/index/game-index.json")"
if ! cmp -s "$WORK/tools/war-index-requirements.txt" "$VENV/requirements.txt" 2>/dev/null; then
  echo "Setting up the war index's Python packages in $VENV (once)..." >&2
  rm -rf "$VENV" && python3 -m venv "$VENV" \
    && "$VENV/bin/pip" install -q --disable-pip-version-check -r "$WORK/tools/war-index-requirements.txt" \
    && cp "$WORK/tools/war-index-requirements.txt" "$VENV/requirements.txt" \
    || die "Could not install tools/war-index-requirements.txt into $VENV (pip needs the network the first time)."
fi
"${CAP[@]}" "$VENV/bin/python" -I "$WORK/tools/war-index.py" "$GAME" "$WORK/index/war-index.json" "$GAMEVER" >/dev/null 2>"$WORK/war-index.log" \
  || { cat "$WORK/war-index.log" >&2; die "tools/war-index.py could not read the war from the game's files in $GAME."; }

# 1. KitLoader (its own reproducible package script; it records its own SOURCE_DATE_EPOCH).
LPKG="$(env -u SOURCE_DATE_EPOCH "$LOADER/tools/package.sh" version | sed -n 1p)"
[ -f "$LPKG/version.dll" ] || die "KitLoader package not found ($LPKG)."
LOADER_EPOCH="$(epoch "$LOADER" HEAD "${LOADER_INPUTS[@]}")"

# 2. ModKit Runtime, from the committed source, against the KitLoader package just built.
"${CAP[@]}" dotnet build "$WORK/runtime" -c Release -m:4 --nologo -v q \
  -p:KitLoaderDir="$LPKG/KitLoader/core" -p:Il2CppDir="$IL2CPP_DIR" >/dev/null
RUNTIME="$WORK/runtime/bin/Release/net6.0/ModKit.Runtime.dll"
KIT_VER="$(sed -n 's/.*const string Version = "\(.*\)";.*/\1/p' "$WORK/runtime/Plugin.cs")"

# 3. The kit zip.
K="$DIST/Suzerain-Story-Kit-$KIT_VER"
rm -rf "$K" "$K.zip" && mkdir -p "$K/StoryMods"
cp "$LPKG/version.dll" "$K/"
cp -r "$LPKG/KitLoader" "$K/"
mkdir -p "$K/KitLoader/Mods/libs" && cp "$RUNTIME" "$K/KitLoader/Mods/"
# Story mods' code: the API they compile against (with its documentation) and the C# compiler (Roslyn, unmodified,
# from its NuGet package, which the runtime's build restored).
RBIN="$(dirname "$RUNTIME")"
cp "$RBIN/StoryKit.Api.dll" "$RBIN/StoryKit.Api.xml" "$K/KitLoader/Mods/libs/"
# Original Suzerain Modding Kit mods: the SMK 2.4 stand-in they reference (compat/smk; parts copied from SMK, ISC).
cp "$RBIN/SuzerainModdingKit.dll" "$K/KitLoader/Mods/libs/"
# MelonLoader mods and BepInEx 6 plugins in StoryMods (docs/other-mods.md): what the runtime and the stand-ins share,
# and the stand-ins, written for the kit (MIT), loaded only when a mod needs them. Only new files: an update unzipped
# over an older kit adds them and replaces nothing of the player's.
cp "$RBIN/StoryKit.Foreign.dll" "$K/KitLoader/Mods/libs/"
mkdir -p "$K/KitLoader/Mods/libs/compat"
for c in SemanticVersioning MelonLoader BepInEx.Core BepInEx.Unity.IL2CPP StoryKit.Legacy; do
  f="$WORK/compat/$c/bin/Release/$c.dll"; [ -f "$f" ] || die "Missing $f (the runtime's build builds the stand-ins)."
  cp "$f" "$K/KitLoader/Mods/libs/compat/"
done
NUGET="${NUGET_PACKAGES:-$HOME/.nuget/packages}"
for p in common/4.4.0/lib/netcoreapp3.1/Microsoft.CodeAnalysis.dll csharp/4.4.0/lib/netcoreapp3.1/Microsoft.CodeAnalysis.CSharp.dll; do
  f="$NUGET/microsoft.codeanalysis.$p"; [ -f "$f" ] || die "Missing $f (the runtime's build should have restored it)."
  cp "$f" "$K/KitLoader/Mods/libs/"
done
cp "$WORK/runtime/ThirdParty/Roslyn/LICENSE.txt" "$K/KitLoader/licenses/Roslyn-LICENSE.txt"
cp "$NUGET/microsoft.codeanalysis.common/4.4.0/ThirdPartyNotices.rtf" "$K/KitLoader/licenses/Roslyn-ThirdPartyNotices.rtf"
cp "$WORK/LICENSE" "$K/KitLoader/licenses/ModKit-LICENSE.txt"
cp "$WORK/compat/smk/LICENSE-SMK.txt" "$K/KitLoader/licenses/SuzerainModdingKit-LICENSE.txt"
cp "$WORK/runtime/ThirdParty/NVorbis/LICENSE" "$K/KitLoader/licenses/NVorbis-LICENSE.txt"   # compiled into the runtime (mod audio)
# The README's version is the kit's: @KIT_VER@ in the text.
grep -q '@KIT_VER@' "$WORK/release/README-kit.txt" || die "release/README-kit.txt has no @KIT_VER@: its version would go stale."
sed "s/@KIT_VER@/$KIT_VER/g" "$WORK/release/README-kit.txt" > "$K/README - Suzerain Story Kit.txt"
cp "$WORK/release/README-StoryMods.txt" "$K/StoryMods/README.txt"
SOURCE_DATE_EPOCH="$(max "$LOADER_EPOCH" "$(epoch "$KIT" "$KIT_REF" LICENSE api runtime compat release/README-kit.txt release/README-StoryMods.txt release/build.sh)")" \
  python3 "$LOADER/tools/zip_reproducible.py" "$K" "$K.zip"

# 4. The Zille War: compile the editor project as the editor does, then zip.
git -C "$ZILLE" show "$ZILLE_REF:kit-port/project.modkit.json" > "$WORK/zille-war.modkit.json"
mkdir -p "$WORK/mods"
"${CAP[@]}" node --max-old-space-size=2560 --experimental-strip-types --no-warnings \
  "$WORK/release/export-mod.ts" "$WORK/zille-war.modkit.json" "$WORK/index" "$WORK/mods" >/dev/null
ZVER="$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["version"])' "$WORK/mods/zille-war/mod.json")"
Z="$DIST/Suzerain-The-Zille-War-$ZVER"
rm -rf "$Z" "$Z.zip" && mkdir -p "$Z/StoryMods"
cp -r "$WORK/mods/zille-war" "$Z/StoryMods/"
cp "$WORK/release/README-zille-war.txt" "$Z/README - The Zille War.txt"
SOURCE_DATE_EPOCH="$(max "$(epoch "$ZILLE" "$ZILLE_REF" kit-port)" "$(epoch "$KIT" "$KIT_REF" release/README-zille-war.txt)")" \
  python3 "$LOADER/tools/zip_reproducible.py" "$Z" "$Z.zip"

for d in "$K" "$Z"; do
  ( cd "$d" && find . -type f | LC_ALL=C sort | xargs -d '\n' sha256sum ) > "$d.sha256"
  echo "$d.zip  $(du -h "$d.zip" | cut -f1)  $(sha256sum "$d.zip" | cut -d' ' -f1)"
done
echo "built from: modkit $(git -C "$KIT" rev-parse --short "$KIT_REF"), loader $(git -C "$LOADER" rev-parse --short HEAD), zille-war $(git -C "$ZILLE" rev-parse --short "$ZILLE_REF"); game index $(sed -n 's/^{"stamp":"\([^"]*\)".*/\1/p' <(head -c 200 "$WORK/index/game-index.json")); war index from the game's files ($(sha256sum "$WORK/index/war-index.json" | cut -c1-12))"
