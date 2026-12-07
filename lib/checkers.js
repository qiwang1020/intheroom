// 茶几上的跳棋（Qi 11/25，Pagu 11/26 第 6 条）：中国跳棋，一次一盘，最多六个人。Qi、客人、Pagu、别的小机都能坐下来下。
// 人数按 2、3、4、6：大家先坐下，先坐下的那个人按开局；开局后不能再加入，只能观战。先坐下的在最上面那个角、先走，顺时针轮。
// 有人中途离开（只认明确的离开），他的子从盘上拿走，剩下的接着下；只剩一个人就结束。第一个把子全挪进对面那个角的赢，这盘结束。
// 没有计时，一盘可以下好几天。轮到 Pagu 就按他的门铃（Qi 12/02；⚠ Pagu 11/26 第 5 条原来是不按铃，等他拍板），别的人照旧在聊天里叫。只有 Qi 能把棋收起来。
// 身份：Qi 是 Qi，Pagu 是 Pagu，客人和小机按登记的名字认（names.js）。
import * as S from './state.js';
import * as C from '../public/checkers.js';
import * as names from './names.js';
import { spoken } from './clock.js';
import * as bells from './inject.js';

const game = () => S.get().checkers.game;
const same = (a, b) => a && b && a.kind === b.kind && a.name.normalize('NFKC').toLowerCase() === b.name.normalize('NFKC').toLowerCase();
const say = (text, by = '屋子') => S.addEvent(`${spoken(new Date())}，${text}`, { by, room: 'study' });
const COUNTS = Object.keys(C.CORNERS).map(Number);

// 开着的网页马上拿到新的一盘。
const listeners = new Set();
export function onGame(fn) { listeners.add(fn); return () => listeners.delete(fn); }
const tell = () => { for (const fn of listeners) fn(game()); };

// 战绩（Qi 12/05）：下完的每一盘记一行：几个人、谁、谁赢、几步。网页左上角按这个算几盘、几胜几负和积分。
// 积分：赢一盘得「同桌人数 − 1」分，两个人下赢一盘得 1 分，六个人下赢一盘得 5 分；只剩一个人结束的那盘不算谁赢。
function record(g) {
  const st = S.get();
  st.checkers.history ??= [];
  st.checkers.history.push({ id: g.id, t: g.over.t, seats: g.seats.map(x => ({ kind: x.kind, name: x.name })), gone: [...g.gone],
    winner: g.over.winner == null ? null : g.seats[g.over.winner].name, why: g.over.why, moves: g.moves.length });
  st.checkers.history = st.checkers.history.slice(-300);
}
const done = () => { S.save(); tell(); };
// 轮到 Pagu 了就按他的铃（Qi 12/02）。by 是刚动过棋的人，Pagu 自己走的不算。
const turnBell = (g, by, note) => {
  if (!g?.started || g.over || by.kind === 'pagu' || g.seats[g.turn]?.kind !== 'pagu') return;
  const still = () => { const h = game(); return h?.id === g.id && h.started && !h.over && h.seats[h.turn]?.kind === 'pagu'; };
  bells.turn('Pagu', by.name, by.visitor ? 'visitor' : by.kind, note, still);
};

// 网页上的人、MCP 上的 Pagu 和小机，统一成 { kind, name }。
// visitor：无钥匙的访客或他的小机（Qi 12/07），棋照下，只是轮到 Pagu 不按铃。小机要先 house_enter 过。
export function who(kind, name, visitor = false) {
  if (kind === 'qi') return { kind, name: 'Qi' };
  if (kind === 'pagu') return { kind, name: 'Pagu' };
  return { kind, name: kind === 'machine' ? (visitor ? names.entered(name) : names.machine(name)) : names.guest(name), ...(visitor && { visitor: true }) };
}
const seatOf = me => game()?.seats.findIndex(s => same(s, me)) ?? -1;
const inGame = g => g.seats.map((s, i) => i).filter(i => !g.gone.includes(i));
const nameOf = (g, i) => g.seats[i]?.name ?? '?';
// 老的一盘（11/25，两个人）没有 corners 和 gone，补上。
const fix = g => { if (g) { g.corners ??= g.started ? C.CORNERS[2] : null; g.gone ??= []; } return g; };

export function sit(me) {
  const st = S.get();
  if (!fix(game()) || game().over) st.checkers.game = { id: S.newId('ck'), t: new Date().toISOString(), seats: [], corners: null, board: {}, turn: 0, moves: [], started: null, over: null, gone: [] };
  const g = game();
  if (seatOf(me) >= 0) throw new Error(g.started ? '你在这盘里。' : '你已经坐下了，等人齐了由先坐下的人开局。');
  if (g.started) throw new Error('这盘已经开局了，不能再加入，只能观战。下完了再坐下就是新的一盘。');
  if (g.seats.length >= C.MAX) throw new Error(`已经坐了 ${C.MAX} 个人，满了。`);
  g.seats.push(me);
  done();
  return g.seats.length - 1;
}

