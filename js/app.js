/* Folding Photo Camera Print – browser-only frontend (all processing in js/core.js, nothing is uploaded) */
"use strict";
const $ = (s) => document.querySelector(s);
const STORE = "photoprint-v2";
const PRESET_STORE = "photoprint-presets";

const BUILTIN_PRESETS = {
  "Corner marks": [{ type: "corners", length: 2.4, offset: 0.8, width: 0.08, color: "#595959", dashed: false }],
  "Cutting lines (paper trimmer)": [{ type: "lines", length: 2.4, offset: 0, width: 0.1, color: "#9a9a9a", dashed: true }],
  "Outline": [{ type: "outline", length: 2.4, offset: 0, width: 0.1, color: "#b5b5b5", dashed: false }],
  "Corner marks + cutting lines": [
    { type: "corners", length: 2.4, offset: 0.8, width: 0.08, color: "#595959", dashed: false },
    { type: "lines", length: 2.4, offset: 0, width: 0.06, color: "#c4c4c4", dashed: true }],
  "None": [],
};
const MARK_TYPES = { corners: "Corner marks", lines: "Cutting lines", outline: "Outline" };
const DEFAULT_MARK = { type: "corners", length: 2.4, offset: 0.8, width: 0.08, color: "#595959", dashed: false };
const usLike = /^en-(US|CA)|^es-(US|MX)/.test(navigator.language || "");

let state = {
  settings: { paper: usLike ? "Letter" : "A4", orientation: "portrait", photo: 36, gap: 8, margin: 10,
              ruler: true, gamma: 1, preset: "Corner marks", marks: structuredClone(BUILTIN_PRESETS["Corner marks"]) },
  items: [],
};
let config = null, layout = null;
const previews = new Map(); // uid -> {key, url, loading}

