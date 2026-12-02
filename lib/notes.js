// 共读笔记（RD_3，Qi 11/24）。Qi、Pagu 和一起读的朋友的笔记都在 Notion 的「共读笔记」库，一本书一行，笔记写在那本书的页面里。
// 在网页上写的也添到那个页面后面，屋子不另存（有钥匙的都是朋友）。「在读」和「读完了」的，书架上那本上色。token 只在服务端。
import * as S from './state.js';
import * as W from './words.js';
import * as names from './names.js';
import * as N from './notion.js';
import { settle } from './shelf.js';
import { spoken, TZ } from './clock.js';

const DB = process.env.NOTES_DB?.trim() ?? '';
const ON = N.ready(DB);
const EVERY = 10 * 60e3;
const QUOTE_MAX = 1000, TEXT_MAX = 2000;
export const LINK = ON ? `https://www.notion.so/${DB.replaceAll('-', '')}` : null;

// 名字对得上就行：大小写、全角半角、空格和横线不计较。
const same = s => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[\s\-–—]+/g, '');
const nameOf = b => (b.author ? `${b.author} - ${b.title}` : b.title);
function bookOf(books, name) {
  const n = same(name);
  if (!n) return undefined;
  const exact = books.find(b => same(nameOf(b)) === n) ?? books.find(b => same(b.title) === n);
  if (exact) return exact;
  // 作者写法不一样、书名在最后的也认（「… - Deleuze & Guattari for Architects」和「… - For architects」），只对得上一本才算。
  const tail = books.filter(b => same(b.title).length >= 8 && n.endsWith(same(b.title)));
  return tail.length === 1 ? tail[0] : undefined;
}

// 页面里的一条：开头是「谁 · 2026-10-01（补充）」，日子后面可以带几点，后面跟着引文和正文。有没有分隔线都按开头认；没有开头的字单独算一条。
const HEAD = /^(\S[^\n·]{0,19}?)\s*·\s*(\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2})?)\s*(?:[（(]([^）)\n]*)[）)])?[^\S\n]*(?:\n|$)/;
export function parse(blocks) {
  const list = [];
  let now = null;
  for (const { type, text } of blocks) {
    if (type === 'divider') { now = null; continue; }
    if (type.startsWith('heading') && text === '笔记') continue;
    const m = type === 'quote' ? null : text.match(HEAD);
    if (m) list.push(now = { by: m[1], date: m[2], aside: m[3]?.trim() ?? '', lines: [] });
    else if (!now) list.push(now = { by: '', date: '', aside: '', lines: [] });
    const rest = m ? text.slice(m[0].length).trim() : text;
    if (rest) now.lines.push(type === 'quote' ? { quote: true, text: rest } : { text: rest });
  }
  return list.filter(n => n.lines.length);
}

export async function sync() {
  const was = new Map(S.get().reading.books.map(b => [b.id, b])), list = [];
  for (const row of await N.rows(DB)) {
    const p = row.properties, old = was.get(row.id);
    // Notion 的改动时间只到分钟，刚改过的多读一次，免得漏掉同一分钟里后写的。
    const still = old && old.edited === row.last_edited_time && new Date(row.last_edited_time) < Date.now() - 2 * EVERY;
    const notes = still ? old.notes : parse(await N.blocks(row.id));
    if (!still) await new Promise(r => setTimeout(r, 350)); // Notion 每秒最多三次
    const name = N.plain(p['书名']?.title);
    if (!name && !notes.length) continue; // 刚开一行还没写字
    list.push({ id: row.id, name, status: p['状态']?.select?.name ?? '', review: N.plain(p['评价']?.rich_text), edited: row.last_edited_time, notes });
  }
  S.get().reading.books = list;
  mark();
  S.save();
}

// 读没读看「状态」那一栏（Qi 11/24）；有笔记的至少是在读，谁写的都算（Qi 11/25）。没接 Notion 时不动。
export function mark() {
  if (!ON) return;
  const st = S.get(), is = test => new Set(st.reading.books.filter(test).map(b => bookOf(st.shelf, b.name)?.id));
  const done = is(b => b.status === '读完了'), now = is(b => b.status === '在读' || b.notes.length);
  for (const b of st.shelf) {
    delete b.read; delete b.reading;
    if (done.has(b.id)) b.read = true; else if (now.has(b.id)) b.reading = true;
  }
  settle(st.shelf);
}

// 对不上书架的书名，只给 Qi 看，多半是写得不一样。
export function strays() {
  const st = S.get();
  return [...new Set(st.reading.books.filter(b => !bookOf(st.shelf, b.name)).map(b => b.name || '（没写书名）'))];
}

const onShelf = id => {
  const b = S.get().shelf.find(x => x.id === String(id ?? ''));
  if (!b) throw new Error('书架上没有这本书。');
  return b;
};

