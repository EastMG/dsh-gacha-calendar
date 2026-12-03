// test/cases-sidebar-custom.mjs —— 侧栏按钮文字自定义 + 轮播格式模板（变量）+ 高级正则
//
// 需求（用户 2026-12-03 定；当晚反馈推翻了第一版）：
//   ① **侧栏按钮文字**可自定义（默认「二游日历」）。只改**按钮**那一处 —— 面板内标题、
//      设置页标题、宿主槽位 label（tooltip）仍用 SETTINGS_SECTION_LABEL（本文件⑧有反向守卫）；
//   ② 轮播每一行改成**格式模板**（像 PixPin「保存变量」那样：一组 `%变量%` + 一个输入框），
//      默认模板 "%name% · %status%" 的输出与旧版**逐字相同**；不再提供预设按钮堆；
//   ③ 正则替换降为「高级（可选）」：模板展开之后再按顺序作用于**整行**，默认空 = 不替换。
//
// 本文件守八件事：
//   ① `buttonTitleOf`：默认 / 空 / 空白 / 超长 / 控制字符（纯函数，60-helpers.js）；
//   ② `tickerRulesParseOf`：合法 JSON / 非法 JSON / 非数组 / find 空 / 正则非法 / 超 20 条截断 /
//      replace 非字符串 —— 全部**静默降级**，绝不抛；
//   ③ `tickerRuleApplyOf`：顺序生效、全局替换（一行多个匹配）、坏规则跳过、空规则原样、反向引用；
//   ④ `tickerFormatOf`：trim / 空或非字符串 ⇒ 默认 / 超长截断 200 码点；
//   ⑤ 变量表 `tickerFormatVarsOf`：每个变量取值正确（结束 / 开始两个方向、未知 side/kind）；
//      `%status%` 与 `%statusFull%` 的区别；`%days%/%hours%/%mins%` 是数字串；`%remain%` 的合计格式；
//   ⑥ `tickerFormatApplyOf`：默认模板逐字 / 未知变量原样 / 大小写敏感 / `#N` 按码点截断（emoji /
//      生僻字不被切一半）/ `!` 去末尾括号与标点 / 空模板回落默认 / 纯文本模板照原样；
//   ⑦ `tickerSlidesOf` 收 `{ format, rules }`：**不传 opts 时与旧版逐字相同**（手写字面量 golden，
//      不是"改完再采集"）；自定义格式 ⇒ `textChanged` + 单盒文本；规则在格式之后生效；
//      ariaText 用 `%statusFull%` 语义；只改按钮文字的反向守卫保留；
//   ⑧ 配置键**三处齐**（DEFAULT_SETTINGS / engine-head 的 CONFIG_KEYS / src/index.js 的 schema）
//      + 设置页三段结构（按钮文字 / 轮播格式 + 变量说明 / 高级正则）+ 预设库已删的反向守卫。
//
// ⑨ 反向证明（人工实跑，见交付报告）：把 83 的 `{ format, rules }` 接线改回旧逻辑/默认模板
//    ⇒ ⑦ 的自定义格式断言变红。
//
// ⚠️ 本用例的时刻全部显式传入、且只对**结束方向**的状态文案做逐字断言（X 天 / X 小时 / X 分）——
//    它不依赖本机日历日，默认时区与 TZ=UTC 下结果逐字相同。开始方向只钉「2 天后开池」这种
//    由 `localNoonPlusDays` 构造的相对日历日（cases-ticker.mjs 已有同一套时区口径，这里不造第二套）。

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

