// src/client/30-game-neowiz.js —— Neowiz：棕色尘埃2（Brown Dust 2，browndust2）
//
// 职责（2026-11-16 按厂商重排）：由 30-game-browndust2.js 整体改名迁入；条目 + 解析器 + 抓取器 + 登记原样保留。
// 源：第三方 bannerhistory.app 卡池史（Next.js RSC flight 负载；绝对毫秒起止）；只接卡池侧。
// 复用关系：公共层 fetchText / 悬停与数组生成器；符号名 `ns_browndust2_*` 一个都没改。
// 请求预算：整页解析结果按 URL 缓存 24h（首轮 1 次 / 稳态 0 次）。
//
// ── 2026-12-03 换源：默认源改成**官方公告 API**，bannerhistory 降为手动备选 ─────────────
// 为什么换：bannerhistory.app 2026-11-15 接入时 Node 直连 200；2026-12-03 复测 **Cloudflare 按 TLS
//   指纹拦 Node**（`fetch` 带真实 UA + 全头仍 403 + `cf-mitigated: challenge`；curl 带浏览器 UA 200）
//   ⇒ 线上 403，必须换。备选行情（实测，2026-12-03）：
//     · browndust2.fandom.com / browndust2.wiki.gg / www.prydwen.gg —— 同样 Cloudflare 挑战页 403，淘汰；
//     · kamigame.jp 可 200，但只有「每池一页、開催期間到日」的攻略页，没有可解析的当前池总表；
//     · dotgg.gg 可 200（官方公告镜像站），正文与官方公告同源，不如直接用官方；
//     · browndust2-db.souseha.com（BD2DB）可 200，但 `/en/history` 是纯前端 SPA（`<div id="app">` 空壳），
//       只有给 Googlebot/Bingbot UA 才回预渲染快照，且该快照是 CDN 缓存的旧版本（实测停在 11-21）⇒ 淘汰；
//     · **官方公告 API `webapi.browndust2.com/api`（AWS CloudFront）Node 直连 200 / JSON**，免费、无 key、
//       robots `Allow: /` ⇒ 选它。它不是 WAF 后门：2026-11-15 那次是 403 CloudFront，现在服务端已放行。
// 新源结构（实测 2026-12-03 20:2x +08）：
//   `GET https://webapi.browndust2.com/api/notices?locale=en-us&page=0&limit=10&category=inspection`
//     → `{ items: [{ id, subject, category, publishedAt, contentPreview }], totalCount, … }`（按发布倒序）
//   维护/更新公告 = subject 以 `Routine Maintenance and Update` 结尾（"… Complete" 那条是维护结束通报，排除）。
//   `GET https://webapi.browndust2.com/api/notices/<id>?locale=en-us`
//     → 扁平对象 `{ id, subject, category, publishedAt, content, contentHtml }`（**不是** `{ item: … }`）。
//   `contentHtml` 里有两块数据：
//     ① `■ Maintenance Schedule: December 2, 9:50 PM (UTC) - December 3, 3:25 AM (UTC)` ⇒ 维护窗口；
//     ② 一张 `<table>` 标题 `Costume Pickup Schedule`：每行 `[档期, 名称, 商店说明]`，例
//        `After the November 18 maintenance - before the December 16 maintenance` /
//        `After the December 2 maintenance - December 9, 11:59 PM (UTC)` /
//        `December 10, 12:00 AM (UTC) - before the December 16 maintenance`，名称带 `[NEW]`/`[RERUN]`/
//        `[LIMITED]` 前缀（如 `[LIMITED][RERUN] Bittersweet Bunny Darian`）。
//   **这张表是完整当期表**（含上一批仍在期的复刻池），所以只要最新一版公告 + 上一版公告的维护时刻。
// 解析口径：
//   · 起 = 该池写的那次维护**结束**时刻（公告 ① 的第二个 UTC 时刻，直接是绝对时刻，无时区歧义）；
//     上上批以前开的池（表里仍可能列着）不在最近两版公告里 ⇒ 拿不到开池时刻，**丢弃**（多为已结束）。
//   · 止 = `before the <Month D> maintenance` ⇒ 该 UTC 日 23:59（= 次日 08:59 KST）。
//     这条是**推算**：官方只给「维护前」，不给下一次维护时刻；08:59 KST 是仓库旧口径，
//     且与 bannerhistory 的结束档期逐日交叉验证一致（例：`before the December 16 maintenance`
//     ↔ 该站 `2026-12-17 08:59 KST`）。绝对时刻的档期（`December 9, 11:59 PM (UTC)`）直接采用。
//   · 名称只按公告原文给（`[NEW]/[RERUN]/[LIMITED]` 前缀剥掉）；公告不区分「服装名 / 角色名」
//     ⇒ `roles` 留空，外显与悬停就只显示公告写的池名（不猜拆名）。
// 请求预算：一轮 = 1 次列表 + 2 次详情 = **3 次**（公告改版 2 周一次）；解析结果缓存 6h（稳态 0 次）。
// 失败语义：列表/详情非 2xx ⇒ fetchText 抛；JSON 坏 / 没有 `items` / 没有维护公告 ⇒
//   `browndust2-official-list-changed:*`；公告里没有维护时刻表 / 没有档期表 ⇒
//   `browndust2-official-patch-changed:*`；解出窗口但都不覆盖 now ⇒ null（不硬凑过期档期）。

