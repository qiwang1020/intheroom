// 机械时间：只跑规则，不调用任何 AI。没人的时候屋子也在变。
// 夜里只暗环境光，台灯只听 Pagu 的。
import * as S from './state.js';

export const TZ = process.env.HOUSE_TZ ?? 'Europe/Rome';
const RAIN_CHANCE = 0.12; // 每个三小时段下雨的概率
const HOUR = 3600e3;

const CN = ['十二', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十', '十一'];
const partOfDay = h => (h < 5 ? '凌晨' : h < 9 ? '早上' : h < 12 ? '上午' : h < 13 ? '中午' : h < 18 ? '下午' : h < 20 ? '傍晚' : '晚上');

function clockIn(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
    .formatToParts(date).map(p => [p.type, Number(p.value)]));
  return { h: parts.hour, m: parts.minute };
}
const dayIn = date => date.toLocaleDateString('en-CA', { timeZone: TZ });

// 「下午四点」「凌晨两点半」这样的说法。过了三刻就说下一个钟点。
export function spoken(date) {
  const { h, m } = clockIn(date);
  const hh = m >= 45 ? (h + 1) % 24 : h;
  const tail = m >= 15 && m < 45 ? '半' : '';
  if (hh === 0) return `半夜十二点${tail}`;
  return `${partOfDay(hh)}${CN[hh % 12]}点${tail}`;
}

// 带上是哪天：今天不说，昨天说昨天，再早说日期。
export function spokenDay(date, now = new Date()) {
  const d = Math.round((new Date(dayIn(now)) - new Date(dayIn(date))) / (24 * HOUR));
  if (d === 0) return spoken(date);
  if (d === 1) return `昨天${spoken(date)}`;
  const [, month, day] = dayIn(date).split('-').map(Number);
  return `${month} 月 ${day} 日${spoken(date)}`;
}

// 天亮的程度，0 是夜里，1 是白天。六点到八点亮起来，十七点到十九点暗下去。
export function daylight(now = new Date()) {
  const { h, m } = clockIn(now);
  const t = h + m / 60;
  const ramp = (a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));
  return Math.round(ramp(6, 8) * (1 - ramp(17, 19)) * 100) / 100;
}

// 天气是按日期算出来的，不接天气 API：同一个三小时段，算几遍都是同一个结果。
function weatherAt(date) {
  const block = Math.floor(date.getTime() / (3 * HOUR));
  let x = block ^ 0x9e3779b9;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b);
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35);
  x ^= x >>> 16;
  return (x >>> 0) / 2 ** 32 < RAIN_CHANCE ? '雨' : '晴';
}

export function tick(now = new Date()) {
  const st = S.get();
  const w = weatherAt(now);
  if (w === st.weather.now) return false;
  st.weather = { now: w, since: now.toISOString() };
  S.addEvent(`${spoken(now)}，${w === '雨' ? '下雨了' : '雨停了'}。`, { at: now });
  S.save();
  return true;
}

export function start() {
  const every = Number(process.env.TICK_MINUTES ?? 5) * 60e3;
  tick();
  return setInterval(() => { try { tick(); } catch (e) { console.error('tick', e); } }, every);
}
