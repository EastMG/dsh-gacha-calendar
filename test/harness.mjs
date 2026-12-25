// test/harness.mjs —— 离线夹具测试框架
//
// 为什么这样设计：解析器必须能**离线复跑**（不依赖实时网络），否则源站一改版测试就假失败。
// 做法：把真实响应存成夹具文件，测试时把 transport 换成"按 URL 查夹具"的实现。
//
// 夹具约定（fixtures/<source>/<name>）：纯文本 = 响应体；
//   若同目录存在 <name>.meta.json，则读取其中的 { status, url }（默认 status=200）。
//   URL 映射写在 test/map.json：{ "<url 或 url 前缀>": "<source>/<name>" }
//
// ── 与 2026-10-03 压平重构的关系 ──
// 解析器从 ESM 模块压平进了 src/client/（测试跑构建产物 lib/client.js），
// 所以这里不再 `setFetchImpl` 到 lib/env.js（压平后见 15-env.js），而是往产物的 `setCoreEnv` 注入 transport。
// 但为了**不惊动既有用例**，`setFetchImpl` / `useFixtures` 仍然保持**旧签名**：
//   impl(url, opts) → Response 形态；代理路径以 `/api/gacha-calendar-proxy?url=…` 出现。
// 本文件把旧式 impl 包成 transport：
//   · fetchRaw(url, opts)       → impl(url, opts)（直连源，mode:"direct"）
//   · fetchViaProxy(targetUrl)  → impl("/api/gacha-calendar-proxy?url=…") 再拆出 {status, body}
// 这样"记账包装"（统计请求量 / 是否走代理 / 是否带 Referer）的写法完全不用改。
//
// 用法：node test/all.mjs   /   node test/run.mjs [--live]