//
// ── 落点 ────────────────────────────────────────────────────────────────────────
// 唯一来源 `id:"browndust2"`，**只接卡池侧**（该站只有卡池史，没有活动档期）⇒ 活动侧不注册
// （设置页显示「未配置」，与 tof / gbf / kancolle 同形）。标签逐字「bannerhistory.app（英文）」。
// 时区 = `Asia/Seoul`（页面自己声明 `sourceZone:"Asia/Seoul"`；GMT+9，无夏令时）。
//
// ── ① 站点形态（2026-11-15 16:2x +08 实测；夹具 test/fixtures/bd2-pickup-history）───────
//   官方 API 被 AWS WAF 按本机 IP 拦（403 CloudFront）⇒ 用户拍板改走第三方 bannerhistory.app。
//   `GET https://bannerhistory.app/en/bd2-pickup-history`
//     200 / `text/html; charset=utf-8` / 实测 **496,268 B** / 响应**没有** `Access-Control-Allow-Origin`
//     （带 `Origin: dsh-app://dsh` 再测也是空）⇒ 浏览器直连必被 CORS 拦，**必须走宿主代理**
//     （`bannerhistory.app` 已登记 `src/index.js` 的 `PROXY_ALLOW_HOSTS`）。
//   Next.js App Router 页面：数据不在最外层 HTML 的表格里，而在 **RSC flight 负载**
//   （`<script>self.__next_f.push([1,"<行文本>"])</script>`）里的一整棵组件树。实测整页只有
//   **一个** push 含数据：`…"data":{"game":"bd2","sourceZone":"Asia/Seoul","rows":[…]…`。
//   行结构（**实测**，夹具即此形状）：
//     rows[]  ← 一批同起点的卡池（56/163 条 row 含多组）
//       ├ id            = `BD2_<YYYYMMDD>_<CharacterKey>+…`（复合 id，**不是**卡池名）
//       ├ year / startAt / endAt   （`startAt`/`endAt` = **绝对毫秒**，见 ②）
//       └ groups[] ← 每一口池
//           ├ id        = `BD2_20261105_Valze_Night_of_Betrayal`
//           ├ start/end = `YYYY-MM-DD`（**源站墙钟日期**，KST）
//           ├ startAt/endAt = 绝对毫秒
//           └ members[] ← UP 角色
//               ├ name = { en, ko, ja, zh, tw }（**服装/卡池名**，如 `Night of Betrayal`）
//               ├ sub  = { en, ko, ja, zh, tw }（**角色名**，如 `Valze`）
//               └ element / color / icon …
//   ⚠️ 站点的展示名逐字是 `服装名 (角色名)`（实测 DOM：`Last Hope (Loen)`；多角色用 ` · ` 连接）
//      ⇒ 本文件把「池名 = 服装名」「角色 = 角色名」分开，拼成仓库统一的 `池名：角色`（悬停/外显口径不变）。
//   ⚠️ flight 负载里的 `badges[].labels` 是 RSC 的 `$<row>:<path>` **去重引用**（不是真数据）；
//      本文件不读 badges（只用 `kinds`，实测是内联数组），所以引用解析不到不影响任何字段。
//
// ── ② 时间 / 时区（**起止都齐全到分**，这是选它的原因）──────────────────────────────
//   实测 245 个 group 的 `startAt` **全部**是 KST **09:00**、`endAt` 全部是 KST **08:59**
//   （例：`startAt=1795046400000` = 2026-11-19 09:00 KST = 2026-11-19 00:00 UTC；
//     `endAt` = 结束日 08:59 KST = 前一日 23:59 UTC —— 即「周四 09:00 换池、上一批到 08:59」的
//     游戏内节奏；**不是** parse 出来的墙钟，是站点自己算好的绝对毫秒）。
//   ⇒ 本文件直接用 `startAt` / `endAt` 当 `startTs` / `endTs`，**不再做墙钟换算**（绝对时刻无歧义）。
//   tz 仍取 `Asia/Seoul`：它只参与 `fmtWindow` 渲染（外显/悬停按源站墙钟）。页面若改了
//   `sourceZone`，本文件**抛错**（`browndust2-payload-changed:zone`）—— 渲染口径会跟着变，不能静默。
//   `raw` = 源站原文的日期对（`2026-11-05 ~ 2026-11-19`，source 只给到日）；`display` = 补全到分的可读文本。
//
// ── ③ 请求预算 / 缓存 ──────────────────────────────────────────────────────────────
//   一页 0.5MB 只取一次：**解析结果（窗口条目）按 URL 缓存 24h**（`ns_bd2_CACHE_TTL_MS`），
//   首轮（或缓存过期后第一次刷新）**1 次**请求、稳态（24h 内）**0 次**（与 reso 同一套口径）。
//   只有卡池一侧 ⇒ 没有"两侧同源共享"的问题；仍用 `fetchRoundSeqOf` 记一轮的并发去重兜底。
//
// ── ④ 失败语义（与全仓一致）────────────────────────────────────────────────────────
//   · HTTP 非 2xx ⇒ 抛（`fetchText` 自己抛 `http-…`）；
//   · HTML 是空串 ⇒ 抛 `browndust2-page-changed:empty`；
//   · 找不到任何 `self.__next_f.push([1,"…"])` / 找不到 `"data":{"game":"bd2"` ⇒ 抛
//     `browndust2-payload-changed:no-data`；
//   · 负载 JSON 解析失败 / 结构不对（`rows` 不是数组或为空 / `game` 不是 bd2）⇒ 抛
//     `browndust2-payload-changed:bad-data`；
//   · `sourceZone` 不是 `Asia/Seoul` ⇒ 抛 `browndust2-payload-changed:zone`；
//   · 结构正常但一条合法窗口都解不出（起止倒挂/非数字）⇒ 抛 `browndust2-payload-changed:no-window`（结构变）；
//   · 解出窗口但没有覆盖 now 的 ⇒ **null**（当期没有，不硬凑过期档期）。
//
// ── ⑤ 当期现状（2026-11-15 16:2x +08 实测，夹具 = 同日真抓裁剪）─────────────────────
//   在期 2 口池：
//     `Night of Betrayal`（Valze）  2026-11-05 09:00 ~ 2026-11-19 08:59 KST
//     `Maid Name R`（Liatris）      2026-11-05 09:00 ~ 2026-12-03 08:59 KST
//   外显取结束最早的那口（Night of Betrayal），悬停 2 行（另一口 12-03 结束）。
//   下一批 `2026-11-19 09:00` 开池（Last Hope / Bittersweet Bunny / Shadow Bunny）。

//#region ① 常量
const ns_bd2_TZ = "Asia/Seoul";
const ns_bd2_URL = "https://bannerhistory.app/en/bd2-pickup-history";
const ns_bd2_REFERER = ns_bd2_URL;
const ns_bd2_SOURCE_LABEL = "bannerhistory.app（英文）";
const ns_bd2_ICON = "https://bannerhistory.app/icons/apps/bd2.png";
// 页面自己声明的源站时区（见文件头 ②）：改了就抛错
const ns_bd2_SOURCE_ZONE = "Asia/Seoul";
// 解析结果按 URL 缓存 24h（整页 0.5MB，首轮 1 次 / 稳态 0 次，见文件头 ③）
const ns_bd2_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
// 一轮内并发去重（同 reso / hl / cytq 的 30s）
const ns_bd2_ROUND_TTL_MS = 30000;
// RSC flight 推送（`self.__next_f.push([1,"<行文本>"])`）；`[0]` 头不带数据，不收
const ns_bd2_PUSH_RE = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
// 数据对象在行文本里的字面锚（`"data":` 之后的 `{` 就是我们要的对象）
const ns_bd2_DATA_MARK = '"data":{"game":"bd2"';
const ns_bd2_DATA_OPEN = '"data":';
//#endregion

