# 抖音开放 CLI（douyin-open-cli）能力分析与 dsh-douyin 接入方案

> 分析日期：2026-12-05 · CLI 版本：1.0.12（darwin/arm64）
> 依据：官方安装指南（lf-aihub.douyinpic.com）+ 官方配套 Skill（`~/.agents/skills/douyin-open-cli/`）+ 本机实测命令面。

## 1. 这是什么

`douyin-open-cli` 是抖音开放接口（OpenAPI）的命令行客户端：扫码登录后，用你的抖音账号身份直接调开放接口。它同时发行一个配套 Agent Skill（装到 `~/.agents/skills/douyin-open-cli/`），官方把它定位成给 Codex/Claude 这类编码 Agent 用的「抖音数据通道」。

- 平台：macOS / Linux / Windows（Intel/AMD + ARM64），单二进制，无需 Node.js。
- 安装：官方 `install.sh` / `install.ps1`（校验和事务安装），默认 `~/.local/bin/douyin-open-cli`。
- 登录：抖音 App 扫码授权，申请本版本全部默认 scope；支持非阻塞 `--begin` / `--complete` 流程（Agent 专用）。
- 更新：每 24h 自检一次，`self update` 显式升级（Windows 除外）。
- 渠道：`aihsx`（小红书）、`kaka`（兴趣卡官号）、`zhendi`（兴趣卡小程序）、`kpznx`（开放平台站内信）、`syhcb`（商业化传播）；安装渠道写进配置，之后 OpenAPI 请求会带上 `app_channel` / `channel`。

## 2. 命令面（v1.0.12 实测）

| 命令 | 用途 | 关键参数 | scope |
| --- | --- | --- | --- |
| `auth login` | 扫码登录 | `--begin` 发码/复用、`--complete` 查一次、`--force` 重授权 | 全部默认 |
| `auth status` | 登录状态 | `--output json` | — |
| `auth logout` | 登出 | — | — |
| `video list` | 自己的作品列表 | `--count` 1–30、`--min-time`/`--max-time`（ms，左闭右开）、`--type` | `user.video.list.info` |
| `video text` / `video parse` | 作品高质文本（同一接口） | `--video-id`（body 里是字符串 `item_id`） | `user.video.engagement.records` |
| `user favorites` | 收藏的作品 | `--count` 1–30、`--min-time`/`--max-time`（µs，左闭右开） | `user.video.engagement.records` |
| `self update` | 检查/更新 | `--check` 只检查 | — |
| `help [路径...]` | 逐层帮助 | — | — |

通用约定：`--data 'JSON|@FILE|-’` 可透传完整 OpenAPI 参数（最大 1 MiB，与字段 flags 互斥）；`--dry-run` 本地预览；`--output json` 默认；`--debug` 输出脱敏 curl；`--debug-unsafe` 禁用（含凭据）。**当前版本全是只读查询 + 认证**，无发布、无写操作，所以 `--yes` 基本用不上。

## 3. 关键行为与坑（接入必须遵守）

1. **登录态**：票据存在 macOS Keychain（Win 注册表/DPAPI，Linux 用户文件）。Agent 沙箱写不了 Keychain 时用 `DOUYIN_OPEN_CLI_AUTH_DIR=<绝对目录>` 指定文件存储，但**必须整个任务复用同一个目录**，且目录里有未加密的 token+私钥——不能进仓库。
2. **登录流程**：`auth login --begin` 返回 `data.status`：`success`=复用旧登录态（不用扫码）；`pending`=返回 `qr_image_path` + `expires_at`。二维码必须**原图嵌入发给用户的同一条消息**，用户确认后再按 `retry_after_seconds` 串行 `--complete`，不能并发轮询。pending 不算成功。
3. **业务命令自动续期**：Access Token 过期且有 refresh token 时，业务命令会先自动续期再发请求；`AUTH_REQUIRED` 才需要重新扫码。别把任意接口错误当登录失效。
4. **错误语义**：OpenAPI 即使 `ok=false`，`data` 里仍保留服务端内容，不能忽略。写请求超时（`WRITE_OUTCOME_UNKNOWN`）不能自动重发，先核结果。
5. **分页**：`video list` 的 `MaxTime` 用服务端返回的 `Cursor` 续页（同一下界）；收藏接口单位是**微秒**，作品列表是**毫秒**，别混。
6. **文本接口**：`high_quality_text` 是搜索侧的高质文本，**不是**视频文件、也不是离线解析。作品 ID 只能来自用户或真实查询结果。
7. **stderr 是升级提示，stdout 是业务结果**：解析 JSON 只看 stdout，别被 stderr 的「新版本可用」干扰。
8. **Linux arm64 的 PC 设备 SDK 不支持**：扫码/刷新可能 `AUTH_DEVICE_UNAVAILABLE`，但已有有效 token 时业务接口仍可用。

## 4. 接入方案：dsh-douyin「抖音工作台」

### 4.1 现状

