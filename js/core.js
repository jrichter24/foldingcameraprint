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

  // Photo formats: A = short side, B = long side (mm). "square" and "rect" are set by the user.
  const FORMATS = {
    camera: { label: "36 × 36 mm", A: 36, B: 36 },
    "9x13": { label: "9 × 13 cm", A: 90, B: 130 },
    "10x15": { label: "10 × 15 cm", A: 100, B: 150 },
    "11x15": { label: "11 × 15 cm", A: 110, B: 150 },
    "11x17": { label: "11 × 17 cm", A: 110, B: 170 },
    "13x18": { label: "13 × 18 cm", A: 130, B: 180 },
  };

  // ------------------------------------------------------------ geometry (also used by the mask in app.js)
  // "Box" = bounding box of the flipped and rotated photo: the coordinate space of the stored crop (like Cropper.js).
  // "View" = what is under the mask, in photo pixels: centre (px, py), width w and height h (w / h = aspect of the print).
  function geo(it) {
    const W = it.w, H = it.h, deg = (it.rotation || 0) + (it.angle || 0), r = deg * Math.PI / 180;
    let c = Math.cos(r), s = Math.sin(r);
    if (Math.abs(c) < 1e-12) c = 0; if (Math.abs(s) < 1e-12) s = 0;
    const ac = Math.abs(c), as = Math.abs(s);
    return { W, H, deg, c, s, ac, as, k: ac + as, bw: W * ac + H * as, bh: W * as + H * ac, fx: it.flipH ? -1 : 1, fy: it.flipV ? -1 : 1 };
  }
  function toBox(g, px, py) {
    const dx = (px - g.W / 2) * g.fx, dy = (py - g.H / 2) * g.fy;
    return [g.c * dx - g.s * dy + g.bw / 2, g.s * dx + g.c * dy + g.bh / 2];
  }
  function fromBox(g, X, Y) {
    const u = X - g.bw / 2, v = Y - g.bh / 2;
    return [(g.c * u + g.s * v) * g.fx + g.W / 2, (-g.s * u + g.c * v) * g.fy + g.H / 2];
  }
  // largest view of aspect a (= w / h) that fits on the rotated photo
  function maxView(g, a) {
    const h = Math.min(g.W / (a * g.ac + g.as), g.H / (a * g.as + g.ac));
    return { w: a * h, h };
  }
  // stored crop -> view of aspect a; a crop of another aspect keeps its centre and area (e.g. after a format change)
  function cropToView(g, cr, a = 1) {
    if (!cr) { const m = maxView(g, a); return { px: g.W / 2, py: g.H / 2, w: m.w, h: m.h }; }
    const cw = cr.w * g.bw, ch = cr.h * g.bh, [px, py] = fromBox(g, cr.x * g.bw + cw / 2, cr.y * g.bh + ch / 2);
    const h = Math.sqrt(cw * ch / a);
    return { px, py, w: a * h, h };
  }
  function viewToCrop(g, v) {
    const [X, Y] = toBox(g, v.px, v.py);
    return { x: (X - v.w / 2) / g.bw, y: (Y - v.h / 2) / g.bh, w: v.w / g.bw, h: v.h / g.bh };
  }
  // keep the whole mask on the photo (no empty corners): limit the size, then push the centre back inside
  function coverView(g, v) {
    const a = v.w / v.h, f = Math.min(1, maxView(g, a).h / v.h), w = v.w * f, h = v.h * f;
    const ex = (w * g.ac + h * g.as) / 2, ey = (w * g.as + h * g.ac) / 2;
    const cl = (x, lo, hi) => lo > hi ? (lo + hi) / 2 : Math.min(Math.max(x, lo), hi);
    return { px: cl(v.px, ex, g.W - ex), py: cl(v.py, ey, g.H - ey), w, h };
  }
  // orientation of one photo in a format: "square", or "portrait"/"landscape" (auto = like the photo after 90° turns)
  function itemOrient(item, A, B) {
    if (Math.abs(A - B) < 1e-9) return "square";
    if (item.orient === "portrait" || item.orient === "landscape") return item.orient;
    const turned = ((item.rotation || 0) % 180) !== 0, w = turned ? item.h : item.w, h = turned ? item.w : item.h;
    return w > h ? "landscape" : "portrait";
  }
  // printed size of one photo in mm, in its own orientation
  function itemSize(item, A, B) { return itemOrient(item, A, B) === "landscape" ? { w: B, h: A } : { w: A, h: B }; }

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

  // ------------------------------------------------------------ filters: colour matrices (3 × 4: r g b offset per row), on values 0 … 1
  // The mask shows the same matrix live (SVG feColorMatrix), so preview, tiles and PDF match.
  const LUM = [0.2126, 0.7152, 0.0722];
  const grey = (c = 1, o = 0) => [0, 1, 2].flatMap(() => [...LUM.map((v) => v * c), o]);
  const FILTERS = {
    none: { name: "None", m: null },
    bw: { name: "Black & white", m: grey() },
    bwhard: { name: "B&W contrast", m: grey(1.35, -0.175) },
    sepia: { name: "Sepia", m: [0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0] },
    warm: { name: "Warm", m: [1.08, 0.02, 0, 0.01, 0, 1.0, 0, 0.005, 0, 0, 0.86, 0] },
    cool: { name: "Cool", m: [0.9, 0, 0, 0, 0, 0.99, 0.02, 0, 0, 0.02, 1.1, 0.02] },
    vintage: { name: "Vintage", m: [0.62, 0.32, 0.1, 0.06, 0.2, 0.66, 0.1, 0.05, 0.16, 0.28, 0.46, 0.06] },
    fade: { name: "Faded", m: [0.78, 0.07, 0.02, 0.08, 0.04, 0.8, 0.03, 0.08, 0.03, 0.07, 0.76, 0.1] },
    vivid: { name: "Vivid", m: [1.32, -0.29, -0.03, -0.0, -0.06, 1.12, -0.06, 0, -0.06, -0.29, 1.35, 0] },
  };
  /** matrix of a filter at a strength (0 … 1), blended with "no change" */
  function filterMatrix(key, strength = 1) {
    const f = FILTERS[key]; if (!f || !f.m) return null;
    const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0], t = Math.max(0, Math.min(1, strength));
    return f.m.map((v, i) => I[i] + (v - I[i]) * t);
  }
  function applyMatrix(data, m) {
    const lut = (x) => x < 0 ? 0 : x > 255 ? 255 : x;
    for (let i = 0; i < data.length; i += 4) {
      const r = data[i] / 255, g = data[i + 1] / 255, b = data[i + 2] / 255;
      data[i] = lut((m[0] * r + m[1] * g + m[2] * b + m[3]) * 255 + 0.5);
      data[i + 1] = lut((m[4] * r + m[5] * g + m[6] * b + m[7]) * 255 + 0.5);
      data[i + 2] = lut((m[8] * r + m[9] * g + m[10] * b + m[11]) * 255 + 0.5);
    }
  }

  /** Render one item as a canvas of pxW × pxH (flip, rotation, mask, sliders, optional printer gamma).
      turn = true: the result is turned 90° clockwise (a landscape photo in a portrait slot, or the other way round).
      mmW = printed width in mm (for frame widths); stickers, text, own images and the frame are drawn into the same image. */
  async function render(item, blob, pxW, pxH, gamma = 1, turn = false, mmW = 0) {
    const bmp = await createImageBitmap(blob);
    const g = geo({ ...item, w: bmp.width, h: bmp.height }), W = g.W, H = g.H, a = pxW / pxH;
    const v = coverView(g, cropToView(g, item.crop, a)), [X, Y] = toBox(g, v.px, v.py);
    const x0 = X - v.w / 2, y0 = Y - v.h / 2, k = pxW / v.w;
    // pre-scale the whole photo so the crop ends up at about the output size (good quality for big reductions)
    let img = bmp;
    if (k < 0.5) { const c0 = canvas(W, H); c0.getContext("2d").drawImage(bmp, 0, 0); img = scaleTo(c0, W * k, H * k); }
    const out = canvas(pxW, pxH), x = out.getContext("2d");
    x.imageSmoothingQuality = "high";
    x.fillStyle = "#fff"; x.fillRect(0, 0, pxW, pxH);
    x.scale(k, k);                       // box coordinates -> output pixels
    x.translate(-x0, -y0);
    x.translate(g.bw / 2, g.bh / 2);     // box = R · F · (p − centre) + box centre
    x.rotate(g.deg * Math.PI / 180);
    x.scale(g.fx, g.fy);
    x.translate(-W / 2, -H / 2);
    x.drawImage(img, 0, 0, img.width, img.height, 0, 0, W, H);
    if (bmp.close) bmp.close();
    const b = item.brightness ?? 1, ct = item.contrast ?? 1, sa = item.saturation ?? 1;
    x.setTransform(1, 0, 0, 1, 0, 0);
    // 1. the sliders and the filter change only the photo …
    const fm = filterMatrix(item.filter, item.filterStrength ?? 1);
    if (b !== 1 || ct !== 1 || sa !== 1 || fm) {
      const d = x.getImageData(0, 0, pxW, pxH);
      if (b !== 1 || ct !== 1 || sa !== 1) adjust(d.data, b, ct, sa, 1);
      if (fm) applyMatrix(d.data, fm);
      x.putImageData(d, 0, 0);
    }
    // 2. … then frame, stickers and own images on top (transparency is blended here: the result is one flat image) …
    if (item.deco && window.DECO && !DECO.empty(item.deco)) await DECO.draw(x, item.deco, pxW, pxH, mmW ? pxW / mmW : pxW / 36);
    // 3. … and printer compensation for the whole print
    if (gamma !== 1) { const d = x.getImageData(0, 0, pxW, pxH); adjust(d.data, 1, 1, 1, gamma); x.putImageData(d, 0, 0); }
    if (!turn) return out;
    const t = canvas(pxH, pxW), tx = t.getContext("2d");
    tx.translate(pxH, 0); tx.rotate(Math.PI / 2); tx.drawImage(out, 0, 0);
    return t;
  }
  /** What a slot shows for one item: size of the photo in mm, whether it is turned, and the slot size. */
  function slotFit(item, lay, slot) {
    const sz = itemSize(item, lay.A, lay.B), o = itemOrient(item, lay.A, lay.B);
    const slotPortrait = slot.h > slot.w + 1e-9, slotLandscape = slot.w > slot.h + 1e-9;
    const turn = (o === "landscape" && slotPortrait) || (o === "portrait" && slotLandscape);
    return { w: sz.w, h: sz.h, turn };
  }

  // ------------------------------------------------------------ layout and cut marks (mm, origin top left)
  function pageSize(lay) {
    const p = PAPERS[lay.paper]; if (!p) throw new Error("Unknown paper size: " + lay.paper);
    return lay.orientation === "landscape" ? [p[1], p[0]] : [p[0], p[1]];
  }
  function clipSegment(x1, y1, x2, y2, rects, tol) {
    const hor = Math.abs(y1 - y2) < 1e-9;
    let pieces = [hor ? [Math.min(x1, x2), Math.max(x1, x2)] : [Math.min(y1, y2), Math.max(y1, y2)]];
    for (const [rx, ry, rw, rh] of rects) {
      let lo, hi;
      if (hor) { if (!(ry - tol < y1 && y1 < ry + rh + tol)) continue; lo = rx - tol; hi = rx + rw + tol; }
      else { if (!(rx - tol < x1 && x1 < rx + rw + tol)) continue; lo = ry - tol; hi = ry + rh + tol; }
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
  function cutLines(slots, W, H, marks) {
    const rects = slots.map((s) => [s.x, s.y, s.w, s.h]), lines = [];
    for (const m of marks) {
      const tol = m.width / 2 + 0.1, segs = [];
      if (m.type === "corners") {
        rects.forEach(([x, y, SW, SH], i) => {
          const others = rects.filter((_, j) => j !== i);
          for (const [cx, sx] of [[x, -1], [x + SW, 1]]) for (const [cy, sy] of [[y, -1], [y + SH, 1]]) {
            segs.push(...clipSegment(cx + sx * m.offset, cy, cx + sx * (m.offset + m.length), cy, others, tol));
            segs.push(...clipSegment(cx, cy + sy * m.offset, cx, cy + sy * (m.offset + m.length), others, tol));
          }
        });
      } else if (m.type === "outline") {
        rects.forEach(([x, y, SW, SH], i) => {
          const others = rects.filter((_, j) => j !== i), o = m.offset;
          const a = x - o, b = y - o, c = x + SW + o, d = y + SH + o;
          for (const sg of [[a, b, c, b], [a, d, c, d], [a, b, a, d], [c, b, c, d]]) segs.push(...clipSegment(...sg, others, tol));
        });
      } else if (m.type === "lines") {
        const r4 = (v) => Math.round(v * 1e4) / 1e4;
        const xs = [...new Set(rects.flatMap(([x, , w]) => [r4(x), r4(x + w)]))].sort((a, b) => a - b);
        const ys = [...new Set(rects.flatMap(([, y, , h]) => [r4(y), r4(y + h)]))].sort((a, b) => a - b);
        for (const x of xs) segs.push(...clipSegment(x, 0, x, H, rects, tol));
        for (const y of ys) segs.push(...clipSegment(0, y, W, y, rects, tol));
      }
      for (const [x1, y1, x2, y2] of segs) lines.push({ x1, y1, x2, y2, width: m.width, color: m.color, dashed: m.dashed });
    }
    return lines;
  }
  /** lay: paper, orientation, A, B (format, mm), label, gap_mm, margin_mm, ruler, marks, per_page (0 = as many as fit),
      slots ("auto" | "portrait" | "landscape"), prefer ("portrait"/"landscape": used when two layouts hold the same number).
      A page holds one or two blocks; a block is a grid of slots that all have the same orientation.
      Auto tries all portrait, all landscape and mixed (a block of each, one above the other or side by side). */
  function computeLayout(lay, count) {
    const [W, H] = pageSize(lay), A = +lay.A, B = +lay.B, G = +lay.gap_mm, M = +lay.margin_mm;
    const bottom = M + (lay.ruler ? RULER_SPACE : 0), availW = W - 2 * M, availH = H - M - bottom;
    const n = (len, size) => Math.max(0, Math.floor((len + G + 1e-9) / (size + G)));
    const ext = (k, size, gap = G) => k * size + (k - 1) * gap;
    const square = Math.abs(A - B) < 1e-9;
    const P = { o: "portrait", sw: A, sh: B }, Ls = { o: "landscape", sw: B, sh: A };
    const mode = square ? "portrait" : (lay.slots || "auto");
    const kinds = mode === "portrait" ? [P] : mode === "landscape" ? [Ls] : [P, Ls];
    // candidate layouts: [{dir, blocks: [{o, sw, sh, cols, rows}]}]
    const cands = [];
    for (const k of kinds) cands.push({ dir: "v", blocks: [{ ...k, cols: n(availW, k.sw), rows: n(availH, k.sh) }] });
    if (mode === "auto" && !square) {
      for (const [k1, k2] of [[P, Ls], [Ls, P]]) {
        for (let r1 = 1; r1 <= n(availH, k1.sh); r1++) {          // one above the other
          const c1 = n(availW, k1.sw), rest = availH - ext(r1, k1.sh) - G;
          const c2 = n(availW, k2.sw), r2 = rest > 0 ? n(rest, k2.sh) : 0;
          if (c1 && c2 && r2) cands.push({ dir: "v", blocks: [{ ...k1, cols: c1, rows: r1 }, { ...k2, cols: c2, rows: r2 }] });
        }
        for (let c1 = 1; c1 <= n(availW, k1.sw); c1++) {          // side by side
          const r1 = n(availH, k1.sh), rest = availW - ext(c1, k1.sw) - G;
          const r2 = n(availH, k2.sh), c2 = rest > 0 ? n(rest, k2.sw) : 0;
          if (r1 && r2 && c2) cands.push({ dir: "h", blocks: [{ ...k1, cols: c1, rows: r1 }, { ...k2, cols: c2, rows: r2 }] });
        }
      }
    }
    const total = (c) => c.blocks.reduce((t, b) => t + b.cols * b.rows, 0);
    const prefScore = (c) => c.blocks.reduce((t, b) => t + (b.o === lay.prefer ? b.cols * b.rows : 0), 0);
    // most photos; then fewer blocks (simpler to cut); then the orientation most photos have
    cands.sort((a, b) => total(b) - total(a) || a.blocks.length - b.blocks.length || prefScore(b) - prefScore(a));
    const best = cands[0], max = best ? total(best) : 0;
    const res = { width: W, height: H, label: lay.label, max_per_page: max, per_page: max, blocks: [], pages: [],
                  ruler: null, error: null, limited: false, mixed: false };
    if (max < 1) {
      res.error = `A ${lay.label} photo does not fit on ${lay.paper} ${lay.orientation} with ${M} mm margins` +
        (mode === "auto" ? "." : ` (${mode}).`);
      return res;
    }
    const want = Math.max(0, Math.round(+lay.per_page || 0));
    let chosen = best, spread = null;
    if (want && want < max) {
      // fewer photos per page: if one orientation holds them, the smallest grid, spread evenly (more space for cutting)
      const uni = cands.filter((c) => c.blocks.length === 1 && total(c) >= want)[0];
      if (uni) {
        const b0 = uni.blocks[0];
        for (let c = 1; c <= b0.cols; c++) {
          const r = Math.ceil(want / c); if (r > b0.rows) continue;
          const sx = (availW - c * b0.sw) / (c + 1), sy = (availH - r * b0.sh) / (r + 1);
          const cand = { c, r, waste: c * r - want, space: Math.min(sx, sy) };
          if (!spread || cand.waste < spread.waste || (cand.waste === spread.waste && cand.space > spread.space)) spread = cand;
        }
        chosen = { dir: "v", blocks: [{ ...b0, cols: spread.c, rows: spread.r }] };
      }
      res.per_page = want;
    } else if (want > max) {
      res.limited = true; res.wanted = want;
      // smallest common paper that would hold the wanted number (same family first)
      const order = /^A\d/.test(lay.paper) ? ["A6", "A5", "A4", "A3", "Letter", "Legal"] : ["Letter", "Legal", "A3", "A6", "A5", "A4"];
      for (const paper of order) {
        if (PAPERS[paper][0] * PAPERS[paper][1] <= W * H + 1e-9) continue;
        for (const orientation of ["portrait", "landscape"]) {
          const t = computeLayout({ ...lay, paper, orientation, per_page: 0 }, 0);
          if (!t.error && t.max_per_page >= want) { res.suggest = `${paper} ${orientation}`; break; }
        }
        if (res.suggest) break;
      }
    }
    // place the blocks: the whole group centred in the printable area
    const bl = chosen.blocks.map((b) => {
      const one = chosen.blocks.length === 1 && spread;
      const gx = one && b.cols > 1 ? Math.max(G, (availW - b.cols * b.sw) / (b.cols + 1)) : G;
      const gy = one && b.rows > 1 ? Math.max(G, (availH - b.rows * b.sh) / (b.rows + 1)) : G;
      return { ...b, gx, gy, bw: ext(b.cols, b.sw, gx), bh: ext(b.rows, b.sh, gy) };
    });
    if (chosen.dir === "v") {
      let y = M + (availH - (bl.reduce((t, b) => t + b.bh, 0) + G * (bl.length - 1))) / 2;
      for (const b of bl) { b.x = (W - b.bw) / 2; b.y = y; y += b.bh + G; }
    } else {
      let x = (W - (bl.reduce((t, b) => t + b.bw, 0) + G * (bl.length - 1))) / 2;
      for (const b of bl) { b.x = x; b.y = M + (availH - b.bh) / 2; x += b.bw + G; }
    }
    // cells in reading order: block by block, row by row (only as many as per page)
    const cells = [];
    for (const [bi, b] of bl.entries()) for (let r = 0; r < b.rows; r++) for (let c = 0; c < b.cols; c++)
      cells.push({ x: b.x + c * (b.sw + b.gx), y: b.y + r * (b.sh + b.gy), w: b.sw, h: b.sh, block: bi });
    cells.length = Math.min(cells.length, res.per_page);
    bl.forEach((b, bi) => { b.n = cells.filter((c) => c.block === bi).length; });
    res.blocks = bl.filter((b) => b.n > 0); res.mixed = res.blocks.length > 1;
    res.slot_long = Math.max(...res.blocks.map((b) => Math.max(b.sw, b.sh)));
    if (lay.ruler) { const len = W - 2 * M >= 104 ? 100 : 50; res.ruler = { x: (W - len) / 2, y: H - M - 7, length: len }; }
    const per = res.per_page, pages = Math.max(1, Math.ceil(count / per));
    for (let p = 0; p < pages; p++) {
      const k = count ? Math.min(per, count - p * per) : 0, slots = cells.slice(0, k);
      res.pages.push({ slots, lines: cutLines(slots, W, H, lay.marks || []) });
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
    const W = L.width, H = L.height;
    doc.setTitle(`Photos ${L.label}`); doc.setCreator(`Folding Photo Camera Print v${version}`); doc.setProducer("Folding Photo Camera Print (pdf-lib)");
    try { doc.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None); } catch (e) { /* ignore */ }
    const font = await doc.embedFont(StandardFonts.Helvetica);
    let i = 0;
    for (const page of L.pages) {
      const pg = doc.addPage([W * MM, H * MM]);
      for (const slot of page.slots) {
        const { item, blob } = entries[i], f = slotFit(item, lay, slot);
        // up to 600 dpi, but not much more than the photo has (keeps big prints small); at least 300 dpi
        const v = cropToView(geo(item), item.crop, f.w / f.h), dpi = Math.min(PRINT_DPI, Math.max(300, v.w / (f.w / 25.4)));
        const c = await render(item, blob, Math.round(f.w / 25.4 * dpi), Math.round(f.h / 25.4 * dpi), gamma, f.turn, f.w);
        const jpg = await doc.embedJpg(new Uint8Array(await (await toBlob(c, 0.95)).arrayBuffer()));
        pg.drawImage(jpg, { x: slot.x * MM, y: (H - slot.y - slot.h) * MM, width: slot.w * MM, height: slot.h * MM });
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

  window.PP = { PAPERS, FORMATS, FILTERS, filterMatrix, applyMatrix, store, normalize, render, slotFit, computeLayout, makePdf, toBlob,
                geo, toBox, fromBox, maxView, cropToView, viewToCrop, coverView, itemOrient, itemSize };
})();