//#region ② 纯解析：HTML → RSC 行文本 → data 对象
// 收集全部 `[1,"…"]` 推送：每段先 JSON.parse（解掉 JS 字符串字面量的转义），再拼成 RSC 流。
// 结构变了要抛（见文件头 ④）：一段都找不到 / 某段不是合法字符串。
function ns_bd2_streamOf(html) {
	const src = String(html == null ? "" : html);
	if (src.trim() === "") throw new Error("browndust2-page-changed:empty");
	const re = new RegExp(ns_bd2_PUSH_RE.source, "g");
	const parts = [];
	let m;
	while ((m = re.exec(src))) {
		try {
			parts.push(JSON.parse(m[1]));
		} catch {
			throw new Error("browndust2-payload-changed:no-data");
		}
	}
	if (parts.length === 0) throw new Error("browndust2-payload-changed:no-data");
	return parts.join("");
}
// 从 `{` 起做平衡扫描（跳过字符串内的括号）；不闭合 ⇒ null。
function ns_bd2_balancedOf(s, from) {
	let depth = 0, inStr = false, esc = false;
	for (let i = from; i < s.length; i++) {
		const c = s[i];
		if (inStr) {
			if (esc) esc = false;
			else if (c === "\\") esc = true;
			else if (c === '"') inStr = false;
			continue;
		}
		if (c === '"') { inStr = true; continue; }
		if (c === "{" || c === "[") depth++;
		else if (c === "}" || c === "]") {
			depth--;
			if (depth === 0) return s.slice(from, i + 1);
		}
	}
	return null;
}
// HTML → `data` 对象（`{ game, sourceZone, rows, years, kinds }`）。
// **结构变了要抛**：没有推送流 / 没有 `"data":{"game":"bd2"` / JSON 坏 / 不是 bd2 / rows 为空。
function ns_bd2_dataOf(html) {
	const stream = ns_bd2_streamOf(html);
	const at = stream.indexOf(ns_bd2_DATA_MARK);
	if (at < 0) throw new Error("browndust2-payload-changed:no-data");
	const open = stream.indexOf(ns_bd2_DATA_OPEN, at) + ns_bd2_DATA_OPEN.length;
	const text = ns_bd2_balancedOf(stream, open);
	if (text == null) throw new Error("browndust2-payload-changed:bad-data");
	let data;
	try {
		data = JSON.parse(text);
	} catch {
		throw new Error("browndust2-payload-changed:bad-data");
	}
	if (!data || typeof data !== "object" || data.game !== "bd2" || !Array.isArray(data.rows)) {
		throw new Error("browndust2-payload-changed:bad-data");
	}
	// 时区口径跟着页面走（见文件头 ②）：变了就不能静默按 Asia/Seoul 渲染
	if (String(data.sourceZone == null ? "" : data.sourceZone) !== ns_bd2_SOURCE_ZONE) {
		throw new Error("browndust2-payload-changed:zone");
	}
	return data;
}
// 多语言字段 → en 优先（回退 zh → tw → ja → ko）；都空 ⇒ ""。
function ns_bd2_langOf(obj) {
	const o = obj && typeof obj === "object" ? obj : {};
	for (const k of ["en", "zh", "tw", "ja", "ko"]) {
		const v = String(o[k] == null ? "" : o[k]).trim();
		if (v) return v;
	}
	return "";
}
// 一口池 → `{ name, role }`：`name` = 服装/卡池名（members[].name）、`role` = 角色名（members[].sub）。
// 多角色时用站点自己的分隔：池名 ` · `、角色 `、`。都取不到 ⇒ 用 group id 兜底（不产出空名）。
function ns_bd2_labelOf(group) {
	const g = group && typeof group === "object" ? group : {};
	const members = Array.isArray(g.members) ? g.members : [];
	const names = [], roles = [];
	for (const mb of members) {
		const name = ns_bd2_langOf(mb && mb.name);
		const role = ns_bd2_langOf(mb && mb.sub);
		if (name) names.push(name);
		if (role) roles.push(role);
	}
	const rawId = String(g.id == null ? "" : g.id);
	const name = names.join(" · ") || rawId.replace(/^BD2_\d{8}_/, "").replace(/_/g, " ");
	return { name, role: roles.join("、") };
}
// data → 窗口条目（只取 groups 里起止齐全的；`startAt`/`endAt` 已经是绝对毫秒 ⇒ 不再换算）。
// 一条合法窗口都没有 ⇒ 抛 `no-window`（结构变了）；个别脏行（倒挂/非数字）丢弃，不硬造。
function ns_bd2_windowsOf(data, tz = ns_bd2_TZ) {
	const out = [];
	const seen = new Set();
	for (const row of Array.isArray(data && data.rows) ? data.rows : []) {
		if (!row || typeof row !== "object") continue;
		for (const g of Array.isArray(row.groups) ? row.groups : []) {
			if (!g || typeof g !== "object") continue;
			const startTs = Number(g.startAt), endTs = Number(g.endAt);
			if (!Number.isFinite(startTs) || !Number.isFinite(endTs) || !(endTs > startTs)) continue;
			const { name, role } = ns_bd2_labelOf(g);
			if (!name) continue;
			const key = `${g.id || name}|${startTs}|${endTs}`;
			if (seen.has(key)) continue;
			seen.add(key);
			const start = String(g.start == null ? "" : g.start).trim();
			const end = String(g.end == null ? "" : g.end).trim();
			out.push({
				id: String(g.id == null ? "" : g.id),
				banner: name,
				roles: role,
				startTs,
				endTs,
				// 源站原文：它只给到「日期对」（时/分在毫秒字段里）
				raw: start && end ? `${start} ~ ${end}` : "",
				display: fmtWindow(startTs, endTs, tz)
			});
		}
	}
	if (out.length === 0) throw new Error("browndust2-payload-changed:no-window");
	return out;
}
// 窗口条目 → 共用卡池载荷生成器的入参（与 bwiki 系条目同形）
function ns_bd2_itemsOf(windows) {
	return (Array.isArray(windows) ? windows : []).map((w, i) => ({
		_i: i,
		banner: w.banner,
		roles: w.roles || "",
		startTs: w.startTs,
		endTs: w.endTs,
		raw: w.raw,
		display: w.display,
		isMain: true
	}));
}
//#endregion

//#region ③ 抓取器（契约：async (url, signal, tz, now = nowMs()) → 数据对象 | null）
let ns_bd2_dataCache = null;                  // { url, at, windows }（24h 快照）
let ns_bd2_roundCache = { round: -1, promise: null };
function ns_bd2_resetCache() { ns_bd2_dataCache = null; ns_bd2_roundCache = { round: -1, promise: null }; }
// 一页 → 窗口条目（24h 缓存；本轮并发只发一次请求，见文件头 ③）
async function ns_bd2_windowsDataOf(url, signal, tz, now) {
	const key = String(url == null ? "" : url).trim() || ns_bd2_URL;
	const at = ns_bwiki_nowOf(now);
	const hit = ns_bd2_dataCache;
	if (hit && hit.url === key && at - hit.at < ns_bd2_CACHE_TTL_MS) return hit;
	const round = fetchRoundSeqOf();
	const rc = ns_bd2_roundCache;
	if (fetchRoundActive() && rc.round === round && rc.promise && at - rc.at < ns_bd2_ROUND_TTL_MS) return rc.promise;
	const promise = (async () => {
		const html = await fetchText(key, { mode: "proxy", referer: ns_bd2_REFERER, signal });
		const windows = ns_bd2_windowsOf(ns_bd2_dataOf(html), tz);
		const value = { url: key, at, windows };
		ns_bd2_dataCache = value;
		return value;
	})();
	ns_bd2_roundCache = { round, at, promise };
	promise.catch(() => {
		if (ns_bd2_roundCache.promise === promise) ns_bd2_roundCache = { round: -1, promise: null };
	});
	return promise;
}
// 卡池侧：窗口条目 → 共用卡池载荷（没有覆盖 now 的 ⇒ null，不硬凑过期档期）
async function ns_bd2_gacha(url, signal, tz = ns_bd2_TZ, now = nowMs()) {
	const at = ns_bwiki_nowOf(now);
	const data = await ns_bd2_windowsDataOf(url, signal, tz, at);
	const items = ns_bd2_itemsOf(data.windows);
	if (items.length === 0) return null;
	return ns_bwiki_wikitext_gachaPayload(items, tz, at, {});
}
//#endregion

//#region ⑤ 官方公告源（2026-12-03 起的**默认源**）：维护公告的 `Costume Pickup Schedule` 表
const ns_bd2o_TZ = ns_bd2_TZ;                       // 同一款游戏，渲染口径不变（Asia/Seoul）
const ns_bd2o_API = "https://webapi.browndust2.com/api";
const ns_bd2o_LIST_URL = ns_bd2o_API + "/notices?locale=en-us&page=0&limit=10&category=inspection";
const ns_bd2o_REFERER = "https://www.browndust2.com/en-us/news/";
// 来源标签：用户 2026-12-03 定「官方公告」（不按域名/语言起名）
const ns_bd2o_SOURCE_LABEL = "官方公告（英文）";
// 官网只有 16×16 favicon（放大发虚）⇒ 用 NEOWIZ 官方 iOS App 的 512×512 图标（App Store CDN）。
const ns_bd2o_ICON = "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/1f/50/dc/1f50dc12-47f3-f3f2-3aa0-13acfcbc0d95/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg";
// 解析结果缓存 6h：公告 2 周一次，窗口边界只在维护日变（旧源 24h 在新版公告当天会白板到次日）
const ns_bd2o_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const ns_bd2o_ROUND_TTL_MS = ns_bd2_ROUND_TTL_MS;
// 维护/更新公告（排除 "… Complete" 的维护结束通报）
// ⚠️ 2026-12-26：源站会把维护公告**改名**成 `… Routine Maintenance and Update (Edited)`（12-02、11-04 两篇
// 已经是这个形态）。旧正则只认 `Update` 结尾 ⇒ 现网会漏掉这两篇（卡池侧因此丢掉上一批仍在期的复刻池，
// 活动侧拿不到「After the December 2 maintenance」的锚点）。`… Complete`（维护结束通报）仍然排除。
const ns_bd2o_PATCH_SUBJECT_RE = /Routine Maintenance and Update(?:\s*\(Edited\))?\s*$/;
// `■ Maintenance Schedule: December 2, 9:50 PM (UTC) - December 3, 3:25 AM (UTC)`
const ns_bd2o_MAINT_RE = /Maintenance Schedule:\s*([A-Z][a-z]+)\s+(\d{1,2}),\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*\(UTC\)\s*-\s*([A-Z][a-z]+)\s+(\d{1,2}),\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*\(UTC\)/;
const ns_bd2o_MONTHS = { January: 0, February: 1, March: 2, April: 3, May: 4, June: 5, July: 6, August: 7, September: 8, October: 9, November: 10, December: 11 };
//#endregion

