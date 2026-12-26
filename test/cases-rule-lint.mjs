// test/cases-rule-lint.mjs —— 规则守卫（方案 A 悬停 + 选当期唯一判定）
//
// ── 为什么需要它 ──
// 2026-10-03 的方案 A（悬停统一走 hoverPool/hoverEvent、元信息彻底删掉）只审计了**主源**，
// 结果 6 个**备选源**（uma-jp-umapyoi / bandori-bestdori-gacha / uma-cn-bwiki / kedr-kaxi /
// uma-jp-bwiki / stellasora-bwiki）的悬停一直不合规却没被发现 —— 用户看到的正是「同一个插件里
// 悬停样式不一致」。教训是：**规则只靠人工审计守不住**，得让机器天天查。
//
// 本守卫守两件事：
//   ① 悬停元信息：**输出层校验**（2026-12-26 起）—— 用夹具把全部来源真跑一遍，直接检查产出的
//      `bannerHover` / `eventHover` 有没有元信息写法（判定在 `harness.mjs` 的 `hoverOutputMetaHits`，
//      词表 = 原 `FORBIDDEN` + 已有悬停词表；只查「名称/说明」段，源站档期原文里的「维护后」「UTC+8」不算）。
//      ⚠️ 旧做法是扫 `30-game-*.js` 的字符串字面量：分不清字面量会不会进悬停（来源标签/错误文案
//      会被误伤，当初只能按缩进挖掉 `registerSource({…})` 整块），也看不到拼装后的真实输出 ⇒ 已退役。
//   ② 静态结构：是否又出现了"本地自制悬停排版"（`buildPoolHover` / `buildEventHover` / `permanentLine`
//      这类函数名）—— 排版只允许有 hoverPool / hoverEvent 一处实现；另含选当期 / 时区 / 配置键等守卫。
//
// ⚠️ 其余静态守卫扫的是 `codeOnly()`（注释/字符串已挖空）：解释性注释里会引用被禁的写法（那是好事）。

import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { createEngine } from "../packages/core/core.mjs";
import { check, section, useFixtures, makeFetchTransport, hoverOutputMetaHits } from "./harness.mjs";
import { readComponentsSource, readParserSharedSource, PARSER_FILES, T } from "./load.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SRC = path.resolve(HERE, "..", "src", "client");

// 正则/除号启发式（`codeOnly` 需要正确识别正则字面量：`/["']/` 这类写法里的引用会让
// 朴素扫描器错位，把后面的代码当成字符串）：`/` 前面是"值"（标识符/数字/`)`/`]`）时是除法，
// 否则是正则；再补上 `return` / `typeof` / `case` / `in` / `of` / `new` 这几个关键字后的正则。
const REGEX_AFTER_WORD = /^(?:return|typeof|case|in|of|new|delete|void|do|else|yield|await)$/;

// 「只留代码」版：去掉注释**并且**挖空字符串/正则内容（保留 `${}` 插值里的代码）。
// ⚠️ 不能再用 `line.replace(/\/\/.*$/, "")` —— 行内 URL 的 `//` 会被当注释，后半行整段被切掉，
//    于是"看起来查过了"其实什么都没查（本文件早期就这么错过了好几处，且会漏报而非误报，更隐蔽）。
//    判据沿用上面的正则/除号启发式（同样的坑别再踩第二次）。
function codeOnly(src) {
	let out = "", i = 0, prev = "";
	const n = src.length;
	while (i < n) {
		const c = src[i], c2 = src[i + 1];
		if (c === "/" && c2 === "/") { while (i < n && src[i] !== "\n") i++; out += "\n"; i++; prev = "\n"; continue; }
		if (c === "/" && c2 === "*") { i += 2; while (i < n && !(src[i] === "*" && src[i + 1] === "/")) { if (src[i] === "\n") out += "\n"; i++; } i += 2; continue; }
		if (c === '"' || c === "'" || c === "`") {
			const q = c; i++;
			while (i < n) {
				if (src[i] === "\\") { i += 2; continue; }
				if (q === "`" && src[i] === "$" && src[i + 1] === "{") {          // 插值里是真代码
					let depth = 1, j = i + 2;
					while (j < n && depth > 0) { if (src[j] === "{") depth++; else if (src[j] === "}") { depth--; if (!depth) break; } j++; }
					out += " " + codeOnly(src.slice(i + 2, j)) + " ";
					i = j + 1; continue;
				}
				if (src[i] === q) { i++; break; }
				if (src[i] === "\n") out += "\n";
				i++;
			}
			out += " "; prev = q; continue;
		}
		if (c === "/") {
			let j = i - 1;
			while (j >= 0 && /\s/.test(src[j])) j--;
			let k = j;
			while (k >= 0 && /[\w$]/.test(src[k])) k--;
			const valueLike = j >= 0 && /[\w$)\]]/.test(src[j]) && !REGEX_AFTER_WORD.test(src.slice(k + 1, j + 1));
			if (!valueLike) {                       // 正则字面量 → 挖空
				let p = i + 1, inClass = false, closed = false;
				while (p < n) { if (src[p] === "\\") { p += 2; continue; } if (src[p] === "\n") break; if (src[p] === "[") inClass = true; else if (src[p] === "]") inClass = false; else if (src[p] === "/" && !inClass) { closed = true; break; } p++; }
				if (closed) { p++; while (p < n && /[a-z]/i.test(src[p])) p++; out += " "; i = p; prev = "/"; continue; }
			}
		}
		out += c; i++;
		if (!/\s/.test(c)) prev = c;
	}
	return out;
}

