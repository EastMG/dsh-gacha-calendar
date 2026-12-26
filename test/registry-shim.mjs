// test/registry-shim.mjs —— 注册表形态的**测试侧快照**（由 next-sources/registry*.js 一次性导出）
//
// ── 为什么需要这个文件 ──
// 批次注册表里每条来源是**结构化**形态：
//     { gacha: { url, kind, mode, fetcher }, event: {...}, altSources: [{ …, fetcher: "<键>" }] }
// 其中 kind/mode 是**构建期**信息（决定走代理还是直连、用哪个解析器）；插件运行时已把它转成扁平形态
// （url / source / eventUrl / eventSource）并把 mode 固化进抓取器闭包 —— 所以运行时的 SOURCES 里
// **没有** kind/mode，而 test/all.mjs 的守卫正需要断言它们。
//
// 2026-10-03 用户要求「把 next-sources 合并进原 source，不留 next-source」，批次注册表文件被删除。
// 这份快照由**一次性生成脚本**自动导出（不是手抄；脚本未入库），
// 并把 fetcher 还原成 `T.parsers["<模块>"].<公开名>` 的真实函数引用。
//
// ⚠️ 两套数据必须分清（合并逻辑是 BASE → P8 → P9，**按 id 覆盖**）：
//    · `SOURCES_B1..P9`  = **各批次自己的**数组（合并前）—— 批次的"注册表结构"小节测的是它
//    · `NEXT_SOURCES`     = 最终合并结果（原 registry.js）—— all.mjs 的聚合守卫测的是它
//    例如 wuhuamixin：B2 里是 bwiki（kind=wiki），合并后被 P9 覆盖成 biligame-activity（official-api）。
//    早先误把批次数组写成"按 id 过滤合并结果"，会让 B2/P6/P8 的结构断言全线失败 —— 已纠正。
//
// ⚠️ 它是**规格**而非运行时真源：下方 DRIFT 守卫核对「合并结果在运行时 SOURCES 里的 tz/name 一致」，
//    插件侧改了来源声明而忘了同步快照就会报出来。
//
// ⚠️ 2026-11-20：已**删除**快照里的 `defaultHidden` 字段。它冻结在导出时刻（当时 p5x/czn/ournotes/
//    ournotes-global/ddlezj 都是 true），之后出厂隐藏改过多次（11-14 全部展示、11-19 改成「至少一侧
//    未配置的 9 条」），这批值早就与运行时脱节。`defaultHidden` 的真相只在运行时 `SOURCES`，
//    另有专门守卫「出厂隐藏集合 == url/eventUrl 至少一侧为空的集合」（test/cases-remind.mjs ⑨）。

import { T } from "./load.mjs";

// 公开名 → 解析器函数（跨模块查找；17 个解析器之间有同名，但**抓取器名唯一**）
function resolve(qualified) {
	if (!qualified) return null;
	const [mod, name] = qualified.split(".");
	const m = T.parsers[mod];
	if (!m || typeof m[name] !== "function") throw new Error("registry-shim: 找不到解析器 " + qualified);
	return m[name];
}

