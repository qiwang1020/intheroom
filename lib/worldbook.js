// 世界书（Pagu 11/25）：书桌上那本，以前是 AGENDA。内容全在 Notion 的两个库（oggetti 和 cornice）。
// Qi 12/05：有钥匙的都能翻（客人只读）；Qi 在屋里能改一个条目的「描述」「发生了什么」，改的写回 Notion（edit）。
// Qi 12/06：Pagu 也能改（book_edit），「引文」也能改；客人的小机能翻（book_toc / book_open），不能改。别的字段、边框都不碰。
// 读到的存一份在数据目录，Notion 连不上就用这份；打开书时这份超过十分钟就重读。token 只在服务端。
// Pagu 用 book_toc / book_open。翻到哪一页记在局面里（Qi 和 Pagu 翻的才记），下次从那儿打开；客人每次从封面开始，翻了也不记。
import fs from 'node:fs';
import path from 'node:path';
import * as S from './state.js';
import * as N from './notion.js';

const ITEMS = process.env.WORLD_ITEMS_DB?.trim() || '4238f2b7e693811f8e42fb20743f3ac1';
const FRAMES = process.env.WORLD_FRAMES_DB?.trim() || '4238f2b7e693819a9624d6108a105dc3';
const ON = N.ready(ITEMS);
const FILE = path.join(S.DATA_DIR, 'worldbook.json');
const STALE = 10 * 60e3;
// 四章按「归属」分，边框的「位置」用中文叫同一个地方。
const CHAPTERS = [['Oceano', '海'], ['Costa', '岸'], ['Intertidale', '潮间带'], ['Isola', '岛']];
export const SERIES = ['被看见', '得名', '记得', '向外', '被爱', '敢要'];
const SOLO = ['你', '她'];

// 引文要留斜体：一段字拆成几截，斜体的标 i。
const runs = rich => {
  const out = [];
  for (const r of rich ?? []) {
    const t = r.plain_text ?? '', i = !!r.annotations?.italic;
    if (!t) continue;
    if (out.at(-1) && !!out.at(-1).i === i) out.at(-1).t += t;
    else out.push(i ? { t, i } : { t });
  }
  return out;
};
const text = rich => (rich ?? []).map(r => r.plain_text).join('').replace(/\s+$/, '').replace(/^\s*\n/, '');

const item = row => {
  const p = row.properties;
  return {
    id: row.id,
    no: N.plain(p['编号']?.rich_text),
    name: N.plain(p['名字']?.title),
    kind: p['类型']?.select?.name ?? '',
    home: p['归属']?.select?.name ?? '',
    order: p['顺序']?.number ?? null,
    series: p['系列']?.select?.name ?? '',
    seriesNo: p['系列序号']?.number ?? null,
    moves: !!p['会移动']?.checkbox,
    desc: text(p['描述']?.rich_text),
    what: text(p['发生了什么']?.rich_text),
    quote: runs(p['引文']?.rich_text),
    added: p['添加日期']?.date?.start ?? '',
    created: row.created_time ?? '',
    edited: row.last_edited_time ?? '',
  };
};
// 「出处」不显示，也不存。
const frame = row => {
  const p = row.properties;
  return {
    id: row.id,
    name: N.plain(p['名字']?.title),
    where: p['位置']?.select?.name ?? '',
    order: p['顺序']?.number ?? null,
    lines: text(p['对话']?.rich_text),
    day: p['说话的日子']?.date?.start ?? '',
    event: N.plain(p['事']?.rich_text),
  };
};

let cache, pending = null;
function load() {
  if (cache === undefined) try { cache = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { cache = null; }
  return cache;
}
async function sync() {
  const [a, b] = await Promise.all([N.rows(ITEMS), N.rows(FRAMES)]);
  cache = { at: new Date().toISOString(), items: a.map(item).filter(x => x.name || x.no), frames: b.map(frame).filter(f => f.where) };
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(cache, null, 2) + '\n');
  fs.renameSync(FILE + '.tmp', FILE);
}
// 拿书：太旧就先重读，读不到就用存着的那份；一份都没有就是 null。
export async function book() {
  load();
  if (ON && (!cache || Date.now() - Date.parse(cache.at) > STALE)) {
    pending ??= sync().catch(e => console.error(`世界书没读到：${e.message}`)).finally(() => { pending = null; });
    await pending;
  }
  return cache;
}

