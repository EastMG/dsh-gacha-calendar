// test/cases-batch5.mjs —— 第五批：第三方来源 1 条（2026-11-15；2026-12-03 换源）
//
// 落点：`src/client/30-game-neowiz.js` —— 棕色尘埃2（Brown Dust 2）**卡池侧**（活动侧 2026-12-26 起也已接入，
//   细则与回归单独放在 `test/cases-bd2-event.mjs`，这里只守「两侧互不牵连」）。
//   · 默认源（2026-12-03 起）：官方公告 API `webapi.browndust2.com/api`（维护/更新公告里的
//     `Costume Pickup Schedule` 表）；旧第三方站点 bannerhistory.app 降为 `altSources` 手动备选。
//   · 换源原因：bannerhistory.app 2026-12-03 复测被 Cloudflare 按 TLS 指纹拦 Node（403 + challenge），
//     判据见源文件头；官方 API 同日 Node 直连 200 / JSON。
//
// ── 这一段守什么 ──
//   ① **注册项**：默认源 = 官方公告 API / 标签逐字「官方公告（英文）」（用户 2026-12-03 定）/ 活动侧也已配置 / 备选源
//     = 旧标签「bannerhistory.app（英文）」+ 旧地址 + 旧抓取器键；
//   ② **旧源纯解析（保留）**：bannerhistory 的 RSC flight 负载 → data → 窗口（池名 + 角色 + 绝对毫秒），
//     76 口池 / 当期 2 口 / 下一批 3 口 / 多语言名；它仍要能被抓取器认得（备选源不能只是摆设）；
//   ③ **新源纯解析**：公告列表（只收 `Routine Maintenance and Update` 结尾那版、排除 "… Complete"）→
//     维护时刻表（开池绝对时刻）→ `Costume Pickup Schedule` 表 14 行 → 13 个窗口（"After the
//     November 4 maintenance" 那行因拿不到开池时刻被丢弃）/ 三种档期写法 / 名称剥 `[NEW][RERUN][LIMITED]`；
//   ④ **引擎整轮**：卡池侧首轮 **3 次**请求（列表 1 + 详情 2，走宿主代理，URL 逐字；活动侧另发 19 次 ⇒ 整轮 22 次）
//     / 6h 内再刷 **0 次** /
//     外显与悬停逐字 / `gacha` 10 条 / 2027 年 ⇒ null（nomatch）；
//   ⑤ **反证**：列表/详情结构坏 ⇒ 抛错；引擎坏数据 ⇒ gachaFail（不是静默「未公布」）；
//     反向守卫：改夹具里的窗口字面 ⇒ 解析结果跟着变（证明断言钉的是夹具内容）。
//
// ⚠️ 时间断言一律写**绝对毫秒**（`Date.UTC(...)` 手算，不用 `sourceInstant` 自证）：
//    这样 `TZ=UTC` 与 `TZ=Asia/Shanghai` 两道门禁跑的是同一份期望值。
//
// 夹具（真抓，见各自 `response.txt.meta.json`）：
//   · `bd2-pickup-history/`          —— 旧源整页 496,268 B 裁剪（只留承载数据的 script，rows 41 条）；
//   · `bd2-official-notices/`        —— 官方公告列表（inspection 分类，10 条）；
//   · `bd2-official-patch-12-02/`    —— 2026-12-02 维护/更新公告详情（含当期档期表）；
//   · `bd2-official-patch-11-18/`    —— 上一版（只用来解「After the November 18 maintenance」的开池时刻）。

import { createEngine } from "../packages/core/core.mjs";
import { check, section, fixtureBody, assertHoverConvention } from "./harness.mjs";
import { T } from "./load.mjs";

const OLD_NOW = Date.parse("2026-11-15T16:29:00+08:00");   // 旧源夹具真抓时刻（+08）
const OLD_NOW_NEXT = Date.parse("2026-11-20T12:00:00+09:00"); // 旧源下一批（11-19 09:00 KST）开池后
const OLD_NOW_EMPTY = Date.parse("2027-01-01T12:00:00+09:00"); // 旧源全部窗口都结束过
const NOW = Date.parse("2026-12-03T20:15:00+08:00");        // 新源夹具真抓时刻（+08）
const NOW_NEXT = Date.parse("2026-12-11T12:00:00+09:00");    // 12-10 08:59 KST 那口池结束后
const NOW_EMPTY = Date.parse("2027-01-01T12:00:00+09:00");   // 新源全部窗口都结束过
const srcOf = (id) => T.SOURCES.find((s) => s.id === id) || null;
const allIds = () => T.SOURCES.map((s) => s.id);

const makeStore = (seed) => {
	const m = new Map(Object.entries(seed || {}));
	return { map: m, async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } };
};
/** 夹具 transport：默认按 map.json 取夹具原文；`overrides` 里按 URL 覆盖（反证用）。 */
const makeTransport = (sink, overrides) => ({
	async fetchRaw(url) {
		if (sink) sink.push(String(url));
		throw new Error("本批来源走宿主代理（mode=proxy）：" + url);
	},
	async fetchViaProxy(url) {
		const u = String(url);
		if (sink) sink.push(u);
		if (overrides && overrides[u] != null) return overrides[u];
		return fixtureBody(u);
	}
});
const engineAt = (now, shownId, sink, overrides) => {
	const others = allIds().filter((x) => x !== shownId);
	return createEngine({
		transport: makeTransport(sink, overrides),
		storage: makeStore({ hidden: others, shown: [shownId] }),
		now: () => now,
		timer: { setTimeout, clearTimeout }
	});
};

