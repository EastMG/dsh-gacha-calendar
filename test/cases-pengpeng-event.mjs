// test/cases-pengpeng-event.mjs —— 夜幕之下：活动侧（**TapTap 官方 tab 页的 SSR**，2026-11-13 换源）
//
// ── 本段守什么 ──
//   ① 注册：`pengpeng.eventUrl` = `https://www.taptap.cn/app/746164/topic?type=official`
//      （**允许路径的 tab 页**，不再是 `webapiv2` —— robots.txt 明确 Disallow 那两条接口），
//      `eventSource` 仍是「TapTap」（用户可见标签不改）；旧 bwiki `公告/` 仍是 `eventAltSources`；
//      卡池侧本批**默认置空**（2026-11-13 用户拍板）+ 两个 bwiki 备选（SMW ask / /pengpeng 表格，
//      解析逐字断言在 cases-new5 ④）；
//   ② 解析：两页真夹具（`?page=1` / `?page=2`）各 10 帖；标题 + `topic.summary` 的纯文本行；
//      活动名取标题里的【…】，窗口取 `▸活动时间：…` 那一行；**省年份的借该帖发布时刻补年**（【家族遗藏】），
//      拿不到发布时刻仍不解（不猜当前年）；
//   ③ 当期（2026-11-11 00:00 +08）：两页都含在期活动 ⇒ **2 个请求，保留两条活动**；
//      外显 = 新风同行 11-05 05:00 ~ 11-19 04:59；
//   ④ 反向证明：删掉「活动时间：」⇒ 解析空、抓取 null；无年份且无线索 ⇒ 不是窗口；`__NUXT_DATA__` 缺失 /
//      SSR 里没有帖子列表 ⇒ 抛错（抓取失败 ≠ 未公布）；
//   ⑤ 第 2 页抓挂不影响第 1 页（如实 null，不抛错）；
//   ⑥ 旧 bwiki 源（altSources）仍能手动用：期内 now（09-15）照样出「彷徨往昔」；
//   ⑦ 翻页策略：第 1 页覆盖不到当前窗口（10-30）仍读第 2 页 ⇒ 画廊夜游，2 个请求。
//   ⑧ 2026-11-26（活网审计 A）：空档期只公布了「下一期预告」（【秘密弹道】11-26 05:00 开）⇒
//      外显仍 null（不拿未来期冒充），`events[]`/悬停收「起点明确在未来、终点未过」的条目；
//      同一份夹具过了 05:00 就照常成为当期外显（证明差别只在"什么时候算当期"）。
//
// 夹具（均真抓；`response.txt.meta.json` 记 url / capturedAt / trim）：
//   · `pengpeng-taptap-topic-p1` / `-p2`（2026-11-13 抓；只留 `<script id="__NUXT_DATA__">` 段）
//   · `pengpeng-announce-pages` + `pengpeng-overview-20260910`（旧 bwiki 源，回归用）
// 时间断言写绝对毫秒，UTC 与 +08 两道门禁同一份期望值。

import { createEngine } from "../packages/core/core.mjs";
import { check, section, assertHoverConvention } from "./harness.mjs";
import { readFileSync } from "node:fs";
import { T } from "./load.mjs";

const TZ_CN = "Asia/Shanghai";
const PP = T.parsers.pengpeng;
const TT = T.parsers["taptap-topic"];
const fxText = (p) => readFileSync(new URL("./fixtures/" + p, import.meta.url), "utf8");

const B = {
	t1: fxText("pengpeng-taptap-topic-p1/response.txt"),
	t2: fxText("pengpeng-taptap-topic-p2/response.txt"),
	// 2026-11-26 审计当天（活网审计 A）的原始响应快照：
	//   第 1 页含【秘密弹道】预告 `2026年11月26日 05:00 ~ 2026年12月10日 04:59`；
	//   两页都**没有**覆盖当天 02:52 的在期活动（上一期 新风同行 11-19 已结束）。
	// ⚠️ 与 p1/p2 **同一个 URL** 的又一次快照 ⇒ 不进 map.json（避免改掉其它批次对默认源的期望，
	//    先例见 test/cases-batch4.mjs 的 nikki4 11-26 列表）；本文件按路径直读 + 显式覆盖。
	p1_1125: fxText("pengpeng-taptap-topic-20261125-p1/response.txt"),
	p2_1125: fxText("pengpeng-taptap-topic-20261125-p2/response.txt"),
	pages: fxText("pengpeng-announce-pages/response.txt"),
	overview: fxText("pengpeng-overview-20260910/response.txt")
};

const TOPIC1 = PP.PENGPENG_TAPTAP_PAGE_URL;
const TOPIC2 = PP.pengpengTaptapPageUrl(TOPIC1, 2);

