// 读 Qi 的 room.glb，按 MODEL_SPEC 的名字认零件。代码只认名字。
// glTF 是 Y 朝上、单位米；SketchUp 里的厘米、Z 朝上已经被根节点换算过了。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const PITCH = 3.3;
const FOV = 30, FRAME = 256 / 149;
const MANAGED = /^(CAM_|ZOOM_|ALL_|Active|WALL_|ROOF_|SITE__|FOUNDATION__|FLOOR__|DRAWER_|SITCKER_|CURTAIN_)/;
const NO_SHADOW = /GLASS|MAT_CURTAIN/;
// 亮度 1 是第一轮过曝的那一档。
const LAMP = { spot: 14, bulb: 4, glass: 1.6 };

// 五个视图：外面、整间（剖开）、三个近景。近景里墙用完整版。
export const VIEWS = {
  intero: { camera: 'CAM_ISO_INTERO', shell: 'intero' },
  broken: { camera: 'CAM_ISO_BROKEN', shell: 'broken' },
  desk: { camera: 'ZOOM_DESK', shell: 'intero', zoom: true },
  coffee: { camera: 'ZOOM_COFFEETABLE', shell: 'intero', zoom: true },
  stereo: { camera: 'ZOOM_CALENDAR_STEREO', shell: 'intero', zoom: true },
};

// 哪些零件属于哪一片：在整间或别的近景里点到它，就去那一片的近景。
const AREAS = {
  desk: ['DESK', 'DRAWER_OPEN', 'DRAWER_CLOSED', 'SITCKER_BLANK', 'SITCKER_MARKED', 'CHAIR', 'MONITOR', 'KEYBOARD', 'MOUSE',
    'LAMP_FLOS', 'PAGU', 'AGENDA', 'PENCIL', 'JOURNAL', 'PENPAL_DIRECTORY'],
  coffee: ['CAFFEE TABLE', 'SOFA', 'CUSHION', 'BLANKET', 'READING_NOTES'],
  stereo: ['STEREO', 'CALENDAR'],
};
export const areaOf = part => Object.keys(AREAS).find(a => AREAS[a].includes(part)) ?? null;

// 画面比 Qi 的 scene 窄时放大竖向视角，保住左右的范围。
export function fitFov(aspect) {
  if (aspect >= FRAME) return FOV;
  return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(FOV / 2)) * FRAME / aspect));
}

// 有些面绕向和法线不一致，双面材质下会变黑。逐三角形按法线翻过来。
function fixWinding(geo, seen) {
  if (seen.has(geo) || !geo.index || !geo.attributes.normal) return;
  seen.add(geo);
  const p = geo.attributes.position, n = geo.attributes.normal, idx = geo.index;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), m = new THREE.Vector3();
  const ab = new THREE.Vector3(), ac = new THREE.Vector3();
  for (let i = 0; i < idx.count; i += 3) {
    const [i0, i1, i2] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
    a.fromBufferAttribute(p, i0); b.fromBufferAttribute(p, i1); c.fromBufferAttribute(p, i2);
    m.fromBufferAttribute(n, i0);
    if (ab.subVectors(b, a).cross(ac.subVectors(c, a)).dot(m) < 0) { idx.setX(i + 1, i2); idx.setX(i + 2, i1); }
  }
  idx.needsUpdate = true;
}

// SketchUp 的相机（厘米，东/北/高，Z 朝上）换到 three（米，Y 朝上，南是 +Z）。
const Z_UP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const toPose = c => ({
  eye: new THREE.Vector3(c.eye[0] / 100, c.eye[2] / 100, -c.eye[1] / 100),
  quat: Z_UP.clone().multiply(new THREE.Quaternion(...c.rotation)),
});

export async function loadRoom(url, layoutUrl) {
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const [gltf, layout] = await Promise.all([loader.loadAsync(url), fetch(layoutUrl).then(r => r.json())]);
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  // 导出器会在外面套几层只有一个孩子的节点，一直往下剥到零件那一层。
  let assembly = root;
  while (assembly.children.length === 1) assembly = assembly.children[0];
  const parts = Object.fromEntries(assembly.children.map(c => [c.name, c]));

  const seen = new WeakSet();
  for (const [name, obj] of Object.entries(parts)) {
    obj.traverse(m => {
      if (!m.isMesh) return;
      fixWinding(m.geometry, seen);
      m.castShadow = m.receiveShadow = !NO_SHADOW.test(m.material.name);
      // 墙和屋顶要单独淡入淡出，材质各拿一份。
      if (/^(WALL_|ROOF_)/.test(name)) m.material = m.material.clone();
      m.userData.opacity = m.material.opacity;
      m.userData.transparent = m.material.transparent;
      m.userData.depthWrite = m.material.depthWrite;
    });
  }

  const glow = { bulb: new Set(), glass: new Set() };
  const bulbBox = new THREE.Box3();
  root.traverse(m => {
    if (!m.isMesh) return;
    if (m.material.name === 'MAT_LAMP_GLASS_GLOW') { glow.bulb.add(m); bulbBox.expandByObject(m); }
    if (m.material.name === 'MAT_GLASS_WIN') glow.glass.add(m);
  });
  // 台灯：一盏聚光灯从灯头往下，照亮那一片桌面。
  const bulb = bulbBox.getCenter(new THREE.Vector3());
  const spot = new THREE.SpotLight(0xffffff, 0, 1.8, THREE.MathUtils.degToRad(34), 0.6, 1.5);
  spot.position.copy(bulb);
  spot.target.position.set(bulb.x + 0.12, 1.08, bulb.z - 0.18);
  spot.castShadow = true;
  spot.shadow.mapSize.setScalar(1024);
  spot.shadow.bias = -0.0005;
  root.add(spot, spot.target);

  const cameras = Object.fromEntries(Object.entries(layout.cameras).map(([k, c]) => [k, toPose(c)]));
  return { root, assembly, parts, glow, spot, cameras, extras: new THREE.Group() };
}

