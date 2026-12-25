// test/cases-p3.mjs —— P3（第一批）：**解析器直出数组** + 悬停由条目**反生成**
//
// ── 为什么需要这一批 ──
// P1 的两个数组（`gacha` / `events`）是 `50-refresh.js` 从**旧字符串字段**反解出来的（悬停文本 → 并列条目），
// P2 把显示层改成读数组。这就留下一个"两套事实"的隐患：悬停文本是**手拼**的、数组是**从那段文本猜**的，
// 谁改了排版（多一个空格、少一行）都会让两边悄悄错位 —— 而面板看起来仍然正常。
//
// P3 把方向倒过来：**条目是事实**（解析器直接产出 `gacha` / `events`），悬停文本由条目生成
// （`hoverTextFromItems`，排版与 buildPoolHover / buildEventHover **逐字一致**）。
// 本批只切 3 款（原神卡池+活动 / 明日方舟卡池+活动 / 鸣潮卡池+活动），其余保持 P1 的合成路径。
//
// 这一段守四件事（任何一件错了都不会报错、只会"看起来正常"）：
//   ① **排版规则逐条**：生成器的分隔符 / 同窗口折叠 / 不足 2 条给空串 / 缺起止写原文 / 长期窗口过滤；
//   ② **用户可见输出逐字不变**：3 款 6 条路径的 12 个字符串字段与改造前（HEAD d4656e9 跑同一批夹具）
//      **逐字相等**（golden 是写死的字面量，不是拿当前实现现算）；
//   ③ **数组逐条相等**：非时间字段整段 JSON 与 golden 逐字相同；`startTs`/`endTs` 只比**类型**
//      （P1 的口径 = 本机时刻，见 README_Dev「已知不等价①」），但**值与改造前的合成结果**逐条相等
//      —— 用"把解析器给的数组摘掉、让旧合成器照同一份字符串字段再合成一次"来当对照（UTC / +08 都成立）；
//   ④ **同源**：`hoverTextFromItems(解析器给的条目事实)` 逐字等于载荷里的悬停文本 ⇒ 悬停确实是**产物**，
//      不是另外手拼的一份；条目事实是**通道**，不进记录、不落盘。

import path from "node:path";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createEngine } from "../packages/core/core.mjs";
import { check, section, summary, useFixtures, fixtureBody, makeFetchTransport } from "./harness.mjs";
import { T, FIXTURES_DIR } from "./load.mjs";
import { LEGACY } from "./legacy-golden.mjs";

const TZ_CN = "Asia/Shanghai";
// 时钟 = 夹具抓取时刻（不随跑测日期漂移）
const NOW_GEN = Date.parse("2026-11-07T00:28:21.868Z");
const NOW_AK = Date.parse("2026-11-07T00:00:00.000Z");
const NOW_WUWA = NOW_AK;

const AT = (s) => Date.parse(s);

// ── 改造前的**合成器 oracle** → 已固化成**字面量 golden**（P5 清理，2026-11-08）──────────────
// P3c 之前，`50-refresh.js` 有两个把"记录字符串 + 悬停文本"合成整列数组的函数
// （`dataArrayGachaOf` / `dataArrayEventsOf`，经 `dataArrayHoverPoolsOf` 展开并列条目）。
// 最后 3 款切完后它们**已从产品里删除**，于是"数组 == 改造前的合成结果"这条断言必须有对照：
// P3c 当时用同一批纯函数复刻了一遍（主条 = `dataArray*MainOf` 从**记录字符串**造；并列条 =
// `scheduleHoverItems` 逆解**悬停文本**后过 `dataArrayExtrasFromEntriesOf`；发 key =
// `dataArrayProducedListOf`），也就是 `legacySynthArrOf`。
//
// ⚠️ 那个复刻**依赖产品里的死代码**（`scheduleHoverItems` + `dataArrayExtrasFromEntriesOf` 的 `win`
//    分支），所以 P5 清理把它的**输出**固化成字面量（`test/fixtures/legacy-oracle-golden.json` 的
//    `p3Synth`，键 = `<路径 key>:<side>`），断言改成"**当前解析器直出 == 该字面量**"。
//    证据仍然是"改造前界面本来会显示的那几条"，只是不再需要跑改造前的代码。
// ⚠️ 字面量由 HEAD `d3e9d35` 的 `legacySynthArrOf` 原样采出（见 test/legacy-golden.mjs 顶部）。
const legacySynthArrOf = (key, side) => {
	const all = LEGACY.p3Synth || {};
	const k = key + ":" + side;
	if (!(k in all)) throw new Error("legacy-oracle-golden.json 缺键 " + k + " —— 等价性 oracle 覆盖不全");
	return all[k];
};

// ── category / tags 批 1（2026-11-08）：比较前摘掉 `category` / `tags` ──────────────────────────────
// 本批把"解析器早就拿在手里"的类别事实（`category` / `tags`）写进了 `events[]` / `gacha[]` 条目
// （见 README_Dev「category / tags 来源与现状」）。而本文件所有 golden（P3 ② 的字面量、
// `p3b-golden.json` / `p3d-golden.json`）与等价性 oracle（`legacySynthArrOf` = 冻结的"改造前
// 合成结果"）都是**改造前**的产物 —— 那时条目上根本没有这两个键。
//
// 所以比较口径改为："**除 category / tags 外**，条目与改造前逐字相等"（键序 / 顺序 / source / phase /
// 其余可选事实全等）。⚠️ 刻意**不改写** golden / oracle：P3 的采集模式明确禁止"改完再采集"
// （那会把回归钉成现状，见各采集模式上方的注释）。新增事实的**取值**由 `test/cases-category.mjs`
// 用真夹具逐款逐字钉住（含 `category` / `tags` 的实际值与 `eventTier` 档位）。
const sansCategoryTags = (arr) => (arr || []).map((x) => {
	if (!x || typeof x !== "object") return x;
	const o = Object.assign({}, x);
	delete o.category;
	delete o.tags;
	return o;
});
// golden 里存的数组是**已经归一过 ts 的 JSON 字符串**（见各 `*SansTs`）⇒ 反解后只摘 category/tags，
// **不要**再过一次 ts 归一（那会把 "number" 这类占位字符串按 `typeof` 变成 "string"）。
// 于是"实际数组（归一 ts + 摘 category/tags）"与"golden（摘 category/tags）"两边同一口径。
const sansCategoryTagsJson = (json) => JSON.stringify(sansCategoryTags(JSON.parse(json)));

