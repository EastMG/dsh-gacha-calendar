// test/cases-uma-tw.mjs —— 赛马娘·繁中服（`uma-tw`，Komoe 官方公告）2026-11-11 接入
//
// ── 本段守什么 ──
//   ① 注册：id / 名称 / tz=`Asia/Taipei` / `defaultHidden`（与 uma-jp、uma-global 一致 = false）/
//      url 与 eventUrl 同一条接口 / 两侧来源标签「Komoe 官方公告」；
//   ② 卡池（真夹具 `uma-tw-list`，真抓时刻 2026-11-10T16:35Z = 11-11 00:35 +08）：
//      当期池名 + 起止逐字；**「維護結束後」那两口池 `startTs=null` ⇒ 不进外显、只进悬停/数组**；
//   ③ 活动：当期活动名 + 起止逐字；`結束` / `即將舉辦` 两篇同档期稿**都不进数组**；
//   ④ 引擎整轮：两侧**共用 1 次请求**（`eventUrl === url` 且卡池载荷带 `event`）、
//      全程带 `Referer: https://uma.komoejoy.com/`（实测不带会被源站拒）、两侧都不 fail；
//   ⑤ 反向证明（纯函数，`now` 显式）：把"标题分流 / 窗口标签 / 維護結束後"三个关键环节逐个拿掉，
//      解析器就**产出空**（不是硬凑一条）；这些断言在 ⑥ 的临时实验里真的会红（见提交说明）。
//
// 时间断言一律写 `Date.UTC(...)` 手算的绝对毫秒（源站 tz = UTC+8）：
// UTC 与 +08 两道门禁跑的是**同一份期望值**，不存在"本机时区对了才绿"。

import { createEngine } from "../packages/core/core.mjs";
import { check, fixtureBody, section } from "./harness.mjs";
import { T } from "./load.mjs";

const K = T.parsers.komoe;
const TZ = K.KOMOE_TW_TZ;                       // Asia/Taipei
const URL_LIST = K.KOMOE_TW_URL;
// 夹具抓取时刻的同一分钟（2026-11-11 00:35 +08）
const NOW = Date.parse("2026-11-11T00:35:00+08:00");

// ── 真夹具 ──
const BODY = fixtureBody(URL_LIST);
const JSON_LIST = JSON.parse(BODY);
const ANNOUNCEMENTS = K.komoeTwAnnouncementsOf(JSON_LIST);

const makeStore = () => {
	const m = new Map();
	return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } };
};
// 记账 transport：只认这一条 URL（其余一律 404，好让"没多打请求"这件事可断言）
function makeTransport(sink) {
	const rec = (url, opts) => sink.push({ url: String(url), referer: (opts && opts.referer) || "" });
	return {
		async fetchRaw(url) {
			rec(url);
			return { ok: false, status: 404, headers: { get: () => null }, text: async () => "", json: async () => ({}) };
		},
		async fetchViaProxy(url, opts) {
			rec(url, opts);
			if (String(url) !== URL_LIST) throw new Error("proxy-bad:404");
			return BODY;
		}
	};
}
const engineAt = (now, sink) => createEngine({
	transport: makeTransport(sink),
	storage: makeStore(),
	now: () => now,
	timer: { setTimeout, clearTimeout }
});
const komoeCallsOf = (calls) => calls.filter((c) => /komoejoy\.com/.test(c.url));

