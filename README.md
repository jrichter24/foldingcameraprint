# Folding Photo Camera Print

Free web tool that turns any photos into a print-ready PDF with **square photos at exactly 36 × 36 mm**,
the size used by the
[Folding Photo Camera – Pop-out Album, No Glue](https://makerworld.com/en/models/3840333-folding-photo-camera-pop-out-album-no-glue#profileId-4436302)
on MakerWorld. One camera holds **14 photos**.

**Runs entirely in the browser.** Photos are never uploaded: decoding, editing and PDF creation happen on your own device.
It is a static website, so it can be hosted for free on GitHub Pages.

![Folding Photo Camera](img/camera.jpg)

![Folding Photo Camera Print – page layout with cut marks](preview/screenshot-tool.jpg)

## Features

- Photos in any common format: JPG, PNG, WEBP, AVIF, GIF, BMP and HEIC/HEIF (iPhone, via a WebAssembly decoder
  that is only loaded when needed). EXIF rotation is applied automatically.
- **Square mask:** drag and zoom the photo under a fixed square, rotate in 90° steps or freely (straighten ±45°),
  flip horizontally or vertically, adjust brightness, contrast and saturation. When rotating, the photo zooms in just
  enough that no empty corners are printed. Shows the print resolution in dpi and, for 36 mm photos, the area that stays visible in the camera.
- **Image editor:** [TOAST UI Image Editor](https://github.com/nhn/tui.image-editor) for filters, text, drawing,
  shapes, crop, flip and rotate.
- **Paper sizes:** A3, A4, A5, A6, Letter, Legal, 4×6 in, 5×7 in, 10×15 cm, 13×18 cm, portrait or landscape,
  adjustable photo size, gap and margin, as many pages as needed.
- **Cut marks:** corner marks, cutting lines for a paper trimmer and outlines. They can be combined and customised
  (length, offset, width, colour, dashed) and saved as your own presets. Marks never print over a photo.
- **Printer compensation:** brightens the mid-tones of the PDF only, for printers that print too dark.
- What you see is what you print: tiles, marks and layout on screen use the same code as the PDF.
- Photos and layout are kept in the browser (IndexedDB) until you remove them. No server, no cookies, no tracking.

![Square mask](preview/screenshot-mask.jpg)

## Publish on GitHub Pages (free)

1. Create a **public** repository and push the contents of this folder to the `main` branch
   (`index.html` must be in the root).
2. In the repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
   branch `main`, folder `/ (root)`, **Save**.
3. After a minute the tool is live at `https://<user>.github.io/<repo>/`.
4. Optional: put the repository URL into `config.js` (`githubUrl`) so a GitHub link appears in the header.

The empty `.nojekyll` file tells GitHub Pages to serve all files unchanged.

## Run locally

Just open `index.html` in your browser (double-click). No installation and no server needed.

If your browser blocks storage for local files, serve the folder instead, e.g. `python -m http.server 8099`,
and open <http://localhost:8099>.

### On a NAS (optional Docker)

```bash
docker compose up -d --build
```

This serves the same static files with nginx at `http://<host>:8099`. Processing still happens in the browser.

## Configuration

`config.js`:

| Key | Meaning |
|---|---|
| `version` | Shown in the header and in the PDF metadata |
| `githubUrl` | If set, a GitHub link is shown in the header and on the About page |
| `makerworldUrl` | Link to the Folding Photo Camera |

## Printing

- Print at **100 % / Actual size**. Turn off “Fit to page”, otherwise the photos come out smaller.
  The PDF also asks the viewer not to scale (`PrintScaling: None`).
- Measure the check ruler at the bottom of the page.
- Print one page on plain paper first and test a photo in the strip.

## How it works

| File | Purpose |
|---|---|
| `index.html`, `js/app.js`, `style.css` | User interface |
| `js/core.js` | Decoding, browser storage, rendering, page layout, cut marks, PDF |
| `about.html` | About page |
| `config.js` | Settings |
| `vendor/` | Third-party libraries with their license files |

Mask, rotation and sliders are non-destructive and applied when rendering. The sliders use the formulas of CSS
`brightness()`, `contrast()` and `saturate()`, so the live preview matches the PDF. Photos are rendered at 600 dpi
for the PDF.

Browser support: current Chrome, Edge, Firefox and Safari.

## Third-party components

| Component | License |
|---|---|
| [Cropper.js](https://github.com/fengyuanchen/cropperjs) 1.6.2 | MIT |
| [TOAST UI Image Editor](https://github.com/nhn/tui.image-editor) 3.15.3 (includes Fabric.js) | MIT |
| [TOAST UI Color Picker](https://github.com/nhn/tui.color-picker) 2.2.8 | MIT |
| [SortableJS](https://github.com/SortableJS/Sortable) 1.15.6 | MIT |
| [pdf-lib](https://github.com/Hopding/pdf-lib) 1.17.1 | MIT |
| [Inter](https://rsms.me/inter/) font 4 (via Fontsource), bundled | SIL Open Font License 1.1 |
| [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7 ([libheif](https://github.com/strukturag/libheif)) | LGPL-3.0, used unmodified as a separate file |

License texts are in `vendor/`.

---

“Folding Photo Camera” and “Folding Photo Camera Print” by JR-Design (Jens Richter).
