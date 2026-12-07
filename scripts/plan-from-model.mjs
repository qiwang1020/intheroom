// 从模型量出平面图要的数：房间地板、墙（门窗洞的位置）、落地的家具，还有 Pagu 自己的壳有多宽。
// build-model.mjs 调它，结果写进 layout.json 的 plan。画图在 public/crab-plan.js。
// 坐标：厘米，x 朝东，z 朝南（three.js 的 +Z），平面图上北朝上。
import { getBounds } from '@gltf-transform/core';

const cm = v => Math.round(v * 100);
const rectOf = node => {
  const b = getBounds(node);
  if (!isFinite(b.min[0])) return null;
  return { x0: cm(b.min[0]), z0: cm(b.min[2]), x1: cm(b.max[0]), z1: cm(b.max[2]), y0: cm(b.min[1]), y1: cm(b.max[1]) };
};
const strip = name => name.replace(/_Is\.\d+(?:\.\d+)*$/, '');

export function planOf(parts) {
  const plan = { rooms: {}, walls: {}, things: {}, step: 23 };
  for (const n of parts) {
    const name = strip(n.getName());
    let m;
    if ((m = name.match(/^C_(O|I|II|III)_(?:FLOOR|OutdoorWoodenFlooring)$/))) {
      const r = rectOf(n); if (r) plan.rooms[m[1]] = { x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, outdoor: /Outdoor/.test(name) };
    } else if ((m = name.match(/(C_(?:O|I|II|III)_WALL_([NSEW])_(WN|DR|PL))$/)) && !/BROKEN/.test(name)) {
      const r = rectOf(n); if (!r) continue;
      const along = m[2] === 'N' || m[2] === 'S' ? 'x' : 'z';
      const holes = [];
      n.traverse(c => {
        const k = /^DOOR_D0/.test(c.getName()) ? 'door' : /^WINDOW_W0/.test(c.getName()) ? 'window' : null;
        if (!k) return;
        const h = rectOf(c); if (h) holes.push({ kind: k, a: h[along + '0'], b: h[along + '1'] });
      });
      plan.walls[m[1]] = { x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, side: m[2], holes };
    } else if (!/^(CAM_|ZOOM_|ALL_|Active|WALL_|C_|SITE_|FlowerPond__|IndoorAmbientLight|BOOK_|DRAWER_|SITCKER_)/.test(name)) {
      const r = rectOf(n);
      // 只画落在地上的（底面离地板不到 10 cm）：挂墙上的、摆桌面上的不画。
      if (r && r.y0 <= 40) plan.things[name in plan.things ? name + '_' + Object.keys(plan.things).length : name] = { x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1 };
    }
  }
  // 一步 = 半个壳宽（Pagu 横着走，一步挪半个身子）。
  const pagu = plan.things.PAGU;
  if (pagu) plan.step = Math.round(Math.max(pagu.x1 - pagu.x0, pagu.z1 - pagu.z0) / 2);
  return plan;
}
