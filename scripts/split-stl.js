// 把 Qi 的整间 STL 拆成墙壳 + 一件件家具，三角形原样照搬，不改几何。
// 用法：node scripts/split-stl.js <输入.stl> <输出目录>
import fs from 'node:fs';
import path from 'node:path';

const [src, outDir] = process.argv.slice(2);
const txt = fs.readFileSync(src, 'utf8');

const facets = [];
for (const m of txt.matchAll(/facet normal\s+(\S+)\s+(\S+)\s+(\S+)\s+outer loop([\s\S]*?)endloop/g)) {
  const vs = [...m[4].matchAll(/vertex\s+(\S+)\s+(\S+)\s+(\S+)/g)].map(v => v.slice(1, 4).map(Number));
  facets.push({ n: m.slice(1, 4).map(Number), v: vs });
}

const key = p => p.map(c => c.toFixed(3)).join(',');
const inside = p => p.every(c => c > 0.5 && c < 299.5);

function components(list, pick) {
  const par = new Map();
  const find = a => { while (par.has(a) && par.get(a) !== a) a = par.get(a); if (!par.has(a)) par.set(a, a); return a; };
  for (const f of list) {
    const ks = pick(f).map(key);
    for (const k of ks.slice(1)) par.set(find(k), find(ks[0]));
  }
  const groups = new Map();
  for (const f of list) {
    const r = find(key(pick(f)[0]));
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r).push(f);
  }
  return [...groups.values()];
}

function bbox(fs_) {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const f of fs_) for (const p of f.v) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); }
  return { min: lo, max: hi };
}

// 第一遍：按共享顶点分组。最大的一组是墙壳，里面还焊着几件家具。
let groups = components(facets, f => f.v).sort((a, b) => b.length - a.length);
const shell = groups.shift();
// 第二遍：墙壳里，只用落在室内的顶点去连，把焊在墙上的家具拆出来。
const welded = shell.filter(f => f.v.some(inside));
const bare = shell.filter(f => !f.v.some(inside));
groups = groups.concat(components(welded, f => f.v.filter(inside)));

// 按包围盒中心认家具。名字是猜的，Qi 改这张表就行。
const NAMES = [
  { id: 'window',    name: '西窗',   test: c => c[0] < 0 },
  { id: 'door',      name: '东门',   test: c => c[0] > 300 },
  { id: 'frame',     name: '画框',   test: c => c[1] < 5 && c[2] > 50 },
  { id: 'bench',     name: '长凳',   test: c => c[1] < 30 && c[2] < 30 },
  { id: 'bookshelf', name: '书架',   test: c => c[0] < 30 && c[1] < 90 },
  { id: 'desk',      name: '窗下书桌', test: c => c[0] < 75 && c[1] > 90 && c[1] < 210 },
  { id: 'chair',     name: '椅子',   test: c => c[0] > 70 && c[0] < 120 && c[1] > 140 && c[1] < 190 },
  { id: 'bed',       name: '床',     test: c => c[1] > 210 },
];

const pieces = new Map([['shell', { id: 'shell', name: '墙壳', facets: bare }]]);
for (const g of groups) {
  const b = bbox(g);
  const c = b.min.map((lo, i) => (lo + b.max[i]) / 2);
  const hit = NAMES.find(n => n.test(c)) ?? { id: `piece-${pieces.size}`, name: '未认出' };
  if (!pieces.has(hit.id)) pieces.set(hit.id, { id: hit.id, name: hit.name, facets: [] });
  pieces.get(hit.id).facets.push(...g);
}

fs.mkdirSync(outDir, { recursive: true });
const report = [];
for (const p of pieces.values()) {
  const body = p.facets.map(f =>
    `facet normal ${f.n.join(' ')}\n outer loop\n${f.v.map(v => `  vertex ${v.join(' ')}`).join('\n')}\n endloop\nendfacet`).join('\n');
  fs.writeFileSync(path.join(outDir, `${p.id}.stl`), `solid ${p.id}\n${body}\nendsolid ${p.id}\n`);
  const b = bbox(p.facets);
  report.push({ id: p.id, name: p.name, triangles: p.facets.length, min: b.min, max: b.max });
}
console.log(JSON.stringify(report, null, 1));