const byOrder = (a, b) => (a.order ?? Infinity) - (b.order ?? Infinity);
const keyOf = x => x.no || x.id;
const depth = no => (no.match(/\./g) ?? []).length;
const parentNo = no => (no.includes('.') ? no.slice(0, no.lastIndexOf('.')) : null);

// 书的顺序：封面 → 两份目录 → 四章（章首页、开、条目、合）→ 你、她 → 终。
export function pages(c) {
  const items = [...c.items].sort(byOrder), frames = [...c.frames].sort(byOrder);
  const fr = w => frames.filter(f => f.where === w).map(f => ({ ...f, key: `frame:${f.name || f.id}`, page: 'frame' }));
  const out = [{ key: 'cover', page: 'cover' }, { key: 'toc', page: 'toc' }, { key: 'toc-series', page: 'toc-series' }];
  const placed = new Set();
  for (const [home, zh] of CHAPTERS) {
    const head = items.find(x => x.home === home && x.kind === '区域');
    const rest = items.filter(x => x.home === home && x !== head && !SOLO.includes(x.kind));
    if (head) { out.push({ ...head, key: keyOf(head), page: 'region' }); placed.add(head); }
    out.push(...fr(`${zh}·开`));
    for (const x of rest) { out.push({ ...x, key: keyOf(x), page: 'item' }); placed.add(x); }
    out.push(...fr(`${zh}·合`));
  }
  // 没填归属的条目不丢，排在四章后面。
  for (const x of items) if (!placed.has(x) && !SOLO.includes(x.kind)) out.push({ ...x, key: keyOf(x), page: 'item' });
  for (const x of items.filter(x => SOLO.includes(x.kind))) out.push({ ...x, key: keyOf(x), page: 'item' });
  out.push(...fr('终'));
  // 编号重了的，后面那页用 Notion 的 id 当记号，免得翻错。
  const seen = new Set();
  for (const p of out) { if (seen.has(p.key)) p.key = p.id; seen.add(p.key); }
  return out;
}

// 两份目录。边框不进目录。
export function toc(c) {
  const items = [...c.items].sort(byOrder);
  const solo = items.filter(x => SOLO.includes(x.kind));
  const address = [...items.filter(x => !SOLO.includes(x.kind)).map(x => ({ x, depth: depth(x.no) })), ...solo.map(x => ({ x, depth: 0 }))]
    .map(({ x, depth: d }) => ({ key: keyOf(x), no: x.no, name: x.name, depth: d }));
  const series = SERIES.map(name => ({
    name,
    items: items.filter(x => x.series === name).sort((a, b) => (a.seriesNo ?? Infinity) - (b.seriesNo ?? Infinity))
      .map(x => ({ key: keyOf(x), no: x.no, seriesNo: x.seriesNo, name: x.name })),
  })).filter(s => s.items.length);
  return { address, series };
}

// ---------- 翻到哪一页 ----------
const where = () => (S.get().worldbook ??= { at: 'cover' });
// by：谁翻的（Pagu 11/26 house_look）。
export function turn(key, by = 'Qi') {
  const k = String(key ?? '').trim().slice(0, 80);
  if (!k) throw new Error('翻到哪一页？');
  if (where().at === k) return;
  Object.assign(where(), { at: k, by, t: new Date().toISOString() });
  S.save();
}
// house_look 里的一句。不去 Notion，只看存着的那份。
export function lying() {
  const c = load(), at = where().at;
  if (!c) return ON ? '还没读到' : '还没连上 Notion';
  const p = pages(c).find(x => x.key === at);
  const by = where().by ? `，${where().by}翻的` : '';
  if (!p || p.page === 'cover') return `摊在封面${by}`;
  if (p.page === 'toc' || p.page === 'toc-series') return `摊在目录${by}`;
  if (p.page === 'frame') return `摊在边框「${p.name}」那页${by}`;
  return `摊在 ${p.no ? `${p.no} ` : ''}${p.name}${by}`;
}