export default async function runUmaTw() {
	// ─────────────────────① 注册 ─────────────────────
	section("赛马娘·繁中服 ①：注册（id / tz / 名称 / 两侧同一条 Komoe 公告接口）");
	{
		const s = T.SOURCES.find((x) => x.id === "uma-tw") || null;
		check("条目已注册（id = uma-tw）", !!s, s ? s.id : "缺失");
		check("名称 = 赛马娘·繁中服", !!s && s.name === "赛马娘·繁中服", s && s.name);
		check("tz = Asia/Taipei（源站墙钟 UTC+8，无夏令时）", !!s && s.tz === TZ && TZ === "Asia/Taipei", s && s.tz);
		check("卡池 url = Komoe 公告列表接口（107075 / type=2 / region=3 / pageSize=20）",
			!!s && s.url === URL_LIST && /\/107075\/2\/list\?pageNum=1&pageSize=20&region=3$/.test(s.url), s && String(s.url));
		check("活动 eventUrl 与卡池同一条（同一份数据，按标题分流）", !!s && s.eventUrl === s.url, s && String(s.eventUrl));
		check("两侧来源标签 = Komoe 官方公告",
			!!s && s.source === "Komoe 官方公告" && s.eventSource === "Komoe 官方公告",
			s && JSON.stringify([s.source, s.eventSource]));
		check("defaultHidden 与 uma-jp / uma-global 一致（都是 false = 出厂展示）",
			!!s && s.defaultHidden === false, s && String(s.defaultHidden));
		check("图标沿用 uma 系列同款（mzstatic AppIcon）", !!s && /mzstatic\.com/.test(String(s.icon)), s && String(s.icon).slice(0, 60));
	}

	// ─────────────────────② 卡池（真夹具逐字）─────────────────────
	section("赛马娘·繁中服 ②：当期卡池（真夹具逐字 + 「維護結束後」不进外显）");
	let gacha = null;
	{
		const calls = [];
		const e = engineAt(NOW, calls);
		const s = e.__test.SOURCES.find((x) => x.id === "uma-tw");
		gacha = await e.__test.GACHA_FETCHERS["uma-tw"](s.url, undefined, s.tz);
		check("卡池抓取器返回对象", !!gacha && typeof gacha === "object");
		check("当期池名逐字（閃耀收藏 Pretty Derby轉蛋與保證SSR意志力轉蛋舉辦公告！）",
			!!gacha && gacha.banner === "閃耀收藏 Pretty Derby轉蛋與保證SSR意志力轉蛋舉辦公告！",
			JSON.stringify(gacha && gacha.banner));
		check("当期档期 = 「11-02 12:00 ~ 12-03 11:59」（补全文本，源站墙钟）",
			!!gacha && gacha.bannerDates === "11-02 12:00 ~ 12-03 11:59", JSON.stringify(gacha && gacha.bannerDates));
		check("源站原文 = 「11/2 12:00 ～ 12/3 11:59」（raw 与 display 分开，全形「～」原样）",
			!!gacha && gacha.bannerDatesRaw === "11/2 12:00 ～ 12/3 11:59", JSON.stringify(gacha && gacha.bannerDatesRaw));
		check("startTs = 2026-11-02 12:00 +08（UTC 04:00）",
			!!gacha && gacha.startTs === Date.UTC(2026, 10, 2, 4, 0), String(gacha && gacha.startTs));
		check("endTs = 2026-12-03 11:59 +08（UTC 03:59）",
			!!gacha && gacha.endTs === Date.UTC(2026, 11, 3, 3, 59), String(gacha && gacha.endTs));
		// ── 2026-11-18 **已批准差异**（口径变更：数组/悬停与外显同口径，「两端有一端 null」的条目不进数组）──
		// 改前：`gacha[]` 3 条（1 主条 + 2 口 `10/29 維護結束後 ～ …` 起点未知的并列条），悬停 6 行（那两口印原文）。
		// 改后：那两口**不进数组、也不在悬停里出现**（只剩 1 条主条 ⇒ <2 条 ⇒ 不设 bannerHover）。
		// 这不是"放宽断言"，差异的每一处来源都在下面逐条钉住：
		//   ① 那两口的 `startTs` 确实解不出来（源站写 `10/29 維護結束後`）——由 ⑤ 反向③ 的纯函数断言逐字证明；
		//   ② 它们**从来没有**进过外显（`coversNow` 要求两端明确）——下面那条原断言一字未改继续守着；
		//   ③ 条目一条没删：`komoeTwItemsOf`（事实层）仍然返回 3 条，只是载荷层不再把 null 窗口写进数组/悬停。
		const ITEMS_G = K.komoeTwItemsOf(JSON.parse(fixtureBody(URL_LIST)), "gacha", TZ, NOW);
		const NULL_START_TITLES = [
			"培育賽馬娘&支援卡片新登場！新培育劇本開幕轉蛋舉辦公告！",
			"「保證★3」與「保證SSR」新培育劇本聲援轉蛋舉辦公告！"
		];
		check("事实层未改动：`komoeTwItemsOf` 仍 3 条，其中 2 条 startTs=null（= 旧值里被印进数组/悬停的那两口）",
			ITEMS_G.length === 3
			&& JSON.stringify(ITEMS_G.filter((x) => x.startTs === null).map((x) => x.title)) === JSON.stringify(NULL_START_TITLES),
			JSON.stringify(ITEMS_G.map((x) => [x.title.slice(0, 12), x.startTs])));
		check("**已批准差异**：`gacha[]` 1 条（旧值 3 条 − 2 条 null 窗口），且不含那两口",
			!!gacha && Array.isArray(gacha.gacha) && gacha.gacha.length === 1
			&& NULL_START_TITLES.every((t) => !gacha.gacha.some((x) => x.title === t)),
			JSON.stringify(gacha && gacha.gacha && gacha.gacha.map((x) => x.title)));
		check("`gacha[]` 主条 = 当期池 / source=primary / 两端 ts 都在",
			!!gacha && gacha.gacha[0]?.title === gacha.banner && gacha.gacha[0]?.source === "primary"
			&& gacha.gacha[0]?.startTs === Date.UTC(2026, 10, 2, 4, 0),
			JSON.stringify(gacha && gacha.gacha[0]));
		check("**已批准差异**：旧悬停 6 行（3 口池，null 窗口印「10/29 維護結束後 ～ …」）⇒ 现在**不设** bannerHover",
			!!gacha && gacha.bannerHover === undefined,
			JSON.stringify(gacha && gacha.bannerHover));
		check("**「維護結束後」那条不进外显**（外显只有两端明确的閃耀收藏池）",
			!!gacha && gacha.banner !== "培育賽馬娘&支援卡片新登場！新培育劇本開幕轉蛋舉辦公告！"
			&& gacha.banner.indexOf("維護結束後") < 0 && gacha.bannerDatesRaw.indexOf("維護結束後") < 0,
			JSON.stringify([gacha && gacha.banner, gacha && gacha.bannerDatesRaw]));
		check("卡池侧 1 次请求、且带 Referer `https://uma.komoejoy.com/`（实测不带被源站拒）",
			komoeCallsOf(calls).length === 1 && komoeCallsOf(calls)[0].referer === K.KOMOE_TW_REFERER,
			JSON.stringify(komoeCallsOf(calls)));
	}

	// ─────────────────────③ 活动（真夹具逐字）─────────────────────
	section("赛马娘·繁中服 ③：当期活动（真夹具逐字 + 结束/预告稿都不进数组）");
	let events = null;
	{
		const calls = [];
		const e = engineAt(NOW, calls);
		const s = e.__test.SOURCES.find((x) => x.id === "uma-tw");
		events = await e.__test.EVENT_FETCHERS["uma-tw"].default(s.eventUrl, undefined, s.tz);
		check("活动抓取器返回对象", !!events && typeof events === "object");
		check("当期活动名逐字（傳奇競賽舉辦中！）", !!events && events.event === "傳奇競賽舉辦中！",
			JSON.stringify(events && events.event));
		check("活动档期 = 「11-10 05:00 ~ 11-13 04:59」（同一条公告的两段区间里取覆盖 now 的那段）",
			!!events && events.eventDates === "11-10 05:00 ~ 11-13 04:59", JSON.stringify(events && events.eventDates));
		check("活动源站原文 = 「11/10 5:00 ～ 11/13 4:59」",
			!!events && events.eventDatesRaw === "11/10 5:00 ～ 11/13 4:59", JSON.stringify(events && events.eventDatesRaw));
		check("startTs = 2026-11-10 05:00 +08（UTC 11-09 21:00）",
			events?.events[0]?.startTs === Date.UTC(2026, 10, 9, 21, 0), String(events && events.events[0] && events.events[0].startTs));
		check("endTs = 2026-11-13 04:59 +08（UTC 11-12 20:59）",
			events?.events[0]?.endTs === Date.UTC(2026, 10, 12, 20, 59), String(events && events.events[0] && events.events[0].endTs));
		check("`events[]` 恰好 1 条（结束稿「訓練員技能測驗 結束！」与预告稿「即將舉辦！」都不进）",
			!!events && Array.isArray(events.events) && events.events.length === 1
			&& events.events[0].title === "傳奇競賽舉辦中！",
			JSON.stringify(events && events.events.map((x) => x.title)));
		check("只有 1 条在期活动 ⇒ 不设 eventHover（交回 UI 默认两行式）",
			!!events && !events.eventHover, JSON.stringify(events && events.eventHover));
		check("活动侧同样 1 次请求、同一条 Referer",
			komoeCallsOf(calls).length === 1 && komoeCallsOf(calls)[0].referer === K.KOMOE_TW_REFERER,
			JSON.stringify(komoeCallsOf(calls)));
	}

	// ─────────────────────④ 引擎整轮：两侧共用 1 次请求 ─────────────────────
	section("赛马娘·繁中服 ④：引擎整轮（两侧共用 1 次请求 / 两侧都不 fail / 记录形状）");
	{
		const calls = [];
		const e = engineAt(NOW, calls);
		const r = await e.refresh();
		const rec = r.games["uma-tw"] || {};
		check("整轮刷新只打了 **1 次** Komoe 接口（eventUrl === url 且卡池载荷带 event ⇒ 活动侧复用）",
			komoeCallsOf(calls).length === 1, String(komoeCallsOf(calls).length));
		check("两侧都不 fail（gachaFail / eventFail 都是 null）",
			rec.gachaFail == null && rec.eventFail == null, JSON.stringify([rec.gachaFail, rec.eventFail]));
		check("记录里的当期卡池：**已批准差异**（来源 = `stripDisplayTailOf`，逐字证明见下一条）",
			rec.banner === "閃耀收藏 Pretty Derby轉蛋與保證SSR意志力轉蛋"
			&& rec.bannerDates === "11-02 12:00 ~ 12-03 11:59"
			&& rec.bannerDatesRaw === "11/2 12:00 ～ 12/3 11:59",
			JSON.stringify([rec.banner, rec.bannerDates, rec.bannerDatesRaw]));
		// ── 2026-11-18 ①（外显名体裁尾巴）的**已批准差异**：记录外显名只多做一件事 = 剥掉白名单尾巴
		//    `舉辦公告！`。新值必须**恰好** = `stripDisplayTailOf(旧值)`（不靠人眼看、也不放宽）。
		check("**已批准差异**来源逐字：新 banner === stripDisplayTailOf(旧 banner「…轉蛋舉辦公告！」)",
			rec.banner === T.stripDisplayTailOf("閃耀收藏 Pretty Derby轉蛋與保證SSR意志力轉蛋舉辦公告！")
			&& T.stripDisplayTailOf("閃耀收藏 Pretty Derby轉蛋與保證SSR意志力轉蛋舉辦公告！") === "閃耀收藏 Pretty Derby轉蛋與保證SSR意志力轉蛋",
			JSON.stringify([rec.banner, T.stripDisplayTailOf("閃耀收藏 Pretty Derby轉蛋與保證SSR意志力轉蛋舉辦公告！")]));
		check("**已批准差异**来源逐字：活动外显 === stripDisplayTailOf(旧「傳奇競賽舉辦中！」)（`舉辦中！` 是**既有**白名单，行为不变）",
			rec.event === T.stripDisplayTailOf("傳奇競賽舉辦中！") && rec.event === "傳奇競賽",
			JSON.stringify([rec.event, T.stripDisplayTailOf("傳奇競賽舉辦中！")]));
		check("记录里的当期活动与解析器逐字一致",
			rec.event === "傳奇競賽" && rec.eventDates === "11-10 05:00 ~ 11-13 04:59"
			&& rec.eventDatesRaw === "11/10 5:00 ～ 11/13 4:59",
			JSON.stringify([rec.event, rec.eventDates, rec.eventDatesRaw]));
		check("记录数组：**已批准差异** gacha 1 条（旧 3 条 − 2 条 null 窗口）/ events 1 条",
			Array.isArray(rec.gacha) && rec.gacha.length === 1 && Array.isArray(rec.events) && rec.events.length === 1,
			JSON.stringify([(rec.gacha || []).length, (rec.events || []).length]));
		check("记录数组的 key 带条目 id 前缀（uma-tw:gacha:i / uma-tw:event:i）",
			(rec.gacha || []).every((x, i) => x.key === "uma-tw:gacha:" + i)
			&& (rec.events || []).every((x, i) => x.key === "uma-tw:event:" + i),
			JSON.stringify([(rec.gacha || []).map((x) => x.key), (rec.events || []).map((x) => x.key)]));
		check("记录里**不再有** startTs=null 的条目（旧值 2 条 ⇒ 0 条；两端有一端 null 一律不进数组）",
			(rec.gacha || []).filter((x) => x.startTs === null || x.endTs === null).length === 0,
			JSON.stringify((rec.gacha || []).map((x) => [x.title.slice(0, 10), x.startTs])));
	}

	// ─────────────────────⑤ 反向证明（纯函数）─────────────────────
	section("赛马娘·繁中服 ⑤：反向证明（拿掉关键解析 ⇒ 产出空 / 不编值）");
	{
		const hint = { y: 2026, mo: 11, d: 10, h: 16, mi: 35 };
		// 反向 ①：标题分流 —— 把卡池稿标题里的「轉蛋 / 卡片 / 特選」全删掉，就不再是卡池稿
		const noKeyword = JSON.parse(BODY);
		for (const it of noKeyword.data) it.title = String(it.title).replace(/轉蛋|卡片|特選/g, "抽卡");
		check("反向①：卡池稿标题去掉「轉蛋/卡片/特選」⇒ 卡池侧产出 null（不是硬凑一条）",
			K.komoeTwPayloadOf(noKeyword, "gacha", TZ, NOW) === null,
			JSON.stringify(K.komoeTwPayloadOf(noKeyword, "gacha", TZ, NOW)));
		// 反向 ②：窗口标签 —— 把正文里的「舉辦期間 / 特選期間」标签换成别的字，区间就没人认领
		const noLabel = JSON.parse(BODY);
		for (const it of noLabel.data) it.rich_text = String(it.rich_text).replace(/舉辦期間|特選期間/g, "舉辦消息");
		check("反向②：正文去掉「舉辦期間/特選期間」标签 ⇒ 一条区间都解不出来（items 为空）",
			K.komoeTwItemsOf(noLabel, "gacha", TZ, NOW).length === 0 && K.komoeTwItemsOf(noLabel, "event", TZ, NOW).length === 0,
			JSON.stringify([K.komoeTwItemsOf(noLabel, "gacha", TZ, NOW).length, K.komoeTwItemsOf(noLabel, "event", TZ, NOW).length]));
		// 反向 ③：「維護結束後」= 起点未知 ⇒ startTs 必须留 null；同一行改成具体时刻才会得到起点
		const openWin = K.komoeTwWindowOfLine("10/29 維護結束後 ～ 11/23 11:59", hint, TZ);
		const absWin = K.komoeTwWindowOfLine("10/29 10:00 ～ 11/23 11:59", hint, TZ);
		check("反向③：「維護結束後」⇒ startTs = null（不编一个时刻）+ endTs 照常解出",
			!!openWin && openWin.startTs === null && openWin.endTs === Date.UTC(2026, 10, 23, 3, 59),
			JSON.stringify(openWin));
		check("反向③对照：同一行把起点写成具体时刻 ⇒ startTs 就有值（证明上面那条是「起点未知」分支起了作用）",
			!!absWin && absWin.startTs === Date.UTC(2026, 9, 29, 2, 0),
			JSON.stringify(absWin));
		// 反向 ④：预告 / 结束稿的分流
		check("反向④：「【預告】…轉蛋…」不进任何一侧（= 不重复列同一口池）",
			K.komoeTwSideOf("【預告】閃耀收藏 Pretty Derby轉蛋與保證SSR意志力轉蛋舉辦公告！") === null,
			String(K.komoeTwSideOf("【預告】閃耀收藏 Pretty Derby轉蛋與保證SSR意志力轉蛋舉辦公告！")));
		check("反向④：「活動「訓練員技能測驗」結束！」不进活动侧（结束稿）",
			K.komoeTwSideOf("活動「訓練員技能測驗」結束！") === null,
			String(K.komoeTwSideOf("活動「訓練員技能測驗」結束！")));
		// 反向 ⑤：机率公告 / 免费转蛋活动不是卡池
		check("反向⑤：「…機率公告」与「每天1次10連抽免費轉蛋活動」都不进卡池侧",
			K.komoeTwSideOf("「Pretty Derby轉蛋」與「支援卡片轉蛋」機率公告") === null
			&& K.komoeTwSideOf("最多可免費轉蛋80次！「每天1次10連抽免費轉蛋活動」舉辦中！") === null,
			JSON.stringify([
				K.komoeTwSideOf("「Pretty Derby轉蛋」與「支援卡片轉蛋」機率公告"),
				K.komoeTwSideOf("最多可免費轉蛋80次！「每天1次10連抽免費轉蛋活動」舉辦中！")
			]));
		// 反证守卫自身没瞎：夹具确实是 20 条 type=2 的公告（不是空壳）
		check("夹具是 20 条公告（守卫自身没瞎）", ANNOUNCEMENTS.length === 20, String(ANNOUNCEMENTS.length));
		check("夹具最新一条 = 2026-11-08（源站顺序头两条是 2022~2023 的置顶旧稿）",
			ANNOUNCEMENTS.some((a) => a.publishTs === Date.parse("2026-11-08T04:00:01Z")),
			JSON.stringify(ANNOUNCEMENTS.slice(0, 3).map((a) => [a.title.slice(0, 16), a.publishTs])));
	}

	// ─────────────────────⑥ 2026-11-18：外显名尾巴 + null 窗口排除（判别性证明）─────────────────────
	// 本段只钉两件事，且都要有"改回去就红"的区分力：
	//   ① `stripDisplayTailOf` 新增的「舉辦公告！」白名单：新尾巴剥掉，**既有**的「舉辦中！」行为逐字不变；
	//   ② `komoeTwPayloadOf` 只排除"两端有一端 null"，**没有**改 `coveredOrOpen` 的语义 ——
	//      把夹具里 `10/29 維護結束後` 改成具体时刻，那口池就**重新**进数组/悬停（2 条）。
	section("赛马娘·繁中服 ⑥：外显名尾巴「舉辦公告！」+ null 窗口排除（判别性证明：改回旧写法就红）");
	{
		// ① 尾巴（纯函数）
		check("尾巴白名单新增：`…舉辦公告！` 剥掉（uma-tw 实测名），`…舉辦公告` 无叹号也剥",
			T.stripDisplayTailOf("培育賽馬娘&支援卡片新登場！特選轉蛋舉辦公告！") === "培育賽馬娘&支援卡片新登場！特選轉蛋"
			&& T.stripDisplayTailOf("培育賽馬娘&支援卡片新登場！特選轉蛋舉辦公告") === "培育賽馬娘&支援卡片新登場！特選轉蛋",
			JSON.stringify([
				T.stripDisplayTailOf("培育賽馬娘&支援卡片新登場！特選轉蛋舉辦公告！"),
				T.stripDisplayTailOf("培育賽馬娘&支援卡片新登場！特選轉蛋舉辦公告")
			]));
		check("**既有行为不变**：`…舉辦中！` 仍剥成同一个值（活动侧「傳奇競賽舉辦中！」⇒「傳奇競賽」）",
			T.stripDisplayTailOf("傳奇競賽舉辦中！") === "傳奇競賽"
			&& T.stripDisplayTailOf("「培育報酬」碎片追加活動舉辦中！") === "「培育報酬」碎片追加活動",
			JSON.stringify([
				T.stripDisplayTailOf("傳奇競賽舉辦中！"),
				T.stripDisplayTailOf("「培育報酬」碎片追加活動舉辦中！")
			]));
		check("剥完剩余 < 3 码点的保护仍在：`活動舉行公告` ⇒ 不剥（剩「活動」只有 2 码点）",
			T.stripDisplayTailOf("活動舉行公告") === "活動舉行公告",
			JSON.stringify(T.stripDisplayTailOf("活動舉行公告")));

		// ② null 窗口排除是**窄口径**（只排除两端有一端 null，不动 coveredOrOpen）
		const fixed = JSON.parse(BODY);
		for (const it of fixed.data) {
			if (String(it.title).indexOf("新培育劇本開幕") >= 0) {
				it.rich_text = String(it.rich_text).replace(/10\/29 維護結束後 ～ 11\/23 11:59/, "10/29 10:00 ～ 11/23 11:59");
			}
		}
		const fixedPayload = K.komoeTwPayloadOf(fixed, "gacha", TZ, NOW);
		check("判别：把 `10/29 維護結束後` 改成具体时刻 ⇒ 那口池**重新**进数组/悬停（2 条，档期 10-29 10:00 ~ 11-23 11:59）",
			!!fixedPayload && fixedPayload.gacha.length === 2
			&& fixedPayload.gacha[0].title === "培育賽馬娘&支援卡片新登場！新培育劇本開幕轉蛋舉辦公告！"
			&& fixedPayload.gacha[0].startTs === Date.UTC(2026, 9, 29, 2, 0)
			&& typeof fixedPayload.bannerHover === "string" && fixedPayload.bannerHover.includes("10-29 10:00 ~ 11-23 11:59"),
			JSON.stringify(fixedPayload && [fixedPayload.gacha.length, fixedPayload.bannerHover]));
		check("判别：另一口仍是 `維護結束後`（起点未知）⇒ 依旧排除；外显仍是两端明确的閃耀收藏池",
			!!fixedPayload && !fixedPayload.gacha.some((x) => x.title.indexOf("保證★3") >= 0)
			&& fixedPayload.banner === "閃耀收藏 Pretty Derby轉蛋與保證SSR意志力轉蛋舉辦公告！",
			JSON.stringify(fixedPayload && [fixedPayload.banner, fixedPayload.gacha.map((x) => x.title.slice(0, 12))]));
		check("事实层判据未被改写：`…維護結束後 ～ 11/23 11:59` 那口在 `komoeTwItemsOf` 里仍然在（只是载荷层不收）",
			K.komoeTwItemsOf(JSON.parse(BODY), "gacha", TZ, NOW).some((x) => x.startTs === null && x.endTs === Date.UTC(2026, 10, 23, 3, 59)),
			JSON.stringify(K.komoeTwItemsOf(JSON.parse(BODY), "gacha", TZ, NOW).map((x) => [x.title.slice(0, 12), x.startTs, x.endTs])));
	}
}

