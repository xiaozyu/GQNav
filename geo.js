// 座標轉換（純計算，不碰畫面、不碰網路）：台電圖號 ↔ TWD67 ↔ TWD97 ↔ WGS84
// 從舊版 index.html 原封不動搬過來，tests/geo.test.mjs 會自動檢查。

export const BASE_COORDS = {
  A: [90000, 2750000], B: [170000, 2750000], C: [250000, 2750000],
  D: [90000, 2700000], E: [170000, 2700000], F: [250000, 2700000],
  G: [170000, 2650000], H: [250000, 2650000],
  J: [90000, 2600000], K: [170000, 2600000], L: [250000, 2600000],
  M: [90000, 2550000], N: [170000, 2550000], O: [250000, 2550000],
  P: [90000, 2500000], Q: [170000, 2500000], R: [250000, 2500000],
  T: [170000, 2450000], U: [250000, 2450000],
  V: [170000, 2400000], W: [250000, 2400000],
};

export const ADDR_CODE = '📍地址導航';   // 沒有圖號、只有地址的工單

const TO_DIGIT = { O: '0', I: '1', L: '1', Z: '2', A: '4', S: '5', G: '6', B: '8', Q: '0', D: '0' };
const TO_LETTER = { 0: 'O', 1: 'I', 8: 'B', 5: 'S', 2: 'Z' };

// OCR 常把 0/O、1/I、8/B 認錯：依「第幾碼該是字母／數字」校正
export function sanitizeTaipowerCode(raw) {
  if (!raw) return '';
  if (raw === ADDR_CODE) return raw;
  let s = raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (/^[0-9]/.test(s) && s.length >= 8) s = 'G' + s;
  if (s.length < 9) return raw.toUpperCase();
  const a = s.split('');
  if (TO_LETTER[a[0]]) a[0] = TO_LETTER[a[0]];
  for (let i = 1; i <= 4; i++) if (TO_DIGIT[a[i]]) a[i] = TO_DIGIT[a[i]];
  for (let i = 5; i <= 6; i++) if (TO_LETTER[a[i]]) a[i] = TO_LETTER[a[i]];
  for (let i = 7; i < a.length; i++) if (TO_DIGIT[a[i]]) a[i] = TO_DIGIT[a[i]];
  return a.join('');
}

export function taipowerToTWD67(code) {
  code = sanitizeTaipowerCode(code);
  if (!code || code === ADDR_CODE || code.length < 9) return null;
  const zone = code[0];
  if (!BASE_COORDS[zone]) return null;
  const [bx, by] = BASE_COORDS[zone];
  const x800 = parseInt(code.substring(1, 3), 10), y500 = parseInt(code.substring(3, 5), 10);
  let sx = code[5]; if (sx === 'S') sx = 'B'; if (sx > 'H') sx = 'A';
  let sy = code[6]; if (sy > 'E') sy = 'A';
  let ox, oy;
  if (code.length >= 11) { ox = parseInt(code.substring(7, 9), 10); oy = parseInt(code.substring(9, 11), 10); }
  else { ox = parseInt(code[7], 10) * 10 + 5; oy = parseInt(code[8], 10) * 10 + 5; }
  return [bx + x800 * 800 + (sx.charCodeAt(0) - 65) * 100 + ox, by + y500 * 500 + (sy.charCodeAt(0) - 65) * 100 + oy];
}

const A6 = 0.00001549, B6 = 0.000006521;   // TWD67 ↔ TWD97 仿射參數（內政部公式）

export function twd67ToWGS84(x, y, raw) {
  const x97 = x + 807.8 + A6 * x + B6 * y, y97 = y - 248.6 + A6 * y - B6 * x;
  const a = 6378137.0, b = 6356752.314245, lon0 = 121.0 * Math.PI / 180, k0 = 0.9999, dx = 250000;
  const e = Math.sqrt(1 - (b * b) / (a * a)), e2 = (e * e) / (1 - e * e);
  const M = y97 / k0;
  const mu = M / (a * (1 - e * e / 4 - 3 * e ** 4 / 64 - 5 * e ** 6 / 256));
  const e1 = (1 - Math.sqrt(1 - e * e)) / (1 + Math.sqrt(1 - e * e));
  const fp = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu) + (151 * e1 ** 3 / 96) * Math.sin(6 * mu);
  const C1 = e2 * Math.cos(fp) ** 2, T1 = Math.tan(fp) ** 2;
  const R1 = a * (1 - e * e) / Math.pow(1 - e * e * Math.sin(fp) ** 2, 1.5);
  const N1 = a / Math.sqrt(1 - e * e * Math.sin(fp) ** 2);
  const D = (x97 - dx) / (N1 * k0);
  const lat = fp - (N1 * Math.tan(fp) / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * e2) * D ** 4 / 24 + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * e2 - 3 * C1 * C1) * D ** 6 / 720);
  const lon = lon0 + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * e2 + 24 * T1 * T1) * D ** 5 / 120) / Math.cos(fp);
  const la = lat * 180 / Math.PI, lo = lon * 180 / Math.PI;
  return raw ? { lat: la, lng: lo } : { lat: +la.toFixed(6), lng: +lo.toFixed(6) };
}