import { readFileSync, existsSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { T, FIXTURES_DIR } from "./load.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MAP_FILE = path.join(HERE, "map.json");

// ── 夹具查找（useFixtures 与 fixtureBody 共用同一套）─────────────────────────
// 为什么抽出来：原先这套"精确 → 前缀 → 去掉 origin=* 再匹配"的逻辑只活在 useFixtures 的 impl 里，
// 于是**绕过 transport 直接 `fetch(url)` 的用例**只能自己重新发明（结果就是真联网，见下）。
function loadFixtureMap(overrides) {
	return Object.assign({}, JSON.parse(readFileSync(MAP_FILE, "utf8")), overrides || {});
}

/** url → 夹具相对路径（"<source>/<name>"）；无映射返回 null。顺序语义与旧 impl 完全一致。 */
function resolveFixtureFile(map, url) {
	const u = String(url);
	// 代理前缀 → 取被代理的真实 url
	let target = u;
	if (u.startsWith("/api/gacha-calendar-proxy")) {
		try { target = new URL("http://x" + u).searchParams.get("url") || u; } catch { /* keep */ }
	}
	// 精确 → 前缀 → 带 origin=* 去掉后 再匹配
	const candidates = [target, target.replace(/[?&]origin=\*/, ""), u];
	for (const c of candidates) {
		if (map[c] != null) return map[c];
		const key = Object.keys(map).find((k) => c.startsWith(k));
		if (key) return map[key];
	}
	return null;
}

// ── 全局 fetch 兜底（2026-10-28）──────────────────────────────────────────────
// 为什么需要：`useFixtures()` 只把夹具装进产物的 transport，**从不覆盖 globalThis.fetch**。
// 于是任何直接写 `fetch(url)` 的"离线用例"其实在打真网络 —— GitHub runner（非中国出口）
// 连不上 ⇒ `TypeError: fetch failed` ⇒ 整批 0 断言（CI 红灯就是这么来的）。
// 这里把全局 fetch 换成"默认拒绝"的兜底：调用即抛明确错误（带 URL 与修复提示）。
// 放行：`--live`（抽检夹具是否过期，不是门禁）或显式 `allowRealNetwork(true)`。
const REAL_FETCH = typeof globalThis.fetch === "function" ? globalThis.fetch.bind(globalThis) : null;
let REAL_NET_ALLOWED = process.argv.includes("--live");
let GUARD_INSTALLED = false;

/** 放行/关闭真网络（`--live` 抽检用）。默认关闭。 */
export function allowRealNetwork(on = true) { REAL_NET_ALLOWED = !!on; return REAL_NET_ALLOWED; }

/** 还原全局 fetch（本进程内一般不必调用；导出给需要"临时绕过"的脚本）。 */
export function restoreGlobalFetch() {
	if (REAL_FETCH) globalThis.fetch = REAL_FETCH;
	GUARD_INSTALLED = false;
}

function installFetchGuard() {
	if (GUARD_INSTALLED) return;   // ⚠️ 一次进程只装一次：各批都调 useFixtures()，别互相覆盖
	GUARD_INSTALLED = true;
	const guarded = function guardedFetch(url, opts) {
		if (REAL_NET_ALLOWED) {
			if (!REAL_FETCH) throw new Error("当前 Node 没有内置 fetch，无法打真网络：" + String(url));
			return REAL_FETCH(url, opts);
		}
		throw new Error(`测试里不许走真网络：${String(url)}（本链路应走夹具；若确需联网用例，请显式标注并从该兜底放行）`);
	};
	globalThis.fetch = guarded;
	// 进程结束时还原（让"装夹具"不粘在宿主上）
	process.once("exit", () => { if (globalThis.fetch === guarded && REAL_FETCH) globalThis.fetch = REAL_FETCH; });
}

/**
 * 直接从夹具读响应体（同步返回字符串）—— 给"不走 transport、只要那段 HTML/JSON 文本"的用例。
 * 与 useFixtures 共用 map.json 查找 + 文件读取逻辑；找不到映射/文件时**抛明确错误**，
 * 绝不返回空串（空串会让解析器返回空数组，测试变成"假绿"）。
 */
export function fixtureBody(url, overrides = {}) {
	const map = loadFixtureMap(overrides);
	const hit = resolveFixtureFile(map, url);
	if (!hit) {
		throw new Error(`测试里找不到夹具映射：${url} —— 请补 test/map.json（{"<url 或 url 前缀>": "<source>/<name>"}）或改用例`);
	}
	const file = path.join(FIXTURES_DIR, hit);
	if (!existsSync(file)) {
		throw new Error(`夹具映射指向的文件不存在：${url} → test/fixtures/${hit} —— 请补抓该夹具（node test/capture.mjs <名> <url>）或改用例`);
	}
	return readFileSync(file, "utf8");
}

let pass = 0, fail = 0;
const failures = [];

export function check(name, ok, detail) {
	if (ok) { pass++; console.log(`  ✓ ${name}`); }
	else { fail++; failures.push(name); console.log(`  ✗ ${name}${detail ? "   -> " + detail : ""}`); }
}
export function section(title) { console.log(`\n--- ${title} ---`); }

// 旧式 impl → transport 包装（抽成工厂：需要「分别给直连 / 代理记账」的用例可以拿它再包一层，
// 见 test/cases-bwiki-cors.mjs 的「bwiki 不再直连」段）。不改旧签名。
// ⚠️ 代理路径必须按**旧式**拼出 `/api/gacha-calendar-proxy?url=…`：既有用例靠"URL 前缀"
//    断言"确实走了宿主代理"。同时旧 impl 对代理请求返回的是 `{status, body}` 包体，
//    这里拆开 —— 成功返回 body 字符串，失败 throw（调用方据此判"抓取失败"）。
export function makeFetchTransport(impl) {
	return {
		async fetchRaw(url, opts) { return impl(url, opts); },
		async fetchViaProxy(url, opts) {
			// ⚠️ 必须把 referer / headers / body 一并带进合成的代理 URL：既有用例靠看这个 URL
			//    断言"确实走了宿主代理"以及"详情请求带了 referer=www.miyoushe.com"（实测的 Referer 门）。
			const o = opts || {};
			let api = "/api/gacha-calendar-proxy?url=" + encodeURIComponent(String(url));
			api += "&referer=" + encodeURIComponent(o.referer || "");
			if (o.headers) api += "&headers=" + encodeURIComponent(JSON.stringify(o.headers));
			let payload;
			if (o.body !== void 0) { api += "&contentType=" + encodeURIComponent(o.contentType || "application/json; charset=utf-8"); payload = typeof o.body === "string" ? o.body : JSON.stringify(o.body); }
			const res = await impl(api, payload !== void 0 ? { method: "POST", body: payload } : undefined);
			if (!res || !res.ok) throw new Error("proxy-http-" + ((res && res.status) || 0));
			const wrapped = JSON.parse(await res.text());
			if (wrapped.status !== 200) throw new Error("proxy-bad:" + wrapped.status);
			return wrapped.body;
		}
	};
}

export function setFetchImpl(impl) {
	T.setCoreEnv({
		transport: makeFetchTransport(impl),
		timer: { setTimeout: (fn, ms) => setTimeout(fn, ms), clearTimeout: (id) => clearTimeout(id) }
	});
	return impl;
}

// 建立一个"夹具模式的 fetch"（旧式 impl：url → Response 形态）
export function useFixtures(overrides = {}) {
	// 同时装全局 fetch 兜底：夹具只进 transport，**兜底**这条才是"再也不许偷偷联网"的那道闸。
	installFetchGuard();
	const map = loadFixtureMap(overrides);
	const notFound = () => ({ ok: false, status: 404, headers: { get: () => null }, text: async () => "", json: async () => ({}) });
	const impl = async (url) => {
		const u = String(url);
		const hit = resolveFixtureFile(map, u);
		if (!hit) return notFound();
		const file = path.join(FIXTURES_DIR, hit);
		if (!existsSync(file)) return notFound();
		const body = readFileSync(file, "utf8");
		const metaFile = file + ".meta.json";
		const meta = existsSync(metaFile) ? JSON.parse(readFileSync(metaFile, "utf8")) : {};
		const status = meta.status || 200;
		// 代理响应需要包一层 { status, body }
		if (u.startsWith("/api/gacha-calendar-proxy")) {
			const proxyBody = JSON.stringify({ status, body });
			return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => proxyBody, json: async () => JSON.parse(proxyBody) };
		}
		return { ok: status >= 200 && status < 300, status, headers: { get: () => "text/html" }, text: async () => body, json: async () => JSON.parse(body) };
	};
	setFetchImpl(impl);
	return impl;
}

