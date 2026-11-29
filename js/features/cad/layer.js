// 台電圖資圖層：放大到 17 級以上才顯示；只畫畫面附近的圖幅
// 移動時畫布整張跟著地圖走，跑出畫好的範圍才重畫；縮放時先用 CSS 放大縮小，停下來才重畫清晰版
import { BASE_COORDS, twd67ToWGS84, wgs84ToTWD97, twd97ToTWD67 } from '../../core/geo.js';
import { tx } from '../../core/db.js';
import { cadVecBuild, cadVecBucket, cadVecPack, cadVecSave, cadVecFromRec, cadVecPaintTile } from './vector.js';

export const MIN_ZOOM = 17;
const FOLDER = './115年圖資';
const CLOUD_VER = 1;                         // 雲端 PDF 有更新時 +1，舊快取作廢
const VEC_KEY = (id) => `v1|${id}|c${CLOUD_VER}`;
const TPL = { pw: 2384, ph: 1684, frame: { x: 243.5, y: 169.1667, w: 1889.6667, h: 1181 } };   // 台電 A1 圖框範本
const ORG = 20037508.342789244;
const DESK = (() => { try { return matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) { return false; } })();
const KEEP = DESK ? 8 : 4;                   // 記憶體裡最多留幾張解析好的圖幅

let map = null, canvas = null, ctx = null, on = false, drawn = null, raf = 0, statusEl = null;
const tiles = new Map(), loading = new Map(), none = new Map();
let offset = { dx: 0, dy: 0 };
try { offset = JSON.parse(localStorage.getItem('gq2_cad_offset') || localStorage.getItem('tpc_cad_offset_m') || '{"dx":0,"dy":0}'); } catch (e) {}

// ---------- 幾何：圖幅四角（TWD67 方格 → 經緯度 → Web Mercator 公尺） ----------
function corners(zone, x, y) {
  const [bx, by] = BASE_COORDS[zone] || BASE_COORDS.G, sx = bx + x * 800 + offset.dx, sy = by + y * 500 + offset.dy;
  const pt = (X, Y) => { const w = twd67ToWGS84(X, Y, true); return L.CRS.EPSG3857.project(L.latLng(w.lat, w.lng)); };
  return { sw: pt(sx, sy), se: pt(sx + 800, sy), nw: pt(sx, sy + 500), ne: pt(sx + 800, sy + 500) };
}
function viewMerc() {
  const z = map.getZoom(), k = 256 * 2 ** z / (2 * ORG), pb = map.getPixelBounds();
  return { minX: pb.min.x / k - ORG, maxX: pb.max.x / k - ORG, maxY: ORG - pb.min.y / k, minY: ORG - pb.max.y / k };
}
function tilesFor(v) {                        // 這個範圍（Mercator 公尺）會用到哪些圖幅，近的排前面
  const pts = [[v.minX, v.minY], [v.maxX, v.minY], [v.minX, v.maxY], [v.maxX, v.maxY]].map(([X, Y]) => { const ll = L.CRS.EPSG3857.unproject(L.point(X, Y)), p = wgs84ToTWD97(ll.lat, ll.lng); return twd97ToTWD67(p.x, p.y); });
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y), x0 = Math.min(...xs) - 20, x1 = Math.max(...xs) + 20, y0 = Math.min(...ys) - 20, y1 = Math.max(...ys) + 20;
  const out = [], pad2 = (n) => String(n).padStart(2, '0'), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  for (const zone in BASE_COORDS) {
    const [bx, by] = BASE_COORDS[zone]; if (x1 < bx || x0 >= bx + 80000 || y1 < by || y0 >= by + 50000) continue;
    for (let x = Math.max(0, Math.floor((x0 - bx) / 800)); x <= Math.min(99, Math.floor((x1 - bx) / 800)); x++)
      for (let y = Math.max(0, Math.floor((y0 - by) / 500)); y <= Math.min(99, Math.floor((y1 - by) / 500)); y++)
        out.push({ zone, x, y, id: `${zone}${pad2(x)}${pad2(y)}`, d: Math.hypot(bx + x * 800 + 400 - cx, by + y * 500 + 250 - cy) });
  }
  return out.sort((a, b) => a.d - b.d).slice(0, 6);
}

