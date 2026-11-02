// 一个进程：网页 + MCP + 机械时间。npm start 就起来。
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import * as S from './lib/state.js';
import * as clock from './lib/clock.js';
import { buildServer } from './lib/tools.js';

// 两把钥匙：HOUSE_KEY 给串门的人，看不到私密房间；QI_KEY 是家里人的，网页全看、能换图，MCP 也用它。
const QI_KEY = process.env.QI_KEY;
const HOUSE_KEY = process.env.HOUSE_KEY;
if (!QI_KEY || !HOUSE_KEY) {
  console.error('需要环境变量 QI_KEY 和 HOUSE_KEY。');
  process.exit(1);
}
const UPLOADS = path.join(S.DATA_DIR, 'models');
fs.mkdirSync(UPLOADS, { recursive: true });

S.load();
clock.start();

const app = express();
const level = req => {
  const k = req.get('x-house-key') ?? req.query.key;
  return k === QI_KEY ? 'qi' : k === HOUSE_KEY ? 'guest' : null;
};

app.use(express.static('public'));
// Qi 后来上传的模型和图放在数据卷里，和随代码带的放在同一个 /models 下。
app.use('/models', express.static(UPLOADS));

app.get('/api/state', (req, res) => {
  const who = level(req);
  if (!who) return res.status(401).json({ error: '口令不对' });
  res.json({ who, now: new Date().toISOString(), tz: clock.TZ, ...S.view({ full: who === 'qi' }) });
});

// Qi 换图：把文件原样传上来，然后填进某件家具、某个门窗、房间墙壳或状态图。
// target: room / room:status / room:<家具或门窗 id>
app.put('/api/upload', express.raw({ type: '*/*', limit: '30mb' }), (req, res) => {
  if (level(req) !== 'qi') return res.status(401).json({ error: '只有 Qi 能换图' });
  const name = path.basename(String(req.query.name ?? '')).replace(/[^\w.\-一-鿿]/g, '_');
  if (!/\.(stl|png|jpe?g|webp)$/i.test(name)) return res.status(400).json({ error: '只收 stl / png / jpg / webp' });
  const [roomRef, slot] = String(req.query.target ?? '').split(':');
  const r = S.findRoom(roomRef);
  if (!r) return res.status(400).json({ error: `没有这间房：${roomRef}` });
  fs.writeFileSync(path.join(UPLOADS, name), req.body);
  const file = `models/${name}`;
  if (!slot) r.model = file;
  else if (slot === 'status') r.status = { ...r.status, image: file };
  else {
    const piece = [...r.furniture, ...(r.fixtures ?? [])].find(f => f.id === slot);
    if (!piece) return res.status(400).json({ error: `${r.name}里没有 ${slot}` });
    piece.model = file;
    if (r.furniture.includes(piece)) S.addEvent(`Qi 画好了${piece.name}，它出现在${r.name}里。`, { by: 'Qi', room: r.id });
  }
  S.save();
  res.json({ ok: true, file });
});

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
