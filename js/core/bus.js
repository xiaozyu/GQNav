// 事件匯流排：模組之間不直接互叫，改成「發出事件／訂閱事件」
// 例：工單改了 → emit('tasks:changed')；地圖、列表各自訂閱，誰也不用知道誰
const subs = new Map();
export function on(name, fn) { (subs.get(name) || subs.set(name, new Set()).get(name)).add(fn); return () => subs.get(name).delete(fn); }
export function emit(name, data) { (subs.get(name) || []).forEach(fn => { try { fn(data); } catch (e) { console.error(name, e); } }); }
