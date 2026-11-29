// 工單列表：顯示、新增、匯入、修改（含 ND 打勾）、刪除（可復原）、拖曳排序、導航
import { on } from '../core/bus.js';
import { state, select, setDate } from '../core/state.js';
import * as T from '../core/tasks.js';
import { parseLine, parseSheet } from '../core/parse.js';
import { taskLatLng, ADDR_CODE, sanitizeTaipowerCode } from '../core/geo.js';
import { geocode } from '../core/geocode.js';
import { esc, textBox, confirmBox, toast, backPush } from '../ui/dialog.js';

const $ = (s) => document.querySelector(s);

export function initTasks() {
  $('#btn-add').onclick = addFromInput;
  $('#task-input').onkeydown = (e) => { if (e.key === 'Enter') addFromInput(); };
  $('#btn-import').onclick = importSheet;
  $('#btn-clear').onclick = clearDay;
  $('#btn-today').onclick = () => setDate(T.today());
  $('#btn-nav').onclick = navigateSelected;
  $('#task-list').addEventListener('click', onListClick);
  on('tasks:changed', ({ date }) => { if (date === state.date) render(); });
  on('date:changed', render);
  on('task:selected', render);
  render();
}

async function render() {
  const arr = await T.listDay(state.date), isToday = state.date === T.today();
  $('#day-banner').classList.toggle('past', !isToday);
  $('#day-text').textContent = `${isToday ? '今日' : '檢視'} ${state.date.slice(5).replace('-', '/')}（${'日一二三四五六'[new Date(state.date + 'T00:00').getDay()]}）・${arr.length} 件`;
  $('#btn-today').style.display = isToday ? 'none' : '';
  const list = $('#task-list');
  if (!arr.length) { list.innerHTML = `<div class="empty">${isToday ? '今天' : '這天'}還沒有案件。輸入圖號、地址，或按「📋 匯入」。</div>`; return; }
  list.innerHTML = arr.map((t, i) => `<div class="task${t.isND ? ' nd' : ''}${t.id === state.selected ? ' sel' : ''}" data-id="${t.id}">
      <span class="grip">☰</span><b class="no">#${i + 1}</b>${t.time ? `<span class="time">${esc(t.time)}</span>` : ''}
      <span class="code">${t.code === ADDR_CODE ? '📍' : esc(t.code)}</span><span class="note">${t.isND ? '<b class="ndtag">ND</b> ' : ''}${esc(t.note)}${t.code === ADDR_CODE && !taskLatLng(t) ? ' <i class="warn">定位中／找不到</i>' : t.approx ? ' <i class="warn">約略</i>' : ''}</span>
      <button class="ib" data-act="edit" title="修改">✏️</button><button class="ib q" data-act="del" title="刪除">✕</button></div>`).join('');
  enableSort(list);
}

async function onListClick(e) {
  const row = e.target.closest('.task'); if (!row) return;
  const id = row.dataset.id, act = e.target.closest('[data-act]')?.dataset.act;
  if (act === 'del') return delTask(id);
  if (act === 'edit') return editTask(id);
  select(id);
}

async function addFromInput() {
  const inp = $('#task-input'), raw = inp.value.trim(); if (!raw) return;
  const ok = await addOne(raw, $('#prefix').textContent.trim() || 'G');
  if (ok) inp.value = '';
}

// 一行文字（圖號或地址）→ 一張工單
export async function addOne(raw, prefix = 'G', extra = {}) {
  const p = parseLine(raw, prefix);
  if (p.code) { const [row] = await T.addMany(state.date, [{ ...p, ...extra }]); select(row.id); return true; }
  if (/[路街巷段號]/.test(raw) || p.note) {
    const [row] = await T.addMany(state.date, [{ code: ADDR_CODE, time: p.time, note: p.note || raw, isND: p.isND, ...extra }]);
    select(row.id, { fly: false }); locate(row); return true;
  }
  toast('看不出圖號或地址'); return false;
}

async function locate(row) {
  const g = await geocode(row.note);
  await T.update(row.id, g ? { lat: g.lat, lng: g.lng, approx: !!g.approx, manual: !!g.manual } : { lat: null, lng: null });
  if (g) select(row.id);
}

async function importSheet() {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch (e) {}
  if (!text || !text.trim()) text = await textBox('📋 貼上派工單文字（可多行）', { multiline: true, placeholder: '把整段選取的文字貼在這裡…', ok: '解析匯入' });
  if (!text) return;
  const cur = await T.listDay(state.date), news = parseSheet(text, cur);
  if (!news.length) {
    const lines = text.split(/\n/).map(s => s.trim()).filter(Boolean);
    if (lines.length <= 2 && await addOne(lines.join(' ').slice(0, 60))) return;
    return toast('沒有新增案件（已存在或看不出圖號／地址）');
  }
  const rows = await T.addMany(state.date, news);
  toast(`已匯入 ${rows.length} 件`);
  for (const r of rows) if (r.code === ADDR_CODE) await locate(r);
}

