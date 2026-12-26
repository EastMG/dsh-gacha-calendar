// src/client/30-game-happyelements.js —— 乐元素 / Happy Elements：白银之城（Silver Palace，silver）
//
// 源：官网新闻 API（官网 Nuxt 前端自己用的接口；robots.txt 全允许）
//   GET https://www.silverpalace.cn/server/index.php/home/news_list?lang=zh-cn&type=events&page=1&size=10
//   GET https://www.silverpalace.cn/server/index.php/home/news_detail?id=<id>
//   列表按 show_time 倒序、服务端每页固定回 10 条（size 参数被忽略）、data.total_page 给总页数；
//   show_time 是 Unix 秒。响应**没有 Access-Control-Allow-Origin** ⇒ 走宿主代理（域名已登记
//   src/index.js 的 PROXY_ALLOW_HOSTS）。
//
// ── 两侧各取什么 ───────────────────────────────────────────────────────────────────
//   卡池侧：events 分类里标题形如「X」限时剧目开场 / 「X」限时独白开场 的两类公告（开服 1.0 各 1 篇）：
//     · 剧目（角色池，消耗「审视弹」）：「蝼蚁的复仇」限定5星角色「灰姑娘」+ 4星「边沁」「尔阁」「法索」；
//     · 独白（动机池，消耗「解谜弹」）：「她心、炉芯」限定5星动机「石中流火之谜」+ 4星「办公室之谜」
//       「假真心之谜」「心跳率之谜」。
//     正文 ◇【开放时间】 下一行是档期；◇【概率提升角色】/◇【概率提升动机】 下一行的「…」名单 = roles。
//   活动侧：同一列表里**带 ◇【活动时间】 或 ◇【开启时间】 标签**的其余公告：
//     · 「拾星入夜」活动说明（1.0版本更新后 ~ 2027年1月25日5:59:59（UTC+8））
//     · 「侦探行令」说明（1.0版本更新后 ~ 2027/2/17 3:59:59(服务器时间)）
//     ◇【上架时间】（特惠礼包上新一览）不是活动 ⇒ 不收；版本日历（只有图）/ 充值返还（无窗口标签）
//     自然不产出。标题层面的 skip 只用于省请求（不抓已知非活动帖的详情），详情里仍按标签严格判定。
//   ⚠️ 两类「开场」公告**只进卡池侧、不重复进活动侧**（活动侧按标题排除）。
//
// ── 时区口径：服务器时间 = UTC+8（Asia/Shanghai）────────────────────────────────────
//   实测同一批官方公告里（UTC+8）与（服务器时间）混用、指向同一时区：
//     · 官网 FAQ（公告 id=28）：「2026年12月14日11:00正式开服」（UTC+8，全球公测 03:00 UTC）；
//     · 「侦探行令」写「每天服务器时间 04:00 更新」（= 20:00 UTC）；第三方攻略核对一致
//       （https://allthings.how/silver-palace-server-time-is-utc-8-when-the-daily-and-weekly-resets-hit/）。
//   服务器时间后缀与显式 UTC+8 都按 Asia/Shanghai 换算；若将来出现 UTC±N，按显式偏移换算。
//
// ── 「服务器开放后 / 1.0版本更新后」的起点锚（**不猜钟点**）──────────────────────────
//   1.0 开服两张「限时剧目 / 限时独白」与两篇活动公告的起点都写成相对表述：
//     服务器开放后 / 1.0版本更新后。官方 FAQ 明确写「2026年12月14日11:00正式开服」
//     ⇒ 这两个 token 锚定到 **2026-12-14 11:00（UTC+8）**（= 开服时刻，也是 1.0 版本更新后）。
//     其它版本标签（如将来的 1.1版本更新后）没有可查的绝对时刻 ⇒ startTs = null（起点未知，
//     不算已开始；仍进悬停/数组）——与全仓口径一致，不写死任何未公布的更新时间。
//   源站原文留在 raw 里（服务器开放后 ~ 2027年1月4日 11:59:59（服务器时间）），
//   悬停按 HOVER_RELATIVE_WINDOW_RE 原文显示（已把「服务器开放后」收进那份唯一词表）。
//
// ── 失败语义（与全仓一致）──────────────────────────────────────────────────────────
//   · 列表/详情 HTTP 非 2xx ⇒ fetchText 抛；
//   · JSON 坏 / code≠0 / 缺 data.list / 列表无有效条目 ⇒ 抛 silver-official-changed:*；
//   · 详情缺 id/title/content ⇒ 抛 silver-official-changed:bad-detail；
//   · 开场公告详情里找不到 ◇【开放时间】 或其档期解不出 ⇒ 抛 silver-official-changed:no-window / bad-window；
//   · 单篇详情**抓取失败**容忍（记 firstErr，其余继续）；全部详情失败 ⇒ 抛 firstErr；
//   · 解析出窗口但没有覆盖 now 的 ⇒ null（未公布，不硬凑过期档期）。
//
// ── 请求预算 ───────────────────────────────────────────────────────────────────────
//   一轮 = events 列表 1 次 + 候选详情（开服 2 篇卡池 + 3 篇活动 = 5 次）；解析结果缓存 6h、
//   同轮两侧共享（卡池侧与活动侧调同一个 loader，只发一份请求）；若第 1 页没找到在期档期且
//   total_page > 1 才补 page=2（上限 2 页）。夹具（2026-12-26 真抓）见 test/fixtures/silver-news-*。

