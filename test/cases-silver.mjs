// test/cases-silver.mjs —— 白银之城（乐元素 / Silver Palace，silver，2026-12-26 接入）
//
// 落点：src/client/30-game-happyelements.js（条目 + 纯解析 + 抓取器 + 登记）
//   · 源：官网新闻 API（Nuxt 前端自己用的接口；robots.txt 全允许）
//     GET /server/index.php/home/news_list?lang=zh-cn&type=events&page=1&size=10  → data.list[8] / total_page
//     GET /server/index.php/home/news_detail?id=<id>                              → data.content（HTML）
//     响应无 ACAO ⇒ 走宿主代理（www.silverpalace.cn 已登记 PROXY_ALLOW_HOSTS）；列表按 show_time 倒序、每页 10。
//   · 卡池侧：「X」限时剧目开场（角色池，审视弹）/「X」限时独白开场（动机池，解谜弹）—— 两侧同窗口，
//     外显剧目在先，悬停两行 + 共用档期；roles 取「概率提升角色/动机」一行里的「…」名单。
//   · 活动侧：同一列表里带 ◇【活动时间】/◇【开启时间】 的公告（拾星入夜 / 侦探行令）；
//     ◇【上架时间】（特惠礼包）/ 版本日历 / 充值返还 / 旧测试帖（▍活动时间：非标签行）都不收。
//   · 时区：服务器时间 = UTC+8（Asia/Shanghai；官网 FAQ 开服 2026-12-14 11:00 +08，第三方核对一致）。
//     起点锚：服务器开放后 / 1.0版本更新后 → 2026-12-14 11:00（UTC+8）；未知版本标签 ⇒ startTs=null。
//
// ── 这一段守什么 ──
//   ① 注册项（id / 名称 / tz / 图标 / 颜色 / url / 两侧标签 / 两抓取器）；页面 URL 构造；标题正则。
//   ② 列表 / 详情 JSON 纯解析 + 结构错抛 silver-official-changed:*。
//   ③ HTML 行 / 标签行 / 档期拆分 / 时区 / 锚点 / 窗口 / 角色 / 活动名；反证（上架时间 / 非标签行 / 缺标签 / 坏档期）。
//   ④ 行事实 → 载荷（外显剧目优先、悬停、gacha[] / events[] 数组、跨年、起点未知不算已开始、过期 null）。
//   ⑤ 端到端真夹具：经代理 + Referer、冷缓存 6 次请求、6h 内 0 次、过期 null、page=2 补抓、
//     单篇抓取失败容忍、全部失败该侧 down、结构错该侧失败且**不影响另一侧**。
//   ⑥ 引擎整轮 refresh()：结果落进条目记录（卡池 + 活动两侧）。
//
// ⚠️ 时间断言一律写绝对毫秒（Date.UTC 手算）：默认时区与 TZ=UTC 两道门禁跑同一份期望值。
// 夹具（2026-12-26 真抓，meta 见各自 response.txt.meta.json）：
//   silver-news-events-1226（列表 8 条）、silver-news-detail-33/35（卡池：剧目/独白）、
//   silver-news-detail-36/34（活动：拾星入夜/侦探行令）、silver-news-detail-32/26/5（副证：上架时间/版本日历/旧测试帖）

import { createEngine } from "../packages/core/core.mjs";
import { check, section, fixtureBody, assertHoverConvention, hoverOutputMetaHits, useFixtures } from "./harness.mjs";
import { T } from "./load.mjs";

const B = T.parsers.silver;
const LIST = B.SILVER_LIST_URL;
const PAGE2 = B.silverPageUrlOf(LIST, 2);
const DET = (id) => B.SILVER_DETAIL_URL_PREFIX + id;
const REF = B.SILVER_REFERER;

const NOW = Date.parse("2026-12-26T12:00:00+08:00");          // 夹具抓取后的当期时刻
const NOW_PRE = Date.parse("2026-12-13T12:00:00+08:00");      // 开服前一天（窗口未开始）
const NOW_END = Date.parse("2027-03-01T12:00:00+08:00");      // 全部 1.0 档期都结束
const OPEN_TS = Date.UTC(2026, 11, 14, 3, 0);                 // 2026-12-14 11:00 +08
const GACHA_END = Date.UTC(2027, 0, 4, 3, 59);                // 2027-01-04 11:59:59 +08
const STAR_END = Date.UTC(2027, 0, 24, 21, 59);               // 2027-01-25 05:59:59 +08
const ORDER_END = Date.UTC(2027, 1, 16, 19, 59);              // 2027-02-17 03:59:59 +08
const GACHA_DATES = "2026-12-14 11:00 ~ 2027-01-04 11:59";
const STAR_DATES = "2026-12-14 11:00 ~ 2027-01-25 05:59";
const ORDER_DATES = "2026-12-14 11:00 ~ 2027-02-17 03:59";
const GACHA_RAW = "服务器开放后 ~ 2027年1月4日 11:59:59（服务器时间）";
const STAR_RAW = "1.0版本更新后 ~ 2027年1月25日5:59:59（UTC+8）";
const ORDER_RAW = "1.0版本更新后 ~ 2027/2/17 3:59:59(服务器时间)";
const GACHA_HOVER = [
	"蝼蚁的复仇：灰姑娘、边沁、尔阁、法索",
	"她心、炉芯：石中流火之谜、办公室之谜、假真心之谜、心跳率之谜",
	GACHA_RAW
].join("\n");
const EVENT_HOVER = [
	"拾星入夜   " + STAR_RAW,
	"侦探行令   " + ORDER_RAW
].join("\n");

