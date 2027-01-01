# 三站 UI 与交互 V2 升级交付说明（Gemini Neon）

> 开发范围：仅修改 `mall/frontend/`、`news/frontend/`、`reels/frontend/` 三个前端目录，参考 `test-results/20261221102033148/` 原始截图与 `tools/suite.mjs` 测试选择器；未改动后端、数据库、SDK、端口、部署配置与测试脚本。

---

## 一、全局统一升级

1. **全面移除学生项目式说明文案与 Emoji 图标**
   - 清理「多站点广告精准投放生态 · 媒体站 A」「登录体验精准投放闭环」「保持可见 1 秒计入有效曝光」「每 3 条含推广机会」等说明性文案，替换为克制、成熟的商业产品语境，同时保留跨站导航入口与明示的「关联个性化推荐 / 已关联个性化」授权操作。
   - 三站分别内置统一描边风格的定制 SVG 图标组件（`mall/frontend/src/components/Icon.vue`、`news/frontend/src/components/NewsIcon.vue`、`reels/frontend/src/components/ReelIcon.vue`），静态检查全源码 `EMOJI_HITS=0`。
2. **严格对齐广告接口新字段 `matched: boolean` / `reason: string`**
   - 更新 `news/frontend/src/api/client.ts` 与 `reels/frontend/src/api/client.ts` 的 `EcoAd` 类型，在 `AdSlotCard.vue` 与 `ReelAdCard.vue` 中严格按 `ad.matched === true` 才展示偏好匹配提示；当 `ad.matched === false`（通投/兜底）时仅展示 `ad.reason` 或「精选品牌推广」，杜绝将通投标成用户兴趣匹配。
3. **无障碍、空状态与动效细节**
   - 三站统一补齐 `:focus-visible` 键盘焦点环、`@media (prefers-reduced-motion: reduce)` 降级、带 SVG 图标的空状态与错误重试状态、轻量化悬停反馈。
4. **保留 `tools/suite.mjs` 全量选择器与业务接口**
   - 静态验证 `SELECTOR_FAILS=0`：完整保留 `.prod-card`、`.prod-name`、`.main-img`、`.lead-main`、`.art-title`、`.eco-ad-card`、`.eco-ad-card .ad-title`、`<video>`、`.ad-title`（`REELS_CARD`）及 `ArrowDown` 切换逻辑和全部现有 `/api/*` 契约调用。

---

## 二、分站点实际交付内容

### 1. 星选商城 (`mall/frontend/`) — 净白现代精品买手店风格
- **首页主视觉重构 (`HomeView.vue`)**：
  - 放弃原先过高的深色大框与截断标签，改用浅色建筑感画廊式横向主推卡片（278px 桌面端高度），配现有四款旗舰商品大图、清晰标题/副标题/价格与完整短名切换（`疾风跑鞋 / 声域耳机 / 光影微单 / 山脊帐篷`）。
  - **移动端 390px 首屏可见商品**：手机端主推卡收束为 132px 紧凑横版卡片，下方紧接单行横向滚动类目栏与两列 `.prod-card` 商品网格，第一屏直接呈现商品。
- **搜索筛选与详情/购物袋优化**：
  - 筛选栏新增快捷价格区间（不限 / ¥1000内 / ¥1000-3000 / ¥3000+）与精准输入联动，实时显示命中件数；`Navbar.vue` 改用几何品牌标识与 SVG 动作按钮。
  - `CartDrawer.vue` 补充「清空购物袋」、逐项按钮加载防连点与包邮汇总提示；`ProductDetailView.vue` 优化规格选择、下架提示与简洁的个性化偏好条。
- **商家提交流程优化 (`MerchantView.vue`)**：
  - 推广计划提交前增加前端即时校验（标题、出价/预算 > 0、日限额 ≤ 总预算）与内联错误条，保留双媒体实时预览与重提能力。

### 2. 潮汐资讯 (`news/frontend/`) — 深度编辑部报刊风格
- **报头与频道排版升级 (`NewsHeader.vue`、`HomeView.vue`)**：
  - 强化报刊级衬线标题层级与细线分隔，频道栏改为带绯红下划线的单行可滚动标签（消除 390px 下双行胶囊堆叠）。
  - 默认首页下方「最新报道」流自动跳过 Bento 封面区已展示的 4 篇头条，避免重复首条，同时保持信息流中稳定插入 `NEWS_FEED` 原生推广位（无广告自动折叠）。
- **沉浸阅读与互动工具 (`ArticleDetailView.vue`、`BookmarksView.vue`)**：
  - 新增顶部固定 3px **实时阅读进度条**与正文上方百分比读数。
  - 新增 **正文字号调节（小 / 标准 / 大）** 并持久化至 `localStorage`。
  - 收藏文章后展示内联绿色确认条与「查看收藏夹」直达入口；收藏夹页面支持卡片内一键取消收藏。

### 3. 光年视界 (`reels/frontend/`) — 暗黑 OLED 沉浸影院风格
- **播放器控制全面升级 (`FeedView.vue`)**：
  - 底部升级为**可拖拽自定义进度条**（支持 Pointer 拖拽定位与悬停圆点放大）+ 实时 `MM:SS / MM:SS` 时间码显示。
  - 顶部控制区新增**播放倍速切换按钮**（`0.75x / 1x / 1.25x / 1.5x / 2x`，快捷键 `S`），切换视频后自动保持所选倍速。
  - 桌面端右侧栏新增**键盘快捷键帮助浮层（`?` 按钮或 `?` 键）**，同时支持 `← / →` 快退/快进 2 秒、`Space` 播放暂停、`M` 静音、`↑ / ↓` 切换。
  - 移动端增加触屏纵向拖动阻尼位移反馈，同时保留右上角 `↑ / ↓` 触控切换与登录/关联/撤回/退出入口。
- **推广卡逻辑保持 (`ReelAdCard.vue`)**：
  - 保持每 3 条按需非阻塞预取 `REELS_CARD`、跳过按钮、`Eco.observe` 观察与销毁清理，以及 `matched / reason` 准确归因文案。

---

## 三、构建验证结果

- `mall/frontend`：`npm run build` 通过（2.34s，`dist/assets/index-Cc6B24MI.js` / `index-CwZ0-6j6.css`）。
- `news/frontend`：`npm run build` 通过（2.23s，`dist/index.html` 保留 `<script src="/news/sdk.js">`）。
- `reels/frontend`：`npm run build` 通过（2.81s，`dist/index.html` 保留 `<script src="/reels/sdk.js">`）。

---

## 四、待联调与实测验证事项（本轮未启动服务，由 Codex 最终测试覆盖）

1. **四视口截图与溢出回归**（`1440 / 1280 / 768 / 390`）：确认商城 `390px` 首屏可同时看到紧凑主视觉与首批商品卡片、三站无横向溢出与破图。
2. **新广告字段 `matched` / `reason` 实机核对**：验证精准命中场景（`matched: true`）与未关联/通投兜底场景（`matched: false`）在 `NEWS_FEED`、`NEWS_BOTTOM`、`REELS_CARD` 上的文案准确区分。
3. **新增交互实测**：新闻详情页滚动进度条与字号切换持久化、短视频进度条拖拽定位、倍速切换、键盘快捷键浮层及手机端上下滑手势体验。
4. **`tools/suite.mjs` 全量自动化回归**：确认跨站授权、精准投放、可见曝光、并发扣费与点击回流全部通过且零控制台/HTTP 错误。
