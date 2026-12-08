# shapesmith

A browser tool for makers that turns images and text into printable parts: cookie cutters and stamps, key tags, lettering, signs, stencils and stand-ups, and bottle caps (STL/3MF), as well as laser-cut boxes, envelopes and card holders (SVG). Everything runs client-side; the build is a single self-contained HTML file that also works offline from `file://`.

The user interface and the detailed documentation are in German.

## Areas

| Area | What it makes |
|---|---|
| Cookie cutters & stamps | Cutter, stamp or both from an image or logo: automatic tracing, inner lines as imprint, blade with bevel, wall-thickness check |
| Editor | Key tags, lettering, signs, stencils and stand-ups from text, shapes, images and QR codes; every element has one effect (plate, raised, engraved, through) |
| Bottle cap | Insect cover that clips onto a beer bottle (lid, hinge and clip ring printed in place); text or logo on the lid as a separate part for a second colour |
| Special templates | Articulated name keychain, letter tiles |
| Laser | Boxes with finger joints, flex walls (heart, round), lids and hinges, dividers, sliding lids, drawer and roll-top boxes; layered envelopes and card holders; parts from the editor as SVG |

Further features: series from a list of names, filament and material cost estimate, projects saved as a single self-contained file (`<name>.shapesmith.json`), non-destructive image editing (rotate, crop, remove colours, invert), calibration test pieces, optional upload to a [Kramuri](https://github.com/nyrosmith/kramuri) instance.

Every 3D result is built with manifold-3d, written as STL, parsed again and checked (closed edges, positive volume, expected number of shells) before it can be downloaded.

## Usage

Build once and open `dist/index.html` in a browser, or run the dev server:

```bash
npm install
npm run dev          # Vite dev server
npm run build        # dist/index.html (single file)
```

## Development

```bash
npm run typecheck    # tsc (strict)
npm test             # vitest; SEED=7 FUZZ=150 npm test for more random cases
npm run check:matrix # browser check of fonts × names × variants (needs: npx playwright install chromium)
npm run calibration  # rebuilds the calibration pieces in src/assets/calibration
```

`npm run calibration` needs Python 3 with Pillow, fontTools and brotli, and the Ubuntu Medium font for the stamp layout (`scripts/calibration/layout.py`).

Detailed behaviour of every area, constants and test coverage (German): [docs/reference.md](docs/reference.md).

## Known limitations

- A computation takes about 0.5–3 s depending on the motif.
- Photos trace poorly; the vectorisation is threshold-based. Clear line drawings and silhouettes work best.
- Thresholds for baking (smallest detail, thinnest line) are estimates; the calibration pieces are meant to measure them.
- The bottle cap body has not been test-printed yet, and whether its 3MF opens as one object with two parts depends on the slicer.
- Sending to Kramuri from an HTTPS page only works with `http://localhost`, since browsers block plain-HTTP requests from HTTPS pages.

## License

MIT, see [LICENSE](LICENSE).

Bundled fonts keep their own licenses (SIL Open Font License 1.1, Apache License 2.0), see [src/assets/fonts/LICENSE.md](src/assets/fonts/LICENSE.md). Runtime libraries: three.js (MIT), manifold-3d (Apache-2.0), fflate (MIT), qrcode-generator (MIT).
