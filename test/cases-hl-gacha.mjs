// test/cases-hl-gacha.mjs —— 2026-12-26 碧蓝航线·国服（hl）**卡池侧改读官方维护公告**（bwiki 存档区降为手动备选）
//
// ── 这一段守什么 ──
//   ① 注册：卡池与活动同一条官方维护公告列表（标签「官网公告」）；bwiki 存档区在 altSources（键 hl-bwiki-archive）。
//   ② 纯解析（真夹具 2026-12-26 抓）：
//      · 列表 `hl-cn-list-1226`（20 条，按 displayTime||ctime 倒序）
//      · 详情 `hl-cn-detail-18727`（12-16 维护）：`◆限时建造◆` 段出 1 口池（诺曼底 / 乔治·莱格 /
//        克莱蒙梭·META / 卡萨尔；起点 = 同篇维护窗结束 16:00；终点 = 2027-01-07 23:59）
//      · 详情 `hl-cn-detail-18756`（12-24）、`-18694`（12-10）：没有 `◆限时建造◆` ⇒ pools 0
//      · 详情 `hl-cn-detail-18663`（12-03）：`◆限时建造◆` 是**轻量化复刻说明**（不枚举舰名）⇒ 跳过不产出
//   ③ 抓取器：进度 + Referer + 载荷逐字 + 单池不设 bannerHover + 稳态（详情缓存 24h）
//   ④ 边界：起止闭区间；起点前 1ms / 终点后 1ms / 超过 4 篇扫描范围 ⇒ 如实 null
//   ⑤ 引擎整轮（只开 hl）：冷缓存 3 次（列表 + 18756 + 18727；列表两侧轮内共享 1 次、详情 Promise 共享）
//   ⑥ 手动备选 bwiki：直调仍能出 11-24~12-10（在期时）；默认源一次都不碰 wiki.biligame.com
//   ⑦ 反证：`◆限时建造◆` 结构异常一律抛（no-ships / bad-ship / no-window）；解析错直接 down（不吞成未公布）；
//      单篇详情**抓取**失败容忍（继续看下一篇），全部失败才 down；列表 `{}` ⇒ down
//
// ⚠️ 时间断言一律写**绝对毫秒**（`Date.UTC(...)` 手算），默认时区与 UTC 两道门禁跑同一份期望值。

import { createEngine } from "../packages/core/core.mjs";
import { check, section, fixtureBody } from "./harness.mjs";
import { T } from "./load.mjs";

const TZ_CN = "Asia/Shanghai";
const FIX = (dir) => fixtureBody("fixture:" + dir, { ["fixture:" + dir]: dir + "/response.txt" });
const LIST_BODY = FIX("hl-cn-list-1226");
const DETAILS = {
	18756: FIX("hl-cn-detail-18756"),
	18727: FIX("hl-cn-detail-18727"),
	18694: FIX("hl-cn-detail-18694"),
	18663: FIX("hl-cn-detail-18663")
};
const ARCHIVE_BODY = FIX("hl-bwiki-archive");
const HL = T.parsers.hl;
const ALL_IDS = T.SOURCES.map((s) => s.id);

// `origin=*` 是 bwiki/biligame 收口点自动补的，比对前先剥掉
const norm = (u) => String(u).replace(/[?&]origin=\*/, "");
const detailUrl = (id) => HL.HL_CN_DETAIL_BASE + id;

