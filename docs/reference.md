# shapesmith – Reference

Detailed description of all areas (UI labels are quoted in German, as in the interface). Overview and getting started: [README](../README.md).

A lightweight browser tool that lets makers quickly create print-ready **Ausstecher** (cutter) **und Stempel** (stamps), **Anhänger** (tags), **Schriftzüge** (lettering), **Schilder** (signs), **Schablonen** (stencils) **und Aufsteller** (stand-ups) as well as **Flaschendeckel** (bottle caps) – entirely client-side.

The start page asks „Was möchtest du machen?“ (What do you want to make?): at the top the areas as a tab bar (Anhänger & Schrift (tags & lettering) · Ausstecher · Flaschendeckel · Laser; 2 × 2 on phones; the selected one is remembered: `shapesmith.homeArea`), below it the templates of that area as cards with a short subtitle; each one is print-ready immediately. **What is being made is chosen when the part is created and stays fixed** – to make something else, go back to the start page via „shapesmith“ at the top left.

| Group | Templates | Address |
|---|---|---|
| Anhänger | Name-Anhänger (name tag), Logo-Anhänger (logo tag) (editor) · Kachel-Anhänger (tile tag), Gelenk-Anhänger (articulated tag) (special templates) | `#/neu/name`, `#/neu/logo`, `#/spezial/kachel`, `#/spezial/gelenk` |
| Schriftzüge & Schilder | Schriftzug (lettering), Schild (sign), Schablone (stencil), Aufsteller (stand-up) (editor) | `#/neu/schriftzug`, `/schild`, `/schablone`, `/aufsteller` |
| Flaschendeckel | Flaschendeckel (editor with fixed circle) | `#/neu/deckel` |
| Ausstecher & Stempel | Aus Bild oder Logo (from image or logo) · Monogramm N (monogram N) | `#/ausstecher`, `#/ausstecher/monogramm-n` (opens the example image directly) |
| Schachteln (Laser) (boxes) | Offene Schachtel (open box), mit Deckel (with lid), mit Scharnier (with hinge), mit Fächern (with compartments), Herz-Schachtel (heart box), Runde Dose (round tin) | `#/schachtel/<offen\|deckel\|scharnier\|faecher\|herz\|rund>`, open: `#/schachtel` |
| Eigenes (own; in the Anhänger & Schriftzüge area) | Leer beginnen (start empty) | `#/neu/leer`; an opened project („Projekt öffnen …“ (open project) on the start page): `#/editor` |

Unknown addresses lead to the start page. **Uniform layout**: a bar at the top (shapesmith · title of the part · Speichern (save) · Einstellungen (settings) ⚙), the drawing area in the middle, the properties on the right, status and „Herunterladen“ (download) at the bottom; in the editor the tiles for adding elements are on the left. The work area (print bed) is set in the settings ⚙.

All areas share the worker (manifold-3d) and the 3D view; the 3D-printing areas additionally share the mesh check and 3MF/STL export, the boxes SVG export. Tags, signs, lettering and stencils are also available as **SVG (Laser)** (`tag.flat`, `partSheet`): outline and holes are cut (red), everything on it is engraved (black) – raised and engraved alike; without a plate the letters are the cut. Not available for stand-ups, tile/articulated tags and bottle caps (true 3D).

**Serie** (series; `src/tools/batch.ts`, link „Serie …“ next to the downloads in the editor): a list of names (one line per part) replaces the first text; each part is built like the one on screen (own, negative job IDs at the worker). Result: one 3MF with all parts in rows on the print bed (`to3mfSets`; multi-part parts such as bottle caps as one object per name) and – if the part can be laser-cut – the parts on the laser sheets (size taken from the box page) as SVG/ZIP. Names with a warning are listed.

**QR code** (tile in the editor, `src/core/qr.ts`, library `qrcode-generator`): a shape `shape: 'qr'` with content link/text or WLAN (network + password → `WIFI:` text). Error correction M, UTF-8. Effect raised, engraved or through (engraved for the laser). The modules overlap by 3 % (modules touching diagonally would otherwise not form one body). Warning below 1 mm module size.

**Consumption and costs** (`src/ui/costs.ts`, prices in the settings ⚙, `shapesmith.costs.v1`, default 25 €/kg filament, 3 € per laser sheet): for printing, grams of filament (volume × 1.24 g/cm³, counted as solid) and price in the status line; for the laser, sheet price, and in the details cut length and sheet utilisation (`sheetStats`). Also in the series.

