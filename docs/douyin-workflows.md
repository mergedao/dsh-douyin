# 抖音发布链路调研（2026-12）

## 结论先说

本机的 `douyin-open-cli`（1.0.12，已是最新）只有读能力：`auth`、`video list`、`video parse/text`、`user favorites`、`self update`。**没有发布、改资料、播放/互动数据接口**。因此工作台把「发布」设计成「本地备好成片 → 你在抖音创作服务平台点确认」，而不是伪造一个做不到的按钮。

## 官方可用的发布路径

1. **OpenAPI 上传 + 创建视频**
   - `POST /api/douyin/v1/video/upload_video/` → 拿 video_id，再创建。
   - 需要 scope `video.create.bind`，并在控制台「能力实验室 - 代替用户发布内容到抖音」申请，用户授权后才能用。
   - 限制：单文件 ≤300MB（>50MB 建议分片，>300MB 必须分片）、时长 ≤15 分钟、推荐 720p 以上竖版；带第三方 logo/水印命中审核会降权甚至下架。
2. **移动端 SDK 投稿（aweme.share）**
   - 从 App 拉起抖音编辑页/发布页，参数对齐发布器，用户手动确认。
   - 需要应用资质：企业主体、注册资本 ≥50 万、注册 ≥1 年、正式应用，且仅对创作工具/社区/硬件配套/游戏类开放。
3. **H5 分享（h5.share + openTicket）**
   - 网页端分享单图/单视频到抖音，同样需要「发布内容至抖音」能力 + H5 场景开通。

三条路都要求**投稿用户是内容的原创作者**，营销/搬运类内容不在开放范围。这也是「搬运」只能做本地加工、发布必须人工确认的根本原因。

## 对我们项目的落地方式

- 现在：`搬运` 页 = 外链解析 → 下载源片 → 1080×1920 成片 → 复制路径 → 创作服务平台手动上传。
- 若以后拿到 `video.create.bind`：在 `lib/porter.js` 后接一个 `publish()`，用同样的 job 目录直接上传 final.mp4 即可，其余链路不用改。
- 不建议用浏览器自动化硬怼上传页：验证码、风控、账号安全都不受控，且违反平台对自动发布的管理要求。

## 代理

搬运链路（yt-dlp 解析/下载）的代理按以下顺序解析，命中即用：

1. `DOUYIN_PORTER_PROXY`（pipeline 专用覆盖）
2. `HTTPS_PROXY` / `https_proxy`
3. `HTTP_PROXY` / `http_proxy`
4. `ALL_PROXY` / `all_proxy`
5. macOS 系统代理（`scutil --proxy`，给 GUI 启动、没有 env 的场景兜底）

所以只要本机 `https_proxy` 或系统代理开着，直接 `dsh web` 就能解析外链，不必额外设置。

## 参考

- 上传视频（OpenAPI）：https://developer.open-douyin.com/m/docs/resource/zh-CN/dop/develop/openapi/video-management/douyin/create-video/upload-video
- 发布能力使用规范：https://developer.open-douyin.com/docs/resource/zh-CN/dop/operation-standard/platform-capabilities/useclue
- H5 发布场景：https://developer.open-douyin.com/docs/resource/zh-CN/dop/develop/sdk/web-app/h5/share-to-h5/
