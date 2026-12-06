---
name: douyin-workbench
description: 抖音工作台：用 douyin_* 工具完成抖音账号的内容工作——扫码登录、增量建库（douyin_library_sync）、检索（douyin_library_query）、节奏体检（douyin_library_stats）、选题库导出（douyin_library_export），底层是官方 douyin-open-cli。
whenToUse: 用户提到抖音账号数据、自己的作品/收藏、内容复盘、选题整理、文案资产、发布节奏时使用；登录抖音相关操作也用它。
---

# 抖音工作台（douyin-workbench）

用 `douyin_*` 工具完成抖音账号的内容工作：登录、建库、检索、体检、导出。
底层是官方 `douyin-open-cli`（唯一数据通道）；官方 Skill 在 `~/.agents/skills/douyin-open-cli/`，含完整参数与错误码。本文件只写工作台怎么用工具。

## 默认动线：先建库，再回答

一次性盘点、复盘、选题、导出类需求，**先 `douyin_library_sync`**（默认 all，自动翻页去重），后续全部查本地库：

| 需求 | 工具 |
| --- | --- |
| 查登录态 / 缺哪些 scope | `douyin_auth_status` |
| 扫码登录 | `douyin_auth_login`（两段式 begin/complete） |
| 用户明确要求退出 | `douyin_auth_logout` |
| 把我的作品/收藏盘一遍 | `douyin_library_sync` |
| 找某段时间/关键词的作品、只看有文案的 | `douyin_library_query` |
| 看发布节奏、文案覆盖率、高频词 | `douyin_library_stats` |
| 导出选题库 / 给表格的 CSV | `douyin_library_export` |
| 临时精确查一页（≤30） | `douyin_video_list` / `douyin_user_favorites` |
| 单条作品文案 | `douyin_video_text` |
| CLI 版本检查 / 升级 | `douyin_self_update` |

规矩：

1. 同一个问题不要反复翻接口：库里有就查库，只有缺数据才 sync。
2. 文案缺口用 `douyin_library_sync(withText=true, textLimit=N)` 批量补，逐条串行，别一次拉全量。
3. 用户问「哪条数据好/播放多少」——CLI 没有播放、点赞、完播数据，如实说明只能做内容与节奏分析，不要编指标。
4. 导出后用绝对路径交付文件，别把整份 Markdown 贴进对话。

## 面板与工具的分工

- 用户说「打开工作台 / 看看界面」：让他点左侧栏面板列表的「抖音工作台」图标（或侧边栏底部「抖音」按钮）。工作台会占满右侧主区域，版式和 dsh-jobs「找工作」一致：44px 顶栏（品牌 + 登录状态胶囊 + 分段页签）+ 工具行 + 内容区，页签为概览、作品墙、收藏、文案、导出；页面里的登录会直接出二维码。顶栏右上角是账号头像，下拉里是同步 / 自动同步 / 换号登录 / 退出 / 复制库路径；面板每个页签都有「对话 / 让 Agent …」入口，会把已登录状态、item_id 等上下文带进新会话；补文案在对话里用 `douyin_library_fill_text`，面板和对话共用 `~/.dsh-douyin`，任一侧写入后另一侧会自动刷新。
- 面板负责「看」和「点」；会话里的 `douyin_*` 工具负责批量、跨库、可编排的活。两边读写同一个本地库，不重复拉数据。

## 登录交互铁律（官方 Skill 强制）

1. `douyin_auth_login` step=begin 返回 `status`：
   - `success`：已有有效登录态，直接复用，**不要**展示二维码。
   - `pending`：返回 `qrImagePath` + `expiresAt`。**必须**把该 PNG 原图嵌入发给用户的同一条消息正文（Markdown 图片语法，不进代码块），并写清有效期。只说「扫描下方二维码」而不附图 = 违规。
2. 用户回复「已确认」后，按 `retryAfterSeconds` 串行调用 step=complete 一次；仍 pending 就保留原流程，不重复请码、不并发轮询。
3. pending 不算登录成功；只有 complete 返回成功才算。成功后不再引用旧二维码路径。
4. 登录失败先看 `auth status` 区分缺票据/过期/缺 scope，不要随手 logout 或重新请码。
5. 业务命令会自动续期过期 token；只有 `AUTH_REQUIRED` 才需要重新扫码。

## 数据口径

- `video list`：`[minTime, maxTime)`，**毫秒**；服务端 cursor 作为下一页 `maxTime`，保持同一 `minTime`。过滤后可能少于 count，不等于没登录。
- `user favorites`：`[minTime, maxTime)`，**微秒**。展示实际收藏，不要误称点赞。
- `video text`：返回 `high_quality_text`（搜索侧文案），不是视频文件；库里已有文本就不再请求。
- 本地库：ID 存字符串，时间存毫秒；`firstSeenAt` 是首次入库时间，别拿它当发布时间。
- OpenAPI 即使 ok=false，`data` 里仍有服务端内容——先看 data 再下结论。

## 边界

- 当前 CLI 命令面全只读（认证 + 查询），无发布、无写操作；若用户要求「发作品」「改资料」，如实说明官方 CLI 尚不支持，引导到抖音开放平台网页。
- 平台是实验性客户端：scope 申请 ≠ 授权成功，结果以实际返回为准。
- stderr 是升级提示，stdout 才是业务 JSON，别混淆。
