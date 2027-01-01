# 三站前端复查与修复报告（Gemini Neon）

> 复查范围：仅限 `mall/frontend/`、`news/frontend/`、`reels/frontend/`（静态代码审计 + 媒体路径全量核对 + `npm run build` 生产构建验证；未改动后端、数据库、SDK、端口或部署配置，未启停本地服务）。

---

## 一、静态复查与核对结果

1. **图片与短视频路径全量核对（`TOTAL_MISSING=0`）**
   - `mall`：12 处 `/mall/images/*.jpg` 引用全部存在于 `mall/frontend/public/images/`，与 `mall/schema.sql` 一致。
   - `news`：12 处 `/news/images/*.jpg` 引用全部存在于 `news/frontend/public/images/`，与 `news/schema.sql` 一致。
   - `reels`：8 张封面图与 12 段本地 9:16 H.264 短视频（`reel-01-sports.mp4` ~ `reel-12-outdoor.mp4`）共 20 处 `/reels/media/*` 引用全部存在于 `reels/frontend/public/media/`。
2. **三站构建验证（全部通过）**
   - `mall/frontend`：`npm run build` 成功（`base: '/mall/'`，2.04s）。
   - `news/frontend`：`npm run build` 成功（`base: '/news/'`，保留 `<script src="/news/sdk.js">`，1.79s）。
   - `reels/frontend`：`npm run build` 成功（`base: '/reels/'`，保留 `<script src="/reels/sdk.js">`，2.22s）。

---

## 二、已发现并直接修复的问题

### 1. 星选商城 (`mall/frontend/`)
- **定时器泄漏修复**：`HomeView.vue` 原在 `onMounted` 中返回清理函数（Vue 3 不执行返回值），改为 `onBeforeUnmount` 显式 `clearInterval`。
- **手机端 390px 布局与溢出修复**：
  - `style.css` 增加 `overflow-x: hidden`；`Navbar.vue` 允许 `.nav-actions` 与 `.eco-links` 换行，新增点击外部与路由切换自动收起用户下拉菜单，并将头部搜索框与 `route.query.q` 双向同步。
  - `HomeView.vue` 修复主推 CTA 长按钮在窄屏因 `white-space: nowrap` 导致的横向溢出，优化价格区间输入框与排序下拉在小屏下的弹性排版；监听 `session.me.id` 变更自动刷新商品收藏状态。
  - `ProductDetailView.vue` 修复面包屑、缩略图条和价格栏在窄屏溢出；监听 `session.me.id` 刷新详情收藏态。
  - `App.vue` 给左下角行为上报提示条增加 `max-width` 限制与手动关闭按钮，撤回授权时自动清空提示，并去除页脚多余反引号。
- **空状态与商家重提鲁棒性**：`MerchantView.vue` 补齐商品管理 Tab 的加载/空状态提示；修复广告列表「修改并重提」在本地商品未匹配时静默无响应的问题；在建广告弹窗补充官方高清素材快捷切换与 `@error` 破图兜底。

### 2. 潮汐资讯 (`news/frontend/`)
- **广告竞态与首屏重复请求修复**：`AdSlotCard.vue` 增加单调递增 `requestSeq` 防异步乱序覆盖，并等待 `newsSession.loaded` 就绪后再发首次 `Eco.request`，避免 `/news/api/me` 未返回前触发重复广告请求；新增广告图 `@error` 兜底。
- **空状态与窄屏适配**：
  - `HomeView.vue` 检索无结果时补齐「查看全部头条报道」重置按钮；当频道/搜索仅剩 1 篇文章时改用 `Math.min(1, articles.length - 1)` 保留 `NEWS_FEED` 插入位（无合格广告仍自动收起）；修复侧栏卡片及文章元信息在 390px 下的挤压溢出。
  - `NewsHeader.vue` 允许生态链接换行并同步路由搜索词；`ArticleDetailView.vue` 监听 `newsSession.me.id` 刷新赞/藏状态，并优化移动端评论区内边距与换行。

### 3. 光年视界 (`reels/frontend/`)
- **消除首屏阻塞与重复广告请求**：`FeedView.vue` 原先在首屏串行循环 4 次 `requestReelsAd(800)`（平台异常时最多阻塞 3.2s）且与 `refreshMe` 触发双次 `buildFeed`。已重构为：等待 `reelsSession.loaded` 后立即渲染并播放首条视频，采用按需非阻塞预取策略（仅在接近第 3/6/9… 条视频时请求 `REELS_CARD`，空填充直接跳过不留空卡），并加入 `feedSeq` 防止切频道乱序。
- **避免重复上报 `DISPLAY`**：`ReelAdCard.vue` 移除与 `common/sdk.js` 内部重复的 `visibilitychange` 重挂载逻辑（由 `Eco.observe` 原生管理前后台切换计时，划走/跳过/卸载仍严格调用 `cleanup()`），并限制推广图 `max-height: 44dvh` 防止矮屏截断 CTA 按钮。
- **短视频切换、进度恢复与移动端交互增强**：
  - 使用 `100dvh`（带 `100vh` 回退）避免移动端浏览器地址栏遮挡进度条与操作区。
  - 增加 `@loadedmetadata` 回调确保切回历史视频时准确恢复播放进度，新增 `@error` 异常提示与一键重试按钮。
  - 移动端顶部栏补齐「已关联（撤回）」与「退出」按钮，频道栏支持独立横向滚动且不撑破 390px 宽度；同时在移动端播放器右上角补充 `↑` / `↓` 快捷切换按钮，兼顾触屏滑动与窄屏点击测试。

---

## 三、待本地服务就绪后实测验证事项

1. **三视口视觉与滚动实测**（`390px` / `768px` / `1440px`）：在 `http://localhost:18280/mall/`、`/news/`、`/reels/` 确认无横向滚动条、弹窗/抽屉可正常滚动、图片与 MP4 均返回 `200`。
2. **授权与精准链路闭环**：
   - 登录 `user / Demo@2026`，测试仅勾选「记住我」与勾选「自动登录」后的会话恢复（`/api/resume` 与自动续期）及退出作废。
   - 三站依次点击「关联个性化推荐」往返 `/ads/#/connect`，核对 `linked` 状态更新、商城浏览/收藏/加购上报，以及撤回授权后停止精准推荐。
3. **媒体广告 SDK 与短视频切换实测**：
   - 核对潮汐资讯 `NEWS_FEED` / `NEWS_BOTTOM` 与光年视界每 3 条穿插的 `REELS_CARD`：无合格广告时彻底折叠无空框；有广告时停留 ≥1s 触发 1 次 `VIEWABLE`，快速划走或切后台不误计费，点击正确跳转 `/mall/#/product/{id}`。
   - 验证短视频滚轮、`↑`/`↓`、触屏滑动、空格暂停、静音及切换回旧视频后的进度恢复。
