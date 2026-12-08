# Development

← [Back to README](../README.md) · [Reference](reference.md)

## Build and run

```bash
npm install
npm run dev          # Vite dev server
npm run build        # dist/index.html (single self-contained file, also works from file://)
npm run typecheck    # tsc (strict)
npm test             # geometry and STL tests (vitest); SEED=7 FUZZ=150 npm test for more random cases
npm run calibration  # rebuilds the calibration pieces in src/assets/calibration
```

`npm run calibration` needs Python 3 with Pillow, fontTools and brotli, and the Ubuntu Medium font for the stamp layout (`scripts/calibration/layout.py`).

Every push to `main` deploys `dist/` to GitHub Pages (`.github/workflows/pages.yml`).

## Check matrix (browser)

`npm test` checks geometry and meshes with fixed text rasters. How different fonts and names really look is additionally checked by the check matrix – in a real browser, with the same functions as the tool:

```bash
npx playwright install chromium   # once: browser for the check
npm run check:matrix              # all fonts × names × variants (a few minutes)
npm run check:matrix -- --quick   # 3 fonts × 2 names
npm run check:matrix -- --fonts=pacifico,titan --names=Martin,Li --variants=circle,heart
```

- **Scope:** the basic shapes of the editor for „Name“ with all embedded fonts, the names Martin, Alexander, Li, Jürgen, Zoë and „Ich liebe dich“ (three lines), each as contour, rectangle (radius 4 and 30 mm), oval, circle and heart as well as contour + frame, rectangle + hole + frame, oval + hole and heart + hole + frame; font size 12 mm (circle 50 mm, heart 55 mm wide, text fitted), eyelet or hole on the left (fixed shapes: top). Variants can be combined (`--variants=circle+hole+frame`).
- **Rules (errors):** valid mesh, 1 body, no loose parts, the lettering lies entirely on the plate.
- **Notes (yellow):** thin spots, little room in the shape – not an error, but worth looking at in the image.
- **Result:** `test-results/matrix/index.html` – one table per font with an image of each case, dimensions, computation time, errors and notes; plus `results.json`. The command exits with code 1 if a case violates a rule.
- **Technical:** `scripts/matrix/run.mjs` starts a Vite server and Chromium (Playwright; another browser via `CHROMIUM_PATH`), `scripts/matrix/harness.ts` builds each case like the tool (text drawn by the browser, `buildLettering` in the page thread). New names, variants or rules: at the top of `run.mjs` (`NAMES`, `VARIANTS`, `judge`) and in `partFor` of the check page.
## Usage: Ausstecher & Stempel

The tool starts empty (via „Monogramm N“ on the start page directly with this motif), with only the drop area: drag an image in, paste it (Ctrl+V) or select one; the examples, the own images and „Text als Motiv“ (text as motif) are also there. Only once there is a motif does the sidebar appear, with the motif („Anderes Bild …“ (other image), „Bearbeiten …“ (edit)) and settings. The main area switches between „Keks“ (cookie; 2D preview, default) and „3D“ (printable parts); the legend shows only what occurs in the result. The status bar shows „Druckbereit“ (print-ready) or problems and warnings, everything else under „Details“; the size recommendation appears only at the size field. Under „Gestaltung“ (design) there are only real decisions: Umriss (outline; with margin), Innenkontur (inner contour), for the stamp lines engraved instead of raised, for the plain cutter the grid; deviating values are marked (↺ resets a value). Check Objektart (object type; default: Ausstecher + Stempel), size and Teigdicke (dough thickness; for the plain stamp: Prägetiefe (emboss depth)), then „Herunterladen (3MF)“. Everything else is optional.

**Teigdicke (default 6 mm):** The embossing in the cutter presses about a third of the way into the dough, at least 1.5 mm, and always leaves at least 1 mm of dough underneath. The stamp relief for „Ausstecher + Stempel“ is 40 % of the dough thickness (1.2–3 mm). For the plain stamp the dough thickness does not matter: there the Prägetiefe is set directly (default 2.4 mm, 1–3 mm; hint „passt für Teig ab …“ (suitable for dough from …) = Prägetiefe + 1.5 mm). Below 5 mm dough thickness the tool recommends „Ausstecher + Stempel“, because a fixed embossing in the cutter becomes inaccurate with thin dough.

The automatic mode analyses the image:

- **Motif vs. background** via the colour distance to the background colour (CIE Lab, median of the image border) with a threshold according to Otsu; the threshold is relaxed far enough that every distinct colour of the motif (ΔE ≥ 18 from the background) is kept – e.g. a light grey letter next to dark blue lettering – works with white, coloured and dark backgrounds as well as transparent PNGs
- **Tracing fine lines** (only for small images under 500 px that are upscaled): hairlines that are thinner than 1.5 image pixels over a longer stretch and fade out in the anti-aliasing (e.g. the seams of a ball in a small logo) are followed and brought to a printable width (default 1.5 mm). Short thin ends of points and letter corners do not count; normal strokes keep their shape.
- **Colour boundaries** within the motif (e.g. a blue chevron on a red shield) are detected as edges; gradients, shadows and anti-aliasing do not count as a boundary
- **Small images** (logos under 500 px) are upscaled before analysis
- **Innenkontur:** line drawing (motif covers < 50 % of the area) → lines as embossing; solid motif with cut-outs or several colours → trace edges; pure silhouette → outline only (a stamp then embosses a border line). For the outline in the shape of the motif, only real holes in the motif count as cut-outs, not the bridges of the gap closing – a single-colour letter made of two parts like the Neuhofen N remains a silhouette
- **Umriss:** shape of the motif; with a few separate parts, gaps up to 6 mm are closed – only what connects two parts (a bridge) remains; narrow notches on one part (e.g. between the strokes of a letter) stay open, the outline keeps the shape of the motif. With many parts (logo, lettering) a common hull with 3 mm margin is created. Alternatively selectable: circle, rounded rectangle
- **Thin lines** below the minimum wall thickness are widened selectively, the rest stays unchanged
- **Loose inner parts** are connected to the border with bridges: for each part 16 directions are checked, a bridge costs its length plus a surcharge for every embossing it crosses – bridges therefore preferably run short and between letters. Under „Stege bearbeiten“ (edit bridges; 2D preview) bridges can be drawn, moved, changed in width and deleted; parts that are still loose are shown in red

What was detected is shown in the status bar.

**Few settings – on purpose.** Construction (blade, wall, grip rim, stamp back, play), baking rules and image analysis are fixed in the code; there used to be 41 values in the fine-tuning. If the automatic mode reads an image wrongly, the image is corrected („Bild bearbeiten“ (edit image): remove colours, invert, crop) or the bridges in the bridge editor – numbers are not tweaked. Printer details (nozzle etc.) belong in the slicer; the tool only knows the size of the work area. Only the own decisions are stored (`shapesmith.params.v5`); older, manually changed construction values are discarded on loading.

**Blade and wall – the same for every size:** The wall is 1.8 mm thick up to the cutting edge; the edge tapers over the last 3 mm to 0.45 mm (like a knife: thick back, short bevel). Grip rim 2.5 × 5 mm with a 45° chamfer (1.5 mm) to the wall, stamp back 4 mm. The wall grows only outwards, the inner cutting edge stays exact – even fine motifs do not suffer, and large cutters are stiff enough without extra reinforcement.

**Work area (default 250 × 250 mm, adjustable in the settings ⚙, applies to all tools):** The parts are arranged on it; the grid in the 3D view is the work area. If cutter and stamp do not fit side by side, they are placed diagonally in opposite corners and all 90° rotations are tried – the actual footprint is checked, not the bounding rectangle. A round 120 mm set fits on 250 × 250 mm this way. If it still does not fit, a warning appears.

**Details and baking (default 3 mm):** Fine structures close up when baking. Each embossed part is considered on its own – neighbouring parts such as the letters of a word are never merged. Closed openings under 3 mm (e.g. the inside of a small „o“) are filled, open arcs remain lines. A part that consists mostly of such openings is removed. Dots between 1.5 and 3 mm are enlarged to 3 mm, smaller ones removed; enlarged dots that merge in groups of three or more (texture) are removed as well. The preview shows filled areas in yellow and removed ones dashed in red. The line width itself is only checked for printability (0.8 mm).

**Gitter** (grid; only „Ausstecher“): On the grip side there is a grid of straight cross bars (every 20 mm, 3 mm wide) as a printing surface and stiffener; it connects most inner parts, individual bridges are added for the rest. In the bridge editor all bridges can be changed or deleted individually.

**Total height:** 12 mm, for thick dough dough thickness + 5 mm (e.g. 15 mm for 10 mm dough) – the dough never reaches the grip rim.

