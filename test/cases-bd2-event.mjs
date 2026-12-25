// test/cases-bd2-event.mjs —— 棕色尘埃2 **活动侧**（2026-12-26 接入：官方公告 API 的 event 分类）
//
// 落点：`src/client/30-game-neowiz.js` 的 `#region ⑨ 活动侧` / `⑩ 条目登记`。
//   · 列表 `GET /api/notices?locale=en-us&page=0&limit=20&category=event`（20 条）；
//   · 正文必须逐篇取详情（列表的 `contentPreview` 只有 200 字、不含档期）；
//   · 两类帖子：汇总贴（`🔔Events after the <Month> <D> (UTC) Update`，一篇 8~15 个活动）
//     / 独立贴（`📅|🗓️|■ <X> Period` 标签行 + 下一行档期句）；
//   · 「维护后 / 维护前」的时刻只在 inspection 公告里 ⇒ 活动侧**自己**取维护锚点
//     （`limit=20` 的 inspection 列表 + 最近 4 版详情；与卡池侧那份 `limit=10` 的列表不是同一个请求）。
//
// ── 这一段守什么 ──
//   ① 注册项：活动侧 url / 标签 / 常量 / `EVENT_FETCHERS["browndust2"].default` / 两侧都配置 ⇒ 不再出厂隐藏；
//   ② 活动列表：20 条 / 汇总 4 篇 / 中奖·结果类 5 篇不抓详情 / 解析反证；
//   ③ 档期句式 11 种（共享尾部时区、24 小时制带星期 + 句尾年份、KST 减 9 小时、缩写月份、
//     `after maintenance on`、（`after maintenance`）用**结束日**锚点、跨年补年）+ 不产出三种；
//   ④ 维护锚点：开始日 / 结束日**双键**、缺锚点 ⇒ 起点未知（不猜钟点）；
//   ⑤ 汇总贴 / 独立贴纯解析：篇数、名称回退到编号小标题、`Distribution Period:` 不收、
//     无档期标签 ⇒ 空数组**不抛**、一篇都没有 `Event Period:` ⇒ **抛**；
//   ⑥ 引擎整轮：冷缓存 **22 次**请求（URL 逐字）/ 6h 内再刷 **0 次** / 外显与悬停逐字 /
//     events 数组 29 条 / 2027-02-01 ⇒ nomatch；
//   ⑦ 起点未知：仍进悬停与数组（`includeOpenStart`），但**不算已开始**（外显不选它）；
//   ⑧ 反证与隔离：单篇**抓取**失败容忍 / 全部失败 ⇒ down / **解析**结构错 ⇒ 整侧失败 /
//     卡池侧坏数据不影响活动侧 / 反向守卫（改夹具档期 ⇒ 结果跟着变）。
//
// ⚠️ 时间断言一律写**绝对毫秒**（`Date.UTC(...)` 手算）：默认时区与 `TZ=UTC` 两道门禁跑同一份期望值。
//
// 夹具（真抓，见各自 `response.txt.meta.json`）：
//   · `bd2-official-event-notices/`  活动列表（event 分类，20 条）
//   · `bd2-official-event-12-24|12-16|12-10|12-02/`  汇总贴 4 篇
//   · `bd2-official-event-santa-exam-utc|kst|3|4|5/`、`-fan-finals|`、`-fan-semi/`、`-fan-main/`、
//     `-fave-must-win/`、`-director/`、`-webshop/`  独立贴 11 篇
//   · `bd2-official-event-winners/`  中奖公告（列表层跳过，**不抓详情**；纯解析仍要能读）
//   · `bd2-official-maint-notices/` + `bd2-official-maint-12-16/`、`bd2-official-patch-12-02/`、
//     `bd2-official-patch-11-18/`、`bd2-official-maint-11-04/`  维护锚点（列表 1 + 详情 4）

import { createEngine } from "../packages/core/core.mjs";
import { check, section, fixtureBody, assertHoverConvention } from "./harness.mjs";
import { T } from "./load.mjs";

const API = "https://webapi.browndust2.com/api";
const G_LIST = API + "/notices?locale=en-us&page=0&limit=10&category=inspection";   // 卡池侧
const MT_LIST = API + "/notices?locale=en-us&page=0&limit=20&category=inspection"; // 活动侧维护锚点
const EV_LIST = API + "/notices?locale=en-us&page=0&limit=20&category=event";
const detailUrl = (id) => API + "/notices/" + id + "?locale=en-us";

const ID = {
	r24: "01MADQYE6N82WRK2W8HNF59SHP",   // 🔔Events after the December 24 (UTC) Update
	r16: "01M9SWKYTX47C2P93B8MK4B8H5",   // 🔔Events after the December 16 (UTC) Update
	r10: "01M99MGTEGYHWDTVD4AAPC3V1D",   // 🔔Events after the December 10 (UTC) Update
	r02: "01M8QM4TQ2BA6XRRSM9A79ZFKC",   // 🔔Events after the December 2 (UTC) Update
	exam5: "01MAE11JHW855XH11XKKMCPS82",
	exam4: "01MAE11F1EMDEE7Z39CQ6Z1M30",
	exam3: "01MAE11B7KAQQDA7NEN6715DPA",
	exam2: "01MAE0WYF6X2CG55NNJ802Q4C1",
	exam1: "01MA8TFH9ERQ9GQQWY985RVVNC",
	finals: "01MAGZKYCEZ1NS7C35TD3X5F5F",
	semi: "01MA13J4NTZ3ZDABQ2CH7Z488Y",
	main: "01M9FEG0SP7EFNWNDADR8BZQ88",
	fave: "01M8X0F38Q5FRV9JR48KRWM5CZ",
	director: "01M8WX2E7KAE2CGSJ3NAP4JD8M",
	webshop: "01M8RE5JZ0WY2G4RC409X69Z55",
	winners: "01M9CGZCGHN5EKKJADPGYD6KXB",   // 中奖公告：列表层跳过，不抓详情
	m16: "01M9SWK3HHCMJ35DVA1XW2NFQ1",
	m02: "01M8QM4E99SY09KHT4DNMCCBKR",
	m18: "01M7HG6T82PXGSMCHAMAJZ1TRN",
	m04: "01M6FHJ6KJDQR6GCCPN5R1DD9Y"
};
// 一轮里活动侧实际会抓的 15 篇详情（汇总 4 + 独立 11；顺序 = 列表顺序）
const EVENT_DETAIL_ORDER = [
	ID.r24, ID.r16, ID.r10, ID.r02,
	ID.exam5, ID.exam4, ID.finals, ID.exam3, ID.exam2, ID.exam1, ID.semi, ID.main, ID.fave, ID.director, ID.webshop
];
// 维护公告正文里的维护时刻句（逐字取自夹具；用例里用它建锚点，并断言夹具里确有这一句）
const MAINT = {
	[ID.m16]: ["December 16, 11:50 PM (UTC) - December 17, 3:20 AM (UTC)", "2026-12-15T08:07:00.469Z"],
	[ID.m02]: ["December 2, 9:50 PM (UTC) - December 3, 3:25 AM (UTC)", "2026-12-01T09:30:03.645Z"],
	[ID.m18]: ["November 18, 11:50 PM (UTC) - November 19, 3:00 AM (UTC)", "2026-11-17T08:00:46.101Z"],
	[ID.m04]: ["November 4, 11:50 PM (UTC) - November 5, 3:00 AM (UTC)", "2026-11-03T08:02:16.440Z"]
};

