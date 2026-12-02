// 读书（Qi 11/24）：把一本 PDF 竖着一页一页排进 box 里，看到哪页画哪页。文件由屋子的服务器给，页面不知道 Drive 的地址。
const CDN = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/';
let lib;
const load = () => (lib ??= import(`${CDN}build/pdf.min.mjs`).then(m => {
  m.GlobalWorkerOptions.workerSrc = `${CDN}build/pdf.worker.min.mjs`;
  return m;
}).catch(e => { lib = null; throw e; }));

// 只留字母、数字和汉字：标点、空格、换行断词、连字、重音写法不一样，也当作同一句。
const letters = c => c.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const plain = s => Array.from(s, letters).join('');

// 在整本的字里找一句，返回 [从, 到)。先找一模一样的，有好几处就要 far 说最近的那处；没有就找最像的一处（扫描认错字、漏字也能找到），不到六成像就算没有。
function locate(all, want, far) {
  let at = all.indexOf(want);
  for (let j = at; j >= 0; j = all.indexOf(want, j + 1)) if (far(j) < far(at)) at = j;
  if (at >= 0) return [at, at + want.length];
  const K = /\p{Script=Han}/u.test(want) ? 3 : 4, n = want.length - K + 1;
  if (n < 6) return null;
  const near = new Map(), hits = [], WIDE = 24;
  for (let i = 0; i < n; i++) {
    const gram = want.slice(i, i + K);
    for (let j = all.indexOf(gram); j >= 0; j = all.indexOf(gram, j + 1)) {
      const k = Math.floor((j - i) / WIDE);
      hits.push([k, j]);
      for (const x of [k, k + 1]) near.set(x, (near.get(x) ?? new Set()).add(i));
    }
  }
  let best = null, most = 0;
  for (const [k, set] of near) if (set.size > most) { best = k; most = set.size; }
  if (most < n * 0.6) return null;
  const js = hits.filter(([k]) => k === best || k === best - 1).map(h => h[1]).sort((a, b) => a - b);
  return [js[0], js.at(-1) + K];
}

