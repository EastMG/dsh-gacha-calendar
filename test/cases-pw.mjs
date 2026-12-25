// test/cases-pw.mjs —— 完美世界·异环（官网公告 yh.wanmei.com）离线夹具用例
//
// 为什么单独一批：异环（`id: "nte"`）自接入起**一行用例都没有**（test/fixtures 里也没有任何 nte 夹具），
// 于是 2026-10 源站把公告的段落锚点从 `一、/二、` 改成 `【更新内容】/【新增/修复内容】` 时，
// 没有任何门禁报错 —— 面板只是安静地一直显示"未公布"。本批把这条链路的每一环都钉住。
//
// 2026-10-21 实测到的现场（用户报「异环卡池+活动两侧都 nomatch」）：
//   · 抓取链是通的：列表第 1 页 3 条公告，第 3 条就是「10月15日停服维护公告」；
//   · 那篇公告里明写着  `开放时间：10月15日维护更新后-11月5日05:59`
//     + `棋盘说明：可通过「灿烂的星」限定棋盘获得S级角色「明音凛」`  → 确实覆盖当时（10-21）；
//   · 但 `parseNteBoards` 先找 `^一、` 来定位"一、全新角色&弧盘"段 —— 全文**一行都没有** → 直接 `[]`
//     → `data.banner` 空 → `parseNteWanmei` 返回 null（连同一篇里的限时活动一起丢掉）。
//   本批夹具 `pw-nte-*` 是 2026-10-21 真抓的（meta.capturedAt 可追溯），不是合成。
//
// 四条约定（照 cases-b1/b3/p6/p9）：
//   ① 全程离线：useFixtures() 注入夹具 fetch；纯函数测试直接读 fixtures/*/response.txt。
//   ② 确定性：「当前时刻」一律**显式注入**（fetchNteWanmei / parseNteWanmei 都有 now 形参），
//      绝不用 Date.now() —— 否则一个月后"当期"变了会假失败。
//   ③ 每个抓取器调用都包 try/catch，失败只记 ✗，不抛出中断 test/all.mjs。
//   ④ 断言里的硬编码值都是**夹具快照值**。
//
// 本地直接跑：node test/cases-pw.mjs

import { readFileSync } from "node:fs";
import { useFixtures, setFetchImpl, check, section, assertContract, summary } from "./harness.mjs";
import { T } from "./load.mjs";

const { sourceInstant } = T;
const {
	NTE_ITEM_RE, NTE_MAINT_RE, NTE_MAX_LIST_PAGES, NTE_MAX_LOOKBACK_DAYS, NTE_MAX_DETAILS,
	fetchNteWanmei, nteActivityWindowsOf, nteContentBounds, nteNextPageUrls, ntePlainText, ntePostDate,
	parseNteBoards, parseNteWanmei
} = T.parsers["nte"];

const LIST_URL = "https://yh.wanmei.com/news/gamebroad/";
const DETAIL_URL = "https://yh.wanmei.com/news/gamebroad/20261014/264537.html";
const TZ = "Asia/Shanghai";

// ── 夹具读取 ──
const fixtureText = (p) => readFileSync(new URL("./fixtures/" + p, import.meta.url), "utf8");
const meta = (p) => JSON.parse(fixtureText(p + ".meta.json"));
const LIST_FX = "pw-nte-list/response.txt";
const INDEX1_FX = "pw-nte-index1/response.txt";
const DETAIL_FX = "pw-nte-detail-264537/response.txt";
// 2026-11-26 审计 A 的 1.5 公告真抓（`https://yh.wanmei.com/news/gamebroad/20261104/264869.html`）
const LIST_15_FX = "pw-nte-1p5-list/response.txt";
const INDEX1_15_FX = "pw-nte-1p5-index1/response.txt";
const HOTFIX_15_FX = "pw-nte-1p5-hotfix-265226/response.txt";
const DETAIL_15_FX = "pw-nte-detail-264869/response.txt";
const DETAIL_15_URL = "https://yh.wanmei.com/news/gamebroad/20261104/264869.html";
const HOTFIX_15_URL = "https://yh.wanmei.com/news/gamebroad/20261125/265226.html";

