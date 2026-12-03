// test/cases-batch3a.mjs —— 崩坏：因缘精灵（hna）/ 星布谷地（planet）离线用例（2026-12-03 接入）
//
// 覆盖四件事：
//   ① 登记字段：两个新条目（名字 / tz / 卡池源 / 活动源 / 图标）与两张抓取器表；
//   ② 纯函数：`ns_mn_windowsOf`（中文月日 / 全角冒号 / 「即日起」/「公测开服后」锚点 / 跨年）
//      + 星布谷地外观限定池的池名拼装（「星海唤舟」+「套装部件」）；
//   ③ 抓取器（**全部走真抓夹具**，禁真网络）：hna 卡池当前无公告 ⇒ null /
//      hna 活动 / planet 卡池（开服前 ⇒ null、开服后在期）/ planet 活动（内容中台 1263）；
//   ④ 反向守卫 + 结构异常：改掉夹具里的档期 ⇒ 断言变红；响应结构损坏 ⇒ 抓取器抛错
//      （不静默降级成「未公布」）；请求预算（列表 1 次 + 详情上限 5 篇，全部经宿主代理）与夹具 meta。
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { check, section, fixtureBody, setFetchImpl } from "./harness.mjs";
import { T } from "./load.mjs";

const M = T.parsers["mihoyo-new"];
const TZ = M.TZ;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, "fixtures");
// 固定时刻：开服前一晚 / 开服后（星布谷地限定池 2026-12-04 09:00 开池）
const NOW_PRE = Date.parse("2026-12-03T20:00:00+08:00");
const NOW_LIVE = Date.parse("2026-12-04T10:00:00+08:00");
const TS_PLANET_LAUNCH = Date.parse("2026-12-04T09:00:00+08:00");
const reqs = [];

const fixtureImpl = async (url) => {
	const u = String(url);
	reqs.push(u);
	const body = fixtureBody(u);
	if (u.startsWith("/api/gacha-calendar-proxy")) {
		const wrapped = JSON.stringify({ status: 200, body });
		return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => wrapped, json: async () => JSON.parse(wrapped) };
	}
	return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => body, json: async () => JSON.parse(body) };
};
const rawJsonImpl = (body) => async (url) => {
	const u = String(url);
	reqs.push(u);
	const wrapped = JSON.stringify({ status: 200, body });
	return { ok: true, status: 200, headers: { get: () => "application/json" }, text: async () => wrapped, json: async () => JSON.parse(wrapped) };
};
const grab = async (fn, url, now) => {
	reqs.length = 0;
	const data = await fn(url, undefined, TZ, now);
	return { data, reqs: reqs.slice() };
};
const detailOf = (postId) => {
	const p = JSON.parse(fixtureBody(`https://bbs-api.miyoushe.com/post/wapi/getPostFull?post_id=${postId}`));
	return p.data.post.post;
};

