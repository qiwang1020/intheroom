// 谁开着网页（Pagu 11/26 house_look「总的」）：每个开着的网页连着一条长连接，连着就算在屋里。
// Qi 的连上、断开都记成「Qi 回来过」，不再只靠点门。开着跳棋那一页的算在观战。
import * as S from './state.js';

const here = new Map(); // id → { who, name, at }
let n = 0;

export function join(who, name) {
  const id = `c${++n}`;
  here.set(id, { who, name: who === 'qi' ? 'Qi' : String(name ?? '').trim() || '没登记名字的客人', at: null });
  if (who === 'qi') seen();
  return id;
}
export function leave(id) {
  const c = here.get(id);
  here.delete(id);
  if (c?.who === 'qi') seen();
}
// 网页上打开、关上一页（比如跳棋）。只认这条连接自己的。
export function at(id, who, sheet) {
  const c = here.get(String(id ?? ''));
  if (!c || c.who !== who) return false;
  c.at = typeof sheet === 'string' ? sheet.slice(0, 20) : null;
  return true;
}
// 改了名字（登记以后）的客人，连接上的名字跟着改。
export function rename(id, name) { const c = here.get(String(id ?? '')); if (c && c.who === 'guest') c.name = name; }

function seen() {
  S.get().visits.Qi = new Date().toISOString();
  S.save();
}

const uniq = list => [...new Set(list)];
export const qiIn = () => [...here.values()].some(c => c.who === 'qi');
export const guests = () => uniq([...here.values()].filter(c => c.who === 'guest').map(c => c.name));
export const watching = sheet => uniq([...here.values()].filter(c => c.at === sheet).map(c => c.name));