//#region ① 常量
const ns_silver_TZ = "Asia/Shanghai";
const ns_silver_REFERER = "https://www.silverpalace.cn/zh-cn/news";
const ns_silver_LIST_URL = "https://www.silverpalace.cn/server/index.php/home/news_list?lang=zh-cn&type=events&page=1&size=10";
const ns_silver_DETAIL_URL_PREFIX = "https://www.silverpalace.cn/server/index.php/home/news_detail?id=";
const ns_silver_SOURCE_LABEL = "官网新闻";
const ns_silver_ICON = "https://www.silverpalace.cn/apple-touch-icon.png";
const ns_silver_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const ns_silver_ROUND_TTL_MS = 30000;
const ns_silver_MAX_PAGES = 2;
const ns_silver_MAX_GACHA_DETAILS = 6;
const ns_silver_MAX_EVENT_DETAILS = 6;
// 开服锚点（官方 FAQ id=28：2026年12月14日11:00正式开服，UTC+8）
const ns_silver_OPEN_Y = 2026, ns_silver_OPEN_MO = 12, ns_silver_OPEN_D = 14, ns_silver_OPEN_H = 11, ns_silver_OPEN_MI = 0;
// 「X」限时剧目/独白开场（卡池）
const ns_silver_GACHA_TITLE_RE = /^「([^」]+)」\s*限时(剧目|独白)开场$/;
// 活动侧省请求用的标题排除（不是活动本体：卡池帖 / 版本日历 / 充值返还 / 礼包商城上架）；
// 真判据仍是详情里的 ◇【活动时间】/◇【开启时间】 标签。
const ns_silver_EVENT_SKIP_TITLE_RE = /版本日历|充值返还|特惠|礼包|商城|上架/;
//#endregion

