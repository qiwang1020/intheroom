// 读 Qi 的 room.glb，按 MODEL_SPEC 的名字认零件。代码只认名字。
// glTF 是 Y 朝上、单位米；SketchUp 里的厘米、Z 朝上已经被根节点换算过了。
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';

const PITCH = 3.3;
// Qi scene 的竖向视角：两台 ISO 30°，ZOOM 45°（Qi 11/09）。
export const FRAME = 256 / 149;
// 手机竖屏上的 ZOOM（Qi 11/10 RD_3）：不再放大竖向视角保左右，保住竖向视角、裁左右，对准主角。RD_3 写 30°，Qi 看了说太窄，先放到 45°。
export const PORTRAIT_ZOOM_FOV = 45;
// 代码自己管显示不显示的零件（墙、屋顶、地板、草皮、花池按阶段；抽屉、Pagu 按视图）。别的零件在建好的房间里就显示。
const MANAGED = /^(CAM_|ZOOM_|ALL_|Active|WALL_|C_|SITE_|FlowerPond__|DRAWER_|SITCKER_|IndoorAmbientLight|PAGU)/;
// 墙和屋顶要单独淡入淡出。墙名里带 C_房间_WALL_方位_类型，C_III 那面剖开版没有 WALL_ 前缀。
export const isShell = n => /WALL_|_ROOF$/.test(n);
export const isRoof = n => /_ROOF$/.test(n);
// 灯泡里面就是台灯的光源，灯泡挡光的话桌面一点也照不到。
const NO_SHADOW = /GLASS|MAT_LAMP_BULB|MAT_CURTAIN/;
// 网页里改过的材质参数（Qi 说了就改，模型里调好以后从这里删掉）。12/01 的模型里玻璃茶几没了，现在没有要改的。
// env 是这一种材质自己的环境反射强度，不跟全屋的 0.03 / 0.06 走。
const MAT_OVERRIDE = {};
// 亮度 1 是第一轮过曝的那一档。
// 第二轮 Qi 说还有点爆，聚光灯从 14 降到 6。11/24 换了新台灯，灯头低，照着 Qi 圈的范围重调，不过曝。
const LAMP = { spot: 2, bulb: 3, glass: 1.6 };
// 屋里开灯（Qi 11/10 RD_3）：日光灯的冷白，从外面看窗户透出来。PAGU 夜里微微发橙光。
const FLUO = { color: 0xeef4ff, glass: 0.35 };
// 电脑屏幕开着时自己发光，底色和图一样亮（Qi 12/05）。
const SCREEN_WHITE = 0xe6e6e6;
// 书架里光暗，书的颜色照原样会发黑，提亮一点。
const CLOTH_LIFT = 2;
// 没读的书（Qi 11/24）：白封皮，灰字。
const BLANK = { cover: '#fff4e2', ink: '#8a857e' };
const PAGU_GLOW = { color: 0xff8a2a, strength: 0.12 };
// 暗着的 Pagu（Qi 12/02：客人叫不醒他）：不发光，颜色压到这么多。
const PAGU_DIM = 0.45;

// 视图：外面、整间（剖开）、三个近景（Qi 12/01：书架近景撤了，书在书桌近景里点）。近景里墙用完整版。
// subject 是手机竖屏上要放到画面中间的主角（RD_3）。
export const VIEWS = {
  intero: { camera: 'CAM_ISO_INTERO', shell: 'intero', fov: 30 },
  broken: { camera: 'CAM_ISO_BROKEN', shell: 'broken', fov: 30 },
  desk: { camera: 'ZOOM_DESK', shell: 'intero', zoom: true, fov: 45, subject: ['BookShelf'] },
  coffee: { camera: 'ZOOM_COFFEETABLE', shell: 'intero', zoom: true, fov: 45, subject: ['CoffeeTable'] },
  stereo: { camera: 'ZOOM_CALENDAR_STEREO', shell: 'intero', zoom: true, fov: 45, subject: ['Cork_Message_Board', 'STEREO'] },
};

// 哪些零件属于哪一片：在整间里点到它，就去那一片的近景。名字带 * 的按前缀认。
// three.js 读名字时把空格换成下划线，重名的后面加 _1、_2。
// 书桌那一片是窗下那一长条：书架、电脑、台灯、世界书、抽屉，和书架边上的 Pagu。白桌子、软木板、音响算日历·音响那一片。
export const AREAS = {
  // 名字是去掉世界书编号以后的（见 loadRoom）。书桌 DESK 是 Is.2.3.1，算书桌这一片（Qi 12/01）。
  desk: ['BookShelf', 'DESK', 'DRAWER_OPEN', 'DRAWER_CLOSED', 'SITCKER_*', 'MAC', 'LAMP_DESK', 'AGENDA', 'PENCIL', 'PAGU',
    'PottedPlants', 'BOOK_void*'],
  coffee: ['CoffeeTable', 'Checker', 'Sofa', 'Pouf_en_osier_Pouf', 'PAGU_1'],
  stereo: ['STEREO', 'Calendar', 'Cork_Message_Board', 'HighStool_HighStool', 'Poster_*', 'TriangularShelf_*', 'Alarm_clock_Clock',
    'BOOK_big*'],
};

// 屋子怎么长：见 stages.js。
import { CELL, FLOOR, STAGES, stageOf } from './stages.js';
export { STAGES, stageOf };
// 建好的格子，给外面两个视图摆相机用。
export const builtCells = n => stageOf(n).rooms.map(r => ({ cell: CELL[r] }));
const matches = (list, part) => list.some(n => (n.endsWith('*') ? part?.startsWith(n.slice(0, -1)) : n === part));
export const areaOf = part => Object.keys(AREAS).find(a => matches(AREAS[a], part)) ?? null;