// 返回 { zoom(倍数), go(页), page() 正看着第几页, pageOf(节点) 在第几页, find(一句, 大概第几页) → 'ok' | 'none' | 'scan', close() }。onPage(第几页, 一共几页) 在翻到新的一页时叫。
export function openReader(box, { url, headers, page = 1, onPage, onError }) {
  let doc, task, pages = [], now = 0, scale = 1, dead = false, watch, ratio = 1.4, pdfjs, marked = [], book, asked = 0, ready;
  const opened = new Promise(r => (ready = r));

  const width = () => Math.max(200, Math.round((box.clientWidth - 24) * scale));
  function size(p) {
    p.el.style.width = `${width()}px`;
    p.el.style.height = `${Math.round(width() * p.ratio)}px`;
  }
  function clear(p) {
    p.job?.cancel();
    p.text?.cancel?.();
    p.el.replaceChildren();
    p.job = p.text = null;
    p.drawn = 0;
  }
  async function draw(p) {
    const w = width();
    if (p.drawn === w) return;
    clear(p);
    p.drawn = w;
    const stale = () => dead || p.drawn !== w;
    try {
      const pg = await doc.getPage(p.n);
      if (stale()) return;
      const one = pg.getViewport({ scale: 1 });
      // 这一页和头一页不一样高时，上面的变了高矮，正在看的地方不跳。
      const was = p.el.offsetHeight, above = p.el.offsetTop + was <= box.scrollTop;
      p.ratio = one.height / one.width;
      size(p);
      if (above) box.scrollTop += p.el.offsetHeight - was;
      const vp = pg.getViewport({ scale: w / one.width }), dpr = Math.min(devicePixelRatio, 2);
      const cv = document.createElement('canvas');
      cv.width = Math.floor(vp.width * dpr);
      cv.height = Math.floor(vp.height * dpr);
      p.job = pg.render({ canvasContext: cv.getContext('2d'), viewport: vp, transform: dpr === 1 ? null : [dpr, 0, 0, dpr, 0, 0] });
      p.el.append(cv);
      await p.job.promise;
      if (stale()) return;
      // 看不见的一层字，盖在画面上，好选中、好抄。
      const layer = document.createElement('div');
      layer.className = 'textLayer';
      // pdf.js 按 PDF 自己的语言量字宽，这一层也要用同一种语言，不然跟着网页的中文换了字体，宽窄就对不上。
      const content = await pg.getTextContent();
      if (stale()) return;
      layer.lang = content.lang ?? '';
      layer.style.setProperty('--scale-factor', vp.scale);
      p.el.append(layer);
      p.text = new pdfjs.TextLayer({ textContentSource: content, container: layer, viewport: vp });
      await p.text.render();
      if (!stale()) mark(p);
    } catch (e) {
      if (!dead && !/cancel/i.test(`${e?.name} ${e?.message}`)) console.warn(`第 ${p.n} 页没画出来`, e);
    }
  }
  // 整本的字，只读一遍：连成一串，记下每个字在哪一页、哪一段的第几个。
  const read = () => (book ??= (async () => {
    const list = new Array(pages.length);
    let next = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (next < pages.length && !dead) { const i = next++; list[i] = (await (await doc.getPage(i + 1)).getTextContent()).items; }
    }));
    let all = '';
    const spot = [];
    list.forEach((items, page) => items?.forEach((it, item) => {
      let i = 0;
      for (const c of it.str ?? '') {
        const s = letters(c);
        for (let k = 0; k < s.length; k++) spot.push([page, item, i]);
        all += s;
        i += c.length;
      }
    }));
    return { all, spot };
  })().catch(e => { book = null; throw e; }));

  // 把找到的那句在这一页上标出来，返回标的第一块。
  function mark(p) {
    p.el.querySelectorAll('.found').forEach(x => x.remove());
    const on = marked.filter(m => m[0] === p.n - 1);
    if (!on.length || !p.text?.textDivs?.length) return null;
    const of = p.el.getBoundingClientRect(), by = new Map();
    for (const [, item, i] of on) {
      const r = by.get(item) ?? [i, i];
      by.set(item, [Math.min(r[0], i), Math.max(r[1], i)]);
    }
    let first = null;
    for (const [item, [a, b]] of by) {
      const node = p.text.textDivs[item]?.firstChild;
      if (node?.nodeType !== 3) continue;
      const range = document.createRange();
      range.setStart(node, Math.min(a, node.length));
      range.setEnd(node, Math.min(b + 1, node.length));
      const r = range.getBoundingClientRect(), pc = (v, all) => `${v / all * 100}%`, el = document.createElement('div');
      el.className = 'found';
      Object.assign(el.style, { left: pc(r.left - of.left, of.width), top: pc(r.top - of.top, of.height), width: pc(r.width, of.width), height: pc(r.height, of.height) });
      p.el.append(el);
      first ??= el;
    }
    return first;
  }
  async function find(text, near) {
    const mine = ++asked, stale = () => dead || mine !== asked, want = plain(text);
    marked = [];
    pages.forEach(q => q.el.querySelectorAll('.found').forEach(x => x.remove()));
    if (!want || !await opened || stale()) return 'none';
    const { all, spot } = await read();
    if (stale()) return 'none';
    if (all.length < pages.length * 20) return 'scan';
    // 引文中间省略过的，整句对不上就找最长的那一截。
    const part = text.split(/…+|\.{3,}|⋯+/).map(plain).sort((a, b) => b.length - a.length)[0];
    const far = j => (near ? Math.abs(spot[j][0] + 1 - near) : 0);
    const hit = locate(all, want, far) ?? (part.length >= 8 && part !== want ? locate(all, part, far) : null);
    if (!hit) return 'none';
    marked = spot.slice(...hit);
    const p = pages[marked[0][0]];
    if (!p.text || !p.seen) box.scrollTop = p.el.offsetTop - 8;
    // 等那一页的字画好，再停到那一句上，句子放在上面三分之一处。
    for (let i = 0; i < 100 && !stale(); i++) {
      const el = mark(p);
      if (el) { box.scrollTop = p.el.offsetTop + el.offsetTop - box.clientHeight / 3; break; }
      await new Promise(r => setTimeout(r, 100));
    }
    for (const q of pages) if (q !== p && q.drawn) mark(q);
    return 'ok';
  }

  function where() {
    if (dead || !pages.length || !box.clientHeight) return;
    const mid = box.scrollTop + box.clientHeight / 3;
    let k = pages.findIndex(p => p.el.offsetTop + p.el.offsetHeight > mid);
    if (k < 0) k = pages.length - 1;
    if (k + 1 !== now) { now = k + 1; onPage?.(now, pages.length); }
  }
  const go = n => {
    if (!pages.length) { page = n; return; }
    const p = pages[Math.min(Math.max(1, Math.round(n) || 1), pages.length) - 1];
    if (p) box.scrollTop = p.el.offsetTop - 8;
  };
  // 换了宽度：大小重算，停在原来那一页的原来那个地方。
  function relayout() {
    if (dead || !pages.length) return;
    const p = pages[Math.max(0, now - 1)], at = (box.scrollTop - p.el.offsetTop) / p.el.offsetHeight;
    pages.forEach(size);
    box.scrollTop = p.el.offsetTop + at * p.el.offsetHeight;
    for (const q of pages) if (q.seen) draw(q); else if (q.drawn) clear(q);
  }
  const resize = new ResizeObserver(() => { if (pages.length && Math.abs((pages[0].el.offsetWidth || 0) - width()) > 1) relayout(); });

  (async () => {
    try {
      pdfjs = await load();
      if (dead) return;
      // 大本子按需要一段一段取，不把整本拉到浏览器里。
      task = pdfjs.getDocument({ url, httpHeaders: headers, rangeChunkSize: 1 << 19, disableAutoFetch: true, disableStream: true,
        cMapUrl: `${CDN}cmaps/`, cMapPacked: true, standardFontDataUrl: `${CDN}standard_fonts/`, isEvalSupported: false });
      doc = await task.promise;
      if (dead) return;
      const first = (await doc.getPage(1)).getViewport({ scale: 1 });
      if (dead) return;
      ratio = first.height / first.width;
      box.replaceChildren();
      pages = Array.from({ length: doc.numPages }, (_, i) => {
        const el = document.createElement('div');
        el.className = 'page';
        box.append(el);
        const p = { n: i + 1, el, ratio, drawn: 0, seen: false };
        size(p);
        return p;
      });
      const of = new Map(pages.map(p => [p.el, p]));
      go(page);
      watch = new IntersectionObserver(list => {
        for (const { target, isIntersecting } of list) {
          const p = of.get(target);
          p.seen = isIntersecting;
          if (isIntersecting) draw(p); else clear(p);
        }
      }, { root: box, rootMargin: '60% 0px' });
      pages.forEach(p => watch.observe(p.el));
      box.addEventListener('scroll', where, { passive: true });
      resize.observe(box);
      now = 0;
      where();
      ready(true);
    } catch (e) {
      ready(false);
      if (!dead) onError?.(e);
    }
  })();

  return {
    go,
    find,
    page: () => now,
    pageOf: node => pages.findIndex(p => p.el.contains(node)) + 1,
    zoom(k) { scale = Math.min(3, Math.max(0.5, scale * k)); relayout(); },
    close() {
      dead = true;
      ready(false);
      watch?.disconnect();
      resize.disconnect();
      box.removeEventListener('scroll', where);
      pages.forEach(clear);
      task?.destroy();
    },
  };
}

