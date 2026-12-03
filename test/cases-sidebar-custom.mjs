// test/cases-sidebar-custom.mjs —— 侧栏按钮文字自定义 + 轮播格式模板（变量）+ 高级正则
//
// 需求（用户 2026-12-03 定；当晚反馈推翻了第一版；2026-12-04 凌晨再按反馈改一版）：
//   ① **侧栏按钮文字**可自定义（默认「二游日历」）。只改**按钮**那一处 —— 面板内标题、
//      设置页标题、宿主槽位 label（tooltip）仍用 SETTINGS_SECTION_LABEL（本文件⑧有反向守卫）；
//   ② 轮播每一行改成**格式模板**（像 PixPin「保存变量」那样：一组 `%变量%` + 一个输入框），
//      默认模板 "%Name% · %Status%" 的输出与旧版**逐字相同**；不再提供预设按钮堆；
//   ③ 正则替换降为「高级（可选）」：模板展开之后再按顺序作用于**整行**，默认空 = 不替换；
//   ④ 2026-12-04 用户反馈：变量名改 **CamelCase**（解析仍**大小写不敏感**，老模板不用改）、
//      **替换串里也能写 `%变量%`**（同一套 #N / ! 修饰符）、变量说明与正则在设置页
//      **默认折叠 / 点击展开**、加一行**实时预览**、失焦不再把草稿先清掉（=「卡一下」）。
//
// 本文件守九件事：
//   ① `buttonTitleOf`：默认 / 空 / 空白 / 超长 / 控制字符（纯函数，60-helpers.js）；
//   ② `tickerRulesParseOf`：合法 JSON / 非法 JSON / 非数组 / find 空 / 正则非法 / 超 20 条截断 /
//      replace 非字符串 —— 全部**静默降级**，绝不抛；
//   ③ `tickerRuleApplyOf`：顺序生效、全局替换、坏规则跳过、空规则原样、反向引用、
//      **替换串里的 %变量% 展开**（大小写不敏感 / 修饰符 / 与 $1 混用 / 未知变量原样）；
//   ④ `tickerFormatOf`：trim / 空或非字符串 ⇒ 默认 / 超长截断 200 码点；
//   ⑤ 变量表 `tickerFormatVarsOf`：**CamelCase 键**逐变量取值（结束 / 开始两个方向、未知 side/kind）、
//      新增时间类变量（Date / Weekday / Month / Day / Today / StartTime / EndTime / StartClock /
//      EndClock：本机时区、取不到 ⇒ 空串）；小写老键不再出现在变量表里；
//   ⑥ `tickerFormatApplyOf`：默认模板逐字 / 未知变量原样 / **大小写不敏感** / `#N` 按码点截断 /
//      `!` 去末尾括号与标点 / 空模板回落默认 / 纯文本模板照原样 / 新增变量展开；
//   ⑦ `tickerSlidesOf` 收 `{ format, rules }`：**不传 opts 时与旧版逐字相同**（手写字面量 golden）、
//      自定义格式 ⇒ `textChanged` + 单盒文本、规则在格式之后生效、**替换串变量**、ariaText 语义；
//   ⑧ 配置键**三处齐** + 面板接线 + 设置页结构（折叠 / 预览 / 变量说明 / 高级正则）
//      + **失焦修复的静态接线断言**（commit 前不再 setDraft(null)）+ 反向守卫；
//   ⑨ `tickerFormatPreviewOf`：设置页实时预览的纯函数（模板 + 规则 + 变量 → 整行）。
//
// ⑩ 反向证明（人工实跑，见交付报告）：
//    · 把 `tickerFormatVarsOf` 的键改回小写 / 把查找改成大小写敏感 ⇒ ⑤⑥ 变红；
//    · 把 `tickerRuleApplyOf` 的替换串变量展开去掉（或不传第 3 参）⇒ ③⑦ 变红。

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { check, section } from "./harness.mjs";
import { T, readComponentsSource } from "./load.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
// 本地正午 + N 天（开始方向的状态只比本机日历日；显式构造，跨时区结果一致）。
function localNoonPlusDays(baseTs, days) {
	const d = new Date(baseTs);
	d.setDate(d.getDate() + days);
	d.setHours(12, 0, 0, 0);
	return d.getTime();
}
// 本机时区的格式化助手（与 60-helpers.js 的 tickerPad2Of / tickerClockPartsOf 口径一致）：
// 这里只用来算**期望值**，不参与被测实现。
const pad2 = (n) => (n < 10 ? "0" + n : String(n));
const dateOf = (ts) => { const d = new Date(ts); return pad2(d.getMonth() + 1) + "-" + pad2(d.getDate()); };
const clockOf = (ts) => { const d = new Date(ts); return pad2(d.getHours()) + ":" + pad2(d.getMinutes()); };
const dateTimeOf = (ts) => dateOf(ts) + " " + clockOf(ts);
const weekdayOf = (ts) => "周" + "日一二三四五六"[new Date(ts).getDay()];
// 从源码里切出一个函数体（静态接线断言用；找不到 ⇒ 空串，断言自然变红）。
function fnBodyOf(src, name) {
	const i = src.indexOf("const " + name + " = ");
	if (i < 0) return "";
	const j = src.indexOf("\n\t\t\t};", i);
	return j < 0 ? "" : src.slice(i, j);
}

