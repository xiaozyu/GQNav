// 共用對話框＋提示＋安卓返回鍵。全部用 Promise，呼叫端寫成 await confirm(...)
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export { esc };

// ---- 返回鍵：打開一層就記一筆瀏覽紀錄，按返回＝關掉最上面那層，不會直接退出 App ----
const stack = []; let skip = 0;
export function backPush(close) { const it = { close }; stack.push(it); history.pushState({ gq: stack.length }, ''); return () => { const i = stack.indexOf(it); if (i < 0) return; stack.splice(i, 1); skip++; history.back(); }; }
addEventListener('popstate', () => { if (skip > 0) { skip--; return; } const it = stack.pop(); if (it) it.close(); });

function sheet(html, onMount) {
  return new Promise((resolve) => {
    const ov = document.createElement('div'); ov.className = 'ov'; ov.innerHTML = `<div class="sheet">${html}</div>`;
    document.body.appendChild(ov);
    let done = false; const finish = (v) => { if (done) return; done = true; ov.remove(); undoBack(); resolve(v); };
    const undoBack = backPush(() => { if (done) return; done = true; ov.remove(); resolve(null); });
    ov.addEventListener('click', (e) => { if (e.target === ov) finish(null); });
    onMount(ov, finish);
  });
}

export const alertBox = (msg) => sheet(`<div class="msg">${esc(msg)}</div><div class="acts"><button class="btn ok" data-v="1">知道了</button></div>`,
  (ov, fin) => ov.querySelector('[data-v]').onclick = () => fin(true));

export const confirmBox = (msg, { ok = '確定', danger = false } = {}) => sheet(`<div class="msg">${esc(msg)}</div><div class="acts"><button class="btn" data-v="0">取消</button><button class="btn ${danger ? 'danger' : 'ok'}" data-v="1">${esc(ok)}</button></div>`,
  (ov, fin) => ov.querySelectorAll('[data-v]').forEach(b => b.onclick = () => fin(b.dataset.v === '1'))).then(v => !!v);

export const textBox = (title, { value = '', multiline = false, placeholder = '', ok = '確定' } = {}) => sheet(
  `<div class="ttl">${esc(title)}</div>${multiline ? `<textarea class="inp" rows="7" placeholder="${esc(placeholder)}">${esc(value)}</textarea>` : `<input class="inp" value="${esc(value)}" placeholder="${esc(placeholder)}" autocomplete="off" spellcheck="false">`}<div class="acts"><button class="btn" data-v="0">取消</button><button class="btn ok" data-v="1">${esc(ok)}</button></div>`,
  (ov, fin) => { const i = ov.querySelector('.inp'); setTimeout(() => { i.focus(); i.select && i.select(); }, 60); ov.querySelectorAll('[data-v]').forEach(b => b.onclick = () => fin(b.dataset.v === '1' ? i.value : null)); if (!multiline) i.onkeydown = (e) => { if (e.key === 'Enter') fin(i.value); }; });

// 中間閃一下的提示；帶 action 時多一顆按鈕（例：復原）
export function toast(msg, action) {
  document.querySelectorAll('.toast').forEach(t => t.remove());
  const t = document.createElement('div'); t.className = 'toast'; t.innerHTML = `<span>${esc(msg)}</span>` + (action ? `<button>${esc(action.label)}</button>` : '');
  if (action) t.querySelector('button').onclick = () => { t.remove(); action.run(); };
  document.body.appendChild(t); setTimeout(() => t.remove(), action ? 6000 : 2200);
}
