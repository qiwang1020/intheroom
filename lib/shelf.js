// 书单：从 Drive 文件夹的公开列表里读文件名，整理成书名。不用 token，也不调用任何 AI。有人打开一本书，才从 Drive 取那一本。
// 文件夹编号等于链接，所以只放环境变量 SHELF_FOLDER，不进仓库、不给网页；书的编号是哈希，看不出 Drive 的地址。
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import * as S from './state.js';

const FOLDER = process.env.SHELF_FOLDER ?? '';
const EVERY = 6 * 3600e3;
const BOOK = /\.(pdf|epub|mobi|azw3|djvu)$/i;
const TEXT = /\.(txt|md)$/i;
// 书布的颜色（Qi 11/24：书由代码上色）。按入架的先后轮着用，挨着的两本不同色。
const CLOTH = ['#8c2f2b', '#2f5d62', '#c08a2e', '#3c4a7a', '#6b7a3a', '#a8553a', '#5b3a5e', '#2e6b4a', '#d0a98a', '#7a2f4a', '#4a7a9a', '#b5b06a'];

// 还没按「作者 - 书名」起名的文件，在这里写死。键是去掉扩展名的文件名；文件改了名就用不上了。
const KNOWN = {
  'Anti-Oedipus': ['Deleuze & Guattari', 'Anti-Oedipus'],
  'AUTOBIOGRAPHY OF RED': ['Anne Carson', 'Autobiography of Red'],
  'bloom_silver-water': ['Amy Bloom', 'Silver Water'],
  'calvino_italo_le_citta_invisibili': ['Italo Calvino', 'Le città invisibili'],
  'Deleuze&Guattari': ['Andrew Ballantyne', 'Deleuze & Guattari for Architects'],
  'LordoftheFlies': ['William Golding', 'Lord of the Flies'],
  'OW 1.1 01 巴别图书馆 The_library_of_babel 博尔赫斯 中文 EN': ['博尔赫斯', '巴别图书馆'],
  'Salinger-The-Heart-of-a-Broken-Story-OCR': ['J. D. Salinger', 'The Heart of a Broken Story'],
  'Sally-Rooney-At-the-Clinic-OCR': ['Sally Rooney', 'At the Clinic'],
  '光谱 -金草叶': ['金草叶', '光谱'],
  '查拉图斯特拉如是说': ['尼采', '查拉图斯特拉如是说'],
  '眼睛的故事 by 乔治·巴塔耶 (Georges Bataille) 尉光吉 譯 (z-lib.org)': ['乔治·巴塔耶', '眼睛的故事'],
};

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e) => {
  if (e[0] !== '#') return ENTITY[e.toLowerCase()] ?? all;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
});

// 文件名 → 作者和书名。Qi 定的起名规矩（11/24）：作者 - 书名，横线有一边带空格就算；中文名挨着写也算。
// 不合规矩的，去掉网站名、OCR、下划线，整个当书名。
export function tidy(file) {
  const stem = file.replace(BOOK, '').replace(TEXT, '').trim();
  if (Object.hasOwn(KNOWN, stem)) { const [author, title] = KNOWN[stem]; return { title, author }; }
  const name = stem.replace(/[([](z-?lib(rary)?(\.\w+)*|libgen[^)\]]*|annas?-archive[^)\]]*)[)\]]/gi, '')
    .replace(/[-_ ](OCR|text|scan)$/i, '').replace(/[_+]+/g, ' ').replace(/\s+/g, ' ').trim();
  const pair = name.match(/^(.+?)(?: [-–—] ?|[-–—] )(.+)$/) ?? name.match(/^([^-]*[\u4e00-\u9fff])-([\u4e00-\u9fff].*)$/);
  return pair ? { title: pair[2].trim(), author: pair[1].trim() } : { title: name || stem };
}

// 书的编号 → Drive 的文件编号。只在内存里，不写进 state.json，不给网页。
const files = new Map();

// 文本版的名字和书对上：只看字母和数字，书名一样，或者名字以书名结尾（「Sally-Rooney-At-the-Clinic」）。
const bare = t => t.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
function pdfOf(books, t) {
  const n = bare(t.title), same = books.find(b => bare(b.title) === n);
  if (same) return same;
  const tail = books.filter(b => bare(b.title).length >= 6 && n.endsWith(bare(b.title)));
  return tail.length === 1 ? tail[0] : undefined;
}

