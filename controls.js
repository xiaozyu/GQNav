// 右側按鈕：用一份設定表產生，分「常駐」和「⋯ 展開」兩區；收放規則只有一套
// 加新功能＝在 TRAY 加一行，不用再改 HTML、不用再調位置
import { map, cycleDisplay, BASES, setBase } from '../features/map.js';
import { esc, toast, backPush } from './dialog.js';

let track = null, me = null;
function toggleLocate(btn) {
  if (track !== null) { navigator.geolocation.clearWatch(track); track = null; btn.classList.remove('on'); if (me) { map.removeLayer(me); me = null; } return; }
  if (!navigator.geolocation) return toast('這台裝置不能定位');
  btn.classList.add('on'); let first = true;
  track = navigator.geolocation.watchPosition((p) => {
    const ll = [p.coords.latitude, p.coords.longitude];
    if (!me) me = L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1, pane: 'gqTasks' }).addTo(map); else me.setLatLng(ll);
    if (first) { map.setView(ll, Math.max(map.getZoom(), 17)); first = false; }
  }, () => { toast('定位失敗，請確認已允許位置權限'); toggleLocate(btn); }, { enableHighAccuracy: true, maximumAge: 5000 });
}

function pickBase() {
  const ov = document.createElement('div'); ov.className = 'ov';
  ov.innerHTML = `<div class="sheet"><div class="ttl">🗺 底圖</div>${Object.keys(BASES).map(n => `<button class="btn wide" data-n="${esc(n)}">${esc(n)}</button>`).join('')}</div>`;
  document.body.appendChild(ov); const close = () => { ov.remove(); undo(); }, undo = backPush(() => ov.remove());
  ov.onclick = (e) => { if (e.target === ov) close(); };
  ov.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { setBase(b.dataset.n); close(); });
}

function toggleFull(btn) { const on = document.body.classList.toggle('full'); btn.classList.toggle('on', on); setTimeout(() => map.invalidateSize(), 220); }

// id、圖示、說明、動作。之後的階段（圖資 ⚡、畫圖 ✏️、待辦 📌…）直接加在這兩張表
const FIXED = [
  { id: 'full', ico: '⤢', tip: '全螢幕地圖', run: toggleFull },
  { id: 'disp', ico: '1', tip: '顯示：圖釘＋標籤／只有圖釘／隱藏', run: (b) => { b.textContent = String(cycleDisplay()); } },
  { id: 'loc', ico: '🚗', tip: '目前位置', run: toggleLocate },
];
const TRAY = [
  { id: 'base', ico: '🗺', tip: '切換底圖', run: pickBase },
];

export function initControls(host) {
  const mk = (c) => `<button class="fb" id="fb-${c.id}" title="${esc(c.tip)}">${c.ico}</button>`;
  host.innerHTML = FIXED.map(mk).join('') + `<div class="tray">${TRAY.map(mk).join('')}</div><button class="fb more" id="fb-more" title="更多">⋯</button>`;
  const tray = host.querySelector('.tray'), more = host.querySelector('#fb-more');
  const setOpen = (v) => { tray.classList.toggle('open', v); more.classList.toggle('on', v); };
  more.onclick = () => setOpen(!tray.classList.contains('open'));
  [...FIXED, ...TRAY].forEach(c => host.querySelector('#fb-' + c.id).onclick = (e) => { c.run(e.currentTarget); if (TRAY.includes(c)) setOpen(false); });
  map.on('click', () => setOpen(false));
}