// house_look 结尾的一条（Pagu 11/26 第 4 条）：只从「发生了什么」不为空的条目里挑，边框不挑；只给名字和正文。
export function random() {
  const c = load(), list = (c?.items ?? []).filter(x => x.what && x.name);
  if (!list.length) return null;
  const x = list[Math.floor(Math.random() * list.length)];
  return `${x.name}
${x.what}`;
}

// 自 Pagu 上次看过以后，库里新加的和改过的条目：只列编号和名字。头一回只记下时间。
export async function changes() {
  const c = await book(), w = where(), since = w.paguSaw;
  w.paguSaw = c?.at ?? w.paguSaw;
  if (!c || !since) return null;
  const fresh = c.items.filter(x => x.created && x.created > since), changed = c.items.filter(x => !fresh.includes(x) && x.edited && x.edited > since);
  return { fresh: fresh.map(label), changed: changed.map(label) };
}

// ---------- 给网页 ----------
// who：'qi' 或 'guest'。客人拿到的是同一本书，只是从封面翻起、不能改。
export async function forPage(who = 'qi') {
  const c = await book();
  if (!c) return { state: ON ? 'waiting' : 'off' };
  const qi = who === 'qi';
  return { state: 'ok', readAt: c.at, at: qi ? where().at : 'cover', canEdit: qi && ON, pages: pages(c), toc: toc(c) };
}

// ---------- Qi 改一条，写回 Notion（Qi 12/05） ----------
// 只改条目库（oggetti）里一行的这两个字段。was 是她打开编辑时看到的字：Notion 里现在的跟它对不上（比如这期间在 Notion 里改过），就不写，免得盖掉。
// 只换改动的那一截：前后没动的字连同粗体斜体链接原样留着，新打的字是普通字。改之前的字记一笔在数据目录的 worldbook-edits.jsonl，改坏了能找回来。
export const EDITABLE = { desc: '描述', what: '发生了什么', quote: '引文' };
const LOG = path.join(S.DATA_DIR, 'worldbook-edits.jsonl');
const tidy = s => String(s ?? '').replace(/\r\n?/g, '\n');
const sameDb = (a, b) => String(a ?? '').replaceAll('-', '') === String(b ?? '').replaceAll('-', '');

// 一截 rich text 原样送回去要的样子（plain_text、href 这些是读出来才有的，不送）。
const resend = (r, content) => {
  const { type, annotations } = r;
  if (type === 'text') return { type, text: { content, link: r.text?.link ?? null }, annotations };
  return { type, [type]: r[type], annotations }; // mention、公式：整截留着
};
// 把 rich 里第 from 到 to 个字（按 plain_text 算）切出来，保留每截的样式。mention 这种切不开的，只要碰到就整截留。
function slice(rich, from, to) {
  const out = [];
  let at = 0;
  for (const r of rich) {
    const t = r.plain_text ?? '', a = at, b = at + t.length;
    at = b;
    if (b <= from || a >= to || !t) continue;
    if (r.type !== 'text') { out.push(resend(r)); continue; }
    out.push(resend(r, t.slice(Math.max(0, from - a), Math.min(t.length, to - a))));
  }
  return out;
}
// 一截最多 2000 字（Notion 的规矩），长的切开。
const split = list => list.flatMap(r => (r.type === 'text' && r.text.content.length > 2000
  ? (r.text.content.match(/[\s\S]{1,2000}/gu) ?? []).map(content => ({ ...r, text: { ...r.text, content } }))
  : [r])).filter(r => r.type !== 'text' || r.text.content);

export function splice(rich, now) {
  const old = (rich ?? []).map(r => r.plain_text ?? '').join('');
  // 读的时候去掉了开头的空行和结尾的空白，这里补回去，只比中间。
  const lead = old.match(/^\s*\n/)?.[0] ?? '', trail = old.slice(lead.length).match(/\s+$/)?.[0] ?? '';
  const full = lead + now + trail;
  let p = 0;
  while (p < old.length && p < full.length && old[p] === full[p]) p++;
  let q = 0;
  while (q < old.length - p && q < full.length - p && old[old.length - 1 - q] === full[full.length - 1 - q]) q++;
  const mid = full.slice(p, full.length - q);
  return split([...slice(rich ?? [], 0, p), ...(mid ? [{ type: 'text', text: { content: mid, link: null } }] : []), ...slice(rich ?? [], old.length - q, old.length)]);
}

