// 資料搬家：新版第一次打開時，把舊版巨擎導航（同一個 github.io 網域）的工單讀進新資料庫
// 只讀不刪，舊版照常可以用
import { tx, kvGet, kvSet, newId } from './db.js';
import { today } from './tasks.js';

export async function migrateFromV1() {
  if (await kvGet('migratedV1')) return 0;
  let logs = {}, cur = [], curDate = today();
  try { logs = JSON.parse(localStorage.getItem('tpc_month_logs') || '{}') || {}; } catch (e) {}
  try { cur = JSON.parse(localStorage.getItem('tpc_tasks') || '[]') || []; } catch (e) {}
  try { curDate = localStorage.getItem('tpc_active_date') || curDate; } catch (e) {}
  if (cur.length) logs[curDate] = cur;   // 舊版「目前開著的那天」以 tpc_tasks 為準
  const rows = [];
  for (const [date, arr] of Object.entries(logs)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(arr)) continue;
    arr.forEach((t, i) => { if (t && t.code) rows.push({ lat: null, lng: null, time: '', note: '', isND: false, ...t, id: t.id || newId(), date, order: i, ut: Date.now() }); });
  }
  if (rows.length) await tx('tasks', 'readwrite', st => rows.forEach(r => st.put(r)));
  await kvSet('migratedV1', { at: Date.now(), n: rows.length });
  return rows.length;
}