// ════════════════════════════════════════════════════════════════════════════════
// 赛马娘·韩服（`uma-kr`，Daum 카페「月间日程」帖）2026-11-15 接入 —— 同一个 case 文件的第二段
// ════════════════════════════════════════════════════════════════════════════════
//
// ── 本段守什么 ──
//   ① 注册：id / 名称 / tz=`Asia/Seoul` / 两侧同一条帖子 / 两侧来源标签 / `defaultHidden:false` / 面板配色；
//   ② 抓取链：**板块置顶列表（8 条）→ 当月日程帖**（文章 id 每月变，不写死）—— 2 次请求；
//   ③ 卡池：真夹具逐字（池名 = 池类型 + 角色名 / 起止 / 跨年 `12월 3일`）；`점검 완료 후` ⇒ startTs = 当日 12:00；
//   ④ 活动：当期活动名 + 起止逐字；悬停按结束时间升序且**起点未知那行印韩文原文**；
//   ⑤ 引擎整轮：两侧**共用同一份载荷**（同 URL + 载荷带 `event`）⇒ 仍然只有 2 次请求；
//   ⑥ 反向证明：抹掉日期锚点 ⇒ 一条都进不了外显；`{}` / 空 HTML ⇒ **抛错**（不是 nomatch）；
//      跨年 / 带年份 / 池类型剥离 / 角色小节 各一条反证。
//   ⑦ 跨月当期池（2026-12-01 修复）：看板置顶只剩 12 月帖时，从**页尾内联 articles 索引**找上一月帖，
//      只补卡池侧 ⇒ 3 次请求选出 11-19 12:00 ~ 12-03 11:59 的当期池；附三条反向守卫
//      （bug 现场 null / 抹掉索引 ⇒ 回到 null / 上一月帖失败 ⇒ 降级不 down）与去重键反证。
//
// 时间断言一律写 `Date.UTC(...)` 手算的绝对毫秒（源站 tz = UTC+9）：
// UTC 与 +08 两道门禁跑的是**同一份期望值**，不存在"本机时区对了才绿"。

