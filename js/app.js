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
  settings: { paper: usLike ? "Letter" : "A4", orientation: "portrait", format: "camera", photo: 36, rectW: 60, rectH: 90, perPage: 0, slots: "auto",
              gap: 8, margin: 10, ruler: true, gamma: 1, preset: "Corner marks", marks: structuredClone(BUILTIN_PRESETS["Corner marks"]) },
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
  return { id: it.id, w: it.w, h: it.h, orient: it.orient || "auto", rotation: it.rotation || 0, angle: it.angle || 0,
           flipH: !!it.flipH, flipV: !!it.flipV, crop: it.crop || null,
           brightness: it.brightness ?? 1, contrast: it.contrast ?? 1, saturation: it.saturation ?? 1, deco: it.deco || null };
}
// photo format: A = short side, B = long side (mm) and a label
const isCamera = () => state.settings.format === "camera";
function fmt() {
  const s = state.settings, f = PP.FORMATS[s.format];
  if (f) return { A: f.A, B: f.B, label: f.label, slug: s.format === "camera" ? "36mm" : s.format + "cm" };
  if (s.format === "rect") {
    const A = Math.min(s.rectW, s.rectH), B = Math.max(s.rectW, s.rectH);
    return { A, B, label: `${A} × ${B} mm`, slug: `${A}x${B}mm` };
  }
  return { A: s.photo, B: s.photo, label: `${s.photo} × ${s.photo} mm`, slug: `${s.photo}mm` };
}
function layoutPayload() {
  const s = state.settings, f = fmt();
  // slot orientation when both fit the same number: the one most photos have
  let land = 0; for (const it of state.items) if (PP.itemOrient(it, f.A, f.B) === "landscape") land++;
  return { paper: s.paper, orientation: s.orientation, A: f.A, B: f.B, label: f.label, per_page: s.perPage || 0, slots: s.slots || "auto",
           prefer: land * 2 > state.items.length ? "landscape" : "portrait",
           gap_mm: s.gap, margin_mm: s.margin, ruler: s.ruler, marks: s.marks };
}
const itemAspect = (it) => { const f = fmt(), z = PP.itemSize(it, f.A, f.B); return z.w / z.h; };
// the slot a photo sits in (page and position follow from its place in the list)
function slotOf(it) {
  const L = layout; if (!L || L.error) return null;
  const i = state.items.indexOf(it); if (i < 0) return null;
  return L.pages[Math.floor(i / L.per_page)]?.slots[i % L.per_page] || null;
}
const fitOf = (it) => { const sl = slotOf(it); return sl ? PP.slotFit(itemPayload(it), layoutPayload(), sl) : { w: 1, h: 1, turn: false }; };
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
// Geometry (box, view, cover) is shared with the renderer in js/core.js, so the mask and the print always match.
const { geo, cropToView, viewToCrop, coverView } = PP;
function dpiOf(it) {
  const f = fmt(), z = PP.itemSize(it, f.A, f.B), v = cropToView(geo(it), it.crop, z.w / z.h);
  return Math.round(v.w / (z.w / 25.4));
}
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }

