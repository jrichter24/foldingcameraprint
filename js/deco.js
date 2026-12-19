/* Folding Photo Camera Print – stickers, text, own images (PNG) and frames.
   Everything is drawn into the same canvas as the photo, so the PDF holds one finished image per print.
   Positions are fractions of the print (x, y = centre), sizes are fractions of its shorter side, frame widths are mm. */
"use strict";
(function () {
  // ------------------------------------------------------------ sticker shapes (100 × 100 box; fill "c" = sticker colour)
  const f2 = (v) => +v.toFixed(2);
  const circle = (cx, cy, r) => `M${f2(cx - r)} ${f2(cy)}a${f2(r)} ${f2(r)} 0 1 0 ${f2(2 * r)} 0a${f2(r)} ${f2(r)} 0 1 0 ${f2(-2 * r)} 0Z`;
  const ellipse = (cx, cy, rx, ry) => `M${f2(cx - rx)} ${f2(cy)}a${f2(rx)} ${f2(ry)} 0 1 0 ${f2(2 * rx)} 0a${f2(rx)} ${f2(ry)} 0 1 0 ${f2(-2 * rx)} 0Z`;
  function star(n, R, r, cx = 50, cy = 50, rot = -90) {
    let d = "";
    for (let i = 0; i < 2 * n; i++) {
      const a = (rot + i * 180 / n) * Math.PI / 180, rr = i % 2 ? r : R;
      d += (i ? "L" : "M") + f2(cx + rr * Math.cos(a)) + " " + f2(cy + rr * Math.sin(a));
    }
    return d + "Z";
  }
  function sparkle(cx, cy, R) {
    const p = (x, y) => `${f2(cx + x * R)} ${f2(cy + y * R)}`;
    return `M${p(0, -1)}C${p(.06, -.3)} ${p(.3, -.06)} ${p(1, 0)}C${p(.3, .06)} ${p(.06, .3)} ${p(0, 1)}` +
           `C${p(-.06, .3)} ${p(-.3, .06)} ${p(-1, 0)}C${p(-.3, -.06)} ${p(-.06, -.3)} ${p(0, -1)}Z`;
  }
  const HEART = "M50 90C22 70 4 53 4 33C4 17 16 6 30 6c9 0 16 5 20 12c4-7 11-12 20-12c14 0 26 11 26 27c0 20-18 37-46 57Z";
  const DARK = "#3a2a1a";
  const SHAPES = {
    heart: { name: "Heart", color: "#e5484d", parts: [{ d: HEART }] },
    heartOutline: { name: "Heart outline", color: "#e5484d", parts: [{ d: "M50 84C25 66 10 51 10 34C10 21 19 12 31 12c8 0 15 5 19 12c4-7 11-12 19-12c12 0 21 9 21 22c0 17-15 32-40 50Z", fill: "none", stroke: "c", sw: 8 }] },
    hearts: { name: "Hearts", color: "#ff7eb6", parts: [
      { d: "M38 88C16 72 2 59 2 43C2 31 11 22 22 22c7 0 12 4 16 9c3-5 9-9 16-9c11 0 20 9 20 21c0 16-14 29-36 45Z" },
      { d: "M76 48C63 38 55 31 55 21C55 14 60 8 67 8c4 0 7 2 9 5c2-3 5-5 9-5c7 0 12 6 12 13c0 10-8 17-21 27Z" }] },
    star: { name: "Star", color: "#f5b301", parts: [{ d: star(5, 48, 20, 50, 53) }] },
    sparkle: { name: "Sparkle", color: "#f5b301", parts: [{ d: sparkle(50, 50, 48) }] },
    sparkles: { name: "Sparkles", color: "#f5b301", parts: [{ d: sparkle(40, 58, 38) }, { d: sparkle(80, 20, 16) }, { d: sparkle(84, 78, 11) }] },
    flower: { name: "Flower", color: "#ff7eb6", parts: [
      ...[0, 1, 2, 3, 4].map((i) => ({ d: circle(50 + 25 * Math.cos((i * 72 - 90) * Math.PI / 180), 50 + 25 * Math.sin((i * 72 - 90) * Math.PI / 180), 21) })),
      { d: circle(50, 50, 15), fill: "#ffd34d" }] },
    sun: { name: "Sun", color: "#ffb000", parts: [{ d: star(12, 49, 36) }, { d: circle(50, 50, 30) }] },
    cloud: { name: "Cloud", color: "#ffffff", parts: [{ d: "M28 78C14 78 4 68 4 56C4 44 13 35 25 34C27 20 39 10 53 10C66 10 77 19 80 31C91 33 98 42 98 54C98 67 88 78 75 78Z" }] },
    balloon: { name: "Balloon", color: "#e5484d", parts: [
      { d: "M50 3C67 3 80 19 80 39C80 59 65 75 50 75C35 75 20 59 20 39C20 19 33 3 50 3Z" }, { d: "M44 82L50 74L56 82Z" },
      { d: "M50 82C43 88 57 92 50 99", fill: "none", stroke: "#555555", sw: 1.8 }, { d: ellipse(38, 24, 6, 10), fill: "rgba(255,255,255,.45)" }] },
    crown: { name: "Crown", color: "#f5b301", parts: [{ d: "M8 76L13 26L33 48L50 16L67 48L87 26L92 76Z" }, { d: "M8 81H92V91H8Z" },
      { d: circle(13, 24, 5) }, { d: circle(50, 14, 5) }, { d: circle(87, 24, 5) }] },
    bubble: { name: "Speech bubble", color: "#ffffff", parts: [{ d: "M14 10H86A10 10 0 0 1 96 20V60A10 10 0 0 1 86 70H46L26 92L31 70H14A10 10 0 0 1 4 60V20A10 10 0 0 1 14 10Z" }] },
    smiley: { name: "Smiley", color: "#ffcc33", parts: [{ d: circle(50, 50, 46) }, { d: circle(35, 40, 6), fill: DARK }, { d: circle(65, 40, 6), fill: DARK },
      { d: "M29 59C38 75 62 75 71 59", fill: "none", stroke: DARK, sw: 6 }] },
    note: { name: "Music", color: "#8e5cf7", parts: [{ d: ellipse(32, 78, 17, 12) }, { d: "M44 78V12H52V78Z" },
      { d: "M52 12C66 18 78 26 76 44C72 34 63 31 52 30Z" }] },
    paw: { name: "Paw", color: "#8a4a2b", parts: [{ d: "M50 50C64 50 80 64 80 78C80 90 68 92 50 86C32 92 20 90 20 78C20 64 36 50 50 50Z" },
      { d: ellipse(22, 44, 9, 12) }, { d: ellipse(39, 24, 9, 13) }, { d: ellipse(61, 24, 9, 13) }, { d: ellipse(78, 44, 9, 12) }] },
    rainbow: { name: "Rainbow", color: "#e5484d", fixed: true, parts: [
      ...["#e5484d", "#ff8a00", "#f5b301", "#2fbf71", "#2f7cf6", "#8e5cf7"].map((col, i) => ({ d: `M${6 + i * 6} 82A${44 - i * 6} ${44 - i * 6} 0 0 1 ${94 - i * 6} 82`, fill: "none", stroke: col, sw: 6.5, cap: "butt" }))] },
    arrow: { name: "Arrow", color: "#1a1a1a", parts: [{ d: "M12 82C26 46 52 30 84 30", fill: "none", stroke: "c", sw: 7 }, { d: "M68 14L90 30L70 48", fill: "none", stroke: "c", sw: 7 }] },
  };
  const path = new Map();
  const P = (d) => { let p = path.get(d); if (!p) { p = new Path2D(d); path.set(d, p); } return p; };

  // ------------------------------------------------------------ fonts for text stickers
  // bundled (OFL / Apache 2.0, see vendor/) – and the user's own font files ("u:<id>"), kept in IndexedDB like own images
  const FONTS = {
    inter: { name: "Clean", family: "Inter", weight: 600 },
    hand: { name: "Handwritten", family: "Caveat", weight: 700 },
    serif: { name: "Elegant", family: "Playfair Display", weight: 700 },
    script: { name: "Script", family: "Dancing Script", weight: 700 },
    retro: { name: "Retro", family: "Pacifico", weight: 400 },
    poster: { name: "Poster", family: "Bebas Neue", weight: 400 },
    marker: { name: "Marker", family: "Permanent Marker", weight: 400 },
  };
  const userFamily = (id) => "PPUserFont_" + id;
  function fontDef(key) {
    if (key && key.startsWith("u:")) return { family: userFamily(key.slice(2)), weight: 400 };
    return FONTS[key] || FONTS.inter;
  }
  const fontCss = (key, px) => { const f = fontDef(key); return `${f.weight} ${px}px "${f.family}", system-ui, sans-serif`; };
  const userFonts = new Map();   // id -> Promise (loaded FontFace or null)
  function userFont(id) {
    if (!userFonts.has(id)) userFonts.set(id, (async () => {
      const blob = await PP.store.get("fnt-" + id + "/file"); if (!blob) return null;
      const ff = new FontFace(userFamily(id), await blob.arrayBuffer()); await ff.load(); document.fonts.add(ff); return ff;
    })().catch(() => null));
    return userFonts.get(id);
  }
  /** make sure the fonts are ready before measuring or drawing (all bundled ones, or only the given keys) */
  async function loadFonts(keys) {
    keys = keys || Object.keys(FONTS);
    await Promise.all(keys.map((k) => k.startsWith("u:") ? userFont(k.slice(2)) : document.fonts.load(fontCss(k, 40), "Ag").catch(() => {})));
  }
  function forgetFont(id) { const p = userFonts.get(id); userFonts.delete(id); p?.then((ff) => ff && document.fonts.delete(ff)); }

  // ------------------------------------------------------------ own images (PNG with transparency), stored in IndexedDB
  const bitmaps = new Map();
  async function image(id) {
    if (bitmaps.has(id)) return bitmaps.get(id);
    const p = (async () => { const b = await PP.store.get("stk-" + id + "/png"); return b ? createImageBitmap(b) : null; })();
    bitmaps.set(id, p);
    return p;
  }
  function forget(id) { bitmaps.delete(id); }

  // ------------------------------------------------------------ sticker geometry and drawing (W, H = print in px)
  const unit = (W, H) => Math.min(W, H);
  function textLines(st) { return String(st.text || "").split("\n"); }
  /** size of a sticker in px (before rotation) */
  function box(ctx, st, W, H) {
    const u = unit(W, H) * st.s;
    if (st.kind === "image") return { w: u, h: u * (st.ar || 1) };
    if (st.kind === "text") {
      ctx.save(); ctx.font = fontCss(st.font || "inter", u);
      const w = Math.max(...textLines(st).map((l) => ctx.measureText(l || " ").width)); ctx.restore();
      return { w: w + u * 0.2, h: textLines(st).length * u * 1.15 };
    }
    return { w: u, h: u };
  }
  function shadowOn(ctx, st, W, H) {
    if (st.shadow === false) return;
    const u = unit(W, H) * st.s;
    ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = Math.max(1, u * 0.05); ctx.shadowOffsetY = Math.max(0.5, u * 0.02);
  }
  async function drawSticker(ctx, st, W, H) {
    const b = box(ctx, st, W, H), u = unit(W, H) * st.s;
    let img = null; if (st.kind === "image") { img = await image(st.img); if (!img) return; }
    ctx.save();
    ctx.translate(st.x * W, st.y * H); ctx.rotate((st.r || 0) * Math.PI / 180);
    shadowOn(ctx, st, W, H);
    if (st.kind === "image") ctx.drawImage(img, -b.w / 2, -b.h / 2, b.w, b.h);
    else if (st.kind === "text") {
      ctx.font = fontCss(st.font || "inter", u); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = st.color || "#ffffff";
      textLines(st).forEach((l, i, a) => ctx.fillText(l, 0, (i - (a.length - 1) / 2) * u * 1.15));
    } else {
      const sh = SHAPES[st.shape] || SHAPES.heart, k = u / 100;
      ctx.scale(k, k); ctx.translate(-50, -50);
      for (const part of sh.parts) {
        const col = (v) => v === "c" || v === undefined ? (st.color || sh.color) : v;
        if (part.fill !== "none") { ctx.fillStyle = col(part.fill); ctx.fill(P(part.d)); }
        if (part.stroke) {
          ctx.strokeStyle = col(part.stroke); ctx.lineWidth = part.sw || 4; ctx.lineCap = part.cap || "round"; ctx.lineJoin = "round";
          ctx.stroke(P(part.d));
        }
      }
    }
    ctx.restore();
  }

  // ------------------------------------------------------------ realistic frames: textures and moulding are computed here
  // (no image files: sharp at any size, same result in preview and PDF thanks to a fixed random seed)
  function hash(x, y, seed) { let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967295; }
  function noise(x, y, seed) {   // smooth value noise
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi, yi, seed), b = hash(xi + 1, yi, seed), c = hash(xi, yi + 1, seed), d = hash(xi + 1, yi + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  const mix = (c1, c2, t) => [c1[0] + (c2[0] - c1[0]) * t, c1[1] + (c2[1] - c1[1]) * t, c1[2] + (c2[2] - c1[2]) * t];
  // material: colour at a point (x along the side, y across it, both mm)
  // wood: growth rings run along the side, wavy (domain warp), with uneven spacing, fine pores and darker latewood
  function wood(x, y, sd, light, dark, pore, ringsPerMm) {
    const warp = noise(x * 0.012, y * 0.08, sd) * 3.2 + noise(x * 0.05, y * 0.3, sd + 3) * 0.9;
    const r = (y * ringsPerMm + warp) * (1 + 0.25 * noise(x * 0.004, 0, sd + 4));
    const f = r - Math.floor(r), late = Math.pow(Math.max(0, Math.sin(f * Math.PI)), 6);   // thin dark band per ring
    const fib = noise(x * 0.9, y * 18, sd + 2), pores = Math.max(0, noise(x * 0.35, y * 26, sd + 5) - 0.72) * 3.5;
    const tone = noise(x * 0.008, y * 0.05, sd + 6);   // slow colour variation along the board
    let c = mix(light, dark, 0.15 + tone * 0.25);
    c = mix(c, dark, late * 0.65 + fib * 0.12);
    return mix(c, pore, Math.min(1, pores) * 0.6);
  }
  const MATERIALS = {
    oak: (x, y, sd) => wood(x, y, sd, [212, 166, 108], [146, 98, 54], [96, 62, 32], 0.75),
    walnut: (x, y, sd) => wood(x, y, sd, [122, 80, 52], [58, 34, 22], [34, 20, 12], 0.9),
    whitewood: (x, y, sd) => {
      const g = wood(x, y, sd, [250, 247, 240], [222, 214, 200], [205, 196, 182], 0.6);
      return mix(g, [248, 246, 241], 0.45);   // painted: the grain shows only faintly
    },
    silver: (x, y, sd) => {   // brushed along the side
      const b = noise(x * 0.02, y * 9, sd) * 0.55 + noise(x * 0.3, y * 40, sd + 1) * 0.45;
      return mix([150, 154, 160], [222, 226, 232], b);
    },
    gold: (x, y, sd) => {
      const b = noise(x * 0.02, y * 8, sd) * 0.6 + noise(x * 0.3, y * 35, sd + 1) * 0.4;
      return mix([170, 126, 40], [240, 204, 112], b);
    },
    black: (x, y, sd) => { const b = noise(x * 0.05, y * 6, sd) * 0.5 + noise(x * 0.6, y * 30, sd + 1) * 0.5; return mix([22, 22, 24], [44, 44, 48], b); },
  };
  // moulding profile: height across the frame (0 = outer edge, 1 = edge at the photo)
  const PROFILES = {
    classic: (t) => t < 0.12 ? Math.sin(t / 0.12 * Math.PI / 2) * 0.6 : t < 0.6 ? 0.6 + (t - 0.12) * 0.25 : t < 0.86 ? 0.72 - Math.sin((t - 0.6) / 0.26 * Math.PI) * 0.18 : 0.72 + Math.sin((t - 0.86) / 0.14 * Math.PI) * 0.12,
    flat: (t) => t < 0.08 ? t / 0.08 * 0.3 : t > 0.9 ? 0.3 - (t - 0.9) / 0.1 * 0.12 : 0.3,
    round: (t) => Math.sin(t * Math.PI) * 0.9,
  };
  function realFrame(ctx, fr, W, H, k, def) {
    const w = Math.max(2, Math.round((fr.width || 3) * k)), mat = MATERIALS[def.mat], prof = PROFILES[def.profile];
    const spec = def.mat === "silver" || def.mat === "gold" || def.mat === "black" ? 1 : 0;
    const sides = [ // [length, outward normal, transform to page]
      { len: W, n: [0, -1], tr: [1, 0, 0, 1, 0, 0] },
      { len: H, n: [1, 0], tr: [0, 1, -1, 0, W, 0] },
      { len: W, n: [0, 1], tr: [-1, 0, 0, -1, W, H] },
      { len: H, n: [-1, 0], tr: [0, -1, 1, 0, 0, H] },
    ];
    const Lx = -0.62, Ly = -0.78;   // light from the top left
    sides.forEach((sd, i) => {
      const c = document.createElement("canvas"); c.width = Math.ceil(sd.len); c.height = w;
      const cx = c.getContext("2d"), img = cx.createImageData(c.width, w), d = img.data;
      const dot = sd.n[0] * Lx + sd.n[1] * Ly, seed = 17 + i * 31;
      const shadeRow = [];
      for (let y = 0; y < w; y++) {
        const t = (y + 0.5) / w, e = 1 / w;
        const slope = (prof(Math.min(1, t + e)) - prof(Math.max(0, t - e))) / (2 * e);   // dh/dt
        const lit = Math.max(-1, Math.min(1, slope * 0.55 * dot));
        const sheen = spec * Math.exp(-Math.pow((t - 0.38) / 0.16, 2)) * (dot > 0 ? 0.32 : 0.16);   // soft reflection on metal
        shadeRow.push({ shade: 0.86 + lit * 0.42 - (1 - prof(t)) * 0.12 + sheen, glint: spec * Math.pow(Math.max(0, lit), 3) * 0.9 });
      }
      for (let y = 0; y < w; y++) {
        const ymm = y / k, { shade, glint } = shadeRow[y];
        for (let x = 0; x < c.width; x++) {
          const col = mat(x / k, ymm, seed), o = (y * c.width + x) * 4;
          d[o] = col[0] * shade + 255 * glint; d[o + 1] = col[1] * shade + 255 * glint; d[o + 2] = col[2] * shade + 255 * glint; d[o + 3] = 255;
        }
      }
      cx.putImageData(img, 0, 0);
      ctx.save();
      ctx.transform(...sd.tr);   // side drawn at the top, then turned into place; mitred corners by clipping
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(sd.len, 0); ctx.lineTo(sd.len - w, w); ctx.lineTo(w, w); ctx.closePath(); ctx.clip();
      ctx.drawImage(c, 0, 0);
      ctx.restore();
    });
    // the frame casts a soft shadow onto the photo (stronger at the top and left) and the mitre joints get a fine line
    const sh = Math.max(2, w * 0.22);
    const band = (x0, y0, x1, y1, a) => { const g = ctx.createLinearGradient(x0, y0, x1, y1); g.addColorStop(0, `rgba(0,0,0,${a})`); g.addColorStop(1, "rgba(0,0,0,0)"); return g; };
    ctx.fillStyle = band(0, w, 0, w + sh, 0.38); ctx.fillRect(w, w, W - 2 * w, sh);
    ctx.fillStyle = band(w, 0, w + sh, 0, 0.32); ctx.fillRect(w, w, sh, H - 2 * w);
    ctx.fillStyle = band(0, H - w, 0, H - w - sh * 0.6, 0.16); ctx.fillRect(w, H - w - sh * 0.6, W - 2 * w, sh * 0.6);
    ctx.fillStyle = band(W - w, 0, W - w - sh * 0.6, 0, 0.16); ctx.fillRect(W - w - sh * 0.6, w, sh * 0.6, H - 2 * w);
    ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.lineWidth = Math.max(0.5, k * 0.06);
    ctx.beginPath(); for (const [a, b] of [[[0, 0], [w, w]], [[W, 0], [W - w, w]], [[W, H], [W - w, H - w]], [[0, H], [w, H - w]]]) { ctx.moveTo(...a); ctx.lineTo(...b); } ctx.stroke();
  }

  // ------------------------------------------------------------ frames (k = px per mm)
  const FRAMES = {
    none: { name: "None" }, border: { name: "Border" }, instant: { name: "Instant photo" }, line: { name: "Line" },
    rounded: { name: "Rounded corners" }, hearts: { name: "Hearts", pattern: true }, stars: { name: "Stars", pattern: true }, dots: { name: "Dots", pattern: true },
    oak: { name: "Oak", real: true, mat: "oak", profile: "classic" }, walnut: { name: "Walnut", real: true, mat: "walnut", profile: "classic" },
    whitewood: { name: "White wood", real: true, mat: "whitewood", profile: "round" }, silver: { name: "Silver", real: true, mat: "silver", profile: "flat" },
    gold: { name: "Gold", real: true, mat: "gold", profile: "classic" }, black: { name: "Black", real: true, mat: "black", profile: "flat" },
  };
  function drawFrame(ctx, fr, W, H, k) {
    if (!fr || !fr.type || fr.type === "none") return;
    const w = Math.max(0.2, fr.width || 2) * k, col = fr.color || "#ffffff";
    ctx.save(); ctx.shadowColor = "transparent";
    if (FRAMES[fr.type]?.real) { realFrame(ctx, fr, W, H, k, FRAMES[fr.type]); ctx.restore(); return; }
    const ring = (t, r, b, l) => { const p = new Path2D(); p.rect(0, 0, W, H); p.rect(l, t, W - l - r, H - t - b); ctx.fillStyle = col; ctx.fill(p, "evenodd"); };
    if (fr.type === "border" || FRAMES[fr.type].pattern) ring(w, w, w, w);
    else if (fr.type === "instant") ring(w, w, w * 3.2, w);
    else if (fr.type === "line") { const lw = Math.max(1, 0.45 * k); ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.strokeRect(w + lw / 2, w + lw / 2, W - 2 * w - lw, H - 2 * w - lw); }
    else if (fr.type === "rounded") { const p = new Path2D(); p.rect(0, 0, W, H); p.roundRect(0, 0, W, H, w * 2); ctx.fillStyle = col; ctx.fill(p, "evenodd"); }
    if (FRAMES[fr.type].pattern) {
      // small shapes along the middle of the border
      const s = w * 0.72, step = w * 1.55, c2 = fr.color2 || "#e5484d";
      const pos = [];
      const nx = Math.max(1, Math.round((W - w) / step)), ny = Math.max(1, Math.round((H - w) / step));
      for (let i = 0; i <= nx; i++) { const x = w / 2 + i * (W - w) / nx; pos.push([x, w / 2], [x, H - w / 2]); }
      for (let j = 1; j < ny; j++) { const y = w / 2 + j * (H - w) / ny; pos.push([w / 2, y], [W - w / 2, y]); }
      ctx.fillStyle = c2;
      for (const [x, y] of pos) {
        ctx.save(); ctx.translate(x, y);
        if (fr.type === "dots") { ctx.beginPath(); ctx.arc(0, 0, s * 0.32, 0, Math.PI * 2); ctx.fill(); }
        else { const sc = s / 100; ctx.scale(sc, sc); ctx.translate(-50, -50); ctx.fill(P(fr.type === "hearts" ? HEART : SHAPES.star.parts[0].d)); }
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /** draw the decoration of one print: frame first, stickers on top (in their order) */
  async function draw(ctx, deco, W, H, k) {
    if (!deco) return;
    const fonts = [...new Set((deco.stickers || []).filter((s) => s.kind === "text").map((s) => s.font || "inter"))];
    if (fonts.length) await loadFonts(fonts);
    drawFrame(ctx, deco.frame, W, H, k);
    for (const st of deco.stickers || []) await drawSticker(ctx, st, W, H);
  }
  const empty = (deco) => !deco || ((!deco.frame || !deco.frame.type || deco.frame.type === "none") && !(deco.stickers || []).length);

  /** small SVG for buttons (same shapes as printed) */
  function shapeSvg(name, color) {
    const sh = SHAPES[name]; if (!sh) return "";
    const col = (v) => v === "c" || v === undefined ? (color || sh.color) : v;
    const parts = sh.parts.map((p) => `<path d="${p.d}" fill="${p.fill === "none" ? "none" : col(p.fill)}"${p.stroke ? ` stroke="${col(p.stroke)}" stroke-width="${p.sw || 4}" stroke-linecap="${p.cap || "round"}" stroke-linejoin="round"` : ""}/>`).join("");
    return `<svg viewBox="0 0 100 100" width="100%" height="100%" aria-hidden="true">${parts}</svg>`;
  }

  window.DECO = { SHAPES, FONTS, FRAMES, box, draw, drawFrame, drawSticker, loadFonts, userFont, userFamily, forgetFont, fontCss, image, forget, empty, shapeSvg };
})();
