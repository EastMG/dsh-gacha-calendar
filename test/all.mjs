// next-sources/test/all.mjs —— 统一门禁：聚合注册表守卫 + 全部批次的离线用例
//
// 用法：node test/all.mjs          （离线跑夹具，**这是门禁**）
//       node test/all.mjs --live   （打真实网络抽检夹具是否过期，**不作为门禁**）
//
// 为什么单独一个入口而不是把各批塞进 run.mjs：
//   各批用例都会 `useFixtures()`（把全局 fetch 换成夹具实现），串在一个进程里跑最省事、
//   也避免"谁先 import 谁就定了 fetch 实现"的隐式耦合。run.mjs 保留为 P5X 的早期入口。

import { check, section, summary, listFixtures, counts } from "./harness.mjs";
import { NEXT_SOURCES, stats } from "./registry-shim.mjs";
import { EXTRA_GACHA_FETCHERS, EXTRA_EVENT_FETCHERS } from "./registry-shim.mjs";

import runP5x from "./cases-p5x.mjs";
import runB1 from "./cases-b1.mjs";
import runB2 from "./cases-b2.mjs";
import runB3 from "./cases-b3.mjs";
import runP4 from "./cases-p4.mjs";
import runP5 from "./cases-p5.mjs";
import runP6 from "./cases-p6.mjs";
import runP7 from "./cases-p7.mjs";
import runP8 from "./cases-p8.mjs";
import runP9 from "./cases-p9.mjs";
import runBa from "./cases-ba.mjs";
import runPw from "./cases-pw.mjs";
import runManjuu from "./cases-manjuu.mjs";
import runUmaGt from "./cases-uma-gt.mjs";
import runArknightsClaim from "./cases-arknights-claim.mjs";
import runArknightsTimeline from "./cases-arknights-timeline.mjs";
import runRuleLint from "./cases-rule-lint.mjs";
import runTz from "./cases-tz.mjs";
import runTicker from "./cases-ticker.mjs";
import runSidebarCustom from "./cases-sidebar-custom.mjs";
import runRemind from "./cases-remind.mjs";
import runHealth from "./cases-health.mjs";
import runReadme from "./cases-readme.mjs";
import runCore from "./cases-core.mjs";
import runStar from "./cases-star.mjs";
import runFilter from "./cases-filter.mjs";
import runIcs from "./cases-ics.mjs";
import runRefresh from "./cases-refresh.mjs";
import runSettingsJump from "./cases-settings-jump.mjs";
import runSettingsCopy from "./cases-settings-copy.mjs";
import runSources from "./cases-sources.mjs";
import runBwikiCors from "./cases-bwiki-cors.mjs";
import runP3 from "./cases-p3.mjs";
import runP4Flat from "./cases-p4flat.mjs";
import runCategory from "./cases-category.mjs";
import runNew5 from "./cases-new5.mjs";
import runWdHlr from "./cases-wd-hlr.mjs";
import runPengpengEvent from "./cases-pengpeng-event.mjs";
import runHsrOfficial from "./cases-hsr-official.mjs";
import runZzzBwiki from "./cases-zzz-bwiki.mjs";
import runScrapeFail from "./cases-scrape-fail.mjs";
import runUmaTw, { runUmaKr } from "./cases-uma-tw.mjs";
import runBatch2 from "./cases-batch2.mjs";
import runBatch4 from "./cases-batch4.mjs";
import runBatch5 from "./cases-batch5.mjs";
import runBd2Event from "./cases-bd2-event.mjs";
import runHlGacha from "./cases-hl-gacha.mjs";
import runBatch6 from "./cases-batch6.mjs";
import runOnGlobalSpica from "./cases-ournotes-global-spica.mjs";
import runBomHook from "./cases-bom-hook.mjs";
import runDisplayName from "./cases-display-name.mjs";
import runWuwa20261126 from "./cases-wuwa-20261126.mjs";
import runCytqMaintenance from "./cases-cytq-maintenance.mjs";
import runBatch3a from "./cases-batch3a.mjs";
import runBnbPlaceholder from "./cases-bnb-placeholder.mjs";
import runScheduleExport from "./cases-schedule-export.mjs";
import runSilver from "./cases-silver.mjs";

const LIVE = process.argv.includes("--live");