//#region ② 纯解析：JSON / HTML 行 / 标签 / 档期
function ns_silver_jsonOf(text) {
	const src = String(text == null ? "" : text);
	if (src.trim() === "") throw new Error("silver-official-changed:empty");
	let out;
	try { out = JSON.parse(src); } catch { throw new Error("silver-official-changed:bad-json"); }
	if (!out || typeof out !== "object" || Array.isArray(out)) throw new Error("silver-official-changed:bad-json");
	return out;
}
// 列表 JSON → { items: [{ id, title, category, showTime, publishDate }], totalPage }
function ns_silver_listOf(text) {
	const data = ns_silver_jsonOf(text);
	if (Number(data.code) !== 0) throw new Error("silver-official-changed:code");
	const d = data.data;
	if (!d || typeof d !== "object" || !Array.isArray(d.list)) throw new Error("silver-official-changed:no-list");
	const items = [];
	for (const it of d.list) {
		if (!it || typeof it !== "object") continue;
		const id = String(it.id == null ? "" : it.id).trim();
		const title = String(it.title == null ? "" : it.title).replace(/\s+/g, " ").trim();
		if (!id || !title) continue;
		items.push({
			id,
			title,
			category: String(it.category == null ? "" : it.category),
			showTime: Number(it.show_time) || 0,
			publishDate: String(it.publish_date == null ? "" : it.publish_date)
		});
	}
	if (items.length === 0) throw new Error("silver-official-changed:no-list");
	return { items, totalPage: Math.max(1, Math.floor(Number(d.total_page) || 1)) };
}
// 详情 JSON → { id, title, category, html, publishDate, showTime }
function ns_silver_detailOf(text) {
	const data = ns_silver_jsonOf(text);
	if (Number(data.code) !== 0) throw new Error("silver-official-changed:bad-detail");
	const d = data.data;
	if (!d || typeof d !== "object") throw new Error("silver-official-changed:bad-detail");
	const id = String(d.id == null ? "" : d.id).trim();
	const title = String(d.title == null ? "" : d.title).replace(/\s+/g, " ").trim();
	const html = typeof d.content === "string" ? d.content : "";
	if (!id || !title || html.trim() === "") throw new Error("silver-official-changed:bad-detail");
	return {
		id,
		title,
		category: String(d.category == null ? "" : d.category),
		html,
		publishDate: String(d.publish_date == null ? "" : d.publish_date),
		showTime: Number(d.show_time) || 0
	};
}
// 正文 HTML → 行（块级标签与 <br> 转换行；实体解码后压空白、去空行）
function ns_silver_linesOf(html) {
	const s = String(html == null ? "" : html)
		.replace(/<br\s*\/?>/gi, "\n")
		.replace(/<\/(?:p|div|h[1-6]|li|tr|section|article)\s*>/gi, "\n")
		.replace(/<(?:p|div|h[1-6]|li|tr|section|article)\b[^>]*>/gi, "\n")
		.replace(/<[^>]*>/g, " ");
	return decodeExtra(s).split("\n")
		.map((x) => x.replace(/\s+/g, " ").trim())
		.filter(Boolean);
}
// 形如 ◇【开放时间】 的标签行 → { label, rest }；不是标签行 ⇒ null
function ns_silver_labelLineOf(line) {
	const m = /^[◇◆\s]*[【\[]\s*([^】\]]{1,12})\s*[】\]]\s*(.*)$/.exec(String(line == null ? "" : line).trim());
	return m ? { label: m[1].trim(), rest: m[2].trim() } : null;
}
// 档期文本 → { start, end, raw }（按 ~ / ～ / 〜 分两端）；没有分隔符 ⇒ null
function ns_silver_splitRangeOf(text) {
	const s = String(text == null ? "" : text).replace(/\s+/g, " ").trim();
	const m = /\s*[~～〜]\s*/.exec(s);
	if (!m) return null;
	return { start: s.slice(0, m.index).trim(), end: s.slice(m.index + m[0].length).trim(), raw: s };
}
// 档期后缀里的显式 UTC 偏移（+480 分钟形态）；没写或只写「服务器时间」⇒ 用源站时区 tz
function ns_silver_zoneOf(text, tz) {
	const m = /UTC\s*([+-])\s*(\d{1,2})(?:\s*[:：]?\s*(\d{2}))?/i.exec(String(text == null ? "" : text));
	if (m) {
		const mins = Number(m[2]) * 60 + (m[3] ? Number(m[3]) : 0);
		return (m[1] === "-" ? "-" : "+") + mins;
	}
	return tz;
}
function ns_silver_launchTsOf(tz = ns_silver_TZ) {
	return sourceInstant(ns_silver_OPEN_Y, ns_silver_OPEN_MO, ns_silver_OPEN_D, ns_silver_OPEN_H, ns_silver_OPEN_MI, tz);
}
// 档期一端 → 绝对毫秒（拿不到 ⇒ null）。opts = { tz, launchTs }
function ns_silver_pointOf(token, isEnd, opts) {
	const o = opts || {};
	const tz = o.tz || ns_silver_TZ;
	const s = String(token == null ? "" : token).replace(/\s+/g, " ").trim();
	if (!s) return null;
	// 开服 / 1.0 版本更新后 = 官方 FAQ 的开服时刻（见文件头）；其它版本标签 ⇒ 起点未知
	if (/^(?:服务器开放后|1\.0\s*版本更新后)$/.test(s)) {
		return o.launchTs != null ? o.launchTs : ns_silver_launchTsOf(tz);
	}
	const m = /^(\d{4})\s*(?:年|\/|-|\.)\s*(\d{1,2})\s*(?:月|\/|-|\.)\s*(\d{1,2})\s*日?/.exec(s);
	if (!m) return null;
	const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
	if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
	const rest = s.slice(m[0].length).trim();
	const tm = /^(\d{1,2})\s*[:：]\s*(\d{2})(?:\s*[:：]\s*(\d{2}))?/.exec(rest);
	let h, mi;
	if (tm) {
		h = Number(tm[1]); mi = Number(tm[2]);
		if (h > 23 || mi > 59) return null;
	} else {
		// 相对表述但没有钟点（如 2026年12月14日 版本更新后）⇒ 不猜钟点；纯日期才用 00:00 / 23:59
		const tail = rest.replace(/[（(][^）)]*[）)]/g, "").trim();
		if (/版本更新后|维护后|开服后|更新后|维护结束后/.test(tail)) return null;
		h = isEnd ? 23 : 0;
		mi = isEnd ? 59 : 0;
	}
	const zone = ns_silver_zoneOf(s, tz);
	return sourceInstant(y, mo, d, h, mi, zone);
}
// 正文里找允许的标签（labels 形如 ["开放时间"]），取下一行（或同行剩余）→ 窗口事实
// 找不到标签 ⇒ null；标签存在但档期解不出 / 倒挂 ⇒ 抛 bad-window（结构变了，不静默）
function ns_silver_windowOf(html, labels, tz, launchTs) {
	const lines = ns_silver_linesOf(html);
	const allowed = Array.isArray(labels) ? labels : [];
	for (let i = 0; i < lines.length; i++) {
		const lab = ns_silver_labelLineOf(lines[i]);
		if (!lab || allowed.indexOf(lab.label) < 0) continue;
		let text = lab.rest;
		if (!text && i + 1 < lines.length) {
			text = ns_silver_labelLineOf(lines[i + 1]) ? "" : lines[i + 1];
		}
		text = String(text).replace(/^[◆◇•·▪\-\s]+/, "").replace(/\s+/g, " ").trim();
		const split = ns_silver_splitRangeOf(text);
		if (!split) throw new Error("silver-official-changed:bad-window");
		const opts = { tz, launchTs };
		const startTs = ns_silver_pointOf(split.start, false, opts);
		const endTs = ns_silver_pointOf(split.end, true, opts);
		if (endTs == null) throw new Error("silver-official-changed:bad-window");
		if (startTs != null && !(endTs > startTs)) throw new Error("silver-official-changed:bad-window");
		return {
			startTs,
			endTs,
			raw: split.raw,
			display: startTs != null ? fmtWindow(startTs, endTs, tz) : split.raw
		};
	}
	return null;
}
// ◇【概率提升角色】/◇【概率提升动机】 下一行的「…」名单 → 灰姑娘、边沁、尔阁、法索
function ns_silver_rolesOf(html) {
	const lines = ns_silver_linesOf(html);
	for (let i = 0; i < lines.length; i++) {
		const lab = ns_silver_labelLineOf(lines[i]);
		if (!lab || !/^概率提升(?:角色|动机)$/.test(lab.label)) continue;
		let text = lab.rest;
		if (!text && i + 1 < lines.length) text = lines[i + 1];
		const out = [], seen = new Set();
		const re = /「([^」]{1,30})」/g;
		let m;
		while ((m = re.exec(String(text)))) {
			const n = m[1].trim();
			if (!n || seen.has(n)) continue;
			seen.add(n);
			out.push(n);
		}
		if (out.length) return out.join("、");
	}
	return "";
}
// 标题 → 活动名：「拾星入夜」活动说明 → 拾星入夜；「侦探行令」说明 → 侦探行令
function ns_silver_nameOf(title) {
	const s = String(title == null ? "" : title).replace(/\s+/g, " ").trim();
	const m = /「([^」]+)」/.exec(s);
	if (m) return m[1].trim();
	return s.replace(/\s*(?:活动)?说明\s*$/, "").trim() || s;
}
// 详情 → 卡池行（不是「限时剧目/独白开场」⇒ null；是但找不到窗口标签 ⇒ 抛）
function ns_silver_gachaRowOf(detail, tz = ns_silver_TZ) {
	const m = ns_silver_GACHA_TITLE_RE.exec(detail && detail.title);
	if (!m) return null;
	const win = ns_silver_windowOf(detail.html, ["开放时间"], tz, ns_silver_launchTsOf(tz));
	if (!win) throw new Error("silver-official-changed:no-window");
	return {
		id: detail.id,
		title: detail.title,
		banner: m[1].trim(),
		roles: ns_silver_rolesOf(detail.html),
		kind: m[2],
		startTs: win.startTs,
		endTs: win.endTs,
		raw: win.raw,
		display: win.display
	};
}
// 详情 → 活动行（没有活动时间/开启时间标签 ⇒ null，不抛）
function ns_silver_eventRowOf(detail, tz = ns_silver_TZ) {
	const win = ns_silver_windowOf(detail.html, ["活动时间", "开启时间"], tz, ns_silver_launchTsOf(tz));
	if (!win) return null;
	return {
		id: detail.id,
		title: detail.title,
		event: ns_silver_nameOf(detail.title),
		startTs: win.startTs,
		endTs: win.endTs,
		raw: win.raw,
		display: win.display
	};
}
// 列表 URL → 第 page 页（只改 page 参数；参数全是 ASCII，URL 重序列化安全）
function ns_silver_pageUrlOf(listUrl, page) {
	try {
		const u = new URL(String(listUrl));
		u.searchParams.set("page", String(page));
		return u.toString();
	} catch {
		return String(listUrl);
	}
}
//#endregion

