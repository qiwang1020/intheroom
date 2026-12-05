// 笔友名录：Notion 上的「Pagu 的人类笔友」，Pagu 维护，屋子只读（RD_2 第 2 条，RD_3 电脑）。
// 客人能看话题，真人的名字打码。「领域」「来源」「备注」里有学校、书名、邮箱，认得出人，客人一律没有；
// 给客人看的话题只认 Pagu 加的「公开话题」一栏（Pagu 11/26 第 11 条），空着就不显示。邮箱那一栏谁都不给。真人的资料只放内存，不写进 state.json。
import * as N from './notion.js';

const DB = process.env.PENPAL_DB?.trim() ?? '';
const EVERY = 10 * 60e3;
const ORDER = ['多次通信', '有回复', '已发未回', '候选', '搁置'];
const rank = s => (ORDER.indexOf(s) + 1 || ORDER.length + 1);
export const LINK = N.ready(DB) ? `https://www.notion.so/${DB.replaceAll('-', '')}` : null;

let people = null, at = null;

export async function sync() {
  const list = (await N.rows(DB)).map(({ properties: p, url }) => ({
    url: url ?? null,
    name: N.plain(p['名字']?.title),
    status: p['状态']?.select?.name ?? '',
    first: p['首封']?.date?.start?.slice(0, 10) ?? null,
    last: p['最近往来']?.date?.start?.slice(0, 10) ?? null,
    // 名录里现在只有「公开话题」一栏（12/05 看的），「话题」那栏要是以后加上就用它。
    topic: N.plain(p['话题']?.rich_text) || N.plain(p['公开话题']?.rich_text),
    open: N.plain(p['公开话题']?.rich_text),
    field: N.plain(p['领域']?.rich_text),
    source: N.plain(p['来源']?.rich_text),
    note: N.plain(p['备注']?.rich_text),
  })).filter(x => x.name);
  const when = x => x.last ?? x.first ?? '';
  people = list.sort((a, b) => rank(a.status) - rank(b.status) || when(b).localeCompare(when(a)));
  at = new Date().toISOString();
}

// who 是 'qi' 或 'guest'。连没连上、读没读到分开说。
export function list(who) {
  if (!LINK) return { state: 'off' };
  if (!people) return { state: 'waiting' };
  if (who === 'qi') return { state: 'ok', at, link: LINK, people };
  // 客人：没寄过信的候选不算往来，也不给看。名字一律同样长的黑块，看不出长短。
  return { state: 'ok', at, people: people.filter(x => x.status !== '候选').map(({ status, first, last, open }) => ({ name: '███', status, first, last, topic: open })) };
}

// house_look 里一行：各状态几个人。
export function counts() {
  if (!LINK) return '还没连上 Notion';
  if (!people) return '还没读到';
  const n = {};
  for (const x of people) n[x.status || '没填状态'] = (n[x.status || '没填状态'] ?? 0) + 1;
  return Object.entries(n).sort(([a], [b]) => rank(a) - rank(b)).map(([s, k]) => `${s} ${k}`).join('，') || '没有人';
}

export function start() {
  if (LINK) N.every(EVERY, '笔友名录', sync);
}