**Recommended minimum size:** The app checks the motif at sizes from 30 to 200 mm and recommends the smallest one at which (a) at most 10 % of the embossing is lost – weighted by part size so that every letter counts; a part is lost if it is smaller than 1.5 mm, if a quarter of it is closer than 1.5 mm to a neighbouring part (dough runs together), or, for line drawings, if it has an inner opening under 3 mm – and (b) at most 4 % of the cookie is narrower than 6 mm (breaks easily). Below that a warning appears with „Auf … mm setzen“ (set to … mm). The thresholds are estimates and should be readjusted with real baking tests (constants at the end of `geometry.ts`).

## Feature overview

| Area | Implemented |
|---|---|
| Input | PNG/JPG/WebP/SVG, drag & drop, pasting from the clipboard, text as motif, example motifs (Monogramm N, Lebkuchenmann (gingerbread man), Herz (heart), Emblem, Emblem mit Schriftzug (emblem with lettering)) |
| Image preparation | automatic (threshold, smoothing, specks, gaps, hull); corrections via „Bild bearbeiten“ (rotate, crop, remove colours, invert) |
| Objects | Ausstecher, Stempel, Ausstecher + Stempel (with play) |
| Inner contour | lines from the image (line drawing), trace edges (solid images), remove outer line automatically |
| Blade | fixed shape: 1.8 mm wall, 3 mm bevel down to 0.45 mm, grip rim with chamfer; height from the dough thickness |
| Embossing | depth from the dough thickness, floor around lines, automatic or hand-drawn bridges for loose inner parts |
| Stamp | emboss depth (plain stamp directly, with cutter from the dough thickness), lines raised or engraved; always mirrored (used upside down) |
| Check | minimum wall thickness 0.8 mm with marking, work area |
| Export | binary STL per part, 3MF with all parts (unit mm) |

Deliberately **not** adopted (Cookiecad special cases or premium): threaded handles, name plates/text on the wall, multi-cutter grids, sandwich cutters, cake pop shapes, texture rollers, stencils, cake toppers, depth curves (dome/chamfer), sketch editor, share link, library/accounts, OBJ export, inches.

## Architecture

```
src/core/          framework-free, no DOM – testable in Node
  trace.ts         image → greyscale → smoothing → marching squares (subpixel contours)
  geometry.ts      automation, contours → 2D operations (Clipper2) → extrusion/booleans (manifold-3d)
  validate.ts      independent mesh check + STL parser
  export.ts        STL (binary), 3MF
  params.ts        parameters and defaults
  project.ts       project file: format, check on opening, update IDs
  imageEdit.ts     prepare image: rotate, crop, remove colours, invert
  lettering.ts     text without plate (dots, auto-connect, line), image analysis for printing, tile and articulated tags
  design.ts        editor model: elements with effect, basic shapes, stand-ups
  tag.ts           editor build: plate, top layer, engraved, through, stencil bridges, eyelet, frame, fit, stand-ups, checks
src/worker.ts      web worker: computation + STL check, holds the images and the WASM module
src/tools/         cookie.ts (cutters & stamps), lettering.ts (editor page and special templates),
                   tagEditor.ts (editor: canvas, tiles, right panel, templates)
src/ui/            settings schema, three.js preview (renders only on demand), sample motifs,
                   image library (images.ts), image picker (imagePicker.ts), image editor
                   (imageEditor.ts), test print dialog (calibration.ts), projects (project.ts)
src/main.ts        top bar, start page with templates, routes, opening projects, workspace
```

The computation runs in a web worker; the interface stays usable meanwhile. The image is transferred to the worker once, after that only the parameters. If settings change during a computation, exactly one more computation with the latest state follows. In the build the worker including WASM is embedded inline, which is why the single HTML file also works over `file://`.

**Sloped cutting edge:** The blade is the Minkowski sum of the contour with a vertical „pencil“ profile (a cylinder with blade thickness, a cone on top down to the tip width). Implemented as the union of convex hulls of this profile at every two consecutive contour points; the opening is subtracted afterwards. Result: inner wall vertical, outer side linearly sloped at the top, correct also at corners and curves.

**Side wall without seams:** Wall and cutting edge are created in one pass (`sweep`): Minkowski sum of the contour with the solid of revolution of the profile (wall at full thickness, the bevel at the top), implemented as the union of convex hulls at adjacent contour points; the same for the chamfer at the grip rim. It is printed with the grip rim at the bottom, the wall only gets thinner towards the top – no overhang.

Geometry pipeline: contours are generated in pixels, scaled to the target size in mm, and then built exclusively via `CrossSection` operations (offset, union, intersect) and `Manifold` booleans. The outer body of the cutter is created as the union of filled offsets; the opening is subtracted once so that all parts share a common inner wall.