export default async function runP3() {
	useFixtures();   // 只为了装"禁止真网络"的兜底；夹具按需显式读取

	// ── 夹具（P3 新抓；按 URL 选 body，不走 map.json —— 免得改变其它批次对默认源的期望）──
	const FIX = (dir) => fixtureBody("fixture:" + dir, { ["fixture:" + dir]: dir + "/response.txt" });
	const BODY = {
		genshinBwiki: FIX("p3-genshin-bwiki-gacha"),
		genshinSmw: FIX("p3-genshin-smw-events"),
		akList: FIX("p3-arknights-official-list"),
		akDetail: FIX("p3-arknights-official-detail-4916"),
		akBulletin: FIX("p3-arknights-bulletin-empty"),
		// ↑ 游戏内公告栏：本批只放空列表（非限定池的解析由 cases-sources ① 覆盖），保持本批 golden 不变
		akSmw: FIX("arknights-smw-events"),
		wuwaEntry: FIX("p3-wuwa-entry"),
		wuwaHans: FIX("p3-wuwa-zh-hans")
	};
	const pickBody = (url) => {
		const u = String(url);
		if (/wiki\.biligame\.com\/ys\/api\.php\?action=parse/.test(u)) return BODY.genshinBwiki;
		if (/wiki\.biligame\.com\/ys\/api\.php\?action=ask/.test(u)) return BODY.genshinSmw;
		if (/web-news\.hypergryph\.com\/api\/bulletin\/\d+/.test(u)) return BODY.akDetail;
		if (/web-news\.hypergryph\.com\/api\/bulletin/.test(u)) return BODY.akList;
		if (/ak-webview\.hypergryph\.com\/api\/game\/bulletinList/.test(u)) return BODY.akBulletin;
		if (/prts\.wiki\/api\.php\?action=ask/.test(u)) return BODY.akSmw;
		if (/entrypoint\.json/.test(u)) return BODY.wuwaEntry;
		if (/zh-Hans\.json/.test(u)) return BODY.wuwaHans;
		throw new Error("P3 夹具里没有这个 URL：" + u);
	};
	// bwiki 在 transportFetchRaw 里强制走宿主代理 ⇒ 两个出口都要能供同一份 body。
	const transport = {
		async fetchRaw(url) {
			const body = pickBody(url);
			return { ok: true, status: 200, headers: { get: () => null }, text: async () => body, json: async () => JSON.parse(body) };
		},
		async fetchViaProxy(url) { return pickBody(url); }
	};
	const makeStore = () => { const m = new Map(); return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } }; };
	const engineAt = (now) => createEngine({ transport, storage: makeStore(), now: () => now, timer: { setTimeout, clearTimeout } });

	const WUWA_ENTRY = "https://aki-gm-resources-back.aki-game.com/gamenotice/G152/76402e5b20be2c39f095a152090afddc/entrypoint.json";
	const AK_LIST = "https://web-news.hypergryph.com/api/bulletin?lang=zh-cn&code=arknights&page=1&pageSize=30";
	const YS_PARSE = "https://wiki.biligame.com/ys/api.php?action=parse&page=x";
	const YS_ASK = "https://wiki.biligame.com/ys/api.php?action=ask&query=x";
	const PRTS_ASK = "https://prts.wiki/api.php?action=ask&format=json&query=x";

	// 跑一条路径：抓取器 → 合并进记录（与 refresh() 里同一段代码）
	const runPath = async (id, side, fetcher, now) => {
		const e = engineAt(now);
		const payload = await fetcher(e);
		const rec = e.__test.mergeEntryRecord({ data: payload || {} }, null, now, { id, tz: TZ_CN });
		return { payload, rec, engine: e };
	};

	// 12 个旧字符串字段（可见字段）—— golden 只钉这些 + 数组
	const VISIBLE = ["banner", "roles", "bannerDates", "bannerDatesRaw", "bannerHover",
		"event", "eventDates", "eventDatesRaw", "eventShow", "eventClaimDates", "eventHover", "eventHoverExtra"];
	// ── category / tags 批 1（2026-11-08）：golden / oracle 里**没有**这两个键 ──────────────────
	// 见文件顶部 `sansCategoryTags` 的说明（本批新增的条目事实不参与"与改造前逐字相等"）。
	const sansTs = (arr) => JSON.stringify(sansCategoryTags(arr).map((x) => {
		const o = Object.assign({}, x, {
			startTs: x.startTs == null ? "null" : typeof x.startTs,
			endTs: x.endTs == null ? "null" : typeof x.endTs
		});
		if (o.phase) o.phase = Object.assign({}, o.phase, {
			startTs: o.phase.startTs == null ? "null" : typeof o.phase.startTs,
			endTs: o.phase.endTs == null ? "null" : typeof o.phase.endTs
		});
		return o;
	}));

	// ══════════════════════════════════════════════════════════════════════════
	section("P3 ①：悬停生成器的排版规则（与 buildPoolHover / buildEventHover 逐字一致）");
	{
		const g1 = { title: "甲", startTs: AT("2026-10-01T04:00:00Z"), endTs: AT("2026-10-05T15:59:00Z") };   // +08 ⇒ 10-01 12:00 ~ 10-05 23:59
		const g2 = { title: "乙", startTs: AT("2026-10-02T04:00:00Z"), endTs: AT("2026-10-09T15:59:00Z") };   // +08 ⇒ 10-02 12:00 ~ 10-09 23:59
		const same1 = { title: "丙", startTs: g1.startTs, endTs: g1.endTs };
		const open = { title: "丁", startTs: null, endTs: null, raw: "4.7版本更新后 ~ 12-02 11:59" };
		const WIN1 = "10-01 12:00 ~ 10-05 23:59";
		const WIN2 = "10-02 12:00 ~ 10-09 23:59";
		const linesOf = (items, kind) => T.hoverLinesFromItems(items, kind, TZ_CN);

		check("活动侧：每行 = `名称` + **3 个空格** + 档期（逐字）",
			JSON.stringify(linesOf([g1, g2], "event")) === JSON.stringify([`甲   ${WIN1}`, `乙   ${WIN2}`]),
			JSON.stringify(linesOf([g1, g2], "event")));
		check("活动侧：窗口全同 ⇒ 每条只写名称、**末尾写一遍**档期",
			JSON.stringify(linesOf([g1, same1], "event")) === JSON.stringify(["甲", "丙", WIN1]),
			JSON.stringify(linesOf([g1, same1], "event")));
		check("活动侧：不足 2 条 ⇒ 空串（交回 UI 单条展示）",
			T.hoverTextFromItems([g1], "event", TZ_CN) === "" && T.hoverTextFromItems([], "event", TZ_CN) === "");
		check("活动侧：缺起止 ⇒ 原样写行内 raw（不编造日期）",
			JSON.stringify(linesOf([g1, open], "event")) === JSON.stringify([`甲   ${WIN1}`, "丁   4.7版本更新后 ~ 12-02 11:59"]),
			JSON.stringify(linesOf([g1, open], "event")));
		check("卡池侧：每条两行（`名称` ⏎ 档期）；窗口全同 ⇒ 末尾只写一遍档期",
			JSON.stringify(linesOf([g1, g2], "gacha")) === JSON.stringify(["甲", WIN1, "乙", WIN2])
			&& JSON.stringify(linesOf([g1, same1], "gacha")) === JSON.stringify(["甲", "丙", WIN1]),
			JSON.stringify([linesOf([g1, g2], "gacha"), linesOf([g1, same1], "gacha")]));
		check("卡池侧：缺起止 ⇒ 档期行写 raw；不足 2 条 ⇒ 空串",
			JSON.stringify(linesOf([g1, open], "gacha")) === JSON.stringify(["甲", WIN1, "丁", "4.7版本更新后 ~ 12-02 11:59"])
			&& T.hoverTextFromItems([g1], "gacha", TZ_CN) === "",
			JSON.stringify(linesOf([g1, open], "gacha")));
		check("卡池侧：`label` 优先于 `title`（池名：角色 那一行）",
			T.hoverTextFromItems([{ title: "池", label: "池：角色", startTs: g1.startTs, endTs: g1.endTs }, same1], "gacha", TZ_CN)
			=== `池：角色\n丙\n${WIN1}`,
			JSON.stringify(T.hoverTextFromItems([{ title: "池", label: "池：角色", startTs: g1.startTs, endTs: g1.endTs }, same1], "gacha", TZ_CN)));
		const longA = { title: "常驻", startTs: AT("2026-01-01T00:00:00Z"), endTs: AT("2026-12-31T00:00:00Z") };
		// 2026-11-11 用户拍板：**不再判断事项是否属于「长期/常驻」**（旧的 >120 天剔除已删）。
		// 365 天的窗口与短窗口一样，只按"是否覆盖 now"参与，悬停里逐行如实出现。
		check("活动侧：365 天长窗口不再被剔除 —— 与短窗口一样逐行出现（2026-11-11）",
			T.hoverTextFromItems([longA, g1], "event", TZ_CN) === `常驻   01-01 08:00 ~ 12-31 08:00\n甲   ${WIN1}`
			&& T.hoverTextFromItems([longA, g1, g2], "event", TZ_CN) === `常驻   01-01 08:00 ~ 12-31 08:00\n甲   ${WIN1}\n乙   ${WIN2}`,
			JSON.stringify([T.hoverTextFromItems([longA, g1], "event", TZ_CN), T.hoverTextFromItems([longA, g1, g2], "event", TZ_CN)]));
		check("卡池侧同样不过滤长窗口（两侧现在都没有「长期过滤」）",
			T.hoverTextFromItems([longA, g1], "gacha", TZ_CN) === `常驻\n01-01 08:00 ~ 12-31 08:00\n甲\n${WIN1}`);

		// 去重：同一个池被源描述两遍（「池名：角色」整段包住「角色」那一行）⇒ 只留一条。
		// ⚠️ 留的是**被包住的那条**：`buildPoolHover` 的既有口径（回看 26-parser-hover.js 的注释：
		//    「其中一条的信息整段出现在另一条『：』的某一侧 ⇒ **它是同一池的残缺描述**」）。
		const kept = T.poolHoverKept([
			{ name: "海渊巡游", label: "海渊巡游：克莱门莎", startTs: g1.startTs, endTs: g1.endTs },
			{ name: "克莱门莎", label: "克莱门莎", startTs: g1.startTs, endTs: g1.endTs }
		]);
		check("卡池去重（poolHoverKept）：同一口池的两种写法只留一条（口径与 buildPoolHover 相同）",
			kept.length === 1 && kept[0].label === "海渊巡游：克莱门莎", JSON.stringify(kept));
		// 与老渲染器逐字相同（同一份输入、同一份排版）—— 生成器才算"反向产物"，不是另写一套
		const pools = [
			{ name: "池A", label: "池A：角色甲", startTs: g1.startTs, endTs: g1.endTs, raw: "" },
			{ name: "池B", label: "池B：角色乙", startTs: g2.startTs, endTs: g2.endTs, raw: "" },
			{ name: "池C", startTs: null, endTs: null, raw: "4.7版本更新后 ~ 12-02 11:59" }
		];
		check("生成器输出 == 改造前的 buildPoolHover（同一份池列表，逐字节相同）",
			T.hoverTextFromItems(T.poolHoverKept(pools), "gacha", TZ_CN) === T.buildPoolHover(pools, TZ_CN),
			JSON.stringify([T.hoverTextFromItems(T.poolHoverKept(pools), "gacha", TZ_CN), T.buildPoolHover(pools, TZ_CN)]));
		check("生成器输出 == 改造前的 buildEventHover（同一份活动列表，逐字节相同）",
			T.hoverTextFromItems([g1, g2], "event", TZ_CN) === T.buildEventHover([{ name: "甲", startTs: g1.startTs, endTs: g1.endTs }, { name: "乙", startTs: g2.startTs, endTs: g2.endTs }], 0, TZ_CN),
			JSON.stringify([T.hoverTextFromItems([g1, g2], "event", TZ_CN), T.buildEventHover([{ name: "甲", startTs: g1.startTs, endTs: g1.endTs }, { name: "乙", startTs: g2.startTs, endTs: g2.endTs }], 0, TZ_CN)]));
	}

	// ══════════════════════════════════════════════════════════════════════════
	section("P3 ②：3 款 6 条路径 —— 12 个字符串字段与数组逐字不变（golden = 改造前）");
	// golden 来源：HEAD d4656e9 跑同一批夹具（`_tmp_p3probe` 的两份日志逐行 diff，字符串字段与数组 0 差异）。
	// ⚠️ 时间戳按类型比较（见上面 sansTs 的说明）；其余字段是**写死的字面量**。
	const GOLDEN = {
		genshinGacha: {
			rec: {
				banner: "「万序衍盈」108期角色活动祈愿",
				roles: "「列律名虚·米提亚(雷)」、「不休独舞·芙宁娜(水)」",
				bannerDates: "11-04 06:00 ~ 11-24 17:59",
				bannerDatesRaw: "11-04 06:00 ~ 11-24 17:59",
				bannerHover: "「万序衍盈」108期角色活动祈愿：「列律名虚·米提亚(雷)」\n「众水的颂诗」108-2期角色活动祈愿：「不休独舞·芙宁娜(水)」\n11-04 06:00 ~ 11-24 17:59"
			},
			gacha: '[{"key":"genshin:gacha:0","title":"「万序衍盈」108期角色活动祈愿","show":"米提亚、芙宁娜","roles":["「列律名虚·米提亚(雷)」","「不休独舞·芙宁娜(水)」"],"startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"11-04 06:00 ~ 11-24 17:59","source":"primary"},{"key":"genshin:gacha:1","title":"「万序衍盈」108期角色活动祈愿：「列律名虚·米提亚(雷)」","show":"「万序衍盈」108期角色活动祈愿：「列律名虚·米提亚(雷)」","roles":[],"startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"11-04 06:00 ~ 11-24 17:59","source":"hover"},{"key":"genshin:gacha:2","title":"「众水的颂诗」108-2期角色活动祈愿：「不休独舞·芙宁娜(水)」","show":"「众水的颂诗」108-2期角色活动祈愿：「不休独舞·芙宁娜(水)」","roles":[],"startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"11-04 06:00 ~ 11-24 17:59","source":"hover"}]'
		},
		genshinEvent: {
			rec: {
				event: "「坏灭肇始之时」",
				eventDates: "11-04 10:00 ~ 12-15 14:59",
				eventDatesRaw: "11-04 10:00 ~ 12-15 14:59",
				eventHover: "「相遇·悠久旅途之暇」   11-04 10:00 ~ 12-15 14:59\n「坏灭肇始之时」   11-04 10:00 ~ 12-15 14:59\n「绮衣珍赏·赫炽」   11-04 10:00 ~ 12-16 05:59\n「全域镇卫·逆捍谬罚」   11-04 10:00 ~ 12-16 05:59\n「晶石如林生长之地」   2026-11-04 10:00 ~ 2027-01-26 14:59\n「巡历雪境，凝铸锋锐」新手   2026-11-04 10:00 ~ 2027-08-25 05:59"
			},
			events: '[{"key":"genshin:event:0","title":"「坏灭肇始之时」","show":"「坏灭肇始之时」","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"11-04 10:00 ~ 12-15 14:59","source":"primary"},{"key":"genshin:event:1","title":"「相遇·悠久旅途之暇」","show":"「相遇·悠久旅途之暇」","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"11-04 10:00 ~ 12-15 14:59","source":"hover"},{"key":"genshin:event:2","title":"「绮衣珍赏·赫炽」","show":"「绮衣珍赏·赫炽」","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"11-04 10:00 ~ 12-16 05:59","source":"hover"},{"key":"genshin:event:3","title":"「全域镇卫·逆捍谬罚」","show":"「全域镇卫·逆捍谬罚」","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"11-04 10:00 ~ 12-16 05:59","source":"hover"},{"key":"genshin:event:4","title":"「晶石如林生长之地」","show":"「晶石如林生长之地」","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"2026-11-04 10:00 ~ 2027-01-26 14:59","source":"hover"},{"key":"genshin:event:5","title":"「巡历雪境，凝铸锋锐」新手","show":"「巡历雪境，凝铸锋锐」新手","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"2026-11-04 10:00 ~ 2027-08-25 05:59","source":"hover"}]'
		},
		arknightsGacha: {
			rec: {
				banner: "将雪投火",
				roles: "塔露拉、冻河、凛御银灰、新约能天使、荒芜拉普兰德、奥尔佳",
				bannerDates: "11-01 12:00 ~ 11-15 03:59",
				bannerDatesRaw: "11-01 12:00 ~ 11-15 03:59",
				bannerHover: ""
			},
			gacha: '[{"key":"arknights:gacha:0","title":"将雪投火","show":"塔露拉、冻河、凛御银灰、新约能天使、荒芜拉普兰德、奥尔佳","roles":["塔露拉","冻河","凛御银灰","新约能天使","荒芜拉普兰德","奥尔佳"],"startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"11-01 12:00 ~ 11-15 03:59","source":"primary"}]'
		},
		arknightsEvent: {
			rec: {
				event: "视相博物馆：演化",
				eventDates: "11-07 03:59 ~ 11-10 03:59",
				eventDatesRaw: "11-07 03:59 ~ 11-10 03:59",
				eventShow: "视相博物馆：演化 兑换截止",
				eventClaimDates: "11-07 03:59 ~ 11-10 03:59",
				eventHover: "视相博物馆：演化 兑换截止   11-07 03:59 ~ 11-10 03:59\n登录活动：感谢庆典2026限时签到   11-01 12:00 ~ 11-15 03:59\n支线故事：时间啊，向前！   11-01 12:00 ~ 11-22 03:59",
				eventHoverExtra: "支线故事：时间啊，向前！\n支线故事：时间啊，向前！ 兑换截止   11-29 03:59"
			},
			events: '[{"key":"arknights:event:0","title":"视相博物馆：演化","show":"视相博物馆：演化 兑换截止","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"11-07 03:59 ~ 11-10 03:59","source":"primary","phase":{"kind":"claim","startTs":"number","endTs":"number","show":"视相博物馆：演化 兑换截止"}},{"key":"arknights:event:1","title":"登录活动：感谢庆典2026限时签到","show":"登录活动：感谢庆典2026限时签到","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"11-01 12:00 ~ 11-15 03:59","source":"hover"},{"key":"arknights:event:2","title":"支线故事：时间啊，向前！","show":"支线故事：时间啊，向前！","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"11-01 12:00 ~ 11-22 03:59","source":"hover"}]'
		},
		wuwaGacha: {
			rec: {
				banner: "角色活动唤取",
				roles: "锁暝、灯灯、丹瑾、炽霞、洛瑟菈、琳奈",
				bannerDates: "10-22 10:00 ~ 11-12 03:59",
				bannerDatesRaw: "10-22 10:00 ~ 11-12 03:59",
				bannerHover: "角色活动唤取\n余心所向九死未悔：锁暝、灯灯、丹瑾、炽霞\n显影于明日：洛瑟菈、灯灯、丹瑾、炽霞\n非定义光谱：琳奈、灯灯、丹瑾、炽霞\n10-22 10:00 ~ 11-12 03:59",
				event: "[团团勇者大乱斗]休闲活动",
				eventDates: "09-30 04:00 ~ 11-12 03:59",
				eventDatesRaw: "09-30 04:00 ~ 11-12 03:59",
				eventHover: "[团团勇者大乱斗]休闲活动\n[梦构匣中]区域探索活动\n09-30 04:00 ~ 11-12 03:59"
			},
			gacha: '[{"key":"wuwa:gacha:0","title":"角色活动唤取","show":"锁暝、灯灯、丹瑾、炽霞、洛瑟菈、琳奈","roles":["锁暝","灯灯","丹瑾","炽霞","洛瑟菈","琳奈"],"startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"10-22 10:00 ~ 11-12 03:59","source":"primary"},{"key":"wuwa:gacha:1","title":"余心所向九死未悔：锁暝、灯灯、丹瑾、炽霞","show":"余心所向九死未悔：锁暝、灯灯、丹瑾、炽霞","roles":[],"startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"10-22 10:00 ~ 11-12 03:59","source":"hover"},{"key":"wuwa:gacha:2","title":"显影于明日：洛瑟菈、灯灯、丹瑾、炽霞","show":"显影于明日：洛瑟菈、灯灯、丹瑾、炽霞","roles":[],"startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"10-22 10:00 ~ 11-12 03:59","source":"hover"},{"key":"wuwa:gacha:3","title":"非定义光谱：琳奈、灯灯、丹瑾、炽霞","show":"非定义光谱：琳奈、灯灯、丹瑾、炽霞","roles":[],"startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"10-22 10:00 ~ 11-12 03:59","source":"hover"}]',
			events: '[{"key":"wuwa:event:0","title":"[团团勇者大乱斗]休闲活动","show":"[团团勇者大乱斗]休闲活动","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"09-30 04:00 ~ 11-12 03:59","source":"primary"},{"key":"wuwa:event:1","title":"[梦构匣中]区域探索活动","show":"[梦构匣中]区域探索活动","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"09-30 04:00 ~ 11-12 03:59","source":"hover"}]'
		},
		wuwaEvent: {
			rec: {
				event: "[团团勇者大乱斗]休闲活动",
				eventDates: "09-30 04:00 ~ 11-12 03:59",
				eventDatesRaw: "09-30 04:00 ~ 11-12 03:59",
				eventHover: "[团团勇者大乱斗]休闲活动\n[梦构匣中]区域探索活动\n09-30 04:00 ~ 11-12 03:59"
			},
			events: '[{"key":"wuwa:event:0","title":"[团团勇者大乱斗]休闲活动","show":"[团团勇者大乱斗]休闲活动","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"09-30 04:00 ~ 11-12 03:59","source":"primary"},{"key":"wuwa:event:1","title":"[梦构匣中]区域探索活动","show":"[梦构匣中]区域探索活动","startTs":"number","endTs":"number","tz":"Asia/Shanghai","raw":"09-30 04:00 ~ 11-12 03:59","source":"hover"}]'
		}
	};

	const paths = [];
	// 原神 卡池（bwiki 往期祈愿）/ 活动（bwiki SMW ask）
	paths.push({
		key: "genshinGacha", id: "genshin", side: "gacha", now: NOW_GEN, kind: "gacha", field: "gacha",
		run: () => runPath("genshin", "gacha", (e) => e.__test.GACHA_FETCHERS["genshin"](YS_PARSE, undefined, TZ_CN), NOW_GEN)
	});
	paths.push({
		key: "genshinEvent", id: "genshin", side: "event", now: NOW_GEN, kind: "event", field: "events",
		run: () => runPath("genshin", "event", (e) => e.__test.EVENT_FETCHERS["genshin"].default(YS_ASK, undefined, TZ_CN), NOW_GEN)
	});
	paths.push({
		key: "arknightsGacha", id: "arknights", side: "gacha", now: NOW_AK, kind: "gacha", field: "gacha",
		run: () => runPath("arknights", "gacha", (e) => e.__test.GACHA_FETCHERS["arknights-official"](AK_LIST, undefined, TZ_CN), NOW_AK)
	});
	paths.push({
		key: "arknightsEvent", id: "arknights", side: "event", now: NOW_AK, kind: "event", field: "events",
		run: () => runPath("arknights", "event", (e) => e.__test.EVENT_FETCHERS["arknights"].default(PRTS_ASK, undefined, TZ_CN), NOW_AK)
	});
	paths.push({
		key: "wuwaGacha", id: "wuwa", side: "gacha", now: NOW_WUWA, kind: "gacha", field: "gacha",
		run: () => runPath("wuwa", "gacha", (e) => e.__test.GACHA_FETCHERS["wuwa"](WUWA_ENTRY, undefined, TZ_CN), NOW_WUWA)
	});
	paths.push({
		key: "wuwaEvent", id: "wuwa", side: "event", now: NOW_WUWA, kind: "event", field: "events",
		run: () => runPath("wuwa", "event", (e) => e.__test.EVENT_FETCHERS["wuwa"].default(WUWA_ENTRY, undefined, TZ_CN), NOW_WUWA)
	});

	const got = {};
	const textOf = (v) => (v == null ? "" : String(v));   // 没有这一侧 ⇒ 记录里根本没有这个键（按空串比）
	// ── 2026-11-18（外显名 ②：泛名让位）的**已批准差异登记** ───────────────────────────
	// 记录外显名命中泛名（`角色活动唤取`）且同一侧数组里有具体条目 ⇒ 外显改用那一条的 show。
	// 只登记字段名；新值必须**恰好** = `displayNameNextOf(旧值, 该侧数组)`（同一份产品函数）。
	// 数组与悬停**一个字没动**（下面 ③ 的数组逐条相等照旧守着）。
	const P3_GOLDEN_DISPLAY = { wuwaGacha: ["banner"] };
	// ── 2026-11-26（探头/并列条那一行显示名缩短）的**已批准差异登记** ─────────────────────
	// 用户 2026-11-26 要求缩短过长的显示名，硬约束是**不做程序截断** ⇒ 并列条那一行改用
	// **源站同一条条目事实里的结构化短名**（`池名：角色` 的冒号后半 / 角色列），`title` 仍是原文。
	// 这两侧因此在解析器里开了数据层 opt-in `extrasShowFromEntry`（默认关）。
	// 守法（两段，缺一不可）：
	//   ① 把并列条（source=hover）的 show 还原成 title 后，数组必须与 golden **逐字相同**
	//      （键序 / 顺序 / source / roles / raw 全等 —— 证明"只改了显示名"）；
	//   ② 新 show 逐条写死，且必须是**原文末尾「：」之后那段**（有源站证据的归一，不是按字数硬砍）。
	const P3_GOLDEN_EXTRA_SHOW = {
		genshinGacha: [
			["「万序衍盈」108期角色活动祈愿：「列律名虚·米提亚(雷)」", "米提亚"],
			["「众水的颂诗」108-2期角色活动祈愿：「不休独舞·芙宁娜(水)」", "芙宁娜"]
		],
		wuwaGacha: [
			["余心所向九死未悔：锁暝、灯灯、丹瑾、炽霞", "锁暝、灯灯、丹瑾、炽霞"],
			["显影于明日：洛瑟菈、灯灯、丹瑾、炽霞", "洛瑟菈、灯灯、丹瑾、炽霞"],
			["非定义光谱：琳奈、灯灯、丹瑾、炽霞", "琳奈、灯灯、丹瑾、炽霞"]
		]
	};
	const p3RestoreShow = (arr) => (arr || []).map((x) => (x.source === "hover" ? Object.assign({}, x, { show: x.title }) : x));
	// ── 2026-11-26（wuwa 活动判据失效）的**已批准差异登记** ──────────────────────────
	// 活网审计 A：源站 `tag` 口径漂移（当期 5 条活动里 4 条 tag=3），而旧实现钉死 `tag === 5`
	// ⇒ 活动侧 nomatch。修法 = 按内容特征（三组都扫 + 排除卡池/公告/商城/常驻 + 正文要有「活动时间」）
	// 挑活动（见 `src/client/30-game-kuro.js` 的 `parseWuwaRecommendEvents`）。
	// 于是**同一个 P3 夹具**（2026-11-07 快照）的活动侧由 2 条（tag=5）变成 9 条：
	//   旧 2 条：[团团勇者大乱斗]休闲活动 / [梦构匣中]区域探索活动（一条不丢，见下面的断言）；
	//   新增 7 条：[凭栏听雨之礼]限时签到活动 / [声弦涤荡] 声骸材料限时双倍活动 / [无音消除]休闲活动 /
	//            [朝月赠礼]七日签到活动 / [凝月辉途]活动说明 / [先约电台]活动说明 / [踏潮探历・玄方地界] 限时探索委托活动。
	// 差异**只发生在活动侧**：卡池的 banner / roles / bannerHover / gacha[] 与 golden 逐字相同（下面照守）。
	// 外显口径**没有变**：仍是「类别档位 → 结束最早」，只是候选从 2 条变成 9 条 ⇒ 换成结束最早的
	// [无音消除]休闲活动（11-09 03:59 结束）。
	const WUWA_EVENT_RELAXED = {
		wuwaGacha: ["event", "eventDates", "eventDatesRaw", "eventHover"],
		wuwaEvent: ["event", "eventDates", "eventDatesRaw", "eventHover"]
	};
	// 新口径下同夹具应有的 9 条活动（标题|档期），升序 = 数组顺序
	const WUWA_EVENTS_NEW = [
		"[无音消除]休闲活动|10-21 11:00 ~ 11-09 03:59",
		"[声弦涤荡] 声骸材料限时双倍活动|11-03 11:00 ~ 11-11 03:59",
		"[团团勇者大乱斗]休闲活动|09-30 04:00 ~ 11-12 03:59",
		"[梦构匣中]区域探索活动|09-30 04:00 ~ 11-12 03:59",
		"[凝月辉途]活动说明|09-30 04:00 ~ 11-12 03:59",
		"[先约电台]活动说明|09-30 04:00 ~ 11-12 03:59",
		"[朝月赠礼]七日签到活动|09-30 04:00 ~ 11-12 03:59",
		"[凭栏听雨之礼]限时签到活动|10-21 19:00 ~ 11-12 03:59",
		"[踏潮探历・玄方地界] 限时探索委托活动|10-28 11:00 ~ 11-12 03:59"
	];
	const WUWA_EVENTS_OLD = [
		"[团团勇者大乱斗]休闲活动|09-30 04:00 ~ 11-12 03:59",
		"[梦构匣中]区域探索活动|09-30 04:00 ~ 11-12 03:59"
	];
	for (const p of paths) {
		const r = await p.run();
		got[p.key] = r;
		const g = GOLDEN[p.key];
		const changed = VISIBLE.filter((f) => textOf(r.rec[f]) !== textOf(g.rec[f]));
		const displayFields = P3_GOLDEN_DISPLAY[p.key] || [];
		const relaxFields = WUWA_EVENT_RELAXED[p.key] || [];
		check(`P3 golden（${p.key}）：12 个字符串字段与改造前逐字相同（已登记的外显名泛名让位 / 活动判据放宽除外）`,
			changed.every((f) => displayFields.includes(f) || relaxFields.includes(f)), JSON.stringify(changed));
		if (displayFields.length) {
			check(`P3 golden（${p.key}）**已批准差异**：外显名只做了泛名让位（新值 === displayNameNextOf(旧值, 数组)）`,
				displayFields.every((f) => changed.includes(f)
					&& textOf(r.rec[f]) === T.displayNameNextOf(textOf(g.rec[f]), f === "banner" ? r.rec.gacha : r.rec.events)),
				JSON.stringify(displayFields.map((f) => [f, textOf(g.rec[f]), textOf(r.rec[f])])));
		}
		const arr = r.rec[p.field] || [];
		// 被放宽的那一侧 = 活动侧（wuwaEvent 的 `events`）；wuwaGacha 的 `gacha` 不在放宽范围内
		const arrRelaxed = p.key === "wuwaEvent" && p.field === "events";
		const extraShow = P3_GOLDEN_EXTRA_SHOW[p.key] || null;
		if (extraShow) {
			// **已批准差异**（2026-11-26 显示名缩短，见上方登记）：只有并列条 show 变，其余整段逐字相同。
			check(`P3 golden（${p.key}）**已批准差异**：只改并列条 \`show\`（还原 show=title 后与 golden 逐字相同）`,
				sansTs(p3RestoreShow(arr)) === sansCategoryTagsJson(g[p.field]), sansTs(p3RestoreShow(arr)));
			const pairs = arr.filter((x) => x.source === "hover").map((x) => [x.title, x.show]);
			check(`P3 golden（${p.key}）**已批准差异**：并列条 show 逐条 = 登记值（title 仍是原文）`,
				JSON.stringify(pairs) === JSON.stringify(extraShow), JSON.stringify(pairs));
			check(`P3 golden（${p.key}）**已批准差异**：新 show 取自原文末尾「：」之后那段（清洗后仍是其中连续子串 ⇒ 不是按字数硬砍）`,
				pairs.every(([t, s]) => !!s && s !== t && t.length > s.length
					&& t.lastIndexOf("\uFF1A") >= 0 && t.indexOf(s) > t.lastIndexOf("\uFF1A")), JSON.stringify(pairs));
		} else if (!arrRelaxed) {
			check(`P3 golden（${p.key}）：\`${p.field}\` 非时间字段逐字不变（键序 / 顺序 / source / phase 全等）`,
				sansTs(arr) === sansCategoryTagsJson(g[p.field]), sansTs(arr));
		} else {
			// **已批准差异**（2026-11-26 wuwa）：活动数组由 2 条 ⇒ 9 条。三条证据：
			//   ① 旧 golden 的 2 条**一条不丢**（标题 + 档期逐字仍在）；
			//   ② 新的 9 条 == 预期清单（顺序 = 结束时间升序 → 起点升序），多出的 7 条都来自
			//      「三组里带活动时间、且不是卡池/公告/商城/常驻」的条目（判据见产品代码注释）；
			//   ③ 外显 / 外显档期 / 悬停 = 新数组的首条与反生成结果（外显口径没变，只是候选变多）。
			const pairs = arr.map((x) => `${x.title}|${x.raw}`);
			check(`P3 golden（${p.key}）**已批准差异**：旧活动条目一条不丢（2 条标题+档期逐字仍在）`,
				WUWA_EVENTS_OLD.every((x) => pairs.includes(x)), JSON.stringify(pairs));
			check(`P3 golden（${p.key}）**已批准差异**：活动数组 2 ⇒ 9 条，逐条 = 新判据的预期清单`,
				JSON.stringify(pairs) === JSON.stringify(WUWA_EVENTS_NEW), JSON.stringify(pairs));
			check(`P3 golden（${p.key}）**已批准差异**：外显 = 新数组首条（口径未变：档位 → 结束最早 → 起点最早）`,
				textOf(r.rec.event) === "[无音消除]休闲活动" && textOf(r.rec.eventDates) === "10-21 11:00 ~ 11-09 03:59",
				JSON.stringify([textOf(r.rec.event), textOf(r.rec.eventDates)]));
			check(`P3 golden（${p.key}）**已批准差异**：差异确实发生（新数组 ≠ 旧 golden 数组，不是白名单放过没变的键）`,
				sansTs(arr) !== sansCategoryTagsJson(g[p.field]));
		}
		check(`P3 golden（${p.key}）：数组非空（解析器真的直出了，而不是悄悄退回空数组）`,
			arr.length > 0 || !!p.emptyOk, String(arr.length));
		if (relaxFields.length && p.key === "wuwaGacha") {
			// 放宽只发生在一个侧面：卡池的 roles / bannerHover / gacha[] 仍与 golden 逐字相同，
			// banner 只走已登记的「泛名让位」（`角色活动唤取` ⇒ 具体池名，见 P3_GOLDEN_DISPLAY）。
			// ⚠️ 2026-11-26：gacha[] 与 golden 的比较改成**先把并列条 show 还原成 title** 再比
			// （并列条显示名是本轮已批准差异，见 P3_GOLDEN_EXTRA_SHOW）。
			check("P3 golden（wuwaGacha）**已批准差异**：卡池侧 roles / bannerHover 仍 golden 逐字、banner 只做泛名让位（放宽只在活动侧）",
				textOf(r.rec.roles) === textOf(g.rec.roles)
				&& textOf(r.rec.bannerHover) === textOf(g.rec.bannerHover)
				&& textOf(r.rec.banner) === T.displayNameNextOf(textOf(g.rec.banner), r.rec.gacha));
			check("P3 golden（wuwaGacha）**已批准差异**：卡池 `gacha[]` 还原并列条 show 后与 golden 逐字相同",
				sansTs(p3RestoreShow(r.rec.gacha || [])) === sansCategoryTagsJson(g.gacha),
				sansTs(p3RestoreShow(r.rec.gacha || [])));
		}
	}

	// ── ③ 数组与改造前的**合成结果**逐条相等（含 ts）：拿记录字符串 + 悬停文本过 oracle 再合成一遍 ──
	// **已批准差异**（2026-11-26 wuwa 活动判据放宽，见 ② 上方登记）：活动侧不再与"改造前合成结果"相等。
	// 这里不重采 oracle（它是"改造前长什么样"的存档，重采会把回归钉成现状），改为证明差异的**形状**：
	//   · 旧 oracle 的每一条（标题 + 档期）仍逐字出现在新数组里（不丢事实）；
	//   · 多出来的条目全部是活动条目（标题命中真活动清单，见上 `WUWA_EVENTS_NEW`）；
	//   · 反向证明：新旧 JSON 确实不等（口径变更真的生效，不是白名单放过没变的键）。
	const P3_EQUIV_RELAXED = new Set(["wuwaGacha:event", "wuwaEvent:event"]);
	// ── 2026-11-26（探头/并列条显示名缩短）的**已批准差异登记**（等价性侧）────────────────
	// 这两侧的**并列条**（source=hover）`show` 由原文改成角色列（title 不变，见 P3_GOLDEN_EXTRA_SHOW）。
	// 与改造前合成结果（oracle）相比 ⇒ 数组不再逐条相等。守法：
	//   ① 把并列条 show 还原成 title 后，与 oracle **逐条相等**（含 ts；证明只改显示名）；
	//   ② 新 show = 原文末尾「：」之后那段；且 oracle 里这几条确实是原样 show=title（差异真的发生了）；
	//   ③ 反向证明：不还原时两者**确实不等**（不是白名单空转）。
	const P3_EQUIV_EXTRA_SHOW = new Set(["genshinGacha:gacha", "wuwaGacha:gacha"]);
	for (const p of paths) {
		const r = got[p.key];
		const other = p.field === "gacha" ? "events" : "gacha";
		const otherSide = p.field === "gacha" ? "event" : "gacha";
		const oldArr = legacySynthArrOf(p.key, p.side);
		const oldOther = legacySynthArrOf(p.key, otherSide);
		const checkEquiv = (sideName, fieldName, nowArr, oldOracle, relaxed, showRelaxed) => {
			if (showRelaxed) {
				const norm = (arr) => sansCategoryTags(p3RestoreShow(arr));
				check(`P3 等价（${p.key}）**已批准差异**：${sideName}除并列条 show 外与改造前合成结果逐条相等（含 ts）`,
					JSON.stringify(norm(nowArr)) === JSON.stringify(norm(oldOracle)),
					JSON.stringify([norm(nowArr), norm(oldOracle)]));
				const nowHover = (nowArr || []).filter((x) => x.source === "hover");
				const oldHover = (oldOracle || []).filter((x) => x.source === "hover");
				check(`P3 等价（${p.key}）**已批准差异**：${sideName}并列条 show 取自原文「：」之后那段（oracle 是原样 show=title）`,
					nowHover.length > 0 && oldHover.length === nowHover.length
					&& nowHover.every((x) => x.show !== x.title && x.title.length > x.show.length
						&& x.title.lastIndexOf("\uFF1A") >= 0 && x.title.indexOf(x.show) > x.title.lastIndexOf("\uFF1A"))
					&& oldHover.every((x) => x.show === x.title),
					JSON.stringify([nowHover.map((x) => [x.title, x.show]), oldHover.map((x) => x.show)]));
				check(`P3 等价（${p.key}）**已批准差异**：${sideName}确实不再与改造前合成结果相等（反向证明）`,
					JSON.stringify(sansCategoryTags(nowArr)) !== JSON.stringify(sansCategoryTags(oldOracle)));
				return;
			}
			if (!relaxed) {
				check(`P3 等价（${p.key}）：${sideName}与改造前的合成结果**逐条相等**（含 startTs / endTs）`,
					JSON.stringify(sansCategoryTags(nowArr)) === JSON.stringify(sansCategoryTags(oldOracle)),
					JSON.stringify([sansCategoryTags(nowArr), oldOracle]));
				return;
			}
			const oldPairs = oldOracle.map((x) => `${x.title}|${x.raw}`);
			const newPairs = (nowArr || []).map((x) => `${x.title}|${x.raw}`);
			check(`P3 等价（${p.key}）**已批准差异**：${sideName}旧 oracle 条目一条不丢（标题 + 档期逐字仍在）`,
				oldPairs.every((x) => newPairs.includes(x)), JSON.stringify(newPairs));
			check(`P3 等价（${p.key}）**已批准差异**：${sideName}多出的条目全部来自"活动判据放宽"清单`,
				newPairs.every((x) => oldPairs.includes(x) || WUWA_EVENTS_NEW.includes(x)), JSON.stringify(newPairs));
			check(`P3 等价（${p.key}）**已批准差异**：${sideName}确实不再与改造前合成结果相等（反向证明）`,
				JSON.stringify(sansCategoryTags(nowArr)) !== JSON.stringify(sansCategoryTags(oldOracle)));
		};
		checkEquiv(`\`${p.field}\` `, p.field, r.rec[p.field], oldArr,
			P3_EQUIV_RELAXED.has(p.key + ":" + p.side), P3_EQUIV_EXTRA_SHOW.has(p.key + ":" + p.side));
		checkEquiv(`另一侧（${other}）`, other, r.rec[other], oldOther,
			P3_EQUIV_RELAXED.has(p.key + ":" + otherSide), P3_EQUIV_EXTRA_SHOW.has(p.key + ":" + otherSide));
	}

	// ── ④ 同源：悬停文本 = 同一份条目事实的**生成结果**（不是另外手拼的）──────────
	for (const p of paths) {
		const r = got[p.key];
		const items = (p.kind === "gacha" ? r.payload.gachaHoverItems : r.payload.eventHoverItems) || [];
		const regen = T.hoverTextFromItems(items, p.kind, TZ_CN);
		const hover = p.kind === "gacha" ? r.payload.bannerHover : r.payload.eventHover;
		// 鸣潮卡池悬停的首行是"卡池类型"（不是任何一口池）⇒ 由 `banner` 补；其余 5 条路径都是纯生成结果
		const expected = p.key === "wuwaGacha"
			? (regen ? `${r.payload.banner}\n${regen}` : "")
			: regen;
		check(`P3 同源（${p.key}）：悬停 == hoverTextFromItems(条目事实) 逐字相等`,
			expected === hover, JSON.stringify([expected, hover]));
		check(`P3 同源（${p.key}）：条目事实非空、且每条都带 startTs/endTs/raw 三种事实`,
			items.length > 0 && items.every((x) => "startTs" in x && "endTs" in x && "raw" in x), JSON.stringify(items.length));
	}

	// ── ⑤ 通道不外泄：条目事实不进记录、不落盘 ───────────────────────────────
	for (const p of paths) {
		const r = got[p.key];
		check(`P3 通道（${p.key}）：记录里没有 \`gachaHoverItems\` / \`eventHoverItems\`（只是解析器→数据层的一跳）`,
			!("gachaHoverItems" in r.rec) && !("eventHoverItems" in r.rec), JSON.stringify(Object.keys(r.rec)));
	}

	// ── ⑥ 悬停档期：**原文 vs 格式化**（2026-11-09 用户口径，只有两分支）──────────────
	// 用户原话："只有两种情况：raw 能完整解析成两端绝对时刻 ⇒ 格式化；否则 ⇒ 原文"。
	// 判据 = 产品里**唯一**那份词表 `HOVER_RELATIVE_WINDOW_RE`（/ `hoverRawIsRelative`），这里不另写一份。
	section("P3f 悬停档期：raw 含相对表述 ⇒ 原文；否则 ⇒ 格式化（两分支，唯一词表）");
	{
		const S = Date.UTC(2026, 8, 28, 2, 0);          // 2026-09-28 10:00 +08（星铁「4.6版本更新后」锚点）
		const E = Date.UTC(2026, 10, 10, 7, 0);         // 2026-11-10 15:00 +08
		const ABS = "11-04 06:00 ~ 11-24 17:59";         // 原神那类两端绝对时刻的格式化输出
		// ① raw 相对（起点是限定词）⇒ **原文整句**，即使两端 ts 都能格式化（星铁那条就是这种）
		check("悬停档期 ①：raw 含「版本更新后」+ 两端 ts 都有 ⇒ 返回 raw（原文，不格式化）",
			T.hoverWindowTextOf({ startTs: S, endTs: E, raw: "2026/09/28 4.6版本更新后 - 2026/11/10 15:00" }, TZ_CN)
				=== "2026/09/28 4.6版本更新后 - 2026/11/10 15:00",
			T.hoverWindowTextOf({ startTs: S, endTs: E, raw: "2026/09/28 4.6版本更新后 - 2026/11/10 15:00" }, TZ_CN));
		// ② raw 两端绝对时刻 ⇒ 现状：格式化（FGO / 物华弥新 / 原神 这一类的正确行为）
		check("悬停档期 ②：raw 两端都是绝对时刻 + 两端 ts ⇒ 格式化（raw 不被原样印出）",
			T.hoverWindowTextOf({ startTs: Date.UTC(2026, 10, 3, 22, 0), endTs: Date.UTC(2026, 10, 24, 9, 59), raw: ABS }, TZ_CN) === ABS,
			T.hoverWindowTextOf({ startTs: Date.UTC(2026, 10, 3, 22, 0), endTs: Date.UTC(2026, 10, 24, 9, 59), raw: ABS }, TZ_CN));
		// ③ raw 缺失、两端 ts 都有 ⇒ 照样格式化（源站没给原文时不能没档期）
		check("悬停档期 ③：raw 缺失 + 两端 ts ⇒ 格式化",
			T.hoverWindowTextOf({ startTs: Date.UTC(2026, 10, 3, 22, 0), endTs: Date.UTC(2026, 10, 24, 9, 59), raw: "" }, TZ_CN) === ABS,
			T.hoverWindowTextOf({ startTs: Date.UTC(2026, 10, 3, 22, 0), endTs: Date.UTC(2026, 10, 24, 9, 59), raw: "" }, TZ_CN));
		// ④ ts 缺失 ⇒ 退回 raw（没有任何时刻可格式化）；连 raw 都没有 ⇒ 空串
		check("悬停档期 ④：ts 缺失（起点未知）⇒ 退回 raw；raw 也没有 ⇒ 空串",
			T.hoverWindowTextOf({ startTs: null, endTs: null, raw: "4.7版本更新后 ~ 12-22 15:00" }, TZ_CN) === "4.7版本更新后 ~ 12-22 15:00"
			&& T.hoverWindowTextOf({ startTs: null, endTs: null, raw: "" }, TZ_CN) === "",
			JSON.stringify([
				T.hoverWindowTextOf({ startTs: null, endTs: null, raw: "4.7版本更新后 ~ 12-22 15:00" }, TZ_CN),
				T.hoverWindowTextOf({ startTs: null, endTs: null, raw: "" }, TZ_CN)
			]));
		// ⑤ 词表只有一份：仓库现有相对写法都命中同一条正则；绝对时刻的写法不会被误判
		check("悬停档期 ⑤：现有相对写法全部命中唯一词表（新增写法只改 HOVER_RELATIVE_WINDOW_RE 那一处）",
			["版本更新后", "版本结束", "更新维护后", "维护更新后", "维护结束后", "维护完成后", "维护后", "更新结束后", "更新完成后", "更新后", "开服后", "即日起"]
				.every((w) => T.HOVER_RELATIVE_WINDOW_RE.test(`2026/09/28 ${w} ~ 2026/11/10 15:00`) && T.hoverRawIsRelative(`2026/09/28 ${w} ~ 2026/11/10 15:00`)),
			JSON.stringify(["版本更新后", "开服后", "维护后"].map((w) => T.HOVER_RELATIVE_WINDOW_RE.test(w))));
		check("悬停档期 ⑤：绝对时刻写法不被误判（FGO / 物华弥新 / 原神 三款的 raw 形态）",
			!T.hoverRawIsRelative(ABS)
			&& !T.hoverRawIsRelative("2026年9月22日(周二) 19:00 ~ 2026年10月6日(周二) 13:59")
			&& !T.hoverRawIsRelative("2026年09月30日 10:00 ~ 10月22日 09:59")
			&& !T.hoverRawIsRelative("2026年9月29日10:00 - 2026年11月3日23:59"));

		// ⑥ 同窗口折叠那一行也走同一份两分支（战双卡池 3 池同窗口，原文含「版本更新后」）
		check("悬停档期 ⑥（同窗口折叠）：窗口全同时末尾那一行也按两分支渲染（相对表述 ⇒ 原文）",
			T.hoverTextFromItems([
				{ title: "甲", startTs: S, endTs: E, raw: "2026年9月24日版本更新后 - 2026年11月5日05:00" },
				{ title: "乙", startTs: S, endTs: E, raw: "2026年9月24日版本更新后 - 2026年11月5日05:00" },
				{ title: "丙", startTs: S, endTs: E, raw: "2026年9月24日版本更新后 - 2026年11月5日05:00" }
			], "gacha", TZ_CN) === "甲\n乙\n丙\n2026年9月24日版本更新后 - 2026年11月5日05:00",
			JSON.stringify(T.hoverTextFromItems([
				{ title: "甲", startTs: S, endTs: E, raw: "2026年9月24日版本更新后 - 2026年11月5日05:00" },
				{ title: "乙", startTs: S, endTs: E, raw: "2026年9月24日版本更新后 - 2026年11月5日05:00" },
				{ title: "丙", startTs: S, endTs: E, raw: "2026年9月24日版本更新后 - 2026年11月5日05:00" }
			], "gacha", TZ_CN)));

		// ⑦ 反向证明（原神，真夹具）：raw 两端绝对 ⇒ 悬停**逐字不变**（golden 字面量 + 不触发原文分支）
		for (const [key, field] of [["genshinGacha", "bannerHover"], ["genshinEvent", "eventHover"]]) {
			const actual = textOf(got[key].rec[field]);
			check(`悬停逐字不变（${key}）：raw 两端绝对时刻 ⇒ 仍格式化，不触发原文分支`,
				actual === textOf(GOLDEN[key].rec[field]) && !T.hoverRawIsRelative(actual),
				JSON.stringify([actual, GOLDEN[key].rec[field]]));
		}
	}

	await runP3b();
}