**Saving and opening projects** (`src/core/project.ts`, `src/ui/project.ts`): „Speichern“ downloads `<Name>.shapesmith.json` (file name ASCII only, ä → ae); open via „Projekt öffnen …“ next to the heading of the start page or by dragging the file onto the page. Depending on the area, what is saved is the editor draft (with the template it came from), the special template with its values, or for the Ausstecher the image and settings. **Own images and own fonts are embedded** (image as data URL, font as base64), plus the edit of every image used – the file is complete on its own. Examples, symbols and built-in fonts are referenced by their ID, fonts installed on the machine only by name. On opening, images and fonts are added to the library (the same image is not created twice; changed IDs are updated in the draft). Format version 1; foreign, incomplete (also without `id`) or newer files are rejected with a message. No import of older formats or saved states (no users yet). Tests: `tests/project.test.ts`.

**Send to Kramuri** („An Kramuri senden“; `src/ui/kramuri.ts`, `src/ui/projectId.ts`): in the settings (⚙ at the top right) under „Kramuri“ enter address and API token (token in Kramuri under Einstellungen → Externe Tools (Settings → External tools)); „Verbinden“ (connect) checks both via `GET /api/v1/ping`. Stored in `shapesmith.kramuri.v1`. Only then „An Kramuri senden“ appears next to the downloads in all areas: `POST /api/v1/import` with 3MF (box: one SVG per sheet), project file, preview image (`Viewer.snapshot`, 512 px, no grid) and tags. The project ID (`id` in the project file, `shapesmith.projectIds.v1`) makes sending again update the same design; new template, new Ausstecher image or new box template = new ID. Errors (unreachable, wrong token, upload folder offline, too large) are shown below the button. Not tested automatically (needs a running Kramuri).

Building, tests and architecture: see [development.md](development.md).

## How valid STL files are ensured

1. **By construction:** All 3D bodies are created with manifold-3d, which by design yields closed 2-manifolds.
2. **Clean 2D data:** Clipper2 removes self-intersections; `simplify` removes tiny segments.
3. **Post-processing:** Booleans on coplanar faces can leave separate vertices at identical positions. These are welded, collapsed triangles are removed, and the result is imported into manifold-3d again – the import fails if the mesh is no longer manifold. Then it is simplified again; this repeats until neither duplicates nor zero-area triangles remain.
4. **Checking the export file:** After every computation the STL is actually generated, read back in (vertices welded exactly via float32) and checked: every edge exactly twice in opposite directions, no degenerate triangles, positive volume, expected number of bodies. The result is shown at the bottom in the status bar.
5. **Printability:** Inner lines below the minimum wall thickness are found by morphological opening and marked red. Loose parts are connected with bridges or reported.
6. **Crest test series:** `scripts/make_crests.py` generates own test crests with typical features of club logos (round badge with ring lettering, striped shield, multi-colour, monogram transparent, light on dark, thin lines, gradient with shadow, 96 px, JPEG artefacts). `tests/crests.test.ts` requires for each of them a valid single-body result without warnings in automatic mode.
7. **Tests:** `tests/core.test.ts` checks fixed cases (incl. automatic mode and blade profile) and 24 randomly generated motifs across all object types. Scope and seed are adjustable, e.g. `SEED=7 FUZZ=150 npm test`; the last run covered 270 random motifs without errors. The generated files were additionally cross-checked with trimesh (watertight, consistent orientation).

## Known limits

- A computation takes 0.5–3 s depending on the motif (the sloped cutting edge is the most expensive step).
- For photos, vectorisation via a threshold is limited – clear line drawings or silhouettes work best.
- Thresholds for baking (smallest detail, thinnest line) are estimates; the calibration pieces are meant to measure them.
- The bottle cap body has not been test-printed yet, and whether its 3MF opens as one object with two parts depends on the slicer.
- Sending to Kramuri from an HTTPS page only works with `http://localhost`, since browsers block plain-HTTP requests from HTTPS pages.

## Calibration

Limits such as smallest detail or thinnest line are assumptions. Two test pieces measure what is really possible with one's own printer or dough. They are built into the page (about 240 KB together) and found in the tools under **„Testdruck …“** (test print; at the bottom of the sidebar): a dialog with a labelled view (click enlarges), explanation and download (3MF) – in the Ausstecher the calibration stamp, for tags and text the line test.

**Calibration stamp** (Ausstecher & Stempel) – limits `minDetail` 3 mm, minimum distance 1.5 mm:
- Content (view in the dough, values increase away from the cut-off corner): lines 0.6–3 mm, gaps 0.6–3 mm, holes Ø 1–4 mm, dots Ø 1–4 mm, lettering sample „SHAPESMITH“ at 4 and 6 mm height (Ubuntu Medium)
- Size 75 × 76.5 mm, plate 3 mm, relief 2.4 mm (like the stamp for 6 mm dough), mirrored

**Line test** (tags & text) – limits `minLine` 0.5 mm and `minWall` 0.8 mm:
- Built like a tag: plate 2 mm, lines 1.5 mm raised, eyelet Ø 6 mm (also checks whether the key ring fits), 80 × 44 mm
- Gaps 0.3 / 0.4 / 0.5 / 0.6 / 0.7 / 0.8 / 1.0 mm, labelled: raised lines, gaps between two raised bars, free bridges at full height over windows in the plate (like a hairline between two letters without a base)

