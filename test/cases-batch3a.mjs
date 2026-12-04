// test/cases-batch3a.mjs —— 崩坏：因缘精灵（hna）/ 星布谷地（planet）离线用例（2026-12-03 接入）
//
// 覆盖五件事：
//   ① 登记字段：两个新条目（名字 / tz / 卡池源 / 活动源 / 图标）与两张抓取器表；
//   ② 纯函数：`ns_mn_windowsOf`（中文月日 / 全角冒号 / 「即日起」/「公测开服后」锚点 / 跨年）
//      + 星布谷地外观限定池的池名拼装（「星海唤舟」+「套装部件」）+ 活动名前缀清洗；
//   ③ 抓取器（**全部走真抓夹具**，禁真网络）：hna 卡池当前无公告 ⇒ null /
//      hna 活动 / planet 卡池（开服前 ⇒ null、开服后在期）/ planet 活动（内容中台 1263）；
  //   ⑥ 2026-12-05（公测后）：planet 两侧默认源换成**游戏内公告 1264**（正文内联、各 1 次请求）；
  //      米游社资讯（type=3）降卡池备选；1263 活动频道退役（新增 announcement 用例；旧资讯照旧作备选回归）。
//   ④ 反向守卫 + 结构异常：改掉夹具里的档期 ⇒ 断言变红；响应结构损坏 ⇒ 抓取器抛错
//      （不静默降级成「未公布」）；请求预算（列表 1 次 + 详情上限 5 篇，全部经宿主代理）与夹具 meta；
//   ⑤ 2026-12-03 第二轮「完善」（夹具 hna-news-type3-1203 / planet-news-type3-ps50-1203 /
//      planet-cms-news-all-1203 / planet-cms-announcement-1203 /
//      planet-post-79941717-ratelimit-1203 = 详情被限流时的真实响应，钉「单篇失败不拖垮整侧」）：
//        · hna 卡池入口复核（type=3 资讯也没有结缘池档期 ⇒ 保留 type=1 默认源、推荐不改可见性）；
//        · 活动名前缀清洗（`【有奖活动】`/`【已开奖】` 属于平台状态标记，剥掉）+ 同名同档期去重；
//        · planet 卡池列表 page_size=20 ⇒ 50（`page=2` 不生效；长池会被挤出列表）+ 并列池去重；
//        · planet 活动**不并** 1262/1264（在期活动与 1263 完全重合，其余是 FAQ/公告）+ 开服锚点证据（FAQ 原文）。
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { check, section, fixtureBody, setFetchImpl, useFixtures } from "./harness.mjs";
import { T } from "./load.mjs";