// ══════════════════════════════════════════════════════════════════════════════
// P3b（2026-11-07）：**其余 25 款**逐个切"解析器直出数组 + 悬停由条目反生成"
//
// 与 P3a 的差别只在**覆盖面**（P3a 6 条路径 → 本段按批次追加，最终 25 款两侧全覆盖）：
//   ① 每款一条路径 = 真实夹具 + 固定 now 跑一次"抓取器 → mergeEntryRecord"（URL 走 `test/map.json`，
//      个别没进 map 的夹具用 `urlsOf(src)` 就地补）；
//   ② golden = **改造前（HEAD）跑同一批夹具**的 12 个字符串字段 + 数组（非时间字段逐字）；
//      文件 `test/fixtures/p3b-golden.json`，用 `node test/cases-p3.mjs --capture-p3b` 采集
//      （**只补缺**，不覆盖已有条目 —— 否则"改完再采集"会把回归钉成现状，等于没有 golden）；
//   ③ 数组**逐条相等（含 startTs / endTs）**：把解析器给的数组摘掉，让改造前的合成器照同一份
//      字符串字段再合成一次，两者必须逐字相同（UTC / +08 都成立）；
//   ④ 悬停 == hoverTextFromItems(解析器给的条目事实) 逐字相等 ⇒ 悬停确实是**产物**。
//      只对 `switched: true` 的路径断言（未切的款仍走改造前的手拼路径，那是剩余工作，不是回归）；
//      `P3B_SWITCHED_EXPECT` 让"切了没登记 / 登记了没切"都会红。
//
// ⚠️ 为什么 golden 存文件而不是写字面量：25 款 × 两侧 = 40+ 条路径，每条 12 个字符串 + 整段数组，
//    手抄必然抄错；采集脚本本身把"取自 HEAD"这件事固化成一条命令（见上面 ②）。
const P3B_GOLDEN_FILE = path.join(FIXTURES_DIR, "p3b-golden.json");
const CAPTURE_P3B = process.argv.includes("--capture-p3b");

// 夹具目录 → map.json 形状的覆盖表（每项 "<dir>/response.txt"）
const p3bFixtureMapOf = (overrides) => {
	const m = {};
	for (const [url, dir] of Object.entries(overrides || {})) m[url] = dir + "/response.txt";
	return m;
};

// 备选源列表 → 该抓取器键对应的 url。⚠️ **按 key 查**，不按下标：
// 2026-11-11 起战双的 `eventAltSources[0]` 是活动日历，而 golden 钉的是「版本更新公告」那份夹具。
const altUrlOf = (list, fetcher) => {
	const hit = (Array.isArray(list) ? list : []).find((a) => a && a.fetcher === fetcher);
	if (!hit) throw new Error("altUrlOf: 备选源里没有 " + fetcher);
	return hit.url;
};