export default async function run() {
	const B = T.parsers.browndust2;
	const OLD_URL = B.BROWNDUST2_URL;                       // 旧源（备选）URL
	const NEW_URL = B.BROWNDUST2_OFFICIAL_LIST_URL;         // 新源（默认）URL
	const OLD_HTML = fixtureBody(OLD_URL);
	const oldData = B.browndust2DataOf(OLD_HTML);
	const oldWindows = B.browndust2WindowsOf(oldData, B.BROWNDUST2_TZ);
	const LIST_TEXT = fixtureBody(NEW_URL);
	const PATCH_ID_12 = "01M8QM4E99SY09KHT4DNMCCBKR";       // 2026-12-02 维护/更新公告
	const PATCH_ID_11 = "01M7HG6T82PXGSMCHAMAJZ1TRN";       // 2026-11-18 维护/更新公告
	const DETAIL_12_TEXT = fixtureBody(B.browndust2OfficialDetailUrlOf(PATCH_ID_12));
	const DETAIL_11_TEXT = fixtureBody(B.browndust2OfficialDetailUrlOf(PATCH_ID_11));
	const DETAIL_12 = B.browndust2OfficialPatchDetailOf(DETAIL_12_TEXT);
	const DETAIL_11 = B.browndust2OfficialPatchDetailOf(DETAIL_11_TEXT);
	const errOf = (fn) => { try { fn(); return ""; } catch (e) { return e && e.message; } };
	const errOfAsync = async (fn) => { try { await fn(); return ""; } catch (e) { return e && e.message; } };
	const kst = (ts) => new Date(ts + 9 * 3600e3).toISOString();
	// 合成一页「最小 RSC flight」：与旧源线上同形（`self.__next_f.push([1,"…"])` 里的 `"data":{…}`），
	// 用来做旧源「只坏一处」的反证（真夹具里的引号是转义过的，直接 replace 容易改不到点上）。
	const pageWithData = (dataText) =>
		'<html><body><script>self.__next_f.push([1,'
		+ JSON.stringify('8:[[{"data":' + dataText + '}]]')
		+ "])</script></body></html>";

	// ═════════ ① 注册项 ═════════
	section("第五批 ①：注册项（默认源 = 官方公告 API / 旧源降为备选 / 两侧都已配置 / 颜色）");
	{
		const s = srcOf("browndust2");
		check("browndust2 已注册（name / tz / 标签逐字 = 官方站名）",
			!!s && s.name === "棕色尘埃2·国际服" && s.tz === "Asia/Seoul" && s.source === "官方公告（英文）",
			s ? JSON.stringify([s.name, s.tz, s.source]) : "缺失");
		check("默认源地址逐字 = 官方公告列表（inspection 分类，只取维护/更新公告）",
			!!s && s.url === NEW_URL && NEW_URL === "https://webapi.browndust2.com/api/notices?locale=en-us&page=0&limit=10&category=inspection",
			s && s.url);
		check("活动侧也已配置（2026-12-26 接入官方公告 event 分类；标签与卡池侧同一口径）",
			!!s && s.eventUrl === "https://webapi.browndust2.com/api/notices?locale=en-us&page=0&limit=20&category=event"
			&& s.eventSource === "官方公告（英文）", s ? JSON.stringify([s.eventUrl, s.eventSource]) : "缺失");
		check("两侧都配置 ⇒ 不再出厂隐藏（defaultHidden = false；活动侧细则见 cases-bd2-event.mjs）",
			!!s && s.defaultHidden === false, s && String(s.defaultHidden));
		check("有配色（面板「颜色 = 游戏」）", !!s && /^#[0-9A-F]{6}$/i.test(String(s.color)), s && String(s.color));
		check("图标取自官方 App 图标（512×512；官网 favicon 只有 16×16 会发虚）",
			!!s && s.icon === "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/1f/50/dc/1f50dc12-47f3-f3f2-3aa0-13acfcbc0d95/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg", s && s.icon);
		check("id 全局唯一（没和既有来源撞 id）", new Set(allIds()).size === allIds().length, String(allIds().length));
		check("常量与实现一致（两个源的 URL / 标签 / 缓存 TTL / tz）",
			B.BROWNDUST2_TZ === "Asia/Seoul" && B.BROWNDUST2_SOURCE_ZONE === "Asia/Seoul"
			&& B.BROWNDUST2_SOURCE_LABEL === "bannerhistory.app（英文）"
			&& B.BROWNDUST2_URL === "https://bannerhistory.app/en/bd2-pickup-history"
			&& B.BROWNDUST2_CACHE_TTL_MS === 24 * 60 * 60 * 1000
			&& B.BROWNDUST2_OFFICIAL_SOURCE_LABEL === "官方公告（英文）"
			&& B.BROWNDUST2_OFFICIAL_REFERER === "https://www.browndust2.com/en-us/news/"
			&& B.BROWNDUST2_OFFICIAL_CACHE_TTL_MS === 6 * 60 * 60 * 1000,
			JSON.stringify([B.BROWNDUST2_TZ, B.BROWNDUST2_SOURCE_LABEL, B.BROWNDUST2_OFFICIAL_SOURCE_LABEL]));
		check("备选源 = 旧 bannerhistory（标签不变 / 旧地址 / 旧抓取器键），且旧键确实挂在 GACHA_FETCHERS 上",
			(() => {
				const alt = (s && s.altSources) || [];
				const e = engineAt(NOW, "browndust2", []);
				return alt.length === 1
					&& alt[0].label === "bannerhistory.app（英文）"
					&& alt[0].url === "https://bannerhistory.app/en/bd2-pickup-history"
					&& alt[0].fetcher === "bd2-bannerhistory"
					&& typeof e.__test.GACHA_FETCHERS["browndust2"] === "function"
					&& typeof e.__test.GACHA_FETCHERS["bd2-bannerhistory"] === "function";
			})(),
			JSON.stringify((s && s.altSources) || null));
	}

	// ═════════ ② 旧源纯解析（保留：备选源仍要认得）═════════
	section("第五批 ②：旧源（备选 bannerhistory）—— RSC flight 负载 → data → 窗口（池名 + 角色 + 绝对毫秒）");
	{
		check("data 对象：game = bd2 / sourceZone = Asia/Seoul / 裁剪后 41 条 row",
			oldData.game === "bd2" && oldData.sourceZone === "Asia/Seoul" && oldData.rows.length === 41,
			JSON.stringify([oldData.game, oldData.sourceZone, oldData.rows.length]));
		check("窗口：76 口池（= 裁剪后 groups 总数），每条起止都齐全且 endTs > startTs",
			oldWindows.length === 76 && oldWindows.every((w) => w.startTs > 0 && w.endTs > w.startTs),
			JSON.stringify([oldWindows.length, oldWindows.filter((w) => !(w.endTs > w.startTs)).length]));
		check("起止 = 站点自算的绝对毫秒（KST 起 09:00 / 止 08:59，245 口池在线上全部如此）",
			oldWindows.every((w) => kst(w.startTs).endsWith("T09:00:00.000Z") && kst(w.endTs).endsWith("T08:59:00.000Z")),
			JSON.stringify(oldWindows.slice(0, 2).map((w) => [kst(w.startTs), kst(w.endTs)])));

		const cur = oldWindows.filter((w) => w.startTs <= OLD_NOW && OLD_NOW <= w.endTs);
		check("旧源当期（2026-11-15 16:29 +08）= 2 口池，按 row 顺序：Night of Betrayal / Maid Name R",
			cur.length === 2 && cur.map((w) => w.banner).join("|") === "Night of Betrayal|Maid Name R",
			JSON.stringify(cur.map((w) => [w.banner, w.roles])));
		check("当期起止逐字：11-05 09:00 ~ 11-19 08:59 / 11-05 09:00 ~ 12-03 08:59（+09 渲染）",
			cur[0].display === "11-05 09:00 ~ 11-19 08:59"
			&& cur[0].startTs === Date.UTC(2026, 10, 5, 0, 0) && cur[0].endTs === Date.UTC(2026, 10, 18, 23, 59)
			&& cur[1].display === "11-05 09:00 ~ 12-03 08:59"
			&& cur[1].startTs === Date.UTC(2026, 10, 5, 0, 0) && cur[1].endTs === Date.UTC(2026, 11, 2, 23, 59),
			JSON.stringify(cur.map((w) => [w.display, w.startTs, w.endTs])));
		check("raw = 源站原文日期对（只到日）/ roles = 角色名（`sub`）",
			cur[0].raw === "2026-11-05 ~ 2026-11-19" && cur[0].roles === "Valze"
			&& cur[1].raw === "2026-11-05 ~ 2026-12-03" && cur[1].roles === "Liatris",
			JSON.stringify(cur.map((w) => [w.raw, w.roles])));

		const nx = oldWindows.filter((w) => w.startTs === Date.UTC(2026, 10, 19, 0, 0));
		check("下一批（2026-11-19 09:00 KST）3 口池：Last Hope / Bittersweet Bunny / Shadow Bunny",
			nx.length === 3 && nx.map((w) => `${w.banner}(${w.roles})`).join("|")
			=== "Last Hope(Loen)|Bittersweet Bunny(Darian)|Shadow Bunny(Eleaneer)",
			JSON.stringify(nx.map((w) => [w.banner, w.roles])));
		check("跨天/跨年判据：2023 老数据两条逐字（06-22 09:00 ~ 07-05 08:59）",
			oldWindows.filter((w) => w.id.startsWith("BD2_20230622_")).length === 2
			&& oldWindows.find((w) => w.banner === "Kendo Club").roles === "Justia"
			&& oldWindows.find((w) => w.banner === "Kendo Club").startTs === Date.UTC(2023, 5, 22, 0, 0)
			&& oldWindows.find((w) => w.banner === "Kendo Club").display === "06-22 09:00 ~ 07-05 08:59",
			JSON.stringify(oldWindows.filter((w) => w.id.startsWith("BD2_20230622_")).map((w) => [w.banner, w.display])));

		check("多语言字段：en 优先，缺 en 依次回退 zh → tw → ja → ko，全空 = 空串",
			B.browndust2LangOf({ en: "A", zh: "甲" }) === "A"
			&& B.browndust2LangOf({ zh: "甲" }) === "甲"
			&& B.browndust2LangOf({ tw: "甲T" }) === "甲T"
			&& B.browndust2LangOf({ ja: "あ" }) === "あ"
			&& B.browndust2LangOf({ ko: "가" }) === "가"
			&& B.browndust2LangOf({}) === "" && B.browndust2LangOf(null) === "",
			JSON.stringify([B.browndust2LangOf({ zh: "甲" }), B.browndust2LangOf({})]));
		check("池名/角色分开取：多成员 ⇒ 池名 ` · ` 连接、角色 `、` 连接；全空 ⇒ 用 group id 去掉日期前缀兜底",
			(() => {
				const multi = B.browndust2LabelOf({ id: "BD2_20260101_A_B", members: [
					{ name: { en: "Cost A" }, sub: { en: "Role A" } },
					{ name: { en: "Cost B" }, sub: { en: "Role B" } }
				] });
				const bare = B.browndust2LabelOf({ id: "BD2_20260101_Some_Costume", members: [] });
				return multi.name === "Cost A · Cost B" && multi.role === "Role A、Role B"
					&& bare.name === "Some Costume" && bare.role === "";
			})(),
			JSON.stringify(B.browndust2LabelOf(oldData.rows[0].groups[0])));

		const items = B.browndust2ItemsOf(oldWindows);
		check("条目事实：与窗口一一对应、_i 连续、isMain = true（喂共用载荷生成器）",
			items.length === oldWindows.length && items.every((it, i) => it._i === i && it.isMain === true
				&& it.banner === oldWindows[i].banner && it.roles === oldWindows[i].roles
				&& it.startTs === oldWindows[i].startTs && it.endTs === oldWindows[i].endTs),
			JSON.stringify(items[0]));
		check("旧源抓取器仍是「认得」的：直调 `bd2-bannerhistory` 在旧夹具时刻给出旧外显",
			await (async () => {
				B.browndust2ResetCache();
				const e = engineAt(OLD_NOW, "browndust2", []);
				const out = await e.__test.GACHA_FETCHERS["bd2-bannerhistory"](OLD_URL, undefined, "Asia/Seoul", OLD_NOW);
				return !!out && out.banner === "Night of Betrayal" && out.roles === "Valze"
					&& out.bannerDates === "11-05 09:00 ~ 11-19 08:59";
			})(),
			"old fetcher via alt key");
	}

	// ═════════ ③ 新源纯解析（官方公告）═════════
	section("第五批 ③：新源（官方公告 API）—— 列表 → 维护时刻 → 档期表 → 窗口");
	{
		const notices = B.browndust2OfficialPatchNoticesOf(LIST_TEXT);
		check("列表：inspection 分类 10 条里收 3 条维护/更新公告（含源站改名成 `… (Edited)` 的 11-04；`… Complete` 仍被排除）",
			notices.length === 3
			&& notices[0].id === PATCH_ID_12 && notices[0].subject === "📢December 2 (UTC) Routine Maintenance and Update"
			&& notices[1].id === PATCH_ID_11 && notices[1].subject === "📢November 18 (UTC) Routine Maintenance and Update"
			&& notices[2].id === "01M6FHJ6KJDQR6GCCPN5R1DD9Y"
			&& notices[2].subject === "📢November 4 (UTC) Routine Maintenance and Update (Edited)"
			&& !notices.some((n) => /Complete/.test(n.subject)),
			JSON.stringify(notices.map((n) => n.subject)));

		const maint12 = B.browndust2OfficialMaintWindowOf(
			"■ Maintenance Schedule: December 2, 9:50 PM (UTC) - December 3, 3:25 AM (UTC) (5 hrs 35 mins)"
		);
		check("维护时刻表解析：key = 维护开始日（`December 2`）/ 开池时刻 = 维护结束 UTC（12-03 03:25）",
			maint12.key === "December 2" && maint12.endTs === Date.UTC(2026, 11, 3, 3, 25),
			JSON.stringify(maint12));
		const w12 = B.browndust2OfficialWindowsOf([DETAIL_12, DETAIL_11], B.BROWNDUST2_TZ);
		const rows12 = B.browndust2OfficialScheduleRowsOf(DETAIL_12.html);
		check("档期表：14 行（`Costume Pickup Schedule` 表；列 = 档期 / 名称 / 商店说明）",
			rows12.length === 14 && rows12[0].period === "After the November 18 maintenance - before the December 2 maintenance"
			&& rows12[0].name === "[NEW] Cheers to Victory Venaka",
			JSON.stringify([rows12.length, rows12[0]]));
		check("窗口 13 条（= 14 行 − 1 条起点维护日拿不到开池时刻：`After the November 4 maintenance` 那行）",
			w12.length === 13
			&& !w12.some((w) => w.banner === "Maid Name R Liatris"),
			JSON.stringify([w12.length, w12.map((w) => w.banner).slice(0, 3)]));
		check("维护时刻表 → 开池绝对时刻（12-02 公告：维护 12-02 21:50 ~ 12-03 03:25 UTC ⇒ 12-03 12:25 KST）",
			w12.filter((w) => w.banner === "Pure Santa Sacred Justia")[0].startTs === Date.UTC(2026, 11, 3, 3, 25)
			&& w12.filter((w) => w.banner === "Pure Santa Sacred Justia")[0].display === "12-03 12:25 ~ 12-31 08:59",
			JSON.stringify(w12.filter((w) => w.banner === "Pure Santa Sacred Justia")[0]));
		check("上一版公告只用来解开池时刻（11-18 公告：11-18 23:50 ~ 11-19 03:00 UTC ⇒ 11-19 12:00 KST）",
			w12.filter((w) => w.banner === "Bittersweet Bunny Darian")[0].startTs === Date.UTC(2026, 10, 19, 3, 0)
			&& w12.filter((w) => w.banner === "Bittersweet Bunny Darian")[0].endTs === Date.UTC(2026, 11, 16, 23, 59)
			&& w12.filter((w) => w.banner === "Bittersweet Bunny Darian")[0].display === "11-19 12:00 ~ 12-17 08:59",
			JSON.stringify(w12.filter((w) => w.banner === "Bittersweet Bunny Darian")[0]));
		check("三种档期写法都收：`After/before 维护`、`After 维护 - 绝对 UTC`、`绝对 UTC - before 维护`",
			// ① After/before 维护
			w12.filter((w) => w.banner === "Miracle Santa Mamonir")[0].endTs === Date.UTC(2026, 11, 16, 23, 59)
			// ② After 维护 - 绝对 UTC（December 9, 11:59 PM (UTC) ⇒ 12-10 08:59 KST）
			&& w12.filter((w) => w.banner === "Nightmare Bunny Eclipse")[0].endTs === Date.UTC(2026, 11, 9, 23, 59)
			&& w12.filter((w) => w.banner === "Nightmare Bunny Eclipse")[0].display === "12-03 12:25 ~ 12-10 08:59"
			// ③ 绝对 UTC - before 维护（December 10, 12:00 AM (UTC) ⇒ 12-10 09:00 KST）
			&& w12.filter((w) => w.banner === "Masquerade Bunny Celia")[0].startTs === Date.UTC(2026, 11, 10, 0, 0)
			&& w12.filter((w) => w.banner === "Masquerade Bunny Celia")[0].endTs === Date.UTC(2026, 11, 16, 23, 59),
			JSON.stringify(w12.filter((w) => /Eclipse|Celia/.test(w.banner))));
		check("名称剥标记：`[NEW]/[RERUN]/[LIMITED]`（可连写）不掉字、不留括号",
			w12.every((w) => w.banner !== "" && !/[\[\]]/.test(w.banner))
			&& w12.some((w) => w.banner === "Bittersweet Bunny Darian")   // 源文 `[LIMITED][RERUN] Bittersweet Bunny Darian`
			&& B.browndust2OfficialNameOf("[LIMITED][RERUN] Bittersweet Bunny Darian") === "Bittersweet Bunny Darian",
			JSON.stringify(w12.map((w) => w.banner)));
		check("公告不区分服装名/角色名 ⇒ roles 一律空串（不猜拆名）",
			w12.every((w) => w.roles === ""), JSON.stringify(w12.slice(0, 2).map((w) => w.roles)));

		const cur = w12.filter((w) => w.startTs <= NOW && NOW <= w.endTs);
		check("新源当期（2026-12-03 20:15 +08）= 10 口池（含上一版公告里仍在期的复刻池）",
			cur.length === 10
			&& cur.map((w) => w.banner).join("|") === "Bittersweet Bunny Darian|Shadow Bunny Eleaneer|Pure Santa Sacred Justia|Miracle Santa Mamonir|Reclaimed Destiny Sacred Justia|Robin Hood Zenith|Retired Legend Olivier|Deal Snatcher Luvencia|Comeback Idol Yuri|Nightmare Bunny Eclipse",
			JSON.stringify(cur.map((w) => w.banner)));
		check("当期不含未开池（Masquerade Bunny Celia 12-10 才开）与已结束（12-03 08:59 结束的那批）",
			!cur.some((w) => w.banner === "Masquerade Bunny Celia")
			&& !cur.some((w) => w.banner === "Cheers to Victory Venaka" || w.banner === "Last Hope Loen")
			&& cur.some((w) => w.banner === "Nightmare Bunny Eclipse"),
			JSON.stringify(cur.map((w) => w.banner)));
		check("12-11 12:00 +09：当期换人 —— Eclipse 结束、Celia 开池（仍 10 口）",
			(() => {
				const c = w12.filter((w) => w.startTs <= NOW_NEXT && NOW_NEXT <= w.endTs);
				return c.length === 10
					&& !c.some((w) => w.banner === "Nightmare Bunny Eclipse")
					&& c.some((w) => w.banner === "Masquerade Bunny Celia");
			})(),
			"next batch active set");
	}

	// ═════════ ④ 引擎整轮（新默认源）═════════
	section("第五批 ④：引擎整轮 —— 首轮 3 次请求 / 6h 内 0 次 / 外显与悬停逐字 / gacha 数组");
	{
		B.browndust2OfficialResetCache(); B.browndust2EventResetCache();
		const calls = [];
		const e = engineAt(NOW, "browndust2", calls);
		const rec = (await e.refresh()).games.browndust2 || {};
		check("卡池侧首轮 3 次请求（列表 1 + 最近两版公告详情各 1，走宿主代理，URL 逐字）",
			calls[0] === NEW_URL
			&& calls[1] === "https://webapi.browndust2.com/api/notices/" + PATCH_ID_12 + "?locale=en-us"
			&& calls[2] === "https://webapi.browndust2.com/api/notices/" + PATCH_ID_11 + "?locale=en-us",
			"requests=" + calls.length + " " + JSON.stringify(calls.slice(0, 3)));
		check("同一轮里活动侧另发 19 次（维护列表 1 + 维护详情 2 + 活动列表 1 + 活动详情 15）⇒ 整轮 22 次",
			calls.length === 22
			&& calls.filter((u) => /category=event/.test(u)).length === 1
			&& calls.filter((u) => /category=inspection/.test(u)).length === 2,
			"requests=" + calls.length);
		check("外显：卡池 = Nightmare Bunny Eclipse（结束最早的在期池）/ 12-03 12:25 ~ 12-10 08:59 / raw 逐字",
			rec.banner === "Nightmare Bunny Eclipse" && rec.roles === ""
			&& rec.bannerDates === "12-03 12:25 ~ 12-10 08:59"
			&& rec.bannerDatesRaw === "After the December 2 maintenance - December 9, 11:59 PM (UTC)"
			&& rec.gachaFail === null,
			JSON.stringify([rec.banner, rec.roles, rec.bannerDates, rec.bannerDatesRaw, rec.gachaFail]));
		check("活动侧：已配置并产出（本轮 NOW = 12-03 20:15 +08 ⇒ 18 条在期 / eventFail = null；细则见 cases-bd2-event.mjs）",
			rec.event === "Nightmare Bunny Eclipse Pickup Event Mission" && rec.eventFail === null
			&& Array.isArray(rec.events) && rec.events.length === 18,
			JSON.stringify([rec.event, rec.eventFail, (rec.events || []).length]));
		check("悬停逐字 20 行（10 口在期池，名称 ⏎ 档期，结束升序）",
			rec.bannerHover === "Nightmare Bunny Eclipse\n12-03 12:25 ~ 12-10 08:59\n"
				+ "Bittersweet Bunny Darian\n11-19 12:00 ~ 12-17 08:59\n"
				+ "Shadow Bunny Eleaneer\n11-19 12:00 ~ 12-17 08:59\n"
				+ "Miracle Santa Mamonir\n12-03 12:25 ~ 12-17 08:59\n"
				+ "Reclaimed Destiny Sacred Justia\n12-03 12:25 ~ 12-17 08:59\n"
				+ "Pure Santa Sacred Justia\n12-03 12:25 ~ 12-31 08:59\n"
				+ "Robin Hood Zenith\n12-03 12:25 ~ 12-31 08:59\n"
				+ "Retired Legend Olivier\n12-03 12:25 ~ 12-31 08:59\n"
				+ "Deal Snatcher Luvencia\n12-03 12:25 ~ 12-31 08:59\n"
				+ "Comeback Idol Yuri\n12-03 12:25 ~ 12-31 08:59",
			JSON.stringify(rec.bannerHover));
		if (rec.bannerHover) assertHoverConvention("browndust2 卡池悬停", rec.bannerHover, { requireSet: true });
		check("gacha 数组 10 条（key 前缀 browndust2:gacha，primary / hover 各就各位，tz = Asia/Seoul）",
			Array.isArray(rec.gacha) && rec.gacha.length === 10
			&& rec.gacha[0].key === "browndust2:gacha:0" && rec.gacha[0].source === "primary"
			&& rec.gacha[1].key === "browndust2:gacha:1" && rec.gacha[1].source === "hover"
			&& rec.gacha[9].key === "browndust2:gacha:9" && rec.gacha[9].source === "hover"
			&& rec.gacha.every((x) => x.tz === "Asia/Seoul"),
			JSON.stringify((rec.gacha || []).map((x) => [x.key, x.source])));

		// 同一引擎 6h 内再刷 ⇒ 解析结果按 URL 缓存 ⇒ 0 次请求
		const before = calls.length;
		const rec2 = (await e.refresh()).games.browndust2 || {};
		check("同一引擎再刷一次：0 次新请求（6h 缓存），外显不变",
			calls.length === before && rec2.banner === rec.banner && rec2.bannerHover === rec.bannerHover,
			"new requests=" + (calls.length - before));

		// 12-10 08:59 KST 那口池结束后：外显换成下一批结束最早的（Bittersweet Bunny Darian）
		B.browndust2OfficialResetCache(); B.browndust2EventResetCache();
		const recN = (await engineAt(NOW_NEXT, "browndust2", []).refresh()).games.browndust2 || {};
		check("2026-12-11 12:00 +09：外显 = Bittersweet Bunny Darian / 11-19 12:00 ~ 12-17 08:59 / gachaFail = null",
			recN.banner === "Bittersweet Bunny Darian" && recN.roles === ""
			&& recN.bannerDates === "11-19 12:00 ~ 12-17 08:59"
			&& recN.bannerDatesRaw === "After the November 18 maintenance - before the December 16 maintenance"
			&& recN.gachaFail === null,
			JSON.stringify([recN.banner, recN.bannerDates, recN.bannerDatesRaw]));
		check("2026-12-11：悬停 10 口池 —— Eclipse 已结束、Masquerade Bunny Celia（12-10 开）补进来",
			typeof recN.bannerHover === "string"
			&& recN.bannerHover.split("\n").length === 20
			&& !recN.bannerHover.includes("Nightmare Bunny Eclipse")
			&& recN.bannerHover.includes("Masquerade Bunny Celia"),
			JSON.stringify(recN.bannerHover));

		// 全部窗口都结束过 ⇒ null（当期没有，不是失败）
		B.browndust2OfficialResetCache(); B.browndust2EventResetCache();
		const recE = (await engineAt(NOW_EMPTY, "browndust2", []).refresh()).games.browndust2 || {};
		check("2027-01-01：当期没有 ⇒ banner 空串 + gachaFail.kind = nomatch（不硬凑过期档期）",
			recE.banner === "" && String((recE.gachaFail || {}).kind) === "nomatch",
			JSON.stringify([recE.banner, recE.gachaFail]));
	}

	// ═════════ ⑤ 反证（结构坏 ⇒ 抛错；引擎坏数据 ⇒ 失败；改夹具窗口 ⇒ 结果变）═════════
	section("第五批 ⑤：反证 —— 官方公告结构坏 ⇒ 抛错 / 引擎坏数据 ⇒ gachaFail / 反向守卫");
	{
		check("反证：列表空串 ⇒ `browndust2-official-list-changed:empty`；坏 JSON ⇒ `:bad-json`",
			errOf(() => B.browndust2OfficialPatchNoticesOf("")) === "browndust2-official-list-changed:empty"
			&& errOf(() => B.browndust2OfficialPatchNoticesOf("{}")) === "browndust2-official-list-changed:no-items"
			&& errOf(() => B.browndust2OfficialPatchNoticesOf("not json")) === "browndust2-official-list-changed:bad-json",
			JSON.stringify([errOf(() => B.browndust2OfficialPatchNoticesOf("")), errOf(() => B.browndust2OfficialPatchNoticesOf("{}"))]));
		check("反证：列表里没有维护/更新公告（只有 `… Complete` / 别的体裁）⇒ `:no-patch`（不是静默空）",
			errOf(() => B.browndust2OfficialPatchNoticesOf(JSON.stringify({ items: [
				{ id: "x", publishedAt: "2026-12-03T00:00:00.000Z", subject: "📢December 2 (UTC) Routine Maintenance and Update Complete" }
			] }))) === "browndust2-official-list-changed:no-patch",
			"complete-only list");
		check("反证：详情坏（`{}` / 没有 contentHtml/content）⇒ `browndust2-official-patch-changed:bad-detail`",
			errOf(() => B.browndust2OfficialPatchDetailOf("{}")) === "browndust2-official-patch-changed:bad-detail"
			&& errOf(() => B.browndust2OfficialPatchDetailOf(JSON.stringify({ id: "x", publishedAt: "t" })))
			=== "browndust2-official-patch-changed:bad-detail",
			"bad detail");
		check("反证：公告正文没有维护时刻表 ⇒ `:no-maintenance`",
			errOf(() => B.browndust2OfficialMaintWindowOf("no maintenance schedule here"))
			=== "browndust2-official-patch-changed:no-maintenance",
			errOf(() => B.browndust2OfficialMaintWindowOf("")));
		check("反证：最新公告没有 `Costume Pickup Schedule` 表 ⇒ `:no-schedule`",
			errOf(() => B.browndust2OfficialWindowsOf([{
				html: "<div>■ Maintenance Schedule: December 2, 9:50 PM (UTC) - December 3, 3:25 AM (UTC)</div>",
				publishedAt: "2026-12-01T00:00:00.000Z"
			}], B.BROWNDUST2_TZ)) === "browndust2-official-patch-changed:no-schedule",
			"no schedule table");
		check("反证：一条窗口都没有 / 起止倒挂的行被丢弃（不清空整批）",
			errOf(() => B.browndust2OfficialWindowsOf([], B.BROWNDUST2_TZ)) === "browndust2-official-patch-changed:no-patch"
			&& (() => {
				const html = "<div>■ Maintenance Schedule: December 2, 9:50 PM (UTC) - December 3, 3:25 AM (UTC)</div>"
					+ "<table><tr><th colspan=\"3\"><div>Costume Pickup Schedule</div></th></tr>"
					+ "<tr><td>After the December 2 maintenance - before the December 30 maintenance</td><td>[NEW] Good One</td><td>x</td></tr>"
					+ "<tr><td>After the December 2 maintenance - before the December 2 maintenance</td><td>Bad One</td><td>x</td></tr>"
					+ "</table>";
				const ws = B.browndust2OfficialWindowsOf([{ html, publishedAt: "2026-12-01T00:00:00.000Z" }], B.BROWNDUST2_TZ);
				return ws.length === 1 && ws[0].banner === "Good One"
					&& ws[0].startTs === Date.UTC(2026, 11, 3, 3, 25) && ws[0].endTs === Date.UTC(2026, 11, 30, 23, 59);
			})(),
			"dirty row dropped");
		check("反证：引擎里列表回 `{}` ⇒ 卡池侧失败（gachaFail 有值），**不是**静默成「未公布」",
			await (async () => {
				B.browndust2OfficialResetCache(); B.browndust2EventResetCache();
				const r = (await engineAt(NOW, "browndust2", [], { [NEW_URL]: "{}" }).refresh()).games.browndust2 || {};
				return r.banner === "" && !!(r.gachaFail && r.gachaFail.kind) && r.gachaFail.kind !== "nomatch";
			})(),
			"engine bad list");
		check("反证：详情整页回空串 ⇒ 引擎同样判失败（不是首页空）",
			await (async () => {
				B.browndust2OfficialResetCache(); B.browndust2EventResetCache();
				const detailUrl = B.browndust2OfficialDetailUrlOf(PATCH_ID_12);
				const r = (await engineAt(NOW, "browndust2", [], { [detailUrl]: "" }).refresh()).games.browndust2 || {};
				return r.banner === "" && !!(r.gachaFail && r.gachaFail.kind) && r.gachaFail.kind !== "nomatch";
			})(),
			"engine empty detail");
		check("**反向守卫**：把夹具里的结束维护日 `December 30` 改成 `December 23` ⇒ 该窗口 endTs 跟着变（断言钉的是夹具内容）",
			(() => {
				const patched = DETAIL_12_TEXT.replace(/before the December 30 maintenance/g, "before the December 23 maintenance");
				if (patched === DETAIL_12_TEXT) return false;   // 改不到 ⇒ 守卫本身失效
				const ws = B.browndust2OfficialWindowsOf([
					B.browndust2OfficialPatchDetailOf(patched), DETAIL_11
				], B.BROWNDUST2_TZ);
				const w = ws.filter((x) => x.banner === "Pure Santa Sacred Justia")[0];
				return !!w && w.endTs === Date.UTC(2026, 11, 23, 23, 59) && w.endTs !== Date.UTC(2026, 11, 30, 23, 59);
			})(),
			"fixture window mutated");
	}

	// ═════════ ⑥ 旧源负面（保留：结构变仍要抛）═════════
	section("第五批 ⑥：旧源反证（保留）—— 结构变 ⇒ 抛错（不是 nomatch）");
	{
		check("反证：空串 ⇒ `browndust2-page-changed:empty`",
			errOf(() => B.browndust2DataOf("")) === "browndust2-page-changed:empty",
			errOf(() => B.browndust2DataOf("")));
		check("反证：`{}` / 没有 flight 推送 ⇒ `browndust2-payload-changed:no-data`",
			errOf(() => B.browndust2DataOf("{}")) === "browndust2-payload-changed:no-data"
			&& errOf(() => B.browndust2DataOf("<html><body>no push here</body></html>")) === "browndust2-payload-changed:no-data",
			errOf(() => B.browndust2DataOf("{}")));
		check("反证：负载 JSON 坏（rows 的数组括号被换）⇒ `browndust2-payload-changed:bad-data`",
			errOf(() => B.browndust2DataOf(pageWithData('{"game":"bd2","sourceZone":"Asia/Seoul","rows":{')))
			=== "browndust2-payload-changed:bad-data",
			errOf(() => B.browndust2DataOf(pageWithData('{"game":"bd2","sourceZone":"Asia/Seoul","rows":{'))));
		check("反证：页面声明的时区变了（Asia/Seoul → UTC）⇒ `browndust2-payload-changed:zone`",
			errOf(() => B.browndust2DataOf(pageWithData(JSON.stringify({ ...oldData, sourceZone: "UTC" }))))
			=== "browndust2-payload-changed:zone",
			"zone changed");
		check("反证：`game` 不是 bd2 ⇒ `no-data`（锚没了）",
			errOf(() => B.browndust2DataOf(pageWithData(JSON.stringify({ ...oldData, game: "zzz" }))))
			=== "browndust2-payload-changed:no-data",
			"game changed");
		check("反证：rows 为空 / 一条合法窗口都没有 ⇒ `browndust2-payload-changed:no-window`（结构变，不是未公布）",
			errOf(() => B.browndust2WindowsOf({ rows: [] }, B.BROWNDUST2_TZ)) === "browndust2-payload-changed:no-window"
			&& errOf(() => B.browndust2WindowsOf({ rows: [{ groups: [{ id: "x", startAt: 2, endAt: 1 }] }] }, B.BROWNDUST2_TZ))
			=== "browndust2-payload-changed:no-window",
			errOf(() => B.browndust2WindowsOf({ rows: [] }, B.BROWNDUST2_TZ)));
		check("反证：旧源脏行（起止倒挂 / 非数字）**丢弃**，不清空整批（另一条合法窗口照出）",
			(() => {
				const ws = B.browndust2WindowsOf({
					rows: [{ groups: [
						{ id: "BD2_20260101_Bad", startAt: 100, endAt: 50, members: [{ name: { en: "Bad" } }] },
						{ id: "BD2_20260101_Good", startAt: 100, endAt: 200, members: [{ name: { en: "Good" } }] },
						{ id: "BD2_20260101_NaN", startAt: "x", endAt: 200, members: [{ name: { en: "NaN" } }] }
					] }]
				}, B.BROWNDUST2_TZ);
				return ws.length === 1 && ws[0].banner === "Good" && ws[0].startTs === 100 && ws[0].endTs === 200;
			})(),
			"old dirty rows dropped");
		check("反证：旧抓取器直调在 2027 年 ⇒ null（覆盖不到 now 就返回 null，不是失败）",
			await (async () => {
				B.browndust2ResetCache();
				const e = engineAt(OLD_NOW_EMPTY, "browndust2", []);
				const s = e.__test.SOURCES.find((x) => x.id === "browndust2");
				const out = await e.__test.GACHA_FETCHERS["bd2-bannerhistory"](s.altSources[0].url, undefined, s.tz, OLD_NOW_EMPTY);
				return out === null;
			})(),
			"old null at 2027");
		check("旧源下一批开池后（OLD_NOW_NEXT）：旧抓取器给出 Last Hope / Loen",
			await (async () => {
				B.browndust2ResetCache();
				const e = engineAt(OLD_NOW_NEXT, "browndust2", []);
				const s = e.__test.SOURCES.find((x) => x.id === "browndust2");
				const out = await e.__test.GACHA_FETCHERS["bd2-bannerhistory"](s.altSources[0].url, undefined, s.tz, OLD_NOW_NEXT);
				return !!out && out.banner === "Last Hope" && out.roles === "Loen";
			})(),
			"old next batch");
	}
}