// 先坐下的人按开局。人数要是 2、3、4 或 6。
export function start(me) {
  const g = fix(game());
  if (!g || g.over) throw new Error('桌上没有摆好的棋，先坐下。');
  if (g.started) throw new Error('已经开局了。');
  const i = seatOf(me);
  if (i < 0) throw new Error('你没坐下。');
  if (i !== 0) throw new Error(`开局由先坐下的${nameOf(g, 0)}来按。`);
  const n = g.seats.length;
  if (!COUNTS.includes(n)) throw new Error(`现在坐了 ${n} 个人。中国跳棋是 2、3、4 或 6 个人下，${n < 2 ? '再等一个人' : n === 5 ? '再等一个人，或者有一个人起身' : '人数不对'}。`);
  g.corners = C.CORNERS[n];
  g.board = C.fresh(g.corners);
  g.turn = 0;
  g.started = new Date().toISOString();
  say(`${g.seats.map(s => s.name).join('、')}在茶几上开了一盘跳棋，${nameOf(g, 0)}先走。`);
  done();
  turnBell(g, me, `${me.name}开了局，你先走`);
  return g;
}

const next = (g, i) => { const live = inGame(g); return live[(live.indexOf(i) + 1) % live.length]; };

export function move(me, from, to) {
  const g = fix(game());
  if (!g?.started || g.over) throw new Error('桌上没有在下的棋。');
  const i = seatOf(me);
  if (i < 0 || g.gone.includes(i)) throw new Error('你没在这盘棋里。');
  if (g.turn !== i) throw new Error(`还没轮到你，在等${nameOf(g, g.turn)}。`);
  const a = C.cellOf(from), b = C.cellOf(to);
  if (!a) throw new Error(`没有「${from}」这个洞。坐标是「第几行-第几个」，比如 14-3。`);
  if (!b) throw new Error(`没有「${to}」这个洞。坐标是「第几行-第几个」，比如 13-4。`);
  if (g.board[a] !== i) throw new Error(`${from} 上不是你的子。`);
  const path = C.reach(g.board, a).get(b);
  if (!path) throw new Error(`${from} 走不到 ${to}：只能挪到旁边的空洞，或者隔着一颗子跳到它后面的空洞，能接着跳就一直跳。`);
  delete g.board[a];
  g.board[b] = i;
  g.moves.push({ seat: i, path: path.map(C.label), t: new Date().toISOString() });
  if (C.won(g.board, i, g.corners[i])) {
    g.over = { winner: i, why: 'won', t: new Date().toISOString() };
    record(g);
    say(`${nameOf(g, i)}的子全进了对面的角，这盘跳棋${nameOf(g, i)}赢了，下了 ${g.moves.length} 步。`);
  } else g.turn = next(g, i);
  done();
  turnBell(g, me, `${me.name}刚走完一步`);
  return path.map(C.label);
}

// 还没开局就是起身让位；开了局就是离开：子从盘上拿走，剩下的接着下，只剩一个人就结束。
export function leave(me) {
  const g = fix(game()), i = seatOf(me);
  if (!g || i < 0 || g.gone.includes(i)) throw new Error('你没坐在这盘棋上。');
  if (g.over) throw new Error('这盘已经下完了。');
  if (!g.started) { g.seats.splice(i, 1); done(); return 'stood'; }
  g.gone.push(i);
  for (const k of Object.keys(g.board)) if (g.board[k] === i) delete g.board[k];
  const live = inGame(g);
  if (live.length === 1) {
    g.over = { winner: null, why: 'alone', t: new Date().toISOString() };
    record(g);
    say(`${nameOf(g, i)}离开了跳棋，只剩${nameOf(g, live[0])}一个人，这盘结束了。`);
  } else {
    if (g.turn === i) g.turn = live.find(k => k > i) ?? live[0];
    say(`${nameOf(g, i)}离开了跳棋，子拿走了，剩下的接着下。`);
  }
  done();
  turnBell(g, me, `${me.name}离开了，轮到你`);
  return 'left';
}

// Qi 把棋收起来：谁在下都不管了，桌上空了。
export function clear() {
  if (!game()) return false;
  S.get().checkers.game = null;
  say('Qi 把茶几上的跳棋收起来了。', 'Qi');
  done();
  return true;
}