// ------------------------------------------------------------ helpers
function status(t, error = false) { const s = $("#status"); s.textContent = t || ""; s.classList.toggle("error", error); }
function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
function save() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* ignore */ } }
function userPresets() { try { return JSON.parse(localStorage.getItem(PRESET_STORE) || "{}"); } catch (e) { return {}; } }
function itemPayload(it) {
  return { id: it.id, rotation: it.rotation || 0, angle: it.angle || 0, flipH: !!it.flipH, flipV: !!it.flipV, crop: it.crop || null,
           brightness: it.brightness ?? 1, contrast: it.contrast ?? 1, saturation: it.saturation ?? 1 };
}
function layoutPayload() {
  const s = state.settings;
  return { paper: s.paper, orientation: s.orientation, photo_mm: s.photo, gap_mm: s.gap, margin_mm: s.margin,
           ruler: s.ruler, marks: s.marks };
}
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : uid() + uid()).replace(/-/g, "");
const workBlob = (id) => PP.store.get(id + "/work");
const urls = new Map(); // id -> {ver, url} object URLs of working copies
async function workUrl(it) {
  const u = urls.get(it.id);
  if (u && u.ver === (it.ver || 0)) return u.url;
  if (u) URL.revokeObjectURL(u.url);
  const blob = await workBlob(it.id); if (!blob) throw new Error("Photo not found in browser storage");
  const url = URL.createObjectURL(blob); urls.set(it.id, { ver: it.ver || 0, url }); return url;
}
// Geometry of a photo after flip + rotation (90° steps plus free angle). "Box" = bounding box of the rotated photo,
// the coordinate space of the stored crop (same as Cropper.js and js/core.js).
function geo(it) {
  const W = it.w, H = it.h, deg = (it.rotation || 0) + (it.angle || 0), r = deg * Math.PI / 180;
  let c = Math.cos(r), s = Math.sin(r);
  if (Math.abs(c) < 1e-12) c = 0; if (Math.abs(s) < 1e-12) s = 0;
  const ac = Math.abs(c), as = Math.abs(s);
  return { W, H, deg, c, s, k: ac + as, bw: W * ac + H * as, bh: W * as + H * ac, fx: it.flipH ? -1 : 1, fy: it.flipV ? -1 : 1 };
}
function toBox(g, px, py) {
  const dx = (px - g.W / 2) * g.fx, dy = (py - g.H / 2) * g.fy;
  return [g.c * dx - g.s * dy + g.bw / 2, g.s * dx + g.c * dy + g.bh / 2];
}
function fromBox(g, X, Y) {
  const u = X - g.bw / 2, v = Y - g.bh / 2;
  return [(g.c * u + g.s * v) * g.fx + g.W / 2, (-g.s * u + g.c * v) * g.fy + g.H / 2];
}
// "view" = what is under the mask, in photo pixels: centre (px, py) and side length
function cropToView(g, cr) {
  if (!cr) return { px: g.W / 2, py: g.H / 2, side: Math.min(g.W, g.H) / g.k };
  const side = Math.min(cr.w * g.bw, cr.h * g.bh), [px, py] = fromBox(g, cr.x * g.bw + side / 2, cr.y * g.bh + side / 2);
  return { px, py, side };
}
function viewToCrop(g, v) {
  const [X, Y] = toBox(g, v.px, v.py);
  return { x: (X - v.side / 2) / g.bw, y: (Y - v.side / 2) / g.bh, w: v.side / g.bw, h: v.side / g.bh };
}
// keep the whole mask on the photo (no empty corners): limit the size, then push the centre back inside
function coverView(g, v) {
  const side = Math.min(v.side, Math.min(g.W, g.H) / g.k), half = side / 2 * g.k;
  const px = Math.min(Math.max(v.px, half), g.W - half), py = Math.min(Math.max(v.py, half), g.H - half);
  return { px, py, side };
}
function dpiOf(it) {
  const g = geo(it), edge = cropToView(g, it.crop).side;
  return Math.round(edge / (state.settings.photo / 25.4));
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ------------------------------------------------------------ tile previews (rendered by the server = identical to the PDF)
let running = 0; const queue = [];
// preview resolution follows the shown tile size (zoom, sharp displays), in steps of 128 px
function tilePx() {
  const w = parseFloat($("#pages").style.getPropertyValue("--sheet-w")) || 480;
  const css = layout && !layout.error ? w * layout.photo_mm / layout.width : 100;
  return Math.min(1024, Math.max(256, Math.ceil(css * (window.devicePixelRatio || 1) / 128) * 128));
}
function requestPreview(it) {
  const key = JSON.stringify(itemPayload(it)) + "|" + (it.ver || 0), px = tilePx();
  const p = previews.get(it.uid);
  if (p && p.key === key && p.px >= px) return;
  previews.set(it.uid, { key, px, url: p ? p.url : null, loading: !(p && p.key === key) });
  queue.push(it.uid); pump();
}
function pump() {
  while (running < 3 && queue.length) {
    const u = queue.shift(); const it = state.items.find((x) => x.uid === u); if (!it) continue;
    const { key, px } = previews.get(u); running++;
    workBlob(it.id)
      .then((blob) => { if (!blob) throw new Error("Photo not found in browser storage"); return PP.render(itemPayload(it), blob, px); })
      .then((c) => PP.toBlob(c, 0.88))
      .then((b) => {
        const p = previews.get(u); if (!p || p.key !== key || p.px !== px) return;
        if (p.url) URL.revokeObjectURL(p.url);
        p.url = URL.createObjectURL(b); p.loading = false;
        const t = document.querySelector(`.tile[data-uid="${u}"]`);
        if (t) { t.querySelector("img").src = p.url; t.classList.remove("loading"); }
      })
      .catch((e) => status(e.message, true))
      .finally(() => { running--; pump(); });
  }
}

// ------------------------------------------------------------ pages
const refreshLayout = debounce(() => {
  try { layout = PP.computeLayout(layoutPayload(), state.items.length); }
  catch (e) { status(e.message, true); return; }
  draw();
}, 60);

function svgEl(tag, attrs) {
  const e = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  return e;
}
function draw() {
  const main = $("#pages"); main.innerHTML = "";
  if (!layout) return;
  const L = layout, n = state.items.length;
  $("#btnPdf").disabled = $("#btnView").disabled = n === 0 || !!L.error;
  $(".sidebar").classList.toggle("has-photos", n > 0);
  $("#step1Info").textContent = n === 0 ? "14 photos fill one camera" : `${n} photo${n === 1 ? "" : "s"} added · add more`;
  $("#step3Info").textContent = n === 0 ? "Add photos first" : "Print at 100 % / Actual size";
  if (L.error) { main.innerHTML = `<p class="layout-error">${L.error}</p>`; save(); return; }
  $("#summary").textContent = (n ? `${n} photo${n === 1 ? "" : "s"} · ${L.pages.length} page${L.pages.length === 1 ? "" : "s"}` : "No photos yet") +
    ` · ${L.photo_mm} × ${L.photo_mm} mm`;
  const cc = $("#cameraCount"), PER_CAMERA = 14;
  cc.hidden = state.settings.photo !== 36;
  if (!cc.hidden) {
    const full = Math.floor(n / PER_CAMERA), rest = n % PER_CAMERA;
    cc.classList.toggle("done", n > 0 && rest === 0);
    cc.textContent = n === 0 ? "Add 14 photos to fill one camera"
      : n < PER_CAMERA ? `${n} of 14 photos for one camera`
      : rest === 0 ? (full === 1 ? "✓ 14 photos: one camera full" : `✓ ${full} cameras full (14 photos each)`)
      : `${full === 1 ? "One camera" : full + " cameras"} full + ${rest} of 14 for the next`;
  }
  const landscape = L.width > L.height;
  applySheetSize(false);
  L.pages.forEach((page, p) => {
    const frame = document.createElement("div"); frame.className = "sheet-frame";
    const sheet = document.createElement("div"); sheet.className = "sheet" + (landscape ? " landscape" : "");
    sheet.style.aspectRatio = `${L.width} / ${L.height}`; sheet.style.setProperty("--W", L.width);
    // cut marks and ruler (same geometry as the PDF)
    const svg = svgEl("svg", { viewBox: `0 0 ${L.width} ${L.height}`, class: "marks-layer" });
    for (const l of page.lines) {
      svg.appendChild(svgEl("line", { x1: l.x1, y1: l.y1, x2: l.x2, y2: l.y2, stroke: l.color,
        "stroke-width": Math.max(l.width, 0.12), ...(l.dashed ? { "stroke-dasharray": "1.5 1" } : {}) }));
    }
    if (L.ruler) {
      const r = L.ruler, g = svgEl("g", { stroke: "#4d4d4d", "stroke-width": 0.2 });
      g.appendChild(svgEl("line", { x1: r.x, y1: r.y, x2: r.x + r.length, y2: r.y }));
      for (const k of [0, r.length]) g.appendChild(svgEl("line", { x1: r.x + k, y1: r.y - 2, x2: r.x + k, y2: r.y + 2 }));
      const t = svgEl("text", { x: L.width / 2, y: r.y + 4.8, "font-size": 2.5, "text-anchor": "middle", fill: "#4d4d4d" });
      t.textContent = `Check: ${r.length} mm. Print at 100 % / Actual size.`;
      svg.appendChild(g); svg.appendChild(t);
    }
    sheet.appendChild(svg);
    const grid = document.createElement("div"); grid.className = "grid";
    Object.assign(grid.style, {
      left: `calc(${L.origin_x} * var(--mm))`, top: `calc(${L.origin_y} * var(--mm))`,
      gridTemplateColumns: `repeat(${L.cols}, calc(${L.photo_mm} * var(--mm)))`, gap: `calc(${L.gap_mm} * var(--mm))`,
    });
    for (let k = 0; k < L.per_page; k++) {
      const i = p * L.per_page + k, it = state.items[i];
      if (!it) {
        const empty = document.createElement("div"); empty.className = "empty"; empty.textContent = "+";
        empty.title = "Add photos"; empty.onclick = () => $("#file").click(); grid.appendChild(empty); continue;
      }
      requestPreview(it);
      const pv = previews.get(it.uid), dpi = dpiOf(it);
      const tile = document.createElement("div"); tile.className = "tile" + (pv.loading ? " loading" : "");
      tile.dataset.uid = it.uid; tile.title = it.name;
      tile.innerHTML = `<img alt="">${dpi < 200 ? `<span class="warn" title="Low resolution">${dpi} dpi</span>` : ""}
        <span class="nr">${i + 1}</span>`;
      if (pv.url) tile.querySelector("img").src = pv.url;
      tile.onclick = (e) => openPhotoMenu(it.uid, e); // click or tap: photo menu
      tile.oncontextmenu = (e) => { e.preventDefault(); openPhotoMenu(it.uid, e); };
      grid.appendChild(tile);
    }
    sheet.appendChild(grid); frame.appendChild(sheet);
    frame.append(`Page ${p + 1} of ${L.pages.length} · ${state.settings.paper} ${state.settings.orientation} · ` +
      `${L.cols} × ${L.rows} photos of ${L.photo_mm} mm`);
    main.appendChild(frame);
    // touch: hold briefly before dragging, so a swipe scrolls the page and a tap opens the photo menu
    Sortable.create(grid, { group: "photos", draggable: ".tile", animation: 120, onEnd: reordered,
      delay: 250, delayOnTouchOnly: true, touchStartThreshold: 6 });
  });
  save();
}
// ------------------------------------------------------------ sheet size: fit to window + zoom
const Z_MIN = 0.5, Z_MAX = 4;
let zoom = 1; // relative to "fit"
function applySheetSize(refresh = true) {
  if (!layout || layout.error) return;
  const el = $("#pages"), cs = getComputedStyle(el);
  const availW = el.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
  const phone = matchMedia("(max-width: 860px)").matches;
  const availH = window.innerHeight - $(".topbar").offsetHeight - $(".content-foot").offsetHeight - 64; // padding + caption
  const ratio = layout.width / layout.height;
  const fit = Math.max(240, phone ? availW : Math.min(availW, availH * ratio));
  el.style.setProperty("--sheet-w", Math.round(fit * zoom) + "px");
  $("#zoomFit").textContent = Math.abs(zoom - 1) < 0.01 ? "Fit" : Math.round(zoom * 100) + " %";
  $("#zoomOut").disabled = zoom <= Z_MIN + 0.001; $("#zoomIn").disabled = zoom >= Z_MAX - 0.001;
  if (refresh) sharpen();
}
const sharpen = debounce(() => state.items.forEach(requestPreview), 250);
function setZoom(z) { zoom = Math.min(Z_MAX, Math.max(Z_MIN, z)); applySheetSize(); }
$("#zoomIn").onclick = () => setZoom(zoom * 1.25);
$("#zoomOut").onclick = () => setZoom(zoom / 1.25);
$("#zoomFit").onclick = () => setZoom(1);
$("#pages").addEventListener("wheel", (e) => {
  if (!(e.ctrlKey || e.metaKey)) return;
  e.preventDefault(); setZoom(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1));
}, { passive: false });
let resizeFrame = 0;
window.addEventListener("resize", () => { cancelAnimationFrame(resizeFrame); resizeFrame = requestAnimationFrame(applySheetSize); });