// ---------- 讀取：先找向量快取，沒有才下載 PDF 解析 ----------
let pdfjsP = null;
function loadPdfjs() {
  if (window.pdfjsLib) return Promise.resolve();
  return pdfjsP = pdfjsP || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js'; s.onload = () => { pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'; res(); }; s.onerror = rej; document.head.appendChild(s); });
}
async function pdfBuffer(id) {
  const sub = `${id[0]}${id.substring(1, 3)}XX`;
  let cache = null; try { cache = await caches.open('gq2-pdf-v' + CLOUD_VER); } catch (e) {}
  for (const url of [`${FOLDER}/${sub}/${id}.PDF`, `${FOLDER}/${sub}/${id}.pdf`, `${FOLDER}/${id}.PDF`, `${FOLDER}/${id}.pdf`]) {
    try {
      if (cache) { const hit = await cache.match(url); if (hit) return await hit.arrayBuffer(); }
      const r = await fetch(url); if (!r.ok) continue;
      if (cache) cache.put(url, r.clone()).catch(() => {});
      return await r.arrayBuffer();
    } catch (e) {}
  }
  return null;
}
async function frameOf(page, vp1) {           // 圖框位置：標準 A1 直接用範本；其他尺寸才畫出來偵測框線
  if (Math.abs(vp1.width - TPL.pw) < 3 && Math.abs(vp1.height - TPL.ph) < 3) return TPL.frame;
  const ds = 1.5, vp = page.getViewport({ scale: ds }), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
  const g = c.getContext('2d', { willReadFrequently: true }); await page.render({ canvasContext: g, viewport: vp }).promise;
  const b = findFrame(g, vp.width, vp.height); c.width = c.height = 0;
  return { x: b.x / ds, y: b.y / ds, w: b.w / ds, h: b.h / ds };
}
function findFrame(g, W, H) {                 // 找內框線（800×500 公尺的邊界），從舊版搬來的簡化版
  const d = g.getImageData(0, 0, W, H).data, blk = (x, y) => { const i = (Math.floor(y) * W + Math.floor(x)) * 4; return d[i] < 110 && d[i + 1] < 110 && d[i + 2] < 110 && d[i + 3] > 100; };
  const rowFill = (y) => { let c = 0, n = 0; for (let x = W * 0.25; x <= W * 0.75; x += 4, n++) if (blk(x, y)) c++; return c / n; };
  const colFill = (x) => { let c = 0, n = 0; for (let y = H * 0.25; y <= H * 0.65; y += 4, n++) if (blk(x, y)) c++; return c / n; };
  const lines = (a, b, f) => { const r = []; for (let v = Math.floor(a); v < b; v++) if (f(v) > 0.65) { const l = r.at(-1); if (l && v - l.e <= 2) { l.e = v; l.s2 += v; l.n++; } else r.push({ b: v, e: v, s2: v, n: 1 }); } return r.map(o => ({ c: o.s2 / o.n + 0.5, first: o.b, last: o.e })); };
  const tops = lines(H * 0.02, H * 0.2, rowFill), lefts = lines(W * 0.015, W * 0.2, colFill), rights = lines(W * 0.8, W * 0.985, colFill);
  const top = tops[1] || { c: tops[0] ? tops[0].last + 15 : H * 0.046 }, left = lefts[1] || { c: lefts[0] ? lefts[0].last + 15 : W * 0.047 };
  const right = rights.length >= 2 ? rights.at(-2) : { c: rights.length ? rights.at(-1).first - 15 : W * 0.953 };
  const w = right.c - left.c; return { x: left.c, y: top.c, w, h: w * 500 / 800 };
}
async function load(t) {
  const hit = tiles.get(t.id); if (hit) { tiles.delete(t.id); tiles.set(t.id, hit); return hit; }   // LRU：用到就排到最後
  if (loading.has(t.id)) return loading.get(t.id);
  if ((none.get(t.id) || 0) > Date.now()) return null;
  const p = (async () => {
    const key = VEC_KEY(t.id);
    try {
      const rec = await tx('cadvec', 'readonly', st => st.get(key));
      const bk = rec && rec.v === 1 ? await cadVecFromRec(rec) : null;
      if (bk) return keep({ ...t, fr: rec.fr, groups: bk.groups, grid: bk.grid });
    } catch (e) { console.warn('cad cache', t.id, e); }
    const buf = await pdfBuffer(t.id);
    if (!buf) { none.set(t.id, Date.now() + 60000); return null; }   // 雲端沒有這張：1 分鐘內不再試
    await loadPdfjs();
    let pdf;
    try {
      pdf = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
      const page = await pdf.getPage(1), vp1 = page.getViewport({ scale: 1 }), fr = await frameOf(page, vp1);
      const v = await cadVecBuild(await page.getOperatorList(), vp1); if (!v.n) throw new Error('沒有向量線條');
      const bk = await cadVecBucket(v.groups, fr);
      cadVecSave(key, fr, v.n, cadVecPack(v.groups));
      return keep({ ...t, fr, groups: bk.groups, grid: bk.grid });
    } catch (e) { console.warn('cad parse', t.id, e); none.set(t.id, Date.now() + 60000); return null; }
    finally { try { pdf && pdf.destroy(); } catch (e) {} }
  })();
  loading.set(t.id, p); p.finally(() => loading.delete(t.id));
  return p;
}
function keep(it) { it.cr = null; tiles.set(it.id, it); return it; }