**Two limits for tags and text:** Raised lines on a plate (logo details, lettering on the contour plate) carry nothing, they only have to be printed – flagged only below `minLine` 0.5 mm (one track of a 0.4 mm nozzle). Without a plate the lettering holds the part together – there `minWall` 0.8 mm (two tracks) applies. The 0.8 mm originally comes from the Ausstecher (blade and embossing bridges have to withstand pressure). After the line test both values are replaced by measured ones.

**Generating:** `npm run calibration` (`scripts/calibration/build.sh`) builds both parts with mesh check, renders the views (those of the line test from the finished mesh) and puts 3MF and images into `src/assets/calibration`. Layouts: `layout.py` (stamp, needs Ubuntu Medium, only for layout changes; `layout.json` is included) and `linetest.py` (labelling in Montserrat ExtraBold from `src/assets/fonts`).

## Preview colours

The interface is neutral grey (dark top bar), only the material (dough, wood) has warm tones – one accent colour (orange) only for controls. One colour per meaning, orange is reserved for controls: cutting edge blue (line), inner contour dark brown (area), bridge green, filled violet hatched, problem (too thin / loose / removed) red with a dark border. In the 3D view the cutter is blue, the stamp caramel. In dark mode the same hues, graded lighter.

## Editor: tags, lettering, signs, stencils, stand-ups

One editor for everything except the Ausstecher and the special templates (`src/core/design.ts` model, `src/core/tag.ts` construction, `src/tools/tagEditor.ts` interface, page `#lt-app` in `src/tools/lettering.ts`).

### Model

A part has **at most two layers**: the **Grundplatte** (base plate) and the **Oberschicht** (top layer) above it. Each element has exactly one **Wirkung** (effect):

| Wirkung | Meaning | Default for |
|---|---|---|
| Platte (plate) | belongs to the base plate (equal effects merge) | drawn shapes outside a plate |
| Erhaben (raised) | stands on the plate | text, image next to other content, shapes entirely on a plate |
| Vertieft (engraved) | sunk into the plate, as deep as „Erhaben“ is high, but at least 1 mm floor | – |
| Durch (through) | goes through everything (stencil, cut-out) | hole |
| Logo-Platte (logo plate; image only) | outline becomes the plate, lines raised | an image alone (logo tag) |

- There are **no boolean buttons**: subtracting is „Vertieft“ or „Durch“, welding happens by itself.
- **Without a plate** the top layer is the whole part (Schriftzug). Text then holds itself together – property **Verbinden** (join) on the text (see below); „Vertieft“ and „Durch“ do not exist there.
- **Loch** (hole): effect „Durch“ with **Tiefe** (depth) *durch alles* (through everything) or *nur Oberschicht* (top layer only; opens only the raised part, the plate stays; where nothing is raised a hint appears).
- **Öse** (eyelet): flat at plate height, attaches to the nearest plate edge; **only with a plate** (without a plate it fuses with the first letter when printed) – the tile is then greyed out, with a reason.
- **Schablone** (stencil): islands of the plate (inner part of A, O, e) get **bridges** – a straight bar horizontally or vertically from the centre of the island, whichever reaches the plate by the shortest way; width 12 % of the font size, at least 1.5 × minimum wall thickness (`stencilBridges`). Without raised parts the plate is as thick as the whole part.
- **Thicknesses:** total thickness and „Erhaben“ (height of the top layer, default 1.5 mm) on the right at the part.

### Orientation: lying or stand-up

Chosen on creation (the meaning of the plate changes):

- **Liegend** (lying): the drawing area is the top view.
- **Aufsteller** (stand-up; template „Aufsteller“): the drawing area is the front view; the design is stood up (front = top side of the lying part), **vertical or slanted** (45–85°, on the right at the part, switchable at any time) and stands on a **Fuß** (foot; 3 mm high, 4 mm margin around the footprint, rounded corners). It stands on the baseline of the lowest text (or the lower edge) and sinks in far enough that round lower edges and the front edge are firmly seated in the foot even when tilted; whatever reaches below the table (descenders) is cut off. Printed in one piece, as it stands. The foot holds the letters together – they are not joined, only i and umlaut dots sit on their letter. The drawing area shows the foot as a band; the dimensions include it.
- The old variant „flach gedruckt mit Standsteg oder Standfläche“ (printed flat with a standing bar or base) (and „einzelnes Zeichen“ (single character)) has been dropped.

### Text without a plate: Verbinden