function makeTransport(sink, overrides) {
	return {
		async fetchRaw(u) { throw new Error("hl 不该直连（biligame 系主机一律走代理）：" + u); },
		async fetchViaProxy(u, opts) {
			const raw = String(u);
			const url = norm(raw);
			if (sink) sink.push({ url, raw, referer: (opts && opts.referer) || "" });
			if (overrides && overrides[url] != null) {
				if (overrides[url] === "__throw__") throw new Error("HTTP 404");
				return overrides[url];
			}
			if (url === HL.HL_CN_LIST_URL) return LIST_BODY;
			if (url === HL.HL_BWIKI_ARCHIVE_URL) return ARCHIVE_BODY;
			for (const id of Object.keys(DETAILS)) if (url === detailUrl(id)) return DETAILS[id];
			throw new Error("hl-gacha 用例没有这个 URL 的夹具：" + url);
		}
	};
}
const makeStore = (seed) => {
	const m = new Map(Object.entries(seed || {}));
	return { map: m, async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } };
};
// 只开 hl（其余全部隐藏）：请求数才可断言
const engineAt = (now, sink, overrides) => createEngine({
	transport: makeTransport(sink, overrides),
	storage: makeStore({ hidden: ALL_IDS.filter((id) => id !== "hl"), shown: ["hl"] }),
	now: () => now,
	timer: { setTimeout, clearTimeout }
});
const useDirect = (sink, overrides) => T.setCoreEnv({ transport: makeTransport(sink, overrides), timer: { setTimeout, clearTimeout } });

const NOW = Date.parse("2026-12-26T06:30:00+08:00");      // 项目当前时刻：12-16 池在期
const NOW_IN = Date.parse("2026-12-01T12:00:00+08:00");  // bwiki 旧期 11-24~12-10 在期
const POOL_START = Date.UTC(2026, 11, 16, 8, 0);         // 2026-12-16 16:00 +08（维护窗结束）
const POOL_END = Date.UTC(2027, 0, 7, 15, 59);           // 2027-01-07 23:59 +08

