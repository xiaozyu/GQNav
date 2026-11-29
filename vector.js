// 台電圖資向量引擎（從 v199 搬過來，邏輯不變）
// PDF 繪圖指令 → 數字陣列 → 依位置分 16×10 格建 Path2D（cadVecBucket）→ 只畫看得到的格子（cadVecPaintTile）
// 解析結果壓縮後存在 IndexedDB 的 cadvec，下次直接讀，不用再跑 pdf.js
import { tx } from '../../core/db.js';
/* global pdfjsLib */

function cadVecComp(A, B) {               // 先套 B 再套 A
  return [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3], A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
}
export async function cadVecBuild(ol, vp1) {           // PDF 繪圖指令 → 以 vp1 座標儲存的 Path2D 群組（同線寬/虛線一組）
  const OPS = pdfjsLib.OPS, vt = vp1.transform;
  let ctm = [1, 0, 0, 1, 0, 0], T = cadVecComp(vt, ctm), lw = 1, dash = [], phase = 0, cur = [], n = 0, cpx = 0, cpy = 0;
  const stack = [], groups = new Map();
  const X = (x, y) => T[0] * x + T[2] * y + T[4], Y = (x, y) => T[1] * x + T[3] * y + T[5];
  const mv = (x, y) => { cur.push(0, X(x, y), Y(x, y)); cpx = x; cpy = y; };
  const ln = (x, y) => { cur.push(1, X(x, y), Y(x, y)); cpx = x; cpy = y; };
  const cv = (a, b, c, d, e, f) => { cur.push(2, X(a, b), Y(a, b), X(c, d), Y(c, d), X(e, f), Y(e, f)); cpx = e; cpy = f; };
  const qd = (a, b, c, d) => { cur.push(3, X(a, b), Y(a, b), X(c, d), Y(c, d)); cpx = c; cpy = d; };
  const cl = () => { cur.push(4); };
  function group(fill) {
    const s = Math.hypot(T[0], T[1]) || 1, w = fill ? 0 : Math.round(lw * s * 1000) / 1000, d = dash.map(v => v * s);
    const key = (fill ? 'f' : 's') + w + '|' + d.join(',') + '|' + phase * s;
    let g = groups.get(key); if (!g) { g = { fill, lw: w, dash: d, phase: phase * s, t: [], c: [] }; groups.set(key, g); } return g;
  }
  function flush(fill, close) {                                    // v199：只記成數字陣列，之後再依位置分格建 Path2D（cadVecBucket）
    const g = group(fill), gt = g.t, gc = g.c; let i = 0;
    while (i < cur.length) {
      const t = cur[i++]; gt.push(t);
      const k = t === 0 || t === 1 ? 2 : t === 2 ? 6 : t === 3 ? 4 : 0;
      for (let j = 0; j < k; j++) gc.push(cur[i + j]); i += k;
    }
    if (close) gt.push(4); n++;
  }
  function paint(op) {
    if (op === OPS.stroke) flush(false); else if (op === OPS.closeStroke) flush(false, true);
    else if (op === OPS.fill || op === OPS.eoFill) flush(true);
    else if (op === OPS.fillStroke || op === OPS.eoFillStroke) { flush(true); flush(false); }
    else if (op === OPS.closeFillStroke || op === OPS.closeEOFillStroke) { flush(true); flush(false, true); }
    cur = [];
  }
  let yt = performance.now();
  for (let i = 0; i < ol.fnArray.length; i++) {
    if ((i & 127) === 0 && performance.now() - yt > 10) { await new Promise(r => setTimeout(r, 0)); yt = performance.now(); }   // 解析大圖幅時每 10ms 讓出一次，操作（拖地圖、畫線）不會被卡住
    const f = ol.fnArray[i], a = ol.argsArray[i];
    if (f === OPS.save) stack.push([ctm.slice(), lw, dash.slice(), phase]);
    else if (f === OPS.restore) { const s = stack.pop(); if (s) { ctm = s[0]; lw = s[1]; dash = s[2]; phase = s[3]; T = cadVecComp(vt, ctm); } }
    else if (f === OPS.transform) { ctm = cadVecComp(ctm, a); T = cadVecComp(vt, ctm); }
    else if (f === OPS.setLineWidth) lw = a[0];
    else if (f === OPS.setDash) { dash = (a[0] || []).slice(); phase = a[1] || 0; }
    else if (f === OPS.constructPath) {
      if (typeof a[0] === 'number') {                                   // 新版：[收尾指令, [資料], 範圍]
        const d = a[1][0] || a[1]; let j = 0;
        while (j < d.length) {
          const t = d[j++];
          if (t === 0) { mv(d[j], d[j + 1]); j += 2; } else if (t === 1) { ln(d[j], d[j + 1]); j += 2; }
          else if (t === 2) { cv(d[j], d[j + 1], d[j + 2], d[j + 3], d[j + 4], d[j + 5]); j += 6; }
          else if (t === 3) { qd(d[j], d[j + 1], d[j + 2], d[j + 3]); j += 4; } else cl();
        }
        paint(a[0]);
      } else {                                                          // 3.11：[指令陣列, 座標陣列]，收尾指令是獨立的一筆
        const ops = a[0], c = a[1]; let j = 0;
        for (const o of ops) {
          if (o === OPS.moveTo) { mv(c[j], c[j + 1]); j += 2; } else if (o === OPS.lineTo) { ln(c[j], c[j + 1]); j += 2; }
          else if (o === OPS.curveTo) { cv(c[j], c[j + 1], c[j + 2], c[j + 3], c[j + 4], c[j + 5]); j += 6; }
          else if (o === OPS.curveTo2) { cv(cpx, cpy, c[j], c[j + 1], c[j + 2], c[j + 3]); j += 4; }
          else if (o === OPS.curveTo3) { cv(c[j], c[j + 1], c[j + 2], c[j + 3], c[j + 2], c[j + 3]); j += 4; }
          else if (o === OPS.closePath) cl();
          else if (o === OPS.rectangle) { const x = c[j], y = c[j + 1], w = c[j + 2], h = c[j + 3]; j += 4; mv(x, y); ln(x + w, y); ln(x + w, y + h); ln(x, y + h); cl(); }
        }
      }
    } else if (f === OPS.stroke || f === OPS.closeStroke || f === OPS.fill || f === OPS.eoFill || f === OPS.fillStroke || f === OPS.eoFillStroke || f === OPS.closeFillStroke || f === OPS.closeEOFillStroke) paint(f);
    else if (f === OPS.endPath) cur = [];
  }
  return { groups: Array.from(groups.values()), n };
}