// 列表页 → [{ id, title, author?, text? }]。子文件夹和不是书的文件跳过。
// 文本版（Qi 11/24）：同一个文件夹里的 Google 文档或 .txt，书名和 PDF 一样就代替 PDF 的内容，书架上还是一本；
// 没有 PDF 的，按「作者 - 书名」起了名的文本版自己算一本。
export function parse(html) {
  const out = [], texts = [];
  for (const m of html.matchAll(/id="entry-([\w-]+)"([\s\S]*?)class="flip-entry-title">([^<]*)</g)) {
    const file = decode(m[3]).trim(), doc = /docs\.google\.com\/document\//.test(m[2]);
    if (!doc && !BOOK.test(file) && !TEXT.test(file)) continue;
    const b = tidy(file), id = createHash('sha256').update(m[1]).digest('hex').slice(0, 10);
    if (doc || TEXT.test(file)) { texts.push({ id, ...b, from: { drive: m[1], doc } }); continue; }
    files.set(id, { drive: m[1], pdf: /\.pdf$/i.test(file) });
    out.push({ id, ...b });
  }
  for (const { from, ...t } of texts) {
    let b = pdfOf(out, t);
    if (!b && t.author) { out.push(b = t); files.set(t.id, {}); }
    if (!b || b.text) continue;
    b.text = true;
    files.get(b.id).text = from;
  }
  return out;
}

// 每本书一个位置，在读的和读过的再给一个颜色，给了就不变；拿掉的书空出来的格子给后来的。
// 12/01 的模型里没有单独起名的书了，以前坐自己位置的那几本（part）也按格子排。
export function settle(books) {
  const taken = new Set(books.map(b => b.slot));
  let slot = 0, n = books.filter(b => b.color).length;
  // 上色的先挑，排在前面。
  const dyed = b => b.read || b.reading;
  for (const b of [...books.filter(dyed), ...books.filter(b => !dyed(b))]) {
    delete b.part;
    if (b.slot == null) {
      while (taken.has(slot)) slot++;
      taken.add(b.slot = slot);
    }
    if (dyed(b)) b.color ??= CLOTH[n++ % CLOTH.length];
  }
}

// 新列表并进旧的：书名跟着文件名走，读没读、位置、颜色留着。文件夹里拿掉的，读过的和在读的留下，没读的撤掉。
export function merge(old, list) {
  const was = new Map(old.map(b => [b.id, b])), now = new Set(list.map(b => b.id));
  const keep = ({ read, reading, slot, color } = {}) => ({ ...(read && { read }), ...(reading && { reading }), ...(slot != null && { slot }), ...(color && { color }) });
  const books = [...list.map(b => ({ ...keep(was.get(b.id)), ...b })), ...old.filter(b => (b.read || b.reading) && !now.has(b.id))];
  settle(books);
  return books;
}

// 一本 PDF 给浏览器。Drive 每取一次要等好几秒，所以头一次打开时整本取回来放在 DATA_DIR/books，以后从盘上给。
const BOOKS = path.resolve(process.env.DATA_DIR ?? './data', 'books');
const FRESH = 30 * 24 * 3600e3, TOO_BIG = 200 * 2 ** 20;
const fetching = new Map();

async function fetchBook(id, drive, to) {
  const up = await fetch(`https://drive.usercontent.google.com/download?id=${drive}&export=download&confirm=t`, { signal: AbortSignal.timeout(5 * 60e3) });
  // 超了次数、收回了共享的时候，Drive 给的是网页不是文件。
  if (!up.ok || /text\/html/.test(up.headers.get('content-type') ?? '')) throw new Error(`Drive 回了 ${up.status}`);
  let size = 0;
  const cap = new Transform({ transform(chunk, _, done) { size += chunk.length; done(size > TOO_BIG ? new Error('这本太大了') : null, chunk); } });
  fs.mkdirSync(BOOKS, { recursive: true });
  const part = `${to}.part`;
  try {
    await pipeline(Readable.fromWeb(up.body), cap, fs.createWriteStream(part));
    fs.renameSync(part, to);
  } finally { fs.rmSync(part, { force: true }); }
}