//#region ⑥ 官方公告纯解析（HTML/JSON → 窗口条目）
// 一段 HTML → 纯文本（`<br>` 与块级标签换行；实体解到够用为止；不引入 DOM）
function ns_bd2o_plainOf(html) {
	return String(html == null ? "" : html)
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/(div|p|li|tr|h[1-6]|td|th|span)>/gi, "\n")
		.replace(/<[^>]*>/g, " ")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/&lt;/g, "<")
		.replace(/&gt;/g, ">")
		.replace(/&quot;/g, "\"")
		.replace(/&#0?39;/g, "'")
		.replace(/[ \t]+/g, " ")
		.replace(/\n{2,}/g, "\n")
		.trim();
}
// 单元格 → 文本（`<strong>[NEW]</strong>` 之类只留字面）
function ns_bd2o_cellOf(cell) {
	return String(cell == null ? "" : cell)
		.replace(/<br\s*\/?>/gi, " ")
		.replace(/<[^>]*>/g, " ")
		.replace(/&nbsp;/g, " ")
		.replace(/&amp;/g, "&")
		.replace(/\s+/g, " ")
		.trim();
}
// 公告 JSON 文本 → 对象（列表与详情同一套，结构变了要抛）
function ns_bd2o_jsonOf(text) {
	const src = String(text == null ? "" : text);
	if (src.trim() === "") throw new Error("browndust2-official-list-changed:empty");
	let out;
	try {
		out = JSON.parse(src);
	} catch {
		throw new Error("browndust2-official-list-changed:bad-json");
	}
	if (!out || typeof out !== "object") throw new Error("browndust2-official-list-changed:bad-json");
	return out;
}
// 公告列表文本 → 维护/更新公告（按源站顺序 = 发布倒序；只留最近两版要用的字段）
function ns_bd2o_patchNoticesOf(text) {
	const data = ns_bd2o_jsonOf(text);
	const items = Array.isArray(data.items) ? data.items : null;
	if (!items) throw new Error("browndust2-official-list-changed:no-items");
	const out = [];
	for (const it of items) {
		if (!it || typeof it !== "object") continue;
		if (!it.id || !it.publishedAt) continue;
		if (!ns_bd2o_PATCH_SUBJECT_RE.test(String(it.subject == null ? "" : it.subject))) continue;
		out.push({ id: String(it.id), subject: String(it.subject), publishedAt: String(it.publishedAt) });
	}
	if (out.length === 0) throw new Error("browndust2-official-list-changed:no-patch");
	return out;
}
// 详情 JSON 文本 → `{ publishedAt, html }`（详情是扁平对象：`content` / `contentHtml` 在顶层）
function ns_bd2o_patchDetailOf(text) {
	const data = ns_bd2o_jsonOf(text);
	if (!data.id || !data.publishedAt) throw new Error("browndust2-official-patch-changed:bad-detail");
	const html = typeof data.contentHtml === "string" && data.contentHtml !== "" ? data.contentHtml : data.content;
	if (typeof html !== "string" || html === "") throw new Error("browndust2-official-patch-changed:bad-detail");
	return { id: String(data.id), publishedAt: String(data.publishedAt), html };
}
// 「December 2, 9:50 PM (UTC)」→ 绝对毫秒（公告里的时刻**已经是 UTC 墙钟**，无时区换算）
function ns_bd2o_utcOf(monthName, day, hour, minute, ampm) {
	const m = ns_bd2o_MONTHS[monthName];
	if (m == null) return NaN;
	let h = Number(hour) % 12;
	if (/pm/i.test(String(ampm))) h += 12;
	const ts = Date.UTC(2026, m, Number(day), h, Number(minute));
	return ts;
}
// 公告正文 → 维护窗口：`{ key: "December 2", endTs }`；`endTs` = 维护结束 = 新池开池时刻
function ns_bd2o_maintWindowOf(plain) {
	const m = ns_bd2o_MAINT_RE.exec(String(plain == null ? "" : plain));
	if (!m) throw new Error("browndust2-official-patch-changed:no-maintenance");
	const endTs = ns_bd2o_utcOf(m[6], m[7], m[8], m[9], m[10]);
	if (!Number.isFinite(endTs)) throw new Error("browndust2-official-patch-changed:no-maintenance");
	return { key: `${m[1]} ${m[2]}`, startTs: ns_bd2o_utcOf(m[1], m[2], m[3], m[4], m[5]), endTs };
}
// 公告正文 → `Costume Pickup Schedule` 表的行 `[{ period, name }]`（标题行/装备表都不收）
function ns_bd2o_scheduleRowsOf(html) {
	const src = String(html == null ? "" : html);
	const at = src.indexOf("Costume Pickup Schedule");
	if (at < 0) throw new Error("browndust2-official-patch-changed:no-schedule");
	const open = src.lastIndexOf("<table", at);
	const close = src.indexOf("</table>", at);
	if (open < 0 || close < 0 || close <= open) throw new Error("browndust2-official-patch-changed:no-schedule");
	const table = src.slice(open, close + 8);
	const rows = [];
	const trRe = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
	let tr;
	while ((tr = trRe.exec(table))) {
		const cells = [];
		const tdRe = /<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi;
		let td;
		while ((td = tdRe.exec(tr[1]))) cells.push(ns_bd2o_cellOf(td[1]));
		if (cells.length < 2) continue;                    // 标题行（colspan=3 的 th）
		const period = cells[0], name = cells[1];
		if (!period || !name) continue;
		rows.push({ period, name });
	}
	if (rows.length === 0) throw new Error("browndust2-official-patch-changed:no-schedule");
	return rows;
}
// 名称去标记：`[NEW]` / `[RERUN]` / `[LIMITED]`（可连写）只剥前缀，正文原样
function ns_bd2o_nameOf(text) {
	return String(text == null ? "" : text)
		.replace(/\[(?:NEW|RERUN|LIMITED)\]\s*/gi, "")
		.replace(/\s+/g, " ")
		.trim();
}
// 「Month D」→ 该 UTC 日 23:59（= 次日 08:59 KST，见文件头「推算」）；跨年按公告发布月修正
function ns_bd2o_dayEndOf(monthName, day, baseYear, baseMonth) {
	const m = ns_bd2o_MONTHS[monthName];
	if (m == null) return NaN;
	const year = m < baseMonth - 6 ? baseYear + 1 : (m > baseMonth + 6 ? baseYear - 1 : baseYear);
	return Date.UTC(year, m, Number(day), 23, 59);
}
// 档期文本 → `{ startTs, endTs }`（三种写法都收；拿不到的端点给 NaN）
function ns_bd2o_periodOf(text, maintMap, baseYear, baseMonth) {
	const t = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
	const fromMaint = /After the ([A-Z][a-z]+) (\d{1,2}) maintenance/.exec(t);
	const toMaint = /before the ([A-Z][a-z]+) (\d{1,2}) maintenance/.exec(t);
	const abs = [];
	const absRe = /([A-Z][a-z]+)\s+(\d{1,2}),\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*\(UTC\)/g;
	let m;
	while ((m = absRe.exec(t))) {
		const year = ns_bd2o_MONTHS[m[1]] < baseMonth - 6 ? baseYear + 1 : (ns_bd2o_MONTHS[m[1]] > baseMonth + 6 ? baseYear - 1 : baseYear);
		abs.push(Date.UTC(year, ns_bd2o_MONTHS[m[1]], Number(m[2]), (Number(m[3]) % 12) + (/pm/i.test(m[5]) ? 12 : 0), Number(m[4])));
	}
	let startTs = NaN, endTs = NaN;
	if (fromMaint) {
		const key = `${fromMaint[1]} ${fromMaint[2]}`;
		startTs = maintMap[key] == null ? NaN : maintMap[key];
	} else if (abs.length) {
		startTs = abs[0];
	}
	if (toMaint) endTs = ns_bd2o_dayEndOf(toMaint[1], toMaint[2], baseYear, baseMonth);
	else if (abs.length) endTs = abs[abs.length - 1];
	return { startTs, endTs };
}
// 最近两版维护公告 → 窗口条目（含上一批仍在期的复刻池）
// ⚠️ 档期表 `Costume Pickup Schedule` 是**最新一版公告**才必须有的（旧公告只用它的维护时刻去解
//    「After the <旧维护日> maintenance」这类起点；旧公告本身没有这张表也正常）。
function ns_bd2o_windowsOf(patches, tz = ns_bd2o_TZ) {
	const list = Array.isArray(patches) ? patches : [];
	if (list.length === 0) throw new Error("browndust2-official-patch-changed:no-patch");
	const parsed = list.map((p, i) => {
		const html = String(p && p.html == null ? "" : p.html);
		const plain = ns_bd2o_plainOf(html);
		let rows;
		if (i === 0) rows = ns_bd2o_scheduleRowsOf(html);   // 最新公告：没有档期表 ⇒ 结构变，抛
		else { try { rows = ns_bd2o_scheduleRowsOf(html); } catch { rows = []; } }
		return { maint: ns_bd2o_maintWindowOf(plain), rows };
	});
	const maintMap = {};
	for (const p of parsed) if (Number.isFinite(p.maint.endTs)) maintMap[p.maint.key] = p.maint.endTs;
	const out = [], seen = new Set();
	for (const p of parsed) {
		// 跨年修正的基准月 = 这次维护开始的 UTC 月（档期日期都在它附近）
		const base = new Date(p.maint.startTs);
		const baseYear = base.getUTCFullYear(), baseMonth = base.getUTCMonth();
		for (const row of p.rows) {
			const banner = ns_bd2o_nameOf(row.name);
			if (!banner) continue;
			const w = ns_bd2o_periodOf(row.period, maintMap, baseYear, baseMonth);
			if (!Number.isFinite(w.startTs) || !Number.isFinite(w.endTs) || !(w.endTs > w.startTs)) continue;
			const key = `${banner}|${w.startTs}|${w.endTs}`;
			if (seen.has(key)) continue;
			seen.add(key);
			out.push({
				banner,
				roles: "",
				startTs: w.startTs,
				endTs: w.endTs,
				// 源站原文：档期整句（公告只给这一句，不给「池名 + 起止」的行文本）
				raw: row.period,
				display: fmtWindow(w.startTs, w.endTs, tz)
			});
		}
	}
	if (out.length === 0) throw new Error("browndust2-official-patch-changed:no-window");
	return out;
}
//#endregion

