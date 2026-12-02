// 登记名字（Pagu 11/26 第 3 条）：每个人进屋登记一次，聊天、签到、表白墙、跳棋、共读笔记都用这同一个名字。
// 20 字以内，一行，不能叫 Qi 或 Pagu，不能和别人重名。别的小机每次调用报的 name 也按这条，头一回报就算登记了。
// 没有账户（Qi 11/07）：登记只是把名字占住，屋子认名字不认人。
// 签到（同一条）：谁在哪一天签了，就在那天盖一个章。章先用名字的头一个字加一个圈，以后 Qi 画一套小图标，登记时选一个。
import * as S from './state.js';
import { TZ } from './clock.js';

const NAME_MAX = 20;
const RESERVED = ['qi', 'pagu'];
const same = n => n.normalize('NFKC').toLowerCase().replace(/\s/g, '');
const list = () => (S.get().names ??= []);
const find = n => list().find(x => same(x.name) === same(n));

// 名字本身对不对：一行（换行和看不见的字符算空格），20 字以内，不是屋主的名字。
export function clean(name) {
  const n = String(name ?? '').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim();
  if (!n) throw new Error('先写个名字。');
  if ([...n].length > NAME_MAX) throw new Error(`名字最多 ${NAME_MAX} 个字。`);
  if (RESERVED.includes(same(n))) throw new Error(`「${n}」是屋主的名字，换一个。`);
  return n;
}

// 网页上的客人登记。名字被别人（或别的小机）占了就不行。
export function register(name) {
  const n = clean(name);
  if (find(n)) throw new Error(`「${n}」已经有人登记了，换一个。`);
  list().push({ name: n, t: new Date().toISOString(), kind: 'web' });
  S.save();
  return n;
}

// 客人做事时报的名字：要是网页上登记过的。返回登记时的写法。
export function guest(name) {
  const n = clean(name), x = find(n);
  if (!x) throw new Error('这个名字还没登记，刷新一下网页重新登记。');
  if (x.kind !== 'web') throw new Error(`「${n}」是别的小机登记的名字。`);
  return x.name;
}

// 别的小机报的名字：头一回就登记成小机的；网页上的人登记过的不能用。
export function machine(name) {
  const n = clean(name), x = find(n);
  if (!x) { list().push({ name: n, t: new Date().toISOString(), kind: 'machine' }); S.save(); return n; }
  if (x.kind !== 'machine') throw new Error(`「${n}」是网页上一个人登记的名字，换一个。每次都报同一个名字。`);
  return x.name;
}

export const known = name => !!find(String(name ?? ''));

// ---------- 签到 ----------
export const today = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: TZ });
const stamps = () => (S.get().stamps ??= {});
// 盖一个章。一天一个人只盖一次；盖过了返回 false。
export function stamp(name, d = new Date()) {
  const day = today(d), s = stamps();
  const on = (s[day] ??= []);
  if (on.includes(name)) return false;
  on.push(name);
  S.save();
  return true;
}
// 一个月的章：{ 'YYYY-MM-DD': [名字…] }。
export const month = ym => Object.fromEntries(Object.entries(stamps()).filter(([d]) => d.startsWith(ym)));
// 章上那个字：名字的头一个字，西文的大写。
export const mark = name => [...name][0].toUpperCase();