export default async function runBatch3a() {
	// ══════════════════════════════════════════════════════════════════════════
	section("因缘精灵 / 星布谷地：登记字段与抓取器表");
	{
		const hna = T.SOURCES.find((s) => s.id === "hna");
		check("hna 已登记且默认可见", !!hna && hna.defaultHidden === false, JSON.stringify(hna && hna.defaultHidden));
		check("hna 名字 = 崩坏：因缘精灵（官网标题写法）", hna.name === "崩坏：因缘精灵", hna.name);
		check("hna tz = Asia/Shanghai", hna.tz === "Asia/Shanghai", hna.tz);
		check("hna 卡池源 = 米游社公告 + gids=9&type=1", hna.source === "米游社公告" && /gids=9&type=1&page_size=20$/.test(hna.url), hna.source + " " + hna.url);
		check("hna 活动源 = 米游社公告 + gids=9&type=2", hna.eventSource === "米游社公告" && /gids=9&type=2&page_size=20$/.test(hna.eventUrl), hna.eventSource + " " + hna.eventUrl);
		check("hna 图标是 App Store 的官方图标", /^https:\/\/is1-ssl\.mzstatic\.com\/image\/thumb\//.test(hna.icon), hna.icon);

		const planet = T.SOURCES.find((s) => s.id === "planet");
		check("planet 已登记且默认可见", !!planet && planet.defaultHidden === false, JSON.stringify(planet && planet.defaultHidden));
		check("planet 名字 = 星布谷地", planet.name === "星布谷地", planet.name);
		check("planet tz = Asia/Shanghai", planet.tz === "Asia/Shanghai", planet.tz);
		check("planet 卡池源 = 米游社公告（资讯频道）+ gids=10&type=3", planet.source === "米游社公告" && /gids=10&type=3&page_size=20$/.test(planet.url), planet.source + " " + planet.url);
		check("planet 活动源 = 官方公告 + 内容中台 iChanId=1263", planet.eventSource === "官方公告" && /iChanId=1263&/.test(planet.eventUrl), planet.eventSource + " " + planet.eventUrl);
		check("planet 图标是 App Store 的官方图标", /^https:\/\/is1-ssl\.mzstatic\.com\/image\/thumb\//.test(planet.icon), planet.icon);

		check("GACHA_FETCHERS 两侧都登记了", typeof T.GACHA_FETCHERS["hna"] === "function" && typeof T.GACHA_FETCHERS["planet"] === "function");
		check("EVENT_FETCHERS 两侧都登记了", typeof T.EVENT_FETCHERS["hna"].default === "function" && typeof T.EVENT_FETCHERS["planet"].default === "function");
		// gid 是**实测**来的（米游社前端 chunk 里的映射），这里顺带钉住常量本身
		check("gid 映射：hna=9 / planet=10", M.MIYOUSHE_GIDS.hna === 9 && M.MIYOUSHE_GIDS.planet === 10, JSON.stringify(M.MIYOUSHE_GIDS));
	}

	// ══════════════════════════════════════════════════════════════════════════
	section("因缘精灵 / 星布谷地：档期解析纯函数（真夹具正文）");
	{
		// 星布谷地：`2026年12月4日公测开服后 - 1月13日 5:59（UTC+8）`
		const winPlanet = M.windowsOf(detailOf(79942342).content, TZ, Date.parse("2026-12-03T18:00:00+08:00"));
		check("「公测开服后」锚到官方开服时刻 09:00", winPlanet.length === 1 && winPlanet[0].startTs === TS_PLANET_LAUNCH, JSON.stringify(winPlanet.map((w) => w.startTs)));
		check("跨年（12月4日 ~ 1月13日）落 2027-01-13 05:59", winPlanet[0].endTs === Date.parse("2027-01-13T05:59:00+08:00"), String(winPlanet[0].endTs));
		check("raw 保留源站原文（含「公测开服后」）", winPlanet[0].raw === "2026年12月4日公测开服后 - 1月13日 5:59", winPlanet[0].raw);

		// 星布谷地：带秒的终点（`5:59:59`）→ ts 保留秒
		const winSec = M.windowsOf(detailOf(79919056).content, TZ, Date.parse("2026-12-03T18:00:00+08:00"));
		check("终点带秒也能解（2027-01-05 05:59:59）", winSec.length === 1 && winSec[0].endTs === Date.parse("2027-01-05T05:59:59+08:00"), String(winSec[0] && winSec[0].endTs));

		// 因缘精灵：正文「【活动时间】 投稿时间 ：2026年11月25日 - 2027年1月6日 23:59」
		const winHna = M.windowsOf(detailOf(79769456).content, TZ, Date.parse("2026-11-25T18:00:00+08:00"));
		check("因缘精灵活动窗口：投稿时间 11-25 00:00 ~ 01-06 23:59",
			winHna[0] && winHna[0].startTs === Date.parse("2026-11-25T00:00:00+08:00") && winHna[0].endTs === Date.parse("2027-01-06T23:59:00+08:00"),
			JSON.stringify(winHna[0] || null));
		check("同一篇里的「评选时间」也成窗口（文档顺序第 2 条）", winHna.length === 2 && winHna[1].startTs === Date.parse("2027-01-07T00:00:00+08:00"), String(winHna.length));

		// 中文月日（无年份）：`【活动时间】 7月15日-7月19日 23:59`
		const winBare = M.windowsOf(detailOf(76687258).content, TZ, Date.parse("2026-07-15T12:00:00+08:00"));
		check("无年份中文月日：7月15日 ~ 7月19日 23:59（年份借公告发布年）",
			winBare.length === 1 && winBare[0].startTs === Date.parse("2026-07-15T00:00:00+08:00") && winBare[0].endTs === Date.parse("2026-07-19T23:59:00+08:00"),
			JSON.stringify(winBare));
		check("无年份且没有发布时刻可借 ⇒ 不解（不猜今年）", M.windowsOf(detailOf(76687258).content, TZ, null).length === 0);

		// 星球活动：`✨活动时间：即日起-2026年12月25日上午10:00`（「即日起」= 公告发布时刻）
		const cms = JSON.parse(fixtureBody(M.PLANET_EVENT_URL)).data.list;
		const it539 = cms.find((x) => x.iInfoId === 167539);
		const hint539 = Date.parse("2026-12-01T12:30:00+08:00");
		const winOpen = M.windowsOf(it539.sContent, TZ, hint539);
		check("「即日起」起点 = 公告发布时刻（12-01 12:30）", winOpen[0] && winOpen[0].startTs === hint539, String(winOpen[0] && winOpen[0].startTs));
		check("「上午10:00」解成 10:00（终点 12-25 10:00）", winOpen[0] && winOpen[0].endTs === Date.parse("2026-12-25T10:00:00+08:00"), String(winOpen[0] && winOpen[0].endTs));

		// 全角冒号：`2026年9月20日 9：00-2026年9月27日 10：00`
		const it102 = cms.find((x) => x.iInfoId === 166102);
		const winFull = M.windowsOf(it102.sContent, TZ, Date.parse("2026-09-19T09:00:00+08:00"));
		check("全角冒号 `9：00` 解成 09:00", winFull[0] && winFull[0].startTs === Date.parse("2026-09-20T09:00:00+08:00"), String(winFull[0] && winFull[0].startTs));

		// 星布谷地外观限定池：池名 =「星海唤舟」+ 套装部件（部件只取「上新」之后那句，不混进前文清单）
		const p42342 = M.planetPoolsOf(detailOf(79942342).subject, detailOf(79942342).content, TZ, Date.parse("2026-12-03T18:00:00+08:00"));
		check("限定池 banner = 星海唤舟「寻梦星辰」「寻梦星河」", p42342.length === 1 && p42342[0].banner === "星海唤舟「寻梦星辰」「寻梦星河」", JSON.stringify(p42342.map((x) => x.banner)));
		const p19056 = M.planetPoolsOf(detailOf(79919056).subject, detailOf(79919056).content, TZ, Date.parse("2026-12-03T18:00:00+08:00"));
		check("服饰 + 家具同一池：banner = 星海唤舟「云摇晴空」「乌有雨」「露芽星」",
			p19056.length === 1 && p19056[0].banner === "星海唤舟「云摇晴空」「乌有雨」「露芽星」", JSON.stringify(p19056.map((x) => x.banner)));

		// 反向守卫 ①：把真实正文里的「1月13日」改成「12月20日」⇒ 终点必须跟着变（证明读的是正文而不是常量）
		const body42342 = detailOf(79942342).content;
		check("（前置）原文含 1月13日", body42342.indexOf("1月13日") >= 0);
		const mutated = body42342.replace("1月13日 5:59", "12月20日 5:59");
		check("（前置）确实改到了", mutated !== body42342);
		const winMut = M.windowsOf(mutated, TZ, Date.parse("2026-12-03T18:00:00+08:00"));
		check("反向守卫①：改夹具日期 ⇒ 解出的终点随之改变（12-20 而非 01-13）",
			winMut.length === 1 && winMut[0].endTs === Date.parse("2026-12-20T05:59:00+08:00") && winMut[0].endTs !== TS_PLANET_LAUNCH,
			JSON.stringify(winMut.map((w) => w.endTs)));
		// 反向守卫 ②：把连接符 `-` 改成 `，` ⇒ 配不成窗口（证明不是"见日期就收"）
		check("反向守卫②：连接符换成逗号 ⇒ 抽不到窗口",
			M.windowsOf(body42342.replace("公测开服后 - 1月13日", "公测开服后，1月13日"), TZ, Date.parse("2026-12-03T18:00:00+08:00")).length === 0);
		// 反向守卫 ③：起点锚换成未知版本锚 ⇒ 起点未知（仓库口径），整条窗口不产出
		check("反向守卫③：「版本更新后」没有已知锚点 ⇒ 不出窗口（起点未知不当已开始）",
			M.windowsOf(body42342.replace("公测开服后", "版本更新后"), TZ, Date.parse("2026-12-03T18:00:00+08:00")).length === 0);
	}

	// ══════════════════════════════════════════════════════════════════════════
	section("因缘精灵 / 星布谷地：抓取器（真抓夹具）");
	{
		setFetchImpl(fixtureImpl);

		// ── hna 卡池：当前一篇「结缘」公告都没有 ⇒ 如实 null（不拿测试公告冒充卡池）──
		const g = await grab(M.fetchHnaGacha, M.HNA_GACHA_URL, NOW_PRE);
		check("hna 卡池：当前未公布 ⇒ null", g.data === null, JSON.stringify(g.data));
		check("hna 卡池：只抓 1 次列表（无候选就不抓详情）", g.reqs.length === 1, String(g.reqs.length));
		check("hna 卡池：请求全部经宿主代理", g.reqs.every((u) => u.startsWith("/api/gacha-calendar-proxy?url=")), g.reqs.join(" | ").slice(0, 160));

		// ── hna 活动：正文档期优先（不是 news_meta 兜底）──
		const ev = await grab(M.fetchHnaEvents, M.HNA_EVENT_URL, NOW_PRE);
		check("hna 活动：外显 = 幸福测试创作内容征集", ev.data && ev.data.event === "【有奖活动】「幸福测试」创作内容征集活动", ev.data && ev.data.event);
		check("hna 活动：档期 = 2026-11-25 00:00 ~ 2027-01-06 23:59", ev.data && ev.data.eventDates === "2026-11-25 00:00 ~ 2027-01-06 23:59", ev.data && ev.data.eventDates);
		check("hna 活动：raw 是正文原文", ev.data && ev.data.eventDatesRaw === "2026年11月25日 - 2027年1月6日 23:59", ev.data && ev.data.eventDatesRaw);
		check("hna 活动：数组 1 条在期活动（ts 为绝对时刻）",
			!!(ev.data && ev.data.events.length === 1 && ev.data.events[0].startTs === Date.parse("2026-11-25T00:00:00+08:00")));
		check("hna 活动：1 列表 + 1 详情（news_meta 粗筛掉往期）", ev.reqs.length === 2, String(ev.reqs.length));

		// ── planet 卡池：开服前 = 未开始（起点未知 ≠ 已开始 的反面：起点明确但不覆盖 now）──
		const gp = await grab(M.fetchPlanetGacha, M.PLANET_GACHA_URL, NOW_PRE);
		check("planet 卡池：开服前 ⇒ null（不提前当当期）", gp.data === null, JSON.stringify(gp.data));
		check("planet 卡池：1 列表 + 4 详情（标题命中 4 篇，未超上限）", gp.reqs.length === 5, String(gp.reqs.length));

		// ── planet 卡池：开服后在期 ──
		const gl = await grab(M.fetchPlanetGacha, M.PLANET_GACHA_URL, NOW_LIVE);
		check("planet 卡池：外显 = 星海唤舟「寻梦星辰」「寻梦星河」", gl.data && gl.data.banner === "星海唤舟「寻梦星辰」「寻梦星河」", gl.data && gl.data.banner);
		check("planet 卡池：档期 = 2026-12-04 09:00 ~ 2027-01-13 05:59", gl.data && gl.data.bannerDates === "2026-12-04 09:00 ~ 2027-01-13 05:59", gl.data && gl.data.bannerDates);
		check("planet 卡池：raw 是源站原文（含「公测开服后」）", gl.data && gl.data.bannerDatesRaw === "2026年12月4日公测开服后 - 1月13日 5:59", gl.data && gl.data.bannerDatesRaw);
		check("planet 卡池：roles 留空（本游戏没有角色卡池）", gl.data && gl.data.roles === "", JSON.stringify(gl.data && gl.data.roles));
		check("planet 卡池：并列 3 个限定池，起始同为开服时刻",
			!!(gl.data && gl.data.gacha.length === 3 && gl.data.gacha.every((x) => x.startTs === TS_PLANET_LAUNCH)),
			gl.data && JSON.stringify(gl.data.gacha.map((x) => x.startTs)));
		check("planet 卡池：三个池的结束时刻各不同（01-05 / 01-13 / 02-24）",
			!!(gl.data && new Set(gl.data.gacha.map((x) => x.endTs)).size === 3), gl.data && JSON.stringify(gl.data.gacha.map((x) => x.endTs)));
		check("planet 卡池：悬停三行 = 三个池名（不含元信息）",
			!!(gl.data && gl.data.bannerHover && gl.data.bannerHover.indexOf("星海唤舟「花野栖居」") >= 0 && gl.data.bannerHover.split("\n").length === 6),
			gl.data && String(gl.data.bannerHover).slice(0, 120));

		// ── planet 活动：内容中台 1263，正文自带档期，1 次请求 ──
		const pev = await grab(M.fetchPlanetEvents, M.PLANET_EVENT_URL, NOW_PRE);
		check("planet 活动：外显 = 预下载开启，10000份杏鲍菇大放送！", pev.data && pev.data.event === "预下载开启，10000份杏鲍菇大放送！", pev.data && pev.data.event);
		check("planet 活动：档期 = 12-01 12:30 ~ 12-25 10:00（「即日起」取发布时刻）", pev.data && pev.data.eventDates === "12-01 12:30 ~ 12-25 10:00", pev.data && pev.data.eventDates);
		check("planet 活动：raw 是正文原文（即日起-2026年12月25日上午10:00）", pev.data && pev.data.eventDatesRaw === "即日起-2026年12月25日上午10:00", pev.data && pev.data.eventDatesRaw);
		check("planet 活动：数组 2 条在期（预下载 / 好星友）", !!(pev.data && pev.data.events.length === 2), pev.data && String(pev.data.events.length));
		check("planet 活动：只 1 次请求（正文自带档期，不抓详情）", pev.reqs.length === 1, String(pev.reqs.length));
	}

	// ══════════════════════════════════════════════════════════════════════════
	section("因缘精灵 / 星布谷地：结构异常必须抛错（不静默成「未公布」）");
	{
		// 米游社列表：retcode ≠ 0 ⇒ 抛
		setFetchImpl(rawJsonImpl(JSON.stringify({ retcode: -1, message: "bad", data: null })));
		let threw = null;
		try { await M.fetchHnaGacha(M.HNA_GACHA_URL, undefined, TZ, NOW_PRE); } catch (e) { threw = e; }
		check("米游社 retcode≠0 ⇒ 卡池抓取器抛错", !!threw && /miyoushe-retcode/.test(String(threw.message)), threw && threw.message);

		// 米游社列表：结构缺 data.list ⇒ 抛
		threw = null;
		setFetchImpl(rawJsonImpl(JSON.stringify({ retcode: 0, data: {} })));
		try { await M.fetchPlanetGacha(M.PLANET_GACHA_URL, undefined, TZ, NOW_PRE); } catch (e) { threw = e; }
		check("米游社列表缺 list ⇒ 抓取器抛错", !!threw && /miyoushe-bad-list/.test(String(threw.message)), threw && threw.message);

		// 内容中台活动：retcode ≠ 0 ⇒ 抛
		threw = null;
		setFetchImpl(rawJsonImpl(JSON.stringify({ retcode: 1001, message: "no", data: null })));
		try { await M.fetchPlanetEvents(M.PLANET_EVENT_URL, undefined, TZ, NOW_PRE); } catch (e) { threw = e; }
		check("内容中台 retcode≠0 ⇒ 活动抓取器抛错", !!threw && /planet-cms-retcode/.test(String(threw.message)), threw && threw.message);

		// 内容中台活动：data.list 不是数组 ⇒ 抛
		threw = null;
		setFetchImpl(rawJsonImpl(JSON.stringify({ retcode: 0, data: { list: null } })));
		try { await M.fetchPlanetEvents(M.PLANET_EVENT_URL, undefined, TZ, NOW_PRE); } catch (e) { threw = e; }
		check("内容中台 data.list 不是数组 ⇒ 活动抓取器抛错", !!threw && /planet-cms-bad-list/.test(String(threw.message)), threw && threw.message);

		// 合法但为空：列表 0 条 ⇒ null（"没内容"不是"抓取失败"）
		setFetchImpl(rawJsonImpl(JSON.stringify({ retcode: 0, data: { list: [] } })));
		const empty = await M.fetchHnaGacha(M.HNA_GACHA_URL, undefined, TZ, NOW_PRE);
		check("列表为空 ⇒ 如实 null（不是抛错）", empty === null, JSON.stringify(empty));
	}

	// ══════════════════════════════════════════════════════════════════════════
	section("因缘精灵 / 星布谷地：夹具是「真抓」（meta 记录 url/status/capturedAt）");
	{
		const names = ["hna-news-type1-1203", "hna-news-type2-1203", "hna-post-79769456-1203", "hna-post-76687258-1203",
			"planet-news-type3-1203", "planet-post-79942342-1203", "planet-post-79919056-1203", "planet-post-79911558-1203", "planet-cms-events-1203"];
		for (const n of names) {
			const metaFile = path.join(FIXTURES, n, "response.txt.meta.json");
			check(`${n}：meta 存在且 HTTP 200 + capturedAt`, existsSync(metaFile) && (() => {
				const m = JSON.parse(readFileSync(metaFile, "utf8"));
				return m.status === 200 && typeof m.url === "string" && /^https:\/\//.test(m.url) && typeof m.capturedAt === "string" && m.capturedAt.length >= 10;
			})());
		}
	}
}