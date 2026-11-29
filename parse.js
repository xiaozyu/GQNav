// 派工單文字解析（純計算）：Google 選取文字複製出來的整段 → 一筆筆工單
// 規則從舊版搬過來；tests/parse.test.mjs 會自動檢查。
import { sanitizeTaipowerCode, ADDR_CODE } from './geo.js';

export const COORD_REGEX = /[A-Za-z]?[0-9]{4}\s*[A-Za-z]{2}\s*(?:[0-9]{4}|[0-9]{2})/gi;
const TIME_REGEX = /(\d{1,2}):?(\d{2})?\s*[-~～]\s*(\d{1,2}):?(\d{2})?/;
const NOISE = ['每頁', '施工地點', '領班', '預定施工日期', '承攬商', '請選擇', '施工號碼', '工程類別', '施工時間', '工作內容', '接戶線工作', '篩選條件', 'DCIS', '工區別', '查驗作業', '綜合查詢', '工安查核'];

export function formatTime(line) {
  const m = line.match(TIME_REGEX);
  return m ? `${String(m[1]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}` : '';
}

export function isNoise(line) {
  if (NOISE.some(w => line.includes(w))) return true;
  if (/^\d{2,4}\/\d{1,2}\/\d{1,2}$/.test(line)) return true;
  if (/^[一-龥]{2,4}$/.test(line) && !/[路街巷段號樓區鄉鎮市縣村里鄰]/.test(line)) return true;
  return false;
}

export function cleanAddress(text) {
  if (!text) return '';
  let s = text.replace(/(施工地點|領班|預定施工日期|承攬商|接戶線工作|工作內容|施工時間)/g, '').trim();
  s = s.replace(/^[?ND]?\s*/i, '').trim();
  return s.replace(/(號\s*)+/g, '號').replace(/號{2,}/g, '號');
}

// 一行輸入（下方輸入框）→ {code, time, note, isND}
export function parseLine(rawText, prefix = 'G') {
  if (!rawText) return { code: '', time: '', note: '', isND: false };
  let text = rawText.trim(), isND = false;
  if (/\bnd\b/i.test(text) || /\[nd\]/i.test(text) || /(?:^|[\s[(0-9])(nd)(?:$|[\s\])0-9])/i.test(text) || /nd$/i.test(text) || /^nd/i.test(text)) {
    isND = true; text = text.replace(/\[?nd\]?/gi, ' ').trim();
  }
  let code = '';
  COORD_REGEX.lastIndex = 0;
  const cm = text.match(COORD_REGEX);
  if (cm) {
    let rc = cm[0].replace(/\s+/g, '').toUpperCase(); if (/^[0-9]/.test(rc)) rc = prefix + rc;
    code = sanitizeTaipowerCode(rc); text = text.replace(cm[0], ' ').trim();
  } else {
    for (const tk of text.split(/[\s,]+/)) {
      const c = tk.toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (c.length >= 8 && c.length <= 11 && /[A-Z]/.test(c) && /\d{3,}/.test(c) && !/[路街巷段號]/.test(tk)) {
        code = sanitizeTaipowerCode(/^[0-9]/.test(c) ? prefix + c : c); text = text.replace(tk, ' ').trim(); break;
      }
    }
  }
  let time = '';
  const dm = text.match(/(?:^|\D)(\d{1,2})(?::\d{2})?\s*[-~～]\s*(\d{1,2})(?::\d{2})?(?!\d)/);
  if (dm) {
    const h1 = +dm[1], h2 = +dm[2];
    if (h1 <= 24 && h2 <= 24) { time = `${String(h1).padStart(2, '0')}-${String(h2).padStart(2, '0')}`; text = text.replace(dm[0], ' ').trim(); }
  } else {
    const m = text.match(/(?:^|\s)([0-2]\d)([0-2]\d)(?!\s*[號樓巷弄段Ff])(?=\s|$)/);
    if (m) { const h1 = +m[1], h2 = +m[2]; if (h1 <= 23 && h2 <= 24 && h1 < h2) { time = `${m[1]}-${m[2]}`; text = text.replace(m[0], ' ').trim(); } }
  }
  let note = cleanAddress(text).replace(/^\d{1,4}\s+/, '').replace(/\s+\d{1,4}$/, '').trim();
  if (/^\d{1,4}$/.test(note)) note = '';
  return { code, time, note, isND };
}

// 整段派工單 → 新工單陣列（existing：已經有的工單，用來去重）
export function parseSheet(content, existing = []) {
  if (!content || !content.trim()) return [];
  const lines = content.split(/[\r\n]+/).map(l => l.trim()).filter(Boolean);
  const out = [], timeQ = [], has = (code) => existing.some(t => t.code === code) || out.some(t => t.code === code);
  let curTime = '', pendingNote = '';
  for (const line of lines) {
    COORD_REGEX.lastIndex = 0;
    const hasCoord = COORD_REGEX.test(line), ts = formatTime(line);
    if (!hasCoord && !ts && isNoise(line)) continue;
    if (ts && !hasCoord) { timeQ.push(ts); curTime = ts; continue; }   // 單獨一行時間：排隊，先進先出配給後面的案件
    if (ts) curTime = ts;
    COORD_REGEX.lastIndex = 0;
    const ms = line.match(COORD_REGEX);
    if (ms) {
      const pl = parseLine(line, 'G'), time = pl.time || ts || timeQ.shift() || curTime;
      for (const m of ms) {
        const code = sanitizeTaipowerCode(m.replace(/\s+/g, '').toUpperCase());
        let note = pl.note; if (!note && pendingNote && !isNoise(pendingNote)) note = cleanAddress(pendingNote);
        if (code && !has(code)) out.push({ code, time, note: note || '', isND: pl.isND || /\bnd\b/i.test(note) });
      }
      pendingNote = '';
    } else if (!ts && !isNoise(line)) {
      if (/[路街巷段號]/.test(line)) {
        const note = cleanAddress(line);
        const dup = existing.concat(out).some(t => t.code === ADDR_CODE && t.note === note);
        if (!dup) out.push({ code: ADDR_CODE, time: ts || timeQ.shift() || curTime, note, isND: /nd/i.test(line), lat: null, lng: null });
      } else pendingNote = line;
    }
  }
  return out;
}