| Verbinden | Effect | Fonts |
|---|---|---|
| *Automatisch* | the lettering only; whatever does not connect by itself is joined | only connected script fonts (Pacifico, Leckerli One, Norican, Dancing Script, Cookie) – otherwise greyed out |
| *Auf Linie* (on a line) | a narrow line on the baseline holds everything: at least 2 mm or 6 % of the height wide above the baseline, reaches 0.8 mm (or 3 %) into the letters, round ends; parts it does not touch get a connecting stroke | any font, also several words |

New text without a plate gets *Automatisch* for script fonts, otherwise *Auf Linie*; if a font is chosen that does not connect by itself, it switches to *Auf Linie*.

- **Dots** (`lowerDots`): i, j and umlaut dots move to the nearest point *of a letter* below (not to the other umlaut dot) until they overlap it by a quarter of their height – so diagonally for slanted fonts.
- **Join automatically** (`joinLetters`): from left to right (by the centre of each part – a j reaches left with its curve) everything after a gap moves left until the connection is at least 1.5 × minimum wall thickness or 4 % of the height wide, at most 30 % of the height – this is how an „a“ slides under the bar of a „T“. First in 0.5 mm steps, then fine; comparison only with what is nearby. If it only touches or this is not enough, a short connecting stroke is placed between the nearest points (up to 12 % of the height). A part without contact within reach stays where it is. As many of the widest gaps as the text has spaces stay open – several words need *Auf Linie*, the message says so.
- **Known:** with some fonts the browser draws „ij“ as the ligature „ĳ“.
- **Test:** `tests/texte.test.ts` – for each script font every pair of adjacent lowercase letters (ab … yz), „äöüßij“ and every capital letter with „a“ (A … Ü), automatic and on a line: one body, no loose parts, valid mesh (550 cases, about half a minute). Rasters: `node scripts/texte/make-fixtures.mjs` (Chromium as in the tool). For inspection the test writes `test-results/texte-none.svg` and `texte-line.svg` (`SHEET_SCALE=3` for larger images).

### Templates

| Template | Design |
|---|---|
| Name-Anhänger | contour as plate, name (Pacifico) raised, eyelet on the left; 3.5 mm |
| Logo-Anhänger | image (heart) as logo plate, eyelet at the top; 3.5 mm |
| Schriftzug | name (Pacifico) without plate, joined automatically; 4 mm |
| Schild | rectangle that grows with the content (margin 6 mm), lettering (Titan One) raised, frame, one hole Ø 4 each on the left and right; 3 mm |
| Schablone | rectangle (margin 8 mm), text (Montserrat) through, bridges; 1.5 mm |
| Aufsteller | text (Titan One), vertical on a foot; 8 mm deep |
| Leer beginnen | empty area, lying |

A template is a finished design (`EDITOR_TEMPLATES` in `tagEditor.ts`); on opening, the text is selected and the text field is active – type, download. The title of the part (Anhänger, Schriftzug, Schild, Schablone, Aufsteller) appears at the top in the bar, at „← …“ on the right and in the file name.

### Interface

- **Left – adding:** tiles Text, Kreis (circle), Rechteck (rectangle), Vieleck (polygon), Stern (star), Herz (heart), Loch, Öse, Symbol … (symbol), Bild … (image); choose a tile, then click on the area (default size: rectangle 20 × 12, circle Ø 12, polygon and star 12, heart 12 × 10.5 mm, hole with the set diameter) or drag it out (Shift: equal width and height, Alt: from the centre). Afterwards the selection tool is active again. Below it the list „Elemente“ (elements) with the effect of each element (also selects hidden elements; groups as their own row).
- **Toolbar:** undo/redo, group/ungroup, **Ausrichten** (align; menu: left, centre, right, top, middle, bottom, distribute horizontally/vertically), Mittig (centre on the plate), delete, fit view. Buttons without effect are greyed out. Below 1240 px icons only.
- **Right – always exactly one thing:**
  - nothing selected → **the part**: plate (keine (none), Kontur (contour), Rechteck, Oval, Kreis, Herz, Stern, Kleeblatt (clover), Blume (flower), Krone (crown), Haus (house), Tanne (fir tree), Unendlich (infinity), „eigene Form“ (own shape)) or, for the stand-up, orientation and angle; width × height of the finished part (typing scales everything; margin, hole and eyelet stay the same in mm, corrected to within 0.05 mm); thickness or depth; Erhaben; Rahmen (frame).
  - something selected → **the element** with „← Titel“ to go back: text and font, **Wirkung** (buttons with a short explanation below), Verbinden (text without plate), **Größe** (size) W × H with lock (closed if text, images or slanted shapes are involved) and rotation – for several elements for all together –, plus what belongs to the type (lines, spacing, Einpassen (fit), symbol, corner radius, corners/points, „Wächst mit dem Inhalt“ (grows with the content) with margin, hole diameter and position).
