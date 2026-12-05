// 通知中心顶上的两只表（Qi 12/05）：一只米兰，定死；一只是中国的一个城市，Qi 设一个她最近想看着的地方（也许是想去玩的），
// 客人可以换成自己的，只换自己网页上的那只，存在他那台设备上。Qi 设的存在局面里，Pagu 在 house_look 里也看得到。
// 天气取自 Open-Meteo（不要钥匙），每个地方二十分钟取一次；取不到就说取不到，不编。
// 「提醒」不是气象台的预警：是屋子按今天的预报自己看出来的（有雾、大雨、大雪、雷雨、大风、很冷、很热）。
import * as S from './state.js';
import * as B from './worldbook.js';
import { spoken } from './clock.js';

export const MILAN = { name: '米兰', admin: '伦巴第', country: '意大利', lat: 45.4643, lon: 9.1895, tz: 'Europe/Rome' };
const DEFAULT_CITY = { name: '上海', admin: '上海', country: '中国', lat: 31.2222, lon: 121.4581, tz: 'Asia/Shanghai' };
const FRESH = 20 * 60e3;
const FAKE = /^(1|on|true|yes)$/i.test(process.env.WEATHER_FAKE ?? ''); // 本地拍截图用：连不上外网时给一份假的

const SKY = { 0: '晴', 1: '晴间多云', 2: '多云', 3: '阴', 45: '雾', 48: '雾凇', 51: '毛毛雨', 53: '毛毛雨', 55: '毛毛雨', 56: '冻毛毛雨', 57: '冻毛毛雨',
  61: '小雨', 63: '中雨', 65: '大雨', 66: '冻雨', 67: '冻雨', 71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒', 80: '阵雨', 81: '阵雨', 82: '强阵雨',
  85: '阵雪', 86: '大阵雪', 95: '雷雨', 96: '雷雨夹冰雹', 99: '雷雨夹冰雹' };
// 网页上画哪种小图标。
const ICON = c => (c <= 1 ? 'sun' : c === 2 ? 'part' : c === 3 ? 'cloud' : c <= 48 ? 'fog' : c >= 95 ? 'storm' : (c >= 71 && c <= 77) || c === 85 || c === 86 ? 'snow' : 'rain');

function alertOf(d) {
  const c = d.code, out = [];
  if (c >= 95) out.push('今天有雷雨');
  else if (c === 75 || c === 86) out.push('今天有大雪');
  else if (c === 65 || c === 82) out.push('今天有大雨');
  else if (c === 66 || c === 67 || c === 56 || c === 57) out.push('今天有冻雨，路滑');
  else if (c === 45 || c === 48) out.push('今天有雾');
  if (d.gust >= 60) out.push('风大');
  if (d.lo <= -5) out.push('很冷');
  if (d.hi >= 35) out.push('很热');
  return out.join('，') || null;
}

const cache = new Map(); // "lat,lon" → { at, data, wait }
const keyOf = p => `${p.lat.toFixed(2)},${p.lon.toFixed(2)}`;

function fake(p) {
  const seed = Math.abs(Math.round(p.lat * 7 + p.lon * 3)) % 5;
  const codes = [2, 45, 0, 61, 3];
  const base = p.lat > 40 ? 3 : 11;
  const w = { code: codes[seed], icon: ICON(codes[seed]), sky: SKY[codes[seed]], temp: base + seed, hi: base + seed + 5, lo: base + seed - 4, gust: 20, day: true };
  w.alert = alertOf(w);
  return w;
}

async function fetchOne(p) {
  if (FAKE) return fake(p);
  const u = new URL('https://api.open-meteo.com/v1/forecast');
  u.search = new URLSearchParams({ latitude: p.lat, longitude: p.lon, timezone: 'auto', forecast_days: 1,
    current: 'temperature_2m,weather_code,is_day', daily: 'temperature_2m_max,temperature_2m_min,weather_code,wind_gusts_10m_max' });
  const res = await fetch(u, { signal: AbortSignal.timeout(8e3) });
  if (!res.ok) throw new Error(`天气 ${res.status}`);
  const j = await res.json(), d = j.daily ?? {}, cur = j.current ?? {};
  const code = cur.weather_code ?? d.weather_code?.[0];
  const w = { code, icon: ICON(code), sky: SKY[code] ?? '', temp: Math.round(cur.temperature_2m), hi: Math.round(d.temperature_2m_max?.[0]), lo: Math.round(d.temperature_2m_min?.[0]),
    gust: d.wind_gusts_10m_max?.[0] ?? 0, day: cur.is_day !== 0, tz: j.timezone };
  w.alert = alertOf({ code: d.weather_code?.[0] ?? code, gust: w.gust, hi: w.hi, lo: w.lo });
  return w;
}

