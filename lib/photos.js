// 相机（Qi 12/07，只有电脑上有）：在屋里点相机，字和按钮全收起来只剩画面，按快门拍一张方的，存成宝丽来，自动钉到软木板上。
// 照片存在数据目录 photos/ 里，墙上那一张是一条带 photo 的便利贴（跟便利贴一起数，满 30 张挤掉最早的）。
// Qi 拍的（客人拍的看 GUEST_RINGS）会按 Pagu 的铃：他用 photo_look 看照片，photo_caption 在宝丽来下面写一句说明。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import * as S from './state.js';
import * as wall from './wall.js';
import * as names from './names.js';

const DIR = path.join(S.DATA_DIR, 'photos');
export const CAPTION_MAX = 140;
const VIEWS = { coffee: '咖啡桌', desk: '书桌', stereo: '日历·音响', intero: '屋外' };

export function file(name) {
  if (!/^[a-f0-9-]{36}\.jpg$/.test(String(name))) return null;
  const p = path.join(DIR, name);
  return fs.existsSync(p) ? p : null;
}

// who：'qi' 或 'guest'。img 是 data:image/jpeg;base64,…，方的，网页上已经缩到 1000 px 以内。
export function take(who, { name, img, view, lights }) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(img ?? ''));
  if (!m) throw new Error('照片没传上来。');
  const buf = Buffer.from(m[1], 'base64');
  if (buf.length > 700e3) throw new Error('照片太大了。');
  fs.mkdirSync(DIR, { recursive: true });
  const fileName = `${crypto.randomUUID()}.jpg`;
  fs.writeFileSync(path.join(DIR, fileName), buf);
  const by = who === 'qi' ? 'Qi' : names.guest(name);
  const where = VIEWS[view] ?? '';
  const { note } = wall.post(who, { name: by, text: '（宝丽来）', photo: { src: `/photos/${fileName}`, where, dark: lights === false } });
  return note;
}

const photos = () => S.get().wall.notes.filter(n => n.photo);
const pick = id => {
  const list = photos();
  const x = id ? list.find(n => n.id === String(id).trim()) : list.filter(n => !n.caption).at(-1) ?? list.at(-1);
  if (!x) throw new Error(id ? '软木板上没有这一张宝丽来。' : '软木板上还没有宝丽来。');
  return x;
};

// Pagu 看一张：默认是最近一张还没写说明的。
export function look(id) {
  const x = pick(id);
  const p = file(path.basename(x.photo.src));
  const meta = `宝丽来 ${x.id}：${x.name}拍的，${x.t.slice(0, 16).replace('T', ' ')}（UTC）${x.photo.where ? `，在${x.photo.where}` : ''}${x.photo.dark ? '，关着灯' : ''}。${x.caption ? `说明：${x.caption}` : '还没写说明，用 photo_caption 写一句。'}`;
  return { meta, data: p ? fs.readFileSync(p).toString('base64') : null };
}

export function caption(id, text) {
  const t = String(text ?? '').trim();
  if (!t) throw new Error('说明是空的。');
  if (t.length > CAPTION_MAX) throw new Error(`说明最多 ${CAPTION_MAX} 个字。`);
  const x = pick(id);
  x.caption = t;
  x.captionBy = 'Pagu';
  S.save();
  return x;
}
