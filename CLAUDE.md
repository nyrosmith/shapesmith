# shapesmith

Browser-only tool (Vite + TypeScript, no framework) that turns images/text into printable 3D parts (cookie cutters & stamps, tags, lettering/signs/stencils/stand-ups, bottle caps → STL/3MF) and laser-cut boxes (→ SVG). Everything runs client-side; the build is a single self-contained HTML (WASM inlined, works from `file://`).

## Docs
- `README.md` – overview (English).
- `docs/reference.md` – detailed behaviour of every area, constants, test coverage (English; German UI labels quoted). Build, tests and architecture: `docs/development.md`. Long; grep it, don't read it whole. Keep it in sync when behaviour changes.
- `IDEAS.md` – open ideas and known issues.

## Commands
```bash
npm run dev          # Vite dev server
npm run typecheck    # tsc (noEmit, strict) – covers src, tests, scripts/matrix
npm test             # vitest, ~1 min; SEED=7 FUZZ=150 npm test for more fuzz cases
npm run build        # dist/index.html (single file)
npm run check:matrix # browser check fonts × names × variants (Playwright/Chromium), report in test-results/matrix
npm run calibration  # builds the calibration 3MFs + legend PNGs into src/assets/calibration
```
- `npm run build` fails if `src/assets/calibration/*.3mf` are missing – run `npm run calibration` first (needs python3 with Pillow, fontTools, brotli; the stamp layout `scripts/calibration/layout.py` needs Ubuntu Medium and only runs when the layout changes, `layout.json` is checked in).

## Architecture
```
src/core/     pure logic, no DOM – testable in Node
  trace.ts      image → grayscale → marching squares contours
  color.ts      background/foreground detection (CIE Lab, Otsu)
  geometry.ts   cookie cutter/stamp pipeline (Clipper2 CrossSection → manifold-3d)
  lettering.ts  text without plate, image analysis for print, special templates (tiles, articulated)
  design.ts     editor model (elements with an "op"/Wirkung, shapes, transforms)
  tag.ts        builds a Design into parts (plate, top layer, engrave, cut, stencil bridges, eyelet, stand-up, checks)
  cap.ts        bottle cap: design on the lid as a second part
  capBody.ts    bottle cap body built from parameters (CAP_BODY): lid fit to the bottle mouth, clip ring, pin hinge
  box.ts        laser boxes: finger joints, flex wall (heart/round), lids (cap, hinge), dividers; layered envelope + card holder (`spec.kind`), per-piece art (from the editor, `design.laser`), sheet layout, SVG
  validate.ts / export.ts  mesh check + STL parser / STL & 3MF writer
  qr.ts         QR code modules (qrcode-generator) as shape outlines, WLAN text
  params.ts, project.ts, imageEdit.ts
src/worker.ts       single shared Web Worker: holds WASM + images, runs builds, validates the actual STL bytes
src/workerClient.ts send/listen wrapper around the worker
src/tools/          cookie.ts (cutter UI), lettering.ts (editor/special page shell), tagEditor.ts (editor canvas), box.ts (laser box page), batch.ts (series from a list of names)
src/ui/             viewer (three.js), controls schema, image library (IndexedDB), pickers, image editor, project save/open, Kramuri upload
src/main.ts         top bar, start page, hash routes (#/ausstecher, #/neu/<tpl>, #/editor, #/spezial/<x>, #/schachtel[/<tpl>])
index.html          static DOM for all tools (ids referenced from TS)
```
- Worker protocol: `WorkerRequest`/`WorkerResponse` unions in `worker.ts`. Images are sent once, then only params. Mesh buffers are transferred.
- All 3D bodies go through manifold-3d; every result is re-parsed from STL and checked (edges, volume, shell count). Keep that invariant.
- Text is rasterised by the browser (canvas, 480 px) and traced like images → tests use pre-rendered rasters in `tests/fixtures/*` (regenerate via `scripts/texte/make-fixtures.mjs`).
- Bottle cap: the fit dimensions in `CAP_BODY` (lid cavity profile, ring centre and inner radius, pivots, pin play) are checked by `tests/cap.test.ts`; change them only with a test print.

## Product rules (check changes against them)
- A beginner gets a printable result in under a minute: pick a template, type a name, download.
- Not a clone of LightBurn, FreeCAD or Inkscape: only what flat maker parts need.
- Few settings: construction details (blade, wall thickness, eyelet wall) are constants in code; printer details belong in the slicer, the tool only knows the work area. Don't add user-facing knobs without a strong reason. Prices are the only settings added for maker features.
- Printable or honest: every result is checked as a mesh; what does not print is marked red and named.
- Editor model: at most two layers (base plate, top layer). Every element has exactly one effect (plate, raised, engraved, through); equal effects merge, there are no boolean buttons. Engraved always leaves at least 1 mm floor and is as deep as raised is high. Stencils get straight bridges (12 % of the font size) at the shortest place.
- Orientation (lying or stand-up at 90° or slanted ≥ 45°) is chosen when a part is created. Stand-ups print in one piece, standing; foot 3 mm high, 4 mm margin.
- What is made is chosen on the start page and stays fixed for that part.
- Little text in the UI: hints only where they carry a decision.
- Consistent look across tools: neutral grey UI, dark top bar, orange only for controls; warm tones only for the material in the preview (dough, wood). Sidebar sections with small uppercase headers, label left / input right.
- Bottle cap: the design sits in a fixed Ø 30 mm circle on the lid, printed face down. Flush = sunk 0.4 mm; raised = a 1.5 mm moat around the element recessed 0.4 mm. The content is a separate part in the same 3MF object (colour assigned in the slicer).
- Laser boxes: material first (thickness, fit, sheet), then dimensions, lid, design. No values in multiples of material thickness, no finger width or edge types; fit in five steps with a test piece instead of kerf. Each piece is designed in the normal editor (effects: engrave, through only).
- Projects: one self-contained file with own images and fonts embedded; built-in ones referenced by id. No migration of older formats while there are no users; the version number is enough.

## Conventions
- Code, identifiers, comments: English. UI strings: German. Docs: English. Filenames for downloads ASCII only (ä → ae).
- Comment style: short `//` or `/** */` explaining *why*; match existing density.
- Persisted keys are versioned (`shapesmith.params.v5`, `shapesmith.imageEdits.v2`, project format version 1) – bump + migrate/discard when shape changes.
- Preview colours: one colour per meaning, orange reserved for controls (`docs/reference.md` "Farben der Vorschau").
- Example images are own drawings (`src/ui/assets`); don't add third-party logos or models.
- Done = `npm run typecheck` + `npm test` + `npm run build` green. UI behaviour isn't covered by tests – say so.
