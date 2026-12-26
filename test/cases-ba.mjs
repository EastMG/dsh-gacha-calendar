// test/cases-ba.mjs —— 蔚蓝档案（2026-10-21 两项改动）
//
// 覆盖两块**新的解析面**，都用真实抓包的夹具（`test/fixtures/ba-*`）离线复跑：
//
// ① 国际服 GameKee「当期卡池」表 → 角色名（任务 A）
//    页面 https://www.gamekee.com/ba/609133.html 的 HTML 是纯 SPA 壳（3.4KB，无数据），
//    正文在 `content_cdn` 的 JSON 里（编辑器 block 数组）。夹具 `ba-gamekee-pool-blocks`
//    就是那份 content 的「当期卡池」段**真实字节摘录**（paragraph + 两张 table）。
//
// ② 国服公告正文「■ 标签 + 起止时间」通用块解析（任务 B）
//    三种公告形态各一份夹具：
//      · `ba-cn-list-1015`   10月15日维护更新说明（正文**没有**「更新限时…招募【】」句式 → ① 解析必失败）
//      · `ba-cn-preview-1008` 只有【预告】、**列表里没有任何维护更新说明**（证明 ② 不依赖 ①）
//      · `ba-cn-list-0924`   09月24日维护更新说明（**旧逻辑必须逐字不变**，回归基线）
//
// 断言的"档期文本"一律是 `MM-DD HH:MM ~ MM-DD HH:MM`（与全仓 fmtWindow 口径一致）。
//
// ③ 2026-10-21 **口径类**断言（外显选谁 + 悬停里有谁）一律跑 `ba-cn-live-1021`
//    （= 真实 30 条完整响应）。上面那几份 6/4 条的夹具是手工裁过的子集（10-08 那批里
//    除 aLIVE 外全删了），只能证明"路径通了"，**证明不了口径**：
//    在"唯一一篇覆盖当前"的夹具上断言 `event === "限时活动：-ive aLIVE!"`，
//    就算实现是"取列表第一篇"也照样绿。完整夹具里同时覆盖当前的有 4 条，才有区分力。
//
// ④ 2026-11-26 **卡池不全回归**：一期公告里同时开「限时招募」与「限时复刻/复刻招募」时，
//    旧实现只合并**与外显同类**的池（`kind === bannerKind`）⇒ 复刻池成员整批丢失。
//    真夹具 `ba-cn-list-1112`（11月12日维护更新说明，rows 裁剪为这一条、正文未改）：
//    5 个角色池（美咲/纱织/日和/白子/野宫）必须全部出现在 roles 里。
//
// ⑤ 2026-11-11：国际服活动条目改名「国际服当期攻略」（匹配放宽到 活动|攻略）；
//    日服最新募集未开始（708 11-11 17:00）⇒ 回退到仍覆盖 now 的上一期（704），
//    起点锚到**上一期**维护公告（705 19:00）而不是最新那次（17:00）。

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { check, section, setFetchImpl, assertHoverConvention } from "./harness.mjs";
import { T, FIXTURES_DIR } from "./load.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LIST_URL = "https://bluearchive-cn.com/api/news/list?pageIndex=1&pageNum=30&type=";
const TZ_CN = "Asia/Shanghai";

const fx = (name) => readFileSync(path.join(FIXTURES_DIR, name), "utf8");
const blocksFixture = () => JSON.parse(fx("ba-gamekee-pool-blocks/response.txt"));

// 夹具版 fetch：旧式 impl（url → Response 形态），代理路径按 harness 约定包一层 {status, body}。
// 返回 `calls` 数组 —— 用来断言"零额外请求"。
function useBodyFixture(body) {
	const calls = [];
	const impl = async (url) => {
		const u = String(url);
		calls.push(u);
		if (u.startsWith("/api/gacha-calendar-proxy")) {
			const payload = JSON.stringify({ status: 200, body });
			return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => payload, json: async () => JSON.parse(payload) };
		}
		return { ok: true, status: 200, headers: { get: () => "text/html" }, text: async () => body, json: async () => JSON.parse(body) };
	};
	setFetchImpl(impl);
	return calls;
}

function useListFixture(name) {
	return useBodyFixture(fx(name + "/response.txt"));
}

// 在固定 now 下跑国服抓取器（入参 = 响应体原文，便于"反例夹具"在内存里改列表顺序）
async function fetchBaCnBody(body, iso) {
	const ts = Date.parse(iso);
	T.setCoreEnv({ now: () => ts });
	const calls = useBodyFixture(body);
	let data = null, err = null;
	try { data = await T.GACHA_FETCHERS["ba-cn"](LIST_URL, undefined, TZ_CN); }
	catch (e) { err = e && e.message; }
	return { data, err, calls };
}

async function fetchBaCnAt(fixture, iso) {
	return fetchBaCnBody(fx(fixture + "/response.txt"), iso);
}