export function wgs84ToTWD97(lat, lon) {
  const a = 6378137.0, b = 6356752.314245, lon0 = 121 * Math.PI / 180, k0 = 0.9999, dx = 250000;
  const e = Math.sqrt(1 - (b * b) / (a * a)), e2 = e * e / (1 - e * e);
  const phi = lat * Math.PI / 180, lam = lon * Math.PI / 180;
  const n = a / Math.sqrt(1 - e * e * Math.sin(phi) ** 2), t = Math.tan(phi) ** 2, c = e2 * Math.cos(phi) ** 2, A = (lam - lon0) * Math.cos(phi);
  const M = a * ((1 - e * e / 4 - 3 * e ** 4 / 64 - 5 * e ** 6 / 1024) * phi - (3 * e * e / 8 + 3 * e ** 4 / 32 + 45 * e ** 6 / 1024) * Math.sin(2 * phi)
    + (15 * e ** 4 / 256 + 45 * e ** 6 / 1024) * Math.sin(4 * phi) - (35 * e ** 6 / 3072) * Math.sin(6 * phi));
  const x = dx + k0 * n * (A + (1 - t + c) * A ** 3 / 6 + (5 - 18 * t + t * t + 72 * c - 58 * e2) * A ** 5 / 120);
  const y = k0 * (M + n * Math.tan(phi) * (A * A / 2 + (5 - t + 9 * c + 4 * c * c) * A ** 4 / 24 + (61 - 58 * t + t * t + 600 * c - 330 * e2) * A ** 6 / 720));
  return { x, y };
}

export function twd97ToTWD67(x97, y97) {
  let x = x97 - 828, y = y97 + 207;
  for (let i = 0; i < 4; i++) { x = x97 - (807.8 + A6 * x + B6 * y); y = y97 - (-248.6 + A6 * y - B6 * x); }
  return { x, y };
}

export function zoneOfTWD67(x, y) {
  for (const z in BASE_COORDS) { const [bx, by] = BASE_COORDS[z]; if (x >= bx && x < bx + 80000 && y >= by && y < by + 50000) return z; }
  return null;
}

export function coordToPowerCode(lat, lng) {
  const p97 = wgs84ToTWD97(lat, lng), p = twd97ToTWD67(p97.x, p97.y);
  const zone = zoneOfTWD67(p.x, p.y);
  if (!zone) return '(超出圖號範圍)';
  const [bx, by] = BASE_COORDS[zone];
  const dx = p.x - bx, dy = p.y - by, xm = Math.floor(dx / 800), ym = Math.floor(dy / 500);
  const rx = dx - xm * 800, ry = dy - ym * 500, ix = Math.floor(rx / 100), iy = Math.floor(ry / 100);
  const cl = (v, lo, hi) => Math.min(Math.max(v, lo), hi), pad2 = (v) => String(Math.max(0, v)).padStart(2, '0');
  return `${zone}${pad2(xm)}${pad2(ym)}${String.fromCharCode(65 + cl(ix, 0, 7))}${String.fromCharCode(65 + cl(iy, 0, 4))}${cl(Math.floor((rx - ix * 100) / 10), 0, 9)}${cl(Math.floor((ry - iy * 100) / 10), 0, 9)}`;
}

// 兩點實際距離（公尺）：TWD97 平面距離 ÷ 尺度因子，短距離誤差 < 1mm
export function groundDist(a, b) {
  const p = wgs84ToTWD97(a.lat, a.lng), q = wgs84ToTWD97(b.lat, b.lng);
  const E = (p.x + q.x) / 2 - 250000, k = 0.9999 * (1 + E * E / (2 * 6371000 * 6371000));
  return Math.hypot(q.x - p.x, q.y - p.y) / k;
}

// 工單的經緯度：有存就用存的（手動標過、地址定位過），沒有就從圖號算
export function taskLatLng(t) {
  if (!t) return null;
  if (typeof t.lat === 'number' && typeof t.lng === 'number' && !isNaN(t.lat) && !isNaN(t.lng)) return { lat: t.lat, lng: t.lng };
  if (t.code === ADDR_CODE) return null;
  const p = taipowerToTWD67(t.code);
  return p ? twd67ToWGS84(p[0], p[1]) : null;
}