// 2026-11-11 00:00 +08（= 活网验收时刻）：新风同行 11-05 ~ 11-19 在期
const NOW_LIVE = Date.parse("2026-11-11T00:00:00+08:00");
// 2026-10-30 00:00 +08：第 1 页没有在期活动（画廊夜游在第 2 页，10-29 ~ 11-12）
const NOW_OLS = Date.parse("2026-10-30T00:00:00+08:00");
// 旧 bwiki 源批内时刻（2026-09-15）：彷徨往昔 09-12 ~ 09-29 在期
const NOW_PP = Date.parse("2026-09-15T12:00:00+08:00");

// URL → 响应体映射；`overrides` 用于反向证明（整页替换），`failUrls` 用于「第 N 页抓挂」。
// `calls` 记下每次代理请求的 { url, referer }（tab 页无 ACAO ⇒ 必须走宿主代理 + Referer）。
function makeTransport(overrides, failUrls) {
	const ov = overrides || {};
	const bad = new Set(failUrls || []);
	const rec = [];
	const bodyOf = (url) => {
		const u = String(url).replace(/[?&]origin=\*/, "");
		if (ov[u] != null) return ov[u];
		if (u === TOPIC1) return B.t1;
		if (u === TOPIC2) return B.t2;
		if (u === PP.PENGPENG_EVENT_URL) return B.pages;
		if (/action=parse&page=.*&prop=wikitext/.test(u)) return B.overview;
		throw new Error("pengpeng 用例没有这个 URL 的夹具：" + u);
	};
	return {
		calls: rec,
		async fetchRaw(url) {
			rec.push({ url: String(url), referer: "" });
			const body = bodyOf(url);
			return { ok: true, status: 200, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) };
		},
		async fetchViaProxy(url, opts) {
			rec.push({ url: String(url), referer: String((opts && opts.referer) || "") });
			if (bad.has(String(url))) throw new Error("http-500");
			return bodyOf(url);
		}
	};
}
const makeStore = () => {
	const m = new Map();
	return { map: m, async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } };
};
const engineAt = (now, transport) => createEngine({
	transport,
	storage: makeStore(),
	now: () => now,
	timer: { setTimeout, clearTimeout }
});
const urlsOf = (tr) => tr.calls.map((c) => c.url);

// ── 夹具改写（都在**真实响应**上动刀，不手搓 devalue 数组）────────────────────────
// 把 `▸活动时间：…` 改成 `▸时间：…` ⇒ 解析器认不出（反向证明「只认活动时间那一行」）
function withoutActivityLines(html) {
	return html.split("▸活动时间：").join("▸时间：");
}
// 把 11-03 那帖的当期窗口改成**已经结束**的（反向证明翻页：第 1 页覆盖不到 ⇒ 翻第 2 页）
function page1WithEndedWindow() {
	return B.t1
		.split("2026年11月5日 05:00 - 2026年11月19日 04:59")
		.join("2026年9月1日 05:00 - 2026年9月2日 04:59");
}
// 去掉 `__NUXT_DATA__` 这个 id（反向证明：没有 SSR payload ⇒ 抛 taptap-topic:no-nuxt）
function withoutNuxt(html) {
	return html.split('id="__NUXT_DATA__"').join('id="__NO_NUXT__"');
}
// 换成"合法但没有任何帖子列表"的 devalue 数组（反向证明：结构变了 ⇒ 抛 taptap-topic:no-post）
function withoutList(html) {
	const bare = '<script type="application/json" id="__NUXT_DATA__">[["ShallowReactive",1],{"data":2},{"x":3},"y"]</script>';
	return html.replace(/<script[^>]*\bid="__NUXT_DATA__"[^>]*>[\s\S]*?<\/script>/, bare);
}