// ------------------------------------------------------------ tile previews (rendered by the server = identical to the PDF)
let running = 0; const queue = [];
// preview resolution follows the shown tile size (zoom, sharp displays), in steps of 128 px
function tilePx() {
  const w = parseFloat($("#pages").style.getPropertyValue("--sheet-w")) || 480;
  const css = layout && !layout.error ? w * layout.slot_long / layout.width : 100;
  return Math.min(1024, Math.max(256, Math.ceil(css * (window.devicePixelRatio || 1) / 128) * 128));
}
function requestPreview(it) {
  const f = fitOf(it);
  const key = JSON.stringify(itemPayload(it)) + "|" + (it.ver || 0) + "|" + [f.w, f.h, f.turn], px = tilePx();
  const p = previews.get(it.uid);
  if (p && p.key === key && p.px >= px) return;
  previews.set(it.uid, { key, px, url: p ? p.url : null, loading: !(p && p.key === key) });
  queue.push(it.uid); pump();
}
function pump() {
  while (running < 3 && queue.length) {
    const u = queue.shift(); const it = state.items.find((x) => x.uid === u); if (!it) continue;
    const { key, px } = previews.get(u); running++;
    const f = fitOf(it), k = px / Math.max(f.w, f.h);
    workBlob(it.id)
      .then((blob) => {
        if (!blob) throw new Error("Photo not found in browser storage");
        return PP.render(itemPayload(it), blob, Math.round(f.w * k), Math.round(f.h * k), 1, f.turn, f.w);
      })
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
  $("#step1Info").textContent = n ? `${n} photo${n === 1 ? "" : "s"} added · add more` : isCamera() ? "14 photos fill one camera" : "JPG, PNG, HEIC and more";
  $("#step3Info").textContent = n === 0 ? "Add photos first" : "Print at 100 % / Actual size";
  fillPerPage();
  if (L.error) { main.innerHTML = `<p class="layout-error">${L.error}</p>`; save(); return; }
  $("#summary").textContent = (n ? `${n} photo${n === 1 ? "" : "s"} · ${L.pages.length} page${L.pages.length === 1 ? "" : "s"}` : "No photos yet") +
    ` · ${L.label}`;
  const cc = $("#cameraCount"), PER_CAMERA = 14;
  cc.hidden = !isCamera();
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
    // one grid per block (blocks hold slots of one orientation; a mixed page has two). Photos can be dragged between them.
    let k = 0;
    const grids = L.blocks.map((b) => {
      const grid = document.createElement("div"); grid.className = "grid";
      Object.assign(grid.style, {
        left: `calc(${b.x} * var(--mm))`, top: `calc(${b.y} * var(--mm))`,
        gridTemplateColumns: `repeat(${b.cols}, calc(${b.sw} * var(--mm)))`,
        columnGap: `calc(${b.gx} * var(--mm))`, rowGap: `calc(${b.gy} * var(--mm))`,
      });
      grid.style.setProperty("--slot-ratio", `${b.sw} / ${b.sh}`);
      for (let j = 0; j < b.n; j++, k++) {
        const i = p * L.per_page + k, it = state.items[i];
        if (!it) {
          const empty = document.createElement("div"); empty.className = "empty"; empty.textContent = "+";
          empty.title = "Add photos"; empty.onclick = () => $("#file").click(); grid.appendChild(empty); continue;
        }
        requestPreview(it);
        const pv = previews.get(it.uid), dpi = dpiOf(it);
        const tile = document.createElement("div"); tile.className = "tile" + (pv.loading ? " loading" : "");
        tile.dataset.uid = it.uid; tile.title = it.name;
        const turned = fitOf(it).turn;
        tile.innerHTML = `<img alt="">${dpi < 200 ? `<span class="warn" title="Low resolution">${dpi} dpi</span>` : ""}
          <span class="nr">${i + 1}</span>${turned ? `<span class="turned" title="Turned on the page to fit the layout. After cutting, the print is ${
            PP.itemOrient(it, fmt().A, fmt().B)}.">↻ turned</span>` : ""}`;
        if (pv.url) tile.querySelector("img").src = pv.url;
        tile.onclick = (e) => openPhotoMenu(it.uid, e); // click or tap: photo menu
        tile.oncontextmenu = (e) => { e.preventDefault(); openPhotoMenu(it.uid, e); };
        grid.appendChild(tile);
      }
      sheet.appendChild(grid);
      return grid;
    });
    frame.appendChild(sheet);
    frame.append(`Page ${p + 1} of ${L.pages.length} · ${state.settings.paper} ${state.settings.orientation} · ` +
      `${L.per_page} photo${L.per_page === 1 ? "" : "s"} of ${L.label} per page` + (L.mixed ? " (portrait and landscape)" : ""));
    if (L.limited && p === 0) {
      const w = document.createElement("p"); w.className = "limit-note";
      w.textContent = `Only ${L.max_per_page} fit on ${state.settings.paper} ${state.settings.orientation}` +
        (L.suggest ? ` – ${L.wanted} per page need ${L.suggest}.` : ".");
      frame.appendChild(w);
    }
    main.appendChild(frame);
    // touch: hold briefly before dragging, so a swipe scrolls the page and a tap opens the photo menu
    for (const grid of grids) Sortable.create(grid, { group: "photos", draggable: ".tile", animation: 120, onEnd: reordered,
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
    case "deco": closePhotoMenu(); return openDeco(u);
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
  s.paper = $("#paper").value; s.orientation = $("#orientation").value; s.format = $("#format").value;
  s.photo = clampNum($("#photo").value, 10, 300, 36); s.gap = clampNum($("#gap").value, 0, 50, 8);
  s.rectW = clampNum($("#rectW").value, 10, 400, 60); s.rectH = clampNum($("#rectH").value, 10, 400, 90);
  s.perPage = Math.max(0, parseInt($("#perPage").value, 10) || 0); s.slots = $("#slots").value;
  s.margin = clampNum($("#margin").value, 0, 50, 10); s.ruler = $("#ruler").checked; s.gamma = +$("#gamma").value;
  showSettings();
}
function showSettings() {
  const s = state.settings;
  $("#paper").value = s.paper; $("#orientation").value = s.orientation; $("#photo").value = s.photo;
  $("#format").value = s.format; $("#rectW").value = s.rectW; $("#rectH").value = s.rectH;
  $("#rowSquare").hidden = s.format !== "square"; $("#rowRect").hidden = s.format !== "rect";
  $("#slots").value = s.slots || "auto"; const f0 = fmt(); $("#rowSlots").hidden = Math.abs(f0.A - f0.B) < 1e-9;
  $("#gap").value = s.gap; $("#margin").value = s.margin; $("#ruler").checked = s.ruler; $("#gamma").value = s.gamma;
  $("#photoIn").textContent = `(${(s.photo / 25.4).toFixed(2)} in)`;
  $("#cameraSize").classList.toggle("is36", isCamera());
  $("#gammaOut").textContent = s.gamma === 1 ? "off" : "+" + Math.round((s.gamma - 1) * 100) + " %";
  fillPresetSelects();
}
for (const id of ["paper", "orientation", "format", "photo", "rectW", "rectH", "perPage", "slots", "gap", "margin", "ruler"])
  $("#" + id).onchange = () => { readSettings(); refreshLayout(); };
// "Per page": Max or 1 … as many as fit (a saved number that does not fit stays visible with a note)
function fillPerPage() {
  const sel = $("#perPage"), L = layout, s = state.settings;
  const max = L && !L.error ? L.max_per_page : 0, want = s.perPage || 0;
  const sig = max + "|" + want; if (sel.dataset.sig === sig) return; sel.dataset.sig = sig;
  sel.innerHTML = ""; sel.appendChild(new Option(max ? `Max (${max})` : "Max", "0"));
  for (let k = 1; k < max; k++) sel.appendChild(new Option(String(k), String(k)));
  if (want > max) sel.appendChild(new Option(`${want} (does not fit)`, String(want)));
  sel.value = String(want === max ? 0 : want);
}
$("#gamma").oninput = () => { readSettings(); save(); };
$("#settingsToggle").onclick = () => {
  const open = $(".sidebar").classList.toggle("open");
  $("#settingsToggle").setAttribute("aria-expanded", open);
};
$("#use36").onclick = () => { $("#format").value = "camera"; readSettings(); refreshLayout(); };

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
  return `photos_${fmt().slug}_${s.paper.replace(/[^A-Za-z0-9]+/g, "")}${g}.pdf`;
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
  for (const id of new Set(state.items.map((x) => x.id))) PP.store.del(id); // own sticker images and fonts stay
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
  const f1 = fmt(), sl = Math.abs(f1.A - f1.B) > 1e-9 && st.slots && st.slots !== "auto" ? ` · all ${st.slots}` : "";
  $("#settingsSummary").textContent = `${st.paper} · ${f1.label}${sl}${st.perPage ? ` · ${st.perPage} per page` : ""} · ${st.preset || "Custom marks"}`;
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
  $("#visibleGroup").hidden = !isCamera();
  showOrient();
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
    viewMode: 1, dragMode: "move", aspectRatio: itemAspect(maskItem), autoCropArea: 1, cropBoxMovable: false, cropBoxResizable: false,
    toggleDragModeOnDblclick: false, guides: false, center: false, highlight: false, background: true,
    wheelZoomRatio: 0.08, checkCrossOrigin: false,
    ready() { const g = geo(maskItem); place(coverView(g, cropToView(g, maskItem.crop, itemAspect(maskItem)))); },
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
  const g = geo(maskItem), c = cropper.getContainerData(), a = view.w / view.h;
  const bh = Math.round(Math.min(c.height * 0.86, c.width * 0.86 / a)), bwid = Math.round(bh * a);
  const box = { left: (c.width - bwid) / 2, top: (c.height - bh) / 2, width: bwid, height: bh };
  cropper.setAspectRatio(a);
  cropper.rotateTo(g.deg); cropper.scale(g.fx, g.fy);
  const cr = viewToCrop(g, view), width = bwid / cr.w, height = width * g.bh / g.bw;
  const left = box.left - cr.x * width, top = box.top - cr.y * height;
  // photo first, then mask, then photo again (Cropper would otherwise shrink the mask to the photo)
  cropper.setCanvasData({ left, top, width, height });
  cropper.setCropBoxData(box);
  cropper.setCanvasData({ left, top, width, height });
  fitRatio = (bwid / PP.maxView(g, a).w * g.bw) / cropper.getCanvasData().naturalWidth;
  const cb = D.querySelector(".cropper-crop-box");
  if (cb && !cb.querySelector(".visible-area")) { const v = document.createElement("div"); v.className = "visible-area"; cb.appendChild(v); }
  if (cb && !cb.querySelector(".mask-grid")) cb.insertAdjacentHTML("beforeend", MASK_GRID);
  placing = false;
  syncZoom(); showDpi(); showTransform();
}
function readView() {
  const g = geo(maskItem), d = cropper.getData();
  return cropToView(g, { x: d.x / g.bw, y: d.y / g.bh, w: d.width / g.bw, h: d.height / g.bh }, itemAspect(maskItem));
}
function ensureCover() {
  if (!cropper || placing) return;
  const g = geo(maskItem), v = readView(), c = coverView(g, v);
  if (Math.abs(c.w - v.w) > 0.5 || Math.abs(c.px - v.px) > 0.5 || Math.abs(c.py - v.py) > 0.5) place(c);
}
// change rotation, flip or orientation while keeping the same part of the photo under the mask
// (if the print turns from portrait to landscape, the mask keeps its centre and area)
function transform(fn) {
  const v = readView(); fn();
  const a = itemAspect(maskItem), h = Math.sqrt(v.w * v.h / a);
  place(coverView(geo(maskItem), { px: v.px, py: v.py, w: a * h, h })); showOrient();
}
function showOrient() {
  const f = fmt(), sq = Math.abs(f.A - f.B) < 1e-9, o = maskItem.orient || "auto";
  $("#orientGroup").hidden = sq;
  D.querySelectorAll("[data-orient]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.orient === o));
  if (!sq) $("#orientNow").textContent = PP.itemOrient(maskItem, f.A, f.B) === "landscape" ? `${f.label}, landscape` : `${f.label}, portrait`;
}
D.querySelectorAll("[data-orient]").forEach((b) => b.onclick = () => transform(() => { maskItem.orient = b.dataset.orient; }));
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
$("#cropReset").onclick = () => place(cropToView(geo(maskItem), null, itemAspect(maskItem)));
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
  if (it) Object.assign(it, { orient: maskItem.orient || "auto", rotation: maskItem.rotation || 0, angle: maskItem.angle || 0, flipH: !!maskItem.flipH, flipV: !!maskItem.flipV, crop: readCrop(),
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


// ------------------------------------------------------------ stickers & frame (drawn into the print by js/deco.js)
const DD = $("#deco"), SWATCHES = ["#e5484d", "#ff7eb6", "#ff8a00", "#f5b301", "#2fbf71", "#2f7cf6", "#8e5cf7", "#8a4a2b", "#ffffff", "#1a1a1a"];
const MY_STORE = "photoprint-stickers";
let decoItem = null, deco = null, sel = -1, frameForAll = false;
const stg = { W: 0, H: 0, mmW: 36, mmH: 36 };
const measure = document.createElement("canvas").getContext("2d");
function myImages() { try { return JSON.parse(localStorage.getItem(MY_STORE) || "[]"); } catch (e) { return []; } }
function saveMyImages(l) { try { localStorage.setItem(MY_STORE, JSON.stringify(l)); } catch (e) { /* ignore */ } }
const frameDefault = (real) => Math.round(Math.max(real ? 2 : 0.8, Math.min(real ? 12 : 8, Math.min(stg.mmW, stg.mmH) * (real ? 0.08 : 0.05))) * 10) / 10;

async function openDeco(u) {
  const it = state.items.find((x) => x.uid === u); if (!it) return;
  decoItem = it; deco = structuredClone(it.deco || {}); deco.frame ||= { type: "none" }; deco.stickers ||= [];
  sel = -1; frameForAll = false; $("#frameAll").checked = false;
  const f = fmt(), z = PP.itemSize(it, f.A, f.B); stg.mmW = z.w; stg.mmH = z.h;
  $("#decoTitle").textContent = it.name;
  DD.querySelector(".deco-visible").hidden = !isCamera();
  DD.hidden = false; showTab("stickers");
  fillShapes(); fillMyImages(); fillFrame(); fillFonts(); showSelected();
  await DECO.loadFonts();
  await layoutStage();
}
async function layoutStage() {
  if (DD.hidden) return;
  const area = DD.querySelector(".deco-area"), hint = DD.querySelector(".deco-hint");
  const cs = getComputedStyle(area), a = stg.mmW / stg.mmH;
  const aw = area.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 24;
  const ah = area.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - hint.offsetHeight - (parseFloat(cs.rowGap) || 0) - 24;
  const h = Math.max(80, Math.min(ah, aw / a)), w = h * a;
  stg.W = w; stg.H = h;
  const el = $("#decoStage"); el.style.width = w + "px"; el.style.height = h + "px";
  const dpr = window.devicePixelRatio || 1;
  for (const c of [$("#decoPhoto"), $("#decoLayer")]) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
  const blob = await workBlob(decoItem.id);
  const c = await PP.render({ ...itemPayload(decoItem), deco: null }, blob, $("#decoPhoto").width, $("#decoPhoto").height, 1, false, stg.mmW);
  $("#decoPhoto").getContext("2d").drawImage(c, 0, 0);
  redraw();
}
let drawing = false, drawAgain = false;
async function redraw() {
  if (drawing) { drawAgain = true; return; }
  drawing = true;
  try {
    do {
      drawAgain = false;
      const cv = $("#decoLayer"), off = document.createElement("canvas"); off.width = cv.width; off.height = cv.height;
      await DECO.draw(off.getContext("2d"), deco, off.width, off.height, off.width / stg.mmW);
      const x = cv.getContext("2d"); x.clearRect(0, 0, cv.width, cv.height); x.drawImage(off, 0, 0);
    } while (drawAgain);
  } finally { drawing = false; }
  placeSel();
}
function placeSel() {
  const el = $("#decoSel"), st = deco?.stickers[sel];
  if (!st) { el.hidden = true; return; }
  const b = DECO.box(measure, st, stg.W, stg.H);
  Object.assign(el.style, { left: st.x * stg.W - b.w / 2 + "px", top: st.y * stg.H - b.h / 2 + "px", width: b.w + "px", height: b.h + "px",
    transform: `rotate(${st.r || 0}deg)` });
  el.hidden = false;
}
function select(i) { sel = i; showSelected(); placeSel(); }
function addSticker(st) { deco.stickers.push({ x: 0.5, y: 0.5, r: 0, ...st }); select(deco.stickers.length - 1); redraw(); }
function showTab(t) {
  DD.querySelectorAll("[data-tab]").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === t));
  DD.querySelectorAll("[data-pane]").forEach((p) => p.hidden = p.dataset.pane !== t);
}
DD.querySelectorAll("[data-tab]").forEach((b) => b.onclick = () => showTab(b.dataset.tab));
function swatches(el, current, onPick) {
  el.innerHTML = "";
  for (const c of SWATCHES) {
    const b = document.createElement("button"); b.type = "button"; b.style.background = c; b.title = c; b.setAttribute("aria-label", "Colour " + c);
    b.setAttribute("aria-pressed", String(c.toLowerCase() === String(current || "").toLowerCase())); b.onclick = () => onPick(c); el.appendChild(b);
  }
}
// --- stickers
function fillShapes() {
  const g = $("#shapeGrid"); g.innerHTML = "";
  for (const [k, sh] of Object.entries(DECO.SHAPES)) {
    const b = document.createElement("button"); b.type = "button"; b.title = sh.name; b.setAttribute("aria-label", "Add " + sh.name);
    b.innerHTML = DECO.shapeSvg(k);
    b.onclick = () => addSticker({ kind: "shape", shape: k, color: sh.color, s: 0.3 });
    g.appendChild(b);
  }
}
const thumbs = new Map();
async function fillMyImages() {
  const g = $("#myImages"); g.innerHTML = "";
  for (const m of myImages()) {
    const w = document.createElement("div"); w.className = "my";
    const b = document.createElement("button"); b.type = "button"; b.title = m.name; b.style.width = "100%";
    b.onclick = () => addSticker({ kind: "image", img: m.id, ar: m.h / m.w, s: 0.5, shadow: false });
    const img = document.createElement("img"); img.alt = m.name; b.appendChild(img);
    const x = document.createElement("button"); x.type = "button"; x.className = "x"; x.textContent = "×"; x.title = "Remove from my images";
    x.onclick = (e) => { e.stopPropagation(); removeMyImage(m); };
    w.append(b, x); g.appendChild(w);
    (async () => {
      if (!thumbs.has(m.id)) { const blob = await PP.store.get("stk-" + m.id + "/png"); if (blob) thumbs.set(m.id, URL.createObjectURL(blob)); }
      if (thumbs.has(m.id)) img.src = thumbs.get(m.id);
    })();
  }
  const add = document.createElement("button"); add.type = "button"; add.className = "add-img"; add.textContent = "+"; add.title = "Add your own PNG image";
  add.onclick = () => $("#myImageFile").click(); g.appendChild(add);
}
async function addMyImages(files) {
  const list = myImages(); let n = 0;
  for (const f of files) {
    try {
      const bmp = await createImageBitmap(f), k = Math.min(1, 2400 / Math.max(bmp.width, bmp.height));
      const c = document.createElement("canvas"); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
      c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height); bmp.close?.();
      const blob = await new Promise((res, rej) => c.toBlob((b) => b ? res(b) : rej(new Error("encoding failed")), "image/png"));
      const id = newId(); await PP.store.put("stk-" + id + "/png", blob);
      list.push({ id, name: f.name, w: c.width, h: c.height }); n++;
      if (deco && n === 1) addSticker({ kind: "image", img: id, ar: c.height / c.width, s: 0.5, shadow: false });
    } catch (e) { status(`${f.name}: not readable`, true); }
  }
  saveMyImages(list); fillMyImages();
}
$("#myImageFile").onchange = (e) => { addMyImages([...e.target.files]); e.target.value = ""; };
async function removeMyImage(m) {
  const used = state.items.filter((it) => (it.deco?.stickers || []).some((s) => s.img === m.id)).length + (deco.stickers.some((s) => s.img === m.id) ? 1 : 0);
  if (!confirm(used ? `“${m.name}” is used on ${used} photo(s). Remove it from there and from your images?` : `Remove “${m.name}” from your images?`)) return;
  for (const it of state.items) if (it.deco?.stickers) it.deco.stickers = it.deco.stickers.filter((s) => s.img !== m.id);
  deco.stickers = deco.stickers.filter((s) => s.img !== m.id); sel = -1;
  await PP.store.del("stk-" + m.id); DECO.forget(m.id);
  if (thumbs.has(m.id)) { URL.revokeObjectURL(thumbs.get(m.id)); thumbs.delete(m.id); }
  saveMyImages(myImages().filter((x) => x.id !== m.id)); fillMyImages(); showSelected(); redraw(); draw();
}
// --- text
let textFont = "inter";
const FONT_STORE = "photoprint-fonts";
function myFonts() { try { return JSON.parse(localStorage.getItem(FONT_STORE) || "[]"); } catch (e) { return []; } }
function saveMyFonts(l) { try { localStorage.setItem(FONT_STORE, JSON.stringify(l)); } catch (e) { /* ignore */ } }
function showFont() { $("#decoFont").querySelectorAll("button[data-font]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.font === textFont)); }
function pickFont(key) {
  textFont = key; showFont();
  const st = deco?.stickers[sel]; if (st?.kind === "text") { st.font = key; redraw(); }
}
// font buttons, each written in its own font; own fonts with × to remove, and "+ Font file"
async function fillFonts() {
  const g = $("#decoFont"); g.innerHTML = "";
  const button = (key, name, family) => {
    const b = document.createElement("button"); b.type = "button"; b.dataset.font = key; b.textContent = name; b.title = name;
    b.style.fontFamily = `"${family}", system-ui, sans-serif`; b.onclick = () => pickFont(key); return b;
  };
  for (const [k, f] of Object.entries(DECO.FONTS)) { const b = button(k, f.name, f.family); b.style.fontWeight = f.weight; g.appendChild(b); }
  for (const m of myFonts()) {
    const w = document.createElement("div"); w.className = "my";
    const b = button("u:" + m.id, m.name, DECO.userFamily(m.id));
    const x = document.createElement("button"); x.type = "button"; x.className = "x"; x.textContent = "×"; x.title = "Remove this font";
    x.onclick = (e) => { e.stopPropagation(); removeMyFont(m); };
    w.append(b, x); g.appendChild(w);
    DECO.userFont(m.id);   // load it so the button shows the font
  }
  const add = document.createElement("button"); add.type = "button"; add.className = "add-font"; add.textContent = "+ Font file";
  add.title = "Add your own font (TTF, OTF, WOFF, WOFF2)"; add.onclick = () => $("#fontFile").click(); g.appendChild(add);
  showFont();
}
async function addMyFonts(files) {
  const list = myFonts(); let last = null;
  for (const f of files) {
    try {
      const buf = await f.arrayBuffer(), id = newId();
      const test = new FontFace("PPFontTest_" + id, buf); await test.load();   // not a font: fails here
      await PP.store.put("fnt-" + id + "/file", new Blob([buf], { type: f.type || "font/ttf" }));
      list.push({ id, name: f.name.replace(/\.(ttf|otf|woff2?)$/i, "") }); last = id;
    } catch (e) { status(`${f.name}: not a readable font file`, true); }
  }
  saveMyFonts(list);
  if (last) { await DECO.userFont(last); await fillFonts(); pickFont("u:" + last); status("Font added."); }
}
$("#fontFile").onchange = (e) => { addMyFonts([...e.target.files]); e.target.value = ""; };
async function removeMyFont(m) {
  const key = "u:" + m.id, uses = (d) => (d?.stickers || []).some((s) => s.font === key);
  const used = state.items.filter((it) => uses(it.deco)).length + (uses(deco) ? 1 : 0);
  if (!confirm(used ? `“${m.name}” is used on ${used} photo(s). Those texts will use “Clean” instead. Remove the font?` : `Remove the font “${m.name}”?`)) return;
  const reset = (d) => (d?.stickers || []).forEach((s) => { if (s.font === key) s.font = "inter"; });
  state.items.forEach((it) => reset(it.deco)); reset(deco);
  await PP.store.del("fnt-" + m.id); DECO.forgetFont(m.id);
  saveMyFonts(myFonts().filter((x) => x.id !== m.id));
  if (textFont === key) textFont = "inter";
  fillFonts(); redraw(); draw();
}
// "Add text" always makes a new text (selected); typing then changes the selected text
$("#decoAddText").onclick = () => {
  const cur = deco.stickers[sel], typed = $("#decoText").value.trim();
  const t = cur?.kind === "text" || !typed ? "Your text" : typed;
  const texts = deco.stickers.filter((x) => x.kind === "text").length;   // a new text starts above the previous ones
  addSticker({ kind: "text", text: t, font: textFont, color: "#ffffff", s: 0.13, y: Math.max(0.12, 0.82 - 0.17 * texts) });
  $("#decoText").value = t; $("#decoText").focus(); $("#decoText").select();
};
$("#decoText").addEventListener("input", () => {
  const st = deco.stickers[sel]; if (st?.kind === "text") { st.text = $("#decoText").value || " "; redraw(); }
});
// --- frame
function fillFrame() {
  const fr = deco.frame, g = $("#frameGrid"); g.innerHTML = "";
  const groups = [["Simple", (f) => !f.real], ["Realistic", (f) => f.real]];
  for (const [title, pick] of groups) {
    const h = document.createElement("p"); h.className = "deco-sub frame-group"; h.textContent = title; g.appendChild(h);
    for (const [k, f] of Object.entries(DECO.FRAMES).filter(([, f]) => pick(f))) {
      const b = document.createElement("button"); b.type = "button"; b.setAttribute("aria-pressed", String((fr.type || "none") === k));
      if (f.real) {   // small sample of the material, drawn by the same code as the print
        const c = document.createElement("canvas"); c.width = 36; c.height = 24; c.className = "frame-chip";
        const x = c.getContext("2d"); x.fillStyle = "#9cc3ea"; x.fillRect(0, 0, 36, 24); DECO.drawFrame(x, { type: k, width: 1.6 }, 36, 24, 5);
        b.appendChild(c);
      }
      b.append(f.name);
      b.onclick = () => {
        const wasReal = !!DECO.FRAMES[fr.type]?.real;
        fr.type = k; fr.color ||= "#ffffff"; fr.color2 ||= "#e5484d";
        if (!fr.width || wasReal !== !!f.real) fr.width = frameDefault(f.real);   // realistic frames start a little wider
        fillFrame(); redraw();
      };
      g.appendChild(b);
    }
  }
  const on = fr.type && fr.type !== "none", real = !!DECO.FRAMES[fr.type]?.real;
  $("#frameOpts").hidden = !on; if (!on) return;
  $("#frameWidth").value = fr.width; $("#frameWidthOut").textContent = (+fr.width).toFixed(1) + " mm";
  $("#frameColorsWrap").hidden = real;
  swatches($("#frameColors"), fr.color, (c) => { fr.color = c; fillFrame(); redraw(); });
  $("#frameColors2Wrap").hidden = !DECO.FRAMES[fr.type].pattern;
  swatches($("#frameColors2"), fr.color2, (c) => { fr.color2 = c; fillFrame(); redraw(); });
}
$("#frameWidth").oninput = (e) => { deco.frame.width = +e.target.value; $("#frameWidthOut").textContent = (+e.target.value).toFixed(1) + " mm"; redraw(); };
$("#frameAll").onchange = (e) => { frameForAll = e.target.checked; };
// --- selected sticker
function showSelected() {
  const st = deco?.stickers[sel], box = $("#decoSelected");
  box.hidden = !st; if (!st) return;
  const colourable = st.kind === "text" || (st.kind === "shape" && !DECO.SHAPES[st.shape]?.fixed);
  $("#selColors").hidden = !colourable;
  if (colourable) swatches($("#selColors"), st.color, (c) => { st.color = c; showSelected(); redraw(); });
  $("#selFill").hidden = st.kind !== "image";
  $("#selShadow").checked = st.shadow !== false;
  if (st.kind === "text") { $("#decoText").value = st.text; textFont = st.font || "inter"; showFont(); }
}
$("#selShadow").onchange = (e) => { const st = deco.stickers[sel]; if (st) { st.shadow = e.target.checked; redraw(); } };
$("#selDup").onclick = () => { const st = deco.stickers[sel]; if (st) addSticker({ ...structuredClone(st), x: Math.min(0.95, st.x + 0.06), y: Math.min(0.95, st.y + 0.06) }); };
$("#selFront").onclick = () => { if (sel < 0) return; deco.stickers.push(deco.stickers.splice(sel, 1)[0]); select(deco.stickers.length - 1); redraw(); };
$("#selFill").onclick = () => {
  const st = deco.stickers[sel]; if (!st || st.kind !== "image") return;
  const u = Math.min(stg.W, stg.H); Object.assign(st, { x: 0.5, y: 0.5, r: 0, s: Math.max(stg.W / u, stg.H / (u * (st.ar || 1))) }); redraw();
};
function removeSel() { if (sel < 0) return; deco.stickers.splice(sel, 1); select(-1); redraw(); }
$("#selDel").onclick = removeSel;
// --- moving, resizing and turning on the stage (mouse, pen, touch; two fingers = pinch)
const stageEl = $("#decoStage"), ptrs = new Map(); let gesture = null, frameReq = 0;
const ptOf = (e) => { const r = stageEl.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
function hitTest(p) {
  for (let i = deco.stickers.length - 1; i >= 0; i--) {
    const st = deco.stickers[i], b = DECO.box(measure, st, stg.W, stg.H), a = -(st.r || 0) * Math.PI / 180;
    const dx = p.x - st.x * stg.W, dy = p.y - st.y * stg.H, lx = dx * Math.cos(a) - dy * Math.sin(a), ly = dx * Math.sin(a) + dy * Math.cos(a);
    if (Math.abs(lx) <= b.w / 2 + 6 && Math.abs(ly) <= b.h / 2 + 6) return i;
  }
  return -1;
}
const soon = () => { cancelAnimationFrame(frameReq); frameReq = requestAnimationFrame(redraw); };
stageEl.addEventListener("pointerdown", (e) => {
  if (e.target.closest(".ds-del")) { e.preventDefault(); removeSel(); return; }
  stageEl.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, ptOf(e));
  const st = deco.stickers[sel];
  if (ptrs.size === 2 && st) { const [a, b] = [...ptrs.values()]; gesture = { mode: "pinch", st0: { ...st }, a, b }; return; }
  const p = ptOf(e);
  if (e.target.closest(".ds-handle") && st) { gesture = { mode: "handle", st0: { ...st }, p0: p }; return; }
  const i = hitTest(p); select(i);
  gesture = i >= 0 ? { mode: "move", st0: { ...deco.stickers[i] }, p0: p } : null;
});
stageEl.addEventListener("pointermove", (e) => {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.set(e.pointerId, ptOf(e));
  const st = deco.stickers[sel]; if (!gesture || !st) return;
  const g = gesture, W = stg.W, H = stg.H, cl = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const snap = (r) => { const q = ((r % 360) + 360) % 360; for (const t of [0, 90, 180, 270, 360]) if (Math.abs(q - t) < 3) return r - q + t; return r; };
  if (g.mode === "move") {
    const p = ptOf(e); st.x = cl(g.st0.x + (p.x - g.p0.x) / W, 0, 1); st.y = cl(g.st0.y + (p.y - g.p0.y) / H, 0, 1);
  } else if (g.mode === "handle") {
    const p = ptOf(e), cx = g.st0.x * W, cy = g.st0.y * H;
    const d0 = Math.hypot(g.p0.x - cx, g.p0.y - cy) || 1, d1 = Math.hypot(p.x - cx, p.y - cy);
    const a0 = Math.atan2(g.p0.y - cy, g.p0.x - cx), a1 = Math.atan2(p.y - cy, p.x - cx);
    st.s = cl(g.st0.s * d1 / d0, 0.03, 4); st.r = snap((g.st0.r || 0) + (a1 - a0) * 180 / Math.PI);
  } else if (g.mode === "pinch" && ptrs.size >= 2) {
    const [a, b] = [...ptrs.values()];
    const d0 = Math.hypot(g.b.x - g.a.x, g.b.y - g.a.y) || 1, d1 = Math.hypot(b.x - a.x, b.y - a.y);
    const r0 = Math.atan2(g.b.y - g.a.y, g.b.x - g.a.x), r1 = Math.atan2(b.y - a.y, b.x - a.x);
    st.s = cl(g.st0.s * d1 / d0, 0.03, 4); st.r = snap((g.st0.r || 0) + (r1 - r0) * 180 / Math.PI);
    st.x = cl(g.st0.x + ((a.x + b.x) / 2 - (g.a.x + g.b.x) / 2) / W, 0, 1); st.y = cl(g.st0.y + ((a.y + b.y) / 2 - (g.a.y + g.b.y) / 2) / H, 0, 1);
  }
  placeSel(); soon();
});
const endPtr = (e) => {
  ptrs.delete(e.pointerId);
  if (gesture?.mode === "pinch" && ptrs.size === 1) { const st = deco.stickers[sel]; gesture = st ? { mode: "move", st0: { ...st }, p0: [...ptrs.values()][0] } : null; }
  if (!ptrs.size) gesture = null;
};
stageEl.addEventListener("pointerup", endPtr); stageEl.addEventListener("pointercancel", endPtr);
stageEl.addEventListener("wheel", (e) => {   // desktop: mouse wheel resizes the selected sticker, with Shift it turns
  const st = deco.stickers[sel]; if (!st) return; e.preventDefault();
  if (e.shiftKey) st.r = (st.r || 0) + (e.deltaY > 0 ? 3 : -3); else st.s = Math.min(4, Math.max(0.03, st.s * (e.deltaY > 0 ? 1 / 1.06 : 1.06)));
  placeSel(); soon();
}, { passive: false });
function closeDeco() { DD.hidden = true; decoItem = null; deco = null; sel = -1; }
$("#decoCancel").onclick = closeDeco;
$("#decoOk").onclick = () => {
  if (!decoItem) return;
  decoItem.deco = DECO.empty(deco) ? null : deco;
  if (frameForAll) for (const it of state.items) if (it !== decoItem) {
    const d = structuredClone(it.deco || {}); d.stickers ||= []; d.frame = structuredClone(deco.frame);
    it.deco = DECO.empty(d) ? null : d;
  }
  closeDeco(); draw();
  if (frameForAll) status("Frame used for all photos.");
};
document.addEventListener("keydown", (e) => {
  if (DD.hidden) return;
  if (e.key === "Escape") closeDeco();
  else if ((e.key === "Delete" || e.key === "Backspace") && sel >= 0 && !/TEXTAREA|INPUT/.test(e.target.tagName)) { e.preventDefault(); removeSel(); }
});
addEventListener("resize", debounce(() => layoutStage(), 150));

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
    if (s?.settings) {
      // before v4 there was only a square size: 36 mm = camera format, anything else = custom square
      if (!s.settings.format) s.settings.format = (s.settings.photo ?? 36) === 36 ? "camera" : "square";
      state = { items: s.items || [], settings: { ...state.settings, ...s.settings } };
    }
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
