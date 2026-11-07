# 屋子 · 模型组件与命名（v8）

2026-11-07，在 v7 上写入 Pagu 11/07 的回复（`reports/round-1-pagu-reply.md`）和 Qi 11/07 的意见。模型换成 11/07 12:10 导出的 `rooms/In the room.glb`。

**装置内容、命名、材质、墙长都以这一版模型为准。** 下面的名字、数字和位置都是从这个文件里读出来的，不是设计值。标 ⚠ 的是还没定或要 Qi 处理的。

代码只认**名字**，不认 SketchUp 的 tag 和 scene；每个零件是顶层一个独立的组或组件实例，组内部怎么嵌套随意。唯一的例外是门：代码在 `WALL_DOOR_N` 里面找 `DOOR_D0`，见「视图」。

## 坐标和网格

- 单位厘米，SketchUp 里 Z 朝上（glTF 换算成米、Y 朝上，代码处理）。
- **原点在初始 cell（`FLOOR__F0`）的地板中心。**
- 格子：轴线 330×330，墙在轴线外侧，一个完整单元 360×360，室内 300×300，相邻两间共用一面墙。
- 四面按模型轴向定死：N 是门，S 是窗，E、W 是实墙。
- **xy 按 330 分格**，只用来知道哪块地基、哪块草皮在哪个 cell。cell 记成 `[i, j]`，i 朝东为正，j 朝北为正，零件的中心除以 330 取整得到。
- **z 不分格。** 所有零件的高度直接用模型里的世界坐标，代码不改也不猜。Qi 在模型里把东西放高放低，网页照搬。

## 命名规则

| 类型 | 写法 | 例子 |
|---|---|---|
| 草皮、地基、地板 | `类型__字母编号`，两条下划线 | `SITE__S00` `FOUNDATION__B1` `FLOOR__F0` |
| 土壤基底 | `SITE_BASE`，一条下划线，只有一个 | `SITE_BASE` |
| 墙 | `WALL_类型_方位[_BROKEN]` | `WALL_DOOR_N` `WALL_OPEN_S_BROKEN` |
| 屋顶 | `ROOF_方位` | `ROOF_E` |
| 相机 | `CAM_投影_状态`、`ZOOM_区域` | `CAM_ISO_BROKEN` `ZOOM_DESK` |
| 互斥状态 | 同一前缀，后缀不同，同一时间只显示一个 | `DRAWER_CLOSED` / `DRAWER_OPEN` |

墙的类型：`DOOR` 有门板，`WIN` 有窗，`PLAIN` 实墙，`OPEN` 只有墙洞、没有门板。

three.js 读名字时会把空格换成下划线，所以 `CAFFEE TABLE` 在代码里是 `CAFFEE_TABLE`。

## 视图

网页有五个视图。外面两个用 ISO 相机，屋里三个用 ZOOM 相机。

| 视图 | 相机 | 墙 | 怎么进来 | 怎么出去 |
|---|---|---|---|---|
| 外面 | `CAM_ISO_INTERO` | 完整版 + 屋顶 | 打开网页 | 点门 `DOOR_D0` → 整间 |
| 整间 | `CAM_ISO_BROKEN` | N、E 剖开，S、W 完整，没有屋顶 | 从外面点门；近景点「退出」 | 「出门」按钮 → 外面；点三片区域 → 对应近景 |
| 书桌 | `ZOOM_DESK` | 完整版 + 屋顶 | 整间里点书桌那一片 | 侧边栏「退出」→ 整间 |
| 咖啡桌 | `ZOOM_COFFEETABLE` | 完整版 + 屋顶 | 整间里点咖啡桌那一片 | 同上 |
| 日历和音响 | `ZOOM_CALENDAR_STEREO` | 完整版 + 屋顶 | 整间里点日历或音响 | 同上 |

**门：** `WALL_DOOR_N` 里的子组件 `DOOR_D0`（门板 `DR_LEAF` + 门框 `DR_TELAIO`，x -45..45，z 30..240）。只有在外面视图点到它才进屋，点草皮、墙、屋顶都不算。门槛 `DR_SILL` 不算门。