// 文本版：一段一段排成一张纸。用法和 openReader 一样，「页」在这里是段，放大缩小改的是字号。
export function openText(box, { url, headers, page = 1, onPage, onError }) {
  let paras = [], book, now = 0, size = 1, dead = false, ready;
  const opened = new Promise(r => (ready = r)), sheet = document.createElement('div');
  sheet.className = 'page text';

  const plainAgain = () => paras.forEach(p => { if (p.el.firstElementChild) p.el.textContent = p.text; });
  // 正读到的那一行：翻在最上面时是顶上那行，翻到最下面时是底下那行，中间慢慢移过去，头尾的段都轮得到。
  const reach = () => 1 + box.clientHeight / Math.max(1, box.scrollHeight - box.clientHeight);
  function where() {
    if (dead || !paras.length || !box.clientHeight) return;
    const line = box.scrollTop * reach() + 2;
    let k = paras.findIndex(p => p.el.offsetTop + p.el.offsetHeight > line);
    if (k < 0) k = paras.length - 1;
    if (k + 1 !== now) { now = k + 1; onPage?.(now, paras.length); }
  }
  const go = n => {
    if (!paras.length) { page = n; return; }
    const p = paras[Math.min(Math.max(1, Math.round(n) || 1), paras.length) - 1];
    box.scrollTop = p === paras[0] ? 0 : (p.el.offsetTop + p.el.offsetHeight / 2) / reach();
  };
  function zoom(k) {
    size = Math.min(2.5, Math.max(0.7, size * k));
    const p = paras[Math.max(0, now - 1)], at = p && (box.scrollTop - p.el.offsetTop);
    sheet.style.fontSize = `${size}em`;
    if (p) box.scrollTop = p.el.offsetTop + at;
  }
  const read = () => (book ??= (() => {
    let all = '';
    const spot = [];
    paras.forEach((p, n) => {
      let i = 0;
      for (const c of p.text) {
        const s = letters(c);
        for (let k = 0; k < s.length; k++) spot.push([n, i, i + c.length]);
        all += s;
        i += c.length;
      }
    });
    return { all, spot };
  })());
  async function find(text, near) {
    const want = plain(text);
    if (!want || !await opened || dead) return 'none';
    plainAgain();
    const { all, spot } = read(), far = j => (near ? Math.abs(spot[j][0] + 1 - near) : 0);
    const part = text.split(/…+|\.{3,}|⋯+/).map(plain).sort((a, b) => b.length - a.length)[0];
    const hit = locate(all, want, far) ?? (part.length >= 8 && part !== want ? locate(all, part, far) : null);
    if (!hit) return 'none';
    const by = new Map();
    for (const [n, a, b] of spot.slice(...hit)) { const r = by.get(n) ?? [a, b]; by.set(n, [Math.min(r[0], a), Math.max(r[1], b)]); }
    let first = null;
    for (const [n, [a, b]] of by) {
      const p = paras[n], m = document.createElement('mark');
      m.textContent = p.text.slice(a, b);
      p.el.replaceChildren(p.text.slice(0, a), m, p.text.slice(b));
      first ??= m;
    }
    box.scrollTop += first.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3;
    return 'ok';
  }

  (async () => {
    try {
      const res = await fetch(url, { headers });
      if (!res.ok) throw new Error(`文本版没取到：${res.status}`);
      const text = await res.text();
      if (dead) return;
      paras = text.split('\n').map(s => s.trim()).filter(Boolean).map(s => {
        const el = document.createElement('p');
        el.textContent = s;
        sheet.append(el);
        return { el, text: s };
      });
      if (!paras.length) throw new Error('文本版是空的');
      box.replaceChildren(sheet);
      if (page > 1) go(page);
      box.addEventListener('scroll', where, { passive: true });
      where();
      ready(true);
    } catch (e) {
      ready(false);
      if (!dead) onError?.(e);
    }
  })();

  return {
    go, find, zoom,
    page: () => now,
    pageOf: node => paras.findIndex(p => p.el.contains(node)) + 1,
    close() { dead = true; ready(false); box.removeEventListener('scroll', where); },
  };
}