export default async function run() {
	section("规则守卫（方案 A 悬停：输出层校验元信息；选当期：只有一处判定）");
	const files = readdirSync(SRC).filter((f) => /^30-game-.*\.js$/.test(f)).sort();
	// 2026-10-28（待办 7③）：bwiki 系按 `//#region` 拆成多个 `30-game-bwiki-*.js`。
	// 2026-11-16 按厂商重排后：bwiki 家族只剩**公共层 / 按游戏 helper 4 段**（common / wikitext-common /
	// html-fetchers / stellasora），其余 bwiki 解析器与注册都并进厂商文件（见 README_Dev 结构树）。
	const bwikiFiles = files.filter((f) => f.startsWith("30-game-bwiki"));
	// 2026-11-27：+1 厂商文件（`30-game-manjuu.js` 蓝色星原）⇒ 31。
	// 2026-12-26：+1 厂商文件（`30-game-happyelements.js` 白银之城）⇒ 32。
	// 2026-11-16 按厂商重排：`30-game-*.js` = **30 个厂商文件** + **1 个 biligame 官方新闻 API 公共层**
	// （`30-game-biligame-common.js`；只放物华弥新 longyuan 与闪耀优俊少女国服 cygames 共用的 helper）
	// + **bwiki 系 4 段**（common / wikitext-common / html-fetchers / stellasora）。
	// 少一个 = 漏接线，多一个 = 忘了登记；厂商文件里每条的 registerSource 只有一处。
	const commonFiles = files.filter((f) => f === "30-game-biligame-common.js");
	const vendorFiles = files.filter((f) => !f.startsWith("30-game-bwiki") && f !== "30-game-biligame-common.js");
	check("游戏文件齐备（32 个厂商/系列文件 + 1 个 biligame 公共层 + bwiki 系 4 段 = 37 个）",
		vendorFiles.length === 32 && commonFiles.length === 1 && bwikiFiles.length === 4,
		`厂商=${vendorFiles.length} 公共层=${commonFiles.length} bwiki=${bwikiFiles.length}`);
	// ── 悬停元信息：输出层校验（2026-12-26 取代对 30-game-*.js 字符串字面量的扫词）──
	// 老守卫只扫源码字面量：分不清某个字面量会不会进悬停（来源标签/错误文案会被误伤，
	// 当初只能写 stripEntries 按缩进挖掉 registerSource 整块），也看不到拼装后的真实输出与源站数据。
	// 现在用夹具把全部来源真跑一遍，直接对产出的 bannerHover / eventHover 做元信息比对。
	{
		// 固定时钟覆盖夹具时段（2026-09 ~ 2026-12；悬停只在 ≥2 条在期时产出，所以多取几个点）。
		// 实测以下 4 个时刻能扫到约 49 个默认来源 + 12 个备选抓取器；若夹具大改导致覆盖骤降，
		// 末尾的覆盖度下限断言会提醒补时间点。
		const TIMES = [
			"2026-11-15T04:00:00Z",
			"2026-10-01T00:00:00Z",
			"2026-12-16T04:00:00Z",
			"2026-11-01T00:00:00Z"
		];
		const impl = useFixtures();
		const transport = makeFetchTransport(impl);
		const ALL = T.SOURCES.map((s) => s.id);
		const makeStore = (seed) => {
			const m = new Map(Object.entries(seed || {}));
			return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } };
		};
		const evFn = (v) => (typeof v === "function" ? v : (v && typeof v.default === "function" ? v.default : null));
		const evFetchers = (id) => T.EVENT_FETCHERS[id] || {};
		const hits = [];
		const checkedSources = new Set();
		const checkedAlt = new Set();
		let checkedTexts = 0;
		const scan = (label, text) => {
			if (typeof text !== "string" || text === "") return false;
			checkedTexts++;
			for (const h of hoverOutputMetaHits(text)) hits.push(`${label}：${h}`);
			return true;
		};
		for (const iso of TIMES) {
			const now = Date.parse(iso);
			const engine = createEngine({
				transport,
				storage: makeStore({ hidden: [], shown: ALL }),
				now: () => now,
				timer: { setTimeout, clearTimeout }
			});
			let res = null;
			try { res = await engine.refresh(); } catch { res = null; }
			for (const [id, rec] of Object.entries((res && res.games) || {})) {
				let got = false;
				for (const f of ["bannerHover", "eventHover"]) if (scan(`${id}.${f}`, rec && rec[f])) got = true;
				if (got) checkedSources.add(id);
			}
			// 备选源（手动切源才生效）不进默认引擎轮次 ⇒ 直调它们的抓取器。
			// 米游社系（键名含 miyoushe）复用 cases-p4 已逐款验证的同一批抓取器，且夹具缺失时
			// 每次要等重试（单轮 ~8s）⇒ 跳过；其余备选源全部跑。
			T.setCoreEnv({ now: () => now, transport, timer: { setTimeout, clearTimeout } });
			for (const s of T.SOURCES) {
				const alts = [
					...(s.altSources || []).map((a) => ({ key: a.fetcher, fn: T.GACHA_FETCHERS[a.fetcher], a })),
					...(s.eventAltSources || []).map((a) => ({ key: a.fetcher, fn: evFn(evFetchers(s.id)[a.fetcher]), a }))
				];
				for (const { key, fn, a } of alts) {
					if (typeof fn !== "function" || /miyoushe/.test(key)) continue;
					let d = null;
					try { d = await fn(a.url, undefined, s.tz); } catch { d = null; }
					if (!d) continue;
					let got = false;
					for (const f of ["bannerHover", "eventHover"]) if (scan(`备选 ${s.id}/${key}.${f}`, d[f])) got = true;
					if (got) checkedAlt.add(`${s.id}/${key}`);
				}
			}
		}
		T.setCoreEnv({ now: () => Date.now() });   // 恢复默认真时钟（别把固定时钟漏给后续用例）
		// 守卫自身没瞎：只设很低的下限防"空转"（不钉死当前夹具的数字，免得刷新夹具就红）
		check("悬停输出层校验的覆盖面足够（默认来源 ≥ 20 / 备选抓取器 ≥ 3 / 悬停文本 ≥ 50 条）",
			checkedSources.size >= 20 && checkedAlt.size >= 3 && checkedTexts >= 50,
			`默认=${checkedSources.size} 备选=${checkedAlt.size} 文本=${checkedTexts}`);
		// 反面自证：词表里的每一类写法都真的会被判出来（否则把正则改坏也会假绿）
		{
			const bad = [
				["池名 ⏎ 11-01 00:00 ~ 11-10 00:00 ⏎ —— 接下来的预测卡池（按日服时差推算，非官方时刻表） ——", "推算说明/分隔线"],
				["池名（id 123） ⏎ 11-01 00:00 ~ 11-10 00:00", "内部 id"],
				["池名 ⏎ 11-01 00:00 ~ 11-10 00:00 ⏎ 另有 3 个未列出", "抓取统计"],
				["池名 ⏎ 11-01 00:00 ~ 11-10 00:00 ⏎ 社区数据库（非官方源）", "来源可信度"],
				["池名 ⏎ 11-01 00:00 ~ 11-10 00:00 ⏎ 时区 tz=Asia/Shanghai（推测）", "时区说明"],
				["池名 ⏎ 11-01 00:00 ~ 11-10 00:00 ⏎ 源站为官网公告（自标）", "来源说明"],
				["池名 ⏎ 11-01 00:00 ~ 11-10 00:00 ⏎ end_date=2147483647 哨兵", "源站字段名"],
				["池名 ⏎ 11-01 00:00 ~ 11-10 00:00 ⏎ 来源：官方公告", "来源/官方公告"],
				["池名 ⏎ 11-01 00:00 ~ 11-10 00:00（来源：官方公告）", "档期行后追加元信息"]
			];
			const missed = bad.filter(([t]) => hoverOutputMetaHits(t.replace(/ ⏎ /g, "\n")).length === 0).map(([, why]) => why);
			check("悬停元信息判定器能识别各类历史违规写法（反面自证）", missed.length === 0, missed.join(" / "));
			// 正面自证：源站自带的档期原文（维护后 / UTC+8）不算元信息
			const good = [
				"黄金周纪念 1日1次免费10连招募   9月29日维护后~11月9日23:59",
				"弦定观测「桃笺为契」：涂山小玉\n羁点观测「绯影入怀」：花之舞\n2026年11月26日开服后 - 2026年12月17日 03:59（UTC+8）"
			];
			const falsePos = good.filter((t) => hoverOutputMetaHits(t).length > 0);
			check("源站档期原文里的「维护后 / UTC+8」不误判为元信息（正面自证）", falsePos.length === 0, falsePos.join(" / "));
		}
		check("悬停输出里没有已知的元信息写法（输出层校验；源站档期原文不算）", hits.length === 0, hits.slice(0, 6).join(" / "));
	}

	// 排版只允许一处实现：不许再出现本地自制的 buildPoolHover / buildEventHover / permanentLine
	const LOCAL = /(?:function|const|let|var)\s+([A-Za-z_$][\w$]*)\s*[=(]/g;
	const localHover = [];
	for (const f of files) {
		const code = codeOnly(readFileSync(path.join(SRC, f), "utf8"));
		for (const m of code.matchAll(LOCAL)) {
			const name = m[1].replace(/^ns_[a-z0-9_]+?_/i, "");
			if (/^(buildPoolHover|buildEventHover|permanentLine|hoverPool|hoverEvent)$/.test(name)) {
				localHover.push(`${f}: ${m[1]}`);
			}
		}
	}
	check("没有本地自制的悬停排版实现（只允许共用 hoverPool / hoverEvent）", localHover.length === 0, localHover.join(" / "));

	// ── 「覆盖 now / 选当期」也要只有一处实现（2026-10-03 普查：曾散成 92 处 / 25 种写法）──
	// 允许的出现位置：解析器共用段（`PARSER_FILES`，原 `25-parser-shared.js`）的三个函数体内
	// （coversNow / coversNowBounded / pickCovering）。
	{
		const INLINE = /[A-Za-z_$][\w$.]*\.startTs\s*<=\s*now\s*&&\s*[A-Za-z_$][\w$.]*\.endTs\s*>=\s*now/;
		const hits = [];
		for (const f of readdirSync(SRC).filter((x) => /^(?:20-source-core|22-fetcher-core|2[3-9]-parser-|30-game-.*)\.js$/.test(x))) {
			const src = readFileSync(path.join(SRC, f), "utf8");
			// 把唯一真源那段挖掉（挖法同迁移脚本：从标记到 pickCovering 的返回行）
			const ia = src.indexOf("// ── 「覆盖 now」与「选当期」（**唯一真源**）");
			const ib = src.indexOf("return o.first ? (list[0] || null) : list;", ia);
			const body = ia >= 0 && ib >= 0
				? src.slice(0, ia) + src.slice(src.indexOf("\n", src.indexOf("}", ib)) + 1)
				: src;
			body.split("\n").forEach((l, i) => {
				if (l.trim().startsWith("//")) return;
				if (INLINE.test(l)) hits.push(`${f}:${i + 1}  ${l.trim().slice(0, 90)}`);
			});
		}
		check("没有内联的「覆盖 now」判定（一律走 coversNow / coversNowBounded / pickCovering）", hits.length === 0, hits.slice(0, 4).join(" / "));
		// 反证：三个共用判定必须真的在
		const p30 = readParserSharedSource();
		check("共用判定 coversNow / coversNowBounded / pickCovering 存在",
			/function coversNow\(/.test(p30) && /function coversNowBounded\(/.test(p30) && /function pickCovering\(/.test(p30));
	}

	// ── 无年份日期的两条规则：补年份 / 跨年（2026-10-03 收敛，此前 12+ 处 4 种写法）──
	{
		const p30 = readParserSharedSource();
		check("共用 inferYear / endsNextYear / YEAR_HINT_MONTH_GAP 存在",
			/function inferYear\(/.test(p30) && /function endsNextYear\(/.test(p30) && /const YEAR_HINT_MONTH_GAP = \d+;/.test(p30));
		const bad = [];
		for (const f of readdirSync(SRC).filter((x) => x.endsWith(".js"))) {
			const code = codeOnly(readFileSync(path.join(SRC, f), "utf8"));
			// 内联的"结束早于开始 → 次年"判定（应走 endsNextYear）
			if (/\w+\.mo\s*<\s*\w+\.mo\s*\|\||\w+\s*<\s*\w+\s*&&\s*\w+\.d\s*<\s*\w+\.d/.test(code)) bad.push(`${f}: 内联月日跨年判定`);
			if (/(?:nowYear|year|y1|lastY)\s*\+\s*1/.test(code) && !/endsNextYear|YEAR_HINT_MONTH_GAP/.test(code)) bad.push(`${f}: 内联 nowYear+1`);
			// 又出现本地 yearOf 副本
			if (/function\s+\S*yearOf\s*\(/.test(code)) bad.push(`${f}: 本地 yearOf 副本`);
		}
		// 白名单：bwiki 的**滚动列表版**（比的是"上一条的月"，语义不同，已改用共用常量）；
		// 解析器共用段（原 `25-parser-shared.js`，现 `PARSER_FILES`）本身就是那些共用实现的所在。
		const allow = new Set(["42-parsers-bwiki.js", ...PARSER_FILES]);   // 首项是旧名（压平后见 30-game-bwiki-common.js）；字符串原样保留，不改代码
		const real = bad.filter((b) => !allow.has(b.split(":")[0]));
		check("没有内联的跨年判定 / 本地 yearOf 副本（一律走 endsNextYear / inferYear）", real.length === 0, real.slice(0, 4).join(" / "));
	}

	{
		const dup = [];
		for (const f of files) {
			const code = codeOnly(readFileSync(path.join(SRC, f), "utf8"));
			if (/(?:^|[;{}\s])(?:const|let|var)\s+\S*ENT_EXTRA\s*=/.test(code)) dup.push(`${f}: 本地 ENT_EXTRA`);
			if (/(?:^|[;{}\s])function\s+\S*(?:decodeExtra|plain)\s*\(/.test(code)) dup.push(`${f}: 本地 decodeExtra/plain`);
			// 时间戳/排序工具：2026-10-03 收敛（曾各 2~3 份，umapyoi 那份还缺 null 守卫）
			// ⚠️ 只认「被赋成函数」的：解析器里还有同名的**局部变量**（如
			//    `const toTs = parseUmaInstant(...)`），那不是工具副本，不该报。
			if (/(?:const|let|var)\s+\S*toTs\s*=\s*(?:\(|function\b|async\b)/.test(code)) dup.push(`${f}: 本地 toTs`);
			if (/(?:const|let|var)\s+\S*byNewestStart\s*=\s*(?:\(|function\b|async\b)/.test(code)) dup.push(`${f}: 本地 byNewestStart`);
		}
		check("没有本地自制的实体表/解码/时间戳/排序工具（只允许解析器共用段 PARSER_FILES 那一份）", dup.length === 0, dup.slice(0, 5).join(" / "));
		const shCode = codeOnly(readParserSharedSource());   // 查代码，别被解释性注释误报
		check("共用 ENTITIES_EXTRA / decodeExtra / htmlText / htmlTextTight 存在",
			/const ENTITIES_EXTRA = \{/.test(shCode) && /function decodeExtra\(/.test(shCode) && /function htmlText\(/.test(shCode) && /function htmlTextTight\(/.test(shCode));
		check("共用 numOrNull / byNewestStart 存在", /function numOrNull\(/.test(shCode) && /function byNewestStart\(/.test(shCode));
		check("常驻计数行只有本体那一份措辞（41 直接调 permanentLine，不再自带副本）",
			!/function hoverPermanentLine/.test(shCode) && /function permanentLine\(/.test(readParserSharedSource()));
		// 反证：并集表必须真的覆盖原来 5 张表里出现过的实体（抽查几个"只有个别表有"的）
		for (const e of ["middot", "yen", "hearts", "star", "trade", "thinsp", "laquo", "copy"]) {
			check(`并集表含 &${e};`, new RegExp(`\\b${e}:`).test(shCode));
		}
	}

	// ── 面板：doRefresh 必须经 ref 读"最新设置"，不能闭包冻结 ──
	// 2026-10-03 用户报「面板显示 23 条条目，计数只有 22」→ 根因：
	//   `s` 每次渲染都是新对象，而 `doRefresh` 被 useCallback 记忆化在 `[scope, engine]`，
	//   于是它闭包里的 `s` 永远停在**首次渲染**那一刻：
	//     渲染那条路用当次 s → 23 行；`doRefresh` 里算计数用冻结的 s → 只数到 22。
	//   挂载后才勾选的条目会被**整个漏出报告**（不计入分母、失败也不进明细）。
	// 之所以要机器守：这个 bug 完全不影响抓取、不报错，只让顶部那行数字差 1 —— 靠人看代码很难发现。
	{
		const comp = readComponentsSource();
		const i = comp.indexOf("const doRefresh = ");
		const j = i >= 0 ? comp.indexOf("}, [scope, engine]);", i) : -1;
		check("能定位 doRefresh 函数体（守卫自身没瞎）", i >= 0 && j > i, `i=${i} j=${j}`);
		if (i >= 0 && j > i) {
			// ⚠️ 必须先在 codeOnly 上扫：解释性注释里会引用 `` `s` ``（本守卫的注释自己就这么写），
			//    直接扫原文会把注释里的示例当成代码命中 —— 这个坑本文件已经踩过好几次。
			const body = codeOnly(comp.slice(i, j));
			// 裸 `s`（`s.` / `(s)` / `s)` 等）：`sRef` 不会被误匹配，因为 `s` 后紧跟 `R` 不是词边界
			const bare = [...body.matchAll(/(?:^|[^\w$.])s\b/g)].map((m) => m[0].trim());
			check("doRefresh 里不直接读闭包中的 s（会冻结在首次渲染 → 计数少算）", bare.length === 0, "裸 s：" + bare.join(" / "));
			check("doRefresh 经 sRef.current 读最新设置", /getVisibleEntries\(sRef\.current\)/.test(body));
		}
		const compCode = codeOnly(comp);
		check("sRef 存在且每次渲染都同步最新 s", /const sRef = \(0, react\.useRef\)\(s\);/.test(compCode) && /sRef\.current = s;/.test(compCode));
	}

	// ── 配置键必须成套：DEFAULT_SETTINGS 里有的，引擎 CONFIG_KEYS 必须都读 ──
	// 2026-10-03 用户报「勾选 p5x 后点刷新，这条不刷新」→ 根因就是这里漏了一个键：
	//   `shown`（用户明确打开的条目，用来覆盖出厂 `defaultHidden`）在 10-config.js 里有、
	//   在 engine-head.js 的 CONFIG_KEYS 里**没有** → `readSettings()` 永远回落到 `[]`
	//   → `isEntryHidden` 对 `defaultHidden` 条目恒为 true → 刷新**一个请求都不给它发**。
	//   而面板直接读宿主表单快照，所以"行能显示出来" —— 正是用户看到的"显示了、但刷不动它"。
	// 为什么必须机器查：加设置项很容易（10-config.js 一行），但让它真被引擎读到需要**同时**改
	//   engine-head.js 的另一处；两处不在同一文件、没有类型约束、漏了也不报错。
	{
		const cfgText = readFileSync(path.join(SRC, "10-config.js"), "utf8");
		const i = cfgText.indexOf("const DEFAULT_SETTINGS = {");
		const defBlock = i >= 0 ? cfgText.slice(i, cfgText.indexOf("};", i)) : "";
		const defKeys = [...defBlock.matchAll(/^\t{3}([A-Za-z_$][\w$]*):/gm)].map((m) => m[1]);
		const ehText = readFileSync(path.join(SRC, "engine-head.js"), "utf8");
		const j = ehText.indexOf("const CONFIG_KEYS = [");
		const cfgBlock = j >= 0 ? ehText.slice(j, ehText.indexOf("];", j)) : "";
		const cfgKeys = [...cfgBlock.matchAll(/"([A-Za-z_$][\w$]*)"/g)].map((m) => m[1]);
		check("能解析出 DEFAULT_SETTINGS 与 CONFIG_KEYS（守卫自身没瞎）", defKeys.length >= 10 && cfgKeys.length >= 10, `def=${defKeys.length} cfg=${cfgKeys.length}`);
		const missing = defKeys.filter((k) => !cfgKeys.includes(k));
		check("DEFAULT_SETTINGS 的每个键都在引擎 CONFIG_KEYS 里（漏了就会「设了却不生效」）", missing.length === 0, "漏读：" + missing.join(", "));
	}

	// ── P2：不许再攒死声明（2026-10-03 一次清掉 13 个）──
	// 判定：文件顶层声明，在**生产代码**里除声明行外 0 引用，且**未**被 44-test-exports.js 导出。
	// ⚠️ 排除 44-test-exports.js 是关键：测试面符号（导出给测试的纯函数）看起来"没人用"，
	//    删掉就会连带删掉测试覆盖 —— 这一步必须区分开。
	{
		const DECL = /^([ \t]*)(?:async\s+function|function|const|let|var|class)\s+([A-Za-z_$][\w$]*)/;
		const all = readdirSync(SRC).filter((f) => f.endsWith(".js"));
		const cache = new Map();
		for (const f of all) cache.set(f, codeOnly(readFileSync(path.join(SRC, f), "utf8")));
		const exportsCode = cache.get("44-test-exports.js") || "";
		const dead = [];
		for (const f of all) {
			if (f === "44-test-exports.js") continue;
			const lines = cache.get(f).split("\n");
			let base = null;
			for (const l of lines) {
				if (l.trim() === "" || l.trim().startsWith("//")) continue;
				const ind = l.length - l.trimStart().length;
				if (base === null || ind < base) base = ind;
			}
			for (const l of lines) {
				if (l.length - l.trimStart().length !== base) continue;
				const m = DECL.exec(l);
				if (!m) continue;
				const name = m[2];
				if (new RegExp(`\\b${name}\\b`).test(exportsCode)) continue;      // 测试面 → 不算死
				let refs = 0;
				for (const g of all) {
					if (g === "44-test-exports.js") continue;
					refs += (cache.get(g).match(new RegExp(`\\b${name}\\b`, "g")) || []).length;
				}
				if (refs <= 1) dead.push(`${f}: ${name}`);                        // 1 = 只有声明自己
			}
		}
		check("没有死声明（顶层声明在生产代码里至少被引用一次，或已导出给测试）", dead.length === 0, dead.slice(0, 6).join(" / "));
	}

	// 反证：共用工具必须真的在（否则上面的守卫会因为"没实现"而假通过）
	// ⚠️ 2026-10-03：`41-sources-shared.js` 已内联进 `25-parser-shared.js`（用户要求按厂商合并文件）；
	//    2026-10-28 又按职责拆成 `PARSER_FILES` 那 7 段 —— 所以下面查的是**拼回来的**那份共用源。
	const shared = codeOnly(readParserSharedSource());
	check("共用工具 hoverPool / hoverEvent 存在", /function hoverPool\(/.test(shared) && /function hoverEvent\(/.test(shared));
	// 2026-11-11 用户拍板：**彻底移除**「窗口超过 120 天 = 长期/常驻」判定。
	// 守卫改成反向：src 里不许再出现该规则的常量 / 函数 / 选项名（防止有人把旧逻辑加回来）。
	{
		const offenders = [];
		for (const f of readdirSync(SRC).filter((n) => n.endsWith(".js"))) {
			const t = codeOnly(readFileSync(path.join(SRC, f), "utf8"));
			if (/LONG_TERM_MAX_WINDOW_DAYS|isLongTermWindow|isLongTermEvent|dropLongTerm|keepLongTerm/.test(t)) offenders.push(f);
		}
		check("「120 天 = 长期/常驻」判定已彻底移除（src 里不再有 LONG_TERM / isLongTerm* / dropLongTerm / keepLongTerm）",
			offenders.length === 0, offenders.join(" / "));
		// 不要误删**另一个概念**：永久活动（endTs == null 且类别含「永久」）与「以及常驻活动 N 项」计数行仍在。
		check("永久活动判定与计数行仍在（isPermanentEvent / 「以及常驻活动 N 项」是另一个概念）",
			/function isPermanentEvent\(/.test(shared) && /以及常驻活动/.test(readParserSharedSource()));
	}

	// ── 悬停时区守卫：`buildEventHover` / `buildPoolHover` 的调用**必须**传源站 tz（2026-10-21）──
	// 口径：悬停 = **源站墙钟原文**（游戏内公告那串时间）。`tz` 参数故意**不给默认值** ——
	// 漏传不会抛错，只会让 `fmtWindow` 静默退回**运行环境本机时区**：UTC 机器上悬停比外显早 8 小时
	// （用户 2026-10-21 实测到：悬停 06:00 vs 外显 14:00）。这类"只在海外机器上出错"的问题靠人眼
	// 审计守不住（CI 跑 UTC、本地跑 +08，两边都可能碰巧对），所以静态扫全仓调用点。
	//
	// ⚠️ 2026-11-07（P3）：悬停的**生成器**多了 `hoverTextFromItems(items, kind, tz)`（与上面两个
	// **同一排版**，解析器直出条目后改由它生成文本）。它同样**必须**收源站 tz ⇒ 一并纳入这条守卫。
	{
		// 从 `(` 之后扫到配对的 `)`，取实参文本。扫的是 codeOnly 结果（字符串/正则/注释已挖空），
		// 所以括号一定属于代码本身，模板字面量里的括号不会把扫描带偏。
		const argsOf = (code, open) => {
			let depth = 1, i = open;
			while (i < code.length && depth > 0) {
				const c = code[i];
				if (c === "(" || c === "[" || c === "{") depth++;
				else if (c === ")" || c === "]" || c === "}") depth--;
				i++;
			}
			return code.slice(open, i - 1);
		};
		const lineAt = (code, idx) => code.slice(0, idx).split("\n").length;
		const bad = [], defs = new Set();
		let calls = 0;
		for (const f of readdirSync(SRC).filter((x) => x.endsWith(".js"))) {
			const code = codeOnly(readFileSync(path.join(SRC, f), "utf8"));
			for (const m of code.matchAll(/\b(buildEventHover|buildPoolHover|hoverTextFromItems)\b\s*\(/g)) {
				const args = argsOf(code, m.index + m[0].length);
				// 定义处（`function buildEventHover(...)`）：形参里必须有 tz，且**不许**给默认值
				if (/function\s+$/.test(code.slice(0, m.index))) {
					defs.add(m[1]);
					if (!/\btz\b/.test(args) || /\btz\s*=/.test(args)) bad.push(`${f}:${lineAt(code, m.index)} ${m[1]} 定义缺少 tz 形参（或给了默认值）`);
					continue;
				}
				calls++;
				if (!/\btz\b/.test(args)) bad.push(`${f}:${lineAt(code, m.index)} ${m[1]}(…) 调用未传 tz`);
			}
		}
		check("守卫自身没瞎：三个生成器都定位到了定义、且找到 ≥15 个调用点",
			defs.has("buildEventHover") && defs.has("buildPoolHover") && defs.has("hoverTextFromItems") && calls >= 15,
			`defs=${[...defs].join(",")} calls=${calls}`);
		check("每个 buildEventHover / buildPoolHover / hoverTextFromItems 调用都传了源站 tz（漏传会退回本机时区）",
			bad.length === 0, bad.slice(0, 6).join(" / "));
	}

	// ── 源站墙钟原文守卫：`fmtWindow` / `fmtMdHm` / `fmtYmdHm` / `range2` 的调用**必须**显式传 tz ──
	// （2026-11-07 用户实测：`range2` 的起点是源站原文、终点却按**本机时区**渲染 ⇒ `TZ=UTC` 下
	//   明日方舟活动区间 `11-15 03:59` 变成 `11-14 19:59`，同一条区间两端差 8 小时。
	//   `range2` 现在只被**活动备选源**「PRTS 活动一览」那一处调用（`collectPrtsEvents`），仍是同一类风险。）
	// 为什么必须静态扫：+08 机器上源站时区恰好等于本机 ⇒ 这个 bug 本地永远看不出来；
	//   门禁虽然跑 UTC，但只有"断言了具体字面量"才抓得住（见 cases-tz ⑦ 的两游戏用例）。
	// 允许"不传 tz"的只有下面 5 处（每条都在源码注释里写明原因）：
	//   · 2 处**显示层**（81-schedule-model.js 的 localWin / localWinText：外显 = 用户本机时区）；
	//   · 3 处**本机墙钟同源解析**（30-game-bluearchive.js：ts 由本机墙钟 `new Date(...)` 合成，
	//     解析/渲染同口径 ⇒ 文本 roundtrip 稳定；改传 tz 必须同时改解析方向，属另一类问题）。
	//     第三处是 2026-11-26 修 ba-global / ba-jp(GameKee 备选) 日粒度窗口时新增的
	//     `eventWindow.startTs, eventWindow.endTs`（标题只有日期 ⇒ 00:00 ~ 23:59）。
	{
		const argsOf = (code, open) => {
			let depth = 1, i = open;
			while (i < code.length && depth > 0) {
				const c = code[i];
				if (c === "(" || c === "[" || c === "{") depth++;
				else if (c === ")" || c === "]" || c === "}") depth--;
				i++;
			}
			return code.slice(open, i - 1);
		};
		const lineAt = (code, idx) => code.slice(0, idx).split("\n").length;
		// 按「函数名 + 实参原文（空白归一）」精确匹配，**不用行号**（行号会随改动漂）。
		const normArgs = (s) => s.replace(/\s+/g, " ").trim();
		const ALLOW = new Set([
			"fmtWindow|startTs, endTs",                        // 81-schedule-model.js localWin（显示层）
			"fmtWindow|r.startTs + sa, r.endTs + sb",          // 81-schedule-model.js localWinText（显示层）
			"fmtWindow|eventRow.startTs, eventRow.endTs",      // 30-game-bluearchive.js（本机墙钟同源解析）
			"fmtWindow|pool.win.startTs, pool.win.endTs",      // 30-game-bluearchive.js（同上）
			"fmtWindow|eventWindow.startTs, eventWindow.endTs" // 30-game-bluearchive.js（同上）
		]);
		const bad = [];
		let calls = 0;
		for (const f of readdirSync(SRC).filter((x) => x.endsWith(".js"))) {
			const code = codeOnly(readFileSync(path.join(SRC, f), "utf8"));
			for (const m of code.matchAll(/\b(fmtWindow|fmtMdHm|fmtYmdHm|range2)\s*\(/g)) {
				if (/function\s+$/.test(code.slice(0, m.index))) continue;   // 定义处（形参里有 tz，不是调用）
				const args = argsOf(code, m.index + m[0].length);
				calls++;
				if (/\btz\b/.test(args)) continue;
				if (!ALLOW.has(`${m[1]}|${normArgs(args)}`)) {
					bad.push(`${f}:${lineAt(code, m.index)} ${m[1]}(${normArgs(args).slice(0, 70)}) 未传 tz`);
				}
			}
		}
		check("守卫自身没瞎：源站墙钟格式化函数（含 range2）共扫到 ≥60 个调用点", calls >= 60, `calls=${calls}`);
		check("每个 fmtWindow / fmtMdHm / fmtYmdHm / range2 调用都显式传了源站 tz（漏传会退回本机时区）",
			bad.length === 0, bad.slice(0, 8).join(" / "));
	}

	// ── 时区口径的**接线**守卫（2026-10-21）：外显=本机时区、悬停=源站原文，两边必须真接上 ──
	// 光有 localWin/localWinText 这两个纯函数不算数 —— 得确认渲染层**确实用了**它们，
	// 且悬停的 title 没有被顺手换成换算后的文本（那正是本次最容易搞反的一处）。
	{
		const comp = codeOnly(readComponentsSource());
		check("新面板外显：scheduleNormalize 的 raw 走 localDatesOf（拿不到才回落源站原文）",
			/function scheduleNormalize\([\s\S]{0,900}?localDatesOf\(g, isG, now\) \|\| rawSrc/.test(comp));
		check("旧面板外显：卡池/活动两列的时间格都走 localDatesOf",
			(comp.match(/displayTimeCell\(localDatesOf\(g, (?:true|false), now\) \|\| g\.(?:bannerDates|eventDates) \|\|/g) || []).length === 2);
		check("悬停保持源站原文：两列 title 仍用 bannerDatesRaw / eventDatesRaw（没换成换算值）",
			/title: withFailNote\(g\.bannerDatesRaw \|\| g\.bannerDates/.test(comp)
			&& /title: withFailNote\(g\.eventDatesRaw \|\| g\.eventDates/.test(comp));
		check("悬停/探头不显示换算后的 raw（三处悬停文本一律 rawSrc 优先：名称格 / 日期格 / 探头原文本）",
			!/\[x\.title, x\.raw\]/.test(comp) && (comp.match(/x\.rawSrc \|\| x\.raw/g) || []).length === 3);
	}

	// ── 外显口径统一（2026-11-01）：「近期」/ 留白卡的事项名与表格格子读**同一份** `show` ────────────
	// 表格格子里外显的是 `x.show`（卡池侧角色名）；「近期」与留白卡原来读 `x.title`（源站原文 = 池名）
	// ⇒ 同一口卡池"表格显角色名、近期显池名"（用户 2026-11-01 指出）。`title` 是**悬停用的源站原文**，
	// 不许拿去当可见文本 —— 所以下面既正向断言 `show`，也反向断言"没有退回 title 开头"。
	// ⚠️ 这几条要匹配**字符串字面量**（类名与「—」），`codeOnly` 会把字符串挖空 ⇒ 用未去注释的 raw。
	{
		const raw = readComponentsSource();
		const comp = codeOnly(raw);
		check("「近期」行的事项名取 show（show → title → raw 逐级兜底）",
			/className: "gacha-cal-sched-what", title: scheduleHoverText\(x\), children: [\s\S]{0,200}?children: x\.show \|\| x\.title \|\| x\.raw \|\| "—"/.test(raw));
		check("「近期」行不再以 title 开头（反向：.gacha-cal-sched-what 里没有 children: x.title ||）",
			!/gacha-cal-sched-what"[\s\S]{0,200}?children: x\.title \|\|/.test(raw));
		check("「近期」行的悬停仍是 scheduleHoverText(x)（源站原文，没被换成 show）",
			/className: "gacha-cal-sched-what", title: scheduleHoverText\(x\)/.test(raw));
		check("表格格子 + 探头行仍是同一份表达式（两处 x.show || x.title || x.raw）",
			(raw.match(/children: x\.show \|\| x\.title \|\| x\.raw \|\| "—"/g) || []).length === 2,
			String((raw.match(/children: x\.show \|\| x\.title \|\| x\.raw \|\| "—"/g) || []).length));
		check("留白卡两处事项名（大标题 + 「再往后两件」那一行）也取 show",
			(raw.match(/children: it\.show \|\| it\.title \|\| ""/g) || []).length === 2,
			String((raw.match(/children: it\.show \|\| it\.title \|\| ""/g) || []).length));
		check("show 的语义本体：卡池侧有 roles ⇒ cleanRoleNames，否则 title；活动侧 ⇒ g.eventShow || title",
			/const show = \(isG && roles\) \? \(cleanRoleNames\(roles, g\.id\) \|\| title\) : \(isG \? title : \(g\.eventShow \|\| title\)\);/.test(comp));
		// 活动侧那个只给显示的事项名（`eventShow`）必须**真从抓取结果透传进面板** ——
		// 少这一行，scheduleNormalize 永远读不到它，兑换期那行就退回活动名（静默失效，测试看不出来）。
		// ⚠️ 断言里有字符串字面量（`""`）⇒ 用 codeOnly 挖空后的 comp 匹配不到，必须用 raw。
		check("面板把 `eventShow` 从抓取结果透传给 scheduleNormalize（只给显示，没有就不传）",
			/event: sc\.event \|\| g\.event,[\s\S]{0,500}?eventShow: sc\.eventShow \|\| ""/.test(raw));
		check("title 仍只作源站原文（悬停侧的 orig 构造没被 show 牵连）",
			/const orig = title \+ \(datesRaw \? "\\n" \+ datesRaw : ""\);/.test(raw));
		// 侧栏轮播读不到 show：它的 `title` 字段装的就是外显文本（同一公式）—— 一并钉住，免得只改一处。
		check("轮播清单元件的事项名仍是同一个外显公式（tickerItemsOf 的 title）",
			/title: \(isG && roles\) \? \(cleanRoleNames\(roles, g\.id\) \|\| title\) : title,/.test(comp));
	}

	// ── 新面板**日期格**悬停（原待办第 9 项）：格子上真的接了新纯函数；正常态不补提示 ──
	// 2026-11-27 用户口径：删掉解释性旁白（沿用旧值 / 上次成功 / 无数据），只剩失败原因一行。
	// 反向断言：函数体里不许再出现这三类字样，且正常态直接回源站原文。
	{
		const raw = readComponentsSource();
		const comp = codeOnly(raw);
		check("日期格悬停已接线：有数据 / 无数据两处 .gacha-cal-sched-cm 的 title 都是 scheduleDateHover",
			/className: "gacha-cal-sched-cm gacha-cal-sched-num", title: scheduleDateHover\(x\)/.test(raw)
			&& /className: "gacha-cal-sched-cm gacha-cal-sched-num", title: scheduleDateHover\(null\)/.test(raw));
		const from = comp.indexOf("function scheduleDateHover(");
		const to = comp.indexOf("function scheduleRank(", from);
		const body = from >= 0 && to > from ? comp.slice(from, to) : "";
		// 字符串字面量会被 codeOnly 抹掉 ⇒ 否定断言用"原文去掉注释"的版本（否则注释里那句"已删…"会自打脸）。
		const bodyNoComment = (() => {
			const a = raw.indexOf("function scheduleDateHover(");
			const b = raw.indexOf("function scheduleRank(", a);
			return a >= 0 && b > a ? raw.slice(a, b).replace(/\/\/[^\n]*/g, "").replace(/\/\*[\s\S]*?\*\//g, "") : "";
		})();
		const nanny = /沿用旧值|上次成功|无数据/.test(bodyNoComment);
		check("日期格正常态不补提示：只剩 failText 一个来源，正常态直接回原文；不许再出现解释性旁白",
			(/if \(!dates\) return failText/.test(body)
			&& /return failText \? dates/.test(body)
			&& !nanny),
			`from=${from} to=${to} 旁白残留=${nanny}`);
	}

	// ── 漏逗号守卫（2026-11-08 真机事故）：数组元素之间漏逗号**不是语法错误** ──
	// 事故经过：在 `children: [ ... ]` 里插入一个 jsx 元素时，忘了给上一条补逗号
	//   ⇒ `label(...)(span(...))` 语法合法、运行时 `undefined is not a function`
	//   ⇒ build.mjs 的语法自检放行 ⇒ 用户看到**整个设置页白屏**。
	// 判据：一行以 `] })`（无逗号）结尾，下一非空行以 `(0, react_jsx_runtime.` 开头。
	{
		const files = readdirSync(SRC).filter((f) => f.endsWith(".js"));
		const bad = [];
		for (const f of files) {
			const lines = readFileSync(path.join(SRC, f), "utf8").split("\n");
			for (let i = 0; i < lines.length - 1; i++) {
				if (!/\] \}\)$/.test(lines[i].replace(/\s+$/, ""))) continue;
				let j = i + 1;
				while (j < lines.length && lines[j].trim() === "") j++;
				if (j >= lines.length) continue;
				if (/^\(0, react_jsx_runtime\./.test(lines[j].trim())) bad.push(`${f}:${i + 1}`);
			}
		}
		check("数组元素之间没有漏逗号（`] })` 后直接跟 jsx 调用会被解析成函数调用）", bad.length === 0, bad.join(", "));
	}

	// ── 紧急度着色只能按条目各自算（2026-11-11 用户反馈：一条临期 ⇒ 整格所有条目都变红）──
	// 格子级 `[data-u]` 选择器会沿染探头里的同名子类（同级且后出现会覆盖条目级规则）。
	// 守卫：样式里不允许再出现 `.gacha-cal-sched-cell[data-u=...] .gacha-cal-sched-cn/-cm` 这类后代选择器。
	{
		const css = readFileSync(path.join(SRC, "styles", "schedule.css"), "utf8");
		const bad = css.split("\n").filter((l) => /\.gacha-cal-sched-cell\[data-u=[^\]]*\][^{]*\.gacha-cal-sched-(cn|cm)/.test(l));
		check("紧急度着色不用格子级 data-u 选择器（会把探头里的同类条目一起染色）", bad.length === 0, bad.join(" ⏎ "));
	}
	// ── 迷你条动画只许作用在**首屏可见的少数行**（2026-11-15 用户反馈"迷你条动画稍微有点掉帧"）──
	// 实测：全表 50 行一起跑 = 3600+ 个 transform 动画 ⇒ 开面板动画期间 p50 27ms / 90% 帧 > 40ms；
	// 只动前 4 行 = 390 个动画 ⇒ p50 12ms / p90 18ms。守卫：选择器必须带行级作用域，且不许再出现
	// 无作用域的 `.gacha-cal-sched-tl i[data-f]{animation` 写法（那是掉帧的根因）。
	{
		const motionCss = readFileSync(path.join(SRC, "styles", "schedule-motion.css"), "utf8");
		const scoped = motionCss.split("\n").filter((l) => /gacha-cal-sched-tl i\[data-f\]\{animation:/.test(l));
		check("迷你条动画选择器带行级作用域（.gacha-cal-sched-trow.is-anim …）",
			scoped.length >= 1 && scoped.every((l) => l.includes(".gacha-cal-sched-trow.is-anim ")),
			scoped.slice(0, 3).join(" ⏎ "));
		const unscoped = motionCss.split("\n").filter((l) => /\{animation:gacha-cal-bar-in/.test(l)
			&& !l.includes(".gacha-cal-sched-trow.is-anim "));
		check("没有无作用域的迷你条动画（全表 3600+ 动画会掉帧）", unscoped.length === 0, unscoped.join(" ⏎ "));
		const viewSrc = readFileSync(path.join(SRC, "82-schedule-view.js"), "utf8");
		check("游戏行渲染时按 BAR_ANIM_ROWS 挂 is-anim（行号决定是否起步动画）",
			/const BAR_ANIM_ROWS = \d+;/.test(viewSrc)
			&& /const rowOf = \(g, i\) =>/.test(viewSrc)
			&& /\(i < BAR_ANIM_ROWS \? " is-anim" : ""\)/.test(viewSrc));
	}

	// ── 设置页导航图标（2026-11-09 DSH 更新后）：必须走官方槽位 `settings.section.icon` ──	// ── 设置页导航图标（2026-11-09 DSH 更新后）：必须走官方槽位 `settings.section.icon` ──
	// 2026-11-09：旧写法（MutationObserver 直改 DOM）已彻底删除，只保留官方槽位。
	// （第一个 span 是图标容器、文本为空）⇒ 旧判据失效、图标丢失（真机发现）。
	{
		const src = readFileSync(path.join(SRC, "90-plugin.js"), "utf8");
		check("设置页导航图标注册了 `settings.section.icon` 槽位", /name:\s*"settings\.section\.icon"/.test(src));
		check("图标槽位的 id 与设置分区 id 一致（gacha-calendar）", /name:\s*"settings\.section\.icon"[\s\S]{0,240}?id:\s*"gacha-calendar"/.test(src));
		// 只看**代码**（codeOnly 剥掉注释）：注释里会记录旧方案的名字，不能当成残留。
		const code = codeOnly(src);
		check("旧的 DOM 注入方案已彻底删除（代码里再无 MutationObserver / navIconBySlot / CAL_ICON_SVG）",
			!/MutationObserver|navIconBySlot|CAL_ICON_SVG|gachaCalIcon/.test(code),
			[(/MutationObserver/), (/navIconBySlot/), (/CAL_ICON_SVG/), (/gachaCalIcon/)].map((r) => r.source).join(","));
	}

}