- **Plate „keine“** removes the plate shapes and the eyelet (undo brings them back); logos become raised.
- **Drawing area:** grid always on, the finished part dimensioned like a drawing, its size below the selection; raised dark, engraved half-tone, „Durch“ as a dashed outline (the plate shows the opening).

There is no simple/pro switch, no numeric bar, no rulers and no measuring tool.

**Interaction:** Clicking selects (a group as a whole; Shift/Ctrl+click several, dragging a frame selects everything inside – groups only if they lie entirely inside the frame), double-click selects a single element in a group or, for text, jumps into the text field, right-click opens the context menu (Verdoppeln (duplicate), Löschen (delete), Gruppieren (group), Gruppierung aufheben (ungroup), Ausrichten, Alles auswählen (select all)). Dragging moves (Shift: horizontal/vertical only, Alt: without snapping); edges and centres snap to the plate and other elements, otherwise to the grid. Arrow keys 1 mm (Shift 0.1 mm), Del, Ctrl+D, Ctrl+A, Ctrl+G, Ctrl+U, Ctrl+Z/Y, Esc; mouse wheel zooms, space or middle mouse button + drag pans the view. While Alt is held, the distances of the selection to the edges of the part or to the element under the mouse are shown.

**Selection frame:** a single element has its own frame, rotated with it; several elements or a group have a common one. Corner handles scale proportionally, side handles stretch (only upright shapes), the round handle rotates (snaps at 0/90/180°, Shift: 15° steps). Hole and eyelet only change their position when scaling. Pure functions `scaleObjects`, `rotateObjects`, `canStretch` in `design.ts`, tested in `tests/design.test.ts`.

**Couplings**, as long as nothing is changed by hand: shapes with „wächst mit dem Inhalt“ enclose text, images and holes with their margin (rectangle uniformly, oval through the corners × √2, polygon/star/symbol in their proportions); text with „In die Form einpassen“ (fit into the shape) is set as large as possible into a fixed shape (`fitInPlate`); hole and eyelet with a side sit centred next to the content or at the free spot of a fixed shape.

**Checks** (in addition to mesh and bodies): raised content beyond the plate, a hole in the lettering, thin spots in the lettering (on the plate below 0.5 mm, without a plate below the minimum wall thickness 0.8 mm, each with the size from which it fits), fine lines in the image, plate narrower than 1.2 mm *where it breaks*, loose parts (without a plate with the hint to „Auf Linie“), eyelet without a plate, „Vertieft“/„Durch“ without a plate, „nur Oberschicht“ without anything raised below it, larger than the work area.

**Technical:** The browser draws the text onto a canvas (480 px font size) – shaping, kerning and the connections of script fonts come from its text engine. The contour is traced like images in the Ausstecher (marching squares, sub-pixel accurate) and only then scaled.

**Fonts:** nine embedded free fonts (SIL OFL or Apache 2.0, `src/assets/fonts/LICENSE.md`): Pacifico, Leckerli One, Norican, Dancing Script, Cookie (script, connected), Montserrat, Titan One, Luckiest Guy, Playfair Display. Plus the installed fonts (Chromium, „Installierte Schriften anzeigen“ (show installed fonts)) and own font files (TTF/OTF/WOFF/WOFF2, stored in the browser, embedded in project files).

**Discarded:** „each line as wide as the shape at its height“ for fitting; horseshoe, anchor, music note, moon, snowflake, paw and football as basic shapes; boolean buttons (replaced by the effects); simple/pro.

**Tests:** `tests/cap.test.ts` (bottle cap), `tests/tag.test.ts` (plates, effects, stencil, hole top layer only, eyelet, fitting, frame, stand-up, checks), `tests/texte.test.ts` (text without plate, all letters), `tests/lettering.test.ts` (images), with text rasters from Chromium (`tests/fixtures/lettering`, `tests/fixtures/texte`); `tests/flex.test.ts` for the special templates.

### Images in the editor

An image uses the image analysis of the Ausstecher (`printMotif` → `analyzeMotif`: colour detection, outline), but nothing of what a cookie needs: no baking rules, no reinforcing of thin lines, no tracing of edges and no removal of the outer line. What stands raised is always the colour itself – a symbol with holes (horseshoe, anchor) keeps its holes, a solid logo its areas. The image is analysed once at 100 mm and only scaled afterwards – smaller, it is the same image in small. Lines that become too thin to print as a result (more than 3 % of the line area narrower than the limit) are marked red, with the image height from which everything fits. Small raised remnants of the outer line at the edge (e.g. at the neck of the gingerbread man) are removed – criterion relative to the motif size (edge strip 2.5 %, area under 0.25 % of the outline). Effect *Logo-Platte*: the outline becomes the plate, the lines raised; *Erhaben*, *Vertieft*, *Durch*: the colour of the motif. The worker receives each image (in its current edit) only once. Tests: `tests/lettering.test.ts`.

## Flaschendeckel