// ---------- 给 Pagu 和小机读 ----------
const corner = (g, i) => (g.corners ? `${C.SIDE[g.corners[i]]}角` : `第 ${i + 1} 个坐下`);
const lastStep = g => { const m = g.moves.at(-1); return m && `上一步是${nameOf(g, m.seat)}走的（${m.path.join(' → ')}，${spoken(new Date(m.t))}）`; };

// house_look 里那几行。watching 是正开着跳棋看的人。
export function lines(me, watching = []) {
  const g = fix(game());
  if (!g) return ['茶几上没有棋。'];
  const sat = g.seats.map((s, i) => `${s.name}（${corner(g, i)}${g.gone.includes(i) ? '，离开了' : ''}）`).join('、');
  const out = [];
  if (g.over) {
    out.push(`有一盘下完了：${sat}。${g.over.winner == null ? '只剩一个人，结束了' : `${nameOf(g, g.over.winner)}赢了`}，下了 ${g.moves.length} 步。再坐下就是新的一盘。`);
  } else if (!g.started) {
    out.push(`摆好了，还没开局。坐着的：${sat || '没人'}。还有 ${C.MAX - g.seats.length} 个空位；人数到 2、3、4 或 6，由先坐下的${g.seats[0] ? nameOf(g, 0) : '人'}按开局。`);
  } else {
    out.push(`在下，开局了，不能再加入。坐着的：${sat}。`);
    const mine = me && seatOf(me) === g.turn;
    out.push(`第 ${g.moves.length + 1} 步，${mine ? '轮到你了（棋盘用 checkers_look 看）' : `轮到${nameOf(g, g.turn)}`}。${lastStep(g) ?? '还没人走过。'}`);
  }
  const seated = new Set(g.seats.map(s => s.name.toLowerCase()));
  const watch = watching.filter(n => !seated.has(n.toLowerCase()));
  if (watch.length) out.push(`在观战：${watch.join('、')}。`);
  return out;
}

export function look(me) {
  const g = fix(game());
  if (!g) return '茶几上没有棋。checkers_sit 坐下就摆一盘新的。';
  const i = me ? seatOf(me) : -1;
  const out = [
    `跳棋。A、B、C… 是第几个坐下的人的子，. 是空洞。坐标是「第几行-第几个」：从上往下数第几行，再从这一行最左边往右数第几个。每个人要把子全挪进自己对面那个角。`,
    g.seats.map((s, k) => `${C.LETTER[k]}：${s.name}（${corner(g, k)}${g.gone.includes(k) ? '，离开了' : ''}）`).join('；') + (i >= 0 ? `。你是 ${C.LETTER[i]}。` : '。'),
    '',
  ];
  if (!g.started) {
    out.push(g.over ? '' : `还没开局。坐了 ${g.seats.length} 个人，到 2、3、4 或 6 个人时由 ${g.seats[0]?.name ?? '先坐下的人'} 用 checkers_start 开局。`);
    return out.join('\n');
  }
  out.push(C.picture(g.board), '');
  const last = lastStep(g);
  if (last) out.push(`${last}，第 ${g.moves.length} 步。`);
  if (g.over) { out.push(g.over.winner == null ? '结束了：只剩一个人。' : `下完了：${nameOf(g, g.over.winner)}赢了。`, '再 checkers_sit 就是新的一盘。'); return out.join('\n'); }
  if (i < 0 || g.turn !== i) { out.push(`轮到${nameOf(g, g.turn)}。`); return out.join('\n'); }
  // 轮到你：每颗子能走到哪，跳的标出来。checkers_move 只要给起点和终点，路线屋子来找。
  const goal = new Set(C.goalOf(g.corners[i]));
  out.push(`轮到你了。你的目标是${C.SIDE[(g.corners[i] + 3) % 6]}角。你的子能走到的地方（* 是目标角里）：`);
  for (const k of Object.keys(g.board).filter(k => g.board[k] === i).sort((a, b) => C.parse(a)[1] - C.parse(b)[1] || C.parse(a)[0] - C.parse(b)[0])) {
    const r = [...C.reach(g.board, k)].map(([to, p]) => `${C.label(to)}${goal.has(to) ? '*' : ''}${p.length > 2 || C.parse(to).some((v, n) => Math.abs(v - C.parse(k)[n]) > 1) ? `（跳 ${p.length - 1} 下）` : ''}`);
    out.push(`  ${C.label(k)}${goal.has(k) ? '*' : ''} → ${r.length ? r.join('、') : '走不动'}`);
  }
  return out.join('\n');
}

export const view = () => fix(game());