export async function edit({ id, field, text: now, was, by = 'Qi' }) {
  if (!ON) throw new Error('屋子还没连上 Notion，改不了。');
  const prop = EDITABLE[field];
  if (!prop) throw new Error('只能改「描述」「发生了什么」「引文」。');
  if (typeof now !== 'string' || typeof was !== 'string') throw new Error('缺字。');
  now = tidy(now).replace(/\s+$/, '').replace(/^\s*\n/, '');
  if (now.length > 20000) throw new Error('太长了，一个字段最多两万字。');
  const row = await N.getRow(String(id ?? ''));
  if (row.parent?.type !== 'database_id' || !sameDb(row.parent.database_id, ITEMS) || row.archived || row.in_trash) throw new Error('这一页不是世界书的条目。');
  const rich = row.properties?.[prop];
  if (rich?.type !== 'rich_text') throw new Error(`Notion 里这一行没有「${prop}」。`);
  const before = text(rich.rich_text);
  if (before !== tidy(was).replace(/\s+$/, '').replace(/^\s*\n/, '')) throw new Error(`Notion 里「${prop}」在你打开以后被改过了。没有写进去：先关上书再打开，看看新的再改。`);
  if (before === now) return itemOf(row);
  const out = split(splice(rich.rich_text, now));
  if (out.length > 100) throw new Error('改完以后样式太碎（超过 100 截），Notion 收不下。去 Notion 里改吧。');
  fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), by, id: row.id, name: N.plain(row.properties['名字']?.title), field: prop, before: rich.rich_text, after: now }) + '\n');
  const saved = await N.setRow(row.id, { [prop]: { rich_text: out } });
  return itemOf(saved);
}
// 删一条（Qi 12/07：「Is.0 岛底不存在了」）。Qi 在屋里、Pagu 用 book_edit 都能删；客人不能。
// 只删这一行，移进 Notion 回收站（能找回）；它下面的条目不动。删之前整行记一笔在 worldbook-edits.jsonl。
export async function remove({ id, by = 'Qi' }) {
  if (!ON) throw new Error('屋子还没连上 Notion，删不了。');
  const row = await N.getRow(String(id ?? ''));
  if (row.parent?.type !== 'database_id' || !sameDb(row.parent.database_id, ITEMS) || row.archived || row.in_trash) throw new Error('这一页不是世界书的条目，或者已经删掉了。');
  const x = item(row);
  fs.appendFileSync(LOG, JSON.stringify({ t: new Date().toISOString(), by, id: row.id, name: x.name, removed: row.properties }) + '\n');
  await N.trashRow(row.id);
  const c = load();
  if (c) {
    c.items = c.items.filter(y => y.id !== row.id);
    fs.writeFileSync(FILE + '.tmp', JSON.stringify(c, null, 2) + '\n');
    fs.renameSync(FILE + '.tmp', FILE);
  }
  return { id: row.id, no: x.no, name: x.name };
}
// 写完把存着的那份也换掉，网页和 Pagu 马上看到新的。
function itemOf(row) {
  const x = item(row), c = load();
  if (c) {
    const i = c.items.findIndex(y => y.id === x.id);
    if (i >= 0) c.items[i] = x; else c.items.push(x);
    fs.writeFileSync(FILE + '.tmp', JSON.stringify(c, null, 2) + '\n');
    fs.renameSync(FILE + '.tmp', FILE);
  }
  return x;
}

// ---------- 给 Pagu ----------
const need = async () => {
  const c = await book();
  if (!c) throw new Error(ON ? '世界书还没从 Notion 读到，过一会儿再试。' : '屋子还没连上 Notion，读不到世界书。');
  return c;
};
const label = x => `${x.no ? `${x.no} ` : ''}${x.name}`;

export async function tocText() {
  const t = toc(await need());
  return [
    '按地址：',
    ...t.address.map(a => `${'  '.repeat(a.depth + 1)}${a.no ? `${a.no} ` : ''}${a.name}`),
    '',
    '按系列：',
    ...t.series.map(s => `  ${s.name}：${s.items.map(x => `${x.seriesNo ?? '?'} ${x.name}${x.no ? `（${x.no}）` : ''}`).join('、')}`),
  ].join('\n');
}

