#!/bin/sh
# Builds both calibration pieces and puts the 3MF files and their legends into the app
# (src/assets/calibration), where the start page offers them for download.
set -e
cd "$(dirname "$0")/../.."
OUT=node_modules/.cache/calib
DEST=src/assets/calibration
mkdir -p $OUT $DEST
# calibration stamp (cookie tool): layout.json is checked in (made with layout.py)
npx esbuild scripts/calibration/build.ts --bundle --platform=node --format=esm --external:manifold-3d --outfile=$OUT/stamp.mjs --log-level=warning
node $OUT/stamp.mjs scripts/calibration/layout.json $OUT/kalibrierstempel
python3 scripts/calibration/legend.py scripts/calibration/layout.json $OUT/kalibrierstempel.png
# line test (lettering tool)
python3 scripts/calibration/linetest.py src/assets/fonts/montserrat-extrabold.woff2 scripts/calibration/linetest.json scripts/calibration
npx esbuild scripts/calibration/linetest.ts --bundle --platform=node --format=esm --external:manifold-3d --outfile=$OUT/linetest.mjs --log-level=warning
node $OUT/linetest.mjs scripts/calibration/linetest.json $OUT/linientest
python3 scripts/calibration/linetest_legend.py scripts/calibration/linetest.json $OUT/linientest.png $OUT/linientest.stl
cp $OUT/kalibrierstempel.3mf $OUT/linientest.3mf $DEST/
# legends for the page: 1200 px wide (shown enlarged on click), 64 colours
python3 - "$OUT" "$DEST" <<'PY'
import sys
from PIL import Image
for n in ('kalibrierstempel', 'linientest'):
    im = Image.open(f'{sys.argv[1]}/{n}.png').convert('RGB')
    w = 1200; im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    im.quantize(64).save(f'{sys.argv[2]}/{n}.png', optimize=True)
PY
ls -la $DEST