**三片区域**（点到其中任何一件就去那一片的近景）：

| 区域 | 零件 |
|---|---|
| 书桌 | `DESK` `DRAWER_*` `SITCKER_*` `CHAIR` `MONITOR` `KEYBOARD` `MOUSE` `LAMP_FLOS` `PAGU` `AGENDA` `PENCIL` `JOURNAL` `PENPAL_DIRECTORY` |
| 咖啡桌 | `CAFFEE TABLE` `SOFA` `CUSHION` `BLANKET` `READING_NOTES` |
| 日历和音响 | `STEREO` `CALENDAR` |

`BOOKSHELF`、`BOOK_*`、`RUG`、`CURTAIN_*` 不属于任何一片，点了没反应。

**书桌近景里：** 抽屉一开始是关的（`DRAWER_CLOSED`）。点抽屉拉开，再点合上；拉开后才看得到便签，点便签读便签；点 `AGENDA` 打开 AGENDA。离开书桌近景时抽屉自动合上。

**换视图：** 相机沿一条路平滑走过去，朝向一起转，墙和屋顶在路上淡入淡出，**不能穿模**。

- 整间 ↔ 外面：直线走，一秒左右，墙和屋顶在中段淡入淡出。
- 整间 → 近景：先在高处平移到近景的正上方，再落进屋里，约两秒。完整的墙等相机进了屋才淡入，屋顶等相机落到屋顶以下才淡入。
- 近景 → 整间：反过来走，先淡掉屋顶和墙，再升出去。

## 相机（7 个节点）

| 节点 | 用途 | 投影 | 相机位置（厘米，东 / 北 / 高） | 看向 |
|---|---|---|---|---|
| `CAM_ISO_INTERO` | 外面 | 透视 30° | 882.7 / 1546.9 / 1570.7 | 128.8 / 153.1 / 203.3 |
| `CAM_ISO_BROKEN` | 整间 | 透视 30° | 532.7 / 735.4 / 713.5 | -232.5 / -248.8 / -77.1 |
| `ZOOM_DESK` | 书桌近景 | 透视 ⚠ | 64.7 / 48.4 / 266.8 | 按节点朝向 |
| `ZOOM_COFFEETABLE` | 咖啡桌近景 | 透视 ⚠ | -60.2 / -11.3 / 156.8 | 按节点朝向 |
| `ZOOM_CALENDAR_STEREO` | 日历和音响近景 | 透视 ⚠ | 139.3 / 50.5 / 127.8 | 按节点朝向，水平朝东 |
| `CAM_TOP_INTERO` | 纵观全局，等 cell 多了再用 | 平行，高 1844 | 127.0 / 80.5 / 1437.2 | 正下方 |
| `CAM_TOP_BROKEN` | 定位室内功能用，不接 | 平行，高 518 | 13.1 / 3.5 / 1437.2 | 正下方 |

- GLB 只留相机节点的位置和朝向。ISO 两台的 FOV 30° 是从 `.skp` 里读的。
- ⚠ **三台 ZOOM 的 FOV 还没从 `.skp` 读**，网页暂时也用 30°。`ZOOM_CALENDAR_STEREO` 在 30° 下日历上沿被切掉一点。
- 画面比 256:149 窄时，竖向 FOV 放大，保住左右的范围。房子长大以后外面两台相机往后退；三台 ZOOM 不动。
- 两台 ISO 都从东北看，所以 N、E 是前墙。
- `ALL_for export`、`Active View` 代码忽略。

## 光

三个光源（Qi 11/07）。强度按 Qi 渲染器里的档位写，网页换算：差一档亮度差一倍，8 档是满。

| 光源 | 白天 | 夜晚 |
|---|---|---|
| 室外平行光 | 暖色，强度 8，从南窗斜射进来落到地板上 | 冷色（月光），强度 6 |
| 室内点光 | 强度 8 | 强度 4，偏蓝 |
| 台灯聚光灯 | 橙色，亮度由 `lamp_on` 控制，不分昼夜 | 同左 |

