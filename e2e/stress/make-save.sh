#!/bin/sh
# The stress save (e2e/out/saves/stress.zip): a new map made with the bc-stress mod, run 3600 ticks so the factory is
# in its stride, on this computer's Factorio (e2e/out/native, from native-bench.sh). Linux or WSL.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
cd "$here/out/native/factorio"
mkdir -p mods
rm -rf mods/bc-stress_0.1.0
cp -r "$here/stress/bc-stress_0.1.0" mods/
echo '{"mods":[{"name":"base","enabled":true},{"name":"elevated-rails","enabled":false},{"name":"recycler","enabled":false},{"name":"quality","enabled":false},{"name":"space-age","enabled":false},{"name":"bc-stress","enabled":true}]}' >mods/mod-list.json
bin/x64/factorio --create saves/stress0.zip 2>&1 | grep -E "bc-stress|Error|error" || true
bin/x64/factorio --benchmark saves/stress0.zip --benchmark-ticks 600 2>&1 | grep -E "bc-stress|avg:|Error" || true
cp saves/stress0.zip "$here/out/saves/stress.zip"