const srcOf = (id) => T.SOURCES.find((s) => s.id === id) || null;
const allIds = () => T.SOURCES.map((s) => s.id);
const errOf = (fn) => { try { fn(); return ""; } catch (e) { return e && e.message; } };
const errOfAsync = async (fn) => { try { await fn(); return ""; } catch (e) { return e && e.message; } };
const makeStore = (seed) => {
	const m = new Map(Object.entries(seed || {}));
	return { map: m, async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } };
};
/** 夹具 transport：只允许宿主代理出口（fetchRaw 一律算错）；sink 记 { url, referer, raw }。 */
const makeTransport = (sink, overrides) => ({
	async fetchRaw(url) {
		if (sink) sink.push({ url: String(url), referer: "", raw: true });
		throw new Error("silver 不该直连：" + url);
	},
	async fetchViaProxy(url, opts) {
		const u = String(url);
		if (sink) sink.push({ url: u, referer: (opts && opts.referer) || "", raw: false });
		if (overrides && overrides[u] === "__throw__") throw new Error("proxy-http-502");
		if (overrides && overrides[u] != null) return overrides[u];
		return fixtureBody(u);
	}
});
// 直接调抓取器：把 transport 装进 T 的 env（与 useFixtures 同一注入点）
const arm = (now, sink, overrides, reset = true) => {
	T.setCoreEnv({ transport: makeTransport(sink, overrides), timer: { setTimeout, clearTimeout } });
	if (reset) B.silverResetCache();
	return {
		gacha: () => T.GACHA_FETCHERS["silver"](LIST, undefined, "Asia/Shanghai", now),
		events: () => T.EVENT_FETCHERS["silver"].default(LIST, undefined, "Asia/Shanghai", now)
	};
};
const engineAt = (now, sink, overrides) => createEngine({
	transport: makeTransport(sink, overrides),
	storage: makeStore({ hidden: allIds().filter((x) => x !== "silver") }),
	now: () => now,
	timer: { setTimeout, clearTimeout }
});
const detail33 = () => B.silverDetailOf(fixtureBody(DET(33)));
const detail35 = () => B.silverDetailOf(fixtureBody(DET(35)));
const detail36 = () => B.silverDetailOf(fixtureBody(DET(36)));
const detail34 = () => B.silverDetailOf(fixtureBody(DET(34)));
const overridesFromList = (mut) => {
	const j = JSON.parse(fixtureBody(LIST));
	mut(j);
	return JSON.stringify(j);
};