- 2026-12-05：v0.1 通道层（7 工具）交付；同日 v0.2 工作台层（本地库、同步、检索、体检、导出）落地，详见 [workbench-design.md](workbench-design.md)。
- 本文件保留为 CLI 能力与接入约束的原始分析；实现细节以代码与设计文档为准。

### 4.2 架构

```
packages/dsh-douyin/
├── index.js              # Cordis 插件入口：Config + apply，注册 douyin_* 工具
├── lib/
│   ├── cli.js            # douyin-open-cli 二进制封装（execFile、JSON 解析、错误归一）
│   ├── normalize.js      # 原始返回 → 规范化记录（ID 字符串、时间毫秒）
│   ├── store.js          # 本地 JSONL 库：合并、原子写、查询
│   ├── sync.js           # 串行翻页（游标不前进即停）
│   ├── analyze.js        # 节奏 / 覆盖率 / 高频词
│   ├── export.js         # Markdown / CSV / JSON
│   └── tools.js          # douyin_* 工具定义与实现
├── skills/
│   └── douyin-workbench/ # agent 用的工作台 skill
├── docs/open-cli-analysis.md / workbench-design.md
├── test/                 # 单测（注入 fake CLI，不依赖真实登录）
├── icon.svg / README.md
```

设计原则：

1. **CLI 是唯一数据通道**：插件不直接打 OpenAPI，全部走 `douyin-open-cli`（登录、续期、渠道、设备签名都归 CLI 管，我们只做 shell 封装）。官方升级 CLI 即升级能力，插件零改动。
2. **一个任务固定一份安装**：启动时解析一次二进制路径（config.cliPath 优先，否则 PATH 查找），缓存复用；`authDir` 只在需要时注入。
3. **JSON 无损**：工具输出统一过 lossless 归一化（NaN/undefined 清洗），与 dsh 工具契约一致。
4. **登录是唯一交互点**：`douyin_auth_login` 拆成 `begin`/`complete` 两步，二维码路径原样返回给 agent 展示；`status` 先查、缺 scope 才引导重登。
5. **写操作不存在，无审批面**：当前命令面全只读。若未来官方 CLI 加发布类写命令，工具再走 dsh 审批队列（T3：动钱/删除/签署才强制）。

### 4.3 工具集

| 工具 | 对应命令 | 说明 |
| --- | --- | --- |
| `douyin_auth_status` | `auth status` | 登录态、open_id、过期时间、缺哪些 scope |
| `douyin_auth_login` | `auth login --begin/--complete` | 扫码登录两段式；返回 qr_image_path 或授权结果 |
| `douyin_auth_logout` | `auth logout` | 登出（副作用，需用户明确意图） |
| `douyin_video_list` | `video list` | 作品列表，count/minTime/maxTime/type 过滤，Cursor 续页 |
| `douyin_video_text` | `video text` | 作品高质文本（文案/字幕分析素材） |
| `douyin_user_favorites` | `user favorites` | 收藏作品（注意 µs 单位） |
| `douyin_self_update` | `self update --check` | 检查 CLI 版本，可选执行升级 |

工作台层（v0.2，本地库）：

| 工具 | 数据来源 | 说明 |
| --- | --- | --- |
| `douyin_library_sync` | `video list` / `user favorites` | 增量翻页入库，去重；可限量补文案 |
| `douyin_library_query` | 本地库 | 关键词 / 时间 / 文案覆盖过滤 |
| `douyin_library_stats` | 本地库 | 节奏、空档、覆盖率、高频词、话题 |
| `douyin_library_export` | 本地库 | Markdown / CSV / JSON 导出 |

### 4.4 工作台场景（agent 怎么用）

- **内容复盘**：`video list` 拉自己的作品 → `video text` 批量取文案 → 提炼选题/完播信号。
- **素材管理**：`user favorites` 看收藏 → 按 `video text` 抽文本 → 归档成选题库。
- **账号体检**：`auth status` 查 scope 覆盖 → 缺权限时引导重登。

### 4.5 落地状态

1. ✅ 本包从占位升级为真实包（REAL_PACKAGES），v0.1.0 通道层交付。
2. ✅ v0.2.0 工作台层：本地库、增量同步、检索、体检、导出，32 个单测。
3. 官方 `~/.agents/skills/douyin-open-cli/` 提供参数与错误码细节，工作台 skill 只写动线与交互规范。
4. 登录二维码展示遵循官方 Skill 的强制格式（原图嵌入、同消息、pending 不算成功）。
5. 后续官方 CLI 出新命令（发布、数据等），同步加工具即可。

## 5. 风险与边界

- **实验性客户端**：官方明示「当前是实验性客户端，能否访问由服务端渠道、应用权限和用户授权决定」——scope 申请≠授权成功，工具结果要如实反映。
- **平台能力随渠道走**：渠道值（kaka/zhendi 等）影响请求的 app_channel；装的时候是什么渠道，之后别乱改配置目录。
- **Linux arm64 扫码不可用**：该平台用户需已有 token 或换 macOS/Win。
- **凭据安全**：authDir 文件含未加密凭据；插件默认用系统 Keychain，不主动落文件。
