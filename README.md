# Folding Photo Camera Print

Free web tool that turns any photos into a print-ready PDF with **square photos at exactly 36 × 36 mm**,
the size used by the
[Folding Photo Camera – Pop-out Album, No Glue](https://makerworld.com/en/models/3840333-folding-photo-camera-pop-out-album-no-glue#profileId-4436302)
on MakerWorld. One camera holds **14 photos**.
It also prints classic photo sizes such as **10 × 15 cm**, or any square or rectangle you set.

**Runs entirely in the browser.** Photos are never uploaded: decoding, editing and PDF creation happen on your own device.
It is a static website, so it can be hosted for free on GitHub Pages.

**▶ Use it online: <https://jrichter24.github.io/foldingcameraprint/>**

## Quickstart

**Online:** open <https://jrichter24.github.io/foldingcameraprint/>. Nothing to install, and your photos still stay on your device.

**Offline on your computer:**

1. Download the ZIP: **Code → Download ZIP** on GitHub, or
   [foldingcameraprint-master.zip](https://github.com/jrichter24/foldingcameraprint/archive/refs/heads/master.zip).
2. Unzip it.
3. Double-click `index.html`. It opens in your browser and works without internet.

Then: **1** add photos, **2** adjust the settings if you like (optional), **3** download the PDF and print it at
**100 % / Actual size**.

![Folding Photo Camera](img/camera.jpg)

![Folding Photo Camera Print – page layout with cut marks](preview/screenshot-tool.jpg)

## Features

- Photos in any common format: JPG, PNG, WEBP, AVIF, GIF, BMP and HEIC/HEIF (iPhone, via a WebAssembly decoder
  that is only loaded when needed). EXIF rotation is applied automatically.
- **Formats:** 36 × 36 mm for the Folding Photo Camera (default), photo prints 9 × 13, 10 × 15, 11 × 15, 11 × 17 and 13 × 18 cm,
  or your own square or rectangle. Rectangular photos are printed portrait or landscape like the picture (or as you choose),
  and turned on the page so that as many as possible fit. **Layout:** Auto (most photos, also mixed portrait and landscape,
  e.g. 3 × 10 × 15 cm on A4 with small margins), all portrait or all landscape.
  **Photos per page:** as many as fit, or fewer, spread out for easier cutting.
- **Mask:** drag and zoom the photo under a fixed mask in the shape of the print, rotate in 90° steps or freely (straighten ±45°),
  flip horizontally or vertically, adjust brightness, contrast and saturation. When rotating, the photo zooms in just
  enough that no empty corners are printed. Shows the print resolution in dpi and, for 36 mm photos, the area that stays visible in the camera.
- **Stickers & frame:** hearts, stars, sparkles, flowers and more, text (7 bundled fonts or your own font file: TTF, OTF, WOFF), your own PNG images with
  transparency (e.g. a frame or a logo, can fill the whole print) and frames: simple (border, instant photo, line, rounded corners,
  hearts, stars, dots) or realistic picture frames (oak, walnut, white wood, silver, gold, black) with moulding, light and mitred
  corners. The wood and metal textures are computed in the browser, so they stay sharp at any size and need no image files. Move, resize and turn them with the mouse or two fingers. Everything is drawn into the print,
  so the PDF holds one finished image per photo. Your own images stay in the browser for later prints.
- **Image editor:** [TOAST UI Image Editor](https://github.com/nhn/tui.image-editor) for filters, text, drawing,
  shapes, crop, flip and rotate.
- **Paper sizes:** A3, A4, A5, A6, Letter, Legal, 4×6 in, 5×7 in, 10×15 cm, 13×18 cm, portrait or landscape,
  adjustable gap and margin, as many pages as needed.
- **Cut marks:** corner marks, cutting lines for a paper trimmer and outlines. They can be combined and customised
  (length, offset, width, colour, dashed) and saved as your own presets. Marks never print over a photo.
- **Printer compensation:** brightens the mid-tones of the PDF only, for printers that print too dark.
- What you see is what you print: tiles, marks and layout on screen use the same code as the PDF.
- Photos and layout are kept in the browser (IndexedDB) until you remove them. No server, no cookies, no tracking.

![Mask](preview/screenshot-mask.jpg)

## Publish on GitHub Pages (free)

1. Create a **public** repository and push the contents of this folder to the `main` branch
   (`index.html` must be in the root).
2. In the repository: **Settings → Pages → Build and deployment → Source: Deploy from a branch**,
   branch `main`, folder `/ (root)`, **Save**.
3. After a minute the tool is live at `https://<user>.github.io/<repo>/`.
4. Optional: put the repository URL into `config.js` (`githubUrl`) so a GitHub link appears in the sidebar.

The empty `.nojekyll` file tells GitHub Pages to serve all files unchanged.

## Troubleshooting: local files

If your browser blocks storage for files opened by double-click, serve the folder instead, e.g.
`python -m http.server 8099`, and open <http://localhost:8099>.

## Docker (very optional)

Not needed to use the tool. Only if you want to host it yourself, e.g. on a NAS:

```bash
docker compose up -d --build
```

This serves the same static files with nginx at `http://<host>:8099`. Processing still happens in the browser.

## Configuration

`config.js`:

| Key | Meaning |
|---|---|
| `version` | Shown on the About page and in the PDF metadata |
| `githubUrl` | If set, a GitHub link is shown in the sidebar and on the About page |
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
| Fonts for text stickers (via Fontsource), bundled: [Caveat](https://github.com/googlefonts/caveat), [Playfair Display](https://github.com/clauseggers/Playfair), [Dancing Script](https://github.com/googlefonts/DancingScript), [Pacifico](https://github.com/googlefonts/Pacifico), [Bebas Neue](https://github.com/dharmatype/Bebas-Neue) | SIL Open Font License 1.1 |
| [Permanent Marker](https://fonts.google.com/specimen/Permanent+Marker) font (via Fontsource), bundled | Apache License 2.0 |
| [libheif-js](https://github.com/catdad-experiments/libheif-js) 1.23.7 ([libheif](https://github.com/strukturag/libheif)) | LGPL-3.0, used unmodified as a separate file |

License texts are in `vendor/`.

## License

The code of Folding Photo Camera Print is released under the [MIT License](LICENSE).

- Third-party libraries in `vendor/` keep their own licenses (see the table above).
- Not covered by the MIT License: the renderings of the camera in `img/` and the name “Folding Photo Camera”.
  The 3D model itself is published on [MakerWorld](https://makerworld.com/en/models/3840333-folding-photo-camera-pop-out-album-no-glue#profileId-4436302)
  under its own license.

---

“Folding Photo Camera” and “Folding Photo Camera Print” by JR-Design (Jens Richter).
