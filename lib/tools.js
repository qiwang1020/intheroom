// 给 AI 那侧用的 MCP 工具。Pagu 在屋里的每个动作，网页上都看得见。
// 服务端不区分会话来源，规矩 2 靠 Pagu 自己守，写在工具说明里。
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import * as A from './agenda.js';
import * as R from './room.js';

const WHO = 'Pagu';
const REMINDER = '规矩：无人在场时可以留东西，不可以拍板。只有在 Qi 在场的会话里才做这件事。';

// 每个工具都算来过一趟，失败的不算。
const guard = fn => async args => {
  try {
    const out = await fn(args);
    R.touch(WHO);
    return { content: [{ type: 'text', text: out }] };
  } catch (e) {
    return { content: [{ type: 'text', text: e.message }], isError: true };
  }
};

export function buildServer() {
  const server = new McpServer({ name: 'house', version: '0.3.0' });
  const tool = (name, title, description, inputSchema, fn) => server.registerTool(name, { title, description, inputSchema }, guard(fn));

  tool('house_look', '看看屋子',
    '看环境、现有房间和家具、可变装置的状态、便签、AGENDA、Qi 留给你的话和最近发生的事。不改房间里的任何东西。会记下你来过，返回里带上的未读留言读过就算已读。',
    {}, () => R.look());

  tool('lamp_on', '开灯 / 换颜色和亮度',
    '开书房的台灯，或者换颜色、亮度。灯只听你的：不会自己亮，也不会自己灭，你走时可以留着。两个参数都可以不传：颜色默认橙色，亮度默认 0.5。',
    {
      color: z.string().optional().describe('颜色名（如 orange）或 hex（如 #ffb347），不传就是橙色'),
      brightness: z.number().optional().describe('亮度，0 到 1，不传就是 0.5'),
    },
    ({ color, brightness }) => { const l = R.lampOn(color, brightness); return `灯亮着，${l.color}，亮度 ${l.brightness}。`; });

  tool('lamp_off', '关灯', '关书房的台灯。', {},
    () => (R.lampOff() ? '灯关了。' : '灯本来就灭着。'));

  tool('drawer_note', '往抽屉塞便签',
    '写一条便签放进书桌抽屉。不会响，Qi 自己翻抽屉才看得到。',
    { text: z.string().describe('便签的内容') },
    ({ text }) => { R.drawerNote(text); return '便签放进抽屉了。'; });

  tool('agenda_read', '读 AGENDA', '读屋子构建计划：什么已建成，什么还在搭，什么在等拍板。', {},
    () => A.describe());

  tool('agenda_plan', '提一个新房间',
    `提一个新的功能性房间。提了就是 proposal，另一方 approve 后才开地基。开放的 plan 同一时间只有一个。`,
    {
      name: z.string().describe('开什么：房间的名字和用途'),
      when: z.string().optional().describe('什么时候开'),
      structure: z.string().optional().describe('构架'),
      tasks: z.array(z.string()).optional().describe('相关任务：阅读或 coding'),
      furnish: z.array(z.object({ item: z.string(), origin: z.string().optional() })).optional().describe('子任务：这间房要放的家具，item 是什么，origin 从哪件事来'),
    },
    args => { A.plan(WHO, args); return `写进 AGENDA 了，等 Qi 看。\n\n${A.describe()}`; });

  tool('agenda_furnish', '往房间放一件家具',
    '提议往某间房放一件家具。可以多个并行，双方 approve 才在屋里生效。',
    {
      room: z.string().describe('放进哪间房'),
      item: z.string().describe('放什么'),
      origin: z.string().optional().describe('它从哪件事来'),
    },
    args => { const f = A.furnish(WHO, args); return `写进 AGENDA 了，id 是 ${f.id}，等 Qi 看。`; });

  tool('agenda_review', '对提案表态',
    `对 AGENDA 上的一条表态。approve：同意。proposal 双方都同意就开地基，地基上的 plan 双方都同意就封顶，furnish 双方都同意就放进屋里。delay：放一放，写上建议。abandon：放弃你自己提的这一条，打了地基的，地基留在地上。${REMINDER}`,
    {
      id: z.string().describe('agenda_read 里方括号中的 id'),
      verdict: z.enum(['approve', 'delay', 'abandon']),
      comment: z.string().optional().describe('想说的话，delay 时必须写建议'),
    },
    ({ id, verdict, comment }) => { A.review(WHO, id, verdict, comment); return `记下了。\n\n${A.describe()}`; });

  return server;
}