export default async function run() {
	const src = T.SOURCES.find((s) => s.id === "hl");

	// ─────────────────────① 注册项─────────────────────
	section("hl 卡池侧 ①：注册项（官方维护公告为默认源 + bwiki 存档区为手动备选）");
	check("hl 卡池 url 逐字 = 官方维护公告列表，与活动侧同一条 URL；两侧标签逐字「官网公告」",
		!!src && src.url === HL.HL_CN_LIST_URL && src.source === "官网公告"
		&& src.eventUrl === HL.HL_CN_LIST_URL && src.eventSource === "官网公告"
		&& HL.HL_CN_LIST_URL === "https://api.biligame.com/news/list?gameExtensionId=103&positionId=2&typeId=1&pageNum=1&pageSize=20",
		src ? JSON.stringify([src.url, src.source, src.eventUrl, src.eventSource]) : "缺失");
	check("hl 的 altSources 1 条：label 逐字 + url = bwiki 存档区 + fetcher = hl-bwiki-archive；没有 eventAltSources",
		!!src && Array.isArray(src.altSources) && src.altSources.length === 1
		&& src.altSources[0].label === HL.HL_CN_ALT_BWIKI_LABEL
		&& src.altSources[0].label === "Bwiki（不可靠）"
		&& src.altSources[0].url === HL.HL_BWIKI_ARCHIVE_URL
		&& src.altSources[0].fetcher === "hl-bwiki-archive" && !src.eventAltSources,
		src ? JSON.stringify(src.altSources) : "缺失");
	check("hl 两侧都有来源 ⇒ 出厂展示（defaultHidden === false）；tz = Asia/Shanghai",
		!!src && src.defaultHidden === false && src.tz === TZ_CN,
		src ? JSON.stringify([src.defaultHidden, src.tz]) : "缺失");
	check("抓取器登记：默认卡池 hl / 备选卡池 hl-bwiki-archive / 活动默认 hl.default 都是函数",
		typeof T.GACHA_FETCHERS["hl"] === "function"
		&& typeof T.GACHA_FETCHERS["hl-bwiki-archive"] === "function"
		&& !!(T.EVENT_FETCHERS["hl"] && typeof T.EVENT_FETCHERS["hl"].default === "function")
		&& T.GACHA_FETCHERS["hl"] !== T.GACHA_FETCHERS["hl-bwiki-archive"]);
	check("设置页默认下拉两侧都写「官网公告」",
		T.getDefaultSourceName(src, "url") === "官网公告" && T.getDefaultSourceName(src, "eventUrl") === "官网公告",
		JSON.stringify([T.getDefaultSourceName(src, "url"), T.getDefaultSourceName(src, "eventUrl")]));
	check("常量：卡池侧最多扫 4 篇维护公告（ns_hl_CN_GACHA_MAX_DETAILS）；标记 = 「◆限时建造◆」",
		HL.HL_CN_GACHA_MAX_DETAILS === 4 && HL.HL_CN_POOL_MARK === "◆限时建造◆",
		JSON.stringify([HL.HL_CN_GACHA_MAX_DETAILS, HL.HL_CN_POOL_MARK]));

	// ─────────────────────② 纯解析（官方维护公告真夹具）─────────────────────
	section("hl 卡池侧 ②：官方维护公告纯解析（◆限时建造◆ 段 → 池表）");
	const list = HL.hlCnListOf(JSON.parse(LIST_BODY));
	check("官方列表（hl-cn-list-1226）：20 条，按 displayTime||ctime 严格倒序；前 4 条 = 18756 / 18727 / 18694 / 18663",
		list.length === 20 && list.slice(0, 4).map((x) => x.id).join(",") === "18756,18727,18694,18663"
		&& list.every((x, i) => i === 0 || list[i - 1].sortKey >= x.sortKey),
		JSON.stringify(list.slice(0, 4).map((x) => [x.id, x.title])));
	check("列表里还含 2017 年置顶的《概率公示》（1591）—— 标题过滤「维护公告|更新公告」后不参与扫描",
		list.some((x) => x.id === "1591") && !HL.HL_CN_TITLE_RE.test(list.find((x) => x.id === "1591").title));
	const d18756 = HL.hlCnDetailOf(JSON.parse(DETAILS[18756]), TZ_CN);
	check("12-24 公告（18756）：items 6 条、pools 0（该篇没有 ◆限时建造◆）",
		d18756.items.length === 6 && d18756.pools.length === 0,
		JSON.stringify([d18756.items.length, d18756.pools.length]));
	const d18727 = HL.hlCnDetailOf(JSON.parse(DETAILS[18727]), TZ_CN);
	check("12-16 公告（18727）：maint = 12-16 10:00~16:00；pools 1 口（◆限时建造◆）",
		d18727.maint && d18727.maint.mo === 12 && d18727.maint.d === 16 && d18727.maint.endH === 16
		&& d18727.pools.length === 1,
		JSON.stringify([d18727.maint, d18727.pools.length]));
	const pool = d18727.pools[0];
	check("池表逐字：banner 限时建造 / 4 艘活动舰船（源站顺序）",
		pool.banner === "限时建造"
		&& pool.ships.join("|") === "诺曼底|乔治·莱格|克莱蒙梭·META|卡萨尔"
		&& pool.roles === "诺曼底、乔治·莱格、克莱蒙梭·META、卡萨尔",
		JSON.stringify([pool.banner, pool.ships, pool.roles]));
	check("窗口 = 同篇前面最近的「活动时间」锚点（大型活动「致我的主角」）：12-16 16:00 ~ 2027-01-07 23:59（UTC 手算）",
		pool.startTs === POOL_START && pool.endTs === POOL_END,
		JSON.stringify([pool.startTs, pool.endTs]));
	check("raw 保留源站原文（含年份）、display 走 fmtWindow（跨年两端都带年份）",
		pool.raw === "2026年12月16日维护后 ~ 2027年1月7日维护"
		&& pool.display === "2026-12-16 16:00 ~ 2027-01-07 23:59",
		JSON.stringify([pool.raw, pool.display]));
	const d18694 = HL.hlCnDetailOf(JSON.parse(DETAILS[18694]), TZ_CN);
	check("12-10 公告（18694）：pools 0（作战准备周，没有限时建造段）",
		d18694.items.length === 6 && d18694.pools.length === 0,
		JSON.stringify([d18694.items.length, d18694.pools.length]));
	const d18663 = HL.hlCnDetailOf(JSON.parse(DETAILS[18663]), TZ_CN);
	check("12-03 公告（18663）：◆限时建造◆ 是轻量化复刻说明（不枚举舰名）⇒ 跳过不产出（pools 0，不抛）",
		d18663.items.length === 3 && d18663.pools.length === 0,
		JSON.stringify([d18663.items.length, d18663.pools.length]));

	// ─────────────────────③ 抓取器（默认官方源）─────────────────────
	section("hl 卡池侧 ③：抓取器（官方默认）—— 请求预算 / Referer / 载荷逐字 / 稳态");
	{
		const calls = [];
		HL.hlCnResetCache();
		useDirect(calls);
		const pay = await HL.gachaHl(HL.HL_CN_LIST_URL, undefined, TZ_CN, NOW);
		check("冷缓存 = 3 次请求：列表 → 18756（无池）→ 18727（有池，找到即止）",
			calls.length === 3
			&& calls[0].url === HL.HL_CN_LIST_URL
			&& calls[1].url === detailUrl("18756") && calls[2].url === detailUrl("18727"),
			JSON.stringify(calls.map((c) => c.url)));
		check("全部走宿主代理（fetchRaw 未被调用）且 Referer 逐字 = https://game.bilibili.com/blhx/",
			calls.every((c) => c.referer === "https://game.bilibili.com/blhx/"),
			JSON.stringify([...new Set(calls.map((c) => c.referer))]));
		check("载荷外显：banner 限时建造 / roles 4 艘 / bannerDates 含年份 / bannerDatesRaw 保留原文",
			!!pay && pay.banner === "限时建造"
			&& pay.roles === "诺曼底、乔治·莱格、克莱蒙梭·META、卡萨尔"
			&& pay.bannerDates === "2026-12-16 16:00 ~ 2027-01-07 23:59"
			&& pay.bannerDatesRaw === "2026年12月16日维护后 ~ 2027年1月7日维护",
			JSON.stringify(pay && [pay.banner, pay.roles, pay.bannerDates, pay.bannerDatesRaw]));
		check("绝对时刻与 ② 一致（两端都明确才在期）",
			!!pay && pay.startTs === POOL_START && pay.endTs === POOL_END,
			JSON.stringify(pay && [pay.startTs, pay.endTs]));
		check("单池 ⇒ 不设 bannerHover（共用批次载荷口径：<2 条不给悬停）",
			!!pay && pay.bannerHover === undefined, JSON.stringify(pay && pay.bannerHover));
		check("gacha[] 1 条：key hl:gacha:0 / title 限时建造 / roles 数组 / tz / raw / source primary；show 走共用 cleanRoleNames",
			!!pay && Array.isArray(pay.gacha) && pay.gacha.length === 1
			&& pay.gacha[0].key === "hl:gacha:0" && pay.gacha[0].title === "限时建造"
			&& JSON.stringify(pay.gacha[0].roles) === JSON.stringify(["诺曼底", "乔治·莱格", "克莱蒙梭·META", "卡萨尔"])
			&& pay.gacha[0].tz === TZ_CN && pay.gacha[0].raw === "2026年12月16日维护后 ~ 2027年1月7日维护"
			&& pay.gacha[0].source === "primary"
			&& pay.gacha[0].show === "诺曼底、莱格、META、卡萨尔",
			JSON.stringify(pay && pay.gacha));
		check("gachaHoverItems 1 条：标题 = 「限时建造：诺曼底、乔治·莱格、克莱蒙梭·META、卡萨尔」（悬停由条目反生成）",
			!!pay && Array.isArray(pay.gachaHoverItems) && pay.gachaHoverItems.length === 1
			&& pay.gachaHoverItems[0].title === "限时建造：诺曼底、乔治·莱格、克莱蒙梭·META、卡萨尔",
			JSON.stringify(pay && pay.gachaHoverItems));
		// 稳态：详情进 24h 缓存 ⇒ 只再发列表
		calls.length = 0;
		const pay2 = await HL.gachaHl(HL.HL_CN_LIST_URL, undefined, TZ_CN, NOW);
		check("稳态第 2 次 = 只发列表 1 次（18756 / 18727 详情在 24h 缓存里）且结果不变",
			calls.length === 1 && calls[0].url === HL.HL_CN_LIST_URL && !!pay2 && pay2.banner === "限时建造",
			JSON.stringify(calls.map((c) => c.url)));
		check("默认源全程不碰 bwiki 存档区（一次都没有 wiki.biligame.com 请求）",
			!calls.some((c) => /wiki\.biligame\.com/.test(c.url)));
	}

	// ─────────────────────④ 边界与窗口─────────────────────
	section("hl 卡池侧 ④：边界（起止闭区间；扫描 4 篇都没覆盖 now ⇒ null）");
	{
		const runAt = async (ts) => { const c = []; HL.hlCnResetCache(); useDirect(c); const p = await HL.gachaHl(HL.HL_CN_LIST_URL, undefined, TZ_CN, ts); return { p, c }; };
		const before = await runAt(POOL_START - 1);
		check("起点前 1ms ⇒ null，且顺序扫完 4 篇详情（列表 1 + 18756/18727/18694/18663 各 1）",
			before.p === null && before.c.length === 5
			&& before.c.filter((x) => x.url === detailUrl("18727")).length === 1
			&& before.c.filter((x) => x.url === detailUrl("18663")).length === 1,
			JSON.stringify([before.p, before.c.map((x) => x.url)]));
		const atStart = await runAt(POOL_START);
		check("now = 起点整点 ⇒ 在期（限时建造）", !!atStart.p && atStart.p.banner === "限时建造");
		const atEnd = await runAt(POOL_END);
		check("now = 终点 23:59 ⇒ 仍在期", !!atEnd.p && atEnd.p.banner === "限时建造");
		const after = await runAt(POOL_END + 1);
		check("终点后 1ms ⇒ null", after.p === null, JSON.stringify(after.p));
		const nextDay = await runAt(Date.parse("2027-01-08T12:00:00+08:00"));
		check("2027-01-08（池已过、全部 4 篇都没有在期池）⇒ null", nextDay.p === null, JSON.stringify(nextDay.p));
	}

	// ─────────────────────⑤ 引擎整轮─────────────────────
	section("hl 卡池侧 ⑤：引擎整轮（只开 hl）—— 请求预算 + 外显 + 单侧不互相拖累");
	{
		const calls = [];
		HL.hlCnResetCache();
		const e = engineAt(NOW, calls);
		const r = await e.refresh();
		const rec = r.games.hl || {};
		check("卡池外显 = 限时建造 / 2026-12-16 16:00 ~ 2027-01-07 23:59；gachaFail = null；gacha[] 1 条",
			rec.banner === "限时建造" && rec.bannerDates === "2026-12-16 16:00 ~ 2027-01-07 23:59"
			&& rec.gachaFail === null && Array.isArray(rec.gacha) && rec.gacha.length === 1,
			JSON.stringify([rec.banner, rec.bannerDates, rec.gachaFail, rec.gacha && rec.gacha.length]));
		check("活动侧同轮不受影响：外显 = 铃音寄语 / 12-24 16:00 ~ 12-30 23:59，eventFail = null",
			rec.event === "铃音寄语" && rec.eventDates === "12-24 16:00 ~ 12-30 23:59" && rec.eventFail === null,
			JSON.stringify([rec.event, rec.eventDates, rec.eventFail]));
		check("冷缓存整轮 = 3 次请求（列表 1（两侧轮内共享）+ 18756 + 18727（两侧详情 Promise 共享））",
			calls.length === 3
			&& calls.filter((c) => c.url === HL.HL_CN_LIST_URL).length === 1
			&& calls.filter((c) => c.url === detailUrl("18756")).length === 1
			&& calls.filter((c) => c.url === detailUrl("18727")).length === 1,
			JSON.stringify(calls.map((c) => c.url)));
		check("整轮 Referer 全部 = https://game.bilibili.com/blhx/；没有一个 wiki.biligame.com 请求",
			calls.every((c) => c.referer === "https://game.bilibili.com/blhx/")
			&& !calls.some((c) => /wiki\.biligame\.com/.test(c.url)),
			JSON.stringify([...new Set(calls.map((c) => c.referer))]));
		calls.length = 0;
		const r2 = await e.refresh();
		check("稳态第 2 轮 = 1 次（只列表；4 篇详情 / 日服行解析都在 24h 缓存里）且外显不变",
			calls.length === 1 && calls[0].url === HL.HL_CN_LIST_URL
			&& (r2.games.hl || {}).banner === rec.banner && (r2.games.hl || {}).event === rec.event,
			JSON.stringify(calls.map((c) => c.url)));
	}

	// ─────────────────────⑥ 手动备选：bwiki 存档区─────────────────────
	section("hl 卡池侧 ⑥：手动备选 bwiki 存档区（altSources）—— 解析仍可用，只在手动选中时生效");
	{
		const archivePools = HL.hlBwikiArchivePoolsOf(JSON.parse(ARCHIVE_BODY), TZ_CN);
		check("存档区纯解析仍可用：162 期；首期 2026.11.24-2026.12.10 / 莫洛托夫、锡诺普",
			archivePools.length === 162 && archivePools[0].raw === "2026.11.24-2026.12.10"
			&& archivePools[0].roles === "莫洛托夫、锡诺普",
			JSON.stringify([archivePools.length, archivePools[0].raw, archivePools[0].roles]));
		const calls = [];
		HL.hlCnResetCache();
		useDirect(calls);
		const alt = await T.GACHA_FETCHERS["hl-bwiki-archive"](HL.HL_BWIKI_ARCHIVE_URL, undefined, TZ_CN, NOW_IN);
		check("备选源在期时（now = 12-01 12:00 +08）：限时建造 / 莫洛托夫、锡诺普 / 11-24 00:00 ~ 12-10 23:59",
			!!alt && alt.banner === "限时建造" && alt.roles === "莫洛托夫、锡诺普"
			&& alt.bannerDates === "11-24 00:00 ~ 12-10 23:59" && alt.bannerDatesRaw === "2026.11.24-2026.12.10"
			&& alt.startTs === Date.UTC(2026, 10, 23, 16, 0) && alt.endTs === Date.UTC(2026, 11, 10, 15, 59),
			JSON.stringify(alt && [alt.banner, alt.roles, alt.bannerDates, alt.startTs, alt.endTs]));
		check("备选源请求 1 次、走宿主代理、Referer = https://wiki.biligame.com/；bwiki 收口点补 origin=*",
			calls.length === 1 && calls[0].url === HL.HL_BWIKI_ARCHIVE_URL
			&& /[?&]origin=\*$/.test(calls[0].raw) && calls[0].referer === "https://wiki.biligame.com/",
			JSON.stringify(calls));
		const altNow = await T.GACHA_FETCHERS["hl-bwiki-archive"](HL.HL_BWIKI_ARCHIVE_URL, undefined, TZ_CN, NOW);
		check("备选源在真机当下（12-26）⇒ null（存档区已知滞后，不硬凑过期档期）", altNow === null, JSON.stringify(altNow));
		const codeOf = (json) => { try { HL.hlBwikiArchivePoolsOf(json, TZ_CN); return "没抛"; } catch (e) { return e.message; } };
		const TPL = "{{建造模拟器/限时建造/存档区|";
		check("备选源结构异常码保留：{} ⇒ no-wikitext / orphan-ship / bad-period / no-periods / bad-line",
			codeOf({}) === "hl-bwiki-archive-changed:no-wikitext"
			&& codeOf({ parse: { wikitext: TPL + "莫洛托夫|2}}" } }) === "hl-bwiki-archive-changed:orphan-ship"
			&& codeOf({ parse: { wikitext: TPL + "2026.12.10-2026.11.24}}" } }) === "hl-bwiki-archive-changed:bad-period"
			&& codeOf({ parse: { wikitext: "{|\n|}\n== 标题 ==" } }) === "hl-bwiki-archive-changed:no-periods"
			&& codeOf({ parse: { wikitext: TPL + "2026.11.24-2026.12.10}}\n" + TPL + "某舰|2|备注}}" } }) === "hl-bwiki-archive-changed:bad-line",
			JSON.stringify([codeOf({}), codeOf({ parse: { wikitext: TPL + "莫洛托夫|2}}" } })]));
	}

	// ─────────────────────⑦ 反证（◆限时建造◆ 结构异常一律抛）─────────────────────
	section("hl 卡池侧 ⑦：反证（结构异常抛错；解析错 down 不吞；单篇抓取失败容忍）");
	{
		const MAINT = { mo: 12, d: 16, endH: 16, endMi: 0 };
		const okText = "活动时间2026年12月16日维护后~2027年1月7日维护 ◆限时建造◆ 作战周期内，可建造以下活动舰船： 甲 超稀有 2.0% 乙 精锐 0.5% ※注";
		const okPools = HL.hlCnPoolsOf(okText, 2026, MAINT, TZ_CN);
		check("合成样本：枚举型池表解出 1 口（甲、乙），窗口 = 该篇 活动时间 那条",
			okPools.length === 1 && okPools[0].roles === "甲、乙"
			&& okPools[0].startTs === POOL_START && okPools[0].endTs === POOL_END,
			JSON.stringify(okPools));
		const poolCode = (text) => { try { HL.hlCnPoolsOf(text, 2026, MAINT, TZ_CN); return "没抛"; } catch (e) { return e.message; } };
		check("轻量化复刻说明型（无冒号、不提「可建造以下」）⇒ 跳过，返回 []（不是错误）",
			JSON.stringify(HL.hlCnPoolsOf("活动时间2026年12月3日维护后~2026年12月10日维护 ◆限时建造◆ 活动期间，所开启的轻量化复刻活动的限时建造也将同步开启，可建造限定角色及对应概率与此前开放时保持一致。 ※注", 2026, { mo: 12, d: 3, endH: 15, endMi: 0 }, TZ_CN)) === "[]");
		check("有 ◆限时建造◆ 但不是枚举型、也无「轻量化复刻」⇒ 抛 hl-cn-gacha-changed:no-ships",
			poolCode("活动时间2026年12月16日维护后~2027年1月7日维护 ◆限时建造◆ 说明文字") === "hl-cn-gacha-changed:no-ships",
			poolCode("活动时间2026年12月16日维护后~2027年1月7日维护 ◆限时建造◆ 说明文字"));
		check("枚举型但前面找不到活动时间锚点 ⇒ 抛 hl-cn-gacha-changed:no-window",
			poolCode("◆限时建造◆ 作战周期内，可建造以下活动舰船： 甲 超稀有 2.0%") === "hl-cn-gacha-changed:no-window",
			poolCode("◆限时建造◆ 作战周期内，可建造以下活动舰船： 甲 超稀有 2.0%"));
		check("概率不是数字%⇒ hl-cn-gacha-changed:bad-ship",
			poolCode("活动时间2026年12月16日维护后~2027年1月7日维护 ◆限时建造◆ 作战周期内，可建造以下活动舰船： 甲 超稀有 2％ ※注") === "hl-cn-gacha-changed:bad-ship",
			poolCode("活动时间2026年12月16日维护后~2027年1月7日维护 ◆限时建造◆ 作战周期内，可建造以下活动舰船： 甲 超稀有 2％ ※注"));
		check("舰船段不是三段一组（缺概率）⇒ hl-cn-gacha-changed:bad-ship",
			poolCode("活动时间2026年12月16日维护后~2027年1月7日维护 ◆限时建造◆ 作战周期内，可建造以下活动舰船： 甲 超稀有 ※注") === "hl-cn-gacha-changed:bad-ship");
		const detailCode = (json) => { try { HL.hlCnDetailOf(json, TZ_CN); return "没抛"; } catch (e) { return e.message; } };
		check("详情结构异常：{} ⇒ hl-cn-detail-changed:no-data；无正文 ⇒ no-content",
			detailCode({}) === "hl-cn-detail-changed:no-data"
			&& detailCode({ data: { content: "   " } }) === "hl-cn-detail-changed:no-content",
			JSON.stringify([detailCode({}), detailCode({ data: { content: "   " } })]));
		check("详情里的 ◆限时建造◆ 结构坏 ⇒ 直接抛（不会静默成 pools 0）",
			detailCode({ data: { id: "1", title: "2026维护公告（2026年12月16日10:00）", content: "<p>活动时间2026年12月16日维护后~2027年1月7日维护 ◆限时建造◆ 说明文字</p>" } }) === "hl-cn-gacha-changed:no-ships");

		// 端到端：18727 详情结构坏（{}）⇒ 卡池侧 down（解析错不吞），活动侧照常
		{
			const c = [];
			HL.hlCnResetCache();
			const rec = (await engineAt(NOW, c, { [detailUrl("18727")]: "{}" }).refresh()).games.hl || {};
			check("端到端：18727 详情 {}（解析错）⇒ 卡池侧 **down**（来源改版），活动侧仍出铃音寄语",
				String((rec.gachaFail || {}).kind) === "down" && rec.event === "铃音寄语" && rec.eventFail === null,
				JSON.stringify([rec.gachaFail, rec.event, rec.eventFail]));
		}
		// 端到端：单篇抓取失败容忍 —— 18756 抓取失败 ⇒ 继续看 18727 ⇒ 卡池正常出池、活动也从 18727 取
		{
			const c = [];
			HL.hlCnResetCache();
			const rec = (await engineAt(NOW, c, { [detailUrl("18756")]: "__throw__" }).refresh()).games.hl || {};
			check("端到端：18756 抓取失败（__throw__）⇒ 单篇容忍：18727 照常出池（banner 限时建造 / gachaFail null），活动侧也从 18727 取（eventFail null）",
				rec.banner === "限时建造" && rec.gachaFail === null && rec.eventFail === null,
				JSON.stringify([rec.banner, rec.gachaFail, rec.event, rec.eventFail]));
		}
		// 端到端：全部详情抓取失败 ⇒ 两侧 down
		{
			const ov = {};
			for (const id of ["18756", "18727", "18694", "18663"]) ov[detailUrl(id)] = "__throw__";
			HL.hlCnResetCache();
			const rec = (await engineAt(NOW, [], ov).refresh()).games.hl || {};
			check("端到端：4 篇详情全抓取失败 ⇒ 卡池侧与活动侧都记 down（不是未公布）",
				String((rec.gachaFail || {}).kind) === "down" && String((rec.eventFail || {}).kind) === "down",
				JSON.stringify([rec.gachaFail, rec.eventFail]));
		}
		// 端到端：列表 {} ⇒ 两侧 down
		{
			HL.hlCnResetCache();
			const rec = (await engineAt(NOW, [], { [HL.HL_CN_LIST_URL]: "{}" }).refresh()).games.hl || {};
			check("端到端：公告列表回 {} ⇒ 卡池侧与活动侧都记 down（来源改版）",
				String((rec.gachaFail || {}).kind) === "down" && String((rec.eventFail || {}).kind) === "down",
				JSON.stringify([rec.gachaFail, rec.eventFail]));
		}
	}
}
