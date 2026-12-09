// test/cases-schedule-export.mjs —— 排期数据输出接口（schedule 出口）
//
// 钉住四件事：
//   ① 映射纯函数：只输出事实字段，显示层派生与数据层内部判据一律不出现；
//   ② revision：排期事实最后一次变化的毫秒时间戳（事实没变就不变，变了就取那一刻的 nowTs）；
//   ③ 落盘：原子写、上限、读回；
//   ④ 进程内服务对象：getSchedule 深拷贝 / subscribe 取消与隔离 / 卸载清空。
// 映射与 revision 是纯函数；落盘与服务走「把 src/index.js 拷进临时目录再 import」的桩跑。

import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import os from "node:os";
import path from "node:path";
import { check, section } from "./harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");

// 与 cases-remind.mjs 的桩跑同一套：只把 schemastery 换成假实现，remind-core 用真实产物。
const Z_STUB = `function chain() {
	const o = {
		default: () => o, min: () => o, max: () => o, volatile: () => o,
		object: () => o, array: () => o, string: () => o, boolean: () => o, number: () => o
	};
	return o;
}
const z = { object: () => chain(), boolean: () => chain(), number: () => chain(), string: () => chain(), array: () => chain() };
export default z;
`;

// ⚠️ 宿主侧新增的函数**一律不加 `export` 修饰**（与 notifyIdentityHandler / remindDir 同口径）：
//    桩跑靠在文件尾部补一行 export 把它们暴露给测试；真加 `export function` 再被尾部 export 列表
//    重复导出，Node 会直接报 `SyntaxError: Duplicate export of 'scheduleExportOf'`。
const HOST_EXPORTS = [
	"scheduleExportOf", "scheduleContentOf", "scheduleNextRevisionOf", "schedulePath",
	"writeScheduleFile", "readScheduleFile", "scheduleService",
	"publishSchedule", "loadScheduleFromDisk", "resetScheduleService",
	"snapshotHandler", "remindDir"
];

/** 把 src/index.js 搬进一个全新临时目录再 import ⇒ 模块级状态（当前契约 / 订阅者 / revision）每个用例独立。 */
async function loadHostModule(tag) {
	const box = mkdtempSync(path.join(os.tmpdir(), "dsh-schedule-" + process.pid + "-" + tag + "-"));
	const modDir = path.join(box, "mod");
	mkdirSync(modDir, { recursive: true });
	writeFileSync(path.join(modDir, "z-stub.mjs"), Z_STUB, "utf8");
	copyFileSync(path.join(REPO, "lib", "remind-core.mjs"), path.join(modDir, "remind-core.mjs"));
	const srcText = readFileSync(path.join(REPO, "src", "index.js"), "utf8");
	// 只导出**这份 src/index.js 里确实声明过**的名字：ESM 的 `export { x }` 里 x 若未声明，
	// 整个模块在链接期就报 `SyntaxError: Export 'x' is not defined` ⇒ 桩跑连模块都加载不了。
	// HOST_EXPORTS 列的是**整个排期出口**要暴露的名字（后续任务逐个落地），
	// 这里按源文件里的声明过滤一遍（判据同 build.mjs 的 REMIND_EXPORTS）。
	const present = HOST_EXPORTS.filter((name) =>
		new RegExp("(?:async\\s+)?(?:function|const|let|var|class)\\s+" + name + "\\b").test(srcText));
	writeFileSync(path.join(modDir, "index.mjs"), srcText
		.replace('import z from "@deepseek-ai/schemastery";', 'import z from "./z-stub.mjs";')
		+ "\nexport { " + present.join(", ") + " };\n", "utf8");
	return { box, mod: await import(pathToFileURL(path.join(modDir, "index.mjs")).href) };
}

// 每种**禁出字段**（设计文档 §3.4）在**条目**上也放一份值：
// 真实数据里它们多在记录级，但断言要能证明「条目映射一旦把它们吐出来，必红」
// ⇒ 条目上必须真的有值可吐（否则映射吐了也看不出来 ⇒ 断言恒绿 ⇒ 漏网；
//   2026-12-09 评审实测：条目映射加 eventDates 输出，旧断言仍全绿）。
const FORBIDDEN_ON_ITEM = {
	banner: "池名", event: "活动名",
	bannerHover: "池名 ⏎ 档期", eventHover: "活动名  档期", eventHoverExtra: "提示行",
	eventShow: "活动名 兑换截止", eventClaimDates: "12-10 03:59 ~ 12-20 03:59",
	bannerDates: "12-01 11:00 ~ 12-15 10:59", bannerDatesRaw: "12-01 11:00 ~ 12-15 10:59",
	eventDates: "12-01 11:00 ~ 12-10 03:59", eventDatesRaw: "原文"
};

// 一条「什么都带」的记录：显示层派生字段、内部判据、事实字段全在里面。
const RICH_RECORD = {
	name: "明日方舟",
	okAt: 1796750000000,
	banner: "池名", roles: "角色甲、角色乙", bannerDates: "12-01 11:00 ~ 12-15 10:59",
	bannerDatesRaw: "12-01 11:00 ~ 12-15 10:59", bannerHover: "池名 ⏎ 档期",
	event: "活动名", eventDates: "12-01 11:00 ~ 12-10 03:59", eventDatesRaw: "原文",
	eventClaimDates: "12-10 03:59 ~ 12-20 03:59", eventShow: "活动名 兑换截止",
	eventHover: "活动名   12-01 11:00 ~ 12-10 03:59", eventHoverExtra: "提示行",
	gacha: [{
		key: "arknights:gacha:0", title: "池名", show: "池名（显示）",
		roles: ["角色甲", "角色乙"], startTs: 1796078400000, endTs: 1797286740000,
		tz: "Asia/Shanghai", raw: "12-01 11:00 ~ 12-15 10:59", source: "primary",
		category: "限定", tags: ["联动"], preview: true, longTerm: true,
		...FORBIDDEN_ON_ITEM
	}],
	events: [{
		key: "arknights:event:0", title: "活动名", show: "活动名（显示）",
		startTs: null, endTs: 1796851140000, tz: "Asia/Shanghai", raw: "版本更新后 ~ 12-10 03:59",
		source: "hover",
		...FORBIDDEN_ON_ITEM,
		phase: { kind: "claim", startTs: 1796851140000, endTs: 1797715140000, show: "活动名 兑换截止" }
	}]
};

