// test/cases-new5.mjs —— 2026-11-09 新接入的 5 款（用户：「五个都接入，暂时没有数据源的就留空未配置」）
//
// ── 这一段守什么 ──
//   ① **注册项**：5 条的 id / 名称 / 图标 / tz / 颜色都在，id 全局唯一；**有源的接全、无源的留空**：
//      · `wqmt` 两侧都有（bwiki 卡池 + 官方资讯 API 活动）；
//      · `pengpeng` 卡池 + 活动（卡池 bwiki **SMW `action=ask`**；活动 TapTap feed JSON）；
//      · `wd` 两侧都有（米游社公告 forum_id=33，卡池 + 活动）；
//      · `hlr` 两侧都有（官网新闻列表 + 详情，卡池 + 活动）；
//      · `cytq` 两侧都不写（**本批唯一**仍然「未配置」的条目）。
//      ⚠️ 2026-11-09 晚改：`wd` / `hlr` / `pengpeng` 的活动侧是用新调研到的源接上的，
//         不再是「未配置」——本文件原先那几条「留空」断言已逐条改成「已配置」，理由见 ①/⑤。
//   ② **无期迷途卡池**：真夹具（`test/fixtures/wqmt-bwiki`，2026-11-09 抓）逐字断言
//      池名 / 卡池类型 / 角色 / 档期文本 / 绝对时刻 + `gacha[]` 逐条 + 悬停文本。
//      ⚠️ 2026-11-09 改口径：`开服后` **不再留 null** —— 有维护公告就取窗口结束（10-27 14:00），
//      没有就退常量 14:00（11-11 那批）。于是"未来批"如实是未来（state=wait），不再假在期。
//      只有"日期/年份都定不下来"才给 null（`wqmtEndOfPoint` 的末尾分支，② 段末尾反证）。
//   ③ **无期迷途活动**：真夹具（资讯列表 + 6 条正文）逐字断言 2 条在期活动；另加锚点机制的正反两例。
//   ④ **夜幕之下卡池**：夹具在抓取那天（2026-09-10 那一批）**已经过期** ⇒ 用批内时刻断言
//      逐字值，并单独钉住"当前时刻没有在期池 ⇒ 返回 null（未公布，不是失败）"。
//      （活动侧的新用例在 `test/cases-pengpeng-event.mjs`，不混在这里。）
//   ⑤ **「未配置」路径**（现在只剩 `cytq`）：不抓取、不抛错、不产生 fail；自检里算 `unconfigured`
//      而**不是** `down`；面板那一格派生不出条目（⇒ 写「该来源无数据」），所以也不会进刷新横幅的悬停明细
//      （2026-11-10 起失败信息不再单独占一条横条，已并入底栏刷新横幅的悬停）。
//
// ⚠️ 时间断言一律写**绝对毫秒**（`Date.UTC(...)` 手算，不用 `sourceInstant` 自证）：
//    这样 `TZ=UTC` 与 `TZ=Asia/Shanghai` 两道门禁跑的是同一份期望值 —— 谁把源站墙钟按本机时区
//    解释，这里立刻红。

import { createEngine } from "../packages/core/core.mjs";
import { check, section, fixtureBody, assertHoverConvention } from "./harness.mjs";
import { T } from "./load.mjs";
import { readFileSync } from "node:fs";

// 直接读夹具原文（不走 transport）：给"看响应长什么样"的反证用
const fixtureBodyText = (p) => readFileSync(new URL("./fixtures/" + p, import.meta.url), "utf8");

const TZ_CN = "Asia/Shanghai";
const FIX = (dir) => fixtureBody("fixture:" + dir, { ["fixture:" + dir]: dir + "/response.txt" });

// ── 夹具（全部真抓，见各目录 response.txt.meta.json 的 capturedAt）────────────────
const B = {
	wqmtBwiki: FIX("wqmt-bwiki"),          // wiki.biligame.com/wqmt 追踪一览（325KB / 174 行）
	wqmtNews: FIX("wqmt-news-list"),       // wqmt.aisnogames.com/api/news（三个栏目各 5 条）
	pengpeng: FIX("pengpeng-ask"),         // wiki.biligame.com/ymzx SMW ask（11 行，9 条有窗口）
	pengpengTable: FIX("pengpeng-table")   // wiki.biligame.com/pengpeng 契约一览 HTML 表（18 行，2026-11-13 抓）
};
// 卡池抓取器只取最新 N 条正文（`WQMT_EVENT_MAX_DETAILS`；2026-11-11 起 6 → 10，见下面 ⑥）。
// ③ 段用的是 11-09 那份列表夹具（2099 恰好是第 6 条）⇒ 这 6 个 id 由 `wqmtEventCandidatesOf`
// 按 publish_time 从新到旧选出，测试里逐个列出来（少一个就会抛"没有这个 URL 的夹具"）。
const WQMT_DETAILS = ["2120", "2119", "2121", "2118", "2117", "2099"];

function pickBody(url) {
	const u = String(url);
	if (/wiki\.biligame\.com\/wqmt\/api\.php/.test(u)) return B.wqmtBwiki;
	if (/wiki\.biligame\.com\/ymzx\/api\.php\?action=ask/.test(u)) return B.pengpeng;
	// /pengpeng 的「契约一览」HTML 表（卡池备选 ②；中文页名是 percent-encoded 的）
	if (/wiki\.biligame\.com\/pengpeng\/api\.php\?action=parse&page=%E5%A5%91%E7%BA%A6%E4%B8%80%E8%A7%88/.test(u)) return B.pengpengTable;
	const m = /wqmt\.aisnogames\.com\/api\/news\/(\d+)$/.exec(u);
	if (m) {
		if (!WQMT_DETAILS.includes(m[1])) throw new Error("没有这个公告正文的夹具：" + u);
		return FIX("wqmt-news-" + m[1]);
	}
	if (/wqmt\.aisnogames\.com\/api\/news$/.test(u)) return B.wqmtNews;
	throw new Error("新接入 5 款的用例没有这个 URL 的夹具：" + u);
}

// 记账 transport：`calls` = 实际发出去的地址（用来证明"未配置"的条目一个请求都不发）
function makeTransport(sink) {
	const rec = (u) => { if (sink) sink.push(String(u)); };
	return {
		async fetchRaw(url) {
			rec(url);
			const body = pickBody(url);
			return { ok: true, status: 200, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) };
		},
		async fetchViaProxy(url) { rec(url); return pickBody(url); }
	};
}
const makeStore = (seed) => {
	const m = new Map(Object.entries(seed || {}));
	return { map: m, async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } };
};
const engineAt = (now, seed, sink) => createEngine({
	transport: makeTransport(sink),
	storage: makeStore(seed),
	now: () => now,
	timer: { setTimeout, clearTimeout }
});

// 夹具抓取时刻（2026-11-09 04:23 +08）：卡池表里在期的是 10-27 与 11-11 两批
const NOW = Date.parse("2026-11-09T04:23:18+08:00");
// 夜幕之下夹具里"最新一批"所在的时刻（2026-09-15 12:00 +08）
const NOW_PP = Date.parse("2026-09-15T12:00:00+08:00");
// 夜幕之下 **SMW 夹具**（2026-11-11 抓）里某一期在期的时刻：07-30 那批（乘自由之风 / 轻纱下的秘密 08-13 收，
// 喧嚣止息之时 08-20 收）⇒ 2026-08-05 12:00 三条都在期。
const NOW_PP_ASK = Date.parse("2026-08-05T12:00:00+08:00");

const srcOf = (id) => T.SOURCES.find((s) => s.id === id) || null;