Insect guard to clip onto beer bottles: clip ring, hinge and lid printed in one piece (print in place). The body is built from parameters (`src/core/capBody.ts`, `CAP_BODY`; only in the worker, once per session): lid with a groove for the bottle rim, centring pin and snap bead; C-shaped clip ring around the neck (inside Ø 24.8 mm); bar with two pins each (r 1.8 mm, 0.22 mm play) in the forks of lid and ring. Bed side z = 0, lid centre at 0,0, hinge towards +y. The fit dimensions are checked by `tests/cap.test.ts`; a test print is still pending.

The editor runs with `design.cap = { d }`: the area is a fixed **circle Ø 30 mm** (the flat outside of the lid is ~32.5 mm). Text, images (their lines or colour) and shapes are the content; „Einpassen“ fits into the circle. Whatever protrudes beyond the circle is cut off and marked red. There is nothing to set on the lid itself; holes and eyelets do not exist. Instead each element has the **Wirkung**:

| Wirkung | Construction |
|---|---|
| *Bündig* (flush; default) | sunk 0.4 mm (2 layers) into the lid, the surface stays smooth |
| *Erhaben* | in addition a moat of 1.5 mm around the element lies 0.4 mm lower: the element stands out (when printing, the printer bridges the moat) |

The lid is printed with the outside facing down; the content is mirrored for this so that it reads the right way round from the outside (top = towards the hinge). The lid is 1.5 mm thick at its thinnest point (groove inside).

The result is **two parts**, „Deckel“ (lid) and „Logo“, in a common position. The 3MF contains **one object made of two parts** (`to3mf(parts, assembly)`, `<components>`): in the slicer (Bambu Studio, OrcaSlicer, PrusaSlicer) assign each part its colour; the same colour for both also works. In addition one STL per part. The 3D view shows the lid turned over (outside up) in two colours. Tests: `tests/cap.test.ts`.

## Special templates

### Gelenk-Anhänger

Name made of thick block letters, each letter its own link, printed in one piece without supports – modelled on the well-known „Articulated Name Keychains“ (dimensions measured from such a 3MF). Only text (converted to capitals), height (10–30 mm) and the eyelet are adjustable; font (Luckiest Guy) and everything else are fixed and grow with the height (`FLEX` in `src/core/lettering.ts`, dimensions for 14 mm height):

- Letters 10 mm thick, lying, 0.8 mm gap at the narrowest point (they must not be closer than that for printing; a pair may move into each other by at most ¼ of the height).
- Between two letters a hinge, axis across the lettering (the name rolls up and down), 4 mm above the bed, centred on letter height: the right letter carries a roller (radius 4 mm, 2 mm wide) with a hole, and over its whole height a groove around the axis; the left one reaches with a block up to the axis, ends there in 45° lugs and holds a teardrop pin (radius 1.05 mm, tip up) through the hole. The left letter is cut free around the roller (1 mm play, 0.75 mm at the sides). The play is deliberately large – the links should also tilt a little.
- The hinges end 2 mm below the top: from above only the letters are visible. The preview shows them light.
- The eyelet is a roller with a hole (Ø 4.2 mm) on the left of the first letter.
- Ä, Ö, Ü: the dots are held by a hidden bridge below the top.

Tests: `tests/flex.test.ts` with letter rasters (`tests/fixtures/flex`) – one body per letter, valid meshes, hinges below the top.

### Kachel-Anhänger

Like the key tag on a plate, but each letter on its own plate – which makes it movable. All plates are rounded rectangles of equal size (at least square, as wide as the widest letter plus margin; margin 12 % of the height, at least 1.8 mm; corner radius 18 %), the letters stand centred on a common baseline 1.5 mm raised. Adjustable: text (upper and lower case), font (only those that look good as single letters on a plate: Luckiest Guy, Montserrat, Titan One, Playfair Display), height of the plates (14–40 mm), eyelet on the left with hole diameter (as with the key tag, connected with radii).

The hinges are the same hinge as for the Gelenk-Anhänger (roller with hole on the right plate, 45° lugs and teardrop pin on the left), scaled down so that it lies inside the plate under a closed top layer: plate 5.5 mm, axis 2.1 mm above the bed, roller r 2.1 mm, pin r 0.85 mm with 0.45 mm play, cut-out around the roller 0.5 mm, above it at least 0.8 mm top layer; 1 mm gap between the plates. From above only smooth plates are visible (`TILES` in `src/core/lettering.ts`). Tests: `tests/flex.test.ts` („letter tiles“).

## Monogramm N

An own example image (`src/ui/assets/monogram-n.svg`) made of two parts: on the left stem and diagonal, on the right the second stem, with a narrow gap at the foot. It checks that the outline bridges the gap (one cookie) while the notch between stem and diagonal stays open. Test: `tests/logo.test.ts` („monogram N“, fixture `tests/fixtures/monogram/n-1200.png` = the SVG rendered as in the tool).

