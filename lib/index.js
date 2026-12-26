// Host-side entry for dsh-gacha-calendar.
// 1) Declares the persisted Config schema the browser half's Settings >
//    二游日历 section reads and writes. DSH 0.1.7 derives the settings document
//    from this schema automatically, so there is nothing to register here.
// 2) Registers a same-origin HTTP proxy route on DSH's webServer so the browser
//    half can fetch external sources that block cross-origin browser requests
//    (CORS / Referer anti-scrape) — the host runs Node fetch with full control
//    over headers, bypassing browser-only restrictions.
// 3) Runs 「到期提醒（送达）」: a 30-minute timer that judges `lastData` with the
//    core's reminder functions (lib/remind-core.mjs) and delivers system notifications.
//    Windows: WinRT toast via powershell.exe; macOS: osascript `display notification`;
//    其它平台明确降级（只记日志、状态按已发落盘）。见下面 remind 区域的跨平台说明。
import z from "@deepseek-ai/schemastery";
// 到期提醒（送达）：判定与文案来自 core 的**同一份源码**（lib/remind-core.mjs 由 build.mjs 从
// src/client/65-remind.js 原样拼出）。宿主半边因此不需要（也拿不到）浏览器 bundle 里的任何东西。
// ⚠️ 这个 import 列表里**不写注释**（test/cases-remind.mjs ⑩ 直接按逗号切它、逐个核对导出，
//    中间夹一行注释会被当成"要导出的名字"）。
// REMIND_TZ_BY_ID 在这里的用途：它的键就是**内置条目的全部 id**（SOURCES[].tz 的副本，有守卫钉同步）——
// 「提醒」白名单 → 取消列表的一次性迁移要「全部条目 id − 旧白名单」，宿主读不到 SOURCES，只能拿这张表。
import {
	HOST_STATE_DIR_NAME,
	NOTIFY_CHANNEL_NONE,
	NOTIFY_CHANNEL_OSASCRIPT,
	NOTIFY_CHANNEL_WINRT,
	NOTIFY_IDENTITY_MAX_AGE_MS,
	REMIND_TZ_BY_ID,
	orderMergedWithDefaultsOf,
	remindSourceIdsOf,
	hostStateDirOf,
	notifyChannelOf,
	notifyIdentityCacheOf,
	notifyIdentityFallbackOf,
	notifyNameOf,
	notifyShortcutPickOf,
	remindAllowedTickOf,
	remindAppleScriptOf,
	remindConfigOf,
	remindOffGamesOf,
	remindIdentityOf,
	remindItemsOf,
	remindOnOf,
	remindStateOf,
	remindTestToastOf,
	remindToastOf
} from "./remind-core.mjs";
import { execFile } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

// 设置文档的标识已不再是插件自报的 namespace，而是**本插件在 profile 里的条目 id**
// （`~/.dsh/profiles/<profile>/cordis.patch.yml` 的 `- id: gacha-calendar`）。
// 旧的 settingsNamespace("gacha-calendar") 随 API 一并删除，两边现在只靠这个 id 对齐；
// 浏览器半边的同一字面量在 src/client/10-config.js 的 `NS`。

/** Route prefix owned by this plugin on DSH's webServer. */
const PROXY_PREFIX = "/api/gacha-calendar-proxy";

/** Read-only snapshot route: a mirror of the last `lastData` the browser half saved,
 *  so local tools (scheduler scripts, other panels) can read the merged gacha/event
 *  data with plain HTTP instead of reverse-engineering DSH's settings store. */
const SNAPSHOT_PREFIX = "/api/gacha-calendar-snapshot.json";
/** Snapshot body limit (chars). 真实数据约 200KB，4MB 留足余量。 */
const SNAPSHOT_MAX_CHARS = 4 * 1024 * 1024;

/**
 * 通知身份（AppUserModelID）路由：设置页「通知身份」那一行读 / 写它。
 *  `GET  /api/gacha-calendar-notify-identity`
 *       → `{ enabled, name, aumid, shortcutPath, iconPath }`
 *  `POST /api/gacha-calendar-notify-identity` body `{ enabled: true|false, name?: string }`
 *       → 建 / 删「当前用户开始菜单」里的快捷方式，返回 `{ ok, enabled, name, shortcutPath }` 或
 *         `{ ok: false, error }`（结构化原因由设置页一行小字显示）。
 *  `name` = 设置项 `notifyName`（应用名，默认「二游日历」），决定快捷方式的**文件名**
 *  （`<name>.lnk`）、Description 与注册表的 DisplayName；改名时按新名字**先删旧的再重建**
 *  （只删 AUMID 等于我们的那条，见 notifyIdentityEnableScript）。
 * 为什么做成**可选**：这条快捷方式是**当前用户**开始菜单里的一个真实入口（不需要管理员），
 * 换来的只是通知横幅顶部的应用名 —— 该由用户自己点，不该在装插件时偷偷做。
 *
 * 性能（2026-10-28）：探测本身要起一次 PowerShell 批量读开始菜单所有 .lnk 的 AUMID（实测 0.87 秒），
 * 以前每次 GET / 每轮提醒都付这个钱 ⇒ 设置页一打开就卡「读取中…」。修法是**两层**：
 *   ① 探测结果缓存到 `%LOCALAPPDATA%\dsh-gacha-calendar\identity.json`，GET 与提醒轮次先读文件：
 *      有文件 ⇒ 立刻返回；超过 24h 或缓存说启用而 .lnk 已被手工删掉 ⇒ **后台**补探一次纠正，
 *      本次仍回文件内容（绝不阻塞在 PowerShell 上）；
 *   ② 没有文件（**从没启用过身份的用户根本没有**）⇒ GET **也立刻返回**一个保守值
 *      `{ enabled:false, name:<配置名>, aumid, shortcutPath:"" }`，同时 `void` 后台探测一次并写回。
 *      ⇒ **GET 永不阻塞在探测上**；下一次 GET（前端下次读 / 点「发送测试通知」）就是准确值。
 *   ③ `apply()` 里还有一次**启动预热**（warmIdentityState，不 await）：没有文件或已 stale 就先探一次，
 *      用户第一次打开设置页时缓存多半已就绪 ⇒ 直接走毫秒路径。
 * 写点：GET 的后台探测 / POST 成功之后 / 启动预热（三者共用 refreshIdentityState 与 probeIdentityState）。
 */
const NOTIFY_IDENTITY_PREFIX = "/api/gacha-calendar-notify-identity";

/**
 * 「发送测试通知」路由：`POST /api/gacha-calendar-notify-test`。
 * 设置页「通知身份」那一行旁边的按钮点它 → 立刻弹一条系统通知，用来确认通知链路通不通。
 * **与真实提醒完全隔离**：不读 `lastData`、不读写 `host-state.json` 的去重状态、不改任何设置。
 */
const NOTIFY_TEST_PREFIX = "/api/gacha-calendar-notify-test";

// ── 通知身份常量（改这里 = 改系统通知横幅顶部的应用名）──────────────────────────────
/**
 * 应用身份 AUMID。**宿主与通知脚本必须用同一个值**：宿主判断"身份是否已启用"就是拿 .lnk 里的
 * `System.AppUserModel.ID` 与这个常量比对；两边一旦不同就永远判成未启用 ⇒ 静默回退 PowerShell。
 * 本文件里只出现这一处字面量，toast 脚本的 `$Aumid` 是运行时由这里传进去的（不再写死第二份）。
 */
const NOTIFY_AUMID = "DshGachaCalendar.Reminder";
/** 快捷方式图标（**预留接口**）：现在用系统「日期和时间」的日历图标（timedate.cpl 的 0 号）。
 *  项目有正式 .ico 后改这里即可（形如 `C:\…\gacha-calendar.ico,0`）；GET 路由会把它交给设置页。 */
const NOTIFY_SHORTCUT_ICON = "%SystemRoot%\\System32\\timedate.cpl,0";
/** POST body 上限（布尔值 + 一个名字，4KB 足够；超限回 413）。 */
const NOTIFY_MAX_BODY_CHARS = 4 * 1024;

/** Last snapshot published by the browser half: `{ at, data }`（内存态）。
 *  故意不落盘：它的权威副本是 `lastData` 设置，这里只是给本机脚本一份方便读的镜像；
 *  宿主重启后自动清空，下次写入或面板刷新会重新填上。 */
let snapshot = null;

/**
 * Proxy allow-list: only these hostnames may be fetched through the proxy
 * (SSRF guard — the route otherwise becomes an arbitrary-server requestor).
 * Entry matches the hostname exactly or any subdomain of it.
 */
const PROXY_ALLOW_HOSTS = [
	"forum.nexon.com",
	"endfield.wiki.gg",
	"endfield.hypergryph.com",
	"end.canmoe.com",
	"www.ldshop.gg",
	"game8.co",
	"wiki.biligame.com",
	"prts.wiki",
	"gachatracker.app",
	"www.gamekee.com",
	"api-cdn.gamekee.com",
	"bluearchive-cn.com",
	"re.bluepoch.com",
	// 重返未来1999 官方游戏内公告服务（逐期「征集时间」所在；证书主体与 re.bluepoch.com 同为公司
	// 广州深蓝互动网络科技有限公司，同一 EdgeOne CDN）
	"notice.sl916.com",
	"game.xiaomi.com",
	"yh.wanmei.com",
	"fz.wiki",
	"web-news.hypergryph.com",
	// 明日方舟**游戏内公告**（2026-12-01 接入）：常驻标准寻访 / 中坚寻访 / 定向寻访只在这里发公告，
	// 网页公告 CMS（`web-news.hypergryph.com`）没有；接口公开、无需鉴权。
	"ak-webview.hypergryph.com",
	"aki-gm-resources-back.aki-game.com",
	"aki-gm-resources-back-huoshan.aki-game.com",
	"aki-gm-resources.aki-game.com",
	"api-takumi-static.mihoyo.com",
	// 崩坏3 **米哈游内容中台**（2026-11-11 接入）：`act-api-takumi-static.mihoyo.com` 与上面的
	// `api-takumi-static.mihoyo.com` 是**不同子域** → 白名单按域名精确匹配，必须单独登记。
	// 实测响应 `Access-Control-Allow-Origin: *`（直连也通），但仍走宿主代理（与其它来源同一条路径）。
	"act-api-takumi-static.mihoyo.com",
	// BanG Dream！OurNotes·日服 **卡池** SPICA（社区攻略站，2026-11-11 接入）：
	// 列表 `/ournotes/gachas` + 详情 `/ournotes/gacha/{id}`；响应**无 ACAO** ⇒ 必须走代理。
	"spica.wiki",
	"api-web.bluearchive.jp",
	// ── 2026-10-03 补登：以下 4 个域名此前**漏登记** → 经代理一律 403 `cross-site-not-allowed` ──
	// 表现：面板上这几条**长期空白**，失败原因写 `HTTP 403`。源站本身没问题（服务端实测 200），
	// 纯粹是宿主代理不放行。离线夹具测试与"直连源站"的验证都绕过了代理，所以一直没暴露。
	// 教训：新增来源**必须同步登记域名**；测试要覆盖「经代理」这条路径
	//      （守卫见 `test/_host_allow_test.mjs`，会遍历全部来源 URL 与白名单比对）。
	//
	// 女神异闻录：夜幕魅影 官网公告。⚠️ 同属 wanmei.com，但 `yh.wanmei.com`（异环）与
	// `p5x.wanmei.com`（夜幕魅影）是**不同子域**，白名单按域名精确匹配 → 必须单独登记。
	"p5x.wanmei.com",
	// 幻塔 官网公告（2026-11-15 接入）：`ht.wanmei.com` 又是**第三个** wanmei.com 子域。
	// 实测 `GET /news/gamenews/index.html` 200 但**无 ACAO**（带 `Origin: dsh-app://dsh` 再测也是空）
	// ⇒ 卡池侧走宿主代理（列表 + 版本公告详情），必须登记。
	"ht.wanmei.com",
	// 少女前线2：追放 官网公告 API。
	"gf2-web-preregister-api.sunborngame.com",
	// Fate/Grand Order **中文 wiki**（fgo.wiki）。⚠️ 与 `fz.wiki`（终末地）是不同站点，别混。
	"fgo.wiki",
	// BanG Dream！少女乐团派对 **备选源**（Bestdori 社区数据库，实测无 ACAO）。
	// 主源走 `api.biligame.com`；这条只在用户于设置里手动切到 Bestdori 时才请求 ——
	// 但不登记的话一选它就 403，属于"选项看着能用、实际不能用"的坑。
	"bestdori.com",
	// 赛马娘 官方公告（日服 / 国际服）：响应**无 ACAO**（CloudFront `Vary: Origin` 但不回 ACAO），
	// 只能走代理；国际服列表/详情是 POST（GET / 缺 body → `{"response_code":102}`）。
	"umamusume.jp",
	"umamusume.com",
	// 赛马娘 **繁中服**（Komoe 官方公告 CMS，2026-11-11 接入）：响应 `ACAO` 只允许
	// `https://uma.komoejoy.com`（DSH 的 `dsh-app://` 源不在其中）⇒ 必须走宿主代理，
	// 且**必须带 `Referer: https://uma.komoejoy.com/`**（抓取器里已带）。
	"l11-web-api.komoejoy.com",
	// 赛马娘 **韩服**（Daum 카페 官方「月间日程」帖，2026-11-15 接入）：`m.cafe.daum.net` 的响应
	// **完全没有 `Access-Control-Allow-Origin`**（实测只有 content-type/language/date）⇒ 必须走宿主代理。
	// 两次请求：板块置顶列表 `/umamusume-kor/Z4os` → 当月日程帖 `/umamusume-kor/<板块>/<id>`。
	"m.cafe.daum.net",
	// 米哈游系官方公告（米游社 BBS）：`painter/wapi/getNewsList` + `post/wapi/getPostFull`。
	// 免 token / 免签名；响应 ACAO 只放行 `https://www.miyoushe.com` → 必须走代理。
	// 同一接口换 `gids` 即覆盖 崩坏3(1) / 原神(2) / 星穹铁道(6) / 绝区零(8)。
	// （⚠️ 米哈游官网那套 `api-takumi.mihoyo.com/.../getAnnList` 恒返 -502，已证伪，别再走）
	"bbs-api.miyoushe.com",
	// 崩坏学园2 官网公告（2026-11-15 接入）：`/news/getNotice`（POST，空 body）+ `/news/getNoticeByID?id=`
	// （GET）。响应无 ACAO ⇒ 必须走代理。⚠️ 与 `static-event.benghuai.com`（站点静态资源）不是同一域，
	// 只登记真正抓取的这一个。
	"www.benghuai.com",
	// 时空中的绘旅人 官网新闻（`hlr.163.com/news/official/` 列表 + 详情）：响应**无 ACAO**
	// ⇒ 必须走代理。与 wd 的米游社版块（同上一条 `bbs-api.miyoushe.com`）同批接入。
	// 2026-11-10：增抓同站 `/news/update/`（学院公告），同一个 host，不需要再登记。
	"hlr.163.com",
	// 阴阳师（国服）官网公告（`yys.163.com/news/update/` 列表 + 详情，2026-11-15 接入）：
	// 与 hlr 同一套网易新闻 CMS，但**是不同 host**（白名单按域名精确匹配）⇒ 必须单独登记。
	// 实测两个端点都 200 / `Content-Type: text/html` / **无 ACAO** ⇒ 只能走宿主代理。
	"yys.163.com",
	// 夜幕之下（国服）TapTap tab（活动侧默认源，2026-11-10 接入）：
	// `https://www.taptap.cn/app/746164/topic?type=official` 是服务端渲染 HTML、响应**无 ACAO**
	// ⇒ 必须走代理。⚠️ 登记后要重启宿主才生效（白名单在宿主启动时读入）。
	"www.taptap.cn",
	// BanG Dream！OurNotes·日服官方 WordPress REST（2026-11-11 加）：
	// ACAO 回显 Origin，但对 `dsh-app://` 回空值 ⇒ 浏览器直连被 CORS 拦。
	"bang-dream-on.bushimo.jp",
	// B站代理游戏官方公告 API（biligame CMS）：响应**无 ACAO** → 必须走代理。
	// 认 `gameExtensionId`（不是 `game_base_id`）；已知 BanG Dream 国服=138、嘟嘟脸恶作剧=1282。
	"api.biligame.com",
	// BanG Dream OurNotes **国际服**（BHK = BILIBILI HK LIMITED 发行）官方公告 API。
	// 响应 ACAO 只白名单 `https://bdon.biligames.com` → 必须走代理。
	// ⚠️ 实测该接口当前返回 `{"code":0,"data":{"total_count":0,"list":[]}}`（国际服 2026-09-24 才上线，官网暂无公告）。
	"l11-web-api.biligames.com",
	// 星塔旅人 国服官方 CMS API：**官网同源反代**（`https://stellasora.yostar.cn/api/...`），
	// 免 token / 免签名；响应**无 ACAO** → 必须走代理。
	"stellasora.yostar.cn",
	// 战双帕弥什 国服**官方 CDN**（2026-11-11 接入，活动侧默认源）：
	// `pnswebsite/website2.0/json/G144/ArticleMenu.json` + `article/<id>.json`。
	// 实测响应 `Access-Control-Allow-Origin: *`（直连也通），但仍走宿主代理（与其它官方公告同一条路径）。
	// ⚠️ 登记后要重启宿主才生效（白名单在宿主启动时读入）。
	"media-cdn-zspms.kurogame.com",
	// 无限暖暖（国服）官网「资讯快报」+ 公告详情（2026-11-15 接入）：`/api/news`（JSON, 6.6 KB）+
	// `/news/{id}`（HTML，数据在 `__NEXT_DATA__` 的 pageData）。实测响应**无 ACAO** ⇒ 必须走代理。
	// ⚠️ 与封面图/字体所在的 `assets.nuanpaper.com`、`webstatic.papegames.com` **不是同一域**
	//   （那些是静态资源，插件不抓）⇒ 只登记真正抓取的这一个。
	"infinitynikki.nuanpaper.com",
	// 碧蓝航线 **日服**官方新闻（2026-11-15 接入，卡池 + 活动两侧）：`/api/news/list?index=1&size=10`。
	// 实测（2026-11-15）：200 / `content-type: application/json` / **完全没有 `Access-Control-Allow-Origin`**
	// （带 `Origin: dsh-app://dsh` 再测一遍也是空）⇒ 浏览器直连必被 CORS 拦，必须走宿主代理。
	// ⚠️ 与 `webusstatic.yo-star.com`（站点静态资源 CDN，图标/JS）**不是同一域**，插件只抓这一个。
	"www.azurlane.jp",
	// 公主连结 Re:Dive·**繁中服**（So-net 官网公告，2026-11-15 接入，卡池 + 活动同源）：
	// 列表 `/news?page=1`（SSR HTML，58 KB）+ 详情 `/news/newsDetail/{id}`（HTML，58~63 KB）。
	// 实测（2026-11-15）：两处都 200 / `content-type: text/html; charset=UTF-8` /
	// **完全没有 `Access-Control-Allow-Origin`**（带 `Origin: dsh-app://dsh` 再测一遍也是空）、
	// 也不需要 Referer 门（带不带都 200；抓取器仍然带官网首页 Referer，与其它官方公告同口径）
	// ⇒ 浏览器直连必被 CORS 拦，必须走宿主代理。
	// ⚠️ 与 `www.princessconnect.so-net.tw` 上的静态资源（`/images/*`、`/uploads/*` 公告配图）
	//   同域，但那些是图片、插件不抓；这里登记的是页面本体。
	"www.princessconnect.so-net.tw",
	// 碧蓝幻想（gbf，2026-11-15 接入，**只接活动侧**）
	// ① 官方月度前瞻（2026-12-03 起为默认活动源）：`https://granbluefantasy.com/rcms-api/1/news?cnt=20&pageID=1&_lang=ja`
	//    （Cygames 官网的 Kuroco CMS 列表 JSON，每条新闻内联完整正文 HTML）。实测（2026-12-03）：
	//    200 / `application/json;charset=UTF-8` / gzip 104 KB / `x-rcms-api-id: 1` /
	//    **完全没有 `Access-Control-Allow-Origin`**（带 `Origin: dsh-app://dsh` 再测一遍也是空）
	//    ⇒ 浏览器直连必被 CORS 拦，必须走宿主代理。
	// ② 旧活动源（现为 `eventAltSources` 手动备选）：`gbf-wiki.com` 的「イベント/開催予定・開催中」
	//    （PukiWiki 1.5.2 服务端渲染 HTML，166 KB）。实测（2026-11-15）：
	//    200 / `content-type: text/html; charset=UTF-8` / **完全没有 `Access-Control-Allow-Origin`**
	//    （带 `Origin: dsh-app://dsh` 再测一遍也是空）⇒ 浏览器直连必被 CORS 拦，必须走宿主代理。
	//    ⚠️ 2026-12-03 复核：该站全站被 WAF 挑战页顶掉（200 + ~12 KB JS「One moment, please...」）。
	"granbluefantasy.com",
	"gbf-wiki.com",
	// 舰队Collection（kancolle，2026-11-15 接入，**只接活动侧**）—— wikiwiki.jp 的「期間限定出撃」
	// （服务端渲染 HTML，445 KB，历年大型活动档案）。实测（2026-11-15）：
	// 200 / `content-type: text/html; charset=utf-8` / **完全没有 `Access-Control-Allow-Origin`**
	// ⇒ 浏览器直连必被 CORS 拦，必须走宿主代理。
	// ⚠️ 官方公告只在 X（`@KanColle_STAFF`，无公开 JSON）；`kancolle.wiki` 证书链不可用、
	//    `kancolle.fandom.com` / `zh.kcwiki.cn` 活动页停更、`en.kancollewiki.net` 的 Events 页无档期
	//    （证据见 `src/client/30-game-batch3.js` 文件头 ②）。
	"wikiwiki.jp",
	// 闪耀暖暖·国服 官网（2026-11-15 接入，卡池 + 活动同源）：
	// 首页 `GET /`（48 KB，列表在 `__NEXT_DATA__` 的 pageData.newsbanner）+ 详情 `GET /news/{id}`
	// （37~39 KB，正文在 `__NEXT_DATA__` 的 pageData.content_html）。
	// 实测（2026-11-15）：两处都 200 / `content-type: text/html; charset=utf-8` /
	// **完全没有 `Access-Control-Allow-Origin`**（带 `Origin: dsh-app://dsh` 再测一遍也是空）
	// ⇒ 浏览器直连必被 CORS 拦，必须走宿主代理。
	// ⚠️ 与 `assets.papegames.com`（Next.js 静态资源/公告配图 CDN）**不是同一域**，插件只抓页面本体。
	"nikki4.papegames.cn",
	// アイドルマスター系列 5 款（学マス / シャニマス / ミリシタ / デレステ / シャニソン，2026-11-15 接入）：
	// 社区汇总站「アイマス全6ブランド イベント・ガシャ総合カレンダー」的**每款月份页**
	// `/imas_{gm|sc|ml|cgss|ss}_YYYYMM/`（HTML，620~730 KB，表里是游戏内卡池/活动的名称 + 起止到分）。
	// 实测（2026-11-15）：200 / `content-type: text/html; charset=UTF-8` / **完全没有
	// `Access-Control-Allow-Origin`**（带 `Origin: dsh-app://dsh` 再测也是空）⇒ 浏览器直连必被
	// CORS 拦，必须走宿主代理。代理上限 8 MB > 单页 ~0.7 MB，不用调。
	// ⚠️ 与官网站点（`*.idolmaster-official.jp`）**不是同一域**，那批站点本身只有物贩/直播公告，
	//   没有游戏内日程（判据见 `30-game-idolmaster.js` 文件头）。
	"melonpapapapa-n.com",
	// 雷索纳斯 **国服官网**首页（2026-11-15 接入，卡池 + 活动同源）：`GET /` → 200 /
	// `text/html; charset=utf-8` / **整页 7,451,933 B**（更新公告 `notice_json` 在 2.88MB 处，
	// 服务端**忽略 `Range`**（实测仍回 200 全量）⇒ 只能整页取一次再缓存 24h）。
	// 实测（2026-11-15）：**完全没有 `Access-Control-Allow-Origin`**（带 `Origin: dsh-app://dsh`
	// 再测一遍也是空）⇒ 浏览器直连必被 CORS 拦，必须走宿主代理。
	"soli-reso.com",
	// 棕色尘埃2（browndust2，2026-11-15 接入，**只接卡池侧**）——
	// 2026-12-03 换源：默认源改成**官方公告 API**（`webapi.browndust2.com`，AWS CloudFront，Node 直连 200
	// / JSON / 无 ACAO ⇒ 必走宿主代理）；旧第三方站点 bannerhistory.app 降为手动备选（2026-12-03 复测
	// 它对 Node fetch 回 403 + `cf-mitigated: challenge`，线上已不可用，但保留给能用的宿主/环境）。
	// bannerhistory 实测（2026-11-15）：200 / `text/html; charset=utf-8` / 没有 ACAO。
	"webapi.browndust2.com",
	"bannerhistory.app",
	// 蓝色星原：旅谣（promilia 国服 / promilia-global 国际服，2026-11-27 接入）——
	// ① 国服**官方公告 API**（官网前端在用的接口）：`/announce/web/announcement/{pagelist,getdetail}`。
	//    实测（2026-11-27）：200 / `application/json` / **ACAO 回显 `dsh-app://dsh`**，但请求要带
	//    `sign`/`timestamp`/`lang`/`grp-client-info` 等自定义头 ⇒ 浏览器会先发 OPTIONS 预检，
	//    预检是否放行未验证 ⇒ 统一走宿主代理（代理不吃 CORS，且自定义头由 `headers` 参数透传）。
	"api-grp.manjuu.com",
	// ② 国际服（台港澳/国际，繁体）同一套公告接口的另一个域：`api-grp-rgn1.jimi-global.com`。
	//    实测（2026-11-27）：200 / `application/json` / 同样要签名头 ⇒ 走代理。
	"api-grp-rgn1.jimi-global.com",
	// ③ promilia.wiki（星原档案室，**非官方**社区资料库）的 `/events` 排期页：
	//    实测（2026-11-27）：200 / `text/html` / **完全没有 `Access-Control-Allow-Origin`**
	//    ⇒ 浏览器直连必被 CORS 拦，必须走宿主代理。robots.txt 只禁 `/_admin/ /_stats/
	//    /api/ingest/ /api/dataset/` ⇒ `/events` 允许抓。
	"promilia.wiki",
	// 白银之城 官网新闻 API（2026-12-26 接入）：`/server/index.php/home/news_list`（列表）+
	// `home/news_detail`（详情）。实测 200 / application/json / **完全没有 Access-Control-Allow-Origin**
	// ⇒ 浏览器直连必被 CORS 拦，必须走宿主代理。与静态资源域（tinystatic.happyelements.cn /
	// s.elementagames.com）不是同一域，插件只抓这个接口主机。
	"www.silverpalace.cn"
];

