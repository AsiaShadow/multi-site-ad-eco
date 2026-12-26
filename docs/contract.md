# 四站接口概要 · v1.0

本机演示使用 `http://localhost:18280`，应用路径为 `/mall/`、`/news/`、`/reels/` 和 `/ads/`。前端向本站接口发送 JSON。成员站后端通过 [Gateway.java](../common/src/main/java/eco/Gateway.java) 与平台通信，应用密钥仅在服务端使用。站点自己的业务接口位于 `/api/local/*`。

## 登录与授权

下表以商城为例。新闻和视频站使用自己的应用路径。

| 请求 | 参数及用途 |
| --- | --- |
| `GET /mall/api/me` | 查询当前会话。主要字段有 `id`、`username`、`role`、`linked`。未登录时 `id=0`。 |
| `POST /mall/api/register` | 传入 `username` 和 `password` 注册。 |
| `POST /mall/api/login` | 传入 `username`、`password`、`remember` 和 `auto`，返回账号状态。 |
| `POST /mall/api/logout` | 退出当前站点。 |
| `GET /mall/api/link?back=...` | 把原页面的 hash 编码后作为 `back`。浏览器跳转至平台授权页，确认后携带 `state` 和 `code` 回到本站 `/api/callback`。本站完成关联后再查询 `me`。 |
| `POST /mall/api/unlink` | 撤回本站的推荐关联。 |

## 商城行为与推广

已关联用户浏览商品时，商城异步调用 `POST /mall/api/behaviors`。下例使用演示商品 2。实际请求为每次行为生成独立的 `eventId`。

```json
{
  "productId": 2,
  "category": "audio",
  "type": "VIEW",
  "eventId": "9a0d75e2-4f67-4da2-84ef-70cdca44aa26"
}
```

行为类型包括 `VIEW`、`FAVORITE` 和 `ADD_CART`。类目包括 `sports`、`audio`、`camera` 和 `outdoor`。

| 请求 | 参数及用途 |
| --- | --- |
| `POST /mall/api/campaigns` | 商家创建计划。商品与素材字段包括 `productId`、`title`、`image`、`reelsImage`、`category`。投放字段包括 `mode`、`price`、`budget`、`daily`、`media`、`startDate` 和 `endDate`。金额以元计，模式为 `CPC` 或 `VCPM`。用 `requestId` 标识同一次提交。 |
| `GET /mall/api/campaigns` | 获取推广列表。状态包括 `PENDING`、`APPROVED`、`REJECTED` 和 `PAUSED`。 |
| `POST /mall/api/offline` | 按 `productId` 暂停商品推广。 |

## 媒体广告 SDK

[common/sdk.js](../common/sdk.js) 在构建时复制到两个媒体站根目录。页面加载本站 `sdk.js` 后，通过 `window.Eco` 调用。

1. `await Eco.request('NEWS_FEED')` 向 `/news/api/ad-requests` 发送 `{"slot":"NEWS_FEED"}`。文章底部使用 `NEWS_BOTTOM`，视频站使用 `REELS_CARD` 和 `/reels/api/ad-requests`。
2. 返回的广告对象含 `requestId`、`matched`、`reason`、`title`、`image`、`url`、`category`、`brand` 和 `token`。请求超时、异常或响应状态不是 200 时，SDK 返回 `null`。此时页面收起广告位。
3. 渲染带有广告标识的卡片后，调用 `const cleanup = Eco.observe(element, ad)`。SDK 立即上报 `DISPLAY`，在页面可见且卡片至少 50% 连续可见 1 秒后上报 `VIEWABLE`。卸载卡片时调用 `cleanup()`。
4. 用户点击时调用 `Eco.click(ad)`，上报 `CLICK` 并打开商城商品页。三种事件均发送到本站 `/api/ad-events`，请求体含 `token` 和 `type`。事件上报与实际扣费分开处理。