//#region ⑦ 官方公告抓取器（契约同上：async (url, signal, tz, now = nowMs()) → 数据对象 | null）
let ns_bd2o_dataCache = null;                  // { url, at, windows }（6h 快照）
let ns_bd2o_roundCache = { round: -1, promise: null };
// 公告详情文本按 id 缓存（6h）：**卡池侧与活动侧共用** —— 同一轮里两侧都要读的维护公告只发一次请求
let ns_bd2o_noticeTextCache = new Map();      // id → { at, text }
function ns_bd2o_resetCache() {
	ns_bd2o_dataCache = null;
	ns_bd2o_roundCache = { round: -1, promise: null };
	ns_bd2o_noticeTextCache = new Map();
}
function ns_bd2o_detailUrlOf(id) { return `${ns_bd2o_API}/notices/${String(id)}?locale=en-us`; }
async function ns_bd2o_noticeTextOf(id, signal, now) {
	const key = String(id == null ? "" : id);
	const at = ns_bwiki_nowOf(now);
	const hit = ns_bd2o_noticeTextCache.get(key);
	if (hit && at - hit.at < ns_bd2o_CACHE_TTL_MS) return hit.text;
	const text = await fetchText(ns_bd2o_detailUrlOf(key), { mode: "proxy", referer: ns_bd2o_REFERER, signal });
	ns_bd2o_noticeTextCache.set(key, { at, text });
	return text;
}
// 一轮 = 列表 1 次 + 最近两版公告详情各 1 次（= 3 次）；结果缓存 6h
async function ns_bd2o_windowsDataOf(url, signal, tz, now) {
	const key = String(url == null ? "" : url).trim() || ns_bd2o_LIST_URL;
	const at = ns_bwiki_nowOf(now);
	const hit = ns_bd2o_dataCache;
	if (hit && hit.url === key && at - hit.at < ns_bd2o_CACHE_TTL_MS) return hit;
	const round = fetchRoundSeqOf();
	const rc = ns_bd2o_roundCache;
	if (fetchRoundActive() && rc.round === round && rc.promise && at - rc.at < ns_bd2o_ROUND_TTL_MS) return rc.promise;
	const promise = (async () => {
		const listText = await fetchText(ns_bd2o_LIST_URL, { mode: "proxy", referer: ns_bd2o_REFERER, signal });
		const notices = ns_bd2o_patchNoticesOf(listText).slice(0, 2);
		const patches = [];
		for (const n of notices) {
			patches.push(ns_bd2o_patchDetailOf(await ns_bd2o_noticeTextOf(n.id, signal, at)));
		}
		const windows = ns_bd2o_windowsOf(patches, tz);
		const value = { url: key, at, windows };
		ns_bd2o_dataCache = value;
		return value;
	})();
	ns_bd2o_roundCache = { round, at, promise };
	promise.catch(() => {
		if (ns_bd2o_roundCache.promise === promise) ns_bd2o_roundCache = { round: -1, promise: null };
	});
	return promise;
}
// 卡池侧：窗口条目 → 共用卡池载荷（没有覆盖 now 的 ⇒ null，不硬凑过期档期）
async function ns_bd2o_gacha(url, signal, tz = ns_bd2o_TZ, now = nowMs()) {
	const at = ns_bwiki_nowOf(now);
	const data = await ns_bd2o_windowsDataOf(url, signal, tz, at);
	const items = ns_bd2_itemsOf(data.windows);
	if (items.length === 0) return null;
	return ns_bwiki_wikitext_gachaPayload(items, tz, at, {});
}
//#endregion

