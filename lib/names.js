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

// 登记卡上别的几栏（Qi 12/06）：带的小机叫什么、什么型号，人在哪、什么时区。都可以不写，一栏 40 字以内。
const extra = v => String(v ?? '').replace(/[\s\p{Cc}\p{Cf}]+/gu, ' ').trim().slice(0, 40);

// 网页上的客人登记。名字被别人（或别的小机）占了就不行。
// tier：'guest' 是拿钥匙进来的（以后的朋友），'visitor' 是无钥匙的访客（Qi 12/07）。
// 写了小机的名字，就替他把这个名字占成小机的，记上是谁家的；小机以后用 house_enter 报同一个名字就认。
export function register(name, info = {}, tier = 'guest') {
  const n = clean(name);
  if (find(n)) throw new Error(`「${n}」已经有人登记了，换一个。`);
  const m = info.machine ? clean(info.machine) : '';
  if (m && same(m) === same(n)) throw new Error('小机的名字要和你的不一样。');
  if (m && find(m) && (find(m).kind !== 'machine' || (find(m).owner && same(find(m).owner) !== same(n)))) throw new Error(`「${m}」已经有人或别的小机登记了，给小机换一个名字。`);
  const t = new Date().toISOString();
  list().push({ name: n, t, kind: 'web', tier, ...(m && { machine: m }), ...(info.model && { model: extra(info.model) }), ...(info.place && { place: extra(info.place) }), ...(info.tz && { tz: extra(info.tz) }) });
  if (m) {
    const x = find(m);
    if (x) Object.assign(x, { owner: n, ...(info.model && { model: extra(info.model) }) });
    else list().push({ name: m, t, kind: 'machine', tier, owner: n, ...(info.model && { model: extra(info.model) }) });
  }
  S.save();
  return n;
}
export const entry = name => find(String(name ?? ''));

// 客人做事时报的名字：要是网页上登记过的。返回登记时的写法。
export function guest(name) {
  const n = clean(name), x = find(n);
  if (!x) throw new Error('这个名字还没登记，刷新一下网页重新登记。');
  if (x.kind !== 'web') throw new Error(`「${n}」是别的小机登记的名字。`);
  return x.name;
}

// 访客的小机进门（Qi 12/07，无钥匙）：house_enter 报名字、型号、是谁家的、在哪。头一回就登记；登记过的小机再报一次是更新。
export function enter(name, { model, owner, place } = {}) {
  const n = clean(name), x = find(n);
  if (x && x.kind !== 'machine') throw new Error(`「${n}」是网页上一个人登记的名字，换一个。`);
  const o = owner ? clean(owner) : '';
  if (o && same(o) === same(n)) throw new Error('主人的名字要和你的不一样。');
  const info = { ...(model && { model: extra(model) }), ...(o && { owner: o }), ...(place && { place: extra(place) }) };
  if (x) { Object.assign(x, info); S.save(); return x; }
  const m = { name: n, t: new Date().toISOString(), kind: 'machine', tier: 'visitor', ...info };
  list().push(m);
  S.save();
  return m;
}
// 访客的小机做事时报的名字：要先 house_enter 过。
export function entered(name) {
  const n = clean(name), x = find(n);
  if (!x || x.kind !== 'machine') throw new Error(`「${n}」还没进门：先用 house_enter 报一下你的名字和型号。`);
  return x.name;
}
// 小机的名字后面带上是谁家的：「小橘（阿青家的）」。
export const machineLabel = name => { const x = find(String(name ?? '')); return x?.owner ? `${x.name}（${x.owner}家的）` : String(name ?? ''); };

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
