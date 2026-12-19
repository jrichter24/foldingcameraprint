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

  // ------------------------------------------------------------ fonts for text stickers (bundled, OFL)
  const FONTS = { inter: { name: "Clean", css: (px) => `600 ${px}px Inter, system-ui, sans-serif` },
                  hand: { name: "Handwritten", css: (px) => `700 ${px}px Caveat, cursive` } };
  let fontsReady = null;
  function loadFonts() {
    if (!fontsReady) fontsReady = Promise.all([document.fonts.load(FONTS.inter.css(40), "Ag"), document.fonts.load(FONTS.hand.css(40), "Ag")]).catch(() => {});
    return fontsReady;
  }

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
      ctx.save(); ctx.font = FONTS[st.font || "inter"].css(u);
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
      ctx.font = FONTS[st.font || "inter"].css(u); ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = st.color || "#ffffff";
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

  // ------------------------------------------------------------ frames (k = px per mm)
  const FRAMES = {
    none: { name: "None" }, border: { name: "Border" }, instant: { name: "Instant photo" }, line: { name: "Line" },
    rounded: { name: "Rounded corners" }, hearts: { name: "Hearts", pattern: true }, stars: { name: "Stars", pattern: true }, dots: { name: "Dots", pattern: true },
  };
  function drawFrame(ctx, fr, W, H, k) {
    if (!fr || !fr.type || fr.type === "none") return;
    const w = Math.max(0.2, fr.width || 2) * k, col = fr.color || "#ffffff";
    ctx.save(); ctx.shadowColor = "transparent";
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
    if ((deco.stickers || []).some((s) => s.kind === "text")) await loadFonts();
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

  window.DECO = { SHAPES, FONTS, FRAMES, box, draw, drawFrame, drawSticker, loadFonts, image, forget, empty, shapeSvg };
})();
