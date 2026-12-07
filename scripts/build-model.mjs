// npm run model：把 art/room.glb 变成网页用的 public/models/room.glb，同时生成 layout.json。
// 每次 Qi 给新模型，放到 art/room.glb 重跑这一个命令就行。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import sharp from 'sharp';
import { planOf } from './plan-from-model.mjs';

const SRC = 'art/room.glb', OUT = 'public/models/room.glb', LAYOUT = 'public/models/layout.json';
const TMP = ['_a', '_b', '_c'].map(n => `public/models/${n}.glb`);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(SRC);

// 导出器的占位值：SketchUp 里没启用金属度，GLB 就写 0.5。见 MODEL_SPEC「材质」。
let placeholders = 0;
for (const m of doc.getRoot().listMaterials()) {
  if (m.getMetallicFactor() === 0.5 && !m.getMetallicRoughnessTexture()) { m.setMetallicFactor(0); placeholders++; }
}

// 法线贴图槽里放的不是法线贴图（彩色贴图、灰度凹凸图）时，面会被照得发黑（12/01 的茶几、懒人沙发）。
// 真正的法线贴图平均下来偏蓝（蓝通道接近 255）；蓝通道平均不到 200 的，摘掉这张法线贴图，并且报出来让 Qi 在模型里改。
const badNormals = [];
for (const m of doc.getRoot().listMaterials()) {
  const t = m.getNormalTexture();
  if (!t?.getImage()) continue;
  const { channels } = await sharp(Buffer.from(t.getImage())).stats();
  if (channels.length >= 3 && channels[2].mean < 200) { m.setNormalTexture(null); badNormals.push(m.getName()); }
}

// 零件名后面带世界书编号（Qi 12/01，比如 STEREO_Is.2.3.2）。three.js 读名字时会把点删掉、重名的再加 _1，编号就认不清了。
// 所以网页版里名字只留前面那段（STEREO），编号放进节点的 extras（three.js 里是 userData.is = "2.3.2"）。
let renamed = 0;
for (const n of doc.getRoot().listNodes()) {
  const m = n.getName().match(/^(.*)_Is\.(\d+(?:\.\d+)*)$/);
  if (!m) continue;
  n.setName(m[1]);
  n.setExtras({ ...n.getExtras(), is: m[2] });
  renamed++;
}

// 一层层往下剥，到零件那一层。
const scene = doc.getRoot().listScenes()[0];
let parts = scene.listChildren();
while (parts.length === 1) parts = parts[0].listChildren();

const hasMesh = node => !!node.getMesh() || node.listChildren().some(hasMesh);

const layout = {
  source: SRC,
  // SketchUp 的 scene 导出成空节点：位置是眼睛（厘米，东/北/高），旋转按 glTF 相机的朝向（看 -Z）。
  cameras: Object.fromEntries(parts.filter(n => /^(CAM_|ZOOM_)/.test(n.getName()))
    .map(n => [n.getName(), { eye: n.getTranslation().map(v => +v.toFixed(2)), rotation: n.getRotation().map(v => +v.toFixed(5)) }])),
  // 导出时 tag 没点亮的零件只剩空节点（墙、屋顶、地板、草皮、花池，Qi 12/01 的命名），代码不能拿它们去换墙。
  empty: parts.filter(n => /WALL_|_ROOF$|_FLOOR$|^SITE_|^FlowerPond__/.test(n.getName()) && !hasMesh(n)).map(n => n.getName()),
  // Pagu 的平面图（12/07）：房间、墙上的门窗、落在地上的家具，厘米。画图桌上那张纸和 house_look 都照这份画。
  plan: planOf(parts),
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
console.log(`顶层 ${parts.length} 个，相机 ${Object.keys(layout.cameras).length} 个，带世界书编号的 ${renamed} 个，金属度占位值改了 ${placeholders} 种`);
console.log(`平面图：${Object.keys(layout.plan.rooms).length} 间房，${Object.keys(layout.plan.things).length} 件落地的家具，1 步 = ${layout.plan.step} cm`);
if (layout.empty.length) console.log(`⚠ 没有网格的零件：${layout.empty.join(' ')}`);
if (badNormals.length) console.log(`⚠ 法线贴图槽里放的不是法线贴图，已摘掉：${badNormals.join(' ')}`);