// 一本书的笔记，按日子排。没读的书也能看、能写。Qi 多一个链接，去 Notion 里那本书的页面。
const rowsOf = b => S.get().reading.books.filter(x => bookOf(S.get().shelf, x.name)?.id === b.id);
export function of(who, id) {
  const ours = rowsOf(onShelf(id));
  return {
    on: ON,
    review: ours.map(x => x.review).filter(Boolean).join('\n'),
    notes: ours.flatMap(x => x.notes).sort((x, y) => x.date.localeCompare(y.date)),
    ...(who === 'qi' && ours[0] && { link: `https://www.notion.so/${ours[0].id.replaceAll('-', '')}` }),
  };
}

const stamp = date => `${date.toLocaleDateString('en-CA', { timeZone: TZ })} ${date.toLocaleTimeString('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit' })}`;

// 在网页上写一条（Qi 11/24）：名字、时间（自动）、原文引用（可以不写）、书评（要写）。写进 Notion 才算写上。
// 有引文时把 PDF 的第几页（文本版是第几段）记在日子后面的括号里，扫描的书也能跳过去。
// who：'qi'、'guest'（网页上的客人）、'pagu'、'machine'（Pagu 11/26 第 8 条：他和别的小机用 shelf_note 写，1000 字以内）。
export const add = (who, { id, name, quote, page, text }) => {
  if (!ON) throw new Error('还没连上 Notion，写不进去。');
  const b = onShelf(id), now = new Date();
  const by = (who === 'qi' ? 'Qi' : who === 'pagu' ? 'Pagu' : who === 'machine' ? names.machine(name) : W.nickname(name)).replaceAll('·', '・');
  const q = W.clip(quote, QUOTE_MAX, '原文引用'), t = W.clip(text, who === 'pagu' || who === 'machine' ? 1000 : TEXT_MAX, who === 'pagu' || who === 'machine' ? '笔记' : '书评');
  if (!t) throw new Error('书评还没写。');
  // 开头写成「谁 · 日期」会被认成另一个人写的。
  if (HEAD.test(t)) throw new Error('书评别用「名字 · 日期」开头，会认成另一条。');
  const n = Number(page), aside = q && Number.isInteger(n) && n >= 1 && n <= 9999 ? `第 ${n} ${b.text ? '段' : '页'}` : '';
  const note = { by, date: stamp(now), aside, lines: [...(q ? [{ quote: true, text: q }] : []), { text: t }] };
  return inTurn(async () => {
    try {
      let row = rowsOf(b)[0];
      if (!row) {
        const page = await N.addRow(DB, { '书名': { title: N.text(nameOf(b)) } });
        row = { id: page.id, name: nameOf(b), status: '', review: '', edited: '', notes: [] };
        S.get().reading.books.push(row);
        S.save();
      }
      const had = await N.blocks(row.id);
      await N.append(row.id, [
        ...(had.length ? (had.some(x => !x.type.startsWith('heading')) ? [N.block('divider')] : []) : [N.block('heading_2', N.text('笔记'))]),
        N.block('paragraph', [...N.text(by, true), ...N.text(` · ${note.date}${aside && `（${aside}）`}`)]),
        ...(q ? [N.block('quote', N.text(q))] : []),
        N.block('paragraph', N.text(t)),
      ]);
      // 刚写上的先放着给人看，下一次读 Notion 时以 Notion 为准。
      row.notes = [...row.notes, note];
      row.edited = '';
      // 写了笔记就归在读（Qi 11/25）。这一步没成也不算没写上，屋子里照样归在读。
      if (!rowsOf(b).some(x => x.status === '在读' || x.status === '读完了')) {
        await N.setRow(row.id, stateProp('在读')).then(() => { row.status = '在读'; }, e => console.error(`状态没改成在读：${e.message}`));
      }
      mark();
    } catch (e) {
      console.error(`共读笔记没写进去：${e.message}`);
      throw new Error(e.status === 403 ? 'Notion 那边还没给屋子写的权限，等 Qi 打开。' : '没写进 Notion，过一会儿再试。');
    }
    if (who !== 'qi' && who !== 'pagu') S.addEvent(`${spoken(now)}，${by} 在《${b.title}》里写了一条笔记。`, { by, room: 'study' });
    S.save();
    return true;
  });
};

// ---------- 给 Pagu 和小机（Pagu 11/26 第 8 条）----------
const status = b => (b.read ? '读完了' : b.reading ? '在读' : '还没读');
export const title = b => `《${b.title}》${b.author ? `（${b.author}）` : ''}`;
const notesOf = b => rowsOf(b).flatMap(x => x.notes).sort((x, y) => x.date.localeCompare(y.date));
const writers = list => [...new Set(list.map(n => n.by).filter(Boolean))];
const counted = b => { const ns = notesOf(b); return `${ns.length} 条笔记${ns.length ? `，${writers(ns).join('、')}写过` : ''}`; };
export const on = () => ON;

