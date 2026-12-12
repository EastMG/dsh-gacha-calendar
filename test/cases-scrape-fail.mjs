// test/cases-scrape-fail.mjs —— 底部失败横条并入刷新横幅悬停明细（2026-11-10 用户要求）
//
// ── 这一段守什么 ──
//   ① **静态**：`82-schedule-view.js` 里不再有失败横条（`gacha-cal-sched-failbar`）与「重试」
//      （`gacha-cal-sched-retry`），`styles/*.css` 里也没有它们的残留规则；只服务于横条的警示图标
//      `scheduleWarnIcon` 一并删除。底栏那个「刷新」圆按钮仍在（整轮刷新能力没丢，不另加替代按钮）。
//   ② **行为**：`buildScrapeInfo` 的**文字**（`info`）逐字不变；失败**明细**（`lines`）只写原因，
//      逐字形如 `赛马娘·日服 卡池失败：HTTP 502` —— **不**再追加「（沿用上次成功数据）」
//      （2026-11-10 用户：这句也去掉）。未命中（nomatch）/ 未配置两类照旧。
//   ③ **口径来源**：横幅的 `title` = `scrapeLines.join("\n")`（82），而 `scrapeLines` 就是这里的
//      `lines`（83 的 doRefresh / cachedBanner 两条路径都走同一个 buildScrapeInfo）⇒ 钉住 lines
//      就等于钉住了悬停明细。

import { readFileSync } from "node:fs";
import path from "node:path";
import { check, section } from "./harness.mjs";
import { T, REPO, readComponentsSource, readStylesSource } from "./load.mjs";

const VIEW = readFileSync(path.join(REPO, "src", "client", "82-schedule-view.js"), "utf8");

const GAME = { id: "uma-jp", name: "赛马娘·日服" };
// 两侧都配了源 ⇒ 悬停明细里不会混进「未配置有效来源」。
const SOURCES = [{ id: "uma-jp", name: "赛马娘·日服", url: "https://example.com/a", eventUrl: "https://example.com/b" }];
const GACHA_OLD = [{ key: "uma-jp:gacha:0", title: "旧卡池", startTs: 1, endTs: 2, tz: "Asia/Tokyo", raw: "旧档期", source: "primary" }];
const EVENT_OLD = [{ key: "uma-jp:event:0", title: "旧活动", startTs: 1, endTs: 2, tz: "Asia/Tokyo", raw: "旧档期", source: "primary" }];
const DOWN_502 = { kind: "down", reason: "HTTP 502" };

const runOf = (rec) => T.buildScrapeInfo([GAME], { games: { "uma-jp": rec } }, SOURCES);