export default async function run() {
	// ── 0）刷新横幅：不再报「跳过 k 个」，未配置那一侧写明原因 ──
	// 用户 2026-11-09：去掉跳过统计；未配置用与失败项同一种排版（名字 + 空格 + 项目、项目，不加【】）
	section("新接入 5 款 ①：刷新横幅汇总（不再报跳过个数 + 未配置明细）");
	{
		const sources = [
			{ id: "cfg", name: "已配置", url: "https://example.com/a", eventUrl: "https://example.com/b" },
			{ id: "half", name: "只有卡池", url: "https://example.com/c", eventUrl: "" },
			{ id: "none", name: "未配置", url: "", eventUrl: "" }
		];
		const games = sources.map((s) => ({ id: s.id, name: s.name }));
		const result = { games: { cfg: {}, half: {}, none: {} } };
		const got = T.buildScrapeInfo(games, result, sources);
		check("刷新横幅文字不再含「跳过」", !/跳过/.test(got.info), got.info);
		check("横幅文字 = 成功 2/2（未配置条目不计入分母也不报跳过）", got.info === "成功 2/2", got.info);
		check("两侧都没写来源 ⇒ 两项未配置同行（名字后一个空格，项目用「、」）",
			got.lines.includes("未配置 卡池未配置有效来源、活动未配置有效来源"), JSON.stringify(got.lines));
		check("只有卡池源 ⇒ 只报活动侧未配置",
			got.lines.includes("只有卡池 活动未配置有效来源"), JSON.stringify(got.lines));
		check("两侧都配了且无失败 ⇒ 不出现在明细里", !got.lines.some((l) => l.startsWith("已配置")), JSON.stringify(got.lines));
		check("不传 sources ⇒ 无未配置行且不报错", (() => {
			const r2 = T.buildScrapeInfo(games, result);
			return r2.info === "成功 3/3" && r2.lines.length === 0;
		})());
		check("结果里标记 skipped 的条目同样不进分母（不依赖 sources）", (() => {
			const r3 = T.buildScrapeInfo(games, { games: { cfg: {}, half: {}, none: { skipped: true } } });
			return r3.info === "成功 2/2";
		})(), T.buildScrapeInfo(games, { games: { cfg: {}, half: {}, none: { skipped: true } } }).info);
	}

	// ─────────────────────① 注册项：5 条都在、字段齐全、id 唯一 ─────────────────────
	section("新接入 5 款 ①：注册项（id / 名称 / 图标 / tz / 颜色）+ 来源状态（有源接全 · 无源留空）");
	{
		const WANT = [
			["wqmt", "无期迷途"],
			["pengpeng", "夜幕之下"],
			["wd", "未定事件簿"],
			["hlr", "时空中的绘旅人"],
			["cytq", "炽焰天穹"]
		];
		const ids = T.SOURCES.map((s) => s.id);
		check("5 款都注册进了 SOURCES", WANT.every(([id]) => ids.includes(id)),
			WANT.map(([id]) => id + "=" + ids.includes(id)).join(","));
		check("SOURCES 里 id 全局唯一（新增 5 条没造成重复）", new Set(ids).size === ids.length,
			ids.length + " / " + new Set(ids).size);
		check("来源总数 = 67（28 + 2026-11-09 的 5 + 2026-11-11 的 uma-tw + 2026-11-14 的 pjsk-tc/pjsk-kr/fgo-jp + 2026-11-15 的 bjhl/yys/dhmmr/bh2 + wxnn + 2026-11-15 第三批的 gbf/kancolle + 2026-11-15 第四批的 longhun/nikki4/imas 4 款 + 2026-11-15 的 imas 第 5 款 shanison + 第三方 browndust2 + 第五批 bwiki 4 款 + 2026-12-03 的 hna/planet + bnb 占位 + 2026-12-26 的 silver 白银之城）", T.SOURCES.length === 67, String(T.SOURCES.length));		for (const [id, name] of WANT) {
			const s = srcOf(id);
			check(`${id} 名称 = ${name}`, !!s && s.name === name, s ? s.name : "缺失");
			check(`${id} tz = Asia/Shanghai（源站墙钟推定见各文件头）`, !!s && s.tz === TZ_CN, s ? String(s.tz) : "缺失");
			check(`${id} 有图标（http(s) 地址）`, !!s && /^https?:\/\//.test(String(s.icon)), s ? String(s.icon).slice(0, 60) : "缺失");
			// 颜色：本批 5 条在 20-source-core.js 的 SOURCE_COLORS 里各给了一个中间调
			check(`${id} 有游戏主题色（#rrggbb）`, !!s && /^#[0-9A-Fa-f]{6}$/.test(String(s.color)), s ? String(s.color) : "缺失");
			// 2026-11-19 用户口径：出厂隐藏 = **至少一侧（url / eventUrl）未配置**的条目。
			// 本批 5 款里只有 pengpeng 缺卡池侧（`url: ""`）⇒ 出厂隐藏；其余 4 款两侧都有来源
			// ⇒ 出厂展示（cytq 也因此从「唯一出厂隐藏」恢复为展示）。
			// 这张 `defaultHidden` 表与提醒侧那份副本必须一致
			// （`65-remind.js` 的 REMIND_DEFAULT_HIDDEN_IDS / 宿主拿它判「展示中」，守卫见 cases-remind.mjs ⑨）。
			const WANT_HIDDEN = { wqmt: false, pengpeng: true, wd: false, hlr: false, cytq: false };
			const wantHidden = WANT_HIDDEN[id];
			check(`${id} 出厂${wantHidden ? "不勾选展示" : "展示"}（defaultHidden = ${wantHidden}）`,
				!!s && s.defaultHidden === wantHidden, s ? String(s.defaultHidden) : "缺失");
		}

		// 有源接全 / 无源留空 —— 这一批的**核心口径**
		const wqmt = srcOf("wqmt");
		check("wqmt 卡池源已接（url + source 标签）",
			!!wqmt && /^https:\/\/wiki\.biligame\.com\/wqmt\/api\.php/.test(wqmt.url) && wqmt.source === "Bwiki",
			wqmt ? String(wqmt.url) : "缺失");
		check("wqmt 活动源已接（url + eventSource 标签）",
			!!wqmt && /^https:\/\/wqmt\.aisnogames\.com\/api\/news$/.test(wqmt.eventUrl) && wqmt.eventSource === "官方公告",
			wqmt ? String(wqmt.eventUrl) : "缺失");

		const pp = srcOf("pengpeng");
		// 2026-11-13 用户拍板：卡池侧**默认置空**（口径同 ddlezj），两个 bwiki 源都降为手动备选。
		// 背景：/ymzx 的 SMW ask 结构最好但内容停更（最后一期止于 2026-09-10 04:59）；
		// 2026-11-13 复核发现 /pengpeng 的「契约一览」HTML 表仍活着、且比它新 1~2 期。
		const PP_ALTS = (pp && Array.isArray(pp.altSources)) ? pp.altSources : [];
		check("pengpeng 卡池默认置空：url = \"\"（不抓）且不写 source（设置页显示裸「未配置」）",
			!!pp && pp.url === "" && pp.source === void 0,
			pp ? JSON.stringify({ url: pp.url, source: pp.source }) : "缺失");
		check("pengpeng 卡池备选 = 2 条，标签逐字「Bwiki（停更）」/「Bwiki 表格（停更）」",
			PP_ALTS.length === 2
			&& PP_ALTS[0].label === "Bwiki（停更）" && PP_ALTS[1].label === "Bwiki 表格（停更）",
			JSON.stringify(PP_ALTS.map((a) => a && a.label)));
		check("pengpeng 备选 ① = /ymzx 的 SMW ask（fetcher「pengpeng-bwiki-ask」已登记在 GACHA_FETCHERS）",
			!!PP_ALTS[0] && /^https:\/\/wiki\.biligame\.com\/ymzx\/api\.php\?action=ask&/.test(String(PP_ALTS[0].url))
			&& PP_ALTS[0].fetcher === "pengpeng-bwiki-ask"
			&& typeof T.GACHA_FETCHERS["pengpeng-bwiki-ask"] === "function",
			JSON.stringify(PP_ALTS[0]));
		check("pengpeng 备选 ② = /pengpeng「契约一览」表（地址逐字 / fetcher「pengpeng-bwiki-table」已登记）",
			!!PP_ALTS[1]
			&& PP_ALTS[1].url === "https://wiki.biligame.com/pengpeng/api.php?action=parse&page=%E5%A5%91%E7%BA%A6%E4%B8%80%E8%A7%88&prop=text&format=json&formatversion=2"
			&& PP_ALTS[1].url === T.parsers.pengpeng.PENGPENG_TABLE_URL
			&& PP_ALTS[1].fetcher === "pengpeng-bwiki-table"
			&& typeof T.GACHA_FETCHERS["pengpeng-bwiki-table"] === "function",
			JSON.stringify(PP_ALTS[1]));
		// 2026-11-10：活动侧默认源再换一档 —— bwiki `公告/` 停更 6 周 ⇒ TapTap tab 成默认，
		// bwiki 公告降为 eventAltSources 手动备选（标签如实写「不可靠」）。
		// 2026-11-13：`taptap.cn` 的 robots.txt `Disallow /webapi/`、`/webapiv2/` ⇒ 改抓**允许路径**的
		// tab 页（`/app/746164/topic?type=official`，SSR 里就有活动档期）；用户可见标签仍是「TapTap」。
		check("pengpeng 活动源默认 = TapTap tab 页 `app/746164/topic?type=official`（robots 允许）",
			!!pp && /^https:\/\/www\.taptap\.cn\/app\/746164\/topic\?type=official$/.test(String(pp.eventUrl))
			&& String(pp.eventUrl).indexOf("webapiv2") < 0,
			pp ? String(pp.eventUrl) : "缺失");
		check("pengpeng 活动来源标签 = 「TapTap」",
			!!pp && pp.eventSource === "TapTap", pp ? String(pp.eventSource) : "缺失");
		check("pengpeng 旧 bwiki 公告源保留为 eventAltSources（抓取器已登记 / 标签写明不可靠）",
			!!pp && (pp.eventAltSources || []).some((a) => /^https:\/\/wiki\.biligame\.com\/pengpeng\/api\.php\?action=query&generator=allpages&gapprefix=/.test(String(a.url))
				&& /不可靠/.test(String(a.label)) && typeof (T.EVENT_FETCHERS["pengpeng"] || {})[a.fetcher] === "function"),
			pp ? JSON.stringify(pp.eventAltSources) : "缺失");

		// wd / hlr：2026-11-09 晚上两端都接上（原「未配置」断言拆成两段：具体源见下面两条）
		const wd = srcOf("wd");
		check("wd 卡池源已接（米游社公告 forum_id=33）",
			!!wd && /bbs-api\.miyoushe\.com\/post\/wapi\/getForumPostList\?forum_id=33/.test(String(wd.url))
			&& wd.source === "米游社公告", wd ? String(wd.url) : "缺失");
		check("wd 活动源已接（与卡池同一个列表，按标题分流）",
			!!wd && wd.eventUrl === wd.url && wd.eventSource === "米游社公告", wd ? JSON.stringify([wd.url, wd.eventUrl]) : "缺失");
		check("wd 两个抓取器都已登记（卡池 / 活动各一）",
			typeof T.GACHA_FETCHERS["wd"] === "function" && !!(T.EVENT_FETCHERS["wd"] && T.EVENT_FETCHERS["wd"].default));

		const hlr = srcOf("hlr");
		check("hlr 卡池源已接（官网新闻列表）",
			!!hlr && hlr.url === "https://hlr.163.com/news/official/" && hlr.source === "官网新闻",
			hlr ? String(hlr.url) : "缺失");
		check("hlr 活动源已接（同一个抓取器同时抓官方通稿 + 学院公告）",
			!!hlr && hlr.eventUrl === hlr.url && hlr.eventSource === "官网新闻 + 学院公告", hlr ? JSON.stringify([hlr.url, hlr.eventUrl, hlr.eventSource]) : "缺失");
		check("hlr 两个抓取器都已登记（卡池 / 活动各一）",
			typeof T.GACHA_FETCHERS["hlr"] === "function" && !!(T.EVENT_FETCHERS["hlr"] && T.EVENT_FETCHERS["hlr"].default));

		// 2026-11-15：cytq 不再是「未配置」—— 接上官方 H5 公告（`30-game-cytq.js`，原
		// `30-game-unconfigured.js` 只剩这一条 ⇒ 文件改名）。
		// 2026-11-19 用户口径：两侧都有来源 ⇒ **恢复出厂展示**（`defaultHidden: false`）。
		const cytq = srcOf("cytq");
		const CY = T.parsers.cytq;
		check("cytq 两侧来源已接（官方 H5 公告列表，两侧同一条 URL）",
			!!cytq && cytq.url === CY.CYTQ_LIST_URL && cytq.eventUrl === CY.CYTQ_LIST_URL,
			cytq ? JSON.stringify([cytq.url, cytq.eventUrl]) : "缺失");
		check("cytq 两侧来源标签逐字 = 「官网公告」",
			!!cytq && cytq.source === "官网公告" && cytq.eventSource === "官网公告",
			cytq ? JSON.stringify([cytq.source, cytq.eventSource]) : "缺失");
		check("cytq 恢复出厂展示（defaultHidden = false，两侧都有来源；用户 2026-11-19 口径）",
			!!cytq && cytq.defaultHidden === false, cytq ? String(cytq.defaultHidden) : "缺失");
		check("cytq 两个抓取器都已登记（卡池 / 活动各一）",
			typeof T.GACHA_FETCHERS["cytq"] === "function" && !!(T.EVENT_FETCHERS["cytq"] && T.EVENT_FETCHERS["cytq"].default));

		// 设置页「卡池来源 / 活动来源」下拉：已接的写来源名，未配置的写裸「未配置」
		check("wd / hlr 设置页两侧都写各自的来源名",
			T.getDefaultSourceName(wd, "url") === "米游社公告" && T.getDefaultSourceName(wd, "eventUrl") === "米游社公告"
			&& T.getDefaultSourceName(hlr, "url") === "官网新闻" && T.getDefaultSourceName(hlr, "eventUrl") === "官网新闻 + 学院公告",
			JSON.stringify([T.getDefaultSourceName(wd, "url"), T.getDefaultSourceName(hlr, "url"), T.getDefaultSourceName(hlr, "eventUrl")]));
		check("cytq 设置页两侧都写「官网公告」",
			T.getDefaultSourceName(cytq, "url") === "官网公告" && T.getDefaultSourceName(cytq, "eventUrl") === "官网公告",
			JSON.stringify([T.getDefaultSourceName(cytq, "url"), T.getDefaultSourceName(cytq, "eventUrl")]));
		check("pengpeng 设置页：卡池侧写「未配置」、活动侧写「TapTap」",
			T.getDefaultSourceName(pp, "url") === "未配置" && T.getDefaultSourceName(pp, "eventUrl") === "TapTap",
			JSON.stringify([T.getDefaultSourceName(pp, "url"), T.getDefaultSourceName(pp, "eventUrl")]));
	}

	// ─────────────────────② 无期迷途 卡池（真夹具 · 逐字）─────────────────────
	section("新接入 5 款 ②：无期迷途卡池（bwiki 追踪一览 → 池名 / 类型 / 起止 / 概率提升角色）");
	let wqmtGacha = null;
	{
		const e = engineAt(NOW);
		const s = e.__test.SOURCES.find((x) => x.id === "wqmt");
		wqmtGacha = await e.__test.GACHA_FETCHERS["wqmt"](s.url, undefined, s.tz);
		check("wqmt 卡池抓取器返回对象（真夹具 174 行里取在期）", !!wqmtGacha && typeof wqmtGacha === "object");

		// 外显 = 结束最早的那批（11-11 09:59:59 关的两口联动池：绛夜流光 + 真夜猫影）
		check("wqmt 外显池名 = 绛夜流光（结束最早那批）", wqmtGacha.banner === "绛夜流光", JSON.stringify(wqmtGacha.banner));
		check("wqmt 角色 = 同批（同结束时刻）两池合并、按源站顺序去重",
			wqmtGacha.roles === "来生泪、来生爱、普希拉、泰特拉、来生瞳", JSON.stringify(wqmtGacha.roles));
		// ⚠️ 2026-11-09 改：`开服后` 不再留 null —— 钟点锚定（维护公告窗口结束 / 常量 14:00）
		check("wqmt 档期文本 = 「10-27 14:00 ~ 11-11 09:59」（`开服后` 锚到维护窗口结束 14:00）",
			wqmtGacha.bannerDates === "10-27 14:00 ~ 11-11 09:59", JSON.stringify(wqmtGacha.bannerDates));
		// ⚠️ 2026-11-09 新口径（raw = 源站原文 / display = 补全文本，见 30-game-bwiki-common.js 文件头）：
		// `bannerDatesRaw` 必须留着源站的「开服后」，不能是上面那串被补全过的钟点。
		check("wqmt bannerDatesRaw = 源站原文「10-27 开服后 ~ 11-11 09:59」（不被锚点补全改写）",
			wqmtGacha.bannerDatesRaw === "10-27 开服后 ~ 11-11 09:59", JSON.stringify(wqmtGacha.bannerDatesRaw));
		check("wqmt startTs = 2026-10-27 14:00 +08（UTC 06:00；**不再**是 null）",
			wqmtGacha.startTs === Date.UTC(2026, 9, 27, 6, 0), String(wqmtGacha.startTs));
		// 绝对时刻：2026-11-11 09:59 +08 == 2026-11-11T01:59Z（手算，不用 sourceInstant 自证）
		check("wqmt endTs = 2026-11-11 09:59 +08（UTC 01:59）",
			wqmtGacha.endTs === Date.UTC(2026, 10, 11, 1, 59), String(wqmtGacha.endTs));

		// gacha[] 逐条（主条 + 2 口并列池）。**11-11 那 4 口池是未来批**（11-11 14:00 才开），
		// 按 2026-11-09 的口径「起点未知/未到 ≠ 已开始」⇒ 不进在期外显，也不进数组的在期条目。
		const g = wqmtGacha.gacha;
		check("wqmt gacha[] 共 3 条（1 主条 + 2 口在期并列池；11-11 那批是未来 ⇒ 不冒充在期）",
			Array.isArray(g) && g.length === 3, String(g && g.length));
		check("wqmt gacha[] 标题逐条（池名：角色）", g.map((x) => x.title).join(" | ")
			=== "绛夜流光 | 绛夜流光：来生泪、来生爱、普希拉、泰特拉 | 真夜猫影：来生瞳、来生爱、普希拉、泰特拉",
			g.map((x) => x.title).join(" | "));
		check("wqmt gacha[] 的 source 依次 = primary + hover×2",
			g.map((x) => x.source).join(",") === "primary,hover,hover",
			g.map((x) => x.source).join(","));
		check("wqmt gacha[] 的 key 是 wqmt:gacha:0..2",
			g.map((x) => x.key).join(",") === "wqmt:gacha:0,wqmt:gacha:1,wqmt:gacha:2",
			g.map((x) => x.key).join(","));
		// ── 2026-11-26（B2：探头/并列条那一行过长）：并列条 `show` = **池名** ─────────────
		// 并列条条目的 `title` 是 `池名：UP`（共享载荷 label 的写法，实测最长 29 字）；
		// 探头/并列条那一行读的是 `show` ⇒ 这里落池名（源站「追踪页面」列的原文），
		// `title` / `raw` / 悬停仍是源站原文（悬停下面那条逐字断言就是反向证明）。
		check("wqmt 并列条 show = 池名（`绛夜流光` / `真夜猫影`），title 仍是 `池名：角色` 源站原文",
			g[1].show === "绛夜流光" && g[2].show === "真夜猫影"
			&& g[1].title === "绛夜流光：来生泪、来生爱、普希拉、泰特拉"
			&& g[2].title === "真夜猫影：来生瞳、来生爱、普希拉、泰特拉",
			JSON.stringify(g.map((x) => [x.title, x.show])));
		check("wqmt 并列条短名只落在 show：source / raw / ts / category 与改动前逐字一致",
			g.map((x) => x.source).join(",") === "primary,hover,hover"
			&& g.every((x) => x.category === "复刻·联动追踪")
			&& g[1].raw === "10-27 14:00 ~ 11-11 09:59" && g[2].raw === "10-27 14:00 ~ 11-11 09:59",
			JSON.stringify(g.map((x) => [x.source, x.category, x.raw])));
		check("wqmt 主条 show 仍是**同批合并角色名**（外显那条不受并列条短名影响）",
			g[0].show === wqmtGacha.roles && g[0].show === "来生泪、来生爱、普希拉、泰特拉、来生瞳",
			JSON.stringify([g[0].show, wqmtGacha.roles]));
		check("wqmt gacha[] 全部带 tz = Asia/Shanghai（数组条目自带源站时区）",
			g.every((x) => x.tz === TZ_CN), JSON.stringify([...new Set(g.map((x) => x.tz))]));
		// ⚠️ 2026-11-09 改（有意变化）：**主条** raw = 源站原文（`10-27 开服后 ~ 11-11 09:59`），
		// 不再是补全后的 `14:00`（原先 bannerDates / bannerDatesRaw / 主条 raw 取同一个值）。
		// 并列条那两条的 raw 仍由 `dataArrayWindowTextOf` 从 ts **派生**（`MM-DD HH:MM ~ …`）——
		// 这是 P3 就有的口径（`50-refresh.js` 的说明）：它还要被 `dataArrayWindowOf` 反解析回 ts，
		// 换成含「开服后」的原文会让 ts 整片变 null。所以数组这里是"主条原文 / 并列条派生文本"，
		// 与悬停（全部原文）**有意不同**；本段只钉住"主条那一条原文没丢 + 并列条 ts 不变"。
		check("wqmt gacha[] 的 raw 逐条 = 主条源站原文 + 并列条派生文本",
			g.map((x) => x.raw).join(" | ")
			=== "10-27 开服后 ~ 11-11 09:59 | 10-27 14:00 ~ 11-11 09:59 | 10-27 14:00 ~ 11-11 09:59",
			g.map((x) => x.raw).join(" | "));
		// category = 卡池类型（`itemFacts` 通道贴上去的；主条与并列条都要有）
		check("wqmt gacha[] 的 category 逐条 = 源站加粗那行的卡池类型",
			g.map((x) => x.category).join(",") === "复刻·联动追踪,复刻·联动追踪,复刻·联动追踪",
			g.map((x) => x.category).join(","));
		check("wqmt gacha[] 的 ts 与源站墙钟一一对应（在期批 = 10-27 14:00 ~ 11-11 09:59）",
			g.every((x) => x.startTs === Date.UTC(2026, 9, 27, 6, 0) && x.endTs === Date.UTC(2026, 10, 11, 1, 59)),
			JSON.stringify([...new Set(g.map((x) => [x.startTs, x.endTs]))]));

		// 悬停（由同一份条目反生成）
		// ⚠️ 2026-11-09 改（有意变化）：悬停里的档期那一行现在是**源站原文**
		// `10-27 开服后 ~ 11-11 09:59`（`hoverWindowTextOf` 见 raw 含相对表述 ⇒ 印原文），
		// 不再是补全后的 `10-27 14:00 ~ …`（用户实测反馈的就是这一处）。
		const HOVER = "绛夜流光：来生泪、来生爱、普希拉、泰特拉\n真夜猫影：来生瞳、来生爱、普希拉、泰特拉\n"
			+ "10-27 开服后 ~ 11-11 09:59";
		check("wqmt 悬停文本逐字（2 口池同窗 ⇒ 名称在前、窗口末尾只写一遍；窗口 = 源站原文）",
			wqmtGacha.bannerHover === HOVER, JSON.stringify(wqmtGacha.bannerHover));
		check("wqmt 悬停与 gachaHoverItems 同源（条数 = 2）",
			Array.isArray(wqmtGacha.gachaHoverItems) && wqmtGacha.gachaHoverItems.length === 2,
			String(wqmtGacha.gachaHoverItems && wqmtGacha.gachaHoverItems.length));
		check("wqmt 悬停 == hoverTextFromItems(同一份条目)（生成器唯一实现）",
			T.hoverTextFromItems(wqmtGacha.gachaHoverItems, "gacha", TZ_CN) === wqmtGacha.bannerHover);
		assertHoverConvention("wqmt 卡池", wqmtGacha.bannerHover, { requireSet: true });

		// ── 锚点来源（真夹具：资讯列表 + 10-27 维护公告正文）──
		// ① 10-27 那批：维护公告 `维护时间：10月27日10:00-14:00` ⇒ 开服 = 窗口结束（14:00）；
		// ② 11-11 那批：公告里**没有** 11-11 的维护公告 ⇒ 退常量 14:00（同一个值，来源不同）。
		const PA = T.parsers.wqmt;
		// ⚠️ 2026-12-26 修：直调 `T.parsers` 走的是 `T.setCoreEnv` 那份 env（本文件第一次注入在下面 ⑥ 段），
		//    在那之前默认是 `92-dsh-env.js` 注入的**真实** transport ⇒ 这条断言一直在打现网 `/api/news`，
		//    现网最新维护公告一换（2026-12-23 那期）就红。断言写的是「从真夹具解出」，这里补上夹具 transport，
		//    让它只读 `wqmt-news-list` + `wqmt-news-2099`（下面 ③/⑥ 段各自另注入，互不影响）。
		T.setCoreEnv({ transport: makeTransport(), timer: { setTimeout, clearTimeout } });
		const anchors = await PA.wqmtGachaAnchorsOf(undefined, TZ_CN);
		check("wqmt 卡池锚点：从真夹具的维护公告解出 10-27 14:00（窗口结束）",
			anchors["10-27"] === Date.UTC(2026, 9, 27, 6, 0), JSON.stringify(anchors));
		const rowsOf = PA.wqmtPoolsOf(await (async () => {
			const raw = FIX("wqmt-bwiki");
			return JSON.parse(raw).parse.text;
		})(), TZ_CN, anchors);
		const batch1027 = rowsOf.filter((r) => r.endTs === Date.UTC(2026, 10, 11, 1, 59));
		const batch1111 = rowsOf.filter((r) => r.endTs === Date.UTC(2026, 11, 9, 1, 59));
		check("wqmt 真夹具：10-27 那批 2 口的 startTs = 10-27 14:00（用锚点）",
			batch1027.length === 2 && batch1027.every((r) => r.startTs === Date.UTC(2026, 9, 27, 6, 0)),
			JSON.stringify(batch1027.map((r) => [r.banner, r.startTs])));
		check("wqmt 真夹具：11-11 那批 4 口的 startTs = 11-11 14:00（无锚点 ⇒ 退常量，仍不是 null）",
			batch1111.length === 4 && batch1111.every((r) => r.startTs === Date.UTC(2026, 10, 11, 6, 0)),
			JSON.stringify(batch1111.map((r) => [r.banner, r.startTs])));
		check("wqmt 常量锚点 = 14:00（官方维护窗口 10:00-14:00 的结束）", PA.WQMT_OPEN_FALLBACK_HOUR === 14,
			String(PA.WQMT_OPEN_FALLBACK_HOUR));
		// 「日期/年份都定不下来」的那一端仍必须给 null（不编时刻）
		check("wqmt 反证：连年份都定不下来 ⇒ 整条窗口不产出（不猜年份）",
			PA.wqmtWindowOf("11月11日 开服后 ~ 12月09日 07:59", TZ_CN, {}, null) === null);
		check("wqmt 反证：起点那一端连日期都定不下来 ⇒ ts = null、文本保留「开服后」（不编 14:00）",
			PA.wqmtEndOfPoint({ y: null, mo: 11, d: 11, h: null, mi: null, open: true }, TZ_CN, 0, 0, {}, true, PA.WQMT_OPEN_FALLBACK_HOUR).ts === null,
			JSON.stringify(PA.wqmtEndOfPoint({ y: null, mo: 11, d: 11, h: null, mi: null, open: true }, TZ_CN, 0, 0, {}, true, PA.WQMT_OPEN_FALLBACK_HOUR)));

		// 池名拆分规则：右侧角色全部能在「概率提升」列里找到才拆；对不上就整串当池名
		const P = T.parsers.wqmt;
		check("wqmt 池名拆分：`隐秘深渊-格芮芙、渡鸦` + 角色列含两人 ⇒ 拆开",
			P.wqmtPoolNameOf("隐秘深渊-格芮芙、渡鸦", "格芮芙、渡鸦、阿黛拉") === "隐秘深渊",
			P.wqmtPoolNameOf("隐秘深渊-格芮芙、渡鸦", "格芮芙、渡鸦、阿黛拉"));
		check("wqmt 池名拆分（反证）：右侧有人不在角色列 ⇒ 整串当池名，不猜",
			P.wqmtPoolNameOf("极限挑战-启示录", "某角色") === "极限挑战-启示录",
			P.wqmtPoolNameOf("极限挑战-启示录", "某角色"));

		// ── 验收（用户 2026-11-09 原话口径）：11-11 那批在期时的三段文本 ────────────────
		// 真夹具 + 时刻挪到 11-11 批在期（2026-11-20 12:00 +08；10-27 批已结束、更远的批还没开）：
		//   `bannerDates`    = `11-11 14:00 ~ 12-09 09:59`  ← display（补全：无锚点 ⇒ 常量 14:00）
		//   `bannerDatesRaw` = `11-11 开服后 ~ 12-09 09:59` ← raw（源站原文，`开服后` 留着）
		//   悬停里那一行     = `11-11 开服后 ~ 12-09 09:59` ← raw（同一份条目反生成）
		// 三段**必须不是同一个串**：这正是"原文 vs 补全"拆成两个字段的验收点。
		const NOW_1111 = Date.parse("2026-11-20T12:00:00+08:00");
		const e1111 = engineAt(NOW_1111);
		const s1111 = e1111.__test.SOURCES.find((x) => x.id === "wqmt");
		const pay1111 = await e1111.__test.GACHA_FETCHERS["wqmt"](s1111.url, undefined, s1111.tz);
		check("wqmt·11-11 批在期：bannerDates = 补全文本「11-11 14:00 ~ 12-09 09:59」",
			!!pay1111 && pay1111.bannerDates === "11-11 14:00 ~ 12-09 09:59", JSON.stringify(pay1111 && pay1111.bannerDates));
		check("wqmt·11-11 批在期：bannerDatesRaw = 源站原文「11-11 开服后 ~ 12-09 09:59」",
			!!pay1111 && pay1111.bannerDatesRaw === "11-11 开服后 ~ 12-09 09:59", JSON.stringify(pay1111 && pay1111.bannerDatesRaw));
		check("wqmt·11-11 批在期：悬停里那一行 = 源站原文（看得见「开服后」）",
			!!pay1111 && String(pay1111.bannerHover || "").split("\n").includes("11-11 开服后 ~ 12-09 09:59"),
			JSON.stringify(pay1111 && pay1111.bannerHover));
		check("wqmt·11-11 批在期：startTs/endTs 与改前逐字相同（11-11 14:00 / 12-09 09:59 的绝对时刻）",
			!!pay1111 && pay1111.startTs === Date.UTC(2026, 10, 11, 6, 0) && pay1111.endTs === Date.UTC(2026, 11, 9, 1, 59),
			JSON.stringify(pay1111 && [pay1111.startTs, pay1111.endTs]));
	}

	// ─────────────────────③ 无期迷途 活动（真夹具 + 锚点机制正反例）─────────────────────
	section("新接入 5 款 ③：无期迷途活动（官方资讯 API → 活动名 / 起止；「开服后」走维护公告锚点）");
	{
		const e = engineAt(NOW);
		const s = e.__test.SOURCES.find((x) => x.id === "wqmt");
		const ev = await e.__test.EVENT_FETCHERS["wqmt"].default(s.eventUrl, undefined, s.tz);
		check("wqmt 活动抓取器返回对象", !!ev && typeof ev === "object");

		// 2 条：数据间隙·时序11（11-05~12-03，结束最早） / 破碎防线第35期。
		// ⚠️「恩慈余光」原本也在（`11-11 开服后 ~ 12-09 07:59` 起点为 null ⇒ 被当成已开始）；
		//    2026-11-09 起 `开服后` 锚到 11-11 14:00（未来）⇒ 它是**未开始**，不进在期外显/数组。
		check("wqmt 外显活动 = 数据间隙·时序11上半赛季（同档位里结束最早）",
			ev.event === "数据间隙·时序11上半赛季", JSON.stringify(ev.event));
		check("wqmt 活动档期 = 「11-05 11:00 ~ 12-03 04:59」",
			ev.eventDates === "11-05 11:00 ~ 12-03 04:59", JSON.stringify(ev.eventDates));
		const E = ev.events || [];
		check("wqmt events[] 共 2 条（11-11 才开的「恩慈余光」是未来 ⇒ 不冒充在期）", E.length === 2, String(E.length));
		check("wqmt events[] 标题逐条",
			E.map((x) => x.title).join(" | ") === "数据间隙·时序11上半赛季 | 破碎防线·暗域第35期",
			E.map((x) => x.title).join(" | "));
		check("wqmt events[] 档期原文逐条",
			E.map((x) => x.raw).join(" | ") === "11-05 11:00 ~ 12-03 04:59 | 11-02 05:00 ~ 12-14 04:00",
			E.map((x) => x.raw).join(" | "));
		check("wqmt events[] 绝对时刻逐条（+08 手算成 UTC）",
			E[0].startTs === Date.UTC(2026, 10, 5, 3, 0) && E[0].endTs === Date.UTC(2026, 11, 2, 20, 59)
			&& E[1].startTs === Date.UTC(2026, 10, 1, 21, 0) && E[1].endTs === Date.UTC(2026, 11, 13, 20, 0),
			JSON.stringify(E.map((x) => [x.startTs, x.endTs])));
		check("wqmt 活动侧**不写** category / tags（源站只有公告体裁，没有活动类型）",
			E.every((x) => !("category" in x) && !("tags" in x)),
			JSON.stringify(E.map((x) => x.category)));
		check("wqmt 活动悬停逐字（2 行「名称 + 3 空格 + 档期」）",
			ev.eventHover === "数据间隙·时序11上半赛季   11-05 11:00 ~ 12-03 04:59\n"
			+ "破碎防线·暗域第35期   11-02 05:00 ~ 12-14 04:00",
			JSON.stringify(ev.eventHover));
		check("wqmt 活动悬停 == hoverTextFromItems(同一份条目)",
			T.hoverTextFromItems(ev.eventHoverItems, "event", TZ_CN) === ev.eventHover);
		assertHoverConvention("wqmt 活动", ev.eventHover, { requireSet: true });

		// ── 锚点机制（纯函数，正反两例）──
		// 正例：同一份正文里既有「维护时间：11月11日10:00-14:00」又有「活动时间：11月11日 开服后~12月09日 07:59」
		//       ⇒ 锚点 = 维护窗口**结束**（14:00）⇒ startTs 有值、档期文本变成正常两端时刻。
		const P = T.parsers.wqmt;
		const HINT = { y: 2026, mo: 11 };
		const BODY_ANCHOR = "维护时间：11月11日10:00-14:00\n■活动时间：11月11日 开服后~12月09日 07:59";
		const bodiesA = [{ id: 1, at: Date.parse("2026-11-09T04:00:00Z"), text: BODY_ANCHOR }];
		const anchorsA = P.wqmtMaintAnchorsOf(bodiesA, TZ_CN);
		check("wqmt 锚点：从 `维护时间：11月11日10:00-14:00` 读出开服时刻 = 14:00（维护窗口结束）",
			anchorsA["11-11"] === Date.UTC(2026, 10, 11, 6, 0), String(anchorsA["11-11"]));
		const winA = P.wqmtEventWindowsOf(BODY_ANCHOR, "【预告】丨「恩慈余光」", HINT, TZ_CN, anchorsA);
		// ⚠️ 2026-11-09 改（有意变化）：窗口对象现在给**两份文本** ——
		//   `display` = 补全后的可读文本（锚点 14:00 写在这里）、`raw` = 源站原文（「开服后」留着）。
		// 这条断言同时钉住"锚点确实补进了 display"与"原文没有被补全顶掉"。
		check("wqmt 锚点·正例：有锚点 ⇒ display 写成 11-11 14:00、startTs 不再是 null；raw 仍是原文「开服后」",
			winA.length === 1 && winA[0].startTs === Date.UTC(2026, 10, 11, 6, 0)
			&& winA[0].display === "11-11 14:00 ~ 12-09 07:59" && winA[0].raw === "11-11 开服后 ~ 12-09 07:59",
			JSON.stringify(winA.map((x) => [x.display, x.raw, x.startTs])));
		// 反例（2026-11-09 改）：同一份正文、**没有**维护公告 ⇒ 退常量 14:00（不再留 null）。
		// 口径依据 = 用户拍板「取不到窗口就退常量 14:00」；`null` 只剩"日期/年份都定不下来"那一种。
		const winB = P.wqmtEventWindowsOf("■活动时间：11月11日 开服后~12月09日 07:59", "【预告】丨「恩慈余光」", HINT, TZ_CN, {});
		check("wqmt 锚点·反例：没有维护公告 ⇒ 退常量 11-11 14:00（display 有钟点、raw 仍是『开服后』）",
			winB.length === 1 && winB[0].startTs === Date.UTC(2026, 10, 11, 6, 0)
			&& winB[0].display === "11-11 14:00 ~ 12-09 07:59" && winB[0].raw === "11-11 开服后 ~ 12-09 07:59",
			JSON.stringify(winB.map((x) => [x.display, x.raw, x.startTs])));
		// 三态之三：连年份线索都没有 ⇒ 整条窗口不产出（不猜年份）。
		// "日期读不出 ⇒ startTs 为 null" 那条规则由 ② 段末尾的两条反证兜底（同一套 `wqmtWindowOf`
		// / `wqmtEndOfPoint`），这里不重复。

		// 正文解析的两条口径：① 只认两端都带 HH:MM 的「…」区间；② 公告标题 → 取「」里的名字
		check("wqmt 活动名：`【预告】丨MBCC特别庆典·「恩慈余光」…开启` → 恩慈余光",
			P.wqmtEventNameOf("【预告】丨MBCC特别庆典·「恩慈余光」全新主线11月11日开启") === "恩慈余光",
			P.wqmtEventNameOf("【预告】丨MBCC特别庆典·「恩慈余光」全新主线11月11日开启"));
		check("wqmt 活动名（无引号时退回整句）：生日会标题不再带 `【…】丨` 体裁前缀",
			P.wqmtEventNameOf("【公告】丨10月27日停服维护更新公告") === "10月27日停服维护更新公告",
			P.wqmtEventNameOf("【公告】丨10月27日停服维护更新公告"));
		check("wqmt 区间·反证：只写「将于X月X日结束」的句子**不算**区间（不会拼出假档期）",
			P.wqmtEventWindowsOf("■「无瑕之胚-极限挑战」将于09月15日限时开启，通过对BOSS造成伤害获得奖励", "t", HINT, TZ_CN, {}).length === 0,
			String(P.wqmtEventWindowsOf("■「无瑕之胚-极限挑战」将于09月15日限时开启，通过对BOSS造成伤害获得奖励", "t", HINT, TZ_CN, {}).length));
	}

	// ─────────────────────④ 夜幕之下 卡池（真夹具 · 两个备选源）─────────────────────
	section("新接入 5 款 ④：夜幕之下卡池（默认置空；备选 ① SMW ask / 备选 ② /pengpeng 表格；活动侧见 cases-pengpeng-event）");
	{
		// (a) 备选 ①（原默认源）：历史某一期在期（2026-08-05 12:00 +08）逐字断言
		//     夹具 = `pengpeng-ask`（2026-11-11 抓的 SMW 结果，11 行；9 条有结束时间）
		const e = engineAt(NOW_PP_ASK);
		const s = e.__test.SOURCES.find((x) => x.id === "pengpeng");
		const ASK_ALT = (s.altSources || []).find((a) => a.fetcher === "pengpeng-bwiki-ask");
		const g = await e.__test.GACHA_FETCHERS["pengpeng-bwiki-ask"](ASK_ALT.url, undefined, s.tz);
		check("pengpeng 有当期 ⇒ 返回对象", !!g && typeof g === "object");
		check("pengpeng 外显契约 = 乘自由之风（07-30 那批里结束最早的）", g.banner === "乘自由之风", JSON.stringify(g.banner));
		check("pengpeng 角色 = 推荐风格「热沙骑士、复仇童谣」（同一结束时刻的整批合并）",
			g.roles === "热沙骑士、复仇童谣", JSON.stringify(g.roles));
		check("pengpeng 档期 = 「07-30 05:00 ~ 08-13 04:59」", g.bannerDates === "07-30 05:00 ~ 08-13 04:59", JSON.stringify(g.bannerDates));
		check("pengpeng 源站原文 = 「2026-07-30 05:00:00 ~ 2026-08-13 04:59:59」（raw 与 display 分开）",
			g.bannerDatesRaw === "2026-07-30 05:00:00 ~ 2026-08-13 04:59:59", JSON.stringify(g.bannerDatesRaw));
		check("pengpeng startTs = 2026-07-30 05:00 +08（UTC 07-29 21:00）",
			g.startTs === Date.UTC(2026, 6, 29, 21, 0), String(g.startTs));
		check("pengpeng endTs = 2026-08-13 04:59 +08（UTC 08-12 20:59）",
			g.endTs === Date.UTC(2026, 7, 12, 20, 59), String(g.endTs));
		// gacha[] = 1 主条（池名）+ 3 口在期池（池名：风格）—— 与 wqmt 同一形状（`ns_bwiki_batchGachaPayloadOf` 共用），
		// 所以主条与第一口池的标题会各出现一次（既有口径，不是本次回归）。
		check("pengpeng gacha[] 共 4 条（1 主条 + 3 口在期池）", g.gacha.length === 4, String(g.gacha.length));
		check("pengpeng gacha[] 标题逐条（主条 = 池名；并列条 = 池名：推荐风格）",
			g.gacha.map((x) => x.title).join(" | ") === "乘自由之风 | 乘自由之风：热沙骑士 | 轻纱下的秘密：复仇童谣 | 喧嚣止息之时：无声裁决",
			JSON.stringify(g.gacha.map((x) => x.title)));
		check("pengpeng gacha[] 末条 endTs = 2026-08-20 04:59 +08（UTC 08-19 20:59）",
			g.gacha[3].endTs === Date.UTC(2026, 7, 19, 20, 59), String(g.gacha[3] && g.gacha[3].endTs));
		check("pengpeng gacha[] 不再带 category（SMW 的 `契约类型` 是「限时/常规」，含义不同 ⇒ 不拿来顶替旧的「遴选/活动」）",
			g.gacha.every((x) => x.category == null), JSON.stringify(g.gacha.map((x) => x.category)));
		check("pengpeng 悬停逐字（3 行「契约：风格 ⏎ 档期」）",
			g.bannerHover === "乘自由之风：热沙骑士\n07-30 05:00 ~ 08-13 04:59\n轻纱下的秘密：复仇童谣\n07-30 05:00 ~ 08-13 04:59\n喧嚣止息之时：无声裁决\n07-30 05:00 ~ 08-20 04:59",
			JSON.stringify(g.bannerHover));
		assertHoverConvention("pengpeng 卡池", g.bannerHover, { requireSet: true });
		check("pengpeng 长期池（没有 `活动结束`）如实跳过：gacha 里没有「夜色的呼唤」「起始的契约」",
			!g.gacha.some((x) => /夜色的呼唤|起始的契约/.test(x.title)), JSON.stringify(g.gacha.map((x) => x.title)));

		// (a2) 备选 ②：/pengpeng「契约一览」HTML 表（真夹具 2026-11-13 活网抓，48920 字节）
		//     表格 18 行 = 表头 1 + 有窗口 15 + 「长期」2；比 /ymzx SMW 的最后一期（09-10 04:59 止）
		//     新 1~2 期 —— 最新两行就是用户给的事实：
		//       天才不必孑立 | 遴选 | 2026/09/10 05:00:00 ~ 2026/09/24 04:59:59 | 科技部长
		//       隐秘的归属   | 活动 | 2026/09/10 05:00:00 ~ 2026/10/01 04:59:59 | 杯中藏锋
		const TABLE_ALT = (s.altSources || []).find((a) => a.fetcher === "pengpeng-bwiki-table");
		const tableRaw = FIX("pengpeng-table");
		const PPPT = T.parsers.pengpeng;
		const tableItems = PPPT.pengpengTablePoolsOf(JSON.parse(tableRaw), TZ_CN);
		check("表格：18 行里解析出 15 条有窗口的条目（表头 + 「长期」2 行被跳过）",
			tableItems.length === 15, String(tableItems.length));
		check("表格：第 1 条逐字 = 天才不必孑立 / 遴选 / 科技部长 / 「2026/09/10 05:00:00 ~ 2026/09/24 04:59:59」",
			JSON.stringify(tableItems[0]) === JSON.stringify({
				banner: "天才不必孑立", roles: "科技部长",
				raw: "2026/09/10 05:00:00 ~ 2026/09/24 04:59:59",
				display: "09-10 05:00 ~ 09-24 04:59",
				startTs: Date.UTC(2026, 8, 9, 21, 0),
				endTs: Date.UTC(2026, 8, 23, 20, 59),
				isMain: true, _i: 0, type: "遴选"
			}),
			JSON.stringify(tableItems[0]));
		check("表格：第 2 条 = 隐秘的归属 / 活动 / 杯中藏锋（10-01 04:59 收）",
			!!tableItems[1] && tableItems[1].banner === "隐秘的归属" && tableItems[1].type === "活动"
			&& tableItems[1].roles === "杯中藏锋" && tableItems[1].endTs === Date.UTC(2026, 8, 30, 20, 59),
			JSON.stringify(tableItems[1]));
		check("表格：「长期」两行没有两端 ⇒ 不在条目里（夜色的呼唤 / 起始的契约）",
			!tableItems.some((x) => /夜色的呼唤|起始的契约/.test(x.banner)),
			JSON.stringify(tableItems.map((x) => x.banner)));
		// 多风格格（起始的契约 的 3 个风格）用「、」连 —— 取表格里那一行的最后一个 td 验一遍
		{
			const text = JSON.parse(tableRaw).parse.text;
			const at = text.indexOf("起始的契约");
			const rowHtml = text.slice(text.lastIndexOf("<tr>", at), text.indexOf("</tr>", at));
			const styleCell = rowHtml.slice(rowHtml.lastIndexOf("<td>"));
			check("表格：一格多个风格用「、」连（起始的契约 ⇒ 海上浪子、深渊审判、复仇童谣）",
				PPPT.pengpengTableBoldTextsOf(styleCell).join("、") === "海上浪子、深渊审判、复仇童谣",
				JSON.stringify(PPPT.pengpengTableBoldTextsOf(styleCell)));
		}
		// 抓取器（备选 ②）：在期时刻（2026-09-15 12:00 +08）→ 与 ask 解析器**同一形状**的载荷
		const NOW_TABLE = Date.parse("2026-09-15T12:00:00+08:00");
		const eT = engineAt(NOW_TABLE);
		const gt = await eT.__test.GACHA_FETCHERS["pengpeng-bwiki-table"](TABLE_ALT.url, undefined, s.tz);
		check("表格抓取器：2026-09-15 有当期 ⇒ 外显 = 天才不必孑立 / 科技部长 / 档期「09-10 05:00 ~ 09-24 04:59」",
			!!gt && gt.banner === "天才不必孑立" && gt.roles === "科技部长"
			&& gt.bannerDates === "09-10 05:00 ~ 09-24 04:59"
			&& gt.bannerDatesRaw === "2026/09/10 05:00:00 ~ 2026/09/24 04:59:59",
			JSON.stringify(gt && { banner: gt.banner, roles: gt.roles, bannerDates: gt.bannerDates, raw: gt.bannerDatesRaw }));
		check("表格抓取器：绝对时刻与 ask 同口径（05:00 起 / 04:59 止，Asia/Shanghai）",
			!!gt && gt.startTs === Date.UTC(2026, 8, 9, 21, 0) && gt.endTs === Date.UTC(2026, 8, 23, 20, 59),
			JSON.stringify(gt && [gt.startTs, gt.endTs]));
		check("表格抓取器：gacha[] 与悬停（主条 + 另一口在期池）",
			!!gt && gt.gacha.map((x) => x.title).join(" | ") === "天才不必孑立 | 隐秘的归属：杯中藏锋"
			&& gt.bannerHover === "天才不必孑立：科技部长\n09-10 05:00 ~ 09-24 04:59\n隐秘的归属：杯中藏锋\n09-10 05:00 ~ 10-01 04:59",
			JSON.stringify(gt && [gt.gacha.map((x) => x.title), gt.bannerHover]));
		// 仓库口径：只出覆盖 now 的池；表格最后一条止于 2026-09-24 04:59 ⇒ 当前（11-13）如实 null
		const eLive = engineAt(Date.parse("2026-11-13T23:30:00+08:00"));
		let tableNull = "unset";
		try { tableNull = await eLive.__test.GACHA_FETCHERS["pengpeng-bwiki-table"](TABLE_ALT.url, undefined, s.tz); }
		catch (e5) { tableNull = "throw:" + String(e5 && e5.message || e5); }
		check("表格抓取器：当前（2026-11-13）没有在期池 ⇒ null（未公布，不抛错/不记失败）",
			tableNull === null, JSON.stringify(tableNull));

		// (b) 当前时刻（2026-11-09 / 夹具抓取那天）：SMW 最后一期止于 2026-09-10 04:59 ⇒ null = 未公布
		//     **这是事实**（wiki 停更），不是抓取失败：不外推、不把上一期当"当前"。
		const e2 = engineAt(NOW);
		const s2 = e2.__test.SOURCES.find((x) => x.id === "pengpeng");
		const ASK_ALT_2 = (s2.altSources || []).find((a) => a.fetcher === "pengpeng-bwiki-ask");
		let nullOk = false, err = "";
		let got = null;
		try { got = await e2.__test.GACHA_FETCHERS["pengpeng-bwiki-ask"](ASK_ALT_2.url, undefined, s2.tz); }
		catch (e3) { err = String(e3 && e3.message || e3); }
		nullOk = got === null && err === "";
		check("pengpeng 当前时刻没有在期池 ⇒ 返回 null（「未公布」，不抛错 = 不记失败）", nullOk, err || JSON.stringify(got));

		// (c) 结构变了 ⇒ 抛错（改版要看得见，不能静默成「未公布」）
		//     旧 HTML 页面（契约一览）现在只剩一段重定向 ⇒ 把 HTML 喂给这条链路就是 bad-json。
		const bodyEngine = (body, now) => createEngine({
			transport: {
				async fetchRaw() { return { ok: true, status: 200, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) }; },
				async fetchViaProxy() { return body; }
			},
			storage: makeStore(), now: () => now || NOW_PP, timer: { setTimeout, clearTimeout }
		});
		const errOf = async (body) => {
			const en = bodyEngine(body);
			const src = en.__test.SOURCES.find((x) => x.id === "pengpeng");
			const alt = (src.altSources || []).find((a) => a.fetcher === "pengpeng-bwiki-ask");
			try { await en.__test.GACHA_FETCHERS["pengpeng-bwiki-ask"](alt.url, undefined, src.tz); return "no-throw"; }
			catch (e4) { return String(e4 && e4.message || e4); }
		};
		check("pengpeng 响应里没有 `query` ⇒ 抛 pengpeng-bad-shape（抓取失败 ≠ 未公布）",
			(await errOf(JSON.stringify({ batchcomplete: "" }))) === "pengpeng-bad-shape",
			await errOf(JSON.stringify({ batchcomplete: "" })));
		check("pengpeng SMW 查询报错 ⇒ 抛 pengpeng-ask-error",
			(await errOf(JSON.stringify({ error: { code: "smw-error", info: "…" } }))) === "pengpeng-ask-error",
			await errOf(JSON.stringify({ error: { code: "smw-error", info: "…" } })));
		check("pengpeng `query` 里没有 `results` ⇒ 抛 pengpeng-bad-list",
			(await errOf(JSON.stringify({ query: { printrequests: [] } }))) === "pengpeng-bad-list",
			await errOf(JSON.stringify({ query: { printrequests: [] } })));
		check("pengpeng 一行窗口都读不出（只剩两口常驻池）⇒ 抛 pengpeng-no-table",
			(await errOf(JSON.stringify({ query: { results: { 夜色的呼唤: { printouts: { "名称": ["夜色的呼唤"], "活动开始": ["2024-08-01 10:00:00"] } } } } }))) === "pengpeng-no-table",
			await errOf(JSON.stringify({ query: { results: { 夜色的呼唤: { printouts: { "名称": ["夜色的呼唤"], "活动开始": ["2024-08-01 10:00:00"] } } } } })));

		// (d) 反向证明：**/ymzx** 那个 wiki 的「契约一览」**已 #REDIRECT**，抓它永远空表 ——
		//     所以那一边只能走 SMW ask；/pengpeng 是**另一个 wiki**，同一页仍是活的 HTML 表（见 ④(a2)）。
		//     夹具 `pengpeng-contract-redirect` = 2026-11-11 用 /ymzx 的旧地址真抓的响应（1059 字节）。
		{
			const raw = JSON.parse(fixtureBodyText("pengpeng-contract-redirect/response.txt"));
			const txt = String((raw.parse && raw.parse.text) || "");
			check("反证：/ymzx 的 `action=parse&page=契约一览` 只回重定向提示（无表格、无契约行）",
				/redirectMsg/.test(txt) && /契约图鉴/.test(txt)
				&& !/<table/i.test(txt) && !/ymzx-qiyue-tag/.test(txt),
				JSON.stringify(txt.slice(0, 160)));
			check("反证：卡池默认 url 已置空（不再直连任何 parse/ask 地址），HTML 表只在备选 ② 的 /pengpeng 地址上",
				typeof T.parsers.pengpeng.pengpengPoolsOf === "undefined"
				&& typeof T.parsers.pengpeng.pengpengNameOf === "undefined"
				&& String(T.SOURCES.find((x) => x.id === "pengpeng").url) === "");
		}

		// (e) 2026-11-11 复核：卡池侧**不接** TapTap（见 30-game-pengpeng.js 的「卡池侧 2026-11-11 复核」段）
		//     TapTap 的卡池信息只有「N月N日 活动契约限时开启」—— 无年份、无结束日；图片档期不可解析。
		//     选 C（不动）：单边窗口在仓库里没有合法载荷（`coversNow` 两端都要）⇒ 这里钉死显示层行为。
		const s3 = T.SOURCES.find((x) => x.id === "pengpeng");
		check("卡池侧没有 TapTap 备选源 / 抓取器（无自动换源；单边源也不做成手动选项）",
			!!s3
			&& !(s3.altSources || []).some((a) => /taptap/i.test(String(a.url) + String(a.fetcher)))
			// 只查**本条目的**抓取器键：2026-11-13 起嘟嘟脸的卡池备选键 `ddlezj-taptap-gacha`
			// 里有 taptap 字样，但它不属于 pengpeng，别把全局键当成本条目的选项
			&& !Object.keys(T.GACHA_FETCHERS).some((k) => /pengpeng/i.test(k) && /taptap/i.test(k)),
			JSON.stringify([s3 && s3.altSources, Object.keys(T.GACHA_FETCHERS).filter((k) => /pengpeng/i.test(k))]));
		// 只有开启日 = 2026-10-22 05:00 +08（UTC 10-21 21:00）
		const oneOpen = Date.UTC(2026, 9, 21, 21, 0);
		check("单边窗口（只有开启日、结束日未公布）**不覆盖 now**、也不进悬停候选",
			T.coveredOrOpen({ startTs: oneOpen, endTs: null }, NOW) === false
			&& T.coveredOrOpen({ startTs: oneOpen, endTs: null }, Date.parse("2026-10-23T00:00:00+08:00")) === false,
			JSON.stringify([T.coveredOrOpen({ startTs: oneOpen, endTs: null }, NOW)]));
		const oneSided = { title: "「幸福无罪论」活动契约", startTs: oneOpen, endTs: null, raw: "2026年10月22日 活动契约限时开启" };
		const oneView = T.scheduleItemOf({ id: "pengpeng", banner: "（另一条）", bannerDates: "" }, "gacha", oneSided, new Date(NOW));
		check("反证：真把单边条目喂进数组，显示层会当**「长期」**（state=long / remain=0 / endTs=0）—— 所以不接",
			!!oneView && oneView.state === "long" && oneView.remain === 0 && oneView.endTs === 0 && oneView.startTs === oneOpen,
			JSON.stringify(oneView && { state: oneView.state, startTs: oneView.startTs, endTs: oneView.endTs, remain: oneView.remain }));
	}

	// ─────────────────────⑤「未配置」路径（改用**自定义条目**）─────────────────────
	// 2026-11-15：内置条目里**已经没有**两侧都不配来源的了（cytq 接上了官方 H5 公告）⇒ 这一段
	// 改用产品里仍然存在的同类形态：用户自建的自定义条目，两侧地址都留空。
	// 口径一条没变：不抓取、不抛错、不产生 fail；自检里算 `unconfigured` 而不是 `down`。
	section("新接入 5 款 ⑤：「未配置」路径 —— 不抓取、不抛错、不产生 fail（自检算 unconfigured）");
	{
		const CUSTOM_ID = "custom:probe-unconfigured";
		const CUSTOM = JSON.stringify([{ id: CUSTOM_ID, name: "自定义（两侧留空）" }]);
		// (a) fetchEntry：两侧都没地址 ⇒ 直接 skipped（连 net 都不碰）
		const e = engineAt(NOW);
		const bare = { id: CUSTOM_ID, name: "自定义（两侧留空）", tz: TZ_CN, url: "", eventUrl: "", custom: true };
		const r0 = await e.__test.fetchEntry(bare, undefined);
		check(`${CUSTOM_ID} fetchEntry ⇒ { ok:true, reason:"skipped" }（跳过，不记成功也不记失败）`,
			r0 && r0.ok === true && r0.reason === "skipped", JSON.stringify(r0));

		// (b) 自检：只留这一条 ⇒ down = 0、unconfigured = 2、ok = 0、一个请求都不发
		const ALL = T.SOURCES.map((x) => x.id);
		const calls = [];
		// 只让自定义条目进「展示中」范围（内置条目全部写进 hidden）
		const e2 = engineAt(NOW_PP, { hidden: ALL, shown: [], customEntries: CUSTOM }, calls);
		const rep = await e2.selfCheck({ timeoutMs: 5000 });
		const g = rep.games || {};
		check(`${CUSTOM_ID} 自检：卡池侧 state = unconfigured / text = 未配置来源`,
			g[CUSTOM_ID] && g[CUSTOM_ID].gacha.state === "unconfigured" && g[CUSTOM_ID].gacha.text === "未配置来源",
			JSON.stringify(g[CUSTOM_ID] && g[CUSTOM_ID].gacha));
		check(`${CUSTOM_ID} 自检：活动侧 state = unconfigured / text = 未配置来源`,
			g[CUSTOM_ID] && g[CUSTOM_ID].event.state === "unconfigured" && g[CUSTOM_ID].event.text === "未配置来源",
			JSON.stringify(g[CUSTOM_ID] && g[CUSTOM_ID].event));
		check("自检汇总：失败 = 0（未配置**不**混进失败数字）", rep.summary.down === 0, JSON.stringify(rep.summary));
		check("自检汇总：未配置 = 2（自定义条目两侧）", rep.summary.unconfigured === 2, JSON.stringify(rep.summary));
		check("自检汇总：ok = 0（只剩这条未配置的自定义条目）", rep.summary.ok === 0, JSON.stringify(rep.summary));
		check("自检期间**一个请求都没发**（未配置的条目连 net 都不碰）",
			calls.length === 0, JSON.stringify(calls));

		// (c) 面板那一格：派生不出条目 ⇒ 写「该来源无数据」（灰底），因此**没有**失败明细
		//     （失败横条已于 2026-11-10 删除，失败信息改为刷新横幅悬停明细；判据仍是 fail 是否 down）
		const rec = { id: CUSTOM_ID, name: "自定义（两侧留空）", tz: TZ_CN, gacha: [], events: [], gachaFail: null, eventFail: null };
		check("面板：未配置条目两侧都派生不出格子（⇒「该来源无数据」，不是「抓取失败」）",
			T.scheduleCellOf(rec, "gacha", new Date(NOW)) === null && T.scheduleCellOf(rec, "event", new Date(NOW)) === null);
		check("面板：未配置条目的两侧 fail 都是 null ⇒ 刷新横幅悬停明细里不会出现失败项（底部失败横条已删）",
			rec.gachaFail === null && rec.eventFail === null
			&& T.scheduleNormalize(rec, "gacha", new Date(NOW)) === null
			&& T.scheduleNormalize(rec, "event", new Date(NOW)) === null,
			JSON.stringify([T.scheduleNormalize(rec, "gacha", new Date(NOW)), T.scheduleNormalize(rec, "event", new Date(NOW))]));
	}

	// ─────────────⑤b 未配置的一侧不再沿用旧值（2026-11-13 ddlezj 真机 bug）─────────────
	// 现场：ddlezj 卡池已改成 `url=""`（不抓），但控制台面板仍显示「全新使徒【波朗】限时概率上升
	// 11-05~11-19」—— 根因在 `mergeEntryRecord`：未配置的一侧本轮没有新数据，旧记录被当成
	// "上次成功"照旧沿回，面板于是把旧结论一直挂在屏幕上。修法 = 本轮的 `gachaNone` / `eventNone`
	// 把「未配置」与「没抓到」分开：未配置的一侧**不沿回、不写 stale**，显示层走「该来源无数据」。
	section("新接入 5 款 ⑤b：改成「未配置」后该侧清空（先有数据 ⇒ url=\"\" ⇒ 再刷新 ⇒ 该侧为空）");
	{
		const OLD_START = Date.UTC(2026, 10, 4, 21, 0);   // 2026-11-05 05:00 +08
		const OLD_END = Date.UTC(2026, 10, 18, 20, 59);   // 2026-11-19 04:59 +08
		const ALL_IDS = T.SOURCES.map((x) => x.id);
		const only = (id) => ({
			lastData: JSON.stringify({
				[id]: {
					name: id === "ddlezj" ? "嘟嘟脸恶作剧" : "炽焰天穹",
					banner: "全新使徒【波朗】限时概率上升", roles: "波朗",
					bannerDates: "11-05 05:00 ~ 11-19 04:59", bannerDatesRaw: "2026/11/05 05:00 ~ 2026/11/19 04:59",
					bannerHover: "全新使徒【波朗】限时概率上升：波朗\n11-05 05:00 ~ 11-19 04:59",
					event: "旧活动", eventDates: "10-01 05:00 ~ 10-15 04:59", eventDatesRaw: "2026/10/01 05:00 ~ 2026/10/15 04:59",
					gacha: [{
						title: "全新使徒【波朗】", show: "波朗", roles: ["波朗"],
						startTs: OLD_START, endTs: OLD_END, tz: TZ_CN,
						raw: "2026/11/05 05:00 ~ 2026/11/19 04:59", source: "primary"
					}],
					events: [],
					gachaFail: null, eventFail: null, gachaStale: false, eventStale: false, okAt: OLD_START
				}
			}),
			hidden: ALL_IDS.filter((x) => x !== id),
			shown: [id]
		});
		const NOW_1113 = Date.parse("2026-11-13T23:30:00+08:00");

		// (a) ddlezj：卡池未配置（url=""），活动侧仍有源（TapTap，测试里取不到夹具 ⇒ 记为失败）
		const calls = [];
		const e = engineAt(NOW_1113, only("ddlezj"), calls);
		const before = (await e.getCached()).games.ddlezj || {};
		check("构造前提：刷新前缓存里确实有旧卡池（11-05~11-19）",
			before.banner === "全新使徒【波朗】限时概率上升" && (before.gacha || []).length === 1,
			JSON.stringify([before.banner, before.gacha && before.gacha.length]));
		const rep = await e.refresh();
		const rec = (rep.games || {}).ddlezj || {};
		check("ddlezj 卡池未配置 ⇒ 刷新后 banner / roles / 档期全空（不再沿用旧值）",
			rec.banner === "" && rec.roles === "" && rec.bannerDates === "" && rec.bannerDatesRaw === "",
			JSON.stringify({ banner: rec.banner, roles: rec.roles, bannerDates: rec.bannerDates }));
		check("ddlezj 卡池未配置 ⇒ gacha 数组为空、**没有** gachaStale（不是「沿用旧值」而是「无数据」）",
			Array.isArray(rec.gacha) && rec.gacha.length === 0 && rec.gachaStale === false,
			JSON.stringify([rec.gacha && rec.gacha.length, rec.gachaStale]));
		check("ddlezj 卡池未配置 ⇒ 面板卡池格派生不出条目（走「暂无卡池数据」）",
			T.scheduleCellOf(rec, "gacha", new Date(NOW_1113)) === null,
			JSON.stringify(T.scheduleCellOf(rec, "gacha", new Date(NOW_1113))));
		check("ddlezj 卡池未配置 ⇒ 这一侧一个请求都没发（calls 里没有 bwiki / biligame API）",
			calls.every((u) => !/wiki\.biligame\.com|api\.biligame\.com/.test(String(u))),
			JSON.stringify(calls));

		// (b) 自定义条目：两侧都未配置 ⇒ 两侧旧值一起清空（同一处修复，不针对 ddlezj 特判）
		//     （2026-11-15 起内置条目里没有这种形态了 —— cytq 接上了来源 ⇒ 换成自定义条目验证）
		const CUSTOM_ID = "custom:probe-cleared";
		const CUSTOM = JSON.stringify([{ id: CUSTOM_ID, name: "自定义（两侧留空）" }]);
		const calls2 = [];
		const e2 = engineAt(NOW_1113, Object.assign(only(CUSTOM_ID), { customEntries: CUSTOM }), calls2);
		const rep2 = await e2.refresh();
		const rec2 = (rep2.games || {})[CUSTOM_ID] || {};
		check("自定义条目两侧都未配置 ⇒ 卡池/活动两侧内容都清空、两个数组都为空、无 stale",
			rec2.banner === "" && rec2.event === "" && rec2.roles === ""
			&& (rec2.gacha || []).length === 0 && (rec2.events || []).length === 0
			&& rec2.gachaStale === false && rec2.eventStale === false,
			JSON.stringify({ banner: rec2.banner, event: rec2.event, gacha: (rec2.gacha || []).length, events: (rec2.events || []).length }));
		check("自定义条目两侧都未配置 ⇒ 一个请求都没发", calls2.length === 0, JSON.stringify(calls2));
	}

	// ── ⑥ 2026-11-11：活动候选配额 6 → 10（非档期公告把 10/27 维护公告挤到第 7 位）─────────────
	// 现场：11-09 起「禁闭者装束 / 档案 / 影像捕获 / MBCC前瞻」4 条密集发布，把真正写档期的
	// 10/27 停服维护公告（id=2099）从第 5 位挤到**第 7 位** ⇒ 旧配额 6 把它截断、活动整列空窗。
	// 真夹具：`wqmt-news-list-1111`（2026-11-11 列表）+ 前 10 条正文各一份 `wqmt-news-<id>`。
	section("新接入 5 款 ⑥：无期迷途活动候选配额 6 → 10（2099 被 4 条非档期公告挤到第 7 位）");
	{
		const LIST = "https://wqmt.aisnogames.com/api/news";
		const listRaw = FIX("wqmt-news-list-1111");
		const NOW_1111 = Date.parse("2026-11-11T00:53:00+08:00");
		const route = (u) => {
			if (u === LIST) return listRaw;
			const m = /\/api\/news\/(\d+)$/.exec(u);
			if (m) return FIX("wqmt-news-" + m[1]);
			throw new Error("⑥ 没有这个 URL 的夹具：" + u);
		};
		const run = async (body) => {
			const calls = [];
			const transport = {
				async fetchRaw(u) {
					calls.push(String(u));
					const b = u === LIST ? body : route(String(u));
					return { ok: true, status: 200, headers: { get: () => null }, text: async () => b, json: async () => JSON.parse(b) };
				},
				async fetchViaProxy(u) { calls.push(String(u)); return route(String(u)); }
			};
			const e = createEngine({ transport, storage: makeStore(), now: () => NOW_1111, timer: { setTimeout, clearTimeout } });
			const s = e.__test.SOURCES.find((x) => x.id === "wqmt");
			const ev = await e.__test.EVENT_FETCHERS["wqmt"].default(s.eventUrl, undefined, s.tz);
			return { ev, calls };
		};
		const wqmtList = JSON.parse(listRaw);
		const cands = T.parsers.wqmt.wqmtEventCandidatesOf(wqmtList.data);
		check("真夹具：配额 = 10；11-11 列表里 2099 排**第 7 位**（旧配额 6 正好截掉它）",
			T.parsers.wqmt.WQMT_EVENT_MAX_DETAILS === 10 && cands.length === 10 && cands[6].id === 2099,
			JSON.stringify(cands.map((x) => x.id)));

		const { ev, calls } = await run(listRaw);
		check("活动侧出 2 条在期：外显 = 数据间隙·时序11上半赛季 / 11-05 11:00 ~ 12-03 04:59",
			!!ev && ev.event === "数据间隙·时序11上半赛季" && ev.eventDates === "11-05 11:00 ~ 12-03 04:59",
			JSON.stringify(ev && [ev.event, ev.eventDates]));
		check("活动悬停逐字（名称 + 3 空格 + 档期；结束时间升序）",
			!!ev && ev.eventHover === "数据间隙·时序11上半赛季   11-05 11:00 ~ 12-03 04:59\n"
			+ "破碎防线·暗域第35期   11-02 05:00 ~ 12-14 04:00", JSON.stringify(ev && ev.eventHover));
		check("events[] 绝对时刻（+08 手算）：数据间隙 11-05 11:00~12-03 04:59 / 破碎防线 11-02 05:00~12-14 04:00",
			!!ev && ev.events.length === 2
			&& ev.events[0].startTs === Date.UTC(2026, 10, 5, 3, 0) && ev.events[0].endTs === Date.UTC(2026, 11, 2, 20, 59)
			&& ev.events[1].startTs === Date.UTC(2026, 10, 1, 21, 0) && ev.events[1].endTs === Date.UTC(2026, 11, 13, 20, 0),
			JSON.stringify(ev && ev.events.map((x) => [x.startTs, x.endTs])));
		check("请求数 = 1 次列表 + 10 篇正文（配额 10）", calls.length === 11, "requests=" + calls.length);

		// 反向证明：把列表截到前 6 条（= 旧配额能看到的那 6 条）⇒ 活动侧 null（2099 进不来）
		const top6 = JSON.parse(listRaw);
		const all = [];
		for (const sec of ["news", "activity", "notices"]) for (const it of (top6.data[sec] || [])) all.push(it);
		all.sort((a, b) => (Date.parse(b.publish_time || "") || 0) - (Date.parse(a.publish_time || "") || 0));
		const keep = new Set(all.slice(0, 6).map((x) => x.id));
		for (const sec of ["news", "activity", "notices"]) top6.data[sec] = (top6.data[sec] || []).filter((it) => keep.has(it.id));
		const { ev: ev6 } = await run(JSON.stringify(top6));
		check("反证：只给前 6 条（旧配额的效果）⇒ 活动侧 null（空窗就是 2099 被截断造成的）",
			ev6 === null && !keep.has(2099), JSON.stringify([[...keep], ev6 && ev6.event]));
	}

	// ───────── ⑥ 2026-11-15 新增：崩坏学园2（bh2）─────────
	// 落点：`30-game-benghuai2.js`（官网公告，两侧）。
	// 夹具：`bh2-notice-list`（真抓 POST + 各栏目前 8 条）/ `bh2-gach-<id>` × 6 / `bh2-event-<id>` × 6（详情原样）。
	section("2026-11-15 新增：崩坏学园2 注册项（标签逐字）+ 真夹具解析 + 反证");
	{
		const bh = srcOf("bh2");
		const B2 = T.parsers.bh2;
		const NOW_LIVE = Date.parse("2026-11-15T12:00:00+08:00");

		// ── 注册项 ──
		check("bh2 = 崩坏学园2 / Asia/Shanghai / 默认展示 / 有图标与主题色",
			!!bh && bh.name === "崩坏学园2" && bh.tz === TZ_CN && bh.defaultHidden === false
			&& /^https?:\/\//.test(String(bh.icon)) && /^#[0-9A-Fa-f]{6}$/.test(String(bh.color)),
			bh ? JSON.stringify([bh.name, bh.tz, bh.defaultHidden, bh.color]) : "缺失");
		check("bh2 两侧标签逐字 = 「官网公告」，两侧同一条列表 URL",
			!!bh && bh.source === "官网公告" && bh.eventSource === "官网公告"
			&& bh.url === B2.BH2_LIST_URL && bh.eventUrl === B2.BH2_LIST_URL,
			bh ? JSON.stringify([bh.source, bh.eventSource, bh.url]) : "缺失");
		check("抓取器已接线：GACHA_FETCHERS.bh2 / EVENT_FETCHERS.bh2.default",
			typeof T.GACHA_FETCHERS["bh2"] === "function"
			&& !!(T.EVENT_FETCHERS["bh2"] && typeof T.EVENT_FETCHERS["bh2"].default === "function"),
			JSON.stringify([typeof T.GACHA_FETCHERS["bh2"]]));

		// ── 崩坏学园2：列表 POST + 6 条详情（真夹具走 transport，记账请求方法与 body）──
		const GACH_IDS = ["20104735", "20104679", "20104534", "20104533", "20104532", "20104455"];
		const calls = [];
		const transport = {
			async fetchRaw(u) { calls.push({ u: String(u), method: "GET", body: null }); throw new Error("bh2 不应直连：" + u); },
			async fetchViaProxy(u, opts) {
				const o = opts || {};
				calls.push({ u: String(u), method: o.body !== void 0 ? "POST" : "GET", body: o.body === void 0 ? null : o.body });
				const target = String(u);
				if (target === B2.BH2_LIST_URL) return FIX("bh2-notice-list");
				const m = /id=(\d+)$/.exec(target);
				if (!m) throw new Error("bh2 用例没有这个 URL 的夹具：" + target);
				return FIX("bh2-" + (GACH_IDS.includes(m[1]) ? "gach" : "event") + "-" + m[1]);
			}
		};
		T.setCoreEnv({ transport, timer: { setTimeout, clearTimeout } });
		const NOW_BH2 = Date.parse("2026-11-15T12:00:00+08:00");
		const gB = await T.GACHA_FETCHERS["bh2"](B2.BH2_LIST_URL, undefined, TZ_CN, NOW_BH2);
		check("列表请求是 **POST** 且 body = `{}`（宿主代理只在 body 非空时发 POST；源站忽略 body）",
			calls.length > 0 && calls[0].u === B2.BH2_LIST_URL && calls[0].method === "POST"
			&& JSON.stringify(calls[0].body) === "{}",
			JSON.stringify([calls[0] && calls[0].method, calls[0] && calls[0].body]));
		check("卡池外显 = 妮娜&黛尔塔 / 金蔷薇、蛉翅 / 11-09 00:00 ~ 11-20 00:00（源站 11-19 24:00 ⇒ 次日 0 点）",
			!!gB && gB.banner === "妮娜&黛尔塔" && gB.roles === "金蔷薇、蛉翅"
			&& gB.bannerDates === "11-09 00:00 ~ 11-20 00:00"
			&& gB.startTs === Date.UTC(2026, 10, 8, 16, 0) && gB.endTs === Date.UTC(2026, 10, 19, 16, 0),
			JSON.stringify(gB && [gB.banner, gB.roles, gB.bannerDates]));
		const gLines = String((gB && gB.bannerHover) || "").split("\n");
		check("卡池悬停 = 2 池 ×（名称 ⏎ 档期），按结束升序 → 同结束按开始升序",
			gLines.length === 4 && gLines[1] === "10-15 00:00 ~ 11-20 00:00"
			&& gLines[2] === "妮娜&黛尔塔：金蔷薇、蛉翅" && gLines[3] === "11-09 00:00 ~ 11-20 00:00",
			JSON.stringify(gLines));
		// ── 2026-11-18 **已批准差异**：超长清单池名收敛成「前缀（N 件）」──────────────
		// 旧值：悬停第 1 行 = `少女的心愿：自我时支配·仿制版、该隐之血眷、…`（24 个 UP 装备名，200+ 字）；
		// 新值：`少女的心愿（24 件）`。差异的每一处来源都逐字钉住（不是放宽断言）：
		//   · N = 24 = 冒号后按「、」切分、去空后的分项数 —— 下面直接对**源站原文**（`itemFacts` 的键）数一遍；
		//   · 源站原文一个字未动：仍在 `itemFacts` 的键里（原键保留；收敛名另加别名键指向同一份事实，
		//     否则这条会在数据层丢掉 category —— 事实通道是按标题字面匹配的）；
		//   · `raw` 与 `itemFacts` 里的原文都没改（数组 raw 仍是派生档期原文）。
		check("**已批准差异**：悬停第 1 行由「少女的心愿：24 个 UP 名」收敛为「少女的心愿（24 件）」",
			gLines[0] === "少女的心愿（24 件）", JSON.stringify(gLines[0]));
		check("**已批准差异**来源逐字：源站原文仍在 itemFacts 键里，冒号后恰好 24 个「、」分项（= 收敛后的 N），类别未丢",
			(() => {
				const facts = (gB && gB.itemFacts) || {};
				const rawKey = Object.keys(facts).find((k) => /^少女的心愿：/.test(k));
				if (!rawKey) return false;
				const parts = rawKey.split("：")[1].split("、").filter(Boolean);
				return parts.length === 24
					&& facts[rawKey].category === "公主祈愿"
					&& !!facts["少女的心愿（24 件）"] && facts["少女的心愿（24 件）"].category === "公主祈愿";
			})(),
			JSON.stringify(Object.keys((gB && gB.itemFacts) || {}).map((k) => [k.slice(0, 14), k.split("：")[1] ? k.split("：")[1].split("、").filter(Boolean).length : 0])));
		check("数组第一条同口径收敛（title / show = 少女的心愿（24 件）），raw 仍是派生档期原文、category 未丢",
			!!gB && !!gB.gacha[0] && gB.gacha[0].title === "少女的心愿（24 件）"
			&& gB.gacha[0].show === "少女的心愿（24 件）"
			&& gB.gacha[0].raw === "10-15 00:00 ~ 11-20 00:00"
			&& gB.gacha[0].category === "公主祈愿",
			JSON.stringify(gB && gB.gacha[0]));
		check("收敛只作用于超长清单：正常池名（妮娜&黛尔塔 / 妮娜&黛尔塔：金蔷薇、蛉翅）逐字不变",
			!!gB && gB.gacha[1].title === "妮娜&黛尔塔"
			&& gB.gachaHoverItems[1].title === "妮娜&黛尔塔：金蔷薇、蛉翅",
			JSON.stringify(gB && gB.gachaHoverItems.map((x) => x.title)));
		check("纯函数：`、`≥5 或 码点>40 且有冒号 ⇒ 「前缀（N 件）」；短名 / 无冒号 / 空串一律原样",
			B2.bh2PoolDisplayNameOf("少女的心愿：甲、乙、丙、丁、戊、己") === "少女的心愿（6 件）"
			&& B2.bh2PoolDisplayNameOf("妮娜&黛尔塔：金蔷薇、蛉翅") === "妮娜&黛尔塔：金蔷薇、蛉翅"
			&& B2.bh2PoolDisplayNameOf("一个很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长却没有冒号的池名") === "一个很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长很长却没有冒号的池名"
			&& B2.bh2PoolDisplayNameOf("") === ""
			&& B2.bh2PoolDisplayNameOf(null) === "",
			JSON.stringify([
				B2.bh2PoolDisplayNameOf("少女的心愿：甲、乙、丙、丁、戊、己"),
				B2.bh2PoolDisplayNameOf("妮娜&黛尔塔：金蔷薇、蛉翅"),
				B2.bh2PoolDisplayNameOf("")
			]));
		check("卡池 gacha[] 2 条（当期两口祈愿各一行）",
			!!gB && Array.isArray(gB.gacha) && gB.gacha.length === 2,
			JSON.stringify(gB && gB.gacha.map((x) => x.title)));
		check("卡池请求数 = 1 次列表 + 6 条详情", calls.length === 7, "requests=" + calls.length);

		const eB = await T.EVENT_FETCHERS["bh2"].default(B2.BH2_LIST_URL, undefined, TZ_CN, NOW_BH2);
		check("活动外显 = 双11狂欢节丨千羽万事屋活动新品上架 / 11-10 20:00 ~ 11-22 23:59（结束最早优先）",
			!!eB && eB.event === "双11狂欢节丨千羽万事屋活动新品上架" && eB.eventDates === "11-10 20:00 ~ 11-22 23:59",
			JSON.stringify(eB && [eB.event, eB.eventDates]));
		check("活动悬停逐字（名称 + 3 空格 + 档期；结束升序）",
			!!eB && eB.eventHover === "双11狂欢节丨千羽万事屋活动新品上架   11-10 20:00 ~ 11-22 23:59\n"
			+ "极地小航海   11-09 12:00 ~ 11-23 23:59\n"
			+ "斯坦因秘境   11-13 12:00 ~ 11-30 00:00",
			JSON.stringify(eB && eB.eventHover));
		check("events[] 绝对时刻（+08 手算）",
			!!eB && eB.events.length === 3
			&& eB.events[0].startTs === Date.UTC(2026, 10, 10, 12, 0) && eB.events[0].endTs === Date.UTC(2026, 10, 22, 15, 59)
			&& eB.events[1].startTs === Date.UTC(2026, 10, 9, 4, 0) && eB.events[1].endTs === Date.UTC(2026, 10, 23, 15, 59)
			&& eB.events[2].startTs === Date.UTC(2026, 10, 13, 4, 0) && eB.events[2].endTs === Date.UTC(2026, 10, 29, 16, 0),
			JSON.stringify(eB && eB.events.map((x) => [x.startTs, x.endTs])));
		check("活动请求数 = 1 次列表 + 6 条详情（两侧共享列表只在**同一轮刷新**内生效，这里直调各算一次）",
			calls.length === 14, "requests=" + calls.length);

		// 整轮刷新：两侧同一条列表 URL ⇒ 列表只发一次（1 + 6 + 6 = 13）。与 uma-global 的
		// GameTora manifest 同一套 `fetchRoundSeqOf` 轮内缓存；这里用真引擎跑一轮来钉住。
		const allIds = T.SOURCES.map((x) => x.id);
		const engineB = createEngine({
			transport,
			storage: makeStore({ hidden: allIds.filter((id) => id !== "bh2"), shown: ["bh2"] }),
			now: () => NOW_BH2,
			timer: { setTimeout, clearTimeout }
		});
		calls.length = 0;
		const round = await engineB.refresh();
		const rec = round.games["bh2"] || {};
		check("整轮刷新 = 1 次列表 + 6 + 6 条详情（13 次；列表两侧共享同一个轮内 promise）",
			calls.length === 13 && calls.filter((c) => c.u === B2.BH2_LIST_URL).length === 1,
			"requests=" + calls.length);
		check("整轮记录：卡池 + 活动两侧都拿到新数据、都不 fail",
			rec.banner === "妮娜&黛尔塔" && rec.event === "双11狂欢节丨千羽万事屋活动新品上架"
			&& !rec.gachaFail && !rec.eventFail,
			JSON.stringify([rec.banner, rec.event, rec.gachaFail, rec.eventFail]));

		// ── bh2 口径反证 ──
		let b2Throw = false;
		try { B2.bh2ListOf({}); } catch { b2Throw = true; }
		let b2Throw2 = false;
		try { B2.bh2ListOf({ data: {} }); } catch { b2Throw2 = true; }
		check("`{}` / 无任何栏目 ⇒ 抛错（列表结构变了不能静默成未公布）", b2Throw && b2Throw2);
		check("`售卖时间` / `问卷填写时间` 不认（只有 活动时间/开启时间/活动日期/活动期限 才算档期）",
			B2.bh2WindowOf("售卖时间： 10月30日 00:00 ~ 11月15日 24:00", { y: 2026, mo: 10 }, TZ_CN) === null
			&& !!B2.bh2WindowOf("【活动时间】\n11月13日 12:00 ~ 11月29日 24:00", { y: 2026, mo: 11 }, TZ_CN));
		const noAnchor = { title: "极地小航海", text: "<p>极地小航海 活动开启</p><p>活动中可以得以下稀有物品哦~</p>", feature: 0 };
		check("抹掉时间锚点 ⇒ 这条公告不产出条目（不进外显/悬停/数组）",
			B2.bh2ItemOf(noAnchor, { id: "0", title: "极地小航海", hint: { y: 2026, mo: 11 } }, "event", TZ_CN, NOW_BH2) === null);
		const dreamRow = { id: "20104532", title: "梦想祈愿", hint: { y: 2026, mo: 10 }, feature: 22 };
		const dreamDetail = JSON.parse(FIX("bh2-gach-20104532"));
		const dreamLines = B2.bh2LinesOf(dreamDetail.data.text);
		const dreamWin = B2.bh2WindowOf(dreamLines.join("\n"), dreamRow.hint, TZ_CN);
		const dreamRoles1 = B2.bh2UpRolesOf(dreamLines, dreamWin, Date.parse("2026-10-16T12:00:00+08:00"), TZ_CN);
		const dreamRoles2 = B2.bh2UpRolesOf(dreamLines, dreamWin, Date.parse("2026-10-19T12:00:00+08:00"), TZ_CN);
		check("梦想祈愿的「UP装备如下」分段表：按 now 取**当前那一段**（10-16 → 第 1 段 10 件；10-19 → 第 2 段）",
			dreamRoles1.split("、").length === 10 && dreamRoles1.indexOf("携带型崩坏能探测仪") === 0
			&& dreamRoles2.split("、").length === 10 && dreamRoles2.indexOf("领域水解") === 0
			&& dreamWin && dreamWin.endTs === Date.UTC(2026, 9, 26, 16, 0),
			JSON.stringify([dreamRoles1.split("、").slice(0, 2), dreamRoles2.split("、").slice(0, 2)]));
	}

	// ───────── ⑦ 2026-11-15：炽焰天穹（cytq）接上**官方 H5 公告** ─────────
	// 落点：`src/client/30-game-cytq.js`（原 `30-game-unconfigured.js` 只剩这一条 ⇒ 文件名跟着改）。
	// 源站事实（详见该文件头）：列表 `GET /web/announcement?phoneType=4` 一页 38 条、**没有日期**、
	// 不分页；正文里才有 `活动时间 …` 与 PickUp 名单 ⇒ 用户拍板的方案 =
	// 「列表 1 次 → 只对在期 & 未缓存的 id 取详情 → 按 id 缓存（TTL 24h；已结束的不再取）」。
	// 夹具：`cytq-list`（真抓原样 43961 B）+ `cytq-detail-<id>` × 14（真抓原样；4 个扭蛋帖 114~265KB）。
	section("2026-11-15 炽焰天穹（cytq）：官方 H5 公告（列表 1 次 → 在期详情 + id 缓存 TTL 24h）");
	{
		const CY = T.parsers.cytq;
		const LIST = CY.CYTQ_LIST_URL;
		const NOW_LIVE = Date.parse("2026-11-15T13:50:00+08:00");
		const ALL_IDS = T.SOURCES.map((x) => x.id);
		const detailUrl = (id) => CY.CYTQ_DETAIL_BASE + id + CY.CYTQ_DETAIL_PARAMS;
		// 列表里 is-gacha / is-event / is-campaign 的 14 条（= 首轮要取详情的那批，顺序 = 源站顺序）
		const DET_IDS = ["1222", "1220", "500000191", "220000127", "200000260", "1215", "200000258",
			"400001431", "400001432", "500000178", "500000179", "500000171", "200000261", "1179"];
		// 窗口结束 < 2026-11-26 12:00 - 1 天 ⇒ 「已结束、永不再取」的那 8 条
		const ENDED = ["1220", "500000191", "200000260", "1215", "200000258", "400001431", "400001432", "500000171"];
		const OPEN = ["1222", "220000127", "500000178", "500000179", "200000261", "1179"];
		const ROLES_AUTUMN = "东城司、石井色叶、瑞原蓝娜、国见玉、水濑李、茅森月歌、白河由依奈、苍井绘里香、卡罗尔・利帕、玛利亚・德・安洁莉斯";
		// 记账 transport：夹具按 URL 查 map.json；**代理一律抛**（ACAO * ⇒ 直连，摸到代理就是接线错了）
		const transportOf = (sink) => ({
			async fetchRaw(u) {
				const url = String(u);
				sink.push(url);
				const body = fixtureBody(url);
				return { ok: true, status: 200, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) };
			},
			async fetchViaProxy(u) { sink.push("PROXY:" + String(u)); throw new Error("cytq 不应走代理：" + u); }
		});
		const onlyCytq = () => ({ hidden: ALL_IDS.filter((id) => id !== "cytq"), shown: ["cytq"] });
		const idOfDetail = (u) => {
			const m = /\/web\/announcement\/(\d+)\?phoneType=4$/.exec(String(u));
			return m ? m[1] : "";
		};

		// ── (a) 列表解析（38 条；只认三类；其余 24 条不取详情）──
		const list = CY.cytqListOf(fixtureBody(LIST));
		const clsCount = (c) => list.filter((x) => x.categoryClass === c).length;
		check("列表解析出 38 条（顶部 32 条轮播 `article.event` 不是公告，不进列表）",
			list.length === 38, String(list.length));
		check("分类分布逐字：is-gacha 4 / is-event 5 / is-campaign 5；其余 24 条（礼包 12 / 更新 8 / 通知 3 / 问题说明 1）不取详情",
			clsCount("is-gacha") === 4 && clsCount("is-event") === 5 && clsCount("is-campaign") === 5
			&& list.filter((x) => !CY.CYTQ_SIDE_BY_CLASS[x.categoryClass]).length === 24
			&& Object.keys(CY.CYTQ_SIDE_BY_CLASS).length === 3,
			JSON.stringify({ gacha: clsCount("is-gacha"), event: clsCount("is-event"), campaign: clsCount("is-campaign") }));
		check("列表项字段逐字（第一条 = 999800005 / is-bug / 问题说明那条）",
			list[0].id === "999800005" && list[0].categoryClass === "is-bug"
			&& list[0].title === "10月28日必得SS探索券扭蛋的问题修复说明", JSON.stringify(list[0]));
		check("1220 那条：id / is-gacha / 标题逐字（`&amp;` 已解实体）",
			(() => { const x = list.find((i) => i.id === "1220") || {}; return x.categoryClass === "is-gacha" && x.title === "感谢庆典纪念 SS1.5倍扭蛋举办中！"; })(),
			JSON.stringify(list.find((i) => i.id === "1220")));
		let lThrow1 = false;
		try { CY.cytqListOf("<html></html>"); } catch { lThrow1 = true; }
		let lThrow2 = false;
		try { CY.cytqListOf('<article class="article-item" data-announcement-id="1"><p class="article-body">x</p></article>'); } catch { lThrow2 = true; }
		check("列表 0 条 ⇒ 抛错；有项但一条分类 class 都没有 ⇒ 也抛错（结构变了不能静默成「未公布」）",
			lThrow1 && lThrow2);

		// ── (b) 详情纯解析：标题 / 角色 / 窗口（含「维护后」⇒ startTs=null）──
		const d431 = CY.cytqDetailOf(fixtureBody(detailUrl("400001431")), TZ_CN);
		check("详情 400001431：标题 + 「登场风格」名单（去 `[风格名]` 前缀、去姓名中间空白、`、` 连接）",
			d431.title === "SS小笠原绯雨登场！精选白金扭蛋" && d431.roles === "小笠原绯雨、月城最中"
			&& d431.categoryClass === "is-gacha" && d431.side === "gacha", JSON.stringify([d431.title, d431.roles]));
		check("详情 400001431：起点「2026/10/28 维护后」⇒ startTs = **null**（不猜钟点），终点 = 11/18 12:59（+08 手算）",
			d431.win.startTs === null && d431.win.endTs === Date.UTC(2026, 10, 18, 4, 59)
			&& d431.win.raw === "2026/10/28 维护后 ~ 2026/11/18 12:59"
			&& d431.win.display === "2026/10/28 维护后 ~ 2026/11/18 12:59", JSON.stringify(d431.win));
		const d1220 = CY.cytqDetailOf(fixtureBody(detailUrl("1220")), TZ_CN);
		check("详情 1220（某批风格概率提升、不指名角色）⇒ roles = \"\"；窗口两端都是绝对时刻",
			d1220.roles === "" && d1220.win.startTs === Date.UTC(2026, 10, 11, 3, 0)
			&& d1220.win.endTs === Date.UTC(2026, 10, 25, 2, 59)
			&& d1220.win.display === "11-11 11:00 ~ 11-25 10:59"
			&& d1220.win.raw === "2026/11/11 11:00 ~ 2026/11/25 10:59", JSON.stringify([d1220.roles, d1220.win]));
		const d220 = CY.cytqDetailOf(fixtureBody(detailUrl("220000127")), TZ_CN);
		check("详情 220000127：`活动时间 2026/8/12 维护后 ~`（开放终点）⇒ 两端都 null、原文照留（**不拿**「※第六轮活动时间」子窗口冒充）",
			d220.win.startTs === null && d220.win.endTs === null
			&& d220.win.raw === "2026/8/12 维护后 ~", JSON.stringify(d220.win));
		const d1222 = CY.cytqDetailOf(fixtureBody(detailUrl("1222")), TZ_CN);
		check("一览帖 1222 只取**第 1 条** `活动时间`（整场庆典窗口），18 条分块窗口不展开（各分帖会独立抓到）",
			d1222.win.raw === "2026/10/28 维护后 ~ 2026/12/2 12:59" && d1222.win.startTs === null
			&& d1222.win.endTs === Date.UTC(2026, 11, 2, 4, 59), JSON.stringify(d1222.win));

		// ── (c) 反证：结构变了要看得见；抹掉锚点就不进外显；角色有退路 ──
		let dThrow1 = false;
		try { CY.cytqDetailOf("{}", TZ_CN); } catch { dThrow1 = true; }
		let dThrow2 = false;
		try { CY.cytqDetailOf("", TZ_CN); } catch { dThrow2 = true; }
		check("`{}` / 空串 ⇒ 抛错（**不是** nomatch：详情结构变了必须报失败）", dThrow1 && dThrow2);
		const noAnchor = CY.cytqDetailOf(String(fixtureBody(detailUrl("1215"))).replace(/活动时间/g, "開催期間"), TZ_CN);
		check("反证：抹掉「活动时间」锚点 ⇒ win = null（不进外显，也**不**算失败；标题照出）",
			noAnchor.win === null && noAnchor.title === "Autumn特别精选扭蛋举办中！", JSON.stringify(noAnchor.win));
		check("反证：只有标题、没有日期 ⇒ win = null（不出窗口）",
			CY.cytqDetailOf('<h1 class="article-body">只有标题没有日期</h1>', TZ_CN).win === null);
		const noStyle = CY.cytqDetailOf(String(fixtureBody(detailUrl("400001431")))
			.replace(/<h2[^>]*class="header-gacha"[^>]*>[\s\S]*?<\/h2>/g, ""), TZ_CN);
		check("反证：抹掉「登场风格」段 ⇒ 角色退路（正文「精选「A」「B」」连排）仍给出同一份名单",
			noStyle.roles === "小笠原绯雨、月城最中", JSON.stringify(noStyle.roles));

		// ── (d) 首轮：1 次列表 + 14 条详情（两侧共享同一条列表 URL 的轮内 promise ⇒ 不是 16 次）──
		CY.cytqResetDetailCache();
		const calls = [];
		const engineC = createEngine({
			transport: transportOf(calls),
			storage: makeStore(onlyCytq()),
			now: () => NOW_LIVE,
			timer: { setTimeout, clearTimeout }
		});
		const r1 = await engineC.refresh();
		const rec = r1.games.cytq || {};
		check("首轮请求数 = 1 + 14 = 15（列表只在**同一轮**里发一次：卡池侧与活动侧共享）",
			calls.length === 15 && calls[0] === LIST, "requests=" + calls.length);
		check("详情只取 is-gacha / is-event / is-campaign 那 14 条（礼包/更新/通知/问题说明一条都不取）",
			JSON.stringify(calls.slice(1)) === JSON.stringify(DET_IDS.map(detailUrl)),
			JSON.stringify(calls.slice(1).map(idOfDetail)));
		check("一个代理请求都没有（ACAO: * ⇒ 直连）",
			calls.every((u) => /^https:\/\/le3-prod-bili-gs-fever\.bilibiligame\.net\//.test(String(u))),
			JSON.stringify(calls.filter((u) => !/^https:\/\//.test(String(u)))));

		// ── (e) 载荷逐字：卡池（外显 + 悬停 + gacha[]）/ 活动（外显 + 悬停 + events[]）──
		check("卡池外显 = Autumn特别精选扭蛋（尾巴「举办中！」已归一）/ 10 位角色 / 11-04 11:00 ~ 11-18 12:59（绝对时刻 +08 手算）",
			rec.banner === "Autumn特别精选扭蛋" && rec.roles === ROLES_AUTUMN
			&& rec.bannerDates === "11-04 11:00 ~ 11-18 12:59"
			&& rec.bannerDatesRaw === "2026/11/4 11:00 ~ 2026/11/18 12:59"
			// ⚠️ 记录里没有 startTs/endTs（GACHA_FIELDS 不含它们）⇒ 绝对时刻断言放在 gacha[0] 上
			&& rec.gacha[0].startTs === Date.UTC(2026, 10, 4, 3, 0) && rec.gacha[0].endTs === Date.UTC(2026, 10, 18, 4, 59),
			JSON.stringify([rec.banner, rec.roles, rec.bannerDates, rec.gacha[0] && rec.gacha[0].startTs]));
		const gLines = String(rec.bannerHover || "").split("\n");
		check("卡池悬停 = 4 池 ×（`池名：角色` ⏎ 档期），结束时间升序；「维护后」那两池印**原文**（不编钟点）",
			gLines.length === 8
			&& gLines[0] === `Autumn特别精选扭蛋举办中！：${ROLES_AUTUMN}`
			&& gLines[1] === "11-04 11:00 ~ 11-18 12:59"
			&& gLines[2] === "SS小笠原绯雨登场！精选白金扭蛋：小笠原绯雨、月城最中"
			&& gLines[3] === "2026/10/28 维护后 ~ 2026/11/18 12:59"
			&& gLines[6] === "感谢庆典纪念 SS1.5倍扭蛋举办中！"
			&& gLines[7] === "11-11 11:00 ~ 11-25 10:59",
			JSON.stringify(gLines));
		check("卡池 gacha[] 4 条（主条 source=primary + 3 条并列；起点未知那两条 ts 为空 —— 与星铁「版本更新后」同一口径）",
			Array.isArray(rec.gacha) && rec.gacha.length === 4 && rec.gacha[0].source === "primary"
			&& rec.gacha[0].title === "Autumn特别精选扭蛋举办中！"
			&& rec.gacha.some((x) => x.startTs == null && x.endTs == null && /小笠原绯雨、月城最中/.test(String(x.title))),
			JSON.stringify((rec.gacha || []).map((x) => [x.title, x.startTs, x.endTs])));
		check("卡池格：面板能派生出在期条目（不是「该来源无数据」）",
			!!T.scheduleCellOf(rec, "gacha", new Date(NOW_LIVE)) && rec.gachaFail === null,
			JSON.stringify(T.scheduleCellOf(rec, "gacha", new Date(NOW_LIVE))));
		check("活动外显 = 剧情活动批量精选开放中！/ 10-21 11:00 ~ 11-18 12:59（类别档位 → 结束最早）",
			rec.event === "剧情活动批量精选开放中！" && rec.eventDates === "10-21 11:00 ~ 11-18 12:59"
			&& rec.eventDatesRaw === "2026/10/21 11:00 ~ 2026/11/18 12:59",
			JSON.stringify([rec.event, rec.eventDates]));
		// ── 2026-11-26（活网审计 A）**已批准差异**：活动侧纳入「起点未知（`… 维护后`）但终点未过」条目 ──
		// 旧口径：悬停 4 行 / `events[]` 4 条（`ns_bwiki_eventPayload` → `ns_bwiki_activeItems` 用 `coversNow`，
		// 要求两端都有 ⇒ 起点是「2026/10/28 维护后」的当期活动**整条消失**，审计说这正是「缺 8 条」的原因）。
		// 新口径：cytq 的活动路径传 `includeOpenStart: true`（悬停/数组 = `coveredOrOpen`；外显仍只取两端明确的）。
		// 这份 2026-11-15 夹具上多出的 4 条 = 1222 / 500000178 / 500000179 / 200000261（都是 `维护后` 起点），
		// 档期印**源站原文**（不编起点钟点）；开放终点（220000127 / 1179）仍不进（画不出来的行不硬凑）。
		const CY_OPEN_START = [
			["感谢庆典特别活动一览！", "2026/10/28 维护后 ~ 2026/12/2 12:59"],
			["感谢庆典兑换所举办中！", "2026/10/28 维护后 ~ 2026/12/2 12:59"],
			["必得至少免费100连！感谢庆典每日登录活动举办中！", "2026/10/28 维护后 ~ 2026/12/2 12:59"],
			["恒星扫荡战线#12 统御苍穹的骸翼 开启！", "2026/10/8 维护后 ~ 2026/12/2 12:59"]
		];
		check("活动悬停 **已批准差异**：前 4 行与旧口径逐字相同，第 5~8 行 = 起点未知的当期活动（档期 = 源站原文）",
			rec.eventHover === "剧情活动批量精选开放中！   10-21 11:00 ~ 11-18 12:59\n"
			+ "剪影活动「珍藏的回忆」开放中！   11-04 11:00 ~ 11-18 12:59\n"
			+ "高分挑战活动#67开启！   11-04 11:00 ~ 11-18 12:59\n"
			+ "光球技能习得庆典举办中！   11-11 11:00 ~ 11-18 12:59\n"
			+ CY_OPEN_START.map(([t, w]) => `${t}   ${w}`).join("\n"),
			JSON.stringify(rec.eventHover));
		check("活动 events[] **已批准差异**：4 条 ⇒ 8 条；旧 4 条绝对时刻逐字不变，新增 4 条 startTs=null / endTs=12-02 12:59（+08 手算）",
			Array.isArray(rec.events) && rec.events.length === 8
			&& rec.events[0].startTs === Date.UTC(2026, 9, 21, 3, 0) && rec.events[0].endTs === Date.UTC(2026, 10, 18, 4, 59)
			&& rec.events[3].startTs === Date.UTC(2026, 10, 11, 3, 0) && rec.events[3].endTs === Date.UTC(2026, 10, 18, 4, 59)
			&& CY_OPEN_START.every(([t], i) => {
				const x = rec.events[4 + i];
				return x && x.title === t && x.startTs === null && x.endTs === Date.UTC(2026, 11, 2, 4, 59);
			})
			// 开放终点（没有结束时刻）仍不进数组：画不出来的行不硬凑
			&& !rec.events.some((x) => /异时层EX|邀请好友/.test(String(x.title))),
			JSON.stringify((rec.events || []).map((x) => [x.title, x.startTs, x.endTs])));
		check("**已批准差异**的依据：这 4 条只能靠新口径进来 —— 旧判据 `coversNow` 在这份夹具上只收 4 条，`coveredOrOpen` 收 8 条",
			CY_OPEN_START.every(([t]) => {
				const p = String(t);
				return rec.events.some((x) => x.title === p && x.startTs == null);
			})
			&& T.coveredOrOpen({ startTs: null, endTs: Date.UTC(2026, 11, 2, 4, 59) }, NOW_LIVE) === true
			&& T.coveredOrOpen({ startTs: null, endTs: Date.UTC(2026, 10, 18, 4, 59) }, Date.parse("2026-11-26T12:00:00+08:00")) === false,
			JSON.stringify([T.coveredOrOpen({ startTs: null, endTs: Date.UTC(2026, 11, 2, 4, 59) }, NOW_LIVE)]));
		check("**外显没有变**（放宽只碰悬停/数组）：仍是 golden 的「剧情活动批量精选开放中！」且档期两端明确",
			rec.event === "剧情活动批量精选开放中！" && rec.eventDates === "10-21 11:00 ~ 11-18 12:59"
			&& !CY_OPEN_START.some(([t]) => t === rec.event),
			JSON.stringify([rec.event, rec.eventDates]));
		check("两侧都不 fail（首轮解析成功）", rec.gachaFail === null && rec.eventFail === null,
			JSON.stringify([rec.gachaFail, rec.eventFail]));

		// ── (f) 稳态：TTL 内的第 2 轮 = 1 次（只列表）──
		calls.length = 0;
		const r2 = await engineC.refresh();
		const rec2 = r2.games.cytq || {};
		check("稳态第 2 轮 = 1 次（只列表；14 条详情全在 24h 缓存里）",
			calls.length === 1 && calls[0] === LIST, "requests=" + calls.length);
		check("稳态第 2 轮的值与首轮逐字相同",
			rec2.banner === rec.banner && rec2.roles === rec.roles && rec2.event === rec.event
			&& rec2.bannerHover === rec.bannerHover && rec2.eventHover === rec.eventHover);

		// ── (g) 缓存口径：TTL 24h 过期会重取；**已结束的永不再取**；没在期 ⇒ null ──
		CY.cytqResetDetailCache();
		let clock = NOW_LIVE;
		const callsT = [];
		const engineT = createEngine({
			transport: transportOf(callsT),
			storage: makeStore(onlyCytq()),
			now: () => clock,
			timer: { setTimeout, clearTimeout }
		});
		await engineT.refresh();
		check("(g) 前提：重置缓存后的首轮又是 1 + 14", callsT.length === 15, "requests=" + callsT.length);
		callsT.length = 0;
		clock = NOW_LIVE + 25 * 3600 * 1000;          // 2026-11-16 14:50：TTL 过期、窗口都还没结束
		await engineT.refresh();
		check("TTL 24h 过期且窗口未结束 ⇒ 重新取详情（1 + 14 = 15）",
			callsT.length === 15, "requests=" + callsT.length);
		callsT.length = 0;
		clock = Date.parse("2026-11-26T12:00:00+08:00");   // 全部 11/18 与 11/25 的窗口都已结束 > 1 天
		const r3 = await engineT.refresh();
		const rec3 = r3.games.cytq || {};
		const redone = callsT.slice(1).map(idOfDetail).filter(Boolean);
		check("已结束的 8 条（窗口结束 < now - 1 天）**永不再取**；这一轮只补 1 + 6（12/2 结束的 4 条 + 两个没有终点的）",
			callsT.length === 7 && callsT[0] === LIST
			&& ENDED.every((id) => !redone.includes(id))
			&& OPEN.every((id) => redone.includes(id)),
			"requests=" + callsT.length + " → " + JSON.stringify(redone));
		check("那一轮两侧都没在期 ⇒ 标 nomatch（**不是**失败），字符串列沿用上一轮并标 stale（nomatch 不清空已有数据）",
			String(rec3.gachaFail && rec3.gachaFail.kind) === "nomatch"
			&& String(rec3.eventFail && rec3.eventFail.kind) === "nomatch"
			&& rec3.gachaStale === true && rec3.eventStale === true
			&& rec3.banner === rec.banner && rec3.event === rec.event,
			JSON.stringify([rec3.banner, rec3.event, rec3.gachaFail, rec3.eventFail, rec3.gachaStale, rec3.eventStale]));

		// ── (h) 手动取消（hidden）：一个请求都不发（cytq 已恢复出厂展示，靠取消列表静默） ──
		CY.cytqResetDetailCache();
		const callsH = [];
		const engineH = createEngine({
			transport: transportOf(callsH),
			storage: makeStore({ hidden: ALL_IDS, shown: [] }),
			now: () => NOW_LIVE,
			timer: { setTimeout, clearTimeout }
		});
		await engineH.refresh();
		check("cytq 在取消列表（hidden）里 ⇒ 一个请求都不发（展示关掉就是上位；接上来源不改变这条口径）",
			callsH.length === 0, JSON.stringify(callsH));
	}

	// ───────── ⑧ 2026-11-15：碧蓝航线 —— 国服只接活动（hl）/ 日服卡池 + 活动（hl-jp）─────────
	// 落点：`src/client/30-game-hl.js`（一个厂商级文件装两条来源）。
	// 源站事实与口径见该文件头 ①~⑥；夹具全部真抓（2026-11-15）：
	//   · `hl-cn-list`（20 条裁到 5 条：置顶的概率公示 + 最近 4 篇维护公告）
	//   · `hl-cn-detail-18574`（11-12 维护公告原样 49 KB；正文是 Word 富文本，每个 run 一个 `<span>`）
	//   · `hl-jp-list`（`/api/news/list?index=1&size=10` 裁到 5 行：2 条 offset 回绕的老行 + 771/770/769）
	//   · `hl-bwiki-archive`（2026-12-26 抓的 bwiki「建造模拟器/限时建造/存档区」整页 wikitext；2026-12-26 起降为
	//     `altSources` 手动备选 —— 卡池侧新默认源（官方维护公告）的逐字断言与反证在 `test/cases-hl-gacha.mjs`，
	//     这里只钉注册项、备选源登记与请求预算）
	section("2026-11-15 碧蓝航线（hl 国服：卡池 + 活动 = B 站维护公告（2026-12-26 起）/ 备选 bwiki 存档区；hl-jp 日服卡池 + 活动）：真夹具逐字 + 反证");
	{
		const HL = T.parsers.hl;
		const TZ_JP = "Asia/Tokyo";
		const LIST_CN = HL.HL_CN_LIST_URL;
		const ARCHIVE = HL.HL_BWIKI_ARCHIVE_URL;
		const DETAIL_CN = HL.HL_CN_DETAIL_BASE + "18574";
		const LIST_JP = HL.HL_JP_LIST_URL;
		const ALL_IDS = T.SOURCES.map((x) => x.id);
		// 旧列表夹具里还有 3 篇 11 月的维护公告（18549 / 18495 / 18457）：卡池侧要顺序扫最新 4 篇，
		// 这里给它们各放一份「没有限时建造段」的最小详情，好让请求预算可断言（真夹具只抓了 18574）。
		const stubDetail = (id, title) => JSON.stringify({ data: { id, title, displayTime: "", content: "<p>占位：旧公告没有限时建造段</p>" } });
		const STUBS = {
			[HL.hlCnDetailUrlOf("18549")]: stubDetail("18549", "2026维护公告（2026年11月5日10:00）"),
			[HL.hlCnDetailUrlOf("18495")]: stubDetail("18495", "2026维护公告（2026年10月29日10:00）"),
			[HL.hlCnDetailUrlOf("18457")]: stubDetail("18457", "2026维护公告（2026年10月22日10:00）")
		};
		// 真夹具（`origin=*` 是 bwiki/biligame 出口自动补的，比对前先剥掉）
		const norm = (u) => String(u).replace(/[?&]origin=\*/, "");
		const BODY = { [LIST_CN]: FIX("hl-cn-list"), [DETAIL_CN]: FIX("hl-cn-detail-18574"), [LIST_JP]: FIX("hl-jp-list"), [ARCHIVE]: FIX("hl-bwiki-archive"), ...STUBS };
		const transportOf = (sink, overrides) => ({
			async fetchRaw(u) { throw new Error("hl 两侧都走宿主代理（mode=proxy）：" + u); },
			async fetchViaProxy(u) {
				const url = norm(u);
				if (sink) sink.push(url);
				if (overrides && overrides[url] != null) return overrides[url];
				if (BODY[url] != null) return BODY[url];
				throw new Error("hl 用例没有这个 URL 的夹具：" + url);
			}
		});
		const seedHl = () => ({ hidden: ALL_IDS.filter((id) => id !== "hl" && id !== "hl-jp"), shown: ["hl", "hl-jp"] });
		const engineHl = (now, sink, overrides) => createEngine({
			transport: transportOf(sink, overrides),
			storage: makeStore(seedHl()),
			now: () => now,
			timer: { setTimeout, clearTimeout }
		});
		const NOW_HL = Date.parse("2026-11-15T06:30:00+08:00");
		const NOW_JP_POOL = Date.parse("2026-10-25T12:00:00+08:00");

		// ── ① 注册 ──
		const srcHl = srcOf("hl");
		const srcJp = srcOf("hl-jp");
		check("hl 注册：卡池侧与活动侧**同一条**官方维护公告列表、两侧标签逐字「官网公告」（2026-12-26 改默认卡池源）",
			!!srcHl && srcHl.url === LIST_CN && srcHl.source === "官网公告" && srcHl.eventUrl === LIST_CN && srcHl.eventSource === "官网公告",
			srcHl ? JSON.stringify([srcHl.url, srcHl.source, srcHl.eventUrl, srcHl.eventSource]) : "缺失");
		check("hl 的 altSources 1 条：label 逐字「Bwiki（不可靠）」+ url = 存档区 + fetcher hl-bwiki-archive（手动备选、无自动回退）",
			!!srcHl && Array.isArray(srcHl.altSources) && srcHl.altSources.length === 1
			&& srcHl.altSources[0].label === HL.HL_CN_ALT_BWIKI_LABEL && srcHl.altSources[0].url === ARCHIVE
			&& srcHl.altSources[0].fetcher === "hl-bwiki-archive" && typeof T.GACHA_FETCHERS["hl-bwiki-archive"] === "function"
			&& !srcHl.eventAltSources,
			srcHl ? JSON.stringify([srcHl.altSources, srcHl.eventAltSources]) : "缺失");
		check("hl 活动侧标签逐字 = 「官网公告」；tz = Asia/Shanghai；出厂展示（两侧都有来源）",
			!!srcHl && srcHl.eventSource === "官网公告" && srcHl.tz === "Asia/Shanghai" && srcHl.defaultHidden === false,
			srcHl ? JSON.stringify([srcHl.eventSource, srcHl.tz, srcHl.defaultHidden]) : "缺失");
		check("hl-jp 注册：卡池与活动**同一条**新闻列表；标签「官网公告」（2026-12-03 去后缀）；tz = Asia/Tokyo；默认展示",
			!!srcJp && srcJp.url === LIST_JP && srcJp.eventUrl === LIST_JP
			&& srcJp.source === "官网公告" && srcJp.eventSource === "官网公告"
			&& srcJp.tz === "Asia/Tokyo" && srcJp.defaultHidden === false
			&& srcJp.name === "碧蓝航线·日服",
			srcJp ? JSON.stringify([srcJp.url, srcJp.eventUrl, srcJp.source, srcJp.tz]) : "缺失");
		check("两条来源都有配色（面板「颜色 = 游戏」），且 hl / hl-jp 不同色、id 全局唯一",
			!!srcHl && !!srcJp && /^#[0-9A-F]{6}$/i.test(String(srcHl.color)) && /^#[0-9A-F]{6}$/i.test(String(srcJp.color))
			&& srcHl.color !== srcJp.color && new Set(ALL_IDS).size === ALL_IDS.length,
			JSON.stringify([srcHl && srcHl.color, srcJp && srcJp.color]));

		// ── ② 国服：列表 / 详情 / 条目事实（逐字）──
		const cnList = HL.hlCnListOf(JSON.parse(BODY[LIST_CN]));
		check("国服列表：5 条按 `displayTime || ctime` 倒序（2017 的置顶概率公示**排到最后**，不是源站原序）",
			cnList.length === 5 && cnList[0].id === "18574" && cnList[cnList.length - 1].id === "1591"
			&& cnList.map((x) => x.id).join(",") === "18574,18549,18495,18457,1591",
			JSON.stringify(cnList.map((x) => x.id)));
		const cnDetail = HL.hlCnDetailOf(JSON.parse(BODY[DETAIL_CN]), TZ_CN);
		check("国服详情：标题 / 年份（标题里的 2026）/ 同篇维护窗 11-12 10:00~15:00（结束时刻 15:00）",
			cnDetail.title === "2026维护公告（2026年11月12日10:00）" && cnDetail.year === 2026
			&& cnDetail.maint && cnDetail.maint.mo === 11 && cnDetail.maint.d === 12
			&& cnDetail.maint.endH === 15 && cnDetail.maint.endMi === 0,
			JSON.stringify([cnDetail.title, cnDetail.year, cnDetail.maint]));
		check("国服条目事实 2 条：`开幕！天使们的碧蓝舞台` 与 `JUUs动态`（名字取 `活动时间` 前最近的「…」）",
			cnDetail.items.length === 2
			&& cnDetail.items[0].event === "开幕！天使们的碧蓝舞台" && cnDetail.items[1].event === "JUUs动态",
			JSON.stringify(cnDetail.items.map((x) => x.event)));
		check("国服起点 = 「维护后」→ 同篇维护结束时刻 11-12 15:00 +08（UTC 07:00）；终点 = 11-26 23:59 +08（UTC 15:59）",
			cnDetail.items[0].startTs === Date.UTC(2026, 10, 12, 7, 0)
			&& cnDetail.items[0].endTs === Date.UTC(2026, 10, 26, 15, 59),
			JSON.stringify([cnDetail.items[0].startTs, cnDetail.items[0].endTs]));
		check("国服 raw 保留源站原文（`维护后` 原样）、display 是补全后的可读文本（两份文本不混）",
			cnDetail.items[0].raw === "11月12日维护后 ~ 11月26日23:59"
			&& cnDetail.items[0].display === "11-12 15:00 ~ 11-26 23:59",
			JSON.stringify([cnDetail.items[0].raw, cnDetail.items[0].display]));

		// ── ③ 国服：抓取器 + 请求预算 + 载荷 ──
		HL.hlCnResetCache();
		HL.hlJpResetCache();
		const calls1 = [];
		const e1 = engineHl(NOW_HL, calls1);
		const r1 = await e1.refresh();
		const recHl = r1.games.hl || {};
		const recJp = r1.games["hl-jp"] || {};
		check("首轮请求 = 6 次（国服列表 1 + 详情 4 篇（18574/18549/18495/18457：卡池侧扫最新 4 篇维护公告）+ 日服列表 1；国服列表两侧轮内共享 1 次）",
			calls1.length === 6
			&& calls1.filter((u) => u === LIST_CN).length === 1
			&& calls1.filter((u) => u === DETAIL_CN).length === 1
			&& Object.keys(STUBS).every((u) => calls1.filter((x) => x === u).length === 1)
			&& calls1.filter((u) => u === LIST_JP).length === 1
			&& calls1.filter((u) => u === ARCHIVE).length === 0,
			"requests=" + calls1.length + " " + JSON.stringify(calls1));
		check("国服卡池侧 at 2026-11-15（旧夹具那 4 篇都没有限时建造段）⇒ 如实 nomatch（未公布 ≠ 抓取失败）；默认源一次 archive 都不碰",
			recHl.banner === "" && String((recHl.gachaFail || {}).kind) === "nomatch"
			&& calls1.filter((u) => u === ARCHIVE).length === 0,
			JSON.stringify([recHl.banner, recHl.gachaFail, calls1.filter((u) => u === ARCHIVE).length]));
		check("国服活动外显 = 开幕！天使们的碧蓝舞台 / 11-12 15:00 ~ 11-26 23:59（原文 `维护后` 保留在 *Raw）",
			recHl.event === "开幕！天使们的碧蓝舞台" && recHl.eventDates === "11-12 15:00 ~ 11-26 23:59"
			&& recHl.eventDatesRaw === "11月12日维护后 ~ 11月26日23:59" && recHl.eventFail === null,
			JSON.stringify([recHl.event, recHl.eventDates, recHl.eventDatesRaw]));
		check("国服活动悬停逐字（两个活动同一窗口 ⇒ 折叠式：两行名字 + 一行原文）",
			recHl.eventHover === "开幕！天使们的碧蓝舞台\nJUUs动态\n11月12日维护后 ~ 11月26日23:59",
			JSON.stringify(recHl.eventHover));
		check("国服 events[] 2 条，绝对时刻 +08（UTC 手算）",
			Array.isArray(recHl.events) && recHl.events.length === 2
			&& recHl.events[0].startTs === Date.UTC(2026, 10, 12, 7, 0)
			&& recHl.events[0].endTs === Date.UTC(2026, 10, 26, 15, 59),
			JSON.stringify((recHl.events || []).map((x) => [x.title, x.startTs, x.endTs])));
		// ⚠️ 这里**不**跑 assertHoverConvention：它的元信息词表里含「维护后」，而本条的悬停按
		// 2026-11-09 口径（raw 含相对表述 ⇒ 印**源站原文**）会原样印出「11月12日维护后 ~ …」——
		// 与 cytq 的「2026/10/28 维护后 ~ …」同一情形（那条也没跑这个检查器）。上面的逐字断言已经钉住文本。

		// 稳态：详情进 24h 缓存 ⇒ 只发列表（国服 1 / 日服 1）
		calls1.length = 0;
		const r1b = await e1.refresh();
		check("稳态第 2 轮 = 2 次（国服只列表 + 日服只列表；国服 4 篇详情 / 日服行解析都在 24h 缓存里）",
			calls1.length === 2 && calls1.filter((u) => u === DETAIL_CN).length === 0
			&& Object.keys(STUBS).every((u) => calls1.filter((x) => x === u).length === 0)
			&& (r1b.games.hl || {}).event === recHl.event && (r1b.games["hl-jp"] || {}).event === recJp.event,
			"requests=" + calls1.length + " " + JSON.stringify(calls1));

		// ── ④ 日服：列表 / 行解析（池 + 活动，逐字）──
		const jpRows = HL.hlJpListOf(JSON.parse(BODY[LIST_JP]));
		check("日服列表：5 行，前两行是服务端 offset 回绕的 2017 老行（`index=1&size=10` 的真实形态，解析器必须无视它们）",
			jpRows.length === 5 && jpRows.map((x) => x.id).join(",") === "289,284,771,770,769",
			JSON.stringify(jpRows.map((x) => x.id)));
		const nJunk = HL.hlJpNoticeOf(jpRows[0], TZ_JP);
		check("日服回绕老行：既没有池也没有活动（0 / 0，不误报）",
			nJunk.pools.length === 0 && nJunk.events.length === 0, JSON.stringify([nJunk.pools.length, nJunk.events.length]));
		const n771 = HL.hlJpNoticeOf(jpRows[2], TZ_JP);
		check("日服 771（11-10 发布 / 11-12 维护）：**没有 期間限定建造 段**（联动角色走任务获取）⇒ pools 0",
			n771.pools.length === 0, JSON.stringify(n771.pools));
		check("日服 771 活动 2 条：`開幕！天使たちのアズールステージ`（起点 = 同篇实施时间结束 20:00）与継続中の `強化ユニットキャンペーン『バヤール』`（起点未知）",
			n771.events.length === 2
			&& n771.events[0].event === "開幕！天使たちのアズールステージ"
			&& n771.events[0].startTs === Date.UTC(2026, 10, 12, 11, 0)
			&& n771.events[0].endTs === Date.UTC(2026, 10, 26, 14, 59)
			&& n771.events[1].event === "強化ユニットキャンペーン『バヤール』" && n771.events[1].startTs === null,
			JSON.stringify(n771.events.map((x) => [x.event, x.startTs, x.endTs])));
		const n769 = HL.hlJpNoticeOf(jpRows[4], TZ_JP);
		check("日服 769（10-20）：池 1 条 —— 池名「期間限定建造」+ 4 位舰名 + 起止（+09 手算）",
			n769.pools.length === 1
			&& n769.pools[0].banner === "期間限定建造"
			&& n769.pools[0].roles === "メルクーリィ、セリミエ、ヤーンバアデン、オーメン・ランゲ"
			&& n769.pools[0].startTs === Date.UTC(2026, 9, 22, 11, 0)
			&& n769.pools[0].endTs === Date.UTC(2026, 10, 5, 14, 59),
			JSON.stringify(n769.pools));
		check("日服窗口原文：「…メンテナンス後 ~ …メンテナンスまで」（display 用补全文本、raw 保留原文）",
			n769.pools[0].raw === "10月22日(木)メンテナンス後 ~ 11月5日(木)メンテナンスまで"
			&& n769.pools[0].display === "10-22 20:00 ~ 11-05 23:59",
			JSON.stringify([n769.pools[0].raw, n769.pools[0].display]));
		check("日服活动名不把 `◇…イベント「X」について` 这种说明段当活动（同一行必须带「開催」）",
			n771.events.every((x) => !/天使ステージ[LM]/.test(x.event)),
			JSON.stringify(n771.events.map((x) => x.event)));

		// ── ⑤ 日服：当期（真机时刻）+ 请求预算 ──
		check("日服 at 2026-11-15：**卡池如实 null**（最后一口限时池 10/22~11/5 已结束；不硬凑过期档期）",
			recJp.banner === "" && String(recJp.gachaFail && recJp.gachaFail.kind) === "nomatch",
			JSON.stringify([recJp.banner, recJp.gachaFail]));
		check("日服 at 2026-11-15：活动 2 条在期，外显 = 開幕！天使たちのアズールステージ / 11-12 20:00 ~ 11-26 23:59",
			recJp.event === "開幕！天使たちのアズールステージ" && recJp.eventDates === "11-12 20:00 ~ 11-26 23:59"
			&& recJp.eventDatesRaw === "11月12日(木)メンテナンス後 ~ 11月26日(木)23:59まで" && recJp.eventFail === null,
			JSON.stringify([recJp.event, recJp.eventDates, recJp.eventDatesRaw]));
		check("日服活动悬停逐字（同一期在 771/770 各写一遍 ⇒ 去重后只剩 2 行，起点明确的那条优先）",
			recJp.eventHover === "開幕！天使たちのアズールステージ   11-12 20:00 ~ 11-26 23:59\n"
			+ "強化ユニットキャンペーン『バヤール』   11-05 20:00 ~ 12-03 23:59",
			JSON.stringify(recJp.eventHover));
		check("日服 events[] 2 条（強化… 的 startTs 由 770 补上，不是 null）",
			Array.isArray(recJp.events) && recJp.events.length === 2
			&& recJp.events[1].startTs === Date.UTC(2026, 10, 5, 11, 0)
			&& recJp.events[1].endTs === Date.UTC(2026, 11, 3, 14, 59),
			JSON.stringify((recJp.events || []).map((x) => [x.title, x.startTs, x.endTs])));
		if (recJp.eventHover) assertHoverConvention("hl-jp 活动", recJp.eventHover, { requireSet: true });

		// 对照：把 now 放回池期内（10-25）⇒ 卡池出「期間限定建造」+ 舰名（证明池解析本身没坏）
		const e2 = engineHl(NOW_JP_POOL);
		const sJp = e2.__test.SOURCES.find((x) => x.id === "hl-jp");
		const gPool = await e2.__test.GACHA_FETCHERS["hl-jp"](sJp.url, undefined, sJp.tz);
		check("日服对照（now = 10-25 12:00）：卡池出「期間限定建造」+ 4 位舰名 + 10-22 20:00 ~ 11-05 23:59",
			!!gPool && gPool.banner === "期間限定建造"
			&& gPool.roles === "メルクーリィ、セリミエ、ヤーンバアデン、オーメン・ランゲ"
			&& gPool.bannerDates === "10-22 20:00 ~ 11-05 23:59"
			&& gPool.startTs === Date.UTC(2026, 9, 22, 11, 0) && gPool.endTs === Date.UTC(2026, 10, 5, 14, 59),
			JSON.stringify(gPool && [gPool.banner, gPool.roles, gPool.bannerDates]));
		// 只发列表、**不**取详情（行里自带正文）：1 次
		const callsPool = [];
		const e2b = engineHl(NOW_JP_POOL, callsPool);
		await e2b.refresh();
		check("日服 1 次列表就够（行里自带完整正文；卡池侧与活动侧共享同一次列表请求）",
			callsPool.filter((u) => u === LIST_JP).length === 1 && callsPool.filter((u) => u === LIST_CN).length === 1,
			JSON.stringify(callsPool));

		// ── ⑥ 反证（结构变了要看得见；抹掉锚点/维护窗不进外显）──
		const throws = (fn) => { try { fn(); return false; } catch { return true; } };
		check("国服反证：`{}` / 空串 ⇒ 抛错（列表与详情都是「结构变了」，不是 nomatch）",
			throws(() => HL.hlCnListOf({})) && throws(() => HL.hlCnDetailOf({})) && throws(() => HL.hlCnDetailOf(""))
			&& throws(() => HL.hlCnListOf({ code: 0, data: [] })));
		check("日服反证：`{}` / meta.ok=false / rows 空 ⇒ 抛错（不是「当期没有」）",
			throws(() => HL.hlJpListOf({})) && throws(() => HL.hlJpListOf({ meta: { ok: false, err: { code: 500 } } }))
			&& throws(() => HL.hlJpListOf({ data: { rows: [] } })));
		// 抹掉国服的 `活动时间` 锚点 ⇒ 这篇不出任何条目（但不抛错）
		const noAnchor = JSON.parse(BODY[DETAIL_CN]);
		noAnchor.data.content = String(noAnchor.data.content).replace(/活动时间/g, "開催期間");
		const dNo = HL.hlCnDetailOf(noAnchor, TZ_CN);
		check("国服反证：抹掉 `活动时间` 锚点 ⇒ items 为空（不进外显，**也不**算失败）",
			dNo.items.length === 0 && dNo.title === cnDetail.title, JSON.stringify(dNo.items));
		// 抹掉同篇维护窗 ⇒ 「维护后」没有钟点 ⇒ 起点未知（不猜）⇒ 不进外显
		// （只改 `司令部将于` 这个词组：正文的 Word 富文本把一句话拆进几十个 `<span>`，按整句 replace 匹配不上）
		const noMaint = JSON.parse(BODY[DETAIL_CN]);
		noMaint.data.content = String(noMaint.data.content).replace(/司令部将于/g, "本次");
		const dNoMaint = HL.hlCnDetailOf(noMaint, TZ_CN);
		check("国服反证：抹掉同篇维护窗 ⇒ 起点未知（startTs = null），不会拿「维护后」硬编一个钟点",
			dNoMaint.items.length === 2 && dNoMaint.items.every((x) => x.startTs === null),
			JSON.stringify(dNoMaint.items.map((x) => [x.event, x.startTs])));
		const callsNoMaint = [];
		const eNoMaint = engineHl(NOW_HL, callsNoMaint, { [DETAIL_CN]: JSON.stringify(noMaint) });
		const rNoMaint = await eNoMaint.refresh();
		check("国服反证（端到端）：维护窗被抹掉 ⇒ 该篇两个活动都不在期 ⇒ 活动如实 nomatch（不硬凑）",
			(rNoMaint.games.hl || {}).event === ""
			&& String(((rNoMaint.games.hl || {}).eventFail || {}).kind) === "nomatch",
			JSON.stringify([(rNoMaint.games.hl || {}).event, (rNoMaint.games.hl || {}).eventFail]));
		// 抹掉日服的 `開催期間` ⇒ 池与活动都是 0（不硬凑）
		const stripJp = JSON.stringify(JSON.parse(BODY[LIST_JP])).replace(/開催期間/g, "会場時間");
		const rowsNoWin = HL.hlJpListOf(JSON.parse(stripJp));
		const noWin = rowsNoWin.map((x) => HL.hlJpNoticeOf(x, TZ_JP));
		check("日服反证：抹掉 `開催期間` ⇒ 所有行 0 条池 / 0 条活动（不出窗口、也不抛）",
			noWin.every((n) => n.pools.length === 0 && n.events.length === 0),
			JSON.stringify(noWin.map((n) => [n.pools.length, n.events.length])));
		check("日服窗口反证：缺一端（`開催期間：11月12日(木)メンテナンス後`）⇒ 不是窗口",
			HL.hlJpWindowOf("開催期間：11月12日(木)メンテナンス後", 2026, null, TZ_JP) === null);
		check("日服窗口反证：起点「メンテナンス後」但同篇没有实施时间 ⇒ startTs = null（不猜钟点）",
			(() => {
				const w = HL.hlJpWindowOf("開催期間：11月12日(木)メンテナンス後～11月26日(木)23:59まで", 2026, null, TZ_JP);
				return !!w && w.startTs === null && w.endTs === Date.UTC(2026, 10, 26, 14, 59);
			})());
		check("日服跨年反证：12-26 ~ 次年 01-09 ⇒ 终点补到次年（共用 endsNextYear）",
			(() => {
				const w = HL.hlJpWindowOf("開催期間：12月26日(金)メンテナンス後～1月9日(土)23:59まで", 2026, null, TZ_JP);
				return !!w && w.endTs === Date.UTC(2027, 0, 9, 14, 59);
			})());
		// 端到端：源站回 `{}`（结构变了）⇒ 记 down（**不是** nomatch）
		const callsEmpty = [];
		const eEmpty = engineHl(NOW_HL, callsEmpty, {
			[LIST_CN]: "{}",
			[LIST_JP]: JSON.stringify({ meta: { ok: false, err: { code: 500 } } })
		});
		const rEmpty = await eEmpty.refresh();
		const hlEmpty = rEmpty.games.hl || {};
		const jpEmpty = rEmpty.games["hl-jp"] || {};
		check("反证（端到端）：源站回 `{}` / meta.ok=false ⇒ hl 两侧 + 日服两侧都记 **down**（抓取失败 ≠ 未公布）",
			String((hlEmpty.gachaFail || {}).kind) === "down" && String((hlEmpty.eventFail || {}).kind) === "down"
			&& String((jpEmpty.gachaFail || {}).kind) === "down"
			&& String((jpEmpty.eventFail || {}).kind) === "down",
			JSON.stringify([hlEmpty.gachaFail, hlEmpty.eventFail, jpEmpty.gachaFail, jpEmpty.eventFail]));
	}

	// ───────── ⑨ 2026-11-15：公主连结·繁中服（pcr-tw）/ 雷索纳斯（reso）─────────
	// 落点：`src/client/30-game-pcr-tw.js`（厂商级，一条来源）与 `src/client/30-game-bwiki-reso.js`
	// （**2026-11-15 二次换源**：主源 = bwiki「活动日历」的 wikitext；官网首页内联 JSON 降为
	// `altSources` / `eventAltSources` 的手动备选，解析代码全留、回归照样钉住）。
	// 源站事实与口径见两个文件的文件头 ①~⑥。夹具全部真抓（2026-11-15）：
	//   · `pcr-tw-list`（**2026-11-15 19:16 重抓**：第 1 页 10 条裁到 `<article class="news_con">` + 极简外壳；
	//     旧版是 06:53 抓的——那之后源站又发了 6 条「舉辦預告」，把当期《精選轉蛋》挤到了第 2 页，
	//     旧夹具已不能代表"第 1 页不含当期"这个 bug 现场）
	//   · `pcr-tw-list-2`（第 2 页，同上裁剪；当期《精選轉蛋》4106 在这页）
	//   · `pcr-tw-list-3`（第 3 页，同上裁剪；钉住"三页都没有覆盖 now ⇒ null"的上限）
	//   · `pcr-tw-detail-4106`（裁到 `<section class="news_con">`，卡池正文）
	//   · `pcr-tw-detail-4107` / `-detail-4119` / `-detail-4120`（第 2 页同批池与第 1 页预告的正文，裁到 section）
	//   · `pcr-tw-detail-4117`（裁到 section，活动的 `■販售期間`）
	//   · `pcr-tw-detail-4115`（**整页未裁**，故意的：导航里有个 `<h2 …>熱門遊戲</h2>` 排在正文之前，
	//     钉住"只认 section 里的 h2" —— 第一次活网跑出来 event = 熱門遊戲 就是这个坑）
	//   · `reso-calendar-raw`（主源正文，原样 3,096 B；活行 8 条招募 + 两段注释里的已下架旧档期）
	//   · `reso-revision`（主源补年份：`timestamp = 2026-10-26T13:11:13Z` ⇒ 页面更新年/月 = 2026-10）
	//   · `reso-home`（备选源：官网首页**头部原文 54,918 字符** + 第 2,880,537 字符处的
	//     `var notice_json = JSON.parse("…")`：数组 100→8 条、每条 content 只留「起止时间」窗口段；
	//     ⚠️ 头部 100KB **不含** `notice_json`，服务端又忽略 Range ⇒ 拿头部解析必然抛错，见 ⑥）
	section("2026-11-15 公主连结·繁中服（pcr-tw）+ 雷索纳斯（reso，卡池主源 = bwiki 活动日历 / 活动默认置空、备选 = bwiki 活动档（停更）+ 官网内联 JSON）：真夹具逐字 + 补年份 + 反证");
	{
		const PCR = T.parsers["pcr-tw"];
		const RESO = T.parsers.reso;
		const TZ_TW = "Asia/Taipei";
		const TZ_CN2 = "Asia/Shanghai";
		const PCR_LIST = PCR.PCR_TW_LIST_URL;
		// 第 2 / 3 页地址由 `pcrTwPageUrlOf` 现算（不要手写字符串：抓取器内部也走同一个函数）
		const PCR_LIST2 = PCR.pcrTwPageUrlOf(PCR_LIST, 2);
		const PCR_LIST3 = PCR.pcrTwPageUrlOf(PCR_LIST, 3);
		const PCR_D_4106 = PCR.PCR_TW_DETAIL_BASE + "4106";
		const PCR_D_4107 = PCR.PCR_TW_DETAIL_BASE + "4107";
		const PCR_D_4115 = PCR.PCR_TW_DETAIL_BASE + "4115";
		const PCR_D_4117 = PCR.PCR_TW_DETAIL_BASE + "4117";
		const PCR_D_4119 = PCR.PCR_TW_DETAIL_BASE + "4119";
		const PCR_D_4120 = PCR.PCR_TW_DETAIL_BASE + "4120";
		const PCR_D_4121 = PCR.PCR_TW_DETAIL_BASE + "4121";
		// 2026-11-26（活网审计 B）：page2 同批第三个池（自選獎勵），原先因"每页 2 篇"整只没抓
		const PCR_D_4108 = PCR.PCR_TW_DETAIL_BASE + "4108";
		const PCR_D_4111 = PCR.PCR_TW_DETAIL_BASE + "4111";
		// 第 2 页活动的两条（4105 无窗口 / 4110 已结束）与第 3 页活动的两条（4104/4103 在期）
		const PCR_D_4105 = PCR.PCR_TW_DETAIL_BASE + "4105";
		const PCR_D_4110 = PCR.PCR_TW_DETAIL_BASE + "4110";
		const PCR_D_4104 = PCR.PCR_TW_DETAIL_BASE + "4104";
		const PCR_D_4103 = PCR.PCR_TW_DETAIL_BASE + "4103";
		// 主源 = bwiki「活动日历」：raw（正文）+ revisions（只补年份）两次请求；备选源 = 官网首页内联 JSON
		const RESO_RAW = RESO.RESO_RAW_URL;
		const RESO_REV = RESO.RESO_REV_URL;
		const RESO_REFERER = RESO.RESO_REFERER;
		const RESO_HOME = RESO.RESO_HOME;
		const RESO_ALT_FETCHER = RESO.RESO_ALT_FETCHER;
		// 2026-11-15 晚：活动侧**默认置空**，原 bwiki 活动档降为备选源（停更）
		const RESO_EVENT_ALT_FETCHER = RESO.RESO_EVENT_ALT_FETCHER;
		const ALL_IDS2 = T.SOURCES.map((x) => x.id);
		const norm = (u) => String(u).replace(/[?&]origin=\*/, "");
		const BODY2 = {
			[PCR_LIST]: FIX("pcr-tw-list"),
			[PCR_LIST2]: FIX("pcr-tw-list-2"),
			[PCR_LIST3]: FIX("pcr-tw-list-3"),
			[PCR_D_4106]: FIX("pcr-tw-detail-4106"),
			[PCR_D_4107]: FIX("pcr-tw-detail-4107"),
			[PCR_D_4117]: FIX("pcr-tw-detail-4117"),
			[PCR_D_4115]: FIX("pcr-tw-detail-4115"),
			[PCR_D_4119]: FIX("pcr-tw-detail-4119"),
			[PCR_D_4120]: FIX("pcr-tw-detail-4120"),
			[PCR_D_4121]: FIX("pcr-tw-detail-4121"),
			[PCR_D_4108]: FIX("pcr-tw-detail-4108"),
			[PCR_D_4105]: FIX("pcr-tw-detail-4105"),
			[PCR_D_4110]: FIX("pcr-tw-detail-4110"),
			[PCR_D_4104]: FIX("pcr-tw-detail-4104"),
			[PCR_D_4103]: FIX("pcr-tw-detail-4103"),
			[RESO_RAW]: FIX("reso-calendar-raw"),
			[RESO_REV]: FIX("reso-revision"),
			[RESO_HOME]: FIX("reso-home")
		};
		// 记账 transport：`sink` = 实际发出去的地址；`refs` = 每条代理请求带的 Referer
		const transport2 = (sink, refs, overrides) => ({
			async fetchRaw(u) { throw new Error("两条来源都走宿主代理（mode=proxy）：" + u); },
			async fetchViaProxy(u, opts) {
				const url = norm(u);
				if (sink) sink.push(url);
				if (refs) refs.push({ url, referer: String((opts && opts.referer) || "") });
				if (overrides && overrides[url] != null) return overrides[url];
				if (BODY2[url] != null) return BODY2[url];
				throw new Error("pcr-tw / reso 用例没有这个 URL 的夹具：" + url);
			}
		});
		const engine2 = (now, sink, refs, overrides) => createEngine({
			transport: transport2(sink, refs, overrides),
			storage: makeStore({ hidden: ALL_IDS2.filter((id) => id !== "pcr-tw" && id !== "reso"), shown: ["pcr-tw", "reso"] }),
			now: () => now,
			timer: { setTimeout, clearTimeout }
		});
		// 只开 reso 的引擎（给"换个 now 看外显"的端到端用；两侧同一条 URL ⇒ 首轮仍只有 1 次请求）
		const engineReso = (now, sink, refs, overrides) => createEngine({
			transport: transport2(sink, refs, overrides),
			storage: makeStore({ hidden: ALL_IDS2.filter((id) => id !== "reso"), shown: ["reso"] }),
			now: () => now,
			timer: { setTimeout, clearTimeout }
		});
		// 只开 pcr-tw 的引擎（请求记账只含 pcr；分页/请求预算的"钉死数字"用它，免得 reso 的 2 次混进来）
		const enginePcr = (now, sink, overrides) => createEngine({
			transport: transport2(sink, null, overrides),
			storage: makeStore({ hidden: ALL_IDS2.filter((id) => id !== "pcr-tw"), shown: ["pcr-tw"] }),
			now: () => now,
			timer: { setTimeout, clearTimeout }
		});
		// 夹具抓取那天（2026-11-15）上午：4117 的販售 16:00 才开 ⇒ 活动外显应是 4115 那条
		const NOW2 = Date.parse("2026-11-15T06:30:00+08:00");
		// 分页用例的另外三个时刻（都用同一批夹具回放，now 显式传）：
		//   · NOW_A = 11-15 凌晨：第 1 页候选全都没开/已结束 ⇒ 必须翻页（第 2 页卡池命中、第 3 页活动命中）；
		//   · NOW_HIT = 11-17 12:00：第 1 页候选（gacha 4120 / 活动 4115/4117）已开期 ⇒ 只抓 1 页；
		//   · NOW_FAR = 12-20 12:00：三页候选窗口全过（再抹掉详情区间做反证）⇒ null（nomatch）。
		const NOW_A = Date.parse("2026-11-15T02:00:00+08:00");
		const NOW_HIT = Date.parse("2026-11-17T12:00:00+08:00");
		const NOW_FAR = Date.parse("2026-12-20T12:00:00+08:00");
		// 备选源（官网内联 JSON）的"当期"：最新一条更新公告是 2025-12-23（id 290），窗口跨到
		// 2026-01-12 ⇒ 只有把 now 钉到 2025-12-25 才看得到它（主源 bwiki 在 NOW2 就有当期，见 ⑧）
		const NOW_RESO = Date.parse("2025-12-25T00:00:00+08:00");
		const errOf = (fn) => { try { fn(); return ""; } catch (e) { return String((e && e.message) || e); } };
		const throws2 = (fn) => { try { fn(); return false; } catch { return true; } };
		const errOfAsync = async (fn) => { try { await fn(); return ""; } catch (e) { return String((e && e.message) || e); } };

		// ── ① 注册 ──
		const srcPcr = srcOf("pcr-tw");
		const srcReso = srcOf("reso");
		check("pcr-tw 注册：卡池与活动**同一条**列表 URL；标签逐字「官网公告」；tz = Asia/Taipei；出厂默认展示",
			!!srcPcr && srcPcr.url === PCR_LIST && srcPcr.eventUrl === PCR_LIST
			&& srcPcr.source === "官网公告" && srcPcr.eventSource === "官网公告"
			&& srcPcr.tz === TZ_TW && srcPcr.defaultHidden === false
			&& srcPcr.name === "公主连结Re:Dive·繁中服",
			srcPcr ? JSON.stringify([srcPcr.url, srcPcr.eventUrl, srcPcr.source, srcPcr.tz, srcPcr.name]) : "缺失");
		check("reso 注册：卡池主源 = **bwiki `action=raw`**（标签逐字「Bwiki 活动日历」）；**活动侧默认置空**（eventUrl 为空串、不写 eventSource）；tz = Asia/Shanghai；出厂不展示（缺活动侧，2026-11-19 口径）",
			!!srcReso && srcReso.url === RESO_RAW && srcReso.source === "Bwiki 活动日历"
			&& srcReso.eventUrl === "" && srcReso.eventSource === void 0
			&& srcReso.tz === TZ_CN2 && srcReso.defaultHidden === true && srcReso.name === "雷索纳斯",
			srcReso ? JSON.stringify([srcReso.url, srcReso.eventUrl, srcReso.source, srcReso.eventSource, srcReso.tz]) : "缺失");
		// 备选源存在性 + 标签逐字（中文内容 ⇒ **不许**加「（内联 JSON）」这类自创括号后缀/语言后缀）
		const srcResoAlt = (srcReso && srcReso.altSources) || [];
		const srcResoEventAlt = (srcReso && srcReso.eventAltSources) || [];
		check("reso 卡池备选源 = 官网首页内联 JSON（1 条；标签逐字「官网公告（停更）」、URL = soli-reso.com、抓取器键 reso-official）",
			srcResoAlt.length === 1
			&& srcResoAlt[0].label === "官网公告（停更）" && srcResoAlt[0].url === RESO_HOME
			&& srcResoAlt[0].fetcher === RESO_ALT_FETCHER
			&& RESO.RESO_ALT_SOURCE_LABEL === "官网公告（停更）" && RESO_ALT_FETCHER === "reso-official",
			JSON.stringify([srcResoAlt, RESO.RESO_ALT_SOURCE_LABEL, RESO_ALT_FETCHER]));
		check("reso 活动备选源 **2 条**（顺序：[0] 原 bwiki 活动档「Bwiki 活动日历（停更）」/ [1] 官网「官网公告（停更）」）",
			srcResoEventAlt.length === 2
			&& srcResoEventAlt[0].label === "Bwiki 活动日历（停更）" && srcResoEventAlt[0].url === RESO_RAW
			&& srcResoEventAlt[0].fetcher === RESO_EVENT_ALT_FETCHER
			&& srcResoEventAlt[1].label === "官网公告（停更）" && srcResoEventAlt[1].url === RESO_HOME
			&& srcResoEventAlt[1].fetcher === RESO_ALT_FETCHER
			&& RESO.RESO_EVENT_ALT_SOURCE_LABEL === "Bwiki 活动日历（停更）" && RESO_EVENT_ALT_FETCHER === "reso-activity-stopped",
			JSON.stringify([srcResoEventAlt, RESO.RESO_EVENT_ALT_SOURCE_LABEL, RESO_EVENT_ALT_FETCHER]));
		check("reso 卡池侧的备选源**没被这次改动动过**（仍只有官网内联 JSON；不含「Bwiki 活动日历（停更）」）",
			srcResoAlt.length === 1
			&& srcResoAlt.every((a) => a.fetcher !== RESO_EVENT_ALT_FETCHER && a.label !== "Bwiki 活动日历（停更）"),
			JSON.stringify(srcResoAlt));
		check("两条都有配色（面板「颜色 = 游戏」）、不同色、id 全局唯一",
			!!srcPcr && !!srcReso && /^#[0-9A-F]{6}$/i.test(String(srcPcr.color))
			&& /^#[0-9A-F]{6}$/i.test(String(srcReso.color)) && srcPcr.color !== srcReso.color
			&& new Set(ALL_IDS2).size === ALL_IDS2.length,
			JSON.stringify([srcPcr && srcPcr.color, srcReso && srcReso.color]));
		check("reso 常量：主源 URL/Referer 都是 wiki.biligame.com；备选源 URL/Referer 都是 soli-reso.com；备选 24h 缓存",
			RESO_RAW.indexOf("https://wiki.biligame.com/resonance/index.php?title=") === 0
			&& RESO_RAW.indexOf("action=raw") > 0 && RESO_REFERER === "https://wiki.biligame.com/"
			&& RESO_REV.indexOf("prop=revisions") > 0 && RESO.RESO_SOURCE_LABEL === "Bwiki 活动日历"
			&& RESO_HOME === "https://soli-reso.com/" && RESO.RESO_HOME_REFERER === "https://soli-reso.com/"
			&& RESO.RESO_HOME_CACHE_TTL_MS >= 24 * 60 * 60 * 1000,
			JSON.stringify([RESO_RAW, RESO_REFERER, RESO_REV, RESO_HOME, RESO.RESO_HOME_CACHE_TTL_MS]));

		// ── ② pcr-tw：列表（类别只认标题前缀，不认 `ac0X`；三页夹具都是真抓原文）──
		const pcrRows = PCR.pcrTwListOf(BODY2[PCR_LIST]);
		check("pcr 第 1 页列表：10 条（当前线上现场），按日期倒序、同日按 id 倒序",
			pcrRows.length === 10 && pcrRows.map((x) => x.id).join(",") === "4123,4122,4121,4120,4119,4118,4117,4116,4115,4125",
			JSON.stringify(pcrRows.map((x) => x.id)));
		check("pcr 列表：`kind` 只按标题前缀分（`【轉蛋】`=4121 是 gacha，`活動` span 的 `ac0X` 类名不作数）",
			pcrRows.find((x) => x.id === "4121").kind === "gacha"
			&& pcrRows.find((x) => x.id === "4121").type === "活動"
			&& pcrRows.find((x) => x.id === "4115").kind === "event"
			&& pcrRows.find((x) => x.id === "4116").kind === "other"
			&& pcrRows.find((x) => x.id === "4125").kind === "other",
			JSON.stringify(pcrRows.map((x) => [x.id, x.type, x.kind])));
		check("pcr 列表日期 `2026.11.14` → Asia/Taipei 当日 00:00（= UTC 前一天 16:00）",
			pcrRows.find((x) => x.id === "4117").dateTs === Date.UTC(2026, 10, 13, 16, 0),
			String(pcrRows.find((x) => x.id === "4117").dateTs));
		// 第 2 / 3 页：同样是真抓（当期《精選轉蛋》4106 就在第 2 页）
		const pcrRows2 = PCR.pcrTwListOf(BODY2[PCR_LIST2]);
		const pcrRows3 = PCR.pcrTwListOf(BODY2[PCR_LIST3]);
		check("pcr 第 2 页列表：10 条（4106《精選轉蛋》/4107/4108 三条 gacha 都在 11-03 这天）",
			pcrRows2.length === 10 && pcrRows2.map((x) => x.id).join(",") === "4111,4114,4113,4112,4110,4109,4108,4107,4106,4105"
			&& pcrRows2.find((x) => x.id === "4106").kind === "gacha"
			&& pcrRows2.find((x) => x.id === "4106").title.indexOf("《精選轉蛋》") > 0,
			JSON.stringify(pcrRows2.map((x) => x.id)));
		check("pcr 第 3 页列表：10 条（11-03 那批更早的活动/卡池）",
			pcrRows3.length === 10 && pcrRows3.map((x) => x.id).join(",") === "4104,4103,4102,4101,4100,4099,4098,4097,4096,4095",
			JSON.stringify(pcrRows3.map((x) => x.id)));
		// 候选排序（文件头 ③ 的核心）：页内按 (公告日期升序, 站点原序) 排序；
		//   ✅ 2026-11-26（活网审计 B）起**卡池侧上限 = 一整页（10）**（同批 3 个池都在同一天连发，
		//      固定 2 篇会把 4121 / 4119 整只挤掉）；活动侧仍是 2 篇/页。
		//   · 第 1 页 gacha 全是 11-15 的「舉辦預告」（4119/4120/4121）⇒ 候选 3 条（按站点原序）；
		//   · 第 2 页 gacha 同在 11-03，站点原序 = 4106,4107,4108 ⇒ 候选 3 条（正好是当期本命池 + 同批两池）；
		//   · 第 1 页活动按日期升序 = 4115（11-13）、4117（11-14）在前，压过 11-15 新发的 4118/4123。
		check("pcr 候选排序：第 1 页 gacha = 4119,4120,4121（同批 3 池全取）；活动 = 4115,4117（按日期从早到晚）",
			PCR.pcrTwCandidatesOf(pcrRows, "gacha").map((x) => x.id).join(",") === "4119,4120,4121"
			&& PCR.pcrTwCandidatesOf(pcrRows, "event").map((x) => x.id).join(",") === "4115,4117",
			JSON.stringify([PCR.pcrTwCandidatesOf(pcrRows, "gacha").map((x) => x.id), PCR.pcrTwCandidatesOf(pcrRows, "event").map((x) => x.id)]));
		check("pcr 候选排序：第 2 页 gacha = 4106,4107,4108（同日按站点原序，主池公告 4106 排第一）",
			PCR.pcrTwCandidatesOf(pcrRows2, "gacha").map((x) => x.id).join(",") === "4106,4107,4108",
			JSON.stringify(PCR.pcrTwCandidatesOf(pcrRows2, "gacha").map((x) => x.id)));
		check("pcr 页地址：page 1 **原样返回**注册地址（不发新 URL）；page 2/3 = `?page=N`",
			PCR.pcrTwPageUrlOf(PCR_LIST, 1) === PCR_LIST
			&& PCR.pcrTwPageUrlOf(PCR_LIST, 2) === "https://www.princessconnect.so-net.tw/news?page=2"
			&& PCR.pcrTwPageUrlOf(PCR_LIST, 3) === "https://www.princessconnect.so-net.tw/news?page=3"
			&& PCR.PCR_TW_MAX_LIST_PAGES === 3,
			JSON.stringify([PCR.pcrTwPageUrlOf(PCR_LIST, 1), PCR.pcrTwPageUrlOf(PCR_LIST, 2), PCR.PCR_TW_MAX_LIST_PAGES]));

		// ── ③ pcr-tw：卡池详情（逐字）──
		const d4106 = PCR.pcrTwDetailOf(BODY2[PCR_D_4106], TZ_TW);
		check("pcr 详情 4106：窗口 1 条，名字取 `■精選轉蛋舉辦期間` 去尾缀 ⇒ 「精選轉蛋」",
			d4106.windows.length === 1 && d4106.windows[0].label === "精選轉蛋",
			JSON.stringify(d4106.windows.map((x) => x.label)));
		check("pcr 详情 4106：起止 = 2026-11-04 16:00 ~ 11-16 15:59 +08（UTC 手算 08:00 / 07:59）",
			d4106.windows[0].startTs === Date.UTC(2026, 10, 4, 8, 0)
			&& d4106.windows[0].endTs === Date.UTC(2026, 10, 16, 7, 59),
			JSON.stringify([d4106.windows[0].startTs, d4106.windows[0].endTs]));
		check("pcr 详情 4106：raw 保留源站原文、display 是补全后的可读文本（两份文本不混）",
			d4106.windows[0].raw === "2026/11/04 16:00 ~ 2026/11/16 15:59"
			&& d4106.windows[0].display === "11-04 16:00 ~ 11-16 15:59",
			JSON.stringify([d4106.windows[0].raw, d4106.windows[0].display]));
		const p4106 = PCR.pcrTwPoolItemsOf(d4106);
		check("pcr 卡池条目事实：banner「精選轉蛋」+ 角色「露易絲瑪莉（夏日）」（引号里的角色名取全名）",
			p4106.length === 1 && p4106[0].banner === "精選轉蛋" && p4106[0].roles === "露易絲瑪莉（夏日）",
			JSON.stringify(p4106.map((x) => [x.banner, x.roles])));
		// ── ③′ 2026-11-26（活网审计 B）：源站漏冒号的四位时刻 `1600` 必须能解出来 ──
		// 真夹具 pcr-tw-detail-4119（2026-11-15 抓）正文原样写着
		// `2026/11/16 1600 ～ 2026/12/01 15:59` —— 旧正则要求 `[:：]` ⇒ 整行被丢 ⇒ 主池（精選轉蛋）
		// 从"当期 3 池"里整只消失，只剩付费必中池。
		const d4119Live = PCR.pcrTwDetailOf(BODY2[PCR_D_4119], TZ_TW);
		check("pcr 详情 4119（源站漏冒号 `1600`）：解出 1 条窗口，名字「精選轉蛋」（旧正则 [[:：]] 全丢）",
			BODY2[PCR_D_4119].includes("2026/11/16 1600 ～ 2026/12/01 15:59")
			&& d4119Live.windows.length === 1 && d4119Live.windows[0].label === "精選轉蛋",
			JSON.stringify(d4119Live.windows.map((x) => [x.label, x.raw])));
		check("pcr 详情 4119：`1600` ⇒ 16:00（+08 ⇒ UTC 08:00），结束 12-01 15:59（UTC 07:59）",
			d4119Live.windows[0].startTs === Date.UTC(2026, 10, 16, 8, 0)
			&& d4119Live.windows[0].endTs === Date.UTC(2026, 11, 1, 7, 59),
			JSON.stringify([d4119Live.windows[0].startTs, d4119Live.windows[0].endTs]));
		check("pcr 详情 4119：raw 把漏冒号的 `1600` 归一成 `16:00`（源站日期写法保留、不混入 display）",
			d4119Live.windows[0].raw === "2026/11/16 16:00 ~ 2026/12/01 15:59"
			&& d4119Live.windows[0].display === "11-16 16:00 ~ 12-01 15:59",
			JSON.stringify([d4119Live.windows[0].raw, d4119Live.windows[0].display]));
		check("pcr 卡池条目事实（4119 主池）：banner「精選轉蛋」+ 角色「克蕾琪塔（夏日）」",
			PCR.pcrTwPoolItemsOf(d4119Live).length === 1
			&& PCR.pcrTwPoolItemsOf(d4119Live)[0].banner === "精選轉蛋"
			&& PCR.pcrTwPoolItemsOf(d4119Live)[0].roles === "克蕾琪塔（夏日）",
			JSON.stringify(PCR.pcrTwPoolItemsOf(d4119Live).map((x) => [x.banner, x.roles])));
		// 四位时刻的边界形态（合成用例，只测解析器边界；真夹具只有 `1600` 这一种）：
		//   `0959` ⇒ 09:59（不能拆成 0 + 959）；带冒号的 `09:59` 两种写法必须等价；
		//   非法四位（`160` / `2960`）不许硬造成 1:60 / 29:60。
		const winOfLine = (line) => PCR.pcrTwDetailOf(
			`<section class="news_con"><h2>t</h2><div class="news-body"><p>${line}</p></div></section>`, TZ_TW
		).windows;
		check("pcr 四位时刻 0959 ⇒ 09:59（与冒号写法 09:59 等价，UTC 01:59）",
			winOfLine("2026/11/16 0959 ～ 2026/12/01 15:59").length === 1
			&& winOfLine("2026/11/16 0959 ～ 2026/12/01 15:59")[0].startTs === Date.UTC(2026, 10, 16, 1, 59)
			&& winOfLine("2026/11/16 09:59 ～ 2026/12/01 15:59")[0].startTs === Date.UTC(2026, 10, 16, 1, 59),
			JSON.stringify(winOfLine("2026/11/16 0959 ～ 2026/12/01 15:59")));
		check("pcr 非法四位时刻（`160` / `2960`）不许硬造窗口（丢行，不抛）",
			winOfLine("2026/11/16 160 ～ 2026/12/01 15:59").length === 0
			&& winOfLine("2026/11/16 2960 ～ 2026/12/01 15:59").length === 0,
			JSON.stringify([winOfLine("2026/11/16 160 ～ 2026/12/01 15:59").length, winOfLine("2026/11/16 2960 ～ 2026/12/01 15:59").length]));
		check("pcr 页头陷阱：整页（未裁）里有 `<h2 …>熱門遊戲</h2>` 排在正文之前 ⇒ 只认 section 里的 h2",
			BODY2[PCR_D_4115].indexOf("熱門遊戲") > 0
			&& PCR.pcrTwDetailOf(BODY2[PCR_D_4115], TZ_TW).title.indexOf("熱門遊戲") < 0,
			JSON.stringify(PCR.pcrTwDetailOf(BODY2[PCR_D_4115], TZ_TW).title.slice(0, 40)));

		// ── ④ pcr-tw：活动详情（`■活動期間` / `■販售期間` 两个锚点都是通用词 ⇒ 名字退回标题派生）──
		const d4115 = PCR.pcrTwDetailOf(BODY2[PCR_D_4115], TZ_TW);
		const d4117 = PCR.pcrTwDetailOf(BODY2[PCR_D_4117], TZ_TW);
		check("pcr 详情 4115：`■活動期間` 是通用词 ⇒ label 留空，活动名走标题派生",
			d4115.windows.length === 1 && d4115.windows[0].label === "",
			JSON.stringify([d4115.windows.length, d4115.windows[0] && d4115.windows[0].label]));
		check("pcr 活动名：剥 `【活動】` + 尾巴（`舉辦預告` / `期間限定方式販售預告`），整名带引号就留里面",
			PCR.pcrTwTitleNameOf(d4115.title) === "「NORMAL」裝備道具、星素掉落量3倍・瑪那掉落量2倍"
			&& PCR.pcrTwTitleNameOf(d4117.title) === "官方 WebStore限定 每月主題禮包「究極鍊成」"
			&& PCR.pcrTwTitleNameOf("【活動】「艾爾皮斯討魔戰線」舉辦預告！") === "艾爾皮斯討魔戰線",
			JSON.stringify([PCR.pcrTwTitleNameOf(d4115.title), PCR.pcrTwTitleNameOf(d4117.title)]));
		check("pcr 详情 4117：`■販售期間` 的窗口照样解出来（2026-11-15 16:00 ~ 12-15 23:59 +08）",
			d4117.windows.length === 1
			&& d4117.windows[0].startTs === Date.UTC(2026, 10, 15, 8, 0)
			&& d4117.windows[0].endTs === Date.UTC(2026, 11, 15, 15, 59),
			JSON.stringify(d4117.windows));

		// ── ⑤ pcr-tw：端到端 + 请求预算（按页前进：page 1 miss → page 2；reso 主源 raw + revisions = 2 次/轮）──
		PCR.pcrTwResetCache();
		RESO.resoResetCache();
		const calls2 = [];
		const refs2 = [];
		const e2 = engine2(NOW2, calls2, refs2);
		const r2 = await e2.refresh();
		const recPcr = r2.games["pcr-tw"] || {};
		const recReso = r2.games.reso || {};
		// 第 1 轮 = 12 次：pcr 列表 page1 + page2（各 1；两侧共用）+ 详情 8（page1 卡池 3 = 4119/4120/4121、
		// page1 活动 2 = 4115/4117、page2 卡池 3 = 4106/4107/4108）+ reso raw + revisions。
		// ⚠️ 2026-11-26（活网审计 B）：卡池侧每页「全部【轉蛋】」⇒ 比改造前多抓 4121 / 4108 两篇。
		check("首轮请求 = 12 次（pcr 列表 2 + 详情 8；reso 主源 raw 1 + revisions 1；page3 一次都不抓）",
			calls2.length === 12
			&& calls2.filter((u) => u === PCR_LIST).length === 1
			&& calls2.filter((u) => u === PCR_LIST2).length === 1
			&& calls2.filter((u) => u === PCR_LIST3).length === 0
			&& calls2.filter((u) => u === PCR_D_4119).length === 1
			&& calls2.filter((u) => u === PCR_D_4120).length === 1
			&& calls2.filter((u) => u === PCR_D_4121).length === 1
			&& calls2.filter((u) => u === PCR_D_4115).length === 1
			&& calls2.filter((u) => u === PCR_D_4117).length === 1
			&& calls2.filter((u) => u === PCR_D_4106).length === 1
			&& calls2.filter((u) => u === PCR_D_4107).length === 1
			&& calls2.filter((u) => u === PCR_D_4108).length === 1
			&& calls2.filter((u) => u === RESO_RAW).length === 1
			&& calls2.filter((u) => u === RESO_REV).length === 1
			&& calls2.indexOf(PCR_D_4111) < 0,
			"requests=" + calls2.length + " " + JSON.stringify(calls2));
		check("默认源下**备选源一次都不抓**（官网首页 soli-reso.com 不在请求里 —— altSources 只在用户选中时才抓）",
			calls2.indexOf(RESO_HOME) < 0, JSON.stringify(calls2));
		check("pcr 卡池外显 = 精選轉蛋 / 露易絲瑪莉（夏日）/ 11-04 16:00 ~ 11-16 15:59（公告在第 2 页，翻页命中）",
			recPcr.banner === "精選轉蛋" && recPcr.roles === "露易絲瑪莉（夏日）"
			&& recPcr.bannerDates === "11-04 16:00 ~ 11-16 15:59"
			&& recPcr.bannerDatesRaw === "2026/11/04 16:00 ~ 2026/11/16 15:59" && recPcr.gachaFail === null,
			JSON.stringify([recPcr.banner, recPcr.roles, recPcr.bannerDates, recPcr.bannerDatesRaw]));
		check("pcr 活动外显 = 「NORMAL」裝備道具… / 11-15 05:00 ~ 11-21 04:59（第 1 页的 4115：页内按日期从早到晚取候选才拿到）",
			recPcr.event === "「NORMAL」裝備道具、星素掉落量3倍・瑪那掉落量2倍"
			&& recPcr.eventDates === "11-15 05:00 ~ 11-21 04:59" && recPcr.eventFail === null,
			JSON.stringify([recPcr.event, recPcr.eventDates, recPcr.eventFail]));
		check("pcr events[] 只有 1 条（4117 的窗口 16:00 才开，未覆盖 now ⇒ 如实不进数组）",
			Array.isArray(recPcr.events) && recPcr.events.length === 1
			&& recPcr.events[0].startTs === Date.UTC(2026, 10, 14, 21, 0)
			&& recPcr.events[0].endTs === Date.UTC(2026, 10, 20, 20, 59),
			JSON.stringify((recPcr.events || []).map((x) => [x.title, x.startTs, x.endTs])));
		check("pcr gacha[] 3 条（精選轉蛋 + 第10次… + 自選獎勵，同批同窗口全在；三行悬停按「名称 ⏎ 档期」折叠）",
			Array.isArray(recPcr.gacha) && recPcr.gacha.length === 3
			&& recPcr.gacha[0].title === "精選轉蛋"
			&& recPcr.gacha[1].title === "第10次精選角色出現率3倍轉蛋"
			&& recPcr.gacha[2].title === "自選 角色精選 獎勵轉蛋"
			&& recPcr.bannerHover === "精選轉蛋：露易絲瑪莉（夏日）\n第10次精選角色出現率3倍轉蛋\n自選 角色精選 獎勵轉蛋\n11-04 16:00 ~ 11-16 15:59",
			JSON.stringify([(recPcr.gacha || []).map((x) => x.title), recPcr.bannerHover]));
		if (recPcr.bannerHover) assertHoverConvention("pcr 卡池", recPcr.bannerHover, { requireSet: true });
		// NOW2（夹具抓取时刻 2026-11-15）下，卡池主源 bwiki 的当期 = 蓝鹊儿 / 朱月（见文件头 ⑥）
		check("reso 主源在夹具抓取时刻（2026-11-15）就有当期：卡池 = 结束最早的 特设招募 / 蓝鹊儿 / 10-26 00:00 ~ 11-16 23:59",
			recReso.banner === "特设招募" && recReso.roles === "蓝鹊儿"
			&& recReso.bannerDates === "10-26 00:00 ~ 11-16 23:59"
			&& recReso.bannerDatesRaw === "10.26 ~ 11.16" && recReso.gachaFail === null
			&& recReso.event === "" && recReso.eventFail === null,
			JSON.stringify([recReso.banner, recReso.roles, recReso.bannerDates, recReso.bannerDatesRaw, recReso.eventFail]));
		check("reso 活动侧**默认不抓**（未配置）：活动外显空、eventFail = null（既不冒充未公布、也不报失败）",
			recReso.event === "" && recReso.eventFail === null
			&& (!Array.isArray(recReso.events) || recReso.events.length === 0),
			JSON.stringify([recReso.event, recReso.eventFail, recReso.events]));

		// 2026-11-15 晚：活动侧切到备选源「Bwiki 活动日历（停更）」⇒ 才抓那一页（与卡池侧同 URL ⇒ 轮内共享）
		RESO.resoResetCache();
		const storeEventAlt = makeStore({ hidden: ALL_IDS2.filter((id) => id !== "reso"), shown: ["reso"] });
		await storeEventAlt.set("customEventUrls", JSON.stringify({ reso: RESO_RAW }));
		const callsEventAlt = [];
		const eEventAlt = createEngine({
			transport: transport2(callsEventAlt, null, null),
			storage: storeEventAlt, now: () => NOW2, timer: { setTimeout, clearTimeout }
		});
		const recEventAlt = (await eEventAlt.refresh()).games.reso || {};
		check("reso 活动切到备选源「Bwiki 活动日历（停更）」：请求仍 **2 次**（与卡池侧同一条 URL ⇒ raw + revisions 轮内共享）",
			callsEventAlt.length === 2 && callsEventAlt.filter((u) => u === RESO_RAW).length === 1
			&& callsEventAlt.filter((u) => u === RESO_REV).length === 1,
			"requests=" + callsEventAlt.length + " " + JSON.stringify(callsEventAlt));
		check("reso 活动备选源如实 nomatch（该页当期 0 行活动 ⇒ 不是失败；卡池侧照常）",
			String((recEventAlt.eventFail || {}).kind) === "nomatch" && recEventAlt.event === ""
			&& recEventAlt.banner === "特设招募" && recEventAlt.gachaFail === null,
			JSON.stringify([recEventAlt.event, recEventAlt.eventFail, recEventAlt.banner, recEventAlt.gachaFail]));

		// 稳态：pcr 详情进 24h 缓存；**列表按页缓存只在轮内有效** ⇒ 第 2 轮仍要取 page1+page2
		//（这一轮 page2 是必需的：page1 依旧 miss）；reso 主源没有 24h 数据缓存 ⇒ 每轮 raw + revisions 2 次
		calls2.length = 0;
		const r2b = await e2.refresh();
		check("稳态第 2 轮 = 4 次（pcr 列表 page1 + page2 各 1；6 篇详情全走 24h 缓存；reso 2 次）",
			calls2.length === 4 && calls2.filter((u) => u === PCR_LIST).length === 1
			&& calls2.filter((u) => u === PCR_LIST2).length === 1
			&& calls2.filter((u) => u.indexOf("/news/newsDetail/") >= 0).length === 0
			&& calls2.filter((u) => u === RESO_RAW).length === 1
			&& calls2.filter((u) => u === RESO_REV).length === 1
			&& (r2b.games["pcr-tw"] || {}).banner === recPcr.banner,
			"requests=" + calls2.length + " " + JSON.stringify(calls2));
		check("两条来源的每个代理请求都带了 Referer（pcr 带官网首页；reso 主源带 https://wiki.biligame.com/）",
			refs2.length > 0 && refs2.every((x) => x.referer !== "")
			&& refs2.filter((x) => x.url.indexOf("wiki.biligame.com") >= 0).every((x) => x.referer === "https://wiki.biligame.com/")
			&& refs2.filter((x) => x.url.indexOf("princessconnect") >= 0).every((x) => x.referer === "https://www.princessconnect.so-net.tw/"),
			JSON.stringify(refs2.slice(0, 3)));

		// ── ⑤′ pcr-tw：按页前进的四种形态（page1 单独 / 翻到 page2 / 翻到 page3 / 三页全 miss）──
		// ① page1 单独（maxPages = 1）：11-15 凌晨第 1 页的候选全都没开/已结束 ⇒ 两侧都空（nomatch 的来源）。
		//    轮外直调不走轮内列表缓存 ⇒ 两侧各取一次第 1 页（这正说明"每个请求都记"）；详情按 id 缓存共用。
		PCR.pcrTwResetCache();
		const calls1Page = [];
		// 直调 T.parsers 的抓取器 ⇒ 走 `T.setCoreEnv`（createEngine 注入的是 packages/core 那份 env，不到这里）
		T.setCoreEnv({ transport: transport2(calls1Page, null, null), timer: { setTimeout, clearTimeout } });
		const itPools1 = await PCR.pcrTwItemsOf(PCR_LIST, null, TZ_TW, NOW_A, "pools", 1);
		const itEvents1 = await PCR.pcrTwItemsOf(PCR_LIST, null, TZ_TW, NOW_A, "events", 1);
		check("pcr 第 1 页单独（maxPages=1，NOW=11-15 02:00）⇒ 卡池/活动都解不出覆盖 now 的窗口（0 条）",
			itPools1.length === 0 && itEvents1.length === 0
			&& calls1Page.filter((u) => u === PCR_LIST).length === 2
			&& calls1Page.filter((u) => u === PCR_LIST2).length === 0
			&& calls1Page.filter((u) => u.indexOf("/news/newsDetail/") >= 0).length === 5,
			"items=" + JSON.stringify([itPools1.length, itEvents1.length]) + " requests=" + JSON.stringify(calls1Page));
		PCR.pcrTwResetCache();
		// ② page1 miss ⇒ 翻到 page2（卡池命中《精選轉蛋》）；活动还要再翻到 page3（第 1/2 页候选都过档）。
		//    ⚠️ 两侧共用同一页的列表请求 ⇒ page1/2/3 各只请求 1 次（两侧都翻页也只算一次）。
		const callsWalk = [];
		const eWalk = enginePcr(NOW_A, callsWalk);
		const rWalk = await eWalk.refresh();
		const gWalk = rWalk.games["pcr-tw"] || {};
		check("pcr 翻页（NOW=11-15 02:00）：卡池在第 2 页命中 精選轉蛋 / 露易絲瑪莉（夏日）/ 11-04 16:00 ~ 11-16 15:59",
			gWalk.banner === "精選轉蛋" && gWalk.roles === "露易絲瑪莉（夏日）"
			&& gWalk.bannerDates === "11-04 16:00 ~ 11-16 15:59" && gWalk.gachaFail === null,
			JSON.stringify([gWalk.banner, gWalk.roles, gWalk.bannerDates, gWalk.gachaFail]));
		check("pcr 翻页（NOW=11-15 02:00）：活动在第 3 页命中 挑戰冒險 / 11-01 16:00 ~ 12-01 15:59（事件档位优先于礼包）",
			gWalk.event === "挑戰冒險"
			&& gWalk.eventDates === "11-01 16:00 ~ 12-01 15:59" && gWalk.eventFail === null,
			JSON.stringify([gWalk.event, gWalk.eventDates, gWalk.eventFail]));
		check("pcr 翻页请求 = 15 次（列表 page1/2/3 各 1 **两侧共用** + 详情 12：卡池 4119/4120/4121/4106/4107/4108 + 活动 4115/4117/4105/4110/4104/4103 各 1）",
			callsWalk.length === 15
			&& callsWalk.filter((u) => u === PCR_LIST).length === 1
			&& callsWalk.filter((u) => u === PCR_LIST2).length === 1
			&& callsWalk.filter((u) => u === PCR_LIST3).length === 1
			&& [PCR_D_4119, PCR_D_4120, PCR_D_4121, PCR_D_4106, PCR_D_4107, PCR_D_4108, PCR_D_4115, PCR_D_4117, PCR_D_4105, PCR_D_4110, PCR_D_4104, PCR_D_4103]
				.every((u) => callsWalk.filter((x) => x === u).length === 1),
			"requests=" + callsWalk.length + " " + JSON.stringify(callsWalk));
		PCR.pcrTwResetCache();
		// ③ page1 就能出 ⇒ 仍只 1 次列表请求（历史行为保持；NOW=11-17 12:00 时 page1 候选 4119/4120/4121/4115/4117 都已开期）
		const callsHit = [];
		const eHit = enginePcr(NOW_HIT, callsHit);
		const rHit = await eHit.refresh();
		const gHit = rHit.games["pcr-tw"] || {};
		check("pcr 第 1 页就能出（NOW=11-17 12:00）⇒ 列表只请求 1 次、详情 5 篇（翻页行为不拖累稳态）",
			callsHit.length === 6
			&& callsHit.filter((u) => u === PCR_LIST).length === 1
			&& callsHit.filter((u) => u === PCR_LIST2).length === 0
			&& callsHit.filter((u) => u === PCR_LIST3).length === 0
			&& [PCR_D_4119, PCR_D_4120, PCR_D_4121, PCR_D_4115, PCR_D_4117].every((u) => callsHit.filter((x) => x === u).length === 1),
			"requests=" + callsHit.length + " " + JSON.stringify(callsHit));
		// ⚠️ 2026-11-26（活网审计 B）**修的就是这一条**：改造前 4119 的 `1600` 解析失败 + 每页只取 2 篇
		// ⇒ 外显落到付费必中池（附贈大師碎片 ★3必中白金）。修好后 4119 是主池（结束时刻同批并列时取站点原序第一）。
		check("pcr 第 1 页命中（NOW=11-17 12:00）：卡池 = **精選轉蛋 / 克蕾琪塔（夏日）**（主池，不再是付费必中池）/ 11-16 16:00 ~ 12-01 15:59；活动 = NORMAL",
			gHit.banner === "精選轉蛋" && gHit.roles === "克蕾琪塔（夏日）" && gHit.bannerDates === "11-16 16:00 ~ 12-01 15:59"
			&& gHit.event === "「NORMAL」裝備道具、星素掉落量3倍・瑪那掉落量2倍"
			&& gHit.eventDates === "11-15 05:00 ~ 11-21 04:59" && gHit.gachaFail === null && gHit.eventFail === null,
			JSON.stringify([gHit.banner, gHit.roles, gHit.bannerDates, gHit.event, gHit.eventDates]));
		check("pcr 第 1 页命中（NOW=11-17 12:00）：同批 3 池全在数组里（精選轉蛋 / ★3必中白金 / 自選獎勵）",
			Array.isArray(gHit.gacha) && gHit.gacha.length === 3
			&& gHit.gacha.map((x) => x.title).join("|") === "精選轉蛋|附贈大師碎片的★3必中白金轉蛋|自選 角色精選 獎勵轉蛋",
			JSON.stringify([(gHit.gacha || []).map((x) => x.title)]));
		PCR.pcrTwResetCache();
		// ④ 反证：抹掉**所有候选**的整行区间 ⇒ 每页都"解析成功但没有覆盖 now 的窗口" ⇒ 走到第 3 页仍无线索
		//    ⇒ 两侧如实 null（nomatch，**不抛**；与"列表结构变了 ⇒ 抛"区分开）。
		//    候选详情：page1 卡池 4119/4120/4121 + 活动 4115/4117；page2 卡池 4106/4107/4108 + 活动 4105/4110；
		//              page3 卡池 4101/4100 + 活动 4104/4103（卡池侧每页全取，活动侧仍 2 篇）。
		const noRangeHtml = BODY2[PCR_D_4106].replace(/～/g, "至");
		const noRangeOverrides = {};
		for (const id of ["4119", "4120", "4121", "4115", "4117", "4106", "4107", "4108", "4105", "4110", "4101", "4100", "4104", "4103"]) {
			noRangeOverrides[PCR.PCR_TW_DETAIL_BASE + id] = noRangeHtml;
		}
		const callsFar = [];
		const eFar = enginePcr(NOW_FAR, callsFar, noRangeOverrides);
		const rFar = await eFar.refresh();
		const gFar = rFar.games["pcr-tw"] || {};
		check("pcr 三页都没有覆盖 now 的窗口 ⇒ 卡池/活动都如实 nomatch（不抛、不硬凑过期档期），且翻页上限 = 3 页",
			gFar.banner === "" && String((gFar.gachaFail || {}).kind) === "nomatch"
			&& gFar.event === "" && String((gFar.eventFail || {}).kind) === "nomatch"
			&& callsFar.filter((u) => u === PCR_LIST).length === 1
			&& callsFar.filter((u) => u === PCR_LIST2).length === 1
			&& callsFar.filter((u) => u === PCR_LIST3).length === 1
			&& callsFar.filter((u) => u.indexOf("/news/newsDetail/") >= 0).length === 14,
			"requests=" + callsFar.length + " " + JSON.stringify([gFar.banner, gFar.gachaFail, gFar.event, gFar.eventFail]));
		PCR.pcrTwResetCache();
		// ⑤ 失败语义不变：翻到的页结构变了 ⇒ 抛（down），不是 nomatch
		//    （⚠️ 失败的那次列表 promise 按既有约定会被清掉 ⇒ 两侧各自再试一次；这里只钉"都记 down"）
		PCR.pcrTwResetCache();
		const callsBadList = [];
		const rBadList = await enginePcr(NOW_A, callsBadList, { [PCR_LIST2]: "<html><body>改版页</body></html>" }).refresh();
		const gBadList = rBadList.games["pcr-tw"] || {};
		check("pcr 反证：第 2 页列表结构变了（没有 article）⇒ 两侧记 **down**（不是 nomatch），且只取 page1/2 不越到 page3",
			gBadList.banner === "" && String((gBadList.gachaFail || {}).kind) === "down"
			&& gBadList.event === "" && String((gBadList.eventFail || {}).kind) === "down"
			&& callsBadList.filter((u) => u === PCR_LIST).length === 1
			&& callsBadList.filter((u) => u === PCR_LIST2).length >= 1
			&& callsBadList.filter((u) => u === PCR_LIST3).length === 0,
			JSON.stringify([gBadList.gachaFail, gBadList.eventFail]) + " requests=" + JSON.stringify(callsBadList));
		// ⑥ 失败语义不变：第 2 页卡池 3 篇候选详情全失败 ⇒ 抛（down）；活动侧第 3 页还能出（单侧失败隔离）
		PCR.pcrTwResetCache();
		const callsBadDto = [];
		const rBadDto = await enginePcr(NOW_A, callsBadDto, { [PCR_D_4106]: "{}", [PCR_D_4107]: "{}", [PCR_D_4108]: "{}" }).refresh();
		const gBadDto = rBadDto.games["pcr-tw"] || {};
		check("pcr 反证：第 2 页 3 篇卡池候选详情都结构变了（`{}`）⇒ 卡池记 **down**；活动侧第 3 页正常照样出",
			gBadDto.banner === "" && String((gBadDto.gachaFail || {}).kind) === "down"
			&& gBadDto.event === "挑戰冒險" && gBadDto.eventFail === null,
			JSON.stringify([gBadDto.banner, gBadDto.gachaFail, gBadDto.event, gBadDto.eventFail]));
		PCR.pcrTwResetCache();

		// ── ⑤″ pcr-tw：2026-11-26 活网审计 B 现场回放（真夹具；当期 3 池在 page 2）──────────────
		// 夹具全部真抓（`pcr-tw-list-20261126` / `-list-2-20261126` / `pcr-tw-detail-4121`
		// / `pcr-tw-detail-4108`；4119 / 4120 沿用 11-15 那份真抓——4119 正文里本来就写着 `1600`）。
		// 现场：page1 **一条【轉蛋】都没有**（全是活动/系统公告）⇒ 必须翻到 page2；page2 同批 3 池：
		//   4119《精選轉蛋》克蕾琪塔（夏日）/ 4120 ★3必中白金 / 4121 自選獎勵，均 11/16 16:00 ~ 12/01 15:59。
		// 修前：4119 的 `1600` 解析失败 + 每页只取 2 篇 ⇒ 外显只剩付费必中池（本轮的 bug 现场）。
		const metaOfFix = (dir) => JSON.parse(fixtureBodyText(dir + "/response.txt.meta.json"));
		const NOW_LIVE = Date.parse(metaOfFix("pcr-tw-list-20261126").capturedAt);
		const LIVE_PAGE1 = fixtureBodyText("pcr-tw-list-20261126/response.txt");
		const LIVE_PAGE2 = fixtureBodyText("pcr-tw-list-2-20261126/response.txt");
		const liveOverrides = {
			[PCR_LIST]: LIVE_PAGE1,
			[PCR_LIST2]: LIVE_PAGE2,
			[PCR_D_4119]: fixtureBodyText("pcr-tw-detail-4119/response.txt"),
			[PCR_D_4120]: fixtureBodyText("pcr-tw-detail-4120/response.txt"),
			[PCR_D_4121]: fixtureBodyText("pcr-tw-detail-4121/response.txt")
		};
		check("pcr 活网夹具可溯源（2026-11-26 抓）：URL 对得上，page1 确实没有【轉蛋】",
			metaOfFix("pcr-tw-list-20261126").url === PCR_LIST
			&& metaOfFix("pcr-tw-list-2-20261126").url === PCR_LIST2
			&& metaOfFix("pcr-tw-detail-4121").url === PCR_D_4121
			&& PCR.pcrTwCandidatesOf(PCR.pcrTwListOf(LIVE_PAGE1), "gacha").length === 0,
			JSON.stringify([metaOfFix("pcr-tw-list-20261126").url, PCR.pcrTwCandidatesOf(PCR.pcrTwListOf(LIVE_PAGE1), "gacha").length]));
		const callsLive = [];
		T.setCoreEnv({ transport: transport2(callsLive, null, liveOverrides), timer: { setTimeout, clearTimeout } });
		PCR.pcrTwResetCache();
		const gLive = await PCR.gachaPcrTw(PCR_LIST, null, TZ_TW, NOW_LIVE);
		check("pcr 活网回放：page1 无卡池候选 ⇒ 翻到 page2，取 4119/4120/4121 三篇（page3 一次不抓）",
			!!gLive
			&& callsLive.filter((u) => u === PCR_LIST).length === 1
			&& callsLive.filter((u) => u === PCR_LIST2).length === 1
			&& callsLive.filter((u) => u === PCR_LIST3).length === 0
			&& [PCR_D_4119, PCR_D_4120, PCR_D_4121].every((u) => callsLive.filter((x) => x === u).length === 1),
			"requests=" + JSON.stringify(callsLive));
		check("pcr 活网回放：外显 = 主池 精選轉蛋 / 克蕾琪塔（夏日）/ 11-16 16:00 ~ 12-01 15:59（不再是付费必中池）",
			!!gLive && gLive.banner === "精選轉蛋" && gLive.roles === "克蕾琪塔（夏日）"
			&& gLive.bannerDates === "11-16 16:00 ~ 12-01 15:59"
			&& gLive.bannerDatesRaw === "2026/11/16 16:00 ~ 2026/12/01 15:59",
			JSON.stringify(gLive && [gLive.banner, gLive.roles, gLive.bannerDates, gLive.bannerDatesRaw]));
		check("pcr 活网回放：同批 3 池全在 gacha[]/悬停里（精選轉蛋 / ★3必中白金 / 自選獎勵）",
			!!gLive && Array.isArray(gLive.gacha) && gLive.gacha.length === 3
			&& gLive.gacha.map((x) => x.title).join("|") === "精選轉蛋|附贈大師碎片的★3必中白金轉蛋|自選 角色精選 獎勵轉蛋"
			&& gLive.bannerHover === "精選轉蛋：克蕾琪塔（夏日）\n附贈大師碎片的★3必中白金轉蛋\n自選 角色精選 獎勵轉蛋\n11-16 16:00 ~ 12-01 15:59",
			JSON.stringify(gLive && [(gLive.gacha || []).map((x) => x.title), gLive.bannerHover]));
		if (gLive && gLive.bannerHover) assertHoverConvention("pcr 卡池（2026-11-26 活网）", gLive.bannerHover, { requireSet: true });
		// 反向证明 ①：旧区间正则（强制 `[:：]`）确实解不了 4119 的 `1600` —— 主池丢失的真因，不是猜的。
		const OLD_PCR_RANGE_RE = /^(\d{4})\s*\/\s*(\d{1,2})\s*\/\s*(\d{1,2})\s+(\d{1,2})\s*[:：]\s*(\d{2})\s*[~～]\s*(\d{4})\s*\/\s*(\d{1,2})\s*\/\s*(\d{1,2})\s+(\d{1,2})\s*[:：]\s*(\d{2})$/;
		const BAD_LINE_4119 = "2026/11/16 1600 ～ 2026/12/01 15:59";
		check("pcr 反向证明①：旧正则（要求冒号）解不了 `1600`，新正则能解 ⇒ 4119 主池丢失的真因",
			!OLD_PCR_RANGE_RE.test(BAD_LINE_4119) && PCR.PCR_TW_RANGE_RE.test(BAD_LINE_4119),
			JSON.stringify([OLD_PCR_RANGE_RE.test(BAD_LINE_4119), PCR.PCR_TW_RANGE_RE.test(BAD_LINE_4119)]));
		// 反向证明 ②：若仍按旧上限 2 篇取（候选顺序 = 站点原序），第 3 池 4121 整只丢失 ⇒ 3 池只剩 2。
		const liveGachaCands = PCR.pcrTwCandidatesOf(PCR.pcrTwListOf(LIVE_PAGE2), "gacha");
		check("pcr 反向证明②：候选已是 4119,4120,4121（旧上限 2 会丢掉 4121 自選獎勵池）",
			liveGachaCands.map((x) => x.id).join(",") === "4119,4120,4121"
			&& liveGachaCands.slice(0, 2).map((x) => x.id).join(",") === "4119,4120"
			&& PCR.PCR_TW_PAGE_SIZE === 10,
			JSON.stringify([liveGachaCands.map((x) => x.id), liveGachaCands.slice(0, 2).map((x) => x.id), PCR.PCR_TW_PAGE_SIZE]));

		// ── ⑥ reso 主源：wikitext 行解析（注释里的旧档期 / 模板条件行都不算）──
		const resoRows = RESO.resoRowsOf(BODY2[RESO_RAW]);
		check("reso 主源活行 8 条（全是招募），注释里的 `红茶战争`/`澄明异闻奇谈`/`雅莱` 一个都不算",
			resoRows.length === 8 && resoRows.every((x) => x.kind === "gacha")
			&& !resoRows.some((x) => /红茶|澄明|雅莱|限界挑战/.test(x.banner + x.roles)),
			JSON.stringify(resoRows.map((x) => [x.banner, x.roles])));
		check("reso 招募行逐字：池名 = 【】里的类型、角色 = 最后一个非文件链接；日期两端都无年份",
			resoRows[0].banner === "联运招募" && resoRows[0].roles === "朱月"
			&& resoRows[0].sm === 10 && resoRows[0].sd === 22 && resoRows[0].em === 11 && resoRows[0].ed === 18
			&& resoRows[1].banner === "特设招募" && resoRows[1].roles === "蓝鹊儿"
			&& resoRows[7].banner === "常驻招募·轮换UP" && resoRows[7].roles === "伊索斯",
			JSON.stringify(resoRows.map((x) => [x.banner, x.roles, x.sm, x.sd, x.em, x.ed])));
		check("reso 页头那条 `{{#ifexpr:…<20230901|…[[限界挑战]]…08.01-08.31}}` 是死分支 ⇒ 整行跳过",
			!resoRows.some((x) => /限界挑战/.test(String(x.banner) + String(x.roles))),
			JSON.stringify(resoRows.map((x) => x.banner)));
		check("reso 活动行的写法（页面注释里的样板）也认：`[[页面|「活动名」]]<small>03.21-04.10</small>`",
			(() => {
				const r = RESO.resoRowOf("[[红茶战争|「红茶战争」]]<small>03.21-04.10</small>");
				return !!r && r.kind === "event" && r.name === "红茶战争" && r.sm === 3 && r.sd === 21 && r.em === 4 && r.ed === 10;
			})(),
			JSON.stringify(RESO.resoRowOf("[[红茶战争|「红茶战争」]]<small>03.21-04.10</small>")));

		// ── ⑦ reso 主源：年份补全（页面更新年 + 前一年 + 次年镜像 + 跨年）──
		const pageTs = RESO.resoRevStampOf(JSON.parse(BODY2[RESO_REV]));
		check("reso revisions 的时间戳 = 2026-10-26T13:11:13Z（页面更新年/月 = 2026-10）",
			pageTs === Date.parse("2026-10-26T13:11:13Z"), String(pageTs));
		const resoPools = RESO.resoItemsOf(resoRows, pageTs, TZ_CN2, "pools");
		check("reso 条目（卡池）：8 条都补出了年份；朱月 10.22-11.18 ⇒ 10-22 00:00 ~ 11-18 23:59 +08",
			resoPools.length === 8
			&& resoPools[0].startTs === Date.UTC(2026, 9, 21, 16, 0)
			&& resoPools[0].endTs === Date.UTC(2026, 10, 18, 15, 59)
			&& resoPools[0].raw === "10.22 ~ 11.18"
			&& resoPools[0].display === "10-22 00:00 ~ 11-18 23:59",
			JSON.stringify([resoPools.length, resoPools[0] && resoPools[0].startTs, resoPools[0] && resoPools[0].endTs]));
		check("reso 补年份：页面 10 月更新 ⇒ 10 月的行是当年；12 月的行**不会**被挪到上年（月份不比线索晚 6 个月）",
			RESO.resoStartYearOf(10, { y: 2026, mo: 10 }) === 2026
			&& RESO.resoStartYearOf(12, { y: 2026, mo: 10 }) === 2026,
			JSON.stringify([RESO.resoStartYearOf(10, { y: 2026, mo: 10 }), RESO.resoStartYearOf(12, { y: 2026, mo: 10 })]));
		check("reso 补年份（上一年）：1 月更新的页面里写 `12.28` ⇒ 去年的 12-28（共用 inferYear + YEAR_HINT_MONTH_GAP）",
			RESO.resoStartYearOf(12, { y: 2027, mo: 1 }) === 2026, String(RESO.resoStartYearOf(12, { y: 2027, mo: 1 })));
		check("reso 补年份（次年）：12 月更新的页面里写 `01.10` ⇒ 次年的 01-10（滚动日历的镜像规则）",
			RESO.resoStartYearOf(1, { y: 2026, mo: 12 }) === 2027, String(RESO.resoStartYearOf(1, { y: 2026, mo: 12 })));
		check("reso 补年份：**线索拿不到就一条都不出**（不留错年份）—— 没线索 / 线索不是有限数 / 月份不是数",
			RESO.resoStartYearOf(10, null) === null && RESO.resoStartYearOf(10, {}) === null
			&& RESO.resoStartYearOf(10, { y: NaN, mo: 10 }) === null
			&& RESO.resoStartYearOf(Number.NaN, { y: 2026, mo: 10 }) === null
			&& RESO.resoItemsOf(resoRows, Number.NaN, TZ_CN2, "pools").length === 0,
			JSON.stringify([RESO.resoStartYearOf(10, null), RESO.resoItemsOf(resoRows, Number.NaN, TZ_CN2, "pools").length]));
		check("reso 跨年：`12.28-01.05` ⇒ 终点补到次年（共用 endsNextYear）",
			(() => {
				const r = RESO.resoRowOf("【专列招募】[[文件:X-头像.png|25px|link=X]][[X]] <small>12.28-01.05 </small><br>");
				const items = RESO.resoItemsOf([r], Date.parse("2026-10-26T13:11:13Z"), TZ_CN2, "pools");
				return items.length === 1 && items[0].endTs === Date.UTC(2027, 0, 5, 15, 59)
					&& new Date(items[0].endTs).getUTCFullYear() === 2027;
			})(),
			JSON.stringify(RESO.resoItemsOf([RESO.resoRowOf("【专列招募】[[X]] <small>12.28-01.05 </small>")], Date.parse("2026-10-26T13:11:13Z"), TZ_CN2, "pools")));

		// ── ⑧ reso 备选源（官网首页内联 JSON）：抽取 / 7 种写法 / 年份 / 角色行（解析代码全留）──
		const resoHome = BODY2[RESO_HOME];
		const resoNotices = RESO.resoHomeNoticesOf(resoHome);
		check("reso 备选源内联 notice_json：双重转义（\\u0022 等）⇒ 两次 JSON.parse 才拿到数组；夹具 8 条公告",
			Array.isArray(resoNotices) && resoNotices.length === 8,
			JSON.stringify([Array.isArray(resoNotices), resoNotices && resoNotices.length]));
		check("reso 备选源公告字段逐字（id / update_time / pub_date / title）与最新 id = 290",
			resoNotices[0].id === 290 && resoNotices[0].update_time === "2025-12-23"
			&& resoNotices[0].pub_date === "2025-12-23"
			&& resoNotices[0].title === "《雷索纳斯》12月22日更新公告"
			&& RESO.resoHomeNewestIdOf(resoNotices) === 290,
			JSON.stringify([resoNotices[0].id, resoNotices[0].update_time, resoNotices[0].title, RESO.resoHomeNewestIdOf(resoNotices)]));
		check("reso 备选源年份线索取 `pub_date` 优先（缺失退回 `update_time`）；取不到 ⇒ null",
			(() => {
				const h = RESO.resoHomeYearHintOf(resoNotices[0]);
				return h && h.y === 2025 && h.mo === 12;
			})()
			&& RESO.resoHomeYearHintOf({ pub_date: "2024-03-15" }).y === 2024
			&& RESO.resoHomeYearHintOf({ update_time: "2023-01-09" }).y === 2023
			&& RESO.resoHomeYearHintOf({}) === null && RESO.resoHomeYearHintOf({ pub_date: "not-a-date" }) === null,
			JSON.stringify([RESO.resoHomeYearHintOf(resoNotices[0]), RESO.resoHomeYearHintOf({})]));
		check("reso 备选源头部原文（前 54,918 字符）**不含** notice_json（实测它在第 2,880,537 字符处；服务端忽略 Range）⇒ 拿头部解析必然抛错",
			!resoHome.slice(0, 54918).includes("var notice_json")
			&& errOf(() => RESO.resoHomeNoticesOf(resoHome.slice(0, 54918))) === "reso-home-changed:no-notice-json",
			JSON.stringify([resoHome.indexOf("var notice_json"), errOf(() => RESO.resoHomeNoticesOf(resoHome.slice(0, 54918))) ]));
		const resoHomeRows = RESO.resoHomeRowsOf(resoNotices, TZ_CN2);
		check("reso 备选源窗口 14 条（8 条公告里 7 种起止写法 + 多池公告），全部是卡池、活动 0 条",
			resoHomeRows.length === 14 && resoHomeRows.every((x) => x.kind === "gacha")
			&& resoHomeRows.filter((x) => x.kind === "event").length === 0,
			JSON.stringify([resoHomeRows.length, resoHomeRows.filter((x) => x.kind === "event").length]));
		check("reso 备选源窗口逐字（banner / 角色 / 源站原文）：专列招募 时萝 / 常驻招募 苏恩 / 专列招募·净灭八苦 乌刹娜",
			resoHomeRows[0].banner === "专列招募" && resoHomeRows[0].roles === "时萝"
			&& resoHomeRows[0].raw === "12月22日更新后 - 1月12日 12:00" && resoHomeRows[0].rawText === "12月22日更新后 ~ 1月12日 12:00"
			&& resoHomeRows[1].banner === "常驻招募" && resoHomeRows[1].roles === "苏恩"
			&& resoHomeRows[12].banner === "特设招募·净灭八苦" && resoHomeRows[12].roles === "乌刹娜"
			&& resoHomeRows[12].raw === "2025年1月23日 12:00 - 2025年2月19日 12:00",
			JSON.stringify(resoHomeRows.map((x) => [x.banner, x.roles, x.raw])));
		check("reso 备选源窗口绝对时刻（+08 手算）：跨年 2025-12-22 00:00 ~ 2026-01-12 12:00；显式年 2025-01-23 12:00 ~ 02-19 12:00",
			resoHomeRows[0].startTs === Date.UTC(2025, 11, 21, 16, 0) && resoHomeRows[0].endTs === Date.UTC(2026, 0, 12, 4, 0)
			&& resoHomeRows[0].display === "2025-12-22 00:00 ~ 2026-01-12 12:00"
			&& resoHomeRows[12].startTs === Date.UTC(2025, 0, 23, 4, 0) && resoHomeRows[12].endTs === Date.UTC(2025, 1, 19, 4, 0),
			JSON.stringify([resoHomeRows[0].startTs, resoHomeRows[0].endTs, resoHomeRows[12].startTs, resoHomeRows[12].endTs]));
		check("reso 备选源写法变体：起点带钟点 `7月11日 12:00 - 7月18日 12:00` ⇒ 12:00 起；「更新后」无钟点 ⇒ 00:00",
			resoHomeRows[6].startTs === Date.UTC(2025, 6, 11, 4, 0) && resoHomeRows[6].endTs === Date.UTC(2025, 6, 18, 4, 0)
			&& resoHomeRows[7].raw === "7月11日 12:00- 7月18日 12:00"
			&& resoHomeRows[8].raw === "6月15日 更新后-7月15日 12:00"
			&& resoHomeRows[8].startTs === Date.UTC(2025, 5, 14, 16, 0),
			JSON.stringify([resoHomeRows[6].startTs, resoHomeRows[6].endTs, resoHomeRows[8].startTs]));
		check("reso 备选源角色行三种写法都认：`SSR X` / `SSR “池名”X`（去引号池名）/ `X 获得概率提升`",
			resoHomeRows[3].roles === "隼" && resoHomeRows[9].roles === "静流·逐夏"
			&& resoHomeRows[13].roles === "罗洁尔·定格" && resoHomeRows[10].roles === "隼",
			JSON.stringify(resoHomeRows.map((x) => x.roles)));
		check("reso 备选源补年份：显式 4 位年优先 / 无显式年按公告月补 / 没线索不出 / 跨年镜像",
			RESO.resoHomeStartYearOf(1, { y: 2025, mo: 6 }, 2019) === 2019
			&& RESO.resoHomeStartYearOf(12, { y: 2025, mo: 12 }) === 2025
			&& RESO.resoHomeStartYearOf(12, { y: 2026, mo: 1 }) === 2025
			&& RESO.resoHomeStartYearOf(1, { y: 2026, mo: 12 }) === 2027
			&& RESO.resoHomeStartYearOf(10, null) === null
			&& RESO.resoHomeRowsOf([{ id: 1, content: "<p>【专列招募】</p><p>起止时间：</p><p>12月22日更新后 - 1月12日 12:00</p>" }], TZ_CN2).length === 0,
			JSON.stringify([RESO.resoHomeStartYearOf(1, { y: 2025, mo: 6 }, 2019), RESO.resoHomeStartYearOf(10, null)]));
		check("reso 备选源活动窗口：标签不是招募但含「活动」⇒ 归活动（用标签与锚点之间的行当名字）；本期夹具里 0 条",
			(() => {
				const html = "var notice_json = JSON.parse(" + JSON.stringify(JSON.stringify([{
					id: 1, pub_date: "2025-12-23",
					content: "<p>【限时活动】</p><p>冬日大冒险</p><p>起止时间：</p><p>12月22日更新后 - 1月5日 12:00</p>"
				}])) + ");";
				const rows = RESO.resoHomeRowsOf(RESO.resoHomeNoticesOf(html), TZ_CN2);
				return rows.length === 1 && rows[0].kind === "event" && rows[0].event === "冬日大冒险"
					&& rows[0].startTs === Date.UTC(2025, 11, 21, 16, 0) && rows[0].endTs === Date.UTC(2026, 0, 5, 4, 0);
			})(),
			JSON.stringify(resoHomeRows.filter((x) => x.kind === "event")));

		// ── ⑨ reso 备选源：端到端（设置里手动切到 altSources 的官网公告 ⇒ 才抓 soli-reso.com）──
		RESO.resoResetCache();
		const storeAlt = makeStore({ hidden: ALL_IDS2.filter((id) => id !== "reso"), shown: ["reso"] });
		await storeAlt.set("customUrls", JSON.stringify({ reso: RESO_HOME }));
		await storeAlt.set("customEventUrls", JSON.stringify({ reso: RESO_HOME }));
		const callsAlt = [];
		const eAlt = createEngine({
			transport: transport2(callsAlt, null, null),
			storage: storeAlt,
			now: () => NOW_RESO,
			timer: { setTimeout, clearTimeout }
		});
		const rAlt = await eAlt.refresh();
		const recAlt = rAlt.games.reso || {};
		check("reso 切到备选源：首轮请求 = 1 次（官网首页整页；卡池与活动两侧同一份数据、轮内共享）",
			callsAlt.length === 1 && callsAlt[0] === RESO_HOME, JSON.stringify(callsAlt));
		check("reso 备选源卡池外显 = 结束最早的在期池（常驻招募 / 苏恩 / 12-22 00:00 ~ 12-29 12:00）",
			recAlt.banner === "常驻招募" && recAlt.roles === "苏恩"
			&& recAlt.bannerDates === "12-22 00:00 ~ 12-29 12:00"
			&& recAlt.bannerDatesRaw === "12月22日更新后 ~ 12月29日 12:00" && recAlt.gachaFail === null,
			JSON.stringify([recAlt.banner, recAlt.roles, recAlt.bannerDates, recAlt.bannerDatesRaw]));
		check("reso 备选源卡池悬停逐字（两行「池名：角色」+ 各自档期；含「更新后」的行按仓库口径写源站原文）",
			recAlt.bannerHover === "常驻招募：苏恩\n12月22日更新后 ~ 12月29日 12:00\n专列招募：时萝\n12月22日更新后 ~ 1月12日 12:00",
			JSON.stringify(recAlt.bannerHover));
		if (recAlt.bannerHover) assertHoverConvention("reso 备选源卡池", recAlt.bannerHover, { requireSet: true });
		check("reso 备选源卡池数组 2 条在期（常驻招募 苏恩 / 专列招募 时萝），key 前缀 = reso:gacha、绝对时刻 +08 手算",
			Array.isArray(recAlt.gacha) && recAlt.gacha.length === 2
			&& recAlt.gacha[0].key === "reso:gacha:0" && recAlt.gacha[0].endTs === Date.UTC(2025, 11, 29, 4, 0)
			&& recAlt.gacha[1].key === "reso:gacha:1" && recAlt.gacha[1].endTs === Date.UTC(2026, 0, 12, 4, 0),
			JSON.stringify((recAlt.gacha || []).map((x) => [x.key, x.title, x.startTs, x.endTs])));
		check("reso 备选源活动侧如实 null（本期公告 0 条「起止时间」活动 = nomatch，不是失败、也不是未配置）",
			recAlt.event === "" && String((recAlt.eventFail || {}).kind) === "nomatch"
			&& (!Array.isArray(recAlt.events) || recAlt.events.length === 0),
			JSON.stringify([recAlt.event, recAlt.eventFail]));
		// 稳态：官网首页解析结果进 24h 缓存 ⇒ 第 2 轮 0 次
		callsAlt.length = 0;
		await eAlt.refresh();
		check("reso 备选源稳态第 2 轮 = 0 次（官网首页解析结果 24h 缓存）",
			callsAlt.length === 0, JSON.stringify(callsAlt));

		// ── ⑩ 反证（结构变了要看得见；抹掉时间锚点 ⇒ 不进外显）──
		check("pcr 反证：`{}` / 空串 / 没有 `<article>` / article 里一条都没有 ⇒ 抛错（不是 nomatch）",
			throws2(() => PCR.pcrTwListOf({})) && throws2(() => PCR.pcrTwListOf(""))
			&& throws2(() => PCR.pcrTwListOf("<html><body>改版页</body></html>"))
			&& throws2(() => PCR.pcrTwListOf('<article class="news_con"><ul></ul></article>')));
		check("pcr 反证：详情 `{}` / 空串 / 没有 section / 没有 h2 / 没有 news-body ⇒ 抛错",
			throws2(() => PCR.pcrTwDetailOf({})) && throws2(() => PCR.pcrTwDetailOf(""))
			&& throws2(() => PCR.pcrTwDetailOf("<section>x</section>"))
			&& throws2(() => PCR.pcrTwDetailOf('<section class="news_con"><div class="news-body">x</div></section>'))
			&& throws2(() => PCR.pcrTwDetailOf('<section class="news_con"><h2>t</h2></section>')));
		// 抹掉"整行区间"（把全角 `～` 换成 `至`）⇒ 这一篇不出任何窗口（不进外显，但**不抛**）
		const noRange = BODY2[PCR_D_4106].replace(/～/g, "至");
		check("pcr 反证：抹掉区间分隔符 ⇒ 这篇 0 个窗口（不进外显，也不算失败）",
			PCR.pcrTwDetailOf(noRange, TZ_TW).windows.length === 0
			&& PCR.pcrTwPoolItemsOf(PCR.pcrTwDetailOf(noRange, TZ_TW)).length === 0,
			JSON.stringify(PCR.pcrTwDetailOf(noRange, TZ_TW).windows));
		PCR.pcrTwResetCache();
		// 端到端"三页都没有覆盖 now ⇒ null"在 ⑤′④；这里补单元级的一条：
		// 某一页的候选详情**全部抛错**时必须抛（抓取失败 ≠ 未公布），不能当成"没有窗口"继续翻页。
		// ⚠️ 2026-11-26 起卡池侧每页取「全部【轉蛋】」⇒ 第 1 页候选是 3 篇，要全部打成坏页才会全失败。
		T.setCoreEnv({
			transport: transport2(null, null, { [PCR_D_4119]: "{}", [PCR_D_4120]: "{}", [PCR_D_4121]: "{}" }),
			timer: { setTimeout, clearTimeout }
		});
		const errPoolPage1 = await errOfAsync(() => PCR.pcrTwItemsOf(PCR_LIST, null, TZ_TW, NOW2, "pools", 1));
		check("pcr 反证：第 1 页 3 篇候选详情都结构变了 ⇒ 抛 `pcr-tw-detail-changed:no-section`（不是继续翻页）",
			errPoolPage1 === "pcr-tw-detail-changed:no-section", errPoolPage1);
		PCR.pcrTwResetCache();
		// reso 主源：正文是 `{}` / 空串 / 全是注释 ⇒ 抛错（页面结构变了 = down，不是"当期没有"）
		check("reso 主源反证：正文 `{}` / 空串 / 全是注释 ⇒ 抛错；revisions `{}` / pages 空 / 没 timestamp ⇒ 抛错",
			throws2(() => RESO.resoRowsOf("{}")) && throws2(() => RESO.resoRowsOf(""))
			&& throws2(() => RESO.resoRowsOf("<!-- [[红茶战争|「红茶战争」]]<small>03.21-04.10</small> -->"))
			&& throws2(() => RESO.resoRevStampOf({})) && throws2(() => RESO.resoRevStampOf({ query: { pages: [] } }))
			&& throws2(() => RESO.resoRevStampOf({ query: { pages: [{ revisions: [{}] }] } })));
		// 主源两条时间锚：`<small>mm.dd-mm.dd</small>` 是档期锚，`【…】` 是卡池/活动的类型锚
		const noSmall = BODY2[RESO_RAW].replace(/<\/?small>/g, "");
		check("reso 主源反证：抹掉 `<small>` 档期锚 ⇒ 0 活行 ⇒ 抛 `reso-page-changed:no-rows`（结构变了要看得见）",
			errOf(() => RESO.resoRowsOf(noSmall)) === "reso-page-changed:no-rows",
			errOf(() => RESO.resoRowsOf(noSmall)));
		const noTag = BODY2[RESO_RAW].replace(/【[^】]{1,20}】/g, "");
		check("reso 主源反证：抹掉 `【…】` 类型锚 ⇒ 招募行不再算卡池（`ressors` 里没有 gacha 条目）",
			RESO.resoRowsOf(noTag).every((x) => x.kind !== "gacha")
			&& RESO.resoItemsOf(RESO.resoRowsOf(noTag), pageTs, TZ_CN2, "pools").length === 0,
			JSON.stringify(RESO.resoRowsOf(noTag).map((x) => [x.kind, x.name])));
		RESO.resoResetCache();
		const eNoTag = engineReso(NOW2, null, null, { [RESO_RAW]: noTag });
		const rNoTag = await eNoTag.refresh();
		check("reso 主源反证（端到端）：没有 `【…】` 类型锚 ⇒ 卡池 0 条 ⇒ 卡池如实 nomatch（不进外显、不硬凑）",
			((rNoTag.games.reso || {}).banner) === ""
			&& String((((rNoTag.games.reso || {}).gachaFail) || {}).kind) === "nomatch",
			JSON.stringify([(rNoTag.games.reso || {}).banner, (rNoTag.games.reso || {}).gachaFail]));
		// reso 主源：正文改成"没有 <small> 的改版页" ⇒ down（不是 nomatch）
		// （活动侧默认置空 ⇒ 这一轮只抓卡池，eventFail 应为 null = 未配置，不是 down）
		RESO.resoResetCache();
		const eChanged = engineReso(NOW2, null, null, { [RESO_RAW]: "<html><body>改版页</body></html>" });
		const rChanged = await eChanged.refresh();
		check("reso 主源反证（端到端）：正文没有档期锚 ⇒ 卡池记 **down**（结构变了 ≠ 当期没有）；活动侧未配置 ⇒ eventFail = null",
			String((((rChanged.games.reso || {}).gachaFail) || {}).kind) === "down"
			&& (((rChanged.games.reso || {}).eventFail) || null) === null,
			JSON.stringify([(rChanged.games.reso || {}).gachaFail, (rChanged.games.reso || {}).eventFail]));
		// reso 备选源：首页没有内联 JSON / 两次 JSON.parse 失败 ⇒ 抛错（结构变了 = down）
		check("reso 备选源反证：空串 / `{}` / 改版页 / 没有 notice_json / 内层不是数组 / 两次 parse 失败 ⇒ 抛错",
			errOf(() => RESO.resoHomeNoticesOf("")) === "reso-home-changed:empty"
			&& errOf(() => RESO.resoHomeNoticesOf("{}")) === "reso-home-changed:no-notice-json"
			&& errOf(() => RESO.resoHomeNoticesOf("<html><body>改版页</body></html>")) === "reso-home-changed:no-notice-json"
			&& errOf(() => RESO.resoHomeNoticesOf('var news_json = JSON.parse("[]");')) === "reso-home-changed:no-notice-json"
			&& errOf(() => RESO.resoHomeNoticesOf('var notice_json = JSON.parse("{bad");')) === "reso-home-changed:bad-notice-json"
			&& errOf(() => RESO.resoHomeNoticesOf('var notice_json = JSON.parse("{}");')) === "reso-home-changed:bad-notice-json",
			JSON.stringify([
				errOf(() => RESO.resoHomeNoticesOf("")), errOf(() => RESO.resoHomeNoticesOf("{}")),
				errOf(() => RESO.resoHomeNoticesOf('var notice_json = JSON.parse("{bad");'))
			]));
		// 抹掉 `起止时间`（备选源的时间锚）⇒ 窗口 0 条 ⇒ 端到端如实 nomatch（"宁缺勿造"）
		const strippedNotices = resoNotices.map((n) => ({ ...n, content: String(n.content).replace(/起止时间/g, "时间") }));
		check("reso 备选源反证：抹掉 `起止时间` ⇒ 窗口 0 条（不进外显）；公告本身还在（不是解析失败）",
			RESO.resoHomeRowsOf(strippedNotices, TZ_CN2).length === 0
			&& RESO.resoHomeItemsOf(RESO.resoHomeRowsOf(strippedNotices, TZ_CN2), "gacha").length === 0
			&& strippedNotices.length === resoNotices.length,
			JSON.stringify([RESO.resoHomeRowsOf(strippedNotices, TZ_CN2).length, strippedNotices.length]));
		RESO.resoResetCache();
		const strippedHome = "var notice_json = JSON.parse(" + JSON.stringify(JSON.stringify(strippedNotices)) + ");";
		const storeStripped = makeStore({ hidden: ALL_IDS2.filter((id) => id !== "reso"), shown: ["reso"] });
		await storeStripped.set("customUrls", JSON.stringify({ reso: RESO_HOME }));
		await storeStripped.set("customEventUrls", JSON.stringify({ reso: RESO_HOME }));
		const eStripped = createEngine({
			transport: transport2(null, null, { [RESO_HOME]: strippedHome }),
			storage: storeStripped, now: () => NOW_RESO, timer: { setTimeout, clearTimeout }
		});
		const rStripped = await eStripped.refresh();
		check("reso 备选源反证（端到端）：抹掉 `起止时间` 后没有窗口 ⇒ 卡池如实 nomatch（不硬凑过期档期）",
			((rStripped.games.reso || {}).banner) === ""
			&& String((((rStripped.games.reso || {}).gachaFail) || {}).kind) === "nomatch",
			JSON.stringify([(rStripped.games.reso || {}).banner, (rStripped.games.reso || {}).gachaFail]));
		RESO.resoResetCache();
		PCR.pcrTwResetCache();
	}

	// ───────── ⑩ 2026-12-26：幻塔（tof，国服）—— 两侧都接官网 gamebroad，旧 gamenews 降为手动备选 ─────────
	// 落点：`src/client/30-game-perfectworld.js` 的 `#region ⑤ gamebroad 新源` / `⑥ 抓取器` / `⑦ 条目登记`。
	// 夹具全部真抓（2026-12-26）：
	//   · `tof-gamebroad-list`（根页 6 条：6.6 跃迁服 / 6.6 正式服 / 两条先遣测试 / 6.4 正式服 / 6.4 跃迁服）
	//   · `tof-gamebroad-index1`（第 2 页 6 条：先遣测试 / 6.3 跃迁 / 6.3 正式 / 先遣测试 / 6.2 跃迁 / 6.2 正式）
	//   · `tof-gamebroad-265575`（6.6 正式服：3 池 + 10 活动 = 13 条；页头维护窗 12-16 03:00-06:00）
	//   · `tof-gamebroad-265577`（6.6 跃迁服：0 池 + 10 活动）
	//   · `tof-gamebroad-264154`（6.4 正式服：3 池 + 7 活动 —— 证明不是只对当前版本成立）
	//   · 旧源仍保留：`tof-list` / `tof-detail-264766`（6.5）/ `tof-detail-264156`（6.4）
	// ⚠️ 悬停不做 `assertHoverConvention`：含相对表述的行按**原文**印（`2026年12月16日更新后-2026年12月31日23:59`，
	//    分隔符是 `-`），而 harness 的「原文档期行」只认 ` ~ `，两者不匹配 —— 这里逐字钉文本本身。
	section("2026-12-26 幻塔（tof）：gamebroad 两侧 + 选篇翻页 + 分流 + 旧 gamenews 手动备选");
	{
		const TOF = T.parsers.tof;
		const TZ_CN3 = "Asia/Shanghai";
		const HOME3 = "https://ht.wanmei.com";
		const L0 = HOME3 + "/news/gamebroad/";
		const L1 = HOME3 + "/news/gamebroad/index1.html";
		const D3 = (d, id) => HOME3 + "/news/gamebroad/" + d + "/" + id + ".html";
		const D_66 = D3("20261215", "265575");
		const D_66J = D3("20261215", "265577");
		const D_64 = D3("20260915", "264154");
		const D_63 = D3("20260811", "263511");
		const ALL_IDS3 = T.SOURCES.map((x) => x.id);
		const BODY3 = {
			[L0]: FIX("tof-gamebroad-list"),
			[L1]: FIX("tof-gamebroad-index1"),
			[D_66]: FIX("tof-gamebroad-265575"),
			[D_66J]: FIX("tof-gamebroad-265577"),
			[D_64]: FIX("tof-gamebroad-264154")
		};
		// 记账 transport：`sink` = 实际发出去的地址；`refs` = 每条代理请求带的 Referer；
		// 没登记的地址落回 map.json（旧源 gamenews 的夹具就是这么读的），仍找不到就抛（不静默）。
		const transport3 = (sink, refs, overrides) => ({
			async fetchRaw(u) { throw new Error("幻塔走宿主代理（mode=proxy）：" + u); },
			async fetchViaProxy(u, opts) {
				const url = String(u);
				if (sink) sink.push(url);
				if (refs) refs.push({ url, referer: String((opts && opts.referer) || "") });
				if (overrides && overrides[url] != null) return overrides[url];
				if (BODY3[url] != null) return BODY3[url];
				return fixtureBody(url);
			}
		});
		const engine3 = (now, sink, refs, overrides) => createEngine({
			transport: transport3(sink, refs, overrides),
			storage: makeStore({ hidden: ALL_IDS3.filter((id) => id !== "tof"), shown: ["tof"] }),
			now: () => now,
			timer: { setTimeout, clearTimeout }
		});
		const NOW3 = Date.parse("2026-12-26T12:00:00+08:00");
		const errOf3 = (fn) => { try { fn(); return ""; } catch (e) { return String((e && e.message) || e); } };
		const throws3 = (fn) => { try { fn(); return false; } catch { return true; } };

		// ── ① 注册（两侧 gamebroad；旧 gamenews 只作手动备选，不做任何自动回退）──
		const srcTof = srcOf("tof");
		check("tof 注册：两侧都接 gamebroad（url / eventUrl 逐字）；标签「官网公告」；tz = Asia/Shanghai；两侧齐全 ⇒ 不再出厂隐藏",
			!!srcTof && srcTof.url === L0 && srcTof.eventUrl === L0
			&& srcTof.source === "官网公告" && srcTof.eventSource === "官网公告"
			&& srcTof.tz === TZ_CN3 && srcTof.defaultHidden === false && srcTof.name === "幻塔",
			srcTof ? JSON.stringify([srcTof.url, srcTof.eventUrl, srcTof.source, srcTof.eventSource, srcTof.defaultHidden]) : "缺失");
		check("tof 常量：TOFG_LIST_URL 逐字 = gamebroad 根路径（旧 TOF_LIST_URL 仍是 gamenews）",
			TOF.TOFG_LIST_URL === L0 && TOF.TOF_LIST_URL === "https://ht.wanmei.com/news/gamenews/index.html",
			JSON.stringify([TOF.TOFG_LIST_URL, TOF.TOF_LIST_URL]));
		check("tof 抓取器：默认两侧都走新源；旧 gamenews 只挂在手动备选键 `tof-gamenews`（活动侧没有旧源）",
			(() => {
				const t = engine3(NOW3, [], []).__test;
				return typeof t.GACHA_FETCHERS.tof === "function"
					&& typeof t.GACHA_FETCHERS["tof-gamenews"] === "function"
					&& !!t.EVENT_FETCHERS.tof && typeof t.EVENT_FETCHERS.tof.default === "function"
					&& Object.keys(t.EVENT_FETCHERS.tof).length === 1;
			})(), "fetcher keys");
		check("tof 备选源 = 官网新闻（gamenews）：标签 / 地址 / 抓取器键逐字",
			!!srcTof && (srcTof.altSources || []).length === 1
			&& srcTof.altSources[0].label === "官网新闻（gamenews）"
			&& srcTof.altSources[0].url === TOF.TOF_LIST_URL
			&& srcTof.altSources[0].fetcher === "tof-gamenews",
			JSON.stringify((srcTof && srcTof.altSources) || null));
		check("tof 有配色（面板「颜色 = 游戏」）、id 全局唯一",
			!!srcTof && /^#[0-9A-F]{6}$/i.test(String(srcTof.color))
			&& new Set(ALL_IDS3).size === ALL_IDS3.length,
			JSON.stringify([srcTof && srcTof.color]));

		// ── ② 列表与选篇 ──
		const rows0 = TOF.tofBroadListOf(BODY3[L0]);
		const rows1 = TOF.tofBroadListOf(BODY3[L1]);
		check("gamebroad 根页 6 条，按日期倒序：265577 / 265575 / 265386 / 264660 / 264154 / 264152",
			rows0.length === 6 && rows0.map((x) => x.id).join(",") === "265577,265575,265386,264660,264154,264152",
			JSON.stringify(rows0.map((x) => [x.id, x.date])));
		check("gamebroad 列表：栏目逐字「[公告]」；版本号只从「6.6「…」」这类标题取（先遣测试通知为空）；详情 URL 补成绝对地址",
			rows0.every((x) => x.label === "[公告]") && rows0[0].url === D_66J && rows0[1].url === D_66
			&& rows0[0].version === "6.6" && rows0[2].version === "" && rows0[4].version === "6.4",
			JSON.stringify(rows0.map((x) => [x.label, x.version])));
		check("gamebroad 列表日期 `2026-12-15` / `2026-09-15` → Asia/Shanghai 当日 00:00（= UTC 前一天 16:00）",
			rows0[0].dateTs === Date.UTC(2026, 11, 14, 16, 0) && rows0[4].dateTs === Date.UTC(2026, 8, 14, 16, 0),
			JSON.stringify([rows0[0].dateTs, rows0[4].dateTs]));
		check("选篇：根页第一篇是**跃迁服** ⇒ 按标题取「版本更新公告 + 正式服」= 265575（跃迁服 / 先遣测试都排除）",
			!!TOF.tofBroadVersionRowOf(rows0) && TOF.tofBroadVersionRowOf(rows0).id === "265575"
			&& TOF.tofBroadVersionRowOf(rows0).title === "6.6「迎接永夜的黎明」版本更新公告-正式服",
			JSON.stringify(TOF.tofBroadVersionRowOf(rows0)));
		check("选篇反证：正式服标题全改成跃迁服 / 只剩先遣测试 / 普通公告 ⇒ 选不出行（null = 当期没有，不是抛）",
			TOF.tofBroadVersionRowOf(TOF.tofBroadListOf(BODY3[L0].replace(/版本更新公告-正式服/g, "版本更新公告-跃迁服"))) === null
			&& TOF.tofBroadVersionRowOf([{ title: "《幻塔》先遣测试招募通知" }]) === null
			&& TOF.tofBroadVersionRowOf([{ title: "普通公告" }]) === null,
			"null rows");
		check("第 2 页（index1）6 条：6.3 / 6.2 成对 + 两条先遣测试；选篇 = 6.3 正式服 263511",
			rows1.length === 6 && rows1.map((x) => x.id).join(",") === "263927,263513,263511,263402,262933,262931"
			&& TOF.tofBroadVersionRowOf(rows1).id === "263511",
			JSON.stringify(rows1.map((x) => [x.id, x.version])));
		check("列表反证：`{}` / 空串 / 改版页 ⇒ `tof-broad-list-changed:no-list`；容器里一条都没有 ⇒ `:no-item`",
			errOf3(() => TOF.tofBroadListOf({})) === "tof-broad-list-changed:no-list"
			&& errOf3(() => TOF.tofBroadListOf("")) === "tof-broad-list-changed:no-list"
			&& errOf3(() => TOF.tofBroadListOf("<html><body>改版页</body></html>")) === "tof-broad-list-changed:no-list"
			&& errOf3(() => TOF.tofBroadListOf('<div class="list"><div class="page"></div></div>')) === "tof-broad-list-changed:no-item",
			JSON.stringify([errOf3(() => TOF.tofBroadListOf({})), errOf3(() => TOF.tofBroadListOf('<div class="list"><div class="page"></div></div>'))]));

		// ── ③ 6.6 正式服正文（3 池 + 10 活动）──
		const d66 = TOF.tofBroadDetailOf(BODY3[D_66], TZ_CN3);
		const pools66 = d66.items.filter((x) => x.kind === "pool");
		const events66 = d66.items.filter((x) => x.kind === "event");
		check("6.6 正式服详情：标题 / 页头日期逐字；13 条 = 3 池 + 10 活动",
			d66.title === "6.6「迎接永夜的黎明」版本更新公告-正式服" && d66.date === "2026-12-15"
			&& d66.items.length === 13 && pools66.length === 3 && events66.length === 10,
			JSON.stringify([d66.title, d66.date, d66.items.length]));
		const p1 = pools66[0], p2 = pools66[1], p3 = pools66[2];
		check("6.6 池①限定订购：池名 / 角色 / 起止（2026-12-16 12:00 ~ 2027-01-20 04:59 +08）逐字",
			p1.name === "奈美西斯·曜影 限定订购" && p1.roles === "奈美西斯·曜影"
			&& p1.startTs === Date.UTC(2026, 11, 16, 4, 0) && p1.endTs === Date.UTC(2027, 0, 19, 20, 59)
			&& p1.raw === "2026年12月16日12:00-2027年1月20日04:59" && p1.display === "2026-12-16 12:00 ~ 2027-01-20 04:59",
			JSON.stringify(p1));
		check("6.6 池②自选UP：角色取正文「以下是活动期间开放的 N 个自选UP：…」（12 个）；起点 = 页头维护窗结束 12-16 06:00",
			p2.name === "迎接永夜的黎明·自选UP"
			&& p2.roles === "碎骨、莎乐迪、莱可西丝、佐伊、莓、南斗、芮娜、赫莫菲斯、薇洛妮卡、格尔菲茵、阿格蕾娅、海伦"
			&& p2.startTs === Date.UTC(2026, 11, 15, 22, 0) && p2.endTs === Date.UTC(2026, 11, 31, 15, 59)
			&& p2.raw === "2026年12月16日更新后-2026年12月31日23:59" && p2.display === "12-16 06:00 ~ 12-31 23:59",
			JSON.stringify(p2));
		check("6.6 池③自选复刻：标题里 `&` 拆成角色名单；起点同样是维护窗结束",
			p3.name === "拉娜&奈美西斯·裂空&诺菈&南音&菲欧娜&凛夜 自选复刻"
			&& p3.roles === "拉娜、奈美西斯·裂空、诺菈、南音、菲欧娜、凛夜"
			&& p3.startTs === Date.UTC(2026, 11, 15, 22, 0) && p3.endTs === Date.UTC(2027, 0, 19, 20, 59),
			JSON.stringify(p3));
		check("6.6 活动 10 条名称逐字（登录 / 福利 / 罗盘 / 主题活动都在）",
			events66.map((x) => x.name).join("|") === [
				"榴实华礼罗盘·限时开启", "绵绵颂歌·限时复刻", "庆生赠礼·登录即送", "元旦赠礼·登录即送",
				"五周年登录福利", "迎接永夜的黎明·执行供给", "捧起初冬暖阳", "幸运翻翻乐", "狂舞热潮", "推车大冒险"
			].join("|"),
			events66.map((x) => x.name).join("|"));
		check("6.6 纯商业化被剔除：暖冬奇妙夜 / 圣雪王爵（正文写「售价：」）两侧都不进",
			!d66.items.some((x) => /暖冬奇妙夜|圣雪王爵/.test(x.name))
			&& /暖冬奇妙夜礼包（售价：2980钛晶/.test(BODY3[D_66]) && /时装-圣雪王爵\*1（售价：68元）/.test(BODY3[D_66]),
			JSON.stringify(d66.items.map((x) => x.name).filter((n) => /暖冬|圣雪/.test(n))));

		// ── ④ 跃迁服那篇（0 池）与 6.4 那篇（证明不是只对当前版本成立）──
		const d66j = TOF.tofBroadDetailOf(BODY3[D_66J], TZ_CN3);
		check("6.6 **跃迁服**那篇：10 条活动、0 口池 —— 误选它 ⇒ 卡池侧判空（所以选篇必须排除跃迁服）",
			d66j.items.length === 10 && d66j.items.every((x) => x.kind === "event"),
			JSON.stringify([d66j.items.length, d66j.items.filter((x) => x.kind === "pool").length]));
		const d64 = TOF.tofBroadDetailOf(BODY3[D_64], TZ_CN3);
		check("6.4 正式服：3 池 + 7 活动；限定订购 / 限时复刻 / 自选UP 的角色名单逐字",
			d64.items.length === 10 && d64.items.filter((x) => x.kind === "pool").length === 3
			&& d64.items.filter((x) => x.kind === "event").length === 7
			&& d64.items[0].name === "芮娜·限定订购" && d64.items[0].roles === "芮娜"
			&& d64.items[0].startTs === Date.UTC(2026, 8, 16, 4, 0) && d64.items[0].endTs === Date.UTC(2026, 9, 27, 20, 59)
			&& d64.items[1].name === "赫莫菲斯&薇洛妮卡&希佩尔&安托莉亚 限时复刻"
			&& d64.items[1].roles === "赫莫菲斯、薇洛妮卡、希佩尔、安托莉亚"
			&& d64.items[2].name === "格尔菲茵&碎骨&拉娜&莓 自选UP"
			&& d64.items[2].roles === "格尔菲茵、碎骨、拉娜、莓",
			JSON.stringify(d64.items.slice(0, 3).map((x) => [x.kind, x.name, x.roles])));
		check("6.4 相对起点同样落到页头维护窗结束（09-16 06:00 +08 = 09-15 22:00Z）",
			d64.items[1].startTs === Date.UTC(2026, 8, 15, 22, 0) && d64.items[1].raw === "2026年9月16日更新后-2026年10月28日04:59",
			JSON.stringify([d64.items[1].startTs, d64.items[1].raw]));

		// ── ⑤ 分流 / 角色纯函数 ──
		check("分流纯函数：订购活动 + 赤核/特种凭证 ⇒ 池；标题含扭蛋/通行证/…或正文「售价：」⇒ 两侧都不进；其余 ⇒ 活动",
			TOF.tofBroadKindOf("X限定订购", "订购活动 赤核") === "pool"
			&& TOF.tofBroadKindOf("限时复刻", "订购活动 特种凭证") === "pool"
			&& TOF.tofBroadKindOf("暖冬奇妙夜", "售价：68元") === ""
			&& TOF.tofBroadKindOf("暖冬奇妙夜", "直购礼包") === "event"
			&& TOF.tofBroadKindOf("通行证", "无") === ""
			&& TOF.tofBroadKindOf("普通活动", "无") === "event",
			JSON.stringify([TOF.tofBroadKindOf("限时复刻", "订购活动 特种凭证"), TOF.tofBroadKindOf("暖冬奇妙夜", "售价：68元")]));
		check("角色纯函数：限定订购取标题 / 复刻按 & 拆 / 自选UP 优先正文 / 版本名带 & 也不误当角色",
			TOF.tofBroadRolesOf("黑利·佩茵特限定订购", "") === "黑利·佩茵特"
			&& TOF.tofBroadRolesOf("胡萝贝 & 佩佩 自选复刻", "") === "胡萝贝、佩佩"
			&& TOF.tofBroadRolesOf("迎接永夜的黎明·自选UP", "以下是活动期间开放的 3 个自选UP：阿波菲斯、艾莉丝、诺亚") === "阿波菲斯、艾莉丝、诺亚"
			&& TOF.tofBroadRolesOf("迎接永夜的黎明·自选UP", "无") === ""
			&& TOF.tofBroadRolesOf("普通活动", "") === "",
			JSON.stringify([TOF.tofBroadRolesOf("胡萝贝 & 佩佩 自选复刻", "")]));

		// ── ⑥ 引擎整轮（根页 1 + 6.6 正式服详情 1；两侧共用同一次选篇）──
		TOF.tofBroadResetCache();
		const calls3 = [];
		const refs3 = [];
		const e3 = engine3(NOW3, calls3, refs3);
		const r3 = await e3.refresh();
		const recTof = r3.games.tof || {};
		check("首轮请求 = 2 次（gamebroad 根页 1 + 6.6 正式服详情 1；跃迁服那篇 / index1 都**不取**）",
			calls3.length === 2 && calls3[0] === L0 && calls3[1] === D_66,
			"requests=" + calls3.length + " " + JSON.stringify(calls3));
		check("**不做任何自动回退**：默认源整轮一次都没碰 gamenews（备选源只在设置页手动选中才生效）",
			!calls3.some((u) => /gamenews/.test(u)), JSON.stringify(calls3));
		check("每个代理请求都带 `Referer: https://ht.wanmei.com/`",
			refs3.length > 0 && refs3.every((x) => x.referer === "https://ht.wanmei.com/"),
			JSON.stringify(refs3.slice(0, 2)));
		check("卡池外显 = 迎接永夜的黎明·自选UP / 12 个角色 / 12-16 06:00 ~ 12-31 23:59 / raw 逐字 / gachaFail = null",
			recTof.banner === "迎接永夜的黎明·自选UP"
			&& recTof.roles === "碎骨、莎乐迪、莱可西丝、佐伊、莓、南斗、芮娜、赫莫菲斯、薇洛妮卡、格尔菲茵、阿格蕾娅、海伦"
			&& recTof.bannerDates === "12-16 06:00 ~ 12-31 23:59"
			&& recTof.bannerDatesRaw === "2026年12月16日更新后-2026年12月31日23:59"
			&& recTof.gachaFail === null,
			JSON.stringify([recTof.banner, recTof.roles, recTof.bannerDates]));
		check("卡池悬停逐字 6 行（3 口在期池；含相对表述的行按**原文**印，不改写成推算钟点）",
			recTof.bannerHover === [
				"迎接永夜的黎明·自选UP：碎骨、莎乐迪、莱可西丝、佐伊、莓、南斗、芮娜、赫莫菲斯、薇洛妮卡、格尔菲茵、阿格蕾娅、海伦",
				"2026年12月16日更新后-2026年12月31日23:59",
				"拉娜&奈美西斯·裂空&诺菈&南音&菲欧娜&凛夜 自选复刻：拉娜、奈美西斯·裂空、诺菈、南音、菲欧娜、凛夜",
				"2026年12月16日更新后-2027年1月20日04:59",
				"奈美西斯·曜影 限定订购：奈美西斯·曜影",
				"2026-12-16 12:00 ~ 2027-01-20 04:59"
			].join("\n"),
			JSON.stringify(recTof.bannerHover));
		check("gacha[] 3 条（key 前缀 tof:gacha；primary 带角色数组，hover 条目 title = 「池名：角色」；tz = Asia/Shanghai）",
			Array.isArray(recTof.gacha) && recTof.gacha.length === 3
			&& recTof.gacha[0].key === "tof:gacha:0" && recTof.gacha[0].source === "primary"
			&& recTof.gacha[0].title === "迎接永夜的黎明·自选UP"
			&& Array.isArray(recTof.gacha[0].roles) && recTof.gacha[0].roles.length === 12
			&& recTof.gacha[0].startTs === Date.UTC(2026, 11, 15, 22, 0)
			&& recTof.gacha[1].key === "tof:gacha:1" && recTof.gacha[1].source === "hover"
			&& recTof.gacha[1].title === "拉娜&奈美西斯·裂空&诺菈&南音&菲欧娜&凛夜 自选复刻：拉娜、奈美西斯·裂空、诺菈、南音、菲欧娜、凛夜"
			&& recTof.gacha[2].key === "tof:gacha:2" && recTof.gacha.every((x) => x.tz === "Asia/Shanghai"),
			JSON.stringify((recTof.gacha || []).map((x) => [x.key, x.source, x.title])));
		check("活动外显 = 榴实华礼罗盘·限时开启 / 12-16 06:00 ~ 12-31 23:59 / raw 逐字 / eventFail = null",
			recTof.event === "榴实华礼罗盘·限时开启" && recTof.eventDates === "12-16 06:00 ~ 12-31 23:59"
			&& recTof.eventDatesRaw === "2026年12月16日更新后-2026年12月31日23:59" && recTof.eventFail === null,
			JSON.stringify([recTof.event, recTof.eventDates, recTof.eventFail]));
		check("活动悬停逐字 7 行（活动单行式「名称 + 3 空格 + 档期」；相对表述印原文）",
			recTof.eventHover === [
				"榴实华礼罗盘·限时开启   2026年12月16日更新后-2026年12月31日23:59",
				"绵绵颂歌·限时复刻   2026-12-24 00:00 ~ 2027-01-07 23:59",
				"庆生赠礼·登录即送   2026年12月16日更新后-2027年1月20日04:59",
				"五周年登录福利   2026年12月16日更新后-2027年1月20日04:59",
				"迎接永夜的黎明·执行供给   2026年12月16日更新后-2027年1月20日04:59",
				"捧起初冬暖阳   2026年12月16日更新后-2027年1月20日04:59",
				"幸运翻翻乐   2026-12-25 12:00 ~ 2027-01-20 04:59"
			].join("\n"),
			JSON.stringify(recTof.eventHover));
		check("events[] 7 条（key 前缀 tof:event；primary / hover；tz = Asia/Shanghai）",
			Array.isArray(recTof.events) && recTof.events.length === 7
			&& recTof.events[0].key === "tof:event:0" && recTof.events[0].source === "primary"
			&& recTof.events[0].title === "榴实华礼罗盘·限时开启"
			&& recTof.events[0].startTs === Date.UTC(2026, 11, 15, 22, 0)
			&& recTof.events[6].key === "tof:event:6" && recTof.events[6].source === "hover"
			&& recTof.events.every((x) => x.tz === "Asia/Shanghai"),
			JSON.stringify((recTof.events || []).map((x) => [x.key, x.source])));
		calls3.length = 0;
		const r3b = await e3.refresh();
		check("稳态第 2 轮 = 1 次（只列表；详情按 URL 缓存 24h；两侧共用同一次选篇）",
			calls3.length === 1 && calls3[0] === L0 && (r3b.games.tof || {}).banner === recTof.banner
			&& (r3b.games.tof || {}).event === recTof.event,
			"requests=" + calls3.length + " " + JSON.stringify(calls3));

		// ── ⑦ 选篇翻页 / 陈旧停翻 ──
		const rootNoFormal = BODY3[L0].replace(/版本更新公告-正式服/g, "版本更新公告-跃迁服");
		TOF.tofBroadResetCache();
		const callsP = [];
		const rP = await engine3(Date.parse("2026-09-20T12:00:00+08:00"), callsP, null,
			{ [L0]: rootNoFormal, [D_63]: BODY3[D_64] }).refresh();
		const recP = rP.games.tof || {};
		check("选篇翻页：根页没有正式服那篇 ⇒ 继续翻 index1 取 6.3 正式服（请求 = 根页 + index1 + 那篇详情）",
			callsP.length === 3 && callsP[0] === L0 && callsP[1] === L1 && callsP[2] === D_63,
			"requests=" + callsP.length + " " + JSON.stringify(callsP));
		check("翻页后按那篇正文出数：卡池 = 芮娜·限定订购（同窗口复刻池的角色并进 roles）/ 活动 = 命运交叉的时空·执行供给",
			recP.banner === "芮娜·限定订购" && recP.roles === "芮娜、赫莫菲斯、薇洛妮卡、希佩尔、安托莉亚"
			&& recP.bannerDates === "09-16 12:00 ~ 10-28 04:59"
			&& recP.event === "命运交叉的时空·执行供给" && recP.eventDates === "09-16 06:00 ~ 10-28 04:59"
			&& recP.gachaFail === null && recP.eventFail === null,
			JSON.stringify([recP.banner, recP.roles, recP.event]));
		TOF.tofBroadResetCache();
		const callsS = [];
		const rS = await engine3(Date.parse("2027-03-01T12:00:00+08:00"), callsS, null, { [L0]: rootNoFormal }).refresh();
		check("陈旧停翻：本页最新一条已早于 40 天 ⇒ 只请求根页就判「当期没有」（不硬翻 3 页）",
			callsS.length === 1 && callsS[0] === L0
			&& ((rS.games.tof || {}).banner) === "" && String((((rS.games.tof || {}).gachaFail) || {}).kind) === "nomatch"
			&& String((((rS.games.tof || {}).eventFail) || {}).kind) === "nomatch",
			"requests=" + callsS.length + " " + JSON.stringify(callsS));

		// ── ⑧ 两侧各自判空（跃迁服那篇被选中：卡池 nomatch、活动照出）──
		const rootSwap = BODY3[L0].replace("6.6「迎接永夜的黎明」版本更新公告-跃迁服", "6.6「迎接永夜的黎明」版本更新公告-正式服");
		TOF.tofBroadResetCache();
		const rJ = await engine3(NOW3, null, null, { [L0]: rootSwap }).refresh();
		const recJ = rJ.games.tof || {};
		check("两侧各自判空：选中跃迁服那篇（0 池）⇒ 卡池 nomatch，**活动侧照常 7 条**（不互相丢弃）",
			recJ.banner === "" && String((recJ.gachaFail || {}).kind) === "nomatch"
			&& recJ.event === "榴实华礼罗盘·限时开启" && recJ.eventFail === null
			&& (recJ.events || []).length === 7
			&& (recJ.eventHover || "").includes("酒蛾醉恋罗盘·限时开启   2026-12-25 00:00 ~ 2027-01-06 23:59"),
			JSON.stringify([recJ.banner, recJ.gachaFail, recJ.event, (recJ.events || []).length]));

		// ── ⑨ 反证（结构变了要看得见；起点未知不产出；开服前 / 全结束 ⇒ nomatch）──
		check("详情反证：`{}` / 空串 / 只有 `<h1>` ⇒ `tof-broad-detail-changed:no-body`；只有正文没有标题 ⇒ `:no-title`",
			errOf3(() => TOF.tofBroadDetailOf({})) === "tof-broad-detail-changed:no-body"
			&& errOf3(() => TOF.tofBroadDetailOf("")) === "tof-broad-detail-changed:no-body"
			&& errOf3(() => TOF.tofBroadDetailOf("<h1>只有标题</h1>")) === "tof-broad-detail-changed:no-body"
			&& errOf3(() => TOF.tofBroadDetailOf('<div class="text_cont"><p>正文</p></div>')) === "tof-broad-detail-changed:no-title",
			JSON.stringify([errOf3(() => TOF.tofBroadDetailOf({})), errOf3(() => TOF.tofBroadDetailOf('<div class="text_cont"><p>正文</p></div>'))]));
		const noMaintBody = BODY3[D_66].replace("12月16日03:00-06:00", "12月16日");
		const dNoMaint = TOF.tofBroadDetailOf(noMaintBody, TZ_CN3);
		check("反证：页头没有维护时刻 ⇒ 「更新后」起点未知的小节**不产出**（13 → 6 条：1 池 + 5 活动），整篇不抛、不推定固定钟点",
			noMaintBody !== BODY3[D_66] && dNoMaint.items.length === 6
			&& dNoMaint.items.filter((x) => x.kind === "pool").length === 1
			&& dNoMaint.items.filter((x) => x.kind === "event").length === 5
			&& dNoMaint.items.every((x) => !/更新后/.test(x.raw)),
			JSON.stringify(dNoMaint.items.map((x) => x.name)));
		check("反向守卫：把「更新后」改成绝对时刻 12-16 06:00 ⇒ 13 条全回来，且与维护窗锚出来的起点逐字相同",
			(() => {
				const abs = TOF.tofBroadDetailOf(BODY3[D_66].replace(/2026年12月16日更新后/g, "2026年12月16日06:00"), TZ_CN3);
				const up = abs.items.filter((x) => /自选UP/.test(x.name))[0];
				return abs.items.length === 13 && !!up && up.startTs === pools66[1].startTs;
			})(), "absolute start equals anchored start");
		TOF.tofBroadResetCache();
		const rBefore = await engine3(Date.parse("2026-12-15T12:00:00+08:00"), null, null).refresh();
		check("反证（端到端）：6.6 的池 12-16 才开 ⇒ 12-15 跑出来两侧都是 nomatch（不提前假在期）",
			((rBefore.games.tof || {}).banner) === "" && String((((rBefore.games.tof || {}).gachaFail) || {}).kind) === "nomatch"
			&& ((rBefore.games.tof || {}).event) === "" && String((((rBefore.games.tof || {}).eventFail) || {}).kind) === "nomatch",
			JSON.stringify([(rBefore.games.tof || {}).gachaFail, (rBefore.games.tof || {}).eventFail]));
		TOF.tofBroadResetCache();
		const rEnd = await engine3(Date.parse("2027-03-01T12:00:00+08:00"), null, null).refresh();
		check("反证（端到端）：2027-03-01 全部档期都结束过 ⇒ 两侧 nomatch（不硬凑过期档期）",
			((rEnd.games.tof || {}).banner) === "" && String((((rEnd.games.tof || {}).gachaFail) || {}).kind) === "nomatch"
			&& ((rEnd.games.tof || {}).event) === "" && String((((rEnd.games.tof || {}).eventFail) || {}).kind) === "nomatch",
			JSON.stringify([(rEnd.games.tof || {}).gachaFail, (rEnd.games.tof || {}).eventFail]));
		TOF.tofBroadResetCache();
		const rDown = await engine3(NOW3, null, null, { [L0]: "{}", [D_66]: "{}" }).refresh();
		check("反证（端到端）：列表 `{}` / 详情 `{}` ⇒ 两侧都记 **down**（结构变了 ≠ 未公布）",
			String((((rDown.games.tof || {}).gachaFail) || {}).kind) === "down"
			&& String((((rDown.games.tof || {}).eventFail) || {}).kind) === "down",
			JSON.stringify([(rDown.games.tof || {}).gachaFail, (rDown.games.tof || {}).eventFail]));

		// ── ⑩ 旧源（gamenews）保留为**手动备选**：解析器与抓取器键都还在 ──
		const TOF_LIST = TOF.TOF_LIST_URL;
		const oldRows = TOF.tofListOf(FIX("tof-list"));
		const d65 = TOF.tofDetailOf(FIX("tof-detail-264766"), TZ_CN3);
		const d64o = TOF.tofDetailOf(FIX("tof-detail-264156"), TZ_CN3);
		check("旧源（备选）列表：3 条 264766 / 264156 / 263524，版本号 6.5 / 6.4 / 6.3，栏目逐字「[新闻]」，选篇 = 6.5",
			oldRows.length === 3 && oldRows.map((x) => x.id).join(",") === "264766,264156,263524"
			&& oldRows.map((x) => x.version).join(",") === "6.5,6.4,6.3" && oldRows.every((x) => x.label === "[新闻]")
			&& TOF.tofVersionRowOf(oldRows).id === "264766",
			JSON.stringify(oldRows.map((x) => [x.id, x.version, x.label])));
		check("旧源（备选）6.5 / 6.4 正文逐字：黑利·佩茵特 / 圣谕权杖 / 芮娜 / 破空（武器只在解析层，不进条目事实）",
			d65.pools.length === 1 && d65.pools[0].banner === "黑利·佩茵特订购活动" && d65.pools[0].role === "黑利·佩茵特"
			&& d65.pools[0].weapon === "圣谕权杖"
			&& d65.pools[0].startTs === Date.UTC(2026, 9, 28, 4, 0) && d65.pools[0].endTs === Date.UTC(2026, 11, 15, 20, 59)
			&& d64o.pools.length === 1 && d64o.pools[0].banner === "芮娜订购活动" && d64o.pools[0].role === "芮娜"
			&& d64o.pools[0].weapon === "破空"
			&& d64o.pools[0].startTs === Date.UTC(2026, 8, 16, 4, 0) && d64o.pools[0].endTs === Date.UTC(2026, 9, 27, 20, 59)
			&& TOF.tofPoolItemsOf(d65)[0].roles === "黑利·佩茵特" && !("weapon" in TOF.tofPoolItemsOf(d65)[0]),
			JSON.stringify([d65.pools[0], d64o.pools[0]]));
		check("旧源（备选）反证：列表 / 详情结构坏 ⇒ 抛错；抹掉「正式服活动时间」⇒ 0 个窗口（不进外显，不抛）",
			throws3(() => TOF.tofListOf({})) && throws3(() => TOF.tofListOf(""))
			&& throws3(() => TOF.tofListOf("<html><body>改版页</body></html>"))
			&& throws3(() => TOF.tofDetailOf({})) && throws3(() => TOF.tofDetailOf(""))
			&& TOF.tofDetailOf(FIX("tof-detail-264766").replace(/正式服活动时间/g, "活动时间"), TZ_CN3).pools.length === 0,
			"old source negatives");
		check("旧源抓取器仍是「认得」的：手动选中 `tof-gamenews` 时给出旧外显（6.5 那口池）",
			await (async () => {
				const OLD_NOW = Date.parse("2026-11-15T07:20:00+08:00");
				TOF.tofResetCache();
				const t = engine3(OLD_NOW, [], []).__test;
				const out = await t.GACHA_FETCHERS["tof-gamenews"](TOF_LIST, undefined, TZ_CN3, OLD_NOW);
				TOF.tofResetCache();
				return !!out && out.banner === "黑利·佩茵特订购活动" && out.roles === "黑利·佩茵特"
					&& out.bannerDates === "10-28 12:00 ~ 12-16 04:59"
					&& out.bannerDatesRaw === "2026年10月28日12:00-2026年12月16日04:59";
			})(), "old fetcher via alt key");
		TOF.tofBroadResetCache();
	}

	// ───────── ⑪ 2026-11-15：プリンセスコネクト！Re:Dive·日服（pcr-jp）─────────
	// 落点：`src/client/30-game-pcr-jp.js`（厂商级，一条来源；microCMS 官方公告）。
	// 夹具全部真抓（2026-11-15 16:36 JST）：
	//   · `pcr-jp-list`（filter 同时圈卡池 + 活动，20 条裁到 8 条）
	//   · `pcr-jp-detail-78691968`（当期ピックアップガチャ；body_html 按段落裁，保留两条**行内日期**陷阱）
	//   · `pcr-jp-detail-78578770`（当期活动 バトルスタジアム；保留 `※★獲得報酬は…14:59まで` 陷阱）
	//   · `pcr-jp-detail-14116419`（明日 11/16 才开的活动 ⇒ 抓到了但尚未在期）
	//   · `pcr-jp-detail-27607457`（复刻活动；**正文里没有整行区间** ⇒ 0 个窗口、不抛）
	//   · `pcr-jp-detail-80995963`（11月深淵討伐戦 開催中；窗口 11-03 ~ 11-09 **已结束** ⇒ 封存反证用）
	// 时间断言一律 `Date.UTC(...)` 手算（JST 墙钟 −9h），UTC / +08 两道门禁跑同一份期望值。
	section("2026-11-15 公主连结·日服（pcr-jp）：microCMS 真夹具逐字 + 请求预算 + 缓存封存 + 反证");
	{
		const PCRJ = T.parsers["pcr-jp"];
		const TZ_JP4 = "Asia/Tokyo";
		const JP_LIST = PCRJ.PCR_JP_LIST_URL;
		const JP_D = (id) => PCRJ.PCR_JP_DETAIL_BASE + id;
		const JP_D_78691968 = JP_D("78691968");
		const JP_D_78578770 = JP_D("78578770");
		const JP_D_14116419 = JP_D("14116419");
		const JP_D_27607457 = JP_D("27607457");
		const JP_D_80995963 = JP_D("80995963");
		const ALL_IDS4 = T.SOURCES.map((x) => x.id);
		const BODY4 = {
			[JP_LIST]: FIX("pcr-jp-list"),
			[JP_D_78691968]: FIX("pcr-jp-detail-78691968"),
			[JP_D_78578770]: FIX("pcr-jp-detail-78578770"),
			[JP_D_14116419]: FIX("pcr-jp-detail-14116419"),
			[JP_D_27607457]: FIX("pcr-jp-detail-27607457"),
			[JP_D_80995963]: FIX("pcr-jp-detail-80995963")
		};
		const resp4 = (body) => ({ ok: true, status: 200, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) });
		// 记账 transport：`sink` = 实际发出去的地址；`heads` = 每个直连请求的头（证明带了 microCMS key）；
		// 代理出口**故意抛**（本条实测 ACAO * ⇒ 必须直连；真走代理会在这里炸出来）
		const transport4 = (sink, heads, overrides) => ({
			async fetchRaw(u, opts) {
				const url = String(u);
				if (sink) sink.push(url);
				if (heads) heads.push({ url, headers: Object.assign({}, (opts && opts.headers) || {}) });
				if (overrides && overrides[url] != null) return resp4(overrides[url]);
				if (BODY4[url] != null) return resp4(BODY4[url]);
				throw new Error("pcr-jp 用例没有这个 URL 的夹具：" + url);
			},
			async fetchViaProxy(u) { throw new Error("pcr-jp 实测 ACAO * ⇒ 走直连（mode=direct），不该用代理：" + u); }
		});
		const engine4 = (now, sink, heads, overrides) => createEngine({
			transport: transport4(sink, heads, overrides),
			storage: makeStore({ hidden: ALL_IDS4.filter((id) => id !== "pcr-jp"), shown: ["pcr-jp"] }),
			now: () => now,
			timer: { setTimeout, clearTimeout }
		});
		// 夹具抓取那天（2026-11-15）16:30 JST：バトルスタジアム 20:59 才收、エルピス討魔戦線 明日才开
		const NOW4 = Date.parse("2026-11-15T16:30:00+09:00");

		// ── ① 注册 ──
		const srcJp = srcOf("pcr-jp");
		check("pcr-jp 注册：卡池与活动**同一条**列表 URL；两侧标签逐字「官网公告（日文）」；tz = Asia/Tokyo；出厂默认展示",
			!!srcJp && srcJp.url === JP_LIST && srcJp.eventUrl === JP_LIST
			&& srcJp.source === "官网公告（日文）" && srcJp.eventSource === "官网公告（日文）"
			&& srcJp.tz === TZ_JP4 && srcJp.defaultHidden === false
			&& srcJp.name === "公主连结Re:Dive·日服",
			srcJp ? JSON.stringify([srcJp.url, srcJp.eventUrl, srcJp.source, srcJp.tz, srcJp.name]) : "缺失");
		check("pcr-jp 有配色（与 pcr-tw 同族但不同色）、id 全局唯一；两个抓取器都登记了",
			!!srcJp && /^#[0-9A-F]{6}$/i.test(String(srcJp.color))
			&& srcJp.color !== (srcOf("pcr-tw") || {}).color
			&& new Set(ALL_IDS4).size === ALL_IDS4.length
			&& typeof T.GACHA_FETCHERS["pcr-jp"] === "function"
			&& !!(T.EVENT_FETCHERS["pcr-jp"] && typeof T.EVENT_FETCHERS["pcr-jp"].default === "function"),
			JSON.stringify([srcJp && srcJp.color, (srcOf("pcr-tw") || {}).color, new Set(ALL_IDS4).size, ALL_IDS4.length]));
		check("pcr-jp 列表地址：filters 同时圈卡池（title contains ガチャ）与活动（categories contains イベント）+ orders=-display_date",
			/\/api\/v1\/news\?filters=/.test(JP_LIST)
			&& decodeURIComponent(JP_LIST).includes("title[contains]ガチャ[or]categories[contains]イベント")
			&& JP_LIST.includes("orders=-display_date") && JP_LIST.includes("fields=id,title,categories,display_date")
			&& PCRJ.PCR_JP_SOURCE_LABEL === "官网公告（日文）" && PCRJ.PCR_JP_TZ === TZ_JP4,
			JP_LIST);

		// ── ② 列表：kind 分类（本命池 / 活动 / 已结束 / 其他）──
		const jpRows = PCRJ.pcrJpListOf(JSON.parse(BODY4[JP_LIST]));
		check("pcr-jp 列表：8 条，顺序 = 源站（`orders=-display_date`，本地不再排）",
			jpRows.length === 8
			&& jpRows.map((x) => x.id).join(",") === "14116419,34574244,27607457,78691968,99142261,78578770,80995963,70706490",
			JSON.stringify(jpRows.map((x) => x.id)));
		check("pcr-jp 列表 kind：`ピックアップガチャ`=gacha / `イベント` 分类=event / 标题写「終了」=ended / 其余=other",
			jpRows.find((x) => x.id === "78691968").kind === "gacha"
			&& jpRows.find((x) => x.id === "34574244").kind === "other"
			&& jpRows.find((x) => x.id === "14116419").kind === "event"
			&& jpRows.find((x) => x.id === "99142261").kind === "ended"
			&& jpRows.find((x) => x.id === "78578770").kind === "event",
			JSON.stringify(jpRows.map((x) => [x.id, x.kind])));
		check("pcr-jp 分类反证：`マスターピースつき ★3確定プラチナガチャ` / `選べるプライズガチャ` / `10回目ピックアップキャラ出現率3倍ガチャ` 都**不是**本命池",
			PCRJ.pcrJpKindOf("「マスターピースつき ★3確定プラチナガチャ」開催！", ["お知らせ"]) === "other"
			&& PCRJ.pcrJpKindOf("「選べるプライズガチャ」開催！【2026/11/10(火) 12:30 追記】", ["お知らせ"]) === "other"
			&& PCRJ.pcrJpKindOf("「10回目ピックアップキャラ出現率3倍ガチャ」開催！", ["お知らせ"]) === "other"
			&& PCRJ.pcrJpKindOf("プリンセスフェスガチャ開催！！限定キャラ「アグライア」登場！", ["お知らせ"]) === "gacha");
		check("pcr-jp 已结束标题带【追記】后缀也认（`開催期間終了！【2026/10/31(土) 13:00 追記】`）",
			PCRJ.pcrJpKindOf("「10月クランバトル」開催期間終了！【2026/10/31(土) 13:00 追記】", ["イベント"]) === "ended"
			&& PCRJ.pcrJpKindOf("復刻ストーリーイベント「Summer Anemos, Summer Qualia」開催終了！", ["イベント"]) === "ended");

		// ── ③ 详情：`■アンカー + 下一行整行区间`（行内日期陷阱不认）──
		const d786 = PCRJ.pcrJpDetailOf(JSON.parse(BODY4[JP_D_78691968]), TZ_JP4);
		check("pcr-jp 详情 78691968：窗口 1 条（`※…の開催期間は2026/11/10…～ 11/16…までです。` 那类**行内日期**不算）",
			d786.windows.length === 1 && d786.windows[0].label === "ピックアップガチャ",
			JSON.stringify(d786.windows.map((x) => x.label)));
		check("pcr-jp 详情 78691968：起止 = 2026-11-10 12:00 ~ 11-30 11:59 JST（UTC 手算 03:00 / 02:59）",
			d786.windows[0].startTs === Date.UTC(2026, 10, 10, 3, 0)
			&& d786.windows[0].endTs === Date.UTC(2026, 10, 30, 2, 59),
			JSON.stringify([d786.windows[0].startTs, d786.windows[0].endTs]));
		check("pcr-jp 详情 78691968：raw 保留源站原文（含 `(曜日)` 与全角 ～）、display 是补全后的可读文本",
			d786.windows[0].raw === "2026/11/10(火) 12:00 ～ 2026/11/30(月) 11:59"
			&& d786.windows[0].display === "11-10 12:00 ~ 11-30 11:59",
			JSON.stringify([d786.windows[0].raw, d786.windows[0].display]));
		check("pcr-jp 区间解析：行内日期**不**算窗口；结束年可省且跨年补到次年；`〜` 分隔符也认",
			PCRJ.pcrJpWindowOf("※開催期間は2026/11/10(火) 12:00 ～ 2026/11/16(月) 11:59までです。", TZ_JP4) === null
			&& (() => {
				const w = PCRJ.pcrJpWindowOf("2026/12/28(月) 12:00 ～ 01/05(月) 11:59", TZ_JP4);
				return !!w && w.startTs === Date.UTC(2026, 11, 28, 3, 0) && w.endTs === Date.UTC(2027, 0, 5, 2, 59);
			})()
			&& (() => {
				const w = PCRJ.pcrJpWindowOf("2026/11/10(日) 12:00〜2026/11/30(月) 11:59", TZ_JP4);
				return !!w && w.endTs === Date.UTC(2026, 10, 30, 2, 59);
			})(),
			JSON.stringify(PCRJ.pcrJpWindowOf("2026/12/28(月) 12:00 ～ 01/05(月) 11:59", TZ_JP4)));
		check("pcr-jp 卡池条目事实：banner「ピックアップガチャ」+ 角色「ラッキーライラック」+ isMain",
			(() => {
				const its = PCRJ.pcrJpPoolItemsOf(d786);
				return its.length === 1 && its[0].banner === "ピックアップガチャ"
					&& its[0].roles === "ラッキーライラック" && its[0].isMain === true;
			})(),
			JSON.stringify(PCRJ.pcrJpPoolItemsOf(d786)));

		// ── ④ 活动详情：`■開催期間` 是通用锚点 ⇒ 名字走标题派生；无整行区间 ⇒ 0 窗口（不抛）──
		const d785 = PCRJ.pcrJpDetailOf(JSON.parse(BODY4[JP_D_78578770]), TZ_JP4);
		const d141 = PCRJ.pcrJpDetailOf(JSON.parse(BODY4[JP_D_14116419]), TZ_JP4);
		const d276 = PCRJ.pcrJpDetailOf(JSON.parse(BODY4[JP_D_27607457]), TZ_JP4);
		check("pcr-jp 详情 78578770：`■開催期間` 剥完是空 ⇒ label 留空；起止 11-09 12:00 ~ 11-15 20:59 JST",
			d785.windows.length === 1 && d785.windows[0].label === ""
			&& d785.windows[0].startTs === Date.UTC(2026, 10, 9, 3, 0)
			&& d785.windows[0].endTs === Date.UTC(2026, 10, 15, 11, 59),
			JSON.stringify(d785.windows));
		check("pcr-jp 活动名：没有引号就剥 `開催中！` ⇒「バトルスタジアム」；有引号就留引号内",
			PCRJ.pcrJpEventNameOf("バトルスタジアム開催中！") === "バトルスタジアム"
			&& PCRJ.pcrJpEventNameOf("「エルピス討魔戦線」開催決定！") === "エルピス討魔戦線"
			&& PCRJ.pcrJpEventNameOf("「11月深淵討伐戦」開催期間終了！") === "11月深淵討伐戦",
			JSON.stringify([PCRJ.pcrJpEventNameOf("バトルスタジアム開催中！"), PCRJ.pcrJpEventNameOf("「エルピス討魔戦線」開催決定！")]));
		check("pcr-jp 活动名：`復刻ストーリーイベント「…」開催決定！` ⇒ 引号内（不被整句带跑）",
			PCRJ.pcrJpEventNameOf(d276.title).startsWith("【『I Wish』後伝】")
			&& PCRJ.pcrJpEventNameOf(d276.title).includes("掴み取るこの手で"),
			PCRJ.pcrJpEventNameOf(d276.title));
		check("pcr-jp 详情 14116419（明日才开）窗口解得出、但**不覆盖 NOW** ⇒ 端到端不进外显（见下）",
			d141.windows.length === 1
			&& d141.windows[0].startTs === Date.UTC(2026, 10, 16, 3, 0)
			&& d141.windows[0].endTs === Date.UTC(2026, 10, 21, 19, 59),
			JSON.stringify(d141.windows));
		check("pcr-jp 详情 27607457：正文没有任何整行区间（只有 `11/17(火) 12:00から` 前瞻句）⇒ 0 窗口、**不抛**",
			d276.windows.length === 0 && PCRJ.pcrJpEventItemsOf(d276).length === 0,
			JSON.stringify(d276.windows));
		check("pcr-jp 详情 80995963（11月深淵討伐戦）：窗口照样解得出来（11-03 12:00 ~ 11-09 04:59 JST）——在期与否由载荷判",
			(() => {
				const d = PCRJ.pcrJpDetailOf(JSON.parse(BODY4[JP_D_80995963]), TZ_JP4);
				return d.windows.length === 1 && d.windows[0].label === ""
					&& d.windows[0].endTs === Date.UTC(2026, 10, 8, 19, 59);
			})(),
			JSON.stringify(PCRJ.pcrJpDetailOf(JSON.parse(BODY4[JP_D_80995963]), TZ_JP4).windows));
		check("pcr-jp 活动条目事实：event 名来自标题、category 留空（不把粗分类 `イベント` 塞进事实）",
			(() => {
				const its = PCRJ.pcrJpEventItemsOf(d785);
				return its.length === 1 && its[0].event === "バトルスタジアム" && its[0].category === "";
			})(),
			JSON.stringify(PCRJ.pcrJpEventItemsOf(d785)));

		// ── ⑤ 端到端 + 请求预算（列表 1 + 卡池详情 1 + 活动详情 3 = 首轮 5；稳态 1）──
		PCRJ.pcrJpResetCache();
		const calls4 = [];
		const heads4 = [];
		const e4 = engine4(NOW4, calls4, heads4);
		const r4 = await e4.refresh();
		const recJp = r4.games["pcr-jp"] || {};
		check("pcr-jp 首轮请求 = 5 次（列表 1 + 78691968 卡池 1 + 活动 14116419/27607457/78578770 各 1；命中当期即停 ⇒ 80995963/70706490 不取）",
			calls4.length === 5
			&& calls4.filter((u) => u === JP_LIST).length === 1
			&& calls4.filter((u) => u === JP_D_78691968).length === 1
			&& calls4.filter((u) => u === JP_D_14116419).length === 1
			&& calls4.filter((u) => u === JP_D_27607457).length === 1
			&& calls4.filter((u) => u === JP_D_78578770).length === 1
			&& calls4.indexOf(JP_D("80995963")) < 0 && calls4.indexOf(JP_D("34574244")) < 0
			&& calls4.indexOf(JP_D("99142261")) < 0,
			"requests=" + calls4.length + " " + JSON.stringify(calls4));
		check("pcr-jp 每个请求都带了 `X-MICROCMS-API-KEY`（microCMS 必需；漏了会 401）",
			heads4.length === 5 && heads4.every((x) => x.headers["X-MICROCMS-API-KEY"] === PCRJ.PCR_JP_API_KEY),
			JSON.stringify(heads4.slice(0, 2)));
		check("pcr-jp 卡池外显 = 泛名「ピックアップガチャ」让位给具体角色名 ラッキーライラック / 11-10 12:00 ~ 11-30 11:59",
			recJp.banner === "ラッキーライラック" && recJp.roles === "ラッキーライラック"
			&& recJp.bannerDates === "11-10 12:00 ~ 11-30 11:59"
			&& recJp.bannerDatesRaw === "2026/11/10(火) 12:00 ～ 2026/11/30(月) 11:59"
			&& recJp.gachaFail === null,
			JSON.stringify([recJp.banner, recJp.roles, recJp.bannerDates, recJp.bannerDatesRaw]));
		check("pcr-jp 活动外显 = バトルスタジアム / 11-09 12:00 ~ 11-15 20:59（エルピス討魔戦線 明日才开 ⇒ 不进外显）",
			recJp.event === "バトルスタジアム"
			&& recJp.eventDates === "11-09 12:00 ~ 11-15 20:59"
			&& recJp.eventDatesRaw === "2026/11/09(月) 12:00 ～ 2026/11/15(日) 20:59"
			&& recJp.eventFail === null,
			JSON.stringify([recJp.event, recJp.eventDates, recJp.eventFail]));
		check("pcr-jp gacha[] 1 条 / events[] 1 条（各只有 1 条在期 ⇒ 不设悬停；key 前缀 pcr-jp；绝对时刻 + tz）",
			Array.isArray(recJp.gacha) && recJp.gacha.length === 1
			&& recJp.gacha[0].key === "pcr-jp:gacha:0" && recJp.gacha[0].title === "ピックアップガチャ"
			&& recJp.gacha[0].show === "ラッキーライラック"
			&& recJp.gacha[0].startTs === Date.UTC(2026, 10, 10, 3, 0)
			&& recJp.gacha[0].endTs === Date.UTC(2026, 10, 30, 2, 59)
			&& recJp.gacha[0].tz === TZ_JP4 && !recJp.bannerHover
			&& Array.isArray(recJp.events) && recJp.events.length === 1
			&& recJp.events[0].key === "pcr-jp:event:0" && recJp.events[0].title === "バトルスタジアム"
			&& recJp.events[0].endTs === Date.UTC(2026, 10, 15, 11, 59) && !recJp.eventHover,
			JSON.stringify([(recJp.gacha || []).map((x) => [x.key, x.title, x.startTs, x.endTs]), (recJp.events || []).map((x) => [x.key, x.title]), recJp.bannerHover, recJp.eventHover]));
		// 稳态：详情全进缓存 ⇒ 只发列表
		calls4.length = 0;
		const r4b = await e4.refresh();
		check("pcr-jp 稳态第 2 轮 = 1 次（只列表；详情按 id 缓存 24h）",
			calls4.length === 1 && calls4[0] === JP_LIST
			&& (r4b.games["pcr-jp"] || {}).banner === recJp.banner
			&& (r4b.games["pcr-jp"] || {}).event === recJp.event,
			"requests=" + calls4.length + " " + JSON.stringify(calls4));

		// ── ⑥ 缓存语义（TTL 24h / 已结束永久封存 = "已结束不再取"）──
		check("pcr-jp 缓存判定：null / 超 TTL 且未封存 ⇒ 不可用；TTL 内 / 已封存 ⇒ 可用",
			PCRJ.pcrJpCacheValidOf(null, NOW4) === false
			&& PCRJ.pcrJpCacheValidOf({ at: NOW4 - 25 * 3600 * 1000, value: { windows: [] }, sealed: false }, NOW4) === false
			&& PCRJ.pcrJpCacheValidOf({ at: NOW4 - 3600 * 1000, value: { windows: [] }, sealed: false }, NOW4) === true
			&& PCRJ.pcrJpCacheValidOf({ at: NOW4 - 400 * 24 * 3600 * 1000, value: { windows: [{}] }, sealed: true }, NOW4) === true);
		check("pcr-jp 封存判定：有窗口且全部 endTs<=抓取时刻 ⇒ 封存；还有未来窗口 / 没有窗口 ⇒ 不封存",
			PCRJ.pcrJpCacheSealedOf({ windows: [{ endTs: NOW4 - 1 }] }, NOW4) === true
			&& PCRJ.pcrJpCacheSealedOf({ windows: [{ endTs: NOW4 - 1 }, { endTs: NOW4 + 1 }] }, NOW4) === false
			&& PCRJ.pcrJpCacheSealedOf({ windows: [] }, NOW4) === false);
		// 端到端：11/23 12:00 JST 时活动窗口全过期 ⇒ 首轮抓完当场封存；+25h（超 TTL）只重取"未封存"的那些。
		// ⚠️ 必须用**同一台引擎**（缓存是每引擎一份）：now 走可变闭包，第 2 轮把时钟拨后 25h。
		PCRJ.pcrJpResetCache();
		const NOW_SEALED = Date.parse("2026-11-23T12:00:00+09:00");
		let nowSealed = NOW_SEALED;
		const callsSealed = [];
		const eSealed = createEngine({
			transport: transport4(callsSealed, null, null),
			storage: makeStore({ hidden: ALL_IDS4.filter((id) => id !== "pcr-jp"), shown: ["pcr-jp"] }),
			now: () => nowSealed,
			timer: { setTimeout, clearTimeout }
		});
		await eSealed.refresh();
		check("pcr-jp 封存①：11/23 首轮 = 6 次（列表 1 + 卡池 1 + 活动 4：当晚无当期 ⇒ 不提前收，4 篇都抓）",
			callsSealed.length === 6
			&& callsSealed.indexOf(JP_D_14116419) >= 0 && callsSealed.indexOf(JP_D_78578770) >= 0
			&& callsSealed.indexOf(JP_D("80995963")) >= 0,
			"requests=" + callsSealed.length + " " + JSON.stringify(callsSealed));
		callsSealed.length = 0;
		nowSealed = NOW_SEALED + 25 * 3600 * 1000;
		await eSealed.refresh();
		check("pcr-jp 封存②：超 TTL 后**已结束的 14116419 / 78578770 / 80995963 不再取**（只重取未封存的 27607457 + 仍在期的卡池）",
			callsSealed.length === 3
			&& callsSealed.filter((u) => u === JP_LIST).length === 1
			&& callsSealed.indexOf(JP_D_14116419) < 0 && callsSealed.indexOf(JP_D_78578770) < 0
			&& callsSealed.indexOf(JP_D_80995963) < 0
			&& callsSealed.indexOf(JP_D_27607457) >= 0 && callsSealed.indexOf(JP_D_78691968) >= 0,
			"requests=" + callsSealed.length + " " + JSON.stringify(callsSealed));

		// ── ⑦ 反证（结构变了要看得见；抹掉时间锚点 ⇒ 不进外显）──
		const throws4 = (fn) => { try { fn(); return false; } catch { return true; } };
		check("pcr-jp 反证：列表 `{}` / 空串 / 数组 / 没有 contents / contents 里一条可用行都没有 ⇒ 抛错（不是 nomatch）",
			throws4(() => PCRJ.pcrJpListOf({})) && throws4(() => PCRJ.pcrJpListOf(""))
			&& throws4(() => PCRJ.pcrJpListOf([])) && throws4(() => PCRJ.pcrJpListOf({ contents: "x" }))
			&& throws4(() => PCRJ.pcrJpListOf({ contents: [] })));
		check("pcr-jp 反证：详情 `{}` / 空串 / 没有 body_html / body_html 不是非空字符串 / 正文抽不出行 ⇒ 抛错",
			throws4(() => PCRJ.pcrJpDetailOf({})) && throws4(() => PCRJ.pcrJpDetailOf(""))
			&& throws4(() => PCRJ.pcrJpDetailOf([])) && throws4(() => PCRJ.pcrJpDetailOf({ body_html: "" }))
			&& throws4(() => PCRJ.pcrJpDetailOf({ body_html: 123 }))
			&& throws4(() => PCRJ.pcrJpDetailOf({ body_html: "<p></p>" })));
		// 抹掉时间锚点（把全角 `～` 换成 `から`）⇒ 这篇 0 个窗口（不进外显，但**不抛**）
		const noRange4 = BODY4[JP_D_78691968].replace(/～/g, "から");
		check("pcr-jp 反证：抹掉区间分隔符 ⇒ 这篇 0 个窗口（不进外显，也不算失败）",
			PCRJ.pcrJpDetailOf(JSON.parse(noRange4), TZ_JP4).windows.length === 0
			&& PCRJ.pcrJpPoolItemsOf(PCRJ.pcrJpDetailOf(JSON.parse(noRange4), TZ_JP4)).length === 0,
			JSON.stringify(PCRJ.pcrJpDetailOf(JSON.parse(noRange4), TZ_JP4).windows));
		PCRJ.pcrJpResetCache();
		const eNoRange4 = engine4(NOW4, null, null, { [JP_D_78691968]: noRange4 });
		const rNoRange4 = await eNoRange4.refresh();
		check("pcr-jp 反证（端到端）：卡池那篇没有窗口 ⇒ 卡池如实 nomatch（活动侧不受影响、照常出）",
			((rNoRange4.games["pcr-jp"] || {}).banner) === ""
			&& String((((rNoRange4.games["pcr-jp"] || {}).gachaFail) || {}).kind) === "nomatch"
			&& (rNoRange4.games["pcr-jp"] || {}).event === "バトルスタジアム",
			JSON.stringify([(rNoRange4.games["pcr-jp"] || {}).banner, (rNoRange4.games["pcr-jp"] || {}).gachaFail, (rNoRange4.games["pcr-jp"] || {}).event]));
		// 详情全失败（源站回 `{}`）⇒ 两侧都记 down（抓取失败 ≠ 未公布）
		PCRJ.pcrJpResetCache();
		const eDown4 = engine4(NOW4, null, null, {
			[JP_D_78691968]: "{}", [JP_D_14116419]: "{}", [JP_D_27607457]: "{}",
			[JP_D_78578770]: "{}", [JP_D_80995963]: "{}"
		});
		const rDown4 = await eDown4.refresh();
		check("pcr-jp 反证（端到端）：四篇活动详情 + 卡池详情都回 `{}` ⇒ 卡池与活动都记 **down**（不是 nomatch）",
			String((((rDown4.games["pcr-jp"] || {}).gachaFail) || {}).kind) === "down"
			&& String((((rDown4.games["pcr-jp"] || {}).eventFail) || {}).kind) === "down",
			JSON.stringify([(rDown4.games["pcr-jp"] || {}).gachaFail, (rDown4.games["pcr-jp"] || {}).eventFail]));
		PCRJ.pcrJpResetCache();
		const eListDown4 = engine4(NOW4, null, null, { [JP_LIST]: "{}" });
		const rListDown4 = await eListDown4.refresh();
		check("pcr-jp 反证（端到端）：列表 `{}` ⇒ 两侧都记 **down**",
			String((((rListDown4.games["pcr-jp"] || {}).gachaFail) || {}).kind) === "down"
			&& String((((rListDown4.games["pcr-jp"] || {}).eventFail) || {}).kind) === "down",
			JSON.stringify([(rListDown4.games["pcr-jp"] || {}).gachaFail, (rListDown4.games["pcr-jp"] || {}).eventFail]));
		// 11/23：活动窗口全过期、卡池仍在期 ⇒ 活动侧如实 nomatch（不硬凑过期档期），卡池照常出
		PCRJ.pcrJpResetCache();
		const eLate = engine4(NOW_SEALED, null, null);
		const rLate = await eLate.refresh();
		check("pcr-jp 反证（端到端）：11/23 活动全过期 ⇒ 活动如实 nomatch；卡池仍在期照样外显",
			(rLate.games["pcr-jp"] || {}).event === ""
			&& String((((rLate.games["pcr-jp"] || {}).eventFail) || {}).kind) === "nomatch"
			&& (rLate.games["pcr-jp"] || {}).banner === "ラッキーライラック"
			&& (rLate.games["pcr-jp"] || {}).gachaFail === null,
			JSON.stringify([(rLate.games["pcr-jp"] || {}).event, (rLate.games["pcr-jp"] || {}).eventFail, (rLate.games["pcr-jp"] || {}).banner]));
		// 夹具 meta 的 URL 与抓取链对得上（防止换了接口没换夹具）
		check("pcr-jp 夹具 meta.url = 列表地址 / 详情地址（夹具与抓取链对得上）",
			JSON.parse(readFileSync(new URL("./fixtures/pcr-jp-list/response.txt.meta.json", import.meta.url), "utf8")).url === JP_LIST
			&& JSON.parse(readFileSync(new URL("./fixtures/pcr-jp-detail-78691968/response.txt.meta.json", import.meta.url), "utf8")).url === JP_D_78691968,
			JP_LIST);
	}
}
