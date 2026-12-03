// test/cases-sidebar-custom.mjs —— 侧栏按钮文字自定义 + 轮播文本正则替换（含正则库）
//
// 需求（用户 2026-12-03 定）：
//   ① **侧栏按钮文字**可自定义（默认「二游日历」）。只改**按钮**那一处 —— 面板内标题、
//      设置页标题、宿主槽位 label（tooltip）仍用 SETTINGS_SECTION_LABEL（本文件⑥有反向守卫）；
//   ② 轮播的每一行（`名称 · 状态`）可以过一组**正则替换**：正则作用于**整行**（状态没有单独
//      颜色，整行替换无视觉损失），可借此重排格式（如「3 天 · 原神」）；
//   ③ 设置页给一组**预设**一键追加，用户也能自己增删改规则（预设库 ≥12 条，本文件④逐条钉输出）。
//
// 本文件守七件事：
//   ① `buttonTitleOf`：默认 / 空 / 空白 / 超长 / 控制字符（纯函数，60-helpers.js）；
//   ② `tickerRulesParseOf`：合法 JSON / 非法 JSON / 非数组 / find 空 / 正则非法 / 超 20 条截断 /
//      replace 非字符串 —— 全部**静默降级**，绝不抛；
//   ③ `tickerRuleApplyOf`：顺序生效、全局替换（一行多个匹配）、坏规则跳过、空规则原样、反向引用；
//   ④ 预设库：≥12 条、id 唯一、每条 find 都能编译、每条都用**真实轮播行**断言输出；
//   ⑤ `tickerSlidesOf` 带 rules：整行重排 + `textChanged` 标记；**不传 rules 时与旧输出逐字相同**
//      （手写字面量 golden，不是"改完再采集"）；
//   ⑥ 配置键**三处齐**（DEFAULT_SETTINGS / engine-head 的 CONFIG_KEYS / src/index.js 的 schema）
//      + 设置页卡片 / 面板接线 / 只改按钮文字的反向守卫；
//   ⑦ 反向证明（人工实跑，见交付报告）：拿掉 `tickerSlidesOf` 的 rules 接线 ⇒ ⑤ 的断言变红。
//
// ⚠️ 本用例的时刻全部显式传入、且只用**结束方向**的状态文案（X 天 / X 小时 / X 分）——
//    它不依赖本机日历日，默认时区与 TZ=UTC 下结果逐字相同（开始方向的「今天开池」依赖本机日期，
//    已有 cases-ticker.mjs 的 localNoonPlusDays 守着，这里不重复造第二套时区口径）。

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { check, section } from "./harness.mjs";
import { T, readComponentsSource } from "./load.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");