export async function give(id, res) {
  const f = files.get(String(id ?? ''));
  if (!f) return res.status(404).json({ error: '这本书现在取不到，过一会儿再来。' });
  if (!f.pdf) return res.status(415).json({ error: '这本不是 PDF，网页上打不开。' });
  const to = path.join(BOOKS, `${id}.pdf`), old = fs.statSync(to, { throwIfNoEntry: false });
  if (!old || Date.now() - old.mtimeMs > FRESH) {
    if (!fetching.has(id)) fetching.set(id, fetchBook(id, f.drive, to).finally(() => fetching.delete(id)));
    try { await fetching.get(id); } catch (e) {
      console.error(`书没取到：${e.message}`);
      if (!old) return res.status(502).json({ error: '书没取到，过一会儿再试。' });
    }
  }
  res.sendFile(to, { dotfiles: 'allow', headers: { 'content-type': 'application/pdf', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' } }, () => {});
}

// 文本版给浏览器。Qi 会改错字，所以只在内存里留十分钟。
const texts = new Map();
const TEXT_MAX = 4 * 2 ** 20;
function words(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch {}
  // 老的记事本存的：中文的是 GBK，西文的是 1252。
  const zh = new TextDecoder('gb18030').decode(buf);
  return (zh.match(/\p{Script=Han}/gu)?.length ?? 0) > zh.length * 0.2 ? zh : new TextDecoder('windows-1252').decode(buf);
}
async function fetchText({ drive, doc }) {
  const up = await fetch(doc ? `https://docs.google.com/document/d/${drive}/export?format=txt` : `https://drive.usercontent.google.com/download?id=${drive}&export=download&confirm=t`, { signal: AbortSignal.timeout(60e3) });
  if (!up.ok || /text\/html/.test(up.headers.get('content-type') ?? '')) throw new Error(`Drive 回了 ${up.status}`);
  const buf = Buffer.from(await up.arrayBuffer());
  if (buf.length > TEXT_MAX) throw new Error('这本太大了');
  return words(buf).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
}
export async function giveText(id, res) {
  const f = files.get(String(id ?? ''))?.text;
  if (!f) return res.status(404).json({ error: '这本书现在取不到，过一会儿再来。' });
  let had = texts.get(f.drive);
  if (!had || Date.now() - had.at > 10 * 60e3) {
    try { texts.set(f.drive, had = { at: Date.now(), text: await fetchText(f) }); } catch (e) {
      console.error(`文本版没取到：${e.message}`);
      if (!had) return res.status(502).json({ error: '书没取到，过一会儿再试。' });
    }
  }
  res.set({ 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).send(had.text);
}

// 书单变了以后，哪本读了要重新对一遍（notes.js）。
let after = () => {};

export async function sync() {
  const res = await fetch(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(FOLDER)}#list`, { signal: AbortSignal.timeout(15e3) });
  if (!res.ok) throw new Error(`Drive 回了 ${res.status}`);
  const list = parse(await res.text());
  const st = S.get();
  // 一本都没读到，多半是文件夹不公开了或者页面改了版，不拿空的盖掉现有的。
  if (!list.length) throw new Error('列表里一本书都没有');
  st.shelf = merge(st.shelf, list);
  after();
  S.save();
}

export function start(then) {
  after = then ?? after;
  settle(S.get().shelf);
  if (!FOLDER) return;
  // 读不到就用上一次的，过一会儿再试。
  const run = () => sync().then(() => EVERY, e => { console.error(`书单没读到：${e.message}`); return 30 * 60e3; })
    .then(ms => setTimeout(run, ms).unref());
  run();
}

// ---------- 给 Pagu 和小机读正文（Pagu 11/26 第 8 条 shelf_read）----------
// 分段给：文本版按段（和网页上的「第几段」一样数），PDF 按页（和「第几页」一样）。一段四千字上下，带下一段从哪开始。
// PDF 的字从 PDF 自己的文字层取，扫描没识别过的书没有字。取出来的放内存里半小时。
const CHUNK = 4000;
const pagesOf = new Map();
async function pdfPages(id, f) {
  const had = pagesOf.get(id);
  if (had && Date.now() - had.at < 30 * 60e3) return had.pages;
  const to = path.join(BOOKS, `${id}.pdf`);
  if (!fs.existsSync(to)) {
    if (!fetching.has(id)) fetching.set(id, fetchBook(id, f.drive, to).finally(() => fetching.delete(id)));
    await fetching.get(id);
  }
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(to)), useSystemFonts: false, isEvalSupported: false, verbosity: 0 }).promise;
  const pages = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const c = await (await doc.getPage(i)).getTextContent();
      pages.push(c.items.map(x => x.str + (x.hasEOL ? '\n' : '')).join('').replace(/[ \t]+\n/g, '\n').trim());
    }
  } finally { doc.destroy(); }
  pagesOf.set(id, { at: Date.now(), pages });
  return pages;
}
async function paragraphs(f) {
  let had = texts.get(f.drive);
  if (!had || Date.now() - had.at > 10 * 60e3) texts.set(f.drive, had = { at: Date.now(), text: await fetchText(f) });
  return had.text.split('\n').map(s => s.trim()).filter(Boolean);
}

export async function read(book, from) {
  const f = files.get(book.id);
  if (!f) throw new Error('这本书现在取不到（书单还没从 Drive 读到），过一会儿再试。');
  const text = !!f.text, unit = text ? '段' : '页';
  let units;
  try { units = text ? await paragraphs(f.text) : f.pdf ? await pdfPages(book.id, f) : null; } catch (e) {
    console.error(`正文没取到：${e.message}`);
    throw new Error('书没取到，过一会儿再试。');
  }
  if (!units) throw new Error('这本不是 PDF 也没有文本版，读不了正文。');
  const start = Math.max(1, Math.floor(Number(from ?? 1)) || 1);
  if (start > units.length) throw new Error(`这本一共 ${units.length} ${unit}，没有第 ${start} ${unit}。`);
  const out = [];
  let i = start - 1, size = 0;
  while (i < units.length && (out.length === 0 || size + units[i].length <= CHUNK)) {
    out.push(text ? units[i] : `〔第 ${i + 1} 页〕\n${units[i] || '（这一页没有字）'}`);
    size += units[i].length;
    i++;
  }
  const blank = !text && units.every(u => !u);
  return { unit, total: units.length, start, end: i, next: i < units.length ? i + 1 : null, text: out.join('\n\n'), blank };
}