export default function run() {
	section("刷新横幅 ①：底部失败横条 + 重试已删除（静态守卫）");
	{
		const comp = readComponentsSource();
		const css = readStylesSource();
		check("82 里不再出现 `gacha-cal-sched-failbar`（失败横条 DOM）",
			!comp.includes("sched-failbar"), "仍出现在组件源里");
		check("82 里不再出现 `gacha-cal-sched-retry`（「重试」按钮 DOM）",
			!comp.includes("sched-retry"), "仍出现在组件源里");
		check("CSS 里没有失败横条 / 重试按钮 / 警示图标的残留类",
			!/sched-failbar|sched-failtext|sched-retry|sched-fic/.test(css),
			css.split("\n").filter((l) => /sched-failbar|sched-failtext|sched-retry|sched-fic/.test(l)).join(" ⏎ ").slice(0, 200));
		check("只服务于横条的警示图标 `scheduleWarnIcon` 已删除",
			!comp.includes("scheduleWarnIcon"), "仍出现在组件源里");
		check("刷新横幅仍是失败信息出口（82 的 title = scrapeLines.join(\"\\n\")）",
			/className: "gacha-cal-sched-scrape", title: \(scrapeLines \|\| \[\]\)\.join\("\\n"\)/.test(VIEW));
		check("底栏「刷新」按钮仍在（整轮刷新能力不因删横条而丢失）",
			/className: "gacha-cal-sched-btn"/.test(VIEW));
	}

	section("刷新横幅 ②：失败明细进悬停，只写原因（不含「沿用上次成功数据」）");
	{
		// ── ① 某侧 down + 有旧数据 ⇒ 明细只有原因，info 一个字不多 ──
		const carried = runOf({ name: "赛马娘·日服", gacha: GACHA_OLD, events: [], gachaFail: DOWN_502, eventFail: null, gachaStale: true });
		check("横幅文字逐字不变：长原因不进这一行（成功 N/M + 分类）",
			carried.info === "成功 0/1 卡池失败：赛马娘·日服", carried.info);
		check("悬停明细逐字 = `赛马娘·日服 卡池失败：HTTP 502`（不再追加「沿用」）",
			carried.lines.length === 1 && carried.lines[0] === "赛马娘·日服 卡池失败：HTTP 502",
			JSON.stringify(carried.lines));
		check("明细里不出现「沿用」字样",
			!carried.lines.some((l) => l.includes("沿用")), JSON.stringify(carried.lines));

		// ── ② 全新失败（上一轮没有任何数据）⇒ 同样只有原因 ──
		const fresh = runOf({ name: "赛马娘·日服", gacha: [], events: [], gachaFail: DOWN_502, eventFail: null });
		check("down 且没有旧数据 ⇒ 明细同样只有原因",
			fresh.lines.length === 1 && fresh.lines[0] === "赛马娘·日服 卡池失败：HTTP 502", JSON.stringify(fresh.lines));
		check("…… 且 info 同样逐字不变", fresh.info === "成功 0/1 卡池失败：赛马娘·日服", fresh.info);

		// ── ③ 未命中（nomatch）口径不变 ──
		const nomatch = runOf({ name: "赛马娘·日服", gacha: GACHA_OLD, events: [], gachaFail: { kind: "nomatch" }, eventFail: null });
		check("未命中明细保持原口径（新卡池未公布）",
			nomatch.lines.length === 1 && nomatch.lines[0] === "赛马娘·日服 新卡池未公布", JSON.stringify(nomatch.lines));
		check("未命中仍算成功（info 逐字 = 成功 1/1 新卡池未公布：赛马娘·日服）",
			nomatch.info === "成功 1/1 新卡池未公布：赛马娘·日服", nomatch.info);

		// ── ④ 两侧都失败 ⇒ 逐项列出、用「、」分隔 ──
		const both = runOf({ name: "赛马娘·日服", gacha: GACHA_OLD, events: EVENT_OLD, gachaFail: DOWN_502, eventFail: { kind: "down", reason: "网络不通" }, gachaStale: true, eventStale: true });
		check("两侧都失败 ⇒ 排版仍是「名字 + 空格 + 项目、项目」",
			both.lines.length === 1 && both.lines[0] === "赛马娘·日服 卡池失败：HTTP 502、活动失败：网络不通",
			JSON.stringify(both.lines));

		// ── ⑤ 面板打开时读的是 lastData（JSON 往返后的记录）⇒ 同一份明细必须同样成立 ──
		const cached = JSON.parse(JSON.stringify({ "uma-jp": { name: "赛马娘·日服", gacha: GACHA_OLD, events: [], gachaFail: DOWN_502, eventFail: null, gachaStale: true } }));
		const fromCache = T.buildScrapeInfo([GAME], { games: cached }, SOURCES);
		check("cachedBanner 路径（lastData JSON 往返）得到同一行明细",
			fromCache.lines[0] === "赛马娘·日服 卡池失败：HTTP 502", JSON.stringify(fromCache.lines));

		// ── ⑥ 未配置项照旧 ──
		const half = T.buildScrapeInfo([GAME], { games: { "uma-jp": {} } }, [{ id: "uma-jp", name: "赛马娘·日服", url: "", eventUrl: "https://example.com/b" }]);
		check("未配置行逐字不变（卡池未配置有效来源）",
			half.lines.length === 1 && half.lines[0] === "赛马娘·日服 卡池未配置有效来源", JSON.stringify(half.lines));
	}

	section("失败原因归一 ③：normErr 分类（风控 / 未知错误码 / 来源改版 / 暂无当期 / 响应格式异常）");
	{
		const N = (m) => T.normErr(new Error(m));
		const all = (list, want) => list.every((s) => N(s) === want);

		// ── 米游社 retcode：有简称的用简称，查不到的只报号码 ──
		check("`miyoushe-retcode-1034` / `wd-retcode-1034` ⇒ 风控拦截",
			N("miyoushe-retcode-1034") === "风控拦截" && N("wd-retcode-1034") === "风控拦截",
			JSON.stringify([N("miyoushe-retcode-1034"), N("wd-retcode-1034")]));
		check("已知简称：1101/1102 ⇒ 帖子不存在、-100 ⇒ 登录失效、10001 ⇒ 需要登录、1001 ⇒ 未指定类型",
			N("miyoushe-retcode-1101") === "帖子不存在" && N("wd-retcode-1102") === "帖子不存在"
			&& N("wd-retcode--100") === "登录失效" && N("miyoushe-retcode-10001") === "需要登录"
			&& N("miyoushe-retcode-1001") === "未指定类型",
			JSON.stringify([N("miyoushe-retcode-1101"), N("wd-retcode--100"), N("miyoushe-retcode-10001"), N("miyoushe-retcode-1001")]));
		check("查不到的米游社错误码 ⇒ 未知错误 N（不猜；负数也照原样带出）",
			N("miyoushe-retcode-9999") === "未知错误 9999" && N("wd-retcode--123") === "未知错误 -123",
			JSON.stringify([N("miyoushe-retcode-9999"), N("wd-retcode--123")]));
		check("其它来源的错误码也只报号码（不套米游社的简称）",
			N("planet-cms-retcode-10001") === "未知错误 10001" && N("bandori-code-1") === "未知错误 1"
			&& N("komoe-tw-bad-code:2") === "未知错误 2" && N("uma-bad-response:500") === "未知错误 500"
			&& N("hl-jp-list-changed:meta-7") === "未知错误 7" && N("nikki4-news-list-changed:ret-1") === "未知错误 1"
			&& N("hl-cn-list-changed:code-3") === "未知错误 3",
			JSON.stringify([N("planet-cms-retcode-10001"), N("bandori-code-1"), N("komoe-tw-bad-code:2"), N("uma-bad-response:500"),
				N("hl-jp-list-changed:meta-7"), N("nikki4-news-list-changed:ret-1"), N("hl-cn-list-changed:code-3")]));

		// ── 响应格式 / 无档期 / 结构 ──
		check("bad-json 家族（带前缀也认）⇒ 响应格式异常",
			all(["bad-json", "gwdz-calendar:bad-json", "uma-kr-proxy-bad-json", "hl-cn-list-changed:bad-json"], "响应格式异常"),
			JSON.stringify(["bad-json", "gwdz-calendar:bad-json", "uma-kr-proxy-bad-json", "hl-cn-list-changed:bad-json"].map(N)));
		check("读到了但没有档期（`-no-window` / `-no-events`）⇒ 暂无当期",
			all(["gwdz-calendar:no-window", "gwdz-calendar:no-events", "bh2:no-window", "browndust2-payload-changed:no-window"], "暂无当期"),
			JSON.stringify(["gwdz-calendar:no-window", "gwdz-calendar:no-events", "bh2:no-window", "browndust2-payload-changed:no-window"].map(N)));
		check("结构读不出来（`-changed` / `-bad-*` / `-no-*` / parse-empty）⇒ 来源改版",
			all(["gwdz-calendar:bad-events", "gwdz-config:bad-list", "uma-kr-no-blocks", "crashfever-ask:no-rows",
				"bjhl-events-changed:no-rows", "canmoe-layout-changed", "nte-list-shape-changed", "imas-gakumas-rows-changed",
				"parse-empty", "yys-detail-changed:artText", "reso-rev-changed:bad-timestamp", "browndust2-payload-changed:zone",
				"nikki4-news-detail-changed:not-object"], "来源改版"),
			JSON.stringify(["gwdz-calendar:bad-events", "uma-kr-no-blocks", "canmoe-layout-changed", "parse-empty", "yys-detail-changed:artText"].map(N)));

		// ── 原有口径一个字不变 ──
		check("HTTP 状态码（带来源前缀也认）⇒ HTTP nnn",
			N("http-403") === "HTTP 403" && N("proxy-http-502") === "HTTP 502" && N("uma-kr-http-502") === "HTTP 502"
			&& N("proxy-bad:403") === "HTTP 403" && N("proxy-bad:host not allowed: umamusume.com") === "代理响应异常",
			JSON.stringify([N("http-403"), N("proxy-http-502"), N("uma-kr-http-502"), N("proxy-bad:403"), N("proxy-bad:host not allowed: umamusume.com")]));
		check("超时 / 网络不通 / 无可用来源 不变",
			T.normErr(Object.assign(new Error("aborted"), { name: "AbortError" })) === "超时"
			&& N("fetch failed") === "网络不通" && N("TypeError: Failed to fetch") === "网络不通" && N("no-source") === "无可用来源",
			JSON.stringify([N("fetch failed"), N("no-source")]));
		check("GameKee / GameTora 自带环节名仍原样透出（不被 HTTP / 结构规则改写）",
			N("GameKee 内容接口失败（content CDN：proxy-http-404）") === "GameKee 内容接口失败（content CDN：proxy-http-404）"
			&& N("GameTora 数据文件失败（x）") === "GameTora 数据文件失败（x）",
			JSON.stringify([N("GameKee 内容接口失败（content CDN：proxy-http-404）"), N("GameTora 数据文件失败（x）")]));
		check("spica 列表页抽不出条目 ⇒ 来源改版；其余 empty 家族仍是抓取异常",
			N("spica-list-empty") === "来源改版" && N("spica-event-list-empty") === "来源改版"
			&& all(["p5x-list-empty", "bh2:empty-list", "zspms-cdn:empty-menu",
				"ournotes-global-empty-events", "ournotes-global-empty-gachapages"], "抓取异常"),
			JSON.stringify(["spica-list-empty", "spica-event-list-empty", "p5x-list-empty", "bh2:empty-list",
				"zspms-cdn:empty-menu", "ournotes-global-empty-events", "ournotes-global-empty-gachapages"].map(N)));
		check("反向守卫：不含结构特征的原文不误判成改版 / 错误码",
			all(["core transport 未注入", "settings-write-rejected:hidden", "返回格式不对",
				"range2 需要源站 tz（源站墙钟原文不能按本机时区渲染）", "promilia-api-风控"], "抓取异常"),
			JSON.stringify(["core transport 未注入", "settings-write-rejected:hidden", "返回格式不对", "promilia-api-风控"].map(N)));

		// ── 面板明细：风控 / 暂无当期 逐字进悬停 ──
		const risk = runOf({ name: "赛马娘·日服", gacha: [], events: [], gachaFail: { kind: "down", reason: "风控拦截" }, eventFail: null });
		check("面板明细逐字 = `赛马娘·日服 卡池失败：风控拦截`",
			risk.lines.length === 1 && risk.lines[0] === "赛马娘·日服 卡池失败：风控拦截", JSON.stringify(risk.lines));
		const none = runOf({ name: "赛马娘·日服", gacha: [], events: [], gachaFail: { kind: "down", reason: "暂无当期" }, eventFail: null });
		check("面板明细逐字 = `赛马娘·日服 卡池失败：暂无当期`",
			none.lines.length === 1 && none.lines[0] === "赛马娘·日服 卡池失败：暂无当期", JSON.stringify(none.lines));
	}
}