export async function runUmaKr() {
	const KK = T.parsers.umakr;
	const TZK = KK.UMA_KR_TZ;                       // Asia/Seoul
	const LIST_URL = KK.UMA_KR_BOARD_URL;
	const ART_URL = KK.UMA_KR_SCHEDULE_URL;
	// 夹具抓取时刻（2026-11-15 03:22 +08 = 04:22 KST）
	const NOW_LIVE = Date.parse("2026-11-15T03:22:00+08:00");
	// 11-19 12:00 之后（下一口池两端都明确 —— 用来证明"卡池侧真的能出外显"）
	const NOW_NEXT = Date.parse("2026-11-20T12:00:00+09:00");
	const LIST_BODY = fixtureBody(LIST_URL);
	const ART_BODY = fixtureBody(ART_URL);
	const HINT = { y: 2026, mo: 10 };               // 帖子发布日期 26.10.29

	section("赛马娘·韩服 ①：注册（id / tz / 两侧同一条日程帖 / 配色）");
	{
		const s = T.SOURCES.find((x) => x.id === "uma-kr") || null;
		check("条目已注册（id = uma-kr）", !!s, s ? s.id : "缺失");
		check("名称 = 赛马娘·韩服", !!s && s.name === "赛马娘·韩服", s && s.name);
		check("tz = Asia/Seoul（源站墙钟 KST，无夏令时）", !!s && s.tz === TZK && TZK === "Asia/Seoul", s && s.tz);
		check("卡池 url = 当月日程帖（默认兜底 id 799）", !!s && s.url === ART_URL && /\/umamusume-kor\/Z4os\/799$/.test(ART_URL), s && String(s.url));
		check("活动 eventUrl 与卡池同一条（同一个帖子，按 ❖ 块分流）", !!s && s.eventUrl === s.url, s && String(s.eventUrl));
		check("两侧来源标签 = Daum 月度日程",
			!!s && s.source === KK.UMA_KR_SOURCE_LABEL && s.eventSource === KK.UMA_KR_SOURCE_LABEL
			&& KK.UMA_KR_SOURCE_LABEL === "Daum 月度日程",
			s && JSON.stringify([s.source, s.eventSource]));
		check("defaultHidden 与 uma-jp / uma-tw 一致（都是 false = 出厂展示）",
			!!s && s.defaultHidden === false, s && String(s.defaultHidden));
		check("图标沿用 uma 系列同款（mzstatic AppIcon）", !!s && /mzstatic\.com/.test(String(s.icon)), s && String(s.icon).slice(0, 60));
		check("面板配色已下发（SOURCE_COLORS 里登记了 uma-kr）", !!s && s.color === "#B86A9B", s && String(s.color));
	}

	section("赛马娘·韩服 ②：抓取链（置顶列表 → 当月日程帖；文章 id 不写死）");
	{
		const notices = KK.umaKrNoticesOf(LIST_BODY);
		check("列表页认出 8 条置顶公告（源站只渲染 8 条）", notices.length === 8, String(notices.length));
		const row = KK.umaKrScheduleRowOf(notices);
		check("当月日程帖 = Z4os/799「(수정) 우마무스메 프리티 더비 11월 스케줄」",
			!!row && row.board === "Z4os" && row.id === "799"
			&& row.title === "(수정) 우마무스메 프리티 더비 11월 스케줄",
			JSON.stringify(row));
		check("非日程稿一律不选（업데이트 안내 / 오류 현상 / 결제 / 2차 창작 가이드라인 都不含 일정·스케줄）",
			!!row && notices.filter((n) => /일정|스케줄/.test(n.title)).length === 1,
			JSON.stringify(notices.filter((n) => /일정|스케줄/.test(n.title)).map((n) => n.title)));
		check("帖子发布日期 26.10.29 → 补年线索 { y: 2026, mo: 10 }",
			JSON.stringify(KK.umaKrHintOf(ART_BODY)) === JSON.stringify(HINT), JSON.stringify(KK.umaKrHintOf(ART_BODY)));
		const blocks = KK.umaKrBlocksOf(ART_BODY);
		check("正文按 ❖ 分成 10 块（其中 2 块是卡池）", blocks.length === 10 && blocks.filter((b) => b.kind === "gacha").length === 2,
			JSON.stringify([blocks.length, blocks.filter((b) => b.kind === "gacha").length]));
		check("卡池块判定只认 `뽑기`：第 1、2 块是卡池，其余全是活动",
			blocks[0].kind === "gacha" && blocks[1].kind === "gacha" && blocks.slice(2).every((b) => b.kind === "event"),
			JSON.stringify(blocks.map((b) => b.kind)));
	}

	section("赛马娘·韩服 ③：卡池（池名 = 池类型 + 角色名；`점검 완료 후` ⇒ 起点按维护开始 12:00）");
	{
		const items = KK.umaKrItemsOf(KK.umaKrBlocksOf(ART_BODY), "gacha", TZK, HINT);
		check("卡池条目 2 条（11-10 池 / 11-19 池）", items.length === 2, JSON.stringify(items.map((x) => x.display)));
		check("11-10 池：起点 = 当日 12:00 KST（维护固定开始）/ 终点 = 11-19 11:59 KST",
			items[0].startTs === Date.UTC(2026, 10, 10, 3, 0) && items[0].endTs === Date.UTC(2026, 10, 19, 2, 59)
			&& items[0].raw === "11월 10일(화) 점검 완료 후 ~ 11월 19일(목) 11:59",
			JSON.stringify([items[0].startTs, items[0].endTs, items[0].raw]));
		check("11-10 池的池名 = 池类型 + 角色名（日期前缀已剥掉）",
			items[0].title === "픽업 프리티 더비 뽑기 & 셀렉트 픽업 서포트 카드 뽑기（[Assorted Cuteness♡] 후사이치 판도라）",
			JSON.stringify(items[0].title));
		check("11-19 池：角色只取「育成马娘」小节（支援卡 SSR/R 不进 roles）",
			items[1].roles === "[맑은 섬에 핀 아름다운 꽃] 사토노 크라운、[잔잔한 여름의 네이비 드롭] 슈발 그랑",
			JSON.stringify(items[1].roles));
		check("11-19 池：跨年日期 `12월 3일` 记同一年 ⇒ startTs = 11-19 12:00 KST / endTs = 12-03 11:59 KST",
			items[1].startTs === Date.UTC(2026, 10, 19, 3, 0) && items[1].endTs === Date.UTC(2026, 11, 3, 2, 59),
			JSON.stringify([items[1].startTs, items[1].endTs]));
		check("两端都明确时 display 是格式化后的 `11-19 12:00 ~ 12-03 11:59`（raw 仍是韩文原文）",
			items[1].display === "11-19 12:00 ~ 12-03 11:59"
			&& items[1].raw === "11월 19일(목) 12:00 ~ 12월 3일(목) 11:59",
			JSON.stringify([items[1].display, items[1].raw]));

		// 外显：抓取当天（11-15）唯一在期的 11-10 池起点未知 ⇒ **不进外显**（宁可少显示，不要假在期）
		const liveGacha = KK.umaKrPayloadOf(items, "gacha", TZK, NOW_LIVE);
		check("抓取当天（11-15）卡池外显 = 11-10 12:00 ~ 11-19 11:59（起点按维护开始 12:00）",
			!!liveGacha && liveGacha.bannerDates === "11-10 12:00 ~ 11-19 11:59", JSON.stringify(liveGacha && liveGacha.bannerDates));

		// 11-19 12:00 之后：下一口池两端明确 ⇒ 外显正常产出（证明卡池侧不是永远空）
		const nextGacha = KK.umaKrPayloadOf(items, "gacha", TZK, NOW_NEXT);
		check("11-20 起卡池外显 = 11-19 池（池类型 + 角色名逐字）",
			!!nextGacha && nextGacha.banner === "픽업 프리티 더비 뽑기 & 픽업 서포트 카드 뽑기（[맑은 섬에 핀 아름다운 꽃] 사토노 크라운、[잔잔한 여름의 네이비 드롭] 슈발 그랑）",
			JSON.stringify(nextGacha && nextGacha.banner));
		check("11-20 起档期 = `11-19 12:00 ~ 12-03 11:59` / 原文 = 韩文原句",
			!!nextGacha && nextGacha.bannerDates === "11-19 12:00 ~ 12-03 11:59"
			&& nextGacha.bannerDatesRaw === "11월 19일(목) 12:00 ~ 12월 3일(목) 11:59",
			JSON.stringify(nextGacha && [nextGacha.bannerDates, nextGacha.bannerDatesRaw]));
		check("11-20 起 `gacha[]` 1 条（11-10 池已于 11-19 11:59 结束，不再列为在期）",
			!!nextGacha && Array.isArray(nextGacha.gacha) && nextGacha.gacha.length === 1,
			JSON.stringify(nextGacha && nextGacha.gacha && nextGacha.gacha.map((x) => x.title)));
	}

	section("赛马娘·韩服 ④：活动（当期名 + 起止逐字；起点未知那行印韩文原文）");
	{
		const items = KK.umaKrItemsOf(KK.umaKrBlocksOf(ART_BODY), "event", TZK, HINT);
		check("活动条目 7 条（`메인 스토리` 块没有区间 ⇒ 不产出，不是硬凑）", items.length === 7,
			JSON.stringify(items.map((x) => x.title)));
		check("带年份的两端（마스터즈 챌린지）：2026-11-19 12:00 KST ~ 2027-02-17 11:59 KST",
			items.some((x) => x.startTs === Date.UTC(2026, 10, 19, 3, 0) && x.endTs === Date.UTC(2027, 1, 17, 2, 59)),
			JSON.stringify(items.filter((x) => /마스터즈/.test(x.title)).map((x) => [x.startTs, x.endTs])));
		const live = KK.umaKrPayloadOf(items, "event", TZK, NOW_LIVE);
		check("抓取当天（11-15）当期活动 = 챔피언스 미팅 「CLASSIC」", !!live && live.event === "챔피언스 미팅 「CLASSIC」",
			JSON.stringify(live && live.event));
		check("活动档期 = `11-13 12:00 ~ 11-19 11:59` / 原文 = 韩文原句",
			!!live && live.eventDates === "11-13 12:00 ~ 11-19 11:59"
			&& live.eventDatesRaw === "11월 13일(금) 12:00 ~ 11월 19일(목) 11:59",
			JSON.stringify(live && [live.eventDates, live.eventDatesRaw]));
		check("活动 `events[]` 2 条（主条 + 「무인도 캠페인」并列条）",
			!!live && Array.isArray(live.events) && live.events.length === 2
			&& live.events.some((x) => x.title === "챔피언스 미팅 「CLASSIC」" && x.source === "primary")
			&& live.events.some((x) => /무인도/.test(x.title)),
			JSON.stringify(live && live.events && live.events.map((x) => [x.title, x.source])));
		check("并列条「무인도」起点 = 当日 12:00 KST（维护固定开始）",
			!!live && live.events.some((x) => /무인도/.test(x.title) && x.startTs === Date.UTC(2026, 9, 16, 3, 0)),
			JSON.stringify(live && live.events && live.events.map((x) => [x.title.slice(0, 10), x.startTs])));
		check("活动悬停逐字（两条都进格式化；按开始时间升序）",
			!!live && live.eventHover === [
				"무인도에 어서 오세요 -DESIGN YOUR ISLAND- 공개 기념 캠페인(진행 중)   10-16 12:00 ~ 11-19 04:59",
				"챔피언스 미팅 「CLASSIC」   11-13 12:00 ~ 11-19 11:59"
			].join("\n"),
			JSON.stringify(live && live.eventHover));
	}

	section("赛马娘·韩服 ⑤：引擎整轮（2 次请求 / 两侧共用同一份载荷 / 记录形状）");
	{
		const sink = [];
		const e = createEngine({
			transport: makeKrTransport(sink),
			storage: makeKrStore(),
			now: () => NOW_NEXT,
			timer: { setTimeout, clearTimeout }
		});
		const r = await e.refresh();
		const rec = r.games["uma-kr"] || {};
		const kr = krCallsOf(sink);
		check("整轮只有 2 次请求：置顶列表 → 日程帖（活动侧复用卡池载荷）",
			kr.length === 2 && kr[0].url === LIST_URL && kr[1].url === ART_URL,
			JSON.stringify(kr.map((x) => x.url)));
		check("两次都走宿主代理（源站没有 ACAO）", kr.length === 2 && kr.every((x) => x.via === "proxy"),
			JSON.stringify(kr.map((x) => x.via)));
		check("两侧都不 fail（11-20：卡池 11-19 池在期 / 活动 스토리 이벤트 在期）",
			rec.gachaFail == null && rec.eventFail == null, JSON.stringify([rec.gachaFail, rec.eventFail]));
		check("记录里的当期卡池与解析器逐字一致",
			/^픽업 프리티 더비 뽑기 & 픽업 서포트 카드 뽑기（\[맑은 섬에 핀 아름다운 꽃\] 사토노 크라운、\[잔잔한 여름의 네이비 드롭\] 슈발 그랑）$/.test(String(rec.banner))
			&& rec.bannerDates === "11-19 12:00 ~ 12-03 11:59",
			JSON.stringify([rec.banner, rec.bannerDates]));
		// ⚠️ 2026-11-26（B2：过长的卡片外显名）**已批准差异**：活动外显名 = 「」里的真名。
		//   `스토리 이벤트` 是**活动体裁前缀**（"剧情活动"），不是名字本身 —— 归一在共享显示层
		//   （60-helpers.js ①c，白名单体裁前缀 + 「」整段），数组 title / 悬停仍逐字源站原文。
		check("记录里的当期活动（**已批准差异**：外显名 = 剥掉活动体裁前缀后的「」真名，逐字 17 字）",
			rec.event === "서머 데이즈 『You』 그라피티"
			&& rec.event === T.displayNameNextOf("스토리 이벤트 「서머 데이즈 『You』 그라피티」", [])
			&& rec.eventDates === "11-19 12:00 ~ 12-03 11:59",
			JSON.stringify([rec.event, rec.eventDates]));
		check("**反向证明**（uma-kr）：活动数组 title / show 仍是源站原文（外显归一不碰数组）",
			!!(rec.events || [])[0] && rec.events[0].title === "스토리 이벤트 「서머 데이즈 『You』 그라피티」"
			&& rec.events[0].show === "스토리 이벤트 「서머 데이즈 『You』 그라피티」",
			JSON.stringify(rec.events && rec.events[0]));
		check("**反向证明**（uma-kr）：活动悬停（eventHover）仍是源站原文（含活动名整串）",
			String(rec.eventHover || "").indexOf("스토리 이벤트 「서머 데이즈 『You』 그라피티」") >= 0,
			JSON.stringify(rec.eventHover));
		check("记录数组的 key 带条目 id 前缀（uma-kr:gacha:i / uma-kr:event:i）",
			(rec.gacha || []).every((x, i) => x.key === "uma-kr:gacha:" + i)
			&& (rec.events || []).every((x, i) => x.key === "uma-kr:event:" + i),
			JSON.stringify([(rec.gacha || []).map((x) => x.key), (rec.events || []).map((x) => x.key)]));

		// 抓取当天（11-15）的那一轮：卡池侧 = nomatch（起点未知，不是 down）、活动侧照常出当期
		const sinkLive = [];
		const eLive = createEngine({
			transport: makeKrTransport(sinkLive),
			storage: makeKrStore(),
			now: () => NOW_LIVE,
			timer: { setTimeout, clearTimeout }
		});
		const recLive = (await eLive.refresh()).games["uma-kr"] || {};
		check("11-15 那一轮：卡池外显 = 11-10 12:00 ~ 11-19 11:59（起点按维护开始 12:00）",
			recLive.gachaFail == null && recLive.bannerDates === "11-10 12:00 ~ 11-19 11:59",
			JSON.stringify([recLive.gachaFail, recLive.banner, recLive.bannerDates]));
		check("11-15 那一轮：活动侧不 fail，当期 = 챔피언스 미팅 「CLASSIC」",
			recLive.eventFail == null && recLive.event === "챔피언스 미팅 「CLASSIC」",
			JSON.stringify([recLive.eventFail, recLive.event]));
		check("11-15 那一轮同样只有 2 次请求（列表 + 日程帖）", krCallsOf(sinkLive).length === 2,
			JSON.stringify(krCallsOf(sinkLive).map((x) => x.url)));
	}

	section("赛马娘·韩服 ⑥：反向证明（抹掉锚点 ⇒ 不进外显；空结构 ⇒ 抛错，不是 nomatch）");
	{
		// 反证 ①：抹掉日期锚点（把 `N월 N일` 全换成 `언젠가`）⇒ 10 个块还在，但一条区间都解不出来
		const noDates = ART_BODY.replace(/\d{1,2}\s*월\s*\d{1,2}\s*일/g, "언젠가");
		const blocksNoDates = KK.umaKrBlocksOf(noDates);
		const gachaNoDates = KK.umaKrItemsOf(blocksNoDates, "gacha", TZK, HINT);
		const eventNoDates = KK.umaKrItemsOf(blocksNoDates, "event", TZK, HINT);
		check("反向①：抹掉日期锚点后块结构仍在（10 块），但卡池/活动条目都为 0",
			blocksNoDates.length === 10 && gachaNoDates.length === 0 && eventNoDates.length === 0,
			JSON.stringify([blocksNoDates.length, gachaNoDates.length, eventNoDates.length]));
		check("反向①：外显因此为 null（**不进**正在显示的当期）",
			KK.umaKrPayloadOf(gachaNoDates, "gacha", TZK, NOW_LIVE) === null
			&& KK.umaKrPayloadOf(eventNoDates, "event", TZK, NOW_LIVE) === null,
			JSON.stringify([KK.umaKrPayloadOf(gachaNoDates, "gacha", TZK, NOW_LIVE), KK.umaKrPayloadOf(eventNoDates, "event", TZK, NOW_LIVE)]));

		// 反证 ②：空 HTML / 空对象 ⇒ **抛错**（结构变了按"抓取失败"处理，绝不伪装成"未公布"）
		const thrown = (fn) => { try { fn(); return null; } catch (err) { return String((err && err.message) || err); } };
		check("反向②：空列表页 ⇒ 抛 uma-kr-bad-list（不是返回空数组）",
			thrown(() => KK.umaKrNoticesOf("")) === "uma-kr-bad-list", String(thrown(() => KK.umaKrNoticesOf(""))));
		check("反向②：空正文 / 没有 #article ⇒ 抛 uma-kr-bad-article",
			thrown(() => KK.umaKrBlocksOf("")) === "uma-kr-bad-article"
			&& thrown(() => KK.umaKrLinesOf("<html><body>{}</body></html>")) === "uma-kr-bad-article",
			JSON.stringify([thrown(() => KK.umaKrBlocksOf("")), thrown(() => KK.umaKrLinesOf("<html></html>"))]));
		check("反向②：正文里一个 ❖ 都没有 ⇒ 同样抛 uma-kr-no-blocks",
			thrown(() => KK.umaKrBlocksOf("<div id=\"article\">내용</div>")) === "uma-kr-no-blocks",
			String(thrown(() => KK.umaKrBlocksOf("<div id=\"article\">내용</div>"))));

		// 反证 ③：起点 `점검 완료 후` ⇒ null；同一行改成具体时刻 ⇒ 有值（证明走的是"起点未知"分支）
		const openWin = KK.umaKrWindowOfLine("- 11월 10일(화) 점검 완료 후 ~ 11월 19일(목) 11:59", HINT, TZK);
		const absWin = KK.umaKrWindowOfLine("- 11월 10일(화) 12:00 ~ 11월 19일(목) 11:59", HINT, TZK);
		check("反向③：`점검 완료 후` ⇒ startTs = 当日 12:00 / endTs 照常解出",
			!!openWin && openWin.startTs === Date.UTC(2026, 10, 10, 3, 0) && openWin.endTs === Date.UTC(2026, 10, 19, 2, 59),
			JSON.stringify(openWin));
		check("反向③对照：同一行起点写成具体时刻 ⇒ startTs = 11-10 12:00 KST",
			!!absWin && absWin.startTs === Date.UTC(2026, 10, 10, 3, 0), JSON.stringify(absWin));

		// 反证 ④：跨年与年份线索 —— 12 月底 → 1 月初按次年；没有年份线索 ⇒ 不猜（不产出）
		const cross = KK.umaKrWindowOfLine("- 12월 30일(수) 12:00 ~ 1월 5일(화) 11:59", { y: 2026, mo: 12 }, TZK);
		check("反向④：`12월 30일 ~ 1월 5일` ⇒ 结束记次年（2027-01-05 11:59 KST）",
			!!cross && cross.startTs === Date.UTC(2026, 11, 30, 3, 0) && cross.endTs === Date.UTC(2027, 0, 5, 2, 59),
			JSON.stringify(cross));
		check("反向④：拿不到年份线索（hint=null）⇒ 这一行不产出（不猜当前年）",
			KK.umaKrWindowOfLine("- 11월 19일(목) 12:00 ~ 12월 3일(목) 11:59", null, TZK) === null,
			JSON.stringify(KK.umaKrWindowOfLine("- 11월 19일(목) 12:00 ~ 12월 3일(목) 11:59", null, TZK)));

		// 反证 ⑤：池类型剥离与角色小节
		check("反向⑤：`11 월 10일(화) 개최 예정, ` 前缀剥掉（源站的嵌套 span 会留下 `11 월` 空格）",
			KK.umaKrPoolTypeOf("11 월 10일(화) 개최 예정, 픽업 프리티 더비 뽑기 & 셀렉트 픽업 서포트 카드 뽑기")
			=== "픽업 프리티 더비 뽑기 & 셀렉트 픽업 서포트 카드 뽑기",
			JSON.stringify(KK.umaKrPoolTypeOf("11 월 10일(화) 개최 예정, 픽업 프리티 더비 뽑기 & 셀렉트 픽업 서포트 카드 뽑기")));
		check("反向⑤：角色只收「育成马娘」小节里的 `·` 行，支援卡（SSR/R）不收",
			KK.umaKrRolesOf([
				"- 픽업 육성 우마무스메",
				"· ★★★ [맑은 섬에 핀 아름다운 꽃] 사토노 크라운",
				"- 픽업 서포트 카드",
				"· SSR [수면의 프린시펄] 윈 바리아시옹",
				"· R [트레센 학원] 윈 바리아시옹"
			]) === "[맑은 섬에 핀 아름다운 꽃] 사토노 크라운",
			JSON.stringify(KK.umaKrRolesOf([
				"- 픽업 육성 우마무스메",
				"· ★★★ [맑은 섬에 핀 아름다운 꽃] 사토노 크라운",
				"- 픽업 서포트 카드",
				"· SSR [수면의 프린시펄] 윈 바리아시옹"
			])));

		// 反证 ⑥：抓取器在"页面结构变了"时抛错（不是返回 null）—— 用空响应的 transport
		const bad = createEngine({
			transport: {
				async fetchRaw() { return { ok: false, status: 404, headers: { get: () => null }, text: async () => "", json: async () => ({}) }; },
				async fetchViaProxy() { return ""; }
			},
			storage: makeKrStore(),
			now: () => NOW_LIVE,
			timer: { setTimeout, clearTimeout }
		});
		const badR = await bad.refresh();
		const badRec = badR.games["uma-kr"] || {};
		check("反向⑥：列表页返回空串 ⇒ 该侧记 down（fail 有 reason / kind=down），不当成 nomatch",
			!!badRec.gachaFail && badRec.gachaFail.kind === "down" && !!badRec.gachaFail.reason,
			JSON.stringify([badRec.gachaFail, badRec.eventFail]));
	}

	// ════════════════════════════════════════════════════════════════════════════
	section("赛马娘·韩服 ⑦：跨月当期池（2026-12-01 修复：最新 12 月帖 + 上一月 11 月帖，只补卡池侧）");
	// ── 本段守什么 ──
	//   ① 看板置顶列表 7 条里只有 12 月帖 809（11 月帖 799 已撤下置顶槽，**只在页尾 articles 索引里**）
	//      ⇒ 「上一月帖」只能从索引找（同一份列表响应内，不多发请求）；
	//   ② bug 现场反证：只看 12 月帖 ⇒ 4 个卡池块全部 12-03 起，12-01 的当期池 = `null`；
	//   ③ 修复后整轮 **3 次请求**（看板 → 809 → 799）选出的当期池 = 11-19 12:00 ~ 12-03 11:59
	//      （池名/档期/原文逐字）；活动侧**口径不动**（仍只用 12 月帖，4 条，不含 11 月帖的 서머 데이즈）；
	//   ④ 反向守卫 A：把看板夹具里 799 那条索引抹掉 ⇒ 只发 2 次请求、当期池回到 `null`（nomatch 不是 down）
	//      —— 证明"能选出来"真的是合并逻辑在起作用，不是夹具自带；
	//   ⑤ 反向守卫 B：上一月帖抓取失败 ⇒ 降级为只用最新帖、整侧**不判 down**（最新帖失败才抛）；
	//   ⑥ 去重键 = 块标题 + 两端时刻（同一份重复喂不增条；同名不同窗不误并）。
	{
		// 真夹具：2026-12-01 16:2x +08 抓（跨月现场）
		// ⚠️ 这三份**不登记 test/map.json**（与 cases-batch4 的 1126 列表同一处置）：
		//     · 809/799 是**每月会换的文章 id**，不是生产链路的固定 URL（fetcher 也不写死），
		//       登记进共享 map 只会让"夹具 = 某个固定地址"的假象扩散；
		//     · 看板 URL 已被既有 `uma-kr-list`（11-14 快照）占用，这里按"用例显式 override"取 12-01 快照
		//       （`fixtureBody(url, overrides)`），两份快照都保留、互不覆盖。
		const LIST_NEW = KK.UMA_KR_BOARD_URL;
		const ART_809 = LIST_NEW + "/809";
		const MAP_NEW = {
			[LIST_NEW]: "uma-kr-list-202612/response.txt",
			[ART_809]: "uma-kr-schedule-202612/response.txt",
			[ART_URL]: "uma-kr-schedule/response.txt"                     // 11 月帖：沿用既有真夹具
		};
		const FILES = {
			[LIST_NEW]: fixtureBody(LIST_NEW, MAP_NEW),
			[ART_809]: fixtureBody(ART_809, MAP_NEW),
			[ART_URL]: fixtureBody(ART_URL, MAP_NEW)
		};
		const NOW_MONTH = Date.parse("2026-12-01T17:26:00+09:00");        // 夹具抓取时刻（KST）
		const BANNER_1119 = "픽업 프리티 더비 뽑기 & 픽업 서포트 카드 뽑기（[맑은 섬에 핀 아름다운 꽃] 사토노 크라운、[잔잔한 여름의 네이비 드롭] 슈발 그랑）";

		// ① 看板：置顶 7 条（无 799）+ 页尾索引 20 条（有 799）
		const noticesNew = KK.umaKrNoticesOf(FILES[LIST_NEW]);
		const rowNew = KK.umaKrScheduleRowOf(noticesNew);
		const indexNew = KK.umaKrArticleIndexOf(FILES[LIST_NEW]);
		check("12-01 看板：置顶 7 条，最新帖 = 12 月帖 809「우마무스메 프리티 더비 12월 스케줄」",
			noticesNew.length === 7 && !!rowNew && rowNew.id === "809" && rowNew.board === "Z4os"
			&& rowNew.title === "우마무스메 프리티 더비 12월 스케줄",
			JSON.stringify([noticesNew.length, rowNew]));
		check("12-01 看板：11 月帖 799 已不在置顶列表（跨月后被撤下置顶槽）",
			!noticesNew.some((n) => n.id === "799"), JSON.stringify(noticesNew.map((n) => n.id)));
		check("页尾内联 articles 索引 = 20 条（最新在前），含 809 与 799",
			indexNew.length === 20 && indexNew[0].id === "810" && indexNew.some((r) => r.id === "809")
			&& indexNew.some((r) => r.id === "799"),
			JSON.stringify(indexNew.map((r) => r.id)));
		const prevNew = KK.umaKrPreviousScheduleRowOf(FILES[LIST_NEW], rowNew);
		check("上一月日程帖 = 索引里比 809 更旧的最近一条日程稿 ⇒ 799「(수정) … 11월 스케줄」",
			!!prevNew && prevNew.id === "799" && prevNew.board === "Z4os"
			&& prevNew.title === "(수정) 우마무스메 프리티 더비 11월 스케줄",
			JSON.stringify(prevNew));

		// ② bug 现场反证：只看 12 月帖时 12-01 的当期池确实为空（4 个卡池块全是 12-03 起的未来池）
		const g809 = KK.umaKrItemsOf(KK.umaKrBlocksOf(FILES[ART_809]), "gacha", TZK, KK.umaKrHintOf(FILES[ART_809]));
		check("反向守卫（bug 现场）：只看 12 月帖 ⇒ 4 个卡池块 / 12-01 当期池 = null",
			g809.length === 4 && KK.umaKrPayloadOf(g809, "gacha", TZK, NOW_MONTH) === null,
			JSON.stringify([g809.length, g809.map((x) => x.display)]));

		// ③ 修复后整轮：3 次请求（看板 → 809 → 799），卡池侧选出跨月当期池；活动侧不变
		const sinkFixed = [];
		const eFixed = createEngine({
			transport: makeKrFilesTransport(sinkFixed, FILES),
			storage: makeKrStore(),
			now: () => NOW_MONTH,
			timer: { setTimeout, clearTimeout }
		});
		const recFixed = (await eFixed.refresh()).games["uma-kr"] || {};
		const krFixed = krCallsOf(sinkFixed);
		check("修复后整轮 = 3 次请求：看板 → 最新帖 809 → 上一月帖 799",
			krFixed.length === 3 && krFixed[0].url === LIST_NEW && krFixed[1].url === ART_809 && krFixed[2].url === ART_URL,
			JSON.stringify(krFixed.map((x) => x.url)));
		check("3 次都走宿主代理（源站没有 ACAO）", krFixed.length === 3 && krFixed.every((x) => x.via === "proxy"),
			JSON.stringify(krFixed.map((x) => x.via)));
		check("两侧都不 fail（12-01：卡池 = 跨月补全的 11-19 池 / 活动 = 12 月帖当期）",
			recFixed.gachaFail == null && recFixed.eventFail == null,
			JSON.stringify([recFixed.gachaFail, recFixed.eventFail]));
		check("卡池外显 = 11-19 池（池类型 + 角色名逐字）",
			recFixed.banner === BANNER_1119, JSON.stringify(recFixed.banner));
		check("卡池档期 = `11-19 12:00 ~ 12-03 11:59` / 原文 = 11 月帖韩文原句",
			recFixed.bannerDates === "11-19 12:00 ~ 12-03 11:59"
			&& recFixed.bannerDatesRaw === "11월 19일(목) 12:00 ~ 12월 3일(목) 11:59",
			JSON.stringify([recFixed.bannerDates, recFixed.bannerDatesRaw]));
		check("`gacha[]` 1 条（12-03 起的那口池还没开始，不进在期数组）",
			Array.isArray(recFixed.gacha) && recFixed.gacha.length === 1 && recFixed.gacha[0].title === BANNER_1119,
			JSON.stringify(recFixed.gacha && recFixed.gacha.map((x) => x.title)));
		check("活动侧口径不动：外显仍是 12 月帖的 가을의 GI 캠페인 제3 탄（12-01 12:00 ~ 12-08 04:59）",
			recFixed.event === "가을의 GI 캠페인 제3 탄" && recFixed.eventDates === "12-01 12:00 ~ 12-08 04:59",
			JSON.stringify([recFixed.event, recFixed.eventDates]));
		check("**反向证明**（活动侧不合并）：`events[]` 4 条、不含 11 月帖里仍在期的 서머 데이즈",
			Array.isArray(recFixed.events) && recFixed.events.length === 4
			&& !recFixed.events.some((x) => /서머 데이즈/.test(x.title)),
			JSON.stringify(recFixed.events && recFixed.events.map((x) => x.title)));

		// ④ 反向守卫 A：抹掉索引里的 799 ⇒ 上一月帖找不到（只发 2 次请求），当期池回到 null = 原 bug 现场
		const boardOnlyDec = FILES[LIST_NEW].split(/(?=articles\.push\()/)
			.filter((chunk) => !/dataid:\s*799,/.test(chunk)).join("");
		const rowStripped = KK.umaKrScheduleRowOf(KK.umaKrNoticesOf(boardOnlyDec));
		check("反向守卫 A：抹掉 799 那条索引后，上一月帖 = null（索引里没有更旧的日程稿）",
			KK.umaKrArticleIndexOf(boardOnlyDec).length === 19
			&& KK.umaKrPreviousScheduleRowOf(boardOnlyDec, rowStripped) === null,
			JSON.stringify([KK.umaKrArticleIndexOf(boardOnlyDec).length, KK.umaKrPreviousScheduleRowOf(boardOnlyDec, rowStripped)]));
		const sinkOnly = [];
		const eOnly = createEngine({
			transport: makeKrFilesTransport(sinkOnly, Object.assign({}, FILES, { [LIST_NEW]: boardOnlyDec })),
			storage: makeKrStore(),
			now: () => NOW_MONTH,
			timer: { setTimeout, clearTimeout }
		});
		const recOnly = (await eOnly.refresh()).games["uma-kr"] || {};
		check("反向守卫 A：只剩 12 月帖 ⇒ 2 次请求 / 卡池侧 nomatch（不是 down）/ 活动侧照常",
			krCallsOf(sinkOnly).length === 2
			&& !!recOnly.gachaFail && recOnly.gachaFail.kind === "nomatch"
			&& !recOnly.banner && !recOnly.bannerDates
			&& recOnly.eventFail == null && recOnly.event === "가을의 GI 캠페인 제3 탄",
			JSON.stringify([krCallsOf(sinkOnly).map((x) => x.url), recOnly.gachaFail, recOnly.banner, recOnly.bannerDates, recOnly.eventFail, recOnly.event]));

		// ⑤ 反向守卫 B：上一月帖抓取失败 ⇒ 降级只用最新帖，**不把整侧判 down**
		const sinkPrevFail = [];
		const ePrevFail = createEngine({
			transport: makeKrFilesTransport(sinkPrevFail, FILES, { failUrls: [ART_URL] }),
			storage: makeKrStore(),
			now: () => NOW_MONTH,
			timer: { setTimeout, clearTimeout }
		});
		const recPrevFail = (await ePrevFail.refresh()).games["uma-kr"] || {};
		check("反向守卫 B：上一月帖抓取失败 ⇒ 仍是 3 次请求、卡池 nomatch、整侧不 down、活动照常",
			krCallsOf(sinkPrevFail).length === 3
			&& !!recPrevFail.gachaFail && recPrevFail.gachaFail.kind === "nomatch"
			&& recPrevFail.eventFail == null && recPrevFail.event === "가을의 GI 캠페인 제3 탄",
			JSON.stringify([krCallsOf(sinkPrevFail).length, recPrevFail.gachaFail, recPrevFail.eventFail, recPrevFail.event]));

		// ⑥ 去重键 = 块标题 + 两端时刻
		const g799 = KK.umaKrItemsOf(KK.umaKrBlocksOf(ART_BODY), "gacha", TZK, HINT);
		check("去重：同一份 11 月帖卡池条目重复喂两次，条数不变（键 = 块标题 + 两端时刻）",
			g799.length === 2 && KK.umaKrMergeItems(g799, g799).length === 2,
			JSON.stringify(KK.umaKrMergeItems(g799, g799).map((x) => x.display)));
		check("去重：同名不同窗（块标题相同、endTs 不同）**不**误并",
			KK.umaKrMergeItems(
				[{ key: "같은 제목", startTs: 1, endTs: 2 }],
				[{ key: "같은 제목", startTs: 1, endTs: 3 }]
			).length === 2,
			JSON.stringify(KK.umaKrMergeItems(
				[{ key: "같은 제목", startTs: 1, endTs: 2 }],
				[{ key: "같은 제목", startTs: 1, endTs: 3 }]
			)));

		// ⑦ 交棒：12-03 12:00 跨月池结束后，合并后的载荷不能还留着上一月的池
		const mergedItems = KK.umaKrMergeItems(g809, g799);
		const afterHandoff = KK.umaKrPayloadOf(mergedItems, "gacha", TZK, Date.parse("2026-12-03T12:00:00+09:00"));
		check("交棒：12-03 12:00 起外显换 12 月帖第一口池（`12-03 12:00 ~ 12-13 11:59`），旧池不残留",
			!!afterHandoff
			&& afterHandoff.banner === "픽업 프리티 더비 뽑기 & 4.5th Anniv. 셀렉트 픽업 서포트 카드 뽑기（[Éclat d'été] 비블로스）"
			&& afterHandoff.bannerDates === "12-03 12:00 ~ 12-13 11:59"
			&& afterHandoff.gacha.length === 1 && !/사토노 크라운/.test(afterHandoff.gacha[0].title),
			JSON.stringify(afterHandoff && [afterHandoff.banner, afterHandoff.bannerDates, afterHandoff.gacha.length]));
	}

	// ════════════════════════════════════════════════════════════════════════════
	section("赛马娘·韩服 ⑧：置顶槽位没有日程帖时，改抓页尾索引里最新的日程稿（2026-12 修复）");
	// ── 本段守什么 ──
	//   置顶槽位（`link_cafe` 行）一换，旧代码直接回退到配置 url（799）；
	//   这里用**合成看板页**（无新夹具）钉住修复后的优先级：
	//     置顶有日程帖 ⇒ 置顶优先；置顶没有 ⇒ 页尾 articles 索引里 id 最大的日程稿；
	//     两处都没有 ⇒ 仍回退配置 url；非日程/缺板块的索引条目不算数。
	{
		// 合成输入全部在本地：看板页沿用源站同一套 `link_cafe` / `articles.push({...})` 形状，
		// 日程帖 = 一个卡池块 + 一个活动块（都跨 12-05，两侧载荷齐全 ⇒ 每轮共用一份、不重复请求）。
		const KR_INDEX_NOW = Date.UTC(2026, 11, 5, 3, 0);              // 2026-12-05 12:00 KST
		const KR_ART_OF = (id) => `https://m.cafe.daum.net/umamusume-kor/Z4os/${id}`;
		const KR_NON_SCHED = "11월 25일(수) 임시 점검 안내 [완료]";
		const KR_DEC = "우마무스메 프리티 더비 12월 스케줄";
		const KR_JAN = "우마무스메 프리티 더비 1월 스케줄";
		const KR_OCT = "우마무스메 프리티 더비 10월 스케줄";
		const krNoticeLink = (id, title) =>
			`<a href="/umamusume-kor/Z4os/${id}?" class="link_cafe"><span class="txt_detail">${title}</span></a>`;
		const krIndexPush = (r) => {
			const board = r.board === undefined ? "Z4os" : r.board;
			return `articles.push({ dataid: ${r.id}, ${board == null ? "" : `fldid: "${board}", `}title: "${r.title}" });`;
		};
		const krBoard = (notices, indexRows) =>
			`<html><body><div>${notices.join("")}</div><script>var articles = [];${indexRows.join("")}</script></body></html>`;
		const krArticle = (poolName) =>
			`<html><body><div class="view_subject"><span>작성시간</span> <span class="num_subject">26.12.01</span></div>`
			+ `<div id="article">`
			+ `<p>❖ ${poolName}</p><p>- 2026년 12월 3일(목) 12:00 ~ 2026년 12월 13일(일) 11:59</p>`
			+ `<p>- 픽업 육성 우마무스메</p><p>· ★★★ [테스트] 테스트 우마</p>`
			+ `<p>❖ 테스트 이벤트</p><p>- 2026년 12월 1일(화) 12:00 ~ 2026년 12월 10일(목) 11:59</p>`
			+ `</div></body></html>`;
		const KR_ART_A = krArticle("픽업 테스트 A 뽑기");
		const KR_ART_B = krArticle("픽업 테스트 B 뽑기");
		const KR_BANNER_A = "픽업 테스트 A 뽑기（[테스트] 테스트 우마）";
		const KR_BANNER_B = "픽업 테스트 B 뽑기（[테스트] 테스트 우마）";
		const krIndexRun = async (files) => {
			const sink = [];
			const e = createEngine({
				transport: makeKrFilesTransport(sink, files),
				storage: makeKrStore(),
				now: () => KR_INDEX_NOW,
				timer: { setTimeout, clearTimeout }
			});
			const rec = (await e.refresh()).games["uma-kr"] || {};
			return { rec, calls: krCallsOf(sink) };
		};

		// ── C1：置顶无日程帖 + 索引有一条日程稿 ⇒ 抓索引那条（2 次请求）──
		const boardC1 = krBoard([krNoticeLink(811, KR_NON_SCHED)], [
			krIndexPush({ id: 810, title: KR_NON_SCHED }),
			krIndexPush({ id: 809, title: KR_DEC })
		]);
		const rowC1 = KK.umaKrLatestScheduleRowOf(boardC1);
		check("C1：置顶无日程帖时，索引最新日程稿 = Z4os/809「… 12월 스케줄」",
			!!rowC1 && rowC1.board === "Z4os" && rowC1.id === "809" && rowC1.title === KR_DEC,
			JSON.stringify(rowC1));
		check("C1：只认置顶列表（umaKrScheduleRowOf）时确实没有日程帖",
			KK.umaKrScheduleRowOf(KK.umaKrNoticesOf(boardC1)) === null,
			JSON.stringify(KK.umaKrScheduleRowOf(KK.umaKrNoticesOf(boardC1))));
		const runC1 = await krIndexRun({ [LIST_URL]: boardC1, [KR_ART_OF(809)]: KR_ART_A });
		check("C1：整轮 2 次请求 = 看板 → 索引里的 Z4os/809",
			runC1.calls.length === 2 && runC1.calls[0].url === LIST_URL && runC1.calls[1].url === KR_ART_OF(809)
			&& runC1.calls.every((x) => x.via === "proxy"),
			JSON.stringify(runC1.calls));
		check("C1：抓到的载荷非空（卡池/活动都来自 809 合成帖）",
			runC1.rec.gachaFail == null && runC1.rec.eventFail == null
			&& runC1.rec.banner === KR_BANNER_A && runC1.rec.bannerDates === "12-03 12:00 ~ 12-13 11:59"
			&& runC1.rec.event === "테스트 이벤트" && runC1.rec.eventDates === "12-01 12:00 ~ 12-10 11:59"
			&& Array.isArray(runC1.rec.gacha) && runC1.rec.gacha.length === 1
			&& runC1.rec.gacha[0].startTs === Date.UTC(2026, 11, 3, 3, 0),
			JSON.stringify([runC1.rec.gachaFail, runC1.rec.eventFail, runC1.rec.banner, runC1.rec.bannerDates, runC1.rec.event]));

		// ── C2：置顶有日程帖（809），索引里最新是另一条（900）⇒ 仍用置顶 ──
		const boardC2 = krBoard([krNoticeLink(809, KR_DEC)], [
			krIndexPush({ id: 900, title: KR_JAN }),
			krIndexPush({ id: 809, title: KR_DEC })
		]);
		const latestC2 = KK.umaKrLatestScheduleRowOf(boardC2);
		check("C2 对照：索引里最新的是 900（证明若误看索引会抓 900）",
			!!latestC2 && latestC2.id === "900", JSON.stringify(latestC2));
		const runC2 = await krIndexRun({ [LIST_URL]: boardC2, [KR_ART_OF(809)]: KR_ART_A, [KR_ART_OF(900)]: KR_ART_B });
		check("C2：置顶有日程帖 ⇒ 仍优先抓置顶的 Z4os/809（不抓索引的 900，共 2 次请求）",
			runC2.calls.length === 2 && runC2.calls[0].url === LIST_URL && runC2.calls[1].url === KR_ART_OF(809)
			&& !runC2.calls.some((x) => x.url === KR_ART_OF(900)),
			JSON.stringify(runC2.calls));
		check("C2：载荷来自置顶帖 A（不是索引那条 B）",
			runC2.rec.gachaFail == null && runC2.rec.banner === KR_BANNER_A && runC2.rec.banner !== KR_BANNER_B,
			JSON.stringify([runC2.rec.gachaFail, runC2.rec.banner]));

		// ── C3：置顶与索引都没有日程帖 ⇒ 回退配置 url（799）──
		const boardC3 = krBoard([krNoticeLink(811, KR_NON_SCHED)], [
			krIndexPush({ id: 810, title: KR_NON_SCHED })
		]);
		check("C3：两处都没有日程稿 ⇒ umaKrLatestScheduleRowOf = null",
			KK.umaKrLatestScheduleRowOf(boardC3) === null,
			JSON.stringify(KK.umaKrLatestScheduleRowOf(boardC3)));
		const runC3 = await krIndexRun({ [LIST_URL]: boardC3, [ART_URL]: KR_ART_A });
		check("C3：回退到配置的 url（Z4os/799），整轮仍是 2 次请求",
			runC3.calls.length === 2 && runC3.calls[0].url === LIST_URL && runC3.calls[1].url === ART_URL,
			JSON.stringify(runC3.calls));
		check("C3：回退帖载荷照常非空（卡池 A + 活动）",
			runC3.rec.gachaFail == null && runC3.rec.eventFail == null
			&& runC3.rec.banner === KR_BANNER_A && runC3.rec.event === "테스트 이벤트",
			JSON.stringify([runC3.rec.gachaFail, runC3.rec.eventFail, runC3.rec.banner, runC3.rec.event]));

		// ── C4：索引多条日程稿 ⇒ 取 id 最大的 900（不是第一条 809、不是末条 795）──
		const boardC4 = krBoard([krNoticeLink(811, KR_NON_SCHED)], [
			krIndexPush({ id: 809, title: KR_DEC }),
			krIndexPush({ id: 900, title: KR_JAN }),
			krIndexPush({ id: 795, title: KR_OCT })
		]);
		const rowC4 = KK.umaKrLatestScheduleRowOf(boardC4);
		check("C4：索引三条日程稿（809 / 900 / 795）⇒ 取 id 最大的 900（不是首条 809、不是末条 795）",
			!!rowC4 && rowC4.id === "900" && rowC4.board === "Z4os" && rowC4.title === KR_JAN,
			JSON.stringify(rowC4));
		const runC4 = await krIndexRun({ [LIST_URL]: boardC4, [KR_ART_OF(900)]: KR_ART_B, [KR_ART_OF(809)]: KR_ART_A });
		check("C4：抓取器改抓 Z4os/900（随后跨月补全再抓次新 809，共 3 次请求）",
			runC4.calls.length === 3 && runC4.calls[0].url === LIST_URL
			&& runC4.calls[1].url === KR_ART_OF(900) && runC4.calls[2].url === KR_ART_OF(809),
			JSON.stringify(runC4.calls));
		check("C4：外显池来自 900（B），809 只补进数组（2 条，含 A）",
			runC4.rec.gachaFail == null && runC4.rec.banner === KR_BANNER_B
			&& Array.isArray(runC4.rec.gacha) && runC4.rec.gacha.length === 2
			&& runC4.rec.gacha.some((x) => x.title === KR_BANNER_A),
			JSON.stringify([runC4.rec.banner, runC4.rec.gacha && runC4.rec.gacha.map((x) => x.title)]));

		// ── C5：命中非日程词 / 缺板块字段的索引条目不算日程稿 ──
		//   901 标题同时命中 `스케줄` 与 `업데이트`（UMA_KR_NOT_SCHEDULE_RE）⇒ 必须被剔；
		//   902 标题合格但没有 `fldid`（board = ""）⇒ 拼不出文章地址，必须被剔。
		const KR_NOT_SCHED = "우마무스메 프리티 더비 12월 스케줄 업데이트 안내";
		const boardC5Only = krBoard([krNoticeLink(811, KR_NON_SCHED)], [
			krIndexPush({ id: 901, title: KR_NOT_SCHED }),
			krIndexPush({ id: 902, board: null, title: KR_DEC })
		]);
		const idxC5 = KK.umaKrArticleIndexOf(boardC5Only);
		check("C5 对照：两条干扰条目确实被索引解析出来（不是没认出来）",
			idxC5.length === 2 && idxC5[0].id === "901" && idxC5[0].board === "Z4os"
			&& idxC5[1].id === "902" && idxC5[1].board === "",
			JSON.stringify(idxC5));
		check("C5：非日程词命中（901）/ 缺板块字段（902）⇒ 都不算日程稿（latest = null）",
			KK.umaKrLatestScheduleRowOf(boardC5Only) === null,
			JSON.stringify(KK.umaKrLatestScheduleRowOf(boardC5Only)));
		const boardC5Mix = krBoard([krNoticeLink(811, KR_NON_SCHED)], [
			krIndexPush({ id: 901, title: KR_NOT_SCHED }),
			krIndexPush({ id: 902, board: null, title: KR_DEC }),
			krIndexPush({ id: 809, title: KR_DEC })
		]);
		const rowC5Mix = KK.umaKrLatestScheduleRowOf(boardC5Mix);
		check("C5 对照：同一索引里加回一条带板块的日程稿 ⇒ 选 809，两条干扰条目不参与",
			!!rowC5Mix && rowC5Mix.id === "809" && rowC5Mix.board === "Z4os",
			JSON.stringify(rowC5Mix));

		// ── C6 反向证明：不经过 umaKrLatestScheduleRowOf（只用 umaKrScheduleRowOf）拿不到 809 ──
		const boardC6 = krBoard([krNoticeLink(811, KR_NON_SCHED)], [
			krIndexPush({ id: 809, title: KR_DEC })
		]);
		const rowC6 = KK.umaKrScheduleRowOf(KK.umaKrNoticesOf(boardC6));
		const latestC6 = KK.umaKrLatestScheduleRowOf(boardC6);
		const legacyUrlC6 = rowC6 ? `https://m.cafe.daum.net/umamusume-kor/${rowC6.board}/${rowC6.id}` : ART_URL;
		check("C6 反向证明：只用 umaKrScheduleRowOf 时置顶无日程帖 ⇒ null（索引里确有 809 也拿不到）",
			rowC6 === null && KK.umaKrArticleIndexOf(boardC6).length === 1
			&& !!latestC6 && latestC6.id === "809",
			JSON.stringify([rowC6, KK.umaKrArticleIndexOf(boardC6), latestC6]));
		check("C6 反向证明：旧路径因此回退配置 url（Z4os/799），到不了索引里的 809",
			legacyUrlC6 === ART_URL && legacyUrlC6 !== KR_ART_OF(809),
			JSON.stringify([legacyUrlC6, latestC6 && `https://m.cafe.daum.net/umamusume-kor/${latestC6.board}/${latestC6.id}`]));
	}
}

// 记账 transport（uma-kr 专用）：只认置顶列表与当月日程帖两条 URL，其余 404
function makeKrTransport(sink) {
	return {
		async fetchRaw(url) {
			sink.push({ url: String(url), via: "raw" });
			return { ok: false, status: 404, headers: { get: () => null }, text: async () => "", json: async () => ({}) };
		},
		async fetchViaProxy(url) {
			const u = String(url);
			sink.push({ url: u, via: "proxy" });
			if (u === T.parsers.umakr.UMA_KR_BOARD_URL) return fixtureBody(u);
			if (u === T.parsers.umakr.UMA_KR_SCHEDULE_URL) return fixtureBody(u);
			throw new Error("proxy-bad:404 " + u);
		}
	};
}

/** 跨月段的记账 transport：body 由用例显式给（url → 夹具文本），`failUrls` 里的 URL 抛错。 */
function makeKrFilesTransport(sink, files, opts = {}) {
	const failUrls = Array.isArray(opts.failUrls) ? opts.failUrls : [];
	return {
		async fetchRaw(url) {
			sink.push({ url: String(url), via: "raw" });
			return { ok: false, status: 404, headers: { get: () => null }, text: async () => "", json: async () => ({}) };
		},
		async fetchViaProxy(url) {
			const u = String(url);
			sink.push({ url: u, via: "proxy" });
			if (failUrls.includes(u)) throw new Error("proxy-bad:500 " + u);
			if (!Object.prototype.hasOwnProperty.call(files, u)) throw new Error("proxy-bad:404 " + u);
			return files[u];
		}
	};
}

function makeKrStore() {
	const m = new Map();
	return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } };
}

/** 引擎整轮会把**全部**来源都抓一遍 ⇒ 统计请求数必须只数 daum 那两条（与 komoeCallsOf 同一手法）。 */
function krCallsOf(calls) {
	return (Array.isArray(calls) ? calls : []).filter((c) => /m\.cafe\.daum\.net/.test(c.url));
}
