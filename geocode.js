// 地址 ↔ 座標（OpenStreetMap Nominatim）：快取、每秒最多 1 次、找不到門牌就標「約略」
import { kvGet, kvSet } from './db.js';
import { cleanAddress } from './parse.js';

const CENTER = { lat: 24.2303, lng: 120.5654 };   // 沒寫行政區時，同名路取離沙鹿最近的
let cache = null, next = 0;
async function getCache() { if (!cache) cache = (await kvGet('geoCache')) || {}; return cache; }
const saveCache = () => kvSet('geoCache', cache).catch(() => {});

export function normAddr(s) {
  if (!s) return '';
  let t = String(s).replace(/[０-９Ａ-Ｚａ-ｚ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0));
  return t.replace(/臺/g, '台').replace(/[\s,，、]+/g, '').replace(/(\d+|[一二三四五六七八九十]+)(樓|[Ff]).*$/, '');
}

async function getJson(url) {
  const now = Date.now(), slot = Math.max(now, next); next = slot + 1100;
  if (slot > now) await new Promise(r => setTimeout(r, slot - now));
  const ac = new AbortController(), tid = setTimeout(() => ac.abort(), 7000);
  try { const r = await fetch(url, { headers: { 'Accept-Language': 'zh-TW' }, signal: ac.signal }); return r.ok ? await r.json() : null; }
  catch (e) { return null; } finally { clearTimeout(tid); }
}

export async function rememberManual(addr, lat, lng) { const c = await getCache(), k = normAddr(addr); if (!k) return; c[k] = { lat, lng, approx: false, manual: true }; saveCache(); }

export async function geocode(addr) {
  const norm = normAddr(addr); if (!norm) return null;
  const c = await getCache(); if (c[norm]) return c[norm];
  const dm = norm.match(/(沙鹿|清水|梧棲|龍井|大肚|大甲|外埔|大安)[區鄉鎮]?/), district = dm ? dm[1] + '區' : '';
  const other = /(彰化|苗栗|南投|新竹|台北|新北|桃園|台南|高雄|嘉義|雲林)[縣市]/.test(norm);
  const strip = norm.replace(/^台中市?/, '').replace(/^(沙鹿|清水|梧棲|龍井|大肚|大甲|外埔|大安)[區鄉鎮]?/, '');
  const hm = strip.match(/(\d+)(?:之(\d+))?號/), house = hm ? hm[1] + (hm[2] ? '-' + hm[2] : '') : '', road = hm ? strip.slice(0, hm.index) : strip;
  if (!road) return null;
  const region = other ? '' : '台中市' + district, enc = encodeURIComponent;
  const base = 'https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=10&countrycodes=tw' + (other ? '' : '&viewbox=120.30,24.45,120.70,24.05&bounded=1');
  const rank = (a) => !Array.isArray(a) ? [] : district ? a : a.slice().sort((p, q) => Math.hypot(p.lat - CENTER.lat, p.lon - CENTER.lng) - Math.hypot(q.lat - CENTER.lat, q.lon - CENTER.lng));
  const exact = (a) => rank(a).find(r => r.address && r.address.house_number && String(r.address.house_number).replace(/[號\s]/g, '').replace(/之/g, '-') === house);
  const done = (r, approx) => { const o = { lat: +r.lat, lng: +r.lon, approx }; if (!approx) { c[norm] = o; saveCache(); } return o; };
  if (house) {
    let r = exact(await getJson(`${base}&q=${enc(region + road + house + '號')}`)); if (r) return done(r, false);
    r = exact(await getJson(`${base}&street=${enc(house + ' ' + road)}` + (district ? `&city=${enc(district)}` : '') + (other ? '' : `&county=${enc('台中市')}`))); if (r) return done(r, false);
  }
  const r3 = rank(await getJson(`${base}&q=${enc(region + road)}`))[0];
  return r3 ? done(r3, true) : null;
}

export async function reverse(lat, lng) {
  const d = await getJson(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${lat}&lon=${lng}&zoom=18&addressdetails=1`);
  const a = (d && d.address) || {};
  const road = a.road || a.street || '';
  return road ? cleanAddress(road + (a.house_number ? a.house_number + '號' : '')) : (a.suburb || a.village || a.town || '');
}
