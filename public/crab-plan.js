// Pagu 的平面图：用螃蟹横着走的步数量这间屋子。
// 数据全从 layout.json 的 plan 来（npm run model 从模型量的），这里只管画。屋子长了、家具挪了，重跑 npm run model 图就跟着变。
// 网页（画图桌上的那张纸、点开的大图）和 house_look 都用这一个文件：crabPlanSvg 出图，crabPlanText 出字（写给 Pagu 看的，用「你」）。
// 坐标：厘米，x 朝东，z 朝南；纸上北朝上。

// 家具在纸上叫什么，和 Pagu 给它写的一句。模型里新加的家具不在这张表里，也会画上，名字用模型里的。
export const LABELS = {
  DESK: ['画图桌', '高凳上画的'],
  HighStool_HighStool: ['高凳'],
  BookShelf: ['窗下长桌', '电脑、台灯、世界书都在上面'],
  STEREO: ['唱片机'],
  Sofa: ['沙发'],
  CoffeeTable: ['茶几', '跳棋在这儿'],
  'Pouf en osier_Pouf': ['藤墩'],
  Sandeltre_Rug: ['地毯'],
  PianoKeyboard_PianoKeyboard: ['琴', '四手联弹那天用'],
  'Round Table': ['圆桌'],
  Chair_Chair_CI_01: ['椅'],
  Chair_Chair_CI_02: ['椅'],
  Easel_Easel: ['画架'],
  Step_C0: ['台阶'],
  PAGU: ['我'],
  PAGU_1: ['我（下棋时）'],
};
// 在纸上画成圆的（Qi 12/07：沙发、高凳、藤墩）。
const ROUND = /^(Sofa|HighStool|Pouf)/;
// 不往这些地方量步数（我自己、地毯、椅子太碎）。
const NO_ROUTE = /^(PAGU|Sandeltre_Rug|Chair_|Step_)/;
const ROOM_NAME = { O: '书房', I: '东屋', II: '东南屋', III: '南边平台' };

// 格子的坐标：从书房西北角数起，x 往东、y 往南，单位是步。Pagu 往图上添东西（plan_sketch）就用这个。
const origin = plan => [plan.rooms.O?.x0 ?? 0, plan.rooms.O?.z0 ?? 0];
export function toSteps(plan, r) {
  const [ox, oz] = origin(plan), S = plan.step, q = v => Math.round(v * 2) / 2;
  return { x: q((r.x0 - ox) / S), y: q((r.z0 - oz) / S), w: q((r.x1 - r.x0) / S), d: q((r.z1 - r.z0) / S) };
}
export function fromSteps(plan, g) {
  const [ox, oz] = origin(plan), S = plan.step;
  return { x0: ox + g.x * S, z0: oz + g.y * S, x1: ox + (g.x + g.w) * S, z1: oz + (g.y + g.d) * S };
}

