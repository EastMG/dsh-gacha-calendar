// test/cases-wd-hlr.mjs —— 未定事件簿（米游社公告）+ 时空中的绘旅人（官网新闻）2026-11-09 晚接入
//
// ── 本段守什么 ──
//   ① 注册：`wd` / `hlr` 两侧都有 url + eventUrl + 来源标签，出厂 `defaultHidden: false`
//      （两侧都有来源 ⇒ 出厂展示；2026-11-19 口径）；
//   ② `wd` 卡池：真夹具 `wd-miyoushe-list` + `wd-miyoushe-detail-79191336`，
//      逐字断言 池名 / 角色（思绪名）/ 档期 / 源站原文 / 绝对时刻 / 悬停 / `gacha[]`；
//      「11月5日更新后」那一池（`79308001`）**不进外显**（startTs=null），只出现在悬停里；
//   ③ `wd` 活动：当期活动逐字（`79207926`），两条「更新后」活动只在悬停里；
//   ④ 单侧失败不影响另一侧（卡池详情 500 ⇒ gachaFail=down，event 照常产出）；
//   ⑤ `hlr` 卡池 + 活动：真夹具 `hlr-official-list` + 3 篇详情，逐字断言 画廊名 / SSR 画灵 / 起止；
//   ⑥ `hlr` 缺年份补年：真跨年夹具 `hlr-official-detail-20251229`（2025-12-27 ~ 2026-01-05）；
//   ⑦ 反向证明（纯函数）：把关键标记拿掉 ⇒ 解析器**返回空**，不是硬凑一条；
//   ⑧ `hlr` **真机现状**（2026-11-09）：官网新闻首页最新一篇 = 2026-11-05「怪谈：时融」，
//      该期 11-07 05:00 已结束 ⇒ 卡池/活动都如实 null。这条钉的是「nomatch = 活动空窗期，
//      不是解析坏了」：⑤ 用的是**期内的 now（11-05 12:00）**，只看 ⑤ 会误以为真机也出数据。
//   ⑩ 2026-11-11：学院公告**首页 + 第 2 页**合并（11-09 新增 4 条把 10/1 公告挤到 index_2 ⇒ 旧实现空窗）；
//      反向证明 = 第 2 页失败 ⇒ null；旧首页夹具候选够用 ⇒ 不请求第 2 页（够用即停）。
//
// 夹具全部真抓（2026-11-09 晚），裁剪规则写在各自 `response.txt.meta.json` 的 `trim` 字段里。
// 时间断言一律写绝对毫秒（`Date.UTC` 手算），UTC 与 +08 两道门禁跑同一份期望值。

import { createEngine } from "../packages/core/core.mjs";
import { check, section, fixtureBody, assertHoverConvention } from "./harness.mjs";
import { T } from "./load.mjs";

const TZ_CN = "Asia/Shanghai";
const FIX = (dir) => fixtureBody("fixture:" + dir, { ["fixture:" + dir]: dir + "/response.txt" });

const WD = T.parsers.wd;
const HLR = T.parsers.hlr;

// ── 夹具 ─────────────────────────────────────────────────────────────────────
const B = {
	wdList: FIX("wd-miyoushe-list"),
	wdDetails: {
		"79191336": FIX("wd-miyoushe-detail-79191336"),
		"79308001": FIX("wd-miyoushe-detail-79308001"),
		"79361917": FIX("wd-miyoushe-detail-79361917"),
		"79327803": FIX("wd-miyoushe-detail-79327803"),
		"79287295": FIX("wd-miyoushe-detail-79287295"),
		"79207926": FIX("wd-miyoushe-detail-79207926")
	},
	hlrList: FIX("hlr-official-list"),
	hlrUpdateList: FIX("hlr-update-list"),
	hlrDetails: {
		"20261105/30882_1318851": FIX("hlr-official-detail-20261105"),
		"20261014/30882_1316576": FIX("hlr-official-detail-20261014"),
		"20260929/30882_1315388": FIX("hlr-official-detail-20260929"),
		"20251229/30882_1279222": FIX("hlr-official-detail-20251229"),
		// 学院公告（2026-11-10 新增）：每周一条；10/1 那篇里有 10-09 ~ 11-20 的长窗口（缱绻假日）
		"20261104/30883_1318708": FIX("hlr-update-detail-20261104-1318708"),
		"20261104/30883_1318707": FIX("hlr-update-detail-20261104-1318707"),
		"20261104/30883_1318706": FIX("hlr-update-detail-20261104-1318706"),
		"20261010/30883_1316284": FIX("hlr-update-detail-20261010-1316284"),
		"20261010/30883_1316283": FIX("hlr-update-detail-20261010-1316283")
	}
};

// ── 抓取时刻 ──
// wd：夹具抓取时刻（2026-11-09 22:43 +08）—— 轮替池 10-30 ~ 11-13 在期，周边活动 10-31 ~ 11-20 在期
const NOW_WD = Date.parse("2026-11-09T22:43:00+08:00");
// hlr：最新活动「怪谈：时融」10-31 ~ 11-07 在期（用 11-05 12:00 +08 断言）
const NOW_HLR = Date.parse("2026-11-05T12:00:00+08:00");
// hlr 真机时刻（2026-11-09 23:15 +08）：官方通稿那一期已结束，学院公告里的「缱绻假日」覆盖当前
const NOW_HLR_REAL = Date.parse("2026-11-09T23:15:00+08:00");

function pickBody(url) {
	const u = String(url).replace(/[?&]origin=\*/, "");
	if (u === WD.WD_LIST_URL) return B.wdList;
	const wd = /getPostFull\?post_id=(\d+)/.exec(u);
	if (wd) {
		const body = B.wdDetails[wd[1]];
		if (!body) throw new Error("没有这个 wd 正文的夹具：" + u);
		return body;
	}
	if (u === HLR.HLR_LIST_URL) return B.hlrList;
	if (u === HLR.HLR_UPDATE_LIST_URL) return B.hlrUpdateList;
	const hlr = /\/news\/(?:official|update)\/(\d{8}\/3088\d_\d+)\.html/.exec(u);
	if (hlr) {
		const body = B.hlrDetails[hlr[1]];
		if (!body) throw new Error("没有这个 hlr 正文的夹具：" + u);
		return body;
	}
	throw new Error("wd/hlr 用例没有这个 URL 的夹具：" + u);
}

// 记账 transport：sink 收 { url, referer }；`failDetail` 可让指定 post_id 的详情 500（验证单侧失败）
function makeTransport(sink, failDetail) {
	const rec = (url, referer) => { if (sink) sink.push({ url: String(url), referer: referer || "" }); };
	return {
		async fetchRaw(url) {
			rec(url, "");
			const body = pickBody(url);
			return { ok: true, status: 200, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) };
		},
		async fetchViaProxy(url, opts) {
			rec(url, opts && opts.referer);
			if (failDetail && failDetail.test(String(url))) throw new Error("http-500");
			return pickBody(url);
		}
	};
}
const makeStore = () => {
	const m = new Map();
	return { map: m, async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } };
};
const engineAt = (now, sink, failDetail) => createEngine({
	transport: makeTransport(sink, failDetail),
	storage: makeStore(),
	now: () => now,
	timer: { setTimeout, clearTimeout }
});
const srcOf = (id) => T.SOURCES.find((s) => s.id === id) || null;

