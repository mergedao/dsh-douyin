# dsh-douyin 工作台设计

> 2026-12-05 · 基于 douyin-open-cli 1.0.12

## 1. 定位

不是「把 7 个抖音命令包成工具」，而是**创作者的本地内容工作台**：

> 把官方 CLI 的只读查询，沉淀成一份可持续积累、可查询、可分析、可导出的账号内容资产。

一句话区分：

- CLI 回答「这次接口返回了什么」。
- 工作台回答「我这一年发了什么、文案资产在哪、节奏断没断、下一条选题做什么」。

## 2. 三层结构

```
┌─────────────────────────────────────────────┐
│ 交互层  session 工具 + Skill（现在）          │
│         可选的 web 面板（下一阶段）            │
├─────────────────────────────────────────────┤
│ 工作层  统计 / 检索 / 选题库 / 导出            │
├─────────────────────────────────────────────┤
│ 数据层  本地内容库（JSONL）+ 增量同步 + 去重    │
├─────────────────────────────────────────────┤
│ 通道    douyin-open-cli（唯一数据来源）        │
└─────────────────────────────────────────────┘
```

**为什么必须有数据层**：CLI 单页最多 30 条、纯只读、无历史。不做本地库，每次复盘都要重新拉、重新翻页、还拼不出跨月视图。数据层是整个工作台的地基。

## 3. 数据模型

本地库默认 `~/.dsh-douyin`（可配 `libraryDir`）：

```
videos.jsonl     一行一个作品
favorites.jsonl  一行一个收藏
state.json       同步水位（lastVideoSyncAt / lastVideoCursor / 计数）
exports/         生成的 Markdown / CSV / JSON
```

规范化后的作品：

| 字段 | 说明 |
| --- | --- |
| `id` | item_id，**字符串**（抖音 ID 超 2^53，转数字会丢位） |
| `title` | 标题 / desc |
| `cover` | 封面 URL |
| `createTime` | 投稿时间，统一毫秒（CLI 秒/毫秒都兼容） |
| `type` | 媒体类型（若返回） |
| `highQualityText` | 搜索侧高质文案（按需补拉） |
| `firstSeenAt` / `lastSeenAt` | 首次入库 / 最近一次见到（增量与新鲜度的依据） |

合并语义：新数据只覆盖非空字段，`firstSeenAt` 永不改写，`lastSeenAt` 每次同步前移——这样「文案被补上了」「标题改了」都能看出来，而不会被空值冲掉。

## 4. 工具面（11 个）

通道层 7 个：

`douyin_auth_status` / `douyin_auth_login` / `douyin_auth_logout` / `douyin_video_list` / `douyin_video_text` / `douyin_user_favorites` / `douyin_self_update`

工作台层 4 个：

| 工具 | 做什么 | 关键设计 |
| --- | --- | --- |
| `douyin_library_sync` | 增量同步作品/收藏进本地库 | 串行翻页、游标不前进即停、失败保留已入库部分；`withText` 限量补文案 |
| `douyin_library_query` | 关键词 / 时间 / 有无文案过滤 | 纯本地，毫秒级，不耗接口配额 |
| `douyin_library_stats` | 库体检：节奏、覆盖率、高频词、话题 | 只做内容面，不装成数据报表 |
| `douyin_library_export` | 导出 Markdown 选题库 / CSV / JSON | 写 `exports/`，返回绝对路径给 agent 交付 |

## 5. 典型工作流

1. **建库**：`douyin_library_sync(scope=all)` → 翻页直到游标耗尽。
2. **补文案**：`douyin_library_sync(withText=true, textLimit=20)` → 只补缺失的，串行请求。
3. **复盘**：`douyin_library_stats` 看月度节奏 + 最长空档 + 高频词。
4. **找素材**：`douyin_library_query(keyword="露营", from=…)`。
5. **交付**：`douyin_library_export(format=markdown)` → 选题库文档；CSV 给表格。

## 6. 边界（必须如实说）

- **没有效果数据**：CLI 不提供播放、点赞、评论、完播。所有「哪条爆了」的问题都答不了，只能用内容与节奏侧写。
- **只读**：当前命令面无发布、无编辑、无删除。用户要「发作品」只能引导到开放平台网页。
- **实验性客户端**：scope 申请 ≠ 授权成功，能否访问由服务端渠道与授权决定，结果以实际返回为准。
- **收藏时间单位是微秒**，作品是毫秒；库里统一存毫秒，但透传 CLI 参数时按各自口径。
- **登录二维码**必须原图嵌进同一条消息，pending 不算成功。

## 7. 路线图

| 版本 | 内容 | 状态 |
| --- | --- | --- |
| v0.1 | CLI 通道封装 7 工具 + 官方登录交互规范 | 已完成 |
| v0.2 | 本地内容库：sync / query / stats / export、规范化、增量、测试 | 已完成 |
| v0.3 | web 工作台面板：`main` 槽位（key `douyin-workbench`）+ 侧栏图标/底部入口，版式对齐 dsh-jobs（44px 顶栏：品牌 + 状态胶囊 + 分段页签；工具行；内容区），页签与面板打开状态写入 sessionStorage | 已完成（v0.3.2） |
| v0.4 | 官方图标、统一图标系统、单一同步按钮、对话优先（每页 Agent 入口 + `douyin/changed` 双向刷新 + `douyin_library_fill_text`） | 已完成（v0.4.0） |
| v0.5 | 选题库增强：标签、评分、相似度去重、周报生成 | 计划 |

面板直接手写 `lib/client.js`（`window.__ModuleLoader__` + React.createElement），不引入打包链：组件规模可控，省掉 esbuild/TS 构建步骤，升级只改一个文件。

## 8. 验收标准

- `pnpm test` 全绿，且同步逻辑用 fake CLI 覆盖翻页、停滞、错误三条路径。
- 真实 CLI 下：未登录时 sync 返回 `AUTH_REQUIRED`，不编造数据；登录后能建库并导出。
- 库文件可直接 `cat`/`jq` 检查，不依赖数据库。
- 空库时 stats/export 不报错，给出明确空状态。
