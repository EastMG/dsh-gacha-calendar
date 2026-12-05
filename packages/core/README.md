# gacha-calendar-core

二游活动/卡池排期的**抓取核心**：**61 款游戏**的来源注册表 + 解析器 + 刷新编排 + 缓存降级。
（截至 2026-11-17 覆盖全部 61 款；2026-10-03 时为 28 款。源码按厂商/系列分成
`src/client/30-game-*.js`，每款游戏的条目、解析器与抓取器都在同一个文件里。）

- **零依赖**：`package.json` 里没有任何 `dependencies`。
- **零宿主依赖**：不用 `window` / `document` / Node API；联网、时钟、计时常量都由调用方注入。
  因此同一个文件可以跑在浏览器扩展的 background、Tauri/Electron、iOS JavaScriptCore、鸿蒙 ArkTS 等环境里。
- 它是从 [`dsh-gacha-calendar`](https://github.com/EastMG/dsh-gacha-calendar)（DSH 桌面端插件）里抽出来的**同一份源码**：
  插件与各平台共用这一份核心，源站改版只需修一处。

> 包名刻意**不含 `dsh`**：这是给所有平台用的核心，不是某个宿主的附属品。

## 安装

```bash
npm i gacha-calendar-core
# 中国大陆网络若拉取慢/抖动，可临时换镜像：
# npm i gacha-calendar-core --registry=https://registry.npmmirror.com
```

## 用法

```js
import { createEngine } from "gacha-calendar-core";

const engine = createEngine({
  // 怎么联网（各平台自己实现这两个方法）
  transport: {
    // 直连：CORS 放行的源（bwiki / PRTS / api-web.bluearchive.jp …）；返回 WHATWG Response 形态即可
    async fetchRaw(url, opts) { return fetch(url, opts); },
    // 经代理：需要绕过 CORS / Referer 反爬的源（返回目标站原始 body 字符串）
    // 浏览器扩展里通常是 chrome.runtime.sendMessage 转给 background 代发
    async fetchViaProxy(url, { referer, headers, body }) { /* … */ }
  },
  // 怎么存配置与缓存（键名见下）
  storage: {
    async get(key) { /* chrome.storage.local.get(key) 的封装 */ },
    async set(key, value) { /* chrome.storage.local.set(…) 的封装 */ }
  },
  now: () => Date.now() // 可注入 → 单测能固定时间
});

await engine.listGames();   // 条目元信息（名字/图标/来源标签/可选来源/默认值/是否隐藏）
await engine.getCached();   // 上次结果（可立即渲染，不等网络）
await engine.refresh();     // 抓一轮 → 返回 Result JSON（下面这个形状）
await engine.selfCheck();   // 解析器自检：哪个源解析出 0 条、哪个源 403/超时（只读）
```

### Result JSON（`schemaVersion: 1`）

```jsonc
{
  "schemaVersion": 1,
  "refreshedAt": 1757900000000,
  "parserVersions": { "genshin": 1, "nte": 2 },   // 各条目解析逻辑版本，源站改版后 +1
  "games": {
    "genshin": {
      "name": "原神",
      "banner": "…", "bannerDates": "…", "roles": "…",
      "bannerDatesRaw": "…", "bannerHover": "…",   // Hover 系列 = 多行明细（触摸端可点开查看）
      "event": "…", "eventDates": "…", "eventDatesRaw": "…", "eventHover": "…",
      "gachaFail": null,                            // null=正常；{kind:"down"|"nomatch", reason}
      "eventFail": null,
      "gachaStale": false, "eventStale": false,     // true=该列显示的是上次沿用的旧值
      "okAt": 1757890000000                         // 最近一次「两侧都拿到新数据」的时间
    }
  }
}
```

`gachaFail` / `eventFail` 的三态语义是本项目的核心约定：

| 状态 | 含义 | 显示口径 |
|---|---|---|
| `null` | 抓到了当期内容 | 正常显示 |
| `{kind:"nomatch"}` | 请求成功，但源站**没有当期内容** | 「新卡池/新活动未公布」（自检报告记作「无匹配/未公布」） |
| `{kind:"down", reason}` | 抓取或解析**报错**（reason 是归一后的短原因：网络不通 / 超时 / HTTP 403 / 响应格式异常…） | 「卡池/活动失败：<原因>」 |

某一侧**没有配置来源**是合法状态，不属于上面三态：宿主应单列一类（DSH 的自检报告记作「未配置」），不要并进 `down`。

### storage 用到的键

配置（各平台照抄键名，或在没有时使用内置默认值）：`order`、`hidden`、`shown`、`removed`、
`customEntries`、`customUrls`、`customEventUrls`、`gameColors`；缓存：`lastData`、`lastRefresh`、`lastSource`。
（`shown` = 用户明确打开过的条目，用来覆盖条目的出厂 `defaultHidden`；漏读它会让默认隐藏项「勾了也不抓」。
`tickerOn` / `tickerHours` / `remindGames` 也在读取清单里，但只属于 UI 侧设置，core 的刷新逻辑不消费它们。）

## 与其他平台的关系

| 消费者 | 依赖 |
|---|---|
| DSH 桌面端插件 | [`dsh-gacha-calendar`](https://github.com/EastMG/dsh-gacha-calendar)（插件包里已内联同一份 core） |
| 浏览器扩展 / Windows / Android / iOS / 鸿蒙 | 本包 |

> **注意**：`core.mjs` 与 `package.json` 由仓库的 `build.mjs` 生成（版本号跟随根包），**请勿手改**；
> 发现问题请到主仓库提 issue。

## 日历宿主的完整公告模式

`createEngine({ calendar: true, ...env })` 可为已适配的公告源保留未结束的已公布排期，包含未来活动和开始钟点未知的活动。当前适配重返未来官方公告、无期迷途官方公告，以及绘旅人、无期迷途、夜幕之下的 TapTap 公开公告。它不是对所有来源的完整性保证。默认 `false`，既有 DSH/扩展面板行为保持不变；`banner` / `event` 主条仍只代表有明确开始时间的当期活动。

- 数组元素的 `startTs: null` 表示官方仅写“更新后”等相对时刻；日历宿主可以提醒已知 `endTs`，不得把空值当作 1970 年或估计开服时刻
- `events[].phase.kind === "claim"` 是独立的兑换/领取阶段，`phase.raw` 保留其原文时间；不要用它延长玩法活动的 `endTs`
- `url` 是可选的原公告地址，缓存往返保留
- `group: { key, title, kind, url? }` 保留官方明示的版本归属（`kind: "version"`）或汇总公告归属（`kind: "announcement"`），供宿主展开子条目；不通过相近日期猜测版本
- 日历公告事实中的 `category: "offer"` 标记礼包与纯售卖内容；宿主应从活动订阅中排除，也可据此修正之前误分类的缓存条目
- 绘旅人与无期迷途的 TapTap 是显式备选源，默认来源不变，不会在官网失败后自动切源；夜幕之下只在 `calendar: true` 下扩展为读取全文

TapTap 读取公开 `app/.../topic?type=official` 和 `moment/...` 网页，核对游戏 ID、官方标记与帖号，每轮最多 2 个列表页、12 篇正文。图片能力由宿主选配：

```js
const engine = createEngine({
  calendar: true,
  refreshBudgets: { entryTimeoutMs: 300000, hardCapMs: 360000 },
  transport: {
    fetchRaw,
    fetchViaProxy,
    async readImageText(imageURL, { signal, referer, title, publishTime, gameId, titleHints }) {
      // 宿主核对图片内容哈希、活动标题和时间；可由独立 OCR 与严格日期校验自动完成
      // 单一 OCR 的分数不等于核验；部分条目不明确时可另返回 partial: true
      return { text: verifiedTranscription, verified: true };
    },
    reportDiagnostic({ code, url, gameId }) {
      // image-text-unavailable / unverified / partial / failed 或 taptap-*-partial / failed
      // 展示“部分图片待核对”或记录正文读取失败，不宣称数据完整
    }
  }
});
```

没有图片适配器或 `verified !== true` 时不从图片生成活动，文字正文仍可用。core 不包含 OCR 模型、不调用付费服务、没有新增宿主依赖。`refreshBudgets` 是已有调度预算的可选透传；宿主必须让自己的传输和图片任务响应 `signal`。

### 公告来源与图片排期

日历模式读取 TapTap 的官方主帖全文（包括小标题），最多两页列表、十二篇相关详情；未知开服时刻保持空值，只使用明示截止。绘旅人两侧默认使用官方 TapTap，雪松卡池默认使用官方 TapTap，怪物弹珠日服卡池默认使用官网；旧来源仍可显式选择，抓取失败不会自动换站。

无限暖暖的官网长图通过同一 `readImageText` 宿主接口处理。宿主核验通过后，核心解析版本更新后的区间和月度分期，保留版本归属、未来窗口与原文链接。每轮重新检查公告，空结果或识别失败不会永久封存。核心没有内置 OCR 依赖；宿主不提供核验结果时报告图片诊断，不生成猜测排期。

图片宿主还可使用 `gameId` 和 `titleHints`。提示只包含经官方文字确认的常驻名称、标题类型与佐证 URL，不含排期；夜幕之下的“遴选契约”对应[官方 B 站正文](https://www.bilibili.com/opus/1222633204725317641)。名称提示不能覆盖图片日期，也不能代替独立识别。现有宿主忽略这两个可选字段时保持原行为，核心不会额外请求 B 站或在失败后切换渠道

公告图库每篇最多读取 12 张符合尺寸条件的配图，一次公告抓取最多处理 36 张；达到上限会报告 `image-text-budget`。概览海报中的分行标题可作为独立玩法或签到解析，同版本、同区间的剧情海报不会重复已有版本活动与兑换阶段

宿主对仅有日期的概览或尚未公布排期的直播内容，可以在核验结果中附带 `pending: [{title, kind, reason, startDay?, endDay?}]`。`kind` 为 `event`、`gacha` 或 `claim`，`reason` 为 `day-only` 或 `schedule-unannounced`；月日用 `[month, day]`。这些条目只参与同游戏官方公告的交叉核对，不生成日历事件，也不补写零点或默认结束时刻。后续明确排期匹配标题、版本与已知日期后自动解除提示；否则报告带标题与公告 URL 的 `announcement-end-unconfirmed`

无期迷途长图中的禁闭者试炼、特别登录、材料掉落提升和追踪福利各自形成活动；独立商店更新、装束售卖和礼盒段落不会向上一活动附加日期。对应回归见 `test/cases-image-sections.mjs`

盲盒派对新增官方 TapTap 选项；截至本批真实样本，周年配图仅有相对剩余天数，正文的社交抽奖不是游戏截止。`announcement-no-absolute-window` 表示公告还缺明确排期；`announcement-end-unconfirmed` 表示维护截止未给出时刻。物华弥新等渠道暂无可确认的新公开排期时，仍如实无匹配，不将活动结束后过期数据延长。

回归夹具：`test/fixtures/p9-calendar-gaps-20261205`。旧来源的 golden 保持不变，并通过显式备选继续逐字验证；新默认来源、单篇失败、拒绝未核验图片、下一轮重试由 `test/cases-calendar-gaps.mjs` 独立验证。