export default async function runWdHlr() {
	// ─────────────────────① 注册 ─────────────────────
	section("未定事件簿 / 绘旅人 ①：注册（两侧来源 + 来源标签 + 出厂展示）");
	{
		const wd = srcOf("wd");
		const hlr = srcOf("hlr");
		check("wd 卡池 url = 米游社未定版块列表（forum_id=33）",
			!!wd && wd.url === WD.WD_LIST_URL && /forum_id=33/.test(wd.url), wd ? String(wd.url) : "缺失");
		check("wd 活动 eventUrl 与卡池同一条（同一个版块，按标题分流）",
			!!wd && wd.eventUrl === wd.url, wd ? String(wd.eventUrl) : "缺失");
		check("wd 两侧来源标签 = 米游社公告",
			!!wd && wd.source === "米游社公告" && wd.eventSource === "米游社公告",
			wd ? JSON.stringify([wd.source, wd.eventSource]) : "缺失");
		check("hlr 卡池 url = 官网新闻列表页",
			!!hlr && hlr.url === HLR.HLR_LIST_URL && hlr.url === "https://hlr.163.com/news/official/",
			hlr ? String(hlr.url) : "缺失");
		check("hlr 活动 eventUrl 与卡池同一条（同一个抓取器同时抓官方通稿 + 学院公告）",
			!!hlr && hlr.eventUrl === hlr.url, hlr ? String(hlr.eventUrl) : "缺失");
		check("hlr 两侧来源标签：卡池「官网新闻」/ 活动「官网新闻 + 学院公告」",
			!!hlr && hlr.source === "官网新闻" && hlr.eventSource === "官网新闻 + 学院公告",
			hlr ? JSON.stringify([hlr.source, hlr.eventSource]) : "缺失");
		check("wd / hlr 出厂都默认展示（defaultHidden === false，两侧都有来源；2026-11-19 口径）",
			!!wd && !!hlr && wd.defaultHidden === false && hlr.defaultHidden === false,
			JSON.stringify([wd && wd.defaultHidden, hlr && hlr.defaultHidden]));
	}

	// ─────────────────────② wd 卡池 ─────────────────────
	section("未定事件簿 ②：卡池（米游社版块 · 真夹具逐字；「更新后」不进外显）");
	let wdGacha = null;
	{
		const calls = [];
		const e = engineAt(NOW_WD, calls);
		const s = e.__test.SOURCES.find((x) => x.id === "wd");
		wdGacha = await e.__test.GACHA_FETCHERS["wd"](s.url, undefined, s.tz);
		check("wd 卡池抓取器返回对象（列表里两篇卡池稿）", !!wdGacha && typeof wdGacha === "object");
		check("wd 外显池名 = 轮替女神之影（标题 `丨` 前 + 去掉尾缀「更新」）",
			wdGacha && wdGacha.banner === "轮替女神之影", JSON.stringify(wdGacha && wdGacha.banner));
		check("wd 角色 = 正文 `SSR/SSS/SR【…】` 的思绪名（按文档顺序去重）",
			wdGacha && wdGacha.roles === "风烛引归、最佳拍档、虚妄之泪、童心攻势", JSON.stringify(wdGacha && wdGacha.roles));
		check("wd 档期 = 「10-30 11:00 ~ 11-13 11:00」（补全文本）",
			wdGacha && wdGacha.bannerDates === "10-30 11:00 ~ 11-13 11:00", JSON.stringify(wdGacha && wdGacha.bannerDates));
		check("wd 源站原文 = 「2026年10月30日11:00 ~ 11月13日11:00」（raw 与 display 分开）",
			wdGacha && wdGacha.bannerDatesRaw === "2026年10月30日11:00 ~ 11月13日11:00", JSON.stringify(wdGacha && wdGacha.bannerDatesRaw));
		check("wd startTs = 2026-10-30 11:00 +08（UTC 03:00）",
			wdGacha && wdGacha.startTs === Date.UTC(2026, 9, 30, 3, 0), String(wdGacha && wdGacha.startTs));
		check("wd endTs = 2026-11-13 11:00 +08（UTC 03:00）",
			wdGacha && wdGacha.endTs === Date.UTC(2026, 10, 13, 3, 0), String(wdGacha && wdGacha.endTs));
		// 悬停：结束最早的「雪愿相宜」（11-12 04:00）在前 → 轮替池；「更新后」原样印源站原文
		check("wd 悬停逐字（2 行；起点未知那行印源站原文「2026年11月5日更新后」）",
			wdGacha && wdGacha.bannerHover === "雪愿相宜：雪愿相宜\n2026年11月5日更新后 ~ 11月12日04:00\n轮替女神之影：风烛引归、最佳拍档、虚妄之泪、童心攻势\n10-30 11:00 ~ 11-13 11:00",
			JSON.stringify(wdGacha && wdGacha.bannerHover));
		check("wd `gacha[]` 共 2 条（1 主条 + 1 起点未知的并列条）",
			!!wdGacha && Array.isArray(wdGacha.gacha) && wdGacha.gacha.length === 2,
			JSON.stringify(wdGacha && wdGacha.gacha && wdGacha.gacha.map((x) => x.title)));
		check("wd `gacha[]`：主条 = 轮替 / 并列条 = 雪愿相宜，且并列条 startTs 为 null（起点未知 ≠ 已开始）",
			!!wdGacha && wdGacha.gacha[0].title === "轮替女神之影"
			&& wdGacha.gacha[0].source === "primary"
			&& wdGacha.gacha[1].title === "雪愿相宜：雪愿相宜"
			&& wdGacha.gacha[1].startTs === null,
			JSON.stringify(wdGacha && wdGacha.gacha.map((x) => [x.title, x.source, x.startTs])));
		if (wdGacha && wdGacha.bannerHover) assertHoverConvention("wd 卡池", wdGacha.bannerHover, { requireSet: true });
		// Referer 门：列表 + 每篇详情都必须带 https://www.miyoushe.com/wd/
		const details = calls.filter((c) => /getPostFull/.test(c.url));
		check("wd 全程走宿主代理（mode=proxy）", calls.length > 0 && calls.every((c) => /bbs-api\.miyoushe\.com/.test(c.url)));
		check("wd 列表 + 详情都带 Referer `https://www.miyoushe.com/wd/`（实测：只带 UA ⇒ 403）",
			calls.length > 0 && calls.every((c) => c.referer === WD.WD_REFERER) && details.length === 2,
			JSON.stringify(calls.map((c) => [c.url.slice(0, 40), c.referer])));
	}

	// ─────────────────────③ wd 活动 ─────────────────────
	section("未定事件簿 ③：活动（当期逐字；两条「更新后」只在悬停里）");
	let wdEvent = null;
	{
		const calls = [];
		const e = engineAt(NOW_WD, calls);
		const s = e.__test.SOURCES.find((x) => x.id === "wd");
		wdEvent = await e.__test.EVENT_FETCHERS["wd"].default(s.eventUrl, undefined, s.tz);
		check("wd 活动抓取器返回对象", !!wdEvent && typeof wdEvent === "object");
		check("wd 当期活动名逐字（周边秋季上新活动；两端都明确的才进外显）",
			wdEvent && wdEvent.event === "《未定事件簿》周边秋季上新活动即将开启！多款新品即将上架！",
			JSON.stringify(wdEvent && wdEvent.event));
		check("wd 活动档期 = 「10-31 20:00 ~ 11-20 23:59」",
			wdEvent && wdEvent.eventDates === "10-31 20:00 ~ 11-20 23:59", JSON.stringify(wdEvent && wdEvent.eventDates));
		check("wd 活动源站原文 = 「2026年10月31日20:00 ~ 11月20日23:59」",
			wdEvent && wdEvent.eventDatesRaw === "2026年10月31日20:00 ~ 11月20日23:59", JSON.stringify(wdEvent && wdEvent.eventDatesRaw));
		check("wd 活动 startTs = 2026-10-31 20:00 +08（UTC 12:00）",
			wdEvent && wdEvent.events[0].startTs === Date.UTC(2026, 9, 31, 12, 0), String(wdEvent && wdEvent.events[0].startTs));
		check("wd 活动 endTs = 2026-11-20 23:59 +08（UTC 15:59）",
			wdEvent && wdEvent.events[0].endTs === Date.UTC(2026, 10, 20, 15, 59), String(wdEvent && wdEvent.events[0].endTs));
		check("wd 悬停逐字（更新后两条 + 当期周边活动，按结束时间升序）",
			wdEvent && wdEvent.eventHover === "欲爱相逢·莫弈篇   2026年11月5日更新后 ~ 11月12日04:00\n纷彩心意   2026年11月5日更新后 ~ 11月12日04:00\n《未定事件簿》周边秋季上新活动即将开启！多款新品即将上架！   10-31 20:00 ~ 11-20 23:59",
			JSON.stringify(wdEvent && wdEvent.eventHover));
		check("wd 「11月5日更新后」的两条**不进外显**（event ≠ 欲爱相逢/纷彩心意）",
			!!wdEvent && wdEvent.event !== "欲爱相逢·莫弈篇" && wdEvent.event !== "纷彩心意",
			JSON.stringify(wdEvent && wdEvent.event));
		check("wd `events[]` 共 3 条；两条更新后条目的 startTs 为 null（悬停/数组保留事实，不冒充在期）",
			!!wdEvent && Array.isArray(wdEvent.events) && wdEvent.events.length === 3
			&& wdEvent.events.filter((x) => x.title === "欲爱相逢·莫弈篇" || x.title === "纷彩心意").every((x) => x.startTs === null),
			JSON.stringify(wdEvent && wdEvent.events.map((x) => [x.title, x.startTs])));
		if (wdEvent && wdEvent.eventHover) assertHoverConvention("wd 活动", wdEvent.eventHover, { requireSet: true });
		check("wd 活动侧请求同样全带 Referer（列表 1 次 + 4 篇详情）",
			calls.length === 5 && calls.every((c) => c.referer === WD.WD_REFERER),
			JSON.stringify(calls.map((c) => [c.url.slice(0, 40), c.referer])));
	}

	// ─────────────────────④ 单侧失败不影响另一侧 ─────────────────────
	section("未定事件簿 ④：单侧失败不影响另一侧（卡池详情 500 ⇒ 只记 gachaFail）");
	{
		// 只让两篇卡池稿的详情 500（活动稿照常 200）
		const e = engineAt(NOW_WD, [], /getPostFull\?post_id=(79191336|79308001)$/);
		const s = e.__test.SOURCES.find((x) => x.id === "wd");
		const r = await e.__test.fetchEntry(s, undefined);
		check("卡池侧：详情全 500 ⇒ gachaFail.kind = down（抓取失败 ≠ 未公布）",
			r && r.gachaFail && r.gachaFail.kind === "down", JSON.stringify(r && r.gachaFail));
		check("活动侧：同一轮里照常产出当期活动（单侧失败没把另一侧带塌）",
			r && r.eventFail == null && r.data && r.data.event === "《未定事件簿》周边秋季上新活动即将开启！多款新品即将上架！",
			JSON.stringify(r && [r.eventFail, r.data && r.data.event]));
	}

	// ─────────────────────⑤ hlr 卡池 + 活动 ─────────────────────
	section("时空中的绘旅人 ⑤：卡池 + 活动（官网新闻 · 真夹具逐字）");
	{
		const calls = [];
		const e = engineAt(NOW_HLR, calls);
		const s = e.__test.SOURCES.find((x) => x.id === "hlr");
		const g = await e.__test.GACHA_FETCHERS["hlr"](s.url, undefined, s.tz);
		check("hlr 卡池抓取器返回对象（最新一篇有「活动画廊」段）", !!g && typeof g === "object");
		check("hlr 画廊名 = 怪谈：时融（从正文「「怪谈：时融」活动画廊」取）",
			g && g.banner === "怪谈：时融", JSON.stringify(g && g.banner));
		check("hlr 角色 = 叠轨晨昏（`叶瑄SSR[叠轨晨昏]` → 方括号里的画灵名）",
			g && g.roles === "叠轨晨昏", JSON.stringify(g && g.roles));
		check("hlr 卡池档期 = 「10-31 09:30 ~ 11-07 05:00」",
			g && g.bannerDates === "10-31 09:30 ~ 11-07 05:00", JSON.stringify(g && g.bannerDates));
		check("hlr 卡池源站原文 = 「10月31日09:30 ~ 11月7日05:00」（缺年份已补进 ts，原文不补）",
			g && g.bannerDatesRaw === "10月31日09:30 ~ 11月7日05:00", JSON.stringify(g && g.bannerDatesRaw));
		check("hlr 卡池 startTs = 2026-10-31 09:30 +08（UTC 01:30）",
			g && g.startTs === Date.UTC(2026, 9, 31, 1, 30), String(g && g.startTs));
		check("hlr 卡池 endTs = 2026-11-07 05:00 +08（UTC 11-06 21:00）",
			g && g.endTs === Date.UTC(2026, 10, 6, 21, 0), String(g && g.endTs));
		check("hlr 只有一个在期画廊 ⇒ 不设 bannerHover（UI 走默认两行式）",
			g && g.bannerHover === void 0, JSON.stringify(g && g.bannerHover));

		// 活动侧：同一批详情，取每篇正文的第一个窗口
		const calls2 = [];
		const e2 = engineAt(NOW_HLR, calls2);
		const s2 = e2.__test.SOURCES.find((x) => x.id === "hlr");
		const ev = await e2.__test.EVENT_FETCHERS["hlr"].default(s2.eventUrl, undefined, s2.tz);
		check("hlr 活动抓取器返回对象", !!ev && typeof ev === "object");
		check("hlr 当期活动名 = 怪谈：时融（标题「…」里的名字）",
			ev && ev.event === "怪谈：时融", JSON.stringify(ev && ev.event));
		check("hlr 活动档期 = 「10-31 09:30 ~ 11-07 05:00」",
			ev && ev.eventDates === "10-31 09:30 ~ 11-07 05:00", JSON.stringify(ev && ev.eventDates));
		check("hlr 活动源站原文 = 「10月31日09:30 ~ 11月7日05:00」",
			ev && ev.eventDatesRaw === "10月31日09:30 ~ 11月7日05:00", JSON.stringify(ev && ev.eventDatesRaw));
		check("hlr 活动 startTs / endTs 与卡池同一段（同一篇正文）",
			ev && ev.events[0].startTs === Date.UTC(2026, 9, 31, 1, 30) && ev.events[0].endTs === Date.UTC(2026, 10, 6, 21, 0),
			JSON.stringify(ev && ev.events && ev.events[0]));
		check("hlr 卡池侧 = 2 次列表（官方 + 学院公告）+ 4 篇详情（各 2 篇配额），不把 300+ 页全抓",
			calls.length === 6, JSON.stringify(calls.map((c) => c.url.replace("https://hlr.163.com", ""))));
		check("hlr 活动侧 = 2 次列表 + 7 篇详情（官方 2 + 学院公告 5；10/1 那篇在第 5 条）",
			calls2.length === 9, JSON.stringify(calls2.map((c) => c.url.replace("https://hlr.163.com", ""))));
		check("hlr 两类列表都抓了（活动通稿 / 学院公告 各出现一次）",
			calls.concat(calls2).filter((c) => c.url === HLR.HLR_LIST_URL).length === 2
			&& calls.concat(calls2).filter((c) => c.url === HLR.HLR_UPDATE_LIST_URL).length === 2,
			JSON.stringify(calls.concat(calls2).filter((c) => /\/news\/(official|update)\/$/.test(c.url)).map((c) => c.url)));
		check("hlr 全程走宿主代理且带 Referer `https://hlr.163.com/`",
			calls.concat(calls2).every((c) => /hlr\.163\.com/.test(c.url) && c.referer === "https://hlr.163.com/"),
			JSON.stringify(calls.concat(calls2).map((c) => [c.url.slice(0, 40), c.referer])));
	}

	// ─────────────────────⑥ hlr 跨年（缺年份补年）─────────────────────
	section("时空中的绘旅人 ⑥：缺年份补年（真跨年夹具 2025-12-27 ~ 2026-01-05）");
	{
		const html = B.hlrDetails["20251229/30882_1279222"];
		const d = HLR.hlrParseDetail(html);
		const year = HLR.hlrYearOf(d, "https://hlr.163.com/news/official/20251229/30882_1279222.html");
		check("hlr 跨年夹具：artDate = 时间：2025-12-27 ⇒ 年份 2025", d.dateText === "时间：2025-12-27" && year === 2025,
			JSON.stringify([d.dateText, year]));
		const rows = HLR.hlrBlocksOf(d.contentHtml).flatMap((b) => HLR.hlrGalleryRowsOf(b, year, TZ_CN));
		check("hlr 跨年卡池：只剩一段「活动卡池」窗口", rows.length === 1, JSON.stringify(rows.length));
		check("hlr 跨年卡池名 = 归途的寒春 / 角色 = 逆光而行",
			rows[0] && rows[0].banner === "归途的寒春" && rows[0].roles === "逆光而行",
			JSON.stringify(rows[0] && [rows[0].banner, rows[0].roles]));
		check("hlr 跨年：开始端缺年份 ⇒ 补 2025（startTs = 2025-12-27 09:30 +08 = UTC 01:30）",
			rows[0] && rows[0].startTs === Date.UTC(2025, 11, 27, 1, 30), String(rows[0] && rows[0].startTs));
		check("hlr 跨年：结束端自带 2026 年 ⇒ 用它（endTs = 2026-01-05 05:00 +08 = UTC 01-04 21:00）",
			rows[0] && rows[0].endTs === Date.UTC(2026, 0, 4, 21, 0), String(rows[0] && rows[0].endTs));
		check("hlr 跨年 display 两端都带年份（不写成 `12-27 ~ 01-05` 那种会读反的文本）",
			rows[0] && rows[0].display === "2025-12-27 09:30 ~ 2026-01-05 05:00", JSON.stringify(rows[0] && rows[0].display));
		// 同一判据对活动侧也成立（event 取正文第一个窗口）
		const wins = HLR.hlrWindowsOf(HLR.hlrParseDetail(html).contentHtml.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " "), 2025, TZ_CN);
		check("hlr 跨年活动窗口同样补年正确", wins[0] && wins[0].startTs === Date.UTC(2025, 11, 27, 1, 30) && wins[0].endTs === Date.UTC(2026, 0, 4, 21, 0),
			JSON.stringify(wins[0]));
	}

	// ─────────────────────⑦ 反向证明（纯函数）─────────────────────
	section("未定事件簿 / 绘旅人 ⑦：反向证明（关掉关键解析 ⇒ 解析不出，不硬凑）");
	{
		check("wd 反证：正文没有日期 ⇒ wdWindowsOf 返回空（不会硬凑窗口）",
			WD.wdWindowsOf("晴雪映双影，烛暖人相依。", TZ_CN).length === 0,
			String(WD.wdWindowsOf("晴雪映双影，烛暖人相依。", TZ_CN).length));
		check("wd 反证：只有「更新后」没有结束时刻 ⇒ 不是窗口",
			WD.wdWindowsOf("▶活动时间：2026年11月5日更新后", TZ_CN).length === 0,
			String(WD.wdWindowsOf("▶活动时间：2026年11月5日更新后", TZ_CN).length));
		check("wd 反证：起点「更新后」⇒ startTs 必须是 null（不许猜钟点）",
			(() => {
				const w = WD.wdWindowsOf("2026年11月5日更新后-11月12日04:00", TZ_CN);
				return w.length === 1 && w[0].startTs === null;
			})(),
			JSON.stringify(WD.wdWindowsOf("2026年11月5日更新后-11月12日04:00", TZ_CN)));
		check("hlr 反证：段落里没有「活动画廊/活动卡池」⇒ 不算卡池（gacha 段返回空）",
			HLR.hlrGalleryRowsOf("10月31日09:30 - 11月7日05:00，全新活动「怪谈：时融」开启。", 2026, TZ_CN).length === 0,
			String(HLR.hlrGalleryRowsOf("10月31日09:30 - 11月7日05:00，全新活动「怪谈：时融」开启。", 2026, TZ_CN).length));
		check("hlr 反证：只有一个时刻（`10月31日09:30起`）⇒ 不是窗口",
			HLR.hlrWindowsOf("10月31日09:30起，活动开放探索。", 2026, TZ_CN).length === 0,
			String(HLR.hlrWindowsOf("10月31日09:30起，活动开放探索。", 2026, TZ_CN).length));
	}

	// ─────────────────────⑧ 真机现状（2026-11-09/10）─────────────────────
	// 2026-11-10 真机复测（宿主代理、真响应）：官方通稿最新仍是 11-05「怪谈：时融」（终点 11-07 05:00，
	// 已结束），但学院公告第 5 条 `10月1日新增内容公告` 里有 `活动时间：2026年10月9日09:30-11月20日05:00`
	// （缱绻假日）⇒ **活动侧现在能出覆盖当前的活动**；卡池侧没有任何在期画廊（最近一口 11-07 收）
	// ⇒ 如实 null。这一节钉的就是「增补学院公告」的收益：同一天，活动有数据、卡池不硬凑。
	section("时空中的绘旅人 ⑧：真机现状（2026-11-10）活动出「缱绻假日」、卡池无在期画廊 ⇒ null");
	{
		const NOW_REAL = NOW_HLR_REAL;
		const e = engineAt(NOW_REAL);
		const s = e.__test.SOURCES.find((x) => x.id === "hlr");
		let g = "not-run", gErr = "", ev = "not-run", evErr = "";
		try { g = await e.__test.GACHA_FETCHERS["hlr"](s.url, undefined, s.tz); }
		catch (e2) { gErr = String((e2 && e2.message) || e2); }
		try { ev = await e.__test.EVENT_FETCHERS["hlr"].default(s.eventUrl, undefined, s.tz); }
		catch (e3) { evErr = String((e3 && e3.message) || e3); }
		check("hlr 真机现状：卡池侧没有覆盖 now 的画廊 ⇒ 如实 null（不抛错 = 不记失败）",
			g === null && gErr === "", gErr || JSON.stringify(g));
		check("hlr 真机现状：活动侧出「缱绻假日·世纪来电」10-09 09:30 ~ 11-20 05:00（学院公告补上的空窗）",
			ev != null && ev.event === "缱绻假日·世纪来电"
			&& ev.eventDates === "10-09 09:30 ~ 11-20 05:00"
			&& ev.eventDatesRaw === "2026年10月9日09:30 ~ 11月20日05:00" && evErr === "",
			evErr || JSON.stringify(ev && [ev.event, ev.eventDates, ev.eventDatesRaw]));
		// 对照：同一批夹具、只把 now 挪回期内（11-05 12:00）⇒ 外显回到官方通稿那条（怪谈：时融）
		const e2 = engineAt(NOW_HLR);
		const g2 = await e2.__test.GACHA_FETCHERS["hlr"](s.url, undefined, s.tz);
		const ev2 = await e2.__test.EVENT_FETCHERS["hlr"].default(s.eventUrl, undefined, s.tz);
		check("hlr 对照：期内 now（11-05 12:00）⇒ 卡池出「怪谈：时融」、活动外显也是它（官方通稿优先）",
			!!g2 && g2.banner === "怪谈：时融" && !!ev2 && ev2.event === "怪谈：时融",
			JSON.stringify([g2 && g2.banner, ev2 && ev2.event]));
	}

	// ─────────────────────⑨ 学院公告增补（真夹具 + 反向证明）─────────────────────
	section("时空中的绘旅人 ⑨：学院公告（/news/update/）——标题分流 / 长窗口 / 反向证明");
	{
		const listHtml = B.hlrUpdateList;
		const items = HLR.hlrParseList(listHtml);
		check("学院公告列表：6 条一页，href 全部落在 /news/update/，kind=update",
			items.length === 6 && items.every((x) => x.kind === "update" && /\/news\/update\//.test(x.url)),
			JSON.stringify(items.map((x) => x.kind)));
		check("标题分流：放宽后「学院公告 | …」能过（旧正则 活动|版本|生日|联动 一个都不匹配）",
			items.every((x) => HLR.HLR_EVENT_TITLE_RE.test(x.title)) && /学院公告/.test(items[0].title),
			items[0] && items[0].title);
		check("hlrListPlanOf：官方地址 ⇒ [official, update]；updater 地址 ⇒ [update, official]；自定义 ⇒ 只那一条",
			JSON.stringify(HLR.hlrListPlanOf(HLR.HLR_LIST_URL).map((x) => x.kind)) === JSON.stringify(["official", "update"])
			&& JSON.stringify(HLR.hlrListPlanOf(HLR.HLR_UPDATE_LIST_URL).map((x) => x.kind)) === JSON.stringify(["update", "official"])
			&& HLR.hlrListPlanOf("https://example.invalid/news/").length === 1,
			JSON.stringify(HLR.hlrListPlanOf(HLR.HLR_LIST_URL).map((x) => x.kind)));

		// 10/1 那篇：同一篇里有 5 段带窗口的段落，覆盖 now 的是「缱绻假日」那段
		const d = HLR.hlrParseDetail(B.hlrDetails["20261010/30883_1316283"]);
		const year = HLR.hlrYearOf(d, "https://hlr.163.com/news/update/20261010/30883_1316283.html");
		const blocks = HLR.hlrBlocksOf(d.contentHtml).filter((b) => HLR.hlrWindowsOf(b, year, TZ_CN).length > 0);
		const juanBlock = blocks.find((b) => b.indexOf("缱绻假日") >= 0);
		check("10/1 公告：artDate=2026-09-30 ⇒ 年份 2026；正文有 5 段带窗口的段落（含缱绻假日那段）",
			d.dateText === "时间：2026-09-30" && year === 2026 && blocks.length === 5 && !!juanBlock,
			JSON.stringify([d.dateText, year, blocks.length]));
		check("活动名从窗口前面的 `[缱绻假日·世纪来电]` 摘出（不是公告标题）",
			HLR.hlrEventNameOf(juanBlock, "学院公告 | 10月1日新增内容公告") === "缱绻假日·世纪来电",
			HLR.hlrEventNameOf(juanBlock, "学院公告 | 10月1日新增内容公告"));
		check("没有 `[…]` 前缀的段落退回标题（官方通稿「怪谈：时融」的既有取名方式不变）",
			HLR.hlrEventNameOf("10月31日09:30 - 11月7日05:00，「怪谈：时融」活动画廊限时开启。", "全新活动「怪谈：时融」现已开启！") === "怪谈：时融");
		check("hlrEventNameOf 反证：既没有前缀、标题也没有「」⇒ 用整条标题（不编名字）",
			HLR.hlrEventNameOf("活动时间：2026年10月9日09:30-11月20日05:00", "学院公告 | 10月1日新增内容公告") === "学院公告 | 10月1日新增内容公告");

		// 反向证明：只给官方列表（模拟"关掉学院公告"）⇒ 当前空窗依旧是 null
		const base = makeTransport();
		const eNoUpdate = createEngine({
			transport: {
				fetchRaw: (u, o) => base.fetchRaw(u, o),
				fetchViaProxy: (u, o) => {
					if (String(u) === HLR.HLR_UPDATE_LIST_URL) throw new Error("update-list-down");
					return base.fetchViaProxy(u, o);
				}
			},
			storage: makeStore(),
			now: () => NOW_HLR_REAL,
			timer: { setTimeout, clearTimeout }
		});
		const sNo = eNoUpdate.__test.SOURCES.find((x) => x.id === "hlr");
		const evNo = await eNoUpdate.__test.EVENT_FETCHERS["hlr"].default(sNo.eventUrl, undefined, sNo.tz);
		check("反证：关掉学院公告列表（只留官方通稿）⇒ 11-09 活动照样 null（空窗不是解析坏了，是旧源太稀）",
			evNo === null, JSON.stringify(evNo && evNo.event));

		// ── 2026-11-15 补：学院公告里的画廊写法（旧判据只认「活动画廊/活动卡池」，学院公告写作
		//    `2.[怪谈：时融] 画廊限时开启` ⇒ 之前整类漏掉）。本节钉住新判据 + 两条反证。
		const d8 = HLR.hlrParseDetail(B.hlrDetails["20261104/30883_1318708"]);
		const y8 = HLR.hlrYearOf(d8, "https://hlr.163.com/news/update/20261104/30883_1318708.html");
		const rows8 = HLR.hlrBlocksOf(d8.contentHtml).reduce((acc, b) => acc.concat(HLR.hlrGalleryRowsOf(b, y8, TZ_CN)), []);
		check("学院公告 10/29 篇：`[怪谈：时融] 画廊限时开启` ⇒ 抽 1 行卡池（池名/角色/档期逐字）",
			rows8.length === 1 && rows8[0].banner === "怪谈：时融" && rows8[0].roles === "叠轨晨昏"
			&& rows8[0].raw === "10月31日09:30 ~ 11月7日05:00",
			JSON.stringify(rows8));
		check("新判据的窗口 = 同段「活动时间：10月31日09:30 - 11月7日05:00」（入学公告里画廊与活动同段）",
			rows8.length === 1 && rows8[0].display === "10-31 09:30 ~ 11-07 05:00"
			&& rows8[0].startTs === Date.UTC(2026, 9, 31, 1, 30),
			JSON.stringify(rows8.map((r) => [r.display, r.startTs])));
		check("反证：抹掉「画廊/卡池」字样 ⇒ 学院公告段不再产出卡池行",
			HLR.hlrBlocksOf(d8.contentHtml).every((b) => HLR.hlrGalleryRowsOf(b.replace(/画廊|卡池/g, "活动"), y8, TZ_CN).length === 0));
		const d7 = HLR.hlrParseDetail(B.hlrDetails["20261104/30883_1318707"]);
		const y7 = HLR.hlrYearOf(d7, "https://hlr.163.com/news/update/20261104/30883_1318707.html");
		const rows7 = HLR.hlrBlocksOf(d7.contentHtml).reduce((acc, b) => acc.concat(HLR.hlrGalleryRowsOf(b, y7, TZ_CN)), []);
		check("已知限制：10/22 篇的卡池窗口写成「10月22日更新后-…」（无钟点）⇒ 0 行，不硬凑 09:30",
			rows7.length === 0, JSON.stringify(rows7));
	}

	// ─────────────────────⑩ 学院公告翻页（2026-11-11 空窗修复）─────────────────────
	// 现场（2026-11-11 真抓）：11-09 起学院公告首页新增 4 条「B站渠道资产找回」公告（标题分流后不是候选），
	// 但**分页位置**被挤动：10/1 新增内容公告（缱绻假日 10-09 ~ 11-20 那条）落到 `index_2.html` 第 3 条。
	// 旧实现只读首页 ⇒ 首页候选 2 条（10/29、10/22，窗口都已过期）⇒ 活动空窗。
	section("时空中的绘旅人 ⑩：学院公告首页 + 第 2 页合并（被挤到 index_2 的 10/1 公告）");
	{
		const U1 = HLR.HLR_UPDATE_LIST_URL;
		const U2 = HLR.hlrListPageUrlOf(U1, 2);
		const P1 = FIX("hlr-update-list-1109");       // 2026-11-11 真抓首页（6 条，其中 4 条是 B站找回公告）
		const P2 = FIX("hlr-update-list-1109-p2");    // 第 2 页（10/1 新增内容公告在此页第 3 条）
		const NOW_1111 = Date.parse("2026-11-11T00:53:00+08:00");
		const mkT = (sink, failPage2) => {
			const route = (u) => {
				if (u === HLR.HLR_LIST_URL) return B.hlrList;
				if (u === U1) return P1;
				if (u === U2) return P2;
				const m = /\/news\/(?:official|update)\/(\d{8}\/3088\d_\d+)\.html/.exec(u);
				if (m && B.hlrDetails[m[1]]) return B.hlrDetails[m[1]];
				throw new Error("⑩ 没有这个 URL 的夹具：" + u);
			};
			return {
				async fetchRaw(u) {
					if (sink) sink.push(String(u));
					const body = route(String(u));
					return { ok: true, status: 200, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) };
				},
				async fetchViaProxy(u, opts) {
					if (sink) sink.push(String(u));
					if (failPage2 && String(u) === U2) throw new Error("update-list-page2-down");
					return route(String(u));
				}
			};
		};
		check("hlrListPageUrlOf：目录地址第 2 页 = index_2.html；非目录地址原样返回（不猜分页）；上限 2 页",
			HLR.hlrListPageUrlOf(U1, 1) === U1 && HLR.hlrListPageUrlOf(U1, 2) === U1 + "index_2.html"
			&& HLR.hlrListPageUrlOf("https://example.invalid/news/update", 2) === "https://example.invalid/news/update"
			&& HLR.HLR_LIST_MAX_PAGES === 2,
			JSON.stringify([HLR.hlrListPageUrlOf(U1, 2), HLR.HLR_LIST_MAX_PAGES]));

		// 真夹具：首页 6 条 → 标题分流后只剩 2 条；第 2 页 5 条 ⇒ 合并后第 5 条候选才是 10/1（1316283）
		const items1 = HLR.hlrParseList(P1).filter((x) => HLR.HLR_EVENT_TITLE_RE.test(x.title));
		const items2 = HLR.hlrParseList(P2).filter((x) => HLR.HLR_EVENT_TITLE_RE.test(x.title));
		const merged = items1.concat(items2);
		check("真夹具：11-11 首页 6 条里 4 条是「B站渠道资产找回」⇒ 标题分流后只剩 2 条候选（10/29、10/22）",
			HLR.hlrParseList(P1).length === 6 && items1.length === 2, JSON.stringify(items1.map((x) => x.title)));
		check("真夹具：10/1 那条（1316283）在**第 2 页**；合并后正好是第 5 条候选（配额 5 的最后一篇）",
			/1316283/.test(items2.map((x) => x.url).join(" ")) && /1316283/.test(merged[4].url),
			JSON.stringify(merged.map((x) => x.url.replace("https://hlr.163.com/news/update/", ""))));

		const calls = [];
		const e = createEngine({ transport: mkT(calls), storage: makeStore(), now: () => NOW_1111, timer: { setTimeout, clearTimeout } });
		const s = e.__test.SOURCES.find((x) => x.id === "hlr");
		const ev = await e.__test.EVENT_FETCHERS["hlr"].default(s.eventUrl, undefined, s.tz);
		check("活动侧 11-11 出「缱绻假日·世纪来电」10-09 09:30 ~ 11-20 05:00（翻到第 2 页才有的长窗口）",
			!!ev && ev.event === "缱绻假日·世纪来电" && ev.eventDates === "10-09 09:30 ~ 11-20 05:00"
			&& ev.eventDatesRaw === "2026年10月9日09:30 ~ 11月20日05:00",
			JSON.stringify(ev && [ev.event, ev.eventDates, ev.eventDatesRaw]));
		check("请求数 = 3 次列表（官方 + 学院公告 2 页）+ 7 篇详情（官方 2 + 学院公告 5）",
			calls.length === 10, "requests=" + calls.length + " " + JSON.stringify(calls.map((x) => x.replace("https://hlr.163.com", ""))));

		// 反向证明①：第 2 页抓挂 ⇒ 长窗口那条取不到 ⇒ 活动 null（不是硬凑首页那两条过期的）
		const eNo = createEngine({ transport: mkT([], true), storage: makeStore(), now: () => NOW_1111, timer: { setTimeout, clearTimeout } });
		const sNo2 = eNo.__test.SOURCES.find((x) => x.id === "hlr");
		const evNo2 = await eNo.__test.EVENT_FETCHERS["hlr"].default(sNo2.eventUrl, undefined, sNo2.tz);
		check("反证：第 2 页失败 ⇒ 首页 2 条都已过期 ⇒ 活动侧如实 null（第 2 页是这条数据的唯一来源）",
			evNo2 === null, JSON.stringify(evNo2 && [evNo2.event, evNo2.eventDates]));

		// 反向证明②：换回 11-09 的首页夹具（6 条候选 ≥ 配额 5）⇒ 够用即停，不请求第 2 页
		const callsStop = [];
		const eStop = createEngine({
			transport: {
				async fetchRaw(u) { throw new Error("unexpected-direct:" + u); },
				async fetchViaProxy(u, opts) {
					callsStop.push({ u: String(u), referer: opts && opts.referer });
					if (String(u) === U1) return B.hlrUpdateList;
					if (String(u) === HLR.HLR_LIST_URL) return B.hlrList;
					const m = /\/news\/(?:official|update)\/(\d{8}\/3088\d_\d+)\.html/.exec(String(u));
					if (m && B.hlrDetails[m[1]]) return B.hlrDetails[m[1]];
					throw new Error("⑩-stop 没有这个 URL 的夹具：" + u);
				}
			},
			storage: makeStore(), now: () => NOW_HLR_REAL, timer: { setTimeout, clearTimeout }
		});
		const sStop = eStop.__test.SOURCES.find((x) => x.id === "hlr");
		const evStop = await eStop.__test.EVENT_FETCHERS["hlr"].default(sStop.eventUrl, undefined, sStop.tz);
		check("够用即停：11-09 首页已有 6 条候选（≥ 配额 5）⇒ 不请求 index_2.html",
			!callsStop.some((c) => c.u === U2) && !!evStop && evStop.event === "缱绻假日·世纪来电",
			JSON.stringify(callsStop.map((c) => c.u.replace("https://hlr.163.com", ""))));
	}

	// ─────────────────────⑪ 2026-11-26 真机：往期复刻 2 口生日池 / 一帖多池 / 同名不同窗口 ─────────────────────
	// 现场（_audit-A-raw/wd.gacha.0.txt + wd.extra.79712870.txt，2026-11-26 01:53 +08 真抓）：
	//   · 《往期复刻丨夏彦生日系列限时复刻》一帖逐条列 **2 口复刻角色池**：
	//       一、「四季如夏」生日系列限时复刻      ▶2026年11月24日11:00-11月27日04:00（在期）
	//       二、「予爱未名·夏彦篇」生日系列限时复刻 ▶2026年11月27日11:00-12月2日04:00（即将开启）
	//     旧实现：标题不含卡池关键词 ⇒ 归 unknown ⇒ 两张池**完全没进卡池**。
	//   · 活动侧源站有 **2 个不同窗口**：11-24~12-02（生日拼图）/ 11-27~12-07（生日活动+累充）。
	//     旧实现：① 起点在未来的窗口不进悬停/数组（`coveredOrOpen`）；② 两条同名
	//     （都叫「岁悦同欢·夏彦篇」）会被数据层"归一后同名只留第一条"吃掉 ⇒ 只出 1 条。
	// 夹具：wd-miyoushe-1126（列表 20 条，只留 post_id/subject/created_at）+ 8 篇详情
	//       `wd-miyoushe-detail-1126-<post_id>`（真抓；只留 post_id/subject/content）。
	//       URL 与 11-09 的旧夹具相同 ⇒ 按仓库既有做法用 fixtureBody 显式 override（不覆盖 map.json）。
	section("未定事件簿 ⑪：2026-11-26 真机（往期复刻 2 口生日池 / 一帖多池 / 同名不同窗口）");
	{
		const NOW1126 = Date.parse("2026-11-26T01:53:00+08:00");
		const LIST_1126 = fixtureBody("fixture:wd-miyoushe-1126",
			{ "fixture:wd-miyoushe-1126": "wd-miyoushe-1126/response.txt" });
		const DETAIL_IDS = ["79712870", "79516881", "79602859", "79748340", "79731483", "79731084", "79711880", "79627696"];
		const DETAILS = {};
		for (const id of DETAIL_IDS) {
			DETAILS[id] = fixtureBody("fixture:wd-detail-1126-" + id,
				{ ["fixture:wd-detail-1126-" + id]: "wd-miyoushe-detail-1126-" + id + "/response.txt" });
		}
		const transport1126 = {
			async fetchRaw(u) { throw new Error("直连不该被用到：" + u); },
			async fetchViaProxy(u) {
				const url = String(u);
				if (url === WD.WD_LIST_URL) return LIST_1126;
				const m = /getPostFull\?post_id=(\d+)/.exec(url);
				if (m && DETAILS[m[1]] != null) return DETAILS[m[1]];
				throw new Error("http-404");
			}
		};
		const e1126 = createEngine({
			transport: transport1126, storage: makeStore(), now: () => NOW1126, timer: { setTimeout, clearTimeout }
		});
		const s = e1126.__test.SOURCES.find((x) => x.id === "wd");

		// ① 分类词表（卡池 +「复刻」/ 活动帖不被误分到卡池）
		check("标题分流：《往期复刻丨夏彦生日系列限时复刻》现在算**卡池帖**（词表补「复刻」）；《…夏彦生日活动预告》仍算活动",
			WD.wdClassify("往期复刻丨夏彦生日系列限时复刻") === "gacha"
			&& WD.wdClassify("岁悦同欢·夏彦篇丨夏彦生日活动预告") === "event");
		check("反向证明：旧卡池词表（无「复刻」）认不出这条 ⇒ unknown —— 正是「两张池完全没进卡池」的原因",
			/女神之影|概率提升|限时返场|概率UP|启示/.test("往期复刻丨夏彦生日系列限时复刻") === false);

		// ② 一帖两窗口 + 每口池用自己的段名（不编池名）
		const revText = T.textOf(JSON.parse(DETAILS["79712870"]).data.post.post.content);
		const revWins = WD.wdWindowsOf(revText, TZ_CN);
		check("《往期复刻》正文里确实有 2 个窗口（11-24~11-27 / 11-27~12-02，同一帖）",
			revWins.length === 2
			&& revWins[0].raw === "2026年11月24日11:00 ~ 11月27日04:00"
			&& revWins[1].raw === "2026年11月27日11:00 ~ 12月2日04:00",
			JSON.stringify(revWins.map((w) => w.raw)));
		check("段名（窗口前那一段）逐字：四季如夏 / 予爱未名·夏彦篇（源站原文，不是标题「往期复刻」）",
			WD.wdSectionNameOf(revText, revWins[0].pos) === "四季如夏"
			&& WD.wdSectionNameOf(revText, revWins[1].pos) === "予爱未名·夏彦篇"
			&& WD.wdNameOf("往期复刻丨夏彦生日系列限时复刻") === "往期复刻",
			JSON.stringify([WD.wdSectionNameOf(revText, revWins[0].pos), WD.wdSectionNameOf(revText, revWins[1].pos)]));

		// ③ 卡池端到端：2 口生日池都在（1 在期 + 1 即将开启），外显 = 在期且结束最早的那口
		const g = await e1126.__test.GACHA_FETCHERS["wd"](s.url, undefined, s.tz);
		check("卡池外显 = 四季如夏（在期且结束最早）/ 角色 = 微醺视线、最佳拍档（该池自己那段正文的思绪名）",
			!!g && g.banner === "四季如夏" && g.roles === "微醺视线、最佳拍档"
			&& g.bannerDates === "11-24 11:00 ~ 11-27 04:00"
			&& g.bannerDatesRaw === "2026年11月24日11:00 ~ 11月27日04:00",
			JSON.stringify(g && [g.banner, g.roles, g.bannerDates, g.bannerDatesRaw]));
		check("卡池 `gacha[]` = 3 条：四季如夏（主条）+ 轮替女神之影 + **予爱未名·夏彦篇**（11-27 才开，仍属当期事实）",
			!!g && g.gacha.length === 3
			&& g.gacha[0].title === "四季如夏" && g.gacha[0].source === "primary"
			&& g.gacha.some((x) => x.title.indexOf("轮替女神之影：") === 0)
			&& g.gacha.some((x) => x.title.indexOf("予爱未名·夏彦篇：") === 0
				&& x.startTs === Date.UTC(2026, 10, 27, 3, 0) && x.endTs === Date.UTC(2026, 11, 1, 20, 0)),
			JSON.stringify(g && g.gacha.map((x) => [x.title, x.startTs, x.source])));
		check("卡池悬停逐字 3 口池（每口「池名：角色 ⏎ 档期」，结束时间升序）",
			!!g && g.bannerHover === [
				"四季如夏：微醺视线、最佳拍档",
				"11-24 11:00 ~ 11-27 04:00",
				"轮替女神之影：星如晤、冷暖心知、水“逆”、眸中景",
				"11-13 11:00 ~ 11-27 11:00",
				"予爱未名·夏彦篇：鸥字回时、妄夜之魇、微醺视线、最佳拍档",
				"11-27 11:00 ~ 12-02 04:00"
			].join("\n"), JSON.stringify(g && g.bannerHover));
		if (g && g.bannerHover) assertHoverConvention("wd 1126 卡池", g.bannerHover, { requireSet: true });
		check("反向证明：已结束的《苦昼长》池（11-17~11-24）**不进** gacha[]（窗口终点已过 ⇒ 不当当期事实）",
			!!g && g.gacha.every((x) => String(x.title).indexOf("苦昼长") < 0));

		// ④ 活动端到端：2 个不同窗口都在
		const ev = await e1126.__test.EVENT_FETCHERS["wd"].default(s.eventUrl, undefined, s.tz);
		check("活动外显 = 生日拼图限时活动 / 11-24 11:00 ~ 12-02 04:00（覆盖 now 的那条）",
			!!ev && ev.event === "生日拼图限时活动" && ev.eventDates === "11-24 11:00 ~ 12-02 04:00"
			&& ev.eventDatesRaw === "2026年11月24日11:00 ~ 12月2日04:00",
			JSON.stringify(ev && [ev.event, ev.eventDates, ev.eventDatesRaw]));
		check("活动 `events[]` = 2 条：11-24~12-02（生日拼图）+ 11-27~12-07（岁悦同欢·夏彦篇，即将开启）",
			!!ev && ev.events.length === 2
			&& ev.events[0].title === "生日拼图限时活动"
			&& ev.events[0].startTs === Date.UTC(2026, 10, 24, 3, 0) && ev.events[0].endTs === Date.UTC(2026, 11, 1, 20, 0)
			&& ev.events[1].title === "岁悦同欢·夏彦篇"
			&& ev.events[1].startTs === Date.UTC(2026, 10, 27, 3, 0) && ev.events[1].endTs === Date.UTC(2026, 11, 6, 20, 0),
			JSON.stringify(ev && ev.events.map((x) => [x.title, x.startTs, x.endTs])));
		check("活动悬停逐字 2 行（同名不同窗口已用段名区分）",
			!!ev && ev.eventHover === "生日拼图限时活动   11-24 11:00 ~ 12-02 04:00\n岁悦同欢·夏彦篇   11-27 11:00 ~ 12-07 04:00",
			JSON.stringify(ev && ev.eventHover));
		if (ev && ev.eventHover) assertHoverConvention("wd 1126 活动", ev.eventHover, { requireSet: true });
		// 反向证明：若两条仍叫同一个名字，数据层的"归一后同名只留第一条"会把第二个窗口吃掉
		const twoItems = ev ? ev.eventHoverItems : [];
		const forced = twoItems.map((x) => Object.assign({}, x, { title: "岁悦同欢·夏彦篇" }));
		const forcedPayload = { event: "岁悦同欢·夏彦篇", eventDates: "11-24 11:00 ~ 12-02 04:00", eventDatesRaw: "2026年11月24日11:00 ~ 12月2日04:00" };
		check("反向证明：两条**同名**（不同窗口）时数组只剩 1 条；改用段名后 2 条（主条 + 另一个窗口）——段名区分是必需的",
			T.dataArrayProducedEventsOf(forcedPayload, forced, { id: "wd", tz: TZ_CN }, NOW1126).length === 1
			&& T.dataArrayProducedEventsOf(forcedPayload, twoItems, { id: "wd", tz: TZ_CN }, NOW1126).length === 2,
			JSON.stringify([
				T.dataArrayProducedEventsOf(forcedPayload, forced, { id: "wd", tz: TZ_CN }, NOW1126).length,
				T.dataArrayProducedEventsOf(forcedPayload, twoItems, { id: "wd", tz: TZ_CN }, NOW1126).length
			]));
	}

	// ─────────────────────⑫ 2026-11-26 修（审计 A）：公告标题不再当活动名 ─────────────────────
	// 现场（`_audit-A.md` hlr 段，真机 11-25 显示层）：活动外显 = 「学院公告 | 11月12日不停服更新公告」
	//   11-14 09:30 ~ 11-26 05:00 —— 那个窗口是 11/12 公告正文里「往期生日画灵复刻」子项的；
	//   真活动「因爱你所爱」（official/20261117，11-17 09:30 ~ 11-26 05:00）被排到第 2 行。
	//   根因：`hlrEventNameOf` 摘不到块内名字时退回**整条标题** ⇒ 公告标题成了活动名。
	// 夹具（2026-11-26 真抓，`_audit-A-raw/hlr.event.*` 原样裁剪）：11-26 的官方/学院公告列表
	//   （首页 + 第 2 页）+ 4 篇新详情（official 11-17、学院公告 11-19/11-12/11-05；10-29、10-22 复用旧夹具）。
	//   ⚠️ 列表 URL 与 11-09 旧夹具相同 ⇒ 按仓库既有做法用 fixtureBody 显式 override（不覆盖 map.json，
	//     与 wd ⑪ 的 1126 夹具同一处理）；**详情 URL 是新地址，已登记进 `test/map.json`**。
	section("时空中的绘旅人 ⑫：公告帖只当窗口来源（外显 = 真活动名 / 子标题优先 / 反向证明）");
	{
		const NOW_HLR_AUDIT = Date.parse("2026-11-17T06:00:00+08:00");   // 审计现场：公告窗口在期、真活动 09:30 才开
		const NOW_HLR_1125 = Date.parse("2026-11-25T12:00:00+08:00");    // 真机：两个窗口都在期
		const U_OFFICIAL_1117 = "https://hlr.163.com/news/official/20261117/30882_1319806.html";
		const U_UPDATE_1119 = "https://hlr.163.com/news/update/20261120/30883_1320254.html";
		const U_UPDATE_1112 = "https://hlr.163.com/news/update/20261120/30883_1320253.html";
		const LIST_1126 = {
			official: FIX("hlr-official-list-1126"),
			update: FIX("hlr-update-list-1126"),
			updateP2: FIX("hlr-update-list-1126-p2")
		};
		const DETAIL_1126 = {};
		for (const u of [
			U_OFFICIAL_1117, U_UPDATE_1119, U_UPDATE_1112,
			"https://hlr.163.com/news/update/20261120/30883_1320252.html",
			"https://hlr.163.com/news/update/20261104/30883_1318708.html",
			"https://hlr.163.com/news/update/20261104/30883_1318707.html",
			"https://hlr.163.com/news/official/20261105/30882_1318851.html"
		]) DETAIL_1126[u] = fixtureBody(u);

		// ── 纯函数：体裁稿判据（正 / 反）──────────────────────────────────────────
		const NOTICE_TITLES = [
			"学院公告 | 11月12日不停服更新公告",
			"学院公告 | 11月19日不停服更新公告",
			"10月1日新增内容公告",
			"维护公告：11月12日09:30-10:30",
			"版本更新"
		];
		const REAL_TITLES = [
			"艾因生日活动「因爱你所爱」现已开启！",
			"全新活动「怪谈：时融」现已开启！",
			"版本更新「星轨纪元」",
			"「更新之夜」限时活动"
		];
		check("⑫ 体裁稿判据（正）：公告/维护/更新公告类标题全部识别为「整条标题是体裁稿」",
			NOTICE_TITLES.every((t) => HLR.hlrIsNoticeTitle(t)),
			JSON.stringify(NOTICE_TITLES.map((t) => [t, HLR.hlrIsNoticeTitle(t)])));
		check("⑫ 反向证明：正常活动名（含「更新」字样的 `版本更新「星轨纪元」`/`「更新之夜」`）**不**被误杀",
			REAL_TITLES.every((t) => HLR.hlrIsNoticeTitle(t) === false),
			JSON.stringify(REAL_TITLES.map((t) => [t, HLR.hlrIsNoticeTitle(t)])));

		// ── 纯函数：公告帖逐段取子标题（子标题优先；摘不到 ⇒ 空串）────────────────
		const d12 = HLR.hlrParseDetail(DETAIL_1126[U_UPDATE_1112]);
		const blocks12 = HLR.hlrBlocksOf(d12.contentHtml);
		const bfq = blocks12.find((b) => b.indexOf("往期生日画灵复刻") === 0);
		const bai = blocks12.find((b) => b.indexOf("活动时间：11月17日09:30") === 0);
		const bsecret = blocks12.find((b) => b.indexOf("秘密提醒") >= 0);
		check("⑫ 公告帖子项名：窗口前那段原文 = 「往期生日画灵复刻」（源站原文，不是公告标题）",
			!!bfq && HLR.hlrNoticeSubNameOf(bfq) === "往期生日画灵复刻",
			JSON.stringify(bfq && HLR.hlrNoticeSubNameOf(bfq)));
		check("⑫ 公告帖子项名：`活动时间：` 只是标签 ⇒ 退到段内第一个「…」= 「因爱你所爱」",
			!!bai && HLR.hlrNoticeSubNameOf(bai) === "因爱你所爱",
			JSON.stringify(bai && HLR.hlrNoticeSubNameOf(bai)));
		check("⑫ 公告帖子项名反证：摘不到名字的段返回空串（该段不产出，绝不拿公告标题顶）",
			!!bsecret && HLR.hlrNoticeSubNameOf(bsecret) === "",
			JSON.stringify(bsecret && HLR.hlrNoticeSubNameOf(bsecret)));
		check("⑫ 反向证明（旧路径）：同一段交给 `hlrEventNameOf` 仍会退回整条公告标题 —— 审计 A 的现场",
			!!bfq && d12.title === "学院公告 | 11月12日不停服更新公告" && HLR.hlrEventNameOf(bfq, d12.title) === d12.title,
			JSON.stringify(d12.title));

		// ── 端到端（11-26 列表/详情真夹具）────────────────────────────────────────
		const mkT1126 = (sink) => ({
			async fetchRaw(u) { throw new Error("hlr 1126 不该直连：" + u); },
			async fetchViaProxy(u) {
				const url = String(u);
				if (sink) sink.push(url);
				if (url === HLR.HLR_LIST_URL) return LIST_1126.official;
				if (url === HLR.HLR_UPDATE_LIST_URL) return LIST_1126.update;
				if (url === HLR.HLR_UPDATE_LIST_URL + "index_2.html") return LIST_1126.updateP2;
				const body = DETAIL_1126[url];
				if (!body) throw new Error("hlr 1126 没有这个 URL 的夹具：" + url);
				return body;
			}
		});
		const runAt = async (now, sinkEv, sinkG) => {
			const mkEng = (sink) => createEngine({ transport: mkT1126(sink), storage: makeStore(), now: () => now, timer: { setTimeout, clearTimeout } });
			// 两侧各自一个引擎（= 生产里两侧互相独立）
			const eEv = mkEng(sinkEv);
			const srcEv = eEv.__test.SOURCES.find((x) => x.id === "hlr");
			const ev = await eEv.__test.EVENT_FETCHERS["hlr"].default(srcEv.eventUrl, undefined, srcEv.tz);
			const eG = mkEng(sinkG);
			const srcG = eG.__test.SOURCES.find((x) => x.id === "hlr");
			const g = await eG.__test.GACHA_FETCHERS["hlr"](srcG.url, undefined, srcG.tz);
			return { ev, g };
		};

		const auditRun = await runAt(NOW_HLR_AUDIT, [], []);
		const evA = auditRun.ev;
		const viewA = evA ? T.sideViewOf(evA.events, NOW_HLR_AUDIT, "event", "hlr") : { primary: null };
		check("⑫ 审计现场（11-17 06:00）：显示层外显 = 「往期生日画灵复刻」11-14 09:30 ~ 11-26 05:00（真子活动名，不是公告）",
			!!evA && !!viewA.primary && viewA.primary.title === "往期生日画灵复刻"
			&& viewA.primary.startTs === Date.UTC(2026, 10, 14, 1, 30) && viewA.primary.endTs === Date.UTC(2026, 10, 25, 21, 0)
			&& !/公告|维护|更新公告/.test(String(viewA.primary.title)),
			JSON.stringify(evA && [evA.event, evA.eventDates, (evA.events || []).map((x) => x.title), viewA.primary && [viewA.primary.title, viewA.primary.startTs, viewA.primary.endTs]]));

		const calls1125 = [], callsG1125 = [];
		const realRun = await runAt(NOW_HLR_1125, calls1125, callsG1125);
		const evB = realRun.ev;
		const viewB = evB ? T.sideViewOf(evB.events, NOW_HLR_1125, "event", "hlr") : { primary: null };
		check("⑫ 真机（11-25 12:00）：外显 / 数组 / 悬停里**都不再有**「公告」标题（黑名单真的生效）",
			!!evB && !!viewB.primary && !/公告|维护/.test(String(viewB.primary.title))
			&& (evB.events || []).every((x) => !/公告|维护/.test(String(x.title)))
			&& !/公告|维护/.test(String(evB.eventHover || "")),
			JSON.stringify(evB && [viewB.primary && viewB.primary.title, (evB.events || []).map((x) => x.title), evB.eventHover]));
		check("⑫ 真机（11-25 12:00）：当期通稿活动「因爱你所爱」11-17 09:30 ~ 11-26 05:00 在数组/悬停里（档期逐字不变）",
			!!evB && evB.event === "因爱你所爱"
			&& (evB.events || []).some((x) => x.title === "因爱你所爱"
				&& x.startTs === Date.UTC(2026, 10, 17, 1, 30) && x.endTs === Date.UTC(2026, 10, 25, 21, 0))
			&& String(evB.eventHover || "").indexOf("因爱你所爱   11-17 09:30 ~ 11-26 05:00") >= 0,
			JSON.stringify(evB && [evB.event, evB.eventDates, evB.eventHover]));
		check("⑫ 请求预算不变：活动侧 10 次（官方 1 + 学院公告 1 + 第 2 页 1 + 详情 7）/ 卡池侧 6 次（2 列表 + 4 详情）",
			calls1125.length === 10 && callsG1125.length === 6,
			"event=" + calls1125.length + " gacha=" + callsG1125.length + " " + JSON.stringify(calls1125.map((u) => u.replace("https://hlr.163.com", ""))));
		check("⑫ 卡池侧不受影响（同一个抓取器、同一批详情）：外显仍是「因爱你所爱」11-17 ~ 11-26",
			!!realRun.g && realRun.g.banner === "因爱你所爱"
			&& realRun.g.bannerDates === "11-17 09:30 ~ 11-26 05:00"
			&& realRun.g.startTs === Date.UTC(2026, 10, 17, 1, 30) && realRun.g.endTs === Date.UTC(2026, 10, 25, 21, 0),
			JSON.stringify(realRun.g && [realRun.g.banner, realRun.g.bannerDates]));
	}

	// ─────────────────────⑬ 2026-12-01 审计复核：页面没改版，是内容空窗 ─────────────────────
	// 现场（NOTES 3.11 hlr 段）：2026-12-01 全量审计把两侧 nomatch 记成
	//   「`/news/official/` 改为 JS 外壳（25KB、无新闻列表）⇒ 旧 DOM 解析拿不到条目」。
	// 同日 16:45 复核（真抓，夹具 `hlr-official-list-1201`）：页面仍是整页 SSR（29,029 B / 26,039 字符
	// —— 审计量的"25KB"就是字符数），新闻列表 `<ul class="list">` 6 条在**文件尾部**，
	//   前 ~20KB 是 topBar/顶栏/页脚骨架 ⇒ 只读头部会误判；`hlrParseList` 逐条 6/6。
	// 真因 = 内容空窗：最后两条 11-17 通稿（窗口 11-26 05:00 收）与 11-19 公告（窗口最晚 11-26 05:00），
	//   11/26 的更新公告只发在 B 站/公众号、没发到官网 ⇒ now = 12-01 全部过期 ⇒ 两侧如实 null。
	// 本节钉三件事：① 真页照旧解析（外壳假说被证伪）；② 同一批真页面把 now 挪回期内照样出数据、
	//   挪到 12-01 就 null（空窗 ≠ 解析坏了）；③ 反向守卫：真"只剩骨架"的响应 ⇒ 抛 `hlr-list-shell`，
	//   不静默成「未公布」（2026-12-01 新增的结构守卫）。
	section("时空中的绘旅人 ⑬：2026-12-01 审计复核（真页仍可解析 / 空窗如实 null / 外壳抛 hlr-list-shell）");
	{
		const FULL = FIX("hlr-official-list-1201");            // 2026-12-01 真抓整页（含头尾骨架）
		const SHELL = FIX("hlr-official-list-1201-shell");     // 同一页去掉 <ul class="list">（模拟"只剩外壳"）
		const UPDATE = FIX("hlr-update-list-1126");            // 11-26 真抓；与 12-01 真页逐条相同
		const UPDATE_P2 = FIX("hlr-update-list-1126-p2");
		const U_P2 = HLR.HLR_UPDATE_LIST_URL + "index_2.html";
		const NOW_1201 = Date.parse("2026-12-01T16:50:00+08:00");
		const NOW_1118 = Date.parse("2026-11-18T12:00:00+08:00");

		// ── 纯函数：真页 vs 外壳 ────────────────────────────────────────────────
		const fullItems = HLR.hlrParseList(FULL);
		check("⑬ 12-01 真页（整页 29,029 B）：hlrParseList 出 6 条，第 1 条 = 11-17「因爱你所爱」",
			fullItems.length === 6 && /\/20261117\/30882_1319806\.html$/.test(fullItems[0].url)
			&& fullItems[0].title === "艾因生日活动「因爱你所爱」现已开启！",
			JSON.stringify(fullItems.map((x) => x.dateText + " " + x.title)));
		check("⑬ 反向证明（审计现场形态）：去掉 <ul class=\"list\"> 后同一页 hlrParseList 出 0 条",
			HLR.hlrParseList(SHELL).length === 0, String(HLR.hlrParseList(SHELL).length));
		check("⑬ 真页里最新条目 = 20261117（official）/ 20261120（update）——官网自 11-20 起无新通告",
			fullItems[0].dateText === "20261117" && HLR.hlrParseList(UPDATE)[0].dateText === "20261120",
			JSON.stringify([fullItems[0].dateText, HLR.hlrParseList(UPDATE)[0].dateText]));

		// ── 端到端：同一批真页面，两个 now ──────────────────────────────────────
		const mkT = (officialBody, updateBody, sink) => ({
			async fetchRaw(u) { throw new Error("hlr ⑬ 不该直连：" + u); },
			async fetchViaProxy(u) {
				const url = String(u);
				if (sink) sink.push(url);
				if (url === HLR.HLR_LIST_URL) return officialBody;
				if (url === HLR.HLR_UPDATE_LIST_URL) return updateBody;
				if (url === U_P2) return UPDATE_P2;
				const m = /\/news\/(?:official|update)\/\d{8}\/3088\d_\d+\.html/.exec(url);
				if (m) {
					try { return fixtureBody(url); } catch { throw new Error("http-404"); }   // 缺夹具的 B站公告按 404 跳过
				}
				throw new Error("hlr ⑬ 没有这个 URL 的夹具：" + url);
			}
		});
		const runSide = async (now, officialBody, updateBody = UPDATE) => {
			const e = createEngine({ transport: mkT(officialBody, updateBody), storage: makeStore(), now: () => now, timer: { setTimeout, clearTimeout } });
			const s = e.__test.SOURCES.find((x) => x.id === "hlr");
			const out = {};
			try { out.g = await e.__test.GACHA_FETCHERS["hlr"](s.url, undefined, s.tz); } catch (err) { out.gErr = String((err && err.message) || err); }
			try { out.ev = await e.__test.EVENT_FETCHERS["hlr"].default(s.eventUrl, undefined, s.tz); } catch (err) { out.evErr = String((err && err.message) || err); }
			return out;
		};

		const live = await runSide(NOW_1118, FULL);
		check("⑬ 同一批真页面 + 期内 now（11-18 12:00）⇒ 卡池出「因爱你所爱」11-17 09:30 ~ 11-26 05:00",
			!!live.g && live.g.banner === "因爱你所爱" && live.g.bannerDates === "11-17 09:30 ~ 11-26 05:00"
			&& live.g.startTs === Date.UTC(2026, 10, 17, 1, 30) && live.g.endTs === Date.UTC(2026, 10, 25, 21, 0),
			JSON.stringify([live.gErr, live.g && [live.g.banner, live.g.bannerDates, live.g.roles]]));
		check("⑬ 期内 now ⇒ 活动侧同样出「因爱你所爱」（两侧同源，页面解析没坏）",
			!!live.ev && live.ev.event === "因爱你所爱" && live.ev.eventDates === "11-17 09:30 ~ 11-26 05:00",
			JSON.stringify([live.evErr, live.ev && [live.ev.event, live.ev.eventDates]]));

		const gap = await runSide(NOW_1201, FULL);
		check("⑬ 真机 now（12-01 16:50，最后窗口 11-26 05:00 已过期）⇒ 卡池如实 null **且不抛错**（空窗 ≠ 失败）",
			gap.g === null && gap.gErr === void 0, String(gap.gErr || JSON.stringify(gap.g)));
		check("⑬ 真机 now ⇒ 活动侧同样如实 null 且不抛错（不拿 11-26 结束的旧活动顶）",
			gap.ev === null && gap.evErr === void 0, String(gap.evErr || JSON.stringify(gap.ev)));

		// ── 反向守卫：真外壳 ⇒ 抛结构错误，不静默成「未公布」────────────────────
		// 两类列表都只剩骨架才是"源站改版"；只挂一类时沿用既有口径（另一类照常出条，不整侧作废）
		const shellRun = await runSide(NOW_1201, SHELL, SHELL);
		check("⑬ 反向守卫：列表只剩骨架（无 <ul class=\"list\">、无新闻链接）⇒ 卡池侧抛 `hlr-list-shell`（失败 ≠ 未公布）",
			/^hlr-list-shell/.test(String(shellRun.gErr)) && shellRun.g === void 0,
			JSON.stringify([shellRun.gErr, shellRun.g]));
		check("⑬ 反向守卫：同一份外壳响应 ⇒ 活动侧也抛 `hlr-list-shell`，不是 null",
			/^hlr-list-shell/.test(String(shellRun.evErr)) && shellRun.ev === void 0,
			JSON.stringify([shellRun.evErr, shellRun.ev]));
	// ─────────────────────⑭ 2026-12-14 活动「更新后」起点锚到同篇维护结束 ────────────────────
	section("时空中的绘旅人 ⑭：同篇维护结束时刻锚定「更新后」活动起点");
	{
		const DETAIL_URL = "https://hlr.163.com/news/official/20261207/30882_1322168.html";
		const body = fixtureBody(DETAIL_URL);
		const detail = HLR.hlrParseDetail(body);
		const year = HLR.hlrYearOf(detail, DETAIL_URL);
		const blocks = HLR.hlrBlocksOf(detail.contentHtml);
		const event = blocks.find((b) => b.includes("缱绻假日·旋影逐心"));
		const at = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h, mi) - 8 * 3600 * 1000;
		const maintenance = HLR.hlrMaintenanceTextOf(detail.contentHtml);
		const windowsWith = (line, anchorLine) => HLR.hlrWindowsWithMaintenanceOf(line, anchorLine, year, TZ_CN);
		const after = blocks[blocks.indexOf(event) + 1];
		check("⑭ 真实公告含独立维护窗 + 缱绻假日活动段，标题/年份可读", !!event && year === 2026 && maintenance === "2026年11月26日09:30 - 10:30", JSON.stringify([detail.title,year,maintenance]));
		check("⑭ 「更新后」窗口可由 11-26 10:30 维护结束时刻补起点", HLR.hlrWindowsOf(event,year,TZ_CN).length===0 && windowsWith(event,maintenance).some(w=>w.startTs===at(2026,11,26,10,30)&&w.endTs===at(2027,1,7,5,0)), JSON.stringify(windowsWith(event,maintenance)));
		check("⑭ 相对窗口日期与维护日期不一致时不锚定", windowsWith("2026年12月10日更新后 - 2026年12月24日05:00",maintenance).length===0, JSON.stringify(windowsWith("2026年12月10日更新后 - 2026年12月24日05:00",maintenance)));
		check("⑭ 后续活动段不继承紧邻活动已消费的维护锚点", !!after && windowsWith(after,event).length===0, JSON.stringify(after&&windowsWith(after,event)));
		{
			const LIST_URL = "https://hlr.163.com/news/official/?maintenance-anchor-test=1";
			const listHtml = `<a title="学院公告 | 11月26日不停服更新公告" href="${DETAIL_URL}"><span class="comment">2026年11月26日09:30 - 10:30</span></a>`;
			const calls = [];
			const transport = {
				async fetchRaw(u) { throw new Error("must proxy " + u); },
				async fetchViaProxy(u) { calls.push(String(u)); if (String(u)===LIST_URL) return listHtml; if (String(u)===HLR.HLR_LIST_URL) return B.hlrList; if (String(u)===DETAIL_URL) return body; throw new Error("unexpected HLR URL " + u); }
			};
			const engine = createEngine({ transport, storage: makeStore(), now: () => Date.parse("2026-12-20T12:00:00+08:00"), timer: { setTimeout, clearTimeout } });
			const entry = engine.__test.SOURCES.find((x) => x.id === "hlr");
			const fetched = await engine.__test.EVENT_FETCHERS.hlr.default(LIST_URL, undefined, entry.tz);
			check("⑭-端到端 活动抓取器把维护结束时刻接入外显窗口", !!fetched && fetched.event === "缱绻假日·旋影逐心" && fetched.eventDates === "2026-11-26 10:30 ~ 2027-01-07 05:00", JSON.stringify(fetched && [fetched.event,fetched.eventDates]));
			check("⑭-端到端 请求列表后只抓真实公告详情一次", calls.length === 2 && calls[0]===LIST_URL && calls[1]===DETAIL_URL, JSON.stringify(calls));
		}
	}
}

	// ─────────────────────⑮ 2026-12-26 卡池段「更新后」起点锚到同篇维护结束 ────────────────────
	// 形状参照 _scratch/hlr-1226 真机落盘（只读、不进夹具）：学院公告的卡池段常把起点写成
	//   「12月10日更新后-12月24日05:00」（无钟点），旧口径只走 hlrWindowsOf ⇒ 0 窗口 ⇒ 卡池侧「未公布」。
	// 修法：hlrWindowsOf 解不出窗口时，才用**同篇**公告的【更新时间】/【维护时间】结束时刻去锚定；
	//   没有维护段 / 日期对不上 ⇒ 不锚定、不猜钟点。本节用合成正文分别钉 B1–B4。
	section("时空中的绘旅人 ⑮：卡池段「更新后」起点锚到同篇维护结束（合成正文）");
	{
		const mkHtml = (maintLine) => `<div class="artText">${maintLine == null ? "" : `<h2>【更新时间】</h2><p>${maintLine}</p>`}<p>1.[溯影留声]系列画廊限时开启<br />12月10日更新后-12月24日05:00，「溯影留声」卡池开启。画灵艾因SSR[于风暴中]、罗夏SSR[万有引力]获得概率提升。</p></div>`;
		const cardBlockOf = (html) => HLR.hlrBlocksOf(html).find((b) => /画廊|卡池/.test(b));

		// B1：同篇有 12-10 维护段 ⇒ 用维护结束时刻（10:30）作为「更新后」起点锚点
		const html1 = mkHtml("2026年12月10日09:30 - 10:30");
		const maint1 = HLR.hlrMaintenanceTextOf(html1);
		const block1 = cardBlockOf(html1);
		const rows1 = block1 ? HLR.hlrGalleryRowsOf(block1, 2026, TZ_CN, maint1) : [];
		check("⑮ B1 同篇有 12-10 维护段 ⇒ 卡池段产出一条池：banner=溯影留声 / roles=于风暴中、万有引力",
			maint1 === "2026年12月10日09:30 - 10:30" && rows1.length === 1
			&& rows1[0].banner === "溯影留声" && rows1[0].roles === "于风暴中、万有引力",
			JSON.stringify([maint1, rows1]));
		check("⑮ B1 窗口两端：startTs = 12-10 10:30 +08（维护结束）/ endTs = 12-24 05:00 +08",
			rows1.length === 1 && rows1[0].startTs === Date.UTC(2026, 11, 10, 2, 30)
			&& rows1[0].endTs === Date.UTC(2026, 11, 23, 21, 0),
			JSON.stringify(rows1[0] && [rows1[0].startTs, rows1[0].endTs]));

		// B2：没有维护段 ⇒ 拿不到锚点，不猜 09:30 之类固定钟点
		const htmlNo = mkHtml(null);
		const maintNo = HLR.hlrMaintenanceTextOf(htmlNo);
		const blockNo = cardBlockOf(htmlNo);
		const rowsNo = blockNo ? HLR.hlrGalleryRowsOf(blockNo, 2026, TZ_CN, maintNo) : [];
		check("⑮ B2 同篇没有维护段 ⇒ 「更新后」卡池段不产出（不猜钟点）",
			maintNo === "" && rowsNo.length === 0,
			JSON.stringify([maintNo, rowsNo]));

		// B3：有维护段但日期不同（12-11 vs 窗口起点 12-10）⇒ 不能把别的维护时刻张冠李戴
		const htmlDiff = mkHtml("2026年12月11日09:30 - 10:30");
		const maintDiff = HLR.hlrMaintenanceTextOf(htmlDiff);
		const blockDiff = cardBlockOf(htmlDiff);
		const rowsDiff = blockDiff ? HLR.hlrGalleryRowsOf(blockDiff, 2026, TZ_CN, maintDiff) : [];
		check("⑮ B3 维护段日期（12-11）与窗口起点日期（12-10）不同 ⇒ 不锚定、不产出",
			maintDiff === "2026年12月11日09:30 - 10:30" && rowsDiff.length === 0,
			JSON.stringify([maintDiff, rowsDiff]));

		// B4：同一段在旧口径（第 4 参空串）下不产出 —— 证明新分支才是它能出数据的原因
		check("⑮ B4 反向证明：第 4 参传空串（旧口径）⇒ 同一段不产出；hlrWindowsOf 本身也是 0 窗口",
			!!block1 && HLR.hlrGalleryRowsOf(block1, 2026, TZ_CN, "").length === 0
			&& HLR.hlrWindowsOf(block1, 2026, TZ_CN).length === 0,
			JSON.stringify(block1 && [HLR.hlrWindowsOf(block1, 2026, TZ_CN), HLR.hlrGalleryRowsOf(block1, 2026, TZ_CN, "")]));
	}

	// ─────────────────────⑯ 2026-12-26 官方通稿「配套卡池「…」+更新后」────────────────────
	// 现场（_scratch 真机落盘，2026-12-26 08:00 +08）：官方通稿（12-16 列表 / artDate 2026-12-10）
	//   「全新活动「代号：重燃」现已开启！」正文三段：
	//   `12月10日更新后 - 12月24日05:00，「代号：重燃」活动开启，配套卡池「溯影留声·视心」限时开启。`
	//   旧口径两处都解析不出：① 池名只在「配套卡池「…」」（卡池在引号前），三条名字正则都不认；
	//   ② 本文没有【更新时间】维护块 ⇒ 「更新后」拿不到锚点，0 窗口 ⇒ 整段丢。
	// 修法：① 名字正则补「配套卡池「…」/ 画廊「…」」；② 同一轮抓到的官网公告里按维护日期建锚点池
	//   （官方通稿无同篇维护段时才用，日期对不上/冲突不锚定）⇒ 12-10 09:30-10:30 锚定 12月10日更新后。
	// 夹具（全 2026-12-26 真抓）：hlr-official-list-1226 / hlr-update-list-1226 /
	//   hlr-official-detail-20261216 / hlr-update-detail-20261215-1322899 / -1322169
	//   + 既有 hlr-official-detail-20261117。
	section("时空中的绘旅人 ⑯：官方通稿「配套卡池「…」+更新后」（跨篇同站维护锚点 + 真实夹具端到端）");
	{
		const OFF_LIST = "https://hlr.163.com/news/official/";
		const UPD_LIST = "https://hlr.163.com/news/update/";
		const D_OFFICIAL = "https://hlr.163.com/news/official/20261216/30882_1323102.html";
		const D_OFFICIAL_OLD = "https://hlr.163.com/news/official/20261117/30882_1319806.html";
		const D_UPDATE_1210 = "https://hlr.163.com/news/update/20261215/30883_1322899.html";
		const D_UPDATE_1203 = "https://hlr.163.com/news/update/20261215/30883_1322169.html";
		const bodies = {
			[OFF_LIST]: FIX("hlr-official-list-1226"),
			[UPD_LIST]: FIX("hlr-update-list-1226"),
			[D_OFFICIAL]: FIX("hlr-official-detail-20261216"),
			[D_OFFICIAL_OLD]: FIX("hlr-official-detail-20261117"),
			[D_UPDATE_1210]: FIX("hlr-update-detail-20261215-1322899"),
			[D_UPDATE_1203]: FIX("hlr-update-detail-20261215-1322169")
		};
		// 纯函数：官方通稿解析出三段「配套卡池」+ 系列池段；本文 maintenanceText 为空
		const off = HLR.hlrParseDetail(bodies[D_OFFICIAL]);
		const offYear = HLR.hlrYearOf(off, D_OFFICIAL);
		const offMaint = HLR.hlrMaintenanceTextOf(off.contentHtml);
		const offBlocks = HLR.hlrBlocksOf(off.contentHtml);
		const up10 = HLR.hlrParseDetail(bodies[D_UPDATE_1210]);
		const up10Maint = HLR.hlrMaintenanceTextOf(up10.contentHtml);
		const up10Anchor = HLR.hlrMaintenanceAnchorOf(up10Maint, 2026, TZ_CN);
		check("⑯ 夹具前提：官方通稿标题「全新活动「代号：重燃」现已开启！」date=2026-12-10 且本文无维护段；同日学院公告维护 09:30-10:30",
			off.title === "全新活动「代号：重燃」现已开启！" && offYear === 2026 && offMaint === ""
			&& up10Maint === "2026年12月10日09:30 - 10:30"
			&& !!up10Anchor && up10Anchor.y === 2026 && up10Anchor.mo === 12 && up10Anchor.d === 10
			&& up10Anchor.endTs === Date.UTC(2026, 11, 10, 2, 30),
			JSON.stringify([off.title, off.dateText, offMaint, up10Maint, up10Anchor]));
		const cardBlocks = offBlocks.filter((b) => /配套卡池/.test(b));
		const rowsOf = (b, mt, pool) => HLR.hlrGalleryRowsOf(b, offYear, TZ_CN, mt, pool);
		const companionRows = cardBlocks.flatMap((b) => rowsOf(b, "", [up10Maint]));
		check("⑯ 三条配套卡池都解出（视心/于风暴中、遗痕/万有引力、承忆/暮雨渡河）+ 窗口 12-10 10:30 ~ 12-24 05:00",
			companionRows.length === 3
			&& companionRows[0].banner === "溯影留声·视心" && companionRows[0].roles === "于风暴中"
			&& companionRows[1].banner === "溯影留声·遗痕" && companionRows[1].roles === "万有引力"
			&& companionRows[2].banner === "溯影留声·承忆" && companionRows[2].roles === "暮雨渡河"
			&& companionRows.every((r) => r.display === "12-10 10:30 ~ 12-24 05:00"
				&& r.raw === "12月10日更新后 ~ 12月24日05:00"
				&& r.startTs === Date.UTC(2026, 11, 10, 2, 30)
				&& r.endTs === Date.UTC(2026, 11, 23, 21, 0)),
			JSON.stringify(companionRows.map((r) => [r.banner, r.roles, r.display, r.startTs, r.endTs])));
		// 系列池段（「溯影留声」卡池开启）同样用跨篇锚点解出
		const seriesBlock = offBlocks.find((b) => b.includes("「溯影留声」卡池开启"));
		const seriesRows = seriesBlock ? rowsOf(seriesBlock, "", [up10Maint]) : [];
		check("⑯ 系列池段「「溯影留声」卡池开启」也由同一跨篇锚点解出（roles = 于风暴中、万有引力、暮雨渡河）",
			seriesRows.length === 1 && seriesRows[0].banner === "溯影留声"
			&& seriesRows[0].roles === "于风暴中、万有引力、暮雨渡河"
			&& seriesRows[0].startTs === Date.UTC(2026, 11, 10, 2, 30),
			JSON.stringify(seriesRows));
		// 反证 ①：没有锚点池（第 5 参空数组）⇒ 配套卡池段 0 行（不猜钟点）
		const firstCard = cardBlocks.find((b) => b.includes("溯影留声·视心"));
		check("⑯ 反证：没有跨篇锚点池 ⇒ 配套卡池段 0 行（不猜 10:30；hlrWindowsOf 本身 0 窗口）",
			!!firstCard && rowsOf(firstCard, "", []).length === 0
			&& HLR.hlrWindowsOf(firstCard, offYear, TZ_CN).length === 0,
			JSON.stringify(firstCard && [HLR.hlrWindowsOf(firstCard, offYear, TZ_CN), rowsOf(firstCard, "", [])]));
		// 反证 ②：锚点日期不同（12-11）⇒ 不锚定、0 行（不张冠李戴）
		const wrongDay = up10Maint.replace("12月10日", "12月11日");
		check("⑯ 反证：锚点维护日期（12-11）与窗口起点日期（12-10）不同 ⇒ 0 行",
			!!firstCard && rowsOf(firstCard, "", [wrongDay]).length === 0,
			JSON.stringify(firstCard && rowsOf(firstCard, "", [wrongDay])));
		// 反证 ③：把「配套卡池「…」」的池名引号拿掉 ⇒ 摘不到池名 ⇒ 0 行（证明新名字正则必需）
		const noName = firstCard ? firstCard.replace(/配套卡池「[^」]+」/, "配套卡池") : "";
		check("⑯ 反证：抹掉「配套卡池「…」」里的池名 ⇒ 摘不到池名、该段 0 行",
			!!noName && rowsOf(noName, "", [up10Maint]).length === 0,
			JSON.stringify(noName && rowsOf(noName, "", [up10Maint])));
		// 反证 ④：同篇维护段存在但日期不同（B3 口径）⇒ 不再尝试跨篇锚点池（同篇优先，不混用）
		const wrongOwn = up10Maint.replace("12月10日", "12月11日");
		check("⑯ 反证：同篇维护段日期不对 ⇒ 不退回跨篇锚点池（第 4 参非空时不看第 5 参）",
			!!firstCard && rowsOf(firstCard, wrongOwn, [up10Maint]).length === 0,
			JSON.stringify(firstCard && rowsOf(firstCard, wrongOwn, [up10Maint])));
		// 端到端：真夹具 6 次请求（两列表 + 官方 2 + 学院 2），now = 2026-12-15 12:00（池在期）
		const calls = [];
		const transport = {
			async fetchRaw(u) { throw new Error("hlr 必须走代理：" + u); },
			async fetchViaProxy(u) {
				const s = String(u);
				calls.push(s);
				const b = bodies[s];
				if (b == null) throw new Error("unexpected HLR URL " + s);
				return b;
			}
		};
		const NOW_LIVE = Date.parse("2026-12-15T12:00:00+08:00");
		const eng = createEngine({ transport, storage: makeStore(), now: () => NOW_LIVE, timer: { setTimeout, clearTimeout } });
		const entry = eng.__test.SOURCES.find((x) => x.id === "hlr");
		const g = await eng.__test.GACHA_FETCHERS["hlr"](entry.url, undefined, entry.tz);
		check("⑯ 端到端：请求 6 次（官方/学院列表 + 各 2 篇详情，顺序不变）",
			calls.length === 6
			&& calls[0] === OFF_LIST && calls[1] === UPD_LIST
			&& calls[2] === D_OFFICIAL && calls[3] === D_OFFICIAL_OLD
			&& calls[4] === D_UPDATE_1210 && calls[5] === D_UPDATE_1203,
			JSON.stringify(calls));
		check("⑯ 端到端：外显切到配套卡池「溯影留声·视心」/ 于风暴中 / 12-10 10:30 ~ 12-24 05:00（旧口径只有系列池）",
			!!g && g.banner === "溯影留声·视心" && g.roles === "于风暴中"
			&& g.bannerDates === "12-10 10:30 ~ 12-24 05:00"
			&& g.bannerDatesRaw === "12月10日更新后 ~ 12月24日05:00"
			&& g.startTs === Date.UTC(2026, 11, 10, 2, 30) && g.endTs === Date.UTC(2026, 11, 23, 21, 0),
			JSON.stringify(g && [g.banner, g.roles, g.bannerDates, g.bannerDatesRaw]));
		const hoverTitles = (g && g.gachaHoverItems || []).map((x) => x.title);
		check("⑯ 端到端：gacha[] / 悬停 4 条 = 三条配套卡池 + 系列池（同窗口 dedupe 掉学院公告重复的「溯影留声」）",
			!!g && g.gacha.length === 4 && hoverTitles.length === 4
			&& hoverTitles[0] === "溯影留声·视心：于风暴中"
			&& hoverTitles[1] === "溯影留声·遗痕：万有引力"
			&& hoverTitles[2] === "溯影留声·承忆：暮雨渡河"
			&& hoverTitles[3] === "溯影留声：于风暴中、万有引力、暮雨渡河"
			&& g.bannerHover.includes("溯影留声·视心：于风暴中")
			&& g.bannerHover.includes("溯影留声·遗痕：万有引力")
			&& g.bannerHover.includes("溯影留声·承忆：暮雨渡河")
			&& g.bannerHover.includes("12月10日更新后 ~ 12月24日05:00"),
			JSON.stringify([hoverTitles, g && g.bannerHover]));
		// 端到端：2026-12-26 08:00（档期已过）⇒ null（本轮修复不会把 12-24 的过期池留在外显）
		const calls26 = [];
		const eng26 = createEngine({
			transport: { async fetchRaw(u) { throw new Error("must proxy " + u); }, async fetchViaProxy(u) { const s = String(u); calls26.push(s); const b = bodies[s]; if (b == null) throw new Error("unexpected " + s); return b; } },
			storage: makeStore(), now: () => Date.parse("2026-12-26T08:00:00+08:00"), timer: { setTimeout, clearTimeout }
		});
		const entry26 = eng26.__test.SOURCES.find((x) => x.id === "hlr");
		const g26 = await eng26.__test.GACHA_FETCHERS["hlr"](entry26.url, undefined, entry26.tz);
		check("⑯ 端到端：now = 2026-12-26 08:00（12-24 05:00 已结束）⇒ 卡池侧如实 null（仍是 6 次请求）",
			g26 === null && calls26.length === 6, JSON.stringify([g26 && g26.banner, calls26.length]));
	}
	}