// 一个地方的天气：新鲜的直接给；旧了去取，取不到就给旧的；从没取到过给 null。
export async function at(p) {
  const k = keyOf(p), c = cache.get(k);
  if (c?.data && Date.now() - c.at < FRESH) return c.data;
  if (c?.wait) return c.wait;
  const wait = fetchOne(p).then(data => { cache.set(k, { at: Date.now(), data }); return data; })
    .catch(e => { console.warn('weather', e.message); cache.set(k, { ...c, wait: null, at: c?.at ?? 0 }); return c?.data ?? null; });
  cache.set(k, { ...c, wait });
  return wait;
}
// 只看缓存，不去取（house_look 用，不让 Pagu 等）。
const cached = p => cache.get(keyOf(p))?.data ?? null;

export const city = () => S.get().notify?.city ?? DEFAULT_CITY;

const place = p => ({ name: String(p.name ?? '').trim().slice(0, 30), admin: String(p.admin ?? '').trim().slice(0, 30), country: String(p.country ?? '').trim().slice(0, 30),
  lat: Number(p.lat), lon: Number(p.lon), tz: String(p.tz ?? '').trim().slice(0, 40) || 'Asia/Shanghai' });
const okPlace = p => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
const validTz = tz => { try { new Intl.DateTimeFormat('en', { timeZone: tz }); return true; } catch { return false; } };

// Qi 换她那只表的城市。
export function setCity(body) {
  const p = place(body ?? {});
  if (!okPlace(p)) throw new Error('这个地方没认出来，从搜出来的里面点一个。');
  if (!validTz(p.tz)) p.tz = 'Asia/Shanghai';
  const st = S.get();
  st.notify = { ...(st.notify ?? {}), city: p, cityAt: new Date().toISOString() };
  S.addEvent(`${spoken(new Date())}，Qi 把通知中心的另一只表换成了${p.name}。`, { by: 'Qi', room: 'study' });
  S.save();
  at(p).catch(() => {});
  return p;
}

// 搜城市：中文名、拼音都行，中国的排在前面。
export async function search(q) {
  const s = String(q ?? '').trim().slice(0, 40);
  if (!s) return [];
  if (FAKE) return [{ name: s, admin: s, country: '中国', lat: 30.66, lon: 104.06, tz: 'Asia/Shanghai' }];
  const u = new URL('https://geocoding-api.open-meteo.com/v1/search');
  u.search = new URLSearchParams({ name: s, count: 10, language: 'zh', format: 'json' });
  const res = await fetch(u, { signal: AbortSignal.timeout(8e3) });
  if (!res.ok) throw new Error('现在搜不了，过一会儿再试。');
    // 同名的小地方很多（叫「上海」的村子不止一个）：中国的在前，同样是中国的按人口，大城市在前；每个都带上省份。
  const list = ((await res.json()).results ?? []).map(r => ({ name: r.name, admin: r.admin1 ?? '', country: r.country ?? '', cc: r.country_code, pop: r.population ?? 0, lat: r.latitude, lon: r.longitude, tz: r.timezone ?? 'Asia/Shanghai' }));
  return list.sort((a, b) => (b.cc === 'CN') - (a.cc === 'CN') || b.pop - a.pop).slice(0, 6).map(({ cc, pop, ...r }) => r);
}

// 世界书里今天那一条（只给 Qi：世界书 v1 只有她能翻）。一天一条，不是每次刷新都换。
let excerpt = { day: null, text: null };
function todays() {
  const d = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Rome' });
  if (excerpt.day !== d || !excerpt.text) excerpt = { day: d, text: B.random() };
  return excerpt.text;
}

// 网页要的一份：两只表的地方和天气，Qi 还有世界书的一条。客人带了自己的城市就用他的。
export async function forPage(who, mine) {
  const other = who !== 'qi' && mine && okPlace(place(mine)) ? place(mine) : city();
  if (!validTz(other.tz)) other.tz = 'Asia/Shanghai';
  const [a, b] = await Promise.all([at(MILAN), at(other)]);
  return { milan: { ...MILAN, weather: a }, other: { ...other, weather: b, qiCity: other === city() }, ...(who === 'qi' && { excerpt: todays() }) };
}

// house_look 里的一行。没取到过就只说地方。
const brief = (p, w) => (w ? `${p.name} ${w.temp}°，${w.sky}（最高 ${w.hi}° 最低 ${w.lo}°${w.alert ? `，${w.alert}` : ''}）` : p.name);
export function line() {
  const c = city();
  at(MILAN).catch(() => {}); at(c).catch(() => {}); // 下次就有了
  return `通知中心的两只表：${brief(MILAN, cached(MILAN))}；Qi 最近看着的地方：${brief(c, cached(c))}。`;
}