// ── 各批次自己的数组（合并前）──
const RAW_B1 = [{"id":"pjsk","tz":"Asia/Shanghai","name":"初音未来：缤纷舞台·国服","gacha":{"url":"https://sekai-world.github.io/sekai-master-db-cn-diff/gachas.json","kind":"third-party","mode":"direct","fetcher":"sekai.gachaSekai"},"event":{"url":"https://sekai-world.github.io/sekai-master-db-cn-diff/events.json","kind":"third-party","mode":"direct","fetcher":"sekai.eventsSekai"},"icon":"https://p16-sg.dailygn.com/obj/g-marketing-assets-sg/2021_12_15_07_41_24/icon_s54607.png"}];
export const SOURCES_B1 = RAW_B1.map((s) => ({ ...s, gacha: s.gacha ? { ...s.gacha, fetcher: resolve(s.gacha.fetcher) } : null, event: s.event ? { ...s.event, fetcher: resolve(s.event.fetcher) } : null }));
const RAW_B2 = [{"id":"wuhuamixin","tz":"Asia/Shanghai","name":"物华弥新","gacha":{"url":"https://wiki.biligame.com/whmx/api.php?action=parse&page=限时招集档案&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"bwiki.gachaWhmx"},"event":{"url":"https://wiki.biligame.com/whmx/api.php?action=parse&page=活动&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"bwiki.eventsWhmx"}},{"id":"uma-cn","tz":"Asia/Shanghai","name":"闪耀！优俊少女","gacha":{"url":"https://wiki.biligame.com/umamusume/api.php?action=parse&page=简中卡池&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"bwiki.gachaUmaCn"},"event":null},{"id":"zspms","tz":"Asia/Shanghai","name":"战双帕弥什","gacha":{"url":"https://wiki.biligame.com/zspms/api.php?action=parse&page=研发记录&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"bwiki.gachaZspms"},"event":null},{"id":"czn","tz":"Asia/Shanghai","name":"卡厄斯梦境","gacha":{"url":"https://wiki.biligame.com/czn/api.php?action=parse&page=卡池记录&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"bwiki.gachaCzn"},"event":null}];
export const SOURCES_B2 = RAW_B2.map((s) => ({ ...s, gacha: s.gacha ? { ...s.gacha, fetcher: resolve(s.gacha.fetcher) } : null, event: s.event ? { ...s.event, fetcher: resolve(s.event.fetcher) } : null }));
const RAW_B3 = [{"id":"gf2","tz":"Asia/Shanghai","name":"少女前线2：追放","gacha":{"url":"https://gf2-web-preregister-api.sunborngame.com/website/news_list/4?page=1&limit=10","kind":"official-api","mode":"proxy","fetcher":"gf2.gachaGf2"},"event":{"url":"https://gf2-web-preregister-api.sunborngame.com/website/news_list/4?page=1&limit=10","kind":"official-api","mode":"proxy","fetcher":"gf2.eventsGf2"},"icon":"https://gf2-cn.cdn.sunborngame.com/website/official_zf/mobile/image/logo.png"},{"id":"bandori","tz":"Asia/Shanghai","name":"BanG Dream！少女乐团派对·国服","gacha":{"url":"https://api.biligame.com/news/list?gameExtensionId=138&positionId=2&typeId=1&pageNum=1&pageSize=20","kind":"official-api","mode":"proxy","fetcher":"bandori.gachaBandori"},"event":{"url":"https://api.biligame.com/news/list?gameExtensionId=138&positionId=2&typeId=1&pageNum=1&pageSize=20","kind":"official-api","mode":"proxy","fetcher":"bandori.eventsBandori"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/cb/ae/11/cbae1132-58ee-8b5c-3016-dfd2f5e91e51/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg","altSources":[{"label":"Bestdori 扭蛋（社区数据库）","url":"https://bestdori.com/api/gacha/all.5.json","fetcher":"bandori-bestdori-gacha"}],"eventAltSources":[{"label":"Bestdori 活动（社区数据库）","url":"https://bestdori.com/api/events/all.5.json","fetcher":"bandori-bestdori-event"}]},{"id":"ournotes","tz":"Asia/Tokyo","name":"BanG Dream！OurNotes·日服","gacha":null,"event":{"url":"https://bang-dream-on.bushimo.jp/wp-json/wp/v2/posts?per_page=20&page=1","kind":"official-api","mode":"direct","fetcher":"ournotes.eventsOurNotes"},"icon":"https://bang-dream-on.bushimo.jp/wordpress/wp-content/themes/bang-dream-on_prod/assets/images/common/apple-touch-icon-180x180.png"},{"id":"fgo","tz":"Asia/Shanghai","name":"Fate/Grand Order","gacha":{"url":"https://fgo.wiki/api.php?action=parse&page=%E5%8D%A1%E6%B1%A0%E4%B8%80%E8%A7%88&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"fgo.gachaFgo"},"event":{"url":"https://fgo.wiki/api.php?action=parse&page=%E6%B4%BB%E5%8A%A8%E4%B8%80%E8%A7%88&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"fgo.eventsFgo"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/db/d4/19/dbd4196a-68cb-8a74-ca0b-045d0795e10c/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg"}];
export const SOURCES_B3 = RAW_B3.map((s) => ({ ...s, gacha: s.gacha ? { ...s.gacha, fetcher: resolve(s.gacha.fetcher) } : null, event: s.event ? { ...s.event, fetcher: resolve(s.event.fetcher) } : null }));
const RAW_P4 = [{"id":"bh3","tz":"Asia/Shanghai","name":"崩坏3","gacha":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=1&type=1&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.gachaMiyoushe"},"event":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=1&type=2&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.eventsMiyoushe"}},{"id":"genshin-official","tz":"Asia/Shanghai","name":"原神","gacha":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=2&type=1&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.gachaMiyoushe"},"event":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=2&type=2&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.eventsMiyoushe"}},{"id":"hsr-official","tz":"Asia/Shanghai","name":"崩坏：星穹铁道","gacha":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=6&type=1&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.gachaMiyoushe"},"event":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=6&type=2&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.eventsMiyoushe"}},{"id":"zzz-official","tz":"Asia/Shanghai","name":"绝区零","gacha":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=8&type=1&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.gachaMiyoushe"},"event":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=8&type=2&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.eventsMiyoushe"}}];
export const SOURCES_P4 = RAW_P4.map((s) => ({ ...s, gacha: s.gacha ? { ...s.gacha, fetcher: resolve(s.gacha.fetcher) } : null, event: s.event ? { ...s.event, fetcher: resolve(s.event.fetcher) } : null }));
const RAW_P5 = [{"id":"uma-jp","tz":"Asia/Tokyo","name":"赛马娘·日服","gacha":{"url":"https://umamusume.jp/api/ajax/pr_info_index?format=json&page=1","kind":"official-api","mode":"proxy","fetcher":"umamusume-official.gachaUmaJpOfficial"},"event":{"url":"https://umamusume.jp/api/ajax/pr_info_index?format=json&page=1","kind":"official-api","mode":"proxy","fetcher":"umamusume-official.eventsUmaJpOfficial"},"icon":"https://umamusume.jp/apple-touch-icon.png","altSources":[{"label":"umapyoi（第三方，无卡池名）","url":"https://api.umapyoi.net/api/v1/gacha","fetcher":"uma-jp-umapyoi"}],"eventAltSources":[{"label":"Bwiki 活动（往期归档）","url":"https://wiki.biligame.com/umamusume/api.php?action=parse&page=活动&prop=text&format=json&formatversion=2","fetcher":"uma-jp-bwiki"}]},{"id":"uma-global","tz":"UTC","name":"赛马娘·国际服","gacha":{"url":"https://umamusume.com/api/ajax/pr_info_index?format=json","kind":"official-api","mode":"proxy","fetcher":"umamusume-official.gachaUmaGlobal"},"event":{"url":"https://umamusume.com/api/ajax/pr_info_index?format=json","kind":"official-api","mode":"proxy","fetcher":"umamusume-official.eventsUmaGlobal"},"icon":"https://play-lh.googleusercontent.com/yN6cCSP7UB_2bsvlCxrtv-FUpEt1IvEFwr0Ucb3wr39QsAd5PLsueSVXuCinDbE4rifhMlX4YNtpLpkGnpsLhCQ=s64-rw"}];
export const SOURCES_P5 = RAW_P5.map((s) => ({ ...s, gacha: s.gacha ? { ...s.gacha, fetcher: resolve(s.gacha.fetcher) } : null, event: s.event ? { ...s.event, fetcher: resolve(s.event.fetcher) } : null }));
const RAW_P5X = [{"id":"p5x","tz":"Asia/Shanghai","name":"女神异闻录：夜幕魅影","gacha":{"url":"https://p5x.wanmei.com/news/gamenews/index.html","kind":"official-html","mode":"proxy","fetcher":"p5x.gachaP5x"},"event":{"url":"https://p5x.wanmei.com/news/gamenews/index.html","kind":"official-html","mode":"proxy","fetcher":"p5x.eventsP5x"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/03/1e/f4/031ef49f-b3d0-5bdd-077b-67d213f99c86/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg"}];
export const SOURCES_P5X = RAW_P5X.map((s) => ({ ...s, gacha: s.gacha ? { ...s.gacha, fetcher: resolve(s.gacha.fetcher) } : null, event: s.event ? { ...s.event, fetcher: resolve(s.event.fetcher) } : null }));
const RAW_P6 = [{"id":"ddlezj","tz":"+540","name":"嘟嘟脸恶作剧","gacha":{"url":"https://api.biligame.com/news/list?gameExtensionId=1282&positionId=2&typeId=1&pageNum=1&pageSize=50","kind":"official-api","mode":"proxy","fetcher":"biligame-announce.gachaDdlezj"},"event":{"url":"https://api.biligame.com/news/list?gameExtensionId=1282&positionId=2&typeId=1&pageNum=1&pageSize=50","kind":"official-api","mode":"proxy","fetcher":"biligame-announce.eventsDdlezj"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/64/f0/21/64f02145-182e-857a-133c-8de0151425d9/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg"},{"id":"kedr","tz":"Asia/Shanghai","name":"雪松","gacha":{"url":"https://wiki.biligame.com/kedrgame/api.php?action=parse&page=%E5%BE%80%E6%9C%9F%E5%8A%A8%E5%91%98%E3%80%90%E5%B8%B8%E9%A9%BB%E3%80%91%E2%80%941.0.0%E2%80%94&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"kedr-wiki.gachaKedrWiki"},"event":null,"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/b5/8c/b6/b58cb6b2-4be3-0be0-852a-af761afaab06/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg"}];
export const SOURCES_P6 = RAW_P6.map((s) => ({ ...s, gacha: s.gacha ? { ...s.gacha, fetcher: resolve(s.gacha.fetcher) } : null, event: s.event ? { ...s.event, fetcher: resolve(s.event.fetcher) } : null }));
const RAW_P7 = [{"id":"stellasora","tz":"Asia/Shanghai","name":"星塔旅人","gacha":{"url":"https://stellasora.yostar.cn/api/resource/news?index=1&size=20&type=notice","kind":"official-api","mode":"proxy","fetcher":"stellasora.gachaStellasora"},"event":{"url":"https://stellasora.yostar.cn/api/resource/news?index=1&size=20&type=notice","kind":"official-api","mode":"proxy","fetcher":"stellasora.eventsStellasora"},"icon":"https://webcnstatic.yostar.net/stellasora/stellasora-cn-official-frontend/main/h5/favicon.png?x-oss-process=image/resize,w_128","eventAltSources":[{"label":"Bwiki 首页活动日历（低可用）","url":"https://wiki.biligame.com/stellasora/api.php?action=parse&page=首页&prop=text&format=json&formatversion=2","fetcher":"stellasora-bwiki"}]}];
export const SOURCES_P7 = RAW_P7.map((s) => ({ ...s, gacha: s.gacha ? { ...s.gacha, fetcher: resolve(s.gacha.fetcher) } : null, event: s.event ? { ...s.event, fetcher: resolve(s.event.fetcher) } : null }));
const RAW_P8 = [{"id":"zspms","tz":"Asia/Shanghai","name":"战双帕弥什","gacha":{"url":"https://wiki.biligame.com/zspms/api.php?action=ask&query=%5B%5B%E5%88%86%E7%B1%BB%3A%E6%B8%B8%E6%88%8F%E6%9B%B4%E6%96%B0%E5%85%AC%E5%91%8A%5D%5D%5B%5B%E7%B1%BB%E5%88%AB%3A%3A%E7%89%88%E6%9C%AC%5D%5D%7C%3F%E6%A0%87%E9%A2%98%7C%3F%E6%97%B6%E9%97%B4%7Csort%3D%E6%97%B6%E9%97%B4%7Corder%3Ddesc%7Climit%3D40&format=json","kind":"wiki","mode":"proxy","fetcher":"bwiki-wikitext.gachaZspms"},"event":{"url":"https://wiki.biligame.com/zspms/api.php?action=ask&query=%5B%5B%E5%88%86%E7%B1%BB%3A%E6%B8%B8%E6%88%8F%E6%9B%B4%E6%96%B0%E5%85%AC%E5%91%8A%5D%5D%5B%5B%E7%B1%BB%E5%88%AB%3A%3A%E7%89%88%E6%9C%AC%5D%5D%7C%3F%E6%A0%87%E9%A2%98%7C%3F%E6%97%B6%E9%97%B4%7Csort%3D%E6%97%B6%E9%97%B4%7Corder%3Ddesc%7Climit%3D40&format=json","kind":"wiki","mode":"proxy","fetcher":"bwiki-wikitext.eventsZspms"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/b2/99/ed/b299ed39-90ea-03df-c7ee-bd09548991e5/AppIcon-1x_U007emarketing-0-8-0-85-220-0.png/200x200bb.jpg"},{"id":"czn","tz":"Asia/Shanghai","name":"卡厄斯梦境","gacha":{"url":"https://wiki.biligame.com/czn/api.php?action=parse&page=Module%3AGacha%2Fdata&prop=wikitext&format=json","kind":"wiki","mode":"proxy","fetcher":"bwiki-wikitext.gachaCzn"},"event":null,"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/e2/c9/48/e2c94812-11cd-2a52-445a-d67d6ae9e169/AppIcon-0-0-1x_U007emarketing-0-11-0-85-220.png/200x200bb.jpg"},{"id":"kedr","tz":"Asia/Shanghai","name":"雪松","gacha":{"url":"https://wiki.biligame.com/kedrgame/api.php?action=parse&page=Template%3A%E9%A6%96%E9%A1%B5%E6%B8%B8%E6%88%8F%E7%89%88%E6%9C%AC%E5%86%85%E5%AE%B9&prop=wikitext&format=json","kind":"wiki","mode":"proxy","fetcher":"bwiki-wikitext.gachaKedrTemplate"},"event":{"url":"https://wiki.biligame.com/kedrgame/api.php?action=parse&page=Template%3A%E9%A6%96%E9%A1%B5%E6%B8%B8%E6%88%8F%E7%89%88%E6%9C%AC%E5%86%85%E5%AE%B9&prop=wikitext&format=json","kind":"wiki","mode":"proxy","fetcher":"bwiki-wikitext.eventsKedrTemplate"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/b5/8c/b6/b58cb6b2-4be3-0be0-852a-af761afaab06/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg"}];
export const SOURCES_P8 = RAW_P8.map((s) => ({ ...s, gacha: s.gacha ? { ...s.gacha, fetcher: resolve(s.gacha.fetcher) } : null, event: s.event ? { ...s.event, fetcher: resolve(s.event.fetcher) } : null }));
const RAW_P9 = [{"id":"wuhuamixin","tz":"Asia/Shanghai","name":"物华弥新","gacha":{"url":"https://wiki.biligame.com/whmx/api.php?action=parse&page=限时招集档案&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"bwiki.gachaWhmx"},"event":{"url":"https://api.biligame.com/news/list?gameExtensionId=613&positionId=2&typeId=4&pageNum=1&pageSize=50","kind":"official-api","mode":"proxy","fetcher":"biligame-activity.eventsWhmxOfficial"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/13/7f/87/137f873a-f458-678d-347e-068830a74a69/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg"},{"id":"uma-cn","tz":"Asia/Shanghai","name":"闪耀！优俊少女","gacha":{"url":"https://api.biligame.com/news/list?gameExtensionId=1006&positionId=2&typeId=1&pageNum=1&pageSize=50","kind":"official-api","mode":"proxy","fetcher":"biligame-activity.gachaUmaCnOfficial"},"event":{"url":"https://api.biligame.com/news/list?gameExtensionId=1006&positionId=2&typeId=1&pageNum=1&pageSize=50","kind":"official-api","mode":"proxy","fetcher":"biligame-activity.eventsUmaCnOfficial"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/ca/23/bc/ca23bc1f-5dff-c21a-1881-66c48d02f5b2/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg","altSources":[{"label":"Bwiki 简中卡池（社区推算，非官方）","url":"https://wiki.biligame.com/umamusume/api.php?action=parse&page=简中卡池&prop=text&format=json&formatversion=2","fetcher":"uma-cn-bwiki"}]},{"id":"ournotes-global","tz":"Asia/Shanghai","name":"BanG Dream！OurNotes·国际服","gacha":null,"event":null,"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/ca/da/3a/cada3a9a-491a-fbe5-5494-9be7390e3a9b/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg","altSources":[{"label":"官方公告（BHK）","url":"https://l11-web-api.biligames.com/game/news/page?game_base_id=118241&show_position=1&lang=en","fetcher":"ournotes-global-gacha"}],"eventAltSources":[{"label":"官方公告（BHK）","url":"https://l11-web-api.biligames.com/game/news/page?game_base_id=118241&show_position=1&lang=en","fetcher":"ournotes-global-event"}]}];
export const SOURCES_P9 = RAW_P9.map((s) => ({ ...s, gacha: s.gacha ? { ...s.gacha, fetcher: resolve(s.gacha.fetcher) } : null, event: s.event ? { ...s.event, fetcher: resolve(s.event.fetcher) } : null }));

// ── 最终合并结果（原 registry.js 的 NEXT_SOURCES）──
const RAW_MERGED = [{"id":"p5x","tz":"Asia/Shanghai","name":"女神异闻录：夜幕魅影","gacha":{"url":"https://p5x.wanmei.com/news/gamenews/index.html","kind":"official-html","mode":"proxy","fetcher":"p5x.gachaP5x"},"event":{"url":"https://p5x.wanmei.com/news/gamenews/index.html","kind":"official-html","mode":"proxy","fetcher":"p5x.eventsP5x"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/03/1e/f4/031ef49f-b3d0-5bdd-077b-67d213f99c86/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg"},{"id":"pjsk","tz":"Asia/Shanghai","name":"初音未来：缤纷舞台·国服","gacha":{"url":"https://sekai-world.github.io/sekai-master-db-cn-diff/gachas.json","kind":"third-party","mode":"direct","fetcher":"sekai.gachaSekai"},"event":{"url":"https://sekai-world.github.io/sekai-master-db-cn-diff/events.json","kind":"third-party","mode":"direct","fetcher":"sekai.eventsSekai"},"icon":"https://p16-sg.dailygn.com/obj/g-marketing-assets-sg/2021_12_15_07_41_24/icon_s54607.png"},{"id":"wuhuamixin","tz":"Asia/Shanghai","name":"物华弥新","gacha":{"url":"https://wiki.biligame.com/whmx/api.php?action=parse&page=限时招集档案&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"bwiki.gachaWhmx"},"event":{"url":"https://api.biligame.com/news/list?gameExtensionId=613&positionId=2&typeId=4&pageNum=1&pageSize=50","kind":"official-api","mode":"proxy","fetcher":"biligame-activity.eventsWhmxOfficial"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/13/7f/87/137f873a-f458-678d-347e-068830a74a69/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg"},{"id":"uma-cn","tz":"Asia/Shanghai","name":"闪耀！优俊少女","gacha":{"url":"https://api.biligame.com/news/list?gameExtensionId=1006&positionId=2&typeId=1&pageNum=1&pageSize=50","kind":"official-api","mode":"proxy","fetcher":"biligame-activity.gachaUmaCnOfficial"},"event":{"url":"https://api.biligame.com/news/list?gameExtensionId=1006&positionId=2&typeId=1&pageNum=1&pageSize=50","kind":"official-api","mode":"proxy","fetcher":"biligame-activity.eventsUmaCnOfficial"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/ca/23/bc/ca23bc1f-5dff-c21a-1881-66c48d02f5b2/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg","altSources":[{"label":"Bwiki 简中卡池（社区推算，非官方）","url":"https://wiki.biligame.com/umamusume/api.php?action=parse&page=简中卡池&prop=text&format=json&formatversion=2","fetcher":"uma-cn-bwiki"}]},{"id":"zspms","tz":"Asia/Shanghai","name":"战双帕弥什","gacha":{"url":"https://wiki.biligame.com/zspms/api.php?action=ask&query=%5B%5B%E5%88%86%E7%B1%BB%3A%E6%B8%B8%E6%88%8F%E6%9B%B4%E6%96%B0%E5%85%AC%E5%91%8A%5D%5D%5B%5B%E7%B1%BB%E5%88%AB%3A%3A%E7%89%88%E6%9C%AC%5D%5D%7C%3F%E6%A0%87%E9%A2%98%7C%3F%E6%97%B6%E9%97%B4%7Csort%3D%E6%97%B6%E9%97%B4%7Corder%3Ddesc%7Climit%3D40&format=json","kind":"wiki","mode":"proxy","fetcher":"bwiki-wikitext.gachaZspms"},"event":{"url":"https://wiki.biligame.com/zspms/api.php?action=ask&query=%5B%5B%E5%88%86%E7%B1%BB%3A%E6%B8%B8%E6%88%8F%E6%9B%B4%E6%96%B0%E5%85%AC%E5%91%8A%5D%5D%5B%5B%E7%B1%BB%E5%88%AB%3A%3A%E7%89%88%E6%9C%AC%5D%5D%7C%3F%E6%A0%87%E9%A2%98%7C%3F%E6%97%B6%E9%97%B4%7Csort%3D%E6%97%B6%E9%97%B4%7Corder%3Ddesc%7Climit%3D40&format=json","kind":"wiki","mode":"proxy","fetcher":"bwiki-wikitext.eventsZspms"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/b2/99/ed/b299ed39-90ea-03df-c7ee-bd09548991e5/AppIcon-1x_U007emarketing-0-8-0-85-220-0.png/200x200bb.jpg"},{"id":"czn","tz":"Asia/Shanghai","name":"卡厄斯梦境","gacha":{"url":"https://wiki.biligame.com/czn/api.php?action=parse&page=Module%3AGacha%2Fdata&prop=wikitext&format=json","kind":"wiki","mode":"proxy","fetcher":"bwiki-wikitext.gachaCzn"},"event":null,"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/e2/c9/48/e2c94812-11cd-2a52-445a-d67d6ae9e169/AppIcon-0-0-1x_U007emarketing-0-11-0-85-220.png/200x200bb.jpg"},{"id":"gf2","tz":"Asia/Shanghai","name":"少女前线2：追放","gacha":{"url":"https://gf2-web-preregister-api.sunborngame.com/website/news_list/4?page=1&limit=10","kind":"official-api","mode":"proxy","fetcher":"gf2.gachaGf2"},"event":{"url":"https://gf2-web-preregister-api.sunborngame.com/website/news_list/4?page=1&limit=10","kind":"official-api","mode":"proxy","fetcher":"gf2.eventsGf2"},"icon":"https://gf2-cn.cdn.sunborngame.com/website/official_zf/mobile/image/logo.png"},{"id":"bandori","tz":"Asia/Shanghai","name":"BanG Dream！少女乐团派对·国服","gacha":{"url":"https://api.biligame.com/news/list?gameExtensionId=138&positionId=2&typeId=1&pageNum=1&pageSize=20","kind":"official-api","mode":"proxy","fetcher":"bandori.gachaBandori"},"event":{"url":"https://api.biligame.com/news/list?gameExtensionId=138&positionId=2&typeId=1&pageNum=1&pageSize=20","kind":"official-api","mode":"proxy","fetcher":"bandori.eventsBandori"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/cb/ae/11/cbae1132-58ee-8b5c-3016-dfd2f5e91e51/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg","altSources":[{"label":"Bestdori 扭蛋（社区数据库）","url":"https://bestdori.com/api/gacha/all.5.json","fetcher":"bandori-bestdori-gacha"}],"eventAltSources":[{"label":"Bestdori 活动（社区数据库）","url":"https://bestdori.com/api/events/all.5.json","fetcher":"bandori-bestdori-event"}]},{"id":"ournotes","tz":"Asia/Tokyo","name":"BanG Dream！OurNotes·日服","gacha":null,"event":{"url":"https://bang-dream-on.bushimo.jp/wp-json/wp/v2/posts?per_page=20&page=1","kind":"official-api","mode":"direct","fetcher":"ournotes.eventsOurNotes"},"icon":"https://bang-dream-on.bushimo.jp/wordpress/wp-content/themes/bang-dream-on_prod/assets/images/common/apple-touch-icon-180x180.png"},{"id":"fgo","tz":"Asia/Shanghai","name":"Fate/Grand Order","gacha":{"url":"https://fgo.wiki/api.php?action=parse&page=%E5%8D%A1%E6%B1%A0%E4%B8%80%E8%A7%88&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"fgo.gachaFgo"},"event":{"url":"https://fgo.wiki/api.php?action=parse&page=%E6%B4%BB%E5%8A%A8%E4%B8%80%E8%A7%88&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"fgo.eventsFgo"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/db/d4/19/dbd4196a-68cb-8a74-ca0b-045d0795e10c/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg"},{"id":"fgo-jp","tz":"Asia/Tokyo","name":"Fate/Grand Order·日服","gacha":{"url":"https://api.atlasacademy.io/export/JP/nice_gacha.json","kind":"third-party","mode":"direct","fetcher":"fgo.gachaFgoJp"},"event":{"url":"https://api.atlasacademy.io/basic/JP/event/search?ongoing=true","kind":"third-party","mode":"direct","fetcher":"fgo.eventsFgoJp"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/db/d4/19/dbd4196a-68cb-8a74-ca0b-045d0795e10c/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg"},{"id":"bh3","tz":"Asia/Shanghai","name":"崩坏3","gacha":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=1&type=1&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.gachaMiyoushe"},"event":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=1&type=2&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.eventsMiyoushe"}},{"id":"genshin-official","tz":"Asia/Shanghai","name":"原神","gacha":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=2&type=1&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.gachaMiyoushe"},"event":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=2&type=2&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.eventsMiyoushe"}},{"id":"hsr-official","tz":"Asia/Shanghai","name":"崩坏：星穹铁道","gacha":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=6&type=1&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.gachaMiyoushe"},"event":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=6&type=2&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.eventsMiyoushe"}},{"id":"zzz-official","tz":"Asia/Shanghai","name":"绝区零","gacha":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=8&type=1&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.gachaMiyoushe"},"event":{"url":"https://bbs-api.miyoushe.com/painter/wapi/getNewsList?gids=8&type=2&page_size=20","kind":"official-api","mode":"proxy","fetcher":"miyoushe.eventsMiyoushe"}},{"id":"uma-jp","tz":"Asia/Tokyo","name":"赛马娘·日服","gacha":{"url":"https://umamusume.jp/api/ajax/pr_info_index?format=json&page=1","kind":"official-api","mode":"proxy","fetcher":"umamusume-official.gachaUmaJpOfficial"},"event":{"url":"https://umamusume.jp/api/ajax/pr_info_index?format=json&page=1","kind":"official-api","mode":"proxy","fetcher":"umamusume-official.eventsUmaJpOfficial"},"icon":"https://umamusume.jp/apple-touch-icon.png","altSources":[{"label":"umapyoi（第三方，无卡池名）","url":"https://api.umapyoi.net/api/v1/gacha","fetcher":"uma-jp-umapyoi"}],"eventAltSources":[{"label":"Bwiki 活动（往期归档）","url":"https://wiki.biligame.com/umamusume/api.php?action=parse&page=活动&prop=text&format=json&formatversion=2","fetcher":"uma-jp-bwiki"}]},{"id":"uma-global","tz":"UTC","name":"赛马娘·国际服","gacha":{"url":"https://umamusume.com/api/ajax/pr_info_index?format=json","kind":"official-api","mode":"proxy","fetcher":"umamusume-official.gachaUmaGlobal"},"event":{"url":"https://umamusume.com/api/ajax/pr_info_index?format=json","kind":"official-api","mode":"proxy","fetcher":"umamusume-official.eventsUmaGlobal"},"icon":"https://play-lh.googleusercontent.com/yN6cCSP7UB_2bsvlCxrtv-FUpEt1IvEFwr0Ucb3wr39QsAd5PLsueSVXuCinDbE4rifhMlX4YNtpLpkGnpsLhCQ=s64-rw"},{"id":"ddlezj","tz":"Asia/Shanghai","name":"嘟嘟脸恶作剧","gacha":{"url":"https://www.taptap.cn/webapiv2/feed/v7/by-group?X-UA=V%3D1%26PN%3DWebApp%26LANG%3Dzh_CN%26VN_CODE%3D100000000%26LOC%3DCN%26PLT%3DPC%26DS%3DAndroid%26UID%3D%26OS%3DWindows%26OSV%3D10%26DT%3DPC&type=official&group_id=957044&limit=10&sort=created&from=0","kind":"official-html","mode":"proxy","fetcher":"biligame-announce.gachaDdlezjTaptap"},"event":{"url":"https://www.taptap.cn/webapiv2/feed/v7/by-group?X-UA=V%3D1%26PN%3DWebApp%26LANG%3Dzh_CN%26VN_CODE%3D100000000%26LOC%3DCN%26PLT%3DPC%26DS%3DAndroid%26UID%3D%26OS%3DWindows%26OSV%3D10%26DT%3DPC&type=official&group_id=957044&limit=10&sort=created&from=0","kind":"official-html","mode":"proxy","fetcher":"biligame-announce.eventsDdlezjTaptap"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/64/f0/21/64f02145-182e-857a-133c-8de0151425d9/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg","altSources":[{"label":"B站官方公告（停更）","url":"https://api.biligame.com/news/list?gameExtensionId=1282&positionId=2&typeId=1&pageNum=1&pageSize=50","fetcher":"ddlezj-biligame"}],"eventAltSources":[{"label":"B站官方公告（停更）","url":"https://api.biligame.com/news/list?gameExtensionId=1282&positionId=2&typeId=1&pageNum=1&pageSize=50","fetcher":"ddlezj-biligame"}]},{"id":"kedr","tz":"Asia/Shanghai","name":"雪松","gacha":{"url":"https://wiki.biligame.com/kedrgame/api.php?action=parse&page=Template%3A%E9%A6%96%E9%A1%B5%E6%B8%B8%E6%88%8F%E7%89%88%E6%9C%AC%E5%86%85%E5%AE%B9&prop=wikitext&format=json","kind":"wiki","mode":"proxy","fetcher":"bwiki-wikitext.gachaKedrTemplate"},"event":{"url":"https://wiki.biligame.com/kedrgame/api.php?action=parse&page=Template%3A%E9%A6%96%E9%A1%B5%E6%B8%B8%E6%88%8F%E7%89%88%E6%9C%AC%E5%86%85%E5%AE%B9&prop=wikitext&format=json","kind":"wiki","mode":"proxy","fetcher":"bwiki-wikitext.eventsKedrTemplate"},"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/b5/8c/b6/b58cb6b2-4be3-0be0-852a-af761afaab06/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg"},{"id":"stellasora","tz":"Asia/Shanghai","name":"星塔旅人","gacha":{"url":"https://stellasora.yostar.cn/api/resource/news?index=1&size=20&type=notice","kind":"official-api","mode":"proxy","fetcher":"stellasora.gachaStellasora"},"event":{"url":"https://stellasora.yostar.cn/api/resource/news?index=1&size=20&type=notice","kind":"official-api","mode":"proxy","fetcher":"stellasora.eventsStellasora"},"icon":"https://webcnstatic.yostar.net/stellasora/stellasora-cn-official-frontend/main/h5/favicon.png?x-oss-process=image/resize,w_128","eventAltSources":[{"label":"Bwiki 首页活动日历（低可用）","url":"https://wiki.biligame.com/stellasora/api.php?action=parse&page=首页&prop=text&format=json&formatversion=2","fetcher":"stellasora-bwiki"}]},{"id":"ournotes-global","tz":"Asia/Shanghai","name":"BanG Dream！OurNotes·国际服","gacha":null,"event":null,"icon":"https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/ca/da/3a/cada3a9a-491a-fbe5-5494-9be7390e3a9b/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/200x200bb.jpg","altSources":[{"label":"官方公告（BHK）","url":"https://l11-web-api.biligames.com/game/news/page?game_base_id=118241&show_position=1&lang=en","fetcher":"ournotes-global-gacha"}],"eventAltSources":[{"label":"官方公告（BHK）","url":"https://l11-web-api.biligames.com/game/news/page?game_base_id=118241&show_position=1&lang=en","fetcher":"ournotes-global-event"}]},{"id":"bjhl","tz":"Asia/Shanghai","name":"白荆回廊","gacha":{"url":"https://wiki.biligame.com/bjhl/api.php?action=parse&page=历史卡池一览&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"bwiki.gachaBjhl"},"event":{"url":"https://wiki.biligame.com/bjhl/api.php?action=parse&page=活动一览&prop=text&format=json&formatversion=2","kind":"wiki","mode":"proxy","fetcher":"bwiki.eventsBjhl"}},{"id":"yys","tz":"Asia/Shanghai","name":"阴阳师","gacha":{"url":"https://yys.163.com/news/update/index.html","kind":"official-html","mode":"proxy","fetcher":"yys.gachaYys"},"event":{"url":"https://yys.163.com/news/update/index.html","kind":"official-html","mode":"proxy","fetcher":"yys.eventsYys"}}];
export const NEXT_SOURCES = RAW_MERGED.map((s) => ({ ...s, gacha: s.gacha ? { ...s.gacha, fetcher: resolve(s.gacha.fetcher) } : null, event: s.event ? { ...s.event, fetcher: resolve(s.event.fetcher) } : null }));

// 2026-11-15 新接入：崩坏学园2（官网公告，两侧）。`RAW_MERGED` 是单行巨串，不手改那一行；
// 这里按**同一形态**追加（fetcher 用 resolve 拿真实函数引用），于是 all.mjs 的聚合守卫
// （url / fetcher / kind / mode / tz / direct 白名单）与文件末尾的 DRIFT 守卫都覆盖到这条。
NEXT_SOURCES.push(
	{
		id: "bh2",
		tz: "Asia/Shanghai",
		name: "崩坏学园2",
		gacha: { url: T.parsers.bh2.BH2_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("bh2.gachaBh2") },
		event: { url: T.parsers.bh2.BH2_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("bh2.eventsBh2") }
	},
	// 2026-11-15 以闪亮之名（yslz）：bwiki 两个分类 —— 卡池 `Category:限时追光`（分类成员 + 正文）、
	// 活动 `Category:活动`（SMW ask）。两侧都走宿主代理（该站 ACAO 为空）+ `Referer`。
	{
		id: "yslz",
		tz: "Asia/Shanghai",
		name: "以闪亮之名",
		gacha: { url: T.parsers.yslz.YSLZ_GACHA_URL, kind: "wiki", mode: "proxy", fetcher: resolve("yslz.gachaYslz") },
		event: { url: T.parsers.yslz.YSLZ_EVENTS_URL, kind: "wiki", mode: "proxy", fetcher: resolve("yslz.eventsYslz") }
	},
	// 2026-11-15：赛马娘·韩服（`uma-kr`）—— Daum 카페「月间日程」帖。
	// 抓取器**每次先读板块置顶列表**（找当月日程帖，id 每月变），再读该帖正文 ⇒ 2 次请求；
	// 卡池与活动是**同一个帖子**（按 ❖ 块标题分流），所以两侧 url / eventUrl 相同。
	// 响应**没有 ACAO** ⇒ `mode: "proxy"`（域名已登记 `src/index.js` 的 `PROXY_ALLOW_HOSTS`）。
	{
		id: "uma-kr",
		tz: "Asia/Seoul",
		name: "赛马娘·韩服",
		gacha: { url: T.parsers.umakr.UMA_KR_SCHEDULE_URL, kind: "official-html", mode: "proxy", fetcher: resolve("umakr.fetchUmaKr") },
		event: { url: T.parsers.umakr.UMA_KR_SCHEDULE_URL, kind: "official-html", mode: "proxy", fetcher: resolve("umakr.fetchUmaKr") }	},
	// 2026-11-15：无限暖暖（`wxnn`）—— 官网「资讯快报」列表接口（`/api/news`，无分页）；
	// 详情按 id 逐篇取（`/news/{id}` 的 `__NEXT_DATA__`），卡池 + 活动**同一份列表** ⇒ 两侧同一条 url。
	// 响应无 ACAO ⇒ `mode: "proxy"`（域名已登记 `src/index.js` 的 `PROXY_ALLOW_HOSTS`）。
	{
		id: "wxnn",
		tz: "Asia/Shanghai",
		name: "无限暖暖",
		gacha: { url: T.parsers.wxnn.WXNN_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("wxnn.fetchWxnn") },
		event: { url: T.parsers.wxnn.WXNN_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("wxnn.fetchWxnn") }},
	// 2026-11-15 炽焰天穹（cytq）：官方 H5 公告（`/web/announcement?phoneType=4` 列表 → 在期详情）。
	// 两侧**同一条列表 URL**（各自筛自己那类帖：卡池 is-gacha / 活动 is-event+is-campaign）。
	// 响应有 `Access-Control-Allow-Origin: *` ⇒ `mode: "direct"`（不进代理白名单）。
	{
		id: "cytq",
		tz: "Asia/Shanghai",
		name: "炽焰天穹",
		gacha: { url: T.parsers.cytq.CYTQ_LIST_URL, kind: "official-html", mode: "direct", fetcher: resolve("cytq.gachaCytq") },
		event: { url: T.parsers.cytq.CYTQ_LIST_URL, kind: "official-html", mode: "direct", fetcher: resolve("cytq.eventsCytq") }	},
	// 2026-11-15 碧蓝航线 —— 国服（hl）：活动侧 = B 站官方维护公告（biligame CMS，响应无 ACAO ⇒ proxy）。
	// 2026-12-26：卡池侧默认源也改为这条官方维护公告列表（`◆限时建造◆` 段）；bwiki「建造模拟器/限时建造/存档区」
	// （`prop=wikitext`；biligame 系主机 ⇒ proxy）降为 `altSources` 手动备选（键 `hl-bwiki-archive`）。见 `30-game-hl.js` 文件头 ①。
	{
		id: "hl",
		tz: "Asia/Shanghai",
		name: "碧蓝航线",
		gacha: { url: T.parsers.hl.HL_CN_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("hl.gachaHl") },
		event: { url: T.parsers.hl.HL_CN_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("hl.eventsHl") },
		altSources: [{ label: "Bwiki（不可靠）", url: T.parsers.hl.HL_BWIKI_ARCHIVE_URL, fetcher: "hl-bwiki-archive" }]
	},
	// 2026-11-15 碧蓝航线·日服（hl-jp）：卡池与活动**同一条**官方新闻列表（`/api/news/list`）。
	// 响应没有 ACAO（实测带 Origin 再测也是空）⇒ `mode: "proxy"`（域名已登记 `src/index.js` 的 PROXY_ALLOW_HOSTS）。
	{
		id: "hl-jp",
		tz: "Asia/Tokyo",
		name: "碧蓝航线·日服",
		gacha: { url: T.parsers.hl.HL_JP_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("hl.gachaHlJp") },
		event: { url: T.parsers.hl.HL_JP_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("hl.eventsHlJp") }
	},
	// 2026-11-15：公主连结 Re:Dive·繁中服（`pcr-tw`）—— So-net 官网公告（`/news?page=1` SSR）。
	// 卡池与活动**同一条列表**（详情按 id 缓存）；响应无 ACAO ⇒ `mode: "proxy"`（域名已登记
	// `src/index.js` 的 `PROXY_ALLOW_HOSTS`）。时区 `Asia/Taipei`（繁中服墙钟）。
	{
		id: "pcr-tw",
		tz: "Asia/Taipei",
		name: "公主连结Re:Dive·繁中服",
		gacha: { url: T.parsers["pcr-tw"].PCR_TW_LIST_URL, kind: "official-html", mode: "proxy", fetcher: resolve("pcr-tw.gachaPcrTw") },
		event: { url: T.parsers["pcr-tw"].PCR_TW_LIST_URL, kind: "official-html", mode: "proxy", fetcher: resolve("pcr-tw.eventsPcrTw") }
	},
	// 2026-11-15：プリンセスコネクト！Re:Dive·日服（`pcr-jp`）—— microCMS 官方公告。
	// 卡池与活动**同一条列表**（filters 同时圈「ガチャ」标题与 `イベント` 分类；详情按 id 缓存）。
	// 实测两个端点都 200 且 `Access-Control-Allow-Origin: *`、预检放行 `X-Microcms-Api-Key`
	// ⇒ 直连（`mode: "direct"`），**不**进 `PROXY_ALLOW_HOSTS`。时区 `Asia/Tokyo`（源站墙钟）。
	{
		id: "pcr-jp",
		tz: "Asia/Tokyo",
		name: "公主连结Re:Dive·日服",
		gacha: { url: T.parsers["pcr-jp"].PCR_JP_LIST_URL, kind: "official-api", mode: "direct", fetcher: resolve("pcr-jp.gachaPcrJp") },
		event: { url: T.parsers["pcr-jp"].PCR_JP_LIST_URL, kind: "official-api", mode: "direct", fetcher: resolve("pcr-jp.eventsPcrJp") }
	},
	// 2026-11-15：雷索纳斯（`reso`）—— **卡池主源 = bwiki「活动日历」** 的 wikitext（`action=raw` 正文 +
	// `api.php?action=query&prop=revisions` 只补年份；必须带 `Referer: https://wiki.biligame.com/`）。
	// **活动侧默认置空**（`event: null` = 未配置、不抓取；用户 2026-11-15 晚口径）—— 原 bwiki 活动档
	// 降为 `eventAltSources` 里的手动备选「Bwiki 活动日历（停更）」（该页活动数据自 2024-10-08 后就没有了），
	// 抓取器键 `reso-activity-stopped`；另一条备选 = 官网首页 `soli-reso.com` 的内联 `notice_json`
	// （更新公告；双重转义；整页 7,451,933 B；24h 缓存）「官网公告（停更）」。
	// 卡池/活动两处响应都无 ACAO ⇒ `mode: "proxy"`。
	{
		id: "reso",
		tz: "Asia/Shanghai",
		name: "雷索纳斯",
		gacha: { url: T.parsers.reso.RESO_RAW_URL, kind: "wiki", mode: "proxy", fetcher: resolve("reso.gachaReso") },
		event: null,
		altSources: [{
			label: T.parsers.reso.RESO_ALT_SOURCE_LABEL,
			url: T.parsers.reso.RESO_HOME,
			fetcher: T.parsers.reso.RESO_ALT_FETCHER
		}],
		eventAltSources: [
			{
				label: T.parsers.reso.RESO_EVENT_ALT_SOURCE_LABEL,
				url: T.parsers.reso.RESO_RAW_URL,
				fetcher: T.parsers.reso.RESO_EVENT_ALT_FETCHER
			},
			{
				label: T.parsers.reso.RESO_ALT_SOURCE_LABEL,
				url: T.parsers.reso.RESO_HOME,
				fetcher: T.parsers.reso.RESO_ALT_FETCHER
			}
		]
	},
	// 2026-11-15：幻塔（`tof`，国服）—— 官网 `gamenews` 列表（SSR，第 1 页 6 条版本公告）+ **最新版本那篇**
	// 的正文；**只接卡池侧**（活动侧没有可靠源 ⇒ `event: null` = 设置页「未配置」）。
	// 响应无 ACAO（带 Origin 再测也是空）⇒ `mode: "proxy"`（域名已登记 `src/index.js` 的 PROXY_ALLOW_HOSTS）。
	{
		id: "tof",
		tz: "Asia/Shanghai",
		name: "幻塔",
		// 2026-12-26：两侧都接官网 `gamebroad`（版本更新公告）；旧 `gamenews` 降为**手动备选**（不做任何自动回退）。
		gacha: { url: T.parsers.tof.TOFG_LIST_URL, kind: "official-html", mode: "proxy", fetcher: resolve("tof.gachaTofBroad") },
		event: { url: T.parsers.tof.TOFG_LIST_URL, kind: "official-html", mode: "proxy", fetcher: resolve("tof.eventsTofBroad") },
		altSources: [{ label: "官网新闻（gamenews）", url: T.parsers.tof.TOF_LIST_URL, fetcher: "tof-gamenews" }]
	},
	// 2026-11-15：盲盒派对（`gachaparty`）—— 两侧**不同 URL**：
	// 卡池 = bwiki `模板:近期盲盒扭蛋` 的 wikitext（`prop=wikitext`）；
	// 活动 = 同站 SMW `action=ask` 查 `分类:活动`（首页那份 `模板:近期活动` 只有结束时刻、没有起点
	// ⇒ 按仓库口径构不成窗口，不取它）。两处都要 `Referer`，响应无 ACAO ⇒ `mode: "proxy"`。
	{
		id: "gachaparty",
		tz: "Asia/Shanghai",
		name: "盲盒派对",
		gacha: { url: T.parsers.gachaparty.GACHAPARTY_POOL_URL, kind: "wiki", mode: "proxy", fetcher: resolve("gachaparty.gachaGachaparty") },
		event: { url: T.parsers.gachaparty.GACHAPARTY_EVENT_URL, kind: "wiki", mode: "proxy", fetcher: resolve("gachaparty.eventsGachaparty") }
	},
	// 2026-11-15 第三批：碧蓝幻想（`gbf`）/ 舰队Collection（`kancolle`）—— 两条都**只接活动侧**
	// （卡池 `url: ""` = 未配置：GBF 的卡池/公告是登录态数据、kancolle 没有"卡池"这个概念）。
	// 两个源站（gbf-wiki.com / wikiwiki.jp）响应都**没有 ACAO** ⇒ `mode: "proxy"`
	// （域名已登记 `src/index.js` 的 `PROXY_ALLOW_HOSTS`）。时区都是源站自身口径 Asia/Tokyo。
	{
		id: "gbf",
		tz: "Asia/Tokyo",
		name: "碧蓝幻想·日服",
		gacha: null,
		event: { url: T.parsers.gbf.GBF_EVENTS_URL, kind: "wiki", mode: "proxy", fetcher: resolve("gbf.eventsGbf") }
	},
	{
		id: "kancolle",
		tz: "Asia/Tokyo",
		name: "舰队Collection·日服",
		gacha: null,
		event: { url: T.parsers.kancolle.KANCOLLE_EVENTS_URL, kind: "wiki", mode: "proxy", fetcher: resolve("kancolle.eventsKancolle") }
	},
	// 2026-11-15：闪耀暖暖·国服（`nikki4`）—— 2026-11-26 起**两侧都抓官网新闻 API**
	// （列表 `/api/v1/news?section=1|0` + 详情 `/api/v1/news/{id}`；旧「活动侧读首页 4 条精选」已删）。
	// 响应无 ACAO ⇒ `mode: "proxy"`（`/api/` 路径还必须不发 Origin，见抓取器注释）。
	{
		id: "nikki4",
		tz: T.parsers.nikki4.NIKKI4_TZ,
		name: "闪耀暖暖",
		gacha: { url: T.parsers.nikki4.NIKKI4_NEWS_API, kind: "official-api", mode: "proxy", fetcher: resolve("nikki4.gachaNikki4") },
		event: { url: T.parsers.nikki4.NIKKI4_NEWS_API, kind: "official-api", mode: "proxy", fetcher: resolve("nikki4.eventsNikki4") }
	},
	// 2026-11-15：アイドルマスター系列 5 款（`gakumas` / `shinycolors` / `millisita` / `deresute` / `shanison`）——
	// 每款一个**月份页**（`melonpapapapa-n.com` 的「イベント・ガシャ開催スケジュール一覧」）。
	// 卡池（cat-gacha）与活动（cat-event）**同一张表** ⇒ 两侧同一条 URL、轮内共享一次请求；
	// 注册地址由 `imasMonthUrlNow` 按 now 现算（月份页路径含 YYYYMM），抓取器内部也按 now 现算，
	// 所以 `url` 只是"当前可点开的那个月份页"，不参与抓取路由。响应无 ACAO ⇒ `mode: "proxy"`
	// （域名已登记 `src/index.js` 的 `PROXY_ALLOW_HOSTS`）。
	{
		id: "gakumas",
		tz: "Asia/Tokyo",
		name: "学园偶像大师·日服",
		gacha: { url: T.parsers.idolmaster.imasMonthUrlNow("gakumas"), kind: "third-party", mode: "proxy", fetcher: resolve("idolmaster.imasFetchGakumas") },
		event: { url: T.parsers.idolmaster.imasMonthUrlNow("gakumas"), kind: "third-party", mode: "proxy", fetcher: resolve("idolmaster.imasFetchGakumas") }
	},
	{
		id: "shinycolors",
		tz: "Asia/Tokyo",
		name: "偶像大师 闪耀色彩·日服",
		gacha: { url: T.parsers.idolmaster.imasMonthUrlNow("shinycolors"), kind: "third-party", mode: "proxy", fetcher: resolve("idolmaster.imasFetchShinycolors") },
		event: { url: T.parsers.idolmaster.imasMonthUrlNow("shinycolors"), kind: "third-party", mode: "proxy", fetcher: resolve("idolmaster.imasFetchShinycolors") }
	},
	{
		id: "millisita",
		tz: "Asia/Tokyo",
		name: "偶像大师 百万现场 剧场时光·日服",
		gacha: { url: T.parsers.idolmaster.imasMonthUrlNow("millisita"), kind: "third-party", mode: "proxy", fetcher: resolve("idolmaster.imasFetchMillisita") },
		event: { url: T.parsers.idolmaster.imasMonthUrlNow("millisita"), kind: "third-party", mode: "proxy", fetcher: resolve("idolmaster.imasFetchMillisita") }
	},
	{
		id: "deresute",
		tz: "Asia/Tokyo",
		name: "偶像大师 灰姑娘女孩 星光舞台·日服",
		gacha: { url: T.parsers.idolmaster.imasMonthUrlNow("deresute"), kind: "third-party", mode: "proxy", fetcher: resolve("idolmaster.imasFetchDeresute") },
		event: { url: T.parsers.idolmaster.imasMonthUrlNow("deresute"), kind: "third-party", mode: "proxy", fetcher: resolve("idolmaster.imasFetchDeresute") }
	},
	// 2026-11-15：同系列第 5 款 `shanison`（シャイニーカラーズ Song for Prism，源站代号 `ss`）——
	// 注册形态与上面 4 条**完全一致**（同一个月份页、卡池/活动两侧共享一次抓取）。
	{
		id: "shanison",
		tz: "Asia/Tokyo",
		name: "偶像大师 闪耀色彩 Song for Prism·日服",
		gacha: { url: T.parsers.idolmaster.imasMonthUrlNow("shanison"), kind: "third-party", mode: "proxy", fetcher: resolve("idolmaster.imasFetchShanison") },
		event: { url: T.parsers.idolmaster.imasMonthUrlNow("shanison"), kind: "third-party", mode: "proxy", fetcher: resolve("idolmaster.imasFetchShanison") }
	},
	// 2026-11-15：棕色尘埃2（`browndust2`）—— 第三方卡池史站点 bannerhistory.app 的
	// `/en/bd2-pickup-history`（Next.js RSC flight 负载里的 `rows[].groups[]`：池名 + 角色 +
	// 绝对毫秒起止，页面自报 `sourceZone:"Asia/Seoul"`）。**只接卡池侧**（该站没有活动档期）；
	// 响应无 ACAO ⇒ `mode: "proxy"`（域名已登记 `src/index.js` 的 PROXY_ALLOW_HOSTS）。
	{
		id: "browndust2",
		tz: T.parsers.browndust2.BROWNDUST2_TZ,
		name: "棕色尘埃2·国际服",
		// 2026-12-26：默认源 = 官方公告 API（卡池 = inspection 分类的维护公告；活动 = event 分类），
		// 旧第三方 bannerhistory.app 仍是**手动备选**（`altSources`，不做任何自动回退）。
		gacha: { url: T.parsers.browndust2.BROWNDUST2_OFFICIAL_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("browndust2.browndust2OfficialGacha") },
		event: { url: T.parsers.browndust2.BROWNDUST2_EVENT_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("browndust2.browndust2OfficialEvents") },
		altSources: [{ label: T.parsers.browndust2.BROWNDUST2_SOURCE_LABEL, url: T.parsers.browndust2.BROWNDUST2_URL, fetcher: "bd2-bannerhistory" }]
	},
	{
		id: "crashfever",
		tz: T.parsers.batch5.CRASHFEVER_TZ,
		name: "粉碎狂热·日服",
		gacha: { url: T.parsers.batch5.CRASHFEVER_URL, kind: "wiki", mode: "proxy", fetcher: resolve("batch5.crashfeverGacha") },
		event: null
	},
	{
		id: "gwdz",
		tz: T.parsers.batch5.GWDZ_TZ,
		name: "怪物弹珠·日服",
		gacha: { url: T.parsers.batch5.GWDZ_GACHA_URL, kind: "wiki", mode: "proxy", fetcher: resolve("batch5.gwdzGacha") },
		event: { url: T.parsers.batch5.GWDZ_CAL_URL, kind: "wiki", mode: "proxy", fetcher: resolve("batch5.gwdzEvents") }
	},
	// 2026-12-26 白银之城（silver）—— 官网新闻 API（events 分类：卡池「限时剧目/独白开场」+ 活动
	// 「活动时间/开启时间」）；两侧同一条列表 URL；响应无 ACAO ⇒ proxy（域名已登记
	// src/index.js 的 PROXY_ALLOW_HOSTS）。
	{
		id: "silver",
		tz: T.parsers.silver.SILVER_TZ,
		name: "白银之城",
		gacha: { url: T.parsers.silver.SILVER_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("silver.silverGacha") },
		event: { url: T.parsers.silver.SILVER_LIST_URL, kind: "official-api", mode: "proxy", fetcher: resolve("silver.silverEvents") }
	}
);

//#region 查找 / 列 id（各批次原有的便捷函数）
export function findSource(id) { return NEXT_SOURCES.find((s) => s.id === id) || null; }
export function findSourceB2(id) { return SOURCES_B2.find((s) => s.id === id) || null; }
export function findSourceP6(id) { return SOURCES_P6.find((s) => s.id === id) || null; }
export function findSourceP8(id) { return SOURCES_P8.find((s) => s.id === id) || null; }
export function findSourceP9(id) { return SOURCES_P9.find((s) => s.id === id) || null; }
export function listIdsP6() { return SOURCES_P6.map((s) => s.id); }
export function listIdsP8() { return SOURCES_P8.map((s) => s.id); }
export function listIdsP9() { return SOURCES_P9.map((s) => s.id); }
//#endregion

export function stats() {
	return { sources: NEXT_SOURCES.length, ids: NEXT_SOURCES.map((s) => s.id) };
}

//#region 备选源抓取器表（原 registry-extras.js；键 → 真实函数）
export const EXTRA_GACHA_FETCHERS = {
	"uma-jp-umapyoi": resolve("umapyoi.gachaUmapyoi"),
	"bandori-bestdori-gacha": resolve("bestdori.gachaBestdori"),
	"kedr-kaxi": resolve("bwiki.gachaKedr"),
	"uma-cn-bwiki": resolve("bwiki.gachaUmaCn"),
	"ournotes-global-gacha": resolve("ournotes-global.gachaOurNotesGlobal"),
	// 2026-11-11：嘟嘟脸默认源换 TapTap，旧 B 站公告降为备选（抓取器自带 tz=+540）
	"ddlezj-biligame": resolve("biligame-announce.gachaDdlezj"),
	// 2026-11-15：雷索纳斯备选源 = 官网首页内联 JSON（主源换回 bwiki 后，它降为手动备选）
	"reso-official": resolve("reso.gachaResoOfficial"),
	// 2026-12-03：棕色尘埃2 默认源换成官方公告 API（browndust2），旧第三方 bannerhistory.app
	// 降为该条目的手动备选 —— 抓取器仍是原解析入口（备选源不另造一份实现）。
	"bd2-bannerhistory": resolve("browndust2.browndust2Gacha"),
	// 2026-12-26：幻塔默认源迁到官网 gamebroad，旧 gamenews 降为手动备选（不做任何自动回退）。
	"tof-gamenews": resolve("tof.gachaTof"),
	// 2026-12-26：碧蓝航线国服默认卡池源改为官方维护公告，bwiki 存档区降为手动备选。
	"hl-bwiki-archive": resolve("hl.gachaHlBwiki"),
	// 抓取器直接别名到原解析器（解析代码只有一份）。
};
export const EXTRA_EVENT_FETCHERS = {
	"uma-jp": {
		"uma-jp-bwiki": resolve("bwiki.eventsUmaJp"),
	},
	"bandori": {
		"bandori-bestdori-event": resolve("bestdori.eventsBestdori"),
	},
	"stellasora": {
		"stellasora-bwiki": resolve("bwiki.eventsStellasora"),
	},
	"ournotes-global": {
		"ournotes-global-event": resolve("ournotes-global.eventsOurNotesGlobal"),
	},
	"ddlezj": {
		"ddlezj-biligame": resolve("biligame-announce.eventsDdlezj"),
	},
	// 2026-11-15：雷索纳斯备选源 = 官网首页内联 JSON（主源换回 bwiki 后，它降为手动备选）
	"reso": {
		// 2026-11-15 晚：活动侧默认置空，原 bwiki 活动档降为备选（停更）—— 别名到原活动抓取器。
		"reso-activity-stopped": resolve("reso.eventsReso"),
		"reso-official": resolve("reso.eventsResoOfficial"),
	},
};
//#endregion

//#region P9 自带的一组备选抓取器（原 registry-p9.js 的 EXTRA_*_FETCHERS_P9）
export const EXTRA_GACHA_FETCHERS_P9 = {
	"uma-cn-bwiki": resolve("bwiki.gachaUmaCn"),
	"ournotes-global-gacha": resolve("ournotes-global.gachaOurNotesGlobal"),
};
export const EXTRA_EVENT_FETCHERS_P9 = {
	"ournotes-global": {
		"ournotes-global-event": resolve("ournotes-global.eventsOurNotesGlobal"),
	},
};
//#endregion

//#region DRIFT 守卫：合并结果里每个 id 若在运行时 SOURCES 里存在，tz/name 必须一致
{
	const drift = [];
	for (const s of NEXT_SOURCES) {
		const live = T.SOURCES.find((x) => x.id === s.id);
		if (!live) continue;                    // p4 的米游社承载条目（genshin-official 等）本来就不在运行时
		if (live.tz !== s.tz) drift.push(`${s.id}.tz 快照=${s.tz} 运行时=${live.tz}`);
		if (live.name !== s.name) drift.push(`${s.id}.name 快照=${s.name} 运行时=${live.name}`);
	}
	if (drift.length) throw new Error("registry-shim 与运行时 SOURCES 漂移（请重跑 gen-registry-snapshot2.mjs）：\n  " + drift.join("\n  "));
}
//#endregion