// 画面比 Qi 的 scene 窄时放大竖向视角，保住左右的范围。
export function fitFov(aspect, fov) {
  if (aspect >= FRAME) return fov;
  return THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov / 2)) * FRAME / aspect));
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
  // 零件的世界书编号（Qi 12/01）：构建时从名字里拿出来了，名字就是 STEREO，编号在 userData.is（"2.3.2"）。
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
      const { env, ...props } = MAT_OVERRIDE[m.material.name] ?? {};
      Object.assign(m.material, props);
      if (env != null) m.material.userData.env = env;
      // 墙和屋顶要单独淡入淡出，材质各拿一份。
      if (isShell(name)) m.material = m.material.clone();
      m.userData.opacity = m.material.opacity;
      m.userData.transparent = m.material.transparent;
      m.userData.depthWrite = m.material.depthWrite;
    });
  }

  // 草皮底下那块冰山似的岩体（Qi 12/05 不要了）：代码里藏起来，模型以后删掉了这里也不出错。换成空间弯曲的网格（spaceGrid）。
  for (const [name, obj] of Object.entries(parts)) if (name.startsWith('SITE_')) obj.traverse(m => { if (m.isMesh && m.material.name === 'MAT_COLOR_H02_Aqua_Frost') m.visible = false; });
  const glow = { bulb: new Set(), glass: new Set(), pagu: [], screen: [] };
  // 板边的宝丽来（Qi 12/01）：是还没显影的相纸，不发光（模型里用的是发光的屏幕材质）。
  parts.Cork_Message_Board?.traverse(p => p.name.startsWith('Polaroid') && p.traverse(m => {
    if (!m.isMesh || !m.material.emissive) return;
    m.material = m.material.clone();
    m.material.emissive.setScalar(0);
    m.material.emissiveMap = null;
  }));
  // PAGU 的材质有的和别的零件共用，发光前各拿一份。
  for (const p of [parts.PAGU, parts.PAGU_1]) p?.traverse(m => { if (m.isMesh) { m.material = m.material.clone(); glow.pagu.push(m); } });
  const bulbBox = new THREE.Box3();
  root.traverse(m => {
    if (!m.isMesh) return;
    // 第一版台灯叫 MAT_LAMP_GLASS_GLOW，11/10 的新台灯叫 MAT_LAMP_BULB_GLOW。
    if (/^MAT_LAMP_(GLASS|BULB)_GLOW$/.test(m.material.name)) { glow.bulb.add(m); bulbBox.expandByObject(m); }
    if (m.material.name === 'MAT_GLASS_WIN') glow.glass.add(m);
  });
  // 电脑（Qi 12/01）：笔记本 MAC。0 合着（MAC_Top_MAC_Closed）；打开（MAC_Top_MAC_Open）以后屏幕是 1 Claude 小螃蟹或 2 email，自己发光。
  // three 读名字时重名的后面加 _1，所以屏幕按名字开头找。
  const lid = n => parts.MAC?.getObjectByName(n);
  const face = (obj, n) => obj?.children.find(c => c.name === n || c.name.startsWith(`${n}_`));
  const closed = lid('MAC_Top_MAC_Closed'), opened = lid('MAC_Top_MAC_Open');
  const screen = { closed, opened, faces: { 1: face(opened, 'Claude'), 2: face(opened, 'Email') } };
  // 屏幕自己发光（Qi 12/05）：底色那块（MAT_MAC_Screen_Glow）和中间的图都换成不受灯影响的材质，亮度一样，看不出图的边；开关灯都不变。
  const lit = m => {
    m.material = new THREE.MeshBasicMaterial({ name: m.material.name, map: m.material.map ?? null, color: SCREEN_WHITE, side: m.material.side, toneMapped: false });
    m.castShadow = false;
  };
  for (const f of Object.values(screen.faces)) f?.traverse(m => m.isMesh && lit(m));
  opened?.traverse(m => m.isMesh && m.material.name === 'MAT_MAC_Screen_Glow' && lit(m));
  // 合着的那半边里也有两块屏，一直藏着。
  for (const n of ['Claude', 'Email']) { const f = face(closed, n); if (f) f.visible = false; }
  setScreen({ screen }, 0);
  // 台灯：一盏聚光灯从灯头打到桌上，光圈盖住 AGENDA、碰到键盘左边（Qi 11/24 圈的，中心在 AGENDA 往窗户 12 cm）。
  const bulb = bulbBox.getCenter(new THREE.Vector3());
  const agenda = parts.AGENDA ? new THREE.Box3().setFromObject(parts.AGENDA).getCenter(new THREE.Vector3()) : null;
  const aim = agenda?.add(new THREE.Vector3(-0.016, 0, 0.118)) ?? new THREE.Vector3(bulb.x + 0.12, 1.08, bulb.z - 0.18);
  // 11/24 Qi 说射灯感太弱：看得出一圈光，边半虚。
  const spot = new THREE.SpotLight(0xffffff, 0, 1.8, THREE.MathUtils.degToRad(42), 0.5, 1.5);
  spot.position.copy(bulb);
  spot.target.position.copy(aim);
  spot.castShadow = true;
  spot.shadow.mapSize.setScalar(1024);
  spot.shadow.bias = -0.0005;
  // 桌面离灯头只有二十几厘米，比默认的近裁面（0.5 m）还近，会被当成不挡光，光就漏到地毯上。
  spot.shadow.camera.near = 0.02;
  root.add(spot, spot.target);

  const cameras = Object.fromEntries(Object.entries(layout.cameras).map(([k, c]) => [k, toPose(c)]));
  // 零件在哪一格（按中心）。不在建好的房间里的家具不显示。
  const cells = {};
  for (const [name, obj] of Object.entries(parts)) {
    const c = new THREE.Box3().setFromObject(obj).getCenter(new THREE.Vector3());
    cells[name] = [Math.round(c.x / PITCH), Math.round(-c.z / PITCH)];
  }
  // 吸顶灯（Qi 12/01）：不显示实体，是屋里泛光源的占位。开灯时每间建好的房间在这里亮一盏。
  const ambient = Object.keys(parts).filter(n => n.startsWith('IndoorAmbientLight'))
    .map(n => ({ cell: cells[n], at: new THREE.Box3().setFromObject(parts[n]).getCenter(new THREE.Vector3()) }));
  // 墙：C_房间_WALL_方位_类型 → 完整版、剖开版。
  const walls = {};
  for (const name of Object.keys(parts)) {
    const m = name.match(/(C_(?:O|I|II|III)_WALL_[NSEW]_(?:WN|DR|PL))(_BROKEN)?$/);
    if (m) (walls[m[1]] ??= {})[m[2] ? 'broken' : 'full'] = name;
  }
  // 门：书房北墙里那扇（DOOR_D0…）。只有它能进屋。
  let door = null;
  parts[walls.C_O_WALL_N_DR?.full]?.traverse(o => { if (!door && o.name.startsWith('DOOR_D0')) door = o; });
  // 关灯时窗外的景色（Qi 12/06）：银河加一颗地球。每块窗玻璃后面贴一层，按视线方向取图，像远处真的有那片天。
  root.updateMatrixWorld(true);
  const house = new THREE.Box3().setFromObject(root).getCenter(new THREE.Vector3());
  const winViews = [...glow.glass].map(m => windowView(m, house));
  return { root, assembly, parts, glow, spot, screen, cameras, layout, cells, ambient, walls, door, winViews, extras: new THREE.Group() };
}

