// 书房里的装置：台灯、抽屉便签、音响、来访。MCP 和网页都走这里。
import * as S from './state.js';
import * as B from './worldbook.js';
import * as K from './checkers.js';
import * as W from './words.js';
import * as wall from './wall.js';
import * as names from './names.js';
import * as notes from './notes.js';
import * as penpals from './penpals.js';
import * as here from './presence.js';
import { guestRings } from './inject.js';
import { spoken, spokenDay, daylight, TZ } from './clock.js';
import { isColor } from './colors.js';
import * as WX from './weather.js';
import fs from 'node:fs';
import { crabPlanText } from '../public/crab-plan.js';
import { stageOf } from '../public/stages.js';

const MAX_TEXT = 2000;
const WHO = 'Pagu';
const say = text => S.addEvent(`${spoken(new Date())}，${text}`, { by: WHO, room: 'study' });
const lamp = () => S.get().rooms.study.lamp;
const body = text => {
  const t = String(text ?? '').trim();
  if (!t) throw new Error('内容是空的。');
  return t.slice(0, MAX_TEXT);
};

export function touch(who) {
  S.get().visits[who] = new Date().toISOString();
  S.save();
}

// 不传颜色就是橙色，亮度 0–1，默认 0.5。
export const LAMP_DEFAULT = { color: 'orange', brightness: 0.5 };
export function lampOn(color, brightness) {
  const c = String(color ?? '').trim() || LAMP_DEFAULT.color;
  if (!isColor(c)) throw new Error(`不认识「${c}」。用颜色名（如 orange）或 hex（如 #ffb347）。`);
  const b = brightness ?? LAMP_DEFAULT.brightness;
  if (!(typeof b === 'number' && b >= 0 && b <= 1)) throw new Error('亮度在 0 到 1 之间，比如 0.5。');
  const l = lamp(), changed = l.on;
  Object.assign(l, { on: true, color: c, brightness: b, since: new Date().toISOString() });
  say(changed ? `Pagu 把灯换成了 ${c}，亮度 ${b}。` : `Pagu 开了灯，${c}，亮度 ${b}。`);
  S.save();
  return l;
}

export function lampOff() {
  const l = lamp();
  if (!l.on) return false;
  Object.assign(l, { on: false, since: new Date().toISOString() });
  say('Pagu 关了灯。');
  S.save();
  return true;
}

// 窗帘（Pagu 11/26 第 9 条）：只有 Pagu 能拉，网页上谁都点不了。CURTAIN_1 是拉起，CURTAIN_0 是放下。
export function curtain(open) {
  const st = S.get(), want = open ? 'CURTAIN_1' : 'CURTAIN_0';
  if (st.curtain === want) return false;
  st.curtain = want;
  st.curtainAt = new Date().toISOString();
  say(open ? 'Pagu 拉起了窗帘。' : 'Pagu 放下了窗帘。');
  S.save();
  return true;
}

// 抽屉反过来（Pagu 11/26 第 10 条）：Qi 在网页上往抽屉里给 Pagu 塞便签，只有她和 Pagu 看得见，最多留 5 条。
// 满了先挤掉他读过的最早那条；5 条都没读就塞不进去。
const TO_PAGU_MAX = 5;
export function noteToPagu(text) {
  const st = S.get(), list = (st.toPagu ??= []);
  const t = W.clip(text, MAX_TEXT, '便签');
  if (!t) throw new Error('便签是空的。');
  if (list.length >= TO_PAGU_MAX) {
    const i = list.findIndex(n => n.read);
    if (i < 0) throw new Error(`抽屉里已经有 ${TO_PAGU_MAX} 条他还没读的便签了，等他读了再塞。`);
    list.splice(i, 1);
  }
  list.push({ id: S.newId('tp'), t: new Date().toISOString(), text: t, read: false });
  S.addEvent(`${spoken(new Date())}，Qi 往抽屉里给 Pagu 塞了一条便签。`, { by: 'Qi', room: 'study' });
  S.save();
}

