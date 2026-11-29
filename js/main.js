// 進入點：只負責「把各模組接起來」，本身沒有功能
import { openDb } from './core/db.js';
import { migrateFromV1 } from './core/migrate.js';
import { initMap, map } from './features/map.js';
import { initTasks } from './features/tasks-ui.js';
import { initPin } from './features/pin.js';
import { openCalendar } from './features/calendar.js';
import { initCad, setCad } from './features/cad/layer.js';
import { initControls } from './ui/controls.js';
import { toast } from './ui/dialog.js';

export const VERSION = 'v2.1.0';

async function boot() {
  await openDb();
  const moved = await migrateFromV1().catch((e) => { console.warn('migrate', e); return 0; });
  initMap(document.getElementById('map'));
  const st = document.createElement('div'); st.className = 'cadst'; st.style.display = 'none'; document.getElementById('map-wrap').appendChild(st);
  initCad(map, st);
  if (localStorage.getItem('gq2_cad_on')) setCad(true);
  initTasks();
  initPin();
  initControls(document.getElementById('fabs'));
  document.getElementById('btn-cal').onclick = openCalendar;
  document.getElementById('ver').textContent = VERSION;
  if (moved) toast(`已從舊版搬入 ${moved} 件工單`);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});
}
boot();