// ── 关键时间点（都用源站时区 +08 表述；断言只看"覆盖/不覆盖"，离边界很远，故与跑测机器的时区无关）──
const NOW_IN = sourceInstant(2026, 10, 21, 5, 30, TZ);      // 用户报障那一刻：池子在开
const NOW_BEFORE = sourceInstant(2026, 10, 1, 0, 0, TZ);    // 10-15 之前：还没开
const NOW_AFTER = sourceInstant(2026, 11, 6, 0, 0, TZ);     // 11-05 结束之后：已经关了
const NOW_FAR = sourceInstant(2027, 6, 1, 0, 0, TZ);        // 远到连"回看窗口"都够不着
const NOW_15 = sourceInstant(2026, 11, 26, 2, 0, TZ);      // 1.5 公告（11-05 版本）在期那一刻

// 包一层记账：数一数一次抓取到底发了几个请求（代理路径 == 真实请求数）
async function counting(overrides, fn) {
	const impl = useFixtures(overrides || {});
	const seen = [];
	setFetchImpl(async (url, opts) => { seen.push(String(url)); return impl(url, opts); });
	try { const data = await fn(); return { data, requests: seen }; }
	catch (e) { return { data: undefined, requests: seen, error: e }; }
}
const grab = async (fn) => { try { return { ok: true, data: await fn() }; } catch (e) { return { ok: false, error: e }; } };

