// 資料層：IndexedDB（取代 localStorage）。每筆工單一筆紀錄，改一筆只寫一筆，不會整包轉文字、不會撞 5MB 上限
// 資料庫名 gqnav2：跟舊版巨擎導航（同網域）的資料分開，互不干擾
const DB_NAME = 'gqnav2', DB_VER = 2;   // v2：加 cadvec（圖資向量快取）
let dbp = null;

export function openDb() {
  if (dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const q = indexedDB.open(DB_NAME, DB_VER);
    q.onupgradeneeded = () => {
      const d = q.result;
      if (!d.objectStoreNames.contains('tasks')) d.createObjectStore('tasks', { keyPath: 'id' }).createIndex('date', 'date');
      if (!d.objectStoreNames.contains('kv')) d.createObjectStore('kv');
      if (!d.objectStoreNames.contains('cadvec')) d.createObjectStore('cadvec');
    };
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
  });
  return dbp;
}

// tx('tasks', 'readwrite', st => st.put(x)) → Promise（交易完成才 resolve）
export async function tx(stores, mode, fn) {
  const d = await openDb();
  return new Promise((res, rej) => {
    const t = d.transaction(stores, mode);
    let out;
    const r = fn(Array.isArray(stores) ? stores.map(s => t.objectStore(s)) : t.objectStore(stores));
    if (r && 'onsuccess' in r) r.onsuccess = () => { out = r.result; };
    t.oncomplete = () => res(out);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export const kvGet = (k) => tx('kv', 'readonly', st => st.get(k));
export const kvSet = (k, v) => tx('kv', 'readwrite', st => st.put(v, k));

export function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
