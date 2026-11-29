// 目前畫面狀態（看哪一天、選了哪張工單）：只有這裡能改，改了就發事件
import { emit } from './bus.js';
import { today } from './tasks.js';

export const state = { date: today(), selected: null };

export function setDate(d) { if (state.date === d) return; state.date = d; state.selected = null; emit('date:changed', d); }
export function select(id, opts = {}) { state.selected = id; emit('task:selected', { id, ...opts }); }
