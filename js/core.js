/* Folding Photo Camera Print – core (browser only): storage, decoding, rendering, layout, cut marks, PDF.
   Everything runs locally in the browser; photos never leave the device. */
"use strict";
(function () {
  const WORK_EDGE = 4000;   // longest edge of the working copy
  const PRINT_DPI = 600;    // more does not help when printing
  const RULER_SPACE = 12;   // mm reserved at the bottom for the check ruler
  const MM = 72 / 25.4;     // PDF points per mm

  const PAPERS = {
    "A3": [297, 420], "A4": [210, 297], "A5": [148, 210], "A6": [105, 148],
    "Letter": [215.9, 279.4], "Legal": [215.9, 355.6],
    "Photo 4×6 in": [101.6, 152.4], "Photo 5×7 in": [127, 177.8],
    "Photo 10×15 cm": [100, 150], "Photo 13×18 cm": [130, 180],
  };

  // ------------------------------------------------------------ storage (IndexedDB)
  let dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((resolve, reject) => {
        const r = indexedDB.open("photoprint", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("blobs");
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      });
    }
    return dbPromise;
  }
  async function tx(mode, fn) {
    const d = await db();
    return new Promise((resolve, reject) => {
      const t = d.transaction("blobs", mode), st = t.objectStore("blobs");
      const req = fn(st);
      t.oncomplete = () => resolve(req ? req.result : undefined);
      t.onerror = () => reject(t.error);
      t.onabort = () => reject(t.error || new Error("Storage aborted (browser storage full?)"));
    });
  }
  const store = {
    put: (key, blob) => tx("readwrite", (s) => s.put(blob, key)),
    get: (key) => tx("readonly", (s) => s.get(key)),
    del: (prefix) => tx("readwrite", (s) => s.delete(IDBKeyRange.bound(prefix + "/", prefix + "/\uffff"))),
    keys: () => tx("readonly", (s) => s.getAllKeys()),
    clear: () => tx("readwrite", (s) => s.clear()),
  };

  // ------------------------------------------------------------ decoding
  let heifPromise = null;
  function loadHeif() {
    if (!heifPromise) {
      heifPromise = new Promise((resolve, reject) => {
        const s = document.createElement("script");
        s.src = "vendor/libheif/libheif-bundle.js";
        s.onload = async () => {
          try { const lib = typeof window.libheif === "function" ? await window.libheif() : window.libheif; resolve(lib); }
          catch (e) { reject(e); }
        };
        s.onerror = () => reject(new Error("HEIC decoder could not be loaded"));
        document.head.appendChild(s);
      });
    }
    return heifPromise;
  }
  function looksHeif(buf) {
    const b = new Uint8Array(buf.slice(4, 12));
    const t = String.fromCharCode(...b);
    return t.startsWith("ftyp") && /heic|heix|hevc|hevx|heim|heis|mif1|msf1|avif/.test(t.slice(4));
  }
  async function decodeHeif(buf) {
    const lib = await loadHeif();
    const dec = new lib.HeifDecoder();
    const imgs = dec.decode(new Uint8Array(buf));
    if (!imgs || !imgs.length) throw new Error("no image in HEIC file");
    const im = imgs[0], w = im.get_width(), h = im.get_height();
    const c = canvas(w, h), ctx = c.getContext("2d");
    const data = ctx.createImageData(w, h);
    await new Promise((resolve, reject) => im.display(data, (d) => d ? resolve() : reject(new Error("HEIC decoding failed"))));
    ctx.putImageData(data, 0, 0);
    for (const x of imgs) try { x.free(); } catch (e) { /* ignore */ }
    return c;
  }
  function canvas(w, h) { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; }

  // High-quality downscale: halve step by step, then the final step (avoids aliasing of a single big drawImage).
  function scaleTo(src, w, h) {
    let cur = src, cw = src.width, ch = src.height;
    while (cw / 2 >= w && ch / 2 >= h) {
      const c = canvas(cw / 2, ch / 2), x = c.getContext("2d");
      x.imageSmoothingQuality = "high"; x.drawImage(cur, 0, 0, c.width, c.height);
      cur = c; cw = c.width; ch = c.height;
    }
    const out = canvas(w, h), x = out.getContext("2d");
    x.imageSmoothingQuality = "high"; x.drawImage(cur, 0, 0, out.width, out.height);
    return out;
  }
  const toBlob = (c, q = 0.95) => new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error("encoding failed")), "image/jpeg", q));

  /** Any image file -> sRGB JPEG working copy (EXIF rotation applied, transparency on white, max 4000 px). */
  async function normalize(file) {
    const buf = await file.arrayBuffer();
    let src;
    try {
      src = await createImageBitmap(new Blob([buf], { type: file.type || "" }), { imageOrientation: "from-image" });
    } catch (e) {
      if (!looksHeif(buf) && !/\.(heic|heif|hif)$/i.test(file.name || "")) throw new Error("format not readable");
      src = await decodeHeif(buf);
    }
    let w = src.width, h = src.height;
    const k = Math.min(1, WORK_EDGE / Math.max(w, h));
    const flat = canvas(w, h), fx = flat.getContext("2d");
    fx.fillStyle = "#fff"; fx.fillRect(0, 0, w, h); fx.drawImage(src, 0, 0);
    if (src.close) src.close();
    const out = k < 1 ? scaleTo(flat, w * k, h * k) : flat;
    return { blob: await toBlob(out), w: out.width, h: out.height };
  }

  // ------------------------------------------------------------ rendering (same formulas as CSS filters)
  function adjust(data, brightness, contrast, saturation, gamma) {
    const lut = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) lut[v] = Math.round(255 * Math.pow(v / 255, 1 / gamma));
    const s = saturation;
    const m = [0.2126 + 0.7874 * s, 0.7152 - 0.7152 * s, 0.0722 - 0.0722 * s,
               0.2126 - 0.2126 * s, 0.7152 + 0.2848 * s, 0.0722 - 0.0722 * s,
               0.2126 - 0.2126 * s, 0.7152 - 0.7152 * s, 0.0722 + 0.9278 * s];
    const cl = (x) => x < 0 ? 0 : x > 1 ? 1 : x;
    for (let i = 0; i < data.length; i += 4) {
      let r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
      if (brightness !== 1) { r = cl(r * brightness); g = cl(g * brightness); b = cl(b * brightness); }
      if (contrast !== 1) { r = cl((r - 0.5) * contrast + 0.5); g = cl((g - 0.5) * contrast + 0.5); b = cl((b - 0.5) * contrast + 0.5); }
      if (s !== 1) {
        const r2 = cl(m[0] * r + m[1] * g + m[2] * b), g2 = cl(m[3] * r + m[4] * g + m[5] * b), b2 = cl(m[6] * r + m[7] * g + m[8] * b);
        r = r2; g = g2; b = b2;
      }
      data[i] = lut[Math.round(r * 255)]; data[i + 1] = lut[Math.round(g * 255)]; data[i + 2] = lut[Math.round(b * 255)];
    }
  }

  /** Render one item as a square canvas of px × px (flip, rotation, mask, sliders, optional printer gamma).
      The crop is stored in the bounding box of the flipped and rotated photo, like Cropper.js uses it. */
  async function render(item, blob, px, gamma = 1) {
    const bmp = await createImageBitmap(blob);
    const W = bmp.width, H = bmp.height;
    const deg = (item.rotation || 0) + (item.angle || 0), r = deg * Math.PI / 180;
    let c = Math.cos(r), s0 = Math.sin(r);
    if (Math.abs(c) < 1e-12) c = 0; if (Math.abs(s0) < 1e-12) s0 = 0;
    const ac = Math.abs(c), as = Math.abs(s0), bw = W * ac + H * as, bh = W * as + H * ac;
    const fx = item.flipH ? -1 : 1, fy = item.flipV ? -1 : 1;
    let s, x0, y0;
    if (!item.crop) { s = Math.min(W, H) / (ac + as); x0 = (bw - s) / 2; y0 = (bh - s) / 2; }
    else {
      const cr = item.crop; s = Math.max(1, Math.min(cr.w * bw, cr.h * bh));
      x0 = Math.min(Math.max(0, cr.x * bw), bw - s); y0 = Math.min(Math.max(0, cr.y * bh), bh - s);
    }
    const k = px / s;
    // pre-scale the whole photo so the crop ends up at about px (good quality for big reductions)
    let img = bmp;
    if (k < 0.5) { const c0 = canvas(W, H); c0.getContext("2d").drawImage(bmp, 0, 0); img = scaleTo(c0, W * k, H * k); }
    const out = canvas(px, px), x = out.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.fillStyle = "#fff"; x.fillRect(0, 0, px, px);
    x.scale(k, k);                       // box coordinates -> output pixels
    x.translate(-x0, -y0);
    x.translate(bw / 2, bh / 2);         // box = R · F · (p − centre) + box centre
    x.rotate(r);
    x.scale(fx, fy);
    x.translate(-W / 2, -H / 2);
    x.drawImage(img, 0, 0, img.width, img.height, 0, 0, W, H);
    if (bmp.close) bmp.close();
    const b = item.brightness ?? 1, ct = item.contrast ?? 1, sa = item.saturation ?? 1;
    if (b !== 1 || ct !== 1 || sa !== 1 || gamma !== 1) {
      x.setTransform(1, 0, 0, 1, 0, 0);
      const d = x.getImageData(0, 0, px, px); adjust(d.data, b, ct, sa, gamma); x.putImageData(d, 0, 0);
    }
    return out;
  }

  // ------------------------------------------------------------ layout and cut marks (mm, origin top left)
  function pageSize(lay) {
    const p = PAPERS[lay.paper]; if (!p) throw new Error("Unknown paper size: " + lay.paper);
    return lay.orientation === "landscape" ? [p[1], p[0]] : [p[0], p[1]];
  }
  function clipSegment(x1, y1, x2, y2, rects, tol) {
    const hor = Math.abs(y1 - y2) < 1e-9;
    let pieces = [hor ? [Math.min(x1, x2), Math.max(x1, x2)] : [Math.min(y1, y2), Math.max(y1, y2)]];
    for (const [rx, ry, s] of rects) {
      let lo, hi;
      if (hor) { if (!(ry - tol < y1 && y1 < ry + s + tol)) continue; lo = rx - tol; hi = rx + s + tol; }
      else { if (!(rx - tol < x1 && x1 < rx + s + tol)) continue; lo = ry - tol; hi = ry + s + tol; }
      const next = [];
      for (const [p, q] of pieces) {
        if (hi <= p || lo >= q) { next.push([p, q]); continue; }
        if (lo > p) next.push([p, lo]);
        if (hi < q) next.push([hi, q]);
      }
      pieces = next;
    }
    return pieces.filter(([p, q]) => q - p > 0.05).map(([p, q]) => hor ? [p, y1, q, y1] : [x1, p, x1, q]);
  }
  function cutLines(slots, S, W, H, marks) {
    const rects = slots.map((s) => [s.x, s.y, S]), lines = [];
    for (const m of marks) {
      const tol = m.width / 2 + 0.1, segs = [];
      if (m.type === "corners") {
        rects.forEach(([x, y], i) => {
          const others = rects.filter((_, j) => j !== i);
          for (const [cx, sx] of [[x, -1], [x + S, 1]]) for (const [cy, sy] of [[y, -1], [y + S, 1]]) {
            segs.push(...clipSegment(cx + sx * m.offset, cy, cx + sx * (m.offset + m.length), cy, others, tol));
            segs.push(...clipSegment(cx, cy + sy * m.offset, cx, cy + sy * (m.offset + m.length), others, tol));
          }
        });
      } else if (m.type === "outline") {
        rects.forEach(([x, y], i) => {
          const others = rects.filter((_, j) => j !== i), o = m.offset;
          const a = x - o, b = y - o, c = x + S + o, d = y + S + o;
          for (const sg of [[a, b, c, b], [a, d, c, d], [a, b, a, d], [c, b, c, d]]) segs.push(...clipSegment(...sg, others, tol));
        });
      } else if (m.type === "lines") {
        const r4 = (v) => Math.round(v * 1e4) / 1e4;
        const xs = [...new Set(rects.flatMap(([x]) => [r4(x), r4(x + S)]))].sort((a, b) => a - b);
        const ys = [...new Set(rects.flatMap(([, y]) => [r4(y), r4(y + S)]))].sort((a, b) => a - b);
        for (const x of xs) segs.push(...clipSegment(x, 0, x, H, rects, tol));
        for (const y of ys) segs.push(...clipSegment(0, y, W, y, rects, tol));
      }
      for (const [x1, y1, x2, y2] of segs) lines.push({ x1, y1, x2, y2, width: m.width, color: m.color, dashed: m.dashed });
    }
    return lines;
  }
  function computeLayout(lay, count) {
    const [W, H] = pageSize(lay), S = +lay.photo_mm, G = +lay.gap_mm, M = +lay.margin_mm;
    const bottom = M + (lay.ruler ? RULER_SPACE : 0);
    const cols = Math.floor((W - 2 * M + G + 1e-9) / (S + G)), rows = Math.floor((H - M - bottom + G + 1e-9) / (S + G));
    const res = { width: W, height: H, cols, rows, per_page: Math.max(0, cols * rows), photo_mm: S, gap_mm: G, pages: [], ruler: null, error: null };
    if (cols < 1 || rows < 1) {
      res.error = `A ${S} mm photo does not fit on ${lay.paper} ${lay.orientation} with ${M} mm margins.`;
      return res;
    }
    const gw = cols * S + (cols - 1) * G, gh = rows * S + (rows - 1) * G;
    const ox = (W - gw) / 2, oy = M + (H - M - bottom - gh) / 2;
    res.origin_x = ox; res.origin_y = oy;
    if (lay.ruler) { const len = W - 2 * M >= 104 ? 100 : 50; res.ruler = { x: (W - len) / 2, y: H - M - 7, length: len }; }
    const per = cols * rows, pages = Math.max(1, Math.ceil(count / per));
    for (let p = 0; p < pages; p++) {
      const n = count ? Math.min(per, count - p * per) : 0, slots = [];
      for (let k = 0; k < n; k++) slots.push({ x: ox + (k % cols) * (S + G), y: oy + Math.floor(k / cols) * (S + G) });
      res.pages.push({ slots, lines: cutLines(slots, S, W, H, lay.marks || []) });
    }
    return res;
  }

  // ------------------------------------------------------------ PDF (pdf-lib)
  function hexRgb(h) { const n = parseInt(h.slice(1), 16); return PDFLib.rgb((n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255); }
  /** items: [{item, blob}], progress(i, n) */
  async function makePdf(lay, entries, gamma, version, progress) {
    const L = computeLayout(lay, entries.length);
    if (L.error) throw new Error(L.error);
    const { PDFDocument, StandardFonts, PrintScaling, rgb } = PDFLib;
    const doc = await PDFDocument.create();
    const S = L.photo_mm, W = L.width, H = L.height, px = Math.round(S / 25.4 * PRINT_DPI);
    doc.setTitle(`Photos ${S} x ${S} mm`); doc.setCreator(`Folding Photo Camera Print v${version}`); doc.setProducer("Folding Photo Camera Print (pdf-lib)");
    try { doc.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None); } catch (e) { /* ignore */ }
    const font = await doc.embedFont(StandardFonts.Helvetica);
    let i = 0;
    for (const page of L.pages) {
      const pg = doc.addPage([W * MM, H * MM]);
      for (const slot of page.slots) {
        const { item, blob } = entries[i];
        const c = await render(item, blob, px, gamma);
        const jpg = await doc.embedJpg(new Uint8Array(await (await toBlob(c, 0.95)).arrayBuffer()));
        pg.drawImage(jpg, { x: slot.x * MM, y: (H - slot.y - S) * MM, width: S * MM, height: S * MM });
        i++; if (progress) progress(i, entries.length);
      }
      for (const l of page.lines) {
        pg.drawLine({ start: { x: l.x1 * MM, y: (H - l.y1) * MM }, end: { x: l.x2 * MM, y: (H - l.y2) * MM },
          thickness: l.width * MM, color: hexRgb(l.color), ...(l.dashed ? { dashArray: [1.5 * MM, 1 * MM] } : {}) });
      }
      if (L.ruler) {
        const r = L.ruler, y = (H - r.y) * MM, grey = rgb(0.3, 0.3, 0.3);
        pg.drawLine({ start: { x: r.x * MM, y }, end: { x: (r.x + r.length) * MM, y }, thickness: 0.3, color: grey });
        for (const k of [0, r.length]) pg.drawLine({ start: { x: (r.x + k) * MM, y: y - 2 * MM }, end: { x: (r.x + k) * MM, y: y + 2 * MM }, thickness: 0.3, color: grey });
        const t = `Check: ${r.length} mm. Print at 100 % / Actual size.`, size = 7;
        pg.drawText(t, { x: W / 2 * MM - font.widthOfTextAtSize(t, size) / 2, y: y - 4.5 * MM, size, font, color: grey });
      }
    }
    return new Blob([await doc.save()], { type: "application/pdf" });
  }

  window.PP = { PAPERS, store, normalize, render, computeLayout, makePdf, toBlob };
})();