//#region ③ 条目事实 → 载荷（外显 / 悬停 / gacha[] / events[]）
function ns_silver_gachaOrderOf(a, b) {
	const kindRank = (k) => (k === "剧目" ? 0 : k === "独白" ? 1 : 2);
	const sa = a.startTs == null ? Infinity : a.startTs;
	const sb = b.startTs == null ? Infinity : b.startTs;
	return (a.endTs - b.endTs) || (sa - sb) || (kindRank(a.kind) - kindRank(b.kind))
		|| (Number(a.id) - Number(b.id));
}
function ns_silver_gachaPayloadOf(rows, tz, at) {
	if (!rows || rows.length === 0) return null;
	const live = rows.filter((r) => coversNow(r, at)).sort(ns_silver_gachaOrderOf);
	if (live.length === 0) return null;
	const first = live[0];
	const hoverItems = rows.filter((r) => coveredOrOpen(r, at)).slice().sort(ns_silver_gachaOrderOf).map((r) => {
		const label = r.banner + (r.roles ? "：" + r.roles : "");
		return { title: label, label, startTs: r.startTs, endTs: r.endTs, raw: r.raw };
	});
	const hover = hoverTextFromItems(hoverItems, "gacha", tz);
	const out = {
		banner: first.banner,
		roles: first.roles,
		bannerDates: first.display,
		bannerDatesRaw: first.raw,
		startTs: first.startTs,
		endTs: first.endTs,
		...(hover ? { bannerHover: hover } : {})
	};
	out.gacha = dataArrayProducedGachaOf(out, hoverItems, { id: "silver", tz }, at);
	out.gachaHoverItems = hoverItems;
	return out;
}
function ns_silver_eventOrderOf(a, b) {
	const sa = a.startTs == null ? Infinity : a.startTs;
	const sb = b.startTs == null ? Infinity : b.startTs;
	return (a.endTs - b.endTs) || (sa - sb) || (Number(a.id) - Number(b.id));
}
function ns_silver_eventPayloadOf(rows, tz, at) {
	if (!rows || rows.length === 0) return null;
	const live = rows.filter((r) => coversNow(r, at)).sort(ns_silver_eventOrderOf);
	if (live.length === 0) return null;
	const first = live[0];
	const hoverItems = rows.filter((r) => coveredOrOpen(r, at)).slice().sort(ns_silver_eventOrderOf)
		.map((r) => ({ title: r.event, startTs: r.startTs, endTs: r.endTs, raw: r.raw }));
	const hover = hoverTextFromItems(hoverItems, "event", tz);
	const out = {
		event: first.event,
		eventDates: first.display,
		eventDatesRaw: first.raw,
		...(hover ? { eventHover: hover } : {})
	};
	out.events = dataArrayProducedEventsOf(out, hoverItems, { id: "silver", tz }, at);
	out.eventHoverItems = hoverItems;
	return out;
}
//#endregion