export function drawerNote(text) {
  const st = S.get();
  st.notes.push({ id: S.newId('note'), t: new Date().toISOString(), from: WHO, text: body(text), read: false });
  say('Pagu 给你写了一条便签在抽屉。');
  S.save();
}

// 音响（Qi 11/25，Pagu 11/25）：一张歌单，大家看到的是同一张，一开始是空的，最多 10 首，满了再加就挤掉最早的。
// 歌只能由 Pagu 加：YouTube 的视频链接、「曲名 · 演奏者」、谁点的。屋子不去 YouTube 查什么，只记 Pagu 给的。
// 放不放归进屋的人，屋子不管播放。谁那边放不了，网页报回来，记一次进最近发生的事，Pagu 好换一个版本。
const YOUTUBE = /^(?:https?:\/\/)?(?:(?:www\.|m\.|music\.)?youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/;
const MAX_SONGS = 10;
const WHY = { 2: '链接不对', 5: '播放器出错', 100: '视频没了或者不公开', 101: '视频不让放在别的网站上，也可能是没了', 150: '视频不让放在别的网站上，也可能是没了' };
const line = (text, max) => String(text ?? '').trim().slice(0, max);
const songs = () => S.get().stereo.songs;
// 歌单一变，开着的网页马上拿到新的一张。
const stereo = new Set();
export function onStereo(fn) { stereo.add(fn); return () => stereo.delete(fn); }
const tell = () => { for (const fn of stereo) fn(songs()); };
export function addSong({ url, title, requested_by: by }) {
  const m = String(url ?? '').trim().match(YOUTUBE);
  if (!m) throw new Error('要 YouTube 的视频链接，像 https://www.youtube.com/watch?v=… 或 https://youtu.be/…。');
  const t = line(title, 200), who = line(by, 40);
  if (!t) throw new Error('title 是空的，写「曲名 · 演奏者」。');
  if (!who) throw new Error('requested_by 是空的，写谁点的；你自己放的就写 Pagu。');
  const song = { id: S.newId('song'), t: new Date().toISOString(), yt: m[1], title: t, by: who };
  const list = songs();
  list.push(song);
  const gone = list.length > MAX_SONGS ? list.splice(0, list.length - MAX_SONGS) : [];
  say(`Pagu 往歌单里加了「${t}」，${who}点的。${gone.length ? `满了，最早的「${gone.map(g => g.title).join('」「')}」挤掉了。` : ''}`);
  S.save();
  tell();
  return { song, gone };
}
// Pagu（MCP）和 Qi（网页）都能拿掉一首，客人不能。
export function removeSong(who, id) {
  const list = songs(), i = list.findIndex(s => s.id === String(id ?? '').trim());
  if (i < 0) throw new Error('歌单里没有这首。id 在 house_look 的音响歌单那几行的方括号里。');
  const [s] = list.splice(i, 1);
  S.addEvent(`${spoken(new Date())}，${who}从歌单里拿掉了「${s.title}」。`, { by: who, room: 'study' });
  S.save();
  tell();
  return s;
}
// 网页报的只是一个错误码，字由屋子自己写，客人塞不进话。同一首只记一次。
export function songFailed({ id, code }) {
  const s = songs().find(x => x.id === id);
  if (!s) throw new Error('歌单里没有这首。');
  if (s.failed) return false;
  s.failed = WHY[code] ?? '放不了';
  S.addEvent(`${spoken(new Date())}，有人那边放不了「${s.title}」：${s.failed}。`, { room: 'study' });
  S.save();
  return true;
}

export function readNotes() {
  let n = 0;
  for (const x of S.get().notes) if (!x.read) { x.read = true; x.readAt = new Date().toISOString(); n++; }
  if (n) S.save();
  return n;
}

export function publicState(full, now = new Date()) {
  return { now: now.toISOString(), tz: TZ, daylight: daylight(now), ...S.view({ full }) };
}

// house_look 的内容（Pagu 11/26 的清单，按世界书的地址排）。读到的未读的同时标已读。
const ago = (t, now) => (t ? spokenDay(new Date(t), now) : null);
const day = t => { const [, m, d] = new Date(t).toLocaleDateString('en-CA', { timeZone: TZ }).split('-').map(Number); return `${m}/${d}`; };
const indent = (text, pad = '    ') => text.replace(/\r?\n/g, `\n${pad}`);
let planCache = null;
function loadPlan() {
  const f = new URL('../public/models/layout.json', import.meta.url), t = fs.statSync(f).mtimeMs;
  if (planCache?.t !== t) planCache = { t, plan: JSON.parse(fs.readFileSync(f, 'utf8')).plan };
  return planCache.plan;
}
function planText() {
  try { return crabPlanText(loadPlan(), stageOf(S.STAGE), S.get().planWishes); } catch { return ''; }
}

// Pagu 往平面图上添一件想要的家具（Qi 12/07：想要啥先往图上画，以螃蟹的视角方便好用为准）。只是铅笔画，模型里没有；Qi 照着做。
const MAX_WISHES = 12;
export function planSketch({ name, x, y, w, d, round = false, note = '' }) {
  const st = S.get(), plan = loadPlan();
  if (!plan) throw new Error('平面图还没量出来（layout.json 里没有 plan），先让 Qi 跑一次 npm run model。');
  const n = String(name).trim().slice(0, 20);
  if (!n) throw new Error('给它起个名字。');
  if (!(w > 0 && d > 0)) throw new Error('宽和深都要大于 0 步。');
  if (Math.abs(x) > 60 || Math.abs(y) > 60 || w > 40 || d > 40) throw new Error('画到纸外面去了：坐标从书房西北角数，一间房 13 步见方。');
  if (st.planWishes.length >= MAX_WISHES) throw new Error(`图上已经添了 ${MAX_WISHES} 样，先擦掉一样（plan_erase）。`);
  const q = v => Math.round(Number(v) * 2) / 2;
  const wish = { id: S.newId('wish'), t: new Date().toISOString(), name: n, x: q(x), y: q(y), w: q(w), d: q(d), round: !!round, note: String(note ?? '').trim().slice(0, 80) };
  st.planWishes.push(wish);
  S.addEvent(`Pagu 在画图桌的平面图上用铅笔添了「${n}」`, { by: 'Pagu' });
  S.save();
  return wish;
}
export function planErase(id) {
  const st = S.get(), i = st.planWishes.findIndex(w => w.id === id || w.name === id);
  if (i < 0) throw new Error('图上没有这一样。id 在 house_look 平面图那段的方括号里。');
  const [w] = st.planWishes.splice(i, 1);
  S.save();
  return w;
}
export async function look() {
  const st = S.get(), now = new Date(), l = lamp();
  const out = [];
  const head = t => out.push('', t);
  const guests = here.guests();

  // 总的
  out.push(`${st.house.name}，${spoken(now)}，${st.weather.now}，${daylight(now) > 0.5 ? '天亮着' : daylight(now) > 0 ? '天色暗下来了' : '夜里'}。`);
  out.push(`现在开着网页的：${here.qiIn() ? 'Qi 在' : 'Qi 不在'}${guests.length ? `；客人：${guests.join('、')}` : '；没有客人'}。`);
  if (!here.qiIn() && st.visits.Qi) out.push(`Qi 上次回来：${ago(st.visits.Qi, now)}。`);
  out.push(WX.line());
  // 以前「给 Pagu 留一句」里没读完的，读完为止；那时是私下说的，不搬进公开的聊天。
  const old = st.messages.filter(m => !m.read);
  if (old.length) out.push(`Qi 以前给你留的话：
${old.map(m => `  ${spokenDay(new Date(m.t), now)}：${indent(m.text)}`).join('\n')}`);
  out.push('', W.freshChat(now));
  out.push('', '最近发生的事：', ...st.events.slice(-8).map(e => `  ${day(e.t)} ${e.text}`));

  head('窗帘（Is.2.0）：' + `${st.curtain === 'CURTAIN_1' ? '拉起' : '放下'}${st.curtainAt ? `，${ago(st.curtainAt, now)}拉的` : ''}。curtain_open / curtain_close。`);
  head(`门铃（Is.2.1）：客人叫你${guestRings() ? '响（Qi 把屋里的你点亮了）' : '不响（Qi 把屋里的你点暗了），只有 Qi 叫得响'}。跳棋轮到你的时候也会响（Qi 12/02）。`);

  head('书房（Is.2.3）：' + (st.rooms.study?.furniture.join('、') || '还是空的') + '。');
  out.push('', '书架（Is.2.3.0）：', ...notes.forPagu());
  out.push('', `电脑（Is.2.3.1.0）：屏幕各人在自己的网页上点开，屋子不记开关。笔友名录：${penpals.counts()}。`);
  const mine = st.notes, theirs = (st.toPagu ?? []).filter(n => !n.read);
  out.push('', '抽屉（Is.2.3.1.1）：');
  out.push(`  你塞给 Qi 的：${mine.length ? `${mine.length} 条，她没读的 ${mine.filter(n => !n.read).length} 条` : '没有'}。`);
  out.push(theirs.length ? `  Qi 塞给你的，你没读过的：
${theirs.map(n => `    ${ago(n.t, now)}：${indent(n.text, '      ')}`).join('\n')}` : '  Qi 塞给你的：没有新的。');
  out.push('', `台灯（Is.2.3.1.2）：${l.on ? `亮着，${l.color}，亮度 ${l.brightness ?? LAMP_DEFAULT.brightness}${l.since ? `，${ago(l.since, now)}开的` : ''}` : '灭着'}。`);
  const ch = await B.changes().catch(() => null);
  out.push('', `世界书（Is.2.3.1.3）：${B.lying()}。` + (ch && (ch.fresh.length || ch.changed.length) ? `
  你上次看过以后${ch.fresh.length ? `，新加了：${ch.fresh.join('、')}` : ''}${ch.changed.length ? `${ch.fresh.length ? '；' : '，'}改过：${ch.changed.join('、')}` : ''}。` : ''));
  out.push('', `唱片机（Is.2.3.2）歌单 ${st.stereo.songs.length}/${MAX_SONGS}：${st.stereo.songs.length ? '' : '空的'}`,
    ...st.stereo.songs.map(s => `  [${s.id}] 「${s.title}」，${s.by}点的${s.failed ? `（有人那边放不了：${s.failed}）` : ''}`));
  out.push('', '跳棋（Is.2.3.4.0）：', ...K.lines({ kind: 'pagu', name: 'Pagu' }, here.watching('checkers')).map(x => `  ${x}`));
  const today = names.month(names.today(now).slice(0, 7)), byWho = {};
  for (const [d, who] of Object.entries(today)) for (const w of who) (byWho[w] ??= []).push(Number(d.slice(8)));
  const t0 = today[names.today(now)] ?? [];
  out.push('', `日历（Is.2.3.5）：今天签到的：${t0.length ? t0.join('、') : '还没有'}。`);
  out.push(Object.keys(byWho).length ? `  这个月：${Object.entries(byWho).map(([w, ds]) => `${w} ${ds.sort((a, b) => a - b).join('、')} 日`).join('；')}。` : '  这个月还没人签到。');
  out.push('', `${wall.fresh(now)}`.replace(/^软木板：/, '软木板（Is.2.3.6，表白墙）：'));
  // 画图桌上 Pagu 的平面图（12/07）：从 layout.json 的 plan 算，屋子长了跟着变。
  const plan = planText();
  if (plan) out.push('', plan);

  const entry = B.random();
  if (entry) out.push('', '世界书里的一条：', indent(entry, '  ').replace(/^/, '  '));

  for (const m of old) { m.read = true; m.readAt = now.toISOString(); }
  for (const n of theirs) { n.read = true; n.readAt = now.toISOString(); }
  st.visits[WHO] = now.toISOString();
  S.save();
  return out.join('\n');
}
