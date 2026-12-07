// 通知中心（Qi 12/05，照她 iPhone 锁屏的样子）。
// 顶上一直有一条细细的表盘条：两只小表和温度。点一下，或者往下拖，展开成整个通知中心；不用屏幕顶边下拉，那会撞上手机自己的手势。
// 展开以后：最上面两只表盘，各配一份天气。左边米兰，定死；右边是中国的一个城市，Qi 设的大家都看得到，客人可以换成自己的，只换他自己这台设备上的。
// 下面是一张张通知：抽屉的便签、唱片机、跳棋、门铃、软木板、日历签到、世界书的一条。同一种的叠在一起，点开再展开；
// 点一张或往右划，走到那件东西跟前；往左划或者点 × 叉掉（叉掉只在这台设备上）。电脑上用鼠标拖也一样（Qi 12/05）。往上划、点底下的横条、按 Esc 收起来。
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = {
  get: (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
};
const DAY = 864e5;

const SWIPE = 80; // 划过这么远才算：往左清除，往右走过去
let swiping = false, redraw = false; // 正在划的时候不重画列表，划完再画
let ctx, wx = null, wxAt = 0, open = false, expanded = new Set(), clearArmed = false, picking = false;
let gone = new Set(store.get('house-nc-gone', []));
let seen = new Set(store.get('house-nc-seen', []));

// ---------- 图标 ----------
const SKY_ICON = {
  sun: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/>',
  moon: '<path d="M19 14.5A7.5 7.5 0 0 1 9.5 5a7.5 7.5 0 1 0 9.5 9.5Z"/>',
  part: '<path d="M8.5 6.2a4 4 0 0 1 6.9 2.3"/><path d="M8 4V2.6M3.6 8H2.2M4.9 4.9l-1-1"/><path d="M7 19h10.5a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.6A2.8 2.8 0 0 0 7 19Z"/>',
  cloud: '<path d="M6.5 19h11a4 4 0 0 0 .2-8 6 6 0 0 0-11.5 1.8A3.2 3.2 0 0 0 6.5 19Z"/>',
  fog: '<path d="M6.5 13h11a3.6 3.6 0 0 0 .2-7.2A5.5 5.5 0 0 0 7 7.4 2.9 2.9 0 0 0 6.5 13Z"/><path d="M4 16.5h16M6 20h12"/>',
  rain: '<path d="M6.5 14h11a3.8 3.8 0 0 0 .2-7.6A5.7 5.7 0 0 0 6.8 8.1 3 3 0 0 0 6.5 14Z"/><path d="M8 17l-1 3M12 17l-1 3M16 17l-1 3"/>',
  snow: '<path d="M6.5 14h11a3.8 3.8 0 0 0 .2-7.6A5.7 5.7 0 0 0 6.8 8.1 3 3 0 0 0 6.5 14Z"/><path d="M8 17.5v.01M12 19.5v.01M16 17.5v.01M10 21v.01M14 21v.01" stroke-width="2.4"/>',
  storm: '<path d="M6.5 14h11a3.8 3.8 0 0 0 .2-7.6A5.7 5.7 0 0 0 6.8 8.1 3 3 0 0 0 6.5 14Z"/><path d="M12.5 14.5l-2 3.5h3l-2 3.5"/>',
};
const skyIcon = w => {
  if (!w) return '';
  const k = !w.day && (w.icon === 'sun' || w.icon === 'part') ? 'moon' : w.icon;
  return `<svg class="nc-sky" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SKY_ICON[k] ?? SKY_ICON.cloud}</svg>`;
};
const SRC = {
  note: { name: '抽屉', icon: '<rect x="8" y="7" width="22" height="24" rx="2" fill="#fff6c9"/><path d="M12 14h14M12 19h14M12 24h9" stroke="#8a7a3c" stroke-width="1.6" stroke-linecap="round"/>', bg: '#e9b949' },
  song: { name: '唱片机', icon: '<circle cx="19" cy="19" r="12" fill="#151515" stroke="#3a3a3a"/><circle cx="19" cy="19" r="8.5" fill="none" stroke="#2c2c2c"/><circle cx="19" cy="19" r="4" fill="#f0a050"/><circle cx="19" cy="19" r="1" fill="#151515"/>', bg: '#000' },
  ck: { name: '跳棋', icon: '<path d="M19 6l3.3 5.7h6.6L25.6 17.4l3.3 5.7h-6.6L19 28.8l-3.3-5.7H9.1l3.3-5.7-3.3-5.7h6.6Z" fill="none" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/><circle cx="19" cy="17.4" r="2.4" fill="#f0a050"/>', bg: '#2f5f86' },
  bell: { name: '门铃', icon: '<path d="M12 25h14l-1.6-2.4V17a5.4 5.4 0 0 0-10.8 0v5.6Z" fill="#fff"/><path d="M17 27.4a2.2 2.2 0 0 0 4 0" stroke="#fff" stroke-width="1.6" stroke-linecap="round" fill="none"/>', bg: '#d9792c' },
  wall: { name: '软木板', icon: '<rect x="10" y="10" width="18" height="18" rx="1.5" fill="#ffe9a8" transform="rotate(-6 19 19)"/><circle cx="19" cy="11.5" r="2.2" fill="#c0392b"/>', bg: '#a97b4f' },
  cal: { name: '日历', icon: '', bg: '#fff' },
  wb: { name: '世界书', icon: '<path d="M8 11c4-1.6 7.5-1.4 11 .8 3.5-2.2 7-2.4 11-.8v16c-4-1.6-7.5-1.4-11 .8-3.5-2.2-7-2.4-11-.8Z" fill="#fbf3e2" stroke="#7a5a34" stroke-width="1.3" stroke-linejoin="round"/><path d="M19 11.8v16" stroke="#7a5a34" stroke-width="1.3"/>', bg: '#c9a36a' },
};
function iconOf(src, n) {
  const s = SRC[src];
  const inner = src === 'cal'
    ? `<text x="19" y="12.5" text-anchor="middle" font-size="6.5" fill="#e0443a" font-family="Helvetica, Arial, sans-serif">${esc(weekday())}</text><text x="19" y="29" text-anchor="middle" font-size="16" fill="#1d1b18" font-family="Helvetica, Arial, sans-serif" font-weight="300">${today().slice(8).replace(/^0/, '')}</text>`
    : s.icon;
  return `<span class="nc-icon" style="background:${s.bg}"><svg viewBox="0 0 38 38" aria-hidden="true">${inner}</svg>${n > 1 ? `<span class="nc-badge">${n}</span>` : ''}</span>`;
}

// ---------- 时间 ----------
const tz = () => ctx.state()?.tz ?? 'Europe/Rome';
const partsIn = (zone, d = new Date()) => Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: zone, hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' })
  .formatToParts(d).filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: tz() });