/** Default outgoing request headers (browser-like, to satisfy anti-scrape). */
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36";

/** 代理上限：响应体字节数 / 请求体字符数 / 单次请求总超时（含读完响应体）/ 重定向跳数 */
const PROXY_MAX_BYTES = 8 * 1024 * 1024;
const PROXY_MAX_BODY_CHARS = 2 * 1024 * 1024;
const PROXY_TIMEOUT_MS = 15000;
const PROXY_MAX_REDIRECTS = 3;

// 注意：**不**发 `access-control-allow-origin`。插件的浏览器半边与本站同源（`/api/...` 相对路径），
// 根本不需要 CORS 头；带上 `*` 会让任意网页都能借本机 DSH 当代理去读白名单站点、并探测本地端口。
function sendJson(res, status, obj) {
	const body = JSON.stringify(obj);
	res.writeHead(status, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store"
	});
	res.end(body);
}

/** Check a target hostname against the allow-list (exact or subdomain). */
function hostAllowed(hostname) {
	return PROXY_ALLOW_HOSTS.some((allow) => hostname === allow || hostname.endsWith("." + allow));
}

/** 读取响应体并施加字节上限；超限立即 abort 并抛错（旧实现直接 `response.text()`，无上限） */
async function readCapped(response, limit, controller) {
	if (!response.body || typeof response.body.getReader !== "function") return await response.text();
	const reader = response.body.getReader();
	const chunks = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		if (!value) continue;
		total += value.byteLength;
		if (total > limit) {
			try { controller.abort(); } catch { /* ignore */ }
			throw new Error("response-too-large");
		}
		chunks.push(value);
	}
	return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString("utf8");
}

/** 读取 POST 请求体并施加上限；超限返回 null（调用方回 413），同时把剩余数据排空避免连接挂住 */
function readRequestBody(req, maxChars) {
	return new Promise((resolve) => {
		let data = "";
		let tooLarge = false;
		req.on("data", (chunk) => {
			if (tooLarge) return;
			data += chunk;
			if (data.length > maxChars) { tooLarge = true; data = ""; req.resume(); }
		});
		req.on("end", () => resolve(tooLarge ? null : data));
		req.on("error", () => resolve(tooLarge ? null : data));
	});
}

/** 只认回环地址：快照里含卡池/活动数据，不需要也不该暴露给局域网。 */
function isLoopback(req) {
	const addr = String(req.socket?.remoteAddress || "");
	return addr === "127.0.0.1" || addr === "::1" || addr.startsWith("::ffff:127.");
}

/**
 * 快照路由：`GET/POST /api/gacha-calendar-snapshot.json`
 *  - POST：浏览器半每次写完 `lastData` 就回传一份（见 src/client/92-dsh-env.js 的 dshStorage.set），
 *    body 形如 `{ at, data }`，`data` 必须是对象；
 *  - GET：给本机脚本读，200 返回 `{ at, data }`，还没发布过时 204。
 * 与代理路由一致：拒绝 cross-site，避免任意网页读走本机游戏数据。
 */
async function snapshotHandler(req, res) {
	if (!isLoopback(req)) { sendJson(res, 403, { error: "loopback-only" }); return; }
	if (String(req.headers?.["sec-fetch-site"] || "") === "cross-site") {
		sendJson(res, 403, { error: "cross-site-not-allowed" });
		return;
	}
	if (req.method === "POST") {
		const body = await readRequestBody(req, SNAPSHOT_MAX_CHARS);
		if (body === null) { sendJson(res, 413, { error: "payload-too-large" }); return; }
		let parsed;
		try { parsed = JSON.parse(body); } catch { sendJson(res, 400, { error: "invalid-json" }); return; }
		const data = parsed && parsed.data;
		if (!data || typeof data !== "object" || Array.isArray(data)) {
			sendJson(res, 400, { error: "data-must-be-object" });
			return;
		}
		snapshot = { at: Date.now(), data };
		// 排期数据共享：同一份数据顺手生成规范化契约（写盘 + 通知订阅者）。失败不影响快照本身。
		try { publishSchedule(data); } catch (e) { logRemind("排期数据共享发布失败：" + (e && e.message)); }
		sendJson(res, 200, { ok: true, at: snapshot.at });
		return;
	}
	if (req.method !== "GET" && req.method !== "HEAD") { sendJson(res, 405, { error: "method-not-allowed" }); return; }
	if (snapshot === null) { res.writeHead(204, { "Deprecation": "true" }); res.end(); return; }
	// ⛔ 待废弃：整份 lastData 镜像（字段含显示层派生）已被 schedule.json / gachaCalendarSchedule 取代。
	//    响应体与状态码保持逐字不变，只多一个废弃头；何时删除另定。
	res.writeHead(200, {
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store",
		"Deprecation": "true"
	});
	res.end(JSON.stringify(snapshot));
}

/**
 * Outgoing proxy request headers（不含 `headers` 查询参数带来的额外头）。
 *
 * `noOrigin` = 调用方在代理 URL 上带了 `origin=0` ⇒ **不发** `Origin` 头。
 * 为什么要这个开关（2026-11-18 实测，闪耀暖暖 nikki4 卡池持续 HTTP 403 的根因）：
 *   同一 IP / UA / Referer，只改 `Origin` 重放 `https://nikki4.papegames.cn/api/v1/news?...`：
 *     Origin=https://nikki4.papegames.cn → 403；Origin=https://example.com → 403；**不带 Origin → 200**。
 *   同域**首页**（活动侧 `https://nikki4.papegames.cn/`）带 Origin 也是 200 ⇒ 只有 `/api/` 路径的
 *   WAF 对 `Origin` 敏感；列表段 + 24 篇详情全部 200（26 请求 2.8s），因此不是频率 / Referer 问题。
 * 默认（缺省 / `origin` 为其它值）保持旧行为：照旧发 `Origin: target.origin`。
 * 纯函数：回归用例按此签名截取后直接跑，钉住"带 origin=0 ⇒ 无 Origin / 缺省 ⇒ 有"。
 */
function proxyHeadersOf(target, referer, noOrigin) {
	const headers = {
		"User-Agent": UA,
		Accept: "application/json, text/plain, */*",
		Referer: referer
	};
	if (!noOrigin) headers.Origin = target.origin;
	return headers;
}

/**
 * Same-origin proxy handler: `GET/POST /api/gacha-calendar-proxy?url=<enc>&referer=<enc>`
 * fetches `url` from the host (Node fetch, no CORS), sends back
 * `{ status, contentType, body }` JSON. `referer` overrides the outgoing
 * Referer header when the target checks it (nexon/wiki.gg style anti-scrape).
 * `origin=0` 可选：要求**不带** `Origin` 头（闪耀暖暖 `/api/` 的 WAF 见 proxyHeadersOf 注释）。
 * POST 请求体（JSON）原样透传给目标（如重返未来官网资讯 API 需要 POST body）。
 */
async function proxyHandler(req, res) {
	// 只服务同源调用：跨站请求一律拒绝（否则任意网页都能借本机 DSH 当代理，并探测本地端口）。
	// 只拦 `cross-site`：DSH 开发模式（web 与 API 不同端口但同站）会发 same-site，不能误伤。
	if (String(req.headers?.["sec-fetch-site"] || "") === "cross-site") {
		sendJson(res, 403, { error: "cross-site-not-allowed" });
		return;
	}
	let parsed;
	try {
		parsed = new URL(req.url ?? "/", "http://dsh.internal");
	} catch {
		sendJson(res, 400, { error: "bad-request" });
		return;
	}
	const targetRaw = parsed.searchParams.get("url");
	if (!targetRaw) {
		sendJson(res, 400, { error: "missing url" });
		return;
	}
	let target;
	try {
		target = new URL(targetRaw);
	} catch {
		sendJson(res, 400, { error: "invalid url" });
		return;
	}
	if (!hostAllowed(target.hostname)) {
		sendJson(res, 403, { error: `host not allowed: ${target.hostname}` });
		return;
	}
	const referer = parsed.searchParams.get("referer") || target.origin + "/";
	// `origin=0`（只用这一个值）：不发 Origin 头。缺省 / 其它值 ⇒ 旧行为（发 target.origin）。
	const noOrigin = parsed.searchParams.get("origin") === "0";
	const headers = proxyHeadersOf(target, referer, noOrigin);
	// 可选额外头（JSON）：如 GameKee 需 "game-alias":"ba"
	const extra = parsed.searchParams.get("headers");
	if (extra) {
		try {
			const obj = JSON.parse(extra);
			if (obj && typeof obj === "object") {
				for (const [k, v] of Object.entries(obj)) {
					if (typeof v === "string" || typeof v === "number") headers[k] = String(v);
				}
			}
		} catch { /* ignore malformed headers param */ }
	}
	// POST 时读取请求体（JSON 原样透传），目标以 POST + body 请求；超限回 413 并排空
	let body = "";
	if (req.method === "POST") {
		const read = await readRequestBody(req, PROXY_MAX_BODY_CHARS);
		if (read === null) {
			sendJson(res, 413, { error: "request-too-large" });
			return;
		}
		body = read;
	}
	const controller = new AbortController();
	// 超时覆盖到"读完响应体"为止（旧实现在 response.text() 之前就 clearTimeout → 慢速响应体可无限占用）
	const timeout = setTimeout(() => controller.abort(), PROXY_TIMEOUT_MS);
	try {
		let current = target;
		let response = null;
		let method = body !== "" ? "POST" : "GET";
		for (let hop = 0; ; hop++) {
			const fetchOpts = { headers, signal: controller.signal, redirect: "manual" };
			if (method === "POST") {
				headers["Content-Type"] = parsed.searchParams.get("contentType") || "application/json; charset=utf-8";
				fetchOpts.method = "POST";
				fetchOpts.body = body;
			}
			response = await fetch(current, fetchOpts);
			const location = response.headers.get("location");
			if (!(response.status >= 300 && response.status < 400 && location)) break;
			if (hop >= PROXY_MAX_REDIRECTS) {
				sendJson(res, 502, { error: "too-many-redirects" });
				return;
			}
			let next;
			try {
				next = new URL(location, current);
			} catch {
				sendJson(res, 502, { error: "bad-redirect" });
				return;
			}
			// 关键加固：**每一跳都重新过白名单**。旧实现 `redirect:"follow"` 只校验首跳，
			// 白名单站点只要 302 到 127.0.0.1 / 内网地址就会被跟随并把内容回传（SSRF 绕过）。
			if (!hostAllowed(next.hostname)) {
				sendJson(res, 403, { error: `redirect host not allowed: ${next.hostname}` });
				return;
			}
			// 301/302/303 的浏览器语义是把 POST 降级为 GET（307/308 才保留方法与 body）
			if (response.status === 301 || response.status === 302 || response.status === 303) {
				method = "GET";
				body = "";
			}
			current = next;
		}
		const responseBody = await readCapped(response, PROXY_MAX_BYTES, controller);
		sendJson(res, 200, {
			status: response.status,
			contentType: response.headers.get("content-type") ?? "",
			body: responseBody
		});
	} catch (err) {
		sendJson(res, 502, { error: err?.name === "AbortError" ? "timeout" : String(err?.message ?? err) });
	} finally {
		clearTimeout(timeout);   // 所有分支都清理（旧实现只在成功路径 clear）
	}
}

