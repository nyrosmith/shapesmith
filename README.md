<h1 align="center">
  <img src="docs/images/logo.svg" alt="" height="56"><br>
  shapesmith
</h1>

<p align="center"><b>Turn a name, a logo or a sketch into a printable part, right in your browser.</b><br>
Cookie cutters, key tags, signs and stencils for 3D printing, and boxes for the laser cutter.</p>

<p align="center">
  <a href="https://nyrosmith.github.io/shapesmith/"><b>▶ Open shapesmith</b></a>
</p>

<p align="center">
  <a href="https://github.com/nyrosmith/shapesmith/releases"><img src="https://img.shields.io/github/v/release/nyrosmith/shapesmith" alt="Release"></a>
  <img src="https://img.shields.io/badge/runs%20in-the%20browser-d24a0c" alt="Runs in the browser">
  <img src="https://img.shields.io/badge/UI-German-555" alt="UI: German">
  <a href="LICENSE"><img src="https://img.shields.io/github/license/nyrosmith/shapesmith" alt="License: MIT"></a>
</p>

![Start page: pick what you want to make](docs/images/home.png)

## What is it?

Many small maker projects start with "I just need a…": a cookie cutter in the shape of a logo, a key tag with a name on it, a sign for the workshop, a box that fits a gift card. Modelling these in CAD takes far longer than printing them. **shapesmith** turns them into a few clicks: pick a template, type a name or drop in an image, adjust the size and download a ready-to-slice file.

**Who is it for?** Hobbyists with a 3D printer or a laser cutter who want quick, good-looking results without learning CAD. Nothing to install and no account: everything is computed in your browser, and no file ever leaves your machine.

> The user interface is in German.

## Highlights

- **Cookie cutters and stamps** from any image or logo: automatic tracing, imprinted inner lines, a bevelled blade and a wall-thickness check.
- **Editor for key tags, lettering, signs, stencils and stand-ups**, built from text, shapes, images and QR codes. Every element is raised, engraved or cut through.
- **Laser-cut boxes** with finger joints, hinges, sliding lids, drawers, compartments and flex walls, plus envelopes and card holders, exported as SVG.
- **Specials:** an insect-proof bottle cap that clips onto a beer bottle, articulated name keychains and letter tiles.
- **Checked before you print:** every 3D part is validated (closed mesh, positive volume, no loose pieces) before it can be downloaded.
- **Practical extras:** a series of tags from a list of names, filament and material cost estimates, calibration test pieces, and projects saved as a single file.

| Name tag editor | Cookie cutter | Laser-cut box |
|---|---|---|
| ![Editor with a name tag](docs/images/editor-name-tag.png) | ![Cookie cutter in 3D](docs/images/cookie-cutter-3d.png) | ![Box with hinged lid in 3D](docs/images/laser-box-3d.png) |

## Getting started

1. Open **[nyrosmith.github.io/shapesmith](https://nyrosmith.github.io/shapesmith/)**.
2. Choose an area (tags & lettering, cookie cutters, bottle cap, laser) and a template.
3. Type your text or drop in an image and adjust the size.
4. Click **Herunterladen** (download) to get a 3MF/STL for your slicer or an SVG for the laser.

**Offline use:** shapesmith is a single, self-contained HTML file. Save the page with `Ctrl+S` as *Webpage, HTML only* (or build it yourself, see [Development](docs/development.md)) and open the saved file in your browser any time, no internet needed.

## Documentation

- [Reference](docs/reference.md): every area and option in detail, calibration, known limits
- [Development](docs/development.md): build, tests, architecture

## Status

Version 1.0. A computation takes 0.5–3 s depending on the motif. Clear line drawings and silhouettes trace best; photos work poorly. Feedback and bug reports are welcome in [Issues](https://github.com/nyrosmith/shapesmith/issues).

## Related projects

shapesmith is part of a small set of tools for makers:

- [Kramuri](https://github.com/nyrosmith/kramuri): a self-hosted library for your maker files. shapesmith can send finished parts straight to it.
- [snaptrace](https://github.com/nyrosmith/snaptrace): photograph a part and get a to-scale contour
- [Nyro UI](https://github.com/nyrosmith/freecad-nyroui): a modern, switchable interface for FreeCAD

## License

MIT, see [LICENSE](LICENSE). Bundled fonts keep their own licenses (SIL Open Font License 1.1, Apache License 2.0), see [src/assets/fonts/LICENSE.md](src/assets/fonts/LICENSE.md). Runtime libraries: three.js (MIT), manifold-3d (Apache-2.0), fflate (MIT), qrcode-generator (MIT).
