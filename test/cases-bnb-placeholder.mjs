// test/cases-bnb-placeholder.mjs —— 《不完全燃烧》占位条目（2026-12-03 用户要求「接入占位」）
//
// 背景：库洛 Burn Nor Blaze 未上线（12-03 首曝，技术性测试招募至 12-20），当前没有卡池/活动数据；
// 官方资讯通路是静态 JSON CDN（`official.nami-game.com/.../G290/zh/ArticleMenu.json`，见
// `30-game-kuro.js` 条目注释），上线后再接。本轮只登记条目、两侧都不配源。
//
// 本段钉三件事：
//   ① 登记字段：名字 / tz / 图标 / `defaultHidden: true` / 两侧 url 为空（⇒ 面板「未配置」）；
//   ② 出厂隐藏：没 shown 时 refresh 不为它发请求；
//   ③ shown 打开后可见性翻转，但「可见」不会凭空产生请求（没有源就是没有源）——
//      同一轮放行「配了源的 hna」做对照：hna 真的发请求、bnb 一个都没有，
//      证明 0 请求来自「未配置」而不是测试把请求数写死。

import { createEngine } from "../packages/core/core.mjs";
import { check, section } from "./harness.mjs";
import { T } from "./load.mjs";

export default async function runBnbPlaceholder() {
	section("不完全燃烧（bnb）占位条目：登记字段 / 出厂隐藏（0 请求）/ shown 后可见但未配置（对照 hna 有请求）");

	const NOW = Date.parse("2026-12-03T20:00:00+08:00");
	const makeStorage = () => {
		const m = new Map();
		return { async get(k) { return m.get(k); }, async set(k, v) { m.set(k, v); } };
	};
	const countingTransport = (sink) => ({
		async fetchRaw(u) { sink.push(String(u)); throw new Error("no-network"); },
		async fetchViaProxy(u) { sink.push(String(u)); throw new Error("no-network"); }
	});
	const newEngine = (storage, calls) => createEngine({
		transport: countingTransport(calls), storage, now: () => NOW, timer: { setTimeout, clearTimeout }
	});
	const allIds = T.SOURCES.map((s) => s.id);

	// ① 登记字段
	const src = T.SOURCES.find((s) => s.id === "bnb");
	check("① bnb 已注册（条目存在）", !!src, src ? src.name : "缺失");
	check("① 名字 =「不完全燃烧」、tz = Asia/Shanghai",
		!!src && src.name === "不完全燃烧" && src.tz === "Asia/Shanghai",
		src ? JSON.stringify([src.name, src.tz]) : "缺失");
	check("① 图标是官方站点资源（https）", !!src && /^https:\/\/bnb\.kurogames\.com\//.test(String(src.icon)), src && String(src.icon));
	check("① 出厂隐藏（defaultHidden = true；两侧未配置 ⇒ 依赖 shown 打开）",
		!!src && src.defaultHidden === true, src && String(src.defaultHidden));
	check("① 两侧 url 均为空（未配置语义；不写 source / eventSource 免得看起来有源）",
		!!src && src.url === "" && src.eventUrl === "" && src.source === void 0 && src.eventSource === void 0,
		src ? JSON.stringify([src.url, src.eventUrl, src.source, src.eventSource]) : "缺失");
	check("① 两侧都没有抓取器（未配置 ⇒ 不挂 GACHA_FETCHERS / EVENT_FETCHERS）",
		typeof (T.GACHA_FETCHERS || {})["bnb"] !== "function"
		&& !((T.EVENT_FETCHERS || {})["bnb"] && (T.EVENT_FETCHERS || {})["bnb"].default),
		JSON.stringify([typeof (T.GACHA_FETCHERS || {})["bnb"], !!((T.EVENT_FETCHERS || {})["bnb"])]));

	// ② 出厂隐藏：只放行 bnb 一个条目（其余全 hidden），没 shown ⇒ 仍然不抓
	{
		const calls = [];
		const storage = makeStorage();
		await storage.set("hidden", allIds.filter((id) => id !== "bnb"));
		const e = newEngine(storage, calls);
		const meta = (await e.listGames()).find((g) => g.id === "bnb");
		check("② 默认（没 shown）⇒ listGames 报 hidden（出厂隐藏）", !!meta && meta.hidden === true, meta && String(meta.hidden));
		await e.refresh();
		check("② 出厂隐藏 ⇒ refresh 不为它发任何请求", calls.length === 0, JSON.stringify(calls.slice(0, 2)));
	}

	// ③ shown 打开：可见性翻转；未配置 ⇒ 仍然不发请求，且记为 skipped；
	//    同一轮放行 hna 做对照（hna 配了源 ⇒ 真的发请求）。
	{
		const calls = [];
		const storage = makeStorage();
		await storage.set("hidden", allIds.filter((id) => id !== "hna" && id !== "bnb"));
		await storage.set("shown", ["bnb", "hna"]);   // hna 2026-12-03 起也是出厂隐藏，要 shown 才会抓（对照项）
		const e = newEngine(storage, calls);
		const meta = (await e.listGames()).find((g) => g.id === "bnb");
		check("③ shown 打开 ⇒ listGames 报可见（hidden = false）", !!meta && meta.hidden === false, meta && String(meta.hidden));
		const r = await e.refresh();
		const rec = (r.games || {})["bnb"] || {};
		check("③ 两侧未配置 ⇒ 该条记为 skipped（不伪造「未公布」/ 失败）",
			rec.skipped === true && rec.gachaFail == null && rec.eventFail == null,
			JSON.stringify({ skipped: rec.skipped, g: rec.gachaFail, e: rec.eventFail }));
		const hnaCalls = calls.filter((u) => u.includes("miyoushe"));
		const bnbCalls = calls.filter((u) => u.includes("nami-game") || u.includes("kurogames"));
		check("③ 同一轮对照：配了源的 hna 会真的发请求（证明 harness 没吞请求数）", hnaCalls.length > 0, "hna=" + hnaCalls.length + " 全部=" + calls.length);
		check("③ shown 打开但两侧未配置 ⇒ bnb 仍然 0 请求（0 请求来自「未配置」）", bnbCalls.length === 0, JSON.stringify(bnbCalls));
	}
}