const CADV_Q = 32;
export function cadVecPack(groups) {
  let nt = 0, nc = 0; for (const g of groups) { nt += g.t.length; nc += g.c.length; }
  const ty = new Uint8Array(nt), co = new Int32Array(nc); let it = 0, ic = 0, px = 0, py = 0;
  const meta = groups.map(g => {
    const gt = g.t, gc = g.c;
    for (let i = 0; i < gt.length; i++) ty[it++] = gt[i];
    for (let i = 0; i < gc.length; i += 2) {
      let x = Math.round(gc[i] * CADV_Q), y = Math.round(gc[i + 1] * CADV_Q);
      if (!Number.isFinite(x)) x = px; if (!Number.isFinite(y)) y = py;
      co[ic++] = x - px; co[ic++] = y - py; px = x; py = y;
    }
    g.t = null; g.c = null;                                        // 存完就放掉，手機記憶體不重複佔
    return { fill: g.fill, lw: g.lw, dash: g.dash, phase: g.phase, nt: gt.length };
  });
  return { meta, ty, co };
}
export async function cadGz(u8, inflate) {                                // 瀏覽器內建 gzip；不支援就回傳 null（改存未壓縮）
  if (typeof CompressionStream === 'undefined' || typeof DecompressionStream === 'undefined') return null;
  const s = new Blob([u8]).stream().pipeThrough(inflate ? new DecompressionStream('gzip') : new CompressionStream('gzip'));
  return new Uint8Array(await new Response(s).arrayBuffer());
}
export async function cadVecSave(vk, fr, n, pk) {
  try {
    let ty = pk.ty, co = pk.co, z = false;
    const zt = await cadGz(ty), zc = zt && await cadGz(new Uint8Array(co.buffer, co.byteOffset, co.byteLength));
    if (zt && zc) { ty = zt; co = zc; z = true; }
    await tx('cadvec', 'readwrite', st => st.put({ v: 1, fr, n, meta: pk.meta, z, ty, co }, vk));
  } catch (e) { console.warn('cadVec save', vk, e); }               // 空間不夠就算了，下次照舊解析 PDF
}
// ===== v199 分格繪製（為了縮放順）=====
// 每張圖幅切成 16×10 格（約 50m×50m），每條小線段依位置放進所屬格子；畫的時候只畫畫面看得到的格子＋外圍一格。
// 跨越超過一格的長線（實測只佔 1～2%）另外放「大線」一包，永遠都畫。
// 例：放大到 19 級時畫面只看得到 20 多格／160 格，畫線工作量少八成以上，重畫一次從幾百毫秒降到幾十毫秒。
const CADG_NX = 16, CADG_NY = 10;
export async function cadVecBucket(src, fr) {
  const NX = CADG_NX, NY = CADG_NY, cw = fr.w / NX, chh = fr.h / NY, grid = { x0: fr.x, y0: fr.y, cw, ch: chh, nx: NX, ny: NY };
  const out = []; let yt = performance.now(), ops = 0;
  for (const g of src) {
    const t = g.t, c = g.c, cells = new Map(); let big = null, i = 0, ci = 0;
    while (i < t.length) {
      const si = i, sci = ci; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      do {
        const tt = t[i], k = tt === 0 || tt === 1 ? 2 : tt === 2 ? 6 : tt === 3 ? 4 : 0;
        for (let q = 0; q < k; q += 2) { const x = c[ci + q], y = c[ci + q + 1]; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        ci += k; i++;
      } while (i < t.length && t[i] !== 0);
      if (!(x1 >= x0)) continue;
      let p;
      if (x1 - x0 > cw || y1 - y0 > chh) p = big || (big = new Path2D());
      else {
        const gx = Math.min(NX - 1, Math.max(0, Math.floor(((x0 + x1) / 2 - fr.x) / cw))), gy = Math.min(NY - 1, Math.max(0, Math.floor(((y0 + y1) / 2 - fr.y) / chh))), key = gy * NX + gx;
        p = cells.get(key); if (!p) { p = new Path2D(); cells.set(key, p); }
      }
      let j = si, cj = sci;
      while (j < i) {
        const tt = t[j++];
        if (tt === 0) { p.moveTo(c[cj], c[cj + 1]); cj += 2; } else if (tt === 1) { p.lineTo(c[cj], c[cj + 1]); cj += 2; }
        else if (tt === 2) { p.bezierCurveTo(c[cj], c[cj + 1], c[cj + 2], c[cj + 3], c[cj + 4], c[cj + 5]); cj += 6; }
        else if (tt === 3) { p.quadraticCurveTo(c[cj], c[cj + 1], c[cj + 2], c[cj + 3]); cj += 4; } else p.closePath();
      }
      if ((++ops & 1023) === 0 && performance.now() - yt > 10) { await new Promise(r => setTimeout(r, 0)); yt = performance.now(); }
    }
    out.push({ fill: g.fill, lw: g.lw, dash: g.dash, phase: g.phase, big, cells });
  }
  return { groups: out, grid };
}
export function cadGrpEach(g, fn, gx0, gx1, gy0, gy1, nx) {                // 走過一組的大線＋範圍內的格子
  if (g.big) fn(g.big);
  if (!g.cells.size) return;
  for (let y = gy0; y <= gy1; y++) for (let x = gx0; x <= gx1; x++) { const p = g.cells.get(y * nx + x); if (p) fn(p); }
}
export async function cadVecFromRec(rec) {
  let ty = rec.ty, co = rec.co;
  if (rec.z) {
    ty = await cadGz(ty, true); const cb = await cadGz(co, true);
    if (!ty || !cb) return null;
    co = new Int32Array(cb.buffer, cb.byteOffset, cb.byteLength >> 2);
  }
  const s = 1 / CADV_Q; let it = 0, ic = 0, x = 0, y = 0;
  const src = [];
  for (const m of rec.meta) {                                      // 先還原成絕對座標陣列，再交給分格
    const t = ty.subarray(it, it + m.nt); let nc = 0;
    for (let q = 0; q < t.length; q++) { const tt = t[q]; nc += tt === 0 || tt === 1 ? 2 : tt === 2 ? 6 : tt === 3 ? 4 : 0; }
    if (ic + nc > co.length) return null;
    const c = new Float32Array(nc);
    for (let q = 0; q < nc; q += 2) { x += co[ic++]; y += co[ic++]; c[q] = x * s; c[q + 1] = y * s; }
    it += m.nt; src.push({ fill: m.fill, lw: m.lw, dash: m.dash, phase: m.phase, t, c });
  }
  if (ic !== co.length) return null;                               // 資料對不上（壞掉）→ 改走 PDF
  return await cadVecBucket(src, rec.fr);
}

export function cadVecPaintTile(ctx, it, P, cw, ch, lwMin, lwMax) {
  const cr = it.cr, fr = it.fr, qd = [P(cr.nw), P(cr.ne), P(cr.se), P(cr.sw)];
  const bx0 = Math.min(qd[0][0], qd[1][0], qd[2][0], qd[3][0]), bx1 = Math.max(qd[0][0], qd[1][0], qd[2][0], qd[3][0]);
  const by0 = Math.min(qd[0][1], qd[1][1], qd[2][1], qd[3][1]), by1 = Math.max(qd[0][1], qd[1][1], qd[2][1], qd[3][1]);
  if (bx1 < 0 || by1 < 0 || bx0 > cw || by0 > ch) return false;           // 這張在畫面外 → 不畫
  const a = (qd[1][0] - qd[0][0]) / fr.w, b = (qd[1][1] - qd[0][1]) / fr.w, cc = (qd[3][0] - qd[0][0]) / fr.h, d = (qd[3][1] - qd[0][1]) / fr.h;
  const e = qd[0][0] - a * fr.x - cc * fr.y, f = qd[0][1] - b * fr.x - d * fr.y, sc = Math.hypot(a, b) || 1;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.beginPath();
  qd.forEach((q, i) => i ? ctx.lineTo(q[0], q[1]) : ctx.moveTo(q[0], q[1])); ctx.closePath(); ctx.clip();
  ctx.setTransform(a, b, cc, d, e, f); let dashOn = false;
  // 畫布四角反推回圖紙座標 → 只畫看得到的格子（外圍多一格當保險）
  const G = it.grid; let gx0 = 0, gx1 = G.nx - 1, gy0 = 0, gy1 = G.ny - 1;
  { const det = a * d - b * cc;
    if (Math.abs(det) > 1e-12) {
      let ux0 = Infinity, uy0 = Infinity, ux1 = -Infinity, uy1 = -Infinity;
      for (const [X, Y] of [[0, 0], [cw, 0], [0, ch], [cw, ch]]) { const u = (d * (X - e) - cc * (Y - f)) / det, v = (-b * (X - e) + a * (Y - f)) / det; if (u < ux0) ux0 = u; if (u > ux1) ux1 = u; if (v < uy0) uy0 = v; if (v > uy1) uy1 = v; }
      gx0 = Math.max(0, Math.floor((ux0 - G.x0) / G.cw) - 1); gx1 = Math.min(G.nx - 1, Math.floor((ux1 - G.x0) / G.cw) + 1);
      gy0 = Math.max(0, Math.floor((uy0 - G.y0) / G.ch) - 1); gy1 = Math.min(G.ny - 1, Math.floor((uy1 - G.y0) / G.ch) + 1);
    } }
  const fillF = (p) => ctx.fill(p), strokeF = (p) => ctx.stroke(p);
  for (const g of it.groups) {
    if (g.fill) { cadGrpEach(g, fillF, gx0, gx1, gy0, gy1, G.nx); continue; }
    ctx.lineWidth = Math.min(lwMax, Math.max(lwMin, g.lw * sc)) / sc;
    if (g.dash.length || dashOn) { ctx.setLineDash(g.dash); ctx.lineDashOffset = g.phase; dashOn = g.dash.length > 0; }
    cadGrpEach(g, strokeF, gx0, gx1, gy0, gy1, G.nx);
  }
  ctx.restore(); return true;
}