// 列出所有夹具（用于"夹具覆盖度"守卫）
export function listFixtures() {
	if (!existsSync(FIXTURES_DIR)) return [];
	const out = [];
	for (const d of readdirSync(FIXTURES_DIR)) {
		const dir = path.join(FIXTURES_DIR, d);
		if (!statSync(dir).isDirectory()) continue;
		for (const f of readdirSync(dir)) {
			if (f.endsWith(".meta.json")) continue;
			out.push(d + "/" + f);
		}
	}
	return out;
}

// 所有解析器必须满足的契约守卫：返回对象形状 / 类型
export function assertContract(label, side, data) {
	if (data == null) return true;   // null = 未公布，合法
	if (typeof data !== "object") { check(`${label} 返回对象或 null`, false, typeof data); return false; }
	if (side === "gacha") {
		check(`${label} 卡池侧带 banner`, typeof data.banner === "string" && data.banner.length > 0, JSON.stringify(data.banner));
		check(`${label} 卡池侧带 bannerDates`, typeof data.bannerDates === "string" && data.bannerDates.length > 0, JSON.stringify(data.bannerDates));
		check(`${label} 卡池侧 bannerDates 形如 "MM-DD HH:MM ~ MM-DD HH:MM"`,
			/^(\d{4}-)?\d{2}-\d{2} \d{2}:\d{2} ~ (\d{4}-)?\d{2}-\d{2} \d{2}:\d{2}$/.test(data.bannerDates), data.bannerDates);
		if (data.startTs != null) check(`${label} startTs 是数字`, typeof data.startTs === "number", typeof data.startTs);
		if (data.endTs != null) check(`${label} endTs 是数字`, typeof data.endTs === "number", typeof data.endTs);
		if (data.startTs != null && data.endTs != null) {
			check(`${label} endTs > startTs`, data.endTs > data.startTs, `${data.startTs} → ${data.endTs}`);
		}
	} else {
		check(`${label} 活动侧带 event`, typeof data.event === "string" && data.event.length > 0, JSON.stringify(data.event));
		check(`${label} 活动侧带 eventDates`, typeof data.eventDates === "string" && data.eventDates.length > 0, JSON.stringify(data.eventDates));
	}
	return true;
}

