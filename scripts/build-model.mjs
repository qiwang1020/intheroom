// npm run model：把 art/room.glb 变成网页用的 public/models/room.glb，同时生成 layout.json。
// 每次 Qi 给新模型，放到 art/room.glb 重跑这一个命令就行。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const SRC = 'art/room.glb', OUT = 'public/models/room.glb', LAYOUT = 'public/models/layout.json';
const TMP = ['_a', '_b', '_c'].map(n => `public/models/${n}.glb`);
const PITCH = 3.3; // 轴线 330 cm

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(SRC);

// 导出器的占位值：SketchUp 里没启用金属度，GLB 就写 0.5。见 MODEL_SPEC「材质」。
let placeholders = 0;
for (const m of doc.getRoot().listMaterials()) {
  if (m.getMetallicFactor() === 0.5 && !m.getMetallicRoughnessTexture()) { m.setMetallicFactor(0); placeholders++; }
}

// 一层层往下剥，到零件那一层。
const scene = doc.getRoot().listScenes()[0];
let parts = scene.listChildren();
while (parts.length === 1) parts = parts[0].listChildren();

const cellOf = node => {
  const { min, max } = getBounds(node);
  // glTF：x 朝东，z 朝南。
  return [Math.round((min[0] + max[0]) / 2 / PITCH), Math.round(-(min[2] + max[2]) / 2 / PITCH)];
};
const collect = prefix => Object.fromEntries(parts.filter(n => n.getName().startsWith(prefix))
  .map(n => [n.getName().slice(prefix.length), cellOf(n)]).sort(([a], [b]) => a.localeCompare(b)));
const hasMesh = node => !!node.getMesh() || node.listChildren().some(hasMesh);

const layout = {
  source: SRC,
  pitch: PITCH,
  foundations: collect('FOUNDATION__'),
  sites: collect('SITE__'),
  floors: collect('FLOOR__'),
  // SketchUp 的 scene 导出成空节点：位置是眼睛（厘米，东/北/高），旋转按 glTF 相机的朝向（看 -Z）。
  cameras: Object.fromEntries(parts.filter(n => /^(CAM_|ZOOM_)/.test(n.getName()))
    .map(n => [n.getName(), { eye: n.getTranslation().map(v => +v.toFixed(2)), rotation: n.getRotation().map(v => +v.toFixed(5)) }])),
  // 导出时 tag 没点亮的零件只剩空节点，代码不能拿它们去换墙。
  empty: parts.filter(n => /^(WALL|ROOF|FOUNDATION|SITE|FLOOR)/.test(n.getName()) && !hasMesh(n)).map(n => n.getName()),
};
fs.writeFileSync(LAYOUT, JSON.stringify(layout, null, 2) + '\n');

await io.write(TMP[0], doc);
const cli = (...args) => execFileSync(process.execPath, ['node_modules/@gltf-transform/cli/bin/cli.js', ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
cli('resize', TMP[0], TMP[1], '--width', '512', '--height', '512');
cli('webp', TMP[1], TMP[2]);
cli('meshopt', TMP[2], OUT);
for (const f of TMP) fs.rmSync(f);

const mb = f => (fs.statSync(f).size / 1e6).toFixed(1);
console.log(`${SRC} ${mb(SRC)} MB → ${OUT} ${mb(OUT)} MB`);
console.log(`顶层 ${parts.length} 个，地基 ${Object.keys(layout.foundations).length}，土 ${Object.keys(layout.sites).length}，金属度占位值改了 ${placeholders} 种`);
if (layout.empty.length) console.log(`⚠ 没有网格的零件：${layout.empty.join(' ')}`);