async function clearDay() {
  const arr = await T.listDay(state.date); if (!arr.length) return;
  if (!(await confirmBox(`清空這天的 ${arr.length} 件工單？`, { ok: '清空', danger: true }))) return;
  const gone = (await T.clearDay(state.date)).map(t => ({ ...t }));
  toast(`已清空 ${gone.length} 件`, { label: '復原', run: () => T.addMany(gone[0].date, gone, { keepOrder: true }) });
}

async function delTask(id) {
  const t = (await T.listDay(state.date)).find(x => x.id === id); if (!t) return;
  const copy = { ...t }; await T.remove(id);
  toast(`已刪除 ${t.code === ADDR_CODE ? t.note : t.code}`, { label: '復原', run: () => T.addMany(copy.date, [copy], { keepOrder: true }) });
}

// 修改視窗：一行輸入（圖號或地址）＋ ND 打勾鈕，兩邊同步
async function editTask(id) {
  const t = (await T.listDay(state.date)).find(x => x.id === id); if (!t) return;
  const start = [t.code === ADDR_CODE ? '' : t.code, t.time, t.isND ? 'ND' : '', t.note].filter(Boolean).join(' ');
  const ov = document.createElement('div'); ov.className = 'ov';
  ov.innerHTML = `<div class="sheet"><div class="ttl">✏️ 修改工單</div><div class="row"><input class="inp" value="${esc(start)}" spellcheck="false"><button class="ndbtn">☐ ND</button></div>
    <div class="acts"><button class="btn" data-v="0">取消</button><button class="btn ok" data-v="1">儲存</button></div></div>`;
  document.body.appendChild(ov);
  const inp = ov.querySelector('.inp'), nd = ov.querySelector('.ndbtn'), re = /(^|\s)ND(?=\s|$)/i;
  const ui = () => { const v = re.test(inp.value); nd.textContent = (v ? '☑' : '☐') + ' ND'; nd.classList.toggle('on', v); };
  nd.onclick = () => { inp.value = re.test(inp.value) ? inp.value.replace(/(^|\s)ND(?=\s|$)/ig, ' ').replace(/\s+/g, ' ').trim() : (inp.value.trim() + ' ND').trim(); ui(); };
  inp.oninput = ui; ui(); setTimeout(() => inp.focus(), 60);
  const close = () => { ov.remove(); undo(); }, undo = backPush(() => ov.remove());
  ov.onclick = (e) => { if (e.target === ov) close(); };
  ov.querySelector('[data-v="0"]').onclick = close;
  const save = async () => {
    const p = parseLine(inp.value, 'G'); close();
    if (p.code) await T.update(id, { code: sanitizeTaipowerCode(p.code), time: p.time, note: p.note, isND: p.isND, lat: p.code !== t.code ? null : t.lat, lng: p.code !== t.code ? null : t.lng, approx: false });
    else { const row = await T.update(id, { code: ADDR_CODE, time: p.time, note: p.note || inp.value, isND: p.isND, lat: null, lng: null }); if (row) locate(row); }
  };
  ov.querySelector('[data-v="1"]').onclick = save; inp.onkeydown = (e) => { if (e.key === 'Enter') save(); };
}

async function navigateSelected() {
  const arr = await T.listDay(state.date), t = arr.find(x => x.id === state.selected) || arr[0];
  if (!t) return toast('沒有工單');
  const ll = taskLatLng(t), byCoord = ll && !(t.code === ADDR_CODE && t.approx);
  const dest = byCoord ? `${ll.lat},${ll.lng}` : encodeURIComponent(/(台中|臺中|縣|市)/.test(t.note) ? t.note : '台中市' + t.note);
  open(`https://www.google.com/maps/dir/?api=1&destination=${dest}`, '_blank');
}

// 拖曳排序：只有用到才下載 SortableJS
let sortLoading = null;
async function enableSort(list) {
  if (!window.Sortable) {
    sortLoading = sortLoading || new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/sortablejs@1.15.2/Sortable.min.js'; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
    try { await sortLoading; } catch (e) { return; }
  }
  if (list._sortable) return;
  list._sortable = Sortable.create(list, { handle: '.grip', animation: 150, onEnd: () => T.reorder(state.date, [...list.querySelectorAll('.task')].map(el => el.dataset.id)) });
}