- 平行光从南偏东来，高度角约 49°。E、S 两面受光，门所在的 N 面在阴影里。
- 白天、夜晚的钟点先用固定钟点，时区 Europe/Rome。以后改成按日期算日出日落。
- 下雨时室外光减半。
- 夜晚只调暗环境光和点光，不动台灯。

## 地面

- **`SITE_BASE`** 是土壤基底（`MAT_SOIL`），铺满所有视图，一直显示。顶面在 z -10。
- **`SITE__S00`–`S15`** 是草皮（`MAT_GRASS`），每块 330×330，厚 10（z -10..0），按 cell 数量显示：

| 显示几个 cell | 显示的草皮 | 范围 |
|---|---|---|
| 1 | `SITE__S00`–`S08` | 3×3 |
| 2 | `SITE__S00`–`S11` | 4×3 |
| 3 | `SITE__S00`–`S15` | 4×4 |
| 4 及以上 | ⚠ 以后再定义 | |

放弃后变成废墟的地基也算一个 cell，草皮不收回。

草皮的位置（`[i, j]`）：

| j \ i | -1 | 0 | 1 | 2 |
|---|---|---|---|---|
| 1 | S03 | S01 | S04 | S09 |
| 0 | S05 | **S00** | S06 | S10 |
| -1 | S07 | S02 | S08 | S11 |
| -2 | S15 | S14 | S13 | S12 |

## 地块与基座

`FLOOR__F0` 是初始 cell 的地板。

| 地基 | cell | 什么时候出现 |
|---|---|---|
| `FOUNDATION__B0` | `[0,0]` | 一开始，房子在上面 |
| `FOUNDATION__B1` | `[1,0]` 东 | 第 1 个 plan 认可后 |
| `FOUNDATION__B2` | `[1,-1]` 东南 | 第 2 个 |
| `FOUNDATION__B3` | `[0,-1]` 南 | 第 3 个 |

**生长顺序由 Qi 的编号决定。** `npm run model` 从模型生成 `layout.json`，写下每块地基、草皮和相机，服务端和网页读这个文件。

模型里的地基用完以后，代码按规则找格子（和现有的房间共边，不在门前），克隆 `FOUNDATION__B0`，并在事件流里记一条「第 n 块地基是代码复制的，等 Qi 建模」。

## 房间建好以后

**新房间建好时（不是打地基时），相邻的墙换成墙洞版，新老两间由此连通：**

| 新房间 | 相邻的 cell | 墙的替换 |
|---|---|---|
| B1 `[1,0]` | B0 | `WALL_PLAIN_E` → `WALL_OPEN_E`，`WALL_PLAIN_E_BROKEN` → `WALL_OPEN_E_BROKEN` |
| B2 `[1,-1]` | B1 | B1 南面的墙，同样换成墙洞版 |
| B3 `[0,-1]` | B0、B2 | `WALL_WIN_S` → `WALL_OPEN_S`，`WALL_WIN_S_BROKEN` → `WALL_OPEN_S_BROKEN`；B2 西面的墙，同样换成墙洞版 |

**B3 建好时整间书房切换成「B3 状态」。** Qi 会在模型里另给一套书房：桌子已靠西墙，窗帘已在新窗上，零件名和现在的区分开，具体命名等她的模型。代码只负责整间切换，不挪单件家具，也不算旋转坐标。

## 墙

| 名字 | 类型 | 长 | 高（完整 / 剖开） |
|---|---|---|---|
| `WALL_DOOR_N` / `WALL_DOOR_N_BROKEN` | 带门板 | 300 | 476 / 56 |
| `WALL_WIN_S` / `WALL_WIN_S_BROKEN` | 带窗 | 360 | 476 / 56 |
| `WALL_PLAIN_E` / `WALL_PLAIN_E_BROKEN` | 实墙 | 330 | 351 / 56 |
| `WALL_PLAIN_W` / `WALL_PLAIN_W_BROKEN` | 实墙 | 330 | 351 / 56 |
| `WALL_OPEN_E` / `WALL_OPEN_E_BROKEN` | 墙洞 | 330 | 351 / 56 |
| `WALL_OPEN_S` / `WALL_OPEN_S_BROKEN` | 墙洞 | 360 | 476 / 56 |