// 契约里**一律不出现**的键名（设计文档 §3.4：显示层派生字段 + 数据层内部判据；另含记录级展示字段）。
// ⚠ 用**精确键名**比对（不是子串）：`eventDates` 与 `eventDatesRaw` 是两个**独立**的键，
//   子串写法会让前者随后者一起被挡掉 ⇒ 同族字段漏网（2026-12-09 评审发现：`eventDates` 无覆盖）。
const FORBIDDEN_KEYS = [
	"key", "show", "source",          // 数据层内部判据
	"banner", "event",                // 记录级展示字段（不属于契约）
	"bannerHover", "eventHover", "eventHoverExtra", "eventShow", "eventClaimDates",
	"bannerDates", "bannerDatesRaw", "eventDates", "eventDatesRaw"   // 显示层派生字段
];

/** 递归收集对象里出现过的**所有键名**（精确键名比对用：禁出字段清单不能用子串匹配）。 */
function keysOf(v, out = new Set()) {
	if (Array.isArray(v)) {
		for (const x of v) keysOf(x, out);
		return out;
	}
	if (v && typeof v === "object") {
		for (const k of Object.keys(v)) {
			out.add(k);
			keysOf(v[k], out);
		}
	}
	return out;
}

export default async function run() {
	section("排期数据输出接口（schedule 出口）");

	// ── ① 映射纯函数 ───────────────────────────────────────────────────────────
	{
		const { mod } = await loadHostModule("map");
		const out = mod.scheduleExportOf({ arknights: RICH_RECORD, genshin: { name: "原神", okAt: 0, gacha: [], events: [] } },
			{ revision: 1796750000000, generatedAt: 1796750123456, generatorVersion: "0.15.2" });

		check("顶层字段齐全且顺序固定：schemaVersion / revision / generatedAt / generator / games",
			JSON.stringify(Object.keys(out)) === JSON.stringify(["schemaVersion", "revision", "generatedAt", "generator", "games"]),
			JSON.stringify(Object.keys(out)));
		check("schemaVersion 恒为 1", out.schemaVersion === 1, String(out.schemaVersion));
		check("revision / generatedAt 原样透传", out.revision === 1796750000000 && out.generatedAt === 1796750123456);
		check("generator.name 固定、version 有就带", out.generator.name === "dsh-gacha-calendar" && out.generator.version === "0.15.2",
			JSON.stringify(out.generator));
		// ⚠ 排序断言的**专属夹具**：插入序 = [zzz, aaa]（≠ 升序）⇒ 实现里的 .sort() 被删掉时它必红。
		//    （原先借用整块夹具 { arknights, genshin }，那个插入序**本来就是升序** ⇒ 分不清
		//     「实现排了序」与「入参恰好已是升序」：删掉 .sort() 门禁照样全绿。）
		const SORT_FIXTURE = {
			zzz: { name: "丙", okAt: 1, gacha: [], events: [] },
			aaa: { name: "甲", okAt: 2, gacha: [], events: [] }
		};
		const sortedOut = mod.scheduleExportOf(SORT_FIXTURE, {});
		check("games 按 id 升序（夹具插入序 ≠ 升序：zzz → aaa）",
			JSON.stringify(sortedOut.games.map((g) => g.id)) === JSON.stringify(["aaa", "zzz"]),
			JSON.stringify(sortedOut.games.map((g) => g.id)));
		check("game 字段齐全且顺序固定：id / name / updatedAt / gacha / events",
			JSON.stringify(Object.keys(out.games[0])) === JSON.stringify(["id", "name", "updatedAt", "gacha", "events"]),
			JSON.stringify(Object.keys(out.games[0])));
		check("updatedAt 取记录的 okAt", out.games[0].updatedAt === 1796750000000 && out.games[1].updatedAt === 0);

		const item = out.games[0].gacha[0];
		check("条目字段齐全且顺序固定：title / roles / startTs / endTs / tz / raw",
			JSON.stringify(Object.keys(item).slice(0, 6)) === JSON.stringify(["title", "roles", "startTs", "endTs", "tz", "raw"]),
			JSON.stringify(Object.keys(item)));
		check("事实字段原样保留：roles / category / tags / preview / longTerm",
			JSON.stringify(item.roles) === JSON.stringify(["角色甲", "角色乙"]) && item.category === "限定"
			&& JSON.stringify(item.tags) === JSON.stringify(["联动"]) && item.preview === true && item.longTerm === true,
			JSON.stringify(item));
		check("startTs 为 null 时照实写 null（不编造开始时刻）", out.games[0].events[0].startTs === null);
		check("phase 只带 kind / startTs / endTs（不输出 phase.show）",
			JSON.stringify(Object.keys(out.games[0].events[0].phase)) === JSON.stringify(["kind", "startTs", "endTs"])
			&& out.games[0].events[0].phase.kind === "claim",
			JSON.stringify(out.games[0].events[0].phase));

		// 禁出字段断言：**精确键名**匹配（不是子串）⇒ `eventDates` 与 `eventDatesRaw` 各自独立受检，
		// 同族字段不会互相顶替（原先的子串清单里只有 `eventDatesRaw`，`eventDates` 漏网）。
		const outKeys = [...keysOf(out)];
		check("输出里**一个**显示层 / 内部判据字段都没有（精确键名匹配，含 eventDates）",
			outKeys.every((k) => !FORBIDDEN_KEYS.includes(k)),
			outKeys.join(","));
		check("活动侧 roles 恒为空数组", JSON.stringify(out.games[0].events[0].roles) === "[]");
		check("记录里没有 name ⇒ 回退成 id", mod.scheduleExportOf({ foo: { okAt: 0 } }, {}).games[0].name === "foo");
		check("generatorVersion 缺失 ⇒ 不写 version 键",
			!Object.prototype.hasOwnProperty.call(mod.scheduleExportOf({}, {}).generator, "version"));
		check("revision 非法（0 / 负数 / 小数 / 字符串）⇒ 归一成 1",
			[0, -3, 1.5, "9", null].every((bad) => mod.scheduleExportOf({}, { revision: bad }).revision === 1));
		check("generatedAt 非法 ⇒ 0", mod.scheduleExportOf({}, { generatedAt: "x" }).generatedAt === 0);
		check("输入为 null / 数组 / 字符串 ⇒ games 为空数组，不抛",
			[null, void 0, [], "x", 3].every((bad) => JSON.stringify(mod.scheduleExportOf(bad, {}).games) === "[]"));
		check("记录里 gacha / events 缺失或不是数组 ⇒ 空数组，不抛",
			JSON.stringify(mod.scheduleExportOf({ a: { gacha: "x", events: 3 } }, {}).games[0].gacha) === "[]"
			&& JSON.stringify(mod.scheduleExportOf({ a: { gacha: "x", events: 3 } }, {}).games[0].events) === "[]");
		check("数组里的非对象元素被丢弃", mod.scheduleExportOf({ a: { gacha: [null, 3, "x", { title: "T" }] } }, {}).games[0].gacha.length === 1);
		check("条目 ts 非有限数字 ⇒ null（0 是合法值）",
			mod.scheduleExportOf({ a: { gacha: [{ startTs: "1", endTs: NaN }, { startTs: 0, endTs: 0 }] } }, {}).games[0].gacha
				.every((x, i) => (i === 0 ? x.startTs === null && x.endTs === null : x.startTs === 0 && x.endTs === 0)));
		check("每侧条目保持入参顺序（接口不重排）",
			JSON.stringify(mod.scheduleExportOf({ a: { gacha: [{ title: "甲" }, { title: "乙" }, { title: "丙" }] } }, {})
				.games[0].gacha.map((x) => x.title)) === JSON.stringify(["甲", "乙", "丙"]));
		check("映射不修改入参", (() => {
			const input = { a: JSON.parse(JSON.stringify(RICH_RECORD)) };
			const before = JSON.stringify(input);
			mod.scheduleExportOf(input, {});
			return JSON.stringify(input) === before;
		})());
	}

	// ── ② revision：排期事实最后一次变化的毫秒时间戳 ────────────────────────────
	// revision = **事实最后一次变化的那一刻**（毫秒时间戳），不是递增计数：
	// 事实没变 ⇒ 沿用上一版；事实变了 ⇒ 取传入的 nowTs。
	{
		const { mod } = await loadHostModule("rev");
		const T0 = 1700000000000;   // 事实变化的那一刻
		const T1 = 1700000009999;   // 之后某一刻（这一轮内容没变 / 变了）
		check("内容串相同 ⇒ changed=false 且 revision 不动（沿用上一版）",
			JSON.stringify(mod.scheduleNextRevisionOf("A", "A", T0, T1)) === JSON.stringify({ changed: false, revision: T0 }));
		check("内容串不同 ⇒ changed=true 且 revision = nowTs（事实变化的那一刻）",
			JSON.stringify(mod.scheduleNextRevisionOf("A", "B", T0, T1)) === JSON.stringify({ changed: true, revision: T1 }));
		check("首次发布（prevContent 为空串）⇒ changed=true 且 revision = nowTs",
			JSON.stringify(mod.scheduleNextRevisionOf("", "A", 0, T1)) === JSON.stringify({ changed: true, revision: T1 }));
		check("prevContent / nextContent 非字符串 ⇒ 当作空串比较（不抛）",
			JSON.stringify(mod.scheduleNextRevisionOf(null, "A", T0, T1)) === JSON.stringify({ changed: true, revision: T1 }));
		check("prevRevision 非法（0 / 负数 / NaN / Infinity / 字符串 / null）⇒ 当 0 ⇒ 没有可用的上一版",
			[0, -2, NaN, Infinity, -Infinity, "9", null, void 0].every((bad) =>
				JSON.stringify(mod.scheduleNextRevisionOf("A", "B", bad, T1)) === JSON.stringify({ changed: true, revision: T1 })));
		check("事实没变但内存里没有可用的上一版 revision ⇒ 视作变化、revision = nowTs（无法证明连续性）",
			[0, -2, NaN, Infinity, -Infinity, "9", null, void 0].every((bad) =>
				JSON.stringify(mod.scheduleNextRevisionOf("A", "A", bad, T1)) === JSON.stringify({ changed: true, revision: T1 })));
		check("prevRevision 是有限小数（1.5）⇒ 仍算可用的上一版（沿用它）",
			JSON.stringify(mod.scheduleNextRevisionOf("A", "A", 1.5, T1)) === JSON.stringify({ changed: false, revision: 1.5 }));
		check("nowTs 非法（字符串 / null / NaN / undefined）⇒ 当 0",
			["9", null, void 0, NaN].every((bad) =>
				JSON.stringify(mod.scheduleNextRevisionOf("A", "B", T0, bad)) === JSON.stringify({ changed: true, revision: 0 })));
		// 2026-12-09 评审修复：内容串必须排除 updatedAt（它每轮成功刷新都会变）⇒ 事实没变就不算变化。
		check("updatedAt 前进（okAt 变）而排期事实不变 ⇒ 内容串逐字相同",
			(() => {
				const gamesA = { a: { name: "甲", okAt: 1, gacha: [{ title: "T", startTs: 1, endTs: 2 }], events: [] } };
				const gamesB = { a: { name: "甲", okAt: 2000, gacha: [{ title: "T", startTs: 1, endTs: 2 }], events: [] } };
				const first = mod.scheduleExportOf(gamesA, { revision: T0, generatedAt: T0 });
				const second = mod.scheduleExportOf(gamesB, { revision: T0, generatedAt: T1 });
				return mod.scheduleContentOf(first.games) === mod.scheduleContentOf(second.games);
			})());
		check("只有 generatedAt / updatedAt 变、games 事实不变 ⇒ 不算变化（用真实映射证明）",
			(() => {
				const gamesA = { a: { name: "甲", okAt: 1, gacha: [{ title: "T", startTs: 1, endTs: 2 }], events: [] } };
				const gamesB = { a: { name: "甲", okAt: 2000, gacha: [{ title: "T", startTs: 1, endTs: 2 }], events: [] } };
				const first = mod.scheduleExportOf(gamesA, { revision: T0, generatedAt: T0 });
				const second = mod.scheduleExportOf(gamesB, { revision: T0, generatedAt: T1 });
				return JSON.stringify(mod.scheduleNextRevisionOf(
					mod.scheduleContentOf(first.games), mod.scheduleContentOf(second.games), T0, T1))
					=== JSON.stringify({ changed: false, revision: T0 });
			})());
		check("排期事实变（endTs 2 → 3）⇒ 内容串不同 ⇒ changed=true、revision = nowTs",
			(() => {
				const gamesA = { a: { name: "甲", okAt: 1, gacha: [{ title: "T", startTs: 1, endTs: 2 }], events: [] } };
				const gamesB = { a: { name: "甲", okAt: 1, gacha: [{ title: "T", startTs: 1, endTs: 3 }], events: [] } };
				const first = mod.scheduleExportOf(gamesA, { revision: T0, generatedAt: T0 });
				const second = mod.scheduleExportOf(gamesB, { revision: T0, generatedAt: T0 });
				const contentA = mod.scheduleContentOf(first.games);
				const contentB = mod.scheduleContentOf(second.games);
				return contentA !== contentB
					&& JSON.stringify(mod.scheduleNextRevisionOf(contentA, contentB, T0, T1))
						=== JSON.stringify({ changed: true, revision: T1 });
			})());
		check("scheduleContentOf 不修改入参", (() => {
			const games = { a: { name: "甲", okAt: 1, gacha: [{ title: "T", startTs: 1, endTs: 2 }], events: [] } };
			const list = mod.scheduleExportOf(games, {}).games;
			const before = JSON.stringify(list);
			mod.scheduleContentOf(list);
			return JSON.stringify(list) === before;
		})());
		check("scheduleContentOf 对非数组入参（null / 字符串 / 对象）⇒ 返回 \"[]\"，不抛",
			[null, "x", {}].every((bad) => mod.scheduleContentOf(bad) === "[]"));
		check("unchanged 分支要求有可用的上一版 revision；没有 ⇒ 走 changed 分支（revision = nowTs）",
			JSON.stringify(mod.scheduleNextRevisionOf("A", "A", T0, T1)) === JSON.stringify({ changed: false, revision: T0 })
			&& JSON.stringify(mod.scheduleNextRevisionOf("A", "A", 0, T1)) === JSON.stringify({ changed: true, revision: T1 }));
		check("nextContent 非字符串 ⇒ 当作空串比较（不抛）",
			JSON.stringify(mod.scheduleNextRevisionOf("A", null, T0, T1)) === JSON.stringify({ changed: true, revision: T1 }));
	}

	// ── ③ 落盘：原子写 / 上限 / 读回 ───────────────────────────────────────────
	// ⚠️ LOCALAPPDATA / HOME / XDG_DATA_HOME 全部指向临时目录：remindDir() 是**运行时**
	//    从 env 解析的（hostStateDirOf），跟桩跑的临时 box 无关 ⇒ 不隔离的话 logRemind
	//    会把测试的日志写进用户真实的 %LOCALAPPDATA%\dsh-gacha-calendar\remind.log
	//    （每跑一次门禁就往生产诊断日志里塞一行）。
	//    三个平台各认一个变量（Windows 认 LOCALAPPDATA、macOS 认 $HOME、Linux 认
	//    $XDG_DATA_HOME）⇒ 三个一起指到临时目录，哪台机器跑都不碰真实用户目录。
	{
		const runDir = mkdtempSync(path.join(os.tmpdir(), "dsh-schedule-run-" + process.pid + "-"));
		const prevEnv = {
			LOCALAPPDATA: process.env.LOCALAPPDATA,
			HOME: process.env.HOME,
			USERPROFILE: process.env.USERPROFILE,
			XDG_DATA_HOME: process.env.XDG_DATA_HOME
		};
		try {
			process.env.LOCALAPPDATA = path.join(runDir, "localappdata");
			process.env.HOME = path.join(runDir, "home");
			process.env.USERPROFILE = path.join(runDir, "home");
			process.env.XDG_DATA_HOME = path.join(runDir, "xdg");
			const { box, mod } = await loadHostModule("io");
			const dir = path.join(box, "state");
			const file = path.join(dir, "schedule.json");
			const sample = mod.scheduleExportOf({ a: { name: "甲", okAt: 1, gacha: [], events: [] } }, { revision: 3, generatedAt: 10 });
			// 隔离后宿主状态目录（remindDir）落在临时目录里 ⇒ logRemind 的日志也落那儿。
			const logFile = path.join(mod.remindDir(), "remind.log");
			const logText = () => (existsSync(logFile) ? readFileSync(logFile, "utf8") : "");
			const logHits = (needle) => logText().split(needle).length - 1;

			// 隔离本身的守卫：宿主状态目录必须在临时目录里（否则日志又写回真实用户目录）。
			check("宿主状态目录被隔离到临时目录（不碰真实用户目录）",
				mod.remindDir().startsWith(runDir), mod.remindDir());

			check("schedulePath() = remindDir() 下的 schedule.json",
				mod.schedulePath() === path.join(mod.remindDir(), "schedule.json"), mod.schedulePath());
			check("目录不存在时自动创建并写成功", mod.writeScheduleFile(file, JSON.stringify(sample)) === true && existsSync(file));
			check("写完不留 .tmp 残留", !existsSync(file + ".tmp"));
			check("读回内容与写入契约一致", JSON.stringify(mod.readScheduleFile(file)) === JSON.stringify(sample));
			check("覆盖写：第二次写入替换旧内容", (() => {
				const next = mod.scheduleExportOf({ b: { name: "乙", okAt: 2, gacha: [], events: [] } }, { revision: 4, generatedAt: 20 });
				mod.writeScheduleFile(file, JSON.stringify(next));
				return mod.readScheduleFile(file).revision === 4 && mod.readScheduleFile(file).games[0].id === "b";
			})());
			check("超限不写盘、旧文件完好、返回 false", (() => {
				const before = readFileSync(file, "utf8");
				const huge = "x".repeat(4 * 1024 * 1024 + 1);
				const ok = mod.writeScheduleFile(file, huge);
				return ok === false && readFileSync(file, "utf8") === before && !existsSync(file + ".tmp");
			})());
			check("正好等于上限（4,194,304 字符）仍可写", (() => {
				const exact = "y".repeat(4 * 1024 * 1024);
				return mod.writeScheduleFile(file, exact) === true && readFileSync(file, "utf8").length === exact.length;
			})());
			check("非字符串内容 ⇒ 不写、返回 false", mod.writeScheduleFile(file, null) === false && mod.writeScheduleFile(file, 123) === false);
			check("文件不存在 ⇒ 读回 null（不抛）", mod.readScheduleFile(path.join(dir, "nope.json")) === null);
			check("内容不是合法 JSON ⇒ 读回 null（不抛）", (() => {
				const bad = path.join(dir, "bad.json");
				writeFileSync(bad, "{not json", "utf8");
				return mod.readScheduleFile(bad) === null;
			})());
			check("解析失败确实记一行日志（落在临时目录的 remind.log，不碰真实用户目录）",
				logText().includes("不是合法 JSON"), logText().slice(-200));
			check("schemaVersion 不是 1 ⇒ 读回 null", (() => {
				const bad = path.join(dir, "v2.json");
				writeFileSync(bad, JSON.stringify({ schemaVersion: 2, games: [] }), "utf8");
				return mod.readScheduleFile(bad) === null;
			})());
			check("games 不是数组 / 顶层是数组 ⇒ 读回 null", (() => {
				const a = path.join(dir, "a.json"), b = path.join(dir, "b.json");
				writeFileSync(a, JSON.stringify({ schemaVersion: 1, games: {} }), "utf8");
				writeFileSync(b, JSON.stringify([1, 2]), "utf8");
				return mod.readScheduleFile(a) === null && mod.readScheduleFile(b) === null;
			})());
			// 异常路径：writeFileSync 抛错 ⇒ 返回 false、旧文件字节未变、临时日志恰好新增一行写盘失败。
			// （.tmp 落点是一个**已存在的目录** ⇒ 写它必抛 EISDIR；renameSync 没跑到 ⇒ 目标文件原样不动。）
			check("写盘抛错 ⇒ 返回 false、旧文件字节未变、临时日志恰好新增一行「排期出口写盘失败」", (() => {
				const boom = path.join(dir, "boom.json");
				writeFileSync(boom, "OLD", "utf8");
				mkdirSync(boom + ".tmp", { recursive: true });
				const before = logHits("排期出口写盘失败");
				const ok = mod.writeScheduleFile(boom, "NEW");
				const after = logHits("排期出口写盘失败");
				return ok === false
					&& readFileSync(boom, "utf8") === "OLD"
					&& after === before + 1;
			})());
		} finally {
			for (const key of Object.keys(prevEnv)) {
				if (prevEnv[key] === void 0) delete process.env[key];
				else process.env[key] = prevEnv[key];
			}
		}
	}

	// ── ④ 进程内服务对象 ───────────────────────────────────────────────────────
	// ⚠️ 隔离理由同 ③ 段（Task 3 评审已就同一问题开过一条 Important）：④ 会**真实触发 logRemind**
	//    （订阅者抛错 / 读坏文件），而 remindDir() 是**运行时**从 env 解析的（hostStateDirOf）
	//    ⇒ 不隔离就会把测试日志写进用户真实的 %LOCALAPPDATA%\dsh-gacha-calendar\remind.log。
	//    三个块（svc / boot / boot-empty）整体套一层隔离：四个 env 变量全指向临时目录，finally 还原。
	{
		const runDir = mkdtempSync(path.join(os.tmpdir(), "dsh-schedule-svc-" + process.pid + "-"));
		const prevEnv = {
			LOCALAPPDATA: process.env.LOCALAPPDATA,
			HOME: process.env.HOME,
			USERPROFILE: process.env.USERPROFILE,
			XDG_DATA_HOME: process.env.XDG_DATA_HOME
		};
		// 隔离**前**先记下用户真实目录下的日志（回归断言用：测试日志不许写进去）。
		const realLogPath = path.join((await loadHostModule("probe")).mod.remindDir(), "remind.log");
		const realLogText = () => (existsSync(realLogPath) ? readFileSync(realLogPath, "utf8") : "");
		const realHits = () => realLogText().split("排期出口订阅者抛错").length - 1;
		const realBad = () => realLogText().split("不是合法 JSON").length - 1;
		const realHitsBefore = realHits();
		const realBadBefore = realBad();
		try {
			process.env.LOCALAPPDATA = path.join(runDir, "localappdata");
			process.env.HOME = path.join(runDir, "home");
			process.env.USERPROFILE = path.join(runDir, "home");
			process.env.XDG_DATA_HOME = path.join(runDir, "xdg");
			// 隔离后的宿主状态目录（remindDir 运行时解析 env）—— 下面的日志断言要用它。
			const tempStateDir = (await loadHostModule("probe-state")).mod.remindDir();
			const tempLogPath = path.join(tempStateDir, "remind.log");

			{
				const { box, mod } = await loadHostModule("svc");
				const file = path.join(box, "state", "schedule.json");
				const gamesA = { a: { name: "甲", okAt: 1, gacha: [{ title: "池", startTs: 1, endTs: 2, tz: "Asia/Shanghai", raw: "r" }], events: [] } };
				const gamesB = { a: { name: "甲", okAt: 2, gacha: [{ title: "池", startTs: 1, endTs: 3, tz: "Asia/Shanghai", raw: "r" }], events: [] } };
				// 排期事实与 gamesB 完全相同（endTs 仍是 3），只有 okAt（→ updatedAt）前进。
				const gamesB2 = { a: { name: "甲", okAt: 999, gacha: [{ title: "池", startTs: 1, endTs: 3, tz: "Asia/Shanghai", raw: "r" }], events: [] } };

				check("服务对象只有三个成员：schemaVersion / getSchedule / subscribe",
					JSON.stringify(Object.keys(mod.scheduleService).sort()) === JSON.stringify(["getSchedule", "schemaVersion", "subscribe"]),
					JSON.stringify(Object.keys(mod.scheduleService)));
				check("schemaVersion 恒为 1", mod.scheduleService.schemaVersion === 1);
				check("还没有任何数据 ⇒ getSchedule() 返回 null（不返回空壳）", mod.scheduleService.getSchedule() === null);

				const seen = [];
				const off1 = mod.scheduleService.subscribe((s) => seen.push(s));
				mod.scheduleService.subscribe(() => { throw new Error("订阅者故意抛错"); });
				let threw = null;
				let first = null;
				try { first = mod.publishSchedule(gamesA, 1000, file); } catch (e) { threw = e; }
				check("publishSchedule 不抛（订阅者抛错被隔离）", threw === null, String(threw && threw.message));
				check("首次发布 ⇒ changed=true、revision=nowTs(1000)、wrote=true",
					JSON.stringify(first) === JSON.stringify({ changed: true, revision: 1000, wrote: true }), JSON.stringify(first));
				check("订阅者收到回调（抛错的那个不影响它）", seen.length === 1 && seen[0].revision === 1000, String(seen.length));
				const second = mod.publishSchedule(gamesB, 2000, file);
				check("内容再变 ⇒ changed=true、revision=nowTs(2000)、wrote=true",
					JSON.stringify(second) === JSON.stringify({ changed: true, revision: 2000, wrote: true }), JSON.stringify(second));
				check("订阅者收到的是新契约的**深拷贝**（改它不影响内部）", (() => {
					const got = seen[seen.length - 1];
					got.games[0].gacha[0].title = "被订阅者改坏";
					return mod.scheduleService.getSchedule().games[0].gacha[0].title === "池";
				})());
				check("getSchedule 返回深拷贝：外部改它不影响内部", (() => {
					const s = mod.scheduleService.getSchedule();
					s.games[0].gacha[0].title = "被外部改坏";
					s.games.length = 0;
					const again = mod.scheduleService.getSchedule();
					return again.games.length === 1 && again.games[0].gacha[0].title === "池";
				})());
				check("事实没变（只 nowTs 变）⇒ 不通知、revision 不动（仍是上次事实变化的那一刻 2000），但文件仍被重写", (() => {
					const before = seen.length;
					const res = mod.publishSchedule(gamesB, 3000, file);
					return res.changed === false && res.wrote === true && seen.length === before
						&& mod.scheduleService.getSchedule().revision === 2000
						&& mod.scheduleService.getSchedule().generatedAt === 3000
						&& mod.readScheduleFile(file).generatedAt === 3000;
				})());
				check("updatedAt 前进但排期事实不变 ⇒ changed=false、不通知、revision 不动（仍是 2000），文件里 updatedAt 刷新", (() => {
					const before = seen.length;
					const res = mod.publishSchedule(gamesB2, 3500, file);
					const onDisk = mod.readScheduleFile(file);
					return res.changed === false && res.wrote === true && seen.length === before
						&& mod.scheduleService.getSchedule().revision === 2000
						&& onDisk.games[0].updatedAt === 999
						&& mod.scheduleService.getSchedule().games[0].updatedAt === 999;
				})());
				check("取消订阅后不再收到回调", (() => {
					off1();
					const before = seen.length;
					mod.publishSchedule(gamesA, 4000, file);
					return seen.length === before;
				})());
				check("subscribe 传非函数 ⇒ 返回可调用的空取消函数，不抛", (() => {
					const off = mod.scheduleService.subscribe(null);
					return typeof off === "function" && off() === undefined;
				})());
				check("落盘内容与 getSchedule 一致（含 revision / generatedAt）",
					JSON.stringify(mod.readScheduleFile(file)) === JSON.stringify(mod.scheduleService.getSchedule()));
				check("resetScheduleService：内存清空、订阅者清空", (() => {
					mod.resetScheduleService();
					const seenAfter = [];
					mod.scheduleService.subscribe((s) => seenAfter.push(s));
					mod.publishSchedule(gamesA, 5000, file);
					return seenAfter.length === 1;
				})());
				// 2026-12-09 评审修复：原来这条「从盘上恢复再 +1」是**恒真**的（它从不调 loadScheduleFromDisk，
				// 只是拿内存值和上一步刚写的文件比）⇒ 换成有判别力的：revision 是**毫秒时间戳**，
				// reset 后再发布必须**等于传入的 nowTs**（若还按内存计数走，这里会是 1 而不是 6000）。
				check("reset 后再发布 ⇒ revision = 传入的 nowTs（来自时间戳，不是内存计数），且不小于盘上旧 revision", (() => {
					const onDisk = mod.readScheduleFile(file).revision;
					mod.resetScheduleService();
					const res = mod.publishSchedule(gamesB, 6000, file);
					return res.revision === 6000 && res.revision >= onDisk
						&& mod.readScheduleFile(file).revision === 6000;
				})());
			}

			{
				// 启动读盘：全新模块实例 + 盘上已有文件
				const { box, mod } = await loadHostModule("boot");
				const file = path.join(box, "state", "schedule.json");
				const seed = mod.scheduleExportOf({ z: { name: "丙", okAt: 9, gacha: [], events: [] } }, { revision: 1700000000000, generatedAt: 1700000000000 });
				// brief 原文直接 writeFileSync 到 box/state —— 那个目录还不存在（writeFileSync 不自建）⇒ 先建出来。
				mkdirSync(path.join(box, "state"), { recursive: true });
				writeFileSync(file, JSON.stringify(seed), "utf8");
				check("loadScheduleFromDisk 读回盘上契约", mod.loadScheduleFromDisk(file) === true
					&& JSON.stringify(mod.scheduleService.getSchedule()) === JSON.stringify(seed));
				check("读盘后再发布 ⇒ revision = 传入的 nowTs（不是盘上 + 1）",
					mod.publishSchedule({ y: { name: "丁", okAt: 1, gacha: [], events: [] } }, 1700000009999, file).revision === 1700000009999);
				check("盘上内容损坏 ⇒ loadScheduleFromDisk 返回 false 且不抛", (() => {
					const bad = path.join(box, "state", "bad.json");
					writeFileSync(bad, "{oops", "utf8");
					return mod.loadScheduleFromDisk(bad) === false;
				})());
			}

			{
				// 全新模块实例 + 盘上什么都没有：getSchedule 必须是 null（不是空壳）
				const { box, mod } = await loadHostModule("boot-empty");
				check("盘上没有文件 ⇒ loadScheduleFromDisk 返回 false 且 getSchedule() 为 null",
					mod.loadScheduleFromDisk(path.join(box, "state", "none.json")) === false
					&& mod.scheduleService.getSchedule() === null);
			}
			{
				// 上一版 revision 的判据是「有限数且 > 0」（**不是**「整数且 ≥ 1」）⇒ 盘上写一个**小数**
				// revision，读回后它仍算「可用的上一版」⇒ 再发布**同样事实**时 changed=false、revision 沿用它。
				// （若判据仍是「整数且 ≥ 1」，这里会是 changed=true、revision = nowTs。）
				const { box, mod } = await loadHostModule("boot-frac");
				const file = path.join(box, "state", "frac.json");
				mkdirSync(path.join(box, "state"), { recursive: true });
				writeFileSync(file, JSON.stringify({
					schemaVersion: 1, revision: 1.5, generatedAt: 5,
					generator: { name: "dsh-gacha-calendar" },
					games: [{ id: "z", name: "丙", updatedAt: 9, gacha: [], events: [] }]
				}), "utf8");
				check("loadScheduleFromDisk：上一版 revision 判据是「有限数且 > 0」（小数也算可用）",
					mod.loadScheduleFromDisk(file) === true);
				check("读回小数 revision 后再发布同样事实 ⇒ changed=false、revision 沿用 1.5（不是内存计数）", (() => {
					const res = mod.publishSchedule({ z: { name: "丙", okAt: 9, gacha: [], events: [] } }, 1700000009999, file);
					return res.changed === false && res.revision === 1.5;
				})());
			}

			{
				// 2026-12-09 评审修复（Important）：**读盘路径原先没有白名单复核** ⇒
				//   ① 盘上文件带的禁出字段（key / show / source / eventHover / eventDates / phase.show）
				//      会被原样吐给进程内消费者（getSchedule()）；
				//   ② 内容串基线用的是**含多余字段的原始 games** ⇒ 下一次发布**同一批事实**时被判成
				//      「排期事实变了」⇒ revision 假跳变 + 订阅者被误唤醒（实测：脏文件场景
				//      changed=true revision=9999，应为 changed=false 且 revision 不动）。
				const { box, mod } = await loadHostModule("boot-dirty");
				const file = path.join(box, "state", "dirty.json");
				mkdirSync(path.join(box, "state"), { recursive: true });
				// 同一批排期事实（lastData 形状）—— 下面用它再发布一次。
				const FACTS = {
					a: {
						name: "甲", okAt: 1,
						gacha: [{ title: "池", roles: ["甲"], startTs: 1, endTs: 2, tz: "Asia/Shanghai", raw: "r" }],
						events: [{
							title: "活动", roles: [], startTs: null, endTs: 3, tz: "Asia/Shanghai", raw: "r2",
							phase: { kind: "claim", startTs: 4, endTs: 5 }
						}]
					}
				};
				// 盘上那份：事实与 FACTS **相同**，但带禁出字段与未知键（模拟手改过 / 未来版本 / 第三方写的文件）。
				const DIRTY = {
					schemaVersion: 1, revision: 9999, generatedAt: 5000,
					generator: { name: "dsh-gacha-calendar" },
					games: [{
						id: "a", name: "甲", updatedAt: 1,
						gacha: [{
							title: "池", roles: ["甲"], startTs: 1, endTs: 2, tz: "Asia/Shanghai", raw: "r",
							key: "a:gacha:0", show: "池（显示）", source: "primary",
							eventHover: "池 12-01 ~ 12-02", eventDates: "12-01 11:00 ~ 12-02 10:59",
							unknownField: "未知"
						}],
						events: [{
							title: "活动", roles: [], startTs: null, endTs: 3, tz: "Asia/Shanghai", raw: "r2",
							key: "a:event:0", show: "活动（显示）", source: "hover",
							phase: { kind: "claim", startTs: 4, endTs: 5, show: "活动 兑换截止" }
						}]
					}]
				};
				writeFileSync(file, JSON.stringify(DIRTY), "utf8");

				check("盘上文件带禁出字段 ⇒ loadScheduleFromDisk 仍读回（true）",
					mod.loadScheduleFromDisk(file) === true);
				const loaded = mod.scheduleService.getSchedule();
				const loadedKeys = [...keysOf(loaded)];
				check("读盘后 getSchedule() 里禁出字段一个都没有（key / show / source / eventHover / eventDates / phase.show）",
					loadedKeys.every((k) => !FORBIDDEN_KEYS.includes(k)),
					loadedKeys.join(","));
				check("读盘后未知键（unknownField）也被丢掉（逐层按固定键集合重建）",
					!loadedKeys.includes("unknownField"), loadedKeys.join(","));
				check("读盘后条目只剩契约字段（title / roles / startTs / endTs / tz / raw）",
					JSON.stringify(Object.keys(loaded.games[0].gacha[0])) === JSON.stringify(["title", "roles", "startTs", "endTs", "tz", "raw"]),
					JSON.stringify(Object.keys(loaded.games[0].gacha[0])));
				check("读盘后 phase 只带 kind / startTs / endTs（不输出 phase.show）",
					JSON.stringify(Object.keys(loaded.games[0].events[0].phase)) === JSON.stringify(["kind", "startTs", "endTs"]),
					JSON.stringify(loaded.games[0].events[0].phase));
				// 事实没变 ⇒ 不算变化：revision 不动、订阅者不被唤醒，但文件仍然重写。
				const seen = [];
				mod.scheduleService.subscribe((s) => seen.push(s));
				const res = mod.publishSchedule(FACTS, 6000, file);
				check("脏文件读盘后发布同样事实 ⇒ changed=false、revision 与盘上那版相同（9999）、订阅者未被回调、文件仍被重写",
					res.changed === false && res.revision === 9999 && res.wrote === true && seen.length === 0
					&& mod.scheduleService.getSchedule().revision === 9999
					&& mod.readScheduleFile(file).revision === 9999,
					JSON.stringify(res) + " seen=" + seen.length);
			}

			// 回归断言（新增）：④ 触发的两条日志必须落在**临时目录**的 remind.log 里，
			// 而不是用户真实目录 —— 与 ③ 段同款守卫。
			const tempLogText = existsSync(tempLogPath) ? readFileSync(tempLogPath, "utf8") : "";
			check("④ 的宿主状态目录被隔离到临时目录（不碰真实用户目录）",
				tempStateDir.startsWith(runDir), tempStateDir);
			check("订阅者抛错那条日志落在临时目录的 remind.log 里（不是用户真实目录）",
				tempLogText.includes("排期出口订阅者抛错"), tempLogText.slice(-200));
			check("读坏文件那条日志落在临时目录的 remind.log 里（不是用户真实目录）",
				tempLogText.includes("不是合法 JSON"), tempLogText.slice(-200));
		} finally {
			for (const key of Object.keys(prevEnv)) {
				if (prevEnv[key] === void 0) delete process.env[key];
				else process.env[key] = prevEnv[key];
			}
		}
		// 隔离生效的另一半证据：用户真实目录里的日志没多出这两条测试线索。
		check("④ 没有往用户真实目录的 remind.log 写任何测试日志",
			realHits() === realHitsBefore && realBad() === realBadBefore, realLogText().slice(-200));
	}

	// ── ⑤ 接线：POST 发布 / GET 废弃头 / apply 里 provide ─────────────────────────
	// ⚠️ 隔离理由同 ③ / ④ 段（Task 3 / Task 4 评审都就同一问题开过 Important）：
	//    ⑤ 的 POST 会**真的**调 publishSchedule(data)，而它用**默认参数** file = schedulePath()
	//    → remindDir() 是**运行时**从 env 解析的 ⇒ 不隔离的话 schedule.json 会被写进
	//    用户真实的 %LOCALAPPDATA%\dsh-gacha-calendar\。
	//    四个 env 变量（LOCALAPPDATA / HOME / USERPROFILE / XDG_DATA_HOME）全指向临时目录，
	//    finally 还原（照抄 ③ 段的形状，不另创一套）。
	{
		const runDir = mkdtempSync(path.join(os.tmpdir(), "dsh-schedule-wire-" + process.pid + "-"));
		const prevEnv = {
			LOCALAPPDATA: process.env.LOCALAPPDATA,
			HOME: process.env.HOME,
			USERPROFILE: process.env.USERPROFILE,
			XDG_DATA_HOME: process.env.XDG_DATA_HOME
		};
		// 隔离**前**先记下用户真实目录下的 schedule.json（回归断言用：文件不许写进去）。
		const realDir = (await loadHostModule("wire-probe")).mod.remindDir();
		const realFile = path.join(realDir, "schedule.json");
		const realBefore = existsSync(realFile) ? readFileSync(realFile, "utf8") : null;
		try {
			process.env.LOCALAPPDATA = path.join(runDir, "localappdata");
			process.env.HOME = path.join(runDir, "home");
			process.env.USERPROFILE = path.join(runDir, "home");
			process.env.XDG_DATA_HOME = path.join(runDir, "xdg");
			const { box, mod } = await loadHostModule("wire");
			const hostSrc = readFileSync(path.join(REPO, "src", "index.js"), "utf8");
			const hostCode = hostSrc.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => !l.trim().startsWith("//")).join("\n");

			check("静态：宿主在 apply 里 provide 了 gachaCalendarSchedule",
				/ctx\.provide\(\s*"gachaCalendarSchedule"\s*,\s*scheduleService\s*\)/.test(hostCode));
			check("静态：启动时读回盘上契约", /loadScheduleFromDisk\(\)/.test(hostCode));
			check("静态：卸载清理挂在 ctx.effect 的 disposer 上",
				/ctx\.effect\(\(\) => \(\) => resetScheduleService\(\)\)/.test(hostCode));
			check("静态：POST 分支调用 publishSchedule", /publishSchedule\(data\)/.test(hostCode));
			check("静态：**没有新增 webServer 路由**（register 调用仍是 4 次）",
				(hostCode.match(/webServer\.register\(/g) || []).length === 4,
				String((hostCode.match(/webServer\.register\(/g) || []).length));

			// 真跑：POST 一份数据 → 文件落地 + 服务可读；GET 带 Deprecation 头
			const file = path.join(box, "state", "schedule.json");
			const { EventEmitter } = await import("node:events");
			const reqOf = (method, body) => {
				const req = new EventEmitter();
				req.method = method;
				req.url = "/";
				req.headers = {};
				req.socket = { remoteAddress: "127.0.0.1" };
				if (body !== void 0) setTimeout(() => { req.emit("data", body); req.emit("end"); }, 0);
				return req;
			};
			const resOf = () => {
				const out = { status: 0, headers: {}, body: "" };
				return { out, res: { writeHead(status, headers) { out.status = status; out.headers = headers || {}; }, end(payload) { out.body = payload || ""; } } };
			};
			const data = { a: { name: "甲", okAt: 5, gacha: [{ title: "池", startTs: 1, endTs: 2, tz: "Asia/Shanghai", raw: "r" }], events: [] } };
			const post = resOf();
			await mod.snapshotHandler(reqOf("POST", JSON.stringify({ at: 1, data })), post.res);
			check("POST 快照 ⇒ 200 且 ok:true（响应体逐字不变）", post.out.status === 200 && JSON.parse(post.out.body).ok === true);
			check("POST 之后排期契约进内存", mod.scheduleService.getSchedule() !== null && mod.scheduleService.getSchedule().games[0].id === "a");

			const get = resOf();
			await mod.snapshotHandler(reqOf("GET"), get.res);
			check("GET 快照 ⇒ 200，响应体仍是 { at, data }", get.out.status === 200 && JSON.parse(get.out.body).data.a.name === "甲");
			check("GET 快照带 Deprecation: true 头", String(get.out.headers["Deprecation"] || get.out.headers["deprecation"] || "") === "true",
				JSON.stringify(get.out.headers));

			const head = resOf();
			await mod.snapshotHandler(reqOf("HEAD"), head.res);
			check("HEAD 快照同样带 Deprecation 头", String(head.out.headers["Deprecation"] || head.out.headers["deprecation"] || "") === "true");

			// 回归断言（新增）：⑤ 真实落盘的 schedule.json 必须落在**临时目录**里，
			// 用户真实目录下那份**逐字未变**（不新建、不覆盖）。
			check("⑤ 的 schedule.json 落在临时目录里（不是用户真实目录）",
				existsSync(path.join(mod.remindDir(), "schedule.json"))
				&& mod.remindDir().startsWith(runDir)
				&& (existsSync(realFile) ? readFileSync(realFile, "utf8") : null) === realBefore,
				mod.remindDir() + " ← " + realDir);

			// ── 运行时断言：apply() 真的调了 provide（静态正则看不见 if 守卫内部）────────────
			// 假 ctx：effect **只记录不执行**（⇒ 提醒定时器不会起来、门禁不会被挂住）、
			// inject 是空操作（⇒ 迁移与路由注册都不走）、provide 把调用记下来。
			{
				const { mod: applyMod } = await loadHostModule("wire-apply");
				// ⚠️ identity.json：apply() 里会 void warmIdentityState(...)。隔离后的临时目录里没有
				//    identity.json ⇒ 它会排一次后台 PowerShell 探测，而那次写回发生在**隔离还原之后**
				//    ⇒ 会写进用户真实目录。先在临时目录放一份**新鲜**的缓存（enabled=false、
				//    checkedAt=现在、aumid 取源码里的常量），让它判「缓存新鲜」⇒ 不排探测、不写任何文件。
				const aumid = (hostSrc.match(/const NOTIFY_AUMID = "([^"]+)"/) || [])[1] || "";
				const stateDir = applyMod.remindDir();
				mkdirSync(stateDir, { recursive: true });
				writeFileSync(path.join(stateDir, "identity.json"), JSON.stringify({
					enabled: false,
					aumid,
					shortcutPath: "",
					name: "二游日历",
					checkedAt: Date.now()
				}), "utf8");
				const provideCalls = [];
				const ctxOf = (withProvide) => ({
					fiber: { config: {} },
					effect: () => () => {},
					inject: () => {},
					...(withProvide ? { provide: (name, value) => { provideCalls.push([name, value]); } } : {})
				});
				let applyThrew = null;
				try { applyMod.apply(ctxOf(true), {}); } catch (err) { applyThrew = err; }
				check("运行时：apply() 不抛", applyThrew === null, String(applyThrew && applyThrew.message));
				check("运行时：apply() 恰好 provide 一次，服务名是 gachaCalendarSchedule",
					provideCalls.length === 1 && provideCalls[0][0] === "gachaCalendarSchedule",
					JSON.stringify(provideCalls.map((c) => c[0])));
				check("运行时：provide 的值就是契约服务对象（有 getSchedule / subscribe）",
					provideCalls.length === 1 && provideCalls[0][1] !== null && typeof provideCalls[0][1] === "object"
					&& typeof provideCalls[0][1].getSchedule === "function" && typeof provideCalls[0][1].subscribe === "function",
					JSON.stringify(Object.keys((provideCalls[0] && provideCalls[0][1]) || {})));
				// 守卫形态在生效：ctx **没有** provide 时 apply() 也不抛（跳过挂载，而不是让插件加载失败）。
				// （守卫若被去掉或反转，上面三条会红：没有 provide ⇒ TypeError；守卫反转 ⇒ 压根不 provide。）
				let applyThrew2 = null;
				try { applyMod.apply(ctxOf(false), {}); } catch (err) { applyThrew2 = err; }
				check("运行时：守卫形态在生效（ctx 没有 provide 时 apply() 也不抛）",
					applyThrew2 === null, String(applyThrew2 && applyThrew2.message));
			}

			// ── 204 分支（还没发布过快照）：全新模块实例，**任何 POST 之前**先 GET ────────────
			// （⑤ 段里 POST 在前 ⇒ 之后的 GET/HEAD 永远走 200 分支；204 只有全新实例才走得到。）
			{
				const { mod: emptyMod } = await loadHostModule("wire-empty");
				const emptyGet = resOf();
				await emptyMod.snapshotHandler(reqOf("GET"), emptyGet.res);
				check("204 分支：还没发布过快照 ⇒ GET 204、响应体为空、带 Deprecation 头",
					emptyGet.out.status === 204 && emptyGet.out.body === ""
					&& String(emptyGet.out.headers["Deprecation"] || emptyGet.out.headers["deprecation"] || "") === "true",
					JSON.stringify(emptyGet.out));
			}
		} finally {
			for (const key of Object.keys(prevEnv)) {
				if (prevEnv[key] === void 0) delete process.env[key];
				else process.env[key] = prevEnv[key];
			}
		}
	}

}