// ---------- 畫 ----------
function ensureCanvas() {
  if (canvas) return;
  canvas = document.createElement('canvas'); canvas.className = 'leaflet-zoom-animated'; canvas.style.cssText = 'position:absolute;left:0;top:0;pointer-events:none';
  map.getPane('gqCad').appendChild(canvas); ctx = canvas.getContext('2d');
}
function draw() {
  raf = 0; if (!canvas) return;
  const z = map.getZoom();
  if (!on || z < MIN_ZOOM) { canvas.style.display = 'none'; drawn = null; return; }
  canvas.style.display = '';
  const sz = map.getSize(), dpr = Math.min(devicePixelRatio || 1, DESK ? 2.5 : 2), px = Math.round(sz.x * 0.18), py = Math.round(sz.y * 0.18);
  const Wc = sz.x + 2 * px, Hc = sz.y + 2 * py, pw = Math.round(Wc * dpr), ph = Math.round(Hc * dpr);
  if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
  canvas.style.width = Wc + 'px'; canvas.style.height = Hc + 'px';
  L.DomUtil.setPosition(canvas, map.containerPointToLayerPoint([-px, -py]));
  const pb = map.getPixelBounds().min, ox = pb.x - px, oy = pb.y - py, k = 256 * 2 ** z / (2 * ORG);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, pw, ph);
  ctx.lineJoin = 'round'; ctx.lineCap = 'butt'; ctx.strokeStyle = '#000'; ctx.fillStyle = '#000'; ctx.globalAlpha = 0.9;
  const P = (q) => [((q.x + ORG) * k - ox) * dpr, ((ORG - q.y) * k - oy) * dpr], okey = offset.dx + ',' + offset.dy;
  for (const it of tiles.values()) { if (!it.cr || it.crKey !== okey) { it.cr = corners(it.zone, it.x, it.y); it.crKey = okey; } cadVecPaintTile(ctx, it, P, pw, ph, 0.9 * dpr, 6 * dpr); }
  drawn = { z, ox, oy, Wc, Hc, okey, bnds: L.latLngBounds(map.containerPointToLatLng([-px, -py]), map.containerPointToLatLng([sz.x + px, sz.y + py])) };
}
const redraw = () => { if (!raf) raf = requestAnimationFrame(draw); };
const now = () => { if (raf) { cancelAnimationFrame(raf); raf = 0; } draw(); };
function inside() {
  const d = drawn; if (!d || Math.abs(map.getZoom() - d.z) > 1e-6 || d.okey !== offset.dx + ',' + offset.dy) return false;
  const pb = map.getPixelBounds().min, sz = map.getSize(); return pb.x >= d.ox && pb.y >= d.oy && pb.x + sz.x <= d.ox + d.Wc && pb.y + sz.y <= d.oy + d.Hc;
}
function setStatus(t) { if (statusEl) { statusEl.textContent = t; statusEl.style.display = t ? '' : 'none'; } }