墙底都在 z 4。门洞 x -45..45，门槛 `DR_SILL` 在 z 24..30。

转角这样分：两个南角在 S 墙上，东北角在 E 墙上，西北角在 W 墙上。四面合起来是封闭的。山尖建在 N、S 完整版的组里。

这一版四面 `WALL_OPEN_*` 都导出了网格，长、高和对应的实墙一致。洞口位置还没对过，B1 建好时才用到。

`WALL_PLAIN_W_BROKEN` 外侧用的是 `MAT_WALL_INT`，`WALL_WIN_S_BROKEN` 有一面是 `MAT_BRICK`。这两面只有 `CAM_TOP_BROKEN` 才看得到，现在不接，先放着。

## 屋顶

`ROOF_E`、`ROOF_W` 两坡。外面和三个近景显示，整间隐藏。角块拼法以后再说。

## 第一批装置

工具见 `屋子-策划v1.md`，和这里有出入时以这里为准。

| 零件 | 工具 / 操作 | 网页怎么变 |
|---|---|---|
| `LAMP_FLOS` | `lamp_on(color, brightness)` / `lamp_off()` | 台灯聚光灯照亮桌面一小片，灯泡 `MAT_LAMP_GLASS_GLOW` 发光，门窗玻璃 `MAT_GLASS_WIN` 同色发光，三者都跟着亮度走 |
| `AGENDA` | `agenda_read/plan/furnish`；人在书桌近景点击 | 打开 AGENDA 弹窗 |
| `DRAWER_CLOSED` / `DRAWER_OPEN` | 人在书桌近景点击 | 切换抽屉开合，两个只显示一个。默认关 |
| `SITCKER_BLANK` / `SITCKER_MARKED` | `drawer_note(text)`；人点击 | 抽屉里的便签，两个只显示一个。`SITCKER_BLANK`（黄）没有新便签，`SITCKER_MARKED`（带橙色）有 |
| `CALENDAR` | 没有工具，运行时自动 | 先摆着，测通游戏再做。以后 `house_look()` 运行时画 ×，一天一个 |
| 无零件 | 网页「给 Pagu 留一句」 | 抽屉便签的反向通道。留言存进局面文件，`house_look()` 带上未读的，读过标已读 |

**台灯（Pagu 11/07）：**

- `color` 是自由参数，收颜色名或 hex，不传时是 `orange`。工具说明里不写颜色约定，不建对照表。
- `brightness` 取 0 到 1，不传时是 0.5。第一轮那一档（过曝）相当于 1。超出范围时工具报错：「亮度在 0 到 1 之间，比如 0.5。」
- 只听 `lamp_on` / `lamp_off`：来了不自动亮，过几小时也不自动灭，夜晚不动它。

**其他规则：**

- **用词统一叫「便签」**：工具说明、工具返回的话、网页。工具名 `drawer_note` 不变。
- **`house_look()` 替代 `house_enter`。** 它不碰灯，不改房间里的任何装置，也没有参数。它只做两件记录的事：更新 Pagu 最后一次来访的时间戳，把未读留言标已读。**返回里的留言带原文全文，不摘要。**
- 日历上的 × 是运行时自动发生的，MCP 和人类都控制不了。
- **网页不写「Pagu 在书房」，写最后一次来访：** 时间和留下的东西，例如「Pagu 下午四点来过，灯留着，抽屉里有新便签」。
- **便签只在 `DRAWER_OPEN` 时显示。** 它的位置在桌沿外面，抽屉合上时显示会悬空。
- 侧边栏只显示环境参数和状态，弹窗的样式下一版再调。

**日历**是上下两块 58×58 的方片，贴在 W 墙内侧：

| 块 | 材质 | 高度 | 贴图 |
|---|---|---|---|
| 上 | `MAT_CALENDAR_Crab` | 205–263 | 螃蟹照片，取中间一段 |
| 下 | `MAT_CALENDAR_November` | 147–205 | Qi 手绘的 2026 年 11 月，UV 铺满 |

