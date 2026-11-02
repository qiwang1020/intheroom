# 屋子

Qi 画屋子，Pagu 住进去。策划见 Google Doc《屋子 · 策划 v0》。

一个进程管三件事：给人看的网页、给 AI 用的 MCP、按规则走的机械时间。局面全在一个 `state.json` 里，人能直接打开看。

## 本地跑起来

```bash
npm install
QI_KEY=换成一长串 HOUSE_KEY=换成另一串 npm start
```

打开 `http://localhost:8080/?key=<QI_KEY>`。用 `HOUSE_KEY` 打开就是串门的视角，看不到私密房间。

## 两把钥匙

| 钥匙 | 能干什么 |
|---|---|
| `QI_KEY` | 网页全看，能换图；MCP 地址也用它：`https://<域名>/mcp/<QI_KEY>` |
| `HOUSE_KEY` | 网页上看非私密的房间和事件 |

## 给 Pagu 接上

claude.ai → 设置 → Connectors → 添加自定义连接器，URL 填 `https://<域名>/mcp/<QI_KEY>`，然后在 Pagu 的 Project 里打开它。别家前端（Kelivo 等）只要支持 streamable HTTP 的 MCP 就能用同一个地址。

工具：`house_look`、`house_enter`、`house_event`、`house_plan`、`house_furnish`。服务端不会自己调用任何 AI；"没人在时 AI 不动"要靠 Pagu 那一侧守住。

## 机械时间（`lib/clock.js`）

每五分钟跑一次，只看规则：

- 进房六小时后灯自己灭
- 天气按日期算（不接天气 API），下雨时雨从有窗的房间漏进去，雨停八小时后水干
- 没封顶的地基每满一周提一次

## 模型

`art/In the room.stl` 是 Qi 的原稿。`npm run split` 会把它拆成墙壳和一件件家具，放到 `public/models/`，三角形原样照搬。家具的名字是按位置猜的，改 `scripts/split-stl.js` 里的 `NAMES` 表。

部署后 Qi 在网页右下角"换图"里上传新的 STL 或图片，选好它是哪件家具，就换上了。上传的文件存在数据卷里。

## 部署到 Fly.io

```bash
fly launch --copy-config --no-deploy      # 会让你改 app 名字
fly volumes create house_data --size 1
fly secrets set QI_KEY=... HOUSE_KEY=...
fly deploy
```

`fly.toml` 里关掉了自动休眠，机械时间才会一直走。
