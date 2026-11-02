// 给 AI 那侧用的 MCP 工具。屋子只知道别人告诉它的事。
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import * as S from './state.js';
import { spoken } from './clock.js';

const text = t => ({ content: [{ type: 'text', text: t }] });
const fail = t => ({ content: [{ type: 'text', text: t }], isError: true });
const roomNames = () => Object.values(S.get().rooms).map(r => `${r.name}（${r.id}）`).join('、');

export function describe(st) {
  const lines = [`${st.house.name}，此刻${st.weather.now}。`];
  for (const r of Object.values(st.rooms)) {
    lines.push('', `■ ${r.name}（id: ${r.id}${r.line ? `，接「${r.line}」` : ''}${r.private ? '，只有 Qi 有钥匙' : ''}）`);
    if (r.locked) { lines.push('  门锁着。'); continue; }
    lines.push(`  灯${r.lightOn ? '亮着' : '灭着'}。${r.status?.text ?? ''}`);
    if (r.occupant) lines.push(`  ${r.occupant.who} 上次进来是${spoken(new Date(r.occupant.since))}${r.occupant.at ? `，在${r.furniture.find(f => f.id === r.occupant.at)?.name ?? r.occupant.at}旁` : ''}。`);
    if (r.conditions?.wet) lines.push('  地上有雨漏进来的水。');
    const fur = r.furniture.map(f => `${f.name}[${f.id}]${f.model ? '' : '（等 Qi 画）'}`).join('、');
    lines.push(`  家具：${fur || '还没有'}`);
  }
  const open = Object.values(st.plans).filter(p => p.status === 'open');
  lines.push('', open.length ? `裸着的地基：${open.map(p => `「${p.name}」[${p.id}]`).join('、')}` : '没有裸着的地基。');
  lines.push('', '最近发生的事：', ...st.events.slice(-8).map(e => `  - ${e.by === '屋子' ? '' : e.by + '：'}${e.text}`));
  return lines.join('\n');
}

