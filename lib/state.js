// 局面：一个人能直接打开看懂的 state.json。所有写入都走这里。
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = process.env.DATA_DIR ?? path.resolve('data');
const FILE = path.join(DATA_DIR, 'state.json');
const SEED = path.resolve('seed/state.json');
const LAYOUT = path.resolve('public/models/layout.json');
const MAX_EVENTS = 300;

const NEIGHBOURS = [[1, 0], [0, -1], [-1, 0], [0, 1]];
// 哪些土跟着显示：MODEL_SPEC「地块与基座」。4 格以后还没定义，先停在最大的一档。
const SOIL = { 1: 8, 2: 11, 3: 15 };

let state;
export const layout = JSON.parse(fs.readFileSync(LAYOUT, 'utf8'));

export function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(FILE)) fs.copyFileSync(SEED, FILE);
  state = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  return state;
}

export function get() {
  return state ?? load();
}

// 先写临时文件再改名，进程中途死了也不会留下半个 JSON。
export function save() {
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(tmp, FILE);
}

export function addEvent(text, { by = '屋子', room = null, at = new Date() } = {}) {
  const ev = { t: at.toISOString(), by, room, text };
  state.events.push(ev);
  if (state.events.length > MAX_EVENTS) state.events.splice(0, state.events.length - MAX_EVENTS);
  return ev;
}

export const newId = prefix => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function findRoom(ref) {
  const s = String(ref ?? '').trim();
  return Object.values(state.rooms).find(r => r.id === s || r.name === s) ?? null;
}

// 地上的一块块：房间、地基、废墟。放弃的地基也算一格，土不收回。
export function plots() {
  const rooms = Object.values(state.rooms).map(r => ({ id: r.foundation, cell: r.cell, state: 'room', name: r.name }));
  const open = Object.values(state.agenda.plans).filter(p => p.cell && p.status !== 'built')
    .map(p => ({ id: p.foundation, cell: p.cell, state: p.status === 'abandoned' ? 'ruin' : 'foundation', name: p.name }));
  return [...rooms, ...open];
}

// 下一块地基：先按 Qi 的编号；模型里的用完了，找和现有格子共边的空格，不在门前。
export function nextPlot() {
  const taken = plots();
  const used = new Set(taken.map(p => p.cell.join(',')));
  for (const [id, cell] of Object.entries(layout.foundations)) {
    if (!used.has(cell.join(','))) return { foundation: id, cell };
  }
  const doors = new Set(Object.values(state.rooms).map(r => [r.cell[0], r.cell[1] + 1].join(',')));
  for (const { cell } of taken) {
    for (const [di, dj] of NEIGHBOURS) {
      const c = [cell[0] + di, cell[1] + dj], k = c.join(',');
      if (!used.has(k) && !doors.has(k)) return { foundation: null, cell: c };
    }
  }
  throw new Error('找不到能打地基的空格。');
}

export const soilCount = n => (SOIL[Math.min(n, 3)] ?? 15) + 1;

// 串门的人看得到屋子和 AGENDA，看不到 Qi 和 Pagu 之间的便签、留言。
export function view({ full }) {
  const ps = plots();
  return {
    house: state.house,
    rooms: state.rooms,
    curtain: state.curtain,
    weather: state.weather,
    visits: state.visits,
    agenda: state.agenda,
    events: state.events.slice(-40),
    ground: { plots: ps, soil: soilCount(ps.length) },
    drawer: { unread: state.notes.filter(n => !n.read).length },
    notes: full ? state.notes : [],
    messages: full ? state.messages : [],
  };
}
