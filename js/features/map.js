// 地圖＋圖層管理＋工單圖釘
// 圖層都在這裡登記（名稱、pane、是否受「隱藏圖釘」影響），不會再有「模式 4 把別的圖層一起藏掉」的事
import { on } from '../core/bus.js';
import { state, select } from '../core/state.js';
import { listDay } from '../core/tasks.js';
import { taskLatLng, ADDR_CODE } from '../core/geo.js';
import { esc } from '../ui/dialog.js';

const NLSC = (layer) => L.tileLayer(`https://wmts.nlsc.gov.tw/wmts/${layer}/default/GoogleMapsCompatible/{z}/{y}/{x}`, { maxZoom: 22, maxNativeZoom: 19, attribution: '© 國土測繪中心', keepBuffer: 2 });
const GOOG = (lyr) => L.tileLayer(`https://mt{s}.google.com/vt/lyrs=${lyr}&x={x}&y={y}&z={z}`, { maxZoom: 22, maxNativeZoom: 20, subdomains: '0123' });
export const BASES = { '國土電子地圖': NLSC('EMAP'), '正射影像': NLSC('PHOTO2'), '影像＋路名': NLSC('PHOTO_MIX'), 'Google 地圖': GOOG('m'), 'Google 衛星': GOOG('y') };

export let map = null;
let base = null, taskLayer = null, labelOn = true;

export function initMap(el) {
  let view = null; try { view = JSON.parse(localStorage.getItem('gq2_view') || 'null'); } catch (e) {}
  map = L.map(el, { center: view ? [view.lat, view.lng] : [24.2303, 120.5654], zoom: view ? view.z : 14, zoomControl: false, preferCanvas: false, tap: false });
  // 圖層順序（由下到上）：底圖 → 台電圖資（下一階段）→ 歷史／待辦 → 工單圖釘
  map.createPane('gqData').style.zIndex = 600;
  map.createPane('gqTasks').style.zIndex = 650;
  setBase(localStorage.getItem('gq2_base') || '國土電子地圖');
  taskLayer = L.layerGroup([], { pane: 'gqTasks' }).addTo(map);
  map.on('moveend', () => { const c = map.getCenter(); localStorage.setItem('gq2_view', JSON.stringify({ lat: c.lat, lng: c.lng, z: map.getZoom() })); });
  on('tasks:changed', ({ date }) => { if (date === state.date) drawTasks(); });
  on('date:changed', () => drawTasks(true));
  on('task:selected', ({ id, fly }) => { drawTasks(); if (fly !== false) focusTask(id); });
  drawTasks(true);
  return map;
}

export function setBase(name) {
  const b = BASES[name] || BASES['國土電子地圖'];
  if (base) map.removeLayer(base);
  base = b.addTo(map); localStorage.setItem('gq2_base', name);
}

// 顯示模式：1＝圖釘＋標籤、2＝只有圖釘、3＝全部隱藏（只影響工單圖釘這一層）
export let displayMode = 1;
export function cycleDisplay() {
  displayMode = displayMode % 3 + 1; labelOn = displayMode === 1;
  if (displayMode === 3) map.removeLayer(taskLayer); else { if (!map.hasLayer(taskLayer)) taskLayer.addTo(map); drawTasks(); }
  return displayMode;
}

const pinSvg = (color) => `<svg width="30" height="40" viewBox="0 0 30 40"><path d="M15 39C15 39 28 22.5 28 14A13 13 0 0 0 2 14C2 22.5 15 39 15 39Z" fill="${color}" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="5" fill="#fff"/></svg>`;

export async function drawTasks(fit) {
  if (!map) return;
  const arr = await listDay(state.date);
  taskLayer.clearLayers();
  const pts = [];
  arr.forEach((t, i) => {
    const ll = taskLatLng(t); if (!ll) return;
    const sel = t.id === state.selected, color = sel ? '#facc15' : t.isND ? '#ef4444' : '#3b82f6';
    const label = labelOn ? `<div class="pin-lbl${sel ? ' sel' : ''}">#${i + 1} ${esc(t.code === ADDR_CODE ? (t.note || '地址').slice(0, 10) : t.code)}${t.approx ? ' ≈' : ''}</div>` : '';
    const m = L.marker([ll.lat, ll.lng], { pane: 'gqTasks', zIndexOffset: sel ? 1000 : 0, icon: L.divIcon({ className: 'pin', iconSize: [30, 40], iconAnchor: [15, 39], html: pinSvg(color) + label }) });
    m.on('click', () => select(t.id, { fly: false }));
    taskLayer.addLayer(m); pts.push([ll.lat, ll.lng]);
  });
  if (fit && pts.length) map.fitBounds(pts, { padding: [40, 40], maxZoom: 17 });
}

export async function focusTask(id) {
  const t = (await listDay(state.date)).find(x => x.id === id); const ll = taskLatLng(t);
  if (ll) map.setView([ll.lat, ll.lng], Math.max(map.getZoom(), 18));
}