// ── 悬停合规（方案 A，2026-10-03）──────────────────────────────────────────────
// 规则：悬停**只**允许有名称与档期；元信息（来源/时区/内部字段/抓取统计/实现说明）一律不许进。
// 三种合法形态：
//   ① 未设 hover（"" / undefined）—— <2 条时交回 UI 默认两行式，**合法**
//   ② 逐条两行式：`名称` ⏎ `档期`（名称行在前、档期行在后；行数为偶数）
//   ③ 窗口全同时折叠：若干 `名称` 行 + 末尾**一行**档期（行数为奇数、≥3）
// 特意抽到 harness：此前三个用例文件各写各的判定，其中两处把「折叠式」误判成不合规。
const HOVER_META_RE = /来源|官方公告|api\.|bwiki|bilibili|biligames|game_base_id|gameExtensionId|typeId|post_id|tz\s*=|时区|UTC[+-]\d|推测|推定|哨兵|未列出|未计入|社区页|非官方|自标|（id |——|▶|结构化字段|维护后|另有/;
const HOVER_DATE_RE = /^(\d{4}-)?\d{2}-\d{2} \d{2}:\d{2} ~ (\d{4}-)?\d{2}-\d{2} \d{2}:\d{2}$/;
// 活动侧单行式：`名称` + **3 个空格** + `档期`（本体 buildEventHover 的格式）
const HOVER_EVENT_LINE_RE = /^\S.*   (\d{4}-)?\d{2}-\d{2} \d{2}:\d{2} ~ (\d{4}-)?\d{2}-\d{2} \d{2}:\d{2}$/;
// 本体**允许**的两种"非标准档期行"（不是偏差，检查器必须接受）：
//   · 源站原文档期：`4.6版本更新后 ~ 10-21 11:59`、`3.2版本更新后 ~ 3.2版本结束`
//     —— buildPoolHover/buildEventHover 对**缺起止**的行"原样显示该行原文"（本体注释明写）
//   · 常驻计数行：`以及常驻活动 12 项` —— 本体 permanentLine 的唯一措辞
const HOVER_RAW_WINDOW_RE = /^.*\s~\s.*$/;
const HOVER_PERMANENT_RE = /^以及常驻活动 \d+ 项$/;
const isRawWindow = (s) => HOVER_RAW_WINDOW_RE.test(s) && !HOVER_META_RE.test(s);

/** 判定一段悬停文本是否符合方案 A；不合格时按 `label` 记一条失败。返回布尔。 */
export function assertHoverConvention(label, text, { requireSet = false } = {}) {
	if (text == null || text === "") {
		if (requireSet) { check(`${label} 应设悬停（≥2 条）`, false, JSON.stringify(text)); return false; }
		return true;   // 合法：交回 UI 默认两行式
	}
	const L = text.split("\n").filter((s) => s !== "");
	const isDate = (s) => HOVER_DATE_RE.test(s);
	if (HOVER_META_RE.test(text)) {
		check(`${label} 悬停不含元信息`, false, JSON.stringify(text.slice(0, 140)));
		return false;
	}
	// ① 活动侧：每行 `名称 + 3 空格 + 档期`（或原文档期 / 常驻计数行）
	if (L.every((s) => HOVER_EVENT_LINE_RE.test(s) || isRawWindow(s) || HOVER_PERMANENT_RE.test(s)) && L.some((s) => HOVER_EVENT_LINE_RE.test(s) || isRawWindow(s))) {
		check(`${label} 悬停＝活动单行式「名称 + 3 空格 + 档期」`, true);
		return true;
	}
	// ② 卡池侧：逐条两行式（档期行可为"原文"）
	if (L.length % 2 === 0 && L.filter((_, i) => i % 2 === 0).every((s) => !isDate(s) && !isRawWindow(s)) && L.filter((_, i) => i % 2 === 1).every((s) => isDate(s) || isRawWindow(s))) {
		check(`${label} 悬停＝逐条「名称 ⏎ 档期」`, true);
		return true;
	}
	// ③ 卡池侧：窗口全同折叠（末尾一行档期，前面全是名称）
	if (L.length >= 3 && (isDate(L[L.length - 1]) || isRawWindow(L[L.length - 1])) && L.slice(0, -1).every((s) => !isDate(s) && !isRawWindow(s))) {
		check(`${label} 悬停＝同名同窗折叠（名称… ⏎ 档期）`, true);
		return true;
	}
	check(`${label} 悬停＝「名称＋档期」的三种合法形态之一`, false, JSON.stringify(L.slice(0, 6)));
	return false;
}

