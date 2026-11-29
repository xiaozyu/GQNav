// 月紀錄：月曆顯示每天件數，點日期就切過去
import { dayCounts, today } from '../core/tasks.js';
import { state, setDate } from '../core/state.js';
import { backPush } from '../ui/dialog.js';

export async function openCalendar() {
  const counts = await dayCounts();
  let y = +state.date.slice(0, 4), m = +state.date.slice(5, 7) - 1;
  const ov = document.createElement('div'); ov.className = 'ov'; document.body.appendChild(ov);
  const close = () => { ov.remove(); undo(); }, undo = backPush(() => ov.remove());
  ov.onclick = (e) => { if (e.target === ov) close(); };
  const draw = () => {
    const first = new Date(y, m, 1).getDay(), days = new Date(y, m + 1, 0).getDate(), td = today();
    let cells = '日一二三四五六'.split('').map(w => `<div class="cw">${w}</div>`).join('') + '<div></div>'.repeat(first);
    for (let d = 1; d <= days; d++) {
      const k = `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`, n = counts[k] || 0;
      cells += `<button class="cd${k === td ? ' today' : ''}${k === state.date ? ' cur' : ''}${n ? ' has' : ''}" data-k="${k}">${d}${n ? `<i>${n}</i>` : ''}</button>`;
    }
    ov.innerHTML = `<div class="sheet cal"><div class="calhd"><button class="btn" data-m="-1">‹</button><b>${y} 年 ${m + 1} 月</b><button class="btn" data-m="1">›</button></div><div class="grid">${cells}</div>
      <div class="acts"><button class="btn" data-x>關閉</button></div></div>`;
    ov.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { m += +b.dataset.m; if (m < 0) { m = 11; y--; } if (m > 11) { m = 0; y++; } draw(); });
    ov.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { setDate(b.dataset.k); close(); });
    ov.querySelector('[data-x]').onclick = close;
  };
  draw();
}