const weekday = () => new Date().toLocaleDateString('zh-CN', { timeZone: tz(), weekday: 'short' });
const dayOf = t => new Date(t).toLocaleDateString('en-CA', { timeZone: tz() });
const hm = (t, zone = tz()) => new Date(t).toLocaleTimeString('zh-CN', { timeZone: zone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function ago(c) {
  if (c.label) return c.label;
  const d = Date.now() - new Date(c.t);
  if (d < 60e3) return '刚刚';
  if (d < 3600e3) return `${Math.floor(d / 60e3)} 分钟前`;
  if (d < 4 * 3600e3) return `${Math.floor(d / 3600e3)} 小时前`;
  if (dayOf(c.t) === today()) return hm(c.t);
  if (dayOf(c.t) === dayOf(Date.now() - DAY)) return `昨天 ${hm(c.t)}`;
  const [, m, n] = dayOf(c.t).split('-').map(Number);
  return `${m}月${n}日`;
}

// ---------- 表盘 ----------
function face(zone, size, ticks = true) {
  const { hour: h, minute: m, second: s } = partsIn(zone);
  // 颜色写在 style 里（不靠样式表）。底色放在 svg 的背景上而不是圆的 fill：手机浏览器的夜间模式会把 SVG 里的深色图形当前景提亮成米色（Qi 12/06），深色背景它不动。
  const INK = '#f4f1ea', DIM = 'rgba(244,241,234,.45)', SEC = '#f0a050';
  const hand = (deg, len, w, c = INK) => `<line x1="0" y1="${len * 0.16}" x2="0" y2="${-len}" style="stroke:${c};stroke-width:${w};stroke-linecap:round" transform="rotate(${deg})"/>`;
  const marks = ticks ? Array.from({ length: 60 }, (_, i) => {
    const big = i % 5 === 0;
    return `<line x1="0" y1="${big ? -40 : -42}" x2="0" y2="-45" style="stroke:${big ? INK : DIM};stroke-width:${big ? 1.8 : 0.6}" transform="rotate(${i * 6})"/>`;
  }).join('') + [12, 3, 6, 9].map((n, i) => { const a = (i * Math.PI) / 2, r = 32; return `<text x="${Math.sin(a) * r}" y="${-Math.cos(a) * r + 4.5}" text-anchor="middle" style="fill:${INK};font:400 11px Helvetica, Arial, sans-serif">${n}</text>`; }).join('')
    : [0, 90, 180, 270].map(d => `<line x1="0" y1="-36" x2="0" y2="-44" style="stroke:${INK};stroke-width:5" transform="rotate(${d})"/>`).join('');
  return `<svg class="nc-face"${size ? ` width="${size}" height="${size}"` : ''} viewBox="-50 -50 100 100" style="background:#1e2026;border-radius:50%" aria-hidden="true">
    <circle r="48" style="fill:none;stroke:rgba(255,255,255,${ticks ? '.28' : '.85'});stroke-width:${ticks ? 1 : 5}"/>${marks}
    ${hand((h % 12) * 30 + m / 2, 24, ticks ? 3.6 : 8)}${hand(m * 6 + s / 10, 36, ticks ? 2.4 : 6)}${ticks ? hand(s * 6, 39, 1, SEC) : ''}
    <circle r="${ticks ? 2.6 : 6}" style="fill:${INK}"/>${ticks ? `<circle r="1.1" style="fill:${SEC}"/>` : ''}</svg>`;
}

// ---------- 通知 ----------
function cards() {
  const st = ctx.state();
  if (!st) return [];
  const qi = st.who === 'qi', me = qi ? 'Qi' : ctx.me(), mine = n => String(n ?? '').toLowerCase() === String(me).toLowerCase();
  const since = Date.now() - 7 * DAY, fresh = t => t && new Date(t).getTime() >= since;
  const out = [];
  const add = c => out.push(c);
  const startOfDay = new Date(`${today()}T00:00:00`).toISOString();
  // 抽屉：Pagu 塞给 Qi、她还没读的。
  if (qi) for (const n of st.notes ?? []) if (!n.read) add({ id: `note:${n.id}`, src: 'note', title: 'Pagu 往抽屉里塞了一张便签', body: n.text, t: n.t });
  // 唱片机：这一周 Pagu 放进歌单的。
  for (const s of st.stereo?.songs ?? []) if (fresh(s.t)) add({ id: `song:${s.id}`, src: 'song', title: `Pagu 放进歌单一首${s.by && s.by !== 'Pagu' ? `，${s.by}点的` : ''}`, body: s.title, t: s.t });
  // 跳棋：桌上那一盘到哪了。
  const g = st.checkers;
  if (g?.seats?.length) {
    const names = g.seats.map(s => s.name), seat = g.seats.findIndex(s => (qi ? s.kind === 'qi' : s.kind === 'guest' && mine(s.name)));
    const last = g.moves?.at(-1);
    if (g.over) { if (fresh(g.over.t)) add({ id: `ck:${g.id}:over`, src: 'ck', title: g.over.winner == null ? '这盘跳棋下完了' : `${names[g.over.winner]}赢了`, body: `${names.join('、')}，下了 ${g.moves.length} 步`, t: g.over.t }); }
    else if (g.started) add({ id: `ck:${g.id}:${g.moves.length}`, src: 'ck', title: g.turn === seat ? '跳棋轮到你走了' : `跳棋轮到${names[g.turn]}`,
      body: last ? `上一步：${names[last.seat]} ${last.path.join(' → ')}` : `${names.join('、')}开了一盘`, t: last?.t ?? g.started });
    else add({ id: `ck:${g.id}:sit${names.length}`, src: 'ck', title: `茶几边坐了 ${names.length} 个人`, body: `${names.join('、')}${seat === 0 && [2, 3, 4, 6].includes(names.length) ? '，可以开局了，你来按' : '，等开局'}`, t: g.t });
  }
  // 门铃：聊天里有人 @Pagu，和 Pagu 应的话。自己说的不算。
  for (const m of st.chat ?? []) {
    if (!fresh(m.t) || mine(m.name)) continue;
    if (m.name === 'Pagu') add({ id: `bell:${m.id}`, src: 'bell', title: 'Pagu 来了，在聊天里说', body: m.text, t: m.t });
    else if (/@\s*pagu/i.test(m.text)) add({ id: `bell:${m.id}`, src: 'bell', title: `${m.name} 按了门铃叫 Pagu`, body: m.text.replace(/@\s*pagu\s*/i, ''), t: m.t });
  }
  // 软木板：这一周别人贴的。
  for (const n of st.wall ?? []) if (fresh(n.t) && !mine(n.name)) add({ id: `wall:${n.id}`, src: 'wall', title: `${n.name} 贴了一张便利贴`, body: n.text, t: n.t });
  // 日历：今天谁签了到。
  const signed = st.stamps?.[today()] ?? [];
  if (signed.length) add({ id: `cal:${today()}:${signed.length}`, src: 'cal', title: '今天签到', body: `${signed.join('、')}${signed.some(mine) ? '' : ' · 你今天还没签'}`, t: startOfDay, label: '今天' });
  // 世界书：今天那一条（Qi 12/05：客人也看得到）。
  if (wx?.excerpt) {
    const [name, ...rest] = wx.excerpt.split('\n');
    add({ id: `wb:${today()}:${name}`, src: 'wb', title: name, body: rest.join('\n').trim(), t: startOfDay, label: '今天' });
  }
  return out.filter(c => !gone.has(c.id)).sort((a, b) => new Date(b.t) - new Date(a.t));
}
// 同一种的叠在一起，最新的在上面；组按最新的那张排。
function groups(list) {
  const by = new Map();
  for (const c of list) { if (!by.has(c.src)) by.set(c.src, []); by.get(c.src).push(c); }
  return [...by.values()];
}

// ---------- 画 ----------
const $ = s => document.querySelector(s);
const weatherLines = (p, w) => !w ? '<p class="nc-w muted">天气没取到</p>'
  : `<p class="nc-w">${skyIcon(w)}<span class="nc-temp">${w.temp}°</span></p>
     <p class="nc-w${w.alert ? ' alert' : ''}">${esc(w.alert ?? w.sky)}</p>
     <p class="nc-w muted">最高 ${w.hi}° 最低 ${w.lo}°</p>`;
function drawClocks() {
  const el = $('#nc-clocks');
  if (!el) return;
  const a = wx?.milan ?? { name: '米兰', tz: 'Europe/Rome' }, b = wx?.other ?? { name: '……', tz: 'Asia/Shanghai' };
  const qi = ctx.state()?.who === 'qi', mineCity = !qi && store.get('house-nc-city', null);
  const col = (p, change) => `<div class="nc-clock">${face(p.tz, 0)}
    <p class="nc-city">${change ? `<button type="button" id="nc-change" title="${qi ? '换成你最近想看着的地方，Pagu 也看得到' : '换成你想看的城市，只换你自己看到的'}">${esc(p.name)}<span aria-hidden="true"> ▾</span></button>` : esc(p.name)}
    <span class="muted">${hm(Date.now(), p.tz)}</span></p>
    ${change && p.admin && p.admin !== p.name ? `<p class="nc-w muted small" style="margin:-4px 0 4px">${esc([p.admin, p.country].filter(Boolean).join('，'))}</p>` : ''}
    ${weatherLines(p, p.weather)}
    ${change && !qi && !mineCity && wx?.other?.qiCity ? '<p class="nc-w muted small">Qi 在看的地方</p>' : ''}</div>`;
  el.innerHTML = col(a, false) + col(b, true);
}
function tickClocks() {
  // 只换指针那几样，不重画天气。
  const faces = document.querySelectorAll('#nc-clocks .nc-face'), zones = [wx?.milan?.tz ?? 'Europe/Rome', wx?.other?.tz ?? 'Asia/Shanghai'];
  faces.forEach((f, i) => { const t = document.createElement('template'); t.innerHTML = face(zones[i], 0); f.replaceWith(t.content.firstElementChild); });
  document.querySelectorAll('#nc-clocks .nc-city .muted').forEach((s, i) => { s.textContent = hm(Date.now(), zones[i]); });
  $('#nc-date').textContent = new Date().toLocaleDateString('zh-CN', { timeZone: tz(), month: 'long', day: 'numeric', weekday: 'short' }).replace(/\s/g, '');
  drawStrip();
}
function drawStrip() {
  const el = $('#nc-strip');
  if (!el) return;
  const zones = [wx?.milan?.tz ?? 'Europe/Rome', wx?.other?.tz ?? 'Asia/Shanghai'], ws = [wx?.milan?.weather, wx?.other?.weather];
  const fresh = cards().some(c => !seen.has(c.id));
  el.innerHTML = zones.map((z, i) => `<span class="nc-mini">${face(z, 15, false)}<span>${ws[i] ? `${ws[i].temp}°` : '–'}</span></span>`).join('')
    + `<span class="nc-dot"${fresh ? '' : ' hidden'}></span><svg class="nc-chev" viewBox="0 0 10 6" aria-hidden="true"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const names = [wx?.milan?.name ?? '米兰', wx?.other?.name ?? ''];
  el.setAttribute('aria-label', `通知中心：${names.map((n, i) => `${n} ${hm(Date.now(), zones[i])}${ws[i] ? ` ${ws[i].temp}度` : ''}`).join('，')}${fresh ? '，有新通知' : ''}`);
}
function card(c, n = 1, ghosts = 0) {
  return `<div class="nc-card-wrap${ghosts ? ` g${ghosts}` : ''}" data-id="${esc(c.id)}" data-src="${c.src}">
    <article class="nc-card" tabindex="0" role="button" aria-label="${esc(`${SRC[c.src].name}：${c.title}`)}">
      ${iconOf(c.src, n)}
      <div class="nc-text"><p class="nc-top"><b>${esc(c.title)}</b><span class="nc-when">${esc(ago(c))}</span></p>
      ${c.body ? `<p class="nc-body">${esc(c.body)}</p>` : ''}${n > 1 ? `<p class="nc-more">还有 ${n - 1} 条</p>` : ''}</div>
      <button type="button" class="nc-x" aria-label="叉掉" title="叉掉">×</button>
    </article><div class="nc-under" aria-hidden="true"><span class="go">打开</span><span class="del">清除</span></div>${Array.from({ length: ghosts }, (_, i) => `<div class="nc-ghost n${i + 1}"></div>`).join('')}</div>`;
}
function drawList() {
  const el = $('#nc-list');
  if (!el) return;
  if (swiping) { redraw = true; return; }
  const gs = groups(cards());
  el.innerHTML = gs.length ? gs.map(g => {
    const src = g[0].src;
    if (g.length > 1 && expanded.has(src)) return `<section class="nc-group open" data-src="${src}"><p class="nc-ghead"><span>${SRC[src].name}</span>
      <span><button type="button" class="nc-less">收起</button><button type="button" class="nc-gx" aria-label="这一组都叉掉" title="这一组都叉掉">×</button></span></p>${g.map(c => card(c)).join('')}</section>`;
    return `<section class="nc-group" data-src="${src}">${card(g[0], g.length, Math.min(2, g.length - 1))}</section>`;
  }).join('') : '<p class="nc-empty">没有新的通知</p>';
  $('#nc-clear').hidden = !gs.length;
  drawStrip();
}
function drawAll() { drawClocks(); tickClocks(); drawList(); drawPicker(); }

// ---------- 换城市 ----------
function drawPicker() {
  const el = $('#nc-pick');
  if (!el) return;
  el.hidden = !picking;
  if (!picking) return;
  const qi = ctx.state()?.who === 'qi', mineCity = store.get('house-nc-city', null);
  if (el.dataset.ready) return;
  el.dataset.ready = 1;
  el.innerHTML = `<form class="nc-search"><input name="q" type="text" placeholder="城市名，中文或拼音" aria-label="搜城市" autocomplete="off"><button class="nc-btn">搜</button></form>
    <p class="nc-hint">${qi ? '换成你最近想看着的地方。大家看到的右边这只都会换，Pagu 在 house_look 里也看得到。' : '只换你自己这台设备上看到的，别人看到的还是 Qi 设的。'}</p>
    <div class="nc-results"></div>${!qi && mineCity ? '<button type="button" class="nc-btn" id="nc-reset">换回 Qi 设的</button>' : ''}`;
  const f = el.querySelector('form'), out = el.querySelector('.nc-results');
  f.onsubmit = async e => {
    e.preventDefault();
    out.innerHTML = '<p class="nc-hint">在找……</p>';
    try {
      const res = await fetch(`/api/city?q=${encodeURIComponent(f.q.value)}`, { headers: { 'x-house-key': ctx.key() ?? '' } });
      const list = await res.json();
      if (!res.ok) throw new Error(list.error);
      out.innerHTML = list.length ? list.map((p, i) => `<button type="button" class="nc-place" data-i="${i}">${esc(p.name)}<span class="muted"> ${esc([p.admin, p.country].filter((x, k, a) => x && a.indexOf(x) === k && x !== p.name).join('，'))}</span></button>`).join('')
        : '<p class="nc-hint">没找到。换个写法试试。</p>';
      out.querySelectorAll('[data-i]').forEach(b => b.onclick = () => choose(list[b.dataset.i]));
    } catch (x) { out.innerHTML = `<p class="nc-hint err">${esc(x.message || '现在搜不了')}</p>`; }
  };
  el.querySelector('#nc-reset')?.addEventListener('click', () => { store.set('house-nc-city', null); closePicker(); loadWeather(true); });
  setTimeout(() => f.q.focus(), 50);
}
async function choose(p) {
  if (ctx.state()?.who === 'qi') {
    const res = await fetch('/api/notify/city', { method: 'POST', headers: { 'content-type': 'application/json', 'x-house-key': ctx.key() ?? '' }, body: JSON.stringify(p) });
    if (!res.ok) { $('#nc-pick .nc-results').innerHTML = `<p class="nc-hint err">${esc((await res.json()).error ?? '没换成')}</p>`; return; }
  } else store.set('house-nc-city', p);
  closePicker();
  loadWeather(true);
}
function closePicker() { picking = false; const el = $('#nc-pick'); if (el) { delete el.dataset.ready; el.innerHTML = ''; el.hidden = true; } }

// ---------- 天气 ----------
async function loadWeather(force = false) {
  if (!ctx.state()) return; // 访客没有钥匙也看天气（Qi 12/07）
  if (!force && wx && Date.now() - wxAt < 10 * 60e3) return;
  wxAt = Date.now();
  const mine = ctx.state().who !== 'qi' && store.get('house-nc-city', null);
  const q = mine ? `?${new URLSearchParams({ name: mine.name, admin: mine.admin ?? '', country: mine.country ?? '', lat: mine.lat, lon: mine.lon, tz: mine.tz ?? '' })}` : '';
  try {
    const res = await fetch(`/api/notify${q}`, { headers: { 'x-house-key': ctx.key() ?? '' } });
    if (res.ok) wx = await res.json();
  } catch {}
  drawStrip();
  if (open) { drawClocks(); tickClocks(); drawList(); }
}

// ---------- 开合 ----------
function setOpen(on) {
  open = on;
  const nc = $('#nc');
  nc.classList.toggle('on', on);
  nc.inert = !on;
  $('#nc-strip').setAttribute('aria-expanded', on);
  document.body.classList.toggle('nc-on', on);
  if (on) {
    drawAll();
    nc.scrollTop = 0;
    // 打开看过就不算新的了。
    for (const c of cards()) seen.add(c.id);
    store.set('house-nc-seen', [...seen].slice(-300));
    drawStrip();
    loadWeather();
    setTimeout(() => nc.querySelector('.nc-handle')?.focus({ preventScroll: true }), 300);
  } else {
    closePicker(); clearArmed = false; expanded.clear();
    $('#nc-strip').focus({ preventScroll: true });
  }
}
function dismiss(ids) {
  for (const id of ids) gone.add(id);
  store.set('house-nc-gone', [...gone].slice(-300));
  drawList();
}

// 往下拖表盘条，或者点一下：展开。
function wireStrip(el) {
  let y0 = null, dragged = false;
  el.addEventListener('pointerdown', e => { y0 = e.clientY; dragged = false; try { el.setPointerCapture(e.pointerId); } catch {} });
  el.addEventListener('pointermove', e => {
    if (y0 == null) return;
    const dy = e.clientY - y0;
    el.style.transform = dy > 0 ? `translateY(${Math.min(dy, 40) / 2}px)` : '';
    if (dy > 28 && !dragged) { dragged = true; y0 = null; el.style.transform = ''; setOpen(true); }
  });
  const end = () => { y0 = null; el.style.transform = ''; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
  el.addEventListener('click', () => { if (dragged) { dragged = false; return; } setOpen(!open); });
}

// 一张卡：往左划叉掉，往右划走过去；点一下叠着的展开、单张的走过去。
function wireList(list) {
  let drag = null;
  list.addEventListener('pointerdown', e => {
    const w = e.target.closest('.nc-card-wrap');
    if (!w || e.target.closest('button')) return;
    drag = { w, x: e.clientX, y: e.clientY, dx: 0, on: false, id: e.pointerId };
  });
  list.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (!drag.on) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { drag = null; return; }
      if (Math.abs(dx) < 10) return;
      drag.on = true;
      swiping = true;
      try { drag.w.setPointerCapture(e.pointerId); } catch {}
      drag.w.classList.add('dragging');
    }
    drag.dx = dx;
    drag.w.querySelector('.nc-card').style.transform = `translateX(${dx}px)`;
    drag.w.dataset.dir = dx < 0 ? 'del' : 'go';
    drag.w.classList.toggle('far', Math.abs(dx) > SWIPE);
  });
  const end = () => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.on) return;
    swiping = false;
    if (redraw) { redraw = false; setTimeout(drawList, 260); }
    d.w.classList.remove('dragging');
    d.w.dataset.swiped = '1';
    setTimeout(() => delete d.w.dataset.swiped, 50);
    d.w.classList.remove('far');
    if (d.dx < -SWIPE) out(d.w);
    else if (d.dx > SWIPE) { d.w.querySelector('.nc-card').style.transform = ''; openCard(d.w); }
    else d.w.querySelector('.nc-card').style.transform = '';
  };
  list.addEventListener('pointerup', end);
  list.addEventListener('pointercancel', end);
  const idsOf = w => {
    const g = w.closest('.nc-group');
    return g.classList.contains('open') ? [w.dataset.id] : groups(cards()).find(x => x[0].src === g.dataset.src).map(c => c.id);
  };
  // 走过去：叠着的走到最上面那张。
  const openCard = w => {
    const c = cards().find(x => x.id === w.dataset.id);
    if (!c) return;
    setOpen(false);
    ctx.jump(c.src, c);
  };
  const out = w => {
    const ids = idsOf(w);
    w.classList.add('out');
    setTimeout(() => dismiss(ids), 220);
  };
  list.addEventListener('click', e => {
    const w = e.target.closest('.nc-card-wrap'), g = e.target.closest('.nc-group');
    if (e.target.closest('.nc-less')) { expanded.delete(g.dataset.src); drawList(); return; }
    if (e.target.closest('.nc-gx')) { dismiss(groups(cards()).find(x => x[0].src === g.dataset.src).map(c => c.id)); expanded.delete(g.dataset.src); return; }
    if (!w || w.dataset.swiped) return;
    if (e.target.closest('.nc-x')) { out(w); return; }
    if (!g.classList.contains('open') && w.querySelector('.nc-badge')) { expanded.add(g.dataset.src); drawList(); return; }
    openCard(w);
  });
  list.addEventListener('keydown', e => {
    if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.nc-card')) { e.preventDefault(); e.target.click(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && e.target.matches('.nc-card')) out(e.target.closest('.nc-card-wrap'));
  });
}

// 往上划收起来：在底下的横条上，或者通知中心已经翻到最上面时在任何地方往上划。
function wirePanel(nc) {
  let y0 = null, top0 = 0;
  nc.addEventListener('pointerdown', e => {
    if (e.target.closest('.nc-card-wrap, input, button:not(.nc-handle), .nc-results')) return;
    y0 = e.clientY; top0 = nc.scrollTop;
  });
  nc.addEventListener('pointermove', e => {
    if (y0 == null) return;
    const dy = e.clientY - y0;
    const atEnd = nc.scrollTop + nc.clientHeight >= nc.scrollHeight - 2;
    if (dy < -70 && (atEnd || e.target.closest('.nc-handle')) && Math.abs(nc.scrollTop - top0) < 4) { y0 = null; setOpen(false); }
  });
  nc.addEventListener('pointerup', () => { y0 = null; });
  nc.addEventListener('click', e => {
    if (e.target.closest('.nc-handle')) return setOpen(false);
    // 电脑上点两边空的地方也收起来。
    if (e.target === nc) setOpen(false);
  });
  // 电脑上侧栏不盖满屏：点侧栏外面（屋子、别的按钮）也收起来。
  document.addEventListener('pointerdown', e => {
    if (!open || innerWidth <= 760 || e.target.closest('#nc, #nc-strip, dialog')) return;
    setOpen(false);
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && open && !document.querySelector('dialog[open]')) { if (picking) { closePicker(); } else setOpen(false); } });
  $('#nc-clear').addEventListener('click', () => {
    // 跟 iPhone 一样：先点一下变成「清除」，再点才清。
    if (!clearArmed) { clearArmed = true; $('#nc-clear').classList.add('armed'); $('#nc-clear').textContent = '清除'; setTimeout(() => { clearArmed = false; const b = $('#nc-clear'); if (b) { b.classList.remove('armed'); b.textContent = '×'; } }, 3000); return; }
    clearArmed = false; $('#nc-clear').classList.remove('armed'); $('#nc-clear').textContent = '×';
    dismiss(cards().map(c => c.id));
  });
  $('#nc-clocks').addEventListener('click', e => { if (e.target.closest('#nc-change')) { picking = !picking; if (!picking) closePicker(); drawPicker(); } });
}

export function startNotify(c) {
  ctx = c;
  const strip = Object.assign(document.createElement('button'), { id: 'nc-strip', type: 'button', hidden: true });
  strip.setAttribute('aria-controls', 'nc');
  strip.setAttribute('aria-expanded', 'false');
  const nc = Object.assign(document.createElement('div'), { id: 'nc', inert: true });
  nc.setAttribute('role', 'region');
  nc.setAttribute('aria-label', '通知中心');
  nc.innerHTML = `<div class="nc-inner">
    <p id="nc-date"></p>
    <div id="nc-clocks"></div>
    <div id="nc-pick" hidden></div>
    <div id="nc-door" hidden></div>
    <div class="nc-head"><h2>通知中心</h2><button type="button" id="nc-clear" aria-label="全部叉掉" title="全部叉掉">×</button></div>
    <div id="nc-list"></div>
    <button type="button" class="nc-handle" aria-label="收起通知中心"></button></div>`;
  document.body.append(strip, nc);
  wireStrip(strip);
  wireList(nc.querySelector('#nc-list'));
  wirePanel(nc);
  setInterval(() => { if (open) tickClocks(); else drawStrip(); }, 1000);
  setInterval(() => loadWeather(), 60e3);
}

// 局面刷新了（每 30 秒，或者谁做了什么）：条上的小点、开着的列表跟着换。
export function notifyRefresh() {
  if (!ctx) return;
  const st = ctx.state();
  $('#nc-strip').hidden = !st;
  if (!st) return;
  loadWeather();
  drawDoor();
  if (open) drawList(); else drawStrip();
}
// 访客的门（Qi 12/07）：只有 Qi 看得到这一行。开着谁都能不带钥匙进屋登记；关上只认钥匙。
function drawDoor() {
  const el = $('#nc-door'), st = ctx.state();
  if (!el) return;
  el.hidden = st?.who !== 'qi';
  if (el.hidden) return;
  el.innerHTML = `<span>访客的门${st.door ? '开着' : '关着，只认钥匙'}</span><button type="button" class="nc-btn">${st.door ? '关上' : '打开'}</button>`;
  el.querySelector('button').onclick = async e => {
    e.currentTarget.disabled = true;
    await fetch('/api/door', { method: 'POST', headers: { 'content-type': 'application/json', 'x-house-key': ctx.key() ?? '' }, body: JSON.stringify({ open: !st.door }) }).catch(() => {});
    st.door = !st.door;
    drawDoor();
  };
}
export const notifyOpen = () => open;
