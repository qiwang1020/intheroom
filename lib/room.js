// 书房里的装置：台灯、抽屉便签、留言、来访。MCP 和网页都走这里。
import * as S from './state.js';
import * as A from './agenda.js';
import { spoken, spokenDay, daylight, TZ } from './clock.js';
import { isColor } from './colors.js';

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

export function drawerNote(text) {
  const st = S.get();
  st.notes.push({ id: S.newId('note'), t: new Date().toISOString(), from: WHO, text: body(text), read: false });
  say('Pagu 给你写了一条便签在抽屉。');
  S.save();
}

export function readNotes() {
  let n = 0;
  for (const x of S.get().notes) if (!x.read) { x.read = true; x.readAt = new Date().toISOString(); n++; }
  if (n) S.save();
  return n;
}

export function leaveMessage(text) {
  const st = S.get();
  const m = { id: S.newId('msg'), t: new Date().toISOString(), from: 'Qi', text: body(text), read: false };
  st.messages.push(m);
  S.save();
  return m;
}

// 最后一次来访那句话：「Pagu 下午四点来过，灯留着，抽屉里有新便签」。
export function presence(now = new Date()) {
  const st = S.get();
  const t = st.visits[WHO];
  if (!t) return 'Pagu 还没来过。';
  const left = [];
  if (lamp().on) left.push('灯留着');
  if (st.notes.some(n => !n.read)) left.push('抽屉里有新便签');
  if (A.waitingFor('Qi').length) left.push('AGENDA 上有事等你');
  return `Pagu ${spokenDay(new Date(t), now)}来过${left.length ? `，${left.join('，')}` : ''}。`;
}

export function publicState(full, now = new Date()) {
  return { now: now.toISOString(), tz: TZ, daylight: daylight(now), presence: presence(now), ...S.view({ full }) };
}

// house_look 的内容。读到的未读留言同时标已读。
export function look() {
  const st = S.get(), now = new Date();
  const l = lamp();
  const lines = [
    `${st.house.name}，${spoken(now)}，${st.weather.now}，${daylight(now) > 0.5 ? '天亮着' : daylight(now) > 0 ? '天色暗下来了' : '夜里'}。`,
    '',
    '房间：',
    ...Object.values(st.rooms).map(r => `  ${r.name}：${r.furniture.join('、') || '还是空的'}。`),
    '',
    '装置：',
    `  台灯：${l.on ? `亮着，${l.color}，亮度 ${l.brightness ?? LAMP_DEFAULT.brightness}` : '灭着'}`,
    `  窗帘：${st.curtain === 'CURTAIN_1' ? '拉起' : '放下'}`,
    `  抽屉便签：${st.notes.length ? `${st.notes.length} 条，Qi 还没读的 ${st.notes.filter(n => !n.read).length} 条` : '没有'}`,
    '',
    'AGENDA：',
    A.describe(),
  ];
  const fresh = st.messages.filter(m => !m.read);
  lines.push('', fresh.length ? `Qi 给你留的话：\n${fresh.map(m => `  ${spokenDay(new Date(m.t), now)}：${m.text}`).join('\n')}` : 'Qi 没有新留言。');
  if (st.visits.Qi) lines.push(`Qi 上次回来：${spokenDay(new Date(st.visits.Qi), now)}`);
  lines.push('', '最近发生的事：', ...st.events.slice(-6).map(e => `  ${e.text}`));
  for (const m of fresh) { m.read = true; m.readAt = now.toISOString(); }
  st.visits[WHO] = now.toISOString();
  S.save();
  return lines.join('\n');
}
