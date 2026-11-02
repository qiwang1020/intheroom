// 机械时间：只跑规则，不调用任何 AI。没人的时候屋子也在变。
import * as S from './state.js';

export const TZ = process.env.HOUSE_TZ ?? 'Europe/Rome';
const LIGHT_HOURS = Number(process.env.LIGHT_HOURS ?? 6); // 进房后几小时灯自己灭
const DRY_HOURS = 8;                                       // 雨停后几小时地上的水干
const RAIN_CHANCE = 0.12;                                  // 每个三小时段下雨的概率
const HOUR = 3600e3;

const CN = ['十二', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十', '十一'];

// 「下午四点」「凌晨两点半」这样的说法。
export function spoken(date) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: 'numeric', minute: 'numeric', hourCycle: 'h23' })
    .formatToParts(date).map(p => [p.type, Number(p.value)]));
  const h = parts.hour, m = parts.minute;
  const part = h < 5 ? '凌晨' : h < 9 ? '早上' : h < 12 ? '上午' : h < 13 ? '中午' : h < 18 ? '下午' : h < 20 ? '傍晚' : '晚上';
  // 过了三刻就说下一个钟点。
  const hh = m >= 45 ? (h + 1) % 24 : h;
  const tail = m >= 15 && m < 45 ? '半' : '';
  if (hh === 0) return `半夜十二点${tail}`;
  const p = m >= 45 ? (hh < 5 ? '凌晨' : hh < 9 ? '早上' : hh < 12 ? '上午' : hh < 13 ? '中午' : hh < 18 ? '下午' : hh < 20 ? '傍晚' : '晚上') : part;
  return `${p}${CN[hh % 12]}点${tail}`;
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
  let changed = false;
  const say = (text, room) => { S.addEvent(`${spoken(now)}，${text}`, { room, at: now }); changed = true; };
  const rooms = Object.values(st.rooms);

  // 灯：进房的人走了很久，灯就灭了。
  for (const r of rooms) {
    if (r.lightOn && r.occupant && now - new Date(r.occupant.since) > LIGHT_HOURS * HOUR) {
      r.lightOn = false;
      say(`${r.name}的灯灭了。`, r.id);
    }
  }

  // 雨：开始下就从窗漏进来，停了几小时地上才干。
  const w = weatherAt(now);
  if (w !== st.weather.now) {
    st.weather = { now: w, since: now.toISOString() };
    if (w === '雨') {
      say('下雨了。');
      for (const r of rooms.filter(r => r.window)) {
        const win = r.fixtures?.find(f => f.id === 'window')?.name ?? '窗';
        r.conditions.wet = now.toISOString();
        say(`雨从${win}漏进了${r.name}。`, r.id);
      }
    } else {
      say('雨停了。');
    }
    changed = true;
  }
  if (w === '晴') {
    for (const r of rooms.filter(r => r.conditions?.wet)) {
      if (now - new Date(st.weather.since) > DRY_HOURS * HOUR) {
        delete r.conditions.wet;
        say(`${r.name}地上的水干了。`, r.id);
      }
    }
  }

  // 地基：没封顶的每满一周提一次。
  for (const p of Object.values(st.plans).filter(p => p.status === 'open')) {
    const weeks = Math.floor((now - new Date(p.opened)) / (7 * 24 * HOUR));
    if (weeks > (p.weeksNoted ?? 0)) {
      p.weeksNoted = weeks;
      say(`「${p.name}」的地基已经裸着${weeks === 1 ? '一' : weeks < 12 ? CN[weeks] : weeks}周了。`, null);
    }
  }

  if (changed) S.save();
  return changed;
}

export function start() {
  const every = Number(process.env.TICK_MINUTES ?? 5) * 60e3;
  tick();
  return setInterval(() => { try { tick(); } catch (e) { console.error('tick', e); } }, every);
}