export default function runSidebarCustom() {
	section("侧栏按钮文字自定义 + 轮播格式模板（变量）+ 高级正则替换");
	const {
		buttonTitleOf, tickerRulesParseOf, tickerRuleApplyOf,
		tickerSlidesOf, tickerFormatOf, tickerFormatVarsOf, tickerFormatApplyOf, tickerFormatPreviewOf,
		tickerFormatDefault, DEFAULT_SETTINGS
	} = T;
	const NOW = Date.UTC(2026, 11, 3, 4, 0);   // 2026-12-03 12:00 +08（只用相对毫秒差，时区无关）
	const H = 3600000;
	const D = 86400000;

	// ── ① buttonTitleOf ────────────────────────────────────────────────────────
	{
		check("① 默认值 = DEFAULT_SETTINGS.buttonTitle（「二游日历」）",
			DEFAULT_SETTINGS.buttonTitle === "二游日历" && buttonTitleOf(undefined) === "二游日历" && buttonTitleOf(null) === "二游日历");
		check("① 非字符串（数字 / 对象 / 布尔）⇒ 默认",
			buttonTitleOf(42) === "二游日历" && buttonTitleOf({}) === "二游日历" && buttonTitleOf(false) === "二游日历");
		check("① 空串 / 全空白 ⇒ 默认（不能把按钮文字清成空）",
			buttonTitleOf("") === "二游日历" && buttonTitleOf("   ") === "二游日历" && buttonTitleOf("\t\n\u3000") === "二游日历");
		check("① trim：首尾空白去掉",
			buttonTitleOf("  二游日历  ") === "二游日历" && buttonTitleOf("\u3000我的日历\t") === "我的日历");
		check("① 连续空白压成一个（中间的全角空格也算空白）",
			buttonTitleOf("二游   日历") === "二游 日历" && buttonTitleOf("二游\u3000\u3000日历") === "二游 日历");
		check("① 控制字符（C0 / DEL / C1）换成空格、不留在结果里",
			buttonTitleOf("二游\u0000日历") === "二游 日历"
			&& buttonTitleOf("a\u007fb") === "a b"
			&& buttonTitleOf("a\u0085b") === "a b"
			&& buttonTitleOf("\u0001\u0002\u0003") === "二游日历");
		// 超长：16 个码点截断（面板 CSS 有省略号，但设置页与按钮读同一份值，先截在源头）
		const long = "一二三四五六七八九十甲乙丙丁戊己庚辛壬癸";
		const cut = buttonTitleOf(long);
		check("① 超长按**码点**截到 16（不按 UTF-16 单元切）",
			[...long].length === 20 && cut === "一二三四五六七八九十甲乙丙丁戊己" && [...cut].length === 16, cut);
		check("① 超长截断不会把 emoji 切成半个代理对",
			buttonTitleOf("🎮".repeat(20)) === "🎮".repeat(16)
			&& [...buttonTitleOf("🎮".repeat(20))].length === 16);
		check("① 截断后若尾部是空格再去掉（不会留下悬空空白）",
			buttonTitleOf("一二三四五六七八九十甲乙丙丁戊 己") === "一二三四五六七八九十甲乙丙丁戊");
	}

	// ── ② tickerRulesParseOf ──────────────────────────────────────────────────
	{
		const json = JSON.stringify([
			{ find: "^(.+?)\\s*·\\s*(.+)$", replace: "$2 · $1" },
			{ find: "[「」]", replace: "" }
		]);
		check("② 合法 JSON ⇒ 逐条原样保留（含反向引用写法，不在这里 trim find）",
			JSON.stringify(tickerRulesParseOf(json)) === json, JSON.stringify(tickerRulesParseOf(json)));
		check("② 输入不是字符串 ⇒ []（缺失 / null / 数字 / 已经解析好的数组都不认）",
			tickerRulesParseOf(undefined).length === 0 && tickerRulesParseOf(null).length === 0
			&& tickerRulesParseOf(42).length === 0 && tickerRulesParseOf([{ find: "a", replace: "" }]).length === 0);
		check("② 空串 / 全空白 ⇒ []（出厂默认就是「不替换」）",
			tickerRulesParseOf("").length === 0 && tickerRulesParseOf("   ").length === 0);
		check("② 非法 JSON ⇒ []（静默降级，不抛）",
			tickerRulesParseOf("{oops").length === 0 && tickerRulesParseOf("not json").length === 0);
		check("② 解析结果不是数组 ⇒ []（对象 / 字符串 / null / 数字）",
			tickerRulesParseOf('{"find":"a","replace":"b"}').length === 0
			&& tickerRulesParseOf('"abc"').length === 0
			&& tickerRulesParseOf("null").length === 0
			&& tickerRulesParseOf("42").length === 0);
		check("② find 空 / 全空白 ⇒ 丢弃",
			tickerRulesParseOf(JSON.stringify([{ find: "", replace: "x" }, { find: "   ", replace: "x" }])).length === 0);
		check("② find 不是字符串 ⇒ 丢弃；replace 不是字符串 ⇒ 丢弃（replace 空串合法 = 删除）",
			JSON.stringify(tickerRulesParseOf(JSON.stringify([
				{ find: 1, replace: "x" },
				{ find: "a", replace: 1 },
				{ find: "b" },
				{ find: "c", replace: "" }
			]))) === JSON.stringify([{ find: "c", replace: "" }]));
		check("② 正则编译不过的条目丢弃，其余保留（坏一条不影响别人）",
			JSON.stringify(tickerRulesParseOf(JSON.stringify([
				{ find: "(", replace: "x" },
				{ find: "[z-a]", replace: "y" },
				{ find: "a", replace: "b" }
			]))) === JSON.stringify([{ find: "a", replace: "b" }]));
		check("② 上界：超过 20 条只留前 20 条（顺序不变）",
			(() => {
				const many = Array.from({ length: 25 }, (_, i) => ({ find: "r" + i, replace: "" }));
				const out = tickerRulesParseOf(JSON.stringify(many));
				return out.length === 20 && out[0].find === "r0" && out[19].find === "r19";
			})());
		check("② 脏条目（null / 字符串 / 数组）丢弃，不抛",
			JSON.stringify(tickerRulesParseOf(JSON.stringify([null, "x", [], 1, { find: "a", replace: "b" }])))
				=== JSON.stringify([{ find: "a", replace: "b" }]));
		// 2026-12-04：替换串现在是**模板** —— 解析层不管变量，原样保留（展开在应用层做）。
		check("② 替换串里的 %变量% 原样保留（解析层不展开、也不丢弃）",
			JSON.stringify(tickerRulesParseOf(JSON.stringify([{ find: "^(.+) · (.+)$", replace: "%Status% · %Name%" }])))
				=== JSON.stringify([{ find: "^(.+) · (.+)$", replace: "%Status% · %Name%" }]));
	}

	// ── ③ tickerRuleApplyOf（第 3 参 = 变量表）──────────────────────────────────
	{
		check("③ 空规则 / 非数组规则 ⇒ 原样返回（不替换）",
			tickerRuleApplyOf("耀嘉音 · 3 小时", []) === "耀嘉音 · 3 小时"
			&& tickerRuleApplyOf("耀嘉音 · 3 小时", null) === "耀嘉音 · 3 小时"
			&& tickerRuleApplyOf("耀嘉音 · 3 小时", "x") === "耀嘉音 · 3 小时");
		check("③ 全局替换：一行里多个匹配都换（不是只换第一个）",
			tickerRuleApplyOf("a-a-a", [{ find: "a", replace: "b" }]) === "b-b-b");
		check("③ 按顺序生效：后一条能看到前一条的结果",
			tickerRuleApplyOf("a", [{ find: "a", replace: "b" }, { find: "b", replace: "c" }]) === "c");
		check("③ 坏规则（编译不过）跳过，其余照常执行",
			tickerRuleApplyOf("abc", [{ find: "(", replace: "x" }, { find: "b", replace: "B" }]) === "aBc");
		check("③ 反向引用可用（$1 / $2）—— 「对调 / 只留一半」靠它",
			tickerRuleApplyOf("耀嘉音 · 3 小时", [{ find: "^(.+?)\\s*·\\s*(.+)$", replace: "$2 · $1" }]) === "3 小时 · 耀嘉音");
		check("③ 单条规则抛错不影响结果类型（脏 text 也返回字符串）",
			typeof tickerRuleApplyOf(null, []) === "string" && tickerRuleApplyOf(null, []) === "");

		// 2026-12-04：替换串也支持模板（先按这一格的变量展开，再做 replace）。
		const rankVars = { Name: "耀嘉音", Status: "3 小时", StatusFull: "还剩 3 小时", Game: "绝区零", Side: "卡池", Kind: "结束" };
		check("③ 替换串里的 %变量% 展开（用户点的例子：find `^(.+) · (.+)$` / replace `%Status% · %Name%`）",
			tickerRuleApplyOf("耀嘉音 · 3 小时", [{ find: "^(.+) · (.+)$", replace: "%Status% · %Name%" }], rankVars) === "3 小时 · 耀嘉音");
		check("③ 替换串里的变量名同样大小写不敏感（%status% / %STATUS% / %Status%）",
			tickerRuleApplyOf("x", [{ find: "x", replace: "%status%/%STATUS%/%Status%" }], rankVars) === "3 小时/3 小时/3 小时");
		check("③ 替换串里的修饰符照旧（%Name%#2 / %Name%!）",
			tickerRuleApplyOf("x", [{ find: "^x$", replace: "%Name%#2 · %Name%!" }], { Name: "耀嘉音（限时）" }) === "耀嘉 · 耀嘉音");
		check("③ $1 反向引用与 %变量% 混用",
			tickerRuleApplyOf("耀嘉音 · 3 小时", [{ find: "^(.+) · (.+)$", replace: "$2（%Side%）" }], rankVars) === "3 小时（卡池）");
		check("③ 替换串里的未知变量原样保留（不吞成空串）",
			tickerRuleApplyOf("x", [{ find: "x", replace: "%Nope%/%nope%#2" }], rankVars) === "%Nope%/%nope%#2");
		check("③ 不传第 3 参时替换串原样（老行为不变：无变量表 = 不展开）",
			tickerRuleApplyOf("a", [{ find: "a", replace: "%Name%" }]) === "%Name%"
			&& tickerRuleApplyOf("a", [{ find: "a", replace: "%Name%" }], null) === "%Name%");
	}

	// ── ④ tickerFormatOf：配置归一 ─────────────────────────────────────────────
	{
		check("④ 出厂默认模板 = \"%Name% · %Status%\"（CamelCase 规范写法；TICKER_FORMAT_DEFAULT / DEFAULT_SETTINGS 同一份）",
			tickerFormatDefault === "%Name% · %Status%" && DEFAULT_SETTINGS.tickerFormat === tickerFormatDefault);
		check("④ 老配置里存的 \"%name% · %status%\" 仍然合法（大小写不敏感，不用迁移）",
			tickerFormatOf("%name% · %status%") === "%name% · %status%"
			&& tickerFormatApplyOf("%name% · %status%", { name: "耀嘉音", status: "3 小时" }) === "耀嘉音 · 3 小时");
		check("④ 非字符串 / 缺失 ⇒ 默认模板",
			tickerFormatOf(undefined) === tickerFormatDefault && tickerFormatOf(null) === tickerFormatDefault
			&& tickerFormatOf(42) === tickerFormatDefault && tickerFormatOf([]) === tickerFormatDefault);
		check("④ 空串 / 全空白 ⇒ 默认模板（不能把格式清成空）",
			tickerFormatOf("") === tickerFormatDefault && tickerFormatOf("   ") === tickerFormatDefault
			&& tickerFormatOf("\t\n\u3000") === tickerFormatDefault);
		check("④ trim：首尾空白去掉",
			tickerFormatOf("  %Game% · %Name%  ") === "%Game% · %Name%"
			&& tickerFormatOf("\u3000%Name%\t") === "%Name%");
		check("④ 超长截断到 200 个**码点**（不按 UTF-16 单元切）",
			tickerFormatOf("a".repeat(250)) === "a".repeat(200)
			&& [...tickerFormatOf("🎮".repeat(220))].length === 200
			&& tickerFormatOf("🎮".repeat(220)).length === 400);
		check("④ 纯文本模板原样保留（模板是用户自由写的，不强制含变量）",
			tickerFormatOf("  二游日历  ") === "二游日历");
	}

	// ── ⑤ tickerFormatVarsOf：变量取值（CamelCase 键）─────────────────────────
	{
		const endItem = {
			key: "a:gacha", id: "a", gameId: "a", side: "gacha", name: "绝区零", title: "耀嘉音",
			startTs: NOW - 2 * H, endTs: NOW + 3 * D + 2 * H, kind: "end"
		};
		const endVars = tickerFormatVarsOf(endItem, NOW);
		check("⑤ 结束方向变量表：CamelCase 键逐字取值（名称 / 状态 / 游戏 / 类型 / 方向 / 剩余）",
			JSON.stringify(endVars) === JSON.stringify({
				Name: "耀嘉音", Status: "3 天", StatusFull: "还剩 3 天", Game: "绝区零",
				Side: "卡池", Kind: "结束", Days: "3", Hours: "2", Mins: "0", Remain: "3天2时",
				Date: dateOf(NOW), Weekday: weekdayOf(NOW),
				Month: pad2(new Date(NOW).getMonth() + 1), Day: pad2(new Date(NOW).getDate()),
				Today: "3 天后",
				StartTime: dateTimeOf(NOW - 2 * H), EndTime: dateTimeOf(NOW + 3 * D + 2 * H),
				StartClock: clockOf(NOW - 2 * H), EndClock: clockOf(NOW + 3 * D + 2 * H)
			}), JSON.stringify(endVars));
		check("⑤ 变量表键全是 CamelCase（不再输出小写键）+ 键集合固定 19 个",
			Object.keys(endVars).length === 19 && Object.keys(endVars).every((k) => /^[A-Z][A-Za-z]*$/.test(k)),
			Object.keys(endVars).join(","));
		// 45 分：Days/Hours 是 "0"（适用但为 0），Mins 是数字串；合计只写「45分」。
		const vars45 = tickerFormatVarsOf({ ...endItem, endTs: NOW + 45 * 60000 }, NOW);
		check("⑤ 不足 1 小时：Days/Hours 为 \"0\"、Mins 为 \"45\"、Remain =「45分」",
			vars45.Days === "0" && vars45.Hours === "0" && vars45.Mins === "45" && vars45.Remain === "45分");
		// 3 天整：合计不写「3天0时」。
		check("⑤ 整 3 天：Remain =「3天」（不拼 0 时 0 分）",
			tickerFormatVarsOf({ ...endItem, endTs: NOW + 3 * D }, NOW).Remain === "3天");
		// 2 小时 30 分：按 时/分 拼。
		check("⑤ 2 小时 30 分：Remain =「2时30分」",
			tickerFormatVarsOf({ ...endItem, endTs: NOW + 2 * H + 30 * 60000 }, NOW).Remain === "2时30分");
		// 开始方向：剩余三件套与合计都空；完整状态 = 状态（开始方向不带「还剩」）；
		// Today 取 startTs 那一天（localNoonPlusDays 构造 ⇒ 恒为「2 天后」）。
		const startItem = {
			key: "b:gacha", id: "b", gameId: "b", side: "gacha", name: "星塔旅人", title: "限定寻访",
			startTs: localNoonPlusDays(NOW, 2), endTs: 0, kind: "start"
		};
		const startVars = tickerFormatVarsOf(startItem, NOW);
		check("⑤ 开始方向：状态「2 天后开池」、完整状态与之相同、剩余三件套与合计都是空串、Today =「2 天后」",
			startVars.Status === "2 天后开池" && startVars.StatusFull === "2 天后开池"
			&& startVars.Days === "" && startVars.Hours === "" && startVars.Mins === "" && startVars.Remain === ""
			&& startVars.Side === "卡池" && startVars.Kind === "开始" && startVars.Today === "2 天后",
			JSON.stringify(startVars));
		check("⑤ 活动侧开始方向：状态 =「2 天后开始」、类型 =「活动」",
			(() => {
				const v = tickerFormatVarsOf({ ...startItem, side: "event" }, NOW);
				return v.Status === "2 天后开始" && v.StatusFull === "2 天后开始" && v.Side === "活动";
			})());
		// 未知 side / kind：映射类变量是空串（但名称/状态仍可用）。
		const unknownVars = tickerFormatVarsOf({ title: "某个条目", kind: "", side: "", endTs: NOW + H }, NOW);
		check("⑤ 未知 side / kind：%Side% / %Kind% 是空串，剩余三件套也空（没有结束方向），Today 空",
			unknownVars.Side === "" && unknownVars.Kind === "" && unknownVars.Days === ""
			&& unknownVars.Hours === "" && unknownVars.Mins === "" && unknownVars.Remain === "" && unknownVars.Today === ""
			&& unknownVars.Name === "某个条目" && unknownVars.Status === "1 小时");
		check("⑤ 名称回退链与 tickerCaptionOf 一致（无 title ⇒ 游戏名 ⇒ 兜底「某个游戏」）",
			tickerFormatVarsOf({ name: "绝区零", kind: "end", endTs: NOW + H }, NOW).Name === "绝区零"
			&& tickerFormatVarsOf({ kind: "end", endTs: NOW + H }, NOW).Name === "某个游戏");
		// 时间类变量：本机时区、取不到 ⇒ 空串（不编 1970 年的日期）。
		const noStart = tickerFormatVarsOf({ name: "绝区零", kind: "end", endTs: NOW + H }, NOW);
		check("⑤ 没有 startTs ⇒ StartTime / StartClock 是空串",
			noStart.StartTime === "" && noStart.StartClock === "" && noStart.EndTime === dateTimeOf(NOW + H));
		const nullStart = tickerFormatVarsOf({ name: "绝区零", kind: "end", startTs: null, endTs: NOW + H }, NOW);
		check("⑤ startTs = null（真实数据里的「起点未知」）⇒ 同样空串",
			nullStart.StartTime === "" && nullStart.StartClock === "");
		const noNow = tickerFormatVarsOf({ name: "绝区零", kind: "end", endTs: NOW + H }, NaN);
		check("⑤ nowTs 无效 ⇒ Date / Weekday / Month / Day / Today 都是空串（不抛）",
			noNow.Date === "" && noNow.Weekday === "" && noNow.Month === "" && noNow.Day === "" && noNow.Today === "");
		// %Status% / %StatusFull% 的区别（用 CamelCase 模板写法）。
		check("⑤ %Status% 不带「还剩」、%StatusFull% 带（结束方向）",
			tickerFormatApplyOf("%Status%", endVars) === "3 天"
			&& tickerFormatApplyOf("%StatusFull%", endVars) === "还剩 3 天");
	}

	// ── ⑥ tickerFormatApplyOf：展开 / 修饰符 / 回退 ─────────────────────────────
	{
		const vars = { name: "耀嘉音", status: "3 小时", statusFull: "还剩 3 小时", game: "绝区零", side: "卡池", kind: "结束" };
		check("⑥ 默认模板展开 = 旧版拼法（名称 + 「 · 」 + 状态）",
			tickerFormatApplyOf("%name% · %status%", vars) === "耀嘉音 · 3 小时"
			&& tickerFormatApplyOf(undefined, vars) === "耀嘉音 · 3 小时"
				&& tickerFormatApplyOf("", vars) === "耀嘉音 · 3 小时"
				&& tickerFormatApplyOf(42, vars) === "耀嘉音 · 3 小时");
		check("⑥ 多变量 + 自由排布（用户想怎么排就怎么排）",
			tickerFormatApplyOf("%status% · %game% · %name%", vars) === "3 小时 · 绝区零 · 耀嘉音"
			&& tickerFormatApplyOf("%name%（%side%）", vars) === "耀嘉音（卡池）");
		check("⑥ 未知变量**原样保留**（不悄悄吞成空串）",
			tickerFormatApplyOf("%Name% / %nope% / %name%", vars) === "耀嘉音 / %nope% / 耀嘉音");
		check("⑥ 变量名**大小写不敏感**：%Name% / %name% / %NAME% 都能展开",
			tickerFormatApplyOf("%Name%/%name%/%NAME%", { name: "耀嘉音" }) === "耀嘉音/耀嘉音/耀嘉音");
		check("⑥ 变量名大小写不敏感：CamelCase 变量表 + 小写模板（老模板不用改）",
			tickerFormatApplyOf("%name% · %status%", { Name: "耀嘉音", Status: "3 小时" }) === "耀嘉音 · 3 小时"
			&& tickerFormatApplyOf("%Name% · %Status%", vars) === "耀嘉音 · 3 小时");
		check("⑥ 未知变量的修饰符也一起原样保留",
			tickerFormatApplyOf("%nope%#8 %nope%!", { name: "X" }) === "%nope%#8 %nope%!");
		check("⑥ 纯文本模板（没有变量）照原样输出",
			tickerFormatApplyOf("二游日历", {}) === "二游日历"
			&& tickerFormatApplyOf("今天 · 明天", vars) === "今天 · 明天");
		check("⑥ 变量值为空串 ⇒ 就展开成空串（不保留 %var%）",
			tickerFormatApplyOf("[%kind%]", { kind: "" }) === "[]");
		// 默认模板 + 状态为空 ⇒ 只输出名称（旧版 status 恒非空，这里只是不留悬空分隔符）。
		check("⑥ 默认模板下状态为空 ⇒ 只输出名称（不留「名称 · 」）",
			tickerFormatApplyOf("%name% · %status%", { name: "某个游戏", status: "" }) === "某个游戏"
			&& tickerFormatApplyOf("%Name% · %Status%", { Name: "某个游戏", Status: "" }) === "某个游戏");
		// #N：按码点截断
		check("⑥ %Name%#4 只保留前 4 个码点",
			tickerFormatApplyOf("%Name%#4", { Name: "一二三四五六七八" }) === "一二三四");
		check("⑥ %Name%#3 对 emoji 按**码点**切（不会切出半个代理对）",
			tickerFormatApplyOf("%Name%#3", { Name: "🎮🎮🎮🎮🎮" }) === "🎮🎮🎮"
			&& [...tickerFormatApplyOf("%Name%#3", { Name: "🎮🎮🎮🎮🎮" })].length === 3);
		check("⑥ %Name%#2 对生僻字（SIP 代理对）同样按码点切",
			tickerFormatApplyOf("%Name%#2", { Name: "𠮷𠮷𠮷" }) === "𠮷𠮷"
			&& tickerFormatApplyOf("%Name%#2", { Name: "𠮷𠮷𠮷" }).length === 4);
		check("⑥ #N 超过实际长度 ⇒ 原样全保留",
			tickerFormatApplyOf("%Name%#20", { Name: "耀嘉音" }) === "耀嘉音");
		check("⑥ #N 超过 3 位不当下标（整段留在行里，不悄悄截成前 123 个码点）",
			tickerFormatApplyOf("%Name%#1234", { Name: "耀嘉音" }) === "耀嘉音#1234");
		// !：去末尾括号 + 末尾标点，再 trim
		check("⑥ %Name%! 去掉末尾全角括号内容",
			tickerFormatApplyOf("%Name%!", { Name: "原神（限时）" }) === "原神");
		check("⑥ %Name%! 半角括号同样去掉",
			tickerFormatApplyOf("%Name%!", { Name: "原神(UP)" }) === "原神");
		check("⑥ %Name%! 去掉末尾标点（省略号 / 逗号 / 分号）",
			tickerFormatApplyOf("%Name%!", { Name: "原神庆典…" }) === "原神庆典"
			&& tickerFormatApplyOf("%Name%!", { Name: "原神，" }) === "原神"
			&& tickerFormatApplyOf("%Name%!", { Name: "原神；" }) === "原神");
		check("⑥ %Name%! 括号与标点同时存在（先掉标点再掉括号）",
			tickerFormatApplyOf("%Name%!", { Name: "原神（限时）…" }) === "原神");
		check("⑥ %Name%! 去完再 trim（括号后面跟空格也认得）",
			tickerFormatApplyOf("%Name%!", { Name: "  原神（限时）  " }) === "原神");
		check("⑥ %Name%! 不会误伤名称主体 / 开头括号",
			tickerFormatApplyOf("%Name%!", { Name: "「养成奖励」碎片追加活动" }) === "「养成奖励」碎片追加活动"
			&& tickerFormatApplyOf("%Name%!", { Name: "原神，特别篇" }) === "原神，特别篇");
		check("⑥ 截断与去尾巴可以组合用在同一个模板里",
			tickerFormatApplyOf("%Name%! # %Name%#2", { Name: "原神（限时）…" }) === "原神 # 原神");
		// 2026-12-04 新增变量：这里用固定的完整变量表逐项钉住（取值来源见 ⑤）。
		const fullVars = {
			Name: "耀嘉音", Status: "3 小时", StatusFull: "还剩 3 小时", Game: "绝区零", Side: "卡池", Kind: "结束",
			Days: "0", Hours: "3", Mins: "0", Remain: "3时",
			Date: "12-03", Weekday: "周四", Month: "12", Day: "03", Today: "今天",
			StartTime: "12-03 10:00", EndTime: "12-03 15:00", StartClock: "10:00", EndClock: "15:00"
		};
		check("⑥ 新增变量展开（Date / Weekday / Month / Day / Today）",
			tickerFormatApplyOf("%Date% %Weekday% %Month%/%Day%", fullVars) === "12-03 周四 12/03"
			&& tickerFormatApplyOf("%Today% · %Name%", fullVars) === "今天 · 耀嘉音");
		check("⑥ 新增变量展开（StartTime / EndTime / StartClock / EndClock）",
			tickerFormatApplyOf("%StartTime% ~ %EndTime%", fullVars) === "12-03 10:00 ~ 12-03 15:00"
			&& tickerFormatApplyOf("%StartClock% ~ %EndClock%", fullVars) === "10:00 ~ 15:00");
		check("⑥ 新变量的修饰符照样生效（%StartTime%#5 / %Date%#2）",
			tickerFormatApplyOf("%StartTime%#5", fullVars) === "12-03"
			&& tickerFormatApplyOf("%Date%#2", fullVars) === "12");
	}

	// ── ⑦ tickerSlidesOf({ format, rules }) ────────────────────────────────────
	{
		const due = [
			{ key: "a:gacha", id: "a", gameId: "a", side: "gacha", name: "绝区零", title: "耀嘉音", gameIcon: "https://cdn.example/a.png", startTs: NOW - 2 * H, endTs: NOW + 3 * H, kind: "end" },
			{ key: "b:event", id: "b", gameId: "b", side: "event", name: "星塔旅人", title: "「养成奖励」碎片追加活动", startTs: NOW - 2 * H, endTs: NOW + 45 * 60000, kind: "end" }
		];
		// golden 是**手写字面量**：旧行为（不传 opts）的每一格形状，一个键都不能多/少。
		const golden = JSON.stringify([
			{
				gameId: "a", gameIcon: "https://cdn.example/a.png", gameName: "绝区零", itemName: "耀嘉音",
				statusText: "3 小时", text: "耀嘉音 · 3 小时", ariaText: "耀嘉音 · 还剩 3 小时", kind: "end"
			},
			{
				gameId: "b", gameIcon: "", gameName: "星塔旅人", itemName: "「养成奖励」碎片追加活动",
				statusText: "45 分", text: "「养成奖励」碎片追加活动 · 45 分",
				ariaText: "「养成奖励」碎片追加活动 · 还剩 45 分", kind: "end"
			}
		]);
		check("⑦ golden：不传第 3 参时输出与旧版**逐字相同**",
			JSON.stringify(tickerSlidesOf(due, NOW)) === golden, JSON.stringify(tickerSlidesOf(due, NOW)));
		check("⑦ golden：显式传默认格式 / 传脏 opts（[] / 字符串）也与旧版逐字相同",
			JSON.stringify(tickerSlidesOf(due, NOW, { format: tickerFormatDefault })) === golden
			&& JSON.stringify(tickerSlidesOf(due, NOW, { format: "%name% · %status%" })) === golden
			&& JSON.stringify(tickerSlidesOf(due, NOW, { format: "%Name% · %Status%" })) === golden
			&& JSON.stringify(tickerSlidesOf(due, NOW, [])) === golden
			&& JSON.stringify(tickerSlidesOf(due, NOW, "nope")) === golden);
		check("⑦ 默认配置下**没有 textChanged 键**（对象形状与旧版一致）",
			tickerSlidesOf(due, NOW, { format: tickerFormatDefault, rules: [] }).every((s) => !("textChanged" in s))
			&& tickerSlidesOf(due, NOW).every((s) => !("textChanged" in s)));

		// 自定义格式 ⇒ 单盒文本 + textChanged；其余字段（名称 / 状态 / 图标 / 方向）原样。
		const swapped = tickerSlidesOf(due, NOW, { format: "%status% · %name%", rules: [] });
		check("⑦ 自定义格式生效：`耀嘉音 · 3 小时` ⇒ `3 小时 · 耀嘉音`，并带 textChanged",
			swapped[0].text === "3 小时 · 耀嘉音" && swapped[0].textChanged === true, swapped[0].text);
		check("⑦ 自定义格式只改文本：itemName / statusText / gameId / gameIcon / kind 原样",
			swapped[0].itemName === "耀嘉音" && swapped[0].statusText === "3 小时"
			&& swapped[0].gameId === "a" && swapped[0].gameIcon === "https://cdn.example/a.png" && swapped[0].kind === "end");
		check("⑦ 自定义格式的 ariaText：同一模板、%Status% 取完整状态（读屏「还剩」）",
			swapped[0].ariaText === "还剩 3 小时 · 耀嘉音", swapped[0].ariaText);

		// 规则：在模板展开**之后**按顺序作用于整行（拿模板产出的字去匹配才算数）。
		const fmtThenRule = tickerSlidesOf(due, NOW, {
			format: "%Side% · %Name%",
			rules: [{ find: "^卡池", replace: "池" }]
		});
		check("⑦ 规则在格式之后生效（能匹配到模板刚刚产出的「卡池」）",
			fmtThenRule[0].text === "池 · 耀嘉音" && fmtThenRule[0].textChanged === true, fmtThenRule[0].text);
		const orderRules = tickerSlidesOf(due, NOW, {
			format: "%Name%",
			rules: [{ find: "耀嘉音", replace: "ZZZ" }, { find: "ZZZ", replace: "最终" }]
		});
		check("⑦ 多条规则按顺序串起来（后一条能看到前一条的结果）",
			orderRules[0].text === "最终" && orderRules[0].textChanged === true);
		const mixed = tickerSlidesOf(due, NOW, { rules: [{ find: "耀嘉音", replace: "ZZZ" }] });
		check("⑦ 只改格式不改模板时，textChanged 只出现在命中那一格（未命中格没有这个键）",
			mixed[0].text === "ZZZ · 3 小时" && mixed[0].textChanged === true
			&& mixed[1].textChanged === undefined && !("textChanged" in mixed[1]),
			JSON.stringify(mixed.map((s) => Object.keys(s))));
		const swapRules = [{ find: "^(.+?)\\s*·\\s*(.+)$", replace: "$2 · $1" }];
		check("⑦ 旧用法（只给规则）仍可整行重排，ariaText 同步",
			tickerSlidesOf(due, NOW, { rules: swapRules })[0].text === "3 小时 · 耀嘉音"
			&& tickerSlidesOf(due, NOW, { rules: swapRules })[0].ariaText === "还剩 3 小时 · 耀嘉音");
		// 2026-12-04：替换串也是模板 —— 变量按**这一格**展开（%Status% / %Name% 各取各的）。
		const swapByVars = tickerSlidesOf(due, NOW, {
			rules: [{ find: "^(.+) · (.+)$", replace: "%Status% · %Name%" }]
		});
		check("⑦ 规则替换串里的变量按这一格展开（用户点的例子）",
			swapByVars[0].text === "3 小时 · 耀嘉音" && swapByVars[0].textChanged === true, swapByVars[0].text);
		check("⑦ 替换串里的变量在 ariaText 上用完整状态（「还剩 3 小时 · 耀嘉音」）",
			swapByVars[0].ariaText === "还剩 3 小时 · 耀嘉音", swapByVars[0].ariaText);
		const mixedRef = tickerSlidesOf(due, NOW, {
			rules: [{ find: "^(.+) · (.+)$", replace: "$2（%Side%）" }]
		});
		check("⑦ $1 反向引用与 %变量% 混用（规则替换串）",
			mixedRef[0].text === "3 小时（卡池）", mixedRef[0].text);
		const caseInsensitiveRule = tickerSlidesOf(due, NOW, {
			rules: [{ find: "耀嘉音", replace: "%name%/%NAME%" }]
		});
		check("⑦ 替换串变量大小写不敏感（%name% / %NAME%）",
			caseInsensitiveRule[0].text === "耀嘉音/耀嘉音 · 3 小时", caseInsensitiveRule[0].text);
		const unknownInRule = tickerSlidesOf(due, NOW, { rules: [{ find: "^", replace: "[%Nope%] " }] });
		check("⑦ 替换串里的未知变量原样保留（不吞成空串）",
			unknownInRule[0].text === "[%Nope%] 耀嘉音 · 3 小时", unknownInRule[0].text);
		const miss = tickerSlidesOf(due, NOW, { rules: [{ find: "^ZZZ", replace: "x" }] });
		check("⑦ 规则一条都没命中 ⇒ 与旧版逐字相同、没有 textChanged 键",
			JSON.stringify(miss) === golden && miss.every((s) => !("textChanged" in s)));
		const bad = tickerSlidesOf(due, NOW, { rules: [{ find: "(", replace: "x" }] });
		check("⑦ 坏正则（编译不过）静默跳过，行保持原样", JSON.stringify(bad) === golden);
		const underscore = tickerSlidesOf(due, NOW, { rules: [{ find: " ", replace: "_" }] });
		check("⑦ 全局替换作用在**整行**（名称与状态里的匹配都换）",
			underscore[0].text === "耀嘉音_·_3_小时" && underscore[0].textChanged === true, underscore[0].text);
		// 「状态补还剩」只命中按钮那份：ariaText 本来就带「还剩」，不许出现「还剩 还剩」。
		const addRules = [{ find: "^(.+? · )([0-9]+)(?= (?:天|小时|分)$)", replace: "$1还剩 $2" }];
		const added = tickerSlidesOf(due, NOW, { rules: addRules });
		check("⑦ 规则只命中按钮文本时，ariaText 保持原句（不会出现「还剩 还剩」）",
			added[0].text === "耀嘉音 · 还剩 3 小时" && added[0].ariaText === "耀嘉音 · 还剩 3 小时",
			JSON.stringify([added[0].text, added[0].ariaText]));
		// 格式里直接写 %statusFull%：按钮上也显示完整句（用户自由），aria 同一句。
		const full = tickerSlidesOf(due, NOW, { format: "%Name% · %StatusFull%" });
		check("⑦ 模板可以直接用 %StatusFull%（按钮上也「还剩」，aria 不受二次替换影响）",
			full[0].text === "耀嘉音 · 还剩 3 小时" && full[0].ariaText === "耀嘉音 · 还剩 3 小时"
			&& full[0].textChanged === true);
		// 模板截断（#N）在 slide 上也生效
		const clipped = tickerSlidesOf(due, NOW, { format: "%Name%#2 · %Status%#2" });
		check("⑦ 模板修饰符在整格文本上生效（%Name%#2 ⇒ 前 2 码点）",
			clipped[0].text === "耀嘉 · 3 " && clipped[0].textChanged === true, clipped[0].text);
		// 新增时间类变量在 slide 上也能用（本机时区；NOW 的日期 / 星期两个时区下相同）。
		const dated = tickerSlidesOf(due, NOW, { format: "%Weekday% %Date% %Name% · %EndClock%" });
		check("⑦ 新增时间变量在整格文本上生效（Weekday / Date / EndClock）",
			dated[0].text === weekdayOf(NOW) + " " + dateOf(NOW) + " 耀嘉音 · " + clockOf(NOW + 3 * H),
			dated[0].text);
	}

	// ── ⑧ 配置键三处齐 + 面板 / 设置页接线 + 失焦修复静态断言 + 反向守卫 ────────
	{
		const comp = readComponentsSource();
		const cfgSrc = readFileSync(path.join(REPO, "src", "client", "10-config.js"), "utf8");
		const ehSrc = readFileSync(path.join(REPO, "src", "client", "engine-head.js"), "utf8");
		const helperSrc = readFileSync(path.join(REPO, "src", "client", "60-helpers.js"), "utf8");
		const hostSrc = readFileSync(path.join(REPO, "src", "index.js"), "utf8");
		const pluginSrc = readFileSync(path.join(REPO, "src", "client", "90-plugin.js"), "utf8");

		// ① DEFAULT_SETTINGS（10-config.js）
		check("⑧ DEFAULT_SETTINGS：buttonTitle「二游日历」/ tickerFormat 默认模板 / tickerRules 默认空串",
			T.DEFAULT_SETTINGS.buttonTitle === "二游日历"
			&& T.DEFAULT_SETTINGS.tickerFormat === "%Name% · %Status%"
			&& T.DEFAULT_SETTINGS.tickerRules === "");
		check("⑧ 10-config.js 里三个键逐字存在（默认值是同一份真源）",
			/buttonTitle:\s*"二游日历"/.test(cfgSrc) && /tickerFormat:\s*"%Name% · %Status%"/.test(cfgSrc)
			&& /tickerRules:\s*""/.test(cfgSrc));
		check("⑧ 60-helpers.js 的 TICKER_FORMAT_DEFAULT 与三处默认值逐字一致（同一个字面量）",
			/const TICKER_FORMAT_DEFAULT = "%Name% · %Status%";/.test(helperSrc));
		// ② 引擎 CONFIG_KEYS（engine-head.js）——与 cases-rule-lint 同一套解析口径
		const ci = ehSrc.indexOf("const CONFIG_KEYS = [");
		const cfgKeys = ci >= 0 ? [...ehSrc.slice(ci, ehSrc.indexOf("];", ci)).matchAll(/"([A-Za-z_$][\w$]*)"/g)].map((m) => m[1]) : [];
		check("⑧ 引擎 CONFIG_KEYS 含 buttonTitle / tickerFormat / tickerRules（漏了 = 设置页写了引擎读不到）",
			cfgKeys.includes("buttonTitle") && cfgKeys.includes("tickerFormat") && cfgKeys.includes("tickerRules"), cfgKeys.join(","));
		// ③ 宿主 Cordis schema（src/index.js）：三个键都要有 default 且 .volatile()
		check("⑧ src/index.js schema：buttonTitle = z.string().default(\"二游日历\").volatile()",
			/buttonTitle:\s*z\.string\(\)\.default\("二游日历"\)\.volatile\(\)/.test(hostSrc));
		check("⑧ src/index.js schema：tickerFormat = z.string().default(\"%Name% · %Status%\").volatile()",
			/tickerFormat:\s*z\.string\(\)\.default\("%Name% · %Status%"\)\.volatile\(\)/.test(hostSrc));
		check("⑧ src/index.js schema：tickerRules = z.string().default(\"\").volatile()",
			/tickerRules:\s*z\.string\(\)\.default\(""\)\.volatile\(\)/.test(hostSrc));

		// ④ 面板接线：读设置 → 归一 → 一起传给 tickerSlidesOf 第 3 参 `{ format, rules }`
		check("⑧ 83 面板：按钮文字 = buttonTitleOf(configValueOf(s.buttonTitle))",
			comp.includes("const label = buttonTitleOf(configValueOf(s.buttonTitle));"));
		check("⑧ 83 面板：格式 = tickerFormatOf(...) / 规则 = tickerRulesParseOf(...) → 传给 tickerSlidesOf 的 { format, rules }",
			comp.includes("const tickerFormat = tickerFormatOf(configValueOf(s.tickerFormat));")
			&& comp.includes("const tickerRules = tickerRulesParseOf(configValueOf(s.tickerRules));")
			&& comp.includes("tickerSlidesOf(tickerItems, now.getTime(), { format: tickerFormat, rules: tickerRules })"));
		check("⑧ 83 面板：textChanged ⇒ 单个 .gacha-cal-btn-lbl 显示整行；未变化 ⇒ 仍是 nm + st 两段",
			/className: "gacha-cal-btn-lbl", children: slide\.text/.test(comp)
			&& /className: "gacha-cal-btn-nm", children: slide\.itemName/.test(comp)
			&& comp.includes('className: "gacha-cal-btn-st", children: " \\u00B7 " + slide.statusText'));
		// 反向守卫：旧的"按钮文字直接取 SETTINGS_SECTION_LABEL"必须已经不在
		check("⑧ 反向守卫：按钮文字不再直接取 SETTINGS_SECTION_LABEL（旧实现已删）",
			!comp.includes("const label = SETTINGS_SECTION_LABEL;"));
		// 反向守卫：第 3 参不许再退回"直接传规则数组"的旧签名
		check("⑧ 反向守卫：tickerSlidesOf 不再收裸 rules 数组（旧签名已删）",
			!comp.includes("tickerSlidesOf(tickerItems, now.getTime(), tickerRules)"));

		// ⑤ 「只改按钮文字」：面板标题 / 设置页标题 / 宿主槽位 label 都仍是 SETTINGS_SECTION_LABEL
		check("⑧ 面板内标题仍逐字用 SETTINGS_SECTION_LABEL（没被自定义文字带跑）",
			comp.includes('className: "gacha-cal-title", children: SETTINGS_SECTION_LABEL'));
		check("⑧ 设置页标题仍逐字用 SETTINGS_SECTION_LABEL",
			/style: \{ fontSize: 16, fontWeight: 600 \}, children: SETTINGS_SECTION_LABEL/.test(comp));
		check("⑧ 宿主槽位 label（tooltip）仍用 SETTINGS_SECTION_LABEL（两处都不读 buttonTitle）",
			pluginSrc.includes("label: () => SETTINGS_SECTION_LABEL")
			&& pluginSrc.includes("label: SETTINGS_SECTION_LABEL")
			&& !pluginSrc.includes("buttonTitle"));

		// ⑥ 设置页结构：按钮文字 / 轮播格式 / 变量说明（默认折叠）/ 实时预览 / 高级正则（默认折叠）
		check("⑧ 设置页有「侧栏按钮」卡片 + 「按钮文字」输入框",
			comp.includes('children: "侧栏按钮"') && comp.includes('"aria-label": "侧栏按钮文字"'));
		check("⑧ 设置页有「轮播格式」输入框（placeholder = 默认模板，失焦/回车保存）",
			comp.includes('children: "轮播格式"') && comp.includes('"aria-label": "轮播格式"')
			&& comp.includes("placeholder: TICKER_FORMAT_DEFAULT")
			&& comp.includes("onBlur: commitTickerFormat")
			&& comp.includes('commit("tickerFormat"'));
		check("⑧ 变量说明默认折叠：useState(false) + aria-expanded + 条件渲染（点「变量说明」展开）",
			comp.includes("const [tickerVarDocsOpen, setTickerVarDocsOpen] = (0, react.useState)(false);")
			&& comp.includes('"aria-expanded": tickerVarDocsOpen')
			&& comp.includes("setTickerVarDocsOpen((v) => !v)")
			&& comp.includes('className: "gacha-cal-sc-fold" + (tickerVarDocsOpen ? " is-open" : "")')
			&& /children: "变量说明"/.test(comp)
			&& /tickerVarDocsOpen\s*\n\s*\?/.test(comp));
		check("⑧ 正则替换默认折叠：useState(false) + aria-expanded + 条件渲染",
			comp.includes("const [tickerAdvancedOpen, setTickerAdvancedOpen] = (0, react.useState)(false);")
			&& comp.includes('"aria-expanded": tickerAdvancedOpen')
			&& comp.includes("setTickerAdvancedOpen((v) => !v)")
			&& comp.includes('className: "gacha-cal-sc-fold" + (tickerAdvancedOpen ? " is-open" : "")')
			&& /children: "正则替换"/.test(comp)
			&& /tickerAdvancedOpen\s*\n\s*\?/.test(comp));
		check("⑧ 反向守卫：折叠状态只是 UI 状态，不写设置（没有 commit(\"tickerVarDocsOpen\") 之类）",
			!comp.includes('commit("tickerVarDocsOpen"') && !comp.includes('commit("tickerAdvancedOpen"'));
		check("⑧ 实时预览：示例变量 → tickerFormatPreviewOf(当前模板, 当前规则, 示例变量)，纯前端不写设置",
			comp.includes("tickerFormatVarsOf({")
			&& comp.includes('title: "耀嘉音"') && comp.includes('name: "绝区零"')
			&& comp.includes("tickerFormatPreviewOf(tickerFormatShown, tickerRulesShown, tickerPreviewVars)")
			&& comp.includes('className: "gacha-cal-sc-prev"')
			&& comp.includes('children: "预览"')
			&& !comp.includes('commit("tickerPreviewText"'));
		check("⑧ 设置页变量说明表：CamelCase 变量（含 2026-12-04 新增的时间类）全部列出",
			comp.includes("TICKER_FORMAT_VAR_DOCS")
			&& ["%Name%", "%Status%", "%StatusFull%", "%Game%", "%Side%", "%Kind%",
				"%Days% / %Hours% / %Mins%", "%Remain%", "%Date%", "%Weekday%", "%Today%",
				"%Month% / %Day%", "%StartTime% / %EndTime%", "%StartClock% / %EndClock%"]
				.every((token) => comp.includes('["' + token + '",')));
		check("⑧ 反向守卫：变量说明表不再出现小写变量名（展示一律大写 / CamelCase）",
			!comp.includes('["%name%",') && !comp.includes('["%status%",') && !comp.includes('["%days% / %hours% / %mins%",'));
		check("⑧ 设置页变量说明的释义文案（维护者待审）",
			comp.includes("卡池/活动名称") && comp.includes("完整状态（结束方向带「还剩」）")
			&& comp.includes("类型（卡池/活动）") && comp.includes("方向（开始/结束）")
			&& comp.includes("剩余天/时/分") && comp.includes("剩余合计（如「3天2时」）")
			&& comp.includes("今天日期（MM-DD）") && comp.includes("今天星期（周一…周日）"));
		check("⑧ 设置页修饰符说明：%Name%#8 / %Name%! 两行 + 释义（大写形式）",
			comp.includes('["%Name%#8", "只保留前 8 字"]')
			&& comp.includes('["%Name%!", "去掉末尾括号内容与标点"]')
			&& comp.includes("TICKER_FORMAT_MODIFIER_DOCS"));
		check("⑧ 设置页「正则替换」折叠段 + 规则行四件套（添加规则 / 查找 / 替换 / 删除）",
			comp.includes('children: "正则替换"')
			&& comp.includes('children: "添加规则"') && comp.includes('placeholder: "查找"')
			&& comp.includes('placeholder: "替换为（可含 %变量%）"')
			&& comp.includes('"aria-label": "删除规则 " + (index + 1)'));
		check("⑧ 设置页提示「替换串里也能写 %变量%」",
			comp.includes("替换串里也能写 %变量%"));
		check("⑧ 反向守卫：预设库与「预设」一节已整段删除（设置页 / 纯函数区都不许再有）",
			!comp.includes("TICKER_RULE_PRESETS") && !comp.includes("applyTickerPreset")
			&& !comp.includes('children: "预设"') && T.tickerRulePresets === undefined);
		check("⑧ 设置页保存走既有 commit：commit(\"buttonTitle\"…) / commit(\"tickerFormat\"…) / commit(\"tickerRules\"…)",
			comp.includes('commit("buttonTitle"') && comp.includes('commit("tickerFormat"')
			&& comp.includes('commit("tickerRules"'));

		// ⑦ 失焦修复（2026-12-04 用户反馈⑤）：commit 前**不再**清草稿 ——
		// 清掉会让输入框立刻弹回旧值、等宿主往返（1.4~3.6s）才恢复（用户说的「卡一下」）。
		const titleBody = fnBodyOf(comp, "commitButtonTitle");
		const formatBody = fnBodyOf(comp, "commitTickerFormat");
		const rulesBody = fnBodyOf(comp, "writeTickerRules");
		check("⑧ 失焦修复：commitButtonTitle 先 await commit、只在失败时清草稿（不再 commit 前 setDraft(null)）",
			titleBody.includes('const ok = await commit("buttonTitle", next);')
			&& /const ok = await commit\("buttonTitle", next\);\s*\n\s*if \(!ok\) setButtonTitleDraft\(null\);/.test(titleBody)
			&& !titleBody.includes('void commit("buttonTitle"')
			&& !/setButtonTitleDraft\(null\);\s*\n\s*if \(next === buttonTitleSaved\) return;/.test(titleBody),
			titleBody.slice(0, 400));
		check("⑧ 失焦修复：commitTickerFormat 同一口径（保留草稿直到宿主追上，失败才清）",
			formatBody.includes('const ok = await commit("tickerFormat", next);')
			&& /const ok = await commit\("tickerFormat", next\);\s*\n\s*if \(!ok\) setTickerFormatDraft\(null\);/.test(formatBody)
			&& !formatBody.includes('void commit("tickerFormat"')
			&& !/setTickerFormatDraft\(null\);\s*\n\s*if \(next === tickerFormatSaved\) return;/.test(formatBody),
			formatBody.slice(0, 400));
		check("⑧ 失焦修复：输入框仍接 onBlur（改成 async 后没有漏掉接线）",
			comp.includes("onBlur: commitButtonTitle") && comp.includes("onBlur: commitTickerFormat"));
		check("⑧ 正则规则失焦：先回填解析后的草稿、再 await commit（中间不清草稿、不弹回旧值）",
			rulesBody.includes("const clean = tickerRulesParseOf(JSON.stringify(nextRules));")
			&& rulesBody.includes("setTickerRulesDraft(clean);")
			&& rulesBody.includes('const ok = await commit("tickerRules", JSON.stringify(clean));')
			&& (() => {
				const draftAt = rulesBody.indexOf("setTickerRulesDraft(clean);");
				const commitAt = rulesBody.indexOf('await commit("tickerRules"');
				return draftAt >= 0 && commitAt > draftAt
					&& !rulesBody.slice(draftAt, commitAt).includes("setTickerRulesDraft(null)")
					&& rulesBody.slice(commitAt).includes("if (!ok) setTickerRulesDraft(null);");
			})(), rulesBody.slice(0, 500));
	}

	// ── ⑨ tickerFormatPreviewOf：设置页实时预览的纯函数 ────────────────────────
	{
		const vars = {
			Name: "耀嘉音", Status: "3 小时", StatusFull: "还剩 3 小时", Game: "绝区零", Side: "卡池", Kind: "结束",
			Days: "0", Hours: "3", Mins: "0", Remain: "3时",
			Date: "12-03", Weekday: "周四", Month: "12", Day: "03", Today: "今天",
			StartTime: "12-03 10:00", EndTime: "12-03 15:00", StartClock: "10:00", EndClock: "15:00"
		};
		check("⑨ 默认模板的预览 = 按钮上那一行（名称 · 状态）",
			tickerFormatPreviewOf(tickerFormatDefault, [], vars) === "耀嘉音 · 3 小时"
			&& tickerFormatPreviewOf("%name% · %status%", [], vars) === "耀嘉音 · 3 小时");
		check("⑨ 空模板 / 非字符串 ⇒ 预览用默认模板（与保存后的实际行为一致）",
			tickerFormatPreviewOf("", [], vars) === "耀嘉音 · 3 小时"
			&& tickerFormatPreviewOf(undefined, [], vars) === "耀嘉音 · 3 小时"
			&& tickerFormatPreviewOf(42, [], vars) === "耀嘉音 · 3 小时");
		check("⑨ 预览里的变量同样大小写不敏感 + 新增变量可用",
			tickerFormatPreviewOf("%NAME% · %Date% %Weekday%", [], vars) === "耀嘉音 · 12-03 周四");
		check("⑨ 预览会套用规则（含替换串变量），看到的就是按钮上会显示的",
			tickerFormatPreviewOf("%Name% · %Status%", [{ find: "^(.+) · (.+)$", replace: "%Status% · %Name%" }], vars) === "3 小时 · 耀嘉音"
			&& tickerFormatPreviewOf("%Name%", [{ find: "^(.+)$", replace: "$1（%Side%）" }], vars) === "耀嘉音（卡池）");
		check("⑨ 预览对脏规则静默降级（坏正则跳过 / 非数组规则不替换 / find 空跳过）",
			tickerFormatPreviewOf("%Name%", [{ find: "(", replace: "x" }], vars) === "耀嘉音"
			&& tickerFormatPreviewOf("%Name%", "nope", vars) === "耀嘉音"
			&& tickerFormatPreviewOf("%Name%", [{ find: "", replace: "x" }], vars) === "耀嘉音");
		check("⑨ 预览里的未知变量原样保留（用户能一眼看出写错了）",
			tickerFormatPreviewOf("%Name%/%Nope%", [], vars) === "耀嘉音/%Nope%");
		check("⑨ 预览是纯函数：同一组入参调两次结果相同、不改入参",
			(() => {
				const snapshot = JSON.stringify(vars);
				const a = tickerFormatPreviewOf("%Name% · %Status%", [{ find: "·", replace: "/" }], vars);
				const b = tickerFormatPreviewOf("%Name% · %Status%", [{ find: "·", replace: "/" }], vars);
				return a === b && a === "耀嘉音 / 3 小时" && JSON.stringify(vars) === snapshot;
			})());
	}
}