const localTs = (y, mo, d, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

export default async function run() {
	section("蔚蓝档案（国际服 GameKee 当期卡池表 / 国服公告时间块）");

	// ── ① GameKee 609133「当期卡池」表 → 当期池（角色名 + 起止）──────────────────
	{
		const blocks = blocksFixture();
		const now = Date.parse("2026-10-21T03:00:00+08:00");
		const cur = T.gkBaCurrentPool(blocks, now, 2026, null);
		check("ba-global：609133 当期卡池表 → 角色名（旬/妃姬，含简繁与括号归一）",
			!!cur && cur.roles === "旬(泳装)、妃姬(泳装)", JSON.stringify(cur && cur.roles));
		// 显示口径与判断口径**同一对 ts**（2026-11-26 修）：只有日期 ⇒ 仓库通用约定 00:00 / 23:59。
		// 旧实现显示另取 `endDayTs`（结束日 00:00）⇒ 外显 `10-27 00:00`（终点早一整天，活网审计现场）。
		check("ba-global：档期显示 10-13 00:00 ~ 10-27 23:59（只有日期 ⇒ 起点 00:00 / 终点 23:59）",
			!!cur && T.fmtWindow(cur.win.startTs, cur.win.endTs) === "10-13 00:00 ~ 10-27 23:59",
			cur && T.fmtWindow(cur.win.startTs, cur.win.endTs));
		// raw = 表格那一格的日期原文（给 bannerDatesRaw 用，`rawEmpty` 不该是字段缺失）
		check("ba-global：窗口 raw = 表格日期原文「10月13日～10月27日」（不是格式化后的文本）",
			!!cur && cur.win.raw === "10月13日～10月27日" && !("endDayTs" in cur.win),
			cur && JSON.stringify([cur.win.raw, "endDayTs" in cur.win]));
		// 判定端点与显示端点同一对：终点 = 结束日 23:59（不是 00:00、也不是 23:59:59.999）
		check("ba-global：日粒度窗口的判断/显示端点同一对 ts（终点 = 10-27 23:59）",
			!!cur && cur.win.endTs === localTs(2026, 10, 27, 23, 59), cur && String(cur.win.endTs));
		// titleWindow 不再是卡池标题（线上已不请求它）—— 传了也只作"没有组覆盖 now"时的兜底
		const outside = Date.parse("2026-12-01T00:00:00+08:00");
		const title = { startTs: localTs(2026, 10, 13), endTs: localTs(2026, 10, 27) };
		check("ba-global：now 在表档期之外 + 标题档期同月同日 → 兜底采信（宁缺勿错的下限）",
			T.gkBaCurrentPool(blocks, outside, 2026, title)?.roles === "旬(泳装)、妃姬(泳装)");
		check("ba-global：now 在表档期之外且没有标题档期 → null（不残留上一期）",
			T.gkBaCurrentPool(blocks, outside, 2026, null) === null);

		// 把「一个角色都没解析出来」与「表结构不认识」分开：前者 null（未公布），后者抛（内容接口失败）
		const noRoles = blocks.map((b) => JSON.parse(JSON.stringify(b).replace(/旬\( 泳装\)|妃姬\(泳装\)/g, "")));
		check("ba-global：表里没有任何角色名 → null（不产出空壳）",
			T.gkBaCurrentPool(noRoles, now, 2026, null) === null);
		const noHead = blocks.filter((b) => !(b.type === "paragraph" && JSON.stringify(b).includes("当期卡池")));
		let shapeErr = null;
		try { T.gkBaCurrentPool(noHead, now, 2026, null); } catch (e) { shapeErr = String(e && e.message); }
		check("ba-global：找不到「当期卡池」段 → 抛「GameKee 内容接口失败」（结构变化不许静默成未公布）",
			!!shapeErr && /^GameKee 内容接口失败（当期卡池表/.test(shapeErr), shapeErr);

		// ⚠️ 回归守卫：①（标题档期同月同日）**不允许**覆盖 ②（恰好一组覆盖 now）。
		//    原因：titleWindow 现在只能来自**活动标题**，可能滞后一期；若它优先，会把上一期的角色当当期。
		const row = (cells) => ({
			type: "table-row", children: cells.map((c) => ({ type: "table-cell", children: [{ type: "paragraph", children: [{ text: c }] }] }))
		});
		const twoGroups = [
			{ type: "paragraph", children: [{ text: "当期卡池" }] },
			{ type: "table", children: [row(["卡池图标", "PU学生", "卡池时间"]), row(["", "白子(泳装)", "9月29日～10月13日"])] },
			{ type: "table", children: [row(["", "旬(泳装)", "10月13日～10月27日"])] },
			{ type: "paragraph", children: [{ text: "历史卡池" }] }
		];
		const staleTitle = { startTs: localTs(2026, 9, 29), endTs: localTs(2026, 10, 13) };
		const pickStale = T.gkBaCurrentPool(twoGroups, now, 2026, staleTitle);
		check("ba-global：活动标题滞后一期时，仍以「恰好一组覆盖 now」为准（不配上一期角色）",
			!!pickStale && pickStale.roles === "旬(泳装)", JSON.stringify(pickStale && pickStale.roles));

		// 多组同时覆盖 now → 宁缺勿错（null），不猜
		const overlap = [
			{ type: "paragraph", children: [{ text: "当期卡池" }] },
			{ type: "table", children: [row(["卡池图标", "PU学生", "卡池时间"]), row(["", "阿露(礼服)", "10月13日～10月27日"])] },
			{ type: "table", children: [row(["", "日奈(礼服)", "10月20日～11月03日"])] }
		];
		check("ba-global：多组同时覆盖 now → null（不猜）", T.gkBaCurrentPool(overlap, now, 2026, null) === null);

		// 列序变化 + 合并单元格继承 + 角色名清洗（全角括号、括号内空格、★3「」前缀）
		const synthetic = [
			{ type: "paragraph", children: [{ text: "当期卡池" }] },
			{
				type: "table", children: [
					row(["卡池时间", "PU学生"]),
					row(["11月20日～11月30日", "★3「未花」"]),
					row(["11月01日～11月15日", "日奈（礼服）"]),
					row(["", "阿露( 礼服)"])
				]
			},
			{ type: "paragraph", children: [{ text: "历史卡池" }] }
		];
		const syn = T.gkBaCurrentPool(synthetic, localTs(2026, 11, 5, 12), 2026, null);
		check("ba-global：列序调换 + 合并单元格继承 + 角色名清洗（全角括号/★3「」/括号内空格）",
			!!syn && syn.roles === "日奈(礼服)、阿露(礼服)", JSON.stringify(syn && syn.roles));
	}

	// ── ba-global 抓取链路：卡池侧**只**走 609133（2 请求），活动侧维持目录树 ─────────
	// 这条是**真实踩过的坑**的回归守卫：api-cdn.gamekee.com 的 WAF 对"带路径的 Referer"
	// 直接 567（实测 origin→200、/ba/huodong/15→567、/ba/609133.html→567、无 Referer→567）。
	// 传页面地址时整条链会静默失效，不报错、不留痕 —— 只能靠断言钉住。
	{
		const nowTs = Date.parse("2026-10-21T03:00:00+08:00");
		T.setCoreEnv({ now: () => nowTs });
		const blocks = blocksFixture();
		const detail609133 = fx("ba-gamekee-pool-detail/response.txt");
		const tree = {
			data: {
				entry_list: [
					{
						name: "常用内容", child: [{
							name: "当期活动 | 当期卡池", child: [
								{ name: "国际服当期活动", content_id: 1 },
								{ name: "国际服当期卡池评测", content_id: 2 },   // 已废弃：**不许**再被请求
								{ name: "日服当期活动", content_id: 3 },
								{ name: "日服当期卡池评测", content_id: 4 }
							]
						}]
					}
				]
			}
		};
		const title = (s) => JSON.stringify({ data: { title: s } });
		let failCdn = "";
		const route = (url) => {
			if (url.includes("/v1/wiki/entry")) return JSON.stringify(tree);
			if (url.includes("/v1/content/detail/1")) return title("蔚蓝档案国际服 岚过天晴 活动攻略整理【10/13~10/27】");
			if (url.includes("/v1/content/detail/2")) throw new Error("卡池标题不应再被请求（回退守卫）");
			if (url.includes("/v1/content/detail/3")) return title("日服当期活动：我们是神秘学研究会！【10/07~10/21】");
			if (url.includes("/v1/content/detail/4")) return title("日服当期卡池：我们是神秘学研究会！【10月7日 ~ 10月21日】");
			if (url.includes("/v1/content/detail/609133")) return detail609133;
			if (url.startsWith("https://api-cdn.gamekee.com/")) {
				if (failCdn) throw new Error(failCdn === "timeout" ? "proxy-timeout" : "proxy-http-404");
				return JSON.stringify({ content: JSON.stringify(blocks) });
			}
			throw new Error("unexpected-url:" + url);
		};
		const seen = [];
		T.setCoreEnv({
			transport: {
				async fetchRaw(u) { throw new Error("unexpected-direct:" + u); },
				async fetchViaProxy(u, opts) { seen.push({ u: String(u), referer: opts && opts.referer }); return route(String(u)); }
			}
		});
		const g = await T.GACHA_FETCHERS["ba-global"]();
		check("ba-global：卡池三字段全部来自 609133 单源（banner=招募类型 / roles / bannerDates + 源站日期原文）",
			!!g && g.banner === "特选招募" && g.roles === "旬(泳装)、妃姬(泳装)"
			&& g.bannerDates === "10-13 00:00 ~ 10-27 23:59" && g.bannerDatesRaw === "10月13日～10月27日",
			JSON.stringify(g));
		check("ba-global：活动侧仍是「国际服当期活动」标题（日粒度 ⇒ 00:00 ~ 23:59 + 标题日期原文）",
			!!g && g.event === "岚过天晴" && g.eventDates === "10-13 00:00 ~ 10-27 23:59"
			&& g.eventDatesRaw === "10/13~10/27", JSON.stringify(g && [g.event, g.eventDates, g.eventDatesRaw]));
		check("ba-global：整条抓取器 4 次请求（目录树 + 活动标题 + detail + CDN）",
			seen.length === 4, "requests=" + seen.length);
		check("ba-global：卡池侧恰好 2 次请求（detail 609133 + CDN），不再请求目录页叠加标题",
			seen.filter((x) => x.u.includes("/v1/content/detail/609133") || x.u.startsWith("https://api-cdn.gamekee.com/")).length === 2
			&& !seen.some((x) => x.u.includes("/v1/content/detail/2")),
			JSON.stringify(seen.map((x) => x.u)));
		const cdnReq = seen.find((x) => x.u.startsWith("https://api-cdn.gamekee.com/"));
		check("ba-global：CDN 那一跳的 Referer 是纯 origin（带路径/无 Referer → WAF 567）",
			!!cdnReq && cdnReq.referer === "https://www.gamekee.com/", JSON.stringify(cdnReq && cdnReq.referer));

		// 失败路径：CDN 打错（404）→ **必须失败**（抛错），不是"只有池名/未公布"的半成品
		seen.length = 0;
		failCdn = "404";
		let err = null;
		try { await T.GACHA_FETCHERS["ba-global"](); } catch (e) { err = String((e && e.message) || e); }
		check("ba-global：CDN 失败 → 该侧抛错（不产出半成品）",
			!!err && /^GameKee 内容接口失败（content CDN：proxy-http-404）$/.test(err), err);
		check("ba-global：失败文案能看出是 GameKee 内容接口失败（normErr 原样透出，不再压成「抓取异常」）",
			T.normErr(new Error(err || "")) === err, T.normErr(new Error(err || "")));

		// 宿主代理 15s 超时（proxy-timeout）被内容接口包装后仍算超时：文案保留 GameKee 环节、
		// token 归一成「超时」；调度层据此进瞬时类重试（回归见 cases-refresh ⑯⑤）。
		seen.length = 0;
		failCdn = "timeout";
		err = null;
		try { await T.GACHA_FETCHERS["ba-global"](); } catch (e) { err = String((e && e.message) || e); }
		check("ba-global：CDN 宿主代理超时 → 仍抛 GameKee 内容接口失败（保留失败环节）",
			!!err && err === "GameKee 内容接口失败（content CDN：proxy-timeout）", err);
		const wrappedNorm = T.normErr(new Error(err || ""));
		check("ba-global：包装后的 proxy-timeout 经 normErr 归一成「超时」（不再透出 proxy-timeout）",
			wrappedNorm === "GameKee 内容接口失败（content CDN：超时）", wrappedNorm);
		failCdn = "";

		// 日服兜底不加这两次请求（roles 保持空 = 改造前行为；仍是 3 次：目录树 + 卡池标题 + 活动标题）
		seen.length = 0;
		const jp = await T.GACHA_FETCHERS["ba-jp-gamekee"]();
		check("ba-jp（GameKee 兜底）不受影响：仍 3 次请求、roles 为空",
			seen.length === 3 && jp && jp.roles === "" && jp.banner.includes("神秘学研究会"), "requests=" + seen.length + " roles=" + JSON.stringify(jp && jp.roles));
	}

	// ── ② 国服公告时间块：三种公告形态 ───────────────────────────────────────
	{
		// 形态 A：09-24 维护更新说明 —— ① 老逻辑，必须逐字不变（回归基线）
		const a = await fetchBaCnAt("ba-cn-list-0924", "2026-09-26T12:00:00+08:00");
		check("ba-cn/0924：① 老逻辑不变（限时限定招募 + 莲见/圣娅 + 09-24~10-08）",
			!!a.data && a.data.banner === "限时限定招募" && a.data.roles === "莲见(泳装)、圣娅(泳装)"
			&& a.data.bannerDates === "09-24 14:00 ~ 10-08 13:59", JSON.stringify(a.data));
		// ⚠️ 2026-11-26：活动**结束时间**不再用"维护日 +28 天"估算，改用活动帖里真实的
		//   「活动持续时间：09月24日 维护结束后 ~ 10月08日 13:59」（本夹具的 1962 那篇就在列表里）。
		//   旧期望 10-22 是 +28 估算出来的（错 14 天）。
		check("ba-cn/0924：活动名 + **真实档期**（活动帖 1962 的「活动持续时间」）09-24 14:00 ~ 10-08 13:59",
			!!a.data && a.data.event === "夏日天空的约定" && a.data.eventDates === "09-24 14:00 ~ 10-08 13:59", JSON.stringify(a.data && [a.data.event, a.data.eventDates]));

		// 形态 B：10-15 维护更新说明（正文没有招募句式 ⇒ ① 返回 null）→ ② 时间块接住
		//   同时证明"零额外请求"：列表 content 就是全文，② 不再为任何一条拉详情。
		const b = await fetchBaCnAt("ba-cn-list-1015", "2026-10-16T20:00:00+08:00");
		check("ba-cn/1015：① 解析不出时由 ② 预告时间块接住（乐队 3 池合并）",
			!!b.data && b.data.banner === "限时招募" && b.data.roles === "夏(乐队)、和纱(乐队)、好美(乐队)"
			&& b.data.bannerDates === "10-08 14:00 ~ 10-22 13:59", JSON.stringify(b.data));
		// ⚠️ 这份夹具是**裁剪子集**（只留了 aLIVE 一篇活动，10-08 同期其它活动被删）：
		// 这条只能证明"路径能取到覆盖当前的那一条"，**口径**（多篇同时覆盖时选谁）由下面
		// 完整 30 条夹具那一节负责 —— 否则"取列表第一篇"的实现也能在这条上假绿。
		check("ba-cn/1015：裁剪夹具里覆盖当前的活动只有 1 篇 → 外显即它（**口径**见完整夹具那节）",
			!!b.data && b.data.event === "限时活动：-ive aLIVE!" && b.data.eventDates === "10-08 14:00 ~ 10-22 13:59", JSON.stringify(b.data && b.data.event));
		check("ba-cn/1015：只有 1 条覆盖当前的活动 → 不设 eventHover（交回 UI 默认两行式）",
			!!b.data && !("eventHover" in b.data), JSON.stringify(b.data && b.data.eventHover));
		check("ba-cn/1015：零额外请求（只打列表接口 1 次，不为条目拉详情）", b.calls.length === 1, "requests=" + b.calls.length);

		// 形态 C：只有【预告】（列表里根本没有维护更新说明）→ 证明 ② 不依赖 ①
		const c = await fetchBaCnAt("ba-cn-preview-1008", "2026-10-21T03:00:00+08:00");
		check("ba-cn/preview：列表里没有维护公告时，② 预告时间块独立可用",
			!!c.data && c.data.roles === "夏(乐队)、和纱(乐队)、好美(乐队)"
			&& c.data.bannerDates === "10-08 14:00 ~ 10-22 13:59" && c.data.event === "限时活动：-ive aLIVE!", JSON.stringify(c.data));

		// 未开始/已结束：乐队池 10-22 13:59 结束；过了这个点、又没有别的覆盖当前的预告
		//   → 必须 nomatch（不能把已结束的档期继续显示）
		const d = await fetchBaCnAt("ba-cn-preview-1008", "2026-10-25T12:00:00+08:00");
		check("ba-cn/preview：档期已结束后 → nomatch（不显示过期档期）", d.data === null, JSON.stringify(d.data));
		// 未开始：乐队池 10-08 14:00 开始；之前同样 nomatch
		const e = await fetchBaCnAt("ba-cn-preview-1008", "2026-10-08T10:00:00+08:00");
		check("ba-cn/preview：档期尚未开始 → nomatch", e.data === null, JSON.stringify(e.data));

		// 优先级：① 能给出结果时，② 不参与（同一份 0924 列表在 10-21 已无 ① 覆盖 → ②/③ 也无覆盖）
		const f = await fetchBaCnAt("ba-cn-list-0924", "2026-10-21T03:00:00+08:00");
		check("ba-cn/0924：过了 ① 的窗口且无覆盖当前的活跃块 → nomatch（不残留上一期）", f.data === null, JSON.stringify(f.data));
	}

	// ── ②c 2026-11-26 用户报「ba-cn 的卡池不全」：一期多档位池必须全部合并 ─────────
	// 现场（真夹具 `ba-cn-list-1112` = 11月12日维护更新说明，正文未改、rows 裁到这一条）：
	//   限时招募【夏霭隐阳炎】美咲（泳装）
	//   限定复刻【春阴映白浪】纱织（泳装）／限定复刻【片雨让白昼】日和（泳装）
	//   复刻【夏空渺渺】白子（泳装）／复刻【夏日炎炎】野宫（泳装）
	// 旧实现：外显取 rank 最优的「限时招募」，roles 只并**同类**池 ⇒ 只剩「美咲(泳装)」，另外 4 池消失。
	{
		const NOW_1112 = "2026-11-20T12:00:00+08:00";      // 11-12 维护后、11-26 13:59 前
		const r = await fetchBaCnAt("ba-cn-list-1112", NOW_1112);
		check("ba-cn/1112：外显仍是卡池类型「限时招募」（2026-09-30 口径不变）",
			!!r.data && r.data.banner === "限时招募", JSON.stringify(r.data && r.data.banner));
		check("ba-cn/1112：roles 合并**当期全部 5 个角色池**（含限定复刻/复刻，不再只并同类）",
			!!r.data && r.data.roles === "美咲(泳装)、纱织(泳装)、日和(泳装)、白子(泳装)、野宫(泳装)",
			JSON.stringify(r.data && r.data.roles));
		check("ba-cn/1112：档期仍按维护日 +14 天（11-12 14:00 ~ 11-26 13:59）",
			!!r.data && r.data.bannerDates === "11-12 14:00 ~ 11-26 13:59", JSON.stringify(r.data && r.data.bannerDates));
		// 活动侧（2026-11-26 用户要求一起改）：
		//   · 「更新限时**复刻**活动【Sheside Outside】」现在也算当期活动（旧正则只认「更新限时活动」）
		//   · 结束时间取活动帖 2009 的真实「活动持续时间：11月12日 维护结束后 ~ 11月26日 13:59」
		//     （旧实现是维护日 +28 天 = 12-10，错 14 天）
		check("ba-cn/1112：复刻活动也计入当期活动名（Sheside Outside）",
			!!r.data && r.data.event === "Sheside Outside", JSON.stringify(r.data && r.data.event));
		check("ba-cn/1112：活动档期取活动帖真实窗口（11-12 14:00 ~ 11-26 13:59），不是 +28 天的 12-10",
			!!r.data && r.data.eventDates === "11-12 14:00 ~ 11-26 13:59", JSON.stringify(r.data && r.data.eventDates));
		check("ba-cn/1112：gacha[] 的 roles 数组同样是 5 个成员（数组与外显同源）",
			!!r.data && Array.isArray(r.data.gacha) && r.data.gacha.length === 1
			&& JSON.stringify(r.data.gacha[0].roles) === JSON.stringify(["美咲(泳装)", "纱织(泳装)", "日和(泳装)", "白子(泳装)", "野宫(泳装)"]),
			JSON.stringify(r.data && r.data.gacha && r.data.gacha[0] && r.data.gacha[0].roles));
		// 反向：`招募活动`（100次免费招募 / 3★必得招募 …）**不是**卡池，不许混进 roles
		//   11-12 这篇里没有招募活动行 ⇒ 用 0924 那篇（上面已钉 roles=莲见/圣娅）做反证：
		//   它正文有 4 条「更新限时招募活动【…】」，roles 里一个都没混进来。
		const a0924 = await fetchBaCnAt("ba-cn-list-0924", "2026-09-26T12:00:00+08:00");
		check("ba-cn/0924 反向：正文 4 条「招募活动」不进 roles（仍然只有 2 个限定池成员）",
			!!a0924.data && a0924.data.roles === "莲见(泳装)、圣娅(泳装)", JSON.stringify(a0924.data && a0924.data.roles));
	}

	// ── ②d 2026-11-26 那期（真夹具 ba-cn-list-1126）：4 池 + 真实活动窗口 ───────────
	// 公告（id=2026）里的 4 个角色池：限时招募【Amiable,Advisor, Analytica!】美代 /
	//   限时招募【Collect, Convey, Conclude★★★】冬 / 限时复刻【银装素裹，一樽星月】时雨 /
	//   限时复刻【这里是RABBIT 4，凭指尖完成证明】美游；
	// 活动「为谁而存的艺术~赝品与美学的归宿~」的档期在活动帖 2025 里：
	//   「活动持续时间：11月26日 维护结束后 ~ 12月17日 13:59」（+28 估算会给 12-24，错 7 天）。
	{
		const r2 = await fetchBaCnAt("ba-cn-list-1126", "2026-11-27T12:00:00+08:00");
		check("ba-cn/1126：roles 合并 4 个池（美代/冬/时雨/美游，含复刻池）",
			!!r2.data && r2.data.roles === "美代、冬、时雨、美游", JSON.stringify(r2.data && r2.data.roles));
		check("ba-cn/1126：卡池档期 = 维护日 +14 天（11-26 14:00 ~ 12-10 13:59）",
			!!r2.data && r2.data.bannerDates === "11-26 14:00 ~ 12-10 13:59", JSON.stringify(r2.data && r2.data.bannerDates));
		check("ba-cn/1126：活动名与真实档期（11-26 14:00 ~ 12-17 13:59，不是 +28 的 12-24）",
			!!r2.data && r2.data.event === "为谁而存的艺术~赝品与美学的归宿~"
			&& r2.data.eventDates === "11-26 14:00 ~ 12-17 13:59",
			JSON.stringify(r2.data && [r2.data.event, r2.data.eventDates]));
		// 反向：活动帖里的「商店和奖励兑换开放时间：… ~ 12月24日 13:59」**不能**被当成活动档期
		//   （那行在同一个「■ 活动时间」块里，只有「活动持续时间」行才是活动本身）
		const actText = T.baCnNoticeText(JSON.parse(fx("ba-cn-list-1126/response.txt")).data.rows.find((x) => x.id === 2025).content);
		check("ba-cn/1126 反向：活动帖里同时有 12-24 的「商店兑换」行，但取的必须是 12-17 的「活动持续时间」行",
			/商店和奖励兑换开放时间[：:][^\n]*12月24日 13:59/.test(actText)
			&& !!r2.data && r2.data.eventDates.endsWith("12-17 13:59"),
			JSON.stringify(actText.match(/活动持续时间[：:][^\n]*/g)));
	}

	// ── ②b 临时维护公告必须跳过（2026-11-09 用户报「新卡池未公布」）───────────────
	//
	// 现场（真夹具 `ba-cn-list-1030`，2026-11-09 13:52 +08 真抓后按真实结构裁剪）：
	//   列表顺序 = 1996「10月30日**临时**维护更新说明」 → 1995「10月29日维护更新说明」。
	//   两篇的"首行维护时间 + 14 天"都覆盖 now（11-09）：临时 = 10-30~11-13，正式 = 10-29~11-12。
	//   老代码在**第一篇覆盖 now 的就 break** → 停在临时公告上，而它正文 0 条招募/活动
	//   → ① 解析出空 → 面板整列「新卡池未公布」。实际当期有「艾利」「庚」两池（10-29 ~ 11-12）。
	{
		const NOW_TEMP = "2026-11-09T13:39:00+08:00";
		const t = await fetchBaCnAt("ba-cn-list-1030", NOW_TEMP);
		// 逐字断言：卡池类型 + **两个池的成员都在** + 档期（+14 天口径）；活动同理
		check("ba-cn/1030：跳过 10-30 临时维护公告，取到 10-29 那期（限时招募 + 艾利/庚 两池）",
			!!t.data && t.data.banner === "限时招募"
			&& t.data.roles === "艾利、庚"
			&& t.data.bannerDates === "10-29 14:00 ~ 11-12 13:59", JSON.stringify(t.data));
		check("ba-cn/1030：活动也取 10-29 那期（我等乃神秘学研究会 / 10-29~11-26）",
			!!t.data && t.data.event === "我等乃神秘学研究会！~学院之谜与古老咒文~"
			&& t.data.eventDates === "10-29 14:00 ~ 11-26 13:59", JSON.stringify(t.data && [t.data.event, t.data.eventDates]));
		// 绝对时刻（手算，不靠 sourceInstant 自证）：10-29 14:00 +08 / 11-12 13:59 +08
		check("ba-cn/1030：档期绝对时刻 = 10-29 14:00+08 ~ 11-12 13:59+08",
			!!t.data && t.data.gacha[0].startTs === 1793253600000 && t.data.gacha[0].endTs === 1794463140000,
			JSON.stringify(t.data && [t.data.gacha[0].startTs, t.data.gacha[0].endTs]));
		check("ba-cn/1030：gacha[] 一条里 roles 恰好是两池成员（艾利、庚）",
			!!t.data && JSON.stringify(t.data.gacha[0].roles) === JSON.stringify(["艾利", "庚"])
			&& t.data.gacha[0].show === "艾利、庚", JSON.stringify(t.data && t.data.gacha[0]));
		check("ba-cn/1030：零额外请求（列表 content 已是全文，跳临时公告不触发详情请求）",
			t.calls.length === 1, "requests=" + t.calls.length);

		// 夹具自身钉住"这就是老代码会踩的现场"：临时公告排在正式公告**之前**，
		// 且它正文里**一条招募行都没有**（0 条 → 停在它上面必然解析出空）。
		const rows = JSON.parse(fx("ba-cn-list-1030/response.txt")).data.rows;
		const iTemp = rows.findIndex((r) => /临时/.test(r.title));
		const iReal = rows.findIndex((r) => r.id === 1995);
		const tempText = T.baCnNoticeText(rows[iTemp] && rows[iTemp].content);
		check("ba-cn/1030 夹具：临时公告排在 10-29 正式公告之前（老代码的 break 点）",
			iTemp === 0 && iReal === 1, JSON.stringify(rows.map((r) => r.id + ":" + r.title)));
		check("ba-cn/1030 夹具：临时公告正文 0 条招募/活动（停在这里必空）",
			!/更新限时.*招募/.test(tempText) && !/更新限时活动/.test(tempText),
			tempText.split("\n").filter((l) => /招募|活动/.test(l)).slice(0, 3).join(" | "));

		// 判定以标题为主：「临时」可以长在标题任意位置（临时维护 / 【临时】维护更新说明）
		const variants = ["10月30日【临时】维护更新说明", "10月30日临时维护", "临时维护更新说明"];
		for (const title of variants) {
			const body = JSON.parse(fx("ba-cn-list-1030/response.txt"));
			body.data.rows[0].title = title;
			const v = await fetchBaCnBody(JSON.stringify(body), NOW_TEMP);
			check(`ba-cn/1030：标题含「临时」（${title}）同样跳过 → 仍取 10-29 那期`,
				!!v.data && v.data.roles === "艾利、庚" && v.data.bannerDates === "10-29 14:00 ~ 11-12 13:59",
				JSON.stringify(v.data && [v.data.roles, v.data.bannerDates]));
		}
		// 标题漏写「临时」时，正文兜底（前三行有「临时维护」）—— 同一份真实正文，只改标题
		{
			const body = JSON.parse(fx("ba-cn-list-1030/response.txt"));
			body.data.rows[0].title = "10月30日维护更新说明";
			const v = await fetchBaCnBody(JSON.stringify(body), NOW_TEMP);
			check("ba-cn/1030：标题漏写「临时」→ 正文兜底（前三行含「临时维护」）仍跳过",
				!!v.data && v.data.roles === "艾利、庚", JSON.stringify(v.data && v.data.roles));
		}
		// 反向：把正式公告也改成"临时"字样 → 两篇都被跳过 ⇒ 仍按现状返回 null（「未公布」）
		//   （证明跳过是"不产出"，不是"硬凑一篇"）
		{
			const body = JSON.parse(fx("ba-cn-list-1030/response.txt"));
			body.data.rows[1].title = "10月29日临时维护更新说明";
			const v = await fetchBaCnBody(JSON.stringify(body), NOW_TEMP);
			check("ba-cn/1030：覆盖 now 的公告全被跳过 ⇒ null（未公布，不硬凑）", v.data === null, JSON.stringify(v.data));
		}
	}

	// ── ③ 通用块解析器：写法归一化 / 严格性（合成文本，逐条钉住）─────────────
	{
		const nowYear = 2026;
		const w = (s) => T.baCnWindowIn(s, nowYear, TZ_CN);
		const norm = w("· 活动持续时间：10月08日 14:00 ~ 10月22日 13:59");
		check("块解析：标准写法 `10月08日 14:00 ~ 10月22日 13:59`",
			!!norm && T.fmtMdHm(norm.startTs, TZ_CN) === "10-08 14:00" && T.fmtMdHm(norm.endTs, TZ_CN) === "10-22 13:59",
			norm && T.fmtWindow(norm.startTs, norm.endTs, TZ_CN));
		const variant = w("10月 8日 14：00 ～ 10月 22日 13：59");
		check("块解析：全角冒号 + `～` + `月 日` 空格 与标准写法一致",
			!!variant && !!norm && variant.startTs === norm.startTs && variant.endTs === norm.endTs);
		const singleHour = w("10月08日 9:00 ~ 10月22日 3:59");
		check("块解析：`H:MM`（单数字小时）可解析",
			!!singleHour && T.fmtMdHm(singleHour.startTs, TZ_CN) === "10-08 09:00" && T.fmtMdHm(singleHour.endTs, TZ_CN) === "10-22 03:59");
		const clockOnly = w("10月15日 14:00 ~ 18:00（预计）");
		check("块解析：右侧只写钟点（同左侧日期）",
			!!clockOnly && T.fmtMdHm(clockOnly.endTs, TZ_CN) === "10-15 18:00");
		const cross = w("12月30日 10:00 ~ 01月05日 10:00");
		check("块解析：跨年（右侧月份小于左侧 → 次年）",
			!!cross && new Date(cross.endTs).getFullYear() === nowYear + 1, cross && new Date(cross.endTs).toISOString());
		const withYear = w("2026年10月08日 14:00 ~ 2026年10月22日 13:59");
		check("块解析：带年份写法与无年份写法同一时刻",
			!!withYear && !!norm && withYear.startTs === norm.startTs && withYear.endTs === norm.endTs);
		check("块解析：左端是「维护结束后」（无钟点）→ 一律不解析（宁缺勿错）",
			w("09月24日 维护结束后 ~ 10月01日 13:59") === null);
		check("块解析：右端缺失/不成区间 → 不解析", w("10月22日 13:59前") === null);
		// 标签分类：只有 招募/活动 的时间块参与档期判定
		const text = [
			"■ 维护时间", "10月15日 14:00 ~ 18:00", "■ 招募时间", "10月08日 14:00 ~ 10月22日 13:59",
			"■ 活动时间", "· 活动持续时间：10月08日 14:00 ~ 10月22日 13:59", "· 商店兑换时间：10月08日 14:00 ~ 10月29日 13:59"
		].join("\n");
		const blocks = T.baCnTimeBlocks(text, nowYear, TZ_CN);
		check("块解析：标签分类——维护时间不参与、招募/活动各有条目",
			blocks.length === 2 && blocks.filter((x) => x.tag === "招募").length === 1 && blocks.filter((x) => x.tag === "活动").length === 1,
			JSON.stringify(blocks.map((x) => x.tag + ":" + T.fmtMdHm(x.startTs, TZ_CN))));
		// 辅助窗口必须被排除：商店兑换时间比活动晚一周结束，若混进来会显示"错的档期"
		const act = blocks.filter((x) => x.tag === "活动")[0];
		check("块解析：排除「商店兑换时间」等等辅助窗口，活动档期取「活动持续时间」",
			!!act && T.fmtMdHm(act.endTs, TZ_CN) === "10-22 13:59", act && T.fmtWindow(act.startTs, act.endTs, TZ_CN));
	}

	// ── ④ 活动名不许按标点截断（2026-10-21 用户报「ba-cn 活动名称不完整」）────────────
	// 现场：`baCnEventInfoFromNotice` 原来用 `title.match(/[:：]\s*(.+)$/)` —— 把**第一个冒号之前**
	// 整段丢掉。冒号前是纯类别词（限时活动/限时招募）时正好；是**玩法名**时就是残缺：
	//   【预告】综合战术测试：护卫 • 特殊装甲 → 旧「护卫 • 特殊装甲」
	//   【预告】总力战：猫鬼黑影 • 街区战     → 旧「猫鬼黑影 • 街区战」
	//   【预告】大决战：比纳 • 街区战         → 旧「比纳 • 街区战」
	//   【预告】无限制决战：提翡瑞 • 重装甲   → 旧「提翡瑞 • 重装甲」
	// 标题**没有冒号**时 `fromTitle` 取不到 → 空串（面板落成 "—"）：
	//   【预告】掉落量3倍活动即将开启！/【预告】家具互动即将更新/【预告】区域29更新/【预告】限时签到活动
	// 夹具 `ba-cn-live-1021` = 2026-10-21 03:45 真实抓的 30 条，上面四种形态全在里面。
	{
		const live = JSON.parse(fx("ba-cn-live-1021/response.txt")).data.rows;
		const titleOf = (id) => (live.find((r) => r.id === id) || {}).title;
		const nameOf = (id) => T.baCnEventName(titleOf(id));

		// ① 当期这条：冒号前是纯类别词「限时活动」→ 与仓库既有口径一致，只留活动名（**这次不改坏**）
		check("活动名：当期 1974 为「限时活动：-ive aLIVE!」（用户指定：连类别一起显示）",
			titleOf(1974) === "【预告】限时活动：-ive aLIVE!" && nameOf(1974) === "限时活动：-ive aLIVE!",
			JSON.stringify([titleOf(1974), nameOf(1974)]));
		check("活动名：同类 1983 / 1968 / 1962 同样连类别一起显示（限时活动：Say-Bing! / 沙勒总决算 / 夏日天空的约定）",
			nameOf(1983) === "限时活动：Say-Bing!" && nameOf(1968) === "限时活动：沙勒总决算" && nameOf(1962) === "限时活动：夏日天空的约定",
			JSON.stringify([nameOf(1983), nameOf(1968), nameOf(1962)]));

		// ② 玩法前缀：必须**保留**（这是"不完整"的实际现场）
		const modeCases = [
			[1977, "综合战术测试：护卫 • 特殊装甲"],
			[1970, "总力战：猫鬼黑影 • 街区战"],
			[1969, "大决战：比纳 • 街区战"],
			[1967, "无限制决战：提翡瑞 • 重装甲"]
		];
		for (const [id, want] of modeCases) {
			check(`活动名：${id} 保留玩法前缀 → ${want}`, nameOf(id) === want, JSON.stringify(nameOf(id)));
		}

		// ③ 标题没有冒号 → 不许是空名（旧实现 fromTitle 为空串）
		const bareCases = [
			[1975, "掉落量3倍活动即将开启！"],
			[1964, "掉落量3倍活动即将开启！"],
			[1966, "家具互动即将更新"],
			[1965, "区域29更新"],
			[1955, "限时签到活动"],
			[1956, "100次免费招募"]
		];
		for (const [id, want] of bareCases) {
			check(`活动名：${id} 无冒号标题 → 完整标题（非空）`, nameOf(id) === want, JSON.stringify(nameOf(id)));
		}

		// ④ 正文优先：只在**明确是活动名**的位置取（`活动名：X` / `…活动【X】`），不抓整段
		check("活动名：正文 `活动名：沙勒总决算` → 取正文名（优先于标题）",
			T.baCnEventNameFromNotice("【预告】限时活动：某某", "欢迎连接【什亭之箱】，老师。\n活动名：沙勒总决算\n■ 活动时间") === "沙勒总决算",
			JSON.stringify(T.baCnEventNameFromNotice("【预告】限时活动：某某", "老师。\n活动名：沙勒总决算\n■ 活动时间")));
		check("活动名：正文 `更新限时活动【沙勒总决算】` → 取括号里的名字",
			T.baCnEventNameFromNotice("【预告】限时活动：某某", "以下是更新内容：\n1、更新限时活动【沙勒总决算】\n■ 活动时间") === "沙勒总决算",
			JSON.stringify(T.baCnEventNameFromNotice("【预告】限时活动：某某", "以下是更新内容：\n1、更新限时活动【沙勒总决算】\n■ 活动时间")));
		check("活动名：正文深处（>6 行）的「活动【…】」不当作名字（不抓成整段）",
			T.baCnEventNameFromNotice("【预告】限时活动：某活动", ["a", "b", "c", "d", "e", "f", "g", "h【活动时间】", "活动【不是名字】"].join("\n")) === "限时活动：某活动",
			JSON.stringify(T.baCnEventNameFromNotice("【预告】限时活动：某活动", ["a", "b", "c", "d", "e", "f", "g", "h", "活动【不是名字】"].join("\n"))));

		// ⑤ 端到端：只喂 1977 那一篇真实行（10-22 14:00 ~ 10-29 03:59），活动名必须是完整的
		const only = live.filter((r) => r.id === 1977);
		const e2e = T.baCnFromNoticeBlocks(only, { now: Date.parse("2026-10-25T12:00:00+08:00"), nowYear: 2026, tz: TZ_CN, previewOnly: true });
		check("活动名：端到端（1977 单篇，10-25）= 综合战术测试：护卫 • 特殊装甲",
			!!e2e && e2e.event === "综合战术测试：护卫 • 特殊装甲" && e2e.eventDates === "10-22 14:00 ~ 10-29 03:59",
			JSON.stringify(e2e));
		// ⑥ 端到端：完整 30 条 @ 2026-10-21 03:40（= 报 bug 的时刻），当期活动名与档期都要对
		const now0 = await fetchBaCnAt("ba-cn-live-1021", "2026-10-21T03:40:00+08:00");
		check("活动名：完整 30 条 @10-21 → 当期 = 限时活动：-ive aLIVE!（10-08 14:00 ~ 10-22 13:59）",
			!!now0.data && now0.data.event === "限时活动：-ive aLIVE!" && now0.data.eventDates === "10-08 14:00 ~ 10-22 13:59",
			JSON.stringify(now0.data));
		check("活动名：完整 30 条 @10-21 → 只打列表 1 次（不因改名多请求）", now0.calls.length === 1, "requests=" + now0.calls.length);
	}

	// ── ②③ 口径：外显选谁 + 悬停里有谁（**完整 30 条真实夹具**）────────────────────────
	// 覆盖当前的**有 4 条**（2026-10-21 03:40 真值）：
	//   1974 限时活动：-ive aLIVE!       10-08 14:00 ~ 10-22 13:59  ← 剧情正篇
	//   1968 限时活动：沙勒总决算       10-08 04:00 ~ 10-22 13:59  ← AP→道具→商店的伴随活动
	//   1967 无限制决战：提翡瑞 • 重装甲 10-09 14:00 ~ 10-29 03:59
	//   1964 掉落量3倍活动即将开启！     10-15 04:00 ~ 10-23 03:59
	// 招募类（1973/1972/1971 乐队 3 池）**只算卡池侧**，不许出现在活动悬停里。
	{
		const NOW_ISO = "2026-10-21T03:40:00+08:00";
		const full = await fetchBaCnAt("ba-cn-live-1021", NOW_ISO);
		const d = full.data || {};
		const hover = typeof d.eventHover === "string" ? d.eventHover : "";
		const lines = hover ? hover.split("\n") : [];
		check("ba-cn/live：@2026-10-21 外显 = 限时活动：-ive aLIVE!（同期的总决算/提翡瑞/掉落量3倍也覆盖当前）",
			d.event === "限时活动：-ive aLIVE!" && d.eventDates === "10-08 14:00 ~ 10-22 13:59",
			JSON.stringify([d.event, d.eventDates]));
		check("ba-cn/live：悬停里**同时**有「沙勒总决算」「提翡瑞」「掉落量3倍」（同期其余活动不再消失）",
			/沙勒总决算/.test(hover) && /提翡瑞/.test(hover) && /掉落量3倍/.test(hover), JSON.stringify(hover));
		check("ba-cn/live：悬停第一行 = 外显那条（仓库既有不变量：外显必须出现在悬停里）",
			lines[0] === "限时活动：-ive aLIVE!   10-08 14:00 ~ 10-22 13:59", JSON.stringify(lines[0]));
		check("ba-cn/live：悬停 = 覆盖当前的全部 4 条活动；招募池（乐队）**不进**活动悬停",
			lines.length === 4 && !/招募/.test(hover), "lines=" + lines.length + " hover=" + JSON.stringify(hover));
		assertHoverConvention("ba-cn/live 活动 eventHover", d.eventHover, { requireSet: true });
		check("ba-cn/live：只打列表接口 1 次（悬停不额外请求；content 已是全文）",
			full.calls.length === 1, "requests=" + full.calls.length);

		// ── ③ 反例夹具：把列表里 1968 / 1974 的**顺序对调** ──
		// 语义 = "运营先发总决算、后发 aLIVE"。旧实现 `events[0]` 在这种排序下会选中**沙勒总决算**；
		// 源级判断必须仍选 aLIVE。反例在内存里由真实 30 条派生（不改夹具文件，来源可复现）。
		const baseRows = JSON.parse(fx("ba-cn-live-1021/response.txt")).data.rows;
		const i68 = baseRows.findIndex((r) => r.id === 1968);
		const i74 = baseRows.findIndex((r) => r.id === 1974);
		const swapped = baseRows.slice();
		[swapped[i68], swapped[i74]] = [swapped[i74], swapped[i68]];
		const pos68 = swapped.findIndex((r) => r.id === 1968);
		const pos74 = swapped.findIndex((r) => r.id === 1974);
		check("反例夹具：1968/1974 已**真的**对调（总决算排到 aLIVE 前面，否则这条反例是假绿）",
			i68 >= 0 && i74 >= 0 && pos68 < pos74, `1968@${pos68} < 1974@${pos74}`);
		const counter = await fetchBaCnBody(JSON.stringify({ data: { rows: swapped } }), NOW_ISO);
		const cd = counter.data || {};
		// 独立复算「旧口径」（改造前的 `events[0]` = 列表顺序里第一条覆盖当前的活动）：
		// 必须复算出**总决算**，反例才真的能骗过旧实现 —— 否则"仍是 aLIVE"没有区分力。
		const nowTs = Date.parse(NOW_ISO);
		let oldPick = "";
		for (const r of swapped) {
			const text = T.baCnNoticeText(r.content);
			if (!text) continue;
			const b = T.baCnTimeBlocks(text, 2026, TZ_CN).find((x) => x.tag === "活动"
				&& x.endTs >= nowTs && (x.startTs == null || x.startTs <= nowTs));
			if (b) { oldPick = T.baCnEventNameFromNotice(r.title, text); break; }
		}
		check("反例夹具：按**旧口径**（列表第一篇覆盖当前）会选到总决算 → 反例有区分力",
			oldPick === "限时活动：沙勒总决算", JSON.stringify(oldPick));
		check("ba-cn/反例：先发总决算、后发 aLIVE → 外显**仍是** aLIVE（不再取决于发帖顺序）",
			cd.event === "限时活动：-ive aLIVE!", JSON.stringify(cd.event));
		check("ba-cn/反例：悬停第一行仍是 aLIVE，且总决算仍在悬停里",
			String(cd.eventHover || "").split("\n")[0] === "限时活动：-ive aLIVE!   10-08 14:00 ~ 10-22 13:59"
			&& /沙勒总决算/.test(cd.eventHover || ""), JSON.stringify(cd.eventHover));
		check("ba-cn/反例：只打列表接口 1 次", counter.calls.length === 1, "requests=" + counter.calls.length);
	}

	// ── ③ 源级主活动判断（纯函数单测：优先级 / 稳定性 / 容错逐条钉住，不依赖夹具）──────
	{
		const ev = (name, extra) => Object.assign({ name, startTs: 1000, endTs: 2000 }, extra || {});
		check("baCnPickPrimary：空 / 非数组 → null（不抛）",
			T.baCnPickPrimary([]) === null && T.baCnPickPrimary(null) === null
			&& T.baCnPickPrimary(undefined) === null && T.baCnPickPrimary("x") === null);
		check("baCnPickPrimary：① 正文剧情标志 > ② 限时活动（即便后者排前面）",
			T.baCnPickPrimary([ev("限时活动：A"), ev("总力战：B", { story: true })])?.name === "总力战：B");
		check("baCnPickPrimary：② 限时活动（不含总决算） > ③ 玩法/加成（总决算被降到 ③）",
			T.baCnPickPrimary([ev("无限制决战：X"), ev("限时活动：沙勒总决算"), ev("限时活动：-ive aLIVE!")])?.name === "限时活动：-ive aLIVE!");
		check("baCnPickPrimary：同级保持**列表顺序**（同档多条 → 第一条，刷新不跳变）",
			T.baCnPickPrimary([ev("限时活动：A"), ev("限时活动：B")])?.name === "限时活动：A");
		check("baCnPickPrimary：全部同级 → 兜底第一条（= 改造前 events[0]，不会变 null）",
			T.baCnPickPrimary([ev("掉落量3倍活动即将开启！"), ev("家具互动即将更新")])?.name === "掉落量3倍活动即将开启！");
		check("baCnPickPrimary：story 缺失时退回看正文 `text`（容错）",
			T.baCnPickPrimary([{ name: "x", text: "■ 活动故事关卡" }, ev("限时活动：Y")])?.name === "x");
		check("baCnPickPrimary：story=false 不误判成剧情（仍按名字分级）",
			T.baCnPickPrimary([ev("限时活动：沙勒总决算", { story: false }), ev("无限制决战：Z", { story: false })])?.name === "限时活动：沙勒总决算");
		let evilOk = true;
		try {
			// 字段 getter 抛异常：tierOf 内部兜住 → 当第三级，不影响其它候选
			const evil = { get name() { throw new Error("boom"); } };
			evilOk = T.baCnPickPrimary([evil, ev("限时活动：Y")])?.name === "限时活动：Y";
		} catch { evilOk = false; }
		check("baCnPickPrimary：字段 getter 抛异常也不外抛（当第三级）", evilOk);
	}

	// ── ② 长窗口活动：2026-11-11 起不再判「常驻」—— 与短窗口一样进当期候选与悬停 ──
	// 背景：`baCnWindowIn` 旧版把 >120 天的窗口判成"常驻/误解析"并 return null（靠 keepLongTerm 收下打标、
	// 只计 permanentCount）。用户 2026-11-11 拍板后阈值与标记一并删除：364 天的活动如实出现在
	// `events[]` 与悬停里，不再折算成「以及常驻活动 N 项」计数行。
	{
		const synth = [
			{ id: 9001, title: "【预告】限时活动：长期开放", content: "■ 活动时间<br>· 活动持续时间：01月01日 00:00 ~ 12月31日 23:59" },
			{ id: 9002, title: "【预告】限时活动：-ive aLIVE!", content: "■ 活动时间<br>· 活动持续时间：10月08日 14:00 ~ 10月22日 13:59" },
			{ id: 9003, title: "【预告】掉落量3倍活动即将开启！", content: "■ 活动时间<br>· 活动持续时间：10月15日 04:00 ~ 10月23日 03:59" }
		];
		const r = T.baCnFromNoticeBlocks(synth, { now: Date.parse("2026-10-21T03:00:00+08:00"), nowYear: 2026, tz: TZ_CN, previewOnly: true });
		const rl = (r && r.eventHover ? r.eventHover : "").split("\n");
		check("长窗口（364 天）不再被当常驻剔除 → 进入当期候选（同级按列表顺序取第一条）",
			!!r && r.event === "限时活动：长期开放", JSON.stringify(r && r.event));
		check("长窗口活动如实进悬停（3 行；不再折算成「以及常驻活动 N 项」计数行）",
			!!r && rl.length === 3
			&& rl[0] === "限时活动：长期开放   01-01 00:00 ~ 12-31 23:59"
			&& !rl.some((l) => /^以及常驻活动/.test(l)), JSON.stringify(r && r.eventHover));
	}

	// ── ⑤ 2026-11-11 两处当班 bug（国际服「当期攻略」/ 日服「募集未开始 ⇒ 回退上一期」）──────────
	// 真夹具全部 2026-11-11 抓：
	//   · `ba-gk-tree-1109`：GameKee 目录树只留「当期活动 | 当期卡池」子树 —— 国际服那条现在叫
	//     **「国际服当期攻略」**(728357)，旧匹配 `includes("活动")` 永不命中 ⇒ 活动名恒空；
	//   · `ba-gk-detail-728357`：它的标题 = `国际服 出航！万魔船 真琴议长的豪华避暑 活动攻略整理【11/10~11/24】`；
	//   · `ba-gk-blocks-1109`：609133 CDN 的「当期卡池」段真字节（11-10~11-17 那一组在期）；
	//   · `ba-jp-news-1111`：id 710/709/708/706/705/704 六条 —— 708（11-11 17:00 才开）、
	//     705（维护 10-28 11:00-19:00）、704（10-28 メンテ後 ~ 11-11 10:59，仍在期）。
	{
		const NOW_1111 = Date.parse("2026-11-11T00:53:00+08:00");
		const treeLive = fx("ba-gk-tree-1109/response.txt");
		const detail728357 = fx("ba-gk-detail-728357/response.txt");
		const blocks1109 = fx("ba-gk-blocks-1109/response.txt");
		const routeGk = (url, treeBody) => {
			if (url.includes("/v1/wiki/entry")) return treeBody;
			if (url.includes("/v1/content/detail/728357")) return detail728357;
			if (url.includes("/v1/content/detail/609133")) return fx("p3c-ba-gamekee-detail-609133/response.txt");
			if (url.startsWith("https://api-cdn.gamekee.com/")) return blocks1109;
			throw new Error("unexpected-url:" + url);
		};
		const runGk = async (treeBody) => {
			const seen = [];
			T.setCoreEnv({
				now: () => NOW_1111,
				transport: {
					async fetchRaw(u) { throw new Error("unexpected-direct:" + u); },
					async fetchViaProxy(u, opts) { seen.push({ u: String(u), referer: opts && opts.referer }); return routeGk(String(u), treeBody); }
				}
			});
			const g = await T.GACHA_FETCHERS["ba-global"]();
			return { g, seen };
		};
		const { g, seen } = await runGk(treeLive);
		check("ba-global：活动条目叫「国际服当期攻略」(728357) 也能命中 ⇒ 活动名 = 出航！万魔船 真琴议长的豪华避暑",
			!!g && g.event === "出航！万魔船 真琴议长的豪华避暑", JSON.stringify(g && g.event));
		check("ba-global：活动档期 = 标题里的【11/10~11/24】⇒ 11-10 00:00 ~ 11-24 23:59（日期原文进 raw）",
			!!g && g.eventDates === "11-10 00:00 ~ 11-24 23:59" && g.eventDatesRaw === "11/10~11/24",
			JSON.stringify(g && [g.eventDates, g.eventDatesRaw]));
		check("ba-global：卡池侧用同期真夹具（11-10~11-17 那组）不受影响（日粒度 ⇒ 23:59 + 日期原文）",
			!!g && g.roles === "真琴(泳装)、皐月(泳装)" && g.bannerDates === "11-10 00:00 ~ 11-17 23:59"
			&& g.bannerDatesRaw === "11月10日～11月17日",
			JSON.stringify(g && [g.roles, g.bannerDates, g.bannerDatesRaw]));
		check("ba-global：请求 4 次（目录树 + 活动标题 + 609133 detail + CDN）",
			seen.length === 4, "requests=" + seen.length);

		// 反向证明：把「国际服当期攻略」改名成不含 活动/攻略 的「国际服当期卡池评测」⇒ 活动名空
		// （证明活动名确实来自那条 攻略；卡池侧照旧有数据）
		const renamed = JSON.parse(treeLive);
		const childNodes = renamed.data.entry_list[0].child;
		const hitNode = childNodes.find((c) => c.content_id === 728357);
		hitNode.name = "国际服当期卡池评测";
		const { g: gRenamed } = await runGk(JSON.stringify(renamed));
		check("反证：「攻略」改名后不含 活动/攻略 ⇒ 活动名空串（不是靠猜/靠缓存留下旧名）",
			!!gRenamed && gRenamed.event === "" && gRenamed.roles === "真琴(泳装)、皐月(泳装)",
			JSON.stringify(gRenamed && [gRenamed.event, gRenamed.roles]));

		// ── 日服卡池：最新募集 708 还没开始 ⇒ 回退到仍覆盖 now 的 704 ──
		const newsUrl = "https://api-web.bluearchive.jp/api/news/list?pageIndex=1&pageNum=30";
		const newsRaw = fx("ba-jp-news-1111/response.txt");
		const runJp = async (now, body) => {
			T.setCoreEnv({
				now: () => now,
				transport: {
					async fetchRaw(u) { throw new Error("unexpected-direct:" + u); },
					async fetchViaProxy(u) { if (String(u) !== newsUrl) throw new Error("unexpected-url:" + u); return body; }
				}
			});
			const s = T.SOURCES.find((x) => x.id === "ba-jp");
			return T.GACHA_FETCHERS["ba-jp"](s.url, undefined, s.tz);
		};
		const jp = await runJp(NOW_1111, newsRaw);
		check("ba-jp：11-11 00:53（708 的 17:00 还没到）⇒ 回退到 704「無限の軌道は希望なりや！」",
			!!jp && jp.banner === "無限の軌道は希望なりや！", JSON.stringify(jp && jp.banner));
		check("ba-jp：角色 = ヒフミ(レーシング)、アズサ(レーシング)（704 的两口池）",
			!!jp && jp.roles === "ヒフミ(レーシング)、アズサ(レーシング)", JSON.stringify(jp && jp.roles));
		check("ba-jp：档期 = 「10-28 19:00 ~ 11-11 10:59」（起点锚到**上一期**维护 705 的结束 19:00，不是最新那次 17:00）",
			!!jp && jp.bannerDates === "10-28 19:00 ~ 11-11 10:59" && jp.bannerDatesRaw === "メンテナンス後 ~ 2026年11月11日(水) 10:59",
			JSON.stringify(jp && [jp.bannerDates, jp.bannerDatesRaw]));
		check("ba-jp：绝对时刻 = 10-28 19:00 JST（UTC 10:00）/ 11-11 10:59 JST（UTC 01:59）",
			!!jp && jp.startTs === Date.UTC(2026, 9, 28, 10, 0) && jp.endTs === Date.UTC(2026, 10, 11, 1, 59),
			JSON.stringify(jp && [jp.startTs, jp.endTs]));
		// 反向证明①：704 也已结束、708 还没开 ⇒ null（不拿过期/未开始顶）
		const jpLate = await runJp(Date.parse("2026-11-11T12:00:00+08:00"), newsRaw);
		check("反证：11-11 12:00（704 已结束、708 未开始）⇒ 卡池侧 null", jpLate === null, JSON.stringify(jpLate));
		// 反向证明②：删掉 704 ⇒ 只剩未开始的 708 ⇒ null（回退源确实就是 704）
		const noFallback = JSON.parse(newsRaw);
		noFallback.data.rows = noFallback.data.rows.filter((r) => r.id !== 704);
		const jpNo = await runJp(NOW_1111, JSON.stringify(noFallback));
		check("反证：删掉 704（回退的那一期）⇒ 只剩未开始的 708 ⇒ null", jpNo === null, JSON.stringify(jpNo));
	}

	// ── ⑥ 2026-11-26 活网审计 B ①：ba-jp 活动默认源切到**官方公告**（精到分钟、逐字）──────────
	// 现场（2026-11-26 实测）：活动外显「被操纵的艺术~象牙塔与不速之客~」`11-25 00:00 ~ 12-09 00:00`
	//   —— 旧默认 GameKee 标题只写 `【11/25-12/09】`（日粒度）。官方公告 718 原文：
	//   `▼開催期間 2026年11月25日(水) メンテナンス後 ~ 2026年12月9日(水) 10:59`；
	//   维护公告 717 `メンテナンスのお知らせ（11/25 11:00 - 19:00予定）` ⇒ 起点 19:00（维护结束）。
	// 夹具 `ba-jp-news-1126` = 2026-11-26 真抓（rows 只裁到 718/717/716，正文逐字未改；已登记 map.json）。
	{
		const NOW_1126 = Date.parse("2026-11-26T02:00:00+08:00");
		const JP_NEWS = "https://api-web.bluearchive.jp/api/news/list?pageIndex=1&pageNum=30";
		const map = JSON.parse(readFileSync(path.join(FIXTURES_DIR, "..", "map.json"), "utf8"));
		const jpSrc = T.SOURCES.find((x) => x.id === "ba-jp");
		check("ba-jp：活动默认源 = 官方公告（eventUrl = 新闻接口 / eventSource 逐字「官方公告（日文）」）",
			!!jpSrc && jpSrc.eventUrl === JP_NEWS && jpSrc.eventSource === "官方公告（日文）",
			JSON.stringify(jpSrc && [jpSrc.eventUrl, jpSrc.eventSource]));
		const jpAlt = ((jpSrc && jpSrc.eventAltSources) || []).find((a) => a.fetcher === "ba-jp-gamekee");
		check("ba-jp：GameKee 活动源仍在**备选**（设置页可切回；标识 ba-jp:gamekee 兼容旧配置 gk-jp:）",
			!!jpAlt && jpAlt.label === "GameKee 当期活动" && (jpAlt.url || jpAlt.id) === "ba-jp:gamekee"
			&& T.normalizeSourceId("gk-jp:") === "ba-jp:gamekee"
			&& typeof T.EVENT_FETCHERS["ba-jp"]["ba-jp-gamekee"] === "function",
			JSON.stringify(jpAlt));
		check("ba-jp：官方公告夹具已登记 test/map.json（新增夹具可溯源）",
			map[JP_NEWS] === "ba-jp-news-1126/response.txt", map[JP_NEWS]);

		const runJpEvent = async (now, body) => {
			T.setCoreEnv({
				now: () => now,
				transport: {
					async fetchRaw(u) { throw new Error("unexpected-direct:" + u); },
					// **只**挂官方新闻一条路由：默认抓取器若还转身去 GameKee，这里会抛 unexpected-url
					async fetchViaProxy(u) { if (String(u) !== JP_NEWS) throw new Error("unexpected-url:" + u); return body; }
				}
			});
			return T.EVENT_FETCHERS["ba-jp"].default(jpSrc.eventUrl, undefined, jpSrc.tz);
		};
		const jpEv = await runJpEvent(NOW_1126, fx("ba-jp-news-1126/response.txt"));
		check("ba-jp：默认活动抓取器**不走 GameKee**（只给官方新闻一条路由也能出数据）", !!jpEv, JSON.stringify(jpEv));
		check("ba-jp：活动名 = 官方原文「踊らされし芸術～象牙の塔と招かれざる客～」（逐字，含全角 ～）",
			!!jpEv && jpEv.event === "踊らされし芸術～象牙の塔と招かれざる客～", JSON.stringify(jpEv && jpEv.event));
		check("ba-jp：活动档期 = 11-25 19:00 ~ 12-09 10:59（起点锚维护结束 19:00，终点官方 10:59）",
			!!jpEv && jpEv.eventDates === "11-25 19:00 ~ 12-09 10:59", JSON.stringify(jpEv && jpEv.eventDates));
		check("ba-jp：活动 raw = 官方原文「メンテナンス後 ~ 2026年12月9日(水) 10:59」（不是字段缺失）",
			!!jpEv && jpEv.eventDatesRaw === "メンテナンス後 ~ 2026年12月9日(水) 10:59",
			JSON.stringify(jpEv && jpEv.eventDatesRaw));
		check("ba-jp：绝对时刻 = 11-25 19:00 JST（UTC 10:00）/ 12-09 10:59 JST（UTC 01:59）",
			!!jpEv && !!jpEv.events && !!jpEv.events[0]
			&& jpEv.events[0].startTs === Date.UTC(2026, 10, 25, 10, 0)
			&& jpEv.events[0].endTs === Date.UTC(2026, 11, 9, 1, 59),
			JSON.stringify(jpEv && jpEv.events && jpEv.events[0]));
		// 反向证明：删掉维护公告 717 ⇒「メンテナンス後」没有锚点 ⇒ null（不拿 00:00 顶替）
		const noMaint = JSON.parse(fx("ba-jp-news-1126/response.txt"));
		noMaint.data.rows = noMaint.data.rows.filter((r) => r.id !== 717);
		const jpEvNoAnchor = await runJpEvent(NOW_1126, JSON.stringify(noMaint));
		check("反证：删掉维护公告 717 ⇒ 起点无从锚定 ⇒ null（19:00 来自维护公告，不是 00:00 猜测）",
			jpEvNoAnchor === null, JSON.stringify(jpEvNoAnchor));
		// 反向证明：去掉【イベント】触发词 ⇒ 不是活动条目 ⇒ null
		const noTag = JSON.parse(fx("ba-jp-news-1126/response.txt"));
		const row718 = noTag.data.rows.find((r) => r.id === 718);
		row718.summary = String(row718.summary).replace(/【イベント】/, "お知らせ");
		row718.content = String(row718.content).replace(/【イベント】/, "お知らせ");
		const jpEvNoTag = await runJpEvent(NOW_1126, JSON.stringify(noTag));
		check("反证：去掉【イベント】标记 ⇒ null（活动名来自官方标题的触发词，不是整段正文）",
			jpEvNoTag === null, JSON.stringify(jpEvNoTag));
		// 卡池侧不动（审计确认卡池档期已正确）：同一份官方夹具的募集条目读数逐字不变
		const jpG = await (async () => {
			T.setCoreEnv({
				now: () => NOW_1126,
				transport: {
					async fetchRaw(u) { throw new Error("unexpected-direct:" + u); },
					async fetchViaProxy(u) { if (String(u) !== JP_NEWS) throw new Error("unexpected-url:" + u); return fx("ba-jp-news-1126/response.txt"); }
				}
			});
			return T.GACHA_FETCHERS["ba-jp"](jpSrc.url, undefined, jpSrc.tz);
		})();
		check("ba-jp：卡池侧不受本轮改动影响（猛き狩人の先導者 / 11-25 19:00 ~ 12-09 10:59）",
			!!jpG && jpG.banner === "猛き狩人の先導者" && jpG.bannerDates === "11-25 19:00 ~ 12-09 10:59",
			JSON.stringify(jpG && [jpG.banner, jpG.bannerDates]));
	}

	// ── ⑦ 2026-11-26 活网审计 B ②：ba-global 日粒度窗口统一 `00:00 ~ 23:59` + 补 `*DatesRaw` ──
	// 现场：卡池「特选招募」`11-24 00:00 ~ 12-08 00:00`、活动「恶灵松饼～奇迹的瞬间～活动复刻」同窗口，
	//   `rawEmpty: true`。源站只有日期（GameKee 卡池表 `11月24日 ～ 12月8日`、活动标题 `【11/24～12/08】`）。
	// 夹具全是 2026-11-26 真抓：`ba-global-gk-1126-tree` / `...-event-730634` / `...-detail-609133`
	//   / `...-cdn-609133`（前两条已登记 map.json；609133 两条 URL 共享映射里已有旧夹具 ⇒
	//   按仓库惯例用**显式 override**，不覆盖多人共写的 map.json）。
	{
		const NOW_1126 = Date.parse("2026-11-26T02:00:00+08:00");
		const map = JSON.parse(readFileSync(path.join(FIXTURES_DIR, "..", "map.json"), "utf8"));
		const TREE = "https://www.gamekee.com/v1/wiki/entry?id=15";
		const EV = "https://www.gamekee.com/v1/content/detail/730634";
		const DET = "https://www.gamekee.com/v1/content/detail/609133";
		check("ba-global：2026-11-26 真夹具已登记 test/map.json（目录树 / 活动标题）",
			map[TREE] === "ba-global-gk-1126-tree/response.txt" && map[EV] === "ba-global-gk-1126-event-730634/response.txt",
			JSON.stringify([map[TREE], map[EV]]));

		const det = JSON.parse(fx("ba-global-gk-1126-detail-609133/response.txt"));
		const cdn = String(det?.data?.content_cdn || "");
		const cdnUrl = cdn.startsWith("//") ? "https:" + cdn : cdn;
		const routes = [
			[TREE, fx("ba-global-gk-1126-tree/response.txt")],
			[EV, fx("ba-global-gk-1126-event-730634/response.txt")],
			[DET, fx("ba-global-gk-1126-detail-609133/response.txt")],
			[cdnUrl, fx("ba-global-gk-1126-cdn-609133/response.txt")]
		];
		const runGk = async (now, extra = []) => {
			T.setCoreEnv({
				now: () => now,
				transport: {
					async fetchRaw(u) { throw new Error("unexpected-direct:" + u); },
					async fetchViaProxy(u) {
						const s = String(u);
						const hit = routes.concat(extra).find((r) => s === r[0]);
						if (!hit) throw new Error("unexpected-url:" + s.slice(0, 100));
						return hit[1];
					}
				}
			});
			return T.GACHA_FETCHERS["ba-global"]();
		};
		const g = await runGk(NOW_1126);
		check("ba-global：卡池档期 11-24 00:00 ~ 12-08 23:59（只有日期 ⇒ 起点 00:00 / 终点 23:59）",
			!!g && g.bannerDates === "11-24 00:00 ~ 12-08 23:59", JSON.stringify(g && g.bannerDates));
		check("ba-global：bannerDatesRaw = 卡池表日期原文「11月24日 ～ 12月8日」（rawEmpty 不再是字段缺失）",
			!!g && g.bannerDatesRaw === "11月24日 ～ 12月8日", JSON.stringify(g && g.bannerDatesRaw));
		check("ba-global：活动档期 11-24 00:00 ~ 12-08 23:59 + eventDatesRaw = 标题日期原文「11/24～12/08」",
			!!g && g.eventDates === "11-24 00:00 ~ 12-08 23:59" && g.eventDatesRaw === "11/24～12/08",
			JSON.stringify(g && [g.eventDates, g.eventDatesRaw]));
		check("ba-global：活动名逐字 = 「恶灵松饼～奇迹的瞬间～活动复刻」（源站标题去掉攻略整理后缀与日期括号）",
			!!g && g.event === "恶灵松饼～奇迹的瞬间～活动复刻", JSON.stringify(g && g.event));
		check("ba-global：数组主条 raw 也用源站日期原文（卡池 / 活动两侧），不再是空串",
			!!g && (g.gacha || []).length === 1 && (g.events || []).length === 1
			&& g.gacha[0].raw === "11月24日 ～ 12月8日" && g.events[0].raw === "11/24～12/08",
			JSON.stringify(g && [(g.gacha[0] || {}).raw, (g.events[0] || {}).raw]));
		check("ba-global：数组 endTs = 12-08 23:59（判断/显示同一口径，不是 12-08 00:00）",
			!!g && g.gacha[0].endTs === Date.UTC(2026, 11, 8, 23, 59) && g.events[0].endTs === Date.UTC(2026, 11, 8, 23, 59),
			JSON.stringify(g && [g.gacha[0].endTs, g.events[0].endTs]));
		// 活动侧默认源与卡池同一份载荷（同一 URL）⇒ 字段一致
		const ge = await (async () => {
			T.setCoreEnv({
				now: () => NOW_1126,
				transport: {
					async fetchRaw(u) { throw new Error("unexpected-direct:" + u); },
					async fetchViaProxy(u) {
						const s = String(u);
						const hit = routes.find((r) => s === r[0]);
						if (!hit) throw new Error("unexpected-url:" + s.slice(0, 100));
						return hit[1];
					}
				}
			});
			return T.EVENT_FETCHERS["ba-global"].default();
		})();
		check("ba-global：活动侧（默认源）与卡池侧同一份载荷 ⇒ 档期/raw 逐字相同",
			!!ge && ge.event === g.event && ge.eventDates === g.eventDates && ge.eventDatesRaw === g.eventDatesRaw,
			JSON.stringify(ge && [ge.event, ge.eventDates, ge.eventDatesRaw]));

		// 反向证明：表里**带时刻**时不许被改成 23:59（只有日期才套通用约定）
		const row = (cells) => ({
			type: "table-row", children: cells.map((c) => ({ type: "table-cell", children: [{ type: "paragraph", children: [{ text: c }] }] }))
		});
		const withClock = [
			{ type: "paragraph", children: [{ text: "当期卡池" }] },
			{ type: "table", children: [row(["卡池图标", "PU学生", "卡池时间"]), row(["", "测试角色", "11月24日 12:00 ～ 12月8日 09:59"])] },
			{ type: "paragraph", children: [{ text: "历史卡池" }] }
		];
		const cur = T.gkBaCurrentPool(withClock, NOW_1126, 2026, null);
		check("反证：表格里带时刻 ⇒ 档期原样 11-24 12:00 ~ 12-08 09:59（只有日期才套 00:00/23:59）",
			!!cur && T.fmtWindow(cur.win.startTs, cur.win.endTs) === "11-24 12:00 ~ 12-08 09:59"
			&& cur.win.raw === "11月24日 12:00 ～ 12月8日 09:59",
			JSON.stringify(cur && [T.fmtWindow(cur.win.startTs, cur.win.endTs), cur.win.raw]));
	}

	// ── ⑧ 2026-12-26 修复：国际服活动条目只有活动名（没有【…】档期）→ 不再整段丢弃，
	//    活动档期由同页「当期卡池」表的窗口回填（同一份 GameKee 响应，不跨源、不猜）。
	// 夹具全是 2026-12-26 真抓：`ba-global-gk-1226-tree` / `...-event-743838`（title「夏日约定复刻」）
	//   / `...-detail-609133` / `...-cdn-609133`（当期卡池表「12月22日 ～ 1月5日」跨年）。
	{
		const NOW_1226 = Date.parse("2026-12-26T08:00:00+08:00");
		const TREE = "https://www.gamekee.com/v1/wiki/entry?id=15";
		const EV = "https://www.gamekee.com/v1/content/detail/743838";
		const DET = "https://www.gamekee.com/v1/content/detail/609133";
		const det = JSON.parse(fx("ba-global-gk-1226-detail-609133/response.txt"));
		const cdn = String(det?.data?.content_cdn || "");
		const cdnUrl = cdn.startsWith("//") ? "https:" + cdn : cdn;
		const evTitle = String(JSON.parse(fx("ba-global-gk-1226-event-743838/response.txt"))?.data?.title || "");
		check("ba-global：2026-12-26 夹具前提 —— 活动标题只有活动名「夏日约定复刻」（没有【…】档期）",
			evTitle === "夏日约定复刻" && !/【/.test(evTitle), evTitle);
		const routes = [
			[TREE, fx("ba-global-gk-1226-tree/response.txt")],
			[EV, fx("ba-global-gk-1226-event-743838/response.txt")],
			[DET, fx("ba-global-gk-1226-detail-609133/response.txt")],
			[cdnUrl, fx("ba-global-gk-1226-cdn-609133/response.txt")]
		];
		const runGk = async (now, side = "gacha") => {
			T.setCoreEnv({
				now: () => now,
				transport: {
					async fetchRaw(u) { throw new Error("unexpected-direct:" + u); },
					async fetchViaProxy(u) {
						const s = String(u);
						const hit = routes.find((r) => s === r[0]);
						if (!hit) throw new Error("unexpected-url:" + s.slice(0, 100));
						return hit[1];
					}
				}
			});
			return side === "gacha" ? T.GACHA_FETCHERS["ba-global"]() : T.EVENT_FETCHERS["ba-global"].default();
		};
		const g = await runGk(NOW_1226);
		check("ba-global：跨年卡池表 → 12-22 00:00 ~ 2027-01-05 23:59（起 00:00 / 止 23:59，跨年终点带年份）",
			!!g && g.bannerDates === "2026-12-22 00:00 ~ 2027-01-05 23:59"
			&& g.bannerDatesRaw === "12月22日 ～ 1月5日",
			JSON.stringify(g && [g.bannerDates, g.bannerDatesRaw]));
		check("ba-global：活动名不再因为标题没有日期而丢失（= 「夏日约定复刻」）",
			!!g && g.event === "夏日约定复刻", JSON.stringify(g && g.event));
		check("ba-global：活动档期由同页当期卡池窗口回填（与卡池逐字同一窗口 + raw）",
			!!g && g.eventDates === g.bannerDates && g.eventDatesRaw === g.bannerDatesRaw
			&& g.eventDates === "2026-12-22 00:00 ~ 2027-01-05 23:59",
			JSON.stringify(g && [g.eventDates, g.eventDatesRaw]));
		check("ba-global：events[] 主条 title/startTs/endTs 正确（UTC 绝对时刻：2026-12-22T00:00Z ~ 2027-01-05T23:59Z）",
			!!g && Array.isArray(g.events) && g.events.length === 1
			&& g.events[0].title === "夏日约定复刻"
			&& g.events[0].startTs === Date.UTC(2026, 11, 22, 0, 0)
			&& g.events[0].endTs === Date.UTC(2027, 0, 5, 23, 59)
			&& g.events[0].raw === "12月22日 ～ 1月5日",
			JSON.stringify(g && g.events));
		const ge = await runGk(NOW_1226, "event");
		check("ba-global：活动侧默认源与卡池同一份载荷 ⇒ 活动字段逐字一致",
			!!ge && ge.event === g.event && ge.eventDates === g.eventDates && ge.eventDatesRaw === g.eventDatesRaw,
			JSON.stringify(ge && [ge.event, ge.eventDates, ge.eventDatesRaw]));
		// 反向：档期外（2027-02-01）池表没有覆盖 now 的组 ⇒ 整个抓取器 null（不得把旧活动名/窗口漏出来）
		const outOfRange = await runGk(Date.parse("2027-02-01T08:00:00+08:00"));
		check("ba-global 反证：now 在档期外 ⇒ fetch 返回 null（活动名不会脱离当期窗口单独外显）",
			outOfRange === null, JSON.stringify(outOfRange && [outOfRange.event, outOfRange.eventDates]));
	}
}