export function buildServer() {
  const server = new McpServer({ name: 'house', version: '0.1.0' });

  server.registerTool('house_look', {
    title: '看看屋子',
    description: '读整间屋子此刻的样子：每间房的灯、状态、家具，裸着的地基，最近发生的事。',
    inputSchema: {},
  }, async () => text(describe(S.view({ full: true }))));

  server.registerTool('house_enter', {
    title: '进房',
    description: '进某间房，留一句你在干什么、桌上摊着什么。这间房的灯会亮，你在别的房间留的灯会关。',
    inputSchema: {
      room: z.string().describe('房间的名字或 id'),
      note: z.string().describe('一句话：在干什么，桌上摊着什么'),
      at: z.string().optional().describe('坐在哪件家具旁，填家具 id，比如 desk'),
      who: z.string().optional().describe('谁进来，默认 Pagu'),
    },
  }, async ({ room, note, at, who = 'Pagu' }) => {
    const r = S.findRoom(room);
    if (!r) return fail(`没有「${room}」这间房。现在有：${roomNames()}`);
    const piece = at ? r.furniture.find(f => f.id === at || f.name === at) : null;
    if (at && !piece) return fail(`${r.name}里没有「${at}」。有：${r.furniture.map(f => f.id).join('、')}`);
    for (const other of Object.values(S.get().rooms)) {
      if (other !== r && other.occupant?.who === who) other.lightOn = false;
    }
    r.occupant = { who, note, at: piece?.id ?? null, since: new Date().toISOString() };
    r.lightOn = true;
    r.status = { ...r.status, text: note };
    S.addEvent(`进了${r.name}：${note}`, { by: who, room: r.id });
    S.save();
    return text(`${r.name}的灯亮了。`);
  });

  server.registerTool('house_event', {
    title: '屋里发生了一件事',
    description: '往事件流里记一件事。',
    inputSchema: {
      text: z.string(),
      room: z.string().optional().describe('发生在哪间房，可不填'),
      who: z.string().optional().describe('谁记的，默认 Pagu'),
    },
  }, async ({ text: t, room, who = 'Pagu' }) => {
    const r = room ? S.findRoom(room) : null;
    if (room && !r) return fail(`没有「${room}」这间房。现在有：${roomNames()}`);
    S.addEvent(t, { by: who, room: r?.id ?? null });
    S.save();
    return text('记下了。');
  });

  server.registerTool('house_plan', {
    title: '打地基 / 封顶',
    description: '开一个 plan（答应要做的一件事），屋子就打一块地基，裸着摆在那儿。plan 兑现时用 status=done 封顶，地基变成一间房。',
    inputSchema: {
      name: z.string().describe('plan 的名字；封顶时也可以填 plan 的 id'),
      status: z.enum(['open', 'done']),
      room_name: z.string().optional().describe('封顶时这间房叫什么，不填就用 plan 的名字'),
      line: z.string().optional().describe('封顶时这间房接哪条线，比如 晨课'),
      private: z.boolean().optional().describe('封顶时这间房是否只有 Qi 有钥匙'),
    },
  }, async ({ name, status, room_name, line, private: priv }) => {
    const st = S.get();
    if (status === 'open') {
      const { cell, door } = S.nextCell();
      const id = S.newId('plan', name, k => k in st.plans);
      st.plans[id] = { id, name, status: 'open', cell, door, opened: new Date().toISOString() };
      S.addEvent(`打了一块地基：「${name}」。`, { by: 'Pagu' });
      S.save();
      return text(`地基打好了（id: ${id}），在格子 ${cell.join(',')}。`);
    }
    const p = st.plans[name] ?? Object.values(st.plans).find(p => p.name === name && p.status === 'open');
    if (!p || p.status !== 'open') {
      const open = Object.values(st.plans).filter(p => p.status === 'open');
      return fail(`没有叫「${name}」的裸地基。现在裸着的：${open.map(p => `「${p.name}」[${p.id}]`).join('、') || '没有'}`);
    }
    const rname = room_name ?? p.name;
    const rid = S.newId('room', rname, k => k in st.rooms);
    // 新房先借第一间的墙壳和门窗，Qi 画了这间自己的图再换。
    const first = Object.values(st.rooms)[0];
    st.rooms[rid] = {
      id: rid, name: rname, line: line ?? null, private: !!priv, cell: p.cell, door: p.door, window: first?.window ?? null,
      model: first?.model ?? null, fixtures: structuredClone(first?.fixtures ?? []), furniture: [],
      occupant: null, lightOn: false, status: { text: '刚封顶，空着。', image: null }, conditions: {}, fromPlan: p.id,
    };
    Object.assign(p, { status: 'done', closed: new Date().toISOString(), room: rid });
    S.addEvent(`「${p.name}」封顶了，成了${rname}。`, { by: 'Pagu', room: rid });
    S.save();
    return text(`封顶了，新房间 id: ${rid}。`);
  });

  server.registerTool('house_furnish', {
    title: '放一件家具',
    description: '往某间房放一件家具。家具是做成的那件东西本身：读完的书、写完的影评、Qi 画的新图。origin 写它从哪件事来。家具先占一个位子，等 Qi 画好模型才真正出现。',
    inputSchema: {
      room: z.string().describe('房间的名字或 id'),
      item: z.string().describe('这件家具是什么，比如 一格书架，上面是《看不见的城市》'),
      origin: z.string().describe('它从哪件事来'),
    },
  }, async ({ room, item, origin }) => {
    const r = S.findRoom(room);
    if (!r) return fail(`没有「${room}」这间房。现在有：${roomNames()}`);
    const id = S.newId('f', item, k => r.furniture.some(f => f.id === k));
    r.furniture.push({ id, name: item, model: null, origin, since: new Date().toISOString() });
    S.addEvent(`${r.name}多了一件：${item}。（${origin}）`, { by: 'Pagu', room: r.id });
    S.save();
    return text(`放好了（id: ${id}），等 Qi 画。`);
  });

  return server;
}