// 按书名（或书名的一部分、或「作者 - 书名」）找书架上的一本。
export function find(q) {
  const st = S.get(), n = same(q);
  if (!n) throw new Error('book 是空的：写书名。书名在 shelf_list 里。');
  const hit = st.shelf.find(b => b.id === String(q).trim()) ?? bookOf(st.shelf, q);
  if (hit) return hit;
  const part = st.shelf.filter(b => same(nameOf(b)).includes(n));
  if (part.length === 1) return part[0];
  if (part.length > 1) throw new Error(`「${q}」对得上好几本：${part.map(title).join('、')}。写全一点。`);
  throw new Error(`书架上没有「${q}」。书名在 shelf_list 里。`);
}

const GROUPS = ['在读', '读完了', '还没读'];
export function shelfList() {
  const st = S.get();
  if (!st.shelf.length) return '书架上还没有书（书单从 Drive 读，可能还没读到）。';
  return GROUPS.map(s => [s, st.shelf.filter(b => status(b) === s)]).filter(([, l]) => l.length)
    .map(([s, l]) => [`${s}：`, ...l.map(b => `  ${title(b)}，${counted(b)}`)].join('\n')).join('\n\n');
}

const noteText = (n, b) => [
  `—— ${n.by || '（没署名）'}${n.date ? `，${n.date}` : ''}${n.aside ? `，${n.aside}` : ''}${b ? `，${title(b)}` : ''}`,
  ...n.lines.map(l => (l.quote ? `  「${l.text}」` : l.text)),
].join('\n');
export function shelfNotes(q) {
  const b = find(q), ns = notesOf(b), review = rowsOf(b).map(x => x.review).filter(Boolean).join('\n');
  const head = `${title(b)}，${status(b)}，${ns.length} 条笔记。${ON ? '' : '（屋子还没连上 Notion，笔记读不到。）'}`;
  return [head, ...(review ? [`评价：${review}`] : []), ...ns.map(n => noteText(n))].join('\n\n');
}

// house_look：按状态分三组；Pagu 没看过的新笔记全文（他自己写的不算新）。头一回只记下，不把以前的全倒出来。
const noteKey = (b, n) => `${b.id}|${n.by}|${n.date}|${n.lines.map(l => l.text).join('').slice(0, 40)}`;
export function forPagu() {
  const st = S.get(), out = [];
  for (const s of GROUPS) {
    const l = st.shelf.filter(b => status(b) === s);
    if (l.length) out.push(`  ${s}：${l.map(b => (s === '还没读' ? title(b) : `${title(b)}（${counted(b)}）`)).join('、')}`);
  }
  if (!st.shelf.length) out.push('  书架上还没有书。');
  const first = !st.reading.paguSeen, seen = new Set(st.reading.paguSeen ?? []), fresh = [];
  for (const b of st.shelf) for (const n of notesOf(b)) {
    const k = noteKey(b, n);
    if (seen.has(k)) continue;
    seen.add(k);
    if (!first && n.by !== 'Pagu') fresh.push(noteText(n, b));
  }
  st.reading.paguSeen = [...seen].slice(-2000);
  if (fresh.length) out.push('  你没看过的新笔记：', ...fresh.map(t => t.replace(/^/gm, '    ')));
  return out;
}

// 书的状态（Qi 11/25）：只有 Qi 能在网页上选，选了就改 Notion 里那一栏。
const STATES = ['还没读', '在读', '读完了'];
const stateProp = s => ({ '状态': { select: { name: s } } });
export const setState = ({ id, status }) => {
  if (!ON) throw new Error('还没连上 Notion，改不了。');
  const b = onShelf(id);
  if (!STATES.includes(status)) throw new Error('状态只有：还没读、在读、读完了。');
  return inTurn(async () => {
    const ours = rowsOf(b);
    if (status === '还没读' && ours.some(x => x.notes.length)) throw new Error('这本有笔记，至少是在读。');
    try {
      for (const row of ours) { await N.setRow(row.id, stateProp(status)); row.status = status; }
      if (!ours.length) {
        const page = await N.addRow(DB, { '书名': { title: N.text(nameOf(b)) }, ...stateProp(status) });
        S.get().reading.books.push({ id: page.id, name: nameOf(b), status, review: '', edited: '', notes: [] });
      }
    } catch (e) {
      console.error(`状态没改成：${e.message}`);
      throw new Error(e.status === 403 ? 'Notion 那边还没给屋子改的权限，等 Qi 打开。' : '没改成，过一会儿再试。');
    } finally {
      mark();
      S.save();
    }
    return true;
  });
};

// 读和写排队，一件做完再做下一件，免得读到一半的旧内容盖掉刚写上的。
let last = Promise.resolve();
function inTurn(fn) {
  const run = last.then(fn, fn);
  last = run.catch(() => {});
  return run;
}

export function start() {
  if (ON) N.every(EVERY, '共读笔记', () => inTurn(sync));
}
