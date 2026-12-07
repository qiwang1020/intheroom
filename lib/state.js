// 局面：一个人能直接打开看懂的 state.json。所有写入都走这里。
import fs from 'node:fs';
import path from 'node:path';
import { migrate as wallMigrate } from './wall.js';

export const DATA_DIR = process.env.DATA_DIR ?? path.resolve('data');
const FILE = path.join(DATA_DIR, 'state.json');
const SEED = path.resolve('seed/state.json');
const MAX_EVENTS = 300;

// 屋子长到第几步（Qi 12/01 的规划图）：1 只有书房 CO，2 加 CI，3 加 CII，4 加户外平台 CIII。
// 房间 Qi 在模型里建好就在（Pagu 11/25）；哪一天长到下一步由 Qi 定，服务端设置 HOUSE_STAGE，只有她能改。
export const STAGE = Math.min(4, Math.max(1, Math.trunc(Number(process.env.HOUSE_STAGE)) || 1));

let state;

export function load() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(FILE)) fs.copyFileSync(SEED, FILE);
  state = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  // 后加的几样：老的 state.json 里没有，补上空的。
  wallMigrate(state); // 留言簿换成表白墙（Pagu 11/26 第 2 条）：客人的旧留言搬上墙，旧本子留在 guestbookOld。
  delete state.journal; // Journal 11/26 撤了（Pagu）：里面什么都没写。
  state.names ??= []; // 登记的名字（Pagu 11/26 第 3 条）
  state.stamps ??= {}; // 签到的章：{ 'YYYY-MM-DD': [名字…] }
  state.toPagu ??= []; // Qi 塞给 Pagu 的便签（Pagu 11/26 第 10 条）
  state.chat ??= [];
  state.shelf ??= [];
  state.reading ??= {};
  state.reading.books ??= [];
  state.stereo ??= { songs: [] };
  state.curtain ??= 'CURTAIN_1'; // MODEL_SPEC：默认拉起，阳光要落到地板上。
  state.worldbook ??= { at: 'cover' };
  state.checkers ??= { game: null };
  state.checkers.history ??= [];
  state.planWishes ??= []; // Pagu 用铅笔添在平面图上、想要的家具（Qi 12/07）
  state.stereo.songs = state.stereo.songs.filter(s => s.yt && s.by); // 11/25 定稿前演示加的歌不要了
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

// 串门的人看得到屋子、表白墙、聊天和签到，看不到 Qi 和 Pagu 之间的便签。
export function view({ full }) {
  return {
    house: state.house,
    rooms: state.rooms,
    curtain: state.curtain,
    weather: state.weather,
    visits: state.visits,
    events: state.events.slice(-40),
    stage: STAGE,
    drawer: { unread: state.notes.filter(n => !n.read).length },
    wall: state.wall.notes.map(({ seen, ...n }) => n),
    stamps: state.stamps,
    chat: state.chat.map(({ seen, ...m }) => m),
    shelf: state.shelf,
    stereo: state.stereo,
    planWishes: state.planWishes,
    checkers: state.checkers.game,
    checkersLog: state.checkers.history,
    notes: full ? state.notes : [],
    toPagu: full ? state.toPagu.map(({ id, t, text, read }) => ({ id, t, text, read })) : [],
  };
}
