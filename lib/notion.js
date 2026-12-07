// 读写 Notion，token 只在服务端（RD_2 第 2 条）。写有两处：共读笔记（往一本书的页面后面添字，表里没有的书添一行，改一本书的「状态」），
// 和世界书（Qi 12/05：只有 Qi 在屋里改一个条目的「描述」或「发生了什么」）。别的不改、不删。
const TOKEN = process.env.NOTION_TOKEN?.trim() ?? '';
const API = process.env.NOTION_API ?? 'https://api.notion.com';

export const ready = db => !!(TOKEN && db);

async function call(path, body, method = body ? 'POST' : 'GET') {
  const res = await fetch(`${API}/v1/${path}`, {
    method,
    headers: { authorization: `Bearer ${TOKEN}`, 'notion-version': '2022-06-28', ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(20e3),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(`Notion 回了 ${res.status} ${out.code ?? ''}`), { status: res.status });
  return out;
}

// 一个库的所有行。
export async function rows(db) {
  const list = [];
  for (let cursor; ;) {
    const page = await call(`databases/${db}/query`, { page_size: 100, ...(cursor && { start_cursor: cursor }) });
    list.push(...page.results);
    if (!page.has_more) return list;
    cursor = page.next_cursor;
  }
}

export const plain = rich => (rich ?? []).map(r => r.plain_text).join('').trim();

// 一行的页面里写的字，一块一项：{ type, text }。图片和表格没有字，也不要页面里的子页面；缩进在引文里的字也算引文。
export async function blocks(id, inside = '', depth = 0) {
  const out = [];
  for (let cursor; ;) {
    const page = await call(`blocks/${id}/children?page_size=100${cursor ? `&start_cursor=${cursor}` : ''}`);
    for (const b of page.results) {
      const text = plain(b[b.type]?.rich_text);
      if (text || b.type === 'divider') out.push({ type: inside || b.type, text: (b.type.endsWith('list_item') ? '· ' : '') + text });
      if (b.has_children && depth < 2 && !b.type.startsWith('child_')) out.push(...await blocks(b.id, inside || (b.type === 'quote' ? 'quote' : ''), depth + 1));
    }
    if (!page.has_more) return out;
    cursor = page.next_cursor;
  }
}

// 一段字写成 Notion 要的样子。一截最多 2000 字，长的切开。
export const text = (s, bold = false) => (s.match(/[\s\S]{1,2000}/gu) ?? []).map(content => ({ type: 'text', text: { content }, ...(bold && { annotations: { bold } }) }));
export const block = (type, rich) => ({ object: 'block', type, [type]: rich ? { rich_text: rich } : {} });
export const append = (id, children) => call(`blocks/${id}/children`, { children }, 'PATCH');
export const getRow = id => call(`pages/${id}`);
// 世界书删条目（Qi 12/07）：只是移进 Notion 的回收站（archived），在 Notion 里能找回来。
export const trashRow = id => call(`pages/${id}`, { archived: true }, 'PATCH');
export const setRow = (id, properties) => call(`pages/${id}`, { properties }, 'PATCH');
export const addRow = (db, properties) => call('pages', { parent: { database_id: db }, properties });

// 隔一阵读一次，读不到就留着上一次的。
export function every(ms, what, fn) {
  const run = () => fn().catch(e => console.error(`${what}没读到：${e.message}`)).then(() => setTimeout(run, ms).unref());
  run();
}