## Image library and „Bild bearbeiten“

Each tool has **its own image library** – images and edits are not shared between the tools (`setImageScope` in `src/ui/images.ts`; the tool on screen sets the scope). The picker (`src/ui/imagePicker.ts`) shows:

- **Ausstecher:** examples (Monogramm N, Emblem, Emblem mit Schriftzug, Lebkuchenmann, Herz mit Punkt (heart with dot)) and own images
- **Editor and special templates:** symbols (first, as a compact grid), Monogramm N, emblem examples and own images

The symbols are own, simple drawings (SVG in `src/ui/assets/symbols`, black on white): Herz, Stern, Kleeblatt, Hufeisen (horseshoe), Unendlich, Blume, Pfote (paw), Krone, Haus, Anker (anchor), Musiknote (music note), Fußball (football), Mond (moon), Tanne, Schneeflocke (snowflake). Everything that is loaded, pasted, dragged in or generated as a text motif ends up in „Eigene Bilder“ (own images) of this tool (stored in the browser, IndexedDB; removable with ×).

**Bild bearbeiten** (Ausstecher: „Bearbeiten …“ next to the image; editor: „Bild bearbeiten …“ with the image selected) opens an editor above the preview:

- **Drehen** (rotate) in 90° steps and finely by angle (±45°, e.g. for logos photographed at a slant); the new corners get the background colour.
- **Zuschneiden** (crop): drag in the image, adjust at the handles, move the frame; „Zuschnitt aufheben“ (remove crop).
- **Farben entfernen** (remove colours): the detected colours are shown below as chips; clicking a chip or the image removes the colour or brings it back (removed areas are shown checkered). A colour that was not detected is added when clicking into the image. The background always stays; at least one colour must remain. Edges stay smooth: each pixel counts as a mix of two colours, only the removed share is replaced by the background.
- **Invertieren** (invert).

The edit is non-destructive: the original stays, only the description is stored (`localStorage` `shapesmith.imageEdits.v2`, per tool). After „Übernehmen“ (apply) it is recomputed immediately; edited images are marked in the picker. „Alles zurücksetzen“ (reset all) restores the original. Order: rotate → crop → colours → invert (`src/core/imageEdit.ts`, pure functions, tested in `tests/imageEdit.test.ts`).

## Boxes, envelopes, card holders (laser)

Boxes for laser cutting from sheet material (`src/core/box.ts` construction, `src/tools/box.ts` page `#box-app`). Models: makercase, boxes.py, gravolab – adopted only what a beginner needs: shape, dimensions, material, lid, compartments – and designing every part in the editor. Everything structural is fixed (constants `BOX`).