export default async function run() {
	section("异环（官网公告 / 限定棋盘卡池）");

	// ── 一、夹具形态：先证明"源站上真的有覆盖 now 的窗口" ────────────────────────
	{
		const listHtml = fixtureText(LIST_FX);
		const items = [...listHtml.matchAll(NTE_ITEM_RE)].map((m) => ({ href: m[1], title: m[2] }));
		check("列表夹具解析出 3 条公告（每页 3 条 —— 这正是「翻页深度」必须够深的原因）",
			items.length === 3, String(items.length));
		check("列表第 1 条/第 2 条是「不停服更新公告」（解析器会跳过它们）",
			/不停服/.test(items[0].title) && /不停服/.test(items[1].title), JSON.stringify(items.map((x) => x.title)));
		check("列表第 3 条是「10月15日停服维护公告」= 唯一带新卡池的那条",
			items[2].title === "《异环》10月15日停服维护公告" && items[2].href === "/news/gamebroad/20261014/264537.html",
			JSON.stringify(items[2]));
		check("三条标题里只有 1 条不会被 `不停服` 过滤（其余都是热更公告）",
			items.filter((x) => NTE_MAINT_RE.test(x.title) && !/不停服/.test(x.title)).length === 1,
			String(items.filter((x) => NTE_MAINT_RE.test(x.title) && !/不停服/.test(x.title)).length));

		const detailHtml = fixtureText(DETAIL_FX);
		const text = ntePlainText(detailHtml);
		const lines = text.split("\n").map((s) => s.trim());
		// ⚠️ 这一条就是 2026-10-21 那个 bug 的现场证据：旧锚点 `一、` 一条都没有
		check("⚠️ 公告正文里 **一行 `一、` 都没有**（旧锚点失效的现场证据）",
			lines.filter((l) => /^一、/.test(l)).length === 0,
			JSON.stringify(lines.filter((l) => /^一、/.test(l)).slice(0, 2)));
		check("公告正文用的是 `【更新内容】` / `【新增/修复内容】` 两段",
			lines.includes("【更新内容】") && lines.includes("【新增/修复内容】"),
			JSON.stringify(lines.filter((l) => /^【/.test(l))));
		check("公告正文含当期限定棋盘窗口原文 `开放时间：10月15日维护更新后-11月5日05:59`",
			/开放时间：10月15日维护更新后-11月5日05:59/.test(text));
		check("公告正文含角色卡池独有的锚点 `棋盘说明：可通过「灿烂的星」限定棋盘获得`",
			/棋盘说明：可通过「灿烂的星」限定棋盘获得/.test(text));
		check("同一篇公告还含限时活动 `「咔滋！黄金双脆」限时活动`（活动侧同源）",
			/「咔滋！黄金双脆」限时活动/.test(text));

		check("夹具 meta.url 与线上地址一致（列表）", meta(LIST_FX).url === LIST_URL, meta(LIST_FX).url);
		check("夹具 meta.url 与线上地址一致（详情）", meta(DETAIL_FX).url === DETAIL_URL, meta(DETAIL_FX).url);
		check("夹具是 HTTP 200 真抓（capturedAt 可追溯）",
			meta(LIST_FX).status === 200 && meta(DETAIL_FX).status === 200
			&& !Number.isNaN(Date.parse(meta(DETAIL_FX).capturedAt)),
			JSON.stringify([meta(LIST_FX).status, meta(DETAIL_FX).capturedAt]));
	}

	// ── 二、段落锚点：旧 `一、/二、` 与新 `【更新内容】` 都必须认 ──────────────────
	{
		const oldLines = [
			"二、 其他内容",            // 干扰项：出现在起点之前，不能被当成起点
			"一、 全新角色&弧盘",
			"● 全新限定S级角色「旧格式」",
			"开放时间：9月1日维护更新后-9月20日05:59",
			"棋盘说明：可通过「旧锚点」限定棋盘获得S级角色「旧格式」",
			"二、 新增/修复内容",
			"● 与卡池无关的一行"
		];
		const b1 = nteContentBounds(oldLines);
		check("nteContentBounds：旧格式 `一、/二、` 认出 [1,5)",
			!!b1 && b1.start === 1 && b1.end === 5, JSON.stringify(b1));

		const newLines = [
			"【维护时间&补偿说明】",
			"● 维护补偿：环石*300",
			"【更新内容】",
			"● 全新限定S级角色「新格式」",
			"棋盘说明：可通过「新锚点」限定棋盘获得",
			"【新增/修复内容】",
			"● 与卡池无关的一行"
		];
		const b2 = nteContentBounds(newLines);
		check("nteContentBounds：新格式 `【…更新内容】` 认出 [2,5)",
			!!b2 && b2.start === 2 && b2.end === 5, JSON.stringify(b2));

		check("nteContentBounds：两种锚点都没有 → null（不硬扫全文）",
			nteContentBounds(["随便一段话", "● 某条目"]) === null);

		const noAnchor = parseNteBoards("● 全新限定S级角色「X」\n开放时间：10月1日维护更新后-10月9日05:59\n棋盘说明：可通过「Y」限定棋盘获得", 2026);
		check("parseNteBoards：没有段落锚点时返回 []（保持「不硬扫」的克制，不被别处的『开放时间』骗）",
			Array.isArray(noAnchor) && noAnchor.length === 0, JSON.stringify(noAnchor));

		// 真实公告：段落边界落在「【更新内容】」与「【新增/修复内容】」上
		const realLines = ntePlainText(fixtureText(DETAIL_FX)).split("\n").map((s) => s.trim());
		const rb = nteContentBounds(realLines);
		check("真实公告的段落边界 = 【更新内容】…【新增/修复内容】",
			!!rb && realLines[rb.start] === "【更新内容】" && realLines[rb.end] === "【新增/修复内容】",
			JSON.stringify(rb && [rb.start, rb.end, realLines[rb.start], realLines[rb.end]]));

		// 返场池（`限定S级角色「X」返场`，没有"全新"二字）也要解出来 —— 那同样是一张在开的角色池
		const returnText = [
			"【更新内容】",
			"● 限定S级角色「安魂曲」返场",
			"开放时间：10月1日10:00-10月20日05:59",
			"棋盘说明：可通过「回声」限定棋盘获得S级角色「安魂曲」",
			"【新增/修复内容】"
		].join("\n");
		const ret = parseNteBoards(returnText, 2026);
		check("parseNteBoards：返场池 → 类型「返场限定棋盘」且角色名取到",
			ret.length === 1 && ret[0].type === "返场限定棋盘" && ret[0].roles === "安魂曲",
			JSON.stringify(ret));
	}

	// ── 三、parseNteWanmei：覆盖 now → 两侧都有数据 ────────────────────────────
	{
		const detailHtml = fixtureText(DETAIL_FX);
		const inWin = parseNteWanmei(detailHtml, TZ, NOW_IN);
		check("覆盖 now：卡池侧非空（这正是修之前返回 null 的地方）", !!inWin, JSON.stringify(inWin));
		if (inWin) {
			assertContract("异环 卡池侧", "gacha", inWin);
			check("卡池类型外显 = 限定棋盘", inWin.banner === "限定棋盘", inWin.banner);
			check("卡池角色外显 = 明音凛（弧盘「月的对跖点」不算角色池）", inWin.roles === "明音凛", inWin.roles);
			check("卡池档期 = 10-15 11:00 ~ 11-05 05:59（维护 11:00 结束 → 开始按 11:00 计）",
				inWin.bannerDates === "10-15 11:00 ~ 11-05 05:59", inWin.bannerDates);
			check("悬停原文与外显同值（两侧都走 bannerDatesRaw）",
				inWin.bannerDatesRaw === inWin.bannerDates);
			// ── 活动侧：2026-11-26 起**逐条收集全部在期窗口**，外显按「在期 + 结束最早」挑 1 条 ──
			// ⚠️ 这条是**已批准差异**（审计 A 2026-11-26）：旧实现单次 match 只取正文第一个「限时活动」
			//    （咔滋 10-15~11-05）；新口径在同一篇公告里还看到 夺金大作战（10-19 05:00~11-02 04:59，
			//    与咔滋同时覆盖 now=10-21）⇒ 结束更早的夺金成为外显。数据没丢：咔滋仍在 events/悬停里。
			check("活动侧外显 = 夺金大作战（**已批准差异**：在期窗口多了 10-19~11-02 那条，结束最早者居首）",
				inWin.event === "夺金大作战", inWin.event);
			check("活动侧档期 = 10-19 05:00 ~ 11-02 04:59（夺金大作战的源站窗口）",
				inWin.eventDates === "10-19 05:00 ~ 11-02 04:59", inWin.eventDates);
			check("活动侧也带 eventDatesRaw（与 eventDates 同值）", inWin.eventDatesRaw === inWin.eventDates);
			// 反向证明：改造前那条「咔滋！黄金双脆」**没丢**，仍在 events[] 与悬停里（diff 只是外显选择）
			const evTitles = (inWin.events || []).map((x) => x.title);
			check("反向证明：咔滋！黄金双脆仍在 `events[]`（10-15 11:00 ~ 11-05 05:59）",
				evTitles.includes("咔滋！黄金双脆")
				&& (inWin.events || []).some((x) => x.title === "咔滋！黄金双脆" && x.raw === "10-15 11:00 ~ 11-05 05:59"),
				JSON.stringify(inWin.events));
			check("`events[]` = 2 条在期窗口（夺金、咔滋；顺序 = 结束时间升序）",
				evTitles.length === 2 && evTitles[0] === "夺金大作战" && evTitles[1] === "咔滋！黄金双脆",
				JSON.stringify(evTitles));
			check("活动悬停 = 同样的 2 行（名字 + 3 空格 + 档期）",
				(inWin.eventHover || "").split("\n").filter(Boolean).length === 2
				&& /夺金大作战\s{3}10-19 05:00 ~ 11-02 04:59/.test(inWin.eventHover || ""),
				JSON.stringify(inWin.eventHover));
			// 旧实现"只取第一个"的反证：10-23 才开的翻翻乐（未到起点）不进外显/数组 —— 按在期口径该被排除
			check("反证：10-23 才开的「噗卡翻翻乐」不在在期列表里（起点未到 ⇒ 不冒充当期）",
				!evTitles.some((t) => /翻翻乐/.test(t)), JSON.stringify(evTitles));
		}

		check("池子还没开（10-01）→ null（未公布）", parseNteWanmei(detailHtml, TZ, NOW_BEFORE) === null);
		check("池子已结束（11-06）→ null（未公布）", parseNteWanmei(detailHtml, TZ, NOW_AFTER) === null);
		check("不带 now 也能跑（默认取当前时刻，类型仍是 null 或对象）",
			parseNteWanmei(detailHtml, TZ) === null || typeof parseNteWanmei(detailHtml, TZ) === "object");
	}

	// ── 三之二、2026-12-26 修复：卡池侧跨年终点 + 两侧各自判空 ────────────────────
	// A1：限定棋盘「开放时间」起点月 > 终点月（例 12月28日 ~ 1月10日）时，终点必须按下一年算。
	//   旧口径终点也取 nowYear ⇒ 终点早于起点，依赖「窗口覆盖 now」的判断恒不成立。
	{
		const crossText = [
			"【更新内容】",
			"● 全新限定S级角色「跨年角色」",
			"开放时间：12月28日版本更新后-1月10日05:59",
			"棋盘说明：可通过「跨年棋盘」限定棋盘获得S级角色「跨年角色」",
			"【新增/修复内容】"
		].join("\n");
		const pools = parseNteBoards(crossText, 2026, TZ);
		// 绝对毫秒用 Date.UTC 手算（源站 +08 墙钟减 8 小时），不借产品函数自证
		const EXP_START = Date.UTC(2026, 11, 28, 3, 0);   // 2026-12-28 11:00 +08
		const EXP_END = Date.UTC(2027, 0, 9, 21, 59);     // 2027-01-10 05:59 +08
		const OLD_END = Date.UTC(2026, 0, 9, 21, 59);     // 旧口径：终点仍按 2026 年
		check("跨年棋盘：起点 = 2026-12-28 11:00 +08",
			pools.length === 1 && pools[0].startTs === EXP_START,
			JSON.stringify(pools));
		check("跨年棋盘（2026-12-26 修复）：终点落在下一年 = 2027-01-10 05:59 +08",
			pools.length === 1 && pools[0].endTs === EXP_END,
			String(pools[0] && pools[0].endTs));
		check("反向证明：按旧口径（终点也用 nowYear）终点早于起点，窗口恒不成立",
			pools.length === 1 && OLD_END < pools[0].startTs,
			JSON.stringify([OLD_END, pools[0] && pools[0].startTs]));

		// 跨年窗口在期那一刻（2026-12-29 12:00 +08；now 仍在 2026 年 ⇒ nowYear = 2026）
		const NOW_CROSS = Date.UTC(2026, 11, 29, 4, 0);
		const cross = parseNteWanmei(crossText, TZ, NOW_CROSS);
		check("跨年棋盘覆盖 2026-12-29：卡池在期且档期跨年（2026-12-28 11:00 ~ 2027-01-10 05:59）",
			!!cross && cross.banner === "限定棋盘" && cross.roles === "跨年角色"
			&& cross.bannerDates === "2026-12-28 11:00 ~ 2027-01-10 05:59"
			&& (cross.gacha || []).some((x) => x.endTs === EXP_END),
			JSON.stringify(cross && [cross.banner, cross.roles, cross.bannerDates]));
	}

	// A2：同一篇公告里卡池侧没有在期棋盘、但活动在期 ⇒ 活动侧照常产出，整篇不能返回 null。
	//   旧判空 `if (!data.banner) return null` 会把同一篇里的活动一起丢掉。
	{
		const eventOnlyText = [
			"【更新内容】",
			"● 「冬日签到」签到活动",
			"活动时间：12月1日版本更新后-12月20日05:59",
			"【新增/修复内容】"
		].join("\n");
		const NOW_EV = Date.UTC(2026, 11, 10, 4, 0);   // 2026-12-10 12:00 +08
		const evOnly = parseNteWanmei(eventOnlyText, TZ, NOW_EV);
		check("两侧各自判空（2026-12-26 修复）：没有在期棋盘、但有在期活动 ⇒ 整篇不返回 null",
			!!evOnly, JSON.stringify(evOnly));
		if (evOnly) {
			check("活动侧照常产出：event / eventDates / events[] 都有数据",
				evOnly.event === "冬日签到"
				&& evOnly.eventDates === "12-01 11:00 ~ 12-20 05:59"
				&& evOnly.eventDatesRaw === evOnly.eventDates
				&& (evOnly.events || []).length === 1
				&& evOnly.events[0].title === "冬日签到",
				JSON.stringify([evOnly.event, evOnly.eventDates, evOnly.events]));
			// 卡池侧 active.length === 0 ⇒ gacha / gachaHoverItems 连键都不生成（不是空数组）
			check("卡池侧不产出：banner 为空且没有生成 gacha / gachaHoverItems",
				evOnly.banner === "" && evOnly.roles === ""
				&& evOnly.gacha === undefined && evOnly.gachaHoverItems === undefined,
				JSON.stringify([evOnly.banner, evOnly.gacha, evOnly.gachaHoverItems]));
		}

		// 反向证明：同一份输入走纯函数 —— 在期棋盘 0 个、在期活动 1 条 ⇒ 旧判空会把活动侧整篇丢掉
		const boardsA2 = parseNteBoards(eventOnlyText, 2026, TZ);
		const winsA2 = nteActivityWindowsOf(eventOnlyText, 2026, TZ);
		const evCovers = winsA2.some((x) => x.startTs <= NOW_EV && x.endTs >= NOW_EV);
		check("反向证明：该公告在期棋盘 = 0 且在期活动 = 1 ⇒ 旧条件 `!data.banner` 会把活动侧整篇丢掉",
			boardsA2.length === 0 && evCovers && !!evOnly && !evOnly.banner && evOnly.event === "冬日签到",
			JSON.stringify({ boards: boardsA2.length, wins: winsA2.map((x) => x.title), covers: evCovers }));
	}

	// ── 四、抓取器端到端：列表 → 第 3 条维护公告 → 详情 ────────────────────────
	{
		const r = await counting({}, () => fetchNteWanmei(LIST_URL, undefined, TZ, NOW_IN));
		check("fetchNteWanmei 不抛错", !r.error, r.error && r.error.message);
		check("两侧都有数据（修之前这里是 null → 面板两侧都报「未公布」）",
			!!r.data && r.data.banner === "限定棋盘" && r.data.event === "夺金大作战",
			JSON.stringify(r.data));
		check("请求数 = 2（1 个列表页 + 1 篇维护公告详情；两条不停服公告被跳过，没白抓）",
			r.requests.length === 2, String(r.requests.length));
		check("详情请求落在 264537 那篇上",
			r.requests.some((u) => decodeURIComponent(u).includes("20261014/264537.html")),
			r.requests.map((u) => u.slice(0, 90)).join(" | "));
	}

	// ── 四之二、1.5 更新公告（审计 A 2026-11-26）：一篇公告多个活动窗口要逐条成条 ────────────
	// 现场：2026-11-04 的《1.5版本更新公告》里有 9 个带档期活动（签到 / 限时 ×6 / 盲盒 / 集市），
	// 旧实现 `text.match(/「X」限时活动…/)` 单次匹配只取第一个（运通全城）⇒ 面板只出 1 条。
	// 夹具是审计时真抓的原响应（`pw-nte-detail-264869`，meta.capturedAt = 2026-11-26 审计时刻）。
	{
		const html = fixtureText(DETAIL_15_FX);
		const text = ntePlainText(html);
		// 反向证明：**旧** 正则在这份真公告上确实只命中 1 条（这就是"活动只出 1 个"的根因）
		const oldOne = text.match(/「([^」]+)」限时活动[\s\S]{0,200}?活动时间：(\d+)月(\d+)日(?:(?:维护|版本)更新后|(\d{1,2}):(\d{2}))\s*[-–—]\s*(\d+)月(\d+)日(\d{1,2}):(\d{2})/);
		check("反证：**旧单次 match** 在 1.5 公告上只命中 1 条（= 修复前只出 1 个活动的根因）",
			!!oldOne && oldOne[1] === "运通全城", JSON.stringify(oldOne && oldOne[1]));

		const wins = nteActivityWindowsOf(text, 2026, TZ);
		check("nteActivityWindowsOf：1.5 公告里解出 **9** 个带档期活动（盲盒/签到/限时同写法）",
			wins.length === 9, String(wins.length));
		check("活动名逐条：所行皆坦途(盲盒) / 环期赠礼(签到) / 运通全城 / 争锋赏宴·攻坚 / 征途坦荡 / 渔获大作战 / 像素溢出 / 夺金大作战 / 集市分福",
			JSON.stringify(wins.map((x) => x.title)) === JSON.stringify([
				"所行皆坦途", "环期赠礼", "运通全城", "争锋赏宴·攻坚", "征途坦荡", "渔获大作战", "像素溢出", "夺金大作战", "集市分福"
			]), JSON.stringify(wins.map((x) => x.title)));
		check("「征途坦荡」的窗口是 11-13 10:00（与同批其它活动不同）",
			(wins.find((x) => x.title === "征途坦荡") || {}).display === "11-13 10:00 ~ 12-17 05:59",
			JSON.stringify((wins.find((x) => x.title === "征途坦荡") || {}).display));
		check("「所行皆坦途」= 盲盒标题行的窗口（11-05 版本更新后 ⇒ 起点 11:00）",
			(wins.find((x) => x.title === "所行皆坦途") || {}).display === "11-05 11:00 ~ 12-17 05:59",
			JSON.stringify((wins.find((x) => x.title === "所行皆坦途") || {}).display));

		const d15 = parseNteWanmei(html, TZ, NOW_15);
		check("1.5 公告覆盖 now=11-26 02:00：卡池 + 活动两侧都有数据", !!d15, JSON.stringify(d15 && [d15.banner, d15.event]));
		if (d15) {
			check("卡池外显 = 限定棋盘 & 返场限定棋盘（1.5 的两张棋盘同窗，卡池口径未动）",
				d15.banner === "限定棋盘 & 返场限定棋盘" && d15.roles === "曳尔沐、真红", JSON.stringify([d15.banner, d15.roles]));
			const evTitles15 = (d15.events || []).map((x) => x.title);
			check("`events[]` = **8 条在期活动**（9 个窗口里 像素溢出 11-09~11-16 已结束 ⇒ 不进在期列表）",
				evTitles15.length === 8 && !evTitles15.includes("像素溢出"), JSON.stringify(evTitles15));
			check("8 条逐条都在：盲盒/签到/4 个限时/集市/夺金（不再是只有「运通全城」1 条）",
				["所行皆坦途", "环期赠礼", "运通全城", "争锋赏宴·攻坚", "征途坦荡", "渔获大作战", "夺金大作战", "集市分福"]
					.every((t) => evTitles15.includes(t)), JSON.stringify(evTitles15));
			check("外显 = 结束最早的在期活动「夺金大作战」/ 11-16 05:00 ~ 11-30 04:59（与卡池的 11-26 05:59 分开）",
				d15.event === "夺金大作战" && d15.eventDates === "11-16 05:00 ~ 11-30 04:59",
				JSON.stringify([d15.event, d15.eventDates]));
			check("活动悬停 = 8 行（每条一行 `名字 + 3 空格 + 档期`），不再为空",
				(d15.eventHover || "").split("\n").filter(Boolean).length === 8
				&& /环期赠礼\s{3}11-05 11:00 ~ 12-17 05:59/.test(d15.eventHover || ""),
				JSON.stringify((d15.eventHover || "").split("\n").length));
			check("8 条里只有 4 种窗口（环期/运通/争锋/盲盒/集市同窗 11-05~12-17 —— nte 按活动名各算一条，不按窗口合并）",
				new Set((d15.eventHoverItems || []).map((x) => `${x.startTs}|${x.endTs}`)).size === 4,
				String(new Set((d15.eventHoverItems || []).map((x) => `${x.startTs}|${x.endTs}`)).size));
		}

		// 端到端：列表 → 20261125 热更（无当期内容）→ index1 → 1.5 维护公告
		const r15 = await counting({
			[LIST_URL]: LIST_15_FX,
			[LIST_URL + "index1.html"]: INDEX1_15_FX,
			[HOTFIX_15_URL]: HOTFIX_15_FX,
			[DETAIL_15_URL]: DETAIL_15_FX
		}, () => fetchNteWanmei(LIST_URL, undefined, TZ, NOW_15));
		check("fetchNteWanmei（1.5 真链）不抛错", !r15.error, r15.error && r15.error.message);
		check("端到端：卡池「限定棋盘 & 返场限定棋盘」+ 活动 8 条",
			!!r15.data && r15.data.banner === "限定棋盘 & 返场限定棋盘" && (r15.data.events || []).length === 8,
			JSON.stringify(r15.data && [r15.data.banner, (r15.data.events || []).length]));
		check("端到端请求数 = 4（列表第 1 页 + 20261125 热更 1 篇 + 列表第 2 页 + 1.5 公告 1 篇）",
			r15.requests.length === 4, String(r15.requests.length));
		check("端到端确实落在 20261104/264869.html（1.5 版本更新公告）上",
			r15.requests.some((u) => decodeURIComponent(u).includes("20261104/264869.html")),
			r15.requests.map((u) => u.slice(0, 90)).join(" | "));
	}

	// ── 五、翻页深度：维护公告被热更挤到第 2 页也要翻到 ─────────────────────────
	{
		check("翻页上限已从 3 放宽（列表每页 3 条、热更公告一天数条）",
			NTE_MAX_LIST_PAGES >= 12, String(NTE_MAX_LIST_PAGES));
		check("回看窗口覆盖「公测卡池最长 3 周」（40 天）",
			NTE_MAX_LOOKBACK_DAYS >= 35, String(NTE_MAX_LOOKBACK_DAYS));
		check("详情试读上限仍是 3（不因为翻页变深就多抓正文）", NTE_MAX_DETAILS === 3, String(NTE_MAX_DETAILS));

		// 把第 1 页换成"全是热更公告"的第 2 页夹具：第 3 条维护公告必须靠翻页才看得到。
		// ⚠️ 必须显式把 index2.html 也指回真正的第 1 页夹具 —— 只覆盖 LIST_URL 的话，
		//    map 的前缀兜底（`/news/gamebroad/` 是子页的前缀键）会把所有子页都解析成同一份内容。
		const deep = await counting({ [LIST_URL]: INDEX1_FX, [LIST_URL + "index2.html"]: LIST_FX },
			() => fetchNteWanmei(LIST_URL, undefined, TZ, NOW_IN));
		check("第 1 页全是热更公告时，翻到下一页仍能找到当期卡池",
			!!deep.data && deep.data.banner === "限定棋盘", JSON.stringify(deep.data));
		check("深翻请求数 = 3（2 个列表页 + 1 篇详情）", deep.requests.length === 3, String(deep.requests.length));

		// 日期收手：now 远到"某页最新一条都超过回看窗口"时，只翻 1 页就停（省掉一串白请求）
		const far = await counting({}, () => fetchNteWanmei(LIST_URL, undefined, TZ, NOW_FAR));
		check("远未来（2027-06）→ null（未公布）", far.data === null, JSON.stringify(far.data));
		check("日期收手生效：只抓了 1 个列表页 + 1 篇详情 = 2 个请求（没有把 12 页全翻一遍）",
			far.requests.length === 2, String(far.requests.length));
	}

	// ── 六、三态口径：列表页一条公告链接都没有 → 抛错（"抓取失败"而不是"未公布"）──
	{
		// 夹具换成一份 JSON（没有 /news/gamebroad/N/N.html 链接）→ 必须报错，不能安静地返回 null
		const bad = await counting({ [LIST_URL]: "uma-gt-manifest/response.txt" },
			() => fetchNteWanmei(LIST_URL, undefined, TZ, NOW_IN));
		check("列表页结构变了 → 抛 `nte-list-shape-changed`（面板该显示「抓取失败」）",
			!!bad.error && /nte-list-shape-changed/.test(String(bad.error.message)),
			bad.error ? String(bad.error.message) : "did not throw");
	}

	// ── 七、纯函数：公告链接日期 / 分页地址 ─────────────────────────────────
	{
		check("ntePostDate 解出公告发布日期（2026-10-16 00:00 +08）",
			ntePostDate("/news/gamebroad/20261016/264655.html") === sourceInstant(2026, 10, 16, 0, 0, TZ),
			new Date(ntePostDate("/news/gamebroad/20261016/264655.html")).toISOString());
		check("ntePostDate 解不出时返回 0（当作「不知道」，不触发提前收手）",
			ntePostDate("/news/gamebroad/index2.html") === 0
			&& ntePostDate("/news/gamebroad/2026101/1.html") === 0 && ntePostDate("") === 0,
			JSON.stringify([ntePostDate("/news/gamebroad/index2.html"), ntePostDate("/news/gamebroad/2026101/1.html")]));

		const nexts = nteNextPageUrls(LIST_URL, fixtureText(LIST_FX), new Set([LIST_URL]));
		check("分页地址按相对路径拼成绝对 URL（index1..index17）",
			nexts.includes("https://yh.wanmei.com/news/gamebroad/index1.html")
			&& nexts.every((u) => /^https:\/\/yh\.wanmei\.com\/news\/gamebroad\/index\d+\.html$/.test(u)),
			nexts.slice(0, 3).join(","));
		check("分页地址不会把当前页/已看过的页再排进来",
			!nexts.includes(LIST_URL) && new Set(nexts).size === nexts.length);
	}

	// ── 八、注册表：来源选项名一个都没动 ─────────────────────────────────────
	{
		const src = T.SOURCES.find((s) => s.id === "nte");
		check("nte 条目在来源表里", !!src);
		if (src) {
			check("两侧 URL 仍是官网公告列表", src.url === LIST_URL && src.eventUrl === LIST_URL,
				JSON.stringify([src.url, src.eventUrl]));
			check("两侧来源名仍是「官网公告」（未改来源选项名）",
				src.source === "官网公告" && src.eventSource === "官网公告",
				JSON.stringify([src.source, src.eventSource]));
			check("备选源 label 仍是「LDSHOP」（未改来源选项名）",
				(src.altSources || []).length === 1 && src.altSources[0].label === "LDSHOP",
				JSON.stringify((src.altSources || []).map((x) => x.label)));
			check("tz 仍是 Asia/Shanghai", src.tz === TZ, src.tz);
			check("parserVersion 升到 5（2026-12-26：卡池跨年终点 + 两侧各自判空；承接 2026-11-26 活动逐条收集）",
				src.parserVersion === 5, String(src.parserVersion));
		}
		check("卡池侧抓取器已登记", typeof T.GACHA_FETCHERS["nte"] === "function");
		check("活动侧抓取器已登记（同一个函数，各报各的错）",
			!!T.EVENT_FETCHERS["nte"] && typeof T.EVENT_FETCHERS["nte"].default === "function");
		check("nte 与 p5x 共用同一套 perfectworld 模块导出（互不覆盖）",
			typeof T.parsers["p5x"].gachaP5x === "function" && typeof T.parsers["nte"].fetchNteWanmei === "function");
	}
}

// run.mjs / all.mjs 会调用 summary()；直接 `node test/cases-pw.mjs` 时也自报结果
if (process.argv[1] && process.argv[1].endsWith("cases-pw.mjs")) summary();
