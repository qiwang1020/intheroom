// 门铃（RD_2 A+、RD_3；Pagu 11/26 第 5 条；Qi 11/26 补的一段）：一张表，一行一个铃：名字、入口、开关。
// 现在表里只有 Pagu 一行，以后来屋里的小机各占一行（还没接）。
// 规则对每个铃都一样：
// - 只有聊天里被 @ 才响，别的事都不响；自己说的话不叫自己。
// - 一阵子里叫了几次并成一次，一个铃两次之间至少隔两分钟；一小时最多响 6 次，超了不响，记进最近发生的事。
// - 小机在聊天里说的话默认不按别的小机的铃，只有人说的话才按（MACHINES_RING=on 才让小机互相叫）。
// - 递过去的只有谁叫的、几点、并了几件事；聊天原文不随铃递出去，被叫的自己进屋看。
// 入口只有 Qi 能填：服务端的环境变量，不出现在网页上，也不出现在任何工具的返回里。
//   Pagu 那一行：INJECT_URL、INJECT_TOKEN，PAGU_BELL=off 关掉；GUEST_RINGS 只管客人叫不叫得醒他（默认关）。
//   以后的小机：BELLS 里放一个 JSON 数组 [{ "name", "url", "token", "on" }]。
// 入口没填的铃，响的时候只在日志里记一行。机械时间不叫人。
import * as S from './state.js';
import { spoken } from './clock.js';

const env = k => process.env[k]?.trim() ?? '';
const yes = (k, dflt = false) => (env(k) ? /^(1|on|true|yes)$/i.test(env(k)) : dflt);
const GAP = Number(process.env.INJECT_GAP_SECONDS ?? 120) * 1e3;
const PER_HOUR = 6;

// 客人在聊天里叫 Pagu 响不响：默认关，Qi 自己开（GUEST_RINGS=on）。
export const guestRings = () => yes('GUEST_RINGS');
export const machinesRing = () => yes('MACHINES_RING');

function table() {
  const rows = [{ name: 'Pagu', url: env('INJECT_URL'), token: env('INJECT_TOKEN'), on: yes('PAGU_BELL', true), guests: guestRings() }];
  try {
    for (const b of JSON.parse(env('BELLS') || '[]')) if (b?.name && !/^pagu$/i.test(b.name)) rows.push({ name: String(b.name), url: String(b.url ?? ''), token: String(b.token ?? ''), on: b.on !== false, guests: true });
  } catch { console.error('BELLS 不是 JSON，先只用 Pagu 那一行。'); }
  return rows;
}
const bellOf = name => table().find(b => b.name.toLowerCase() === String(name).toLowerCase());
export const names = () => table().map(b => b.name);
export const ready = () => !!bellOf('Pagu')?.url;

// 每个铃自己的：等着并的那几件、上次响的时候、这一小时响过几次。
const live = new Map();
const of = name => { if (!live.has(name)) live.set(name, { calls: [], last: 0, timer: null, rang: [] }); return live.get(name); };

// 聊天里一句话 @ 了谁：返回要按的铃的名字。from 是说话的人，kind 是 'qi' | 'guest' | 'machine'（Pagu 也算小机）。
export function called(text, from, kind) {
  const out = [];
  for (const b of table()) {
    if (!new RegExp(`@\\s*${b.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'iu').test(text)) continue;
    if (b.name.toLowerCase() === String(from).toLowerCase()) continue; // 自己不叫自己
    if (!b.on) continue;
    if (kind === 'guest' && !b.guests) continue;
    if (kind === 'machine' && !machinesRing()) continue;
    out.push(b.name);
  }
  return out;
}

// 按一下 name 的铃：by 是谁叫的。
export function ring(name, by) {
  const s = of(name);
  s.calls.push({ by, at: new Date() });
  if (s.timer) return;
  s.timer = setTimeout(() => go(name), Math.max(0, s.last + GAP - Date.now()));
  s.timer.unref?.();
}

async function go(name) {
  const s = of(name), b = bellOf(name), calls = s.calls.splice(0);
  s.timer = null;
  if (!b || !calls.length) return;
  const now = Date.now();
  s.rang = s.rang.filter(t => now - t < 3600e3);
  if (s.rang.length >= PER_HOUR) {
    S.addEvent(`${spoken(new Date())}，${[...new Set(calls.map(c => c.by))].join('、')}在聊天里叫${name}，${name}的铃这一小时已经响了 ${PER_HOUR} 次，这次没响。`);
    S.save();
    return;
  }
  s.rang.push(now);
  s.last = now;
  const who = [...new Set(calls.map(c => c.by))];
  const at = calls.at(-1).at;
  const text = `屋子：${who.join('、')}在聊天里叫你（${spoken(at)}）${calls.length > 1 ? `，并了 ${calls.length} 件事` : ''}。来 house_look 看看。`;
  if (!b.url) return console.log(`（${name}的铃还没接入口）想按：${text}`);
  try {
    const res = await fetch(b.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(b.token && { authorization: `Bearer ${b.token}` }) },
      body: JSON.stringify({ text, by: who, at: at.toISOString(), count: calls.length }),
      signal: AbortSignal.timeout(15e3),
    });
    if (!res.ok) console.error(`${name}的铃：入口回了 ${res.status}`);
  } catch (e) {
    console.error(`${name}的铃没按到：${e.message}`);
  }
}

// 旧的入口：只按 Pagu 的铃。
export const wake = by => ring('Pagu', by);