// 窗外的景色（Qi 12/06 给的两张参考图，Bottega 照着画的）：关灯是银河斜穿星空、底下一颗地球（window-night.jpg）；
// 开灯是雾白的天、深蓝的海浪、远处一只海鸥（window-day.jpg）。
// 玻璃后面一层不受光的面，片元里用「眼睛→这一点」的方向算该看图的哪里：正对窗外是图中间，横竖各张 WIN_FOV 弧度。
// 近景的相机都往下看，窗里看到的视线大多朝下：图的中线放在往下 WIN_MID 弧度的地方，上下张 WIN_FOV.y。
// 星空那张地球在下面，中线高一点才看得到；海那张要露出天和海平线，中线低一点。
const WIN_FOV = [1.9, 1.1], WIN_MID = { night: -0.24, day: -0.45 };
let winTex = null;
const loadTex = url => Object.assign(new THREE.TextureLoader().load(url), { colorSpace: THREE.SRGBColorSpace });
function windowView(glass, house) {
  winTex ??= { night: loadTex('textures/window-night.jpg'), day: loadTex('textures/window-day.jpg') };
  const box = new THREE.Box3().setFromObject(glass), c = box.getCenter(new THREE.Vector3()), s = box.getSize(new THREE.Vector3());
  const axis = s.x < s.z ? 'x' : 'z', N = new THREE.Vector3();
  N[axis] = Math.sign(c[axis] - house[axis]) || 1;
  const U = new THREE.Vector3(0, 1, 0), R = new THREE.Vector3().crossVectors(N, U);
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: winTex.night }, N: { value: N }, R: { value: R }, U: { value: U }, fov: { value: new THREE.Vector2(...WIN_FOV) }, mid: { value: WIN_MID.night } },
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform sampler2D map; uniform vec3 N, R, U; uniform vec2 fov; uniform float mid; varying vec3 vW;
      void main() {
        vec3 d = normalize(vW - cameraPosition);
        // 朝外是看的那一面：从屋里看出去，视线和法线同向；法线算反了就整个翻过来。
        float k = dot(d, N) < 0.0 ? -1.0 : 1.0, z = k * dot(d, N);
        vec2 uv = vec2(0.5 + atan(k * dot(d, R), z) / fov.x, 0.5 + (atan(dot(d, U), z) - mid) / fov.y);
        vec3 col = texture2D(map, clamp(uv, 0.002, 0.998)).rgb;
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.DoubleSide, toneMapped: false, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2,
  });
  const view = new THREE.Mesh(glass.geometry, mat);
  view.name = 'WINDOW_VIEW';
  view.visible = false;
  glass.add(view);
  return view;
}
// 窗外的景色只在近景里有：关灯是星空，开灯是海。外景和 broken 看窗户照旧；近景里玻璃淡下去，别挡着景色。
function syncWindows(room) {
  const inside = !!room.zoomed;
  for (const v of room.winViews ?? []) {
    v.visible = inside;
    const when = room.dark === false ? 'day' : 'night';
    v.material.uniforms.map.value = winTex[when];
    v.material.uniforms.mid.value = WIN_MID[when];
  }
  const look = room.glassLook;
  if (look) for (const m of room.glow.glass) {
    m.material.emissive.copy(look.glow).multiplyScalar(inside ? 0.12 : 1);
    m.userData.opacity = inside ? 0.12 : look.opacity;
    m.material.opacity = m.userData.opacity;
  }
}

// 电脑：0 合着，1 开着、Claude 屏，2 开着、email 屏。
export function setScreen(room, n) {
  const { closed, opened, faces } = room.screen;
  if (closed) closed.visible = !n;
  if (opened) opened.visible = !!n;
  for (const [k, f] of Object.entries(faces)) if (f) f.visible = Number(k) === n;
}

// 书脊上的一片面，贴在书外面 0.5 mm，用来印书名和勾边。按书自己的方向量，斜放的也贴得住：
// 最薄的一边是书脊的宽，最长的一边是高，剩下那个方向里朝着书架相机的一面就是书脊。
const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)];
function makeSpine(room, obj) {
  const inv = obj.matrixWorld.clone().invert(), box = new THREE.Box3(), v = new THREE.Vector3(), m4 = new THREE.Matrix4();
  obj.traverse(m => {
    if (!m.isMesh) return;
    m4.multiplyMatrices(inv, m.matrixWorld);
    const p = m.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) box.expandByPoint(v.fromBufferAttribute(p, i).applyMatrix4(m4));
  });
  const size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  // 换到世界里的三条边：方向和长度（模型外面有缩放）。
  const scale = obj.getWorldScale(new THREE.Vector3());
  const edges = AXES.map((a, i) => ({ w: a.clone().transformDirection(obj.matrixWorld), len: size.getComponent(i) * scale.getComponent(i) }))
    .sort((a, b) => a.len - b.len);
  const [thick, deep, tall] = edges;
  const c = center.applyMatrix4(obj.matrixWorld);
  if (tall.w.y < 0) tall.w.negate();
  const eye = room.cameras[VIEWS.desk.camera]?.eye ?? new THREE.Vector3();
  if (deep.w.dot(v.subVectors(eye, c)) < 0) deep.w.negate();
  const right = new THREE.Vector3().crossVectors(tall.w, deep.w);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(thick.len, tall.len), new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, colorWrite: false, roughness: 1 }));
  mesh.name = `SPINE_${obj.name}`;
  mesh.receiveShadow = true;
  mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, tall.w, deep.w));
  mesh.position.copy(c).addScaledVector(deep.w, deep.len / 2 + 0.0005);
  room.root.attach(mesh);
  return mesh;
}