function reordered() {
  const order = [...document.querySelectorAll(".tile")].map((t) => t.dataset.uid);
  state.items.sort((a, b) => order.indexOf(a.uid) - order.indexOf(b.uid));
  draw();
}
function itemsChanged() { refreshLayout(); }
function removeItem(u) {
  const it = state.items.find((x) => x.uid === u);
  state.items = state.items.filter((x) => x.uid !== u);
  if (it && !state.items.some((x) => x.id === it.id)) PP.store.del(it.id);
  itemsChanged();
}
function moveItem(u, d) {
  const i = state.items.findIndex((x) => x.uid === u), j = i + d;
  if (i < 0 || j < 0 || j >= state.items.length) return;
  [state.items[i], state.items[j]] = [state.items[j], state.items[i]];
  draw();
}

// ------------------------------------------------------------ photo menu (touch screens, no hover)
const touchUI = matchMedia("(pointer: coarse)");
let menuUid = null;
function openPhotoMenu(u, ev) {
  const i = state.items.findIndex((x) => x.uid === u); if (i < 0) return;
  menuUid = u;
  const n = state.items.length, pv = previews.get(u), m = $("#photoMenu");
  $("#amTitle").textContent = `Photo ${i + 1} of ${n}`;
  $("#amName").textContent = state.items[i].name;
  $("#amImg").src = pv?.url || "";
  m.querySelector('[data-a="left"]').disabled = i === 0;
  m.querySelector('[data-a="right"]').disabled = i === n - 1;
  const del = m.querySelector('[data-a="del"]'); del.classList.remove("armed"); del.querySelector(".del-label").textContent = "Remove";
  document.querySelectorAll(".tile.selected").forEach((t) => t.classList.remove("selected"));
  const tile = document.querySelector(`.tile[data-uid="${u}"]`); tile?.classList.add("selected");
  m.hidden = false;
  const sheet = m.querySelector(".action-sheet");
  if (touchUI.matches) { sheet.style.left = sheet.style.top = ""; return; }
  // desktop: small popup next to the photo (or at the mouse for a right-click), kept inside the window
  if (ev && ev.clientX !== undefined) m.dataset.x = ev.clientX, m.dataset.y = ev.clientY;
  const r = tile ? tile.getBoundingClientRect() : null, w = sheet.offsetWidth, h = sheet.offsetHeight, pad = 8;
  const right = ev?.type === "contextmenu" ? +m.dataset.x : r ? r.right + 8 : +m.dataset.x;
  let x = right + w + pad <= innerWidth ? right : (r ? r.left - 8 : +m.dataset.x) - w;
  let y = ev?.type === "contextmenu" ? +m.dataset.y : r ? r.top : +m.dataset.y;
  x = Math.max(pad, Math.min(x, innerWidth - w - pad)); y = Math.max(pad, Math.min(y, innerHeight - h - pad));
  sheet.style.left = x + "px"; sheet.style.top = y + "px";
}
function closePhotoMenu() {
  $("#photoMenu").hidden = true; menuUid = null;
  document.querySelectorAll(".tile.selected").forEach((t) => t.classList.remove("selected"));
}
$("#photoMenu").addEventListener("click", (e) => {
  if (e.target.id === "photoMenu") return closePhotoMenu();
  const b = e.target.closest("button"), u = menuUid; if (!b || !u) return;
  switch (b.dataset.a) {
    case "mask": closePhotoMenu(); return openMask(u);
    case "edit": closePhotoMenu(); return openEditor(u);
    case "dup": closePhotoMenu(); duplicate(u); return status("Photo duplicated.");
    case "left": case "right": moveItem(u, b.dataset.a === "left" ? -1 : 1); return openPhotoMenu(u, { type: "move" }); // stay open for further moves
    case "del":
      if (!b.classList.contains("armed")) { b.classList.add("armed"); b.querySelector(".del-label").textContent = touchUI.matches ? "Tap again" : "Click again"; return; }
      closePhotoMenu(); removeItem(u); return status("Photo removed.");
    default: closePhotoMenu();
  }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#photoMenu").hidden) closePhotoMenu(); });
// desktop popup: close when the page scrolls or the window changes size
for (const ev of ["scroll", "resize"]) addEventListener(ev, () => { if (!touchUI.matches && !$("#photoMenu").hidden) closePhotoMenu(); }, true);
$("#photoMenu").addEventListener("contextmenu", (e) => { e.preventDefault(); if (e.target.id === "photoMenu") closePhotoMenu(); });

function duplicate(u) {
  const i = state.items.findIndex((x) => x.uid === u);
  state.items.splice(i + 1, 0, { ...structuredClone(state.items[i]), uid: uid() });
  itemsChanged();
}

// ------------------------------------------------------------ upload
async function upload(files) {
  files = [...files]; if (!files.length) return;
  const n = files.length, results = new Array(n), errors = [], added = new Set();
  let next = 0, done = 0;
  status(`Loading ${n} photo(s) …`);
  const merge = () => { state.items = [...state.items.filter((x) => !added.has(x.uid)), ...results.filter(Boolean)]; };
  const worker = async () => {
    while (next < n) {
      const i = next++, f = files[i];
      try {
        const r = await PP.normalize(f), id = newId();
        await PP.store.put(id + "/orig", r.blob); await PP.store.put(id + "/work", r.blob);
        results[i] = { uid: uid(), id, name: f.name, w: r.w, h: r.h, ow: r.w, oh: r.h, rotation: 0, crop: null,
                       brightness: 1, contrast: 1, saturation: 1, ver: 0 };
        added.add(results[i].uid);
      } catch (e) { errors.push(`${f.name}: ${e.message}`); }
      done++; status(`Loaded ${done} of ${n} …`); merge(); itemsChanged();
    }
  };
  await Promise.all([worker(), worker()]);
  const ok = results.filter(Boolean).length;
  status(errors.length ? `${ok} added. Not loaded: ` + errors.join(" · ") : `${ok} photo(s) added.`, errors.length > 0);
}
$("#btnAdd").onclick = () => $("#file").click();
$("#file").onchange = (e) => { upload(e.target.files); e.target.value = ""; };
let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer?.types.includes("Files");
window.addEventListener("dragenter", (e) => { if (hasFiles(e)) { dragDepth++; document.body.classList.add("dragging"); } });
window.addEventListener("dragleave", () => { if (--dragDepth <= 0) { dragDepth = 0; document.body.classList.remove("dragging"); } });
window.addEventListener("dragover", (e) => { if (hasFiles(e)) e.preventDefault(); });
window.addEventListener("drop", (e) => {
  if (!e.dataTransfer?.files.length) return;
  e.preventDefault(); dragDepth = 0; document.body.classList.remove("dragging"); upload(e.dataTransfer.files);
});

// ------------------------------------------------------------ settings
function clampNum(v, lo, hi, dflt) { v = parseFloat(v); return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt; }
function readSettings() {
  const s = state.settings;
  s.paper = $("#paper").value; s.orientation = $("#orientation").value;
  s.photo = clampNum($("#photo").value, 10, 200, 36); s.gap = clampNum($("#gap").value, 0, 50, 8);
  s.margin = clampNum($("#margin").value, 0, 50, 10); s.ruler = $("#ruler").checked; s.gamma = +$("#gamma").value;
  showSettings();
}
function showSettings() {
  const s = state.settings;
  $("#paper").value = s.paper; $("#orientation").value = s.orientation; $("#photo").value = s.photo;
  $("#gap").value = s.gap; $("#margin").value = s.margin; $("#ruler").checked = s.ruler; $("#gamma").value = s.gamma;
  $("#photoIn").textContent = `(${(s.photo / 25.4).toFixed(2)} in)`;
  $("#cameraSize").classList.toggle("is36", s.photo === 36);
  $("#gammaOut").textContent = s.gamma === 1 ? "off" : "+" + Math.round((s.gamma - 1) * 100) + " %";
  fillPresetSelects();
}
for (const id of ["paper", "orientation", "photo", "gap", "margin", "ruler"]) $("#" + id).onchange = () => { readSettings(); refreshLayout(); };
$("#gamma").oninput = () => { readSettings(); save(); };
$("#settingsToggle").onclick = () => {
  const open = $(".sidebar").classList.toggle("open");
  $("#settingsToggle").setAttribute("aria-expanded", open);
};
$("#use36").onclick = () => { $("#photo").value = 36; readSettings(); refreshLayout(); };

async function fetchPdf() {
  readSettings(); status("Creating PDF …");
  const entries = [];
  for (const it of state.items) {
    const blob = await workBlob(it.id); if (!blob) throw new Error(`“${it.name}” is missing in browser storage`);
    entries.push({ item: itemPayload(it), blob });
  }
  const pdf = await PP.makePdf(layoutPayload(), entries, state.settings.gamma, config.version,
    (i, n) => status(`Creating PDF … ${i} of ${n}`));
  status("PDF ready.");
  return URL.createObjectURL(pdf);
}
function pdfName() {
  const s = state.settings, g = s.gamma !== 1 ? `_bright${Math.round((s.gamma - 1) * 100)}` : "";
  return `photos_${s.photo}mm_${s.paper.replace(/[^A-Za-z0-9]+/g, "")}${g}.pdf`;
}
$("#btnPdf").onclick = async () => {
  try {
    const url = await fetchPdf(), a = document.createElement("a");
    a.href = url; a.download = pdfName(); a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000);
  } catch (e) { status(e.message, true); }
};
$("#btnView").onclick = async () => {
  const w = window.open("", "_blank");
  try { const url = await fetchPdf(); if (w) w.location = url; else location.href = url; }
  catch (e) { if (w) w.close(); status(e.message, true); }
};
$("#btnClear").onclick = () => {
  if (!state.items.length || !confirm(`Remove all ${state.items.length} photos from this browser?`)) return;
  PP.store.clear();
  state.items = []; itemsChanged(); status("All photos removed.");
};

// ------------------------------------------------------------ cut marks (presets + editor)
function allPresets() { return { ...BUILTIN_PRESETS, ...userPresets() }; }
function fillPresetSelects() {
  const user = userPresets(), cur = state.settings.preset;
  for (const sel of [$("#markPreset"), $("#drawerPreset")]) {
    sel.innerHTML = "";
    const g1 = document.createElement("optgroup"); g1.label = "Built-in";
    for (const k in BUILTIN_PRESETS) g1.appendChild(new Option(k, k));
    sel.appendChild(g1);
    if (Object.keys(user).length) {
      const g2 = document.createElement("optgroup"); g2.label = "My presets";
      for (const k in user) g2.appendChild(new Option(k, k));
      sel.appendChild(g2);
    }
    if (!cur) sel.appendChild(new Option("Custom", ""));
    sel.value = cur || "";
  }
  $("#presetDelete").disabled = !cur || !(cur in user);
  const st = state.settings;
  $("#settingsSummary").textContent = `${st.paper} · ${st.photo} × ${st.photo} mm · ${st.preset || "Custom marks"}`;
}
function choosePreset(name) {
  const p = allPresets()[name]; if (!p) return;
  state.settings.preset = name; state.settings.marks = structuredClone(p);
  fillPresetSelects(); drawMarkList(); refreshLayout();
}
$("#markPreset").onchange = (e) => choosePreset(e.target.value);
$("#drawerPreset").onchange = (e) => choosePreset(e.target.value);
$("#btnMarks").onclick = () => { $("#marks").hidden = false; drawMarkList(); };
$("#marksDone").onclick = () => { $("#marks").hidden = true; };

function marksEdited() { state.settings.preset = ""; fillPresetSelects(); refreshLayout(); }
function drawMarkList() {
  const list = $("#markList"); list.innerHTML = "";
  if (!state.settings.marks.length) list.innerHTML = `<p class="small">No cut marks.</p>`;
  state.settings.marks.forEach((m, i) => {
    const box = document.createElement("div"); box.className = "mark";
    const opts = Object.entries(MARK_TYPES).map(([k, v]) => `<option value="${k}"${k === m.type ? " selected" : ""}>${v}</option>`).join("");
    box.innerHTML = `
      <div class="mark-head"><select data-k="type">${opts}</select><button data-del title="Remove">✕</button></div>
      <div class="mark-fields">
        ${m.type === "corners" ? `<label>Length <input data-k="length" type="number" min="0.2" max="30" step="0.1" value="${m.length}"> mm</label>` : ""}
        ${m.type !== "lines" ? `<label>${m.type === "outline" ? "Distance" : "Offset"} <input data-k="offset" type="number" min="0" max="10" step="0.1" value="${m.offset}"> mm</label>` : ""}
        <label>Width <input data-k="width" type="number" min="0.02" max="2" step="0.02" value="${m.width}"> mm</label>
        <label>Colour <input data-k="color" type="color" value="${m.color}"></label>
        <label><input data-k="dashed" type="checkbox"${m.dashed ? " checked" : ""}> Dashed</label>
      </div>`;
    box.querySelectorAll("[data-k]").forEach((el) => {
      el.addEventListener(el.type === "color" ? "input" : "change", () => {
        const k = el.dataset.k;
        if (k === "type") m.type = el.value;
        else if (k === "color") m.color = el.value;
        else if (k === "dashed") m.dashed = el.checked;
        else m[k] = clampNum(el.value, +el.min, +el.max, m[k]);
        if (k === "type") drawMarkList();
        marksEdited();
      });
    });
    box.querySelector("[data-del]").onclick = () => { state.settings.marks.splice(i, 1); drawMarkList(); marksEdited(); };
    list.appendChild(box);
  });
}
$("#markAdd").onclick = () => {
  const used = new Set(state.settings.marks.map((m) => m.type));
  const type = ["corners", "lines", "outline"].find((t) => !used.has(t)) || "corners";
  state.settings.marks.push({ ...DEFAULT_MARK, type, offset: type === "corners" ? 0.8 : 0 });
  drawMarkList(); marksEdited();
};
$("#presetSave").onclick = () => {
  const name = (prompt("Name for this cut mark preset:", "My marks") || "").trim();
  if (!name) return;
  if (name in BUILTIN_PRESETS) { alert("Please choose a name that is not a built-in preset."); return; }
  const user = userPresets(); user[name] = structuredClone(state.settings.marks);
  localStorage.setItem(PRESET_STORE, JSON.stringify(user));
  state.settings.preset = name; fillPresetSelects(); save(); status(`Preset “${name}” saved.`);
};
$("#presetDelete").onclick = () => {
  const name = state.settings.preset, user = userPresets();
  if (!(name in user) || !confirm(`Delete preset “${name}”?`)) return;
  delete user[name]; localStorage.setItem(PRESET_STORE, JSON.stringify(user));
  state.settings.preset = ""; fillPresetSelects(); save();
};

// ------------------------------------------------------------ mask dialog (Cropper.js)
let cropper = null, maskItem = null, fitRatio = 1, zoomLock = false;
const D = $("#mask");
const SLIDERS = ["brightness", "contrast", "saturation"];
function openMask(u) {
  const it = state.items.find((x) => x.uid === u); if (!it) return;
  maskItem = structuredClone(it);
  $("#maskTitle").textContent = it.name;
  for (const k of SLIDERS) $("#" + k).value = maskItem[k];
  $("#visibleGroup").hidden = state.settings.photo !== 36;
  $("#maskGrid").checked = !!state.settings.maskGrid; D.classList.toggle("show-grid", !!state.settings.maskGrid);
  showSliders();
  D.hidden = false;
  startCropper();
}
async function startCropper() {
  if (cropper) { cropper.destroy(); cropper = null; }
  const img = $("#maskImg");
  img.src = await workUrl(maskItem);
  cropper = new Cropper(img, {
    viewMode: 1, dragMode: "move", aspectRatio: 1, autoCropArea: 1, cropBoxMovable: false, cropBoxResizable: false,
    toggleDragModeOnDblclick: false, guides: false, center: false, highlight: false, background: true,
    wheelZoomRatio: 0.08, checkCrossOrigin: false,
    ready() { const g = geo(maskItem); place(coverView(g, cropToView(g, maskItem.crop))); },
    crop() { showDpi(); },
    cropend() { ensureCover(); },
    zoom(e) {
      if (e.detail.ratio < fitRatio * 0.999) { e.preventDefault(); cropper.zoomTo(fitRatio); }
      else setTimeout(() => { syncZoom(); ensureCover(); }, 0);
    },
  });
}
// The mask stays fixed in the middle; the photo is placed underneath so that the given view is under the mask.
let placing = false;
function place(view) {
  placing = true;
  const g = geo(maskItem), c = cropper.getContainerData();
  const T = Math.round(Math.min(c.width, c.height) * 0.86);
  const box = { left: (c.width - T) / 2, top: (c.height - T) / 2, width: T, height: T };
  cropper.rotateTo(g.deg); cropper.scale(g.fx, g.fy);
  const cr = viewToCrop(g, view), width = T / cr.w, height = width * g.bh / g.bw;
  const left = box.left - cr.x * width, top = box.top - cr.y * height;
  // photo first, then mask, then photo again (Cropper would otherwise shrink the mask to the photo)
  cropper.setCanvasData({ left, top, width, height });
  cropper.setCropBoxData(box);
  cropper.setCanvasData({ left, top, width, height });
  fitRatio = (T / (Math.min(g.W, g.H) / g.k) * g.bw) / cropper.getCanvasData().naturalWidth;
  const cb = D.querySelector(".cropper-crop-box");
  if (cb && !cb.querySelector(".visible-area")) { const v = document.createElement("div"); v.className = "visible-area"; cb.appendChild(v); }
  if (cb && !cb.querySelector(".mask-grid")) cb.insertAdjacentHTML("beforeend", MASK_GRID);
  placing = false;
  syncZoom(); showDpi(); showTransform();
}
function readView() {
  const g = geo(maskItem), d = cropper.getData();
  return cropToView(g, { x: d.x / g.bw, y: d.y / g.bh, w: d.width / g.bw, h: d.height / g.bh });
}
function ensureCover() {
  if (!cropper || placing) return;
  const g = geo(maskItem), v = readView(), c = coverView(g, v);
  if (Math.abs(c.side - v.side) > 0.5 || Math.abs(c.px - v.px) > 0.5 || Math.abs(c.py - v.py) > 0.5) place(c);
}
// change rotation or flip while keeping the same part of the photo under the mask
function transform(fn) { const v = readView(); fn(); place(coverView(geo(maskItem), v)); }
function showTransform() {
  const a = maskItem.angle || 0;
  $("#angle").value = a; $("#angleOut").textContent = (a > 0 ? "+" : "") + a.toFixed(1) + "°";
  $("#flipH").setAttribute("aria-pressed", !!maskItem.flipH); $("#flipV").setAttribute("aria-pressed", !!maskItem.flipV);
}
function syncZoom() {
  if (!cropper) return; const cd = cropper.getCanvasData();
  zoomLock = true; $("#zoom").value = (cd.width / cd.naturalWidth) / fitRatio; zoomLock = false;
}
$("#zoom").oninput = (e) => { if (!zoomLock && cropper) { cropper.zoomTo(fitRatio * +e.target.value); ensureCover(); } };
D.querySelectorAll("[data-rot]").forEach((b) => b.onclick = () => transform(() => {
  maskItem.rotation = ((maskItem.rotation || 0) + +b.dataset.rot + 360) % 360;
}));
$("#flipH").onclick = () => transform(() => { maskItem.flipH = !maskItem.flipH; });
$("#flipV").onclick = () => transform(() => { maskItem.flipV = !maskItem.flipV; });
$("#angle").oninput = (e) => transform(() => { maskItem.angle = Math.round(+e.target.value * 10) / 10; });
$("#angleReset").onclick = () => transform(() => { maskItem.angle = 0; });
$("#cropReset").onclick = () => place(cropToView(geo(maskItem), null));
function readCrop() { return viewToCrop(geo(maskItem), readView()); }
function showDpi() {
  if (!cropper || !maskItem) return;
  const dpi = dpiOf({ ...maskItem, crop: readCrop() }), el = $("#dpi");
  el.textContent = `Print resolution: about ${dpi} dpi` + (dpi < 200 ? " – will look soft, zoom out a little" : "");
  el.classList.toggle("warning", dpi < 200);
}
function showSliders() {
  for (const k of SLIDERS) {
    const v = +$("#" + k).value; maskItem[k] = v; D.style.setProperty("--" + k, v);
    $("#" + k).nextElementSibling.textContent = (v >= 1 ? "+" : "") + Math.round((v - 1) * 100) + " %";
  }
}
for (const k of SLIDERS) $("#" + k).oninput = showSliders;
$("#slidersReset").onclick = () => { for (const k of SLIDERS) $("#" + k).value = 1; showSliders(); };
$("#visible").onchange = (e) => D.classList.toggle("show-visible", e.target.checked);
// grid over the mask: thirds (bright) and sixths (faint); remembered; shown briefly while straightening
const MASK_GRID = `<svg class="mask-grid" viewBox="0 0 6 6" preserveAspectRatio="none" aria-hidden="true">
  <g class="fine">${[1, 3, 5].map((k) => `<line x1="${k}" y1="0" x2="${k}" y2="6"/><line x1="0" y1="${k}" x2="6" y2="${k}"/>`).join("")}</g>
  <g class="thirds">${[2, 4].map((k) => `<line x1="${k}" y1="0" x2="${k}" y2="6"/><line x1="0" y1="${k}" x2="6" y2="${k}"/>`).join("")}</g></svg>`;
$("#maskGrid").onchange = (e) => { state.settings.maskGrid = e.target.checked; D.classList.toggle("show-grid", e.target.checked); save(); };
let straightenTimer = 0;
$("#angle").addEventListener("input", () => {
  D.classList.add("straightening"); clearTimeout(straightenTimer);
  straightenTimer = setTimeout(() => D.classList.remove("straightening"), 900);
});
function closeMask() { if (cropper) { cropper.destroy(); cropper = null; } D.hidden = true; maskItem = null; }
$("#maskCancel").onclick = closeMask;
$("#maskOk").onclick = () => {
  const it = state.items.find((x) => x.uid === maskItem.uid);
  if (it) Object.assign(it, { rotation: maskItem.rotation || 0, angle: maskItem.angle || 0, flipH: !!maskItem.flipH, flipV: !!maskItem.flipV, crop: readCrop(),
    brightness: maskItem.brightness, contrast: maskItem.contrast, saturation: maskItem.saturation });
  closeMask(); draw();
};
$("#toEditor").onclick = () => { const u = maskItem.uid; $("#maskOk").click(); openEditor(u, true); };
$("#revert").onclick = async () => {
  if (!confirm("Discard all edits from the image editor? (Also applies to duplicates of this photo.)")) return;
  const orig = await PP.store.get(maskItem.id + "/orig");
  await PP.store.put(maskItem.id + "/work", orig);
  const bmp = await createImageBitmap(orig); imageChanged(maskItem.id, bmp.width, bmp.height); bmp.close?.();
  const u = maskItem.uid; closeMask(); openMask(u);
};
function imageChanged(id, w, h) {
  for (const it of state.items.filter((x) => x.id === id)) {
    if (it.w !== w || it.h !== h) { it.crop = null; it.rotation = 0; it.angle = 0; it.flipH = it.flipV = false; }
    it.w = w; it.h = h; it.ver = (it.ver || 0) + 1;
  }
  draw();
}
document.addEventListener("keydown", (e) => {
  if (!D.hidden) { if (e.key === "Escape") closeMask(); if (e.key === "Enter" && e.target.tagName !== "BUTTON") $("#maskOk").click(); }
  else if (!$("#marks").hidden && e.key === "Escape") $("#marks").hidden = true;
});

// ------------------------------------------------------------ TOAST UI Image Editor
const SVG = "vendor/tui/svg/";
const THEME = {
  "common.bi.image": "", "common.bisize.width": "0px", "common.bisize.height": "0px",
  "common.backgroundColor": "#1b1e24", "header.backgroundColor": "transparent", "header.border": "0px",
  "menu.normalIcon.path": SVG + "icon-d.svg", "menu.normalIcon.name": "icon-d",
  "menu.activeIcon.path": SVG + "icon-b.svg", "menu.activeIcon.name": "icon-b",
  "menu.disabledIcon.path": SVG + "icon-a.svg", "menu.disabledIcon.name": "icon-a",
  "menu.hoverIcon.path": SVG + "icon-c.svg", "menu.hoverIcon.name": "icon-c",
  "submenu.normalIcon.path": SVG + "icon-d.svg", "submenu.normalIcon.name": "icon-d",
  "submenu.activeIcon.path": SVG + "icon-c.svg", "submenu.activeIcon.name": "icon-c",
};
let editor = null, editorItem = null, editorBack = false;
async function openEditor(u, backToMask = false) {
  editorItem = state.items.find((x) => x.uid === u); if (!editorItem) return;
  editorBack = backToMask;
  $("#editor").hidden = false;
  editor = new tui.ImageEditor("#editorHost", {
    includeUI: {
      loadImage: { path: await workUrl(editorItem), name: "Photo" },
      theme: THEME, initMenu: "filter", menuBarPosition: "bottom",
      menu: ["crop", "flip", "rotate", "draw", "shape", "text", "filter", "icon"],
      uiSize: { width: "100%", height: "100%" },
    },
    cssMaxWidth: Math.round(window.innerWidth * 0.8), cssMaxHeight: Math.round(window.innerHeight * 0.62),
    usageStatistics: false,
  });
}
function closeEditor() {
  if (editor) { editor.destroy(); editor = null; }
  $("#editorHost").innerHTML = ""; $("#editor").hidden = true;
  const u = editorItem?.uid; editorItem = null;
  if (editorBack && u) openMask(u);
}
$("#editorCancel").onclick = closeEditor;
$("#editorOk").onclick = async () => {
  try {
    $("#editorOk").disabled = true; status("Applying edits …");
    try { editor.discardSelection?.(); editor.stopDrawingMode?.(); } catch (e) { /* ignore */ }
    const blob = await (await fetch(editor.toDataURL({ format: "jpeg", quality: 0.95 }))).blob();
    const r = await PP.normalize(new File([blob], "edited.jpg", { type: "image/jpeg" }));
    await PP.store.put(editorItem.id + "/work", r.blob);
    imageChanged(editorItem.id, r.w, r.h); status("Edits applied.");
    closeEditor();
  } catch (e) { status(e.message, true); } finally { $("#editorOk").disabled = false; }
};

// ------------------------------------------------------------ welcome popup
const WELCOME_STORE = "photoprint-welcome-hidden";
function showWelcome() {
  let hidden = false; try { hidden = localStorage.getItem(WELCOME_STORE) === "1"; } catch (e) { /* ignore */ }
  if (hidden) return;
  $("#welcome").hidden = false; $(".welcome").focus();
}
function closeWelcome() {
  if ($("#welcomeHide").checked) { try { localStorage.setItem(WELCOME_STORE, "1"); } catch (e) { /* ignore */ } }
  $("#welcome").hidden = true;
}
$("#welcomeStart").onclick = closeWelcome;
$("#welcome").addEventListener("click", (e) => { if (e.target.id === "welcome") closeWelcome(); });
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#welcome").hidden) closeWelcome(); });

// ------------------------------------------------------------ start
(async function start() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE) || "null");
    if (s?.settings) state = { items: s.items || [], settings: { ...state.settings, ...s.settings } };
  } catch (e) { /* ignore */ }
  try {
    config = window.PHOTOPRINT_CONFIG || { version: "3" };
    document.querySelectorAll(".version").forEach((e) => e.textContent = "v" + config.version);
    if (config.githubUrl) { const g = $(".gh"); g.href = config.githubUrl; g.hidden = false; }
    for (const [name, [w, h]] of Object.entries(PP.PAPERS)) { const o = new Option(name, name); o.title = `${w} × ${h} mm`; $("#paper").appendChild(o); }
    if (!(state.settings.paper in PP.PAPERS)) state.settings.paper = "A4";
    if (state.items.length) {
      const ids = [...new Set(state.items.map((x) => x.id))];
      const keys = new Set(await PP.store.keys());
      const before = state.items.length; state.items = state.items.filter((x) => keys.has(x.id + "/work"));
      if (state.items.length < before) status(`${before - state.items.length} photo(s) were no longer in browser storage.`, true);
    }
  } catch (e) { status("Browser storage not available: " + e.message, true); }
  showSettings(); refreshLayout(); showWelcome();
})();
