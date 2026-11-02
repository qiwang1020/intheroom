// 局面：一个人能直接打开看懂的 state.json。所有写入都走这里。
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = process.env.DATA_DIR ?? path.resolve('data');
const FILE = path.join(DATA_DIR, 'state.json');
const SEED = path.resolve('seed/state.json');
const MAX_EVENTS = 300;

// 格距：一间 300 室内 + 30 墙。单位厘米。
export const PITCH = 330;
const DIRS = { east: [1, 0], north: [0, 1], west: [-1, 0], south: [0, -1] };

let state;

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

export function findRoom(ref) {
  if (!ref) return null;
  const s = String(ref).trim();
  return Object.values(state.rooms).find(r => r.id === s || r.name === s) ?? null;
}

const slug = s => s.toLowerCase().replace(/[^a-z0-9一-鿿]+/g, '-').replace(/^-|-$/g, '') || 'x';

export function newId(prefix, name, taken) {
  let id = `${prefix}-${slug(name)}`.slice(0, 40);
  for (let i = 2; taken(id); i++) id = `${prefix}-${slug(name)}-${i}`.slice(0, 44);
  return id;
}

// 下一块地基长在哪：先从现有房间的门往外长，门外被占了，再找任何房间或地基的空邻格。
export function nextCell() {
  const occupied = new Set([
    ...Object.values(state.rooms).map(r => r.cell.join(',')),
    ...Object.values(state.plans).filter(p => p.status === 'open').map(p => p.cell.join(',')),
  ]);
  const free = c => !occupied.has(c.join(','));
  const rooms = Object.values(state.rooms);
  for (const r of rooms) {
    const d = DIRS[r.door];
    if (!d) continue;
    const c = [r.cell[0] + d[0], r.cell[1] + d[1]];
    if (free(c)) return { cell: c, door: r.door };
  }
  const anchors = [...rooms.map(r => r.cell), ...Object.values(state.plans).filter(p => p.status === 'open').map(p => p.cell)];
  for (const a of anchors) for (const [dir, d] of Object.entries(DIRS)) {
    const c = [a[0] + d[0], a[1] + d[1]];
    if (free(c)) return { cell: c, door: dir };
  }
  return { cell: [occupied.size, 0], door: 'east' };
}

// 给访客看的局面：私密房间只留一个名字，状态、家具、事件都不给。
export function view({ full }) {
  const privateIds = new Set(Object.values(state.rooms).filter(r => r.private).map(r => r.id));
  const rooms = {};
  for (const r of Object.values(state.rooms)) {
    rooms[r.id] = full || !r.private ? r : { id: r.id, name: r.name, cell: r.cell, door: r.door, private: true, locked: true, model: r.model };
  }
  return {
    house: state.house,
    rooms,
    plans: state.plans,
    weather: state.weather,
    events: full ? state.events : state.events.filter(e => !privateIds.has(e.room)),
  };
}