const NOW = Date.parse("2026-12-26T12:00:00+09:00");       // 夹具抓取后的当期时刻
const NOW_END = Date.parse("2027-02-01T12:00:00+09:00");   // 全部档期都结束过
const srcOf = (id) => T.SOURCES.find((s) => s.id === id) || null;
const allIds = () => T.SOURCES.map((s) => s.id);
const errOf = (fn) => { try { fn(); return ""; } catch (e) { return e && e.message; } };

const makeStore = (seed) => {
	const m = new Map(Object.entries(seed || {}));
	return { map: m, async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } };
};
/** 夹具 transport：默认按 map.json 取夹具原文；`overrides` 里按 URL 覆盖（`"__throw__"` = 抓取失败）。 */
const makeTransport = (sink, overrides) => ({
	async fetchRaw(url) {
		if (sink) sink.push(String(url));
		throw new Error("本批来源走宿主代理（mode=proxy）：" + url);
	},
	async fetchViaProxy(url) {
		const u = String(url);
		if (sink) sink.push(u);
		if (overrides && overrides[u] === "__throw__") throw new Error("proxy-http-404");
		if (overrides && overrides[u] != null) return overrides[u];
		return fixtureBody(u);
	}
});
const engineAt = (now, sink, overrides) => {
	const others = allIds().filter((x) => x !== "browndust2");
	return createEngine({
		transport: makeTransport(sink, overrides),
		storage: makeStore({ hidden: others, shown: ["browndust2"] }),
		now: () => now,
		timer: { setTimeout, clearTimeout }
	});
};
const resetAll = () => { T.parsers.browndust2.browndust2OfficialResetCache(); T.parsers.browndust2.browndust2EventResetCache(); };
const roundAt = async (now, sink, overrides) => {
	resetAll();
	const e = engineAt(now, sink, overrides);
	return { rec: (await e.refresh()).games.browndust2 || {}, e };
};

