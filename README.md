# Folding Photo Camera Print

**A free, complete photo print tool that runs entirely in your browser.** Add your photos, crop them, decorate them with
stickers, text and frames, and get a print-ready PDF with every photo at exactly the right size – on any paper, from your
own printer.

It started as the companion tool for the
[Folding Photo Camera – Pop-out Album, No Glue](https://makerworld.com/en/models/3840333-folding-photo-camera-pop-out-album-no-glue#profileId-4436302)
on MakerWorld: by default it prints **square photos at exactly 36 × 36 mm**, and one camera holds **14 photos**.
Today it prints just as well **classic photo prints** (9 × 13, 10 × 15, 11 × 15, 11 × 17, 13 × 18 cm) or **any size you set**.

**Private by design.** Photos are never uploaded: decoding, editing and PDF creation happen on your own device.
No account, no server, no cookies, no tracking.

**▶ Use it online: <https://jrichter24.github.io/foldingcameraprint/>**

![Folding Photo Camera](img/camera.jpg)

## Quickstart

**Online:** open <https://jrichter24.github.io/foldingcameraprint/>. Nothing to install, and your photos still stay on your device.

**Offline on your computer:**

1. Download the ZIP: **Code → Download ZIP** on GitHub, or
   [foldingcameraprint-master.zip](https://github.com/jrichter24/foldingcameraprint/archive/refs/heads/master.zip).
2. Unzip it.
3. Double-click `index.html`. It opens in your browser and works without internet.

Then: **1** add photos, **2** adjust the settings if you like (optional), **3** download the PDF and print it at
**100 % / Actual size**.

![Folding Photo Camera Print – 14 photos of 36 × 36 mm on A4 with cut marks](preview/screenshot-tool.jpg)

## What you can do

| | |
|---|---|
| **Print any size** | 36 × 36 mm for the camera, photo prints from 9 × 13 to 13 × 18 cm, or your own square or rectangle |
| **Fill the page** | Portrait and landscape photos, turned and mixed automatically so that as many as possible fit |
| **Crop & adjust** | Mask in the shape of the print, zoom, rotate, straighten, flip, brightness, contrast, saturation, grid |
| **Decorate** | Stickers, text in 7 fonts or your own font, your own PNG images, simple and realistic wood or metal frames |
| **Cut cleanly** | Corner marks, cutting lines for a paper trimmer or outlines, and a check ruler for the print scale |
| **Print right** | Exact sizes in the PDF, any paper from A6 to A3, Letter and Legal, printer compensation for dark printers |

## Features

### Photos
- Any common format: JPG, PNG, WEBP, AVIF, GIF, BMP and HEIC/HEIF (iPhone, via a WebAssembly decoder that is only
  loaded when needed). EXIF rotation is applied automatically.
- Photos, settings, your own stickers and fonts are kept in the browser (IndexedDB) until you remove them.
- Drag tiles to reorder, or use the photo menu (click or tap a photo): crop & adjust, stickers & frame, image editor,
  move, duplicate, remove.

### Formats and layout
- **Formats:** 36 × 36 mm for the Folding Photo Camera (default), photo prints 9 × 13, 10 × 15, 11 × 15, 11 × 17 and
  13 × 18 cm, or your own square or rectangle.
- **Portrait or landscape per photo:** like the picture (Auto) or as you choose.
- **Layout:** Auto finds the layout with the most photos, also mixed portrait and landscape (e.g. 3 × 10 × 15 cm on A4
  with small margins). Or all portrait, or all landscape.
- **Photos per page:** as many as fit, or fewer, spread out evenly for easier cutting. If a number does not fit,
  the tool names a paper size that would hold it.
- **Paper sizes:** A3, A4, A5, A6, Letter, Legal, 4×6 in, 5×7 in, 10×15 cm, 13×18 cm, portrait or landscape,
  adjustable gap and margin, as many pages as needed.

![10 × 15 cm photo prints on A4: two portrait and one landscape per page, with realistic frames](preview/screenshot-formats.jpg)

### Crop & adjust
- Drag and zoom the photo under a fixed mask in the shape of the print, rotate in 90° steps or freely
  (straighten ±45°), flip horizontally or vertically. When rotating, the photo zooms in just enough that no empty
  corners are printed.
- Brightness, contrast and saturation; optional grid (thirds); the print resolution in dpi.
- For 36 mm photos: the area that stays visible in the camera.

![Crop & adjust with grid](preview/screenshot-mask.jpg)

### Stickers, text and frames
- **Stickers:** hearts, stars, sparkles, flowers, sun, cloud, balloon, crown, speech bubble, smiley and more, in any colour.
- **Text:** 7 bundled fonts (clean, handwritten, elegant, script, retro, poster, marker) or **your own font file**
  (TTF, OTF, WOFF).
- **Your own images:** PNG with transparency, e.g. a frame or a logo; can fill the whole print.
- **Frames:** simple (border, instant photo, line, rounded corners, hearts, stars, dots) or **realistic picture frames**
  (oak, walnut, white wood, silver, gold, black) with moulding, light and mitred corners. The wood and metal textures are
  computed in the browser, so they stay sharp at any size. One click uses a frame for all photos.
- Move, resize and turn with the mouse (wheel to resize, Shift + wheel to turn) or two fingers.
- Everything is drawn into the print: **the PDF holds one finished image per photo.**

![Stickers, handwritten text and an oak frame on a 10 × 15 cm print](preview/screenshot-stickers.jpg)

### Image editor
- [TOAST UI Image Editor](https://github.com/nhn/tui.image-editor) for filters, drawing, shapes, crop, flip and rotate.

### Printing
- **Cut marks:** corner marks, cutting lines for a paper trimmer and outlines. They can be combined and customised
  (length, offset, width, colour, dashed) and saved as your own presets. Marks never print over a photo.
- **Check ruler** at the bottom of the page to verify the print scale.
- **Printer compensation:** brightens the mid-tones of the PDF only, for printers that print too dark.
- What you see is what you print: tiles, marks and layout on screen use the same code as the PDF.

### Works everywhere
- Desktop and phone (touch: tap a photo for its menu, hold and drag to reorder, pinch stickers).
- Online on GitHub Pages, offline by double-click, or on your own server / NAS.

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
- Print one page on plain paper first. For the Folding Photo Camera, test a photo in the strip.
- For photo prints, use photo paper and the photo quality setting of your printer.

## How it works

| File | Purpose |
|---|---|
| `index.html`, `js/app.js`, `style.css` | User interface |
| `js/core.js` | Decoding, browser storage, geometry, rendering, page layout, cut marks, PDF |
| `js/deco.js` | Stickers, text, own images and frames (incl. the computed wood and metal textures) |
| `about.html` | About page |
| `config.js` | Settings |
| `vendor/` | Third-party libraries with their license files |

Mask, rotation, sliders, stickers and frames are non-destructive and applied when rendering, in this order: photo,
sliders, decoration, printer compensation. The sliders use the formulas of CSS `brightness()`, `contrast()` and
`saturate()`, so the live preview matches the PDF. Photos are rendered for the PDF at up to 600 dpi (at least 300 dpi,
not much more than the photo itself has).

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
