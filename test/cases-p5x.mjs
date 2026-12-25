// next-sources/test/cases-p5x.mjs —— P5X 国服（Lead 参考实现）的离线用例
// 从 run.mjs 抽出，便于被 test/all.mjs 统一组合。
import { useFixtures, fixtureBody, check, section, assertContract, setFetchImpl } from "./harness.mjs";
import { findSource } from "./registry-shim.mjs";
import { T } from "./load.mjs";
const { parseP5xList, parseP5xWindows } = T.parsers["p5x"];

// 固定"当前时刻"＝ 2026-10-02 01:27 (UTC+8)，即夹具覆盖的 2026-09-24 ~ 2026-10-22 更新前窗口内
// （与 cases-b3.mjs 的 NOW 同一约定、同一取值）。必须注入而不是用真实时钟：
//   抓取器"选当期档期"依赖当前时刻，夹具窗口一过期就会返回 null → 断言**假红**
//   （不是解析器坏了，是"今天"跑到窗口外面去了）。第 4 参 now 是测试专用契约，见抓取器签名。
const NOW = Date.UTC(2026, 9, 1, 17, 27);

export default async function run() {
	useFixtures();

	section("P5X 国服 —— 列表解析");
	{
		// ⚠️ 必须走夹具（fixtureBody，同步返回文本），**不许** `fetch(url)`：
		//    useFixtures() 只装 transport，不覆盖 globalThis.fetch —— 这里写 fetch 就是真联网，
		//    CI（非中国出口）连不上 p5x.wanmei.com ⇒ fetch failed ⇒ 整批 0 断言（2026-10-28 红过）。
		const t = fixtureBody("https://p5x.wanmei.com/news/gamenews/index.html");
		const list = parseP5xList(t);
		check("列表解析出条目", list.length > 0, String(list.length));
		check("条目带 href/title", list.every((x) => x.href && x.title), JSON.stringify(list[0] || null));
		check("href 形如 /news/gamenews/YYYYMMDD/<id>.html",
			list.every((x) => /^\/news\/[a-z]+\/\d{8}\/\d+\.s?html$/.test(x.href)), JSON.stringify(list.map((x) => x.href).slice(0, 3)));
		check("dateKey 是 8 位日期", list.every((x) => /^\d{8}$/.test(x.dateKey)), JSON.stringify(list.map((x) => x.dateKey).slice(0, 3)));
		check("标题已去掉站点尾巴（不含「手游官网」）", list.every((x) => !/手游官网/.test(x.title)), JSON.stringify(list[0] && list[0].title));
		check("无重复 href（去重生效）", new Set(list.map((x) => x.href)).size === list.length);

		// ── 兜底自检（2026-10-28）：挡住"再用全局 fetch 打真网络"的回潮 ──────────────
		// ① 全局 fetch 兜底必须**拒绝**（离线门禁里它就是闸门）；`--live` 抽检时放行，故跳过。
		if (!process.argv.includes("--live")) {
			let guardErr = null;
			try { await fetch("https://p5x.wanmei.com/news/gamenews/index.html"); } catch (e) { guardErr = e; }
			const msg = String((guardErr && guardErr.message) || "");
			check("全局 fetch 兜底：离线时拒绝真网络", !!guardErr && msg.includes("测试里不许走真网络"), msg || "没有抛错（真的联网了）");
			check("全局 fetch 兜底的错误带 URL", msg.includes("p5x.wanmei.com"), msg);
		}
		// ② fixtureBody 找不到映射时必须抛明确错误，不许返回空串（空串会让解析器空数组 → 假绿）
		let fxErr = null;
		try { fixtureBody("https://example.invalid/not-in-map.html"); } catch (e) { fxErr = e; }
		const fxMsg = String((fxErr && fxErr.message) || "");
		check("fixtureBody：无映射 → 抛错且带 URL 与修复提示",
			!!fxErr && fxMsg.includes("https://example.invalid/not-in-map.html") && fxMsg.includes("map.json") && fxMsg.includes("改用例"),
			fxMsg || "没有抛错");
	}

	section("P5X 国服 —— 档期窗口解析（含跨年 / 双年份）");
	{
		const tz = "Asia/Shanghai";
		const w = parseP5xWindows("2026年9月24日—10月22日更新前", tz);
		check("同年窗口：解析出 1 条", w.length === 1, JSON.stringify(w));
		if (w[0]) {
			// 2026-11-10 统一口径：只有日期 ⇒ 起 00:00 / 止 23:59（原 04:00 / 03:59 是国服换日推算）
			check("起点 = 09-24 00:00 (UTC+8)", w[0].startTs === Date.UTC(2026, 8, 24, 0, 0) - 8 * 3600e3, String(w[0].startTs));
			check("终点 = 10-22 23:59 (UTC+8)", w[0].endTs === Date.UTC(2026, 9, 22, 23, 59) - 8 * 3600e3, String(w[0].endTs));
			check("endTs > startTs", w[0].endTs > w[0].startTs);
		}
		const cross = parseP5xWindows("2025年12月30日—1月15日", tz);
		check("跨年窗口：结束年份自动 +1",
			cross.length === 1 && new Date(cross[0].endTs).getUTCFullYear() === 2026,
			JSON.stringify(cross.map((x) => new Date(x.endTs).toISOString())));
		const withYear = parseP5xWindows("2026年10月5日—2026年10月22日更新前", tz);
		check("两端都带年份也能解", withYear.length === 1, JSON.stringify(withYear));
		check("无日期 → 空数组（不硬造）", parseP5xWindows("没有任何日期的文本", tz).length === 0);
	}

	section("P5X 国服 —— 卡池侧 / 活动侧契约");
	{
		const src = findSource("p5x");
		const g = await src.gacha.fetcher(src.gacha.url, undefined, src.tz, NOW);
		assertContract("P5X", "gacha", g);
		check("卡池 banner 非空", !!(g && g.banner), JSON.stringify(g && g.banner));
		check("卡池 bannerDatesRaw 保留源站原文", !!(g && g.bannerDatesRaw), JSON.stringify(g && g.bannerDatesRaw));
		const e = await src.event.fetcher(src.event.url, undefined, src.tz, NOW);
		assertContract("P5X", "event", e);
		check("活动 eventHover 是多行（逐行列出当期窗口）",
			typeof e.eventHover === "string" && e.eventHover.includes("\n"), JSON.stringify((e.eventHover || "").slice(0, 80)));
		check("两侧共用同一份 gamenews（P5X 无独立卡池栏目）", src.gacha.url === src.event.url);
		check("P5X 声明 mode=proxy（wanmei 实测无 ACAO）",
			src.gacha.mode === "proxy" && src.event.mode === "proxy");
	}

	section("P5X 国服 —— 「不覆盖当前时刻则返回 null」语义");
	{
		// 夹具是 2026-09-24 起的档期。用一个**远早于它**的时刻跑不出覆盖 → 应得 null。
		// 用 Date 打桩太侵入；这里直接验 parseP5xWindows + 覆盖判定逻辑本身：
		const tz = "Asia/Shanghai";
		const wins = parseP5xWindows("2020年1月1日—2020年2月1日", tz);
		check("解析出过期窗口", wins.length === 1);
		const now = Date.now();
		check("过期窗口不覆盖当前时刻（→ 抓取器会返回 null，而不是显示旧档期）",
			!(wins[0].startTs <= now && wins[0].endTs >= now));
	}

	// ───────────────────── 2026-11-10：真机 5.4.2 公告（只有日期、没有时分）─────────────────────
	section("P5X 国服 —— 真机 5.4.2 公告：`活动时间：2026年10月22日-2026年11月19日`（无时分）");
	const NOW_1110 = Date.parse("2026-11-10T02:50:00+08:00");
	const LIST_URL = "https://p5x.wanmei.com/news/gamenews/index.html";
	const DETAIL_URL = "https://p5x.wanmei.com/news/gamenews/20261022/264741.html";
	const detailBody = fixtureBody(DETAIL_URL);
	{
		const text = T.parsers.p5x.p5xBodyText(detailBody);
		const blocks = T.parsers.p5x.parseP5xBlocks(text);
		const bessa = blocks.find((b) => b.title === "贝萨出品");
		check("真机详情解析出「活动更新-贝萨出品」块，windowRaw = 「2026年10月22日-2026年11月19日」",
			!!bessa && bessa.category === "活动更新" && bessa.windowRaw === "2026年10月22日-2026年11月19日",
			JSON.stringify(bessa));
		const w = parseP5xWindows(bessa.windowRaw, "Asia/Shanghai");
		check("纯日期窗口 ⇒ 起 00:00 / 止 23:59（UTC+8；与 bwiki 通用层同一约定）",
			w.length === 1
			&& w[0].startTs === Date.UTC(2026, 9, 21, 16, 0)      // 2026-10-22 00:00 +08
			&& w[0].endTs === Date.UTC(2026, 10, 19, 15, 59),     // 2026-11-19 23:59 +08
			JSON.stringify(w));

		// 抓取器：列表换成 2026-10-22 那版真夹具；详情用真响应（/ 可用 stripped 版本做反向证明）
		const listBody = fixtureBody(LIST_URL, { [LIST_URL]: "p5x-list-20261022/response.txt" });
		const makeImpl = (detail) => async (url) => {
			const raw = String(url);
			const isApi = raw.startsWith("/api/gacha-calendar-proxy");
			const target = isApi ? new URL("http://x" + raw).searchParams.get("url") : raw;
			const body = target === LIST_URL ? listBody : target === DETAIL_URL ? detail : "";
			// 代理形态要回信封 { status, body }（与 useFixtures 的 impl 同形）；直连形态回正文
			const text = isApi ? JSON.stringify({ status: body ? 200 : 404, body }) : body;
			return { ok: !!body, status: body ? 200 : 404, headers: { get: () => null }, text: async () => text, json: async () => JSON.parse(text) };
		};
		setFetchImpl(makeImpl(detailBody));
		const src = findSource("p5x");
		const g = await src.gacha.fetcher(src.gacha.url, undefined, src.tz, NOW_1110);
		const e = await src.event.fetcher(src.event.url, undefined, src.tz, NOW_1110);
		// ── 2026-11-18 活动侧挑选优先级（**已批准差异**：外显由「贝萨出品」改为「「统统创飞」活动开启」）──
		// 旧值：贝萨出品 / 10-22 00:00 ~ 11-19 23:59（按"结束最早"选中 —— 三块结束时刻全等 11-19 23:59，
		//   贝萨的起点最早 10-22 ⇒ 排序后第一）。它其实是**栏目/店铺名**（源站小节行 `活动更新-贝萨出品`）。
		// 新值来源（逐条可验，不靠人看）：
		//   · 三块的类别行**都是** `活动更新`（下面的 itemFacts 逐字断言）⇒ 任务书假设的"类别=活动"在这款
		//     源站不存在，光靠类别分不出活动与栏目名；所以 rank 规则在「其余」档里再按标题把 `…出品` 降一档；
		//   · 「「统统创飞」活动开启」标题里就写着「活动」⇒ 与「怪盗幻像的试炼」同为 rank 2，
		//     两者结束时刻相同（11-19 23:59）⇒ 保持原文顺序 ⇒ 统统创飞在前，成为外显。
		check("活动侧：当期 = 「统统创飞」活动开启（**已批准差异**，旧值「贝萨出品」）/ 11-05 00:00 ~ 11-19 23:59 / 原文逐字",
			!!e && e.event === "「统统创飞」活动开启" && e.eventDates === "11-05 00:00 ~ 11-19 23:59"
			&& e.eventDatesRaw === "2026年11月5日-2026年11月19日",
			JSON.stringify(e && [e.event, e.eventDates, e.eventDatesRaw]));
		check("活动侧：**栏目/店铺名「贝萨出品」不再被选中**（它不是活动名）+ 它仍在数组/悬停里（一条不删）",
			!!e && e.event !== "贝萨出品"
			&& Array.isArray(e.events) && e.events.length === 3
			&& e.events.some((x) => x.title === "贝萨出品")
			&& String(e.eventHover || "").split("\n").some((l) => l.startsWith("贝萨出品   ")),
			JSON.stringify(e && [e.event, (e.events || []).map((x) => x.title)]));
		check("活动悬停按 rank 排序（**已批准差异**，旧值「贝萨出品 / 统统创飞 / 怪盗幻像」⇒ 现在 统统创飞 / 怪盗幻像 / 贝萨出品）",
			!!e && e.eventHover === "「统统创飞」活动开启   11-05 00:00 ~ 11-19 23:59\n"
			+ "怪盗幻像的试炼   11-05 00:00 ~ 11-19 23:59\n"
			+ "贝萨出品   10-22 00:00 ~ 11-19 23:59",
			JSON.stringify(e && e.eventHover));
		check("三块的类别行逐字都是 `活动更新`（= 任务书假设的「类别=活动」与实测不符，这是 rank 规则要降级「出品」的依据）",
			!!e && e.itemFacts && e.itemFacts["贝萨出品"] && e.itemFacts["贝萨出品"].category === "活动更新"
			&& e.itemFacts["「统统创飞」活动开启"].category === "活动更新"
			&& e.itemFacts["怪盗幻像的试炼"].category === "活动更新",
			JSON.stringify(e && e.itemFacts));
		check("rank 纯函数：类别「活动」+ 标题含活动 = 0；类别「活动」= 1；「…更新」类 = 2；标题以「出品」结尾 = 3",
			T.parsers.p5x.eventRankOf({ category: "活动", title: "「统统创飞」活动开启" }) === 0
			&& T.parsers.p5x.eventRankOf({ category: "活动", title: "怪盗幻像的试炼" }) === 1
			&& T.parsers.p5x.eventRankOf({ category: "活动更新", title: "「统统创飞」活动开启" }) === 2
			&& T.parsers.p5x.eventRankOf({ category: "活动更新", title: "贝萨出品" }) === 3
			&& T.parsers.p5x.eventRankOf({ category: "活动BOSS更新", title: "某BOSS" }) === 2,
			[
				["活动", "「统统创飞」活动开启"], ["活动", "怪盗幻像的试炼"],
				["活动更新", "「统统创飞」活动开启"], ["活动更新", "贝萨出品"], ["活动BOSS更新", "某BOSS"]
			].map(([c, t]) => c + "/" + t + "=" + T.parsers.p5x.eventRankOf({ category: c, title: t })).join(" | "));
		check("rank 排序（纯函数）：rank 优先、同 rank 按 endTs 升序、再按原文顺序（稳定）",
			JSON.stringify(T.parsers.p5x.orderEventsOf([
				{ block: { category: "活动更新", title: "贝萨出品" }, win: { startTs: 1, endTs: 100 } },
				{ block: { category: "活动更新", title: "甲活动" }, win: { startTs: 2, endTs: 100 } },
				{ block: { category: "活动更新", title: "乙活动" }, win: { startTs: 3, endTs: 90 } },
				{ block: { category: "活动", title: "丙" }, win: { startTs: 4, endTs: 200 } }
			]).map((x) => x.block.title)) === JSON.stringify(["丙", "乙活动", "甲活动", "贝萨出品"]),
			JSON.stringify(T.parsers.p5x.orderEventsOf([
				{ block: { category: "活动更新", title: "贝萨出品" }, win: { startTs: 1, endTs: 100 } },
				{ block: { category: "活动更新", title: "甲活动" }, win: { startTs: 2, endTs: 100 } },
				{ block: { category: "活动更新", title: "乙活动" }, win: { startTs: 3, endTs: 90 } },
				{ block: { category: "活动", title: "丙" }, win: { startTs: 4, endTs: 200 } }
			]).map((x) => x.block.title)));
		// 2026-11-10 修（任务 4）：卡池区块候选从「只认契约」扩到「契约 | 扭蛋」，且「契约更新」的档期是
		// **裸行**（`2026年9月24日-2026年11月19日`，没有「活动时间：」前缀）也要认。两处都改后：
		//   · 本期在期的「限定扭蛋复刻」（10-22 ~ 12-24，公告里排在契约更新之前）成为当期卡池；
		//   · 「缘结之契」的裸行也进了 windowRaw（旧实现是空串 ⇒ 那一块永远不产出）。
		const contract = blocks.find((b) => b.category === "契约更新");
		check("`契约更新` 块的**裸档期行**（无「活动时间：」前缀）也解析成 windowRaw",
			!!contract && contract.windowRaw === "2026年9月24日-2026年11月19日", JSON.stringify(contract && contract.windowRaw));
		const tuandan = blocks.find((b) => b.title === "限定扭蛋复刻");
		check("「都市更新 / 限定扭蛋复刻」块解析出在期档期 10-22 ~ 12-24",
			!!tuandan && tuandan.windowRaw === "2026年10月22日-2026年12月24日", JSON.stringify(tuandan && tuandan.windowRaw));
		check("卡池侧：当期 = 限定扭蛋复刻，档期「10-22 00:00 ~ 12-24 23:59」，原文逐字",
			!!g && g.banner === "限定扭蛋复刻" && g.bannerDates === "10-22 00:00 ~ 12-24 23:59"
			&& g.bannerDatesRaw === "2026年10月22日-2026年12月24日",
			JSON.stringify(g && [g.banner, g.bannerDates, g.bannerDatesRaw]));

		// 两条修法各自**单独**都能产出卡池（互不依赖，反证有区分力）：
		//   · now=10-01：扭蛋还没开（10-22 起）⇒ 在期的只有「缘结之契」⇒ 只靠裸行修法；
		//   · now=12-01：契约已结束（11-19 止）⇒ 在期的只有「限定扭蛋复刻」⇒ 只靠候选扩容。
		const gOct = await src.gacha.fetcher(src.gacha.url, undefined, src.tz, Date.parse("2026-10-01T12:00:00+08:00"));
		check("裸行修法单独生效：now=10-01（扭蛋 10-22 才开）⇒ 当期 = 缘结之契持续开启 / 09-24 00:00 ~ 11-19 23:59",
			!!gOct && gOct.banner === "缘结之契持续开启" && gOct.bannerDates === "09-24 00:00 ~ 11-19 23:59"
			&& gOct.bannerDatesRaw === "2026年9月24日-2026年11月19日",
			JSON.stringify(gOct && [gOct.banner, gOct.bannerDates, gOct.bannerDatesRaw]));
		const gDec = await src.gacha.fetcher(src.gacha.url, undefined, src.tz, Date.parse("2026-12-01T12:00:00+08:00"));
		check("扭蛋候选单独生效：now=12-01（契约 11-19 已结束）⇒ 当期 = 限定扭蛋复刻 / 10-22 00:00 ~ 12-24 23:59",
			!!gDec && gDec.banner === "限定扭蛋复刻" && gDec.bannerDates === "10-22 00:00 ~ 12-24 23:59",
			JSON.stringify(gDec && [gDec.banner, gDec.bannerDates]));
		check("反证：两段都过期（now=2026-12-25）⇒ 卡池侧 null（不残留上一期）",
			(await src.gacha.fetcher(src.gacha.url, undefined, src.tz, Date.parse("2026-12-25T12:00:00+08:00"))) === null);

		// 反向证明（活动侧）：把**所有日期区间**从正文里删掉 ⇒ 区块不再带窗口 ⇒ 活动侧 null
		const stripped = detailBody.replace(/\d{4}年\d{1,2}月\d{1,2}日\s*[-—–~～至]\s*(?:\d{4}年)?\d{1,2}月\d{1,2}日/g, "");
		const blocks2 = T.parsers.p5x.parseP5xBlocks(T.parsers.p5x.p5xBodyText(stripped));
		check("反证：删掉正文里所有日期区间 ⇒ 所有区块 windowRaw 为空、解析不出窗口",
			blocks2.every((b) => b.windowRaw === "") && blocks2.every((b) => parseP5xWindows(b.windowRaw, "Asia/Shanghai").length === 0),
			JSON.stringify(blocks2.map((b) => [b.title, b.windowRaw])));
		setFetchImpl(makeImpl(stripped));
		const e2 = await src.event.fetcher(src.event.url, undefined, src.tz, NOW_1110);
		check("反证：源站有公告但没有日期区间 ⇒ 活动侧如实 null（不是编一条）", e2 === null, JSON.stringify(e2));
		useFixtures();   // 还原全局夹具（后面的用例还要用）
	}

	// ───────────────────── 2026-11-26 修（审计 A / p5x）：5.5.1 契约复刻池进卡池 ─────────────────────
	// 现场（`_audit-A.md` p5x 段）：源站 5.5.1 公告（2026.11.19）写
	//   「契约更新 / 佐仓双叶限时复刻 / 复刻时间:2026年11月19日-2026年12月10日」，
	// 旧词表只认 `活动|开放|售卖|举办|开启|持续 时间` ⇒ 该块 windowRaw 为空 ⇒ 契约复刻池**完全没进卡池**，
	// 抓取器 `continue` 到下一片 5.4.2 公告 ⇒ 外显挂成上一版本的「限定扭蛋复刻 10-22 ~ 12-24」。
	// 夹具（2026-11-26 真抓）：p5x-list-20261119（列表首页，前两条 = 5.5.1 / 5.4.2；URL 与旧夹具相同
	//   ⇒ 按 wd ⑪ 同一做法用 fixtureBody 显式 override）+ p5x-detail-20261119（详情，新 URL **已登记 map.json**）。
	section("P5X 国服 —— 2026-11-26 真机 5.5.1：契约复刻池进卡池（复刻时间:）+ 多版本公告按版本号优先");
	const NOW_1125 = Date.parse("2026-11-25T12:00:00+08:00");
	const U_1126 = "https://p5x.wanmei.com/news/gamenews/20261119/265140.html";
	const U_1022 = "https://p5x.wanmei.com/news/gamenews/20261022/264741.html";
	const BODY_1126 = fixtureBody(U_1126);
	const BODY_1022 = fixtureBody(U_1022);
	const LIST_1126 = fixtureBody("fixture:p5x-list-20261119", { "fixture:p5x-list-20261119": "p5x-list-20261119/response.txt" });
	{
		// ── 解析层：`复刻时间:` 现在进 windowRaw ────────────────────────────────
		const blocks = T.parsers.p5x.parseP5xBlocks(T.parsers.p5x.p5xBodyText(BODY_1126));
		const contract = blocks.find((b) => b.category === "契约更新");
		check("5.5.1 真机：`契约更新` 块的 `复刻时间:` 行现在解析成 windowRaw（旧词表认不出 ⇒ 整块无窗口）",
			!!contract && contract.title === "佐仓双叶限时复刻" && contract.windowRaw === "2026年11月19日-2026年12月10日",
			JSON.stringify(contract && [contract.category, contract.title, contract.windowRaw]));
		const w = parseP5xWindows(contract.windowRaw, "Asia/Shanghai");
		check("复刻时间窗口：11-19 00:00 ~ 12-10 23:59（UTC+8；纯日期口径 00:00 / 23:59）",
			w.length === 1 && w[0].startTs === Date.UTC(2026, 10, 18, 16, 0) && w[0].endTs === Date.UTC(2026, 11, 10, 15, 59),
			JSON.stringify(w));

		// ── 端到端：卡池外显 = 当期契约复刻池 ───────────────────────────────────
		const makeImpl1126 = (detail) => async (url) => {
			const raw = String(url);
			const isApi = raw.startsWith("/api/gacha-calendar-proxy");
			const target = isApi ? new URL("http://x" + raw).searchParams.get("url") : raw;
			const body = target === LIST_URL ? LIST_1126 : target === U_1126 ? detail : target === U_1022 ? BODY_1022 : "";
			const text = isApi ? JSON.stringify({ status: body ? 200 : 404, body }) : body;   // 代理形态回信封
			return { ok: !!body, status: body ? 200 : 404, headers: { get: () => null }, text: async () => text, json: async () => JSON.parse(text) };
		};
		setFetchImpl(makeImpl1126(BODY_1126));
		const src = findSource("p5x");
		const g = await src.gacha.fetcher(src.gacha.url, undefined, src.tz, NOW_1125);
		check("卡池外显 = 「佐仓双叶限时复刻」/ 11-19 00:00 ~ 12-10 23:59 / 原文逐字（旧值「限定扭蛋复刻」是上一版本池）",
			!!g && g.banner === "佐仓双叶限时复刻" && g.bannerDates === "11-19 00:00 ~ 12-10 23:59"
			&& g.bannerDatesRaw === "2026年11月19日-2026年12月10日"
			&& g.startTs === Date.UTC(2026, 10, 18, 16, 0) && g.endTs === Date.UTC(2026, 11, 10, 15, 59),
			JSON.stringify(g && [g.banner, g.bannerDates, g.bannerDatesRaw]));
		const gv = T.sideViewOf((g && g.gacha) || [], NOW_1125, "gacha", "p5x");
		check("显示层外显含「佐仓双叶」（面板走 roles；roles 取命中块自己的怪盗名，不是整篇里别的池的 UP）",
			!!g && g.roles === "佐仓双叶" && !!gv.primary && String(gv.primary.show).indexOf("佐仓双叶") >= 0
			&& (g.gacha || []).every((x) => String(x.title).indexOf("扭蛋") < 0),
			JSON.stringify([g && g.roles, gv.primary && gv.primary.show, (g && g.gacha || []).map((x) => x.title)]));

		// ── 多版本公告：版本号优先（发布日期次之）──────────────────────────────
		const P = T.parsers.p5x;
		check("版本号解析 + 排序（纯函数）：5.5.1 比 5.4.2 新；**日期先后颠倒时仍按版本号取最新**（旧的纯日期排序会取错）",
			JSON.stringify(P.versionOf("献给隐者们的镇魂歌《女神异闻录：夜幕魅影》5.5.1版本今日上线")) === JSON.stringify([5, 5, 1])
			&& P.versionOf("奇想盛放的舞台《女神异闻录：夜幕魅影》5.4.2版本今日上线") && JSON.stringify(P.versionOf("奇想盛放的舞台《女神异闻录：夜幕魅影》5.4.2版本今日上线")) === JSON.stringify([5, 4, 2])
			&& P.annCompare({ title: "5.5.1版本", dateKey: "20261022" }, { title: "5.4.2版本", dateKey: "20261119" }) < 0
			&& P.annCompare({ title: "5.4.2版本", dateKey: "20261022" }, { title: "5.4.1版本", dateKey: "20261119" }) < 0,
			JSON.stringify([P.versionOf("…5.5.1版本今日上线"), P.versionOf("…5.4.2版本今日上线"),
				P.annCompare({ title: "5.5.1版本", dateKey: "20261022" }, { title: "5.4.2版本", dateKey: "20261119" })]));

		// ── 反向证明：认不出 `复刻时间:` ⇒ 回退旧版本池（正是审计现场的旧行为）──
		const noContract = BODY_1126.replace(/复刻时间:2026年11月19日-2026年12月10日/, "复刻时间：");
		setFetchImpl(makeImpl1126(noContract));
		const gOld = await src.gacha.fetcher(src.gacha.url, undefined, src.tz, NOW_1125);
		check("反向证明：抹掉「复刻时间:…」的日期 ⇒ 5.5.1 认不出契约池 ⇒ 回退到 5.4.2 的「限定扭蛋复刻 10-22 ~ 12-24」",
			!!gOld && gOld.banner === "限定扭蛋复刻" && gOld.bannerDates === "10-22 00:00 ~ 12-24 23:59"
			&& gOld.bannerDatesRaw === "2026年10月22日-2026年12月24日",
			JSON.stringify(gOld && [gOld.banner, gOld.bannerDates, gOld.bannerDatesRaw]));
		useFixtures();   // 还原全局夹具
	}

	// ───────────────────── 2026-12-26：卡池侧结构哨兵（解析不出 ⇒ 抛错，不再伪装成「未公布」）─────────────────────
	// 背景：卡池侧此前对「正文解析不出」一律 return null ⇒ 面板显示「新卡池未公布」，源站改版会长期静默。
	// 2026-12-26 实测（列表 6 篇版本公告逐篇核对）：区块全部可解析、卡池候选块档期全部可解析；
	//   5.6.1（2026-12-24，P3R 联动）**真没有卡池区块**（新角色只在导语写「获取概率限时UP」，源站没给档期）
	//   ⇒ 「版本公告没有卡池块」是真实形态，**不能**当结构异常，否则好源会被打成失败。
	// 所以哨兵只盯两件解析层的事：正文零区块（no-block）/ 候选块认出档期行却解不出窗口（bad-window）。
	section("P5X 国服 —— 2026-12-26 卡池侧结构哨兵：解析不出就抛错，真无当期仍 null");
	{
		const P = T.parsers.p5x;
		const tz = "Asia/Shanghai";
		const blocks551 = P.parseP5xBlocks(P.p5xBodyText(BODY_1126));
		const ann = (title, blocks) => ({ item: { title, href: "/news/gamenews/20261119/265140.html", dateKey: "20261119" }, blocks });
		const T551 = "献给隐者们的镇魂歌《女神异闻录：夜幕魅影》5.5.1版本今日上线";
		const T542 = "奇想盛放的舞台《女神异闻录：夜幕魅影》5.4.2版本今日上线";

		// ── 纯函数：哨兵判据 ────────────────────────────────────────────────────────
		check("哨兵：真夹具 5.5.1（区块可解析、候选块档期可解析）⇒ null（不抛）",
			P.gachaGuardOf([ann(T551, blocks551)], tz) === null, String(P.gachaGuardOf([ann(T551, blocks551)], tz)));
		check("哨兵：版本公告正文**零区块** ⇒ p5x-gacha-changed:no-block",
			P.gachaGuardOf([ann(T551, [])], tz) === "p5x-gacha-changed:no-block", String(P.gachaGuardOf([ann(T551, [])], tz)));
		const badWin = blocks551.map((b) => (b.category === "契约更新" ? { ...b, windowRaw: "2026/11/19-2026/12/10" } : b));
		check("哨兵：卡池候选块**认出档期行却解不出窗口**（2026/11/19 写法）⇒ p5x-gacha-changed:bad-window",
			P.gachaGuardOf([ann(T551, badWin)], tz) === "p5x-gacha-changed:bad-window", String(P.gachaGuardOf([ann(T551, badWin)], tz)));
		const noWin = blocks551.map((b) => (b.category === "契约更新" ? { ...b, windowRaw: "" } : b));
		check("哨兵：候选块**没有档期行**（持续进行中）⇒ null（源站本来就没写，不算解析失败）",
			P.gachaGuardOf([ann(T551, noWin)], tz) === null, String(P.gachaGuardOf([ann(T551, noWin)], tz)));
		const badEvent = blocks551.map((b) => (b.category === "活动更新" ? { ...b, windowRaw: "2026/11/19-2026/12/10" } : b));
		check("哨兵：非候选块（活动块）档期解不出 ⇒ null（只盯卡池候选块）",
			P.gachaGuardOf([ann(T551, badEvent)], tz) === null, String(P.gachaGuardOf([ann(T551, badEvent)], tz)));
		check("哨兵：取到的都不是版本公告（标题不再写「X.Y.Z版本」）⇒ null（无从判结构，保持现状）",
			P.gachaGuardOf([ann("停机维护公告", [])], tz) === null, String(P.gachaGuardOf([ann("停机维护公告", [])], tz)));
		check("哨兵：只看**第一篇版本公告**（次新那篇零区块 / 档期解不出都不拖垮）",
			P.gachaGuardOf([ann(T551, blocks551), ann(T542, [])], tz) === null
			&& P.gachaGuardOf([ann(T551, blocks551), ann(T542, badWin)], tz) === null,
			JSON.stringify([P.gachaGuardOf([ann(T551, blocks551), ann(T542, [])], tz), P.gachaGuardOf([ann(T551, blocks551), ann(T542, badWin)], tz)]));
		check("哨兵：首篇不是版本公告、次篇是 ⇒ 判据落在那篇版本公告上（次篇零区块 ⇒ 抛）",
			P.gachaGuardOf([ann("停机维护公告", []), ann(T551, [])], tz) === "p5x-gacha-changed:no-block",
			String(P.gachaGuardOf([ann("停机维护公告", []), ann(T551, [])], tz)));
		check("候选块判定 isPoolBlock：契约更新 / 标题带扭蛋 = true；活动更新 = false",
			P.isPoolBlock({ category: "契约更新", title: "佐仓双叶限时复刻" }) === true
			&& P.isPoolBlock({ category: "都市更新", title: "限定扭蛋复刻" }) === true
			&& P.isPoolBlock({ category: "活动更新", title: "新一期魅影通行证" }) === false);

		// ── 端到端：走真实抓取器（列表夹具 5.5.1 / 5.4.2，详情正文做手脚）──────────────
		const ZERO_BLOCKS = "<html><body><div class=\"news_detail\"><p>维护公告</p><p>本次停机维护，补偿邮件将在维护结束后发放。</p></div></body></html>";
		const makeImplG = (detail551, detail542) => async (url) => {
			const raw = String(url);
			const isApi = raw.startsWith("/api/gacha-calendar-proxy");
			const target = isApi ? new URL("http://x" + raw).searchParams.get("url") : raw;
			const body = target === LIST_URL ? LIST_1126 : target === U_1126 ? detail551 : target === U_1022 ? detail542 : "";
			const text = isApi ? JSON.stringify({ status: body ? 200 : 404, body }) : body;   // 代理形态回信封
			return { ok: !!body, status: body ? 200 : 404, headers: { get: () => null }, text: async () => text, json: async () => JSON.parse(text) };
		};
		const src = findSource("p5x");
		const runG = async (detail551, detail542, now) => {
			setFetchImpl(makeImplG(detail551, detail542));
			try { return { g: await src.gacha.fetcher(src.gacha.url, undefined, src.tz, now) }; }
			catch (e) { return { err: String((e && e.message) || e) }; }
		};

		const ok1 = await runG(BODY_1126, BODY_1022, NOW_1125);
		check("端到端：真夹具照旧产出「佐仓双叶限时复刻」（哨兵不改变正常路径）",
			!!ok1.g && ok1.g.banner === "佐仓双叶限时复刻" && !ok1.err, JSON.stringify(ok1));
		const none = await runG(BODY_1126, BODY_1022, Date.parse("2026-12-25T12:00:00+08:00"));
		check("端到端：结构正常但真无在期池（now=12-25，两篇都过期）⇒ 仍 null（未公布），**不抛错**",
			none.g === null && !none.err, JSON.stringify(none));
		const zero = await runG(ZERO_BLOCKS, BODY_1022, NOW_1125);
		check("端到端：最新版本公告正文零区块 ⇒ 抛 p5x-gacha-changed:no-block（不再静默成「未公布」）",
			!zero.g && String(zero.err || "").includes("p5x-gacha-changed:no-block"), JSON.stringify(zero));
		const badBody = BODY_1126.replace(/复刻时间:2026年11月19日-2026年12月10日/, "复刻时间:2026/11/19-2026/12/10");
		const bad = await runG(badBody, BODY_1022, NOW_1125);
		check("端到端：候选块档期改成解不出的写法 ⇒ 抛 p5x-gacha-changed:bad-window",
			!bad.g && String(bad.err || "").includes("p5x-gacha-changed:bad-window"), JSON.stringify(bad));
		const fallback = await runG(BODY_1126, ZERO_BLOCKS, NOW_1125);
		check("端到端：兜底那篇结构异常不拖垮（最新篇正常 ⇒ 照旧产出）",
			!!fallback.g && fallback.g.banner === "佐仓双叶限时复刻" && !fallback.err, JSON.stringify(fallback));
		const noWinBody = BODY_1126.replace(/复刻时间:2026年11月19日-2026年12月10日/, "复刻时间：");
		const noWinRun = await runG(noWinBody, BODY_1022, NOW_1125);
		check("端到端：候选块档期行被抹成空（没有档期行）⇒ **不抛**，沿用既有回退（5.4.2 限定扭蛋复刻）",
			!!noWinRun.g && noWinRun.g.banner === "限定扭蛋复刻" && !noWinRun.err, JSON.stringify(noWinRun));
		useFixtures();   // 还原全局夹具
	}
}