//#region ⑨ 活动侧（2026-12-26 接入）：官方公告 API 的 event 分类
// ── 源站形态（2026-12-26 实测；夹具 test/fixtures/bd2-official-event-*）────────────────────
//   列表 `GET /api/notices?locale=en-us&page=0&limit=20&category=event`
//     → `{ items:[20 条], totalCount, page, totalPages }`，条目 = `{ id, subject, category, publishedAt, contentPreview }`
//     ⚠️ `contentPreview` 只有 200 字、**不含档期** ⇒ 正文必须逐篇取详情 `/api/notices/<id>?locale=en-us`。
//   两类帖子：
//     ① 汇总贴（subject = `🔔Events after the <Month> <D> (UTC) Update`）：一篇 8~10 个活动，
//        每个 = `- <活动名> will be held.`（或 `will be added.`）+ 下一行 `Event Period: <档期句>`；
//        少数条目导语不点名（`7. Toire Expo Season Event Boosting Mission`）⇒ 名称回退到编号小标题。
//        ⚠️ `Distribution Period:`（网店优惠券）**不是活动**，不收。
//     ② 独立贴（投票 / 答题 / 登录奖励 / 网店签到）：`📅|🗓️|■ <X> Period` 标签行 + 下一行档期句；
//        名称取 subject（剥前导 emoji）。中奖 / 结果公告没有档期标签 ⇒ 不产出（标题命中 winner/results/announcement 的**不抓详情**）。
//   档期句写法（全部实测，9 种）：
//     · `After the December 16 maintenance - before the January 13 maintenance`
//     · `After the December 16 maintenance - December 23, 11:59 PM (UTC)`
//     · `December 24, 12:00 AM (UTC) - before the December 30 maintenance`
//     · `After the December 2 maintenance - Available at all times`（终点未知 ⇒ 整条不产出）
//     · `December 24, 12:00 AM - December 30, 2:59 PM (UTC)`（**共享尾部时区**）
//     · `December 17 - December 23, 2:59 PM (UTC)`（起点只有日期）
//     · `December 21 (Mon) – December 27 (Sun), 2026, 14:59 UTC`（24 小时制 + 星期 + 句尾年份）
//     · `December 21 (Mon) – December 27 (Sun), 2026, 23:59 KST`（KST ⇒ 减 9 小时）
//     · `December 3, 2026 (after maintenance) – December 30, 2026, 2:59 PM (UTC)`
//     · `After the Dec 2 (UTC) maintenance - Before the Jan 27 (UTC) maintenance`（缩写月份）
//     · `After maintenance on Dec 2, 2026 – Before maintenance on Dec 30, 2026 (UTC)`
//   口径：
//     · 「维护后 / 维护前」的时刻**只在 inspection 公告里**（活动正文不写）⇒ 活动侧自己取维护锚点：
//       `limit=20` 的 inspection 列表 + 最近 4 版维护公告详情。⚠️ 与卡池侧那份 `limit=10` 的列表**不是同一个请求**
//       —— 12-24 的汇总贴还在写「After the December 2 maintenance」，10 条回看不到那么远。
//     · 「before the <Month> <D> maintenance」⇒ 该 **UTC** 日 23:59（与卡池侧 `ns_bd2o_dayEndOf` 同一口径）。
//     · 查不到维护锚点 ⇒ 起点未知（不猜钟点）：`coversNow` 不认它，但悬停/数组仍列出（`includeOpenStart`）。
//     · `Available at all times` ⇒ 终点未知 ⇒ 整条不产出（不以「没结束」当「永远在开」）。
//   请求预算（一轮、冷缓存）：活动列表 1 + 汇总贴 ≤5 + 独立贴 ≤12 + 维护列表 1 + 维护详情 ≤4；6h 缓存 + 轮内共享 ⇒ 稳态 0 次。
const ns_bd2e_TZ = ns_bd2o_TZ;
const ns_bd2e_LIST_URL = ns_bd2o_API + "/notices?locale=en-us&page=0&limit=20&category=event";
const ns_bd2e_MAINT_LIST_URL = ns_bd2o_API + "/notices?locale=en-us&page=0&limit=20&category=inspection";
const ns_bd2e_SOURCE_LABEL = ns_bd2o_SOURCE_LABEL;
const ns_bd2e_CACHE_TTL_MS = ns_bd2o_CACHE_TTL_MS;
const ns_bd2e_ROUND_TTL_MS = ns_bd2o_ROUND_TTL_MS;
const ns_bd2e_MAX_ROUNDS = 5;                     // 汇总贴最多回看 5 篇（当期 + 跨维护期的长档活动）
const ns_bd2e_MAX_SINGLE = 12;                    // 独立贴最多 12 篇
const ns_bd2e_MAX_MAINT = 4;                      // 维护锚点最多 4 版
const ns_bd2e_SUMMARY_RE = /Events after the .+ Update/i;
const ns_bd2e_SKIP_SUBJECT_RE = /winner|results|announcement/i;
const ns_bd2e_MONTHS = {
	january: 0, jan: 0, february: 1, feb: 1, march: 2, mar: 2, april: 3, apr: 3, may: 4,
	june: 5, jun: 5, july: 6, jul: 6, august: 7, aug: 7, september: 8, sept: 8, sep: 8,
	october: 9, oct: 9, november: 10, nov: 10, december: 11, dec: 11
};
function ns_bd2e_monthOf(name) {
	const k = String(name == null ? "" : name).toLowerCase().replace(/\.$/, "");
	return Object.prototype.hasOwnProperty.call(ns_bd2e_MONTHS, k) ? ns_bd2e_MONTHS[k] : null;
}
// 公告发布时刻 → 补年基准（`{ year, month }`，UTC）
function ns_bd2e_baseOf(publishedAt) {
	const t = Date.parse(String(publishedAt == null ? "" : publishedAt));
	if (!Number.isFinite(t)) return null;
	const d = new Date(t);
	return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
}
// 没写年份的月日 → 年份（按发布月前后 6 个月修正跨年；写了年份就用写的）
// ⚠️ 一律走共用 `inferYear` / `YEAR_HINT_MONTH_GAP`（不写本地 yearOf 副本；静态守卫见 cases-rule-lint）。
function ns_bd2e_yearAt(month0, base, explicit) {
	if (explicit) return explicit;
	if (!base) return null;
	const hint = { y: base.year, mo: base.month + 1 };            // base 的 month 是 0-based，hint 是 1-based
	const y0 = inferYear(null, month0 + 1, hint);
	if (y0 == null) return null;
	// 镜像：月份比线索月早 6 个月以上 ⇒ 其实是次年（与 gongguo 同一口径）
	return (month0 + 1) < hint.mo - YEAR_HINT_MONTH_GAP ? y0 + 1 : y0;
}
function ns_bd2e_keyOf(year, month, day) { return year * 10000 + month * 100 + day; }
// 档期句的时区：写了 `KST` 就是 KST 墙钟（减 9 小时），否则按 UTC（公告默认口径）
function ns_bd2e_zoneOf(sentence) { return /\bKST\b/.test(String(sentence == null ? "" : sentence)) ? 9 * 3600e3 : 0; }
function ns_bd2e_clockOf(year, month, day, hour, minute, ampm) {
	let h = Number(hour) % 12;
	if (/pm/i.test(String(ampm == null ? "" : ampm))) h += 12;
	return Date.UTC(year, month, day, h, Number(minute));
}
// 公告 JSON 文本 → 对象（结构变了要抛）
function ns_bd2e_jsonOf(text) {
	const src = String(text == null ? "" : text);
	if (src.trim() === "") throw new Error("browndust2-official-event-changed:empty");
	let out;
	try { out = JSON.parse(src); } catch { throw new Error("browndust2-official-event-changed:bad-json"); }
	if (!out || typeof out !== "object") throw new Error("browndust2-official-event-changed:bad-json");
	return out;
}
// 活动列表文本 → `[{ id, subject, publishedAt, summary }]`（按源站顺序 = 发布倒序）
function ns_bd2e_noticesOf(text) {
	const data = ns_bd2e_jsonOf(text);
	const items = Array.isArray(data.items) ? data.items : null;
	if (!items) throw new Error("browndust2-official-event-changed:no-items");
	const out = [];
	for (const it of items) {
		if (!it || typeof it !== "object") continue;
		if (!it.id || !it.publishedAt) continue;
		const subject = String(it.subject == null ? "" : it.subject);
		if (!subject) continue;
		out.push({ id: String(it.id), subject, publishedAt: String(it.publishedAt), summary: ns_bd2e_SUMMARY_RE.test(subject) });
	}
	if (out.length === 0) throw new Error("browndust2-official-event-changed:no-items");
	return out;
}
// 详情 JSON 文本 → `{ id, subject, publishedAt, html }`
function ns_bd2e_detailOf(text) {
	const data = ns_bd2e_jsonOf(text);
	if (!data.id || !data.publishedAt) throw new Error("browndust2-official-event-changed:bad-detail");
	const html = typeof data.contentHtml === "string" && data.contentHtml !== "" ? data.contentHtml : data.content;
	if (typeof html !== "string" || html === "") throw new Error("browndust2-official-event-changed:bad-detail");
	return { id: String(data.id), subject: String(data.subject == null ? "" : data.subject), publishedAt: String(data.publishedAt), html };
}
// 正文 HTML → 行（与卡池侧同一套 `ns_bd2o_plainOf`）
function ns_bd2e_linesOf(html) {
	return ns_bd2o_plainOf(html).split("\n").map((s) => s.trim()).filter(Boolean);
}
// 维护公告正文 → `{ startKey, endKey, startTs, endTs }`（年份按发布时刻补；两个键都给，
// 因为活动正文既写「After the December 2 maintenance」也写「December 3, 2026 (after maintenance)」）
function ns_bd2e_maintWindowOf(plain, publishedAt) {
	const m = ns_bd2o_MAINT_RE.exec(String(plain == null ? "" : plain));
	if (!m) throw new Error("browndust2-official-event-changed:no-maintenance");
	const base = ns_bd2e_baseOf(publishedAt);
	const sMonth = ns_bd2e_monthOf(m[1]), eMonth = ns_bd2e_monthOf(m[6]);
	if (!base || sMonth == null || eMonth == null) throw new Error("browndust2-official-event-changed:no-maintenance");
	const sYear = ns_bd2e_yearAt(sMonth, base, 0), eYear = ns_bd2e_yearAt(eMonth, base, 0);
	if (sYear == null || eYear == null) throw new Error("browndust2-official-event-changed:no-maintenance");
	const startTs = ns_bd2e_clockOf(sYear, sMonth, Number(m[2]), m[3], m[4], m[5]);
	const endTs = ns_bd2e_clockOf(eYear, eMonth, Number(m[7]), m[8], m[9], m[10]);
	if (!Number.isFinite(startTs) || !Number.isFinite(endTs)) throw new Error("browndust2-official-event-changed:no-maintenance");
	return {
		startKey: ns_bd2e_keyOf(sYear, sMonth, Number(m[2])),
		endKey: ns_bd2e_keyOf(eYear, eMonth, Number(m[7])),
		startTs, endTs
	};
}
// 档期句一端 → 绝对毫秒（拿不到 ⇒ null；`isEnd` 只决定「只有日期」时补 23:59 还是 00:00）
function ns_bd2e_pointOf(text, isEnd, ctx) {
	const c = ctx || {};
	const raw = String(text == null ? "" : text).trim();
	if (!raw) return null;
	if (/available at all times/i.test(raw)) return null;              // 终点未知
	const md = /([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:,\s*(\d{4}))?/.exec(raw);
	if (!md) return null;
	const month = ns_bd2e_monthOf(md[1]);
	if (month == null) return null;
	const day = Number(md[2]);
	if (day < 1 || day > 31) return null;
	const year = ns_bd2e_yearAt(month, c.base, md[3] ? Number(md[3]) : (c.year || 0));
	if (year == null) return null;
	if (/maintenance/i.test(raw)) {
		// 相对维护：起点 = 该次维护的**结束**时刻（查不到 ⇒ 起点未知，不猜钟点）；终点 = 该 UTC 日 23:59
		if (/\bafter\b/i.test(raw)) {
			const hit = c.maint ? c.maint[ns_bd2e_keyOf(year, month, day)] : undefined;
			return hit == null ? null : hit;
		}
		if (/\bbefore\b/i.test(raw)) return Date.UTC(year, month, day, 23, 59);
		return null;
	}
	const rest = raw.slice(md.index + md[0].length).replace(/\([^)]*\)/g, " ").replace(/\s+,/g, ",");
	const tm = /(\d{1,2}):(\d{2})\s*(AM|PM)?/i.exec(rest);
	let h, mi;
	if (tm) {
		h = Number(tm[1]); mi = Number(tm[2]);
		const ap = tm[3] ? tm[3].toUpperCase() : "";
		if (ap === "AM") h = h % 12;
		else if (ap === "PM") h = (h % 12) + 12;
		if (h > 23 || mi > 59) return null;
	} else { h = isEnd ? 23 : 0; mi = isEnd ? 59 : 0; }
	return Date.UTC(year, month, day, h, mi) - (c.zone || 0);
}
// 档期句 → `{ startTs, endTs, raw, display }`（终点未知 / 起止倒挂 ⇒ null）
function ns_bd2e_windowOf(text, ctx, tz = ns_bd2e_TZ) {
	const raw = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
	const m = /\s+[-–—~]\s+/.exec(raw);
	if (!m) return null;
	const ym = /\b(20\d{2})\b/.exec(raw);
	const c = { base: ctx && ctx.base, maint: ctx && ctx.maint, zone: ns_bd2e_zoneOf(raw), year: ym ? Number(ym[1]) : 0 };
	const startTs = ns_bd2e_pointOf(raw.slice(0, m.index), false, c);
	const endTs = ns_bd2e_pointOf(raw.slice(m.index + m[0].length), true, c);
	if (endTs == null) return null;
	if (startTs != null && !(endTs > startTs)) return null;
	return { startTs, endTs, raw, display: startTs != null ? fmtWindow(startTs, endTs, tz) : raw };
}
// 汇总贴里一个条目的名称：`Event Period:` 往上找最近的 `- X will be held.` 或编号小标题
function ns_bd2e_roundNameOf(lines, at) {
	for (let j = at - 1; j >= 0 && j >= at - 8; j--) {
		const line = lines[j];
		if (/^Event Period:/i.test(line)) break;                        // 上一个条目，别越界
		let m = /^-\s*(.+?)\s+will be (?:held|added)\.?$/i.exec(line);
		if (m) return ns_bd2o_nameOf(m[1]);
		m = /^(\d{1,2})\.\s+(.+)$/.exec(line);
		if (m) return ns_bd2o_nameOf(m[2]);
	}
	return "";
}
// 汇总贴 → 条目事实（**一篇都没有 `Event Period:` ⇒ 抛**，那是结构变了，不是「这期没活动」）
function ns_bd2e_roundItemsOf(detail, ctx, tz = ns_bd2e_TZ) {
	const lines = ns_bd2e_linesOf(detail && detail.html);
	if (lines.length === 0) throw new Error("browndust2-official-event-changed:no-body");
	const out = [];
	let found = 0;
	for (let i = 0; i < lines.length; i++) {
		const m = /^Event Period:\s*(.+)$/i.exec(lines[i]);
		if (!m) continue;                                             // `Distribution Period:` 不匹配
		found++;
		const name = ns_bd2e_roundNameOf(lines, i);
		if (!name) continue;
		const win = ns_bd2e_windowOf(m[1], ctx, tz);
		if (!win) continue;
		out.push({ _i: out.length, event: name, category: "", startTs: win.startTs, endTs: win.endTs, raw: win.raw, display: win.display });
	}
	if (found === 0) throw new Error("browndust2-official-event-changed:no-period");
	return out;
}
// 独立贴的档期标签行（`📅 Finals Period` / `🗓️ Event Period` / `■ Event Period`）→ 标签文本；不是标签 ⇒ ""
function ns_bd2e_labelOf(line) {
	const s = String(line == null ? "" : line).replace(/^[^\p{L}]+/u, "").replace(/\s+/g, " ").trim();
	if (/^Distribution Period$/i.test(s)) return "";
	return /^(?:[A-Z][A-Za-z-]*\s+)*Period$/.test(s) ? s : "";
}
function ns_bd2e_subjectNameOf(subject) {
	return String(subject == null ? "" : subject).replace(/^[^\p{L}\p{N}]+/u, "").replace(/\s+/g, " ").trim();
}
// 独立贴 → 至多一条（第一个档期标签）；没有标签（中奖 / 纯通知）⇒ 空数组，**不抛**
function ns_bd2e_singleItemsOf(detail, ctx, tz = ns_bd2e_TZ) {
	const lines = ns_bd2e_linesOf(detail && detail.html);
	if (lines.length === 0) throw new Error("browndust2-official-event-changed:no-body");
	const name = ns_bd2e_subjectNameOf(detail && detail.subject);
	for (let i = 0; i < lines.length - 1; i++) {
		const label = ns_bd2e_labelOf(lines[i]);
		if (!label) continue;
		const win = ns_bd2e_windowOf(lines[i + 1], ctx, tz);
		if (!win) continue;
		return [{ _i: 0, event: name || label, category: "", startTs: win.startTs, endTs: win.endTs, raw: win.raw, display: win.display }];
	}
	return [];
}
// 维护锚点：`{ "YYYYMMDD": 维护结束时刻 }`（列表 1 + 最近 4 版详情；单篇失败不整体崩，全失败才抛）
let ns_bd2e_maintCache = null;                 // { at, map }
let ns_bd2e_maintRound = { round: -1, at: 0, promise: null };
async function ns_bd2e_maintDataOf(signal, now) {
	const at = ns_bwiki_nowOf(now);
	const hit = ns_bd2e_maintCache;
	if (hit && at - hit.at < ns_bd2e_CACHE_TTL_MS) return hit.map;
	const round = fetchRoundSeqOf();
	const rc = ns_bd2e_maintRound;
	if (fetchRoundActive() && rc.round === round && rc.promise && at - rc.at < ns_bd2e_ROUND_TTL_MS) return rc.promise;
	const promise = (async () => {
		const listText = await fetchText(ns_bd2e_MAINT_LIST_URL, { mode: "proxy", referer: ns_bd2o_REFERER, signal });
		const notices = ns_bd2o_patchNoticesOf(listText).slice(0, ns_bd2e_MAX_MAINT);
		const map = {};
		let firstErr = null, ok = 0;
		for (const n of notices) {
			let text;
			try { text = await ns_bd2o_noticeTextOf(n.id, signal, at); }
			catch (e) { if (!firstErr) firstErr = e; continue; }
			const d = ns_bd2o_patchDetailOf(text);
			const w = ns_bd2e_maintWindowOf(ns_bd2o_plainOf(d.html), d.publishedAt);
			map[w.startKey] = w.endTs;
			map[w.endKey] = w.endTs;
			ok++;
		}
		if (ok === 0 && firstErr) throw firstErr;
		return map;
	})();
	ns_bd2e_maintRound = { round, at, promise };
	promise.then(
		(map) => { ns_bd2e_maintCache = { at, map }; },
		() => { if (ns_bd2e_maintRound.promise === promise) ns_bd2e_maintRound = { round: -1, at: 0, promise: null }; }
	);
	return promise;
}
// 一轮：维护锚点 + 活动列表 1 + 汇总贴 ≤5 + 独立贴 ≤12 的详情；结果缓存 6h、轮内共享
let ns_bd2e_dataCache = null;                  // { url, at, items }
let ns_bd2e_roundCache = { round: -1, at: 0, promise: null };
function ns_bd2e_resetCache() {
	ns_bd2e_dataCache = null;
	ns_bd2e_roundCache = { round: -1, at: 0, promise: null };
	ns_bd2e_maintCache = null;
	ns_bd2e_maintRound = { round: -1, at: 0, promise: null };
	ns_bd2o_noticeTextCache = new Map();          // 与卡池侧共用的详情文本缓存
}
async function ns_bd2e_itemsDataOf(url, signal, tz, now) {
	const key = String(url == null ? "" : url).trim() || ns_bd2e_LIST_URL;
	const at = ns_bwiki_nowOf(now);
	const hit = ns_bd2e_dataCache;
	if (hit && hit.url === key && at - hit.at < ns_bd2e_CACHE_TTL_MS) return hit.items;
	const round = fetchRoundSeqOf();
	const rc = ns_bd2e_roundCache;
	if (fetchRoundActive() && rc.round === round && rc.promise && at - rc.at < ns_bd2e_ROUND_TTL_MS) return rc.promise;
	const promise = (async () => {
		const maint = await ns_bd2e_maintDataOf(signal, at);
		const listText = await fetchText(ns_bd2e_LIST_URL, { mode: "proxy", referer: ns_bd2o_REFERER, signal });
		const notices = ns_bd2e_noticesOf(listText);
		const rounds = notices.filter((n) => n.summary).slice(0, ns_bd2e_MAX_ROUNDS);
		const singles = notices.filter((n) => !n.summary && !ns_bd2e_SKIP_SUBJECT_RE.test(n.subject)).slice(0, ns_bd2e_MAX_SINGLE);
		const items = [], seen = new Set();
		let firstErr = null, ok = 0;
		for (const n of rounds.concat(singles)) {
			let text;
			try { text = await ns_bd2o_noticeTextOf(n.id, signal, at); }
			catch (e) { if (!firstErr) firstErr = e; continue; }      // 单篇抓取失败不整体崩
			const detail = ns_bd2e_detailOf(text);                     // 结构坏 ⇒ 抛（不吞）
			const ctx = { base: ns_bd2e_baseOf(detail.publishedAt), maint };
			const list = n.summary ? ns_bd2e_roundItemsOf(detail, ctx, tz) : ns_bd2e_singleItemsOf(detail, ctx, tz);
			ok++;
			for (const it of list) {
				const k = `${it.event}|${it.startTs}|${it.endTs}`;
				if (seen.has(k)) continue;
				seen.add(k);
				items.push(Object.assign({}, it, { _i: items.length }));
			}
		}
		if (ok === 0 && firstErr) throw firstErr;
		if (items.length === 0) throw new Error("browndust2-official-event-changed:no-window");
		return items;
	})();
	ns_bd2e_roundCache = { round, at, promise };
	promise.then(
		(items) => { ns_bd2e_dataCache = { url: key, at, items }; },
		() => { if (ns_bd2e_roundCache.promise === promise) ns_bd2e_roundCache = { round: -1, at: 0, promise: null }; }
	);
	return promise;
}
// 活动侧：条目事实 → 共用活动载荷（外显只认两端明确的在期条目；起点未知的仍进悬停/数组）
async function ns_bd2e_events(url, signal, tz = ns_bd2e_TZ, now = nowMs()) {
	const at = ns_bwiki_nowOf(now);
	const items = await ns_bd2e_itemsDataOf(url, signal, tz, at);
	if (items.length === 0) return null;
	return ns_bwiki_eventPayload(items, tz, at, 0, "browndust2", { includeOpenStart: true });
}
//#endregion