- **Rectangular:** five plates with finger joints (odd number, about 3 × material thickness wide, 8–20 mm). Each joint is a prism t × t along the edge, divided alternately; the lower corner cubes belong to the front and back walls. Tested: the plates fill the walls exactly – no overlap, no gap (`tests/box.test.ts`).
- **Round, heart:** base with slots, the wall is a strip with bending cuts (living hinge: cut rows 0.6 × t apart, bridges ≥ 2 mm, staggered) and tabs into the slots; the length is that of the wall centre. The seam lies at the straightest spot (glue it). Tightest bend `minBend` = max(6 mm, 2.5 × t); the heart is built from circles, tip and notch rounded with this radius. Wood up to 4 mm only.
- **Stülpdeckel** (slip-on lid): the same construction, turned over, 0.5 mm play per side; „Deckelrand“ (lid rim) = how far it overlaps.
- **Scharnier** (hinge; rectangular only, `hingeGeometry`): the lid lies flush between the side walls and turns on two pins t × t that belong to the lid, in round holes (Ø t·√2 + 0.3) of the side walls. Around the hole each side wall gets a round lug at the top rear; the axis sits far enough inside that the lug does not protrude. The back wall is lower by what the lid sweeps behind the axis; the front wall carries the lid and has a finger notch. No glue, no hardware: three walls plug together, insert the lid, last side wall. Tested: closed and opened up to 95°, the lid touches nothing. The 3D view shows it 70° open.
- **Schiebedeckel** (sliding lid; rectangular only): The lid slides over the lower front wall in a groove to the back wall. The groove is made of two glued-on parts per side wall: a guide from the base to below the lid and a strip (max(4 mm, 1.5 × t) high) flush at the top edge; play 0.3 mm at the sides, 0.4 mm upwards (`BOX.slidePlay`). Finger notch at the front of the lid. Inner dimensions apply between the guides (`boxWalls`). No compartments. 3D: lid pulled out a bit. Tested: no overlap, height of the front wall.
- **Templates without their own construction:** Spardose (money box; slip-on lid with coin slot 50 × 4 mm, „Durch“) and Tablett (tray; open, low, handle holes in the sides) – only dimensions and design.
- **Fächer** (compartments; rectangular only): dividers with slots up to half height, plugged into each other, inserted loosely, 1 mm below the rim.
- **Dimensions** inside (default) or outside; the switch converts the numbers, the box stays the same.
- **Material:** thickness 3 / 4 / 6 mm or measured. **Passung** (fit) step 1–5 = 0 … 0.2 mm kerf: every contour grows by half of it. The **Passungstest** (fit test; two combs with five slots, tighter with each step, digits engraved, as SVG via „Passungstest …“) shows the right step.
- **Designing parts:** each part (not the dividers) – click it in the cutting layout or on the right under „Gestalten“ (design) – opens the editor (`#/schachtel/teil/<id>`) with the outline of the part as a fixed area (`design.laser`, like the circle for the bottle cap): text, shapes, symbols, images, aligning, grouping as everywhere. Effect **Gravur** (engraving) or **Durch** (cut out); cut-outs stay `BOX.cutMargin` × t away from the edge (fingers), whatever reaches beyond is left out and marked red. „Fertig“ (done) leads back. What is designed is always the outside, as one sees it: parts whose outside lies down during assembly (base, back wall, left side, slip-on lid plate, lid rim of the tin) are cut mirrored – the engraving on the plate reads as drawn, the engraved side goes to the outside. Tested: position and reading direction of the engraving on every part in the finished model. Stored: `faces` per part ID. Own image library `laser`.
- **Platte** (sheet; default 400 × 300 mm, `shapesmith.laserSheet.v1`): parts in rows, rotated if possible, each into the first row with room, several sheets if needed (download then as ZIP). A part larger than the sheet is an error.
- **SVG:** unit mm, cut red (#ff0000, 0.1 mm), engraving filled black – directly for LightBurn, LaserGRBL, xTool, Inkscape.
- **Preview:** „Zuschnitt“ (cutting layout) shows the sheets (cut blue, engraving brown – the colours of the tools), „3D“ the finished box (slip-on lid next to it, hinged lid open, the bent wall with its cuts); „auseinander“ (exploded) pulls the parts apart.
- **Schubladen-Box** (drawer box; `spec.kind = 'drawers'`, outer dimensions, 1–6 drawers): case with an open front – a rectangular box, stood upright (`caseBox`: its base is the back wall; designs are rotated with `view` so that they stand upright on the outside – tested). Intermediate floors with two tenons each through slots in the sides; each drawer an open box with a front panel (fills the opening, 0.3 mm play) and a finger notch at the top of the panel and front wall; play 0.5 mm at the sides/back, 1.5 mm at the top (`BOX.drawer`). 3D: top drawer half open.
- **Rollladen-Box** (roller-shutter box; `'roll'`, outer dimensions): case as above; the front is a band with bending cuts across its length that runs in a track groove – on each side a glued-on track rail with a groove (t + 0.6 mm): vertical behind the front, an arc (radius max(15, 2 × tightest bend)), horizontal below the top up to just before the back wall. A panel at the top hides the arc (can be designed), at the bottom of the band a handle hole of 14 mm without cuts. Opens as far as the groove has room at the back (otherwise a warning). Wood up to 4 mm only. 3D: band bent along the groove (`rolled`), 60 % open. Tested: no overlap, closed and fully open.
- **Geld-Kuvert** (money envelope; `spec.kind = 'envelope'`, modelled on Laserpreneur „Money Envelope“): three glued layers – back, frame around the pocket, front. Dimensions = content (banknote 153 × 77, gift card, card A6, voucher DL or custom), inserted flat, 2 mm air, frame 8 mm (`BOX.env`). The flap hangs on an 8 mm glue strip at the top and folds on a bending hinge (`hingeRows`: cut rows across, 0.4 × t apart, bridges ≥ t, width `hingeWidth` ≈ 4.4 × t) over the upper frame. A notch at the bottom of back and frame for lifting; „Magnete“ (magnets): two holes Ø 6.2 in frame and flap. Can be designed: front (cut-outs only on the flap, not in the hinge) and back. 3D: flap 35° open.
- **Geschenkkarten-Halter** (gift card holder; `'cardholder'`, modelled on atomm „Sliding Gift Card Holder“): sleeve made of back, two frames (U, open on the right) and front; the card lies on a drawer (1 layer, 0.4 mm play per side, thumb hole Ø 20 below it) whose grip end is as wide as the sleeve and becomes exactly 4 × t thick with one grip plate below and two above – closed it is one block. Can be designed: front, back (cut-outs only above the channel, e.g. a window), top grip plate. 3D: drawer pulled out half way. Tested: the layers do not overlap.
- Stored is `shapesmith.box.v1`, in project files `box: { spec, faces }` with embedded own image and own font.