export default async function run() {
	useFixtures();

	// ─────────────────────① 注册项与常量 ─────────────────────
	section("白银之城 ①：注册项（id / 名称 / tz / 图标 / 颜色 / 两侧同入口）+ URL 构造 + 标题正则");
	{
		const s = srcOf("silver");
		check("silver 已注册进 SOURCES", !!s);
		const ids = allIds();
		const ri = ids.indexOf("r1999");
		check("默认顺序：白银之城紧邻「重返未来：1999」上一行（SOURCES 与提醒顺序表一致）",
			ri > 0 && ids.indexOf("silver") === ri - 1
			&& T.remindSourceIdsOf().indexOf("silver") === T.remindSourceIdsOf().indexOf("r1999") - 1,
			JSON.stringify(ids.slice(Math.max(0, ids.indexOf("silver") - 1), ids.indexOf("silver") + 3)));
		check("名称 = 白银之城（逐字）", !!s && s.name === "白银之城", s && s.name);
		check("tz = Asia/Shanghai（服务器时间 = UTC+8）", !!s && s.tz === B.SILVER_TZ && s.tz === "Asia/Shanghai", s && s.tz);
		check("图标 = 官网 apple-touch-icon（http(s) 地址）", !!s && s.icon === B.SILVER_ICON && /^https:\/\//.test(s.icon), s && s.icon);
		check("颜色 = #7B6F95（雾银紫，中间调）", !!s && s.color === "#7B6F95", s && s.color);
		check("出厂展示（defaultHidden = false）", !!s && s.defaultHidden === false, s && String(s.defaultHidden));
		check("卡池与活动同一条官网新闻列表 URL / 标签逐字「官网新闻」",
			!!s && s.url === LIST && s.eventUrl === LIST && s.source === "官网新闻" && s.eventSource === "官网新闻",
			s && JSON.stringify([s.url, s.eventUrl, s.source, s.eventSource]));
		check('GACHA_FETCHERS["silver"] 与 EVENT_FETCHERS["silver"].default 都是函数',
			typeof T.GACHA_FETCHERS["silver"] === "function" && !!(T.EVENT_FETCHERS["silver"] && typeof T.EVENT_FETCHERS["silver"].default === "function"));
		check("URL 常量：列表带 type=events&page=1&size=10，详情前缀 id=",
			LIST === "https://www.silverpalace.cn/server/index.php/home/news_list?lang=zh-cn&type=events&page=1&size=10"
			&& DET("33") === "https://www.silverpalace.cn/server/index.php/home/news_detail?id=33",
			LIST + " | " + DET("33"));
		check("page URL 构造：只改 page 参数（2 → page=2，其余参数原样）",
			PAGE2 === "https://www.silverpalace.cn/server/index.php/home/news_list?lang=zh-cn&type=events&page=2&size=10",
			PAGE2);
		check("标题正则：认两类开场（剧目/独白），不认活动说明；活动 skip 命中版本日历/特惠礼包/充值返还、不误伤活动",
			B.SILVER_GACHA_TITLE_RE.test("「蝼蚁的复仇」限时剧目开场")
			&& B.SILVER_GACHA_TITLE_RE.test("「她心、炉芯」限时独白开场")
			&& !B.SILVER_GACHA_TITLE_RE.test("「拾星入夜」活动说明")
			&& B.SILVER_EVENT_SKIP_TITLE_RE.test("版本日历")
			&& B.SILVER_EVENT_SKIP_TITLE_RE.test("特惠礼包上新一览")
			&& B.SILVER_EVENT_SKIP_TITLE_RE.test("充值返还领取说明")
			&& !B.SILVER_EVENT_SKIP_TITLE_RE.test("「拾星入夜」活动说明")
			&& !B.SILVER_EVENT_SKIP_TITLE_RE.test("「侦探行令」说明"));
	}

	// ─────────────────────② 列表 / 详情 JSON 纯解析 ─────────────────────
	section("白银之城 ②：列表 / 详情 JSON 纯解析 + 结构异常抛错（silver-official-changed:*）");
	{
		const list = B.silverListOf(fixtureBody(LIST));
		check("事件列表：8 条 / total_page = 1 / 顺序 = 35,33,36,26,32,34,24,5",
			list.items.length === 8 && list.totalPage === 1
			&& list.items.map((x) => x.id).join(",") === "35,33,36,26,32,34,24,5",
			JSON.stringify([list.items.length, list.totalPage, list.items.map((x) => x.id)]));
		const it35 = list.items.find((x) => x.id === "35");
		check("列表条目字段：show_time 秒级 / publish_date / category=events / 标题逐字",
			!!it35 && it35.showTime === 1797213600 && it35.publishDate === "2026-12-14"
			&& it35.category === "events" && it35.title === "「她心、炉芯」限时独白开场",
			JSON.stringify(it35));
		check("列表候选分流：卡池 = 35,33；活动（skip 掉 26/32/24 后）= 36,34,5",
			list.items.filter((x) => B.SILVER_GACHA_TITLE_RE.test(x.title)).map((x) => x.id).join(",") === "35,33"
			&& list.items.filter((x) => !B.SILVER_GACHA_TITLE_RE.test(x.title) && !B.SILVER_EVENT_SKIP_TITLE_RE.test(x.title)).map((x) => x.id).join(",") === "36,34,5",
			JSON.stringify(list.items.map((x) => x.id)));

		check("列表结构反证：空串 ⇒ empty / 坏 JSON、数组 ⇒ bad-json / code≠0 ⇒ code / 缺 list ⇒ no-list",
			errOf(() => B.silverJsonOf("")) === "silver-official-changed:empty"
			&& errOf(() => B.silverJsonOf("{bad")) === "silver-official-changed:bad-json"
			&& errOf(() => B.silverJsonOf("[]")) === "silver-official-changed:bad-json"
			&& errOf(() => B.silverListOf('{"code":1,"desc":"x"}')) === "silver-official-changed:code"
			&& errOf(() => B.silverListOf('{"code":0,"data":{}}')) === "silver-official-changed:no-list"
			&& errOf(() => B.silverListOf('{"code":0,"data":{"list":[]}}')) === "silver-official-changed:no-list",
			"list errors");

		const d33 = detail33();
		check("详情 33 解析：id / 标题 / content 含 ◇【开放时间】与概率提升角色",
			d33.id === "33" && d33.title === "「蝼蚁的复仇」限时剧目开场"
			&& d33.html.includes("◇【开放时间】") && d33.html.includes("概率提升角色"),
			JSON.stringify([d33.id, d33.title, d33.html.length]));
		check("详情结构反证：缺 content / code≠0 / 空串 / 缺字段 ⇒ bad-detail（空串先报 empty）",
			errOf(() => B.silverDetailOf('{"code":0,"data":{"id":"33"}}')) === "silver-official-changed:bad-detail"
			&& errOf(() => B.silverDetailOf('{"code":1,"data":{}}')) === "silver-official-changed:bad-detail"
			&& errOf(() => B.silverDetailOf('{"code":0,"data":{"id":"1","title":"t","content":""}}')) === "silver-official-changed:bad-detail"
			&& errOf(() => B.silverDetailOf("")) === "silver-official-changed:empty"
			&& errOf(() => B.silverDetailOf("not-json")) === "silver-official-changed:bad-json",
			"detail errors");
	}

	// ─────────────────────③ HTML / 标签 / 档期 / 锚点 ─────────────────────
	section("白银之城 ③：HTML 行 / 标签行 / 档期拆分 / 时区 / 锚点 / 窗口 / 角色（含反证）");
	{
		const lines33 = B.silverLinesOf(detail33().html);
		check("HTML 行切分：◇【开放时间】与 ◆ 档期各是一行（块标签转换行、去空行）",
			lines33.includes("◇【开放时间】")
			&& lines33.includes("◆ 服务器开放后 ~ 2027年1月4日 11:59:59（服务器时间）")
			&& lines33.includes("◇【概率提升角色】")
			&& lines33.includes("◆ 限定5星角色「灰姑娘」，4星角色「边沁」「尔阁」「法索」"),
			JSON.stringify(lines33.slice(0, 8)));
		const lab = B.silverLabelLineOf("◇【开放时间】");
		check("标签行识别：◇【开放时间】⇒ label=开放时间 / rest 空；普通句子 ⇒ null",
			!!lab && lab.label === "开放时间" && lab.rest === "" && B.silverLabelLineOf("◆ 服务器开放后 ~ …") === null,
			JSON.stringify([lab, B.silverLabelLineOf("◆ 服务器开放后 ~ …")]));
		const sp = B.silverSplitRangeOf(GACHA_RAW);
		check("档期拆分：按 ~ 分两端，raw 原样保留",
			!!sp && sp.start === "服务器开放后" && sp.end === "2027年1月4日 11:59:59（服务器时间）" && sp.raw === GACHA_RAW,
			JSON.stringify(sp));
		check("档期拆分：没有 ~ 分隔符 ⇒ null",
			B.silverSplitRangeOf("服务器开放后 2027年1月4日") === null);

		check("时区后缀：UTC+8 ⇒ +480 / 服务器时间 ⇒ 源站 tz / UTC+9 ⇒ +540",
			B.silverZoneOf("（UTC+8）", "Asia/Shanghai") === "+480"
			&& B.silverZoneOf("（服务器时间）", "Asia/Shanghai") === "Asia/Shanghai"
			&& B.silverZoneOf("(UTC+9)", "Asia/Shanghai") === "+540",
			JSON.stringify([B.silverZoneOf("（UTC+8）", "Asia/Shanghai"), B.silverZoneOf("(UTC+9)", "Asia/Shanghai")]));
		check("开服锚点：服务器开放后 / 1.0版本更新后 = 2026-12-14 11:00 UTC+8（= 03:00Z）",
			B.silverPointOf("服务器开放后", false, { tz: B.SILVER_TZ }) === OPEN_TS
			&& B.silverPointOf("1.0版本更新后", false, { tz: B.SILVER_TZ }) === OPEN_TS
			&& B.SILVER_TZ === "Asia/Shanghai",
			JSON.stringify([B.silverPointOf("服务器开放后", false, { tz: B.SILVER_TZ }), OPEN_TS]));
		check("未知版本标签（1.1版本更新后）⇒ null（起点未知，不猜钟点）",
			B.silverPointOf("1.1版本更新后", false, { tz: B.SILVER_TZ }) === null);
		check("显式档期换算：2027年1月4日 11:59:59（服务器时间）⇒ 2027-01-04 03:59Z",
			B.silverPointOf("2027年1月4日 11:59:59（服务器时间）", true, { tz: B.SILVER_TZ }) === GACHA_END,
			String(B.silverPointOf("2027年1月4日 11:59:59（服务器时间）", true, { tz: B.SILVER_TZ })));
		check("斜杠日期 + 半点时刻：2027/2/17 3:59:59(服务器时间) ⇒ 2027-02-16 19:59Z",
			B.silverPointOf("2027/2/17 3:59:59(服务器时间)", true, { tz: B.SILVER_TZ }) === ORDER_END,
			String(B.silverPointOf("2027/2/17 3:59:59(服务器时间)", true, { tz: B.SILVER_TZ })));
		check("UTC+8 显式后缀：2027年1月25日5:59:59（UTC+8）⇒ 2027-01-24 21:59Z",
			B.silverPointOf("2027年1月25日5:59:59（UTC+8）", true, { tz: B.SILVER_TZ }) === STAR_END);
		check("显式 UTC+9 偏移：2027年1月25日 05:59:59（UTC+9）⇒ 2027-01-24 20:59Z（按显式偏移换算）",
			B.silverPointOf("2027年1月25日 05:59:59（UTC+9）", true, { tz: B.SILVER_TZ }) === Date.UTC(2027, 0, 24, 20, 59));
		check("纯日期两端约定：起 00:00 / 止 23:59（源站时区）",
			B.silverPointOf("2027年1月4日", false, { tz: B.SILVER_TZ }) === Date.UTC(2027, 0, 3, 16, 0)
			&& B.silverPointOf("2027年1月4日", true, { tz: B.SILVER_TZ }) === Date.UTC(2027, 0, 4, 15, 59));
		check("带日期但没有钟点的相对表述（2026年12月14日 版本更新后）⇒ null（不猜钟点）",
			B.silverPointOf("2026年12月14日 版本更新后", false, { tz: B.SILVER_TZ }) === null);

		const w33 = B.silverWindowOf(detail33().html, ["开放时间"], B.SILVER_TZ, OPEN_TS);
		check("窗口 33（剧目）：start=OPEN / end=GACHA_END / raw 原文 / display 跨年补年份",
			!!w33 && w33.startTs === OPEN_TS && w33.endTs === GACHA_END && w33.raw === GACHA_RAW && w33.display === GACHA_DATES,
			JSON.stringify(w33));
		const w35 = B.silverWindowOf(detail35().html, ["开放时间"], B.SILVER_TZ, OPEN_TS);
		check("窗口 35（独白）：与剧目同窗口、raw 逐字",
			!!w35 && w35.startTs === OPEN_TS && w35.endTs === GACHA_END && w35.raw === GACHA_RAW && w35.display === GACHA_DATES,
			JSON.stringify(w35));
		const w36 = B.silverWindowOf(detail36().html, ["活动时间", "开启时间"], B.SILVER_TZ, OPEN_TS);
		check("窗口 36（拾星入夜，活动时间）：1.0版本更新后锚定 OPEN / 止 2027-01-25 05:59 +08 / display 跨年",
			!!w36 && w36.startTs === OPEN_TS && w36.endTs === STAR_END && w36.raw === STAR_RAW && w36.display === STAR_DATES,
			JSON.stringify(w36));
		const w34 = B.silverWindowOf(detail34().html, ["活动时间", "开启时间"], B.SILVER_TZ, OPEN_TS);
		check("窗口 34（侦探行令，开启时间）：1.0版本更新后锚定 OPEN / 止 2027-02-17 03:59 +08 / raw 半角括号原样",
			!!w34 && w34.startTs === OPEN_TS && w34.endTs === ORDER_END && w34.raw === ORDER_RAW && w34.display === ORDER_DATES,
			JSON.stringify(w34));
		check("反证：32（◇【上架时间】）不收为活动窗口 / 26（无标签）⇒ null / 5（▍活动时间：非标签行）⇒ null",
			B.silverWindowOf(B.silverDetailOf(fixtureBody(DET(32))).html, ["活动时间", "开启时间"], B.SILVER_TZ, OPEN_TS) === null
			&& B.silverWindowOf(B.silverDetailOf(fixtureBody(DET(26))).html, ["活动时间", "开启时间"], B.SILVER_TZ, OPEN_TS) === null
			&& B.silverWindowOf(B.silverDetailOf(fixtureBody(DET(5))).html, ["活动时间", "开启时间"], B.SILVER_TZ, OPEN_TS) === null,
			"negative window labels");
		check("反证：标签存在但档期解不出（◇【开放时间】+ 长期开放）⇒ 抛 bad-window（结构变不静默）",
			errOf(() => B.silverWindowOf("<h1>◇【开放时间】</h1><p>◆ 长期开放</p>", ["开放时间"], B.SILVER_TZ, OPEN_TS)) === "silver-official-changed:bad-window");
		check("反证：档期倒挂（止 < 起）⇒ 抛 bad-window",
			errOf(() => B.silverWindowOf("<h1>◇【开放时间】</h1><p>◆ 2027年1月4日 11:00 ~ 2026年12月14日 11:00</p>", ["开放时间"], B.SILVER_TZ, OPEN_TS)) === "silver-official-changed:bad-window");

		check("roles 33（剧目）：灰姑娘、边沁、尔阁、法索",
			B.silverRolesOf(detail33().html) === "灰姑娘、边沁、尔阁、法索", B.silverRolesOf(detail33().html));
		const d35 = detail35();
		check("roles 35（独白，概率提升动机）：石中流火之谜、办公室之谜、假真心之谜、心跳率之谜",
			B.silverRolesOf(d35.html) === "石中流火之谜、办公室之谜、假真心之谜、心跳率之谜", B.silverRolesOf(d35.html));
		check("roles：活动正文没有概率提升标签 ⇒ 空串",
			B.silverRolesOf(detail36().html) === "");
		check("活动名：标题里的「…」优先（拾星入夜 / 侦探行令）；无「…」剥「说明」尾巴",
			B.silverNameOf("「拾星入夜」活动说明") === "拾星入夜"
			&& B.silverNameOf("「侦探行令」说明") === "侦探行令"
			&& B.silverNameOf("特惠礼包上新一览") === "特惠礼包上新一览",
			JSON.stringify([B.silverNameOf("「拾星入夜」活动说明"), B.silverNameOf("「侦探行令」说明")]));
	}

	// ─────────────────────④ 行事实与载荷 ─────────────────────
	section("白银之城 ④：行事实（剧目/独白/活动/反证）+ 载荷（外显 / 悬停 / gacha[] / events[]）");
	{
		const g33 = B.silverGachaRowOf(detail33(), B.SILVER_TZ);
		const g35 = B.silverGachaRowOf(detail35(), B.SILVER_TZ);
		check("卡池行 33（剧目）：banner=蝼蚁的复仇 / kind=剧目 / roles 4 名 / 窗口 OPEN~GACHA_END / raw 原文",
			!!g33 && g33.banner === "蝼蚁的复仇" && g33.kind === "剧目" && g33.roles === "灰姑娘、边沁、尔阁、法索"
			&& g33.startTs === OPEN_TS && g33.endTs === GACHA_END && g33.raw === GACHA_RAW && g33.display === GACHA_DATES,
			JSON.stringify(g33));
		check("卡池行 35（独白）：banner=她心、炉芯 / kind=独白 / roles 4 名 / 同窗口",
			!!g35 && g35.banner === "她心、炉芯" && g35.kind === "独白" && g35.roles === "石中流火之谜、办公室之谜、假真心之谜、心跳率之谜"
			&& g35.startTs === OPEN_TS && g35.endTs === GACHA_END && g35.raw === GACHA_RAW,
			JSON.stringify(g35));
		const e36 = B.silverEventRowOf(detail36(), B.SILVER_TZ);
		const e34 = B.silverEventRowOf(detail34(), B.SILVER_TZ);
		check("活动行 36（拾星入夜）：名称 / 窗口 OPEN~STAR_END / raw 原文 / display 跨年",
			!!e36 && e36.event === "拾星入夜" && e36.startTs === OPEN_TS && e36.endTs === STAR_END
			&& e36.raw === STAR_RAW && e36.display === STAR_DATES,
			JSON.stringify(e36));
		check("活动行 34（侦探行令）：名称 / 窗口 OPEN~ORDER_END / raw 原文 / display 跨年",
			!!e34 && e34.event === "侦探行令" && e34.startTs === OPEN_TS && e34.endTs === ORDER_END
			&& e34.raw === ORDER_RAW && e34.display === ORDER_DATES,
			JSON.stringify(e34));
		check("反证：非活动帖（32 上架时间 / 26 版本日历 / 5 旧测试帖）⇒ 活动行 null",
			B.silverEventRowOf(B.silverDetailOf(fixtureBody(DET(32))), B.SILVER_TZ) === null
			&& B.silverEventRowOf(B.silverDetailOf(fixtureBody(DET(26))), B.SILVER_TZ) === null
			&& B.silverEventRowOf(B.silverDetailOf(fixtureBody(DET(5))), B.SILVER_TZ) === null);
		check("反证：活动详情交给卡池行解析 ⇒ null（标题不是开场）",
			B.silverGachaRowOf(detail36(), B.SILVER_TZ) === null);
		const noLabel = { id: "99", title: "「测试」限时剧目开场", html: "<p>没有开放时间标签</p>" };
		check("反证：开场公告缺 ◇【开放时间】⇒ 抛 no-window（结构变）",
			errOf(() => B.silverGachaRowOf(noLabel, B.SILVER_TZ)) === "silver-official-changed:no-window");

		// 外显 / 悬停 / 数组（输入故意倒序，验证排序：同窗口剧目在前、独白在后）
		const gp = B.silverGachaPayloadOf([g35, g33], B.SILVER_TZ, NOW);
		check("卡池载荷：外显 = 剧目「蝼蚁的复仇」/ roles = 灰姑娘、边沁、尔阁、法索 / 档期与 raw 逐字 / startTs/endTs",
			!!gp && gp.banner === "蝼蚁的复仇" && gp.roles === "灰姑娘、边沁、尔阁、法索"
			&& gp.bannerDates === GACHA_DATES && gp.bannerDatesRaw === GACHA_RAW
			&& gp.startTs === OPEN_TS && gp.endTs === GACHA_END,
			JSON.stringify(gp && { banner: gp.banner, roles: gp.roles, bannerDates: gp.bannerDates, bannerDatesRaw: gp.bannerDatesRaw }));
		check("卡池悬停逐字：剧目行 / 独白行 / 共用档期原文（服务器开放后 … 服务器时间）",
			!!gp && gp.bannerHover === GACHA_HOVER, JSON.stringify(gp && gp.bannerHover));
		if (gp && gp.bannerHover) assertHoverConvention("silver 卡池", gp.bannerHover, { requireSet: true });
		check("gacha[] 2 条：主条 剧目（primary）+ 并列条 独白（hover），key 前缀 silver:gacha:",
			!!gp && Array.isArray(gp.gacha) && gp.gacha.length === 2
			&& gp.gacha[0].key === "silver:gacha:0" && gp.gacha[0].title === "蝼蚁的复仇" && gp.gacha[0].source === "primary"
			&& gp.gacha[0].show === "灰姑娘、边沁、尔阁、法索" && gp.gacha[0].roles.join("、") === "灰姑娘、边沁、尔阁、法索"
			&& gp.gacha[0].startTs === OPEN_TS && gp.gacha[0].endTs === GACHA_END && gp.gacha[0].raw === GACHA_RAW
			&& gp.gacha[1].key === "silver:gacha:1" && gp.gacha[1].title === "她心、炉芯：石中流火之谜、办公室之谜、假真心之谜、心跳率之谜"
			&& gp.gacha[1].source === "hover" && gp.gacha[1].startTs === OPEN_TS && gp.gacha[1].endTs === GACHA_END,
			JSON.stringify(gp && gp.gacha && gp.gacha.map((x) => [x.key, x.title, x.source])));
		check("gachaHoverItems 2 条且按剧目 → 独白排序",
			!!gp && gp.gachaHoverItems.map((x) => x.label.split("：")[0]).join(",") === "蝼蚁的复仇,她心、炉芯",
			JSON.stringify(gp && gp.gachaHoverItems && gp.gachaHoverItems.map((x) => x.label)));

		const ep = B.silverEventPayloadOf([e34, e36], B.SILVER_TZ, NOW);
		check("活动载荷：外显 = 结束更早的「拾星入夜」/ 档期与 raw 逐字",
			!!ep && ep.event === "拾星入夜" && ep.eventDates === STAR_DATES && ep.eventDatesRaw === STAR_RAW,
			JSON.stringify(ep && { event: ep.event, eventDates: ep.eventDates, eventDatesRaw: ep.eventDatesRaw }));
		check("活动悬停逐字：拾星入夜 + 侦探行令 两条原文（3 空格分隔）",
			!!ep && ep.eventHover === EVENT_HOVER, JSON.stringify(ep && ep.eventHover));
		if (ep && ep.eventHover) {
			const metaHits = hoverOutputMetaHits(ep.eventHover);
			check("silver 活动 悬停不含元信息（输出层判定：源站原文里的 UTC+8 / 服务器时间 不算元信息）",
				metaHits.length === 0, JSON.stringify(metaHits));
		}
		check("events[] 2 条：主条 拾星入夜（primary，止 STAR_END）+ 并列条 侦探行令（hover，止 ORDER_END），key 前缀 silver:event:",
			!!ep && ep.events.length === 2
			&& ep.events[0].key === "silver:event:0" && ep.events[0].title === "拾星入夜" && ep.events[0].source === "primary"
			&& ep.events[0].startTs === OPEN_TS && ep.events[0].endTs === STAR_END && ep.events[0].raw === STAR_RAW
			&& ep.events[1].key === "silver:event:1" && ep.events[1].title === "侦探行令" && ep.events[1].source === "hover"
			&& ep.events[1].startTs === OPEN_TS && ep.events[1].endTs === ORDER_END,
			JSON.stringify(ep && ep.events && ep.events.map((x) => [x.key, x.title, x.endTs, x.source])));
		check("eventHoverItems 2 条（拾星入夜 → 侦探行令）",
			!!ep && ep.eventHoverItems.map((x) => x.title).join(",") === "拾星入夜,侦探行令");

		check("时间边界：开服前（12-13）两侧都不算在期 ⇒ null（不提前显示）",
			B.silverGachaPayloadOf([g33, g35], B.SILVER_TZ, NOW_PRE) === null
			&& B.silverEventPayloadOf([e36, e34], B.SILVER_TZ, NOW_PRE) === null);
		check("时间边界：全部档期结束后（2027-03-01）两侧都 null（不硬凑过期档期）",
			B.silverGachaPayloadOf([g33, g35], B.SILVER_TZ, NOW_END) === null
			&& B.silverEventPayloadOf([e36, e34], B.SILVER_TZ, NOW_END) === null);
		const gUnknown = Object.assign({}, g33, { id: "90", banner: "未来池", roles: "测试角色", startTs: null, display: "1.1版本更新后 ~ 2027年1月4日 11:59:59（服务器时间）", raw: "1.1版本更新后 ~ 2027年1月4日 11:59:59（服务器时间）" });
		check("起点未知（1.1版本更新后）⇒ 不进外显（coversNow 不认 null 起点）",
			B.silverGachaPayloadOf([gUnknown], B.SILVER_TZ, NOW) === null);
		const gpMixed = B.silverGachaPayloadOf([g33, gUnknown], B.SILVER_TZ, NOW);
		check("起点未知仍进悬停与 gacha[]（事实不丢：主条仍是蝼蚁的复仇，悬停含未来池原文）",
			!!gpMixed && gpMixed.banner === "蝼蚁的复仇"
			&& gpMixed.gacha.length === 2
			&& String(gpMixed.bannerHover).includes("未来池")
			&& String(gpMixed.bannerHover).includes("1.1版本更新后 ~ 2027年1月4日 11:59:59（服务器时间）"),
			JSON.stringify(gpMixed && [gpMixed.banner, gpMixed.bannerHover, gpMixed.gacha.map((x) => x.title)]));
		const eUnknown = Object.assign({}, e36, { id: "91", event: "未来活动", startTs: null, raw: "1.1版本更新后 ~ 2027年1月25日5:59:59（UTC+8）" });
		const epMixed = B.silverEventPayloadOf([e36, eUnknown], B.SILVER_TZ, NOW);
		check("活动侧起点未知同理：不算已开始但进悬停与 events[]",
			!!epMixed && epMixed.event === "拾星入夜"
			&& epMixed.events.length === 2
			&& String(epMixed.eventHover).includes("未来活动")
			&& String(epMixed.eventHover).includes("1.1版本更新后 ~ 2027年1月25日5:59:59（UTC+8）"),
			JSON.stringify(epMixed && [epMixed.event, epMixed.eventHover, epMixed.events.map((x) => x.title)]));
	}

	// ─────────────────────⑤ 抓取器端到端（真夹具） ─────────────────────
	section("白银之城 ⑤：抓取器端到端（代理 + Referer / 6 次请求 / 缓存共享与过期 / 过期 null / page=2 / 失败语义）");
	{
		const calls = [];
		const f = arm(NOW, calls);
		const g = await f.gacha();
		const expectCalls = [LIST, DET(35), DET(33), DET(36), DET(34), DET(5)];
		check("冷缓存首轮 6 次请求（列表 1 + 详情 5：卡池 35/33 + 活动 36/34/5），URL 与顺序逐字",
			calls.length === 6 && calls.map((x) => x.url).join("\n") === expectCalls.join("\n"),
			"calls=" + calls.length + " " + JSON.stringify(calls.map((x) => x.url)));
		check("全部走宿主代理（没有直连）且每次都带 Referer = /zh-cn/news",
			calls.every((x) => x.raw === false && x.referer === REF),
			JSON.stringify(calls.slice(0, 2)));
		check("只抓 events 分类（不抓 announcements/news 列表）",
			calls.every((x) => !/news_list/.test(x.url) || /type=events/.test(x.url)));
		check("卡池输出：外显 / roles / 档期 / 悬停逐字",
			!!g && g.banner === "蝼蚁的复仇" && g.roles === "灰姑娘、边沁、尔阁、法索"
			&& g.bannerDates === GACHA_DATES && g.bannerDatesRaw === GACHA_RAW
			&& g.startTs === OPEN_TS && g.endTs === GACHA_END && g.bannerHover === GACHA_HOVER,
			JSON.stringify(g && [g.banner, g.roles, g.bannerDates, g.bannerHover]));
		const ev = await f.events();
		check("同一轮活动侧复用缓存 ⇒ 请求数仍为 6（0 新增）",
			calls.length === 6, String(calls.length));
		check("活动输出：外显 / 档期 / 悬停逐字 / events[] 2 条",
			!!ev && ev.event === "拾星入夜" && ev.eventDates === STAR_DATES && ev.eventDatesRaw === STAR_RAW
			&& ev.eventHover === EVENT_HOVER && ev.events.length === 2
			&& ev.events[1].title === "侦探行令" && ev.events[1].endTs === ORDER_END,
			JSON.stringify(ev && [ev.event, ev.eventDates, ev.eventHover]));

		// 6h 内再刷 0 次（不 reset 缓存）
		const callsFresh = [];
		const fFresh = arm(NOW + 60 * 60 * 1000, callsFresh, null, false);
		const evFresh = await fFresh.events();
		const gFresh = await fFresh.gacha();
		check("6h 内再刷（同一 URL）⇒ 0 次请求，输出逐字不变",
			callsFresh.length === 0 && !!evFresh && evFresh.event === "拾星入夜" && !!gFresh && gFresh.banner === "蝼蚁的复仇",
			"calls=" + callsFresh.length);
		// 缓存过期（> 6h）⇒ 重新 6 次
		const callsExpired = [];
		const fExpired = arm(NOW + 7 * 60 * 60 * 1000, callsExpired, null, false);
		const gAgain = await fExpired.gacha();
		check("超过 6h ⇒ 缓存失效重新抓（6 次）", callsExpired.length === 6 && !!gAgain && gAgain.banner === "蝼蚁的复仇", String(callsExpired.length));

		// 过期 now
		const callsEnd = [];
		const fEnd = arm(NOW_END, callsEnd);
		const gEnd = await fEnd.gacha();
		const evEnd = await fEnd.events();
		check("now 远在档期之后（2027-03-01）：仍只抓 6 次（total_page=1 不翻页），两侧都 null",
			gEnd === null && evEnd === null && callsEnd.length === 6, "calls=" + callsEnd.length);

		// page=2 补抓（改夹具 total_page=2 + 合成第 2 页/详情）
		const listPage2 = overridesFromList((j) => { j.data.total_page = 2; });
		const page2Body = JSON.stringify({
			code: 0, desc: "ok",
			data: {
				list: [{ id: "99", title: "「新篇」限时剧目开场", category: "events", show_time: 1800000000, publish_date: "2027-02-01" }],
				total_page: 2, current_page: "2"
			}
		});
		const detail99 = JSON.stringify({
			code: 0, desc: "ok",
			data: {
				id: "99", title: "「新篇」限时剧目开场", category: "events", show_time: 1800000000, publish_date: "2027-02-01",
				content: "<h1>◇【开放时间】</h1><p>◆ 2027年2月1日 11:00 ~ 2027年4月1日 11:59:59（UTC+8）</p><p>◇【概率提升角色】</p><p>◆ 限定5星角色「新角色」</p>"
			}
		});
		const callsP2 = [];
		const fP2 = arm(NOW_END, callsP2, { [LIST]: listPage2, [PAGE2]: page2Body, [DET(99)]: detail99 });
		const gP2 = await fP2.gacha();
		check("第 1 页没找到在期档期且 total_page>1 ⇒ 补抓 page=2（URL 逐字）并抓到新池",
			!!gP2 && gP2.banner === "新篇" && gP2.roles === "新角色"
			&& gP2.bannerDates === "02-01 11:00 ~ 04-01 11:59"
			&& callsP2.length === 8 && callsP2[6].url === PAGE2 && callsP2[7].url === DET(99),
			JSON.stringify(gP2 && [gP2.banner, gP2.roles, gP2.bannerDates]) + " calls=" + callsP2.length + " " + JSON.stringify(callsP2.map((x) => x.url.slice(-40))));

		// 单篇详情抓取失败容忍（33 失败 → 只剩独白池；活动不受影响）
		const callsTol = [];
		const fTol = arm(NOW, callsTol, { [DET(33)]: "__throw__" });
		const gTol = await fTol.gacha();
		const evTol = await fTol.events();
		check("单篇抓取失败容忍：33 失败 ⇒ 卡池外显落到独白「她心、炉芯」/ 无 bannerHover / gacha[] 1 条；活动仍正常",
			!!gTol && gTol.banner === "她心、炉芯" && gTol.roles === "石中流火之谜、办公室之谜、假真心之谜、心跳率之谜"
			&& gTol.bannerHover === void 0 && gTol.gacha.length === 1
			&& !!evTol && evTol.event === "拾星入夜" && evTol.events.length === 2,
			JSON.stringify(gTol && [gTol.banner, gTol.bannerHover, gTol.gacha.length]));
		check("单篇容忍时请求数仍是 6（失败的那篇也计入了尝试）", callsTol.length === 6, String(callsTol.length));

		// 活动侧全部详情失败 ⇒ 活动 side down，卡池仍正常
		const callsEvDown = [];
		const fEvDown = arm(NOW, callsEvDown, { [DET(36)]: "__throw__", [DET(34)]: "__throw__", [DET(5)]: "__throw__" });
		const gWhileEvDown = await fEvDown.gacha();
		const evErr = await errOfAsync(() => fEvDown.events());
		check("活动侧全部详情抓取失败 ⇒ 活动 side 抛 proxy-http-502（down），卡池照常产出（单侧隔离）",
			evErr === "proxy-http-502" && !!gWhileEvDown && gWhileEvDown.banner === "蝼蚁的复仇" && gWhileEvDown.gacha.length === 2,
			JSON.stringify([evErr, gWhileEvDown && gWhileEvDown.banner]));

		// 卡池结构错（33 正文去掉开放时间标签）⇒ 卡池 side 抛 no-window，活动照常
		const d33Broken = JSON.parse(fixtureBody(DET(33)));
		d33Broken.data.content = d33Broken.data.content.replace("◇【开放时间】", "◇【开放时间待定】");
		const callsStruct = [];
		const fStruct = arm(NOW, callsStruct, { [DET(33)]: JSON.stringify(d33Broken) });
		const gStructErr = await errOfAsync(() => fStruct.gacha());
		const evStructOk = await fStruct.events();
		check("卡池公告结构变（标签改名 ⇒ no-window）⇒ 卡池 side 抛 silver-official-changed:no-window，活动侧仍产出",
			gStructErr === "silver-official-changed:no-window" && !!evStructOk && evStructOk.event === "拾星入夜",
			JSON.stringify([gStructErr, evStructOk && evStructOk.event]));

		// 列表结构错 / 抓取失败 ⇒ 两侧都失败
		const fListBad = arm(NOW, [], { [LIST]: "{bad" });
		const gBad = await errOfAsync(() => fListBad.gacha());
		const evBad = await errOfAsync(() => fListBad.events());
		check("列表坏 JSON ⇒ 两侧都抛 silver-official-changed:bad-json",
			gBad === "silver-official-changed:bad-json" && evBad === "silver-official-changed:bad-json",
			JSON.stringify([gBad, evBad]));
		const fListDown = arm(NOW, [], { [LIST]: "__throw__" });
		check("列表抓取失败 ⇒ 两侧都抛 proxy-http-502",
			(await errOfAsync(() => fListDown.gacha())) === "proxy-http-502"
			&& (await errOfAsync(() => fListDown.events())) === "proxy-http-502");
	}

	// ─────────────────────⑥ 引擎整轮 ─────────────────────
	section("白银之城 ⑥：引擎整轮 refresh() —— 请求预算 / 条目记录（卡池 + 活动）");
	{
		B.silverResetCache();
		const calls = [];
		const e = engineAt(NOW, calls);
		const res = await e.refresh();
		const rec = (res && res.games && res.games.silver) || {};
		check("引擎整轮：只抓 silver 一条 ⇒ 6 次请求（同轮两侧共享）",
			calls.length === 6 && calls.every((x) => x.raw === false && x.referer === REF),
			"calls=" + calls.length + " " + JSON.stringify(calls.map((x) => x.url.slice(-30))));
		check("条目记录：卡池外显 蝼蚁的复仇 / 档期 / 悬停 / gacha[] 2 条",
			rec.banner === "蝼蚁的复仇" && rec.roles === "灰姑娘、边沁、尔阁、法索"
			&& rec.bannerDates === GACHA_DATES && rec.bannerDatesRaw === GACHA_RAW
			&& rec.bannerHover === GACHA_HOVER && Array.isArray(rec.gacha) && rec.gacha.length === 2,
			JSON.stringify({ banner: rec.banner, roles: rec.roles, bannerDates: rec.bannerDates, hover: rec.bannerHover, gacha: rec.gacha && rec.gacha.length }));
		check("条目记录：活动外显 拾星入夜 / 档期 / 悬停 / events[] 2 条",
			rec.event === "拾星入夜" && rec.eventDates === STAR_DATES && rec.eventDatesRaw === STAR_RAW
			&& rec.eventHover === EVENT_HOVER && Array.isArray(rec.events) && rec.events.length === 2,
			JSON.stringify({ event: rec.event, eventDates: rec.eventDates, hover: rec.eventHover, events: rec.events && rec.events.length }));
		check("引擎整轮无失败标记（两侧都成功）",
			!rec.gachaFail && !rec.eventFail && !rec.fail && !rec.error,
			JSON.stringify({ gachaFail: rec.gachaFail, eventFail: rec.eventFail }));
	}
}
