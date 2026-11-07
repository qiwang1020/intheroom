// 一个进程：网页 + MCP + 机械时间。npm start 就起来。
import express from 'express';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as S from './lib/state.js';
import * as clock from './lib/clock.js';
import { buildServer } from './lib/tools.js';
import * as A from './lib/agenda.js';
import * as R from './lib/room.js';

// 两把钥匙：HOUSE_KEY 给串门的人，看得到屋子和 AGENDA，看不到便签和留言；QI_KEY 是家里人的，网页全看、能写，MCP 也用它。
const QI_KEY = process.env.QI_KEY;
const HOUSE_KEY = process.env.HOUSE_KEY;
if (!QI_KEY || !HOUSE_KEY) {
  console.error('需要环境变量 QI_KEY 和 HOUSE_KEY。');
  process.exit(1);
}

S.load();
clock.start();

const app = express();
const level = req => {
  const k = req.get('x-house-key') ?? req.query.key;
  return k === QI_KEY ? 'qi' : k === HOUSE_KEY ? 'guest' : null;
};

app.use(express.static('public'));

app.get('/api/state', (req, res) => {
  const who = level(req);
  if (!who) return res.status(401).json({ error: '口令不对' });
  res.json({ who, ...R.publicState(who === 'qi') });
});

// Qi 在网页上做的事。和 MCP 走同一套规则，只是身份是 Qi。
const qi = fn => (req, res) => {
  if (level(req) !== 'qi') return res.status(401).json({ error: '只有 Qi 能做这件事' });
  try { res.json({ ok: true, result: fn(req.body ?? {}) ?? null }); } catch (e) { res.status(400).json({ error: e.message }); }
};
app.use('/api', express.json({ limit: '1mb' }));

// 推门：记一笔 Qi 回来过。
app.post('/api/visit', qi(() => { R.touch('Qi'); }));
app.post('/api/message', qi(({ text }) => R.leaveMessage(text)));
app.post('/api/notes/read', qi(() => R.readNotes()));
app.post('/api/agenda/plan', qi(body => A.plan('Qi', body).id));
app.post('/api/agenda/furnish', qi(body => A.furnish('Qi', body).id));
app.post('/api/agenda/review', qi(({ id, verdict, comment }) => A.review('Qi', id, verdict, comment).status));

// MCP：无状态的 streamable HTTP，每个请求一个新的 server，局面都在 state.json 里。
app.post('/mcp/:key', express.json({ limit: '1mb' }), async (req, res) => {
  if (req.params.key !== QI_KEY) return res.status(401).json({ error: 'bad key' });
  const server = buildServer();
  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
  res.on('close', () => { transport.close(); server.close(); });
  await server.connect(transport);
  await transport.handleRequest(req, res, req.body);
});
app.all('/mcp/:key', (req, res) => res.status(405).set('Allow', 'POST').end());

const port = Number(process.env.PORT ?? 8080);
app.listen(port, () => console.log(`屋子开着：http://localhost:${port}`));
