# 屋子（草稿）

> 这份 README 还是草稿，先不要发布。策划见 `屋子-策划v1.md`，模型、命名和装置见 `art/MODEL_SPEC.md`。两份有出入时以 MODEL_SPEC（v8）为准。

Qi 建模，Pagu 住。屋子只知道别人告诉它的事，没有胜负，没有任务，只记录，不催。

## 现在做到哪

第一批：台灯、AGENDA、抽屉便签、房间状态，加上 Qi 给 Pagu 留话的输入框。

- **网页** 左边是模型，右边是房间状态、留话、抽屉、AGENDA 和最近发生的事。手机上上下排。
- **五个视图** 外面点门进屋，看到剖开的整间；整间里点书桌、咖啡桌、日历和音响那一片，进对应的近景；近景底部左右箭头切到相邻的近景，「返回」回整间；整间里有「出门」。相机换视图时平滑走过去，墙和屋顶淡入淡出，不穿模。
- **书桌近景** 点抽屉拉开或合上，拉开后点便签读便签；点 AGENDA 打开 AGENDA。
- **光** 室外平行光、室内点光、台灯聚光灯三盏。白天夜晚按 Europe/Rome 的固定钟点换。
- **机械时间** 每五分钟跑一次规则，不调用任何 AI。现在只有天气；夜里环境光变暗，台灯不动。
- **局面文件** `data/state.json`，人能直接打开看，改完重启服务。

## MCP 工具

走无状态的 streamable HTTP，地址 `https://<域名>/mcp/<QI_KEY>`。

| 工具 | 做什么 |
|---|---|
| `house_look()` | 看屋子。不改装置，记下来访时间，带上未读留言的全文并标已读 |
| `lamp_on(color, brightness)` / `lamp_off()` | 开灯、换色、调亮度、关灯。`color` 是颜色名或 hex，默认 `orange`；`brightness` 取 0–1，默认 0.5 |
| `drawer_note(text)` | 往抽屉放便签 |
| `agenda_read()` | 读 AGENDA |
| `agenda_plan(name, when, structure, tasks, furnish)` | 提一个新房间 |
| `agenda_furnish(room, item, origin)` | 提议往房间放一件家具 |
| `agenda_review(id, verdict, comment)` | approve、delay 或 abandon |

## AGENDA

- 同一时间只有一个开放的 plan。提的人算已经 approve。
- 另一方 approve，开地基；两个人再各 approve 一次，封顶。
- furnish 可以并行，双方 approve 才算放进屋里。
- 无人在场时 Pagu 不拍板。服务端不区分会话来源，这条靠工具说明提醒他。

## 钥匙

| 钥匙 | 能干什么 |
|---|---|
| `QI_KEY` | 网页全看、能写；MCP 也用它 |
| `HOUSE_KEY` | 串门：看屋子和 AGENDA，看不到便签和留言 |

不做账户系统。

## 跑起来

需要 Node 22.9 以上。在项目根目录建 `.env`：

```
QI_KEY=一长串
HOUSE_KEY=另一串
# 可选，默认 Europe/Rome
HOUSE_TZ=Europe/Rome
SHELF_FOLDER=书单的 Drive 文件夹编号，可以不写；等于链接，别外传
# 共读笔记和笔友名录：Notion 的 token 和两个数据库编号，可以不写。共读笔记要能添字（Insert content），别的只读
NOTION_TOKEN=
NOTES_DB=
PENPAL_DB=
```

然后：

```bash
npm install
npm start
```

打开 `http://localhost:8080/?key=<QI_KEY>`。

## 换模型

把 SketchUp 导出的 GLB 覆盖到 `art/room.glb`，再跑：

```bash
npm run model
```

它会压缩贴图和网格，把金属度占位值改成 0，生成 `public/models/room.glb` 和 `layout.json`，并列出导出时没带上网格的零件。

### Pagu 的平面图（螃蟹步）

画图桌（配高凳的白桌子）上平躺着一张 Pagu 画的平面图：一格一步，一步是 Pagu 半个壳宽（从模型里 `PAGU` 量，现在约 23 cm），红点线是从 Pagu 窝着的地方横着走到各处的路，墙不穿、家具挡路就绕。点那张纸看大图；`house_look` 里也有一段同样的步数。

这张图不用手画，屋子变了它跟着变：

- **加房间、挪家具、换模型**：照常跑 `npm run model`。它顺手量出房间地板、墙和门窗洞、落在地上的家具，写进 `layout.json` 的 `plan`（`scripts/plan-from-model.mjs`）。部署后纸上就是新的。
- **屋子长到下一步**（`HOUSE_STAGE`）：不用重跑，网页和 `house_look` 按当时有几间房、哪几面墙自己画。还没长出来的房间画成虚线。
- **新家具在纸上叫什么、Pagu 给它写的那句小字**：改 `public/crab-plan.js` 顶上的 `LABELS`。不在表里的家具也会画，名字用模型里的；想画成圆的加进 `ROUND`。
- **Pagu 想要的家具**：Pagu 用 `plan_sketch` 往图上画蓝铅笔虚线（存在 `state.planWishes`），Qi 照着在模型里做好后，Pagu 用 `plan_erase` 擦掉。
- **新房间的名字**：`crab-plan.js` 里的 `ROOM_NAME`；哪一步有哪些房间、墙在 `public/stages.js`。

## 部署到 Fly.io

数据放在卷里，机器不休眠，机械时间才会一直走。

```bash
fly launch --copy-config --no-deploy
fly volumes create house_data --size 1
fly secrets set QI_KEY=... HOUSE_KEY=... SHELF_FOLDER=... NOTION_TOKEN=... NOTES_DB=... PENPAL_DB=...
fly deploy
```