export default async function runPengpengEvent() {
	// ─────────────────────① 注册 ─────────────────────
	section("夜幕之下 ①：活动侧注册（默认 = TapTap tab 页 SSR；bwiki 公告仍是备选；卡池默认置空 + 两个备选）");
	{
		const s = T.SOURCES.find((x) => x.id === "pengpeng") || null;
		check("pengpeng eventUrl = TapTap tab 页 `app/746164/topic?type=official`（允许路径）",
			!!s && s.eventUrl === TOPIC1 && /^https:\/\/www\.taptap\.cn\/app\/746164\/topic\?type=official$/.test(String(s.eventUrl)),
			s ? String(s.eventUrl) : "缺失");
		check("反证：活动侧地址**不再**指向 `webapiv2`（robots.txt 的 Disallow 路径）",
			!!s && String(s.eventUrl).indexOf("webapiv2") < 0, s ? String(s.eventUrl) : "缺失");
		check("pengpeng 活动来源标签 = 「TapTap」（换抓取方式不改用户可见标签）",
			!!s && s.eventSource === "TapTap", s ? String(s.eventSource) : "缺失");
		check("pengpeng 卡池侧默认置空（url=\"\"、不写 source）—— 2026-11-13 起卡池只手动启用",
			!!s && s.url === "" && s.source === void 0,
			s ? JSON.stringify({ url: s.url, source: s.source }) : "缺失");
		check("卡池两个 bwiki 备选：① SMW ask「Bwiki（停更）」 ② /pengpeng 表格「Bwiki 表格（停更）」",
			!!s && (s.altSources || []).length === 2
			&& s.altSources[0].label === "Bwiki（停更）" && s.altSources[0].fetcher === "pengpeng-bwiki-ask"
			&& s.altSources[1].label === "Bwiki 表格（停更）" && s.altSources[1].fetcher === "pengpeng-bwiki-table"
			&& typeof T.GACHA_FETCHERS["pengpeng-bwiki-ask"] === "function"
			&& typeof T.GACHA_FETCHERS["pengpeng-bwiki-table"] === "function",
			s ? JSON.stringify(s.altSources) : "缺失");
		check("旧 bwiki 活动源保留在 eventAltSources（url + 抓取器键 pengpeng-bwiki + 标签如实）",
			!!s && (s.eventAltSources || []).length === 1
			&& s.eventAltSources[0].url === PP.PENGPENG_EVENT_URL
			&& s.eventAltSources[0].fetcher === "pengpeng-bwiki"
			&& /不可靠/.test(String(s.eventAltSources[0].label))
			&& typeof (T.EVENT_FETCHERS["pengpeng"] || {})["pengpeng-bwiki"] === "function",
			s ? JSON.stringify(s.eventAltSources) : "缺失");
		check("默认活动抓取器仍是 EVENT_FETCHERS.pengpeng.default（不是备选键）",
			typeof (T.EVENT_FETCHERS["pengpeng"] || {}).default === "function");
		check("翻页上限 = 2 页（每页 10 帖；第 2 页捞仍在期的旧公告）", PP.PENGPENG_TAPTAP_MAX_PAGES === 2,
			String(PP.PENGPENG_TAPTAP_MAX_PAGES));
		check("页码 → `&page=N`（第 2 页；已有 page= 就替换，不会拼出两个）",
			PP.pengpengTaptapPageUrl(TOPIC1, 1) === TOPIC1
			&& /[?&]page=2$/.test(PP.pengpengTaptapPageUrl(TOPIC1, 2))
			&& /[?&]page=3$/.test(PP.pengpengTaptapPageUrl(TOPIC2, 3)),
			JSON.stringify([TOPIC1, PP.pengpengTaptapPageUrl(TOPIC1, 2)]));
		check("设置页下拉：卡池侧写「未配置」、活动侧写「TapTap」",
			!!s && T.getDefaultSourceName(s, "url") === "未配置" && T.getDefaultSourceName(s, "eventUrl") === "TapTap",
			JSON.stringify([s && T.getDefaultSourceName(s, "url"), s && T.getDefaultSourceName(s, "eventUrl")]));
	}

	// ─────────────────────② SSR → 帖子 / 活动事实 ─────────────────────
	section("夜幕之下 ②：tab 页 SSR 解析（10 帖 / 标题 + 摘要行 / 活动名取【…】/ 省年份借发布时刻补年）");
	{
		const posts1 = TT.ns_taptap_topicPostsOf(B.t1);
		const posts2 = TT.ns_taptap_topicPostsOf(B.t2);
		check("两页各解析出 10 帖", posts1.length === 10 && posts2.length === 10,
			JSON.stringify([posts1.length, posts2.length]));
		check("帖子带 id / title / 绝对 moment 链接 + 纯文本行",
			posts1[0].id === "869616689782720591"
			&& posts1[0].title === "【更新公告】11月12日停服维护说明"
			&& posts1[0].url === "https://www.taptap.cn/moment/869616689782720591"
			&& typeof posts1[0].text === "string",
			JSON.stringify([posts1[0].id, posts1[0].url]));
		check("摘要里的活动行逐字（SSR 只给前 200 字，活动档期恰在这一段）",
			posts1.find((p) => p.id === "866427359920655283").text.split("\n")
				.includes("▸活动时间：2026年11月5日 05:00 - 2026年11月19日 04:59"),
			JSON.stringify(posts1.find((p) => p.id === "866427359920655283").text.slice(-120)));
		check("帖子字段齐全：publishTime = 11-11 10:00 UTC（时间戳原样）+ 绝对 moment 链接",
			posts1[0].publishTime === 1794391200
			&& posts1[0].url === "https://www.taptap.cn/moment/869616689782720591",
			JSON.stringify([posts1[0].publishTime, posts1[0].url]));

		const a1 = PP.pengpengTaptapActivitiesOf(posts1, TZ_CN);
		const a2 = PP.pengpengTaptapActivitiesOf(posts2, TZ_CN);
		check("第 1 页活动 = 新风同行（标题【新风同行】去壳）+ 源站原文档期",
			a1.length === 1 && a1[0].name === "新风同行"
			&& a1[0].raw === "2026年11月5日 05:00 ~ 2026年11月19日 04:59"
			&& a1[0].display === "11-05 05:00 ~ 11-19 04:59",
			JSON.stringify(a1));
		check("第 2 页解出两条：画廊夜游（自带年份）+【家族遗藏】（省年份 ⇒ 借该帖发布时刻补到 2026 年）",
			a2.length === 2
			&& a2[0].name === "家族遗藏" && a2[0].raw === "10月29日 5:00 ~ 11月12日 04:59"
			&& a2[0].startTs === Date.UTC(2026, 9, 28, 21, 0) && a2[0].endTs === Date.UTC(2026, 10, 11, 20, 59)
			&& a2[1].name === "画廊夜游" && a2[1].raw === "2026年10月29日 05:00 ~ 2026年11月12日 04:59"
			&& a2[1].startTs === a2[0].startTs && a2[1].endTs === a2[0].endTs,
			JSON.stringify(a2.map((x) => [x.name, x.raw, x.startTs, x.endTs])));
		check("补年只补时刻、不改原文：家族遗藏的 raw 仍是源站那串（没有年份）",
			a2[0].raw.indexOf("年") < 0 && a2[0].display === "10-29 05:00 ~ 11-12 04:59",
			JSON.stringify([a2[0].raw, a2[0].display]));
		check("活动事实带该帖的 moment 链接（家族遗藏 863861179183793643 / 画廊夜游 863395943943245309）",
			(a2.find((x) => x.name === "家族遗藏") || {}).url === "https://www.taptap.cn/moment/863861179183793643"
			&& (a2.find((x) => x.name === "画廊夜游") || {}).url === "https://www.taptap.cn/moment/863395943943245309",
			JSON.stringify(a2.map((x) => [x.name, x.url])));
		check("活动名取标题里的【…】；没有【】⇒ 整条标题（不改写、不补字）",
			PP.pengpengTaptapNameOf("🍃【新风同行】限时活动 即将开启") === "新风同行"
			&& PP.pengpengTaptapNameOf("《夜幕之下》活动版本PV：羊群安息处") === "《夜幕之下》活动版本PV：羊群安息处",
			PP.pengpengTaptapNameOf("🍃【新风同行】限时活动 即将开启"));

		// 共用 SSR 解码本身：根（ShallowReactive 壳）→ data → 结构定位
		const data = TT.ns_taptap_topicDataOf(B.t1);
		check("SSR 解码：根壳 `[\"ShallowReactive\",1]` 解开后能拿到 data 对象", !!data && typeof data === "object");
		check("SSR 解码：data 树里按**结构**找到帖子列表（键名是构建期哈希，不写死）",
			!!TT.ns_taptap_topicListOf(data) && TT.ns_taptap_topicListOf(data).list.length === 10);
		check("反证：SSR 解码器对两页都稳定（同一 helper、同一结构，第 2 页也是 10 帖）",
			TT.ns_taptap_topicListOf(TT.ns_taptap_topicDataOf(B.t2)).list.length === 10);
	}

	// ─────────────────────③ 当期外显（活网验收时刻） ─────────────────────
	section("夜幕之下 ③：当期（2026-11-11）外显 = 新风同行 11-05 05:00 ~ 11-19 04:59；两页仍在期的活动都保留");
	let event = null;
	{
		const tr = makeTransport();
		const e = engineAt(NOW_LIVE, tr);
		const s = e.__test.SOURCES.find((x) => x.id === "pengpeng");
		event = await e.__test.EVENT_FETCHERS["pengpeng"].default(s.eventUrl, undefined, s.tz);
		check("pengpeng 活动抓取器返回对象", !!event && typeof event === "object");
		check("外显活动名 = 新风同行（文档顺序里第一条覆盖 now 的）",
			event && event.event === "新风同行", JSON.stringify(event && event.event));
		check("外显档期 = 「11-05 05:00 ~ 11-19 04:59」（补全文本）",
			event && event.eventDates === "11-05 05:00 ~ 11-19 04:59", JSON.stringify(event && event.eventDates));
		check("源站原文 = 「2026年11月5日 05:00 ~ 2026年11月19日 04:59」（raw 与 display 分开）",
			event && event.eventDatesRaw === "2026年11月5日 05:00 ~ 2026年11月19日 04:59", JSON.stringify(event && event.eventDatesRaw));
		check("startTs = 2026-11-05 05:00 +08（UTC 11-04 21:00）",
			!!event && (event.events.find((x) => x.title === "新风同行") || {}).startTs === Date.UTC(2026, 10, 4, 21, 0),
			JSON.stringify(event && event.events && event.events.map((x) => [x.title, x.startTs])));
		check("endTs = 2026-11-19 04:59 +08（UTC 11-18 20:59）",
			!!event && (event.events.find((x) => x.title === "新风同行") || {}).endTs === Date.UTC(2026, 10, 18, 20, 59),
			JSON.stringify(event && event.events && event.events.map((x) => [x.title, x.endTs])));
		check("两页仍在期的活动都保留在悬停，省年份活动按发布时刻补年",
			!!event && event.eventHover === "家族遗藏   10-29 05:00 ~ 11-12 04:59\n画廊夜游   10-29 05:00 ~ 11-12 04:59\n新风同行   11-05 05:00 ~ 11-19 04:59", JSON.stringify(event && event.eventHover));
		check("`eventHoverItems` 保留两页的两条同窗活动 + 第 1 页的新风同行",
			!!event && Array.isArray(event.eventHoverItems) && event.eventHoverItems.length === 3
			&& event.eventHoverItems[0].title === "家族遗藏" && event.eventHoverItems[1].title === "画廊夜游"
			&& event.eventHoverItems[2].title === "新风同行",
			JSON.stringify(event && event.eventHoverItems));
		check("`events[]` 三条档期完整保留，primary 仍是新风同行",
			!!event && Array.isArray(event.events) && event.events.length === 3
			&& event.events[0].title === "家族遗藏" && event.events[0].source === "hover"
			&& event.events[1].title === "画廊夜游" && event.events[1].source === "hover"
			&& event.events[1].startTs === Date.UTC(2026, 9, 28, 21, 0)
			&& event.events[1].endTs === Date.UTC(2026, 10, 11, 20, 59)
			&& event.events[2].source === "primary" && event.events[2].title === "新风同行",
			JSON.stringify(event && event.events.map((x) => [x.title, x.source])));
		if (event && event.eventHover) assertHoverConvention("pengpeng 活动", event.eventHover, { requireSet: true });
		check("第 1 页有当期活动仍读完两页预算，旧公告可以晚于新公告结束",
			tr.calls.length === 2 && urlsOf(tr)[0] === TOPIC1 && urlsOf(tr)[1] === TOPIC2,
			JSON.stringify(urlsOf(tr)));
		check("走宿主代理、并带 tab 页自己的 Referer（tab 页无 ACAO）",
			tr.calls.length === 2 && tr.calls.every((c) => c.referer === TOPIC1), JSON.stringify(tr.calls));
	}

	// 跨页重复与第二页网络故障：不能多报同一活动，也不能丢掉第一页的已知内容。
	{
		const repeated = makeTransport({ [TOPIC2]: B.t1 });
		const e = engineAt(NOW_LIVE, repeated);
		const got = await e.__test.EVENT_FETCHERS.pengpeng.default(TOPIC1, undefined, TZ_CN);
		check("跨页重复公告只保留一条，仍检查两页", repeated.calls.length === 2
			&& got.events.length === 1 && got.events[0].title === "新风同行"
			&& got.eventHoverItems.length === 1, JSON.stringify(got.events));
		const unavailable = makeTransport({}, [TOPIC2]);
		const e2 = engineAt(NOW_LIVE, unavailable);
		const partial = await e2.__test.EVENT_FETCHERS.pengpeng.default(TOPIC1, undefined, TZ_CN);
		check("第二页网络失败时保留第一页在期活动", unavailable.calls.length === 2
			&& partial.events.length === 1 && partial.events[0].title === "新风同行"
			&& partial.eventDatesRaw === "2026年11月5日 05:00 ~ 2026年11月19日 04:59",
			JSON.stringify(partial.events));
	}

	// ─────────────────────④ 反向证明 ─────────────────────
	section("夜幕之下 ④：反向证明（删「活动时间：」⇒ 空/null；无年份不是窗口；SSR 结构变 ⇒ 抛错）");
	{
		// (a) 整页删掉「活动时间」行 ⇒ 解析空
		const noLine1 = withoutActivityLines(B.t1);
		const postsNoLine = TT.ns_taptap_topicPostsOf(noLine1);
		check("反证：第 1 页把「▸活动时间：」全改掉 ⇒ 活动解析返回空数组（帖子还在 10 条）",
			postsNoLine.length === 10 && PP.pengpengTaptapActivitiesOf(postsNoLine, TZ_CN).length === 0,
			JSON.stringify([postsNoLine.length, PP.pengpengTaptapActivitiesOf(postsNoLine, TZ_CN).length]));

		// (b) 两页全删 ⇒ 抓取器如实 null（不编一条）；且会翻到第 2 页（覆盖不到 ≠ 提前停）
		const tr = makeTransport({
			[TOPIC1]: noLine1,
			[TOPIC2]: withoutActivityLines(B.t2)
		});
		const e = engineAt(NOW_LIVE, tr);
		const s = e.__test.SOURCES.find((x) => x.id === "pengpeng");
		let got = "not-run";
		try { got = await e.__test.EVENT_FETCHERS["pengpeng"].default(s.eventUrl, undefined, s.tz); } catch (err) { got = "throw:" + err.message; }
		check("反证：源站有 20 帖但没有任何活动时间 ⇒ 抓取器如实返回 null（不是编一条）", got === null, JSON.stringify(got));
		check("反证：上面那一次翻满了 2 页（没有覆盖当前窗口的活动 ≠ 提前停）", tr.calls.length === 2, String(tr.calls.length));

		// (c) 无年份 / 相对起点 —— 直接打区间解析函数
		check("反证：窗口两端缺年份且**没有年份线索**（`10月29日 5:00 - 11月12日 04:59`）⇒ 不是窗口（不猜当前年）",
			PP.pengpengTaptapWindowsOf("▸活动时间：10月29日 5:00 - 11月12日 04:59", TZ_CN).length === 0,
			JSON.stringify(PP.pengpengTaptapWindowsOf("▸活动时间：10月29日 5:00 - 11月12日 04:59", TZ_CN)));
		check("反证的反证：给了线索（帖子发布时刻）就解得出来，raw 仍是源站原文",
			(() => {
				const w = PP.pengpengTaptapWindowsOf("▸活动时间：10月29日 5:00 - 11月12日 04:59", TZ_CN, { y: 2026, mo: 10 });
				return w.length === 1 && w[0].startTs === Date.UTC(2026, 9, 28, 21, 0)
					&& w[0].endTs === Date.UTC(2026, 10, 11, 20, 59) && w[0].raw === "10月29日 5:00 ~ 11月12日 04:59";
			})(),
			JSON.stringify(PP.pengpengTaptapWindowsOf("▸活动时间：10月29日 5:00 - 11月12日 04:59", TZ_CN, { y: 2026, mo: 10 })));
		check("跨年：起点 12 月、终点 1 月（两端都省年份）⇒ 终点记次年",
			(() => {
				const w = PP.pengpengTaptapWindowsOf("▸活动时间：12月28日 5:00 - 1月5日 04:59", TZ_CN, { y: 2026, mo: 12 });
				return w.length === 1 && w[0].startTs === Date.UTC(2026, 11, 27, 21, 0) && w[0].endTs === Date.UTC(2027, 0, 4, 20, 59);
			})(),
			JSON.stringify(PP.pengpengTaptapWindowsOf("▸活动时间：12月28日 5:00 - 1月5日 04:59", TZ_CN, { y: 2026, mo: 12 })));
		check("反证：起点「版本更新后」⇒ startTs 必须是 null（不许猜钟点）",
			(() => {
				const w = PP.pengpengTaptapWindowsOf("▸活动时间：2026年10月22日版本更新后 - 2026年12月3日 04:59", TZ_CN);
				return w.length === 1 && w[0].startTs === null && w[0].display === "10-22 版本更新后 ~ 12-03 04:59";
			})(),
			JSON.stringify(PP.pengpengTaptapWindowsOf("▸活动时间：2026年10月22日版本更新后 - 2026年12月3日 04:59", TZ_CN)));

		// (d) 没有 `__NUXT_DATA__` ⇒ 抛错（抓取失败 ≠ 未公布）
		const trBad = makeTransport({ [TOPIC1]: withoutNuxt(B.t1) });
		const eBad = engineAt(NOW_LIVE, trBad);
		const sBad = eBad.__test.SOURCES.find((x) => x.id === "pengpeng");
		let errMsg = "not-run";
		try { await eBad.__test.EVENT_FETCHERS["pengpeng"].default(sBad.eventUrl, undefined, sBad.tz); } catch (err) { errMsg = err.message; }
		check("反证：响应里没有 `__NUXT_DATA__` ⇒ 抛 taptap-topic:no-nuxt（抓取失败 ≠ 未公布）",
			errMsg === "taptap-topic:no-nuxt", errMsg);

		// (e) 合法 devalue 但没有帖子列表 ⇒ 抛 taptap-topic:no-post
		const trNoList = makeTransport({ [TOPIC1]: withoutList(B.t1) });
		const eNoList = engineAt(NOW_LIVE, trNoList);
		const sNoList = eNoList.__test.SOURCES.find((x) => x.id === "pengpeng");
		let errNoList = "not-run";
		try { await eNoList.__test.EVENT_FETCHERS["pengpeng"].default(sNoList.eventUrl, undefined, sNoList.tz); } catch (err) { errNoList = err.message; }
		check("反证：SSR 里找不到帖子列表（结构变了）⇒ 抛 taptap-topic:no-post", errNoList === "taptap-topic:no-post", errNoList);
	}

	// ─────────────────────⑤ 翻页失败隔离 ─────────────────────
	section("夜幕之下 ⑤：第 2 页抓挂不影响第 1 页（不抛错；第 1 页只有未来预告 ⇒ 外显 null、数组收待开）");
	{
		const tr = makeTransport(null, [TOPIC2]);
		const e = engineAt(NOW_OLS, tr);
		const s = e.__test.SOURCES.find((x) => x.id === "pengpeng");
		const got = await e.__test.EVENT_FETCHERS["pengpeng"].default(s.eventUrl, undefined, s.tz);
		// ⚠️ 2026-11-26：空档期预告口径改了（见 ⑧）——第 1 页的「新风同行」在 10-30 还是**未来期**，
		// 现在是「外显 null + 数组收待开」，不再整条 null；本段守的仍是"第 2 页失败不拖垮第 1 页、不抛错"。
		check("第 2 页 500 ⇒ 抓取器不抛错；第 1 页只解出未来期的新风同行（外显仍 null、数组收待开）",
			!!got && typeof got === "object" && got.event === void 0
			&& Array.isArray(got.events) && got.events.length === 1 && got.events[0].title === "新风同行",
			JSON.stringify(got));
		check("…并且确实只试了 2 次（第 1 页成功 + 第 2 页失败）", tr.calls.length === 2, String(tr.calls.length));
	}

	// ─────────────────────⑥ 旧 bwiki 源（备选）仍可用 ─────────────────────
	section("夜幕之下 ⑥：旧 bwiki 源（eventAltSources）仍能手动切回并出数据");
	{
		const tr = makeTransport();
		const e = engineAt(NOW_PP, tr);
		const s = e.__test.SOURCES.find((x) => x.id === "pengpeng");
		const alt = (s.eventAltSources || [])[0];
		const got = await e.__test.EVENT_FETCHERS["pengpeng"][alt.fetcher](alt.url, undefined, s.tz);
		check("备选源（bwiki 公告/）在批内 now（09-15）出「彷徨往昔」09-12 05:00 ~ 09-29 04:59",
			got && got.event === "彷徨往昔" && got.eventDates === "09-12 05:00 ~ 09-29 04:59"
			&& got.eventDatesRaw === "2026/9/12 5:00 ~ 2026/9/29 4:59",
			JSON.stringify(got && [got.event, got.eventDates, got.eventDatesRaw]));
	}

	// ─────────────────────⑦ 翻页策略（两页预算） ─────────────────────
	section("夜幕之下 ⑦：第 1 页覆盖不到当前窗口（10-30）⇒ 翻第 2 页拿到省年份的家族遗藏（2 个请求）");
	{
		const tr = makeTransport();
		const e = engineAt(NOW_OLS, tr);
		const s = e.__test.SOURCES.find((x) => x.id === "pengpeng");
		const got = await e.__test.EVENT_FETCHERS["pengpeng"].default(s.eventUrl, undefined, s.tz);
		check("第 2 页活动 = 家族遗藏 10-29 05:00 ~ 11-12 04:59（省年份由发布时刻补齐；第 1 页无在期活动 ⇒ 翻页）",
			got && got.event === "家族遗藏" && got.eventDates === "10-29 05:00 ~ 11-12 04:59"
			&& got.eventDatesRaw === "10月29日 5:00 ~ 11月12日 04:59",
			JSON.stringify(got && [got.event, got.eventDates, got.eventDatesRaw]));
		check("请求顺序 = page1 → page2（各 1 次，最多 2 页）",
			tr.calls.length === 2 && urlsOf(tr)[0] === TOPIC1 && urlsOf(tr)[1] === TOPIC2,
			JSON.stringify(urlsOf(tr)));
	}

	// ─────────────────────⑧ 空档期的「下一期预告」（2026-11-26 活网审计 A）─────────────────────
	section("夜幕之下 ⑧：审计快照含已开活动与下一期预告 ⇒ 外显已开活动 / 数组保留待开");
	{
		// 审计时刻：2026-11-26 02:52:37 +08（距开服 2 小时 7 分）
		const NOW_PRE = Date.parse("2026-11-26T02:52:37+08:00");
		const tr = makeTransport({ [TOPIC1]: B.p1_1125, [TOPIC2]: B.p2_1125 });
		const e = engineAt(NOW_PRE, tr);
		const s = e.__test.SOURCES.find((x) => x.id === "pengpeng");
		const got = await e.__test.EVENT_FETCHERS["pengpeng"].default(s.eventUrl, undefined, s.tz);
		const posts1 = TT.ns_taptap_topicPostsOf(B.p1_1125);
		const posts2 = TT.ns_taptap_topicPostsOf(B.p2_1125);
		const rowsNow = PP.pengpengTaptapActivitiesOf(posts1, TZ_CN).concat(PP.pengpengTaptapActivitiesOf(posts2, TZ_CN));

		check("空档期：抓取器仍返回对象（不再整条 nomatch）", !!got && typeof got === "object", JSON.stringify(got));
		check("已开活动外显：家族遗藏 / 11-19 05:00 ~ 12-03 04:59（原文省年份，由发布时刻补齐）",
			!!got && got.event === "家族遗藏" && got.eventDates === "11-19 05:00 ~ 12-03 04:59"
			&& got.eventDatesRaw === "11月19日 5:00 ~ 12月3日 04:59",
			JSON.stringify(got && [got.event, got.eventDates, got.eventDatesRaw]));
		check("外显活动进入 `events[]`；已有在期活动时不混入尚未开始的预告",
			!!got && Array.isArray(got.events) && got.events.length === 1
			&& got.events[0].title === "家族遗藏" && got.events[0].source === "primary"
			&& got.events[0].raw === "11月19日 5:00 ~ 12月3日 04:59",
			JSON.stringify(got && got.events && got.events.map((x) => [x.title, x.raw, x.source])));
		check("绝对时刻：家族遗藏 startTs = 11-19 05:00 +08 / endTs = 12-03 04:59 +08",
			!!got && got.events[0].startTs === Date.UTC(2026, 10, 18, 21, 0)
			&& got.events[0].endTs === Date.UTC(2026, 11, 2, 20, 59),
			JSON.stringify(got && got.events && got.events.map((x) => [x.startTs, x.endTs])));
		check("外显活动 source = primary、tz = Asia/Shanghai；页面里仍有未开始预告，但不抢外显",
			!!got && got.events[0].tz === "Asia/Shanghai" && got.events[0].source === "primary"
			&& rowsNow.some((x) => x.name === "秘密弹道" && x.startTs > NOW_PRE),
			JSON.stringify(got && got.events && got.events.map((x) => [x.title, x.tz, x.source])));
		check("空档期照样翻到第 2 页再判（第 1 页没有在期活动 ⇒ 2 个请求）",
			tr.calls.length === 2 && urlsOf(tr)[0] === TOPIC1 && urlsOf(tr)[1] === TOPIC2, JSON.stringify(urlsOf(tr)));

		// 反向证明①：同一份原始响应，按旧判据（只收 coversNow）确实一条都收不到
		const liveNow = rowsNow.filter((r) => r.startTs != null && r.endTs != null && r.startTs <= NOW_PRE && r.endTs >= NOW_PRE);
		const futureNow = rowsNow.filter((r) => r.startTs != null && r.endTs != null && r.startTs > NOW_PRE && r.endTs >= NOW_PRE);
		check("反向证明①：审计时刻有 1 条在期活动 + 1 条未来预告（外显只取在期项，不把未来项抢成当期）",
			liveNow.length === 1 && liveNow[0].name === "家族遗藏" && futureNow.length === 1, JSON.stringify([liveNow.map((x) => x.name), futureNow.map((x) => x.name)]));

		// 反向证明②：换成过了 05:00 的时刻（同一份夹具）⇒ 同一条目就是当期外显
		// ⇒ 「之前 nomatch」不是解析不出来，只是"未来期不算当期"这条口径。
		const NOW_LIVE2 = Date.parse("2026-11-26T05:30:00+08:00");
		const e2 = engineAt(NOW_LIVE2, makeTransport({ [TOPIC1]: B.p1_1125, [TOPIC2]: B.p2_1125 }));
		const s2 = e2.__test.SOURCES.find((x) => x.id === "pengpeng");
		const got2 = await e2.__test.EVENT_FETCHERS["pengpeng"].default(s2.eventUrl, undefined, s2.tz);
		check("反向证明②：过了 05:00 的同一份夹具 ⇒ 外显 = 秘密弹道 / 11-26 05:00 ~ 12-10 04:59（真正当期）",
			!!got2 && got2.event === "秘密弹道" && got2.eventDates === "11-26 05:00 ~ 12-10 04:59",
			JSON.stringify(got2 && [got2.event, got2.eventDates]));

		// 反证：连未来期都没有（2026-12-20，全部结束）⇒ 如实 null
		const e3 = engineAt(Date.parse("2026-12-20T00:00:00+08:00"), makeTransport({ [TOPIC1]: B.p1_1125, [TOPIC2]: B.p2_1125 }));
		const s3 = e3.__test.SOURCES.find((x) => x.id === "pengpeng");
		const got3 = await e3.__test.EVENT_FETCHERS["pengpeng"].default(s3.eventUrl, undefined, s3.tz);
		check("反证：全部结束且无下一期 ⇒ 抓取器如实 null（不拿过期/未来期硬凑）", got3 === null, JSON.stringify(got3));
	}
}