//#region ④ 抓取器（同一 loader 两侧共享：列表 1 次 + 候选详情；6h 缓存 + 同轮去重）
let ns_silver_dataCache = null;                    // { key, at, gacha, event }
let ns_silver_roundCache = { round: -1, at: 0, promise: null };
let ns_silver_detailCache = new Map();             // id → { at, text }
function ns_silver_resetCache() {
	ns_silver_dataCache = null;
	ns_silver_roundCache = { round: -1, at: 0, promise: null };
	ns_silver_detailCache = new Map();
}
async function ns_silver_detailTextOf(id, signal, at) {
	const key = String(id);
	const hit = ns_silver_detailCache.get(key);
	if (hit && at - hit.at < ns_silver_CACHE_TTL_MS) return hit.text;
	const text = await fetchText(ns_silver_DETAIL_URL_PREFIX + encodeURIComponent(key), {
		mode: "proxy",
		referer: ns_silver_REFERER,
		signal
	});
	ns_silver_detailCache.set(key, { at, text });
	return text;
}
async function ns_silver_loadAll(url, signal, tz, now) {
	const at = now;
	const key = String(url == null ? "" : url).trim() || ns_silver_LIST_URL;
	const hit = ns_silver_dataCache;
	if (hit && hit.key === key && at - hit.at < ns_silver_CACHE_TTL_MS) return hit;
	const round = fetchRoundSeqOf();
	const rc = ns_silver_roundCache;
	if (fetchRoundActive() && rc.round === round && rc.promise && at - rc.at < ns_silver_ROUND_TTL_MS) return rc.promise;
	const promise = (async () => {
		const gachaRows = [], eventRows = [];
		const jobs = [], seenIds = new Set();
		let gachaCount = 0, eventCount = 0;
		const addItems = (items) => {
			for (const it of items) {
				if (seenIds.has(it.id)) continue;
				if (ns_silver_GACHA_TITLE_RE.test(it.title)) {
					if (gachaCount >= ns_silver_MAX_GACHA_DETAILS) continue;
					gachaCount++;
					seenIds.add(it.id);
					jobs.push({ id: it.id, kind: "gacha" });
				} else if (!ns_silver_EVENT_SKIP_TITLE_RE.test(it.title)) {
					if (eventCount >= ns_silver_MAX_EVENT_DETAILS) continue;
					eventCount++;
					seenIds.add(it.id);
					jobs.push({ id: it.id, kind: "event" });
				}
			}
		};
		// 两侧分别记账：单篇**抓取失败**容忍（ok>0 时不抛）；**解析错**该侧记 structureErr；
		// 该侧全部详情都失败（ok=0 且 firstErr）⇒ 该侧抛 firstErr。一侧出错不影响另一侧产出。
		const stats = {
			gacha: { ok: 0, firstErr: null, structureErr: null },
			event: { ok: 0, firstErr: null, structureErr: null }
		};
		let processed = 0;
		const runJobs = async () => {
			while (processed < jobs.length) {
				const job = jobs[processed++];
				const st = stats[job.kind];
				let text;
				try { text = await ns_silver_detailTextOf(job.id, signal, at); }
				catch (e) { if (!st.firstErr) st.firstErr = e; continue; }
				let detail;
				try { detail = ns_silver_detailOf(text); }
				catch (e) { if (!st.structureErr) st.structureErr = e; continue; }
				let row;
				try {
					row = job.kind === "gacha" ? ns_silver_gachaRowOf(detail, tz) : ns_silver_eventRowOf(detail, tz);
				} catch (e) {
					if (!st.structureErr) st.structureErr = e;
					continue;
				}
				st.ok++;
				if (row) {
					if (job.kind === "gacha") gachaRows.push(row);
					else eventRows.push(row);
				}
			}
		};
		const listText = await fetchText(key, { mode: "proxy", referer: ns_silver_REFERER, signal });
		const parsed = ns_silver_listOf(listText);
		addItems(parsed.items);
		await runJobs();
		const liveGacha = gachaRows.some((r) => coversNow(r, at));
		const liveEvent = eventRows.some((r) => coversNow(r, at));
		if (parsed.totalPage > 1 && !(liveGacha && liveEvent)) {
			const listText2 = await fetchText(ns_silver_pageUrlOf(key, 2), { mode: "proxy", referer: ns_silver_REFERER, signal });
			const parsed2 = ns_silver_listOf(listText2);
			addItems(parsed2.items);
			await runJobs();
		}
		const gachaError = stats.gacha.structureErr
			|| (stats.gacha.ok === 0 && stats.gacha.firstErr ? stats.gacha.firstErr : null);
		const eventError = stats.event.structureErr
			|| (stats.event.ok === 0 && stats.event.firstErr ? stats.event.firstErr : null);
		const value = { key, at, gacha: gachaRows, event: eventRows, gachaError, eventError };
		// 任一侧出错就不进 6h 缓存（同轮内仍由 roundCache 去重），下一轮重试；
		// 全部详情抓取失败且 ok=0 时上面已把 firstErr 记到该侧 error，两侧都出错 ⇒ 两侧各自抛。
		if (!gachaError && !eventError) ns_silver_dataCache = value;
		return value;
	})();
	ns_silver_roundCache = { round, at, promise };
	promise.catch(() => {
		if (ns_silver_roundCache.promise === promise) ns_silver_roundCache = { round: -1, at: 0, promise: null };
	});
	return promise;
}
async function ns_silver_gacha(url, signal, tz = ns_silver_TZ, now = nowMs()) {
	const at = now;
	const data = await ns_silver_loadAll(url, signal, tz, at);
	if (data.gachaError) throw data.gachaError;
	return ns_silver_gachaPayloadOf(data.gacha, tz, at);
}
async function ns_silver_events(url, signal, tz = ns_silver_TZ, now = nowMs()) {
	const at = now;
	const data = await ns_silver_loadAll(url, signal, tz, at);
	if (data.eventError) throw data.eventError;
	return ns_silver_eventPayloadOf(data.event, tz, at);
}
//#endregion

//#region ⑤ 条目登记
registerSource({
	id: "silver",
	defaultHidden: false,
	tz: ns_silver_TZ,
	name: "白银之城",
	icon: ns_silver_ICON,
	url: ns_silver_LIST_URL,
	source: ns_silver_SOURCE_LABEL,
	eventUrl: ns_silver_LIST_URL,
	eventSource: ns_silver_SOURCE_LABEL
});
GACHA_FETCHERS["silver"] = (url, signal, tz, now) => ns_silver_gacha(url, signal, tz, now);
EVENT_FETCHERS["silver"] = {
	default: (url, signal, tz, now) => ns_silver_events(url, signal, tz, now)
};
//#endregion