//#region 聚合注册表守卫（在任何批次 useFixtures() 之前先跑，纯结构检查）
section("聚合注册表（全部批次合并后）");
{
	const st = stats();
	check("来源总数 ≥ 10", st.sources >= 10, String(st.sources));
	check("各批次都合并进来了（含 p5x）", st.ids.includes("p5x") && st.ids.includes("fgo") && st.ids.includes("bandori"), st.ids.join(","));
	check("id 全局无重复（registry.js 会抛错，这里再守一道）", new Set(st.ids).size === st.ids.length, st.ids.join(","));
	// 每个来源：tz 合法 + 至少一侧 + 每侧四要素齐备
	const TZ_OK = (t) => typeof t === "string" && (t === "UTC" || /^[A-Za-z]+\/[A-Za-z_]+$/.test(t) || /^[+-]?\d+$/.test(t));
	for (const s of NEXT_SOURCES) {
		check(`${s.id} 声明了合法 tz`, TZ_OK(s.tz), String(s.tz));
		// ⚠️ 「至少一侧」也接受**只挂备选源**的条目（官方接口已定位但源站暂无内容，
		//    如 `ournotes-global`：默认未配置 = 不抓取、UI 显示「未配置」，用户在设置页选源即可启用）。
		check(`${s.id} 至少一侧（或至少一个备选源）`,
			!!(s.gacha || s.event || (s.altSources || []).length || (s.eventAltSources || []).length));
		for (const side of ["gacha", "event"]) {
			if (!s[side]) continue;
			const d = s[side];
			check(`${s.id}.${side} url 是 http(s)`, /^https?:\/\//.test(d.url), String(d.url));
			check(`${s.id}.${side} fetcher 是函数`, typeof d.fetcher === "function", typeof d.fetcher);
			check(`${s.id}.${side} kind 合法`, ["official-api", "official-html", "wiki", "third-party"].includes(d.kind), String(d.kind));
			check(`${s.id}.${side} mode 合法`, d.mode === "proxy" || d.mode === "direct", String(d.mode));
		}
	}
	// 备选源登记（插件契约：卡池查扁平表；活动查 EVENT_FETCHERS[条目id]）
	for (const s of NEXT_SOURCES) {
		for (const a of s.altSources || []) {
			check(`${s.id}.altSources「${a.fetcher}」已登记在 EXTRA_GACHA_FETCHERS`, typeof EXTRA_GACHA_FETCHERS[a.fetcher] === "function", String(a.fetcher));
		}
		for (const a of s.eventAltSources || []) {
			const tbl = EXTRA_EVENT_FETCHERS[s.id];
			check(`${s.id}.eventAltSources「${a.fetcher}」已登记在 EXTRA_EVENT_FETCHERS[${JSON.stringify(s.id)}]`, !!(tbl && typeof tbl[a.fetcher] === "function"), String(a.fetcher));
		}
	}

	// mode 的取值必须有依据：调研实测只有三个源 ACAO 放行（+2026-10-21 接入的 gametora.com、
	// +2026-11-14 接入的 api.atlasacademy.io，见 tools/check-host-allow.mjs）
	// 2026-11-15 +bilibiligame\.net：炽焰天穹国服官方 H5 公告（`Access-Control-Allow-Origin: *`，
	// 列表与详情实测都放行）⇒ 直连，不进宿主代理白名单。
	// 2026-11-15 +microcms\.io：公主连结·日服官方公告（microCMS）。列表/详情实测都 `ACAO: *`，
	// 且 OPTIONS 预检的 `Access-Control-Allow-Headers` 明确含 `X-Microcms-Api-Key`（自定义头也放行）
	// ⇒ 直连，不进宿主代理白名单。
	const DIRECT_OK = /umapyoi\.net|sekai-world\.github\.io|bang-dream-on\.bushimo\.jp|gametora\.com|atlasacademy\.io|bilibiligame\.net|microcms\.io/;
	for (const s of NEXT_SOURCES) {
		for (const side of ["gacha", "event"]) {
			if (!s[side] || s[side].mode !== "direct") continue;
			check(`${s.id}.${side} 声明 direct —— url 属于实测 ACAO 放行的三源之一`, DIRECT_OK.test(s[side].url), s[side].url);
		}
	}
}
//#endregion

//#region 夹具卫生
section("夹具卫生");
{
	const fx = listFixtures();
	check("夹具非空", fx.length > 0, String(fx.length));
	check("夹具数量 ≥ 20（各批都抓了真实响应）", fx.length >= 20, String(fx.length));
	// 2026-11-15：新增两条来源的夹具前缀（深空之眼 `dhmmr-*` / 崩坏学园2 `bh2-*`）——
	// 这一条守卫要的是「能从夹具名看出属于哪一批」，所以新批次必须同步登记，否则红。
	// 同日又接入以闪亮之名（`yslz-*`，bwiki 分类：卡池 2 个请求 + 活动 2 个请求）。
	// 同日再接：无限暖暖（wxnn-*）、炽焰天穹（cytq-*）
	// 2026-11-15 同日晚：碧蓝航线（`hl-cn-*` 国服 / `hl-jp-*` 日服；前缀 `hl` 同时覆盖 `hlr-*`，
	// 后者本来就在清单里 —— 这条守卫要的是"能看出属于哪一批"，宽一点不会误报）。
	// 2026-11-15 再 +2：公主连结·繁中服（`pcr-tw-*`：列表 + 3 篇详情）/ 雷索纳斯（`reso-*`：主源
	// 活动日历的 raw + revisions 两份，外加官网首页内联 notice_json 那份备选源夹具）。前缀按来源 id 取名，一眼能看出属于哪一条。
	// 2026-11-15 晚 +1：幻塔（`tof-*`：gamenews 列表 + 最新版本那篇 + 6.4 那篇，共 3 份真夹具）。
	// 2026-11-15 再 +1：盲盒派对（`gachaparty-*`：卡池模板 wikitext + SMW 活动查询，共 2 份真夹具）。
	// 2026-11-15 再 +1：公主连结·日服（`pcr-jp-*`：microCMS 列表 1 份 + 5 篇详情 JSON）。
	// 2026-11-15 再接：闪耀暖暖·国服（`nikki4-*`）/
	// アイドルマスター系列 5 款（`imas-*`：每款月份页的 table 裁剪；学マス两份 = 当月 + 上一月）。
	// 2026-11-26：活网审计 A 的两款修复夹具（`wuwa-*`：鸣潮官方公告 11-26 快照 entrypoint + zh-Hans；
	// `cytq-*` 前缀本来就在清单里）。前缀按来源 id 取名，一眼能看出属于哪一条。
	check("夹具命名带批次前缀（便于溯源）",
		fx.every((f) => /^(p3|p4|p5|p6|p7|p8|p9|p5x|pw|b1|bwiki|bandori|gf2|ournotes|fgo|uma|sekai|bestdori|ba|arknights|wqmt|pengpeng|wd|hlr|bh3|spica|czn|bjhl|yys|dhmmr|bh2|yslz|wxnn|cytq|hl|pcr-tw|reso|tof|gachaparty|gbf|kancolle|pcr-jp|longhun|nikki4|imas|bd2|b5|wuwa|promilia|hna|planet|silver)/.test(f)),
	);
}
//#endregion

//#region 各批离线用例
const batches = [
	["P5X（参考实现）", runP5x],
	["B1 JSON 型（umapyoi / Bestdori / sekai）", runB1],
	["B2 bwiki 系（7 来源）", runB2],
	["B3 API/HTML 型（gf2 / bandori / ournotes / fgo）", runB3],
	["P4 米哈游系官方公告（米游社：崩坏3/原神/星铁/绝区零）", runP4],
	["P5 赛马娘官方（日服 + 国际服）", runP5],
	["P6 嘟嘟脸恶作剧（biligame）+ 雪松（bwiki）", runP6],
	["P7 星塔旅人（悠星官方 CMS API）", runP7],
	["P8 bwiki wikitext（战双 SMW+公告 / 卡厄斯 Lua / 雪松模板）", runP8],
	["P9 biligame 官方（物华活动 / 闪耀）+ OurNotes 国际服", runP9],
	["蔚蓝档案（国服公告时间块 / 国际服 GameKee 当期卡池表）", runBa],
	["完美世界·异环（官网公告：段落锚点 + 翻页深度）", runPw],
	["赛马娘国际服卡池（GameTora 默认源）", runUmaGt],
	["明日方舟两阶段（PRTS SMW 单请求：实际举行 / 奖励领取）", runArknightsClaim],
	["明日方舟时间轴（一整个活动周期逐时刻扫描 + 跨年 / 退化 / 双 deadline / 持久化）", runArknightsTimeline],
	["规则守卫（方案 A 悬停元信息输出层校验 + 选当期判定不许各写各的）", runRuleLint],
	["时区口径（外显=本机时区 / 悬停=源站墙钟）", runTz],
	["侧栏轮播（单行翻页 + 「提前 N 小时」；不分游戏）+ 「提醒」白名单预留", runTicker],
	["侧栏按钮文字自定义 + 轮播格式模板（变量 %name%/%status%/… + #N/! 修饰符 / textChanged / 高级正则替换 / 配置键三处齐）", runSidebarCustom],
	["到期提醒（送达）判定 + 设置键三处齐 + 宿主接线", runRemind],
	["来源健康（上次成功 / 连续失败 / 连续 nomatch ⇒ 疑似改版停更）", runHealth],
	["README 结构图与事实性", runReadme],
	["core 产物（零宿主依赖 + 注册幂等）", runCore],
	["设置页标题行（标题 + 版本号 + Star 指引）", runStar],
	["搜索与筛选（设置页「搜游戏名 + 只看已启用」/ 面板「按卡池·角色名过滤」）", runFilter],
	["排期导出 .ics（快照：源站墙钟 → UTC / CRLF / 75 octets 折行 / 转义 / 在期判定）", runIcs],
	["刷新频率「启动时」档（refreshMinutes = 0 的判定 / 定时器 / 设置页 / schema）", runRefresh],
	["设置入口（两个面板的齿轮 + 三步跳转设置页）", runSettingsJump],
	["设置页 title 文案（11 处定稿：5 条改写 + 6 条删除）", runSettingsCopy],
	["来源策略（默认源无自动兜底：5 处「不请求第二个站点」+ 手动切源仍取数）", runSources],
	["bwiki 请求统一带 origin=*（CORS 收口点：纯函数边界 + 两条 transport 出口接线 + 请求记账 + 别的站点逐字不变）", runBwikiCors],
	["P3 解析器直出数组（悬停由条目反生成：排版 golden + 3 款逐字不变）", runP3],
	["P4 展平（数组 ts=绝对时刻 / 「近期」收全部条目 / 计数·提醒·ics·轮播按条 / 跨时区渲染一致）", runP4Flat],
	["category / tags 批 1+2+3（9 款把已在内存里的分类写进数组条目：逐字取值 + 档位 + 外显 + 多值拆分 + 旧键兼容 + 反证；批 3 = `eventTier` 的 haystack 改 OR 语义 + 逐时刻外显变化登记）", runCategory],
	["2026-11-09 新接入 5 款（无期迷途两侧真源 + 夜幕之下卡池 + 未定/绘旅人/炽焰天穹留空未配置）", runNew5],
	["未定事件簿 / 时空中的绘旅人（米游社公告 + 官网新闻：卡池 + 活动 / 跨年补年 / 单侧失败隔离）", runWdHlr],
	["夜幕之下活动（TapTap tab 的 feed JSON：区间解析复用 + 翻页上限/早停 + 反向证明；旧 bwiki 公告源仍作备选）", runPengpengEvent],
	["星铁卡池换官方公告 CMS + 「相对起点」锚定（星铁 10:00 / 无期迷途 14:00）+ 「起点未知 ≠ 已开始」", runHsrOfficial],
	["绝区零 bwiki 备选源「起点未知 = 已开始」的唯一例外（其余来源仍严格）", runZzzBwiki],
	["刷新横幅：底部失败横条 + 重试删除、失败明细并入悬停（沿用判定 / 文字口径逐字不变）", runScrapeFail],
	["赛马娘·繁中服（Komoe 官方公告：卡池/活动同一条接口 + 「維護結束後」起点未知 + 反证）", runUmaTw],
	["赛马娘·韩服（Daum 카페：置顶列表 → 当月日程帖，最多 3 次请求（跨月补全 上一月帖）+ 韩文日期/跨年 + 「점검 완료 후」起点未知 + 反证）", runUmaKr],
	["第二批新来源（崩坏3 内容中台：卡池名称/角色 + 档期三级取值（`>>开放时间` → 同帖礼包【上架时间】 → 只出名称）/ 活动时间块 / OurNotes 日服 SPICA：列表→前 5 条详情 / 卡厄斯 TapTap 官方：topic 页 SSR + Nuxt devalue 解码（2 页；卡池「营救概率提升」+ 活动「活动时间」，不双计）／2026-11-15 第三批：碧蓝幻想 gbf（2026-12-03 起活动默认源 = 官方月度前瞻「これからの『グランブルーファンタジー』」，列表 JSON 内联正文；旧 gbf-wiki 源降为 `eventAltSources`）+ 舰队Collection kancolle（wikiwiki 期間限定出撃））", runBatch2],
	["第四批新来源（闪耀暖暖·国服 nikki4：**卡池侧已重做** = 官网新闻 API（列表 `?section=1|0` + 详情 `/api/v1/news/{id}`，读「限时感应活动/主题活动+活动时间」）；活动侧仍是首页 `__NEXT_DATA__` + `/news/{id}`（「更新后」锚定 09:30）/ アイドルマスター系列 5 款：melonpapapapa 月份页（卡池 + 活动同一张表；跨月补抓））", runBatch4],
	["OurNotes 国际服（SPICA 数据 JSON：`_durl` 现解 → gachapages/events 一次拿全；JST 墙钟 → UTC+8 展示；picks 按 id 查角色）", runOnGlobalSpica],
	["BOM 守卫（钩子扫描改 Node：三平台一致 + 字面量修复命令 + setup:hooks 跨平台）", runBomHook],
	["第五批第三方来源（棕色尘埃2 browndust2：bannerhistory.app 的 RSC flight 负载 `rows[].groups[]` —— 池名 + 角色 + 绝对毫秒起止；只有卡池侧、24h 缓存）", runBatch5],
	["棕色尘埃2 活动侧（2026-12-26 接入官方公告 API 的 event 分类：汇总贴 / 独立贴两种体裁 + 11 种档期句式 + 自取维护锚点 + 起点未知不算已开始 + 抓取失败容忍 / 解析错不吞 / 单侧隔离）", runBd2Event],
	["碧蓝航线·国服卡池侧（2026-12-26 改读官方维护公告「◆限时建造◆」段：绑定同篇活动档期 + 最新 4 篇扫描 + 解析错不吞 / 抓取失败单篇容忍；bwiki 存档区降为手动备选）", runHlGacha],
	["白银之城（2026-12-26 接入官网新闻 API：卡池「限时剧目/独白开场」+ 活动「活动时间/开启时间」+ 服务器时间 UTC+8 + 开服/1.0 起点锚 + 两侧独立错误隔离）", runSilver],
	["第五批新来源（2 款 bwiki：粉碎狂热 / 怪物弹珠；SMW ask + Data JSON + 活动数据页 Widget:活动数据）", runBatch6],
	["外显名（banner / event）：① 源站体裁尾巴归一（白名单 + 剥完 ≥3 码点保护）/ ② 泛名让位（原文先判一次）/ ③ 过长名的有源站措辞归一（加长体裁尾巴 /「新登場」领句 /「」真名 / 剥「推荐召唤 · 纪念活动」/ bh3 取核心名 / 探头与并列条显示各自短名；**不做程序截断**）", runDisplayName],
	["2026-11-26 鸣潮（活网审计 A）：活动 tag 口径失效 + 「角色忆旅唤取」池被过滤", runWuwa20261126],
	["2026-11-26 炽焰天穹（活网审计 A）：「维护后」起点活动被 coversNow 整条丢 —— 局部修复（只 cytq 开 coveredOrOpen）", runCytqMaintenance],
	["蓝色星原：旅谣（2026-11-27 接入）：国服官方公告 API（默认）/ promilia.wiki / TapTap 三源各自独立、不兜底；国际服单一官方公告", runManjuu],
	["崩坏：因缘精灵 / 星布谷地（2026-12-03 接入）：米游社 gid 9/10 + 星布谷地内容中台 1263；中文月日档期 /「即日起」/「公测开服后」锚定 / 外观限定池池名拼装 / hna 卡池无公告 ⇒ null", runBatch3a],
	["不完全燃烧（2026-12-03 占位接入）：两侧未配置（0 请求、skipped）/ 出厂隐藏 + shown 覆盖 / 反向守卫（同轮 hna 有请求、bnb 无）", runBnbPlaceholder],
	["排期数据共享（映射 / revision / 落盘 / 进程内服务 / 接线）", runScheduleExport]
];
const before = counts();
for (const [label, fn] of batches) {
	try { await fn(); }
	catch (e) {
		check(`${label} 用例未抛错`, false, e && e.message);
	}
	const now = counts();
	console.log(`  · ${label}：+${now.pass - before.pass} 通过`);
}
//#endregion

summary();