export default function runSidebarCustom() {
	section("侧栏按钮文字自定义 + 轮播正则替换（含正则库）");
	const {
		buttonTitleOf, tickerRulesParseOf, tickerRuleApplyOf, tickerRulePresets,
		tickerSlidesOf, DEFAULT_SETTINGS
	} = T;
	const NOW = Date.UTC(2026, 11, 3, 4, 0);   // 2026-12-03 12:00 +08（只用相对毫秒差，时区无关）
	const H = 3600000;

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
		check("③ 反向引用可用（$1 / $2）—— 预设的「对调 / 只留一半」靠它",
			tickerRuleApplyOf("耀嘉音 · 3 小时", [{ find: "^(.+?)\\s*·\\s*(.+)$", replace: "$2 · $1" }]) === "3 小时 · 耀嘉音");
		check("③ 单条规则抛错不影响结果类型（脏 text 也返回字符串）",
			typeof tickerRuleApplyOf(null, []) === "string" && tickerRuleApplyOf(null, []) === "");
	}

	// ── ④ 预设库：≥12 条 + 每条一条真实输入 → 输出的逐字断言 ────────────────────
	// 输入全部是**真实形态**的轮播行（`名称 · 状态`）。结束方向的状态来自 tickerSpanText：
	// 「45 分 / 3 小时 / 3 天」；开始方向是「今天开池 / 明天开始 / N 天后开池」。
	// 预设名 / 说明是**对外文案**，逐字改动需维护者审定（本文件会拦）。
	const PRESET_CASES = [
		["strip-quotes", "「养成奖励」碎片追加活动 · 今天开始", "养成奖励碎片追加活动 · 今天开始"],
		["strip-brackets", "原神（限时） · 45 分", "原神 · 45 分"],
		["strip-suffix", "开拓进行时活动 · 3 天", "开拓进行时 · 3 天"],
		["strip-prefix", "【预告】新角色「伊芙琳」 · 2 天", "新角色「伊芙琳」 · 2 天"],
		["collapse-space", "  耀嘉音    ·    3   小时  ", "耀嘉音 · 3 小时"],
		["name-only", "耀嘉音 · 3 小时", "耀嘉音"],
		["status-only", "耀嘉音 · 3 小时", "3 小时"],
		["swap", "耀嘉音 · 3 小时", "3 小时 · 耀嘉音"],
		["add-remaining", "耀嘉音 · 3 小时", "耀嘉音 · 还剩 3 小时"],
		["strip-ordinal", "第 3 期 深渊 · 1 天", "深渊 · 1 天"],
		["halfwidth-punct", "「原神」，特别篇：风花节、签到； · 3 天", "「原神」, 特别篇: 风花节, 签到; · 3 天"],
		["strip-trailing", "原神庆典… · 3 天", "原神庆典 · 3 天"],
		["compact-time", "耀嘉音 · 3 小时", "耀嘉音 · 3小时"],
		["strip-version", "星穹铁道，3.8版本 开拓进行时 · 3 天", "星穹铁道，开拓进行时 · 3 天"]
	];
	{
		const presets = tickerRulePresets;
		check("④ 预设库 ≥12 条（当前 " + (presets ? presets.length : 0) + " 条）", Array.isArray(presets) && presets.length >= 12);
		check("④ id 唯一且每条都有 rules", Array.isArray(presets) && new Set(presets.map((p) => p.id)).size === presets.length
			&& presets.every((p) => Array.isArray(p.rules) && p.rules.length >= 1));
		check("④ 每条预设的 label / desc 非空（设置页要显示「预设名 + 一行说明」）",
			presets.every((p) => typeof p.label === "string" && p.label.trim() && typeof p.desc === "string" && p.desc.trim()));
		check("④ 每条规则的 find 能 new RegExp(find,\"g\") 编译、replace 是字符串",
			presets.every((p) => p.rules.every((r) => {
				if (typeof r.find !== "string" || !r.find || typeof r.replace !== "string") return false;
				try { new RegExp(r.find, "g"); return true; } catch { return false; }
			})));
		const branch = presets.find((p) => p.id === "strip-suffix");
		check("④ 「去掉体裁后缀」不会误伤名称主体（只在紧邻「 · 」前生效）",
			tickerRuleApplyOf("活动日历大更新 · 3 天", branch.rules) === "活动日历大更新 · 3 天"
			&& tickerRuleApplyOf("限定角色概率UP · 2 天", branch.rules) === "限定角色 · 2 天");
		const ord = presets.find((p) => p.id === "strip-ordinal");
		check("④ 「去掉期号」同时认 Vol.N 写法",
			tickerRuleApplyOf("Vol.3 特别篇 · 3 天", ord.rules) === "特别篇 · 3 天");
		const remain = presets.find((p) => p.id === "add-remaining");
		check("④ 「状态补还剩」只命中结束方向；开始方向（今天开池）原样",
			tickerRuleApplyOf("耀嘉音 · 45 分", remain.rules) === "耀嘉音 · 还剩 45 分"
			&& tickerRuleApplyOf("耀嘉音 · 今天开池", remain.rules) === "耀嘉音 · 今天开池");
		const bracket = presets.find((p) => p.id === "strip-brackets");
		check("④ 「去掉括号」半角括号同样生效",
			tickerRuleApplyOf("原神(UP) · 3 天", bracket.rules) === "原神 · 3 天");
		for (const [id, input, expected] of PRESET_CASES) {
			const preset = presets.find((p) => p.id === id);
			check("④ 预设 " + id + "：`" + input + "` ⇒ `" + expected + "`",
				!!preset && tickerRuleApplyOf(input, preset.rules) === expected,
				preset ? tickerRuleApplyOf(input, preset.rules) : "预设不存在");
		}
		// 每条预设都必须真能改出东西（防止规则写歪成永不命中）
		check("④ 每条预设在自己的示例行上都真的改变了文本（没有永不命中的死规则）",
			presets.every((p) => {
				const hit = PRESET_CASES.find(([id]) => id === p.id);
				return !!hit && tickerRuleApplyOf(hit[1], p.rules) !== hit[1];
			}));
		// 预设 JSON 往返：设置页把预设追加进配置后，解析回来必须与预设本身逐条相同
		check("④ 预设规则 JSON.stringify → tickerRulesParseOf 往返不丢字段、不改写",
			presets.every((p) => JSON.stringify(tickerRulesParseOf(JSON.stringify(p.rules))) === JSON.stringify(p.rules)));
	}

	// ── ⑤ tickerSlidesOf 带 rules：整行重排 / textChanged / 不传 rules 逐字不变 ──
	{
		const due = [
			{ key: "a:gacha", id: "a", gameId: "a", side: "gacha", name: "绝区零", title: "耀嘉音", gameIcon: "https://cdn.example/a.png", startTs: NOW - 2 * H, endTs: NOW + 3 * H, kind: "end" },
			{ key: "b:event", id: "b", gameId: "b", side: "event", name: "星塔旅人", title: "「养成奖励」碎片追加活动", startTs: NOW - 2 * H, endTs: NOW + 45 * 60000, kind: "end" }
		];
		// golden 是**手写字面量**：旧行为（不传 rules）的每一格形状，一个键都不能多/少。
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
		check("⑤ golden：不传第 3 参时输出与旧版**逐字相同**",
			JSON.stringify(tickerSlidesOf(due, NOW)) === golden, JSON.stringify(tickerSlidesOf(due, NOW)));
		check("⑤ golden：显式传 [] / 传非数组（脏值）也与旧版逐字相同",
			JSON.stringify(tickerSlidesOf(due, NOW, [])) === golden
			&& JSON.stringify(tickerSlidesOf(due, NOW, "nope")) === golden);

		const swapRules = [{ find: "^(.+?)\\s*·\\s*(.+)$", replace: "$2 · $1" }];
		const swapped = tickerSlidesOf(due, NOW, swapRules);
		check("⑤ 整行重排：`耀嘉音 · 3 小时` ⇒ `3 小时 · 耀嘉音`",
			swapped[0].text === "3 小时 · 耀嘉音", swapped[0].text);
		// 混合场景：只命中第一格 ⇒ textChanged 只出现在那一格；未改的格**连键都没有**（旧形状不动）
		const mixed = tickerSlidesOf(due, NOW, [{ find: "耀嘉音", replace: "ZZZ" }]);
		check("⑤ textChanged 标记：改过的格是 true、未改的格没有这个键（对象形状与旧版一致）",
			mixed[0].textChanged === true && mixed[1].textChanged === undefined && !("textChanged" in mixed[1]),
			JSON.stringify(mixed.map((s) => Object.keys(s))));
		check("⑤ 重排只改 text/ariaText：itemName / statusText / gameId / gameIcon / kind 原样",
			swapped[0].itemName === "耀嘉音" && swapped[0].statusText === "3 小时"
			&& swapped[0].gameId === "a" && swapped[0].gameIcon === "https://cdn.example/a.png" && swapped[0].kind === "end");
		check("⑤ ariaText 同步过规则（读屏/悬停不会念出与按钮不同的内容）",
			swapped[0].ariaText === "还剩 3 小时 · 耀嘉音", swapped[0].ariaText);

		// 只在按钮那份上命中的规则（补「还剩」）不应把 ariaText 改坏（它本来就带「还剩」）
		const addRules = tickerRulePresets.find((p) => p.id === "add-remaining").rules;
		const added = tickerSlidesOf(due, NOW, addRules);
		check("⑤ 规则只命中按钮文本时，ariaText 保持原句（不会出现「还剩 还剩」）",
			added[0].text === "耀嘉音 · 还剩 3 小时" && added[0].ariaText === "耀嘉音 · 还剩 3 小时",
			JSON.stringify([added[0].text, added[0].ariaText]));

		// 不命中的规则 ⇒ 不标记、对象形状与旧版一致
		const miss = tickerSlidesOf(due, NOW, [{ find: "^ZZZ", replace: "x" }]);
		check("⑤ 规则一条都没命中 ⇒ 与旧版逐字相同、没有 textChanged 键",
			JSON.stringify(miss) === golden && miss.every((s) => !("textChanged" in s)));
		// 坏规则静默跳过：行保持原样
		const bad = tickerSlidesOf(due, NOW, [{ find: "(", replace: "x" }]);
		check("⑤ 坏正则（编译不过）静默跳过，行保持原样", JSON.stringify(bad) === golden);
		// 全局替换：一行里多个空格也都会换（应用的是整行全局正则）
		const underscore = tickerSlidesOf(due, NOW, [{ find: " ", replace: "_" }]);
		check("⑤ 全局替换作用在**整行**（名称与状态里的匹配都换）",
			underscore[0].text === "耀嘉音_·_3_小时" && underscore[0].textChanged === true, underscore[0].text);
	}

	// ── ⑥ 配置键三处齐 + 设置页 / 面板接线 + 「只改按钮文字」的反向守卫 ──────────
	{
		const comp = readComponentsSource();
		const cfgSrc = readFileSync(path.join(REPO, "src", "client", "10-config.js"), "utf8");
		const ehSrc = readFileSync(path.join(REPO, "src", "client", "engine-head.js"), "utf8");
		const hostSrc = readFileSync(path.join(REPO, "src", "index.js"), "utf8");
		const pluginSrc = readFileSync(path.join(REPO, "src", "client", "90-plugin.js"), "utf8");

		// ① DEFAULT_SETTINGS（10-config.js）
		check("⑥ DEFAULT_SETTINGS：buttonTitle 默认「二游日历」、tickerRules 默认空串",
			T.DEFAULT_SETTINGS.buttonTitle === "二游日历" && T.DEFAULT_SETTINGS.tickerRules === "");
		check("⑥ 10-config.js 里两个键逐字存在（默认值是同一份真源）",
			/buttonTitle:\s*"二游日历"/.test(cfgSrc) && /tickerRules:\s*""/.test(cfgSrc));
		// ② 引擎 CONFIG_KEYS（engine-head.js）——与 cases-rule-lint 同一套解析口径
		const ci = ehSrc.indexOf("const CONFIG_KEYS = [");
		const cfgKeys = ci >= 0 ? [...ehSrc.slice(ci, ehSrc.indexOf("];", ci)).matchAll(/"([A-Za-z_$][\w$]*)"/g)].map((m) => m[1]) : [];
		check("⑥ 引擎 CONFIG_KEYS 含 buttonTitle / tickerRules（漏了 = 设置页写了引擎读不到）",
			cfgKeys.includes("buttonTitle") && cfgKeys.includes("tickerRules"), cfgKeys.join(","));
		// ③ 宿主 Cordis schema（src/index.js）：两个键都要有 default 且 .volatile()
		check("⑥ src/index.js schema：buttonTitle = z.string().default(\"二游日历\").volatile()",
			/buttonTitle:\s*z\.string\(\)\.default\("二游日历"\)\.volatile\(\)/.test(hostSrc));
		check("⑥ src/index.js schema：tickerRules = z.string().default(\"\").volatile()",
			/tickerRules:\s*z\.string\(\)\.default\(""\)\.volatile\(\)/.test(hostSrc));

		// ④ 面板接线：读设置 → 归一 → 传给 tickerSlidesOf 第 3 参
		check("⑥ 83 面板：按钮文字 = buttonTitleOf(configValueOf(s.buttonTitle))",
			comp.includes("const label = buttonTitleOf(configValueOf(s.buttonTitle));"));
		check("⑥ 83 面板：轮播规则 = tickerRulesParseOf(...) 并传给 tickerSlidesOf 第 3 参",
			comp.includes("const tickerRules = tickerRulesParseOf(configValueOf(s.tickerRules));")
			&& comp.includes("tickerSlidesOf(tickerItems, now.getTime(), tickerRules)"));
		check("⑥ 83 面板：textChanged ⇒ 单个 .gacha-cal-btn-lbl 显示整行；未变化 ⇒ 仍是 nm + st 两段",
			/className: "gacha-cal-btn-lbl", children: slide\.text/.test(comp)
			&& /className: "gacha-cal-btn-nm", children: slide\.itemName/.test(comp)
			&& comp.includes('className: "gacha-cal-btn-st", children: " \\u00B7 " + slide.statusText'));
		// 反向守卫：旧的"按钮文字直接取 SETTINGS_SECTION_LABEL"必须已经不在
		check("⑥ 反向守卫：按钮文字不再直接取 SETTINGS_SECTION_LABEL（旧实现已删）",
			!comp.includes("const label = SETTINGS_SECTION_LABEL;"));

		// ⑤ 「只改按钮文字」：面板标题 / 设置页标题 / 宿主槽位 label 都仍是 SETTINGS_SECTION_LABEL
		check("⑥ 面板内标题仍逐字用 SETTINGS_SECTION_LABEL（没被自定义文字带跑）",
			comp.includes('className: "gacha-cal-title", children: SETTINGS_SECTION_LABEL'));
		check("⑥ 设置页标题仍逐字用 SETTINGS_SECTION_LABEL",
			/style: \{ fontSize: 16, fontWeight: 600 \}, children: SETTINGS_SECTION_LABEL/.test(comp));
		check("⑥ 宿主槽位 label（tooltip）仍用 SETTINGS_SECTION_LABEL（两处都不读 buttonTitle）",
			pluginSrc.includes("label: () => SETTINGS_SECTION_LABEL")
			&& pluginSrc.includes("label: SETTINGS_SECTION_LABEL")
			&& !pluginSrc.includes("buttonTitle"));

		// ⑥ 设置页卡片：按钮文字 / 规则列表（查找 / 替换 / 删除 / 添加规则）/ 预设库 / commit 落盘
		check("⑥ 设置页有「侧栏按钮」卡片 + 「按钮文字」输入框",
			comp.includes('children: "侧栏按钮"') && comp.includes('"aria-label": "侧栏按钮文字"'));
		check("⑥ 设置页规则列表四件套：添加规则 / 查找 / 替换 / 删除",
			comp.includes('children: "添加规则"') && comp.includes('placeholder: "查找"')
			&& comp.includes('placeholder: "替换"') && comp.includes('children: "删除"'));
		check("⑥ 设置页渲染预设库（TICKER_RULE_PRESETS.map）并要求 label + desc",
			comp.includes("TICKER_RULE_PRESETS.map") && comp.includes("preset.label") && comp.includes("preset.desc"));
		check("⑥ 设置页保存走既有 commit：commit(\"buttonTitle\"…) / commit(\"tickerRules\"…)",
			comp.includes('commit("buttonTitle"') && comp.includes('commit("tickerRules"'));
	}
}