const M = T.parsers["mihoyo-new"];
const TZ = M.TZ;
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FIXTURES = path.join(HERE, "fixtures");
// 固定时刻：开服前一晚 / 开服后（星布谷地限定池 2026-12-04 09:00 开池）/ 三个并列池全过期之后
const NOW_PRE = Date.parse("2026-12-03T20:00:00+08:00");
const NOW_LIVE = Date.parse("2026-12-04T10:00:00+08:00");
const NOW_AFTER_ALL = Date.parse("2027-03-01T12:00:00+08:00");
const TS_PLANET_LAUNCH = Date.parse("2026-12-04T09:00:00+08:00");
// 内容中台频道 URL（1263 是默认活动源；1262 NEWS_ALL / 1264 ANNOUNCEMENT 只作本轮"不并"的证据夹具）
const CMS_LIST_URL = (chan) => `https://api-takumi-static.mihoyo.com/content_v2_user/app/26702175a73c4f67/getContentList?iChanId=${chan}&iPage=1&iPageSize=20&sLangKey=zh-cn`;
const PLANET_1263_URL = CMS_LIST_URL(1263);
// hna 版区 `type=3` 资讯频道（第二轮复核用：证明卡池侧没有档期可接）
const HNA_INFO_URL = "https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=9&type=3&page_size=20";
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
		check("hna 已登记且默认不展示（2026-12-03 用户指定；出厂隐藏）", !!hna && hna.defaultHidden === true, JSON.stringify(hna && hna.defaultHidden));
		check("hna 名字 = 崩坏：因缘精灵（官网标题写法）", hna.name === "崩坏：因缘精灵", hna.name);
		check("hna tz = Asia/Shanghai", hna.tz === "Asia/Shanghai", hna.tz);
		check("hna 卡池源 = 米游社公告 + gids=9&type=1", hna.source === "米游社公告" && /gids=9&type=1&page_size=20$/.test(hna.url), hna.source + " " + hna.url);
		check("hna 活动源 = 米游社公告 + gids=9&type=2", hna.eventSource === "米游社公告" && /gids=9&type=2&page_size=20$/.test(hna.eventUrl), hna.eventSource + " " + hna.eventUrl);
		check("hna 图标是 App Store 的官方图标", /^https:\/\/is1-ssl\.mzstatic\.com\/image\/thumb\//.test(hna.icon), hna.icon);

		const planet = T.SOURCES.find((s) => s.id === "planet");
		check("planet 已登记且默认不展示（2026-12-03 用户指定；出厂隐藏）", !!planet && planet.defaultHidden === true, JSON.stringify(planet && planet.defaultHidden));
		check("planet 名字 = 星布谷地", planet.name === "星布谷地", planet.name);
		check("planet tz = Asia/Shanghai", planet.tz === "Asia/Shanghai", planet.tz);
		// 2026-12-04 公测后（用户「找游戏内公告」）：两侧默认源都改成内容中台**公告频道 1264**（正文内联）。
		check("planet 卡池源 = 官方公告（游戏内公告 1264；iPageSize=100）",
			planet.source === "官方公告" && /iChanId=1264/.test(planet.url) && /iPageSize=100/.test(planet.url),
			planet.source + " " + planet.url);
		const planetAlt = Array.isArray(planet.altSources) ? planet.altSources[0] : null;
		check("planet 卡池备选 = 米游社公告（资讯 type=3 / page_size=50 / 旧抓取器）",
			!!planetAlt && planetAlt.label === "米游社公告"
			&& /gids=10&type=3&page_size=50$/.test(planetAlt.url)
			&& planetAlt.fetcher === "planet-miyoushe-info",
			planetAlt && JSON.stringify(planetAlt));
		check("planet 活动源 = 官方公告 + **同一条** 1264 列表", planet.eventSource === "官方公告" && planet.eventUrl === planet.url, planet.eventSource + " " + planet.eventUrl);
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
		const cms = JSON.parse(fixtureBody(PLANET_1263_URL)).data.list;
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

		// ── 活动名前缀清洗（第二轮）：平台「体裁/状态」前缀不属于活动名 ──
		check("活动名前缀①：`【有奖活动】` 剥掉",
			M.hnaEventName("【有奖活动】「幸福测试」创作内容征集活动") === "「幸福测试」创作内容征集活动",
			M.hnaEventName("【有奖活动】「幸福测试」创作内容征集活动"));
		check("活动名前缀②：`【已开奖】` 同样剥掉（同一活动换了状态还是同一个名字）",
			M.hnaEventName("【已开奖】因缘集会丨珠理") === "因缘集会丨珠理", M.hnaEventName("【已开奖】因缘集会丨珠理"));
		check("活动名前缀③：没有前缀的标题原样不动（不造词、不误伤）",
			M.hnaEventName("星布谷地×新华网 | 首期助农直播即将开启") === "星布谷地×新华网 | 首期助农直播即将开启");
		check("活动名前缀④：剥完为空 ⇒ 回退原标题（绝不产出空名）",
			M.hnaEventName("【有奖活动】") === "【有奖活动】", M.hnaEventName("【有奖活动】"));
		check("活动名前缀⑤：清洗是幂等的（不会二次削名）",
			M.hnaEventName(M.hnaEventName("【有奖活动】「幸福测试」创作内容征集活动")) === "「幸福测试」创作内容征集活动");

		// ── 限定池名拼装加固（第二轮）：商店名/部件名都读正文；取不到商店名退回标题原文 ──
		const body19056 = detailOf(79919056).content;
		const subj19056 = detailOf(79919056).subject;
		check("池名①：部件名随正文变（反向守卫 —— 把商店句里的「乌有雨」改成「乌有雨II」⇒ banner 跟着变）",
			(() => {
				// 只改**商店句之后**那一处（前文清单里也有「乌有雨」，解析器按设计只取商店句之后的部件名）
				const mut = body19056.replace("「云摇晴空」、「乌有雨」服饰套装", "「云摇晴空」、「乌有雨II」服饰套装");
				return mut !== body19056 && M.planetPoolsOf(subj19056, mut, TZ, Date.parse("2026-12-03T18:00:00+08:00"))[0].banner
					=== "星海唤舟「云摇晴空」「乌有雨II」「露芽星」";
			})(), JSON.stringify(M.planetPoolsOf(subj19056, body19056, TZ, Date.parse("2026-12-03T18:00:00+08:00")).map((x) => x.banner)));
		check("池名②：商店名句式外推（`限时上新` → `限时开售`）仍能取到商店名（不改变实测三篇的结果）",
			(() => {
				const mut = body19056.replace("」限时上新", "」限时开售");
				return mut !== body19056 && M.planetPoolsOf(subj19056, mut, TZ, Date.parse("2026-12-03T18:00:00+08:00"))[0].banner
					=== "星海唤舟「云摇晴空」「乌有雨」「露芽星」";
			})());
		check("池名③：删掉商店句 ⇒ banner 退回公告标题原文（不硬编名字、不留空串）",
			(() => {
				const mut = body19056.replace("「星海唤舟」限时上新，", "");
				const p = mut !== body19056 ? M.planetPoolsOf(subj19056, mut, TZ, Date.parse("2026-12-03T18:00:00+08:00")) : [];
				return p.length === 1 && p[0].banner === subj19056;
			})());

		// ── 未来一期（绝对日期窗口）的形状演练：把本期「公测开服后」换成绝对起止 ⇒ 照常出池 ──
		const body11558 = detailOf(79911558).content;
		const future = body11558.replace("2026年12月4日公测开服后 - 2027年2月24日 5:29:59", "2027年3月1日 10:00 - 2027年4月10日 5:59");
		check("（前置）未来期演练确实改到了档期", future !== body11558);
		const pFut = M.planetPoolsOf(detailOf(79911558).subject, future, TZ, Date.parse("2027-02-20T12:00:00+08:00"));
		check("未来期①：绝对日期窗口照常解析（2027-03-01 10:00 ~ 2027-04-10 05:59）",
			pFut.length === 1 && pFut[0].startTs === Date.parse("2027-03-01T10:00:00+08:00") && pFut[0].endTs === Date.parse("2027-04-10T05:59:00+08:00"),
			JSON.stringify(pFut.map((x) => [x.startTs, x.endTs])));
		check("未来期②：池名仍 = 星海唤舟「花野栖居」（部件名不依赖档期形状）",
			pFut.length === 1 && pFut[0].banner === "星海唤舟「花野栖居」", JSON.stringify(pFut.map((x) => x.banner)));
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
		// ⚠️ 2026-12-03 第二轮差异登记（活动名前缀清洗）：外显从 `【有奖活动】「幸福测试」创作内容征集活动`
		//    变成 `「幸福测试」创作内容征集活动` —— **只**变了名字字段，档期/raw/ts/条数逐字不变（见下面各条）。
		const ev = await grab(M.fetchHnaEvents, M.HNA_EVENT_URL, NOW_PRE);
		check("（逐字证明）夹具标题原文带平台前缀：`【有奖活动】「幸福测试」创作内容征集活动`",
			detailOf(79769456).subject === "【有奖活动】「幸福测试」创作内容征集活动", detailOf(79769456).subject);
		check("hna 活动：外显名剥掉平台前缀（名字是名字）=「幸福测试」创作内容征集活动",
			ev.data && ev.data.event === "「幸福测试」创作内容征集活动", ev.data && ev.data.event);
		check("hna 活动：数组里的 title 同样已清洗（不是只清洗外显）",
			!!(ev.data && ev.data.events.length === 1 && ev.data.events[0].title === "「幸福测试」创作内容征集活动"),
			ev.data && JSON.stringify(ev.data.events.map((x) => x.title)));
		check("hna 活动：档期 = 2026-11-25 00:00 ~ 2027-01-06 23:59", ev.data && ev.data.eventDates === "2026-11-25 00:00 ~ 2027-01-06 23:59", ev.data && ev.data.eventDates);
		check("hna 活动：raw 是正文原文", ev.data && ev.data.eventDatesRaw === "2026年11月25日 - 2027年1月6日 23:59", ev.data && ev.data.eventDatesRaw);
		check("hna 活动：数组 1 条在期活动（ts 为绝对时刻）",
			!!(ev.data && ev.data.events.length === 1 && ev.data.events[0].startTs === Date.parse("2026-11-25T00:00:00+08:00")));
		check("hna 活动：1 列表 + 1 详情（news_meta 粗筛掉往期）", ev.reqs.length === 2, String(ev.reqs.length));
		// 反向守卫：活动开跑之前（11-01）⇒ 未开始 ≠ 当期，如实 null（不提前当在期）
		const evPre = await grab(M.fetchHnaEvents, M.HNA_EVENT_URL, Date.parse("2026-11-01T12:00:00+08:00"));
		check("hna 活动：活动开始前 ⇒ null（未开始 ≠ 在期）", evPre.data === null, JSON.stringify(evPre.data));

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
		// ⚠️ 并列条（addition）的 ts 由悬停文本反生成 —— 只到分钟（`MM-DD HH:MM` 口径），
		// 所以 01-05 的 `:59:59` / 02-24 的 `:29:59` 在这里落到整分，这是既有显示层口径、不是本轮改动。
		check("planet 卡池：并列池按结束时间升序（01-05 → 01-13 → 02-24，与 poolHoverOrderOf 同口径）",
			!!(gl.data && gl.data.gacha.map((x) => x.endTs).join() === [
				Date.parse("2027-01-05T05:59:00+08:00"),
				Date.parse("2027-01-13T05:59:00+08:00"),
				Date.parse("2027-02-24T05:29:00+08:00")
			].join()), gl.data && JSON.stringify(gl.data.gacha.map((x) => x.endTs)));

		// ── planet 卡池：单篇详情被限流不影响其它候选 ──
		// 夹具 planet-post-79941717-ratelimit-1203 是**限流时的真实响应**（HTTP 200 + retcode 1034）：
		// 4 篇候选里那一篇抓不到正文，其余 3 篇照常出数（上面 3 个池）—— 一侧数据不该被一条失败拖垮。
		const rl = JSON.parse(fixtureBody("https://bbs-api.miyoushe.com/post/wapi/getPostFull?post_id=79941717"));
		check("planet 卡池：单篇详情被限流（retcode 1034）⇒ 其它候选照常出数（仍是 3 个池）",
			rl.retcode === 1034 && !!gl.data && gl.data.gacha.length === 3,
			"retcode=" + rl.retcode + " pools=" + (gl.data && gl.data.gacha.length));

		// ── 并列池去重（反向守卫）：把「概念PV」的详情 URL 覆盖成同一篇「实机展示」夹具 ──
		// ⇒ 模拟"同一期池子被两篇资讯重复描述"：不去重会出现 4 个池 / 8 行悬停；去重后仍是 3 个池 / 6 行。
		// （只覆盖 URL → 夹具路径，不改任何真夹具。）
		useFixtures({ "https://bbs-api.miyoushe.com/post/wapi/getPostFull?post_id=79941717": "planet-post-79942342-1203/response.txt" });
		const gDup = await M.fetchPlanetGacha(M.PLANET_GACHA_URL, undefined, TZ, NOW_LIVE);
		check("反向守卫：同一期池子被两篇资讯重复描述 ⇒ 去重后仍 3 个池、悬停 6 行（未去重会是 4/8）",
			!!(gDup && gDup.gacha.length === 3 && gDup.bannerHover && gDup.bannerHover.split("\n").length === 6),
			gDup && JSON.stringify(gDup.gacha.map((x) => x.endTs)));
		check("反向守卫：去重后外显仍是「寻梦星辰」（被重复描述的是同一口池，不是换主条）",
			!!(gDup && gDup.banner === "星海唤舟「寻梦星辰」「寻梦星河」"), gDup && gDup.banner);
		setFetchImpl(fixtureImpl);   // 还原本段用的夹具 transport（后面还要按请求数断言）

		// ── planet 卡池：三个并列池全部到期后 ⇒ 如实 null（不拿过期档期顶当期）──
		const gAfter = await grab(M.fetchPlanetGacha, M.PLANET_GACHA_URL, NOW_AFTER_ALL);
		check("planet 卡池：并列池全部过期 ⇒ null（不硬凑过期档期）", gAfter.data === null, JSON.stringify(gAfter.data));

		// ── planet 公告源（1264）：卡池 4 个限定池 / 活动说明，各 1 次请求 ──
		const ap = await grab(M.fetchPlanetAnnouncementGacha, M.PLANET_ANNOUNCEMENT_URL, NOW_PRE);
		check("planet 公告卡池：开服前 ⇒ null（不提前当当期）", ap.data === null, JSON.stringify(ap.data));
		check("planet 公告卡池：开服前也只 1 次请求（正文内联，不抓详情）", ap.reqs.length === 1, String(ap.reqs.length));
		const al = await grab(M.fetchPlanetAnnouncementGacha, M.PLANET_ANNOUNCEMENT_URL, NOW_LIVE);
		check("planet 公告卡池：外显 = 星海唤舟「寻梦星辰」「寻梦星河」", !!al.data && al.data.banner === "星海唤舟「寻梦星辰」「寻梦星河」", al.data && al.data.banner);
		check("planet 公告卡池：档期 = 2026-12-04 09:00 ~ 2027-01-13 05:59", !!al.data && al.data.bannerDates === "2026-12-04 09:00 ~ 2027-01-13 05:59", al.data && al.data.bannerDates);
		check("planet 公告卡池：raw = 公告正文原文（含秒）", !!al.data && al.data.bannerDatesRaw === "2026年12月4日公测开服后 - 2027年1月13日 5:59:59", al.data && al.data.bannerDatesRaw);
		check("planet 公告卡池：4 个在期池、起始同为开服时刻", !!(al.data && al.data.gacha.length === 4 && al.data.gacha.every((x) => x.startTs === TS_PLANET_LAUNCH)), al.data && JSON.stringify(al.data.gacha.map((x) => x.startTs)));
		check("planet 公告卡池：悬停 4 行池名 + 4 行档期（不含元信息）", !!(al.data && al.data.bannerHover && al.data.bannerHover.split("\n").length === 8 && al.data.bannerHover.indexOf("星海唤舟「花野栖居」") >= 0), al.data && String(al.data.bannerHover).slice(0, 160));
		check("planet 公告卡池：只 1 次请求（正文内联，不抓详情）", al.reqs.length === 1, String(al.reqs.length));
		const aAfter = await grab(M.fetchPlanetAnnouncementGacha, M.PLANET_ANNOUNCEMENT_URL, NOW_AFTER_ALL);
		check("planet 公告卡池：四个池全部过期 ⇒ null（不硬凑过期档期）", aAfter.data === null, JSON.stringify(aAfter.data));

		// 活动说明：`「X」活动说明` 才收；「永久开放」不算当期（windowsOf 不产出窗口）。
		const aePre = await grab(M.fetchPlanetAnnouncementEvents, M.PLANET_ANNOUNCEMENT_URL, NOW_PRE);
		check("planet 公告活动：开服前 ⇒ null（「致种星人的一封信」12-04 09:00 才开始）", aePre.data === null, JSON.stringify(aePre.data));
		const ae = await grab(M.fetchPlanetAnnouncementEvents, M.PLANET_ANNOUNCEMENT_URL, NOW_LIVE);
		check("planet 公告活动：外显 = 致种星人的一封信", !!ae.data && ae.data.event === "致种星人的一封信", ae.data && ae.data.event);
		check("planet 公告活动：档期 = 2026-12-04 09:00 ~ 2027-01-03 05:59", !!ae.data && ae.data.eventDates === "2026-12-04 09:00 ~ 2027-01-03 05:59", ae.data && ae.data.eventDates);
		check("planet 公告活动：raw = 正文原文（含 UTC+8）", !!ae.data && ae.data.eventDatesRaw === "2026年12月4日 公测开服后~2027年1月3日 5:59:59", ae.data && ae.data.eventDatesRaw);
		check("planet 公告活动：数组只有「致种星人的一封信」1 条（有限档期）",
			!!(ae.data && ae.data.events.length === 1 && ae.data.events[0].title === "致种星人的一封信"
				&& ae.data.events[0].startTs === Date.parse("2026-12-04T09:00:00+08:00")
				// 解析器只到分钟（源站原文的 :59 秒不参与 ts）
				&& ae.data.events[0].endTs === Date.parse("2027-01-03T05:59:00+08:00")),
			ae.data && JSON.stringify(ae.data.events));
		check("planet 公告活动：永久开放的两篇（树下七日七盏茶 / 种星成长礼）被忽略（用户 2026-12-05 口径）",
			!!(ae.data && ae.data.events.every((x) => x.title !== "树下七日七盏茶" && x.title !== "种星成长礼"))
			&& !!ae.data && ae.data.eventDates !== "长期" && ae.data.eventDates.indexOf("2027-01-03") > 0,
			ae.data && JSON.stringify({ titles: ae.data.events.map((x) => x.title), dates: ae.data.eventDates }));
		check("planet 公告活动：只 1 次请求（正文内联）", ae.reqs.length === 1, String(ae.reqs.length));

		// 反向守卫（纯函数）：公告标题里的部件名优先 —— 拿正文那套取法会掺进「奇物星布」等无关引号。
		{
			const p = M.planetPoolsOf("「星海唤舟」限时上新：「云摇晴空」「乌有雨」服饰套装限时上新！", "「星海唤舟」即将限时上新！获得「云摇晴空」「乌有雨」，可换「奇物星布」「奇迹花车广播」。\n⭐活动时间⭐\n2026年12月4日公测开服后—2027年1月5日 5:59:59", TZ, Date.parse("2026-12-03T17:08:00+08:00"));
			check("planet 公告池名：只取标题引号里的部件（不把正文「奇物星布」等混进来）", p.length === 1 && p[0].banner === "星海唤舟「云摇晴空」「乌有雨」", JSON.stringify(p.map((x) => x.banner)));
		}
	}

	// ══════════════════════════════════════════════════════════════════════════
	section("因缘精灵：卡池入口复核（第二轮）—— type=3 资讯里也没有结缘池档期");
	{
		// 米游社 hna 版区只有 1/2/3 三个分类（`type=4` 实测 `retcode:1001`「未指定类型」）。
		// type=3（资讯）是最新资讯流：WIKI 试运行 / 幸福测试开启 / 充值返还 / 常见问题 / 实机演示…
		const info = JSON.parse(fixtureBody(HNA_INFO_URL)).data.list;
		check("hna 资讯频道实测 20 条", info.length === 20, String(info.length));
		check("hna 资讯频道最上面是「因缘资料站」WIKI 试运行公告（确实是资讯流，不是公告流）",
			info[0] && info[0].post.subject === "「因缘资料站」WIKI试运行公告", info[0] && info[0].post.subject);
		check("hna 资讯频道覆盖到「幸福测试」正式开启（不是空频道，确实扫过）",
			info.some((x) => x.post.subject === "「幸福测试」正式开启！"));
		// 卡池侧候选口径（与 ns_mn_fetchHnaGacha 的过滤完全一致）：标题含「结缘」且不是测试/资格类
		const cands = info.filter((x) => /结缘/.test(x.post.subject)
			&& !/测试|资格|招募|返还|外挂|交易|小助手|概率公示|规则/.test(x.post.subject));
		check("hna 资讯频道里没有可成池的「结缘」候选 ⇒ 接它也不会出卡池（0 条）",
			cands.length === 0, cands.map((x) => x.post.subject).join(" | "));
		// 反向守卫：把资讯频道当卡池源喂给抓取器 ⇒ 仍然 null（没有档期就是没有，不硬凑）
		setFetchImpl(fixtureImpl);
		const gi = await grab(M.fetchHnaGacha, HNA_INFO_URL, NOW_PRE);
		check("反向守卫：把 type=3 资讯当卡池源 ⇒ 仍然 null", gi.data === null, JSON.stringify(gi.data));
		check("反向守卫：此时只抓 1 次列表、0 篇详情（没有候选就不浪费请求）", gi.reqs.length === 1, String(gi.reqs.length));

		// 活动侧的另一半：type=1（公告）里也没有活动候选 ⇒ 活动仍只收 type=2（不并公告频道）
		const annList = JSON.parse(fixtureBody(M.HNA_GACHA_URL)).data.list;
		const evCands = annList.filter((x) => /活动|征集|有奖|签到|福利|赛事|话题|抽奖|集会|对战|限时|开奖/.test(x.post.subject));
		check("hna 公告（type=1，16 条）里 0 条活动候选 ⇒ 活动侧不并 type=1（仍只收 type=2）",
			evCands.length === 0, evCands.map((x) => x.post.subject).join(" | "));
	}

	// ══════════════════════════════════════════════════════════════════════════
	section("星布谷地：游戏内公告（1264）—— 开服锚点证据 + 公告内容形态");
	{
		setFetchImpl(fixtureImpl);
		const ann = JSON.parse(fixtureBody(M.PLANET_ANNOUNCEMENT_URL)).data.list;
		// 开服锚点证据：1264 的《公测常见问题答疑》原文逐字给出 2026-12-04 09:00（NS_MN_PLANET_LAUNCH_TS 的来源）
		const faq = ann.find((x) => x.iInfoId === 167456);
		check("1264 里有《星布谷地》公测常见问题答疑（iInfoId=167456）", !!faq, faq && faq.sTitle);
		const faqPlain = String(faq && faq.sContent || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
		check("（逐字证据）FAQ 原文：\`《星布谷地》将于2026年12月4日 9:00在 PC、Android 和 iOS 平台同步上线\`",
			faqPlain.indexOf("《星布谷地》将于2026年12月4日 9:00在 PC、Android 和 iOS 平台同步上线") >= 0,
			faqPlain.slice(Math.max(0, faqPlain.indexOf("将于") - 12), faqPlain.indexOf("同步上线") + 5));
		check("开服锚点常量 = 2026-12-04 09:00（+08），与 FAQ 原文一致",
			M.PLANET_LAUNCH_TS === Date.parse("2026-12-04T09:00:00+08:00") && M.PLANET_LAUNCH_TS === TS_PLANET_LAUNCH,
			String(M.PLANET_LAUNCH_TS));
		// 公测后公告形态：4 篇「星海唤舟」限时上新 + 3 篇「X」活动说明（正文内联）
		const pools = ann.filter((x) => /限时上新/.test(x.sTitle || ""));
		check("1264 有 4 篇「星海唤舟」限时上新公告（服饰 2 篇 + 家具 2 篇）",
			pools.length === 4 && pools.every((x) => String(x.sContent || "").length > 500), String(pools.length));
		const evs = ann.filter((x) => /^「[^」]+」\s*活动说明$/.test(x.sTitle || ""));
		check("1264 有 3 篇「X」活动说明（致种星人 / 树下七日七盏茶 / 种星成长礼）", evs.length === 3, String(evs.length));
		check("公告正文内联（sContent 非空），不再需要逐篇详情请求", pools[0] && String(pools[0].sContent || "").indexOf("活动时间") >= 0);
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
		try { await M.fetchPlanetAnnouncementEvents(M.PLANET_ANNOUNCEMENT_URL, undefined, TZ, NOW_PRE); } catch (e) { threw = e; }
		check("内容中台 retcode≠0 ⇒ 公告活动抓取器抛错", !!threw && /planet-cms-retcode/.test(String(threw.message)), threw && threw.message);

		// 内容中台活动：data.list 不是数组 ⇒ 抛
		threw = null;
		setFetchImpl(rawJsonImpl(JSON.stringify({ retcode: 0, data: { list: null } })));
		try { await M.fetchPlanetAnnouncementEvents(M.PLANET_ANNOUNCEMENT_URL, undefined, TZ, NOW_PRE); } catch (e) { threw = e; }
		check("内容中台 data.list 不是数组 ⇒ 公告活动抓取器抛错", !!threw && /planet-cms-bad-list/.test(String(threw.message)), threw && threw.message);

		// 合法但为空：列表 0 条 ⇒ null（"没内容"不是"抓取失败"）
		setFetchImpl(rawJsonImpl(JSON.stringify({ retcode: 0, data: { list: [] } })));
		const empty = await M.fetchHnaGacha(M.HNA_GACHA_URL, undefined, TZ, NOW_PRE);
		check("列表为空 ⇒ 如实 null（不是抛错）", empty === null, JSON.stringify(empty));
	}

	// ══════════════════════════════════════════════════════════════════════════
	section("因缘精灵 / 星布谷地：夹具是「真抓」（meta 记录 url/status/capturedAt）");
	{
		const names = ["hna-news-type1-1203", "hna-news-type2-1203", "hna-post-79769456-1203", "hna-post-76687258-1203",
			"planet-news-type3-1203", "planet-post-79942342-1203", "planet-post-79919056-1203", "planet-post-79911558-1203", "planet-cms-events-1203",
			// 第二轮（2026-12-03）新增：hna 资讯频道复核 / planet 卡池列表 page_size=50 /
			// 内容中台 1262（NEWS_ALL）与 1264（ANNOUNCEMENT）的"不并"证据 + 开服锚点原文
			"hna-news-type3-1203", "planet-news-type3-ps50-1203", "planet-post-79941717-ratelimit-1203",
			"planet-cms-news-all-1203", "planet-cms-announcement-1203"];
		for (const n of names) {
			const metaFile = path.join(FIXTURES, n, "response.txt.meta.json");
			check(`${n}：meta 存在且 HTTP 200 + capturedAt`, existsSync(metaFile) && (() => {
				const m = JSON.parse(readFileSync(metaFile, "utf8"));
				return m.status === 200 && typeof m.url === "string" && /^https:\/\//.test(m.url) && typeof m.capturedAt === "string" && m.capturedAt.length >= 10;
			})());
		}
	}
}