async function update() {
  if (!on || map.getZoom() < MIN_ZOOM) { setStatus(on ? '放大到 17 級以上才顯示圖資' : ''); redraw(); return; }
  ensureCanvas();
  const v = viewMerc(), w = Math.max((v.maxX - v.minX) * (DESK ? 0.5 : 0.3), 60), h = Math.max((v.maxY - v.minY) * (DESK ? 0.5 : 0.3), 60);
  const ts = tilesFor({ minX: v.minX - w, maxX: v.maxX + w, minY: v.minY - h, maxY: v.maxY + h });
  const need = ts.filter(t => !tiles.has(t.id));
  if (need.length) setStatus('⚡ 圖資載入中…');
  for (const t of ts) { const it = await load(t); if (it && need.includes(t)) redraw(); }   // 一張好就先畫一張，腳下那張最先
  const ids = new Set(ts.map(t => t.id));
  for (const k of [...tiles.keys()]) { if (tiles.size <= KEEP) break; if (!ids.has(k)) tiles.delete(k); }
  const miss = ts.filter(t => !tiles.has(t.id)).length;
  setStatus(miss === ts.length && ts.length ? '這一區沒有圖資' : '');
  if (!inside()) redraw();
}

export function initCad(m, status) {
  map = m; statusEl = status;
  map.createPane('gqCad').style.zIndex = 450;            // 底圖之上、工單圖釘之下
  map.on('move', () => {
    if (!on || !canvas) return;
    const d = drawn; if (!d) return;
    if (Math.abs(map.getZoom() - d.z) >= 1e-6) { if (!scaleOk(d)) throttle(); return; }
    if (!inside()) now();
  });
  map.on('zoom', () => {
    if (!on || !canvas || !drawn) return;
    try { L.DomUtil.setTransform(canvas, map._latLngBoundsToNewLayerBounds(drawn.bnds, map.getZoom(), map.getCenter()).min, map.getZoomScale(map.getZoom(), drawn.z)); if (!scaleOk(drawn)) throttle(); } catch (e) { now(); }
  });
  map.on('zoomanim', (e) => { if (!on || !canvas || !drawn) return; try { L.DomUtil.setTransform(canvas, map._latLngBoundsToNewLayerBounds(drawn.bnds, e.zoom, e.center).min, map.getZoomScale(e.zoom, drawn.z)); } catch (er) { redraw(); } });
  map.on('zoomend', () => { if (on && canvas && !inside()) now(); });
  map.on('moveend', () => update());
  map.on('resize', redraw);
}
let lastT = 0;
const throttle = () => { const n = performance.now(); if (n - lastT > 260) { lastT = n; now(); } };   // 縮放超過 0.4～2.6 倍才中途重畫，其餘用 CSS 縮放
const scaleOk = (d) => { const s = map.getZoomScale(map.getZoom(), d.z); return s > 0.4 && s < 2.6; };

export function setCad(v) {
  on = v; localStorage.setItem('gq2_cad_on', v ? '1' : '');
  if (!v) { if (canvas) canvas.style.display = 'none'; drawn = null; setStatus(''); return; }
  if (map.getZoom() < MIN_ZOOM) map.setZoom(MIN_ZOOM);
  update();
}
export const cadOn = () => on;

// 校準：整片圖資平移（TWD67 公尺），存在本機
export function nudge(dx, dy) { offset = { dx: offset.dx + dx, dy: offset.dy + dy }; localStorage.setItem('gq2_cad_offset', JSON.stringify(offset)); now(); return offset; }
export function resetOffset() { offset = { dx: 0, dy: 0 }; localStorage.setItem('gq2_cad_offset', JSON.stringify(offset)); now(); return offset; }
export const getOffset = () => offset;