//#region 到期提醒（送达）：定时器 / 去重状态 / 系统通知
// 已知边界（用户 2026-10-27 确认接受，README 里也写了）：**提醒只在 DSH 运行期间生效**。
// 插件宿主随 DSH 起停，定时器活在宿主进程里 —— DSH 关掉就没有人替你盯着了。
// 这也是"不往系统计划任务 / 开机自启里塞东西"的代价：装插件 = 零安装步骤，副作用是离不开宿主。
//
// 送达为什么用**系统通知**：用户的目标是「不看 DSH 也能知道」，红点/面板都做不到。
// 横幅顶部的应用名默认是「Windows PowerShell」（非打包应用没有正经身份）；
// 用户在设置页点「启用」后 ⇒ 宿主会在**当前用户**的开始菜单里放一条带 AppUserModelID 的快捷方式
// （`notifyIdentityEnableScript`，不需要管理员），通知随后用那个 AUMID，横幅顶部显示应用名
// = 设置项 `notifyName`（默认「二游日历」，可自定义；同一名字也用在 toast 正文的署名行）。
// 该功能默认关、随时可移除；判断失败 / 未启用一律回退 PowerShell 自带的 AUMID。
// **本文件不引用 tools/ 目录下的任何东西**（那是给将来独立跑的原型，不属于插件运行时）。
//
// ── 跨平台（2026-10-30 审计）───────────────────────────────────────────────────────────
// DSH 官方支持 Windows + macOS（Linux 有产物但不承诺），所以本区域**每一处 Windows 专有面
// 都必须先问平台**，非 Windows 走明确的降级分支、绝不抛异常。分三层：
//   ① 状态目录：core 的 hostStateDirOf（Windows %LOCALAPPDATA%、macOS Application Support、
//      Linux XDG_DATA_HOME / ~/.local/share）—— 见 remindDir；
//   ② 通知通道：core 的 notifyChannelOf（win32 → WinRT toast / darwin → osascript / 其它 → none），
//      送达统一走 deliverToast，平台判断只有那一处；
//   ③ 通知身份（开始菜单 .lnk + AUMID）：**Windows 专有**。非 Windows 上
//      notifyShortcutDir / notifyIconPath 返回空串、探测与预热直接短路、GET 回 supported:false、
//      POST 回 `{ ok:false, error:"windows-only" }` —— 不拼路径、不起 PowerShell、不写 identity.json。
// macOS 用 osascript `display notification`（系统自带、零额外依赖）：失败不致命（永不 reject），
// 与 Windows 走同一个"送达成功 / 失败下一轮重试"的状态机；AppleScript 字面量转义在 core 的
// remindAppleScriptOf 里（有单测）。Linux 明确**不发通知**：只记一条日志、状态按已发落盘。
//
// 每一轮做的事（判定规则本身在 lib/remind-core.mjs，和面板/core 是同一份源码）：
//   ① 读配置：remindOn === false 或还没有 lastData ⇒ 直接跳过（不算、不读状态）
//   ② lastData 的档期文本 + 源站 tz → 绝对档期 → 条目
//   ③ 按「提醒」的**生效口径**过滤条目 + 状态（生效提醒 = 展示中 ∧ 不在 remindOffGames 里），
//      再拿去重状态判「这一轮该发哪几条」（同一条目只发最紧急那档，T 已过就作废）——
//      过滤与判定都在 core 的 remindAllowedTickOf 里（⚠️「展示」是提醒的上位，2026-11-09 用户要求）
//   ④ 逐条弹通知（deliverToast）；**失败的档位不记已发**，下一轮会重试（直到成功或 T 过作废）；
//      没有通知通道的平台在这一步之前短路（只记日志、状态按已发落盘）
//   ⑤ 状态原子写回 %LOCALAPPDATA%\dsh-gacha-calendar\host-state.json（macOS / Linux 见上表），
//      日志追加到同目录 remind.log
const REMIND_INTERVAL_MS = 30 * 60 * 1000;   // 默认每 30 分钟一轮（判定只取决于 now，与频率无关）
const REMIND_STARTUP_DELAY_MS = 5000;        // 启动后先来一轮，但别跟 DSH 开机抢那几秒
const REMIND_LOG_MAX_BYTES = 256 * 1024;     // 日志只留最近一段，长期开着的宿主不该让它无限长

/**
 * 「提醒」逐条目**取消列表**的出厂默认 = `[]`（**每个条目都默认勾选**，2026-11-09 用户要求）。
 * 两处必须一致（守卫见 test/cases-ticker.mjs ④）：
 *   ① 这里是宿主 schema 的 default（也当 configValueOf 读到脏值时的兜底，见 runRemindRound）；
 *   ② src/client/10-config.js 的 DEFAULT_SETTINGS.remindOffGames —— 浏览器 bundle 里的那一份，
 *      设置页拿它当"没读过配置时的默认值"。宿主读不到那份，所以只能各存一份。
 * 「展示」是提醒的**上位**：出厂隐藏的条目本来就不会被送达（判定见 core 的 remindEntryShownOf），
 * 所以这里**不需要**再排除它们 —— 这正是"默认全勾"能成立的原因。
 * 老用户的旧白名单（`remindGames`）由 migrateRemindOnce 一次性翻译成取消列表。
 */
const REMIND_OFF_GAMES_DEFAULT = [];

/** Windows PowerShell 5.1 自带的 AUMID —— 免安装也能弹。 */
const POWERSHELL_AUMID = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";

/**
 * 状态 / 日志目录（**跨平台**，不放进 profile，卸载插件即可随手删）：
 *   Windows  `%LOCALAPPDATA%\dsh-gacha-calendar`（缺失 / 空串 / 相对路径 ⇒ `%USERPROFILE%\AppData\Local\…`）
 *   macOS    `~/Library/Application Support/dsh-gacha-calendar`
 *   Linux    `$XDG_DATA_HOME/dsh-gacha-calendar`，没有就 `~/.local/share/dsh-gacha-calendar`
 * 解析规则是 core 的纯函数 hostStateDirOf（三平台 + env 缺失 / 空串 / 相对路径都有离线单测，
 * 见 test/cases-remind.mjs 的「跨平台」一节）。这里只做两件事：传本机快照、给它一个兜底 ——
 * 解析不出来（拿不到 home）时退到系统临时目录，**绝不拼出 `undefined/...` 或相对路径**
 * （相对路径会落到宿主进程的 cwd，写进去等于写丢）。
 */
function remindDir() {
	const dir = hostStateDirOf(process.env, process.platform, os.homedir());
	return dir === "" ? path.join(os.tmpdir(), HOST_STATE_DIR_NAME) : dir;
}
function remindStatePath() {
	return path.join(remindDir(), "host-state.json");
}
function remindLogPath() {
	return path.join(remindDir(), "remind.log");
}

/** 通知身份状态缓存：`<remindDir>\identity.json`（与去重状态 / 日志同目录；仅 Windows 会写，见 probeIdentityState）。
 *  它只是**探测结果的缓存**，不是设置：删掉 = 下一次 GET 走一次探测慢路径（~1 秒），之后恢复毫秒级。 */
function notifyIdentityPath() {
	return path.join(remindDir(), "identity.json");
}

/** 记一行日志：宿主 console 之外再落一份文件 —— 定时任务出问题是"事后才想知道"，没人盯着 console。 */
function logRemind(text) {
	const line = new Date().toISOString() + " " + String(text);
	try {
		console.log("[gacha-calendar] " + line);
	} catch { /* ignore */ }
	try {
		const file = remindLogPath();
		mkdirSync(path.dirname(file), { recursive: true });
		appendFileSync(file, line + "\n", "utf8");
		try {
			if (statSync(file).size > REMIND_LOG_MAX_BYTES) {
				// 超限就只留后半段（从第一个换行之后开始，避免半行）
				const kept = readFileSync(file, "utf8").slice(-Math.floor(REMIND_LOG_MAX_BYTES / 2));
				writeFileSync(file, kept.slice(kept.indexOf("\n") + 1), "utf8");
			}
		} catch { /* 截断失败不影响送达 */ }
	} catch { /* 日志写不进去也不能让提醒崩 */ }
}

// ── 排期数据共享 ─────────────────────────────────────────────────────────────
// 给其它 DSH 插件与外部程序一份**只读、带版本**的排期数据：状态目录下的 schedule.json
// （外部程序读）+ ctx.provide("gachaCalendarSchedule", service)（其它插件进程内读）。
// 契约见 README_Dev.md 的「排期数据共享（2026-12-09）」一节。
// 原则：只输出**事实**（名称 / 绝对时刻 / 源站时区 / 源站原文 / 类别标签 / 阶段），
// 显示层派生字段与数据层内部判据一律不进契约。

/** 契约版本：只有破坏性变更才升。 */
const SCHEDULE_SCHEMA_VERSION = 1;
/** 写盘上限（字符数，与 SNAPSHOT_MAX_CHARS 同口径）：超限不写盘、保留旧文件（日志由调用方记，见 publishSchedule）。 */
const SCHEDULE_MAX_CHARS = 4 * 1024 * 1024;
/** 文件出口的文件名（与 host-state.json / remind.log / identity.json 同目录）。 */
const SCHEDULE_FILE_NAME = "schedule.json";

function scheduleTextOf(v) {
	return typeof v === "string" ? v : "";
}

function scheduleTsOf(v) {
	return typeof v === "number" && Number.isFinite(v) ? v : null;
}

/** 数组条目 → 契约条目。字段顺序固定；可选事实「没有就不写这个键」，不写空值。 */
function scheduleItemOf(raw) {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
	const out = {
		title: scheduleTextOf(raw.title),
		roles: Array.isArray(raw.roles) ? raw.roles.map(scheduleTextOf).filter(Boolean) : [],
		startTs: scheduleTsOf(raw.startTs),
		endTs: scheduleTsOf(raw.endTs),
		tz: scheduleTextOf(raw.tz),
		raw: scheduleTextOf(raw.raw)
	};
	if (typeof raw.category === "string" && raw.category) out.category = raw.category;
	if (Array.isArray(raw.tags)) {
		const tags = raw.tags.map(scheduleTextOf).filter(Boolean);
		if (tags.length) out.tags = tags;
	}
	if (raw.preview === true) out.preview = true;
	if (raw.longTerm === true) out.longTerm = true;
	const ph = raw.phase;
	if (ph && typeof ph === "object" && !Array.isArray(ph)) {
		out.phase = { kind: scheduleTextOf(ph.kind), startTs: scheduleTsOf(ph.startTs), endTs: scheduleTsOf(ph.endTs) };
	}
	return out;
}

function scheduleListOf(v) {
	return Array.isArray(v) ? v.map(scheduleItemOf).filter(Boolean) : [];
}

/** 单条记录 → 契约里的一个 game。 */
function scheduleGameOf(id, rec) {
	const src = rec && typeof rec === "object" ? rec : {};
	return {
		id: String(id),
		name: scheduleTextOf(src.name) || String(id),
		updatedAt: typeof src.okAt === "number" && Number.isFinite(src.okAt) ? src.okAt : 0,
		gacha: scheduleListOf(src.gacha),
		events: scheduleListOf(src.events)
	};
}

/**
 * lastData 的记录表 → 契约对象（纯函数，无 IO）。
 * @param {Record<string, any>} games `lastData` 的 `{ [id]: record }`
 * @param {{ revision?: number, generatedAt?: number, generatorVersion?: string }} meta
 *   `revision` = **排期事实最后一次变化的毫秒时间戳**（判据「整数且 ≥ 1」不变，毫秒时间戳天然满足）。
 */
function scheduleExportOf(games, meta = {}) {
	const src = games && typeof games === "object" && !Array.isArray(games) ? games : {};
	const m = meta && typeof meta === "object" ? meta : {};
	const out = {
		schemaVersion: SCHEDULE_SCHEMA_VERSION,
		revision: Number.isInteger(m.revision) && m.revision >= 1 ? m.revision : 1,
		generatedAt: typeof m.generatedAt === "number" && Number.isFinite(m.generatedAt) ? m.generatedAt : 0,
		generator: { name: "dsh-gacha-calendar" },
		games: Object.keys(src).sort().map((id) => scheduleGameOf(id, src[id]))
	};
	if (typeof m.generatorVersion === "string" && m.generatorVersion) out.generator.version = m.generatorVersion;
	return out;
}

/**
 * 盘上契约的 games（数组）→ **出站映射后的 games**（读盘路径的白名单复核）。
 * ⚠ 写路径由 `scheduleExportOf` / `scheduleItemOf` 保证只输出事实字段，**读路径原先没有等价复核**
 *    ⇒ 盘上文件（手改过的 / 未来版本写的 / 第三方写的）里的 `key` / `show` / `source` /
 *    `eventHover` / `eventDates` / `phase.show` 与任何未知键会被原样吐给进程内消费者。
 * 这里走的是**和写路径同一套**映射（`scheduleExportOf` → `scheduleGameOf` → `scheduleItemOf`）：
 *   - 禁出字段与未知键一律丢掉（逐层按固定键集合重建）；
 *   - games 按 id 升序（与写路径同口径）；
 *   - 重映射后的投影与「下一次发布产出的 games」同源 ⇒ 内容串基线同源（不会出现「假变化」：
 *     脏文件曾让基线含多余字段 ⇒ 下一次发布同样事实时被判成「事实变了」⇒ revision 假跳变 +
 *     订阅者被误唤醒）。
 * @param {any} games 盘上契约里的 games（数组；非数组 ⇒ 空数组）
 * @returns {any[]} 出站映射后的 games 数组
 */
function scheduleContractGamesOf(games) {
	const table = {};
	for (const g of Array.isArray(games) ? games : []) {
		if (!g || typeof g !== "object" || Array.isArray(g)) continue;
		const id = typeof g.id === "string" ? g.id : "";
		if (!id) continue;
		// 契约的 game 形状 → lastData 记录形状（`updatedAt` ↔ `okAt`）⇒ 复用同一套映射。
		table[id] = { name: g.name, okAt: g.updatedAt, gacha: g.gacha, events: g.events };
	}
	return scheduleExportOf(table, {}).games;
}

/**
 * 契约的 games → 用于判断「排期事实有没有变」的内容串。
 * ⚠️ **必须排除 `updatedAt`**：它是记录级 `okAt` 映射来的，每一轮成功刷新都会变，
 *    拿它参与比对会让「事实没变」永远判成「变了」（revision 每次被刷成新的时间戳、每次写盘、每次唤醒订阅者）。
 */
function scheduleContentOf(games) {
	const list = Array.isArray(games) ? games : [];
	return JSON.stringify(list.map((g) => {
		const out = Object.assign({}, g);
		delete out.updatedAt;
		return out;
	}));
}

/**
 * 上一份内容串 vs 这一份内容串 → 要不要发、revision 取多少（纯函数）。
 * 内容串由 `scheduleContentOf(games)` 产生（**排除 `updatedAt`**）⇒ 「排期事实没变」不算变化；
 * `revision` 与 `generatedAt` 本身也不参与比对（重新生成一次 ≠ 事实变了）。
 * `revision` = **排期事实最后一次变化的毫秒时间戳**（不是递增计数）：
 *   - 事实没变 ⇒ revision 沿用上一版（不动）；
 *   - 事实变了 ⇒ revision = 传入的 `nowTs`（事实变化的那一刻）。
 * 消费者判断「有没有更新」要比较 revision **是否不等于**上次看到的值，而不是比大小：
 * 盘上文件损坏 / 丢了 revision 时无法证明连续性 ⇒ 视作变化、revision 重取 nowTs。
 */
function scheduleNextRevisionOf(prevContent, nextContent, prevRevision, nowTs) {
	const prev = typeof prevContent === "string" ? prevContent : "";
	const next = typeof nextContent === "string" ? nextContent : "";
	// 上一版 revision：不是「有限数且 > 0」⇒ 当 0（= 内存里没有可用的上一版 revision）。
	const raw = typeof prevRevision === "number" && Number.isFinite(prevRevision) && prevRevision > 0 ? prevRevision : 0;
	// 事实变化的那一刻；不是有限数 ⇒ 当 0。
	const ts = typeof nowTs === "number" && Number.isFinite(nowTs) ? nowTs : 0;
	// 事实没变**且**有可用的上一版 revision ⇒ revision 不动（不通知订阅者，但仍然写盘）。
	if (prev !== "" && prev === next && raw > 0) return { changed: false, revision: raw };
	// 其它情况（事实变了 / 首次发布 / 上一份内容串为空 / 内存里没有可用的上一版 revision）⇒ 视作变化。
	// ⚠️ 最后那种（盘上文件没写 revision 或写坏了）无法证明连续性 ⇒ revision 取 nowTs、并通知订阅者。
	return { changed: true, revision: ts };
}

/** 文件出口的绝对路径（与 host-state.json / remind.log / identity.json 同目录）。 */
function schedulePath() {
	return path.join(remindDir(), SCHEDULE_FILE_NAME);
}

/**
 * 原子写：同目录 .tmp → rename（与去重状态 / 身份缓存同一套），外部读者不会读到半截 JSON。
 * @returns {boolean} 真的写进盘了才 true；超限 / 非字符串 / 抛错都 false（旧文件保持不动）
 */
function writeScheduleFile(file, text) {
	if (typeof text !== "string" || text.length > SCHEDULE_MAX_CHARS) return false;
	try {
		mkdirSync(path.dirname(file), { recursive: true });
		const tmp = file + ".tmp";
		writeFileSync(tmp, text, "utf8");
		renameSync(tmp, file);
		return true;
	} catch (e) {
		logRemind("排期数据共享写盘失败：" + (e && e.message));
		return false;
	}
}