// ── P3b 路径表（**每款每侧一条**；新增批次只往这里加）──────────────────────────
// `call(t, src)` 收 `engine.__test` 与来源声明（用它自己的 url / eventUrl / tz）；
// `urlsOf(src)` 就地补 map 覆盖（个别夹具没进 map.json）；
// `switched: true` = 该路径已改成"解析器直出数组 + 悬停由条目反生成"。
const P3B_SWITCHED_EXPECT = 48;   // 已切路径数（每批提交时 +N，最终 = P3B_PATHS.length）
const P3B_PATHS = [
	// ── 第 1 批：星铁（bwiki 备选）/ 绝区零（官方公告）/ 崩坏3（米游社备选）/ 米游社卡池 ──
	{
		// ⚠️ 2026-11-09：星铁卡池默认源换成官方公告 CMS，bwiki「历史跃迁」降为备选
		// （`altSources[0]`，抓取器键 `hsr-bwiki`）。这条 golden 钉的是**同一份 bwiki 夹具**的
		// 解析结果，所以改走备选源地址 + 备选抓取器；产物（12 个字符串字段 / 数组 / 悬停）逐字不变。
		// `approvedChange`：同一天"起点未知 ≠ 已开始"让这一侧的**外显与角色**有意变了（见下面分支）。
		key: "hsrGacha", switched: true, id: "hsr", side: "gacha", field: "gacha", now: Date.parse("2026-11-07T00:00:00.000Z"),
		approvedChange: "open-start-not-live",
		urlsOf: (s) => ({ [(s.altSources || [])[0].url]: "p4-hsr-bwiki-warp-1107" }),
		call: (t, s) => t.GACHA_FETCHERS["hsr-bwiki"]((s.altSources || [])[0].url, undefined, s.tz)
	},
	{
		// ⚠️ 2026-12-26（用户拍板）：活动侧抓取器会**额外**去官方 CMS 列表取「版本 → 更新日期」给
		//    「X.Y版本更新后」的起点补齐。这条 golden 钉的是「起点未知」时的产物（数组 == 改造前合成结果），
		//    所以这里**故意不供给 CMS**：把它映射到一个不存在的夹具 ⇒ 代理 404 ⇒ 辅助源降级为空表、起点照旧留空。
		//    补齐后的新口径由 cases-hsr-official.mjs 的 ⑦ 钉住（那边供给 `p4-hsr-cms-1126`）。
		key: "hsrEvent", switched: true, id: "hsr", side: "event", field: "events", now: Date.parse("2026-11-07T00:00:00.000Z"),
		urlsOf: (s) => ({ [s.eventUrl]: "p4-hsr-bwiki-events-1107", [T.parsers.hsr.HSR_CMS_LIST_URL]: "p3b-hsr-cms-absent" }),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		key: "zzzGacha", switched: true, id: "zzz", side: "gacha", field: "gacha", now: Date.parse("2026-10-25T12:00:00+08:00"),
		urlsOf: (s) => ({ [s.url]: "p4-zzz-freq-official" }),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "zzzEvent", switched: true, id: "zzz", side: "event", field: "events", now: Date.parse("2026-10-25T12:00:00+08:00"),
		urlsOf: (s) => ({ [s.eventUrl]: "p4-zzz-freq-official" }),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		// 米游社卡池（`ns_miyoushe_gachaMiyoushe`）是 4 个 gids 共用的**一个**生产者，
		// 这里用星铁的夹具（`p4-hsr-news` 有可解析的当期池；bh3 的补给公告正文无日期 ⇒ 恒 null，
		// 拿它当"直出非空"的样本会永远测不到）。米游社的 URL 已在 map.json 里。
		key: "hsrGachaMiyoushe", switched: true, id: "hsr", side: "gacha", field: "gacha", now: Date.parse("2026-10-02T14:37:00.000Z"),
		call: (t) => t.GACHA_FETCHERS["hsr-miyoushe"]("https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=6&type=1&page_size=20", undefined, TZ_CN)
	},
	{
		key: "bh3EventMiyoushe", switched: true, id: "bh3", side: "event", field: "events", now: Date.parse("2026-10-02T14:37:00.000Z"),
		call: (t) => t.EVENT_FETCHERS["bh3"]["bh3-miyoushe"].default("https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=1&type=2&page_size=20", undefined, TZ_CN)
	},

	// ── 第 2 批：bwiki 族 —— 物华弥新 / 战双帕弥什 / 卡厄斯梦境 / 雪松 ──
	// 备选源地址**按抓取器键查**（不要按下标）：2026-11-11 起战双的 `eventAltSources[0]` 是活动日历，
	// 而这两条 golden 钉的是「版本更新公告」那份夹具（抓取器键 `zspms-bwiki-notice`）。
	{
		key: "whmxGacha", switched: true, id: "wuhuamixin", side: "gacha", field: "gacha", now: Date.parse("2026-10-02T00:00:00.000Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "whmxEvent", switched: true, id: "wuhuamixin", side: "event", field: "events", now: Date.parse("2026-10-02T00:00:00.000Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		// ⚠️ 2026-11-10：战双卡池默认源换成 bwiki `Test4/活动旗帜`（结构化当期池，更新更快）。
		// 这条 golden 钉的是**同一份版本更新公告夹具**的解析结果（ask 索引 + 公告正文），
		// 所以改走备选源地址 + 备选抓取器（`zspms-bwiki-notice`）；产物逐字不变。
		// 新默认源（活动旗帜）的逐字断言见 `cases-p8.mjs` P8-6。
		key: "zspmsGacha", switched: true, id: "zspms", side: "gacha", field: "gacha", now: Date.parse("2026-09-25T00:00:00.000Z"),
		call: (t, s) => t.GACHA_FETCHERS["zspms-bwiki-notice"](altUrlOf(s.altSources, "zspms-bwiki-notice"), undefined, s.tz)
	},
	{
		// ⚠️ 2026-11-11：战双活动默认源换成**官方 CDN**「版本更新公告」（2026-11-11 晚；先前是 `Test4/活动日历`）。
		// 这条 golden 钉的是**同一份版本更新公告夹具**（bwiki ask → 正文）的解析结果，
		// 所以改走备选源地址 + 备选抓取器（`zspms-bwiki-notice`）；产物逐字不变。
		// 官方 CDN（新默认源）的逐字断言见 `cases-p8.mjs` P8-8，活动日历（备选）见 P8-7。
		// ⚠️ 备选源**按抓取器键查**，不要写 `eventAltSources[0]`（2026-11-11 起第 0 项是活动日历）。
		key: "zspmsEvent", switched: true, id: "zspms", side: "event", field: "events", now: Date.parse("2026-09-25T00:00:00.000Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id]["zspms-bwiki-notice"](altUrlOf(s.eventAltSources, "zspms-bwiki-notice"), undefined, s.tz)
	},
	{
		// ⚠️ 2026-11-11：卡厄斯梦境**卡池默认源换成 TapTap 官方**（feed 列表 → 逐帖详情；bwiki
		// `Module:Gacha/data` 停更 ⇒ 此前恒 nomatch）。这条 golden 钉的是**同一份 bwiki Lua 夹具**
		// 的解析结果，所以改走备选源地址 + 备选抓取器（`czn-bwiki`）；产物逐字不变。
		// now 取最新一期档期内（2026-06-17 ~ 07-08），否则当期恒 null（cases-p8 也这么钉）。
		key: "cznGacha", switched: true, id: "czn", side: "gacha", field: "gacha", now: Date.parse("2026-06-25T00:00:00.000Z"),
		urlsOf: (s) => ({ [altUrlOf(s.altSources, "czn-bwiki")]: "p8-czn-module" }),
		call: (t, s) => t.GACHA_FETCHERS["czn-bwiki"](altUrlOf(s.altSources, "czn-bwiki"), undefined, s.tz)
	},
	{
		key: "kedrGacha", switched: true, id: "kedr", side: "gacha", field: "gacha", now: Date.parse("2026-10-02T00:00:00.000Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "kedrEvent", switched: true, id: "kedr", side: "event", field: "events", now: Date.parse("2026-10-02T00:00:00.000Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},

	// ── 第 3 批：biligame / cygames 族 —— 嘟嘟脸恶作剧 / 闪耀优俊少女国服 / 赛马娘日服 / 赛马娘国际服 ──
	{
		// ⚠️ 2026-11-11：嘟嘟脸默认源换成 **TapTap**（列表 → 详情），旧 B 站公告 API 降为备选源
		// （两侧 `ddlezj-biligame`）。这条 golden 钉的是**旧 B 站公告那份夹具**的解析结果（含 (UTC+9)
		// 后缀、`维护后` 不产出等），所以改走备选源地址 + 备选抓取器，并显式用 +540：
		// 产物（12 个字符串字段 / 数组 / 悬停）逐字不变。新源的数组/悬停由 cases-p6 的 P6-6 单独钉。
		key: "ddlezjGacha", switched: true, id: "ddlezj", side: "gacha", field: "gacha", now: Date.parse("2026-04-30T12:00:00+09:00"),
		tz: "+540",
		call: (t, s) => t.GACHA_FETCHERS["ddlezj-biligame"](altUrlOf(s.altSources, "ddlezj-biligame"))
	},
	{
		key: "ddlezjEvent", switched: true, id: "ddlezj", side: "event", field: "events", now: Date.parse("2026-04-30T12:00:00+09:00"),
		tz: "+540",
		call: (t, s) => t.EVENT_FETCHERS["ddlezj"]["ddlezj-biligame"](altUrlOf(s.eventAltSources, "ddlezj-biligame"))
	},
	{
		key: "umaCnGacha", switched: true, id: "uma-cn", side: "gacha", field: "gacha", now: Date.parse("2026-10-02T16:33:46Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "umaCnEvent", switched: true, id: "uma-cn", side: "event", field: "events", now: Date.parse("2026-10-02T16:33:46Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		key: "umaJpGacha", switched: true, id: "uma-jp", side: "gacha", field: "gacha", now: Date.parse("2026-10-02T14:36:35Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "umaJpEvent", switched: true, id: "uma-jp", side: "event", field: "events", now: Date.parse("2026-10-02T14:36:35Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		key: "umaGlobalGacha", switched: true, id: "uma-global", side: "gacha", field: "gacha", now: Date.parse("2026-10-02T14:36:56Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		// 国际服活动侧：夹具里**没有**覆盖当期的活动（官方 index 夹具 10-02 抓取，活动档期全已过期 /
		// 未上线）⇒ 载荷恒 null、数组恒空。这一条只守"没有数据时行为不变"（空数组、字符串仍为空）；
		// 该生产者的**有数据路径**由 `umaJpEvent`（同一个官方公告家族的生产者）覆盖，不是抽样。
		// ⚠️ 2026-11-14：活动默认源换成 **GameTora**（官方接口 `umamusume.com` 已整站 403），官方公告
		//    降为备选 ⇒ 这条 golden（公告版的空载荷）改走备选源 + 备选抓取器（先例：2026-11-11 的
		//    ddlezj）。GameTora 活动侧的有数据路径由 `test/cases-uma-gt.mjs` 单独钉。
		key: "umaGlobalEvent", switched: true, id: "uma-global", side: "event", field: "events", emptyOk: true, now: Date.parse("2026-10-02T14:36:56Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id]["uma-global-official"](altUrlOf(s.eventAltSources, "uma-global-official"), undefined, s.tz)
	},
	// ── 第 4 批：bandori / 世嘉 族 —— BanG Dream! / PJSK / OurNotes / OurNotes 国际服 ──
	{
		key: "bandoriGacha", switched: true, id: "bandori", side: "gacha", field: "gacha", now: Date.parse("2026-10-02T00:00:00.000Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "bandoriEvent", switched: true, id: "bandori", side: "event", field: "events", now: Date.parse("2026-10-02T00:00:00.000Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		// PJSK 默认源走 gh-proxy 前缀（map.json 里没有）→ 用备选源同款静态地址（已在 map.json 里）
		key: "pjskGacha", switched: true, id: "pjsk", side: "gacha", field: "gacha", now: Date.parse("2026-10-02T00:00:00.000Z"),
		call: (t) => t.GACHA_FETCHERS["pjsk"]("https://sekai-world.github.io/sekai-master-db-cn-diff/gachas.json", undefined, TZ_CN)
	},
	{
		key: "pjskEvent", switched: true, id: "pjsk", side: "event", field: "events", now: Date.parse("2026-10-02T00:00:00.000Z"),
		call: (t) => t.EVENT_FETCHERS["pjsk"].default("https://sekai-world.github.io/sekai-master-db-cn-diff/events.json", undefined, TZ_CN)
	},
	{
		// ⚠️ 2026-11-26（活网审计 B）：OurNotes 日服活动默认源换成 **SPICA 活动页**
		// （bushimo WP 公告 20 条全无档期 ⇒ 恒 nomatch），旧 WP 源降为备选。
		// 这条 golden 钉的是**旧 bushimo 解析器**的输出 ⇒ 改走备选源 + 备选抓取器（先例：
		// 2026-11-14 的 umaGlobalEvent 改走 `uma-global-official`）。
		// SPICA 活动侧的有数据路径由 `test/cases-batch2.mjs` 第二批②B 单独钉。
		key: "ournotesEvent", switched: true, id: "ournotes", side: "event", field: "events", now: Date.parse("2026-10-02T00:00:00.000Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id]["ournotes-bushimo"](altUrlOf(s.eventAltSources, "ournotes-bushimo"), undefined, s.tz)
	},
	{
		// OurNotes 国际服**默认未配置**（只挂备选源）→ 走备选活动抓取器；页面夹具换成"有内容"的那份
		// （map.json 里这条 URL 指向 empty 夹具，用于守"空列表 ⇒ 未公布"，这里要看有数据的一面）。
		key: "ournotesGlobalEvent", switched: true, hoverKind: "gacha", id: "ournotes-global", side: "event", field: "events", now: Date.parse("2026-10-03T00:00:00.000Z"),
		urlsOf: () => ({ "https://l11-web-api.biligames.com/game/news/page?game_base_id=118241&show_position=1&lang=zh-tw": "p9-ournotes-global-list" }),
		call: (t) => t.EVENT_FETCHERS["ournotes-global"]["ournotes-global-event"].default("https://l11-web-api.biligames.com/game/news/page?game_base_id=118241&show_position=1&lang=zh-tw", undefined, TZ_CN)
	}
,
	// ── 第 5 批：各厂自家解析 —— FGO / 少女前线2 / 女神异闻录5X / 异环 / 星塔旅人 ──
	{
		key: "fgoGacha", switched: true, id: "fgo", side: "gacha", field: "gacha", now: Date.parse("2026-08-25T00:00:00.000Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "fgoEvent", switched: true, id: "fgo", side: "event", field: "events", now: Date.parse("2026-08-25T00:00:00.000Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		key: "gf2Gacha", switched: true, id: "gf2", side: "gacha", field: "gacha", now: Date.parse("2026-08-25T00:00:00.000Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "gf2Event", switched: true, id: "gf2", side: "event", field: "events", now: Date.parse("2026-08-25T00:00:00.000Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		key: "p5xGacha", switched: true, id: "p5x", side: "gacha", field: "gacha", now: Date.parse("2026-09-25T00:00:00.000Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "p5xEvent", switched: true, id: "p5x", side: "event", field: "events", now: Date.parse("2026-09-25T00:00:00.000Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		key: "nteGacha", switched: true, id: "nte", side: "gacha", field: "gacha", now: Date.parse("2026-10-20T00:00:00.000Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "nteEvent", switched: true, id: "nte", side: "event", field: "events", now: Date.parse("2026-10-20T00:00:00.000Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		key: "stellasoraGacha", switched: true, id: "stellasora", side: "gacha", field: "gacha", now: Date.parse("2026-10-02T00:00:00.000Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "stellasoraEvent", switched: true, id: "stellasora", side: "event", field: "events", now: Date.parse("2026-10-02T00:00:00.000Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	}
,
	// ── 第 6 批：蔚蓝档案国服（日志表）+ 重返未来 1999（游戏内公告）──
	{
		key: "baCnGacha", switched: true, id: "ba-cn", side: "gacha", field: "gacha", now: Date.parse("2026-10-20T00:00:00.000Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "baCnEvent", switched: true, id: "ba-cn", side: "event", field: "events", now: Date.parse("2026-10-20T00:00:00.000Z"),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		// 重返未来 1999：默认源 = 游戏内公告接口（一条 URL 同时含卡池/活动），夹具是**本批新抓**的
		// 真响应（`p3b-r1999-notice`，2026-11-07 抓取），now = 抓取时刻。
		key: "r1999Gacha", switched: true, id: "r1999", side: "gacha", field: "gacha", now: Date.parse("2026-11-07T01:08:25.105Z"),
		urlsOf: (s) => ({ [s.url]: "p3b-r1999-notice" }),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		key: "r1999Event", switched: true, id: "r1999", side: "event", field: "events", now: Date.parse("2026-11-07T01:08:25.105Z"),
		urlsOf: (s) => ({ [s.eventUrl]: "p3b-r1999-notice" }),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	// ── 第 7 批（P3c）：最后 3 款 —— 蔚蓝档案国际服 / 蔚蓝档案日服 / 终末地 ──────────
	// 夹具全是**本批真抓**（2026-11-07T01:19:55.965Z，`p3c-*`，不进 map.json）；now = 抓取时刻。
	// GameKee 一侧的抓取器自带三条地址（目录树 + 两个 detail + CDN），所以 `urlsOf` 给的是**字面量**
	// 映射而不是 `[s.url]`：`s.url` 只是设置页展示用的页面地址，抓取器根本不读它。
	{
		key: "baGlobalGacha", switched: true, id: "ba-global", side: "gacha", field: "gacha", now: Date.parse("2026-11-07T01:19:55.965Z"),
		urlsOf: () => ({
			"https://www.gamekee.com/v1/wiki/entry?id=15": "p3c-ba-gamekee-tree",
			"https://www.gamekee.com/v1/content/detail/725935": "p3c-ba-gamekee-detail-725935",
			"https://www.gamekee.com/v1/content/detail/609133": "p3c-ba-gamekee-detail-609133",
			"https://api-cdn.gamekee.com/wiki2.0/pro/829/content/609133.json": "p3c-ba-gamekee-cdn-609133"
		}),
		call: (t) => t.GACHA_FETCHERS["ba-global"]()
	},
	{
		key: "baGlobalEvent", switched: true, id: "ba-global", side: "event", field: "events", now: Date.parse("2026-11-07T01:19:55.965Z"),
		// ⚠️ `fetchGameKeeBa` 一次返回**两侧**（卡池 + 活动），所以活动路径也会走完卡池那条 609133 链
		// （detail + CDN 两次请求）—— 这里必须把两条地址一起映射，否则会命中 map.json 里那份**裁剪过**的
		// 旧 CDN 夹具（`ba-gamekee-pool-blocks` 是 block 数组本体、没有 `content` 外壳）。
		urlsOf: () => ({
			"https://www.gamekee.com/v1/wiki/entry?id=15": "p3c-ba-gamekee-tree",
			"https://www.gamekee.com/v1/content/detail/725935": "p3c-ba-gamekee-detail-725935",
			"https://www.gamekee.com/v1/content/detail/609133": "p3c-ba-gamekee-detail-609133",
			"https://api-cdn.gamekee.com/wiki2.0/pro/829/content/609133.json": "p3c-ba-gamekee-cdn-609133"
		}),
		call: (t) => t.EVENT_FETCHERS["ba-global"].default()
	},
	{
		// 日服卡池 = 官网新闻接口（多池同公告 ⇒ 悬停多行）
		key: "baJpGacha", switched: true, id: "ba-jp", side: "gacha", field: "gacha", now: Date.parse("2026-11-07T01:19:55.965Z"),
		urlsOf: (s) => ({ [s.url]: "p3c-ba-jp-news" }),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	},
	{
		// 2026-11-26 活网审计 B ①：日服活动**默认源改成官方公告**（精到分钟），GameKee 降为备选。
		// 这条 golden 仍是改造前（GameKee 标题口径）的存档；本路径改走官方公告，差异在下面
		// `P3B_BA_JP_EVENT_OFFICIAL` 里逐字登记（已批准差异 + 反向证明）。
		key: "baJpEvent", switched: true, id: "ba-jp", side: "event", field: "events", now: Date.parse("2026-11-07T01:19:55.965Z"),
		urlsOf: (s) => ({ [s.eventUrl]: "p3c-ba-jp-news" }),
		call: (t, s) => t.EVENT_FETCHERS["ba-jp"].default(s.eventUrl, undefined, s.tz)
	},
	{
		// 终末地卡池 = canmoe：页面 HTML → BannerCalendar 的 chunk → 期次数组。抓取器**倒序 + 每轮 6 路并发**
		// ⇒ 夹具只放它第一轮真的抓到的那 6 份 chunk（数据 chunk 在其中，命中即早停，与真实请求数一致）。
		// ⚠️ 2026-11-26：终末地卡池**默认源**已从 Canmoe 换成 FZ Wiki 卡池页（Canmoe 排期库停在 11-05~11-25），
		//   这条路径仍钉 Canmoe 解析器本体（它现在是备选源 `endfield-canmoe`）—— golden 是改造前的存档，
		//   换默认源不该改它的逐字值。
		key: "endfieldGacha", switched: true, id: "endfield", side: "gacha", field: "gacha", now: Date.parse("2026-11-07T01:19:55.965Z"),
		urlsOf: () => ({
			"https://end.canmoe.com/zh-CN/banner-calendar": "p3c-endfield-canmoe-page",
			"https://end.canmoe.com/_next/static/chunks/07m_6mk9s-9qb.js": "p3c-endfield-canmoe-chunk-07m_6mk9s-9qb",
			"https://end.canmoe.com/_next/static/chunks/0lnuph-ewk8dj.js": "p3c-endfield-canmoe-chunk-0lnuph-ewk8dj",
			"https://end.canmoe.com/_next/static/chunks/13kxy1q0s7d.n.js": "p3c-endfield-canmoe-chunk-13kxy1q0s7d_n",
			"https://end.canmoe.com/_next/static/chunks/04~5p.89x0d79.js": "p3c-endfield-canmoe-chunk-04_5p_89x0d79",
			"https://end.canmoe.com/_next/static/chunks/0oh.dd.dcudno.js": "p3c-endfield-canmoe-chunk-0oh_dd_dcudno",
			"https://end.canmoe.com/_next/static/chunks/0g5.ugx67tnlm.js": "p3c-endfield-canmoe-chunk-0g5_ugx67tnlm"
		}),
		call: (t) => t.GACHA_FETCHERS["endfield-canmoe"]("https://end.canmoe.com/zh-CN/banner-calendar", undefined, "Asia/Shanghai")
	},
	{
		// 终末地活动 = FZ Wiki：`eventUrl` 是给人看的页面地址，抓取器由它推出 api.fz.wiki 那条 REST 地址。
		key: "endfieldEvent", switched: true, id: "endfield", side: "event", field: "events", now: Date.parse("2026-11-07T01:19:55.965Z"),
		urlsOf: () => ({
			"https://api.fz.wiki/api/v1/articles/by-title?ns=0&title=%E6%B4%BB%E5%8A%A8&withRevision=1": "p3c-endfield-fz-activity"
		}),
		call: (t, s) => t.EVENT_FETCHERS[s.id].default(s.eventUrl, undefined, s.tz)
	},
	{
		// 蔚蓝档案国服**第三条载荷路径**（P3c 普查时发现 P3b-6 漏切）：默认源的第①步是
		// 「维护更新说明」正文块（parseBaCnMaintText），它只产卡池类型 + 角色 + 活动名，**没有悬停**。
		// P3b-6 只切了 ②/③（baCnFromNoticeBlocks 的两条），于是这一条仍在靠合成器出数组 ——
		// 删兼容层前必须补上，否则走这条路径的当期（如 09-25 这期）会整个变成「无数据」。
		// 夹具 = map.json 里 ba-cn 默认源的 ba-cn-live-1021（就是这条路径的响应）；now = 09-25 当期内。
		key: "baCnMaintText", switched: true, id: "ba-cn", side: "gacha", field: "gacha", now: Date.parse("2026-09-25T00:00:00.000Z"),
		call: (t, s) => t.GACHA_FETCHERS[s.id](s.url, undefined, s.tz)
	}];

// 12 个用户可见字符串字段（与 P3a 同一份口径）
const P3B_VISIBLE = ["banner", "roles", "bannerDates", "bannerDatesRaw", "bannerHover",
	"event", "eventDates", "eventDatesRaw", "eventShow", "eventClaimDates", "eventHover", "eventHoverExtra"];
// ── 2026-11-09：悬停档期改口径（raw 含相对表述 ⇒ 原文）的**已批准差异登记** ────────────────
// golden 是"改造前（HEAD）跑同一批夹具"的存档，**不重采集**（见上面 ② 的注释：改完再采集会把
// 回归钉成现状）。这一轮只有**悬停字段**有意变化：raw 含 `版本更新后 / 维护后 / 即日起…`
// （相对表述）⇒ 悬停逐字印原文，不再由 fmtWindow 改成具体时刻（那会吃掉限定词）。
//   · 只登记字段名：其它 11 个字段、数组、以及**没列出的路径**一律逐字不变；
//   · 反向守卫：登记了却没变（或变了没登记）都会红 ⇒ 这张表不会烂掉；
//   · 逐字值由各款的集成断言钉住（星铁 cases-p4 / cases-hsr-official、无期迷途 cases-hsr-official、
//     战双/Bandori cases-b3 / cases-p8、星塔 cases-p7）。
const P3B_HOVER_RAW_CHANGED = {
	zzzGacha: ["eventHover"],            // 3.2/3.3版本更新后（同一份 zzz 频段夹具也填活动侧）
	zzzEvent: ["eventHover"],            // 3.2版本更新后
	hsrGachaMiyoushe: ["bannerHover"],   // 2026/09/28 4.6版本更新后 - …
	zspmsGacha: ["bannerHover"],         // 3 池同窗口 ⇒ 折叠那一行也走两分支（2026年9月24日版本更新后 - …）
	zspmsEvent: ["eventHover"],          // 2026年9月24日版本更新后 - …
	bandoriEvent: ["eventHover"],        // 9月29日维护后~…
	stellasoraGacha: ["bannerHover"],    // 2026/09/29 维护结束后 ~ …
	stellasoraEvent: ["eventHover"]      // 2026/09/29 维护结束后 ~ …
};
const p3bTextOf = (v) => (v == null ? "" : String(v));
// ── 2026-11-09（用户要求）：星塔旅人 活动名去掉尾部「活动说明」的**已批准差异登记** ────────────
// 源站标题是 `「联合讨伐」活动说明`，「活动说明」是公告体裁不是活动名 ⇒ 外显/悬停/数组标题只写 `「联合讨伐」`。
// 与上面「悬停相对表述」那张表同一套契约（只登记字段名 / 反向守卫 / 逐字值由 cases-p7 钉住），
// 差别只在于"变了之后必须**恰好**等于旧值去掉那个尾巴"—— 这里用 `strip` 逐字证明，不是靠人眼看。
const P3B_EVENT_NAME_TAIL = /[ \t\u00a0\u3000]*活动说明$/;
const P3B_EVENT_NAME_TRIMMED = { stellasoraEvent: true };
// 去掉尾巴（悬停是多行：逐行去，别只处理最后一行）
const p3bStripTail = (v) => p3bTextOf(v).split("\n").map((s) => s.replace(P3B_EVENT_NAME_TAIL, "").trim()).join("\n");
// 数组条目：title / show 去掉同一个尾巴，其余键原样
const p3bStripTailArr = (arr) => (arr || []).map((x) => Object.assign({}, x, {
	title: p3bTextOf(x.title).replace(P3B_EVENT_NAME_TAIL, "").trim(),
	show: p3bTextOf(x.show).replace(P3B_EVENT_NAME_TAIL, "").trim()
}));
// ── 2026-11-10（用户要求）：P5X「只有日期没有时刻」的窗口统一成 00:00 / 23:59 ──────────────
// golden / legacy oracle 都是**改造前**（04:00 / 03:59）的存档 ⇒ 不重采集，比较前按同一规则把旧值
// 换算成新口径。改造前 p5x 的所有窗口都是"只有日期" ⇒ 换算 = 起点 -4h、终点 +20h（同日 23:59）；
// 内容里已格式化的悬停/档期文本 `MM-DD 04:00 ~ MM-DD 03:59` → `MM-DD 00:00 ~ MM-DD 23:59`；
// 源站原文档期（`2026年9月24日—10月22日`）一个字不动（raw 保留原文）。
// 反向守卫：登记了就必须真的变了（下面逐字断言），没登记就不许变。
// ── 2026-11-26（用户报「ba-cn 卡池不全」连带修活动侧）：ba-cn 活动**结束时刻**改真实值 ──────
// ① 「更新限时**复刻**活动【X】」算当期活动（正则放宽）；② 结束时间不再按"维护日 +28 天"估算，
//   改用活动帖里真实的「活动持续时间：… ~ 10月08日 13:59」。
// golden（改造前存档）里 eventDates = `09-24 14:00 ~ 10-22 13:59`（+28 估算），
// 新值 = `09-24 14:00 ~ 10-08 13:59` ⇒ 只登记 `eventDates` 这一个字段，并逐字证明
// "起点没动、只是结束日换成真实值"；事件数组的 endTs 随之变化，同样在 ② 里逐字核对。
const P3B_BA_CN_REAL_EVENT_WINDOW = { baCnMaintText: true };
// ── 2026-11-26（审计 A「nte 1.5 公告 5 个活动只出 1 个」）：活动侧改逐条收集**全部在期窗口** ──
// golden（2026-10-20 时刻）那篇 10-14 维护公告里，覆盖当时的活动除了「咔滋！黄金双脆」
// (10-15 11:00 ~ 11-05 05:59) 还有「夺金大作战」(10-19 05:00 ~ 11-02 04:59) —— 旧实现单次 match
// 只取正文第一个「限时活动」⇒ 现在 record 的 `event` / `eventDates` / `eventDatesRaw` / `eventHover`
// 与数组都有意变了（数据没丢：咔滋仍在数组/悬停里，逐字由下面 ② 的专项断言给）。
// 登记两条路径：`nteEvent`（本侧数组 = events）、`nteGacha`（同一篇公告解析出的**另一侧** events）。
const P3B_NTE_MULTI_WINDOW = { nteEvent: true, nteGacha: true };
// ── 2026-11-26（活网审计 B / uma-jp）：`source="fallback"`（from_date～to_date 兜底）不再参与当期 ──
// golden（2026-10-02 14:36:35Z 那批夹具）的 `events[]` 有 3 条，其中第 3 条
// 「10月～3月対戦レースイベント」= 3483 的 **fallback** 窗口（09-30 12:00 ~ 12-31 23:59，非真实档期）
// ⇒ 新口径直接排除：数组 3 → 2 条、`eventHover` 3 → 2 行；外显（event / eventDates / eventDatesRaw）
// 与卡池侧一个字没动（外显本来就是真活动 3472）。golden 是改造前存档，**不改写**；比较时按下面的
// 专项把"被移除的恰好是那一条 fallback"逐字证出来（正向 + 反向）。真实 bug 现场（2029 窗口 / 媒体稿）
// 由 `cases-p5.mjs` P5-8 用 2026-11-26 真夹具单独钉。
const P3B_UMA_JP_FALLBACK_EXCLUDED = { umaJpEvent: true };
const P3B_UMA_JP_FALLBACK_ROW_TITLE = "10月～3月対戦レースイベント";
// 反向证明用：旧那条（原为主条 source=primary）在新数组里变成并列条（source=hover）⇒ key 重发、source 变，
// **条目事实逐字不变**（title / show / startTs / endTs / tz / raw），所以比较时只摘这 2 个框架字段。
const p3bNteRowShape = (arr) => (arr || []).map((x) => {
	const o = Object.assign({}, x);
	delete o.key;
	delete o.source;
	return o;
});
const P3B_DAY_ONLY = { p5xGacha: true, p5xEvent: true };
const P3B_DAY_MS_START = 4 * 3600e3;
const P3B_DAY_MS_END = 20 * 3600e3;
const p3bDayText = (v) => p3bTextOf(v).replace(/(\d{2}-\d{2}) 04:00 ~ (\d{2}-\d{2}) 03:59/g, "$1 00:00 ~ $2 23:59");
const p3bDayArr = (arr, tsToo = true) => (arr || []).map((x) => {
	const o = Object.assign({}, x);
	// golden 里的数组是"ts 只存类型"的形态（"number"），减小时会变成 NaN ⇒ 那种形态只换算 raw
	if (tsToo) {
		if (o.startTs != null) o.startTs -= P3B_DAY_MS_START;
		if (o.endTs != null) o.endTs += P3B_DAY_MS_END;
	}
	if (o.raw) o.raw = p3bDayText(o.raw);
	return o;
});
// ── 2026-11-09（星塔 A+B2）：挑池口径再改（**有角色优先**，全局规则）后的**已批准差异登记** ────
// 起因：上一提交把星塔挑池改成「结束最早 → 起点 → **窗口全等才**优先角色」的星塔特例；用户
//   2026-11-09 拍板 B：「在期 ⇒ 有角色优先 ⇒ 结束最早 ⇒ 起点升序 ⇒ 文档顺序」是**全局规则**。
// 10-02 夹具（角色池「沐于温情笑意中」= 艾蕾 / 秘纹池「空白的稚梦」= 睡前童话）：
//   · rec.banner **回到 golden 的原值**（「沐于温情笑意中」）—— 角色池不再被 847ms 的起点差顶掉
//     （那 847ms 是 C 项「维护结束后」锚点偏差，本任务不修）；
//   · 这一轮**新的**变化只有 `rec.roles`（"" → "艾蕾"）：解析器把被选中那口池的 UP 角色写进载荷，
//     `50-refresh.js` 的主条据此算 show ⇒ `gacha[0].show` 从池名变成「艾蕾」。
//   · title / 条目数 / key / ts / tz / source / raw 一个不变；bannerHover 的**档期脱漏**仍由
//     `P3B_HOVER_RAW_CHANGED` 登记（raw 含「维护结束后」⇒ 原文）。
// 逐字值（live 11-09 的「邂逅源初之剑」/ 11-12 的「乘光而起的星之砂」= 火垂）由 `test/cases-p7.mjs` ⑨ 钉住。
const P3B_STELLA_ROLES = {
	stellasoraGacha: { roles: "艾蕾", show: "艾蕾" }
};
// ── 2026-11-26（names-B1）: pjsk 并列条显示短名（数据层 opt-in `extrasShowFromEntry`）────────────
// 现场：PJSK 三服的探头/并列条那几行一直是源站长名（实测 pjsk-kr 最长 33 字）。
// 修法：`ns_sekai_parseSekaiGachas` 给每条 hover item 算 `show`（剥**类别**标签 + 末尾体裁词；
// 内容标签 —— 角色名 `[桐谷遥]` / 曲名 `[Little Maverick]` / 主题 `[侦探]` —— 保留），
// 并给它那一侧开 `extrasShowFromEntry` ⇒ 数组**并列条**的 `show` 从「源站原文」变成短名。
// **一个字不动**：`title` / `raw` / `startTs` / `endTs` / `key` / 条数 / 顺序 / 悬停文本
// （悬停排版只读 title/label）—— 由下面两条路径的逐条比对 + 本条登记的反向守卫共同证明。
// golden / oracle 是改造前的存档（`show === title`）⇒ 有意不同：按本表「标题 → 新 show」**逐条重建**
// 后再比，不重采集、不放宽；重建必须真的改了东西（否则白名单空转 ⇒ 红）。
const P3B_EXTRAS_SHOW = {
	pjskGacha: {
		"★4成员必出招募": "★4成员必出",
		"世界入住任务招募": "世界入住任务",
		"T恤服装特惠招募": "T恤服装特惠",
		"[1.5周年纪念]绚烂节日招募 梦幻Pick": "绚烂节日招募 梦幻Pick",
		"[1.5周年纪念]绚烂节日招募 金色热潮": "绚烂节日招募 金色热潮",
		"缤纷月卡招募": "缤纷月卡",
		"[桐谷遥]HAPPY BIRTHDAY Memories 招募": "[桐谷遥]HAPPY BIRTHDAY Memories",
		"[复刻]Grace Marriage招募": "Grace Marriage",
		"[1.5周年纪念][虚拟歌手]高级礼物招募": "[虚拟歌手]高级礼物",
		"[1.5周年纪念][Leo/need]高级礼物招募": "[Leo/need]高级礼物",
		"[1.5周年纪念][MORE MORE JUMP！]高级礼物招募": "[MORE MORE JUMP！]高级礼物",
		"[1.5周年纪念][Vivid BAD SQUAD]高级礼物招募": "[Vivid BAD SQUAD]高级礼物",
		"[1.5周年纪念][Wonderlands×Showtime]高级礼物招募": "[Wonderlands×Showtime]高级礼物",
		"[1.5周年纪念][25点，Nightcord见。]高级礼物招募": "[25点、Nightcord见。]高级礼物",
		"[1.5周年纪念]纪念自选招募": "纪念自选",
		"[1.5周年纪念]阶梯招募": "[1.5周年纪念]阶梯",
		"[1.5周年纪念]免费招募": "[1.5周年纪念]免费",
		"[邀请朋友]★4成员必出招募": "★4成员必出",
		"[新手应援]必定获得1名★4成员10连招募券招募": "必定获得1名★4成员10连招募券",
		"欢迎回来★4自选阶梯招募": "欢迎回来★4自选阶梯",
		"新手限定★4自选阶梯招募": "新手限定★4自选阶梯"
	}
};
// 只改**并列条**（source !== "primary"）且登记过标题的那几条的 `show`；其余键（含键序）原样。
// `Object.assign({}, x, {show})` 对已存在的键不改位置 ⇒ 与 `p3bSansTs` 的逐字比较口径一致。
const p3bExtrasShowArr = (arr, map) => (arr || []).map((x) => {
	if (!x || x.source === "primary" || !map[x.title]) return x;
	return Object.assign({}, x, { show: map[x.title] });
});
// ── 2026-11-18（外显名 ①：源站体裁尾巴归一）的**已批准差异登记** ───────────────────────
// `mergeEntryRecord` 只改**外显名**（`banner` / `event`），把白名单里的公告体裁尾巴剥掉
// （「…開催中！」「…现已开启」）。golden 是改造前的存档、**不重采集** ⇒ 这几个字段有意不同。
// 契约与上面两张表一致：只登记字段名 / 变了没登记 ⇒ 红 / 登记了没变 ⇒ 红 /
// 新值必须**恰好** = `stripDisplayTailOf(旧值)`（逐字证明，不靠人眼看）。
// ⚠️ 数组（`gacha` / `events`）与悬停字段**一个字没动** —— 那两处的逐字比较照旧，不登记。
const P3B_DISPLAY_NAME = {
	// ① 剥源站体裁尾巴（2026-11-18）
	umaJpEvent: ["event"],
	gf2Gacha: ["banner"],
	gf2Event: ["event"],
	// 2026-11-26（B2：「新登場」领句）：uma-cn 卡池横幅 = `养成优俊少女新登场！自定义精选 协助卡招募同时`，
	// 领句「…新登场！」是公告体裁（见 60-helpers.js ①b）⇒ 外显 = `自定义精选 协助卡招募同时`。
	// 卡池格外显本来显示角色名（roles 非空）⇒ 面板上肉眼无变化；这条只影响记录里的 `banner`。
	umaCnGacha: ["banner"],
	// ② 泛名让位（2026-11-18）：`限时招募` / `特选招募` + 主条带角色名 ⇒ 外显改用角色名。
	// 这四个路径的载荷都同时含两侧（GameKee 一次返回卡池 + 活动）⇒ 两条路径的 banner 都会变。
	baCnGacha: ["banner"],
	baCnEvent: ["banner"],
	baGlobalGacha: ["banner"],
	baGlobalEvent: ["banner"],
	// ③ 2026-11-26（用户要求缩短过长显示名）：白名单新增「推荐召唤」/「纪念活动」两个体裁尾巴。
	// fgo 卡池 banner = `「OVER THE SAME SKY-SEPTEMBER-」推荐召唤` ⇒ 外显 34 字 ⇒ 28 字；
	// 数组 title 仍是原文（下面 P3B_EXTRA_SHOW 与"只改 show"的还原法各守一遍）。
	fgoGacha: ["banner"]
};
// ── 2026-11-26（探头/并列条那一行显示名缩短）的**已批准差异登记**（P3b 侧）───────────────
// fgo 卡池的并列池那一行：`show` 由源站原文（`…推荐召唤：<角色列>`，最长 69 字）改成
// **该池角色列**（源站卡池表第 3 列，结构化给出），`title` 仍是原文。
// 守法与 P3 ② 的 `P3_GOLDEN_EXTRA_SHOW` 完全一致：还原 show=title 后必须与 golden 逐字相同 +
// 新 show 逐条写死 + 必须是原文末尾「：」之后那段（有源站证据的归一，不是按字数硬砍）。
const P3B_EXTRA_SHOW = {
	fgoGacha: [
		["唠唠叨叨新选组 THE END推荐召唤2：土方岁三、冲田总司、斋藤一、山南敬助、永仓新八", "土方岁三、冲田总司、斋藤一、山南敬助、永仓新八"],
		["唠唠叨叨新选组 THE END 近藤勇推荐召唤：藤堂平助、近藤勇", "藤堂平助、近藤勇"],
		["唠唠叨叨新选组 THE END 河上彦斋推荐召唤：河上彦斋、藤堂平助", "河上彦斋、藤堂平助"]
	]
};
const p3bRestoreShowArr = (arr) => (arr || []).map((x) => (x.source === "hover" ? Object.assign({}, x, { show: x.title }) : x));
// ── 2026-11-26（B2：探头/并列条那一行过长）的**已批准差异登记** ────────────────────────
// 同类先例：终末地卡池（上面 ③ 的 endfield 块：`title` 原文 / `show` = 该池角色名）与 FGO 日服
// （`extrasShowFromEntry` opt-in）。这里把**日服卡池的并列条 show** 从源站标题原文改成外显名同一套
// 归一后的短名（`displayNameNextOf`：剥「…も開催！」体裁尾巴 + 剥「新登場」领句）。
// 差异范围 = 只动并列条的 `show` 一列：条数 / 顺序 / key / title / raw / ts / source / 外显那条全等。
const P3B_UMA_JP_POOL_SHOW = { umaJpGacha: true };
// 把"改造前"的数组按新口径重建：**非主条**的 show 换成 `displayNameNextOf(title)`（其余字段原样）。
const p3bUmaJpPoolShowArr = (arr) => (arr || []).map((x) => {
	if (!x || x.source === "primary") return x;
	const short = T.displayNameNextOf(p3bTextOf(x.title), []);
	return short && short !== x.title ? Object.assign({}, x, { show: short }) : x;
});
// ── 2026-11-26（活网审计 B ②）：ba-global「只有日期」窗口统一 `00:00 ~ 23:59` + 补 `*DatesRaw` ──
// 现场：卡池「特选招募」`11-24 00:00 ~ 12-08 00:00`、活动同窗口，`rawEmpty: true`。
// 源站只有日期（GameKee 卡池表 `11月24日 ～ 12月8日`、活动标题 `【11/24～12/08】`）⇒ 按仓库通用约定
// （p5x / 战双 / 星塔同一口径）终点取结束日 23:59；`*DatesRaw` 写源站日期原文。
// golden 是改造前存档（`11-03 00:00 ~ 11-10 00:00` / `10-27 00:00 ~ 11-10 00:00` / raw 空）⇒ 有意不同。
// 契约与其它"已批准差异"表一致：只登记这 4 个字段名；反向守卫证明新旧确实不同、且逐字等于登记值。
const P3B_BA_GLOBAL_DAY_WINDOW = {
	baGlobalGacha: {
		bannerDates: "11-03 00:00 ~ 11-10 23:59", bannerDatesRaw: "11月03日～11月10日",
		eventDates: "10-27 00:00 ~ 11-10 23:59", eventDatesRaw: "10/27~11/10"
	},
	baGlobalEvent: {
		bannerDates: "11-03 00:00 ~ 11-10 23:59", bannerDatesRaw: "11月03日～11月10日",
		eventDates: "10-27 00:00 ~ 11-10 23:59", eventDatesRaw: "10/27~11/10"
	}
};
// ── 2026-11-26（活网审计 B ①）：ba-jp 活动默认源 GameKee → **官方公告**（精到分钟） ──────────
// golden（改造前 = GameKee 标题口径）：`event = Start Your Engines!` / `eventDates = 10-28 00:00 ~ 11-11 00:00`
// / `eventDatesRaw = ""`（字段缺失）、`banner = Start Your Engines！ ～永远的183号班～`（GameKee 一次返回两侧）。
// 新值 = 官方公告 706：`Start Your Engines！ ～183号よ永遠に！～` / `10-28 19:00 ~ 11-11 10:59`
// / raw 写官方原文 `メンテナンス後 ~ …`；`banner` 变空串是**卡池/活动解耦**的必然
//   （官方活动抓取器只产活动字段，不再夹带 GameKee 的卡池列 —— 与其余活动路径同一形状）。
const P3B_BA_JP_EVENT_OFFICIAL = {
	baJpEvent: {
		event: "Start Your Engines！ ～183号よ永遠に！～",
		eventDates: "10-28 19:00 ~ 11-11 10:59",
		eventDatesRaw: "メンテナンス後 ~ 2026年11月11日(水) 10:59"
	}
};
// golden 数组重建：把登记路径的 `raw`（ba-global）/ `title`+`show`+`raw`（ba-jp）换成新口径后再逐条比。
// 反向守卫会证明"重建后与旧值不同"，所以白名单不会空转。
const p3bBaGlobalDayArr = (arr, raw) => (arr || []).map((x) => Object.assign({}, x, { raw }));
const p3bBaJpEventOfficialArr = (arr, fix) => (arr || []).map((x) => Object.assign({}, x, { title: fix.event, show: fix.event, raw: fix.eventDatesRaw }));
// 把"改造前"的数组重建成这一轮之后该有的样子：主条**只改 roles / show**（title / raw / ts / key / source 原样）。
// 反向守卫：重建成与原值相同 ⇒ 说明这条登记已经烂掉（下面单独断言 old !== rebuilt）。
const p3bStellaRoleArr = (arr, fix) => {
	const out = (arr || []).map((x) => Object.assign({}, x));
	if (out[0]) Object.assign(out[0], { roles: [fix.show], show: fix.show });
	return out;
};
// ── 2026-11-09（用户拍板 B）：显示层挑池改「在期 ⇒ 有角色优先 ⇒ 结束最早 ⇒ 起点升序」的
//   **有意变化登记**（`81-schedule-model.js` 的 `sideViewOf`）。键 = `<P3b 路径>@<时刻标签>`，
//   值 = { before, after }：改前 = 旧通用规则（在期里结束最早 → 起点升序 → 数组序）选出的条目标题，
//   改后 = 现在 `scheduleCellOf` 真正露的那条。两个方向都守：**变了没登记 ⇒ 红；登记了没变 ⇒ 红**
//   （与 `cases-category.mjs` 的 `EXPECT_PRIMARY[].changed` 同一套契约）。
//   · 三个时刻各跑一遍（夹具时刻 / 前 2 天 / 后 3 天），覆盖「同一份数组在不同 now 下会不会换池」；
//   · 带**特化**挑池规则的款（`schedulePickOf` 的 uma 三服 / uma-cn / wuhuamixin）不经过通用分支，
//     这里显式跳过（它们的外显变化另由各自的断言钉住）。
const P3B_GACHA_PICK = {
	// czn（06-25 夹具）：记录自己的外显 = 「赛季限定…（海德玛丽）」（载荷 roles=海德玛丽，数组主条带 roles）；
	// 旧通用规则按「结束最早」选了 06-10~07-01 的常驻池（黛安娜）—— 它是**并列条**，数组条目上没有 roles。
	// 新规则「有角色优先」改回记录自己那口 ⇒ 面板与 `banner` / 悬停里那口有角色的池重新一致。
	// （三个时刻都一样：常驻池的档期整段覆盖这三个 now。）
	"cznGacha@t0": { before: "常驻主战员营救概率提升（黛安娜）：黛安娜", after: "赛季限定主战员营救概率提升（海德玛丽）" },
	"cznGacha@t-2d": { before: "常驻主战员营救概率提升（黛安娜）：黛安娜", after: "赛季限定主战员营救概率提升（海德玛丽）" },
	"cznGacha@t+3d": { before: "常驻主战员营救概率提升（黛安娜）：黛安娜", after: "赛季限定主战员营救概率提升（海德玛丽）" },
	// r1999（11-07 夹具）：同上 —— 旧规则选 10-27~11-10 的「明日之础」轮换征集（并列条、无 roles），
	// 新规则选记录自己的「果实的赤红」活动征集（主条、roles = 佩施塔（星）/气球派对（岩）/挖掘艺术（木））。
	// 另外两个时刻这口池还没开始 / 已结束 ⇒ 两侧都退化成同一口，不登记。
	"r1999Gacha@t0": { before: "「明日之础」轮换征集", after: "「果实的赤红」活动征集" }
};
const P3B_SPECIALIZED_GACHA = ["uma", "uma-jp", "uma-global", "uma-cn", "wuhuamixin"];
// 时间戳只比类型（口径 = 本机时刻，见 README_Dev「已知不等价①」）；值的相等由 ③ 单独守
// category / tags 批 1：先摘掉 `category` / `tags`（golden 是改造前的产物，没有这两个键，见文件顶部说明）
const p3bSansTs = (arr) => JSON.stringify(sansCategoryTags(arr).map((x) => {
	const o = Object.assign({}, x, {
		startTs: x.startTs == null ? "null" : typeof x.startTs,
		endTs: x.endTs == null ? "null" : typeof x.endTs
	});
	if (o.phase) o.phase = Object.assign({}, o.phase, {
		startTs: o.phase.startTs == null ? "null" : typeof o.phase.startTs,
		endTs: o.phase.endTs == null ? "null" : typeof o.phase.endTs
	});
	return o;
}));
async function runP3b() {
	const makeStore = () => { const m = new Map(); return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } }; };
	const golden = existsSync(P3B_GOLDEN_FILE) ? JSON.parse(readFileSync(P3B_GOLDEN_FILE, "utf8")) : {};
	const fresh = {};
	const results = {};
	const srcCache = {};
	for (const p of P3B_PATHS) {
		// 每个路径一份**自己的**夹具实现（map.json + 该路径的覆盖）：
		// `useFixtures()` 返回的 impl 已包好"走代理 / 直连 / 404"三种形态，覆盖只影响这一次调用。
		const src0 = srcCache[p.id] || (srcCache[p.id] = createEngine({
			transport: { async fetchRaw() { throw new Error("no"); }, async fetchViaProxy() { throw new Error("no"); } },
			storage: makeStore(), now: () => p.now
		}).__test.SOURCES.find((s) => s.id === p.id));
		if (!src0) throw new Error("P3b 找不到来源：" + p.id);
		const overrides = p3bFixtureMapOf(p.urlsOf ? p.urlsOf(src0) : null);
		const fixture = useFixtures(overrides);
		const transport = {
			async fetchRaw(url, opts) {
				const r = await fixture(url, opts);
				return { ok: r.ok, status: r.status, headers: { get: () => null }, text: () => r.text(), json: () => r.json() };
			},
			async fetchViaProxy(url, opts) {
				const o = opts || {};
				let api = "/api/gacha-calendar-proxy?url=" + encodeURIComponent(String(url));
				api += "&referer=" + encodeURIComponent(o.referer || "");
				if (o.headers) api += "&headers=" + encodeURIComponent(JSON.stringify(o.headers));
				const r = await fixture(api);
				if (!r.ok) throw new Error("proxy-http-" + r.status);
				const wrapped = JSON.parse(await r.text());
				if (wrapped.status !== 200) throw new Error("proxy-bad:" + wrapped.status);
				return wrapped.body;
			}
		};
		const engine = createEngine({ transport, storage: makeStore(), now: () => p.now, timer: { setTimeout, clearTimeout } });
		const src = engine.__test.SOURCES.find((s) => s.id === p.id) || src0;
		const payload = await p.call(engine.__test, src);
		// ⚠️ `p.tz`（可选）= 该路径**自己的**源站时区。绝大多数路径 = 条目 tz，但 2026-11-11 起
		//    嘟嘟脸默认源换成 TapTap（条目 tz = Asia/Shanghai），而这条 golden 钉的是**旧 B 站公告**
		//    （备选源 `ddlezj-biligame`，正文自标 UTC+9）⇒ 用 +540，否则数组条目的 `tz` 字段会漂。
		const rec = engine.__test.mergeEntryRecord({ data: payload || {} }, null, p.now, { id: p.id, tz: p.tz || src.tz });
		results[p.key] = { payload, rec, engine, p, src };
		const arr = rec[p.field] || [];
		fresh[p.key] = {
			rec: Object.fromEntries(P3B_VISIBLE.map((f) => [f, p3bTextOf(rec[f])])),
			array: p3bSansTs(arr)
		};
	}
	// ── 采集模式：**只补缺**（已有条目一律不动，避免"改完再采集"把回归钉成现状）──
	if (CAPTURE_P3B) {
		const added = [];
		for (const [k, v] of Object.entries(fresh)) {
			if (golden[k]) continue;
			golden[k] = v;
			added.push(k);
		}
		writeFileSync(P3B_GOLDEN_FILE, JSON.stringify(golden, null, "\t") + "\n", "utf8");
		section("P3b golden 采集（只补缺）");
		check("P3b golden 采集：本次新增条目（已有条目一字未动）", added.length > 0, JSON.stringify(added));
	}

	section("P3b ①：解析器直出 —— 12 个字符串字段与改造前逐字相同（golden，全款覆盖）");
	for (const p of P3B_PATHS) {
		const g = golden[p.key];
		const r = results[p.key];
		check(`P3b golden（${p.key}）：golden 里有这一条（覆盖到、不是抽样）`, !!g, p.key);
		if (!g) continue;
		if (P3B_NTE_MULTI_WINDOW[p.key] === true) {
			// 已批准差异（nte 多窗口，2026-11-26）：只登记 4 个**活动侧字符串字段**；卡池字段与两侧数组
			// 的逐字比较搬到 ② 的专项里（数组真的从 1 条变 2 条，不是"放过"）。
			const nteChanged = P3B_VISIBLE.filter((f) => p3bTextOf(r.rec[f]) !== p3bTextOf(g.rec[f]));
			check(`P3b golden（${p.key}）**已批准差异**：活动侧 4 个字段有意变了（event / eventDates / eventDatesRaw / eventHover）`,
				JSON.stringify(nteChanged) === JSON.stringify(["event", "eventDates", "eventDatesRaw", "eventHover"]),
				JSON.stringify(nteChanged));
			check(`P3b golden（${p.key}）**已批准差异**：golden 旧值原样保留（event = 咔滋！黄金双脆，存档"改造前显示什么"）`,
				p3bTextOf(g.rec.event) === "咔滋！黄金双脆" && p3bTextOf(r.rec.event) === "夺金大作战",
				JSON.stringify([p3bTextOf(g.rec.event), p3bTextOf(r.rec.event)]));
			continue;
		}
		if (p.approvedChange) {
			// ⚠️ 2026-11-09「起点未知 ≠ 已开始」（用户拍板）：星铁 bwiki 侧的外显/角色**有意变了** ——
			// 只有两端明确的「我身即刃」在期，`4.6/4.7版本更新后`（无日期）的三口池不再并入外显。
			// 旧 golden（p3b-golden.json）原样保留作"改造前长什么样"的存档，不再比相等；新口径逐字由
			// 这里的两条 + cases-core ④-9 + cases-hsr-official 钉住。
			const arr2 = r.rec[p.field] || [];
			check(`P3b golden（${p.key}）**已批准差异**：roles 只剩两端明确的「千冶•刃（虚无•火）」`,
				p3bTextOf(r.rec.roles) === "千冶\u2022刃（虚无\u2022火）", JSON.stringify(r.rec.roles));
			check(`P3b golden（${p.key}）**已批准差异**：数组 4 条（主行 + 3 条悬停行，其中 3 条起点未知）`,
				arr2.length === 4 && arr2.filter((x) => x.startTs == null).length === 3,
				JSON.stringify(arr2.map((x) => [x.title, x.startTs == null ? "null" : "number"])));
			check(`P3b golden（${p.key}）：旧 golden 原样保留（存档"改造前会显示什么"）`,
				p3bTextOf(g.rec.roles).indexOf("真珠") > 0, JSON.stringify(g.rec.roles));
			continue;
		}
		const changed = P3B_VISIBLE.filter((f) => p3bTextOf(r.rec[f]) !== (P3B_DAY_ONLY[p.key] === true ? p3bDayText(g.rec[f]) : p3bTextOf(g.rec[f])));
		const approved = P3B_HOVER_RAW_CHANGED[p.key] || [];
		// 活动名去尾（2026-11-09）：只放行 `event` / `eventHover` 两个字符串字段
		const trimTail = P3B_EVENT_NAME_TRIMMED[p.key] === true;
		const trimFields = trimTail ? ["event", "eventHover"] : [];
		// 星塔「有角色优先」（2026-11-09 B）：只放行 `roles` 一个字段，且必须**恰好**等于登记的角色名；
		// banner 必须回到 golden 原值（证明这一轮没有再换池，换的只是 roles 这个事实被如实写出）。
		const stellaRoles = P3B_STELLA_ROLES[p.key] || null;
		const pickFields = stellaRoles ? ["roles"] : [];
		// 外显名去体裁尾巴（2026-11-18）：只放行登记过的那几个字符串字段
		const displayFields = P3B_DISPLAY_NAME[p.key] || [];
		// ba-cn 活动真实窗口（2026-11-26）：只放行 `eventDates` 一个字段
		const baCnWin = P3B_BA_CN_REAL_EVENT_WINDOW[p.key] === true;
		const winFields = baCnWin ? ["eventDates"] : [];
		// uma-jp fallback 排除（2026-11-26）：只放行 `eventHover` 一个字段（外显 event 的差异属于上面的外显名归一）
		const umaFb = P3B_UMA_JP_FALLBACK_EXCLUDED[p.key] === true;
		const fbFields = umaFb ? ["eventHover"] : [];
		// ba-global 日粒度窗口（2026-11-26）：放行 4 个窗口/原文字段（`banner` 走上面的外显名登记）
		const baGlobalDay = P3B_BA_GLOBAL_DAY_WINDOW[p.key] || null;
		const baGlobalFields = baGlobalDay ? Object.keys(baGlobalDay) : [];
		// ba-jp 活动默认源切官方公告（2026-11-26）：放行 `banner`（解耦后为空）+ 3 个活动字段
		const baJpEv = P3B_BA_JP_EVENT_OFFICIAL[p.key] || null;
		const baJpEvFields = baJpEv ? ["banner", "bannerDates", "event", "eventDates", "eventDatesRaw"] : [];
		check(`P3b golden（${p.key}）：12 个字符串字段与改造前逐字相同（已登记的相对表述悬停 / 活动名去尾 / 外显名去体裁尾巴 / 星塔 roles / ba-cn 活动真实窗口 / ba-global 日粒度窗口 / ba-jp 官方活动源 除外）`,
			changed.every((f) => approved.includes(f) || trimFields.includes(f) || pickFields.includes(f) || displayFields.includes(f) || winFields.includes(f) || fbFields.includes(f) || baGlobalFields.includes(f) || baJpEvFields.includes(f)), JSON.stringify(changed));
		if (baGlobalDay) {
			// ⚠️ 2026-11-26（活网审计 B ②）**已批准差异**：日粒度窗口 终点 00:00 → 23:59、补 raw。
			// 逐字证明：新值 === 登记值；旧值 === golden 里那 4 个字段的旧读数；每个字段都真的变了。
			const oldWant = {
				bannerDates: "11-03 00:00 ~ 11-10 00:00", bannerDatesRaw: "",
				eventDates: "10-27 00:00 ~ 11-10 00:00", eventDatesRaw: ""
			};
			const bad = baGlobalFields.filter((f) => p3bTextOf(r.rec[f]) !== baGlobalDay[f]);
			check(`P3b golden（${p.key}）**已批准差异**：窗口终点 00:00 → 23:59、raw 补齐（新值逐字 = 登记值）`,
				bad.length === 0 && baGlobalFields.every((f) => p3bTextOf(g.rec[f]) === oldWant[f]),
				JSON.stringify([bad, baGlobalFields.map((f) => [f, p3bTextOf(g.rec[f]), p3bTextOf(r.rec[f])])]));
			check(`P3b golden（${p.key}）**已批准差异**：窗口/raw 确实变了（登记没烂，不是白名单空转）`,
				baGlobalFields.every((f) => p3bTextOf(r.rec[f]) !== p3bTextOf(g.rec[f])));
		}
		if (baJpEv) {
			// ⚠️ 2026-11-26（活网审计 B ①）**已批准差异**：活动名/档期/raw 逐字与官方原文一致；
			// `eventHover` / `eventShow` 不变（官方当期只有 1 条活动 ⇒ 悬停仍为空串）。
			check(`P3b golden（${p.key}）**已批准差异**：活动名/档期/raw 切到官方公告逐字值`,
				p3bTextOf(r.rec.event) === baJpEv.event
				&& p3bTextOf(r.rec.eventDates) === baJpEv.eventDates
				&& p3bTextOf(r.rec.eventDatesRaw) === baJpEv.eventDatesRaw,
				JSON.stringify([p3bTextOf(r.rec.event), p3bTextOf(r.rec.eventDates), p3bTextOf(r.rec.eventDatesRaw)]));
			check(`P3b golden（${p.key}）**已批准差异**：golden 旧值原样保留（GameKee 标题口径的存档）`,
				p3bTextOf(g.rec.event) === "Start Your Engines!" && p3bTextOf(g.rec.eventDates) === "10-28 00:00 ~ 11-11 00:00"
				&& p3bTextOf(g.rec.eventDatesRaw) === "");
			check(`P3b golden（${p.key}）**已批准差异**：banner / bannerDates 由 GameKee 卡池列变成空串（活动抓取器只产活动字段）`,
				p3bTextOf(g.rec.banner) === "Start Your Engines！ ～永远的183号班～" && p3bTextOf(r.rec.banner) === ""
				&& p3bTextOf(g.rec.bannerDates) === "10-28 00:00 ~ 11-11 00:00" && p3bTextOf(r.rec.bannerDates) === "",
				JSON.stringify([p3bTextOf(g.rec.banner), p3bTextOf(r.rec.banner), p3bTextOf(g.rec.bannerDates), p3bTextOf(r.rec.bannerDates)]));
		}
		if (umaFb) {
			// ⚠️ 2026-11-26（活网审计 B）**已批准差异**：fallback 行（3483）不再进悬停/数组。
			// 逐字证明：eventHover 只少了那**一行**，其余行逐字不变；event/eventDates/eventDatesRaw 不动。
			const oldLines = p3bTextOf(g.rec.eventHover).split("\n").filter(Boolean);
			const newLines = p3bTextOf(r.rec.eventHover).split("\n").filter(Boolean);
			check(`P3b golden（${p.key}）**已批准差异**：eventHover 只少了 fallback 那一行（${P3B_UMA_JP_FALLBACK_ROW_TITLE}），其余行逐字不变`,
				JSON.stringify(changed) === JSON.stringify(["event", "eventHover"])
				&& oldLines.length === newLines.length + 1
				&& oldLines.filter((l) => l.indexOf(P3B_UMA_JP_FALLBACK_ROW_TITLE) < 0).join("\n") === newLines.join("\n")
				&& oldLines.some((l) => l.indexOf(P3B_UMA_JP_FALLBACK_ROW_TITLE) >= 0),
				JSON.stringify([changed, oldLines, newLines]));
		}
		if (baCnWin) {
			// 逐字证明：起点相同，只有结束时刻从 +28 估算（10-22）换成活动帖真实值（10-08）
			const oldEv = p3bTextOf(g.rec.eventDates), newEv = p3bTextOf(r.rec.eventDates);
			check(`P3b golden（${p.key}）**已批准差异**：活动档期只有结束时刻变了（旧 +28 估算 10-22 ⇒ 活动帖真实 10-08，起点不变）`,
				changed.length === 1 && changed[0] === "eventDates"
				&& oldEv === "09-24 14:00 ~ 10-22 13:59" && newEv === "09-24 14:00 ~ 10-08 13:59",
				JSON.stringify([changed, oldEv, newEv]));
		}
		if (displayFields.length) {
			check(`P3b golden（${p.key}）**已批准差异**：外显名只做了 ①尾巴归一 / ②泛名让位（新值 === displayNameNextOf(旧值, 该侧数组)）`,
				displayFields.every((f) => changed.includes(f)
					&& p3bTextOf(r.rec[f]) === T.displayNameNextOf(p3bTextOf(g.rec[f]), f === "banner" ? r.rec.gacha : r.rec.events)
					&& p3bTextOf(r.rec[f]) !== p3bTextOf(g.rec[f])),
				JSON.stringify(displayFields.map((f) => [f, p3bTextOf(g.rec[f]), p3bTextOf(r.rec[f]),
					T.displayNameNextOf(p3bTextOf(g.rec[f]), f === "banner" ? r.rec.gacha : r.rec.events)])));
		}
		if (stellaRoles) {
			check(`P3b golden（${p.key}）**已批准差异**：roles = ${stellaRoles.roles}（挑池改「有角色优先」⇒ 选中角色池），banner 仍是 golden 原值`,
				changed.includes("roles") && !changed.includes("banner")
				&& p3bTextOf(r.rec.roles) === stellaRoles.roles && p3bTextOf(r.rec.banner) === p3bTextOf(g.rec.banner),
				JSON.stringify([changed, p3bTextOf(r.rec.roles), p3bTextOf(r.rec.banner)]));
		}
		if (P3B_DAY_ONLY[p.key] === true) {
			// 反向守卫：旧存档里确实有 `04:00` 的写法（登记没烂），新值里确实一处都不剩
			check(`P3b golden（${p.key}）**已批准差异**：纯日期窗口 04:00/03:59 → 00:00/23:59（旧值里确实有、新值里一处不剩）`,
				P3B_VISIBLE.some((f) => p3bTextOf(g.rec[f]).includes("04:00") && p3bDayText(g.rec[f]) !== p3bTextOf(g.rec[f]))
				&& P3B_VISIBLE.every((f) => !/ 04:00 ~ | 03:59$/.test(p3bTextOf(r.rec[f]))),
				JSON.stringify(P3B_VISIBLE.map((f) => [f, p3bTextOf(g.rec[f]), p3bTextOf(r.rec[f])])));
		}
		if (approved.length) {
			// 已批准差异必须**真的发生**，且是"原文分支"（用产品同一份判据，不另写词表）：
			// 新值含相对表述、旧值（格式化）不含。
			check(`P3b golden（${p.key}）：悬停 ${approved.join(" / ")} 是**已批准差异**（相对表述 ⇒ 原文）`,
				approved.every((f) => changed.includes(f)
					&& T.hoverRawIsRelative(p3bTextOf(r.rec[f])) && !T.hoverRawIsRelative(p3bTextOf(g.rec[f]))),
				JSON.stringify(approved.map((f) => [f, changed.includes(f), T.hoverRawIsRelative(p3bTextOf(r.rec[f])), T.hoverRawIsRelative(p3bTextOf(g.rec[f]))])));
		}
		if (trimTail) {
			// 逐字证明「只去掉那个尾巴」：
			//   · `event` 只有一个名字 ⇒ 新值必须**逐字**等于旧值去掉尾巴；
			//   · `eventHover` 每行是 `名字 + 3 空格 + 档期`，档期那一半另有"相对表述 ⇒ 原文"的已批准差异
			//     （上面 approved 那段守）⇒ 这里只比**名字**那一半，逐行、逐字。
			const nameLines = (v) => p3bTextOf(v).split("\n").filter(Boolean)
				.filter((l) => !/^(\d{4}-)?\d{2}-\d{2} \d{2}:\d{2} ~ /.test(l.trim()))   // 折叠式的最后一行是纯档期
				.map((l) => l.split(/\s{2,}/)[0].replace(P3B_EVENT_NAME_TAIL, "").trim());
			check(`P3b golden（${p.key}）**已批准差异**：event / eventHover 只是去掉尾部「活动说明」`,
				changed.includes("event") && changed.includes("eventHover")
				&& p3bTextOf(r.rec.event) === p3bStripTail(g.rec.event)
				&& JSON.stringify(nameLines(r.rec.eventHover)) === JSON.stringify(nameLines(g.rec.eventHover))
				&& !/活动说明/.test(p3bTextOf(r.rec.event) + "\n" + p3bTextOf(r.rec.eventHover)),
				JSON.stringify([p3bTextOf(r.rec.event), p3bTextOf(g.rec.event), nameLines(r.rec.eventHover), nameLines(g.rec.eventHover)]));
		}
		const arr = r.rec[p.field] || [];
		// 活动名去尾（2026-11-09）：golden 数组里的 title / show 带「活动说明」⇒ 去掉同一个尾巴后再比，
		// 其余键（键序 / 顺序 / source / phase）仍然**逐字**不变。
		// 星塔 roles（2026-11-09 B）：主条的 roles / show 按登记表重建后再比（title / raw / ts / key 一个不动）。
		// ⚠️ golden 里存的是**已归一 ts 的 JSON 字符串**（见顶部说明）⇒ 先反解、改造、再序列化回去。
		const gArrRaw = JSON.parse(g.array);
		let gArr = trimTail ? JSON.stringify(p3bStripTailArr(gArrRaw))
			: (stellaRoles ? JSON.stringify(p3bStellaRoleArr(gArrRaw, stellaRoles))
				: (P3B_DAY_ONLY[p.key] === true ? JSON.stringify(p3bDayArr(gArrRaw, false)) : g.array));
		// 2026-11-26 的两张登记表：数组侧的重建（ba-global 只换 raw；ba-jp 换 title/show/raw）
		if (baGlobalDay) gArr = JSON.stringify(p3bBaGlobalDayArr(gArrRaw, p.field === "gacha" ? baGlobalDay.bannerDatesRaw : baGlobalDay.eventDatesRaw));
		if (baJpEv) gArr = JSON.stringify(p3bBaJpEventOfficialArr(gArrRaw, baJpEv));
		const extraShow = P3B_EXTRA_SHOW[p.key] || null;
		const extrasShow = P3B_EXTRAS_SHOW[p.key] || null;
		if (extraShow) {
			// **已批准差异**（2026-11-26 显示名缩短，见上方 P3B_EXTRA_SHOW 登记）：只有并列条 show 变。
			check(`P3b golden（${p.key}）**已批准差异**：只改并列条 \`show\`（还原 show=title 后与 golden 逐字相同）`,
				p3bSansTs(p3bRestoreShowArr(arr)) === sansCategoryTagsJson(gArr), p3bSansTs(p3bRestoreShowArr(arr)));
			const pairs = arr.filter((x) => x.source === "hover").map((x) => [x.title, x.show]);
			check(`P3b golden（${p.key}）**已批准差异**：并列条 show 逐条 = 登记值（title 仍是原文）`,
				JSON.stringify(pairs) === JSON.stringify(extraShow), JSON.stringify(pairs));
			check(`P3b golden（${p.key}）**已批准差异**：新 show 是原文末尾「：」之后那段（不是按字数硬砍）`,
				pairs.every(([t, s]) => !!s && s !== t && t.endsWith("\uFF1A" + s)), JSON.stringify(pairs));
		} else {
		if (extrasShow) gArr = JSON.stringify(p3bExtrasShowArr(gArrRaw, extrasShow));
		if (P3B_UMA_JP_POOL_SHOW[p.key] === true) gArr = JSON.stringify(p3bUmaJpPoolShowArr(gArrRaw));
		if (umaFb) {
			// ⚠️ 2026-11-26（活网审计 B）**已批准差异**：`events[]` 3 → 2 条，移除的**恰好**是
			// fallback 那条（3483「10月～3月対戦レースイベント」）；其余两条逐字 / 逐键相同（key 序号也不变）。
			check(`P3b golden（${p.key}）**已批准差异**：\`${p.field}\` 3 → 2 条（移除的恰好是 fallback「${P3B_UMA_JP_FALLBACK_ROW_TITLE}」），其余逐条逐字相同`,
				gArrRaw.length === 3 && arr.length === 2
				&& gArrRaw[2].title === P3B_UMA_JP_FALLBACK_ROW_TITLE
				&& p3bSansTs(arr) === sansCategoryTagsJson(JSON.stringify(gArrRaw.slice(0, 2))),
				JSON.stringify([gArrRaw.map((x) => x.title), arr.map((x) => x.title)]));
		} else {
			check(`P3b golden（${p.key}）：\`${p.field}\` 非时间字段逐字不变（键序 / 顺序 / source / phase 全等）`,
				p3bSansTs(arr) === sansCategoryTagsJson(gArr), p3bSansTs(arr));
		}
		}
		if (stellaRoles) {
			// 反向守卫：登记的"重建"必须真的改了东西（否则这条白名单会烂掉、将来真变了也发现不了）
			check(`P3b golden（${p.key}）**已批准差异**：数组只是"主条写出 roles/show"（old != rebuilt，且条目数不变）`,
				JSON.stringify(gArrRaw) !== JSON.stringify(p3bStellaRoleArr(gArrRaw, stellaRoles))
				&& gArrRaw.length === arr.length, JSON.stringify([gArrRaw.length, arr.length]));
		}
		if (baGlobalDay) {
			// 反向守卫：golden 里 raw 确实全空、新数组 raw 全非空，且重建结果与旧值不同
			check(`P3b golden（${p.key}）**已批准差异**：\`${p.field}\` 主条 raw 由空串补齐为源站日期原文（登记没烂）`,
				gArrRaw.length === arr.length && gArrRaw.every((x) => x.raw === "")
				&& arr.every((x) => !!x.raw)
				&& JSON.stringify(gArrRaw) !== JSON.stringify(p3bBaGlobalDayArr(gArrRaw, p.field === "gacha" ? baGlobalDay.bannerDatesRaw : baGlobalDay.eventDatesRaw)),
				JSON.stringify([gArrRaw.map((x) => x.raw), arr.map((x) => x.raw)]));
		}
		if (P3B_UMA_JP_POOL_SHOW[p.key] === true) {
			// 反向守卫（2026-11-26 B2）：登记必须**真的**改了东西，且只改并列条 `show` 那一列：
			//   ① 重建结果 ≠ golden（白名单不是空转）；
			//   ② 逐条只差 show，且新 show 恰好 = `displayNameNextOf(原文标题)`；
			//   ③ title / raw / ts / source / 键序全等（用同一份重建后再逐条比）。
			const stripShow = (list) => (list || []).map((x) => {
				const o = Object.assign({}, x);
				delete o.show;
				return o;
			});
			const extras = gArrRaw.filter((x) => x.source !== "primary");
			check(`P3b golden（${p.key}）**已批准差异**：\`${p.field}\` 并列条 show 换成短名（重建 ≠ golden，且其余字段逐条全等）`,
				JSON.stringify(gArrRaw) !== JSON.stringify(p3bUmaJpPoolShowArr(gArrRaw))
				&& extras.length > 0
				&& JSON.stringify(stripShow(p3bUmaJpPoolShowArr(gArrRaw))) === JSON.stringify(stripShow(gArrRaw))
				&& extras.every((x) => p3bUmaJpPoolShowArr([x])[0].show === T.displayNameNextOf(p3bTextOf(x.title), [])),
				JSON.stringify([gArrRaw.map((x) => [x.title, x.show]), arr.map((x) => [x.title, x.show])]));
		}
		if (baJpEv) {
			// 反向守卫：golden 的 title/raw 是 GameKee 口径、新数组是官方口径，且逐字等于登记值
			check(`P3b golden（${p.key}）**已批准差异**：\`${p.field}\` 主条换成官方活动名/raw（旧值 GameKee 口径）`,
				gArrRaw.length === arr.length && arr.length === 1
				&& gArrRaw[0].title === "Start Your Engines!" && gArrRaw[0].raw === ""
				&& arr[0].title === baJpEv.event && arr[0].raw === baJpEv.eventDatesRaw,
				JSON.stringify([gArrRaw.map((x) => [x.title, x.raw]), arr.map((x) => [x.title, x.raw])]));
		}
		if (extrasShow) {
			// ⚠️ 2026-11-26（names-B1）**已批准差异**：并列条 `show` 由源站原文换成短名。
			// 正向：登记的每条标题在旧数组里都在、新数组里 show 逐字 = 登记值；主条 show 仍是 banner 原文。
			// 反向：重建结果必须与旧 golden 不同（白名单不许空转）；title / raw / ts / 条数 / 顺序不动。
			const badRows = Object.keys(extrasShow).filter((t) => {
				const cur = arr.filter((x) => x.title === t);
				return !gArrRaw.some((x) => x.title === t) || cur.length === 0 || cur.some((x) => x.show !== extrasShow[t]);
			});
			const primary = arr.find((x) => x.source === "primary") || null;
			check(`P3b golden（${p.key}）**已批准差异**：并列条 show 换成短名（${Object.keys(extrasShow).length} 条登记逐字命中；title 仍是源站原文）`,
				badRows.length === 0
				&& arr.filter((x) => x.source !== "primary").every((x) => !extrasShow[x.title] || (x.show === extrasShow[x.title] && x.title !== x.show)),
				JSON.stringify([badRows, arr.map((x) => [x.title, x.show])]));
			check(`P3b golden（${p.key}）**已批准差异**：主条 show / title 仍是源站原文（短名只作用于并列条）`,
				!!primary && primary.show === primary.title && primary.title === p3bTextOf(g.rec.banner),
				JSON.stringify(primary && [primary.title, primary.show, p3bTextOf(g.rec.banner)]));
			check(`P3b golden（${p.key}）**已批准差异**：重建确实改了东西、且只改 show（title/raw/ts/key/顺序 全等；条数不变）`,
				gArrRaw.length === arr.length
				&& JSON.stringify(gArrRaw) !== JSON.stringify(p3bExtrasShowArr(gArrRaw, extrasShow))
				// golden 里的 ts 是 "number" 占位（`p3bSansTs` 的产物）⇒ 重建那侧只摘 category/tags，不再归一 ts
				&& p3bSansTs(arr) === sansCategoryTagsJson(JSON.stringify(p3bExtrasShowArr(gArrRaw, extrasShow)))
				&& arr.every((x, i) => x.title === gArrRaw[i].title && x.raw === gArrRaw[i].raw && x.key === gArrRaw[i].key),
				JSON.stringify([gArrRaw.length, arr.length, arr.map((x) => x.show)]));
		}
		check(`P3b golden（${p.key}）：数组非空（解析器真的直出了，而不是悄悄退回空数组）`,
			arr.length > 0 || !!p.emptyOk, String(arr.length));
	}

	// ══════════════════════════════════════════════════════════════════════════
	// P3b ④ 显示层挑池（2026-11-09 用户拍板 B）：逐路径 × 三个时刻，把「外显会不会变」逐条登记。
	//   入口是**真** `T.sideViewOf(..., "gacha", id)`（面板那一格真正用的那个函数），
	//   改前的值由 `oldGachaPickOf` 复算同一个数组（旧通用规则），只用来做 before/after 对照。
	// ══════════════════════════════════════════════════════════════════════════
	section("P3b ④：显示层挑池改「有角色优先」—— 逐路径 × 三时刻外显变化（改前 → 改后，逐条登记）");
	{
		const DAY = 864e5;
		// 旧通用规则（改动前 `sideViewOf` 的 gacha 分支）：在期里结束最早 → 起点升序 → 数组原顺序。
		const oldGachaPickOf = (list, at) => {
			const arr = Array.isArray(list) ? list : [];
			if (!arr.length) return null;
			const live = arr.filter((x) => x && x.startTs != null && x.endTs != null && x.startTs <= at && x.endTs >= at);
			if (!live.length) return arr[0];
			const startOf = (x) => (x.startTs == null ? Infinity : x.startTs);
			return live.reduce((a, b) => (b.endTs < a.endTs || (b.endTs === a.endTs && startOf(b) < startOf(a)) ? b : a));
		};
		const MOMENTS = [
			["t0", (p) => p.now],
			["t-2d", (p) => p.now - 2 * DAY],
			["t+3d", (p) => p.now + 3 * DAY]
		];
		let dumps = 0;
		for (const p of P3B_PATHS) {
			const r = results[p.key];
			if (!r || p.field !== "gacha") continue;
			const arr = r.rec.gacha || [];
			const specialized = P3B_SPECIALIZED_GACHA.includes(p.id);
			for (const [label, atOf] of MOMENTS) {
				const at = atOf(p);
				const got = T.sideViewOf(arr, new Date(at), "gacha", p.id);
				const after = got.primary ? got.primary.title : null;
				const oldOne = specialized ? got.primary : oldGachaPickOf(arr, at);
				const before = oldOne ? oldOne.title : null;
				const regKey = p.key + "@" + label;
				const reg = P3B_GACHA_PICK[regKey];
				const changed = before !== after;
				if (process.env.P3B_DUMP && changed) console.log("PICK", regKey, JSON.stringify([before, after]));
				dumps++;
				if (specialized) {
					// 特化规则不经过通用分支 ⇒ 任何时刻都必须 before === after（通用规则改不到它们）
					check(`P3b ④ 特化款不受影响（${regKey}）：外显与其特化规则一致（${JSON.stringify(after)}）`,
						before === after, JSON.stringify([before, after]));
					continue;
				}
				if (reg) {
					check(`P3b ④ **已登记变化**（${regKey}）：改前 ${JSON.stringify(reg.before)} → 改后 ${JSON.stringify(reg.after)}`,
						changed && before === reg.before && after === reg.after, JSON.stringify([before, after]));
				} else {
					check(`P3b ④ 未登记即不许变（${regKey}）：外显仍是 ${JSON.stringify(after)}`,
						!changed, JSON.stringify([before, after]));
				}
			}
		}
		// 反向守卫：登记表里的每个键都必须真的跑到（路径改名 / 被删 ⇒ 白名单不许空转）
		const seenKeys = new Set();
		for (const p of P3B_PATHS) {
			if (p.field !== "gacha") continue;
			for (const [label] of MOMENTS) seenKeys.add(p.key + "@" + label);
		}
		const stale = Object.keys(P3B_GACHA_PICK).filter((k) => !seenKeys.has(k));
		check("P3b ④ 登记表的键都跑到了（没有过期条目）", stale.length === 0, JSON.stringify(stale));
	}
	// ── 反向断言（三款之二：FGO / 物华弥新）──────────────────────────────────────────
	// 这两款的 raw 两端本来就是绝对时刻（`2026年9月22日(周二) 19:00 ~ …` / `09-23 10:00 ~ …`）
	// ⇒ 悬停**逐字不变**（仍格式化）。用产品同一份判据证明"没触发原文分支"，不是再抄一份词表。
	for (const [key, field] of [["fgoGacha", "bannerHover"], ["fgoEvent", "eventHover"],
		["whmxGacha", "bannerHover"], ["whmxEvent", "eventHover"]]) {
		const g = golden[key], r = results[key];
		const actual = p3bTextOf(r && r.rec[field]);
		check(`悬停逐字不变（${key}）：raw 两端绝对时刻 ⇒ 仍格式化，不触发原文分支`,
			!!g && !!r && actual === p3bTextOf(g.rec[field]) && !T.hoverRawIsRelative(actual),
			JSON.stringify([actual, g && g.rec[field]]));
	}

	// ── 2026-11-26 真机回归：终末地 canmoe 换 Turbopack 构建（flight 模块引用变符号 id）──────
	// 现场：canmoe-no-chunk（页面拿到了、数据也在，但 chunk 链接从字面量变成 "$2" 这种符号 id，
	//   真实路径定义在 flight 更早的 2:"/_next/static/chunks/xxx.js" 行里）⇒ 旧逻辑一条都找不到。
	// 这里用**合成的最小 flight payload** 走完整抓取器（页面 → chunk 解析 → 期次窗口匹配），
	// 不依赖线上构建产物（构建 hash 天天变，夹具存不住）。
	{
		const NOW_EF = Date.parse("2026-11-27T12:00:00+08:00");
		const pageUrl = "https://end.canmoe.com/zh-CN/banner-calendar";
		const chunkA = "https://end.canmoe.com/_next/static/chunks/aaa111.js";
		const chunkB = "https://end.canmoe.com/_next/static/chunks/bbb222.js";
		const flight = [
			'2:"/_next/static/chunks/aaa111.js"',
			'3:"/_next/static/chunks/bbb222.js"',
			'29:I[60360,["$2","$3"],"BannerCalendar"]'
		].join("\n");
		const escaped = flight.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
		const pageHtml = '<script>self.__next_f.push([1,"' + escaped + '"])</script>';
		const chunkJs = 'f=[{id:1,title:"测试寻访",subtitle:"测试角色",version:"3.3",periodStart:"2026-11-26T12:00:00+08:00",periodEnd:"2026-12-10T06:00:00+08:00",featured:[]}];';
		const served = { [pageUrl]: pageHtml, [chunkA]: "var a=1;", [chunkB]: chunkJs };
		const impl = async (url) => {
			let target = String(url);
			if (target.startsWith("/api/gacha-calendar-proxy")) {
				try { target = new URL("http://x" + target).searchParams.get("url") || target; } catch { /* keep */ }
			}
			const body = served[target];
			if (body == null) return { ok: false, status: 404, headers: { get: () => null }, text: async () => "", json: async () => ({}) };
			if (String(url).startsWith("/api/gacha-calendar-proxy")) {
				const wrapped = JSON.stringify({ status: 200, body });
				return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => wrapped, json: async () => JSON.parse(wrapped) };
			}
			return { ok: true, status: 200, headers: { get: () => "text/html" }, text: async () => body, json: async () => JSON.parse(body) };
		};
		T.setCoreEnv({ transport: makeFetchTransport(impl), timer: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) }, now: () => NOW_EF });
		let data = null, err = null;
		try { data = await T.GACHA_FETCHERS["endfield-canmoe"](pageUrl, undefined, "Asia/Shanghai"); } catch (e) { err = e; }
		check("终末地 canmoe（Turbopack flight）：符号 id 能解出 chunk —— 旧逻辑会抛 canmoe-no-chunk", err === null, err && err.message);
		check("终末地 canmoe（Turbopack flight）：期次数组命中当期 ⇒ 外显 = 标题", !!data && data.banner === "测试寻访", JSON.stringify(data && data.banner));
		check("终末地 canmoe（Turbopack flight）：档期来自期次数组真实起止（不是估算）", !!data && data.bannerDates === "11-26 12:00 ~ 12-10 06:00", JSON.stringify(data && data.bannerDates));
	}

	// ── 2026-11-26：终末地卡池默认源 Canmoe → FZ Wiki「卡池」页（真夹具，真解析）─────────
	// 现场：Canmoe 排期库停在 11-05~11-25，页面自写「暂无卡池日历数据」；游戏 11-25 12:00 已开新池
	//   （特许寻访「锻砧、行囊与蜜糖」UP 小刻 11-25 07:00~12-23 12:00；重构寻访「致每一个飘游之愿」UP 洁尔佩塔 11-25 07:00~12-16 12:00）
	//   ⇒ 面板卡池一直挂过期旧值。FZ Wiki 的 entries 自带 schedule(+08)，一条请求拿全。
	{
		const NOW_EF_G = Date.parse("2026-11-26T12:00:00+08:00");
		const gachaUrl = "https://fz.wiki/wiki/%E5%8D%A1%E6%B1%A0";
		const apiUrl = "https://api.fz.wiki/api/v1/articles/by-title?ns=0&title=" + encodeURIComponent("卡池") + "&withRevision=1";
		const FZ_BODY = readFileSync(path.join(FIXTURES_DIR, "p3c-endfield-fzwiki-gacha-1126", "response.txt"), "utf8");
		const implOf = (nowTs) => {
			const served = { [apiUrl]: FZ_BODY };
			return async (url) => {
				let target = String(url);
				if (target.startsWith("/api/gacha-calendar-proxy")) {
					try { target = new URL("http://x" + target).searchParams.get("url") || target; } catch { /* keep */ }
				}
				const body = served[target];
				if (body == null) return { ok: false, status: 404, headers: { get: () => null }, text: async () => "", json: async () => ({}) };
				if (String(url).startsWith("/api/gacha-calendar-proxy")) {
					const wrapped = JSON.stringify({ status: 200, body });
					return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => wrapped, json: async () => JSON.parse(wrapped) };
				}
				return { ok: true, status: 200, headers: { get: () => "text/html" }, text: async () => body, json: async () => JSON.parse(body) };
			};
		};
		T.setCoreEnv({ transport: makeFetchTransport(implOf(NOW_EF_G)), timer: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) }, now: () => NOW_EF_G });
		const g = await T.GACHA_FETCHERS["endfield"](gachaUrl, undefined, "Asia/Shanghai");
		check("终末地卡池（FZ Wiki）：外显 = 当期特许寻访「锻砧、行囊与蜜糖」，档期 11-25 07:00 ~ 12-23 12:00",
			!!g && g.banner === "「锻砧、行囊与蜜糖」特许寻访" && g.bannerDates === "11-25 07:00 ~ 12-23 12:00",
			JSON.stringify([g && g.banner, g && g.bannerDates]));
		check("终末地卡池（FZ Wiki）：roles 合并当期**全部角色池**的 UP（小刻、洁尔佩塔）",
			!!g && g.roles === "小刻、洁尔佩塔", JSON.stringify(g && g.roles));
		// 数组顺序沿用仓库口径（结束时间升序）⇒ 重构池（12-16 结束）在前、特许池（12-23 结束）在后；
		//   外显另按"档位优先"挑（所以外显仍是特许寻访，见上一条）。
		check("终末地卡池（FZ Wiki）：gacha[] 两池逐条（按结束时间升序：重构 12-16 在前 / 特许 12-23 在后）",
			!!g && Array.isArray(g.gacha) && g.gacha.length === 2
			&& JSON.stringify(g.gacha.map((x) => x.title)) === JSON.stringify(["「致每一个飘游之愿」重构寻访", "「锻砧、行囊与蜜糖」特许寻访"]),
			JSON.stringify(g && g.gacha && g.gacha.map((x) => [x.title, x.raw])));
		check("终末地卡池（FZ Wiki）：反向 —— 武器/申领池（武库申领/篆玉申领等）不进卡池",
			!!g && JSON.stringify(g.gacha.map((x) => x.title)).indexOf("申领") < 0,
			JSON.stringify(g && g.gacha && g.gacha.map((x) => x.title)));
		check("终末地卡池（FZ Wiki）：反向 —— 重构池结束更早（12-16）也不抢外显（档位优先：特许寻访）",
			!!g && g.banner.indexOf("重构") < 0 && g.bannerDates === "11-25 07:00 ~ 12-23 12:00",
			JSON.stringify([g && g.banner, g && g.bannerDates]));
		// 悬停排版（仓库约定）：每个条目两行 = 池名行 + 档期行 ⇒ 两池共 4 行，且行内是**池名**不是只写类型
		const hv = String((g && g.bannerHover) || "");
		check("终末地卡池（FZ Wiki）：悬停两池各两行（池名 + 档期），行内含池名",
			hv.split("\n").length === 4
			&& /「锻砧、行囊与蜜糖」特许寻访/.test(hv) && /「致每一个飘游之愿」重构寻访/.test(hv)
			&& /11-25 07:00 ~ 12-23 12:00/.test(hv) && /11-25 07:00 ~ 12-16 12:00/.test(hv),
			JSON.stringify(hv));
		// 并列条（探头里另一口池）也显示它自己的 UP 角色名：title 原文 / show = 该池角色
		// （2026-11-26 显示名审计抓到的同类：解析器给了 show，但数据层默认写回 title）
		const extraEf = (g.gacha || []).find((x) => x.source !== "primary");
		check("终末地卡池（FZ Wiki）：并列条 title = 源站原文 / show = 该池角色名（探头那行也缩）",
			!!extraEf && extraEf.title === "「致每一个飘游之愿」重构寻访" && extraEf.show === "洁尔佩塔",
			JSON.stringify(extraEf && [extraEf.title, extraEf.show]));
		// 反向：窗口都不覆盖 now（2027-02-01）⇒ nomatch（不是伪装成"未公布"的 down，也不是复用旧值）
		T.setCoreEnv({ transport: makeFetchTransport(implOf(Date.parse("2027-02-01T00:00:00+08:00"))), timer: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) }, now: () => Date.parse("2027-02-01T00:00:00+08:00") });
		const g2 = await T.GACHA_FETCHERS["endfield"](gachaUrl, undefined, "Asia/Shanghai");
		check("终末地卡池（FZ Wiki）：同一份数据、now=2027-02-01（无覆盖）⇒ nomatch", g2 === null, JSON.stringify(g2));
		// 用例结束把夹具 transport 与 now 还原（否则 2027 的注入时钟会污染后续用例）
		useFixtures();
		T.setCoreEnv({ now: () => Date.now() });
	}

	section("P3b ②：数组与改造前**合成结果**逐条相等（含 startTs / endTs）");
	for (const p of P3B_PATHS) {
		const r = results[p.key];
		const other = p.field === "gacha" ? "events" : "gacha";
		const otherSide = p.side === "gacha" ? "event" : "gacha";
		const oldArr = P3B_DAY_ONLY[p.key] === true ? p3bDayArr(legacySynthArrOf(p.key, p.side)) : legacySynthArrOf(p.key, p.side);
		const oldOther = P3B_DAY_ONLY[p.key] === true ? p3bDayArr(legacySynthArrOf(p.key, otherSide)) : legacySynthArrOf(p.key, otherSide);
		if (P3B_UMA_JP_POOL_SHOW[p.key] === true) {
			// ⚠️ 2026-11-26（B2）**已批准差异**：并列条 `show` = 短名（登记见 ① 上方）。
			//   正向：把改造前的合成结果按**同一个产品函数**重建（非主条 show = displayNameNextOf(title)）
			//        后逐条逐键相等 ⇒ 差异只有这一列；反向：与旧值确实不等（白名单没空转）。
			const cur = r.rec[p.field] || [];
			const rebuilt = p3bUmaJpPoolShowArr(oldArr);
			check(`P3b 等价（${p.key}）**已批准差异**：改造前合成结果按「并列条 show = displayNameNextOf(title)」重建后逐条相等`,
				rebuilt.length > 0 && JSON.stringify(sansCategoryTags(cur)) === JSON.stringify(sansCategoryTags(rebuilt)),
				JSON.stringify([sansCategoryTags(cur), sansCategoryTags(rebuilt)]));
			check(`P3b 等价（${p.key}）**已批准差异**：差异确实发生（新数组 ≠ 改造前合成结果，不是白名单空转）`,
				JSON.stringify(sansCategoryTags(cur)) !== JSON.stringify(sansCategoryTags(oldArr)));
			check(`P3b 等价（${p.key}）**已批准差异**：title / raw / ts 仍逐字是改造前的值（只改 show）`,
				cur.length === oldArr.length
				&& JSON.stringify(cur.map((x) => ({ title: x.title, raw: x.raw, startTs: x.startTs, endTs: x.endTs })))
					=== JSON.stringify(oldArr.map((x) => ({ title: x.title, raw: x.raw, startTs: x.startTs, endTs: x.endTs }))),
				JSON.stringify([cur.map((x) => x.title), oldArr.map((x) => x.title)]));
			continue;
		}
		if (P3B_NTE_MULTI_WINDOW[p.key] === true) {
			// 已批准差异（nte 多窗口，2026-11-26）的**反向证明**：
			//   活动侧数组 1 → 2 条，新增的只有「夺金大作战」（源站同篇公告原文 10-19 05:00~11-02 04:59，
			//   结束比咔滋早 ⇒ 外显换它）；改造前那条「咔滋！黄金双脆」条目事实逐字仍在（除 key 位移 /
			//   source primary→hover 这两个框架字段）；另一侧（卡池）数组逐字不变。
			const evCur = ((p.key === "nteEvent" ? r.rec[p.field] : r.rec[other]) || []);
			const evOld = p.key === "nteEvent" ? oldArr : oldOther;
			const stableCur = ((p.key === "nteEvent" ? r.rec[other] : r.rec[p.field]) || []);
			const stableOld = p.key === "nteEvent" ? oldOther : oldArr;
			check(`P3b 等价（${p.key}）**已批准差异**：活动数组 1 → 2 条（新增覆盖当时的「夺金大作战」10-19 05:00 ~ 11-02 04:59）`,
				evCur.length === 2 && evOld.length === 1
				&& evCur[0].title === "夺金大作战" && evCur[0].raw === "10-19 05:00 ~ 11-02 04:59"
				&& evCur[1].title === "咔滋！黄金双脆",
				JSON.stringify([evCur.map((x) => [x.title, x.raw]), evOld.length]));
			check(`P3b 等价（${p.key}）**已批准差异**：改造前那条「咔滋！黄金双脆」条目事实逐字仍在（title/show/ts/tz/raw 全等）`,
				JSON.stringify(p3bNteRowShape([evCur[1]])) === JSON.stringify(p3bNteRowShape(evOld)),
				JSON.stringify([p3bNteRowShape([evCur[1]]), p3bNteRowShape(evOld)]));
			check(`P3b 等价（${p.key}）：另一侧（卡池）数组逐字不变（这次只改活动侧）`,
				JSON.stringify(sansCategoryTags(stableCur)) === JSON.stringify(sansCategoryTags(stableOld)),
				JSON.stringify([sansCategoryTags(stableCur), sansCategoryTags(stableOld)]));
			continue;
		}
		if (P3B_UMA_JP_FALLBACK_EXCLUDED[p.key] === true) {
			// ⚠️ 2026-11-26（活网审计 B）**已批准差异**：改造前的合成结果 3 条 → 现在 2 条，
			// 被排除的恰好是 fallback「10月～3月対戦レースイベント」。
			// 正向：前两条逐条逐键相等；反向：新旧数组确实不相等（不是白名单放过没变的键）。
			const cur = r.rec[p.field] || [];
			check(`P3b 等价（${p.key}）**已批准差异**：改造前合成 3 条 → 现在 2 条（fallback 行被排除），前两条逐条相等`,
				oldArr.length === 3 && cur.length === 2
				&& oldArr[2].title === P3B_UMA_JP_FALLBACK_ROW_TITLE
				&& JSON.stringify(sansCategoryTags(cur)) === JSON.stringify(sansCategoryTags(oldArr.slice(0, 2))),
				JSON.stringify([oldArr.map((x) => x.title), cur.map((x) => x.title)]));
			check(`P3b 等价（${p.key}）**已批准差异**：差异确实发生（新数组 ≠ 改造前合成结果，不是白名单空转）`,
				JSON.stringify(sansCategoryTags(cur)) !== JSON.stringify(sansCategoryTags(oldArr)));
			check(`P3b 等价（${p.key}）：另一侧（${other}）也不会凭空多出/少掉条目`,
				JSON.stringify(sansCategoryTags(r.rec[other])) === JSON.stringify(sansCategoryTags(oldOther)));
			continue;
		}
		if (P3B_BA_GLOBAL_DAY_WINDOW[p.key]) {
			// ⚠️ 2026-11-26（活网审计 B ②）**已批准差异**：日粒度窗口终点 00:00 → 23:59、raw 空 → 源站日期原文。
			// 逐条证明：条数 / key / title / show / roles / source / tz / startTs 一字不动，只有 `raw` 与
			// `endTs` 变；且 endTs 恰好 +23h59m（= 结束日 23:59）。另一侧数组同样只这两处变。
			const win = P3B_BA_GLOBAL_DAY_WINDOW[p.key];
			const DAY_LAST = 23 * 3600e3 + 59 * 60e3;
			const shapeNoRawEnd = (arr) => (arr || []).map((x) => {
				const o = Object.assign({}, x);
				delete o.raw;
				delete o.endTs;
				return o;
			});
			const cur = r.rec[p.field] || [];
			const expectRaw = p.field === "gacha" ? win.bannerDatesRaw : win.eventDatesRaw;
			check(`P3b 等价（${p.key}）**已批准差异**：\`${p.field}\` 条数/键序/title/show/roles/source/tz/startTs 全等，只 raw 变`,
				cur.length === oldArr.length
				&& JSON.stringify(sansCategoryTags(shapeNoRawEnd(cur))) === JSON.stringify(sansCategoryTags(shapeNoRawEnd(oldArr)))
				&& cur.every((x, i) => x.raw === expectRaw && oldArr[i].raw === ""),
				JSON.stringify([sansCategoryTags(shapeNoRawEnd(cur)), sansCategoryTags(shapeNoRawEnd(oldArr)), cur.map((x) => x.raw)]));
			check(`P3b 等价（${p.key}）**已批准差异**：\`${p.field}\` endTs 恰好 +23h59m（终点 00:00 ⇒ 23:59）`,
				cur.every((x, i) => typeof x.endTs === "number" && oldArr[i].endTs === x.endTs - DAY_LAST),
				JSON.stringify(cur.map((x, i) => [x.endTs, oldArr[i].endTs])));
			const curOther = r.rec[other] || [];
			check(`P3b 等价（${p.key}）**已批准差异**：另一侧（${other}）同样只 raw / endTs 变（窗口口径对两侧一致）`,
				curOther.length === oldOther.length
				&& JSON.stringify(sansCategoryTags(shapeNoRawEnd(curOther))) === JSON.stringify(sansCategoryTags(shapeNoRawEnd(oldOther)))
				&& curOther.every((x, i) => x.raw === (other === "gacha" ? win.bannerDatesRaw : win.eventDatesRaw)
					&& oldOther[i].raw === "" && oldOther[i].endTs === x.endTs - DAY_LAST),
				JSON.stringify([curOther.map((x) => x.raw), oldOther.map((x) => x.raw)]));
			continue;
		}
		if (P3B_BA_JP_EVENT_OFFICIAL[p.key]) {
			// ⚠️ 2026-11-26（活网审计 B ①）**已批准差异**：活动侧从 GameKee 标题口径换成官方公告口径。
			// 逐条证明：条数不变（1 条）、key / source / tz 不变；`title`/`show`/`raw` 换官方逐字值；
			// startTs 恰好 +19h（00:00 → 维护结束 19:00）、endTs 恰好 +10h59m（00:00 → 官方 10:59）。
			// 另一侧（卡池）数组由非空变空数组：官方活动抓取器只产活动字段（卡池/活动解耦）。
			const fix = P3B_BA_JP_EVENT_OFFICIAL[p.key];
			const cur = r.rec[p.field] || [];
			const curEnd = cur[0] && cur[0].endTs, oldEnd = oldArr[0] && oldArr[0].endTs;
			check(`P3b 等价（${p.key}）**已批准差异**：活动条数 / key / source / tz 不变，title/show/raw 换官方逐字值`,
				cur.length === 1 && oldArr.length === 1
				&& cur[0].key === oldArr[0].key && cur[0].source === oldArr[0].source && cur[0].tz === oldArr[0].tz
				&& cur[0].title === fix.event && cur[0].show === fix.event && cur[0].raw === fix.eventDatesRaw
				&& oldArr[0].title === "Start Your Engines!" && oldArr[0].raw === "",
				JSON.stringify([cur[0], oldArr[0]]));
			check(`P3b 等价（${p.key}）**已批准差异**：startTs +19h（00:00 ⇒ 19:00）、endTs +10h59m（00:00 ⇒ 10:59）`,
				typeof cur[0].startTs === "number" && typeof oldArr[0].startTs === "number"
				&& cur[0].startTs === oldArr[0].startTs + 19 * 3600e3
				&& typeof curEnd === "number" && curEnd === oldEnd + (10 * 3600e3 + 59 * 60e3),
				JSON.stringify([cur[0].startTs, oldArr[0].startTs, curEnd, oldEnd]));
			check(`P3b 等价（${p.key}）**已批准差异**：另一侧（${other}）数组由非空变空（活动抓取器不再夹带卡池侧）`,
				oldOther.length > 0 && (r.rec[other] || []).length === 0,
				JSON.stringify([oldOther.length, (r.rec[other] || []).length]));
			continue;
		}
		if (p.approvedChange) {
			// 已批准差异：改造前 5 条（含「沧海萃珠」并进外显角色）→ 现在 4 条（外显只有「我身即刃」）。
			check(`P3b 等价（${p.key}）**已批准差异**：改造前 5 条 → 现在 4 条（起点未知不再算在期）`,
				(r.rec[p.field] || []).length === 4 && oldArr.length === 5,
				JSON.stringify([(r.rec[p.field] || []).length, oldArr.length]));
			check(`P3b 等价（${p.key}）：另一侧也不会凭空多出条目`,
				JSON.stringify(sansCategoryTags(r.rec[other])) === JSON.stringify(sansCategoryTags(oldOther)));
			continue;
		}
		if (P3B_EXTRA_SHOW[p.key]) {
			// ⚠️ 2026-11-26（探头/并列条显示名缩短）**已批准差异**：只有并列条 `show` 变
			// （登记见 P3B_EXTRA_SHOW）。三段证据与 P3 ③ 的 `P3_EQUIV_EXTRA_SHOW` 完全一致。
			const cur = r.rec[p.field] || [];
			check(`P3b 等价（${p.key}）**已批准差异**：还原并列条 show=title 后与改造前合成结果逐条相等（含 ts）`,
				JSON.stringify(sansCategoryTags(p3bRestoreShowArr(cur))) === JSON.stringify(sansCategoryTags(oldArr)),
				JSON.stringify([sansCategoryTags(p3bRestoreShowArr(cur)), oldArr]));
			const nowHover = cur.filter((x) => x.source === "hover");
			const oldHover = (oldArr || []).filter((x) => x.source === "hover");
			check(`P3b 等价（${p.key}）**已批准差异**：并列条 show = 原文「：」之后那段（oracle 是原样 show=title）`,
				nowHover.length > 0 && oldHover.length === nowHover.length
				&& nowHover.every((x) => x.show !== x.title && x.title.endsWith("\uFF1A" + x.show))
				&& oldHover.every((x) => x.show === x.title),
				JSON.stringify([nowHover.map((x) => [x.title, x.show]), oldHover.map((x) => x.show)]));
			check(`P3b 等价（${p.key}）**已批准差异**：差异确实发生（新数组 ≠ 改造前合成结果，不是白名单空转）`,
				JSON.stringify(sansCategoryTags(cur)) !== JSON.stringify(sansCategoryTags(oldArr)));
			check(`P3b 等价（${p.key}）：另一侧也不会凭空多出条目`,
				JSON.stringify(sansCategoryTags(r.rec[other])) === JSON.stringify(sansCategoryTags(oldOther)));
			continue;
		}
		// 活动名去尾（2026-11-09）：旧合成结果里的 title/show 带「活动说明」⇒ 去掉同一个尾巴后再逐条比。
		// ⚠️ 只动 title / show 两个键，startTs / endTs / raw / source / 顺序**一个都不许变**。
		// 星塔 roles（2026-11-09 B）：主条的 roles / show 按登记表重建（只动这两个键），
		// 并由下面的反向守卫证明"重建后确实与旧值不同"（白名单不许空转）。
		const stellaFix = P3B_STELLA_ROLES[p.key] || null;
		const extrasFix = P3B_EXTRAS_SHOW[p.key] || null;
		let expectArr = P3B_EVENT_NAME_TRIMMED[p.key] === true ? p3bStripTailArr(oldArr) : oldArr;
		if (extrasFix) {
			// 2026-11-26（names-B1）**已批准差异**：并列条 show 换短名（见 P3B_EXTRAS_SHOW）。
			// 与 P3b ① 同一份重建函数 ⇒ 两条路径证的是同一件事（不各写一套判据）。
			expectArr = p3bExtrasShowArr(expectArr, extrasFix);
			check(`P3b 等价（${p.key}）**已批准差异**：改造前的合成结果重建后与旧值不同（短名如实生效）`,
				JSON.stringify(oldArr) !== JSON.stringify(expectArr) && oldArr.length === expectArr.length,
				JSON.stringify([oldArr.map((x) => x.show), expectArr.map((x) => x.show)]));
		}
		if (stellaFix) {
			expectArr = p3bStellaRoleArr(oldArr, stellaFix);
			check(`P3b 等价（${p.key}）**已批准差异**：改造前的合成结果重建后与旧值不同（roles 如实写出真的生效）`,
				JSON.stringify(oldArr) !== JSON.stringify(expectArr), JSON.stringify([oldArr, expectArr]));
		}
		check(`P3b 等价（${p.key}）：\`${p.field}\` 与改造前的合成结果逐条相等（含 ts）`,
			JSON.stringify(sansCategoryTags(r.rec[p.field])) === JSON.stringify(sansCategoryTags(expectArr)),
			JSON.stringify([sansCategoryTags(r.rec[p.field]), expectArr]));
		if (P3B_BA_CN_REAL_EVENT_WINDOW[p.key] === true) {
			// 已批准差异：另一侧（events 数组）的**结束时刻**从 +28 估算换成活动帖真实窗口；
			// 逐条证明"只有 endTs 变了"：条数 / title / show / startTs / source 全部逐字相同，
			// 且 endTs 差 = 旧值比新值晚（+28 vs 真实 14 天）。
			const cur = (r.rec[other] || []).map((x) => Object.assign({}, x, { endTs: "number" }));
			const oldO = (oldOther || []).map((x) => Object.assign({}, x, { endTs: "number" }));
			const curEnd = (r.rec[other] || [])[0] && r.rec[other][0].endTs;
			const oldEnd = (oldOther || [])[0] && oldOther[0].endTs;
			check(`P3b 等价（${p.key}）**已批准差异**：另一侧（${other}）只有 endTs 变（+28 估算 ⇒ 活动帖真实窗口），其余逐字相同`,
				JSON.stringify(sansCategoryTags(cur)) === JSON.stringify(sansCategoryTags(oldO))
				&& typeof curEnd === "number" && typeof oldEnd === "number" && curEnd < oldEnd
				&& (r.rec[other] || []).length === (oldOther || []).length,
				JSON.stringify([sansCategoryTags(cur), sansCategoryTags(oldO), curEnd, oldEnd]));
			continue;
		}
		check(`P3b 等价（${p.key}）：另一侧也不会凭空多出条目`,
			JSON.stringify(sansCategoryTags(r.rec[other])) === JSON.stringify(sansCategoryTags(oldOther)));
	}

	section("P3b ③：同源 —— 悬停 == hoverTextFromItems(解析器给的条目事实)");
	const switched = P3B_PATHS.filter((x) => x.switched);
	check(`P3b 已切路径数 = ${P3B_SWITCHED_EXPECT}（每批提交时同步 +N；最终 = ${P3B_PATHS.length} 条路径）`,
		switched.length === P3B_SWITCHED_EXPECT, `${switched.length} / ${P3B_PATHS.length}：${switched.map((x) => x.key).join(",")}`);
	for (const p of switched) {
		const r = results[p.key];
		const pay = r.payload || {};
		if (p.emptyOk && !r.payload) {
			// 这一侧的夹具里本来就没有数据（未公布）⇒ 没有条目事实、也没有悬停可生成（数组空、字符串空）
			check("P3b 同源（${p.key}）：载荷为空（未公布）⇒ 没有条目事实可断言", true);
			continue;
		}
		const items = (p.side === "gacha" ? pay.gachaHoverItems : pay.eventHoverItems) || [];
		// ⚠️ 用**该来源自己的 tz**：悬停文本是解析器按源站墙钟渲染的（赛马娘日服是 Asia/Tokyo、
		//    嘟嘟脸这条路径走旧 B 站公告备选源 ⇒ +540）。`p.tz` 优先，见上面 mergeEntryRecord 的说明。
		const regen = T.hoverTextFromItems(items, p.hoverKind || p.side, p.tz || r.src.tz || TZ_CN, p.genOpts);
		const hover = p.side === "gacha" ? pay.bannerHover : pay.eventHover;
		// `hoverPrefix`：有些来源的悬停首行不是条目（如鸣潮的"卡池类型"），由构造方显式声明
		const expected = p.hoverPrefix ? (regen ? p.hoverPrefix(pay) + regen : "") : regen;
		check(`P3b 同源（${p.key}）：悬停 == hoverTextFromItems(条目事实) 逐字相等`,
			expected === (hover || ""), JSON.stringify([expected, hover || ""]));
		// 悬停为空时允许条目为 0（生成器对 0/1 条给空串；gf2 活动侧会出现"选中的窗口不覆盖 now"的既有时序）
		const hoverEmpty = !(p.side === "gacha" ? pay.bannerHover : pay.eventHover);
		check(`P3b 同源（${p.key}）：条目事实齐备（每条带 startTs/endTs/raw；悬停非空时至少 1 条）`,
			items.every((x) => "startTs" in x && "endTs" in x && "raw" in x) && (items.length > 0 || hoverEmpty), String(items.length));
		check(`P3b 通道（${p.key}）：记录里没有 \`gachaHoverItems\` / \`eventHoverItems\``,
			!("gachaHoverItems" in r.rec) && !("eventHoverItems" in r.rec), JSON.stringify(Object.keys(r.rec)));
	}
	await runP3d();
	await runP3e();
}

// ══════════════════════════════════════════════════════════════════════════════
// P3d（2026-11-07）：**备选来源**（设置页手动切源时用）也直出数组
//
// ── 为什么还有这一批 ──
// P3c 删掉 `dataArrayGachaOf` / `dataArrayEventsOf` / `dataArrayHoverPoolsOf` 之后，28 款的**默认源**
// 都能直出数组；但**备选源**（`altSources` / `eventAltSources`，用户手动切过去才走）里有一批仍然
// 只产字符串 ⇒ 数组为 null ⇒ 那一侧显示「该来源无数据」。这是"手动切源"功能的**实际回归**。
//
// ── 这一段守四件事 ──
// ① **golden** = 改造前（HEAD 1268d71）跑同一批夹具的字符串字段（多数路径 12 个；Nexon 卡池侧只钉
//    5 个卡池字段，理由见那条路径的注释）+ 数组（非时间字段逐字）。采集命令：
//    `node test/cases-p3.mjs --capture-p3d`（**必须在切代码之前**跑，见采集模式那段注释）。
// ② **数组逐条相等（含 startTs / endTs）**：用 P3c 冻结的 `legacySynthArrOf` 当 oracle ——
//    把解析器给的数组摘掉，让改造前的合成器照同一份字符串字段再合成一次。
// ③ **悬停逐字相等 + 同源**：`hover == hoverTextFromItems(条目事实)`，且 golden 里的悬停文本与改造前逐字相同。
// ④ **端到端手动切源**：走**真实设置存储**（`customUrls` / `customEventUrls` = 备选源标识，
//    与设置页写的是同一种值）→ `engine.refresh()` → 该侧 `scheduleCellOf` 非 null（= 面板不再是
//    「暂无卡池数据 / 无活动数据」）。反向证明：去掉任一备选源的直出 ⇒ ① 的数组 + ④ 两条同时红
//    （实测红字见 README_Dev 的「反向证明（P3d 实测）」）。
//
// ⚠️ 夹具：P3 专用夹具**不进 `map.json`**（那会改变其它批次对默认源的期望），一律用 `urlsOf` 就地映射。
//    13 份夹具的真抓 / 手工构造依据写在各自的 `response.txt.meta.json` 里。
const P3D_GOLDEN_FILE = path.join(FIXTURES_DIR, "p3d-golden.json");
const CAPTURE_P3D = process.argv.includes("--capture-p3d");
// 夹具抓取时刻附近的"期中"时刻（2026-11-06 20:00 +08 / 12:00 UTC）——所有当期窗口都远远包住它，
// 所以「覆盖当前」的判定在 UTC 与 +08 两道门禁下一致（不靠本机时区巧合）。
const P3D_NOW = Date.parse("2026-11-06T12:00:00.000Z");
// GachaTracker 的夹具数据停在 2026-09（最新一期 09-02 ~ 09-29）⇒ 这一条用**夹具内**的时刻，
// 而不是抓取时刻（否则当期恒 null，断言会变成"空数组也绿"的假绿）。
const P3D_NOW_GT = Date.parse("2026-09-10T00:00:00.000Z");

const P3D_PATHS = [
	// ① 明日方舟·卡池（2026-12-01 起 PRTS 卡池一览是**默认源**，不再是备选源）
	{
		key: "arknightsPrtsGacha", id: "arknights", side: "gacha", field: "gacha",
		defaultSource: true, now: P3D_NOW,
		urlsOf: (alt) => ({ [alt.url]: "p3d-arknights-prts-pool" })
	},
	// ② 明日方舟·活动备选：PRTS 活动一览（+ 一次批量 wikitext）
	{
		key: "arknightsEventList", id: "arknights", side: "event", field: "events",
		alt: "arknights-event-list", now: P3D_NOW,
		urlsOf: (alt) => ({
			[alt.url]: "p3d-arknights-events-list",
			"https://prts.wiki/api.php?action=query&prop=revisions": "p3d-arknights-events-pages"
		})
	},
	// ③ 鸣潮·卡池备选：Bwiki 角色轮换池（`parseWuwaPool`）
	{
		key: "wuwaPoolBwiki", id: "wuwa", side: "gacha", field: "gacha",
		alt: "wuwa-bwiki", now: P3D_NOW,
		urlsOf: (alt) => ({ [alt.url]: "p3d-wuwa-pool-bwiki" })
	},
	// ④ 鸣潮·活动备选：Bwiki 活动日历（`parseWuwaCalendar`）
	{
		key: "wuwaEventBwiki", id: "wuwa", side: "event", field: "events",
		alt: "wuwa-event-bwiki", now: P3D_NOW,
		urlsOf: (alt) => ({ [alt.url]: "p3d-wuwa-event-bwiki" })
	},
	// ⑤ 绝区零·卡池备选：Bwiki 往期调频
	{
		key: "zzzBwikiGacha", id: "zzz", side: "gacha", field: "gacha",
		alt: "zzz-bwiki", now: P3D_NOW,
		// ⚠️ 2026-11-09 晚（用户选 B「绝区零的 bwiki 不收录未来卡池」）：这一条来源在注册表里声明了
		// `unknownStartIsActive: true` ⇒ 它的「X.Y版本更新后」（起点未知）按"已开始"处理，
		// 于是这里**恢复到改造前**的行为（含下面 ①/② 的 golden 与等价 oracle 都按原样比对）。
		// 唯一一条例外；依据 / 为什么星铁 bwiki 不能同样处理，见 30-game-hoyoverse.js 该条的注释
		// 与本批 `test/cases-zzz-bwiki.mjs`（含"拿掉开关 ⇒ 这里立刻红"的反向证明）。
		urlsOf: (alt) => ({ [alt.url]: "p3d-zzz-bwiki" })
	},
	// ⑥ 蔚蓝档案国际服·备选：Nexon 更新日志（卡池 + 活动同一份载荷）
	// ⚠️ golden **只钉卡池侧字段**：同一个抓取器也顺手填了活动侧，但那一侧的活动悬停文本
	//    **随运行环境时区变**（成因见下面 `baGlobalNexonEvent` 的注释，是 P3d 之前就有的缺陷）⇒
	//    钉 12 个字段会让 UTC 门禁为了一个与 P3d 无关的原因变红。
	{
		key: "baGlobalNexonGacha", id: "ba-global", side: "gacha", field: "gacha",
		alt: "ba-global-nexon", now: P3D_NOW,
		goldenFields: ["banner", "roles", "bannerDates", "bannerDatesRaw", "bannerHover"],
		urlsOf: (alt) => ({
			[alt.url]: "p3d-ba-nexon-list",
			"https://forum.nexon.com/api/v1/thread/3567784?alias=bluearchiveTW&countryCode=KR": "p3d-ba-nexon-detail"
		})
	},
	{
		key: "baGlobalNexonEvent", id: "ba-global", side: "event", field: "events",
		alt: "ba-global-nexon", now: P3D_NOW,
		// ⚠️ 这一侧**在 P3d 之前就已经直出**（P3c 收尾时 `fetchBaGlobal` 一起切了），所以它不是 P3d 要修的回归；
		//    而且它的两个产物都**随运行环境时区变**（P3d 之前就如此，本轮不改）：
		//      · 活动悬停文本：`parseBaLogRows` 用 `new Date(y,mo,d,…)` 造**本机墙钟**时刻，悬停却按
		//        `tz`（本源是 `UTC`）渲染 ⇒ 机器不在 UTC 时整段偏 8 小时（+08 下是 `11-03 02:00 ~ 11-09 18:59`）；
		//      · 数组顺序：主条的窗口来自**文本**（按本机时区回读），并列条的窗口来自**ts** ⇒ 两者在
		//        非 UTC 机器上不再是同一把尺，`endTs` 升序的次序会变。
		//    所以这里**不钉 golden / 不做逐条等价**（钉了只会让 UTC 门禁红在一个与 P3d 无关的地方）。
		//    仍然断言的是 P3d 真正负责的东西：**数组非空**、**悬停 == 同一份条目事实的生成结果**、
		//    **切源后那一格能渲染**。（这两条时区缺陷已写进报告，留待单独一轮修。）
		noGolden: true,
		urlsOf: (alt) => ({
			[alt.url]: "p3d-ba-nexon-list",
			"https://forum.nexon.com/api/v1/thread/3567784?alias=bluearchiveTW&countryCode=KR": "p3d-ba-nexon-detail"
		})
	},
	// ⑦ 终末地·卡池备选：GachaTracker（英文）
	{
		key: "endfieldGachatracker", id: "endfield", side: "gacha", field: "gacha",
		alt: "endfield-gachatracker", now: P3D_NOW_GT,
		urlsOf: (alt) => ({ [alt.url]: "p3d-endfield-gachatracker" })
	},
	// ⑧ 终末地·卡池备选：wiki.gg（英文）
	{
		key: "endfieldWikigg", id: "endfield", side: "gacha", field: "gacha",
		alt: "endfield-wiki-gg", now: P3D_NOW,
		urlsOf: (alt) => ({ [alt.url]: "p3d-endfield-wikigg" })
	},
	// ⑨ 终末地·活动备选：Game8（英文）
	{
		key: "endfieldGame8", id: "endfield", side: "event", field: "events",
		alt: "endfield-game8", now: P3D_NOW,
		urlsOf: (alt) => ({ [alt.url]: "p3d-endfield-game8" })
	},
	// ⑩ 重返未来 1999·备选：官网公告+小米（卡池侧与活动侧是同一个抓取器）
	{
		key: "r1999OfficialGacha", id: "r1999", side: "gacha", field: "gacha",
		alt: "r1999-official", now: P3D_NOW,
		urlsOf: (alt) => ({ [alt.url]: "p3d-r1999-official", "https://game.xiaomi.com/game/62346241": "p3d-r1999-xiaomi" })
	},
	{
		key: "r1999OfficialEvent", id: "r1999", side: "event", field: "events",
		alt: "r1999-official", now: P3D_NOW,
		urlsOf: (alt) => ({ [alt.url]: "p3d-r1999-official", "https://game.xiaomi.com/game/62346241": "p3d-r1999-xiaomi" })
	}
];

		// 12 个用户可见字符串字段（与 P3b 同一份口径）
const P3D_VISIBLE = ["banner", "roles", "bannerDates", "bannerDatesRaw", "bannerHover",
	"event", "eventDates", "eventDatesRaw", "eventShow", "eventClaimDates", "eventHover", "eventHoverExtra"];
const p3dTextOf = (v) => (v == null ? "" : String(v));

async function runP3d() {
	const makeStore = () => { const m = new Map(); return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } }; };
	const golden = existsSync(P3D_GOLDEN_FILE) ? JSON.parse(readFileSync(P3D_GOLDEN_FILE, "utf8")) : {};
	const fresh = {};
	const results = {};

	for (const p of P3D_PATHS) {
		// 每个路径一份**自己的**夹具实现（map.json + 该路径的覆盖；`urlsOf` 收的是**注册表里的那个备选源**）
		const src0 = createEngine({
			transport: { async fetchRaw() { throw new Error("no"); }, async fetchViaProxy() { throw new Error("no"); } },
			storage: makeStore(), now: () => p.now
		}).__test.SOURCES.find((s) => s.id === p.id);
		if (!src0) throw new Error("P3d 找不到来源：" + p.id);
		const altFrom = (s) => ((p.side === "event" ? s.eventAltSources : s.altSources) || []).find((a) => a.fetcher === p.alt) || null;
		// `defaultSource: true` = 该来源的**默认**抓取器就是这条路径要测的（2026-12-01 起明日方舟 PRTS 卡池是默认源）
		const alt0 = p.defaultSource ? { url: src0.url, id: src0.id, label: src0.source, fetcher: p.id } : altFrom(src0);
		if (!alt0) throw new Error(`P3d 找不到备选源：${p.id} / ${p.alt}`);
		const overrides = p3bFixtureMapOf(p.urlsOf ? p.urlsOf(alt0) : null);
		const fixture = useFixtures(overrides);
		const transport = {
			async fetchRaw(url, opts) {
				const r = await fixture(url, opts);
				return { ok: r.ok, status: r.status, headers: { get: () => null }, text: () => r.text(), json: () => r.json() };
			},
			async fetchViaProxy(url, opts) {
				const o = opts || {};
				let api = "/api/gacha-calendar-proxy?url=" + encodeURIComponent(String(url));
				api += "&referer=" + encodeURIComponent(o.referer || "");
				if (o.headers) api += "&headers=" + encodeURIComponent(JSON.stringify(o.headers));
				const r = await fixture(api);
				if (!r.ok) throw new Error("proxy-http-" + r.status);
				const wrapped = JSON.parse(await r.text());
				if (wrapped.status !== 200) throw new Error("proxy-bad:" + wrapped.status);
				return wrapped.body;
			}
		};
		const engine = createEngine({ transport, storage: makeStore(), now: () => p.now, timer: { setTimeout, clearTimeout } });
		const src = engine.__test.SOURCES.find((s) => s.id === p.id) || src0;
		const alt = altFrom(src) || alt0;
		// 走**注册表里的那个抓取器**（不是随便调一个内部函数）：`gachaFetcherFor` / `eventFetcherFor`
		// 在设置页切源后选中它，这里必须证明"它产出的就是能显示的数组"。
		const fetcher = p.side === "event"
			? (engine.__test.EVENT_FETCHERS[src.id] || {})[alt.fetcher]
			: (engine.__test.GACHA_FETCHERS || {})[p.defaultSource ? src.id : alt.fetcher];
		if (typeof fetcher !== "function") throw new Error(`P3d 抓取器没登记：${alt.fetcher}`);
		const payload = await fetcher(alt.url, undefined, src.tz);
		const rec = engine.__test.mergeEntryRecord({ data: payload || {} }, null, p.now, { id: p.id, tz: src.tz });
		results[p.key] = { payload, rec, engine, p, src, alt, transport, now: p.now };
		const arr = rec[p.field] || [];
		// `noGolden` 的路径不参与 golden（它那一侧在 P3d 之前就直出，且产物随运行环境时区变，见该路径注释）
		if (p.noGolden) continue;
		fresh[p.key] = {
			rec: Object.fromEntries((p.goldenFields || P3D_VISIBLE).map((f) => [f, p3dTextOf(rec[f])])),
			// ⚠️ 数组 golden = **改造前代码真实产出的数组**；改造前这一侧**还没有数组**（P3c 之后仍是字符串）
			//    时退回**改造前合成器**的输出（P5 清理已把它冻结成字面量 `legacySynthArrOf`）——
			//    那正是改造前界面本来会显示的条目。两种口径都等于"改造前的行为"，不是"改完再采集"。
			array: p3bSansTs(arr.length ? arr : legacySynthArrOf(p.key, p.side))
		};
	}

	// ── 采集模式：**只补缺**（已有条目一律不动 —— 否则"改完再采集"会把回归钉成现状）──
	// 用法（**必须在切代码之前**）：`git stash push -- src lib packages` → `node build.mjs` →
	// `node test/cases-p3.mjs --capture-p3d` → `git stash pop` → `node build.mjs`。
	if (CAPTURE_P3D) {
		const added = [];
		for (const [k, v] of Object.entries(fresh)) {
			if (golden[k]) continue;
			golden[k] = v;
			added.push(k);
		}
		writeFileSync(P3D_GOLDEN_FILE, JSON.stringify(golden, null, "\t") + "\n", "utf8");
		section("P3d golden 采集（只补缺；只有 golden 里已有『改造前』的记录才算有效）");
		check("P3d golden 采集：本次新增条目（已有条目一字未动）", added.length > 0, JSON.stringify(added));
		return;
	}

	section("P3d ①：备选来源直出 —— 字符串字段与改造前逐字相同（golden，8 组 / 11 条路径全覆盖）");
	for (const p of P3D_PATHS) {
		const r = results[p.key];
		const arr = r.rec[p.field] || [];
		if (p.noGolden) {
			// 这一侧不钉 golden（原因见该路径上的注释）⇒ 只断言"有数组"这件 P3d 负责的事
			check(`P3d golden（${p.key}）：不钉 golden（该侧 P3d 之前就直出、产物随运行环境时区变）⇒ 只断言数组非空`,
				arr.length > 0, String(arr.length));
			continue;
		}
		const g = golden[p.key];
		check(`P3d golden（${p.key}）：golden 里有这一条（覆盖到、不是抽样）`, !!g, p.key);
		if (!g) continue;
		const fields = p.goldenFields || P3D_VISIBLE;
		const changed = fields.filter((f) => p3dTextOf(r.rec[f]) !== p3dTextOf(g.rec[f]));
		check(`P3d golden（${p.key}）：${fields.length} 个字符串字段与改造前逐字相同`, changed.length === 0, JSON.stringify(changed));
		check(`P3d golden（${p.key}）：\`${p.field}\` 非时间字段逐字不变（键序 / 顺序 / source / phase 全等）`,
			p3bSansTs(arr) === sansCategoryTagsJson(g.array), p3bSansTs(arr));
		check(`P3d golden（${p.key}）：数组非空（备选源真的直出了，而不是悄悄退回空数组）`,
			arr.length > 0, String(arr.length));
	}

	section("P3d ②：数组与改造前**合成结果**逐条相等（含 startTs / endTs）");
	for (const p of P3D_PATHS) {
		if (p.noGolden) continue;   // 同上：这一侧的产物随运行环境时区变，不做逐条钉死
		const r = results[p.key];
		const oldArr = legacySynthArrOf(p.key, p.side);
		const arr = r.rec[p.field] || [];
		check(`P3d 等价（${p.key}）：\`${p.field}\` 与改造前的合成结果逐条相等（含 ts）`,
			JSON.stringify(sansCategoryTags(arr)) === JSON.stringify(sansCategoryTags(oldArr)),
			JSON.stringify([sansCategoryTags(arr), oldArr]));
	}

	section("P3d ③：同源 —— 悬停 == hoverTextFromItems(条目事实)，且与 golden 逐字相同");
	for (const p of P3D_PATHS) {
		const r = results[p.key];
		const pay = r.payload || {};
		const items = (p.side === "gacha" ? pay.gachaHoverItems : pay.eventHoverItems) || [];
		const regen = T.hoverTextFromItems(items, p.side, r.src.tz || TZ_CN);
		const hover = p.side === "gacha" ? pay.bannerHover : pay.eventHover;
		check(`P3d 同源（${p.key}）：悬停 == hoverTextFromItems(条目事实) 逐字相等`,
			regen === (hover || ""), JSON.stringify([regen, hover || ""]));
		check(`P3d 同源（${p.key}）：条目事实齐备（每条带 startTs/endTs/raw；悬停非空时至少 1 条）`,
			items.every((x) => "startTs" in x && "endTs" in x && "raw" in x) && (items.length > 0 || !hover),
			String(items.length));
		check(`P3d 通道（${p.key}）：记录里没有 \`gachaHoverItems\` / \`eventHoverItems\``,
			!("gachaHoverItems" in r.rec) && !("eventHoverItems" in r.rec), JSON.stringify(Object.keys(r.rec)));
	}

	// ── ④ 端到端：设置页把来源切到备选源 → 一整轮 refresh() → 该侧真的能显示 ──────────
	section("P3d ④：端到端手动切源 —— 设置存储里写备选源 ⇒ refresh() ⇒ 该侧不再是「该来源无数据」");
	// 只让目标条目「可见」（其余全部进 hidden）⇒ 一轮 refresh 只发这个条目的请求（与 cases-core 同一手法）
	const allIds = createEngine({
		transport: { async fetchRaw() { throw new Error("no"); }, async fetchViaProxy() { throw new Error("no"); } },
		storage: makeStore(), now: () => 0
	}).__test.SOURCES.map((s) => s.id);
	for (const p of P3D_PATHS) {
		const r = results[p.key];
		// 设置页写的就是这个值：备选源的 `url`（老配置里也可能是 `id`，见 altSourceId）
		const altUrl = p.defaultSource ? r.src.url : (r.alt.url || r.alt.id || "");
		const store = makeStore();
		await store.set("hidden", allIds.filter((x) => x !== p.id));
		await store.set(p.side === "event" ? "customEventUrls" : "customUrls", JSON.stringify({ [p.id]: altUrl }));
		const engine = createEngine({ transport: r.transport, storage: store, now: () => p.now, timer: { setTimeout, clearTimeout } });
		const res = await engine.refresh();
		const rec = (res.games || {})[p.id] || {};
		const arr = rec[p.field] || [];
		const view = T.scheduleCellOf(Object.assign({ id: p.id }, rec), p.side, new Date(p.now));
		check(`P3d 端到端（${p.key}）：切源后数组非空（${arr.length} 条）`, arr.length > 0, String(arr.length));
		check(`P3d 端到端（${p.key}）：面板那一格能渲染（\`scheduleCellOf\` 非 null ⇒ 不再写「该来源无数据」）`,
			!!view && !!view.primary, JSON.stringify(view && { title: view.primary && view.primary.title, rest: view.rest && view.rest.length }));
	}

	// ── ⑤ 反向证明用钩子：这一节读的是**构建产物里的真实抓取器**，所以"关掉某条备选源的直出"
	//    会让 ①/②/④ 同时红（见报告里的贴红）。这里只固定"每条路径都恰好经它自己的那一个备选抓取器"。
	section("P3d ⑤：路径与注册表一致（每条路径用的就是设置页会选中的那个 fetcher）");
	for (const p of P3D_PATHS) {
		const r = results[p.key];
		if (p.defaultSource) {
			check(`P3d 注册（${p.key}）：\`${p.id}\` 的默认抓取器已登记${p.side === "event" ? "活动" : "卡池"}`,
				typeof (p.side === "event" ? r.engine.__test.EVENT_FETCHERS[r.src.id] : r.engine.__test.GACHA_FETCHERS[r.src.id]) !== "undefined",
				p.id);
			continue;
		}
		const list = p.side === "event" ? (r.src.eventAltSources || []) : (r.src.altSources || []);
		const hit = list.find((a) => a.fetcher === p.alt);
		check(`P3d 注册（${p.key}）：\`${p.id}\` 的${p.side === "event" ? "活动" : "卡池"}备选源里有 ${p.alt}`,
			!!hit && (hit.url === (r.alt.url) || hit.id === r.alt.id), JSON.stringify(hit));
	}
}

// ══════════════════════════════════════════════════════════════════════════════
// P3e（2026-11-07）：**用户自定义地址**直出 + 最后一批备选源直出 + 路由解包 + 一处独立 bug
//
// ── 为什么还有这一批 ──
// P3d 把「手动切源才走」的备选源全部切成了直出，但留下两个洞：
//   ① **用户自定义地址**（设置页填任意 URL ⇒ `custom:<url>` / 自定义条目 ⇒ `allowGeneric`）：
//      `tryParseGenericGacha` 的三条通用分支（bwiki 表 / 方舟轮换表 / 普通 HTML 表）与
//      `genericEventPayloadFromHtml` 都只产字符串 ⇒ P3c 删掉合成器后，切到自定义地址那一侧
//      显示「无数据」（**功能回归**）。
//   ② 备选源里还有 5 条没直出（本批全切）：`bandori-bestdori-gacha`（本批点名）、
//      `uma-jp-umapyoi`（本批点名）、`bandori-bestdori-event`、`uma-global-gt`、`nte-ldshop`
//      （后三条是**穷尽普查**抓出来的：它们同样"真机有数据、数组为 null"）。
//   ③ 独立 bug：`nte-ldshop` 真机抛 `base.getTime is not a function`（`parseLdshopRange` 收到
//      数字当 Date 用）；修好之后它才有"能显示"的前提。
//   ④ 顺带抓出的路由 bug：8 个**活动备选源**登记成 `{ default: fn }`，而 `eventFetcherFor`
//      直接返回该对象 ⇒ `await fetcher(...)` 抛 "fetcher is not a function"（切过去只看到
//      「抓取失败」）。`eventFetcherFor` 现在统一解包成一等函数。
//
// ── 这一段守四件事 ──
// ① **自定义地址端到端**：设置存储写 `custom:<url>`（内置条目的自定义地址）与 `customEntries`
//    （自定义条目）→ `engine.refresh()` → `rec.gacha` / `rec.events` 非空 **且**
//    `scheduleCellOf` 非 null（= 面板不再写「该来源无数据」）。
// ② **解析失败不抛错**：任意站 / HTML 不匹配 ⇒ 数组为空、`refresh()` 正常返回。
// ③ **备选源直出**：数组（含 ts）与改造前合成结果**逐条相等**、悬停与条目事实**逐字同源**、
//    切源端到端有数据 —— 5 条路径全覆盖（含本批点名的 2 条）。
// ④ **nte-ldshop 回归**：夹具级（`parseLdshopPools` 不再抛错）+ 抓取器级（能出载荷/数组）。
//
// ⚠️ 夹具全部 `p3e-*`，**不进 map.json**（免得改变其它批次对默认源 404 的期望）；
//    来源与构造依据写在各自的 `response.txt.meta.json` 里。
const P3E_FIX = {
	bwiki: "p3e-custom-bwiki-html/response.txt",          // 真抓夹具的 parse.text（bwiki 原神往期祈愿）
	events: "p3e-custom-events-html/response.txt",       // 真抓夹具的 parse.text（bwiki 星铁活动一览）
	nomatch: "p3e-custom-nomatch/response.txt",          // 手工：故意没有任何表格
	bestdoriGacha: "p3e-bandori-bestdori-gacha/response.txt",
	bestdoriEvent: "p3e-bandori-bestdori-event/response.txt",
	umapyoi: "p3e-uma-umapyoi-gacha/response.txt",
	gt: "p3e-uma-global-gt/response.txt",
	ldshop: "p3e-nte-ldshop/response.txt"
};
// 合成出来的"自定义地址"（`example.invalid` 不会被真的访问 —— 全部经夹具 transport）
const P3E_CUSTOM_URL = "https://example.invalid/p3e-custom-bwiki.html";
const P3E_CUSTOM_EVENT_URL = "https://example.invalid/p3e-custom-events.html";
const P3E_CUSTOM_NOMATCH_URL = "https://example.invalid/p3e-custom-nomatch.html";
// 夹具抓取时刻（bwiki/星铁活动页）/ gachatracker 数据期 / ldshop 页数据期
const P3E_NOW = Date.parse("2026-11-07T02:20:17.024Z");
const P3E_NOW_BWIKI = Date.parse("2026-11-07T00:28:21.868Z");
const P3E_NOW_GT = Date.parse("2026-10-05T00:00:00.000Z");
const P3E_NOW_LDSHOP = Date.parse("2026-09-15T00:00:00.000Z");

// 5 条备选路径：id / side / 备选源键 / 夹具时刻 / URL→夹具映射
const P3E_PATHS = [
	{
		// 本批点名 ①：BanG Dream! 扭蛋备选（Bestdori 社区库，简中服）
		key: "bandoriBestdoriGacha", id: "bandori", side: "gacha", field: "gacha",
		alt: "bandori-bestdori-gacha", now: P3E_NOW,
		urls: { "https://bestdori.com/api/gacha/all.5.json": P3E_FIX.bestdoriGacha },
		// 改造前的悬停 = `hoverPool(uniq...)`（本轮改成 hoverTextFromItems，必须逐字相同）
		legacyHoverPool: true
	},
	{
		// 本批点名 ②：赛马娘日服卡池备选（umapyoi，无卡池名）
		key: "umaJpUmapyoi", id: "uma-jp", side: "gacha", field: "gacha",
		alt: "uma-jp-umapyoi", now: P3E_NOW,
		urls: { "https://api.umapyoi.net/api/v1/gacha": P3E_FIX.umapyoi },
		legacyHoverPool: true
	},
	{
		// 穷尽普查抓出来的 ③：BanG Dream! 活动备选（Bestdori 活动）
		// ⚠️ 这里**只**钉"直出/同源/切源有数据"：本源的活动档期互不重叠（夹具普查：任一时刻
		//    最多 1 期在期），所以 `eventHover` 恒为 ""（与改造前相同，UI 走默认两行式）；
		//    多期时的新排版（3 空格，本体约定）在本夹具里走不到 —— 如实记录，不假装测过。
		key: "bandoriBestdoriEvent", id: "bandori", side: "event", field: "events",
		alt: "bandori-bestdori-event", now: P3E_NOW,
		urls: { "https://bestdori.com/api/events/all.5.json": P3E_FIX.bestdoriEvent },
	},
	{
		// 穷尽普查抓出来的 ④：赛马娘国际服卡池备选（GachaTracker 英文；数据停在 10-11）
		key: "umaGlobalGt", id: "uma-global", side: "gacha", field: "gacha",
		alt: "uma-global-gt", now: P3E_NOW_GT,
		urls: { "https://gachatracker.app/games/umamusume/banners/": P3E_FIX.gt }
	},
	{
		// 穷尽普查抓出来的 ⑤：异环卡池备选（LDSHOP 繁体静态表）
		key: "nteLdshop", id: "nte", side: "gacha", field: "gacha",
		alt: "nte-ldshop", now: P3E_NOW_LDSHOP,
		urls: { "https://www.ldshop.gg/tw/blog/nte/neverness-to-everness-banner.html": P3E_FIX.ldshop }
	}
];

async function runP3e() {
	const makeStore = () => { const m = new Map(); return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } }; };
	const allIds = createEngine({
		transport: { async fetchRaw() { throw new Error("no"); }, async fetchViaProxy() { throw new Error("no"); } },
		storage: makeStore(), now: () => 0
	}).__test.SOURCES.map((s) => s.id);
	// 一份夹具 transport（P3d 同一手法：直连与宿主代理两个出口都映射到同一份 body）
	const transportOf = (overrides) => makeFetchTransport(useFixtures(overrides));
	const cellOf = (id, rec, side, now) => T.scheduleCellOf(Object.assign({ id }, rec), side, new Date(now));

	// ── ① 自定义地址（内置条目 + `custom:<url>`）：两侧都要有数据 ──────────────
	section("P3e ①：自定义地址（custom:<url>）端到端 —— 卡池/活动两侧都不再是「无数据」");
	{
		const transport = transportOf({
			[P3E_CUSTOM_URL]: P3E_FIX.bwiki,
			[P3E_CUSTOM_EVENT_URL]: P3E_FIX.events,
			[P3E_CUSTOM_NOMATCH_URL]: P3E_FIX.nomatch
		});
		const store = makeStore();
		await store.set("hidden", allIds.filter((x) => x !== "genshin"));
		await store.set("customUrls", JSON.stringify({ genshin: "custom:" + P3E_CUSTOM_URL }));
		await store.set("customEventUrls", JSON.stringify({ genshin: "custom:" + P3E_CUSTOM_EVENT_URL }));
		const engine = createEngine({ transport, storage: store, now: () => P3E_NOW_BWIKI, timer: { setTimeout, clearTimeout } });
		let rec = {};
		let threw = "";
		try {
			const res = await engine.refresh();
			rec = (res.games || {}).genshin || {};
		} catch (e) { threw = String((e && e.message) || e); }
		check("P3e 自定义地址（内置条目）：`refresh()` 不抛错", threw === "", threw);
		check(`P3e 自定义地址：卡池数组非空（${(rec.gacha || []).length} 条 ⇒ 通用 bwiki 分支直出）`,
			(rec.gacha || []).length > 0, JSON.stringify((rec.gacha || []).map((x) => x.title)));
		check(`P3e 自定义地址：活动数组非空（${(rec.events || []).length} 条 ⇒ genericEventPayloadFromHtml 直出）`,
			(rec.events || []).length > 0, JSON.stringify((rec.events || []).map((x) => x.title)));
		const gCell = cellOf("genshin", rec, "gacha", P3E_NOW_BWIKI);
		const eCell = cellOf("genshin", rec, "event", P3E_NOW_BWIKI);
		check("P3e 自定义地址：面板卡池那一格能渲染（scheduleCellOf 非 null）", !!gCell && !!gCell.primary,
			JSON.stringify(gCell && gCell.primary && gCell.primary.title));
		check("P3e 自定义地址：面板活动那一格能渲染（scheduleCellOf 非 null）", !!eCell && !!eCell.primary,
			JSON.stringify(eCell && eCell.primary && eCell.primary.title));
		// 数组 key 由数据层按记录 id 重发（解析器不知道 meta.id）
		check("P3e 自定义地址：数组 key 前缀是记录 id（`genshin:gacha:i` / `genshin:event:i`）",
			(rec.gacha || []).every((x) => /^genshin:gacha:\d+$/.test(x.key)) &&
			(rec.events || []).every((x) => /^genshin:event:\d+$/.test(x.key)),
			JSON.stringify([(rec.gacha || []).map((x) => x.key), (rec.events || []).map((x) => x.key)]));
		// 悬停确实由条目生成（P3e 的三段式）：不与非条目串比较绝对档期 —— 数组条目的 ts 是
		// P1 的「本机时刻」口径，重算悬停会在非 +08 机器上偏 8 小时（见「已知不等价①」）。
		// 这里钉的是**与机器时区无关**的那部分：悬停非空、且外显池名出现在悬停行里。
		const gMain = (rec.gacha || []).find((x) => x.source === "primary");
		check("P3e 自定义地址：卡池悬停非空且由条目生成（外显池名出现在悬停里）",
			!!(rec.bannerHover || "") && !!gMain && rec.bannerHover.split("\n").some((l) => l.indexOf(gMain.title) === 0),
			JSON.stringify([rec.bannerHover || "", gMain && gMain.title]));
		const eMain = (rec.events || []).find((x) => x.source === "primary");
		check("P3e 自定义地址：活动悬停非空且由条目生成（外显活动名出现在悬停里）",
			!!(rec.eventHover || "") && !!eMain && rec.eventHover.split("\n").some((l) => l.indexOf(eMain.title) === 0),
			JSON.stringify([rec.eventHover || "", eMain && eMain.title]));

		// 独立条目（customEntries）：卡池与活动**同一条 URL** ⇒ 活动侧走「复用卡池那次 HTML」分支
		const store2 = makeStore();
		await store2.set("hidden", allIds);
		await store2.set("customEntries", JSON.stringify([{
			id: "p3e-custom-entry", name: "P3E 自定义条目", url: P3E_CUSTOM_EVENT_URL, eventUrl: P3E_CUSTOM_EVENT_URL
		}]));
		const engine2 = createEngine({ transport, storage: store2, now: () => P3E_NOW_BWIKI, timer: { setTimeout, clearTimeout } });
		const res2 = await engine2.refresh();
		const rec2 = (res2.games || {})["p3e-custom-entry"] || {};
		check(`P3e 自定义条目（两侧同址）：卡池数组非空（${(rec2.gacha || []).length} 条）`,
			(rec2.gacha || []).length > 0, String((rec2.gacha || []).length));
		check(`P3e 自定义条目（两侧同址）：活动数组非空（${(rec2.events || []).length} 条 ⇒ genericEventPayloadFromHtml 复用分支）`,
			(rec2.events || []).length > 0, String((rec2.events || []).length));
		check("P3e 自定义条目（两侧同址）：两格都能渲染",
			!!cellOf("p3e-custom-entry", rec2, "gacha", P3E_NOW_BWIKI) && !!cellOf("p3e-custom-entry", rec2, "event", P3E_NOW_BWIKI));

		// 解析失败（HTML 不匹配）⇒ 不抛错、该侧数组为空（与今天一致）
		const store3 = makeStore();
		await store3.set("hidden", allIds.filter((x) => x !== "genshin"));
		await store3.set("customUrls", JSON.stringify({ genshin: "custom:" + P3E_CUSTOM_NOMATCH_URL }));
		await store3.set("customEventUrls", JSON.stringify({ genshin: "custom:" + P3E_CUSTOM_NOMATCH_URL }));
		const engine3 = createEngine({ transport, storage: store3, now: () => P3E_NOW_BWIKI, timer: { setTimeout, clearTimeout } });
		let threw3 = "";
		let rec3 = {};
		try { const res3 = await engine3.refresh(); rec3 = (res3.games || {}).genshin || {}; }
		catch (e) { threw3 = String((e && e.message) || e); }
		check("P3e 解析失败（任意站 / HTML 不匹配）：`refresh()` 不抛错", threw3 === "", threw3);
		check("P3e 解析失败：两侧数组都为空（空数组 + 不抛错 = 今天的口径）",
			(rec3.gacha || []).length === 0 && (rec3.events || []).length === 0,
			JSON.stringify([(rec3.gacha || []).length, (rec3.events || []).length]));
		check("P3e 解析失败：该侧如实记失败/未命中（不伪装成有数据）",
			!!rec3.gachaFail && !!rec3.eventFail, JSON.stringify([rec3.gachaFail, rec3.eventFail]));
	}

	// ── ② 备选源（含本批点名的 2 条 + 穷尽普查补的 3 条）──────────────────────
	section("P3e ②：备选源直出 —— 数组与改造前合成结果逐条相等（含 ts）/ 悬停同源 / 切源后有数据");
	const results = {};
	for (const p of P3E_PATHS) {
		const transport = transportOf(p.urls);
		const eng0 = createEngine({ transport, storage: makeStore(), now: () => p.now });
		const src0 = eng0.__test.SOURCES.find((s) => s.id === p.id);
		if (!src0) throw new Error("P3e 找不到来源：" + p.id);
		const list = p.side === "event" ? (src0.eventAltSources || []) : (src0.altSources || []);
		const alt0 = list.find((a) => a.fetcher === p.alt);
		check(`P3e 注册（${p.key}）：\`${p.id}\` 的${p.side === "event" ? "活动" : "卡池"}备选源里有 ${p.alt}`,
			!!alt0, JSON.stringify(list));
		if (!alt0) continue;
		// 走**注册表路由**（设置页切源后真正会拿到的那一个）；P3e 顺带把 `{default:fn}` 解包
		const fetcher = p.side === "event"
			? eng0.__test.eventFetcherFor(src0, alt0.url)
			: eng0.__test.gachaFetcherFor(src0, alt0.url);
		check(`P3e 路由（${p.key}）：\`${alt0.fetcher}\` 经注册表解出一个**可调用**的抓取器`,
			typeof fetcher === "function", typeof fetcher);
		if (typeof fetcher !== "function") continue;
		const engine = createEngine({ transport, storage: makeStore(), now: () => p.now, timer: { setTimeout, clearTimeout } });
		let payload = null;
		let fetchThrew = "";
		try { payload = await fetcher(alt0.url, undefined, src0.tz); }
		catch (e) { fetchThrew = String((e && e.message) || e); }
		// 抓取器自己抛错 ⇒ 干净地记一条红（而不是让整批用例崩掉）：
		// 反向证明「把 nte-ldshop 的类型归一改回去」时会红在这一条（错误原文 = base.getTime is not a function）。
		check(`P3e 抓取（${p.key}）：抓取器不抛错（${fetchThrew || "ok"}）`, fetchThrew === "", fetchThrew);
		if (!payload) { check(`P3e 载荷（${p.key}）：当期有数据（夹具覆盖 now）`, false, String(p.now)); continue; }
		const rec = engine.__test.mergeEntryRecord({ data: payload }, null, p.now, { id: p.id, tz: src0.tz });
		const arr = rec[p.field] || [];
		const oldArr = legacySynthArrOf(p.key, p.side);
		const items = (p.side === "gacha" ? payload.gachaHoverItems : payload.eventHoverItems) || [];
		const hover = p.side === "gacha" ? payload.bannerHover : payload.eventHover;
		results[p.key] = { payload, rec, engine, p, src: src0, alt: alt0, transport, items };
		check(`P3e 直出（${p.key}）：\`${p.field}\` 数组非空（${arr.length} 条）`, arr.length > 0, String(arr.length));
		check(`P3e 等价（${p.key}）：数组与改造前合成结果逐条相等（含 startTs / endTs）`,
			JSON.stringify(arr) === JSON.stringify(oldArr), JSON.stringify([arr, oldArr]));
		check(`P3e 同源（${p.key}）：悬停 == hoverTextFromItems(条目事实) 逐字相等`,
			(hover || "") === T.hoverTextFromItems(items, p.side, src0.tz),
			JSON.stringify([hover || "", T.hoverTextFromItems(items, p.side, src0.tz)]));
		check(`P3e 通道（${p.key}）：记录里没有 \`gachaHoverItems\` / \`eventHoverItems\``,
			!("gachaHoverItems" in rec) && !("eventHoverItems" in rec), JSON.stringify(Object.keys(rec)));
		if (p.legacyHoverPool) {
			// 改造前的悬停是 `hoverPool(name/startTs/endTs)`：新实现必须**逐字**等于它
			const legacyHover = T.hoverPool(items.map((x) => ({ name: x.title, startTs: x.startTs, endTs: x.endTs })), src0.tz);
			check(`P3e 悬停逐字（${p.key}）：== 改造前 \`hoverPool\` 的输出（逐字相等）`,
				(hover || "") === legacyHover, JSON.stringify([hover || "", legacyHover]));
		}
	}

	// ── ③ 端到端手动切源（设置存储写备选源 ⇒ refresh ⇒ 该侧能渲染）──────────
	section("P3e ③：端到端切源 —— 设置存储里写备选源 ⇒ refresh() ⇒ 该侧不再是「该来源无数据」");
	for (const p of P3E_PATHS) {
		const r = results[p.key];
		if (!r) continue;
		const altUrl = p.defaultSource ? r.src.url : (r.alt.url || r.alt.id || "");
		const store = makeStore();
		await store.set("hidden", allIds.filter((x) => x !== p.id));
		await store.set(p.side === "event" ? "customEventUrls" : "customUrls", JSON.stringify({ [p.id]: altUrl }));
		const engine = createEngine({ transport: r.transport, storage: store, now: () => p.now, timer: { setTimeout, clearTimeout } });
		let threw = "";
		let rec = {};
		try { const res = await engine.refresh(); rec = (res.games || {})[p.id] || {}; }
		catch (e) { threw = String((e && e.message) || e); }
		const arr = rec[p.field] || [];
		check(`P3e 端到端（${p.key}）：切源后 refresh() 不抛错`, threw === "", threw);
		check(`P3e 端到端（${p.key}）：切源后数组非空（${arr.length} 条）`, arr.length > 0, String(arr.length));
		const cell = cellOf(p.id, rec, p.side, p.now);
		check(`P3e 端到端（${p.key}）：面板那一格能渲染（scheduleCellOf 非 null）`, !!cell && !!cell.primary,
			JSON.stringify(cell && cell.primary && cell.primary.title));
	}

	// ── ④ nte-ldshop 独立 bug 回归（夹具级 + 抓取器级）────────────────────────
	section("P3e ④：nte-ldshop 不再抛 `base.getTime is not a function`（夹具级回归）");
	{
		const r = results.nteLdshop;
		const html = readFileSync(path.join(FIXTURES_DIR, P3E_FIX.ldshop), "utf8");
		let pools = null;
		let threw = "";
		try { pools = T.parsers.nte.parseLdshopPools(html, "Asia/Shanghai"); } catch (e) { threw = String((e && e.message) || e); }
		check("P3e nte-ldshop：`parseLdshopPools(html, tz)` 不抛错（真因 = 把 nowMs() 当 Date 用）",
			threw === "", threw);
		check("P3e nte-ldshop：解析出 2 口池（夹具里就是两期）", Array.isArray(pools) && pools.length === 2,
			JSON.stringify(pools && pools.length));
		check("P3e nte-ldshop：抓取器出载荷且带 `gacha` 数组（切过去能显示）",
			!!r && (r.rec.gacha || []).length > 0 && !!r.rec.banner, JSON.stringify(r && r.rec.banner));
	}

	// ── ⑤ 穷尽守卫：**所有**已登记的备选源都能解出可调用抓取器（P3e 抓出的路由 bug）──
	section("P3e ⑤：全部已登记备选源的路由都能解出函数（8 个 `{default:fn}` 形状不再炸）");
	{
		const engine = createEngine({
			transport: { async fetchRaw() { throw new Error("no"); }, async fetchViaProxy() { throw new Error("no"); } },
			storage: makeStore(), now: () => 0
		});
		const t = engine.__test;
		let gTotal = 0, gBad = [];
		let eTotal = 0, eBad = [];
		for (const s of t.SOURCES) {
			for (const a of (s.altSources || [])) {
				gTotal++;
				const f = t.gachaFetcherFor(s, a.url || a.id || "");
				if (typeof f !== "function") gBad.push(s.id + "/" + a.fetcher);
			}
			for (const a of (s.eventAltSources || [])) {
				eTotal++;
				const f = t.eventFetcherFor(s, a.url || a.id || "");
				if (typeof f !== "function") eBad.push(s.id + "/" + a.fetcher);
			}
		}
		check(`P3e 普查：卡池备选源 ${gTotal} 条全部解出函数`, gBad.length === 0, JSON.stringify(gBad));
		check(`P3e 普查：活动备选源 ${eTotal} 条全部解出函数（本轮修的就是这一类）`, eBad.length === 0, JSON.stringify(eBad));
	}
}

// 直接 `node test/cases-p3.mjs` 时自报结果；被 all.mjs import 时不报（由 all.mjs 统一 summary）
if (process.argv[1] && process.argv[1].endsWith("cases-p3.mjs")) { await runP3(); summary(); }
