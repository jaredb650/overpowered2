#!/bin/bash
# Contact sheets of the four grounded-Elite executions: tools/scripts/elite-ground-sheet.sh <port> <out dir> [ids] [cam] [type]
P=$1; O=$2; IDS=${3:-eliteSmash,elitePress,eliteHeadRip,eliteSlam}; CAM=${4:-fp}; T=${5:-elite_trooper}
for id in ${IDS//,/ }; do
  node tools/sheet.mjs --port $P --url "/?sandbox=executions&type=$T&exec=$id&state=downed&cam=$CAM" --until "window.__exec&&window.__exec.ready" \
    --eval "window.__exec.play()" --frames ${FRAMES:-36} --every ${EVERY:-144} --tile 400 --w 960 --h 600 --timeout 600 --out $O/$id-$CAM.png 2>&1 | tail -${TAIL:-4} &
done; wait