/** 读回上次落盘的契约；任何不可信形态都回 null（不抛），解析失败记一行日志。 */
function readScheduleFile(file) {
	let raw;
	try {
		if (!existsSync(file)) return null;
		raw = readFileSync(file, "utf8");
	} catch (e) {
		logRemind("排期数据共享读盘失败：" + (e && e.message));
		return null;
	}
	let parsed;
	try {
		parsed = JSON.parse(raw);
	} catch {
		logRemind("排期数据共享读盘失败：不是合法 JSON");
		return null;
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
	if (parsed.schemaVersion !== SCHEDULE_SCHEMA_VERSION) return null;
	if (!Array.isArray(parsed.games)) return null;
	return parsed;
}

/** 插件版本（写进契约的 generator.version）：读不到就回空串 ⇒ 契约里不写这个键。 */
function pluginVersionOf() {
	try {
		const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
		return typeof pkg.version === "string" ? pkg.version : "";
	} catch {
		return "";
	}
}

// 模块级状态：当前契约（内部唯一一份）、上一份内容串、revision、订阅者集合。
let scheduleCurrent = null;
let scheduleContent = "";
let scheduleRevision = 0;
const scheduleListeners = new Set();

/**
 * 对外服务对象（ctx.provide 的值）。**只有三个成员**，没有任何写入 / 发布入口。
 * getSchedule / 订阅回调一律给深拷贝：外部插件改了也不会污染插件内部状态。
 */
const scheduleService = {
	schemaVersion: SCHEDULE_SCHEMA_VERSION,
	getSchedule() {
		return scheduleCurrent === null ? null : JSON.parse(JSON.stringify(scheduleCurrent));
	},
	subscribe(fn) {
		if (typeof fn !== "function") return () => {};
		scheduleListeners.add(fn);
		return () => { scheduleListeners.delete(fn); };
	}
};

/**
 * 发布一份新的 lastData 记录表：映射 → 比对**排期事实** → 原子写盘 → 必要时通知订阅者。
 * ⚠️ 内容串必须用 `scheduleContentOf(draft.games)`（排除 `updatedAt`）：记录级 `okAt` 每轮成功刷新都会变，
 *    拿整份 `JSON.stringify(draft.games)` 比对会让「事实没变」永远判成「变了」（revision 每次被刷成新的时间戳、每次唤醒订阅者）。
 * 事实没变 ⇒ revision 不动、**不通知订阅者**，但**仍然重写文件**（把 updatedAt / generatedAt 刷成最新）。
 * 事实变了 ⇒ revision = 传入的 `nowTs`（事实变化的那一刻）、通知订阅者。
 * 两种情况都写盘；超限或写盘失败 ⇒ 内存照常更新，只是 wrote=false、旧文件保持不动。
 */
function publishSchedule(data, nowTs = Date.now(), file = schedulePath()) {
	const draft = scheduleExportOf(data, { revision: 1, generatedAt: nowTs, generatorVersion: pluginVersionOf() });
	const content = scheduleContentOf(draft.games);
	const { changed, revision } = scheduleNextRevisionOf(scheduleContent, content, scheduleRevision, nowTs);
	const next = Object.assign({}, draft, { revision, generatedAt: nowTs });
	const wrote = writeScheduleFile(file, JSON.stringify(next) + "\n");
	if (!wrote) logRemind("排期数据共享未落盘（超限或写盘失败），旧文件保持不动");
	scheduleCurrent = next;
	if (!changed) return { changed: false, revision, wrote };
	scheduleContent = content;
	scheduleRevision = revision;
	for (const fn of Array.from(scheduleListeners)) {
		try {
			fn(JSON.parse(JSON.stringify(next)));
		} catch (e) {
			logRemind("排期数据共享订阅者抛错：" + (e && e.message));
		}
	}
	return { changed: true, revision, wrote };
}

/** 启动时把盘上那份契约读回内存（宿主重启后进程内消费者立刻可读）。 */
function loadScheduleFromDisk(file = schedulePath()) {
	const loaded = readScheduleFile(file);
	if (loaded === null) return false;
	// ⚠ 读回的 games **重新过一遍出站映射**（与写路径同一套白名单）：盘上文件不可信 ⇒ 禁出字段与
	//    未知键一律不进内存契约；内容串也用**重映射后的投影**算 ⇒ 基线与下一次发布产出的内容串同源
	//    （否则脏文件 ⇒ 「事实没变」被判成「变了」⇒ revision 假跳变 + 订阅者被误唤醒）。
	const games = scheduleContractGamesOf(loaded.games);
	scheduleCurrent = Object.assign({}, loaded, { games });
	scheduleContent = scheduleContentOf(games);
	scheduleRevision = typeof loaded.revision === "number" && Number.isFinite(loaded.revision) && loaded.revision > 0 ? loaded.revision : 0;
	return true;
}

/** 插件卸载 / 重载：清空订阅者与内存契约（盘上文件不动，下次启动 loadScheduleFromDisk 会读回）。 */
function resetScheduleService() {
	scheduleListeners.clear();
	scheduleCurrent = null;
	scheduleContent = "";
	scheduleRevision = 0;
}

/** 读去重状态：文件不存在 = 首次运行（空）；读坏了 = 当空状态继续（最坏只是同一档再提醒一次，不会漏）。 */
function readRemindState(file) {
	let text;
	try {
		text = readFileSync(file, "utf8");
	} catch (err) {
		if (err && err.code === "ENOENT") return {};
		logRemind("读取去重状态失败（按空状态继续）：" + String((err && err.message) || err));
		return {};
	}
	try {
		return remindStateOf(JSON.parse(text));
	} catch (err) {
		logRemind("去重状态不是合法 JSON（按空状态继续）：" + String((err && err.message) || err));
		return {};
	}
}

/** 原子写状态：同目录 .tmp → rename（宿主被强杀时不会留下半截 JSON）。 */
function writeRemindState(file, state) {
	const sorted = {};
	for (const key of Object.keys(state).sort()) sorted[key] = state[key];
	mkdirSync(path.dirname(file), { recursive: true });
	const tmp = file + ".tmp";
	writeFileSync(tmp, JSON.stringify(sorted, null, 2) + "\n", "utf8");
	renameSync(tmp, file);   // 同目录 rename：原子替换
}

/** Windows PowerShell 5.1 的绝对路径（不是 pwsh：只有 5.1 默认带 WinRT 投影）。 */
function powershellPath() {
	if (process.platform !== "win32") return null;
	const sysRoot = process.env.SystemRoot || process.env.windir || "C:\\Windows";
	return path.join(sysRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

/** PowerShell 单引号字面量：只需把 `'` 写成 `''`，`$` / `"` / 反引号都是字面量。 */
function psQuote(value) {
	return "'" + String(value === void 0 || value === null ? "" : value).replace(/\r?\n/g, " ").replace(/'/g, "''") + "'";
}
function psArray(lines) {
	return "@(" + (Array.isArray(lines) ? lines : []).map(psQuote).join(", ") + ")";
}

// ── 通知身份（AUMID）：开始菜单快捷方式的建 / 删 / 读 ─────────────────────────────────
// 为什么必须落一条 .lnk：Windows 只认「开始菜单快捷方式里写的 AppUserModelID」= 非打包应用的身份；
// 只在 `HKCU\Software\Classes\AppUserModelId\<AUMID>` 写 DisplayName **不够**（实测 toast 弹不出来）。
// 三条脚本都是自包含的（宿主的 -EncodedCommand 方式，与 toast 同一套），不往用户机器上落 .ps1。
// 任何失败都写进输出的 JSON 里 ⇒ 结构化错误能一路回到设置页，而不是只留一行 exit code。

/**
 * .lnk 的 System.AppUserModel.ID 读写：这个 shell 属性没有命令行 / PowerShell 原生写法，
 * 必须走 IPropertyStore（内联 C#，与 archive/remind/install.ps1 里已跑通的那一版同一套 P/Invoke）。
 * ⚠️ PROPVARIANT 必须显式 `Size = 24`：GetValue 会写满 24 字节，布局给少了会踩坏托管内存。
 */
const NOTIFY_INTEROP_SOURCE = `using System;
using System.Runtime.InteropServices;

public static class GachaNotifyShortcut {
    [StructLayout(LayoutKind.Sequential, Pack = 4)] struct PropertyKey { public Guid fmtid; public uint pid; }
    [StructLayout(LayoutKind.Explicit, Size = 24)] struct PropVariant {   // 24 = PROPVARIANT 的实际大小
        [FieldOffset(0)] public ushort vt;                               // （x64；显式给足，否则 GetValue
        [FieldOffset(8)] public IntPtr pointer;                          //   写 24 字节会踩坏托管内存）
    }
    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore {
        int GetCount(out uint count); int GetAt(uint i, out PropertyKey key);
        int GetValue(ref PropertyKey key, out PropVariant value);
        int SetValue(ref PropertyKey key, ref PropVariant value); int Commit();
    }
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    static extern int SHGetPropertyStoreFromParsingName(string path, IntPtr ctx, uint flags, ref Guid iid,
        [MarshalAs(UnmanagedType.Interface)] out IPropertyStore store);
    [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropVariant value);

    static PropertyKey Key() {   // {9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3}, pid 5 = PKEY_AppUserModel_ID
        return new PropertyKey { fmtid = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), pid = 5 };
    }
    static IPropertyStore Open(string lnk, uint flags) {
        Guid iid = typeof(IPropertyStore).GUID; IPropertyStore store;
        int hr = SHGetPropertyStoreFromParsingName(lnk, IntPtr.Zero, flags, ref iid, out store);
        if (hr < 0) Marshal.ThrowExceptionForHR(hr);
        return store;
    }
    public static void Set(string lnk, string aumid) {
        IPropertyStore store = Open(lnk, 2);                          // 2 = GPS_READWRITE
        try {
            PropertyKey key = Key(); PropVariant v = new PropVariant();
            v.vt = 31; v.pointer = Marshal.StringToCoTaskMemUni(aumid);   // 31 = VT_LPWSTR
            try { Marshal.ThrowExceptionForHR(store.SetValue(ref key, ref v)); Marshal.ThrowExceptionForHR(store.Commit()); }
            finally { Marshal.FreeCoTaskMem(v.pointer); }
        } finally { Marshal.ReleaseComObject(store); }
    }
    public static string Get(string lnk) {
        IPropertyStore store = Open(lnk, 0);                          // 0 = GPS_DEFAULT（只读）
        try {
            PropertyKey key = Key(); PropVariant v;
            Marshal.ThrowExceptionForHR(store.GetValue(ref key, out v));
            try { return v.vt == 31 && v.pointer != IntPtr.Zero ? Marshal.PtrToStringUni(v.pointer) : null; }
            finally { PropVariantClear(ref v); }
        } finally { Marshal.ReleaseComObject(store); }
    }
}
`;

/** 开始菜单目录（**当前用户**，不需要管理员）。**仅 Windows**：其它平台返回 `""`，
 *  调用方据此短路（不拼路径、不起 PowerShell、更不会把一条不存在的 `~/AppData/Roaming/Microsoft/
 *  Windows/Start Menu/Programs/....lnk` 回给设置页当成"将要创建的路径"）。 */
function notifyShortcutDir() {
	if (process.platform !== "win32") return "";
	const appData = process.env.APPDATA || path.join(os.homedir(), "AppData", "Roaming");
	return path.join(appData, "Microsoft", "Windows", "Start Menu", "Programs");
}

/** 快捷方式绝对路径（`…\Start Menu\Programs\<name>.lnk`）。
 *  `name` 先过 core 的 notifyNameOf（非法文件名字符 / 空 / 超长 / 保留设备名都会在这一层被收干净），
 *  所以调用方可以把配置原文直接递进来。**非 Windows 返回 `""`**（没有开始菜单这回事）。
 *  ⚠️ 这个路径**只用于建**（启用时按当前名字落文件）；**探测身份一律按 AUMID 扫目录**，
 *  不能再拿它去判断"有没有启用"—— 改名重建失败时文件名还是旧的（见 notifyIdentityProbe）。 */
function notifyShortcutPath(name) {
	const dir = notifyShortcutDir();
	if (dir === "") return "";
	return path.join(dir, notifyNameOf(name) + ".lnk");
}

/** 开始菜单**顶层**的 `.lnk` 绝对路径（按文件名排序，探测结果稳定）。**永不抛**：
 *  目录不存在 / 没权限 / 不是 Windows ⇒ 空数组（调用方据此短路，连 PowerShell 都不起）。 */
function notifyShortcutFiles() {
	const dir = notifyShortcutDir();
	if (dir === "") return [];
	let names;
	try { names = readdirSync(dir); } catch { return []; }
	return names
		.filter((name) => typeof name === "string" && /\.lnk$/i.test(name))
		.sort()
		.map((name) => path.join(dir, name));
}

/** 图标路径：把常量里的 `%SystemRoot%` 展开成绝对路径（只用于展示，不做其它解析）。
 *  **非 Windows 返回 `""`** —— 别在 macOS 上回一个 `C:\Windows\System32\timedate.cpl,0`。 */
function notifyIconPath() {
	if (process.platform !== "win32") return "";
	const sysRoot = process.env.SystemRoot || process.env.windir || "C:\\Windows";
	return NOTIFY_SHORTCUT_ICON.replace(/%SystemRoot%/gi, sysRoot);
}

/** PowerShell 脚本的公共开头（错误即停 + 关进度流 + 管道按 UTF-8 输出，与 toast 同一套理由）。 */
function notifyScriptHead() {
	return [
		"$ErrorActionPreference = 'Stop'",
		"$ProgressPreference = 'SilentlyContinue'",
		"try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }"
	];
}

/** 只读探测脚本：把候选 `.lnk` 的 AUMID **一次批量读完**（一个 PowerShell 进程，不是每个文件一个），
 *  输出 `{ shortcuts: [{ path, aumid }], error }`，**不做任何写操作**。
 *  读不出 AUMID 的条目（没有该属性 / 不是快捷方式 / 被占用）逐条吞掉 —— 单条坏掉不该毁掉整次探测。 */
function notifyIdentityProbeScript(lnkPaths) {
	return notifyScriptHead().concat([
		"$Paths = " + psArray(lnkPaths),
		"$Interop = @'",
		NOTIFY_INTEROP_SOURCE,
		"'@",
		"$Out = [ordered]@{ shortcuts = @(); error = $null }",
		"try {",
		"\tif ($Paths.Count -gt 0) {",
		"\t\tif (-not ('GachaNotifyShortcut' -as [type])) { Add-Type -TypeDefinition $Interop -ErrorAction Stop }",
		"\t\t$List = @()",
		"\t\tforeach ($P in $Paths) {",
		"\t\t\t$Id = $null",
		"\t\t\ttry { $Id = [GachaNotifyShortcut]::Get($P) } catch { $Id = $null }",
		"\t\t\tif ($Id) { $List += [ordered]@{ path = $P; aumid = $Id } }",
		"\t\t}",
		"\t\t$Out.shortcuts = $List",
		"\t}",
		"} catch { $Out.error = $_.Exception.Message }",
		"$Out | ConvertTo-Json -Compress",
		"exit 0",
		""
	]).join("\n");
}

/**
 * 「只认 AUMID 删掉自己的 .lnk」的 PowerShell 片段：启用（改名重建 ②）与停用共用**同一段判据**，
 * 免得两处各写一遍、日后悄悄漂移。依赖调用方脚本里已有的 `$Dir` / `$Aumid` / `$Out.removed`。
 * 为什么不按文件名删：改名重建失败时（配置叫新名字、文件还是旧名字），按名字删只是
 * "删了个不存在的文件"却照样回 ok —— 用户点「移除」删不掉、横幅还是旧身份。
 */
function notifyAumidCleanupLines() {
	return [
		"\tif (Test-Path -LiteralPath $Dir) {",
		"\t\tforeach ($Old in @(Get-ChildItem -LiteralPath $Dir -Filter '*.lnk' -File -ErrorAction SilentlyContinue)) {",
		"\t\t\t$OldId = $null",
		"\t\t\ttry { $OldId = [GachaNotifyShortcut]::Get($Old.FullName) } catch { $OldId = $null }",
		"\t\t\tif ($OldId -eq $Aumid) { Remove-Item -LiteralPath $Old.FullName -Force; $Out.removed += $Old.FullName }",
		"\t\t}",
		"\t}",
	];
}

/**
 * 启用脚本（`name` = 清洗后的应用名，决定 .lnk 的**文件名**）：
 *   ① 先看目标名字有没有被**别人的**快捷方式占用 —— 占了就直接回 `shortcut-name-taken`，
 *      **一个文件都不动**（不能"旧名字已删、新名字又建不出来"）。判据是 AUMID 不是文件名；
 *   ② 清掉同目录下 `AUMID == 我们` 的 .lnk（改名重建时旧名字那条就在这儿被删）——
 *      同样**只认 AUMID**，所以用户自己开始菜单里的其它快捷方式绝不会被碰；
 *   ③ 按新名字建快捷方式 → 写 AUMID → 回读确认 → 写注册表的 DisplayName（系统取通知里的应用名）。
 * 回读是**必须**的："Save() 成功"不代表 AUMID 写进去了，不确认就等于没验证。
 */
function notifyIdentityEnableScript(name) {
	const safeName = notifyNameOf(name);
	return notifyScriptHead().concat([
		"$Lnk = " + psQuote(notifyShortcutPath(safeName)),
		"$Aumid = " + psQuote(NOTIFY_AUMID),
		"$Name = " + psQuote(safeName),
		"$Icon = " + psQuote(notifyIconPath()),
		"$Interop = @'",
		NOTIFY_INTEROP_SOURCE,
		"'@",
		"$Out = [ordered]@{ ok = $false; error = $null; aumid = $null; name = $Name; removed = @() }",
		"try {",
		"\t$Dir = Split-Path -Parent $Lnk",
		"\tNew-Item -ItemType Directory -Force -Path $Dir | Out-Null",
		"\tif (-not ('GachaNotifyShortcut' -as [type])) { Add-Type -TypeDefinition $Interop -ErrorAction Stop }",
		// ① 目标名字被**别人的**快捷方式占了 ⇒ 立刻失败，而且**一个文件都不动**
		//    （否则会出现"旧快捷方式已删、新名字又建不出来" ⇒ 用户既没名字也丢了身份）。
		"\tif (Test-Path -LiteralPath $Lnk) {",
		"\t\t$Taken = $null",
		"\t\ttry { $Taken = [GachaNotifyShortcut]::Get($Lnk) } catch { $Taken = $null }",
		"\t\tif ($Taken -ne $Aumid) { throw 'shortcut-name-taken' }",
		"\t}",
		// ② 清掉「我们自己的」旧快捷方式（改名重建 / 同名残留）：
		//    **只认 AUMID**，不认文件名 ⇒ 别人的 .lnk 一律不碰（这是"别误删别的"的实现）。
		...notifyAumidCleanupLines(),
		// ③ 按新名字重建（此时同目录已没有我们的 .lnk）。
		// 身份载体：wscript.exe 本体 + **不带参数**（只是让 .lnk 有个合法目标，不会被真正启动）。
		"\t$Target = Join-Path $env:SystemRoot 'System32\\wscript.exe'",
		"\tif (-not (Test-Path -LiteralPath $Target)) { $Target = 'wscript.exe' }",
		"\t$Shell = New-Object -ComObject WScript.Shell",
		"\ttry {",
		"\t\t$Sc = $Shell.CreateShortcut($Lnk)",
		"\t\t$Sc.TargetPath = $Target",
		"\t\t$Sc.Description = $Name + " + psQuote(" · 通知身份（只用来定应用名，不会被真正启动）"),
		"\t\t$Sc.IconLocation = $Icon",
		"\t\t$Sc.Save()",
		"\t} finally {",
		"\t\t[void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($Shell)",
		"\t}",
		"\t[GachaNotifyShortcut]::Set($Lnk, $Aumid)",
		"\t$ReadBack = [GachaNotifyShortcut]::Get($Lnk)",
		"\tif ($ReadBack -ne $Aumid) { throw ('快捷方式已建好，但 AUMID 回读不一致（读到「' + $ReadBack + '」）') }",
		// 起名用：系统从这条注册表项取通知里的应用显示名（没有 .lnk 时它不会生效）。
		"\t$Key = 'HKCU:\\Software\\Classes\\AppUserModelId\\' + $Aumid",
		"\tNew-Item -Path $Key -Force | Out-Null",
		"\tNew-ItemProperty -Path $Key -Name 'DisplayName' -Value $Name -PropertyType String -Force | Out-Null",
		"\t$Out.ok = $true",
		"\t$Out.aumid = $ReadBack",
		"} catch { $Out.error = $_.Exception.Message }",
		"$Out | ConvertTo-Json -Compress",
		"exit 0",
		""
	]).join("\n");
}

/**
 * 停用脚本：删掉**所有 AUMID 等于我们**的开始菜单 .lnk（不看文件名）。
 * 为什么按 AUMID：改名重建失败时（配置叫新名字、文件还是旧名字）按名字删删不到东西，
 * 却照样回 ok —— 用户点「移除」没反应、横幅还是旧身份。与启用脚本 ② 共用同一段判据。
 * **注册表键 `HKCU\Software\Classes\AppUserModelId\<AUMID>` 保留**：没有快捷方式时系统根本不会用它
 * （不启用就没有任何副作用），而留着它下次启用时不用再写一遍、也不用在这里多写一段删键逻辑。
 */
function notifyIdentityDisableScript() {
	return notifyScriptHead().concat([
		"$Dir = " + psQuote(notifyShortcutDir()),
		"$Aumid = " + psQuote(NOTIFY_AUMID),
		"$Interop = @'",
		NOTIFY_INTEROP_SOURCE,
		"'@",
		"$Out = [ordered]@{ ok = $false; error = $null; existed = $false; removed = @() }",
		"try {",
		"\tif (-not ('GachaNotifyShortcut' -as [type])) { Add-Type -TypeDefinition $Interop -ErrorAction Stop }",
		...notifyAumidCleanupLines(),
		"\t$Out.existed = @($Out.removed).Count -gt 0",
		"\t$Out.ok = $true",
		"} catch { $Out.error = $_.Exception.Message }",
		"$Out | ConvertTo-Json -Compress",
		"exit 0",
		""
	]).join("\n");
}

/**
 * 跑一段 PowerShell 并读它最后打印的 JSON。**永不 reject**（失败一律折成 `{ ok:false, error }`）。
 * 脚本自己把原因塞进 JSON，所以这里不靠 exit code 猜（没权限 / C# 编译失败 / 路径被占都能回传）。
 */
function runNotifyPowerShell(script) {
	const exe = powershellPath();
	if (!exe) return Promise.resolve({ ok: false, error: "windows-only" });
	return new Promise((resolve) => {
		const encoded = Buffer.from(script, "utf16le").toString("base64");
		execFile(
			exe,
			["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
			{ windowsHide: true, timeout: 30000 },
			(err, stdout, stderr) => {
				const text = String(stdout === void 0 || stdout === null ? "" : stdout)
					.replace(/#<\s*CLIXML[\s\S]*$/i, "")
					.trim();
				let parsed = null;
				try { parsed = JSON.parse(text); } catch { parsed = null; }
				if (parsed && typeof parsed === "object") {
					if (parsed.error) resolve({ ok: false, error: String(parsed.error) });
					else resolve(parsed);
					return;
				}
				const detail = tidyPowerShellText(stderr) || tidyPowerShellText(stdout);
				resolve({ ok: false, error: detail || (err ? String(err.message || "powershell-failed") : "powershell-no-output") });
			}
		);
	});
}

/**
 * 一次探测：扫描开始菜单**顶层** `.lnk`，按 **AUMID** 找出我们那条。**永不抛** ——
 * 身份判断失败必须能回退 PowerShell。
 * 返回 `{ exists: true, aumid, shortcutPath, name }` 或 `{ exists: false, aumid: null, error: null }`。
 *
 * 为什么不再按 `<当前名字>.lnk` 拼路径（2026-10-28 真机踩到）：
 *   用户在设置页把名字改成「二游日历6666」，但改名重建那一步没成功（宿主没重启、配置写入被拒）
 *   ⇒ 开始菜单里仍是 `二游日历.lnk`（AUMID 正确），配置里却是新名字。按名字拼路径 ⇒ 找不到
 *   ⇒ 静默回退 PowerShell ⇒ 横幅仍显示「Windows PowerShell」。文件名只是"建的时候叫什么"，
 *   身份的唯一判据是 `System.AppUserModel.ID`。
 */
async function notifyIdentityProbe() {
	if (process.platform !== "win32") return { exists: false, aumid: null, error: null };
	// ① 先在 Node 侧列一次目录（readdirSync，微秒级）：一个 .lnk 都没有 ⇒ 直接短路，
	//    连 PowerShell 都不起。这是默认路径（没启用身份 / 设置页每次打开 / 每轮提醒）的常态，
	//    不短路的话每次都要白等一个进程（几百毫秒）。
	const lnks = notifyShortcutFiles();
	if (lnks.length === 0) return { exists: false, aumid: null, error: null };
	try {
		// ② 一次 PowerShell 批量读完所有候选的 AUMID（不是每个文件起一个进程 —— 目录里几十个 .lnk
		//    时那是几十次进程启动 + 几十次 C# 编译，会从毫秒级变成几十秒级）。
		const res = await runNotifyPowerShell(notifyIdentityProbeScript(lnks));
		if (res && res.ok === false) return { exists: false, aumid: null, error: String(res.error || "probe-failed") };
		const entries = res && Array.isArray(res.shortcuts) ? res.shortcuts : [];
		const hit = notifyShortcutPickOf(entries, NOTIFY_AUMID);
		const hitPath = hit && typeof hit.path === "string" ? hit.path : "";
		if (!hit || hitPath === "") return { exists: false, aumid: null, error: null };
		return {
			exists: true,
			aumid: typeof hit.aumid === "string" ? hit.aumid : NOTIFY_AUMID,
			shortcutPath: hitPath,
			// 文件名去掉 .lnk = 这条身份**实际生效**的应用名（可能与配置里的名字不同，见上面那段）
			name: path.basename(hitPath).replace(/\.lnk$/i, ""),
			error: null
		};
	} catch (err) {
		return { exists: false, aumid: null, error: String((err && err.message) || err) };
	}
}

/**
 * 一次探测结果 → 落盘记录（`identity.json` 的形状，也是 GET / 提醒轮次唯一信任的"上一次真相"）。
 *   enabled       只由「快捷方式存在 **且** AUMID 正确」决定（remindIdentityOf，判据只有这一处）；
 *   aumid         恒为 NOTIFY_AUMID（缓存只描述"我们这个身份"；常量变了旧文件会被判作废）；
 *   shortcutPath  启用时 = 探测到的真实 .lnk（可能不是按当前配置名拼出来的那条）；未启用时空串；
 *   name          启用时优先取探测到的**文件名**（改名重建失败时那才是实际生效的名字），否则配置名；
 *   checkedAt     这次探测的时刻 —— GET 的 TTL 与后台刷新都按它算。
 */
function identityStateOf(probe, cfgName) {
	const enabled = remindIdentityOf(probe, NOTIFY_AUMID).enabled === true;
	const detected = enabled && probe && typeof probe.name === "string" ? probe.name.trim() : "";
	return {
		enabled,
		aumid: NOTIFY_AUMID,
		shortcutPath: enabled && probe && typeof probe.shortcutPath === "string" ? probe.shortcutPath : "",
		name: detected === "" ? notifyNameOf(cfgName) : notifyNameOf(detected),
		checkedAt: Date.now()
	};
}

/** 记录 → remindIdentityOf 吃的"探测结果"形状。
 *  身份判定**仍然只有 remindIdentityOf 一处**（缓存只是把探测结果保存下来，不另写一套"enabled 就算启用"）。 */
function identityProbeOfState(state) {
	return state && state.enabled === true
		? { exists: true, aumid: state.aumid, shortcutPath: state.shortcutPath, name: state.name }
		: { exists: false, aumid: null, error: null };
}

/**
 * 记录 → GET 响应体（字段名与设置页 / 预留图标接口对齐，见 NOTIFY_IDENTITY_PREFIX 的注释）。
 * 名字与路径都**以记录里的真实快捷方式为准**：改名重建失败时（配置是 6666、文件还是旧名字），
 * 界面必须显示"实际生效的那个"，否则用户看到的和横幅上的又对不上。
 */
function identityBodyOf(state, cfgName) {
	const enabled = state && state.enabled === true;
	const detected = enabled && typeof state.name === "string" ? state.name.trim() : "";
	const shownName = detected === "" ? cfgName : notifyNameOf(detected);
	// 路径同理：启用时回真实文件（可能不是按当前配置名拼出来的那个）；未启用时回"将要建的那个"。
	const shortcutPath = enabled && typeof state.shortcutPath === "string" && state.shortcutPath !== ""
		? state.shortcutPath
		: notifyShortcutPath(cfgName);
	return { enabled, name: shownName, aumid: NOTIFY_AUMID, shortcutPath, iconPath: notifyIconPath(), supported: true };
}

/**
 * 没有 identity.json 时 GET **立刻**回的保守值（`{ enabled:false, name, aumid, shortcutPath:"" }` + iconPath）。
 * 形状与 identityBodyOf 完全一致 —— 设置页不需要知道"这是保守值还是探测结果"。
 * 保守值的判定在 core 的纯函数 notifyIdentityFallbackOf（可离线断言），这里只补宿主才知道的 iconPath。
 * 为什么 shortcutPath 是空串（不是"将要建的那个"）：此刻我们**没探测过**，不能声称知道系统里有什么；
 * 空串 = "未启用且不知道路径"，与 identity.json 里未启用记录的写法一致。
 */
function identityFallbackBodyOf(cfgName) {
	return {
		...notifyIdentityFallbackOf(cfgName, NOTIFY_AUMID),
		iconPath: notifyIconPath()
	};
}

/**
 * 非 Windows 的 GET 响应：身份功能**整块不适用**（开始菜单 / AUMID / .lnk 都是 Windows 才有的东西）。
 * 形状仍然是设置页认的那几个字段（enabled 一定是布尔），只是 `supported: false` +
 * `shortcutPath` / `iconPath` 都为空串 —— **绝不**回一条 `~/AppData/Roaming/Microsoft/Windows/…`
 * 这种在 macOS 上根本不存在的"将要创建的路径"。设置页据此把「启用」按钮灰掉并显示"仅 Windows"。
 */
function identityUnsupportedBodyOf(cfgName) {
	return {
		...notifyIdentityFallbackOf(cfgName, NOTIFY_AUMID),
		iconPath: "",
		supported: false
	};
}

/**
 * 读身份状态缓存（`identity.json`）。**毫秒级、不探测、永不抛**。
 * 返回 `{ state, stale }` 或 null（= 没有文件 / 读坏 / 字段不全 ⇒ 调用方走探测慢路径）。
 * stale=true 表示"还能用，但该在后台补探一次"：超过 24h（NOTIFY_IDENTITY_MAX_AGE_MS），或者
 * 缓存说启用了、而那条 .lnk 已经被用户手工删掉（一次 existsSync，微秒级，不是探测）。
 * ⚠️ GET 的毫秒路径就是它：这里**绝不起 PowerShell**，否则设置页又会卡 1 秒。
 */
function readIdentityState() {
	// 身份（开始菜单 .lnk + AUMID）只有 Windows 有：其它平台直接当"没有缓存"，
	// 连 identity.json 都不去读（macOS / Linux 上那个文件本来就不该存在）。
	if (process.platform !== "win32") return null;
	let text;
	try {
		text = readFileSync(notifyIdentityPath(), "utf8");
	} catch (err) {
		if (err && err.code !== "ENOENT") logRemind("读取身份缓存失败（按没有缓存处理）：" + String((err && err.message) || err));
		return null;
	}
	const decision = notifyIdentityCacheOf(text, Date.now(), NOTIFY_IDENTITY_MAX_AGE_MS, NOTIFY_AUMID);
	if (!decision.useCached || !decision.state) return null;
	const state = decision.state;
	const vanished = state.enabled === true && state.shortcutPath !== "" && !existsSync(state.shortcutPath);
	return { state, stale: decision.shouldRefresh === true || vanished };
}

/** 原子写身份状态缓存：同目录 .tmp → rename（与去重状态同一套，宿主被强杀时不会留下半截 JSON）。 */
function writeIdentityState(state) {
	const file = notifyIdentityPath();
	mkdirSync(path.dirname(file), { recursive: true });
	const tmp = file + ".tmp";
	writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", "utf8");
	renameSync(tmp, file);   // 同目录 rename：原子替换
}

/**
 * 慢路径：真探测一次并**写回**缓存（identity.json 的写点之一）。
 * 只有"没有文件 / 字段不全 / 读坏"与"POST 成功之后"才走到这里 —— 正常 GET 与每轮提醒都不碰 PowerShell。
 * 写不进去（文件被占 / 没权限）只记日志：本次仍按探测结果返回，下一次再探测一次就是了。
 */
async function probeIdentityState(cfgName) {
	// 非 Windows：不探测、不写缓存（`notifyIdentityProbe` 自己也会短路，这里再拦一次是为了
	// **不落文件** —— 在 macOS 上每轮提醒往 Application Support 写一份永远为 enabled:false 的
	// identity.json 没有意义，只是垃圾）。
	if (process.platform !== "win32") return identityStateOf({ exists: false, aumid: null, error: null }, cfgName);
	const state = identityStateOf(await notifyIdentityProbe(), cfgName);
	try {
		writeIdentityState(state);
	} catch (err) {
		logRemind("写身份缓存失败（本次仍按探测结果）：" + String((err && err.message) || err));
	}
	return state;
}

/** 同一时刻只允许一次后台刷新：多个 GET / 提醒轮次撞在一起时不该起多个 PowerShell。 */
let identityRefreshRunning = false;

/**
 * 后台探测 / 刷新身份缓存：调用方**不等待它**（GET 立刻返回，按文件内容或保守值）。
 * 单飞（同一时刻只有一次在跑）+ 永不抛；探测完就写回（checkedAt 随之前进，否则下一个请求又会排一次）。
 * 三个入口共用它：GET 没有缓存（首次探测）/ GET 命中但 stale（刷新）/ 启动预热。
 * "用户手工删了开始菜单快捷方式"就是靠这里纠正的：本次请求仍回旧内容，下一次起生效。
 */
function refreshIdentityState(cfgName) {
	// 身份只有 Windows 有：其它平台连排程都不排（否则 setTimeout 里那次探测会白跑一趟、
	// 还会试着写 identity.json）。
	if (process.platform !== "win32") return;
	if (identityRefreshRunning) return;
	identityRefreshRunning = true;
	// ⚠️ 必须**下一拍**再真跑，不能在这个调用栈里直接跑：
	//    `notifyIdentityProbe` 的同步前缀是一次 readdirSync 扫开始菜单顶层（实测 80~120ms；杀软在场时更久），
	//    而它发生在第一个 await **之前** ⇒ 直接在 GET / apply 的栈里调它，等于把"后台探测"又变成同步开销
	//    （探针实测：GET 从 0.5ms 变成 81ms、apply 从 0.2ms 变成 115ms）。setTimeout(0) 之后两处都回到毫秒级。
	//    单飞标记在**排程时**就置上：这样连打多个 GET 也只会排一个定时器、起一次 PowerShell。
	setTimeout(() => {
		void (async () => {
			try {
				const next = identityStateOf(await notifyIdentityProbe(), cfgName);
				const prev = readIdentityState();
				writeIdentityState(next);
				if (prev && prev.state.enabled !== next.enabled) {
					logRemind("通知身份：后台探测纠正了缓存（" + (prev.state.enabled ? "已启用 → 未启用" : "未启用 → 已启用") + "）");
				}
			} catch (err) {
				logRemind("后台刷新身份缓存失败（保留旧文件）：" + String((err && err.message) || err));
			} finally {
				identityRefreshRunning = false;
			}
		})();
	}, 0);
}

/**
 * **启动预热**（`apply()` 里 `void` 调用，不 await）：`identity.json` 不存在或已 stale ⇒
 * 立刻排一次后台探测并写回，这样用户**第一次**打开设置页时缓存大概率已就绪 ⇒ 直接走毫秒路径，
 * 不会先看到一次保守值（"PowerShell（默认）"）再跳成「二游日历」。
 *
 * 为什么不 await / 为什么整段 try/catch：预热只是锦上添花，**绝不能拖慢或拖垮插件加载**。
 * 宿主刚启动时 PowerShell 可能还没就绪 ⇒ 探测失败只记日志（refreshIdentityState 内部已吞异常），
 * 之后 GET 的兜底后台探测（没有缓存 ⇒ 立刻回保守值 + void 探测）会再试一次。
 *
 * @returns {boolean} 是否真的排了一次预热（false = 缓存新鲜 / 排的时候出错了）—— 只为可观测性。
 */
function warmIdentityState(cfgName) {
	try {
		// 非 Windows 没有"通知身份"这回事（没有开始菜单 / AUMID）：不预热、不落 identity.json。
		if (process.platform !== "win32") return false;
		const cached = readIdentityState();
		if (cached && !cached.stale) return false;   // 新鲜缓存：什么都不用做
		refreshIdentityState(cfgName);
		return true;
	} catch (err) {
		logRemind("启动预热身份缓存失败（不影响插件加载，之后 GET 会兜底再探）：" + String((err && err.message) || err));
		return false;
	}
}

/**
 * 通知身份路由：`GET/POST /api/gacha-calendar-notify-identity`（鉴权口径与快照路由一致：
 * 只服务本机、拒绝 cross-site）。
 *  - `name` = 设置项 `notifyName` 清洗后的应用名（POST 带 `name` 时以 body 为准，
 *    这样设置页改完名字可以立刻按新名字重建，不必等宿主重载把配置投影过来）；
 *  - GET：`{ enabled, name, aumid, shortcutPath, iconPath, supported }` —— **先读 identity.json（毫秒级）**；
 *    ⓪ 非 Windows ⇒ 立刻回 `{ enabled:false, …, shortcutPath:"", iconPath:"", supported:false }`
 *       （不适用，不是"未启用"；**不探测、不写 identity.json**）；
 *    ① 命中 ⇒ 立刻返回（文件超过 24h 或缓存说启用而快捷方式已被手工删掉时，**本次仍回文件内容**、
 *       只在后台补探一次纠正）；
 *    ② 没有文件 / 字段不全 / 读坏 ⇒ **也立刻返回**保守值 `identityFallbackBodyOf(cfgName)`
 *       （`{ enabled:false, name:<配置名>, aumid, shortcutPath:"" }`），同时 `void` 后台探测一次并写回
 *       ⇒ **GET 永远不会等 PowerShell**，下一次 GET 就能拿到准确值。
 *    enabled 由记录里「快捷方式存在且 AUMID 正确」判定（remindIdentityOf）；**name 优先取记录里的
 *    快捷方式名**（改名重建失败时配置名与真实文件不一致，界面必须显示真实生效的那个），没有才用配置名；
 *  - POST `{ enabled: true|false, name? }`：true 建开始菜单快捷方式（改名 = 先按 AUMID 删旧的、
 *    再按新名字建）、false 按 AUMID 删掉它；返回 `{ ok: true, enabled, name, shortcutPath, aumid }`
 *    或 `{ ok: false, error }`。
 * 失败**不做异常抛出**：原因（无权限 / C# 编译失败 / 非 Windows / 名字被占 …）原样放进 JSON，
 * 由设置页一行小字显示。
 * `ctx` / `fallbackConfig` 由注册处（apply 的闭包）传进来 —— 这条路由要读配置，而 webServer
 * 只给 handler(req, res) 两个参数。
 */
async function notifyIdentityHandler(req, res, ctx, fallbackConfig) {
	if (!isLoopback(req)) { sendJson(res, 403, { error: "loopback-only" }); return; }
	if (String(req.headers?.["sec-fetch-site"] || "") === "cross-site") {
		sendJson(res, 403, { error: "cross-site-not-allowed" });
		return;
	}
	const cfgName = notifyNameOf(configValueOf(liveConfigOf(ctx, fallbackConfig), "notifyName"));
	if (req.method === "GET" || req.method === "HEAD") {
		// ⓪ 非 Windows：**整块功能不适用**，直接回"不支持"的结构化结果（不探测、不落文件、
		//    不给一条在 macOS 上根本不存在的快捷方式路径）。设置页据此把按钮灰掉并显示「仅 Windows」。
		if (process.platform !== "win32") {
			sendJson(res, 200, identityUnsupportedBodyOf(cfgName));
			return;
		}
		// ① 先读 identity.json（毫秒级，绝不起 PowerShell）。命中就立刻回 —— 这是设置页 /
		//    每轮提醒的正常路径：打开设置页不该为了一次探测卡 ~1 秒。
		const cached = readIdentityState();
		if (cached) {
			// ② 过期 / 缓存说启用但快捷方式已被手工删掉 ⇒ 只**排一次后台刷新**（单飞、不阻塞调用方），
			//    本次仍回文件内容 —— "先到先得，纠正交给后台那一次探测"。
			if (cached.stale) void refreshIdentityState(cfgName);
			sendJson(res, 200, identityBodyOf(cached.state, cfgName));
			return;
		}
		// ③ 没有缓存（从没启用过身份的用户根本没有 identity.json）：**也立刻返回**，绝不在这里等探测。
		//    先回保守值（未启用 + 配置名 + 空路径），同时 `void` 后台探测一次并写回文件
		//    （单飞、永不抛）⇒ 下一次 GET（前端下次读 / 点「发送测试通知」）就是准确值、毫秒级。
		//    ⚠️ 这条分支里**不允许出现任何 `await probe…`**（一旦 await，GET 又回到 0.87 秒；见测试 ⑯）。
		void refreshIdentityState(cfgName);
		sendJson(res, 200, identityFallbackBodyOf(cfgName));
		return;
	}
	if (req.method !== "POST") { sendJson(res, 405, { error: "method-not-allowed" }); return; }
	const body = await readRequestBody(req, NOTIFY_MAX_BODY_CHARS);
	if (body === null) { sendJson(res, 413, { error: "payload-too-large" }); return; }
	let parsed;
	try { parsed = JSON.parse(body); } catch { sendJson(res, 400, { error: "invalid-json" }); return; }
	// 只认布尔：`"true"` / 1 / 缺失都拒绝（脏值不能被当成"启用"而悄悄改用户开始菜单）。
	if (!parsed || typeof parsed.enabled !== "boolean") {
		sendJson(res, 400, { error: "enabled-must-be-boolean" });
		return;
	}
	// 名字：body 里有就用 body 的（设置页改完名字立刻重建），否则用配置里的。
	const name = notifyNameOf(typeof parsed.name === "string" ? parsed.name : cfgName);
	if (process.platform !== "win32") {
		sendJson(res, 200, { ok: false, error: "windows-only" });
		return;
	}
	const r = parsed.enabled
		? await runNotifyPowerShell(notifyIdentityEnableScript(name))
		: await runNotifyPowerShell(notifyIdentityDisableScript());
	if (r.ok !== true) {
		sendJson(res, 200, { ok: false, error: String(r.error || "shortcut-failed") });
		return;
	}
	// 以"再探一次"为唯一真相：建了但 AUMID 没写进去 ⇒ enabled 仍为 false（设置页会如实显示）。
	// 这次探测的结果**落盘**（identity.json 的另一个写点：POST 成功之后）⇒ 之后 GET / 每轮提醒
	// 都走毫秒路径，不必再为同一个状态付一次 ~1 秒的 PowerShell。
	const state = await probeIdentityState(name);
	sendJson(res, 200, { ok: true, enabled: state.enabled, name, shortcutPath: notifyShortcutPath(name), aumid: NOTIFY_AUMID, supported: true });
}

/**
 * 生成这一条通知的 PowerShell 脚本（自包含：标题/正文都是脚本里的字面量）。
 *
 * 为什么生成脚本 + `-EncodedCommand`，而不是「随插件带一个 .ps1 文件、用 -File 调」：
 *   ① 不用管发布包该带哪些文件（package.json 的 files 少一项就整个功能静默失效）；
 *   ② 中文标题里出现 `'` / `"` / `&` / `$` 时**不经过命令行参数**，也就不存在 argv 引号转义那类
 *      "本机跑得好、别人机器上不弹"的坑（execFile 传引号给 PowerShell 的规则是出了名的脆）；
 *   ③ 不在用户机器上落一个会被执行的 .ps1（"写脚本再执行"是杀软最敏感的模式之一）。
 *   `-EncodedCommand` 只是把脚本文本安全地送进去（UTF-16LE → base64），不是混淆：脚本就在这个函数里。
 *
 * `appName` = 设置项 `notifyName`（应用名）：正文最后那行 attribution（署名）用的就是它，
 * 与横幅顶部的应用名（由 AUMID 决定）对齐；清洗与默认值统一走 core 的 notifyNameOf。
 */
function toastScriptOf(title, lines, aumid, appName) {
	const bodyLines = (Array.isArray(lines) ? lines : []).filter((line) => typeof line === "string" && line !== "");
	const app = notifyNameOf(appName);
	return [
		"$ErrorActionPreference = 'Stop'",
		// 进度流必须关掉：stderr 被重定向时 Windows PowerShell 会把进度记录序列化成 CLIXML 写进 stderr
		// （实测第一句就是「正在准备首次使用模块」），日志里会多出几百字节 XML，看着像出错。
		"$ProgressPreference = 'SilentlyContinue'",
		// 让 Node 侧拿到的 stdout/stderr 是 UTF-8（否则 Windows PowerShell 按 OEM 代码页写管道，中文乱码）
		"try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }",
		"$Title = " + psQuote(title),
		"$BodyLines = " + psArray(bodyLines),
		"$AppName = " + psQuote(app),
		// 应用身份由调用方决定：已启用「二游日历」⇒ 宿主传 NOTIFY_AUMID；否则回退 PowerShell 自带的那个。
		"$Aumid = " + psQuote(aumid || POWERSHELL_AUMID),
		"function Stop-Toast([string]$Message, [int]$Code) { try { [Console]::Error.WriteLine('toast: ' + $Message) } catch { }; exit $Code }",
		// ── 1) 载入 WinRT 投影（Win10/11 自带；无桌面会话 / 通知服务不可用会在这就抛）──
		"try {",
		"\t[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]",
		"\t[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]",
		"\t[void][Windows.UI.Notifications.ToastNotification, Windows.UI.Notifications, ContentType = WindowsRuntime]",
		"} catch { Stop-Toast ('winrt-unavailable: ' + $_.Exception.Message) 1 }",
		// ── 2) 组装 toast XML（一律先转义：卡池/活动名里出现 & < > " 一点都不罕见）──
		"$Esc = { param($s) [System.Security.SecurityElement]::Escape([string]$s) }",
		"$Texts = '<text>' + (& $Esc $Title) + '</text>'",
		"foreach ($line in $BodyLines) { $Texts += '<text>' + (& $Esc $line) + '</text>' }",
		"$Texts += '<text placement=\"attribution\">' + (& $Esc $AppName) + '</text>'",
		"$Xml = '<toast activationType=\"foreground\"><visual><binding template=\"ToastGeneric\">' + $Texts + '</binding></visual></toast>'",
		"$Doc = New-Object Windows.Data.Xml.Dom.XmlDocument",
		"try { $Doc.LoadXml($Xml) } catch { Stop-Toast ('bad-xml: ' + $_.Exception.Message) 1 }",
		"try { $Toast = New-Object Windows.UI.Notifications.ToastNotification $Doc } catch { Stop-Toast ('new-toast: ' + $_.Exception.Message) 1 }",
		// ── 3) 送达：用调用方选的 AUMID（已启用「二游日历」/ 回退 PowerShell）；个别有包标识的宿主
		//      反而不认外部 AUMID → 空参兜底（空参 = 当前进程身份，仍然能弹）──
		"try { [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($Aumid).Show($Toast) }",
		"catch {",
		"\ttry { [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier().Show($Toast) }",
		"\tcatch { Stop-Toast ('show: ' + $_.Exception.Message) 2 }",
		"}",
		// Show() 不抛 ≠ 用户一定看见：专注助手 / 勿扰 / 通知总开关关掉时系统照收不误但静默吞掉。
		"Write-Output ('ok: ' + $AppName + ' / ' + $Title)",
		"exit 0",
		""
	].join("\n");
}

/**
 * PowerShell 的输出会带两种垃圾：进度记录被序列化成 CLIXML（stderr）、以及末尾多余空行。
 * 日志只留**一句人话**：剥掉 CLIXML 块、压掉换行、截断到 400 字。
 */
function tidyPowerShellText(value) {
	let text = String(value === void 0 || value === null ? "" : value);
	text = text.replace(/#<\s*CLIXML[\s\S]*$/i, "").replace(/\s+/g, " ").trim();
	return text.length > 400 ? text.slice(0, 400) + "…" : text;
}

/**
 * 弹一条系统通知（Windows：WinRT toast）。**永不 reject**：失败信息原样交回，由调用方记日志 / 重试。
 * @returns {Promise<{ ok: boolean, code: number, detail: string }>}
 */
function sendToastScript(script) {
	const exe = powershellPath();
	if (!exe) return Promise.resolve({ ok: false, code: 0, detail: "当前平台不是 Windows（WinRT toast 只有 Windows 有）" });
	return new Promise((resolve) => {
		const encoded = Buffer.from(script, "utf16le").toString("base64");
		execFile(
			exe,
			["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", encoded],
			{ windowsHide: true, timeout: 30000 },
			(err, stdout, stderr) => {
				const out = tidyPowerShellText(stdout);
				const errText = tidyPowerShellText(stderr);
				resolve({
					ok: !err,
					code: err && typeof err.code === "number" ? err.code : err ? 1 : 0,
					detail: errText || out || (err ? String(err.message || "") : "")
				});
			}
		);
	});
}

/** osascript 的绝对路径（macOS 10.x 起自带，不需要安装任何东西）。 */
const OSASCRIPT_PATH = "/usr/bin/osascript";

/**
 * 送一条 **macOS 系统通知**：`osascript -e 'display notification …'`（原生、零额外依赖）。
 * 与 Windows 那条同一套契约：**永不 reject**，失败折成 `{ ok:false, code, detail }`，
 * 由调用方记日志 / 下一轮重试 —— 通知发不出去绝不能变成未捕获异常。
 * 已知边界（与 Windows 的专注助手同类）：系统设置里关掉「脚本编辑器 / DSH 的通知」或开了勿扰时，
 * osascript 仍回 0，但横幅可能不显示；这里无法也不该去探测系统通知权限。
 * @returns {Promise<{ ok: boolean, code: number, detail: string }>}
 */
function sendOsascriptToast(title, lines, appName) {
	if (process.platform !== "darwin") {
		return Promise.resolve({ ok: false, code: 0, detail: "当前平台不是 macOS（osascript 通知只有 macOS 有）" });
	}
	// 脚本由 core 的纯函数生成（AppleScript 字面量转义在那一处，有单测），这里只负责执行。
	const script = remindAppleScriptOf(title, lines, appName);
	return new Promise((resolve) => {
		execFile(OSASCRIPT_PATH, ["-e", script], { timeout: 15000 }, (err, stdout, stderr) => {
			const out = tidyPowerShellText(stdout);
			const errText = tidyPowerShellText(stderr);
			resolve({
				ok: !err,
				code: err && typeof err.code === "number" ? err.code : err ? 1 : 0,
				detail: errText || out || (err ? String(err.message || "") : "")
			});
		});
	});
}

/**
 * 送达一条通知 —— **平台分发的唯一出口**（真实提醒与设置页「发送测试通知」都走它）：
 *   win32  → WinRT toast（内联 PowerShell 5.1 + AUMID / 通知身份）
 *   darwin → 系统通知（osascript `display notification`，零额外依赖）
 *   其它   → `notifyChannelOf === NONE`：**明确降级**，返回结构化失败（不抛）；
 *            真实提醒那一轮会在调用前就短路（见 runRemindRound 的 NONE 分支），所以这里只服务
 *            测试通知按钮 / 将来直接调用它的入口。
 * 返回形状与 sendToastScript 一致：`{ ok, code, detail }`。
 */
async function deliverToast(title, lines, target) {
	const channel = notifyChannelOf(process.platform);
	if (channel === NOTIFY_CHANNEL_WINRT) return sendToastScript(toastScriptOf(title, lines, target.aumid, target.name));
	if (channel === NOTIFY_CHANNEL_OSASCRIPT) return sendOsascriptToast(title, lines, target.name);
	return {
		ok: false,
		code: 0,
		detail: "当前平台（" + process.platform + "）没有可用的系统通知通道（Windows 用 WinRT toast，macOS 用 osascript；Linux 暂不支持）"
	};
}

/**
 * 回退发送者的**平台文案**（测试通知正文第一行）。与横幅顶部真实显示的应用名对齐：
 * Windows 未启用身份时顶部就是「Windows PowerShell」；macOS 是系统通知，没有 PowerShell 这回事。
 */
function fallbackSenderLabel() {
	const channel = notifyChannelOf(process.platform);
	if (channel === NOTIFY_CHANNEL_WINRT) return "Windows PowerShell";
	if (channel === NOTIFY_CHANNEL_OSASCRIPT) return "macOS 系统通知";
	return "系统通知";
}

/**
 * 当前通知该用哪个 AUMID + 哪个应用名 —— **身份选择的唯一出口**。
 * 真实提醒（runRemindRound）与设置页的「发送测试通知」都调它：判定仍然只有一处
 * （`remindIdentityOf` 吃 `identityProbeOfState` 的"探测结果"形状），不另写第二套。
 * 2026-10-28 起身份状态**先读 identity.json**（毫秒级）：缓存命中就直接用，没有 / 读坏才探测一次并写回，
 * 过期 / 快捷方式被删则只在后台补探 ⇒ 提醒轮次从"每轮 ~1 秒"降到毫秒级。
 * 已启用「二游日历」⇒ 用 NOTIFY_AUMID；未启用 / 非 Windows / 探测失败 ⇒ 回退系统默认的身份
 * （Windows = PowerShell 自带 AUMID；macOS 上 AUMID 根本不参与，osascript 通知由系统决定展示）
 * —— 身份问题绝不能让通知发不出去。`name` 已过 notifyNameOf（默认「二游日历」），
 * 调用方拿它去拼 toast 的署名行与测试通知的发送者行。
 * @returns {Promise<{ enabled: boolean, aumid: string, identity: "app"|"powershell", name: string }>}
 */
async function notifyToastTargetOf(name) {
	const appName = notifyNameOf(name);
	const cached = readIdentityState();
	let state;
	if (cached) {
		// 缓存命中：这一轮就用文件里的（至少是上一次探测的真相），过期只排后台刷新、不阻塞送达。
		if (cached.stale) refreshIdentityState(appName);
		state = cached.state;
	} else {
		// 慢路径（首次 / 文件被删 / 读坏）：探测一次并写回，之后每轮都是毫秒级。
		state = await probeIdentityState(appName);
	}
	const identity = remindIdentityOf(identityProbeOfState(state), NOTIFY_AUMID);
	const enabled = identity.enabled === true;
	return {
		enabled,
		aumid: enabled ? NOTIFY_AUMID : POWERSHELL_AUMID,
		identity: enabled ? "app" : "powershell",
		// 未启用时署名固定默认名：自定义名字只在身份启用后生效（否则改个名字就会影响还没启用的通知）
		name: enabled ? appName : notifyNameOf("")
	};
}

/**
 * 测试通知路由：`POST /api/gacha-calendar-notify-test`（鉴权口径与通知身份路由一致：
 * 只服务本机、拒绝 cross-site）。
 * 只做一件事：按当前身份发一条测试通知（正文由 core 的 remindTestToastOf 生成）。
 * **不写状态文件、不动提醒去重状态** ⇒ 点多少次都不影响下一轮真实提醒该不该发。
 * 返回 `{ ok: true, aumid, identity, name, detail }` 或 `{ ok: false, error }`；
 * 失败原因（本平台没有通知通道 / PowerShell 或 osascript 的输出）原样交给设置页那一行小字。
 * 应用名同样取自设置项 `notifyName`（`ctx` / `fallbackConfig` 由注册处传进来，理由见
 * notifyIdentityHandler）。
 */
async function notifyTestHandler(req, res, ctx, fallbackConfig) {
	if (!isLoopback(req)) { sendJson(res, 403, { error: "loopback-only" }); return; }
	if (String(req.headers?.["sec-fetch-site"] || "") === "cross-site") {
		sendJson(res, 403, { error: "cross-site-not-allowed" });
		return;
	}
	if (req.method !== "POST") { sendJson(res, 405, { error: "method-not-allowed" }); return; }
	// 平台闸门：Windows（WinRT toast）与 macOS（osascript）都有通道；其它平台**明确不支持**
	// ——返回结构化错误码（设置页翻成「当前平台不支持系统通知」），不抛异常。
	if (notifyChannelOf(process.platform) === NOTIFY_CHANNEL_NONE) {
		sendJson(res, 200, { ok: false, error: "notify-unsupported" });
		return;
	}
	const appName = configValueOf(liveConfigOf(ctx, fallbackConfig), "notifyName");
	const target = await notifyToastTargetOf(appName);
	// 第四参数 = 回退发送者的平台文案（macOS 上横幅顶部不是 PowerShell，不能写「Windows PowerShell」）
	const { title, lines } = remindTestToastOf(Date.now(), target.identity, target.name, fallbackSenderLabel());
	const sent = await deliverToast(title, lines, target);
	if (!sent.ok) {
		sendJson(res, 200, { ok: false, error: String(sent.detail || "send-failed") });
		return;
	}
	sendJson(res, 200, { ok: true, aumid: target.aumid, identity: target.identity, name: target.name, detail: String(sent.detail || "") });
}

/** 自定义条目（设置里的 JSON 数组）自己填的 tz → { id: tz }；解析失败就当没有。 */
function customTzByIdOf(customEntries) {
	const out = {};
	if (typeof customEntries !== "string" || customEntries.trim() === "") return out;
	let list;
	try {
		list = JSON.parse(customEntries);
	} catch {
		return out;
	}
	if (!Array.isArray(list)) return out;
	for (const entry of list) {
		if (entry && typeof entry.id === "string" && typeof entry.tz === "string" && entry.tz.trim() !== "") {
			out[entry.id] = entry.tz.trim();
		}
	}
	return out;
}

/**
 * 自定义条目（设置里的 JSON 数组）的条目 id 列表 —— 只给「提醒」迁移用：
 * 「全部条目 id」= 内置（REMIND_TZ_BY_ID 的键）+ 这些，缺一不可。
 * 解析失败 / 形状不对 ⇒ 空数组（最坏只是那几个自定义条目没进取消列表 = 保持勾选，不会漏提醒）。
 */
function customEntryIdsOf(customEntries) {
	const out = [];
	if (typeof customEntries !== "string" || customEntries.trim() === "") return out;
	let list;
	try {
		list = JSON.parse(customEntries);
	} catch {
		return out;
	}
	if (!Array.isArray(list)) return out;
	for (const entry of list) {
		if (entry && typeof entry.id === "string" && entry.id !== "" && !out.includes(entry.id)) out.push(entry.id);
	}
	return out;
}

/**
 * 取当前配置：设置页写入会经 loader 让本插件整体重载（apply 重新跑），所以闭包里的 config 是
 * "这一次加载"的快照；重载进行中 `ctx.fiber.config` 可能已换成新的，两个都试一下。
 */
function liveConfigOf(ctx, fallback) {
	try {
		const live = ctx && ctx.fiber ? ctx.fiber.config : null;
		if (live && typeof live === "object") return live;
	} catch { /* ignore */ }
	return fallback && typeof fallback === "object" ? fallback : {};
}

/**
 * volatile 字段的协议符号（@deepseek-ai/cosmokit 的 `Symbol.for("cosmokit.volatile.write")`；
 * 用 Symbol.for 取 ⇒ 插件与宿主各自加载的那份实现也能互认）。
 */
const VOLATILE_WRITE = Symbol.for("cosmokit.volatile.write");

/**
 * 读一个配置字段的**裸值**。
 * ⚠️ 这是宿主读配置最容易踩的坑：本插件的设置字段全都标了 `.volatile()`，而 DSH 交给 apply 的
 * `config.xxx` 不是裸值，而是 `{ get(), [Symbol.for("cosmokit.volatile.write")] }` 这样的**引用对象**
 * （见 @deepseek-ai/dsh-settings 的 plainConfig / volatileForm）。直接 `cfg.remindOn === false` 永远是
 * false、`typeof cfg.lastData === "string"` 永远是 false —— 而且**不报错**，表现就是"提醒永远不发"。
 * 所以这里统一解包；不是引用对象（老版本 / 探针 / 纯对象）就原样返回。
 */
function configValueOf(cfg, key) {
	const raw = cfg && typeof cfg === "object" ? cfg[key] : void 0;
	if (raw && typeof raw === "object" && typeof raw.get === "function" && VOLATILE_WRITE in raw) {
		try {
			return raw.get();
		} catch {
			return void 0;
		}
	}
	return raw;
}

/** 上一轮还在弹通知（每次 powershell 启动要几百毫秒）→ 这一轮直接跳过，别叠着跑。 */
let remindRoundRunning = false;

/** 跑一轮（读配置 → 判定 → 送达 → 落状态）。所有异常都在这里吞掉并记日志：提醒坏了不能拖垮宿主。 */
async function runRemindRound(ctx, fallbackConfig, reason) {
	if (remindRoundRunning) return;
	remindRoundRunning = true;
	try {
		const cfg = liveConfigOf(ctx, fallbackConfig);
		// 逐字段解包 volatile 引用（见 configValueOf：不解包的话下面每个判断都会静默失效）
		const plain = {
			remindOn: configValueOf(cfg, "remindOn"),
			remindEndNodes: configValueOf(cfg, "remindEndNodes"),
			// 逐条目**取消列表**（string[]）：列表里的条目**不提醒**；出厂 `[]` = 全部勾选。
			// 脏值兜底在 core 的 remindOffGamesOf 里（非数组 ⇒ 出厂 [] = 谁都没取消，数组里的非法元素忽略）。
			remindOffGames: configValueOf(cfg, "remindOffGames"),
			// 「展示」两态列表（hidden = 用户明确关掉 / shown = 用户明确打开，覆盖出厂 defaultHidden）：
			// **展示是提醒的上位** —— 送达侧要把它们一起交给 remindAllowedTickOf（见 core 的
			// remindEntryShownOf，与面板 isEntryHidden 同一套规则）。
			hidden: configValueOf(cfg, "hidden"),
			shown: configValueOf(cfg, "shown"),
			// 应用名（默认「二游日历」）：通知署名行 / 快捷方式名字都用它，清洗在 notifyNameOf。
			notifyName: configValueOf(cfg, "notifyName"),
			lastData: configValueOf(cfg, "lastData"),
			customEntries: configValueOf(cfg, "customEntries")
		};
		if (!remindOnOf(plain.remindOn)) return;   // 关掉：不读数据、不算、不打扰
		const raw = typeof plain.lastData === "string" ? plain.lastData.trim() : "";
		if (!raw) return;                        // 还没抓到过数据（首次安装 / 缓存被清）
		let games;
		try {
			games = JSON.parse(raw);
		} catch {
			logRemind("跳过：lastData 不是合法 JSON");
			return;
		}
		if (!games || typeof games !== "object" || Array.isArray(games)) return;
		const now = Date.now();
		const items = remindItemsOf(games, now, customTzByIdOf(plain.customEntries));
		// 取消列表：**先归一**（配置读坏 ⇒ 出厂 `[]`，见 core 的 remindOffGamesOf）再交给
		// remindAllowedTickOf —— 它在**判定节点之前**过滤条目，并把状态里不属于"生效提醒"的键一并清掉
		// （没展示 / 被取消的条目「不提醒」且「不在状态里留痕」，所以后来勾上时下一轮照常会响）。
		const remindOffGames = remindOffGamesOf(plain.remindOffGames, REMIND_OFF_GAMES_DEFAULT);
		const stateFile = remindStatePath();
		const firstRun = !existsSync(stateFile);
		const statePrev = readRemindState(stateFile);
		// 第 6 参 = 「展示」两态列表：**展示是提醒的上位**（展示关 ⇒ 这一条不参与送达，
		// 与取消列表无关；口径见 core 的 remindEntryShownOf，与面板 isEntryHidden 同一套规则）。
		const { toNotify, stateNext, skipped } = remindAllowedTickOf(
			now, items, remindConfigOf(plain), statePrev, remindOffGames,
			{ hidden: plain.hidden, shown: plain.shown }
		);
		// 每一条 round 日志都带这个数：排查"为什么没提醒"时先看它
		// （0 = 全都放行，非 0 = 被「没展示」或「手动取消」拦下）。
		const skipNote = "，未展示或已取消提醒跳过 " + skipped + " 条";
		// 首次运行（还没有状态文件）：只把当前已到档的位置记下来当基线，**不发任何通知**。
		// 否则刚装好就会把积压的所有档位一次性弹出来（用户 2026-10-27 定：不补发首次积压）。
		if (firstRun) {
			writeRemindState(stateFile, stateNext);
			logRemind("round(" + reason + ")：首次运行，建立基线（跳过 " + toNotify.length + " 条已到档条目" + skipNote + "）");
			return;
		}
		if (!toNotify.length) {
			// 过期键被清掉时才落盘（没变化就别每 30 分钟重写一次文件）
			if (JSON.stringify(statePrev) !== JSON.stringify(stateNext)) writeRemindState(stateFile, stateNext);
			logRemind("round(" + reason + ")：条目 " + items.length + skipNote + "，本轮无需提醒（状态保留 " + Object.keys(stateNext).length + " 条）");
			return;
		}
		logRemind(
			"round(" + reason + ")：条目 " + items.length + skipNote + "，本轮提醒 " + toNotify.length + " 条 → "
			+ toNotify.map((notify) => notify.key).join(", ")
		);
		// 平台闸门（送达前）：Linux 等没有通知通道的平台**明确降级**——只记一条日志、按"已发"落状态，
		// 不进入逐条发送。为什么不是"发送失败 ⇒ 下一轮重试"：那会变成每 30 分钟一轮、永远失败、
		// 把 remind.log 刷成同一句，而这一轮本来就不可能成功。
		if (notifyChannelOf(process.platform) === NOTIFY_CHANNEL_NONE) {
			writeRemindState(stateFile, stateNext);
			logRemind(
				"跳过送达：本平台（" + process.platform + "）没有系统通知通道，本轮 " + toNotify.length
				+ " 条提醒只记日志、不发送（状态按已发落盘，避免每轮重试刷日志）"
			);
			return;
		}
		// 通知身份：**每轮只判定一次**（身份状态读 identity.json，毫秒级；只有没缓存时才探测一次）。
		// 身份选择收敛在 notifyToastTargetOf 一处（与设置页「发送测试通知」共用同一个出口），
		// 探测本身永不抛，回退是兜底路径 ⇒ 身份问题绝不能让提醒发不出去。
		// 非 Windows 上它恒为"未启用"（读缓存直接短路，不探测、不落 identity.json）。
		const target = await notifyToastTargetOf(plain.notifyName);
		logRemind("通知身份：" + (target.enabled ? target.name + "（AUMID " + NOTIFY_AUMID + "）" : "系统默认（未启用自定义身份）"));
		const failed = [];
		for (const notify of toNotify) {
			const { title, lines } = remindToastOf(notify, now, target.name);
			const res = await deliverToast(title, lines, target);
			logRemind((res.ok ? "送达成功：" : "送达失败（下一轮重试）：") + title + " ｜ " + (res.detail || "(无输出)"));
			if (!res.ok) failed.push(notify.key);
		}
		// 失败的档位**不记已发**：下一轮会重新算出同一个最紧急档，直到成功或 T 过作废。
		for (const key of failed) {
			if (statePrev[key]) stateNext[key] = { fired: [...statePrev[key].fired] };
			else delete stateNext[key];
		}
		writeRemindState(stateFile, stateNext);
	} catch (err) {
		logRemind("本轮异常（不影响下一轮）：" + String((err && err.stack) || err));
	} finally {
		remindRoundRunning = false;
	}
}

/**
 * 注册定时器。
 * 为什么用 `ctx.effect` + 原生 setInterval，而不是 `ctx.setInterval`（cordis-plugin-timer）：
 *   后者要先有 `timer` 服务才存在，而本插件的 inject 只有 webServer —— 为了一条 30 分钟的定时器
 *   多要一个注入依赖，会让"没装 timer 插件的宿主上提醒直接不工作"，不划算。
 *   `ctx.effect` 是 cordis 核心能力：插件卸载 / 改设置触发的重载都会跑到 disposer ⇒ 定时器一定被清掉
 *   （漏清 = 每次改设置就多一个看不见的定时器叠着跑，越用越多次弹窗）。
 */
function registerRemindTimer(ctx, config) {
	ctx.effect(() => {
		const first = setTimeout(() => {
			void runRemindRound(ctx, config, "启动");
		}, REMIND_STARTUP_DELAY_MS);
		const timer = setInterval(() => {
			void runRemindRound(ctx, config, "定时");
		}, REMIND_INTERVAL_MS);
		return () => {
			clearTimeout(first);
			clearInterval(timer);
		};
	}, "gacha-calendar: remind timer");
}
//#endregion

/**
 * Cordis configuration schema for this plugin's persisted settings.
 *
 * 每个字段都标 `.volatile()`：DSH 0.1.7 起设置文档**只投影 volatile 字段**
 * （见 @deepseek-ai/dsh-settings 的 volatileForm/projectForm），未标记的字段
 * 既不进表单、也不接受表单写入。本插件的持久化状态（含 lastData 缓存、
 * lastRefresh、排序、自定义条目）全都要经表单读写，所以必须整份标记。
 * 约束：volatile 字段必须是固定对象路径、外层不能再套 volatile —— 这里全平铺，满足。
 * 用户可见的设置页由 84-settings-page.js 以 settings.section 自带，配合
 * settings.configure({ auto: false }) 抑制自动生成页，故不会把 lastData 这类
 * 运行时状态暴露成输入框。
 */
const Config = z.object({
	autoRefresh: z.boolean().default(true).volatile(),
	// 刷新频率（分钟）：0 = 「启动时」（仅面板挂载时刷一次，运行期不排定时器，见 autoRefreshPlan）；
	// 其余为间隔分钟数。**出厂默认 = 0（启动时）**（2026-10-31 定，必须与 src/client/10-config.js
	// 的 DEFAULT_SETTINGS.refreshMinutes 一致）。老配置（含旧默认 1440 = 1 天）由
	// migrateRefreshOnce **无条件**迁到 0，迁移标记见下面的 refreshMigrated。
	refreshMinutes: z.number().min(0).max(60480).default(0).volatile(),
	// 刷新频率迁移的**一次性标记**（默认 false ⇒ 未迁移）。宿主 apply 里若它不是 true，就把
	// `refreshMinutes: 0` 与它**在同一笔里**写下去 —— **不看旧值**（用户自己选过的档位也会被改成
	// 「启动时」，2026-10-31 用户要求）。必须 .volatile()，否则写入被拒。
	refreshMigrated: z.boolean().default(false).volatile(),
	// 按钮轮播的总开关（默认开）。与下面的 tickerHours 是两个控件：一个管开不开、一个管范围。
	tickerOn: z.boolean().default(true).volatile(),
	// 按钮轮播的范围（小时）：有卡池/活动在 N 小时内结束或开始，侧栏按钮就轮播。
	// 判定是纯函数 dueKindOf（60-helpers.js），按钮轮播在 83-panel-shell.js 的 CalendarPanel 里。
	tickerHours: z.number().default(72).volatile(),
	// **侧栏按钮文字**（默认「二游日历」，2026-12-03 用户需求）：只改侧栏按钮那一行；
	// 面板标题 / 设置页标题 / 宿主槽位 label 仍用 SETTINGS_SECTION_LABEL。
	// 归一（空 / 控制字符 / 超长 16 码点 ⇒ 默认）在 core 的 buttonTitleOf（src/client/60-helpers.js）；
	// 默认值必须与 src/client/10-config.js 的 DEFAULT_SETTINGS.buttonTitle 一致
	// （三处齐的守卫见 test/cases-sidebar-custom.mjs）。必须 .volatile()，否则设置页写了不生效。
	buttonTitle: z.string().default("二游日历").volatile(),
	// **轮播格式模板**（2026-12-03 用户需求，晚间改为变量写法；2026-12-04 变量名改 CamelCase）：
	// 默认 "%Name% · %Status%"。模板里的 `%变量%`（%Name% / %Status% / %StatusFull% / %Game% /
	// %Side% / %Kind% / %Days% / %Hours% / %Mins% / %Remain% / %Date% / %Weekday% / %Month% /
	// %Day% / %Today% / %StartTime% / %EndTime% / %StartClock% / %EndClock%）由 core 的
	// tickerFormatVarsOf / tickerFormatApplyOf 展开（**变量名大小写不敏感**，老写法 %name% 仍可用），
	// 修饰符 `%Name%#8`（前 8 码点）/ `%Name%!`（去掉末尾括号与标点）。
	// 默认值必须与 src/client/10-config.js 的 DEFAULT_SETTINGS.tickerFormat 及 60-helpers.js 的
	// TICKER_FORMAT_DEFAULT 逐字一致（三处齐的守卫见 test/cases-sidebar-custom.mjs）。
	// 必须 .volatile()，否则设置页写了不生效。
	tickerFormat: z.string().default("%Name% · %Status%").volatile(),
	// **轮播文本正则替换 —— 高级（可选）**：JSON 字符串 `[{"find":"…","replace":"…"}]`，默认 "" = 不替换。
	// 正则作用于格式模板展开后的**整行**，解析/应用在 core 的 tickerRulesParseOf /
	// tickerRuleApplyOf（src/client/60-helpers.js）。默认值必须与 10-config.js 一致。必须 .volatile()。
	tickerRules: z.string().default("").volatile(),
	// 「到期提醒（送达）」的总开关 + 两套节点（**字符串**存，避开 array 值在设置表单里的兼容问题）。
	// 节点解析在 core 的 remindNodesOf（src/client/65-remind.js）：
	//   显式空串 ⇒ 空档（该方向不提醒，设置页把胶囊全点掉就是它）；键缺失 / 内容非法 ⇒ 回落默认。
	// 判定与文案在 core，实际送达在本文件的 registerRemindTimer（30 分钟一轮 + 系统通知）。
	// 设置页 = 总开关 +「结束提醒」一排胶囊（见 84-settings-page.js 的 remindChipRow）。
	// 开始提醒已停用：无配置键，判定侧 remindConfigOf 恒返回空档。
	remindOn: z.boolean().default(true).volatile(),
	remindEndNodes: z.string().default("72,24,6,2").volatile(),
	// 通知身份名（应用名）：默认「二游日历」。决定开始菜单快捷方式的文件名 / Description /
	// 注册表 DisplayName，以及 toast 正文的署名行。空 / 非法 ⇒ 回落默认（清洗在 core 的 notifyNameOf，
	// 默认值必须与 src/client/10-config.js 的 DEFAULT_SETTINGS.notifyName 一致，守卫见 cases-remind.mjs ⑭）。
	notifyName: z.string().default("二游日历").volatile(),
	// 「到期提醒（送达）」的逐条目**取消列表**（不属于轮播，2026-11-09 语义）。
	// 语义 = 黑名单：出厂 `[]` ⇒ **每个条目都默认勾选**；列表里只装用户手动取消的那几条。
	// **「展示」是提醒的上位**：展示关着的条目即使不在这个列表里也不会提醒（判定见 core 的
	// remindAllowedTickOf / remindEntryShownOf），所以这里不需要排除出厂隐藏的条目。
	// 那个列表只有**一处**（文件上方的 REMIND_OFF_GAMES_DEFAULT）—— schema 与脏值兜底共用它，
	// 必须与 src/client/10-config.js 的 DEFAULT_SETTINGS.remindOffGames 一致（守卫见 test/cases-ticker.mjs ④）。
	// `.slice()` 是刻意的：schema 的默认值会被多少个配置实例共享不好控制，别让谁改到常量本身。
	remindOffGames: z.array(z.string()).default(REMIND_OFF_GAMES_DEFAULT.slice()).volatile(),
	// 提醒白名单 → 取消列表 的**一次性迁移标记**（默认 false ⇒ 未迁移）。宿主 apply 里若它不是 true，
	// 就按旧配置里的 `remindGames`（白名单 id 数组）算出取消列表，与标记**同一笔**写下去
	// （见 migrateRemindOnce）。必须 .volatile()（设置文档只投影 volatile 字段），否则写入会被拒。
	remindMigrated: z.boolean().default(false).volatile(),
	// ⏳ 旧键（**只读**，2026-11-09 起语义被 remindOffGames 取代）：旧的「提醒」逐条目**白名单**。
	// 保留它在 schema 里**只为让 migrateRemindOnce 还能读到老配置的旧值** —— 不在这里声明，
	// schemastery 会把这个键过滤掉，迁移就永远拿不到白名单（= 老用户的勾选全部丢失）。
	// ⚠️ **刻意不给 default**：默认值会让"新装用户"看起来像"存过一份空白名单"（空白名单在旧语义里
	//    = 一个都不提醒 ⇒ 迁移会把全部条目写进取消列表，正好迁反）。缺省 ⇒ undefined ⇒ 只写标记。
	// 迁移窗口结束后连同 migrateRemindOnce 一起删（见那里的「删除方法」）。
	remindGames: z.array(z.string()).volatile(),
	// 实验特性：新「二游日历」面板视图。**默认开**（2026-10-28 用户定）。
	// 老用户存过 false 的由 migrateNewPanelOnce 一次性迁成 true（迁移标记见下）。
	newPanel: z.boolean().default(true).volatile(),
	// 新面板默认值迁移的**一次性标记**（默认 false ⇒ 未迁移）。宿主 apply 里若它不是 true，
	// 就把 newPanel 与它一起写成 true；之后用户自己在设置页关掉 newPanel 不会再被覆写。
	// 必须 .volatile()（设置文档只投影 volatile 字段），否则写入会被拒。
	newPanelMigrated: z.boolean().default(false).volatile(),
	// 设置页标题行 Star 指引的「已关闭」标记（默认 false = 显示）。用户点标题行右侧的 ✕ 后写 true，
	// 整块 Star 指引永久消失（持久化，重启也在）。必须 .volatile()，否则设置页写了不生效。
	// 读取口径见 core 的 starHintShownOf（src/client/60-helpers.js）：解包 volatile 引用后只有明确 true 才隐藏。
	starHintDismissed: z.boolean().default(false).volatile(),
	order: z.array(z.string()).default([]).volatile(),
	lastRefresh: z.number().default(0).volatile(),
	lastSource: z.string().default("builtin").volatile(),
	lastData: z.string().default("").volatile(),
	// 来源健康存档（`{ v, at, sources: { [id]: {…} } }` 的 JSON）：**由「立即检查」（selfCheck）
	// 逐源累积写回**，与面板刷新**彻底无关**（2026-10-28 用户决策：刷新只做数据轮转）。
	// 设置页的「来源健康」只读它（纯函数 sourceHealthOf，core 的 60-helpers.js）。
	// 必须 .volatile()（设置文档只投影 volatile 字段），否则引擎写入会被拒。
	// 与 lastData 刻意分开：健康是跨轮累积状态，混进 lastData 会污染渲染与对外 Result JSON。
	sourceHealth: z.string().default("").volatile(),
	// 最近一次「立即检查」的时间（毫秒；0 = 从未自检）：**每次自检都写**（sourceHealth 只在内容
	// 变化时写，所以它不能当"上次自检"）。设置页标题行据此显示「上次自检 X 前」/「从未自检」。
	// 必须 .volatile()，否则写入被拒 ⇒ 自检只留下一次被吞掉的失败（见 engine.healthSaveError()）。
	healthCheckedAt: z.number().default(0).volatile(),
	// 产出上面那份缓存的插件版本（空 = 首次安装 / 装了本功能之前的旧缓存）。
	// 更新插件后首次启动据此**强制**刷新一次（不看自动刷新开关），判定见 60-helpers.js 的 autoRefreshPlan
	lastVersion: z.string().default("").volatile(),
	hidden: z.array(z.string()).default([]).volatile(),
	// 用户**明确打开**过的条目 id —— 用来覆盖条目的出厂 `defaultHidden`（见 60-helpers.js isEntryHidden）
	shown: z.array(z.string()).default([]).volatile(),
	removed: z.array(z.string()).default([]).volatile(),
	customUrls: z.string().default("{}").volatile(),
	// 每游戏主题色覆盖：{ id: "#rrggbb" }（空 = 用出厂色 / 名字哈希）。设置页每游戏一个取色器写入。
	gameColors: z.string().default("{}").volatile(),
	customEventUrls: z.string().default("{}").volatile(),
	customEntries: z.string().default("[]").volatile()
});

/**
 * 三个一次性迁移共用的「配置条目 id」解析（2026-11-15，DSH 2.0.23-next 上机实测）。
 *
 * 背景：宿主 2.0.23-next 起，bundle 里的插件条目外面多包了一层 include 条目 ——
 * `loader.locate(ctx.fiber)` 返回的是 **include 节点 id**（`include:gacha-calendar`），
 * 而 `settings.update()` 只认「可配置的插件条目 id」（= 设置文档里的段名 `gacha-calendar`）。
 * 直接拿 locate 结果去写会抛 `No configurable plugin entry "include:gacha-calendar"`，
 * 三条迁移全部静默失败（日志三行 error、配置一个字节都没改）。
 *
 * 候选顺序：
 *   ① 去掉 `include:` 前缀（2.0.23-next 的形态）；
 *   ② locate 原样（0.1.x ~ 2.0.x 的形态，可配置条目 id 就是它）；
 *   ③ `settings.describe()` 里与它同名的段（宿主以后换了前缀规则时的兜底）。
 * 逐个试写，第一个成功的就是它；全失败才抛（调用方整段 try/catch，只记日志）。
 */
function configEntryIdCandidatesOf(ctx, settings) {
	const ids = [];
	const push = (value) => {
		if (typeof value === "string" && value !== "" && !ids.includes(value)) ids.push(value);
	};
	const loader = ctx && ctx.root ? ctx.root.loader : void 0;
	let located;
	try {
		located = loader && typeof loader.locate === "function" ? loader.locate(ctx.fiber) : void 0;
	} catch { located = void 0; }
	if (typeof located === "string" && located.startsWith("include:")) push(located.slice("include:".length));
	push(located);
	try {
		const rows = settings && typeof settings.describe === "function" ? settings.describe() : void 0;
		const base = typeof located === "string" ? located.replace(/^include:/, "") : "";
		if (Array.isArray(rows) && base !== "") {
			for (const row of rows) {
				const ns = row && row.ns;
				if (typeof ns === "string" && (ns === base || ns.endsWith(":" + base))) push(ns);
			}
		}
	} catch { /* describe 不可用：保持已有候选 */ }
	return ids;
}

/**
 * 按候选顺序试写，返回真正成功的条目 id；全失败则抛出（带每个候选的错误）。
 *
 * 2026-11-15 上机实测（DSH 2.0.23-next）：插件**热重载**时迁移是跑在 HMR 事务里的，
 * 此时写 settings 会被拒 —— `HMR transactions cannot be nested`。这不是"条目 id 不对"
 * （它恰好证明了 `gacha-calendar` 是可配置条目：条目查找已经过了，卡在事务嵌套），
 * 事务几百毫秒后就结束 ⇒ **对同一个 id 等一会儿重试**，不要换候选、也不要报失败。
 * 冷启动（不进 HMR 事务）时第一次就成功，退避分支不触发。
 */
const HMR_NESTED_RE = /HMR transactions cannot be nested/;

function delayOf(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

async function settingsUpdateFirstOf(settings, ids, patch) {
	const errors = [];
	for (const id of ids) {
		for (let attempt = 0; ; attempt += 1) {
			try {
				await settings.update(id, patch);
				return id;
			} catch (err) {
				const message = String((err && err.message) || err);
				if (HMR_NESTED_RE.test(message) && attempt < 3) {
					await delayOf(700 * (attempt + 1));
					continue;
				}
				errors.push(id + ": " + message);
				break;
			}
		}
	}
	throw new Error("settings.update 全部候选都失败：" + errors.join(" | "));
}

/**
 * ⏳ 待废弃的一次性迁移（目标移除：2026-11-30 之后）
 *
 * 为什么迟早能删：老配置被迁过一轮后，新装用户根本走不到这里；
 * 保留期只为覆盖"很久没启动过 DSH 的老用户"。
 * 删除方法：删掉本函数 + apply() 里对应的 `void migrateNewPanelOnce(...)` 调用 + 相关键（见下）
 *   + 相关测试（test/cases-health.mjs ⑨、test/cases-refresh.mjs ⑭ 里的引用）。
 * 涉及键：newPanelMigrated / newPanel 的旧默认 false
 * 用户指令：2026-10-31「过一段时间之后要求把这种迁移逻辑彻底移除」
 *
 * ────────────────────────────────────────────────────────────────────
 *
 * 新版「二游日历」面板开关的**一次性迁移**（2026-10-28）。
 *
 * 背景：`newPanel` 的默认值从 false 改成 true，但**已经存过 `newPanel: false` 的老用户**
 * 配置里是显式的 false —— 光改默认值对他们无效。所以启动时做一次迁移：
 *   ① `newPanelMigrated !== true`（= 还没迁过）⇒ 把 `newPanel` 与 `newPanelMigrated`
 *      **在同一笔写入里**都写成 true（同一笔 = 不会出现"标记写了、值没写"的半状态）；
 *   ② 之后用户自己在设置页关掉 `newPanel`，`newPanelMigrated` 仍是 true ⇒ **不会再被覆写**。
 *
 * 写入走宿主侧的 settings 服务（`settings.update(条目 id, patch)`，与设置页表单同一套
 * configEditor 持久化；volatile 字段才允许写）。条目 id 不用写死：`loader.locate(ctx.fiber)`
 * 沿 fiber 链找到本插件在 profile 里的条目 id（写死的 id 一旦被用户改名就永远迁不动）。
 *
 * 失败处理：整段 try/catch —— 迁移失败只是"默认值没变"，**绝不能让插件加载失败**；
 * 失败时记一行日志，下次启动会重试（因为标记还没写进去）。
 */
async function migrateNewPanelOnce(ctx, config, settings) {
	try {
		const cfg = liveConfigOf(ctx, config);
		if (configValueOf(cfg, "newPanelMigrated") === true) return;   // 已迁过：永不再碰
		const loader = ctx.root ? ctx.root.loader : void 0;
		// 等 loader 把所有条目装完再写：settings.update 会走 configEditor 的 profile 补丁写入，
		// 加载中途写容易撞上 "Configuration entry is no longer available"（settings 自己的
		// importLegacyDocument 也是先 await loader 再写）。
		if (loader && typeof loader.await === "function") {
			try { await loader.await(); } catch { /* 等不到就按当前状态继续（写入自己还会校验） */ }
		}
		const ids = configEntryIdCandidatesOf(ctx, settings);
		if (ids.length === 0 || !settings || typeof settings.update !== "function") {
			logRemind("新面板迁移：定位不到配置条目（id=" + ids.join(" / ") + "），跳过（newPanel 保持原值）");
			return;
		}
		const ns = await settingsUpdateFirstOf(settings, ids, { newPanel: true, newPanelMigrated: true });
		logRemind("新面板迁移：条目 " + ns + " 的 newPanel 已一次性写成 true（标记 newPanelMigrated=true）");
	} catch (err) {
		logRemind("新面板迁移失败（不影响插件加载，下次启动重试）：" + String((err && err.stack) || err));
	}
}

/**
 * ⏳ 待废弃的一次性迁移（目标移除：2026-11-30 之后）
 *
 * 为什么迟早能删：老配置被迁过一轮后，新装用户根本走不到这里（他们出厂就是
 * `refreshMinutes: 0` = 「启动时」）；保留期只为覆盖"很久没启动过 DSH 的老用户"。
 * 删除方法：删掉本函数 + apply() 里对应的 `void migrateRefreshOnce(...)` 调用 + 相关键（见下）
 *   + 相关测试（test/cases-refresh.mjs ⑭）。
 * 涉及键：refreshMigrated / refreshMinutes 的旧默认 1440
 * 用户指令：2026-10-31「过一段时间之后要求把这种迁移逻辑彻底移除」
 *
 * ────────────────────────────────────────────────────────────────────
 *
 * 刷新频率的**一次性迁移**：一律「启动时」（2026-10-31，用户要求）。
 *
 * 背景：`refreshMinutes` 的出厂默认从 1440（1 天）改成 0（启动时）。光改默认值对**已经存过
 * 配置的老用户**无效 —— 配置里有的是显式的 1440，有的甚至被用户自己选成了 2 天（2880）。
 * 用户定的口径是**无条件**（照 migrateNewPanelOnce 的写法）：**不看旧值、不做分支**：
 *   ① `refreshMigrated === true` ⇒ 直接返回（已迁过，永不再碰；之后用户自己改回去不会被
 *      反复覆写 —— 覆写只发生一次）；
 *   ② 否则把 `refreshMinutes: 0` 与 `refreshMigrated: true` **放在同一笔 settings.update 里**
 *      （同一笔 ⇒ 不会出现"标记写了、值没写"的半状态，否则下次启动会以为迁完了）。
 *
 * 条目 id 同样不写死：`ctx.root.loader.locate(ctx.fiber)`（与 migrateNewPanelOnce 同一套）。
 * 失败处理：整段 try/catch —— 迁移失败只是"频率没变"，**绝不能让插件加载失败**；
 * 失败时记一行日志，下次启动会重试（因为标记还没写进去）。
 */
async function migrateRefreshOnce(ctx, config, settings) {
	try {
		const cfg = liveConfigOf(ctx, config);
		if (configValueOf(cfg, "refreshMigrated") === true) return;   // 已迁过：永不再碰
		const loader = ctx.root ? ctx.root.loader : void 0;
		// 等 loader 把所有条目装完再写：settings.update 会走 configEditor 的 profile 补丁写入，
		// 加载中途写容易撞上 "Configuration entry is no longer available"（与新面板迁移同理）。
		if (loader && typeof loader.await === "function") {
			try { await loader.await(); } catch { /* 等不到就按当前状态继续（写入自己还会校验） */ }
		}
		const ids = configEntryIdCandidatesOf(ctx, settings);
		if (ids.length === 0 || !settings || typeof settings.update !== "function") {
			logRemind("刷新频率迁移：定位不到配置条目（id=" + ids.join(" / ") + "），跳过（refreshMinutes 保持原值）");
			return;
		}
		// 无条件：**不看旧值**（哪怕用户选过 2 天 = 2880），一律写成 0（启动时）+ 标记，同一笔。
		const ns = await settingsUpdateFirstOf(settings, ids, { refreshMinutes: 0, refreshMigrated: true });
		logRemind("刷新频率迁移：条目 " + ns + " 的 refreshMinutes 已一次性无条件迁到 0"
			+ "（启动时，不看旧值，标记 refreshMigrated=true）");
	} catch (err) {
		logRemind("刷新频率迁移失败（不影响插件加载，下次启动重试）：" + String((err && err.stack) || err));
	}
}

/**
 * ⏳ 待废弃的一次性迁移（目标移除：2026-12-31 之后）
 *
 * 为什么迟早能删：老配置被迁过一轮后，新装用户根本走不到这里（他们出厂就是
 * `remindOffGames: []` = 全部勾选）；保留期只为覆盖"很久没启动过 DSH 的老用户"。
 * 删除方法：删掉本函数 + apply() 里对应的 `void migrateRemindOnce(...)` 调用
 *   + schema 里的旧键 `remindGames` + 相关测试（test/cases-remind.mjs 的迁移用例）。
 * 涉及键：remindMigrated / remindOffGames / 旧键 remindGames
 * 用户指令：2026-11-09「白名单制吗？改成每个条目的提醒都默认勾选」
 *
 * ────────────────────────────────────────────────────────────────────
 *
 * 「提醒」逐条目：**白名单 → 默认全选 + 取消列表**的一次性迁移（2026-11-09）。
 *
 * 背景：语义从"列表里有谁就提醒谁（空 = 一个都不提醒）"改成"**出厂全部勾选**，
 * `remindOffGames` 里只装用户手动取消的那几条"。光改默认值对**存过旧白名单的老用户**无效 ——
 * 他们配置里有显式的 `remindGames: [...]`（只有动过那一列的人才会被写下来）：
 *   ① `remindMigrated === true` ⇒ 直接返回（已迁过，永不再碰）；
 *   ② 旧 `remindGames` **是数组** ⇒ 把「全部条目 id − 旧白名单」写进 `remindOffGames`，
 *      并与 `remindMigrated: true` **放在同一笔 settings.update 里**（同一笔 ⇒ 不会出现
 *      "标记写了、值没写"的半状态）；
 *   ③ 旧 `remindGames` **不是数组**（从没动过那一列 / 键被清掉）⇒ 只写标记：
 *      出厂 `[]` 已经是「全部勾选」，什么都没丢。
 *
 * 「全部条目 id」从哪来：宿主读不到 SOURCES，只能用 core 带过来的两张表 ——
 *   · `REMIND_TZ_BY_ID` 的键 = 内置 33 款的全部 id（它与 SOURCES 的 id 集合逐项一致的守卫见
 *     test/cases-remind.mjs ⑬，所以这里可以直接当"全部内置条目"用）；
 *   · 配置里 `customEntries` 的 id（用户自己加的条目，旧白名单从来没收录过它们 ⇒ 迁完仍是"提醒"）。
 * 漏掉某一类 id 的后果是单向的：它不会进取消列表 ⇒ 出厂口径的「勾选」，而不是"该响不响"。
 *
 * 条目 id 同样不写死：`ctx.root.loader.locate(ctx.fiber)`（与另外两个迁移同一套）。
 * 失败处理：整段 try/catch —— 迁移失败只是"取消列表没算出来"，**绝不能让插件加载失败**；
 * 失败时记一行日志，下次启动会重试（因为标记还没写进去）。
 */
async function migrateRemindOnce(ctx, config, settings) {
	try {
		const cfg = liveConfigOf(ctx, config);
		if (configValueOf(cfg, "remindMigrated") === true) return;   // 已迁过：永不再碰
		const loader = ctx.root ? ctx.root.loader : void 0;
		// 等 loader 把所有条目装完再写：settings.update 会走 configEditor 的 profile 补丁写入，
		// 加载中途写容易撞上 "Configuration entry is no longer available"（与另外两个迁移同理）。
		if (loader && typeof loader.await === "function") {
			try { await loader.await(); } catch { /* 等不到就按当前状态继续（写入自己还会校验） */ }
		}
		const ids = configEntryIdCandidatesOf(ctx, settings);
		if (ids.length === 0 || !settings || typeof settings.update !== "function") {
			logRemind("提醒迁移：定位不到配置条目（id=" + ids.join(" / ") + "），跳过（提醒配置保持原值）");
			return;
		}
		const oldWhitelist = configValueOf(cfg, "remindGames");
		// ③ 从没动过那一列（老配置里根本没有这个键）⇒ 只写标记，什么都不改。
		if (!Array.isArray(oldWhitelist)) {
			const ns = await settingsUpdateFirstOf(settings, ids, { remindMigrated: true });
			logRemind("提醒迁移：条目 " + ns + " 没有旧白名单 remindGames ⇒ 出厂 [] 已是「全部勾选」，只写标记 remindMigrated=true");
			return;
		}
		const oldOn = new Set(oldWhitelist.filter((v) => typeof v === "string" && v !== ""));
		const allIds = [];
		const pushId = (id) => {
			if (typeof id === "string" && id !== "" && !allIds.includes(id)) allIds.push(id);
		};
		Object.keys(REMIND_TZ_BY_ID).forEach(pushId);
		customEntryIdsOf(configValueOf(cfg, "customEntries")).forEach(pushId);
		// 「全部条目 id − 旧白名单」= 用户当时**没勾**的那些（= 取消列表的内容）。
		const off = allIds.filter((id) => !oldOn.has(id));
		const ns = await settingsUpdateFirstOf(settings, ids, { remindOffGames: off, remindMigrated: true });
		logRemind("提醒迁移：条目 " + ns + " 的旧白名单 " + oldOn.size + " 条 ⇒ 取消列表 "
			+ off.length + " 条（全部条目 " + allIds.length + "，标记 remindMigrated=true）");
	} catch (err) {
		logRemind("提醒迁移失败（不影响插件加载，下次启动重试）：" + String((err && err.stack) || err));
	}
}

/**
 * 已存「游戏顺序」的一次性补齐（2026-12-03 用户：不要客户端现场合并）。
 *
 * 背景：用户拖过顺序后，升级接入的新条目不在 order 里；旧行为是**渲染时**把它们补到末尾
 * （蓝色星原 2026-11-27 接入后一直落在列表最后，用户 2026-12-03 问「怎么跑到后面去了」）。
 * 现在改成**宿主启动时写回一次**：缺的新 id 贴默认前驱插入，写进配置；之后客户端 applyOrder
 * 只做纯排序，不会再出现每次渲染临时拼出来的顺序。
 *
 * 幂等、无迁移标记：order 已完整（逐项相同）⇒ 直接返回，不写。失败只记日志，绝不影响插件加载。
 */
async function migrateOrderOnce(ctx, config, settings) {
	try {
		const cfg = liveConfigOf(ctx, config);
		const order = configValueOf(cfg, "order");
		if (!Array.isArray(order) || order.length === 0) return;
		const ids = remindSourceIdsOf();
		const merged = orderMergedWithDefaultsOf(order, ids);
		if (merged.length === order.length && merged.every((id, i) => id === order[i])) return;
		const loader = ctx.root ? ctx.root.loader : void 0;
		if (loader && typeof loader.await === "function") {
			try { await loader.await(); } catch { /* 等不到就按当前状态继续（写入自己还会校验） */ }
		}
		const idList = configEntryIdCandidatesOf(ctx, settings);
		if (idList.length === 0 || !settings || typeof settings.update !== "function") {
			logRemind("排序迁移：定位不到配置条目（id=" + idList.join(" / ") + "），跳过");
			return;
		}
		const ns = await settingsUpdateFirstOf(settings, idList, { order: merged });
		logRemind("排序迁移：条目 " + ns + " 的 order 已补齐（新增 " + (merged.length - order.length) + " 个新条目）");
	} catch (err) {
		logRemind("排序迁移失败（不影响插件加载，下次启动重试）：" + String((err && err.stack) || err));
	}
}

/** Required services (host side). */
const inject = ["webServer"];

export function apply(ctx, config = {}) {
	// 排期数据共享：先把盘上那份契约读回内存（宿主重启后进程内消费者立刻可读），
	// 再把服务对象提供给其它插件；卸载 / 重载时清空订阅者与内存契约。
	loadScheduleFromDisk();
	// ⚠️ provide 的存在性守卫：真实宿主（cordis）一定有 ctx.provide ⇒ 正常路径**照旧挂载**；
	//    离线桩跑用的假 ctx 没有这个方法 ⇒ 这里跳过而不是让 apply() 抛错（那会让插件加载失败）。
	//    刻意**不记日志**：桩跑也会走这条路径，记日志会往用户真实的 remind.log 里塞测试噪音。
	if (typeof ctx.provide === "function") ctx.provide("gachaCalendarSchedule", scheduleService);
	ctx.effect(() => () => resetScheduleService());
	// 「到期提醒（送达）」的定时器：**不依赖任何注入服务**（拿不到 webServer / settings 也要能提醒），
	// 清理交给 ctx.effect 的 disposer（插件卸载、改设置触发的重载都会走到）。
	registerRemindTimer(ctx, config);
	// 启动预热通知身份缓存（见 warmIdentityState）：`identity.json` 不存在或已 stale ⇒ 后台探测一次并写回，
	// 用户第一次打开设置页时它大概率已就绪 ⇒ 直接走毫秒路径。**不 await**（预热不能拖慢插件加载）；
	// 内部整段 try/catch，宿主刚启动 PowerShell 没就绪时只记日志，之后 GET 的兜底探测会再试。
	void warmIdentityState(configValueOf(liveConfigOf(ctx, config), "notifyName"));
	// 抑制「按 schema 自动生成」的设置页：本插件自带 settings.section 页面
	// （84-settings-page.js），自动页会把 lastData 等运行时状态渲染成可编辑输入框。
	// 这是 DSH 官方 README 给自带页面插件的做法；配置读写不受影响。
	// 走可选子级注入：未挂载 settings 服务的主机不会因此起不来。
	ctx.inject(["settings"], (settingsCtx) => {
		settingsCtx.effect(() => settingsCtx.settings.configure({ auto: false }, ctx.fiber));
		// 新版面板开关的一次性迁移（见 migrateNewPanelOnce）。**不 await**：apply 不能被
		// 一次配置写入拖慢；内部已 try/catch，失败只记日志。
		// ⏳ 待废弃（目标移除：2026-11-30 之后）—— 说明见 migrateNewPanelOnce 上方的注释块。
		void migrateNewPanelOnce(ctx, config, settingsCtx.settings);
		// 刷新频率的一次性迁移（无条件迁到「启动时」，见 migrateRefreshOnce）。同样**不 await**。
		// ⏳ 待废弃（目标移除：2026-11-30 之后）—— 说明见 migrateRefreshOnce 上方的注释块。
		void migrateRefreshOnce(ctx, config, settingsCtx.settings);
		// 「提醒」白名单 → 取消列表的一次性迁移（见 migrateRemindOnce）。同样**不 await**。
		// ⏳ 待废弃（目标移除：2026-12-31 之后）—— 说明见 migrateRemindOnce 上方的注释块。
		void migrateRemindOnce(ctx, config, settingsCtx.settings);
		// 已存「游戏顺序」的一次性补齐（见 migrateOrderOnce）。同样**不 await**。
		void migrateOrderOnce(ctx, config, settingsCtx.settings);
	});
	ctx.inject(["webServer"], (injected) => {
		const webServer = injected.get("webServer");
		if (webServer === void 0) return;
		const disposers = [
			webServer.register({ kind: "prefixes", path: PROXY_PREFIX, handler: proxyHandler }),
			// 只读快照：读 `lastData` 的镜像（本机脚本用），不提供任何写设置的能力。
			webServer.register({ kind: "prefixes", path: SNAPSHOT_PREFIX, handler: snapshotHandler }),
			// 通知身份（可选）：GET 读状态 / POST 建删开始菜单快捷方式。见 notifyIdentityHandler。
			// ⚠️ 包一层箭头：这两个 handler 要读设置（应用名 `notifyName`），而 webServer 只给
			//    handler(req, res) —— ctx / config 由 apply 的闭包在这一层递进去。
			webServer.register({
				kind: "prefixes",
				path: NOTIFY_IDENTITY_PREFIX,
				handler: (req, res) => notifyIdentityHandler(req, res, ctx, config)
			}),
			// 发送测试通知：设置页那个按钮点一下弹一条，验证通知链路（不碰提醒状态）。
			webServer.register({
				kind: "prefixes",
				path: NOTIFY_TEST_PREFIX,
				handler: (req, res) => notifyTestHandler(req, res, ctx, config)
			})
		];
		return () => {
			for (const off of disposers) {
				try { if (typeof off === "function") off(); } catch { /* ignore */ }
			}
			// 卸载时清空内存镜像：否则插件重载后会先读到上一轮的旧快照，还白占一份内存。
			snapshot = null;
		};
	});
}

// Config 必须**导出**：cordis loader 把插件的具名导出 `Config` 变成
// `fiber.runtime.Config`，而 DSH 0.1.7 的 settings.describe() 正是靠它
// （entry.fiber.runtime.Config 能不能 toJSON / 能不能投影出 volatile 表单）
// 决定这个条目进不进设置文档。不导出 = 该条目永远不在 describe 列表里，
// 表现是客户端 status 恒为 unavailable、**所有写入被拒**、面板只显示 schema 默认值。
// 这正是 v0.9.41~0.9.43 上机后"设置改不动 + 刷新失败"的根因。
export { Config, inject };