export default function runSidebarCustom() {
	section("侧栏按钮文字自定义 + 轮播格式模板（变量）+ 高级正则替换");
	const {
		buttonTitleOf, tickerRulesParseOf, tickerRuleApplyOf,
		tickerSlidesOf, tickerFormatOf, tickerFormatVarsOf, tickerFormatApplyOf,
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
	}

	// ── ③ tickerRuleApplyOf ───────────────────────────────────────────────────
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
	}

	// ── ④ tickerFormatOf：配置归一 ─────────────────────────────────────────────
	{
		check("④ 出厂默认模板 = \"%name% · %status%\"（TICKER_FORMAT_DEFAULT / DEFAULT_SETTINGS 同一份）",
			tickerFormatDefault === "%name% · %status%" && DEFAULT_SETTINGS.tickerFormat === tickerFormatDefault);
		check("④ 非字符串 / 缺失 ⇒ 默认模板",
			tickerFormatOf(undefined) === tickerFormatDefault && tickerFormatOf(null) === tickerFormatDefault
			&& tickerFormatOf(42) === tickerFormatDefault && tickerFormatOf([]) === tickerFormatDefault);
		check("④ 空串 / 全空白 ⇒ 默认模板（不能把格式清成空）",
			tickerFormatOf("") === tickerFormatDefault && tickerFormatOf("   ") === tickerFormatDefault
			&& tickerFormatOf("\t\n\u3000") === tickerFormatDefault);
		check("④ trim：首尾空白去掉",
			tickerFormatOf("  %game% · %name%  ") === "%game% · %name%"
			&& tickerFormatOf("\u3000%name%\t") === "%name%");
		check("④ 超长截断到 200 个**码点**（不按 UTF-16 单元切）",
			tickerFormatOf("a".repeat(250)) === "a".repeat(200)
			&& [...tickerFormatOf("🎮".repeat(220))].length === 200
			&& tickerFormatOf("🎮".repeat(220)).length === 400);
		check("④ 纯文本模板原样保留（模板是用户自由写的，不强制含变量）",
			tickerFormatOf("  二游日历  ") === "二游日历");
	}

	// ── ⑤ tickerFormatVarsOf：变量取值 ────────────────────────────────────────
	{
		const endItem = {
			key: "a:gacha", id: "a", gameId: "a", side: "gacha", name: "绝区零", title: "耀嘉音",
			startTs: NOW - 2 * H, endTs: NOW + 3 * D + 2 * H, kind: "end"
		};
		check("⑤ 结束方向变量表：名称 / 状态 / 完整状态 / 游戏 / 类型 / 方向 / 剩余",
			JSON.stringify(tickerFormatVarsOf(endItem, NOW)) === JSON.stringify({
				name: "耀嘉音", status: "3 天", statusFull: "还剩 3 天", game: "绝区零",
				side: "卡池", kind: "结束", days: "3", hours: "2", mins: "0", remain: "3天2时"
			}), JSON.stringify(tickerFormatVarsOf(endItem, NOW)));
		// 45 分：days/hours 是 "0"（适用但为 0），mins 是数字串；合计只写「45分」。
		const vars45 = tickerFormatVarsOf({ ...endItem, endTs: NOW + 45 * 60000 }, NOW);
		check("⑤ 不足 1 小时：days/hours 为 \"0\"、mins 为 \"45\"、remain =「45分」",
			vars45.days === "0" && vars45.hours === "0" && vars45.mins === "45" && vars45.remain === "45分");
		// 3 天整：合计不写「3天0时」。
		check("⑤ 整 3 天：remain =「3天」（不拼 0 时 0 分）",
			tickerFormatVarsOf({ ...endItem, endTs: NOW + 3 * D }, NOW).remain === "3天");
		// 2 小时 30 分：按 时/分 拼。
		check("⑤ 2 小时 30 分：remain =「2时30分」",
			tickerFormatVarsOf({ ...endItem, endTs: NOW + 2 * H + 30 * 60000 }, NOW).remain === "2时30分");
		// 开始方向：剩余三件套与合计都空；完整状态 = 状态（开始方向不带「还剩」）。
		const startItem = {
			key: "b:gacha", id: "b", gameId: "b", side: "gacha", name: "星塔旅人", title: "限定寻访",
			startTs: localNoonPlusDays(NOW, 2), endTs: 0, kind: "start"
		};
		const startVars = tickerFormatVarsOf(startItem, NOW);
		check("⑤ 开始方向：状态「2 天后开池」、完整状态与之相同、剩余三件套与合计都是空串",
			startVars.status === "2 天后开池" && startVars.statusFull === "2 天后开池"
			&& startVars.days === "" && startVars.hours === "" && startVars.mins === "" && startVars.remain === ""
			&& startVars.side === "卡池" && startVars.kind === "开始",
			JSON.stringify(startVars));
		check("⑤ 活动侧开始方向：状态 =「2 天后开始」、类型 =「活动」",
			(() => {
				const v = tickerFormatVarsOf({ ...startItem, side: "event" }, NOW);
				return v.status === "2 天后开始" && v.statusFull === "2 天后开始" && v.side === "活动";
			})());
		// 未知 side / kind：映射类变量是空串（但名称/状态仍可用）。
		const unknownVars = tickerFormatVarsOf({ title: "某个条目", kind: "", side: "", endTs: NOW + H }, NOW);
		check("⑤ 未知 side / kind：%side% / %kind% 是空串，剩余三件套也空（没有结束方向）",
			unknownVars.side === "" && unknownVars.kind === "" && unknownVars.days === ""
			&& unknownVars.hours === "" && unknownVars.mins === "" && unknownVars.remain === ""
			&& unknownVars.name === "某个条目" && unknownVars.status === "1 小时");
		check("⑤ 名称回退链与 tickerCaptionOf 一致（无 title ⇒ 游戏名 ⇒ 兜底「某个游戏」）",
			tickerFormatVarsOf({ name: "绝区零", kind: "end", endTs: NOW + H }, NOW).name === "绝区零"
			&& tickerFormatVarsOf({ kind: "end", endTs: NOW + H }, NOW).name === "某个游戏");
		// %status% / %statusFull% 的区别
		const endVars = tickerFormatVarsOf(endItem, NOW);
		check("⑤ %status% 不带「还剩」、%statusFull% 带（结束方向）",
			tickerFormatApplyOf("%status%", endVars) === "3 天"
			&& tickerFormatApplyOf("%statusFull%", endVars) === "还剩 3 天");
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
			tickerFormatApplyOf("%Name% / %nope% / %name%", vars) === "%Name% / %nope% / 耀嘉音");
		check("⑥ 变量名大小写敏感（%Name% 不是 %name%）",
			tickerFormatApplyOf("%Name%", { name: "X" }) === "%Name%");
		check("⑥ 未知变量的修饰符也一起原样保留",
			tickerFormatApplyOf("%nope%#8 %nope%!", { name: "X" }) === "%nope%#8 %nope%!");
		check("⑥ 纯文本模板（没有变量）照原样输出",
			tickerFormatApplyOf("二游日历", {}) === "二游日历"
			&& tickerFormatApplyOf("今天 · 明天", vars) === "今天 · 明天");
		check("⑥ 变量值为空串 ⇒ 就展开成空串（不保留 %var%）",
			tickerFormatApplyOf("[%kind%]", { kind: "" }) === "[]");
		// 默认模板 + 状态为空 ⇒ 只输出名称（旧版 status 恒非空，这里只是不留悬空分隔符）
		check("⑥ 默认模板下状态为空 ⇒ 只输出名称（不留「名称 · 」）",
			tickerFormatApplyOf("%name% · %status%", { name: "某个游戏", status: "" }) === "某个游戏");
		// #N：按码点截断
		check("⑥ %name%#4 只保留前 4 个码点",
			tickerFormatApplyOf("%name%#4", { name: "一二三四五六七八" }) === "一二三四");
		check("⑥ %name%#3 对 emoji 按**码点**切（不会切出半个代理对）",
			tickerFormatApplyOf("%name%#3", { name: "🎮🎮🎮🎮🎮" }) === "🎮🎮🎮"
			&& [...tickerFormatApplyOf("%name%#3", { name: "🎮🎮🎮🎮🎮" })].length === 3);
		check("⑥ %name%#2 对生僻字（SIP 代理对）同样按码点切",
			tickerFormatApplyOf("%name%#2", { name: "𠮷𠮷𠮷" }) === "𠮷𠮷"
			&& tickerFormatApplyOf("%name%#2", { name: "𠮷𠮷𠮷" }).length === 4);
		check("⑥ #N 超过实际长度 ⇒ 原样全保留",
			tickerFormatApplyOf("%name%#20", { name: "耀嘉音" }) === "耀嘉音");
		check("⑥ #N 超过 3 位不当下标（整段留在行里，不悄悄截成前 123 个码点）",
			tickerFormatApplyOf("%name%#1234", { name: "耀嘉音" }) === "耀嘉音#1234");
		// !：去末尾括号 + 末尾标点，再 trim
		check("⑥ %name%! 去掉末尾全角括号内容",
			tickerFormatApplyOf("%name%!", { name: "原神（限时）" }) === "原神");
		check("⑥ %name%! 半角括号同样去掉",
			tickerFormatApplyOf("%name%!", { name: "原神(UP)" }) === "原神");
		check("⑥ %name%! 去掉末尾标点（省略号 / 逗号 / 分号）",
			tickerFormatApplyOf("%name%!", { name: "原神庆典…" }) === "原神庆典"
			&& tickerFormatApplyOf("%name%!", { name: "原神，" }) === "原神"
			&& tickerFormatApplyOf("%name%!", { name: "原神；" }) === "原神");
		check("⑥ %name%! 括号与标点同时存在（先掉标点再掉括号）",
			tickerFormatApplyOf("%name%!", { name: "原神（限时）…" }) === "原神");
		check("⑥ %name%! 去完再 trim（括号后面跟空格也认得）",
			tickerFormatApplyOf("%name%!", { name: "  原神（限时）  " }) === "原神");
		check("⑥ %name%! 不会误伤名称主体 / 开头括号",
			tickerFormatApplyOf("%name%!", { name: "「养成奖励」碎片追加活动" }) === "「养成奖励」碎片追加活动"
			&& tickerFormatApplyOf("%name%!", { name: "原神，特别篇" }) === "原神，特别篇");
		check("⑥ 截断与去尾巴可以组合用在同一个模板里",
			tickerFormatApplyOf("%name%! # %name%#2", { name: "原神（限时）…" }) === "原神 # 原神");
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
		check("⑦ 自定义格式的 ariaText：同一模板、%status% 取完整状态（读屏「还剩」）",
			swapped[0].ariaText === "还剩 3 小时 · 耀嘉音", swapped[0].ariaText);

		// 规则：在模板展开**之后**按顺序作用于整行（拿模板产出的字去匹配才算数）。
		const fmtThenRule = tickerSlidesOf(due, NOW, {
			format: "%side% · %name%",
			rules: [{ find: "^卡池", replace: "池" }]
		});
		check("⑦ 规则在格式之后生效（能匹配到模板刚刚产出的「卡池」）",
			fmtThenRule[0].text === "池 · 耀嘉音" && fmtThenRule[0].textChanged === true, fmtThenRule[0].text);
		const orderRules = tickerSlidesOf(due, NOW, {
			format: "%name%",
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
		const full = tickerSlidesOf(due, NOW, { format: "%name% · %statusFull%" });
		check("⑦ 模板可以直接用 %statusFull%（按钮上也「还剩」，aria 不受二次替换影响）",
			full[0].text === "耀嘉音 · 还剩 3 小时" && full[0].ariaText === "耀嘉音 · 还剩 3 小时"
			&& full[0].textChanged === true);
		// 模板截断（#N）在 slide 上也生效
		const clipped = tickerSlidesOf(due, NOW, { format: "%name%#2 · %status%#2" });
		check("⑦ 模板修饰符在整格文本上生效（%name%#2 ⇒ 前 2 码点）",
			clipped[0].text === "耀嘉 · 3 " && clipped[0].textChanged === true, clipped[0].text);
	}

	// ── ⑧ 配置键三处齐 + 面板 / 设置页接线 + 反向守卫 ──────────────────────────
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
			&& T.DEFAULT_SETTINGS.tickerFormat === "%name% · %status%"
			&& T.DEFAULT_SETTINGS.tickerRules === "");
		check("⑧ 10-config.js 里三个键逐字存在（默认值是同一份真源）",
			/buttonTitle:\s*"二游日历"/.test(cfgSrc) && /tickerFormat:\s*"%name% · %status%"/.test(cfgSrc)
			&& /tickerRules:\s*""/.test(cfgSrc));
		check("⑧ 60-helpers.js 的 TICKER_FORMAT_DEFAULT 与三处默认值逐字一致（同一个字面量）",
			/const TICKER_FORMAT_DEFAULT = "%name% · %status%";/.test(helperSrc));
		// ② 引擎 CONFIG_KEYS（engine-head.js）——与 cases-rule-lint 同一套解析口径
		const ci = ehSrc.indexOf("const CONFIG_KEYS = [");
		const cfgKeys = ci >= 0 ? [...ehSrc.slice(ci, ehSrc.indexOf("];", ci)).matchAll(/"([A-Za-z_$][\w$]*)"/g)].map((m) => m[1]) : [];
		check("⑧ 引擎 CONFIG_KEYS 含 buttonTitle / tickerFormat / tickerRules（漏了 = 设置页写了引擎读不到）",
			cfgKeys.includes("buttonTitle") && cfgKeys.includes("tickerFormat") && cfgKeys.includes("tickerRules"), cfgKeys.join(","));
		// ③ 宿主 Cordis schema（src/index.js）：三个键都要有 default 且 .volatile()
		check("⑧ src/index.js schema：buttonTitle = z.string().default(\"二游日历\").volatile()",
			/buttonTitle:\s*z\.string\(\)\.default\("二游日历"\)\.volatile\(\)/.test(hostSrc));
		check("⑧ src/index.js schema：tickerFormat = z.string().default(\"%name% · %status%\").volatile()",
			/tickerFormat:\s*z\.string\(\)\.default\("%name% · %status%"\)\.volatile\(\)/.test(hostSrc));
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

		// ⑥ 设置页三段：按钮文字 / 轮播格式 + 变量说明 / 高级（可选）正则
		check("⑧ 设置页有「侧栏按钮」卡片 + 「按钮文字」输入框",
			comp.includes('children: "侧栏按钮"') && comp.includes('"aria-label": "侧栏按钮文字"'));
		check("⑧ 设置页有「轮播格式」输入框（placeholder = 默认模板，失焦/回车保存）",
			comp.includes('children: "轮播格式"') && comp.includes('"aria-label": "轮播格式"')
			&& comp.includes("placeholder: TICKER_FORMAT_DEFAULT")
			&& comp.includes("onBlur: commitTickerFormat")
			&& comp.includes('commit("tickerFormat"'));
		check("⑧ 设置页变量说明表：8 行（10 个变量）全部列出（左变量、右说明）",
			comp.includes("TICKER_FORMAT_VAR_DOCS")
			&& ["%name%", "%status%", "%statusFull%", "%game%", "%side%", "%kind%", "%days% / %hours% / %mins%", "%remain%"]
				.every((token) => comp.includes('["' + token + '",')));
		check("⑧ 设置页变量说明的释义文案（维护者待审）",
			comp.includes("卡池/活动名称") && comp.includes("完整状态（结束方向带「还剩」）")
			&& comp.includes("类型（卡池/活动）") && comp.includes("方向（开始/结束）")
			&& comp.includes("剩余天/时/分") && comp.includes("剩余合计（如「3天2时」）"));
		check("⑧ 设置页修饰符说明：%name%#8 / %name%! 两行 + 释义",
			comp.includes('["%name%#8", "只保留前 8 字"]')
			&& comp.includes('["%name%!", "去掉末尾括号内容与标点"]')
			&& comp.includes("TICKER_FORMAT_MODIFIER_DOCS"));
		check("⑧ 设置页「高级（可选）：正则替换」段 + 规则行四件套（添加规则 / 查找 / 替换 / 删除）",
			comp.includes('children: "高级（可选）：正则替换"')
			&& comp.includes('children: "添加规则"') && comp.includes('placeholder: "查找"')
			&& comp.includes('placeholder: "替换"') && comp.includes('children: "删除"'));
		check("⑧ 反向守卫：预设库与「预设」一节已整段删除（设置页 / 纯函数区都不许再有）",
			!comp.includes("TICKER_RULE_PRESETS") && !comp.includes("applyTickerPreset")
			&& !comp.includes('children: "预设"') && T.tickerRulePresets === undefined);
		check("⑧ 设置页保存走既有 commit：commit(\"buttonTitle\"…) / commit(\"tickerFormat\"…) / commit(\"tickerRules\"…)",
			comp.includes('commit("buttonTitle"') && comp.includes('commit("tickerFormat"')
			&& comp.includes('commit("tickerRules"'));
	}
}