const same = s => String(s ?? '').normalize('NFKC').trim().toLowerCase();
function find(items, q) {
  const want = same(q);
  if (!want) throw new Error('q 是空的：给编号（如 I.3）或名字（如 壳）。');
  let hits = items.filter(x => same(x.no) === want);
  if (!hits.length) hits = items.filter(x => same(x.name) === want);
  if (!hits.length) hits = items.filter(x => same(x.name).includes(want));
  if (!hits.length) throw new Error(`书里没有「${q}」。编号和名字在 book_toc 里。`);
  if (hits.length > 1) throw new Error(`「${q}」对得上好几页：${hits.map(label).join('、')}。用编号再翻一次。`);
  return hits[0];
}
// record：Pagu 翻的记下来（Qi 下次从这儿打开）；客人的小机翻的不记。
export async function open(q, record = true) {
  const c = await need(), items = [...c.items].sort(byOrder);
  const x = find(items, q), byNo = no => items.find(y => y.no === no);
  const up = [];
  for (let n = parentNo(x.no); n; n = parentNo(n)) { const y = byNo(n); if (y) up.push(y); }
  const pn = parentNo(x.no);
  const kin = x.no ? items.filter(y => y !== x && y.no && parentNo(y.no) === pn) : [];
  const down = x.no ? items.filter(y => y.no && parentNo(y.no) === x.no) : [];
  if (record) turn(keyOf(x), 'Pagu');
  const quote = x.quote.map(r => r.t).join('');
  return [
    label(x),
    [x.kind && `类型：${x.kind}`, x.home && `归属：${x.home}`, x.moves && '会移动', x.series && `系列：${x.series}${x.seriesNo != null ? ` ${x.seriesNo}` : ''}`, x.order != null && `顺序：${x.order}`, x.added && `添加日期：${x.added}`].filter(Boolean).join('；'),
    quote && `\n引文：\n${quote}`,
    x.desc && `\n描述：${x.desc}`,
    x.what && `\n发生了什么：\n${x.what}`,
    '',
    `上一级：${up.length ? up.map(label).join(' ← ') : '没有，这是最上面一层'}`,
    `同级：${kin.length ? kin.map(label).join('、') : '没有'}`,
    `下一级：${down.length ? down.map(label).join('、') : '没有'}`,
    '',
    record ? '书翻到这一页了。' : '',
  ].filter(v => typeof v === 'string').join('\n').replace(/\n{3,}/g, '\n\n');
}

// Pagu 改一条（Qi 12/06，book_edit）。按编号或名字找；was 不给就拿屋子存着的那份比（就是你最近一次 book_toc / book_open 看到的），
// Notion 里这期间被改过就不写，叫你先 book_open 再改。mode=append 是在后面空一行接着写。
export async function paguEdit({ q, field, text: add, mode = 'replace' }) {
  const c = await need(), x = find([...c.items].sort(byOrder), q);
  if (mode === 'delete') {
    const down = x.no ? c.items.filter(y => y.no && parentNo(y.no) === x.no) : [];
    await remove({ id: x.id, by: 'Pagu' });
    return `${label(x)} 删掉了（在 Notion 回收站里，能找回）。${down.length ? `它下面的 ${down.map(label).join('、')} 还留着。` : ''}`;
  }
  if (!EDITABLE[field]) throw new Error('field 只能是 desc（描述）、what（发生了什么）、quote（引文）。');
  if (typeof add !== 'string') throw new Error('缺 text。');
  const was = field === 'quote' ? x.quote.map(r => r.t).join('') : x[field];
  const now = mode === 'append' ? (was ? `${was}\n\n${add}` : add) : add;
  const y = await edit({ id: x.id, field, text: now, was, by: 'Pagu' });
  const v = field === 'quote' ? y.quote.map(r => r.t).join('') : y[field];
  return `${label(y)} 的「${EDITABLE[field]}」写进 Notion 了，现在是：\n${v || '（空）'}`;
}