日历先不做，测通游戏再说。以后 × 画在手绘格子上，位置按手绘的格线定，不是均匀的格子。

## 第二批装置（模型里已有，先摆着）

| 零件 | 策划里的用途 |
|---|---|
| `CURTAIN_0` / `CURTAIN_1` | 窗帘，`curtain_open/close`。两个只显示一个 |
| `MONITOR` | 电脑。屏幕材质 `MAT_SCREEN_OFF` |
| `JOURNAL` | Journal，`journal_write()` |
| `PENPAL_DIRECTORY` | 笔友名录，`letters_write()` |
| `READING_NOTES` | 茶几上的读书笔记，`readingnotes_read/write` |
| `BOOK_1` `BOOK_2` `BOOK_3` | 书架上的书，读完一本多一本 |
| `STEREO` | 策划里的留声机 |

下沿高度 `CURTAIN_0` 160、`CURTAIN_1` 198，0 是放下，1 是拉起。**默认显示 `CURTAIN_1`。** 阳光从南窗落到地板上是光照设计的重点，默认不能挡着。

## 固定家具

`DESK` `CHAIR` `KEYBOARD` `MOUSE` `PENCIL` `PAGU` `BOOKSHELF` `SOFA` `CUSHION` `BLANKET` `CAFFEE TABLE` `RUG`

漏雨和水滩先不做。

## 材质

这一版 57 种（`MAT_SOFA_TEXILE` 导出了 55 份同名的，GLB 里共 111 份）。比上一版多了 `MAT_GRASS`（草皮）和 `MAT_FLOOR_INT1`（没有零件在用）。名字照模型抄，代码依赖的只有第一张表里的三种。

| 代码要改的 | 用在 |
|---|---|
| `MAT_LAMP_GLASS_GLOW` | 灯泡，发光 |
| `MAT_GLASS_WIN` | 门窗玻璃，跟台灯同色发光 |
| `MAT_CALENDAR_November` | 日历月历，代码画 × |

| 建筑 | 用在 |
|---|---|
| `MAT_WALL_INT` / `MAT_WALL_EXT` | 墙内侧 / 外侧 |
| `MAT_FLOOR_INT` | 地板、门槛 |
| `MAT_ROOF` | 屋顶 |
| `MAT_FOUNDATION`、`MAT_BRICK` | 基座 |
| `MAT_SOIL` | 土壤基底 `SITE_BASE` |
| `MAT_GRASS` | 草皮 `SITE__*` |
| `MAT_FRAMES` | 门窗框 |

其余材质：

- 书桌书架：`MAT_PLAYWOOD` `MAT_METAL_BLACK` `MAT_PAGU_EYE`
- 便签：`MAT_STICKERNOTE` `MAT_STICKERNOTE_OPEN`
- 日历：`MAT_CALENDAR_Crab`
- 椅子：`MAT_CHAIR_STUCTURE` `MAT_CHAIR_CUSHION`
- 沙发：`MAT_SOFA_TEXILE` `MAT_SOFA_LEATHER` `MAT_CUSHION` `MAT_BLANKET`
- 茶几：`MAT_COFFEETABLE_GLASS` `MAT_COFFEETABLE_STAND` `MAT_GASKET`
- 音响：`MAT_STEREO` `MAT_STEREO_METAL_SILVER` `MAT_STEREO_METAL_GREY` `MAT_STEREO_Translucent_Glass_Gray`
- 电脑：`MAT_SCREEN_OFF` `MAT_METAL_SILVER` `MAT_METAL_GREY` `MAT_KEYBOARD` `MAT_PLASIC_WHITE`
- 本子和铅笔：`MAT_NOTES_copertina1` `MAT_NOTES_copertina2` `MAT_NOTES_PAGES` `MAT_Pencil` `MAT_pencil_body` `MAT_pencil_metal`
- 台灯：`MAT_LAMP_cable` `MAT_LAMP_fiber_1` `MAT_LAMP_fiber_2` `MAT_LAMP_metal1`
- 通用色：`MAT_COLOR_Tan` `MAT_COLOR_DimGray` `MAT_COLOR_paperwhite` `MAT_COLOR_SlateGray` `MAT_COLOR_BLACK` `MAT_COLOR_GREY` `MAT_COLOR_GREEN`
- 其他：`MAT_RUG` `MAT_CURTAIN` `MAT_CLAUDE_ORANGE`