const hasMesh = obj => { let found = false; obj?.traverse(m => { found ||= m.isMesh; }); return found; };

// 此刻该显示哪些零件。s = { view, plots, soil, drawerOpen, unread, curtain }
export function visibleParts(room, s) {
  const shell = VIEWS[s.view].shell;
  const built = id => s.plots.some(p => p.id === id && p.state === 'room');
  // 墙洞版导出是空的话先留着原来的墙，不让房子破一个大洞。
  const swap = (id, open, plain) => (built(id) && hasMesh(room.parts[open]) && hasMesh(room.parts[`${open}_BROKEN`]) ? open : plain);
  const east = swap('B1', 'WALL_OPEN_E', 'WALL_PLAIN_E');
  const south = swap('B3', 'WALL_OPEN_S', 'WALL_WIN_S');
  const shown = shell === 'intero'
    ? ['WALL_DOOR_N', south, east, 'WALL_PLAIN_W', 'ROOF_E', 'ROOF_W']
    // 整间视图从东北往里看：北墙、东墙剖开，背后的南墙、西墙保持完整。
    : ['WALL_DOOR_N_BROKEN', south, `${east}_BROKEN`, 'WALL_PLAIN_W'];
  // 抽屉只在书桌近景里能拉开。
  const open = s.view === 'desk' && s.drawerOpen;
  shown.push('FLOOR__F0', s.curtain, open ? 'DRAWER_OPEN' : 'DRAWER_CLOSED');
  if (open) shown.push(s.unread ? 'SITCKER_MARKED' : 'SITCKER_BLANK');
  for (const p of s.plots) if (p.id) shown.push(`FOUNDATION__${p.id}`);
  for (let i = 0; i < s.soil; i++) shown.push(`SITE__S${String(i).padStart(2, '0')}`);
  for (const name of Object.keys(room.parts)) if (!MANAGED.test(name)) shown.push(name);
  return new Set(shown.filter(n => room.parts[n]));
}

export function show(room, names) {
  for (const [name, obj] of Object.entries(room.parts)) obj.visible = names.has(name);
}

export function setFade(obj, f) {
  obj.traverse(m => {
    if (!m.isMesh) return;
    m.material.opacity = m.userData.opacity * f;
    m.material.transparent = m.userData.transparent || f < 1;
    // 淡到一半的墙不挡后面的东西。
    m.material.depthWrite = f >= 1 ? m.userData.depthWrite : false;
    m.material.needsUpdate = true;
  });
}

// 模型里的地基用完以后，克隆 B0 摆到新格子上。
export function placeClones(room, plots) {
  room.extras.clear();
  const b0 = room.parts.FOUNDATION__B0;
  for (const p of plots.filter(x => !x.id)) {
    const c = b0.clone(true);
    c.applyMatrix4(b0.parent.matrixWorld);
    c.applyMatrix4(new THREE.Matrix4().makeTranslation(p.cell[0] * PITCH, 0, -p.cell[1] * PITCH));
    room.extras.add(c);
  }
}

// 台灯：聚光灯 + 灯泡发光 + 门窗玻璃同色，都跟着亮度走。
export function setLamp(room, lamp) {
  const on = !!lamp?.on;
  const b = on ? (lamp.brightness ?? 0.5) : 0;
  const color = new THREE.Color(on ? lamp.color ?? 'orange' : 0x000000);
  room.spot.color.copy(color);
  room.spot.intensity = LAMP.spot * b;
  for (const m of room.glow.bulb) {
    m.material.emissive.copy(color);
    m.material.emissiveIntensity = LAMP.bulb * b;
  }
  for (const m of room.glow.glass) {
    m.material.emissive.copy(color);
    m.material.emissiveIntensity = LAMP.glass * b;
    m.userData.opacity = on ? 0.3 + 0.5 * b : 0.3;
    m.material.opacity = m.userData.opacity;
  }
}

// 相机落点。外面两个视图：格子多了往后退，对准所有格子的中心。近景就用 Qi 的 scene。
export function cameraPose(room, view, plots) {
  const base = room.cameras[VIEWS[view].camera];
  const pose = { eye: base.eye.clone(), quat: base.quat.clone() };
  if (VIEWS[view].zoom) return pose;
  const n = plots.length || 1;
  const c = plots.reduce((a, p) => a.add(new THREE.Vector3(p.cell[0] * PITCH, 0, -p.cell[1] * PITCH)), new THREE.Vector3()).divideScalar(n);
  const back = new THREE.Vector3(0, 0, 1).applyQuaternion(base.quat).multiplyScalar((n - 1) * 3.5);
  pose.eye.add(c).add(back);
  return pose;
}

// 光线穿过的零件，由近到远，看不见的跳过。part 是顶层零件名，names 是一路上所有节点的名字。
export function pick(room, ray) {
  const hits = [];
  for (const h of ray.intersectObject(room.assembly, true)) {
    let o = h.object, shown = true;
    const names = new Set();
    for (let x = o; x; x = x.parent) { shown &&= x.visible; names.add(x.name); }
    if (!shown) continue;
    while (o.parent && o.parent !== room.assembly) o = o.parent;
    if (hits.at(-1)?.part !== o.name) hits.push({ part: o.name, names });
  }
  return hits;
}