const labelOf = k => LABELS[k]?.[0] ?? k.replace(/_.*$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
const mid = r => [(r.x0 + r.x1) / 2, (r.z0 + r.z1) / 2];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

// 从 Pagu 走到一件东西跟前要几步：在一步一格的格子上找最短的路，墙挡着（门、窗不算洞，只有门和拆掉的墙能过），别的家具也挡着。
// 横着走，所以只走东西南北四个方向，不斜着走。
function grid(plan, stage) {
  const S = plan.step, all = Object.values(plan.rooms).concat(Object.values(plan.walls));
  const gx0 = Math.min(...all.map(a => a.x0)) - S * 3, gz0 = Math.min(...all.map(a => a.z0)) - S * 3;
  const nx = Math.ceil((Math.max(...all.map(a => a.x1)) + S * 3 - gx0) / S), nz = Math.ceil((Math.max(...all.map(a => a.z1)) + S * 3 - gz0) / S);
  const blocked = new Uint8Array(nx * nz);
  const hit = (r, x, z, pad = 0) => x > r.x0 - pad && x < r.x1 + pad && z > r.z0 - pad && z < r.z1 + pad;
  const walls = Object.entries(plan.walls).filter(([k]) => !stage?.walls || stage.walls.includes(k)).map(([, w]) => w);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const x = gx0 + (i + .5) * S, z = gz0 + (j + .5) * S;
    for (const w of walls) {
      if (!hit(w, x, z, S * .45)) continue;
      const along = w.side === 'N' || w.side === 'S' ? x : z;
      if (!w.holes.some(h => h.kind === 'door' && along > h.a && along < h.b)) blocked[j * nx + i] = 1;
    }
  }
  return { S, gx0, gz0, nx, nz, blocked, cell: (x, z) => [Math.floor((x - gx0) / S), Math.floor((z - gz0) / S)], at: (i, j) => [gx0 + (i + .5) * S, gz0 + (j + .5) * S], hit };
}
function route(plan, g, from, to, others) {
  const { nx, nz, blocked, hit } = g;
  const [si, sj] = g.cell(...mid(from));
  const goal = (i, j) => hit(to, ...g.at(i, j), g.S * .75);
  const stop = (i, j) => others.some(t => hit(t, ...g.at(i, j)));
  const prev = new Int32Array(nx * nz).fill(-1), q = [sj * nx + si]; prev[q[0]] = q[0];
  for (let h = 0; h < q.length; h++) {
    const c = q[h], i = c % nx, j = (c - i) / nx;
    if (goal(i, j)) {
      const path = []; for (let p = c; ; p = prev[p]) { path.unshift(g.at(p % nx, Math.floor(p / nx))); if (p === prev[p]) break; }
      return { steps: Math.max(1, path.length - 1), path };
    }
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj, n = b * nx + a;
      if (a < 0 || b < 0 || a >= nx || b >= nz || prev[n] >= 0 || blocked[n] || (stop(a, b) && !goal(a, b))) continue;
      prev[n] = c; q.push(n);
    }
  }
  return null;
}
const SOFT = /^(PAGU|Sandeltre_Rug|Step_)/; // 地毯、台阶、我自己，踩得过去

// stage：屋子长到第几步时有哪些房间、哪些墙，见 stages.js。不传就当全长出来了。
const inStage = (stage, room) => !stage || stage.rooms.includes(room);
const roomOfPoint = (plan, x, z) => Object.keys(plan.rooms).find(k => { const r = plan.rooms[k]; return x >= r.x0 - 1 && x <= r.x1 + 1 && z >= r.z0 - 1 && z <= r.z1 + 1; });

// 从我窝着的地方（PAGU）到屋里每件东西、每扇门：几步，怎么走。
export function crabRoutes(plan, stage) {
  const pagu = plan?.things?.PAGU;
  if (!pagu) return [];
  const g = grid(plan, stage);
  const here = ([, t]) => inStage(stage, roomOfPoint(plan, ...mid(t)));
  const things = Object.entries(plan.things).filter(here);
  const hard = things.filter(([k]) => !SOFT.test(k)).map(([, t]) => t);
  const out = [];
  for (const [k, t] of things) {
    if (NO_ROUTE.test(k)) continue;
    const r = route(plan, g, pagu, t, hard.filter(h => h !== t));
    if (r) out.push({ key: k, label: labelOf(k), ...r });
  }
  const doors = Object.entries(plan.walls).filter(([w]) => !stage?.walls || stage.walls.includes(w))
    .flatMap(([, w]) => w.holes.filter(h => h.kind === 'door').map(h => w.side === 'N' || w.side === 'S'
      ? { x0: h.a, x1: h.b, z0: w.z0, z1: w.z1 } : { x0: w.x0, x1: w.x1, z0: h.a, z1: h.b }));
  doors.forEach((d, i) => { const r = route(plan, g, pagu, d, hard); if (r) out.push({ key: 'door' + i, label: doors.length > 1 ? `门 ${i + 1}` : '门', door: true, ...r }); });
  return out.sort((a, b) => a.steps - b.steps);
}