// 印书名（Qi 11/24）：中文从上往下一个字一个字排，西文横着转过来，从上往下读。放不下就缩小，再放不下断成两行。
function printSpine(mesh, title, color, ink) {
  const key = title ? `${title}|${color}|${ink}` : '';
  if (mesh.userData.key === key) return;
  mesh.userData.key = key;
  const mat = mesh.material;
  mat.map?.dispose();
  mat.map = null;
  mat.colorWrite = !!key;
  mat.needsUpdate = true;
  if (!key) return;
  const { width: w, height: h } = mesh.geometry.parameters;
  const H = 1024, W = Math.round(H * w / h), cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), long = H * 0.86, wide = W * 0.8;
  const font = px => { g.font = `${px}px Helvetica, Arial, "PingFang SC", "Microsoft YaHei", sans-serif`; };
  // 浅色的书印深字。
  const k = new THREE.Color(color);
  g.fillStyle = ink ?? (0.2126 * k.r + 0.7152 * k.g + 0.0722 * k.b > 0.36 ? '#2a2420' : '#fff6e6');
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}\p{sc=Hangul}]/u.test(title) && !/[a-z]{3}/i.test(title)) {
    const ch = [...title], px = Math.min(W * 0.62, long / ch.length / 1.12);
    font(px);
    ch.forEach((x, i) => g.fillText(x, W / 2, H / 2 + (i - (ch.length - 1) / 2) * px * 1.12));
  } else {
    font(100);
    const fit = lines => Math.min(W * 0.58, wide / lines.length / 1.05, ...lines.map(l => long / g.measureText(l).width * 100));
    const words = title.split(' ');
    // 断两行时挑两行最齐的断法。
    const longer = lines => Math.max(...lines.map(l => g.measureText(l).width));
    const two = words.slice(1).map((_, i) => [words.slice(0, i + 1).join(' '), words.slice(i + 1).join(' ')]).sort((x, y) => longer(x) - longer(y))[0];
    const best = two && fit(two) > fit([title]) * 1.05 ? two : [title];
    const px = fit(best);
    font(px);
    g.translate(W / 2, H / 2);
    g.rotate(Math.PI / 2);
    best.forEach((l, i) => g.fillText(l, 0, (i - (best.length - 1) / 2) * px * 1.05));
  }
  mat.map = new THREE.CanvasTexture(cv);
  mat.map.colorSpace = THREE.SRGBColorSpace;
  mat.map.anisotropy = 8;
  mat.color.setScalar(CLOTH_LIFT);
}

// 书架（RD_3，Qi 11/24 书由代码上色）：文件夹里的书都印书名。在读的和读过的封面染成自己的颜色（Qi 11/25），没读的白封皮灰字。
// 书按 slot 从最上面一排、从左往右放（12/01 的模型里书都叫 BOOK_void，没有单独起名的了）。返回 书的编号 → { 零件名, 勾哪一片 }。
// 三角架上那两本 BOOK_big 是摆设，不算。
export function colorBooks(room, books) {
  room.books ??= Object.entries(room.parts).filter(([n]) => n.startsWith('BOOK_void')).map(([name, obj]) => {
    const box = new THREE.Box3().setFromObject(obj), c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3()), covers = [];
    obj.traverse(m => {
      if (!m.isMesh) return;
      for (let x = m; x && x !== obj; x = x.parent) if (x.name.startsWith('BOOK_COVER')) { covers.push({ m, plain: m.material }); break; }
    });
    const spine = makeSpine(room, obj);
    // 书一本挨一本，勾整本会把藏在里面的轮廓也勾出来：立着的只勾书脊，斜放的勾整本。
    return { name, covers, spine, edge: size.x < 0.05 ? spine : obj, row: Math.round(c.y * 10), x: c.x };
  }).sort((a, b) => b.row - a.row || b.x - a.x);
  const names = room.books.map(b => b.name);
  const at = new Map(), paint = new Map();
  for (const b of books) {
    const name = names[b.slot];
    if (name) { at.set(b.id, { name, edge: room.books.find(x => x.name === name).edge }); paint.set(name, b); }
  }
  for (const { name, covers, spine } of room.books) {
    const b = paint.get(name), dyed = b && (b.read || b.reading), color = b && (dyed ? b.color : BLANK.cover);
    printSpine(spine, b?.title, color, !b || dyed ? undefined : BLANK.ink);
    for (const c of covers) {
      c.m.material = c.plain;
      if (!color) continue;
      c.cloth ??= c.plain.clone();
      c.cloth.color.set(color).multiplyScalar(CLOTH_LIFT);
      c.m.material = c.cloth;
    }
  }
  return at;
}

const hasMesh = obj => { let found = false; obj?.traverse(m => { found ||= m.isMesh; }); return found; };

// 此刻该显示哪些零件。s = { view, stage, drawerOpen, unread, curtain }
// 墙：整间视图从东北往里看，北墙、东墙用剖开版，南墙、西墙完整；外面和近景都完整，带屋顶。
export function visibleParts(room, s) {
  const st = stageOf(s.stage), shell = VIEWS[s.view].shell;
  const cut = key => shell === 'broken' && /_WALL_[NE]_/.test(key) && room.walls[key]?.broken;
  const shown = st.walls.map(k => (cut(k) ? room.walls[k].broken : room.walls[k]?.full));
  if (shell === 'intero') shown.push(st.roof);
  shown.push(st.site, ...st.ponds.map(p => `FlowerPond__${p}`), ...st.rooms.map(r => FLOOR[r]));
  // 抽屉只在书桌近景里能拉开。
  const open = s.view === 'desk' && s.drawerOpen;
  shown.push(open ? 'DRAWER_OPEN' : 'DRAWER_CLOSED');
  if (open) shown.push(s.unread ? 'SITCKER_MARKED' : 'SITCKER_BLANK');
  // 两只 Pagu（Qi 12/01）：咖啡桌近景里是门边那只（PAGU_1），别的视图是书架边那只（PAGU）。
  shown.push(s.view === 'coffee' ? 'PAGU_1' : 'PAGU');
  // 别的零件：在建好的房间里就显示。门口的台阶跟着书房。
  const built = new Set(st.rooms.map(r => CELL[r].join(',')));
  for (const name of Object.keys(room.parts)) {
    if (!MANAGED.test(name) && (built.has(room.cells[name].join(',')) || name === 'Step_C0')) shown.push(name);
  }
  return new Set(shown.filter(n => n && room.parts[n]));
}

// 窗帘（Is.2.0）：在每面带窗的墙里面。所有窗帘一个状态，跟着 Pagu 拉的走（state.curtain：CURTAIN_0 放下 / CURTAIN_1 拉起）。
// 以后长出别的房间，它们的窗帘也照这一个状态，不另设工具（Qi 12/01）。
export function dress(room, s) {
  for (const [key, w] of Object.entries(room.walls)) {
    const obj = room.parts[w.full];
    if (!obj || !/_WN$/.test(key)) continue;
    const want = s.curtain;
    // 几面墙里的窗帘同名，three.js 会给后面的加 _1、_2，所以按前缀认。
    obj.traverse(c => { for (const n of ['CURTAIN_0', 'CURTAIN_1']) if (c.name === n || c.name.startsWith(`${n}_`)) c.visible = n === want; });
  }
}

