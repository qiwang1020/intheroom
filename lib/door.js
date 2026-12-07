// 访客的门（Qi 12/07）：不带钥匙也能进屋，进门登记一张卡。门开着关着由 Qi 定，存在局面里（state.door）；她还没动过就看服务端的 VISITOR_DOOR（默认开）。
// 关上以后只认钥匙：网页上不带钥匙的进不来，/mcp/guest 也不应。
// 三层（Qi 12/07）：Qi（QI_KEY）／朋友（HOUSE_KEY，现在就是以前的客人，以后再放权）／访客（无钥匙）。访客能做的见 server.js 里标「访客」的几条。
import * as S from './state.js';
import { spoken } from './clock.js';

export const isOpen = () => S.get().door?.open ?? !/^(0|off|false|no)$/i.test(process.env.VISITOR_DOOR?.trim() ?? '');
export function set(on) {
  S.get().door = { open: !!on, at: new Date().toISOString() };
  S.addEvent(`${spoken(new Date())}，Qi 把访客的门${on ? '打开了：不带钥匙也能进屋' : '关上了：只认钥匙'}。`, { by: 'Qi' });
  S.save();
  return !!on;
}

// 没钥匙就能进，所以按来的地方（IP）限一下：一段时间里最多做几件会写东西的事。只记在内存里，重启就清。
const hits = new Map(); // `${what}|${ip}` → [时间…]
const RULES = { write: [40, 10 * 60e3], name: [6, 60 * 60e3], mcp: [120, 10 * 60e3] };
export function allow(what, ip) {
  const [max, span] = RULES[what], k = `${what}|${ip}`, now = Date.now();
  const list = (hits.get(k) ?? []).filter(t => now - t < span);
  if (list.length >= max) { hits.set(k, list); return false; }
  list.push(now);
  hits.set(k, list);
  if (hits.size > 5000) for (const [kk, v] of hits) if (!v.some(t => now - t < 60 * 60e3)) hits.delete(kk);
  return true;
}
