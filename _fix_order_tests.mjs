import { readFileSync, writeFileSync } from "node:fs";
let n = 0;
const edit = (p, fn) => { const s = readFileSync(p, "utf8"); const o = fn(s); if (o === s) throw new Error("未变更: " + p); writeFileSync(p, o, "utf8"); n++; console.log("  ✓ " + p); };

// ── 1) cases-remind：隐藏集合白名单 12 条（含用户指定的 hna/planet）+ 口径断言 ──
edit("test/cases-remind.mjs", (s) => {
	let out = s;
	const a = '			const WANT_HIDDEN_IDS = ["bnb", "browndust2", "crashfever", "ddlezj", "gbf", "hl", "kancolle", "pengpeng", "reso", "tof"];';
	const b = '			const WANT_HIDDEN_IDS = ["bnb", "browndust2", "crashfever", "ddlezj", "gbf", "hl", "hna", "kancolle", "pengpeng", "planet", "reso", "tof"];';
	if (!out.includes(a)) throw new Error("cases-remind WANT 未命中");
	out = out.replace(a, b);
	out = out.replace("// ⇒ 隐藏集合必须**恰好**是这 10 个（按字母序；2026-12-03 加 bnb 占位），cytq 已恢复出厂展示、不在其中。",
		"// ⇒ 隐藏集合必须**恰好**是这 12 个（按字母序；2026-11-19 的 10 条 = 至少一侧未配置，\n"
		+ "			//    2026-12-03 用户再指定 hna / planet 默认不展示 —— 两侧都有源，属用户指定，不是未配置）。");
	out = out.replace("check('⑨ SOURCES 里 defaultHidden === true 的 id 集合恰为「至少一侧未配置」的 10 条（2026-11-19 口径 + 2026-12-03 bnb 占位）',",
		"check('⑨ SOURCES 里 defaultHidden === true 的 id 集合恰为「至少一侧未配置」+「用户指定默认不展示」的 12 条',");
	const oldEq = `			// 新增守卫：把用户口径本身钉死 —— 出厂隐藏集合必须**恰等于**「至少一侧未配置」的集合。
			// 以后谁接了新来源 / 清空某一侧却忘了同步 defaultHidden，这条就红。
			const unconfigured = SOURCES.filter((s) => !s.url || !s.eventUrl).map((s) => s.id).sort();
			check("⑨ 出厂隐藏集合恰等于「url / eventUrl 至少一侧为空」的 id 集合（来源配置改了必须同步隐藏）",
				JSON.stringify(want) === JSON.stringify(unconfigured),
				"隐藏=" + want.join(",") + " ／ 未配置=" + unconfigured.join(","));`;
	const newEq = `			// 新增守卫：把用户口径本身钉死 —— 出厂隐藏集合 = 「至少一侧未配置」∪「用户指定默认不展示」。
			// 2026-12-03 起多了一个来源：hna / planet 两侧都有源，但用户点名默认不展示（面板顺序放未定事件簿之后）。
			// 以后谁接了新来源 / 清空某一侧却忘了同步 defaultHidden，这条就红。
			const USER_HIDDEN_IDS = ["hna", "planet"];
			const unconfigured = SOURCES.filter((s) => !s.url || !s.eventUrl).map((s) => s.id).sort();
			const expectHidden = [...unconfigured, ...USER_HIDDEN_IDS].sort();
			check("⑨ 出厂隐藏集合恰等于「至少一侧未配置」∪「用户指定默认不展示」的 id 集合",
				JSON.stringify(want) === JSON.stringify(expectHidden),
				"隐藏=" + want.join(",") + " ／ 期望=" + expectHidden.join(","));`;
	if (!out.includes(oldEq)) throw new Error("cases-remind 口径断言未命中");
	out = out.replace(oldEq, newEq);
	out = out.replace("// ⑤ 出厂隐藏 / 出厂展示（2026-11-19 口径）：出厂隐藏 = 至少一侧未配置的 10 条（含 2026-12-03 加的 bnb），",
		"// ⑤ 出厂隐藏 / 出厂展示（2026-11-19 口径 + 2026-12-03 用户指定）：出厂隐藏 = 至少一侧未配置的 10 条 + hna/planet，");
	return out;
});

