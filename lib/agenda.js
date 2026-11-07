// AGENDA：屋子构建计划，书桌上两个人共用的那本。
// MCP（Pagu）和网页（Qi）都走这里，规则只写一遍。出错就抛 Error，消息直接给人看。
//
// plan：proposal → foundation（双方 approve，开地基）→ built（双方 approve，封顶）。
//       同一时间只有一个开放的 plan。提的人算已经 approve，另一方 approve 或 delay。
//       封顶要两个人都重新 approve。放弃的地基留在地上。
// furnish：可以多个并行，双方 approve 才在屋里生效。
import * as S from './state.js';
import { spoken } from './clock.js';

const OPEN = ['proposal', 'foundation'];
export const other = who => (who === 'Pagu' ? 'Qi' : 'Pagu');
const stamp = () => new Date().toISOString();
const say = (who, text) => S.addEvent(`${spoken(new Date())}，${who} ${text}`, { by: who });

const clean = v => String(v ?? '').trim();
const cleanList = v => (v ?? []).map(clean).filter(Boolean);

export const openPlan = () => Object.values(S.get().agenda.plans).find(p => OPEN.includes(p.status)) ?? null;

export function plan(by, { name, when, structure, tasks, furnish }) {
  if (!clean(name)) throw new Error('plan 要写开什么。');
  const open = openPlan();
  if (open) throw new Error(`AGENDA 上还有一个开放的 plan：「${open.name}」。同一时间只有一个。`);
  const st = S.get();
  const id = S.newId('plan');
  st.agenda.plans[id] = {
    id, by, name: clean(name), when: clean(when), structure: clean(structure), tasks: cleanList(tasks),
    status: 'proposal', created: stamp(), cell: null, foundation: null,
    approvals: { [by]: stamp() }, notes: [],
  };
  for (const f of furnish ?? []) addFurnish(by, { room: clean(name), item: f.item, origin: f.origin, plan: id });
  say(by, `在 AGENDA 上提了「${clean(name)}」，等 ${other(by)} 看。`);
  S.save();
  return st.agenda.plans[id];
}

function addFurnish(by, { room, item, origin, plan: planId = null }) {
  if (!clean(item)) throw new Error('furnish 要写放什么。');
  const st = S.get();
  const id = S.newId('furnish');
  st.agenda.furnish[id] = {
    id, by, room: clean(room), item: clean(item), origin: clean(origin), plan: planId,
    status: 'proposal', created: stamp(), approvals: { [by]: stamp() }, notes: [],
  };
  return st.agenda.furnish[id];
}

export function furnish(by, args) {
  const f = addFurnish(by, args);
  say(by, `在 AGENDA 上提了往${f.room || '屋里'}放「${f.item}」，等 ${other(by)} 看。`);
  S.save();
  return f;
}

function find(id) {
  const { plans, furnish: items } = S.get().agenda;
  const it = plans[id] ?? items[id];
  if (!it) throw new Error(`AGENDA 上没有 ${id}。`);
  return { it, kind: plans[id] ? 'plan' : 'furnish' };
}

function openFoundation(p, by) {
  const spot = S.nextPlot();
  Object.assign(p, { status: 'foundation', cell: spot.cell, foundation: spot.foundation, approvals: {} });
  say(by, `和 ${other(by)} 都同意了「${p.name}」，屋外打了一块地基。`);
  if (!spot.foundation) S.addEvent('这块地基是代码复制的，等 Qi 建模。');
}

function topOut(p, by) {
  const st = S.get();
  p.status = 'built';
  p.closed = stamp();
  st.rooms[p.id] = {
    id: p.id, name: p.name, cell: p.cell, foundation: p.foundation,
    lamp: { on: false, color: null, brightness: null, since: null }, furniture: [],
  };
  say(by, `和 ${other(by)} 都同意了，「${p.name}」封顶。`);
}