//#region ⑩ 条目登记（卡池 + 活动，2026-12-26 起两侧都有源）
// 默认源 = 官方公告 API（2026-12-03 换源）；bannerhistory 降为**手动备选**，标签不变（仍要能证明它认得旧源）。
// 活动侧 = 同一 API 的 event 分类（2026-12-26 接入）⇒ 两侧都配置，不再出厂隐藏。
registerSource({
	id: "browndust2",
	defaultHidden: false,
	tz: ns_bd2o_TZ,
	name: "棕色尘埃2·国际服",
	icon: ns_bd2o_ICON,
	url: ns_bd2o_LIST_URL,
	source: ns_bd2o_SOURCE_LABEL,
	eventUrl: ns_bd2e_LIST_URL,
	eventSource: ns_bd2e_SOURCE_LABEL,
	altSources: [{ label: ns_bd2_SOURCE_LABEL, url: ns_bd2_URL, fetcher: "bd2-bannerhistory" }]
});
GACHA_FETCHERS["browndust2"] = (url, signal, tz, now) => ns_bd2o_gacha(url, signal, tz, now);
EVENT_FETCHERS["browndust2"] = Object.assign(EVENT_FETCHERS["browndust2"] || {}, {
	default: (url, signal, tz, now) => ns_bd2e_events(url, signal, tz, now)
});
// 备选源：旧 bannerhistory.app 解析器原样保留（它仍要能被切到并解析）
GACHA_FETCHERS["bd2-bannerhistory"] = (url, signal, tz, now) => ns_bd2_gacha(url, signal, tz, now);
//#endregion
