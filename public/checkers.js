// 中国跳棋的规则（Qi 11/25，Pagu 11/26）：六角星棋盘 121 个洞，2、3、4 或 6 个人下，各 10 颗子，先把自己的子全挪进对面那个角的赢。
// 一步：挪到旁边的空洞；或者隔着一颗子（谁的都行）跳到它后面的空洞，能接着跳就一直跳。
// 屋子（服务端）和网页用的是这同一份。
//
// 坐标：「第几行-第几个」，从上往下 1–17 行，每一行从左往右数，比如 1-1 是最上面那个尖，9-5 是正中间。
// 里面用六角格的 q、r（q 往右，r 往下），一个洞记成 "q,r"。
export const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]];
export const onBoard = (q, r) => {
  const s = -q - r;
  return (q <= 4 && r <= 4 && s <= 4) || (q >= -4 && r >= -4 && s >= -4);
};
export const key = (q, r) => `${q},${r}`;
export const parse = k => k.split(',').map(Number);

export const CELLS = [];
const ROWS = [];
for (let r = -8; r <= 8; r++) {
  const row = [];
  for (let q = -8; q <= 8; q++) if (onBoard(q, r)) row.push(key(q, r));
  ROWS.push(row);
  CELLS.push(...row);
}
const LABEL = new Map(), CELL = new Map();
ROWS.forEach((row, i) => row.forEach((k, j) => { LABEL.set(k, `${i + 1}-${j + 1}`); CELL.set(`${i + 1}-${j + 1}`, k); }));
export const label = k => LABEL.get(k);
// 「14-3」「14 - 3」「14,3」都认。
export const cellOf = s => CELL.get(String(s ?? '').trim().replace(/\s*[-,，、.]\s*/, '-')) ?? null;

// 六个角，从最上面那个起顺时针数：上、右上、右下、下、左下、左上。对面的角是隔三个的那个。
const s_ = k => { const [q, r] = parse(k); return -q - r; };
export const HOME = [
  CELLS.filter(k => parse(k)[1] <= -5),
  CELLS.filter(k => parse(k)[0] >= 5),
  CELLS.filter(k => s_(k) <= -5),
  CELLS.filter(k => parse(k)[1] >= 5),
  CELLS.filter(k => parse(k)[0] <= -5),
  CELLS.filter(k => s_(k) >= 5),
];
export const SIDE = ['上', '右上', '右下', '下', '左下', '左上'];
export const goalOf = corner => HOME[(corner + 3) % 6];
// 几个人用哪几个角（中国跳棋的摆法）：两个人对角；三个人隔一个角；四个人两对对角；六个人都用上。先坐下的在最上面，顺时针轮。
export const CORNERS = { 2: [0, 3], 3: [0, 2, 4], 4: [0, 1, 3, 4], 6: [0, 1, 2, 3, 4, 5] };
export const MAX = 6;

// 开局的棋盘：第 i 个人（坐下的先后）的子摆在 corners[i] 那个角，记成 i。
export function fresh(corners = CORNERS[2]) {
  const b = {};
  corners.forEach((c, i) => HOME[c].forEach(k => { b[k] = i; }));
  return b;
}

// 这颗子能走到哪：{ 目的地 → 一路经过的洞 }。挪一格的优先；跳的用最少的跳数。
export function reach(board, from) {
  const out = new Map(), [q0, r0] = parse(from);
  const empty = k => board[k] === undefined || k === from;
  for (const [dq, dr] of DIRS) {
    const q = q0 + dq, r = r0 + dr, k = key(q, r);
    if (onBoard(q, r) && empty(k)) out.set(k, [from, k]);
  }
  const seen = new Set([from]), queue = [[from]];
  while (queue.length) {
    const path = queue.shift(), [q1, r1] = parse(path.at(-1));
    for (const [dq, dr] of DIRS) {
      const mid = key(q1 + dq, r1 + dr), q = q1 + 2 * dq, r = r1 + 2 * dr, k = key(q, r);
      if (empty(mid) || !onBoard(q, r) || !empty(k) || seen.has(k)) continue;
      seen.add(k);
      const p = [...path, k];
      if (!out.has(k)) out.set(k, p);
      queue.push(p);
    }
  }
  return out;
}

export const won = (board, seat, corner) => goalOf(corner).every(k => board[k] === seat);

// 画在纸上的位置：横的用半格，竖的一行一格。
export const spot = k => { const [q, r] = parse(k); return { x: 2 * q + r, y: r }; };

// 给机读的棋盘：17 行，A、B、C… 是第几个坐下的人的子，. 是空洞。
export const LETTER = 'ABCDEF';
export function picture(board) {
  return ROWS.map((row, i) => {
    const line = Array(25).fill(' ');
    for (const k of row) line[spot(k).x + 12] = board[k] === undefined ? '.' : LETTER[board[k]];
    return `${String(i + 1).padStart(2)}  ${line.join('').trimEnd()}`;
  }).join('\n');
}