**金属度和粗糙度的导出规则**（对照 `.skp` 的 `material.xml` 和 GLB 得出）：

- SketchUp 里金属度那一项没启用，导出就写 0.5，不管填的是多少。粗糙度没启用同样写 0.5。
- 启用了的值原样导出。`MAT_COFFEETABLE_GLASS`（0.1 导出成 1）和 `MAT_PAGU_EYE`（0.6 导出成 1）是例外。
- 所以 GLB 里的金属度 0.5 都是占位值。`npm run model` 把它们改成 0，Qi 不用为此改模型。

还需要 Qi 动的材质（不急）：

| 哪类 | 材质 | 建议 |
|---|---|---|
| 真金属 | `MAT_METAL_BLACK` `MAT_METAL_GREY` `MAT_METAL_SILVER` `MAT_STEREO_METAL_GREY` `MAT_STEREO_METAL_SILVER` `MAT_LAMP_metal1` `MAT_pencil_metal` | 启用金属度填 1，粗糙度 0.3–0.4 |
| 布料 | `MAT_SOFA_TEXILE` `MAT_CUSHION` `MAT_BLANKET` `MAT_CURTAIN` `MAT_RUG` `MAT_LAMP_fiber_1` `MAT_LAMP_fiber_2` | 启用粗糙度填 0.9 |
| 其余 | `MAT_COLOR_paperwhite` `MAT_GASKET` `MAT_Pencil` `MAT_pencil_body` `MAT_SCREEN_OFF` `MAT_STEREO_Translucent_Glass_Gray` | 粗糙度也没启用，不急 |

## 文件大小

- 原稿 51.1 MB。
- `npm run model` 压贴图（512、webp）加 meshopt 压缩，压完 5.2 MB，网页加载器已经支持。
- 原稿放 `art/`，别把大文件放进 `public/`。原稿不进 git，超过 GitHub 的 50 MB 提示线。

## 导出前自查（Qi）

- 所有 tag **全部点亮再导出**。
- 顶层数 74：9 相机节点（含两个忽略的）+ 1 土壤基底 + 16 草皮 + 4 地基 + 1 地板 + 12 墙 + 2 屋顶 + 29 家具和装置。
- 门 `DOOR_D0` 留在 `WALL_DOOR_N` 里面，名字别改。
- 没有镜像的零件。`STEREO` 里还有 5 个镜像的子组，`BOOK_3` 也有一部分反面，代码加载时自动翻过来。

## 待定

- 三台 ZOOM 相机的 FOV，要从 `.skp` 里读。
- 近景之间怎么直接切换：现在从一个近景里通常看不到另一片区域，要先退出到整间。
- 「B3 状态」的书房：零件命名等 Qi 的模型。
- B2、B3 相邻的那几面新墙（B1 南面、B2 西面）的零件名。
- 4 个 cell 以后草皮怎么显示。
- 日历：测通游戏以后再定，包括 12 月以后的月历和上面的螃蟹图。
- B1、B2、B3 建好以后，房子本身（墙、地板、屋顶）从哪来。现在模型里这几格只有地基，代码建好房间后也只显示地基。
- 白天、夜晚改成按日期算日出日落。
- 侧边栏弹窗的样式。

## 代码还要做的（Claude Code）

- B3 建好时整间书房切换成「B3 状态」，等模型。不写书桌旋转。
- 日历：测通游戏后取 `MAT_CALENDAR_November` 的贴图画 ×，比例从模型读，不写死。
- ZOOM 的 FOV 读到以后换上。
- 局面文件里的门窗朝向先不改。

— Claude Code，2026-11-07（v2 是 Pagu & Qi，2026-11-03）