// 软木板上的便利贴（Qi 12/05）：表白墙上有几张，模型里就钉几张。模型里原来那三张收起来当样子，颜色从它们三张里挑；
// 位置随机但每张固定（按便利贴的编号算），避开拍立得、明信片和日历，彼此尽量少叠；歪一点，顶上一颗图钉。
// 弹窗里的平面软木板用同一套位置，所以模型里和弹窗里一一对得上。
const seeded = id => { let h = 2166136261; for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; }; };
function boardInfo(room) {
  if (room.board !== undefined) return room.board;
  const cb = room.parts.Cork_Message_Board, cork = cb?.getObjectByName('MessageBoard');
  const stickers = cb ? cb.children.filter(c => c.name.startsWith('BoardStiker')) : [];
  if (!cork || !stickers.length) return (room.board = null);
  cb.updateWorldMatrix(true, true);
  const area = new THREE.Box3().setFromObject(cork), frame = new THREE.Box3().setFromObject(cb);
  // 板面朝哪：最薄的那一边，朝着近景相机的那一面。
  const size = area.getSize(new THREE.Vector3()), axis = ['x', 'y', 'z'].reduce((a, k) => (size[k] < size[a] ? k : a), 'x');
  const normal = new THREE.Vector3()[`set${axis.toUpperCase()}`](1);
  const eye = room.cameras[VIEWS.stereo.camera]?.eye ?? new THREE.Vector3(1, 0, 0);
  if (normal.dot(new THREE.Vector3().subVectors(eye, area.getCenter(new THREE.Vector3()))) < 0) normal.negate();
  const up = new THREE.Vector3(0, 1, 0), right = new THREE.Vector3().crossVectors(up, normal).normalize();
  // 板上的坐标：u 从左往右，v 从上往下，都是 0–1（按整块板连框算）。
  const fmin = frame.min.clone(), fmax = frame.max.clone(), fc = frame.getCenter(new THREE.Vector3());
  const half = { w: Math.abs(new THREE.Vector3().subVectors(fmax, fmin).dot(right)) / 2, h: (fmax.y - fmin.y) / 2 };
  const toUV = p => { const d = new THREE.Vector3().subVectors(p, fc); return [0.5 + d.dot(right) / (2 * half.w), 0.5 - d.y / (2 * half.h)]; };
  const toWorld = (u, v, lift = 0) => fc.clone().addScaledVector(right, (u - 0.5) * 2 * half.w).addScaledVector(up, (0.5 - v) * 2 * half.h).addScaledVector(normal, lift);
  const box2 = b => { const a = toUV(b.min), c = toUV(b.max); return [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1])]; };
  // 挡着的：拍立得、明信片，和钉在板上的日历。
  const busy = cb.children.filter(c => /^(Polaroid|Postcard)/.test(c.name)).map(c => box2(new THREE.Box3().setFromObject(c)));
  const cal = room.parts.Calendar && new THREE.Box3().setFromObject(room.parts.Calendar);
  if (cal && cal.intersectsBox(frame)) busy.push(box2(cal));
  const t = stickers[0], tb = new THREE.Box3().setFromObject(t), tc = tb.getCenter(new THREE.Vector3());
  const size2 = box2(tb), note = { w: size2[2] - size2[0], h: size2[3] - size2[1] };
  const inner = box2(area);
  const pins = cb.children.filter(c => c.name.startsWith('Thumbtacks_Small'));
  // 样子收起来，钉出来的都放在这一组里。
  for (const x of stickers) x.visible = false;
  const group = new THREE.Group(); group.name = 'WALL_NOTES'; cb.add(group);
  room.board = { cb, group, stickers, pins, normal, right, up, toUV, toWorld, busy, note, inner, tc, half, fc, lift: tc.clone().sub(fc).dot(normal), notes: [] };
  return room.board;
}
// 一张便利贴落在哪：u、v 是中心，r 是歪的角度（度），c 是第几种颜色，pin 是第几颗图钉。
export function wallLayout(room, notes) {
  const B = boardInfo(room);
  if (!B) return [];
  const { inner, note, busy } = B, placed = [];
  const hit = (a, b) => Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])) * Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  // 从最早的那张开始钉，后来的找空地，旧的不挪。
  return [...notes].sort((a, b) => (a.t < b.t ? -1 : 1)).map(n => {
    const rnd = seeded(n.id);
    let best = null;
    for (let i = 0; i < 40; i++) {
      const u = inner[0] + note.w / 2 + 0.01 + rnd() * (inner[2] - inner[0] - note.w - 0.02);
      const v = inner[1] + note.h / 2 + 0.02 + rnd() * (inner[3] - inner[1] - note.h - 0.03);
      const r = [u - note.w / 2, v - note.h / 2, u + note.w / 2, v + note.h / 2];
      const cost = busy.reduce((s, b) => s + hit(r, b) * 6, 0) + placed.reduce((s, p) => s + hit(r, p.rect), 0);
      if (!best || cost < best.cost) best = { u, v, rect: r, cost };
      if (cost === 0) break;
    }
    const c = Math.floor(rnd() * B.stickers.length), pin = Math.floor(rnd() * Math.max(1, B.pins.length));
    const hex = o => { let col = null; o?.traverse(m => { if (!col && m.isMesh) col = `#${m.material.color.getHexString()}`; }); return col; };
    const out = { id: n.id, u: best.u, v: best.v, w: note.w, h: note.h, r: (rnd() - 0.5) * 14, c, pin, color: hex(B.stickers[c]) ?? '#ffe77a', pinColor: hex(B.pins[pin]) ?? '#ff8400', rect: best.rect, ar: B.half.w / B.half.h };
    placed.push(out);
    return out;
  });
}
// 按表白墙钉便利贴。只在数量或编号变了时重钉。
export function pinNotes(room, notes = []) {
  const B = boardInfo(room);
  if (!B) return;
  const key = notes.map(n => n.id).join(',');
  if (B.key === key) return;
  B.key = key;
  for (const c of B.group.children.splice(0)) c.removeFromParent?.();
  B.group.clear();
  const inv = new THREE.Matrix4().copy(B.cb.matrixWorld).invert();
  const toLocal = B.cb.getWorldQuaternion(new THREE.Quaternion()).invert();
  const byId = new Map(notes.map(n => [n.id, n]));
  for (const L of wallLayout(room, notes)) {
    const tmpl = B.stickers[L.c], tb = new THREE.Box3().setFromObject(tmpl), tcw = tb.getCenter(new THREE.Vector3());
    const ph = byId.get(L.id)?.photo;

    const at = B.toWorld(L.u, L.v, tcw.clone().sub(B.fc).dot(B.normal));
    const turn = new THREE.Quaternion().setFromAxisAngle(B.normal, THREE.MathUtils.degToRad(-L.r));
    if (ph) B.group.add(polaroid(B, L, ph.src, inv, toLocal));
    const note = ph ? null : tmpl.clone(); if (note) {
    note.visible = true;
    // 世界里：绕板面的法线转，再挪到 at。换回软木板自己的坐标系。
    const wq = turn.clone().multiply(tmpl.getWorldQuaternion(new THREE.Quaternion()));
    const wo = tmpl.getWorldPosition(new THREE.Vector3()).sub(tcw).applyQuaternion(turn).add(at);
    note.quaternion.copy(toLocal).multiply(wq);
    note.position.copy(wo.applyMatrix4(inv));
    note.scale.copy(tmpl.scale);
    B.group.add(note);
    }
    const ptm = B.pins[L.pin];
    if (ptm) {
      const pb = new THREE.Box3().setFromObject(ptm), pc = pb.getCenter(new THREE.Vector3());
      const top = at.clone().addScaledVector(B.up, (L.h * 2 * B.half.h) * 0.36).addScaledVector(B.normal, 0.004);
      const top2 = top.sub(at).applyQuaternion(turn).add(at);
      const pin = ptm.clone(); pin.visible = true;
      const po = ptm.getWorldPosition(new THREE.Vector3()).sub(pc).add(top2);
      pin.quaternion.copy(toLocal).multiply(ptm.getWorldQuaternion(new THREE.Quaternion()));
      pin.position.copy(po.applyMatrix4(inv));
      B.group.add(pin);
    }
  }
}
// 宝丽来（Qi 12/07）：白边相纸，上面贴着照片，比便利贴大一点，一样歪着钉。
const photoTex = new Map();
function polaroid(B, L, src, inv, toLocal) {
  const w = L.w * 2 * B.half.w * 1.45, h = w * 1.2, side = w * 0.86;
  const g = new THREE.Group();
  const paper = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ color: 0xf6f3ec, roughness: 0.9 }));
  if (!photoTex.has(src)) { const t = new THREE.TextureLoader().load(src); t.colorSpace = THREE.SRGBColorSpace; photoTex.set(src, t); }
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(side, side), new THREE.MeshStandardMaterial({ map: photoTex.get(src), roughness: 0.6 }));
  pic.position.set(0, (h - side) / 2 - (w - side) / 2, 0.0004);
  g.add(paper, pic);
  // 板面的右、上、法线当坐标轴，再绕法线转 L.r 度，挪到落点，换回软木板自己的坐标系。
  const basis = new THREE.Matrix4().makeBasis(B.right.clone().normalize(), B.up.clone().normalize(), B.normal.clone().normalize());
  const turn = new THREE.Quaternion().setFromAxisAngle(B.normal, THREE.MathUtils.degToRad(-L.r));
  const wq = turn.clone().multiply(new THREE.Quaternion().setFromRotationMatrix(basis));
  const at = B.toWorld(L.u, L.v, B.lift + 0.002);
  g.quaternion.copy(toLocal).multiply(wq);
  g.position.copy(at.applyMatrix4(inv));
  const s = new THREE.Vector3(); B.cb.matrixWorld.decompose(new THREE.Vector3(), new THREE.Quaternion(), s);
  g.scale.set(1 / s.x, 1 / s.y, 1 / s.z);
  return g;
}
// 弹窗里的平面软木板：照模型里板子的样子正对着拍一张（不带便利贴，便利贴网页上画）。拍一次留着。
export function boardShot(room, renderer, px = 1100) {
  const B = boardInfo(room);
  if (!B) return null;
  if (B.shot) return B.shot;
  const scene = new THREE.Scene();
  const board = B.cb.clone(true);
  board.getObjectByName('WALL_NOTES')?.removeFromParent();
  board.visible = true;
  B.cb.parent.updateWorldMatrix(true, false);
  board.applyMatrix4(B.cb.parent.matrixWorld);
  scene.add(board);
  const cal = room.parts.Calendar;
  if (cal) { const c = cal.clone(true); c.visible = true; c.applyMatrix4(cal.parent.matrixWorld); scene.add(c); }
  board.traverse(m => { if (m.isMesh) { m.visible = true; } });
  scene.add(new THREE.AmbientLight(0xfff4e6, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.copy(B.fc).addScaledVector(B.normal, 2).add(new THREE.Vector3(0, 1.2, 0)).addScaledVector(B.right, -0.6);
  sun.target.position.copy(B.fc);
  scene.add(sun, sun.target);
  scene.environment = null;
  const aspect = B.half.w / B.half.h, W = px, H = Math.round(px / aspect);
  const cam = new THREE.OrthographicCamera(-B.half.w, B.half.w, B.half.h, -B.half.h, 0.01, 5);
  cam.position.copy(B.fc).addScaledVector(B.normal, 1);
  cam.up.set(0, 1, 0);
  cam.lookAt(B.fc);
  const rt = new THREE.WebGLRenderTarget(W, H, { samples: 4 });
  rt.texture.colorSpace = THREE.SRGBColorSpace;
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, cam);
  const buf = new Uint8Array(W * H * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, W, H, buf);
  renderer.setRenderTarget(was);
  rt.dispose();
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const g = cv.getContext('2d'), img = g.createImageData(W, H);
  for (let y = 0; y < H; y++) img.data.set(buf.subarray((H - 1 - y) * W * 4, (H - y) * W * 4), y * W * 4);
  g.putImageData(img, 0, 0);
  const calBox = cal ? (() => { const b = new THREE.Box3().setFromObject(cal); const a = B.toUV(b.min), c = B.toUV(b.max); return [Math.min(a[0], c[0]), Math.min(a[1], c[1]), Math.max(a[0], c[0]), Math.max(a[1], c[1])]; })() : null;
  B.shot = { url: cv.toDataURL('image/png'), aspect, cal: calBox };
  return B.shot;
}

export function show(room, names) {
  for (const [name, obj] of Object.entries(room.parts)) obj.visible = names.has(name);
  // 外景（有屋顶的时候）房子底下铺空间弯曲的网格，电脑手机一样（Qi 12/05）。
  room.site = [...names].find(n => n.startsWith('SITE_') && room.parts[n]);
  room.roofOn = [...names].some(n => /_ROOF$/.test(n));
  syncOutside(room);
}
// 网页换视图时告诉这里是不是近景：近景里窗外有景色；外景和 broken 都有网格（Qi 12/06），窗户照旧。
export function setZoomed(room, z) {
  room.zoomed = !!z;
  syncOutside(room);
}
function syncOutside(room) {
  for (const g of Object.values(room.grids ??= {})) g.visible = false;
  if (room.site && !room.zoomed) spaceGrid(room, room.site).visible = true;
  syncWindows(room);
}

// 外景地面（Qi 12/06 第三版，照 Townscape）：网格是平的，和草皮一样高，线在草皮上淡淡透出来，房子周围一圈以外渐隐。
// 草皮上从房子地基往草皮边一圈圈荡开水波纹，草皮上还有房子隐约的倒影。外景和 broken 都有，近景里没有。
function spaceGrid(room, site) {
  if (room.grids[site]) return room.grids[site];
  room.root.updateMatrixWorld(true);
  const box = new THREE.Box3();
  room.parts[site].traverse(m => { if (m.isMesh && m.visible) box.expandByObject(m); });
  const c = box.getCenter(new THREE.Vector3()), size = box.getSize(new THREE.Vector3());
  const hx = size.x / 2, hz = size.z / 2, half = Math.max(hx, hz), top = box.max.y + half * 0.004;
  const step = half / 3, reach = half * 2.6;
  const inner = half * 1.1, outer = half * 2.3;
  const fade = (x, z) => {
    const r = Math.hypot(x, z), t = Math.min(1, Math.max(0, (r - inner) / (outer - inner)));
    const f = 1 - t * t * (3 - 2 * t);
    return Math.abs(x) <= hx && Math.abs(z) <= hz ? f * 0.6 : f;   // 草皮上的线更淡
  };
  const pos = [], col = [], n = Math.round(reach / step);
  const put = (x, z) => { pos.push(c.x + x, top, c.z + z); const f = fade(x, z); col.push(f, f, f); };
  const fine = step / 2;
  for (let i = -n; i <= n; i++) {
    const a = i * step;
    for (let b = -reach; b < reach - 1e-6; b += fine) {
      put(a, b); put(a, b + fine);
      put(b, a); put(b + fine, a);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const grid = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.32, depthWrite: false, toneMapped: false, fog: false }));
  grid.name = 'SPACE_GRID';
  grid.renderOrder = 2;   // 画在草皮之后，才能透在草皮上；墙照样挡住它

  // 房子地基：这块草皮那一格（SITE_CO → C_O）的墙和地板在地面上的范围。
  const cell = site.replace(/^SITE_C/, 'C_'), house = new THREE.Box3();
  for (const [name, obj] of Object.entries(room.parts)) {
    if (!new RegExp(`(^|_)${cell}_(WALL|FLOOR)`).test(name) || /BROKEN/.test(name)) continue;
    obj.traverse(m => { if (m.isMesh) house.expandByObject(m); });
  }
  if (house.isEmpty()) house.setFromCenterAndSize(c, new THREE.Vector3(hx, 1, hz));
  const fx = hx * 0.9, fz = hz * 0.9;
  const hc = new THREE.Vector2((Math.min(house.max.x, c.x + fx) + Math.max(house.min.x, c.x - fx)) / 2 - c.x, (Math.min(house.max.z, c.z + fz) + Math.max(house.min.z, c.z - fz)) / 2 - c.z);
  const hf = new THREE.Vector2((Math.min(house.max.x, c.x + fx) - Math.max(house.min.x, c.x - fx)) / 2, (Math.min(house.max.z, c.z + fz) - Math.max(house.min.z, c.z - fz)) / 2);
  // 草皮面是一面淡淡的镜子（three 的 Reflector：从镜像的相机再拍一张），上面叠一圈圈往外走的水波纹，波纹把倒影轻轻晃开。
  const water = new Reflector(new THREE.PlaneGeometry(hx * 2, hz * 2), {
    textureWidth: 1024, textureHeight: 1024, clipBias: 0.003, multisample: 0,
    shader: {
      name: 'GrassWater',
      uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: `
        uniform mat4 textureMatrix; varying vec4 vUv; varying vec2 p;
        void main() { p = vec2(position.x, -position.y); vUv = textureMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `
        uniform sampler2D tDiffuse; uniform float t, r; uniform vec2 hc, hf, gh; varying vec4 vUv; varying vec2 p;
        float box(vec2 q, vec2 b, float k) { vec2 d = abs(q) - b + k; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - k; }
        void main() {
          float dh = max(box(p - hc, hf, r), 0.0), de = max(-box(p, gh, r * 2.0), 0.0);
          float s = dh / (dh + de + 1e-4);              // 0 在地基边，1 在草皮边
          float w = fract(s * 2.4 - t * 0.2);            // 一圈圈往外走
          float ring = smoothstep(0.0, 0.06, w) * (1.0 - smoothstep(0.06, 0.4, w));
          float hug = exp(-dh / (r * 1.5));
          float edge = smoothstep(0.0, r, de);
          vec4 uv = vUv; uv.xy += uv.w * 0.006 * sin(w * 6.2832) * (1.0 - s);   // 波纹把倒影晃一晃
          vec2 q = uv.xy / uv.w, e = vec2(0.0025, 0.0);   // 糊一点，倒影不该比实物还清楚
          vec3 refl = (texture2D(tDiffuse, q) * 2.0 + texture2D(tDiffuse, q + e) + texture2D(tDiffuse, q - e) + texture2D(tDiffuse, q + e.yx) + texture2D(tDiffuse, q - e.yx)).rgb / 6.0;
          refl = 1.0 - exp(-refl * 1.5);                  // 亮的压一压，暗的抬一点
          vec3 col = refl * 0.3 * pow(1.0 - s, 1.2)
                   + vec3(0.35, 0.75, 0.85) * (ring * 0.2 + hug * 0.14) * (1.0 - s);
          gl_FragColor = vec4(col * edge, 1.0);
        }`,
    },
  });
  water.rotateX(-Math.PI / 2);
  Object.assign(water.material.uniforms, { t: RIPPLE_TIME, hc: { value: hc }, hf: { value: hf }, gh: { value: new THREE.Vector2(hx, hz) }, r: { value: half * 0.08 } });
  Object.assign(water.material, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  water.position.set(c.x, top + half * 0.002, c.z);
  water.renderOrder = 3;
  water.name = 'GRASS_WATER';
  // 一帧只拍一次倒影（勾边那几趟渲染不再重拍），拍的时候网格先藏起来。
  const snap = water.onBeforeRender;
  water.onBeforeRender = (...a) => {
    if (!room.reflDirty) return;
    room.reflDirty = false;
    grid.visible = false;
    snap.apply(water, a);
    grid.visible = true;
  };
  const ground = new THREE.Group();
  ground.add(grid, water);
  room.extras.add(ground);
  return room.grids[site] = ground;
}
const RIPPLE_TIME = { value: 0 };
// 每帧调：水波纹往外走，倒影这一帧重拍。
export function tickOutside(room, now) {
  RIPPLE_TIME.value = now / 1000;
  room.reflDirty = true;
}

export function setFade(obj, f) {
  obj.traverse(m => {
    if (!m.isMesh || m.name === 'WINDOW_VIEW') return;
    m.material.opacity = m.userData.opacity * f;
    m.material.transparent = m.userData.transparent || f < 1;
    // 淡到一半的墙不挡后面的东西。
    m.material.depthWrite = f >= 1 ? m.userData.depthWrite : false;
    m.material.needsUpdate = true;
  });
}

// 台灯：聚光灯 + 灯泡发光 + 门窗玻璃同色，都跟着亮度走。
// 现在一直是夜里（RD_3）：fluo 是屋里开没开灯，开了玻璃再加上日光灯的冷白。PAGU 一直发一点橙光。
export function setLamp(room, lamp, fluo = 0) {
  const on = !!lamp?.on;
  const b = on ? (lamp.brightness ?? 0.5) : 0;
  const color = new THREE.Color(on ? lamp.color ?? 'orange' : 0x000000);
  room.spot.color.copy(color);
  room.spot.intensity = LAMP.spot * b;
  for (const m of room.glow.bulb) {
    m.material.emissive.copy(color);
    m.material.emissiveIntensity = LAMP.bulb * b;
  }
  const glass = color.clone().multiplyScalar(LAMP.glass * b).add(new THREE.Color(FLUO.color).multiplyScalar(FLUO.glass * fluo));
  for (const m of room.glow.glass) m.material.emissiveIntensity = 1;
  room.glassLook = { glow: glass, opacity: 0.3 + Math.min(0.5, 0.5 * b + 0.3 * fluo) };
  room.dark = !fluo;
  syncWindows(room);
  // 屋里的 Pagu（Qi 12/02）：亮着是客人叫得醒他，暗着是叫不醒。room.paguOn 由网页照 state.guestRings 设。
  const lit = room.paguOn !== false;
  for (const m of room.glow.pagu) {
    m.userData.base ??= m.material.color.clone();
    m.material.color.copy(m.userData.base).multiplyScalar(lit ? 1 : PAGU_DIM);
    m.material.emissive = new THREE.Color(PAGU_GLOW.color);
    m.material.emissiveIntensity = lit ? PAGU_GLOW.strength : 0;
  }
}

// 相机落点。外面两个视图：格子多了往后退，对准所有格子的中心（plots 是建好的格子，builtCells）。近景就用 Qi 的 scene。
// portrait：手机竖屏。近景就转过去对准主角，眼睛位置不动（RD_3）。
export function cameraPose(room, view, plots, portrait = false) {
  const base = room.cameras[VIEWS[view].camera];
  const pose = { eye: base.eye.clone(), quat: base.quat.clone() };
  if (VIEWS[view].zoom) {
    const list = VIEWS[view].subject ?? [];
    const subject = Object.keys(room.parts).filter(n => matches(list, n)).map(n => room.parts[n]);
    if (portrait && subject.length) {
      const box = new THREE.Box3();
      for (const o of subject) box.expandByObject(o);
      const look = new THREE.Matrix4().lookAt(pose.eye, box.getCenter(new THREE.Vector3()), new THREE.Vector3(0, 1, 0));
      pose.quat.setFromRotationMatrix(look);
    }
    return pose;
  }
  const n = plots.length || 1;
  const c = plots.reduce((a, p) => a.add(new THREE.Vector3(p.cell[0] * PITCH, 0, -p.cell[1] * PITCH)), new THREE.Vector3()).divideScalar(n);
  const back = new THREE.Vector3(0, 0, 1).applyQuaternion(base.quat).multiplyScalar((n - 1) * 3.5);
  pose.eye.add(c).add(back);
  return pose;
}

// 近景的主角在哪（世界坐标）：竖屏手机上一进近景先拖到它（Qi 12/05）。
export function subjectCenter(room, view) {
  const list = VIEWS[view]?.subject ?? [];
  const subject = Object.keys(room.parts).filter(n => matches(list, n)).map(n => room.parts[n]);
  if (!subject.length) return null;
  const box = new THREE.Box3();
  for (const o of subject) box.expandByObject(o);
  return box.getCenter(new THREE.Vector3());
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

// Pagu 的平面图（Pagu 12/07 提，Qi 让放）：一张纸平躺在画图桌（DESK，配高凳那张白桌子）上、高凳跟前，北朝北，歪一点。
// canvas 是 crab-plan.js 画好的那张；屋子长了重画，再调一次就换上新的。纸挂在 DESK 底下，跟着桌子显示、隐藏，点到算 CRAB_PLAN。
export function layPlan(room, canvas) {
  const desk = room.parts.DESK;
  if (!desk || !canvas) return null;
  let sheet = desk.getObjectByName('CRAB_PLAN');
  if (sheet) { sheet.material.map.image = canvas; sheet.material.map.needsUpdate = true; return sheet; }
  let top = null;
  desk.traverse(o => { if (!top && o.isMesh && /Desktop/.test(o.name)) top = o; });
  const box = new THREE.Box3().setFromObject(top ?? desk);
  const w = Math.min(0.44, (box.max.x - box.min.x) * 0.8), h = w * canvas.height / canvas.width;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  sheet = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 }));
  sheet.name = 'CRAB_PLAN';
  sheet.rotation.set(-Math.PI / 2, 0, THREE.MathUtils.degToRad(4));
  // 摊在高凳正前面（坐上去就是画图的那块），没有高凳就放桌子中间。
  const stool = room.parts.HighStool_HighStool && new THREE.Box3().setFromObject(room.parts.HighStool_HighStool).getCenter(new THREE.Vector3());
  const z = THREE.MathUtils.clamp(stool ? stool.z + 0.04 : (box.min.z + box.max.z) / 2, box.min.z + h / 2 + 0.03, box.max.z - h / 2 - 0.03);
  sheet.position.set((box.min.x + box.max.x) / 2 + 0.02, box.max.y + 0.002, z);
  sheet.updateMatrixWorld();
  desk.attach(sheet);
  return sheet;
}
