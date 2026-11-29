// 工單資料：不再分「今天 tasks」和「過去 monthLogs」兩套，全部是同一張表，用 date 欄位分天
// 紀錄格式：{ id, date:'YYYY-MM-DD', order, code, note, time, isND, lat, lng, approx, manual, ut }
import { tx, newId } from './db.js';
import { emit } from './bus.js';

export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

const cache = new Map();   // date → 排好序的陣列（只快取看過的日子）

export async function listDay(date) {
  if (cache.has(date)) return cache.get(date);
  const rows = await tx('tasks', 'readonly', st => st.index('date').getAll(date)) || [];
  rows.sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
  cache.set(date, rows);
  return rows;
}

// 各天件數（月曆用）：用 date 索引的游標只數鍵，不把整筆資料讀出來
export async function dayCounts() {
  const m = {};
  await tx('tasks', 'readonly', st => {
    const c = st.index('date').openKeyCursor();
    c.onsuccess = () => { const cur = c.result; if (cur) { m[cur.key] = (m[cur.key] || 0) + 1; cur.continue(); } };
  });
  return m;
}

// 全部工單（歷史標點、備份用）
export const listAll = () => tx('tasks', 'readonly', st => st.getAll()).then(r => r || []);

const changed = (date) => emit('tasks:changed', { date });

// keepOrder：復原刪除時用，放回原本的位置
export async function addMany(date, items, { keepOrder = false } = {}) {
  const cur = await listDay(date);
  let order = cur.length ? Math.max(...cur.map(t => t.order ?? 0)) + 1 : 0;
  const rows = items.map(it => ({ lat: null, lng: null, time: '', note: '', isND: false, ...it, id: it.id || newId(), date, order: keepOrder && typeof it.order === 'number' ? it.order : order++, ut: Date.now() }));
  await tx('tasks', 'readwrite', st => rows.forEach(r => st.put(r)));
  cur.push(...rows); cur.sort((x, y) => (x.order ?? 0) - (y.order ?? 0));
  changed(date);
  return rows;
}

export async function update(id, patch) {
  let row = null;
  for (const arr of cache.values()) { row = arr.find(t => t.id === id); if (row) break; }
  if (!row) row = await tx('tasks', 'readonly', st => st.get(id));
  if (!row) return null;
  Object.assign(row, patch, { ut: Date.now() });
  await tx('tasks', 'readwrite', st => st.put(row));
  changed(row.date);
  return row;
}

export async function remove(id) {
  for (const [date, arr] of cache) { const i = arr.findIndex(t => t.id === id); if (i >= 0) arr.splice(i, 1); }
  const row = await tx('tasks', 'readonly', st => st.get(id));
  await tx('tasks', 'readwrite', st => st.delete(id));
  if (row) changed(row.date);
}

export async function clearDay(date) {
  const arr = await listDay(date), ids = arr.map(t => t.id);
  await tx('tasks', 'readwrite', st => ids.forEach(id => st.delete(id)));
  cache.set(date, []);
  changed(date);
  return arr;   // 給「復原」用
}

export async function reorder(date, ids) {
  const arr = await listDay(date), pos = new Map(ids.map((id, i) => [id, i]));
  arr.forEach(t => { t.order = pos.get(t.id) ?? t.order; });
  arr.sort((a, b) => a.order - b.order);
  await tx('tasks', 'readwrite', st => arr.forEach(t => st.put(t)));
  changed(date);
}