// approve、delay 或放弃。放弃只有提的人能做。
export function review(by, id, verdict, comment) {
  const { it, kind } = find(id);
  const live = kind === 'plan' ? OPEN.includes(it.status) : it.status === 'proposal';
  if (!live) throw new Error(`「${it.name ?? it.item}」已经关了。`);
  const note = clean(comment);
  const label = it.name ?? it.item;

  if (verdict === 'abandon') {
    if (it.by !== by) throw new Error(`这一条是 ${it.by} 提的，只有提的人能放弃。`);
    const ruin = it.status === 'foundation';
    it.status = ruin ? 'abandoned' : 'withdrawn';
    it.closed = stamp();
    if (note) it.notes.push({ t: stamp(), by, verdict, text: note });
    if (kind === 'plan') for (const f of Object.values(S.get().agenda.furnish)) {
      if (f.plan === it.id && f.status === 'proposal') f.status = 'withdrawn';
    }
    say(by, ruin ? `放弃了「${label}」，那块地基留在地上。` : `撤回了「${label}」。`);
  } else if (verdict === 'delay') {
    if (!note) throw new Error('delay 要写一句建议。');
    it.notes.push({ t: stamp(), by, verdict, text: note });
    it.approvals = it.approvals[it.by] && it.status !== 'foundation' ? { [it.by]: it.approvals[it.by] } : {};
    say(by, `把「${label}」放一放：${note}`);
  } else if (verdict === 'approve') {
    if (it.approvals[by]) throw new Error(`你已经 approve 过了，等 ${other(by)}。`);
    it.approvals[by] = stamp();
    if (note) it.notes.push({ t: stamp(), by, verdict, text: note });
    if (!it.approvals[other(by)]) say(by, `同意了「${label}」${it.status === 'foundation' ? '封顶' : ''}，等 ${other(by)}。`);
    else if (kind === 'furnish') {
      it.status = 'placed';
      it.closed = stamp();
      say(by, `和 ${other(by)} 都同意了，「${label}」放进了屋里。`);
    } else if (it.status === 'proposal') openFoundation(it, by);
    else topOut(it, by);
  } else {
    throw new Error('verdict 只能是 approve、delay 或 abandon。');
  }
  S.save();
  return it;
}

const STATUS = { proposal: '提案，等拍板', foundation: '地基打好了，还在搭', built: '已建成', abandoned: '放弃了，地基留着', withdrawn: '撤回了', placed: '已放进屋里' };

function line(it) {
  const waits = OPEN.includes(it.status) ? ['Qi', 'Pagu'].filter(w => !it.approvals[w]) : [];
  const head = `[${it.id}] ${it.name ?? `${it.room ? it.room + '：' : ''}${it.item}`}（${it.by} 提的，${STATUS[it.status]}${waits.length ? `，等 ${waits.join('、')} approve` : ''}）`;
  const body = [
    it.when && `时间：${it.when}`, it.structure && `构架：${it.structure}`,
    it.tasks?.length && `相关任务：${it.tasks.join('；')}`, it.origin && `来自：${it.origin}`,
    ...it.notes.map(n => `${n.by}：${n.text}`),
  ].filter(Boolean).map(t => `    ${t}`);
  return [head, ...body].join('\n');
}

// 给 AI 读的一段话。
export function describe() {
  const { plans, furnish: items } = S.get().agenda;
  const ps = Object.values(plans), fs = Object.values(items);
  const group = (title, list) => (list.length ? [`${title}：`, ...list.map(line)] : []);
  const rooms = Object.values(S.get().rooms).map(r => r.name).join('、');
  return [
    `已建成：${rooms}`,
    ...group('在搭', ps.filter(p => p.status === 'foundation')),
    ...group('提案', [...ps, ...fs].filter(x => x.status === 'proposal')),
    ...group('屋里新放的', fs.filter(f => f.status === 'placed')),
    ...group('放下的', ps.filter(p => ['abandoned', 'withdrawn'].includes(p.status))),
  ].join('\n');
}

// 一句话：有没有事等某个人。
export const waitingFor = who => [...Object.values(S.get().agenda.plans).filter(p => OPEN.includes(p.status)), ...Object.values(S.get().agenda.furnish).filter(f => f.status === 'proposal')]
  .filter(x => !x.approvals[who]);