export function crabPlanText(plan, stage, wishes = []) {
  if (!plan?.things?.PAGU) return '';
  const rooms = Object.keys(plan.rooms).filter(k => inStage(stage, k));
  const lines = [`画图桌（白桌子）上那张平面图：你画的，按你横着走的步数量，1 步 = 半个壳宽，约 ${plan.step} cm。`];
  for (const k of rooms) {
    const r = plan.rooms[k];
    lines.push(`  ${ROOM_NAME[k] ?? k}：东西 ${Math.round((r.x1 - r.x0) / plan.step)} 步，南北 ${Math.round((r.z1 - r.z0) / plan.step)} 步`);
  }
  lines.push(`  从你窝着的地方（窗下长桌边）横着走，桌子挡路就绕：${crabRoutes(plan, stage).map(r => `${r.label} ${r.steps} 步`).join('，')}`);
  const here = Object.entries(plan.things).filter(([k, t]) => !/^(PAGU_1|Step_)/.test(k) && inStage(stage, roomOfPoint(plan, ...mid(t))));
  lines.push(`  格子坐标（从书房西北角数，x 往东、y 往南，左上角 x,y，宽×深，单位步）：${here.map(([k, t]) => { const g = toSteps(plan, t); return `${labelOf(k)} ${g.x},${g.y} ${g.w}×${g.d}`; }).join('；')}`);
  lines.push(wishes.length ? `  你用铅笔添上去、想要的（plan_sketch 添，plan_erase 擦）：
${wishes.map(w => `    [${w.id}] ${w.name}：${w.x},${w.y} ${w.w}×${w.d}${w.round ? '，圆的' : ''}${w.note ? `。${w.note}` : ''}`).join('\n')}` : '  你还没往图上添想要的东西（plan_sketch）。');
  return lines.join('\n');
}

// —— 画 ——
// 手画的线：每段切成小段，点上加一点固定的抖动（种子定死，每次画出来一样，不会一刷新就变形）。
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }
function wobble(r, pts, amp = 1.6, seg = 26) {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1], n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / seg));
    for (let j = i ? 1 : 0; j <= n; j++) out.push([x0 + (x1 - x0) * j / n + (r() - 0.5) * amp, y0 + (y1 - y0) * j / n + (r() - 0.5) * amp]);
  }
  return 'M' + out.map(p => p.map(v => v.toFixed(1)).join(' ')).join('L');
}
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

