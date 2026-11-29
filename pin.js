// 長按地圖（電腦：右鍵）放圖釘：顯示圖號（自動複製）＋路名，可直接加入工單或導航
import { map } from './map.js';
import { coordToPowerCode } from '../core/geo.js';
import { reverse } from '../core/geocode.js';
import { addOne } from './tasks-ui.js';
import { esc, toast } from '../ui/dialog.js';

let pin = null;
export function initPin(isBusy = () => false) {
  const el = map.getContainer(); let t = 0, sx = 0, sy = 0, lastTouch = 0;
  const cancel = () => { clearTimeout(t); t = 0; };
  const fire = () => { cancel(); const r = el.getBoundingClientRect(); drop(map.containerPointToLatLng([sx - r.left, sy - r.top])); try { navigator.vibrate && navigator.vibrate(25); } catch (e) {} };
  el.addEventListener('touchstart', (e) => {
    cancel(); lastTouch = Date.now();
    if (e.touches.length !== 1 || isBusy() || e.target.closest('.leaflet-marker-icon,.leaflet-popup,.leaflet-control,button')) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; t = setTimeout(fire, 550);
  }, { passive: true });
  el.addEventListener('touchmove', (e) => { if (t && Math.hypot(e.touches[0].clientX - sx, e.touches[0].clientY - sy) > 10) cancel(); }, { passive: true });
  el.addEventListener('touchend', cancel, { passive: true });
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  map.on('contextmenu', (e) => { if (Date.now() - lastTouch < 1500) { if (t) fire(); return; } if (!isBusy()) drop(e.latlng); });
}

async function drop(ll) {
  const code = coordToPowerCode(ll.lat, ll.lng);
  try { await navigator.clipboard.writeText(code); } catch (e) {}
  if (pin) map.removeLayer(pin);
  pin = L.marker(ll, { pane: 'gqTasks', icon: L.divIcon({ className: 'pin', iconSize: [30, 40], iconAnchor: [15, 39], html: '<svg width="30" height="40" viewBox="0 0 30 40"><path d="M15 39C15 39 28 22.5 28 14A13 13 0 0 0 2 14C2 22.5 15 39 15 39Z" fill="#9333ea" stroke="#fff" stroke-width="2"/><circle cx="15" cy="14" r="5" fill="#fff"/></svg>' }) }).addTo(map);
  const html = (road) => `<div class="pop"><button class="qdel" data-a="x">✕ 清除</button><b>🔍 點位圖號</b><div>路名：${esc(road || '查詢中…')}</div><div>圖號：<b class="code">${esc(code)}</b>（已複製）</div>
    <button class="pbtn green" data-a="add">➕ 加入工單</button><button class="pbtn blue" data-a="nav">🧭 Google 導航</button></div>`;
  pin.bindPopup(html(''), { maxWidth: 280 }).openPopup();
  let road = '';
  const wire = () => { const p = pin && pin.getPopup().getElement(); if (!p) return; p.querySelectorAll('[data-a]').forEach(b => b.onclick = async () => {
    const a = b.dataset.a;
    if (a === 'x') { map.removeLayer(pin); pin = null; }
    if (a === 'add') { map.removeLayer(pin); pin = null; await addOne(code, 'G', { lat: ll.lat, lng: ll.lng, note: road }); toast('已加入工單'); }
    if (a === 'nav') open(`https://www.google.com/maps/dir/?api=1&destination=${ll.lat},${ll.lng}`, '_blank');
  }); };
  wire(); pin.on('popupopen', wire);
  road = await reverse(ll.lat, ll.lng).catch(() => '');
  if (pin) { pin.setPopupContent(html(road || '（查不到）')); wire(); }
}