export default async function run() {
	const B = T.parsers.browndust2;

	// 维护锚点 map（开始日 + 结束日两个键）
	const maintOf = {};
	const maintWin = {};
	for (const [id, [sent, pub]] of Object.entries(MAINT)) {
		const w = B.browndust2EventMaintWindowOf("Maintenance Schedule: " + sent + " (3 hrs 30 mins)", pub);
		maintWin[id] = w;
		maintOf[w.startKey] = w.endTs;
		maintOf[w.endKey] = w.endTs;
	}
	const ctxDec = { base: { year: 2026, month: 11 }, maint: maintOf };
	const detailOf = (id) => B.browndust2EventDetailOf(fixtureBody(detailUrl(id)));
	const itemsOf = (id, ctx) => {
		const d = detailOf(id);
		const pd = new Date(d.publishedAt);
		const c = ctx || { base: { year: pd.getUTCFullYear(), month: pd.getUTCMonth() }, maint: maintOf };
		return d.subject && /Events after the .+ Update/i.test(d.subject)
			? B.browndust2EventRoundItemsOf(d, c, "Asia/Seoul")
			: B.browndust2EventSingleItemsOf(d, c, "Asia/Seoul");
	};
	const byName = (list, name) => list.filter((it) => it.event === name)[0];
	const win = (text, ctx) => B.browndust2EventPeriodOf(text, ctx || ctxDec, "Asia/Seoul");

	// ═════════ ① 注册项 ═════════
	section("棕色尘埃2 活动侧 ①：注册项（event 分类 URL / 标签 / 常量 / 两侧都配置）");
	{
		const s = srcOf("browndust2");
		check("活动侧地址逐字 = 官方公告 event 分类列表（limit=20）",
			!!s && s.eventUrl === EV_LIST && B.BROWNDUST2_EVENT_LIST_URL === EV_LIST, s && String(s.eventUrl));
		check("活动侧来源标签 = 「官方公告（英文）」（与卡池侧同一口径）",
			!!s && s.eventSource === "官方公告（英文）" && B.BROWNDUST2_EVENT_SOURCE_LABEL === "官方公告（英文）", s && String(s.eventSource));
		check("卡池侧地址不变（inspection 分类 limit=10）", !!s && s.url === G_LIST, s && String(s.url));
		check("两侧都配置 ⇒ 不再出厂隐藏（defaultHidden = false）", !!s && s.defaultHidden === false, s && String(s.defaultHidden));
		check("活动侧抓取器登记在 EVENT_FETCHERS[browndust2].default（默认源，不是备选）",
			(() => {
				const t = engineAt(NOW, []).__test;
				const tbl = t.EVENT_FETCHERS["browndust2"];
				return !!tbl && typeof tbl.default === "function" && Object.keys(tbl).length === 1;
			})(), "EVENT_FETCHERS[browndust2]");
		check("活动侧维护锚点列表 = inspection 分类 limit=20（与卡池侧 limit=10 **不是同一个请求**）",
			B.BROWNDUST2_EVENT_MAINT_LIST_URL === MT_LIST && MT_LIST !== G_LIST, B.BROWNDUST2_EVENT_MAINT_LIST_URL);
		check("常量与实现一致（上限 5 汇总 / 12 独立 / 4 版维护；缓存 6h；tz 不变）",
			B.BROWNDUST2_EVENT_MAX_ROUNDS === 5 && B.BROWNDUST2_EVENT_MAX_SINGLE === 12 && B.BROWNDUST2_EVENT_MAX_MAINT === 4
			&& B.BROWNDUST2_EVENT_CACHE_TTL_MS === 6 * 60 * 60 * 1000 && B.BROWNDUST2_TZ === "Asia/Seoul",
			JSON.stringify([B.BROWNDUST2_EVENT_MAX_ROUNDS, B.BROWNDUST2_EVENT_MAX_SINGLE, B.BROWNDUST2_EVENT_MAX_MAINT]));
		check("备选源仍是旧 bannerhistory（手动备选，不做自动回退）",
			!!s && (s.altSources || []).length === 1 && s.altSources[0].fetcher === "bd2-bannerhistory"
			&& s.altSources[0].url === "https://bannerhistory.app/en/bd2-pickup-history",
			JSON.stringify((s && s.altSources) || null));
	}

	// ═════════ ② 活动列表 ═════════
	section("棕色尘埃2 活动侧 ②：活动列表（20 条 / 汇总 4 篇 / 中奖·结果类不抓详情 / 反证）");
	{
		const notices = B.browndust2EventNoticesOf(fixtureBody(EV_LIST));
		const summaries = notices.filter((n) => n.summary);
		check("列表 20 条，按源站顺序（发布倒序）；首条 = 12-25 的 Santa Qualification Exam 5",
			notices.length === 20 && notices[0].id === ID.exam5 && notices[0].publishedAt === "2026-12-25T05:00:36.282Z",
			JSON.stringify([notices.length, notices[0] && notices[0].subject]));
		check("汇总贴 4 篇（12-24 / 12-16 / 12-10 / 12-02），其余 16 条 summary = false",
			summaries.length === 4 && summaries.map((n) => n.id).join("|") === [ID.r24, ID.r16, ID.r10, ID.r02].join("|"),
			JSON.stringify(summaries.map((n) => n.subject)));
		check("反证：空串 ⇒ `:empty`；坏 JSON ⇒ `:bad-json`；`{}` / items 全缺字段 ⇒ `:no-items`",
			errOf(() => B.browndust2EventNoticesOf("")) === "browndust2-official-event-changed:empty"
			&& errOf(() => B.browndust2EventNoticesOf("not json")) === "browndust2-official-event-changed:bad-json"
			&& errOf(() => B.browndust2EventNoticesOf("{}")) === "browndust2-official-event-changed:no-items"
			&& errOf(() => B.browndust2EventNoticesOf(JSON.stringify({ items: [{ subject: "x" }] }))) === "browndust2-official-event-changed:no-items",
			JSON.stringify([errOf(() => B.browndust2EventNoticesOf("")), errOf(() => B.browndust2EventNoticesOf("{}"))]));
	}

	// ═════════ ③ 档期句式 ═════════
	section("棕色尘埃2 活动侧 ③：档期句式 11 种（绝对毫秒）+ 三种不产出");
	{
		const cases = [
			["After 维护 - before 维护（跨年）", "After the December 16 maintenance - before the January 13 maintenance",
				Date.UTC(2026, 11, 17, 3, 20), Date.UTC(2027, 0, 13, 23, 59), "2026-12-17 12:20 ~ 2027-01-14 08:59"],
			["After 维护 - 绝对 UTC", "After the December 16 maintenance - December 23, 11:59 PM (UTC)",
				Date.UTC(2026, 11, 17, 3, 20), Date.UTC(2026, 11, 23, 23, 59), "12-17 12:20 ~ 12-24 08:59"],
			["绝对 UTC - before 维护（该 UTC 日 23:59）", "December 24, 12:00 AM (UTC) - before the December 30 maintenance",
				Date.UTC(2026, 11, 24, 0, 0), Date.UTC(2026, 11, 30, 23, 59), "12-24 09:00 ~ 12-31 08:59"],
			["共享尾部时区（起点不写时区）", "December 24, 12:00 AM - December 30, 2:59 PM (UTC)",
				Date.UTC(2026, 11, 24, 0, 0), Date.UTC(2026, 11, 30, 14, 59), "12-24 09:00 ~ 12-30 23:59"],
			["起点只有日期（补 00:00）", "December 17 - December 23, 2:59 PM (UTC)",
				Date.UTC(2026, 11, 17, 0, 0), Date.UTC(2026, 11, 23, 14, 59), "12-17 09:00 ~ 12-23 23:59"],
			["24 小时制 + 星期 + 句尾年份", "December 21 (Mon) \u2013 December 27 (Sun), 2026, 14:59 UTC",
				Date.UTC(2026, 11, 21, 0, 0), Date.UTC(2026, 11, 27, 14, 59), "12-21 09:00 ~ 12-27 23:59"],
			["KST 墙钟（减 9 小时）", "December 21 (Mon) \u2013 December 27 (Sun), 2026, 23:59 KST",
				Date.UTC(2026, 11, 20, 15, 0), Date.UTC(2026, 11, 27, 14, 59), "12-21 00:00 ~ 12-27 23:59"],
			["（after maintenance）用**结束日**锚点", "December 3, 2026 (after maintenance) \u2013 December 30, 2026, 2:59 PM (UTC)",
				Date.UTC(2026, 11, 3, 3, 25), Date.UTC(2026, 11, 30, 14, 59), "12-03 12:25 ~ 12-30 23:59"],
			["缩写月份 + 跨年", "After the Dec 2 (UTC) maintenance - Before the Jan 27 (UTC) maintenance",
				Date.UTC(2026, 11, 3, 3, 25), Date.UTC(2027, 0, 27, 23, 59), "2026-12-03 12:25 ~ 2027-01-28 08:59"],
			["after maintenance on <日期>", "After maintenance on Dec 2, 2026 \u2013 Before maintenance on Dec 30, 2026 (UTC)",
				Date.UTC(2026, 11, 3, 3, 25), Date.UTC(2026, 11, 30, 23, 59), "12-03 12:25 ~ 12-31 08:59"],
			["before December 9（不写 the / maintenance）按绝对时刻", "After the December 2 maintenance - before December 9, 11:59 PM (UTC)",
				Date.UTC(2026, 11, 3, 3, 25), Date.UTC(2026, 11, 9, 23, 59), "12-03 12:25 ~ 12-10 08:59"]
		];
		for (const [label, text, sTs, eTs, disp] of cases) {
			const w = win(text);
			check("句式：" + label,
				!!w && w.startTs === sTs && w.endTs === eTs && w.display === disp && w.raw === text,
				w ? JSON.stringify([w.startTs, w.endTs, w.display]) : "null");
		}
		check("不产出：`Available at all times`（终点未知，不当「永远在开」）",
			win("After the December 2 maintenance - Available at all times") === null, "all times");
		check("不产出：起止倒挂 / 没有分隔符",
			win("December 30, 2:59 PM (UTC) - December 24, 12:00 AM (UTC)") === null
			&& win("no dash here") === null, "reversed / no dash");
		check("不产出：句子里没写年份、发布时刻也解析不出（不猜年份）",
			B.browndust2EventPeriodOf("December 20, 12:00 AM (UTC) - December 30, 11:59 PM (UTC)", { maint: maintOf }, "Asia/Seoul") === null,
			"no base");
		check("跨年补年：发布月 2026-12 写 January ⇒ 2027；发布月 2026-01 写 December ⇒ 2025",
			(() => {
				const a = B.browndust2EventPeriodOf("January 5, 12:00 AM (UTC) - January 20, 11:59 PM (UTC)", ctxDec, "Asia/Seoul");
				const b = B.browndust2EventPeriodOf("December 20, 12:00 AM (UTC) - December 30, 11:59 PM (UTC)",
					{ base: { year: 2026, month: 0 }, maint: maintOf }, "Asia/Seoul");
				return !!a && a.startTs === Date.UTC(2027, 0, 5, 0, 0) && a.endTs === Date.UTC(2027, 0, 20, 23, 59)
					&& !!b && b.startTs === Date.UTC(2025, 11, 20, 0, 0) && b.endTs === Date.UTC(2025, 11, 30, 23, 59);
			})(), "year fixup");
	}

	// ═════════ ④ 维护锚点 ═════════
	section("棕色尘埃2 活动侧 ④：维护锚点（开始日 / 结束日双键；缺锚点 ⇒ 起点未知）");
	{
		check("四版维护公告的锚点逐字（开始日键 + 结束日键 ⇒ 同一个维护结束时刻）",
			maintWin[ID.m16].startKey === 20261116 && maintWin[ID.m16].endKey === 20261117
			&& maintWin[ID.m16].startTs === Date.UTC(2026, 11, 16, 23, 50) && maintWin[ID.m16].endTs === Date.UTC(2026, 11, 17, 3, 20)
			&& maintWin[ID.m02].startKey === 20261102 && maintWin[ID.m02].endKey === 20261103
			&& maintWin[ID.m02].endTs === Date.UTC(2026, 11, 3, 3, 25)
			&& maintWin[ID.m18].endTs === Date.UTC(2026, 10, 19, 3, 0)
			&& maintWin[ID.m04].startKey === 20261004 && maintWin[ID.m04].endTs === Date.UTC(2026, 10, 5, 3, 0),
			JSON.stringify([maintWin[ID.m16], maintWin[ID.m02]]));
		check("锚点句逐字取自夹具（四篇正文里确有这句维护时刻表）",
			Object.entries(MAINT).every(([id, [sent]]) => fixtureBody(detailUrl(id)).includes(sent)),
			"fixture contains sentence");
		check("缺锚点 ⇒ 起点未知（startTs = null，display 落回原文），终点仍按 before 维护取 23:59",
			(() => {
				const w = win("After the October 21 maintenance - before the December 30 maintenance");
				return !!w && w.startTs === null && w.endTs === Date.UTC(2026, 11, 30, 23, 59)
					&& w.display === "After the October 21 maintenance - before the December 30 maintenance";
			})(), "open start");
		check("反证：正文没有维护时刻表 ⇒ `:no-maintenance`（结构变，不猜）",
			errOf(() => B.browndust2EventMaintWindowOf("no schedule here", "2026-12-15T08:07:00.469Z"))
			=== "browndust2-official-event-changed:no-maintenance", "no maintenance");
	}

	// ═════════ ⑤ 汇总贴 / 独立贴纯解析 ═════════
	section("棕色尘埃2 活动侧 ⑤：汇总贴 4 篇 + 独立贴 11 篇（篇数 / 名称 / 起止逐字）");
	{
		const r24 = itemsOf(ID.r24), r16 = itemsOf(ID.r16), r10 = itemsOf(ID.r10), r02 = itemsOf(ID.r02);
		check("汇总贴篇数：12-24 = 2 条 / 12-16 = 10 条 / 12-10 = 2 条 / 12-02 = 15 条",
			r24.length === 2 && r16.length === 10 && r10.length === 2 && r02.length === 15,
			JSON.stringify([r24.length, r16.length, r10.length, r02.length]));
		check("12-24 两条：绝对 UTC 起点 + before 维护终点（12-24 09:00 ~ 12-31 08:59 KST）",
			byName(r24, "The Sage of Blue Clouds Olstein Pickup Event Mission").startTs === Date.UTC(2026, 11, 24, 0, 0)
			&& byName(r24, "The Sage of Blue Clouds Olstein Pickup Event Mission").endTs === Date.UTC(2026, 11, 30, 23, 59)
			&& byName(r24, "The Sage of Blue Clouds Olstein Pickup Event Mission").display === "12-24 09:00 ~ 12-31 08:59"
			&& byName(r24, "Mass-Produced Santaroid (Light) Boosting Mission Event").endTs === Date.UTC(2026, 11, 30, 23, 59),
			JSON.stringify(r24.map((it) => [it.event, it.display])));
		check("12-16 跨年两条：起点 = 12-16 维护结束（12-17 03:20Z）/ 终点 = 2027-01-13 23:59Z",
			byName(r16, "The Dominant Santa Valze Pickup Event Mission").startTs === Date.UTC(2026, 11, 17, 3, 20)
			&& byName(r16, "The Dominant Santa Valze Pickup Event Mission").endTs === Date.UTC(2027, 0, 13, 23, 59)
			&& byName(r16, "The Dominant Santa Valze Pickup Event Mission").display === "2026-12-17 12:20 ~ 2027-01-14 08:59"
			&& byName(r16, "Miracle Violet Palette Pickup Event Mission").endTs === Date.UTC(2027, 0, 13, 23, 59),
			JSON.stringify(r16.slice(0, 2).map((it) => [it.event, it.display])));
		check("12-16 名称回退到编号小标题（导语不点名的 `7. Toire Expo Season Event Boosting Mission`）",
			!!byName(r16, "Toire Expo Season Event Boosting Mission")
			&& byName(r16, "Toire Expo Season Event Boosting Mission").endTs === Date.UTC(2026, 11, 30, 23, 59),
			JSON.stringify(r16.map((it) => it.event)));
		check("12-16 `After 维护 - 绝对 UTC` 那条：终点 12-23 23:59Z / 原文逐字",
			byName(r16, "Celebrity Bunny Loen Pickup Event Mission").endTs === Date.UTC(2026, 11, 23, 23, 59)
			&& byName(r16, "Celebrity Bunny Loen Pickup Event Mission").raw === "After the December 16 maintenance - December 23, 11:59 PM (UTC)",
			JSON.stringify(byName(r16, "Celebrity Bunny Loen Pickup Event Mission")));
		check("12-10 两条：12-10 09:00 ~ 12-17 08:59（终点 = before the December 16 maintenance）",
			byName(r10, "The Masquerade Bunny Celia Pickup Event Mission").startTs === Date.UTC(2026, 11, 10, 0, 0)
			&& byName(r10, "The Masquerade Bunny Celia Pickup Event Mission").endTs === Date.UTC(2026, 11, 16, 23, 59)
			&& byName(r10, "GNR-GH01 (Darkness) Boosting Mission Event").display === "12-10 09:00 ~ 12-17 08:59",
			JSON.stringify(r10.map((it) => [it.event, it.display])));
		check("12-02 十五条：起点全部 = 12-02 维护结束（12-03 03:25Z）；跨年那条到 2027-01-27",
			r02.every((it) => it.startTs === Date.UTC(2026, 11, 3, 3, 25))
			&& byName(r02, "3.5th Anniversary 30-Day Growth Support Login Event").endTs === Date.UTC(2027, 0, 27, 23, 59)
			&& byName(r02, "Nightmare Bunny Eclipse Pickup Event Mission").endTs === Date.UTC(2026, 11, 9, 23, 59)
			&& byName(r02, "Honest Clause Season Event Missions").endTs === Date.UTC(2026, 11, 16, 23, 59),
			JSON.stringify(r02.map((it) => [it.event, it.endTs])));
		check("12-02 名称逐字（15 条按源站顺序）",
			r02.map((it) => it.event).join("|") === [
				"Pure Santa Sacred Justia Pickup Event Mission", "Miracle Santa Mamonir Pickup Event Mission",
				"Reclaimed Destiny Sacred Justia Pickup Event Mission", "Robin Hood Zenith Pickup Event Mission",
				"Retired Legend Olivier Pickup Event Mission", "Deal Snatcher Luvencia Pickup Event Mission",
				"Comeback Idol Yuri Pickup Event Mission", "Nightmare Bunny Eclipse Pickup Event Mission",
				"The 3.5th Anniversary Login Event I", "The 3.5th Anniversary Celebration Season Pass",
				"3.5th Anniversary Double Cooked Rice Support Event", "3.5th Anniversary 30-Day Growth Support Login Event",
				"The 3.5th Anniversary Exchange Event", "Territory Defense Boosting Event",
				"Honest Clause Season Event Missions"
			].join("|"),
			r02.map((it) => it.event).join("|"));

		const singles = [ID.exam5, ID.exam4, ID.finals, ID.exam3, ID.exam2, ID.exam1, ID.semi, ID.main, ID.fave, ID.director, ID.webshop];
		const singleItems = singles.map((id) => itemsOf(id));
		check("独立贴 11 篇各产出 1 条（名称取 subject、剥前导 emoji）",
			singleItems.every((l) => l.length === 1)
			&& singleItems[0][0].event === "Noel Company Santa Qualification Exam 5"
			&& singleItems[2][0].event === "3.5th Anniversary Fan Vote: The Finals Are ON!"
			&& singleItems[9][0].event === "Director Soo-yeon Kim Is Going on a Rampage!!"
			&& singleItems[10][0].event === "Official Web Shop Attendance Event",
			JSON.stringify(singleItems.map((l) => l.length)));
		check("KST 那四篇（Exam 2~5）：23:59 KST ⇒ 12-20 15:00Z ~ 12-27 14:59Z，外显 12-21 00:00 ~ 12-27 23:59",
			[0, 1, 3, 4].every((i) => singleItems[i][0].startTs === Date.UTC(2026, 11, 20, 15, 0)
				&& singleItems[i][0].endTs === Date.UTC(2026, 11, 27, 14, 59)
				&& singleItems[i][0].display === "12-21 00:00 ~ 12-27 23:59"
				&& singleItems[i][0].raw === "December 21 (Mon) \u2013 December 27 (Sun), 2026, 23:59 KST"),
			JSON.stringify(singleItems[0][0]));
		check("UTC 那篇（Exam）：14:59 UTC ⇒ 12-21 00:00Z ~ 12-27 14:59Z",
			singleItems[5][0].startTs === Date.UTC(2026, 11, 21, 0, 0)
			&& singleItems[5][0].endTs === Date.UTC(2026, 11, 27, 14, 59)
			&& singleItems[5][0].display === "12-21 09:00 ~ 12-27 23:59", JSON.stringify(singleItems[5][0]));
		check("投票三篇（共享尾部时区 / 起点只有日期）逐字",
			singleItems[2][0].raw === "December 24, 12:00 AM - December 30, 2:59 PM (UTC)"
			&& singleItems[2][0].endTs === Date.UTC(2026, 11, 30, 14, 59)
			&& singleItems[6][0].raw === "December 17 - December 23, 2:59 PM (UTC)"
			&& singleItems[6][0].startTs === Date.UTC(2026, 11, 17, 0, 0)
			&& singleItems[7][0].raw === "December 10, 12:00 AM - December 16, 2:59 PM (UTC)"
			&& singleItems[7][0].endTs === Date.UTC(2026, 11, 16, 14, 59),
			JSON.stringify([singleItems[2][0], singleItems[6][0], singleItems[7][0]]));
		check("（after maintenance）与 after maintenance on 两篇：起点都落到 12-03 03:25Z",
			singleItems[8][0].startTs === Date.UTC(2026, 11, 3, 3, 25)
			&& singleItems[8][0].raw === "December 3, 2026 (after maintenance) \u2013 December 30, 2026, 2:59 PM (UTC)"
			&& singleItems[10][0].startTs === Date.UTC(2026, 11, 3, 3, 25)
			&& singleItems[10][0].endTs === Date.UTC(2026, 11, 30, 23, 59),
			JSON.stringify([singleItems[8][0].raw, singleItems[10][0].raw]));

		check("独立贴：没有档期标签（中奖 / 纯通知）⇒ 空数组，**不抛**",
			itemsOf(ID.winners).length === 0
			&& B.browndust2EventSingleItemsOf({ subject: "🎁 Winners", html: "<div>Congratulations</div>" }, ctxDec, "Asia/Seoul").length === 0,
			"winners / no label");
		check("独立贴：`Distribution Period:`（网店优惠券）不算活动 ⇒ 空数组",
			B.browndust2EventSingleItemsOf({ subject: "Shop", html: "<div>■ Distribution Period</div><div>December 1 - December 2, 2:59 PM (UTC)</div>" }, ctxDec, "Asia/Seoul").length === 0
			&& B.browndust2EventLabelOf("■ Distribution Period") === "",
			"distribution period");
		check("标签行识别：`📅 Finals Period` / `🗓️ Event Period` / `■ Event Period` 收；普通句子不收",
			B.browndust2EventLabelOf("📅 Finals Period") === "Finals Period"
			&& B.browndust2EventLabelOf("🗓️ Event Period") === "Event Period"
			&& B.browndust2EventLabelOf("■ Event Period") === "Event Period"
			&& B.browndust2EventLabelOf("Hello world") === "",
			JSON.stringify([B.browndust2EventLabelOf("📅 Finals Period"), B.browndust2EventLabelOf("Hello world")]));
		check("反证：汇总贴一篇都没有 `Event Period:` ⇒ `:no-period`（结构变，不是「这期没活动」）",
			errOf(() => B.browndust2EventRoundItemsOf({
				html: "<div>- Foo will be held.</div><div>Distribution Period: December 1 - December 2</div>"
			}, ctxDec, "Asia/Seoul")) === "browndust2-official-event-changed:no-period", "no period");
		check("反证：正文空 ⇒ `:no-body`；详情缺 content ⇒ `:bad-detail`",
			errOf(() => B.browndust2EventRoundItemsOf({ html: "" }, ctxDec, "Asia/Seoul")) === "browndust2-official-event-changed:no-body"
			&& errOf(() => B.browndust2EventDetailOf("{}")) === "browndust2-official-event-changed:bad-detail"
			&& errOf(() => B.browndust2EventDetailOf(JSON.stringify({ id: "x", publishedAt: "t" }))) === "browndust2-official-event-changed:bad-detail",
			"no body / bad detail");
		check("月份表：全称 / 缩写 / 带点 / 未知",
			B.browndust2EventMonthOf("December") === 11 && B.browndust2EventMonthOf("Dec.") === 11
			&& B.browndust2EventMonthOf("Sept") === 8 && B.browndust2EventMonthOf("nope") === null,
			JSON.stringify([B.browndust2EventMonthOf("Dec."), B.browndust2EventMonthOf("nope")]));
	}

	// ═════════ ⑥ 引擎整轮 ═════════
	section("棕色尘埃2 活动侧 ⑥：引擎整轮 —— 冷缓存 22 次请求 / 6h 内 0 次 / 外显与悬停逐字 / events 数组");
	{
		const calls = [];
		const { rec, e } = await roundAt(NOW, calls);
		const expectedCalls = [G_LIST, detailUrl(ID.m02), detailUrl(ID.m18), MT_LIST, detailUrl(ID.m16), detailUrl(ID.m04), EV_LIST]
			.concat(EVENT_DETAIL_ORDER.map(detailUrl));
		check("冷缓存首轮 22 次请求，URL 逐字（卡池 3 + 维护列表 1 + 维护详情 2 + 活动列表 1 + 活动详情 15）",
			calls.length === 22 && calls.join("\n") === expectedCalls.join("\n"),
			"requests=" + calls.length + " " + JSON.stringify(calls.slice(0, 8)));
		check("中奖 / 结果 / 公告类 5 篇**不抓详情**（列表层跳过）",
			!calls.some((u) => u === detailUrl(ID.winners)) && !calls.some((u) => /01M97G66TEWWYJ9H1PQ9RXJGMY|01M863PS8H5FDSG5T1ZAN9DFDE|01M7SFRVRYG1T3ANSMSHX5KN0R|01M7SFJJ9JSFAJ1RHQVMXTC5KT/.test(u)),
			JSON.stringify(calls.filter((u) => /notices\/01M/.test(u)).length));
		check("外显：event = Noel Company Santa Qualification Exam 5（结束最早的在期活动）/ 档期 / raw 逐字 / eventFail = null",
			rec.event === "Noel Company Santa Qualification Exam 5" && rec.eventDates === "12-21 00:00 ~ 12-27 23:59"
			&& rec.eventDatesRaw === "December 21 (Mon) \u2013 December 27 (Sun), 2026, 23:59 KST" && rec.eventFail === null,
			JSON.stringify([rec.event, rec.eventDates, rec.eventDatesRaw, rec.eventFail]));
		check("卡池侧不受影响（同一轮里两侧各自成立）",
			rec.banner === "Pure Santa Sacred Justia" && rec.bannerDates === "12-03 12:25 ~ 12-31 08:59" && rec.gachaFail === null,
			JSON.stringify([rec.banner, rec.bannerDates, rec.gachaFail]));
		const hoverLines = [
			"Noel Company Santa Qualification Exam 5   12-21 00:00 ~ 12-27 23:59",
			"Noel Company Santa Qualification Exam 4   12-21 00:00 ~ 12-27 23:59",
			"Noel Company Santa Qualification Exam 3   12-21 00:00 ~ 12-27 23:59",
			"Noel Company Santa Qualification Exam 2   12-21 00:00 ~ 12-27 23:59",
			"Noel Company Santa Qualification Exam   12-21 09:00 ~ 12-27 23:59",
			"Operation: Fave Must Win   12-03 12:25 ~ 12-30 23:59",
			"3.5th Anniversary Fan Vote: The Finals Are ON!   12-24 09:00 ~ 12-30 23:59",
			"Pure Santa Sacred Justia Pickup Event Mission   12-03 12:25 ~ 12-31 08:59",
			"Robin Hood Zenith Pickup Event Mission   12-03 12:25 ~ 12-31 08:59",
			"Retired Legend Olivier Pickup Event Mission   12-03 12:25 ~ 12-31 08:59",
			"Deal Snatcher Luvencia Pickup Event Mission   12-03 12:25 ~ 12-31 08:59",
			"Comeback Idol Yuri Pickup Event Mission   12-03 12:25 ~ 12-31 08:59",
			"The 3.5th Anniversary Celebration Season Pass   12-03 12:25 ~ 12-31 08:59",
			"The 3.5th Anniversary Exchange Event   12-03 12:25 ~ 12-31 08:59",
			"Territory Defense Boosting Event   12-03 12:25 ~ 12-31 08:59",
			"Official Web Shop Attendance Event   12-03 12:25 ~ 12-31 08:59",
			"3.5th Anniversary Login Event II   12-17 12:20 ~ 12-31 08:59",
			"3.5th Anniversary MY PICK! Puzzle   12-17 12:20 ~ 12-31 08:59",
			"3.5th Anniversary Double Torch Support Event   12-17 12:20 ~ 12-31 08:59",
			"(Rerun) Mansion Runaway Boosting Mission   12-17 12:20 ~ 12-31 08:59",
			"3.5th Anniversary Gold Payback Event   12-17 12:20 ~ 12-31 08:59",
			"Toire Expo Season Event Boosting Mission   12-17 12:20 ~ 12-31 08:59",
			"The Herb Tracker Lathel Character Pass   12-17 12:20 ~ 12-31 08:59",
			"The Sage of Blue Clouds Olstein Pickup Event Mission   12-24 09:00 ~ 12-31 08:59",
			"Mass-Produced Santaroid (Light) Boosting Mission Event   12-24 09:00 ~ 12-31 08:59",
			"The Dominant Santa Valze Pickup Event Mission   2026-12-17 12:20 ~ 2027-01-14 08:59",
			"Miracle Violet Palette Pickup Event Mission   2026-12-17 12:20 ~ 2027-01-14 08:59",
			"3.5th Anniversary 30-Day Growth Support Login Event   2026-12-03 12:25 ~ 2027-01-28 08:59",
			"Director Soo-yeon Kim Is Going on a Rampage!!   2026-12-03 12:25 ~ 2027-01-28 08:59"
		];
		check("悬停逐字 29 行（活动单行式「名称 + 3 空格 + 档期」，结束升序）",
			rec.eventHover === hoverLines.join("\n"), JSON.stringify((rec.eventHover || "").split("\n").slice(0, 4)));
		if (rec.eventHover) assertHoverConvention("browndust2 活动悬停", rec.eventHover, { requireSet: true });
		check("events 数组 29 条（key 前缀 browndust2:event，primary / hover 各就各位，tz = Asia/Seoul）",
			Array.isArray(rec.events) && rec.events.length === 29
			&& rec.events[0].key === "browndust2:event:0" && rec.events[0].source === "primary"
			&& rec.events[0].title === "Noel Company Santa Qualification Exam 5"
			&& rec.events[0].show === rec.events[0].title
			&& rec.events[0].startTs === Date.UTC(2026, 11, 20, 15, 0)
			&& rec.events[0].endTs === Date.UTC(2026, 11, 27, 14, 59)
			&& rec.events[0].raw === "December 21 (Mon) \u2013 December 27 (Sun), 2026, 23:59 KST"
			&& rec.events[1].key === "browndust2:event:1" && rec.events[1].source === "hover"
			&& rec.events[28].key === "browndust2:event:28" && rec.events[28].source === "hover"
			&& rec.events.every((x) => x.tz === "Asia/Seoul"),
			JSON.stringify((rec.events || []).slice(0, 2)));
		const before = calls.length;
		const rec2 = (await e.refresh()).games.browndust2 || {};
		check("同一引擎 6h 内再刷：0 次新请求（列表 / 详情 / 锚点都按 URL 缓存），外显不变",
			calls.length === before && rec2.event === rec.event && rec2.eventHover === rec.eventHover,
			"new requests=" + (calls.length - before));

		const { rec: recE } = await roundAt(NOW_END, []);
		check("2027-02-01：全部档期都结束过 ⇒ event 空串 + eventFail.kind = nomatch（不硬凑过期档期）",
			recE.event === "" && recE.eventDates === "" && String((recE.eventFail || {}).kind) === "nomatch"
			&& (recE.events || []).length === 0 && (recE.eventHover || "") === "",
			JSON.stringify([recE.event, recE.eventFail]));
	}

	// ═════════ ⑦ 起点未知 ═════════
	section("棕色尘埃2 活动侧 ⑦：起点未知（查不到维护锚点）—— 仍进悬停与数组，但不算已开始");
	{
		const body = fixtureBody(detailUrl(ID.r24));
		const patched = body.replace(/December 24, 12:00 AM \(UTC\) - before the December 30 maintenance/g,
			"After the October 21 maintenance - before the December 30 maintenance");
		check("反向守卫前提：夹具里的档期句改得到（改不到 ⇒ 本节守卫失效）", patched !== body, "patched");
		const items = B.browndust2EventRoundItemsOf(B.browndust2EventDetailOf(patched), ctxDec, "Asia/Seoul");
		check("纯解析：两条起点未知（startTs = null / display 落回原文 / 终点照常）",
			items.length === 2 && items.every((it) => it.startTs === null
				&& it.endTs === Date.UTC(2026, 11, 30, 23, 59)
				&& it.display === "After the October 21 maintenance - before the December 30 maintenance"),
			JSON.stringify(items));
		const { rec } = await roundAt(NOW, [], { [detailUrl(ID.r24)]: patched });
		const lines = (rec.eventHover || "").split("\n");
		const open = (rec.events || []).filter((x) => x.startTs === null);
		check("引擎：两条仍列进悬停与数组（includeOpenStart），悬停行逐字带原文档期",
			lines.length === 29 && open.length === 2
			&& lines.includes("The Sage of Blue Clouds Olstein Pickup Event Mission   After the October 21 maintenance - before the December 30 maintenance")
			&& lines.includes("Mass-Produced Santaroid (Light) Boosting Mission Event   After the October 21 maintenance - before the December 30 maintenance")
			&& open.every((x) => x.source === "hover" && x.raw === "After the October 21 maintenance - before the December 30 maintenance"),
			JSON.stringify(lines.filter((l) => /Olstein|Santaroid/.test(l))));
		check("引擎：起点未知**不算已开始** —— 外显仍选两端明确的那条，eventFail = null",
			rec.event === "Noel Company Santa Qualification Exam 5" && rec.eventDates === "12-21 00:00 ~ 12-27 23:59" && rec.eventFail === null,
			JSON.stringify([rec.event, rec.eventDates, rec.eventFail]));
	}

	// ═════════ ⑧ 反证与隔离 ═════════
	section("棕色尘埃2 活动侧 ⑧：反证与隔离 —— 抓取失败容忍 / 解析错不吞 / 单侧失败隔离 / 反向守卫");
	{
		const { rec: r1 } = await roundAt(NOW, [], { [detailUrl(ID.r24)]: "__throw__" });
		check("单篇**抓取**失败容忍：12-24 汇总贴 404 ⇒ 其余照出（27 条），eventFail = null",
			(r1.events || []).length === 27 && (r1.eventHover || "").split("\n").filter(Boolean).length === 27
			&& r1.eventFail === null && r1.event === "Noel Company Santa Qualification Exam 5",
			JSON.stringify([(r1.events || []).length, r1.eventFail]));

		const ov = {};
		for (const id of EVENT_DETAIL_ORDER) ov[detailUrl(id)] = "__throw__";
		const { rec: r2 } = await roundAt(NOW, [], ov);
		check("全部活动详情都抓不到 ⇒ 整侧失败（eventFail.kind = down，**不是** nomatch / 静默「未公布」）",
			r2.event === "" && String((r2.eventFail || {}).kind) === "down" && (r2.events || []).length === 0,
			JSON.stringify(r2.eventFail));

		const { rec: r3 } = await roundAt(NOW, [], { [EV_LIST]: "{}" });
		const { rec: r4 } = await roundAt(NOW, [], { [EV_LIST]: "not json" });
		check("活动列表结构坏（`{}` / 坏 JSON）⇒ 整侧失败（down），卡池侧不受影响",
			r3.event === "" && String((r3.eventFail || {}).kind) === "down" && r3.banner === "Pure Santa Sacred Justia"
			&& r4.event === "" && String((r4.eventFail || {}).kind) === "down",
			JSON.stringify([r3.eventFail, r4.eventFail]));

		const { rec: r5 } = await roundAt(NOW, [], { [detailUrl(ID.r24)]: JSON.stringify({ id: "x", publishedAt: "2026-12-22T08:00:36.100Z" }) });
		check("详情**解析**结构错（缺正文）⇒ 整侧失败（解析错不吞，不像抓取失败那样容忍）",
			r5.event === "" && String((r5.eventFail || {}).kind) === "down", JSON.stringify(r5.eventFail));

		const { rec: r6 } = await roundAt(NOW, [], { [MT_LIST]: "{}" });
		check("维护锚点列表坏 ⇒ 活动侧失败（拿不到锚点就不猜钟点）",
			r6.event === "" && String((r6.eventFail || {}).kind) === "down", JSON.stringify(r6.eventFail));

		const { rec: r7 } = await roundAt(NOW, [], { [G_LIST]: "{}" });
		check("单侧隔离：卡池列表坏 ⇒ 卡池失败，**活动侧照常 29 条**（两侧互不牵连）",
			r7.banner === "" && String((r7.gachaFail || {}).kind) === "down"
			&& (r7.events || []).length === 29 && r7.eventFail === null,
			JSON.stringify([r7.gachaFail, (r7.events || []).length, r7.eventFail]));

		check("**反向守卫**：把 12-16 汇总贴里的 `before the January 13 maintenance` 改成 `January 20` ⇒ 那两条 endTs 跟着变",
			(() => {
				const src = fixtureBody(detailUrl(ID.r16));
				const patched = src.replace(/before the January 13 maintenance/g, "before the January 20 maintenance");
				if (patched === src) return false;
				const items = B.browndust2EventRoundItemsOf(B.browndust2EventDetailOf(patched), ctxDec, "Asia/Seoul");
				const a = byName(items, "The Dominant Santa Valze Pickup Event Mission");
				const b = byName(items, "Miracle Violet Palette Pickup Event Mission");
				return !!a && !!b && a.endTs === Date.UTC(2027, 0, 20, 23, 59) && b.endTs === Date.UTC(2027, 0, 20, 23, 59)
					&& a.endTs !== Date.UTC(2027, 0, 13, 23, 59);
			})(), "fixture window mutated");
	}
}
