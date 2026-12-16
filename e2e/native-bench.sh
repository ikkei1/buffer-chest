#!/bin/sh
# The same benchmark as phase0.mjs, on this computer's own processor (Linux, or WSL): the baseline Tidemark is
# compared with. Factorio's headless server in e2e/out/native/, a new map, then each save given.
#
#   sh e2e/native-bench.sh [VERSION] [SAVE...]       (TICKS: the benchmark's ticks, 600)
set -eu
version=${1:-stable}
[ $# -gt 0 ] && shift
ticks=${TICKS:-600}
here=$(cd "$(dirname "$0")" && pwd)
dir=$here/out/native
mkdir -p "$dir"
cd "$dir"
if [ "$version" = stable ] || [ "$version" = experimental ]; then
  version=$(curl -fsSL https://factorio.com/api/latest-releases | sed -E "s/.*\"$version\":\{[^}]*\"headless\":\"([^\"]+)\".*/\1/")
fi
if [ ! -x factorio/bin/x64/factorio ] || ! factorio/bin/x64/factorio --version | grep -q "Version: $version "; then
  rm -rf factorio
  curl -fsSL -o headless.tar.xz "https://factorio.com/get-download/$version/headless/linux64"
  tar -xJf headless.tar.xz
fi
cd factorio
mkdir -p mods saves
echo '{"mods":[{"name":"base","enabled":true},{"name":"elevated-rails","enabled":false},{"name":"recycler","enabled":false},{"name":"quality","enabled":false},{"name":"space-age","enabled":false}]}' >mods/mod-list.json
bin/x64/factorio --version | head -1
start=$(date +%s.%N)
bin/x64/factorio --create saves/world.zip >/dev/null
echo "create: $(awk -v a="$start" -v b="$(date +%s.%N)" 'BEGIN { printf "%.1f", b - a }') s"
for save in saves/world.zip "$@"; do
  echo "== $(basename "$save")"
  bin/x64/factorio --benchmark "$save" --benchmark-ticks "$ticks" | grep -E "Performed|avg:"
done