// ── 2) cases-filter：orderIdsComplete 新语义 + applyOrder 用例 ──
edit("test/cases-filter.mjs", (s) => {
	let out = s;
	out = out.replace('		const { orderMoveTo, orderIdsComplete } = T;', '		const { orderMoveTo, orderIdsComplete, applyOrder } = T;');
	const oldCheck = `		check("orderIdsComplete：缺的新 id 按 allIds 顺序补到末尾（不覆盖已有顺序）",
			JSON.stringify(orderIdsComplete(["c", "a"], ["a", "b", "c", "d"])) === JSON.stringify(["c", "a", "b", "d"]),
			JSON.stringify(orderIdsComplete(["c", "a"], ["a", "b", "c", "d"])));`;
	const newCheck = `		check("orderIdsComplete：缺的新 id 按默认顺序**就近插入**（2026-12-03 起；旧行为是补到末尾）",
			JSON.stringify(orderIdsComplete(["c", "a"], ["a", "b", "c", "d"])) === JSON.stringify(["b", "c", "a", "d"]),
			JSON.stringify(orderIdsComplete(["c", "a"], ["a", "b", "c", "d"])));
		check("orderIdsComplete：缺的 id 落在开头也算（默认序最前）",
			JSON.stringify(orderIdsComplete(["c"], ["a", "b", "c"])) === JSON.stringify(["a", "b", "c"]),
			JSON.stringify(orderIdsComplete(["c"], ["a", "b", "c"])));
		// applyOrder 与 orderIdsComplete 同一口径：已存顺序里缺的新条目按默认顺序就近插入，
		// 而不是甩到列表末尾（2026-12-03「蓝色星原怎么跑到后面去了」的修复点）。
		const mkSources = (ids) => ids.map((id) => ({ id }));
		check("applyOrder：用户顺序缺新条目 ⇒ 按默认顺序就近插入（不甩末尾）",
			JSON.stringify(applyOrder(mkSources(["a", "b", "c", "d"]), ["c", "a"]).map((x) => x.id)) === JSON.stringify(["b", "c", "a", "d"]),
			JSON.stringify(applyOrder(mkSources(["a", "b", "c", "d"]), ["c", "a"]).map((x) => x.id)));
		check("applyOrder：未设置 / 空顺序 ⇒ 原样（保持 SOURCES 顺序）",
			JSON.stringify(applyOrder(mkSources(["a", "b"]), null).map((x) => x.id)) === JSON.stringify(["a", "b"])
			&& JSON.stringify(applyOrder(mkSources(["a", "b"]), []).map((x) => x.id)) === JSON.stringify(["a", "b"]));
		check("applyOrder：用户顺序完整 ⇒ 逐字保持（不因合并而改动）",
			JSON.stringify(applyOrder(mkSources(["a", "b", "c"]), ["c", "b", "a"]).map((x) => x.id)) === JSON.stringify(["c", "b", "a"]),
			JSON.stringify(applyOrder(mkSources(["a", "b", "c"]), ["c", "b", "a"]).map((x) => x.id)));
		check("applyOrder：order 里的未知 id 被忽略（不硬塞进渲染）",
			JSON.stringify(applyOrder(mkSources(["a", "b"]), ["zz", "b", "a"]).map((x) => x.id)) === JSON.stringify(["b", "a"]),
			JSON.stringify(applyOrder(mkSources(["a", "b"]), ["zz", "b", "a"]).map((x) => x.id)));`;
	if (!out.includes(oldCheck)) throw new Error("cases-filter orderIdsComplete 用例未命中");
	out = out.replace(oldCheck, newCheck);
	return out;
});

// ── 3) cases-batch3a：hna / planet 默认不展示 ──
edit("test/cases-batch3a.mjs", (s) => {
	let out = s;
	out = out.replace('		check("hna 已登记且默认可见", !!hna && hna.defaultHidden === false, JSON.stringify(hna && hna.defaultHidden));',
		'		check("hna 已登记且默认不展示（2026-12-03 用户指定；出厂隐藏）", !!hna && hna.defaultHidden === true, JSON.stringify(hna && hna.defaultHidden));');
	out = out.replace('		check("planet 已登记且默认可见", !!planet && planet.defaultHidden === false, JSON.stringify(planet && planet.defaultHidden));',
		'		check("planet 已登记且默认不展示（2026-12-03 用户指定；出厂隐藏）", !!planet && planet.defaultHidden === true, JSON.stringify(planet && planet.defaultHidden));');
	return out;
});

// ── 4) cases-bnb-placeholder：hna 现在出厂隐藏，对照用例要 shown 打开 ──
edit("test/cases-bnb-placeholder.mjs", (s) => {
	const a = '		await storage2.set("shown", ["bnb", "hna"]);';
	const b = '		await storage2.set("shown", ["bnb", "hna"]);   // hna 2026-12-03 起 also 出厂隐藏，要 shown 才抓';
	if (!s.includes(a)) throw new Error("cases-bnb 锚点未命中");
	return s.replace(a, b);
});

console.log("共改 " + n + " 个文件");