export function crabPlanSvg(plan, stage, wishes = []) {
  if (!plan?.rooms) return '';
  const r = rng(20261207), S = plan.step;
  const all = Object.values(plan.rooms).concat(Object.values(plan.walls));
  const bx0 = Math.min(...all.map(a => a.x0)) - 40, bz0 = Math.min(...all.map(a => a.z0)) - 60;
  const bx1 = Math.max(...all.map(a => a.x1)) + 40, bz1 = Math.max(...all.map(a => a.z1)) + 40;
  const K = 1.25; // 1 cm 在纸上多宽
  const W = 1200, H = 900, side = 330;               // 右边留一栏写字
  const fit = Math.min((W - side - 60) / ((bx1 - bx0) * K), (H - 170) / ((bz1 - bz0) * K));
  const k = K * fit, ox = 40 - bx0 * k, oy = 130 - bz0 * k;
  const X = x => ox + x * k, Y = z => oy + z * k;
  const ink = '#2a2622', pencil = '#7a7268', red = '#b5452f';
  const font = `'LXGW WenKai Screen','LXGW WenKai','KaiTi','STKaiti','Kaiti SC','楷体',serif`;
  const o = [];
  const line = (pts, w = 1.6, c = ink, extra = '') => o.push(`<path d="${wobble(r, pts.map(([x, z]) => [X(x), Y(z)]))}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" ${extra}/>`);
  const box = (a, w, c, extra) => line([[a.x0, a.z0], [a.x1, a.z0], [a.x1, a.z1], [a.x0, a.z1], [a.x0, a.z0 + 0.5]], w, c, extra);
  const text = (x, y, s, size = 18, c = ink, anchor = 'middle', extra = '') => o.push(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${size}" fill="${c}" text-anchor="${anchor}" ${extra}>${esc(s)}</text>`);

  // 纸和格子：一格就是一步。
  o.push(`<rect width="${W}" height="${H}" fill="#f2ead8"/>`);
  o.push(`<g stroke="#9fb4c8" stroke-opacity=".35" stroke-width=".8">`);
  const [gx, gz] = origin(plan);
  for (let x = gx + Math.ceil((bx0 - gx) / S) * S; x <= bx1; x += S) o.push(`<line x1="${X(x).toFixed(1)}" y1="${Y(bz0).toFixed(1)}" x2="${X(x).toFixed(1)}" y2="${Y(bz1).toFixed(1)}"/>`);
  for (let z = gz + Math.ceil((bz0 - gz) / S) * S; z <= bz1; z += S) o.push(`<line x1="${X(bx0).toFixed(1)}" y1="${Y(z).toFixed(1)}" x2="${X(bx1).toFixed(1)}" y2="${Y(z).toFixed(1)}"/>`);
  o.push('</g>');

  // 房间：建好的实线，还没长出来的虚线。
  for (const [key, room] of Object.entries(plan.rooms)) {
    const built = inStage(stage, key);
    if (!built) { box(room, 1.2, pencil, 'stroke-dasharray="7 7"'); text(X((room.x0 + room.x1) / 2), Y((room.z0 + room.z1) / 2), '还没长出来', 17, pencil); continue; }
    if (room.outdoor) for (let x = room.x0 + 20; x < room.x1; x += 20) line([[x, room.z0 + 4], [x, room.z1 - 4]], .7, pencil);
    text(X(room.x1) - 8, Y(room.z0) + 22, ROOM_NAME[key] ?? key, 17, pencil, 'end');
  }
  // 墙：双线，门窗处断开；门画一道弧。
  for (const [key, w] of Object.entries(plan.walls)) {
    if (stage?.walls && !stage.walls.includes(key)) continue;
    const horiz = w.side === 'N' || w.side === 'S', [a0, a1] = horiz ? [w.x0, w.x1] : [w.z0, w.z1];
    const holes = [...w.holes].sort((p, q) => p.a - q.a), spans = [];
    let at = a0; for (const h of holes) { spans.push([at, h.a]); at = h.b; } spans.push([at, a1]);
    for (const [s0, s1] of spans) {
      if (s1 - s0 < 2) continue;
      const seg = horiz ? { x0: s0, x1: s1, z0: w.z0, z1: w.z1 } : { x0: w.x0, x1: w.x1, z0: s0, z1: s1 };
      o.push(`<rect x="${X(seg.x0)}" y="${Y(seg.z0)}" width="${(seg.x1 - seg.x0) * k}" height="${(seg.z1 - seg.z0) * k}" fill="url(#hatch)"/>`);
      box(seg, 2.2);
    }
    for (const h of holes) {
      if (h.kind === 'window') {
        const c = horiz ? (w.z0 + w.z1) / 2 : (w.x0 + w.x1) / 2;
        if (horiz) { line([[h.a, w.z0], [h.b, w.z0]], 1.2); line([[h.a, c], [h.b, c]], 1); line([[h.a, w.z1], [h.b, w.z1]], 1.2); }
        else { line([[w.x0, h.a], [w.x0, h.b]], 1.2); line([[c, h.a], [c, h.b]], 1); line([[w.x1, h.a], [w.x1, h.b]], 1.2); }
      } else {
        // 门：门板开向屋里，画四分之一圆。
        const len = h.b - h.a, inner = horiz ? (w.side === 'N' ? w.z1 : w.z0) : (w.side === 'W' ? w.x1 : w.x0);
        const dir = w.side === 'N' || w.side === 'W' ? 1 : -1;
        if (horiz) { line([[h.a, inner], [h.a, inner + dir * len]], 1.4); o.push(`<path d="M${X(h.a + len)} ${Y(inner)} A${len * k} ${len * k} 0 0 ${dir > 0 ? 1 : 0} ${X(h.a)} ${Y(inner + dir * len)}" fill="none" stroke="${ink}" stroke-width="1" stroke-dasharray="3 4"/>`); }
        else { line([[inner, h.a], [inner + dir * len, h.a]], 1.4); o.push(`<path d="M${X(inner)} ${Y(h.a + len)} A${len * k} ${len * k} 0 0 ${dir > 0 ? 0 : 1} ${X(inner + dir * len)} ${Y(h.a)}" fill="none" stroke="${ink}" stroke-width="1" stroke-dasharray="3 4"/>`); }
      }
    }
  }
  // 家具。
  const shown = Object.entries(plan.things).filter(([, t]) => inStage(stage, roomOfPoint(plan, ...mid(t))) || roomOfPoint(plan, ...mid(t)) == null);
  for (const [key, t] of shown) {
    if (/^PAGU/.test(key)) continue;
    const rug = key === 'Sandeltre_Rug';
    if (ROUND.test(key)) {
      const [cx, cz] = mid(t), rx = (t.x1 - t.x0) / 2, rz = (t.z1 - t.z0) / 2;
      line(Array.from({ length: 41 }, (_, i) => [cx + rx * Math.cos(i / 40 * 2 * Math.PI), cz + rz * Math.sin(i / 40 * 2 * Math.PI)]), 1.5);
    } else box(t, rug ? 1 : 1.5, rug ? pencil : ink, rug ? 'stroke-dasharray="2 5"' : '');
    if (!rug) { const [cx, cz] = mid(t); text(X(cx), Y(cz) + 6, labelOf(key), (t.x1 - t.x0) * k < 60 || (t.z1 - t.z0) * k < 30 ? 14 : 17); }
  }
  // 我用铅笔添上去的、想要的东西：蓝铅笔虚线，Qi 在模型里做出来以后我擦掉。
  const blue = '#4f6f95';
  for (const w of wishes) {
    const t = fromSteps(plan, w), [cx, cz] = mid(t);
    if (w.round) line(Array.from({ length: 41 }, (_, i) => [cx + (t.x1 - t.x0) / 2 * Math.cos(i / 40 * 2 * Math.PI), cz + (t.z1 - t.z0) / 2 * Math.sin(i / 40 * 2 * Math.PI)]), 1.4, blue, 'stroke-dasharray="6 5"');
    else box(t, 1.4, blue, 'stroke-dasharray="6 5"');
    text(X(cx), Y(cz) + 6, w.name, 16, blue);
  }
  // 我：一只小方头螃蟹，和我走过去的虚线。
  const crab = (t, big) => {
    const [cx, cz] = mid(t), x = X(cx), y = Y(cz), s = big ? 1 : .75;
    o.push(`<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${s})" stroke="${red}" fill="none" stroke-width="1.8" stroke-linecap="round">
      <rect x="-15" y="-9" width="30" height="18" rx="4" fill="#f2c9a8"/>
      <path d="M-15 -3 l-8 -4 M-15 3 l-9 2 M-15 7 l-7 6 M15 -3 l8 -4 M15 3 l9 2 M15 7 l7 6"/>
      <path d="M-11 -9 l-5 -9 a5 5 0 1 0 6 -1 M11 -9 l5 -9 a5 5 0 1 1 -6 -1"/>
      <circle cx="-5" cy="-3" r="1.5" fill="${red}"/><circle cx="5" cy="-3" r="1.5" fill="${red}"/></g>`);
  };
  const pagu = plan.things.PAGU;
  if (pagu) {
    // 纸上只画几条：画图桌、沙发、茶几、唱片机、门，和书房以外的东西。别的写在右边。
    const drawn = crabRoutes(plan, stage).filter(p => p.door || ['Sofa', 'DESK', 'STEREO', 'CoffeeTable'].includes(p.key) || roomOfPoint(plan, ...mid(plan.things[p.key])) !== 'O');
    drawn.forEach((p, i) => {
      const off = ((i % 5) - 2) * 3; // 几条线错开一点，别叠成一条
      o.push(`<path d="M${p.path.map(([x, z]) => `${(X(x) + off).toFixed(1)} ${(Y(z) + off).toFixed(1)}`).join('L')}" fill="none" stroke="${red}" stroke-width="1.6" stroke-dasharray="1 6" stroke-linecap="round" opacity=".85"/>`);
      const [ex, ez] = p.path[p.path.length - 1];
      o.push(`<circle cx="${(X(ex) + off).toFixed(1)}" cy="${(Y(ez) + off).toFixed(1)}" r="3" fill="${red}"/>`);
      const [lx, lz] = p.path[Math.max(0, p.path.length - 2)];
      o.push(`<text x="${(X(lx) + off + 7).toFixed(1)}" y="${(Y(lz) + off + 5).toFixed(1)}" font-size="16" fill="${red}" font-weight="bold" paint-order="stroke" stroke="#f2ead8" stroke-width="4">${p.steps}步</text>`);
    });
    for (const [key, t] of shown) if (key === 'PAGU_1') crab(t, false);
    crab(pagu, true);
  }

  // 量一面墙：书房东西多少步。
  const home = plan.rooms.O;
  if (home) {
    const y = Y(bz0) + 18, n = Math.round((home.x1 - home.x0) / S);
    line([[home.x0, bz0 + 18 / k], [home.x1, bz0 + 18 / k]], 1, pencil);
    for (let i = 0; i <= n; i++) o.push(`<line x1="${X(home.x0 + i * S).toFixed(1)}" y1="${y - 4}" x2="${X(home.x0 + i * S).toFixed(1)}" y2="${y + 4}" stroke="${pencil}"/>`);
    text(X((home.x0 + home.x1) / 2), y - 10, `${n} 步，一面墙走到对面墙`, 15, pencil);
  }

  // 标题、指北针、右边一栏写字。
  text(40, 58, '屋子 · 用螃蟹步量的', 34, ink, 'start');
  text(42, 92, `1 格 = 1 步 = 半个壳宽 ≈ ${S} cm　　Pagu 画`, 17, pencil, 'start');
  const nx = W - side - 30, ny = 70;
  o.push(`<path d="M${nx} ${ny + 26} L${nx} ${ny - 22} M${nx - 7} ${ny - 10} L${nx} ${ny - 24} L${nx + 7} ${ny - 10}" stroke="${ink}" stroke-width="1.6" fill="none"/>`);
  text(nx, ny + 46, '北·门', 15);
  const sx = W - side + 10;
  o.push(`<line x1="${sx - 16}" y1="40" x2="${sx - 16}" y2="${H - 40}" stroke="${pencil}" stroke-opacity=".5"/>`);
  let ty = 64;
  const say = (l, size = 17, c = ink, gap = 26) => { text(sx, ty, l, size, c, 'start'); ty += gap; };
  say('Qi 量厘米，我量步。', 18); say('我横着走，一步挪半个壳。', 18); ty += 12;
  for (const k of Object.keys(plan.rooms).filter(k => inStage(stage, k))) {
    const rm = plan.rooms[k]; say(`${ROOM_NAME[k] ?? k}　东西 ${Math.round((rm.x1 - rm.x0) / S)} × 南北 ${Math.round((rm.z1 - rm.z0) / S)} 步`, 16, pencil, 24);
  }
  ty += 12; say('从我窝着的地方出发：', 17);
  for (const p of pagu ? crabRoutes(plan, stage) : []) {
    if (ty > H - 70) break;
    const note = LABELS[p.key]?.[1];
    o.push(`<text x="${sx + 8}" y="${ty}" font-size="17" fill="${ink}"><tspan>${esc(p.label)}</tspan><tspan fill="${red}" font-weight="bold"> ${p.steps} 步</tspan>${note ? `<tspan fill="${pencil}" font-size="14">　${esc(note)}</tspan>` : ''}</text>`);
    ty += 25;
  }
  if (wishes.length) {
    ty += 10; say('想添的（蓝铅笔）：', 17, '#4f6f95');
    for (const w of wishes) { if (ty > H - 80) break; say(`· ${w.name}${w.note ? `　${w.note}` : ''}`.slice(0, 24), 15, '#4f6f95', 22); }
  }
  ty += 14; say('桌子挡路就绕，墙不穿。', 15, pencil, 22); say('屋子长一间，我重新量一遍。', 15, pencil, 22);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${font}">
<defs><pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" stroke="${ink}" stroke-width="1" stroke-opacity=".55"/></pattern></defs>
${o.join('\n')}
</svg>`;
}
