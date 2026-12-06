# dsh-douyin 抖音工作台

把官方 `douyin-open-cli` 接进 DeepSeek Harness（`dsh`），并加一层本地内容库与搬运管线，全部以 `douyin_*` 工具暴露给 agent。

## 功能

- **登录与账号**：`douyin_auth_login`（begin 发码 / complete 确认两段式，二维码原图嵌入消息）、`douyin_auth_status`、`douyin_auth_logout`（副作用，需用户明确要求）。
- **作品与收藏**：`douyin_video_list`（单页 ≤30，Cursor 续页）、`douyin_video_text`（搜索侧高质文案）、`douyin_user_favorites`（µs 时间单位）。
- **本地内容库**：`douyin_library_sync`（增量建库、去重）、`douyin_library_query`、`douyin_library_stats`（发布节奏 / 文案覆盖率 / 高频词）、`douyin_library_export`（Markdown / CSV / JSON 选题库）、`douyin_library_fill_text`（缺文案批量补齐）。
- **搬运管线**：`douyin_porter_probe`（yt-dlp / ffmpeg 依赖体检）、`douyin_porter_inspect`（外链元数据）、`douyin_porter_download`（源片落盘）、`douyin_porter_render`（1080×1920 竖屏成片：原画面居中 + 模糊背景补边）、`douyin_porter_jobs`。
- **CLI 维护**：`douyin_self_update`（版本检查与升级）。

## 使用

面板「抖音工作台」与对话工具共用 `~/.dsh-douyin` 本地库，任一侧写入另一侧自动刷新。搬运默认读 `DOUYIN_PORTER_PROXY` / `https_proxy` / `http_proxy` / macOS 系统代理；连不上 YouTube/TikTok/X 时显式设置代理。

## 限制

- 底层 CLI 命令面全只读：**无发布、无写操作**。发布仍在抖音创作服务平台（网页）人工确认，素材需拥有使用权。
- CLI 不提供播放 / 点赞 / 完播数据，内容分析仅限文本与节奏维度。
- 登录态依赖官方开放平台授权，scope 申请 ≠ 授权成功，以实际返回为准。