// ── 悬停元信息：输出层守卫（2026-12-26）──────────────────────────────────────
// 取代 `cases-rule-lint.mjs` 原先对 `30-game-*.js` 字符串字面量的静态扫词：
// 词表一样，但判的是**实际产出的悬停文本**（夹具跑出的 `bannerHover` / `eventHover`）——
// 不再猜"某个字面量会不会进悬停"（来源标签/错误文案等合法字符串不再误伤，也就不用
// `stripEntries` 按缩进挖掉 `registerSource({…})` 整段）。
//
// 只查「名称/说明」段：悬停的档期段允许原样印源站原文（raw），源站本来就写着
// 「9月29日维护后~11月9日23:59」「2026年12月17日 03:59（UTC+8）」——那是源站原文，
// 不是我们塞的元信息，所以档期段不参与比对。档期外的一切（名称行 / 额外说明行）才查。
const HOVER_OUTPUT_META_PATTERNS = [
	[/end_date\s*=|start_date\s*=/, "源站字段名"],
	[/\bclosedAt\s*=|\bpublishedAt\s*=/, "源站字段名"],
	[/哨兵/, "实现细节（哨兵值）"],
	[/未列出|未计入/, "抓取统计"],
	[/非官方时刻表|按日服时差推算/, "来源/推算说明"],
	[/源站为|源站只有|无卡池名/, "来源说明"],
	[/^\s*——\s|\s——\s*$/, "分隔线装饰"],
	[/（id[ 　]/, "内部 id"],
	[/以及常驻活动\s*\$\{/, "未求值的常驻计数模板"],
	[/社区页|非官方源|非官方|社区维护|社区推算|社区数据库/, "来源可信度说明"],
	[/推测|推断|估算/, "时区/时刻推定说明"],
	[/tz\s*=|UTC[+-]\d|时区/, "时区说明"],
	[/自标|源站正文/, "源站字段/正文说明"],
	[/来源|官方公告|api\.|bwiki|bilibili|biligames|game_base_id|gameExtensionId|typeId|post_id|结构化字段/, "来源/内部字段"],
	[/▶/, "装饰符号"],
	[/另有/, "抓取统计说明"]
];

// 严格格式化档期（`hoverWindowTextOf` 的 `fmtWindow` 产物）。
const HOVER_FORMATTED_WINDOW_RE = /^(\d{4}-)?\d{2}-\d{2} \d{2}:\d{2} ~ (\d{4}-)?\d{2}-\d{2} \d{2}:\d{2}$/;
// 一段文本是不是「纯档期段」（该跳过元信息比对）：
//   · 严格匹配生成器格式化出来的档期（对，若有人在后面接了说明就不再匹配 ⇒ 会被查出来）；
//   · 或源站相对表述原文（`版本更新后` / `维护后` / `开服后` / `即日起`… —— 悬停按产品口径逐字印 raw，
//     源站原文里的「维护后」「UTC+8」不是元信息；判据直接用产品唯一那份 `T.hoverRawIsRelative`，不另写词表）。
function hoverWindowLikeOf(s) {
	const t = String(s).trim();
	if (HOVER_FORMATTED_WINDOW_RE.test(t)) return true;
	return T.hoverRawIsRelative(t) && /[~～]|\s-\s|至/.test(t);
}

// 把悬停文本拆成要查的「名称/说明」段：
//   · 活动单行式「名称 + 3 空格 + 档期」→ 只查 3 空格左侧的名称（右侧不像档期才一并查）
//   · 卡池两行式：名称行查；纯档期行（日期区间）跳过
function hoverOutputSegmentsOf(text) {
	const out = [];
	for (const line of String(text == null ? "" : text).split("\n")) {
		if (line.trim() === "") continue;
		const idx = line.indexOf("   ");
		if (idx > 0) {
			out.push(line.slice(0, idx));
			const right = line.slice(idx + 3);
			if (!hoverWindowLikeOf(right)) out.push(right);
			continue;
		}
		if (hoverWindowLikeOf(line)) continue;
		out.push(line);
	}
	return out;
}

/** 输出层悬停元信息判定：返回命中的元信息说明（空数组 = 合规）。 */
export function hoverOutputMetaHits(text) {
	const hits = [];
	for (const seg of hoverOutputSegmentsOf(text)) {
		for (const [re, why] of HOVER_OUTPUT_META_PATTERNS) {
			const m = seg.match(re);
			if (!m) continue;
			hits.push(`${why}「${m[0]}」`);
			break;
		}
	}
	return hits;
}

export function summary() {
	console.log(`\n结果：${pass} 通过 / ${fail} 失败`);
	if (failures.length) console.log("失败项：" + failures.join(" | "));
	process.exit(fail === 0 ? 0 : 1);
}
export function counts() { return { pass, fail }; }
