// src/client/30-game-idolmaster.js —— アイドルマスター（偶像大师）系列 5 款（2026-11-15 接入）
//
//   学園アイドルマスター（gakumas） / シャイニーカラーズ（shinycolors） /
//   ミリオンライブ！シアターデイズ（millisita） / シンデレラガールズ スターライトステージ（deresute）/
//   シャイニーカラーズ Song for Prism（shanison，2026-11-15 追加）
//   全部日服，tz = Asia/Tokyo（JST，无夏令时）；每款一个条目，卡池 + 活动**两侧**都接。
//
// ── 先说结论：为什么默认源不是官网公告 ────────────────────────────────────────
//   原本四款的「官网」都实测过（2026-11-15，均为 HTTP 200；第 5 款 シャニソン 的判据见下节）：
//     · gakuen.idolmaster-official.jp            —— WordPress。`wp-json/wp/v2/posts` 只有 11 条
//       媒体素材（fankit / comic 页面），没有游戏内公告；`/news/` 直接回落到首页。
//     · shinycolors.idolmaster-official.jp       —— 纯静态宣传站（story / idol / movie 链接），
//       没有 news 路径（旧域 shinycolors.idolmaster.jp/news/ 301 到首页；robots.txt 403）。
//     · millionlive-theaterdays.idolmaster-official.jp —— 同款静态宣传站，`/news/` 是 404。
//     · cinderellagirls.idolmaster-official.jp   —— WordPress。`news` 自定义 post type 是
//       **ポータル新闻的镜像**（列表项直接外链 `idolmaster-official.jp/news/01_xxxxx`），
//       `event` post type 是线下活动（xR LIVE / 联名咖啡），不是游戏内。
//   系列统一新闻/日程在 `idolmaster-official.jp` 的 CMS API（Next.js；`/sitern/api/cmsbase/Token/get`
//   → `/sitern/api/idolmaster/Article/list`）。逐 brand 实测：
//     · `category:["SCHEDULE"]` 的 `article_list[]` 有 `title` + `event_startdate`/`event_enddate`
//       （官方、含时刻），但内容是**线下**联动/物贩/生放送/radio；全年 `subcategory:["GAME"]`
//       每 brand 只有 2~10 条且全是生放送（GAKUEN 全年 2 条，都是 #APラウンジ 配信）。
//     · `category:["NEWS"]` 是物贩/直播/联动公告。**仅ミリシタ**例外：GAME 子类里有
//       「期間限定イベント…を開催中！」（活动名 + 结束时刻），但起点写「開催中」⇒ 起点未知，
//       按仓库口径（起点未知不进外显）构不成可用窗口。其余三款的卡池/活动只发在**游戏内**
//       （アプリ内お知らせ），网页没有。
//   ⇒ 官方站拿不到「游戏内卡池/活动 + 起止」。按「某款找不到源就不做该款」本来这几款都该放弃；
//     但实测社区汇总站 **melonpapapapa-n.com** 的「イベント・ガシャ開催スケジュール一覧」各款都有
//     逐条 `日程（起止到分） + 概要（名称）`，且卡池/活动分类明确（cat-gacha / cat-event），
//     是这套系列**唯一**覆盖全系列且起止到分的源（Game8 只有ガチャ履歴且只到日；GameWith
//     没有对应页；官方ポータル没有游戏内日程）。所以五款都接它，来源标签逐字 =
//     `melonpapapapa（日文）`（2026-11-15 用户口径：源站文案是日文原文 ⇒ 加「（日文）」后缀；
//     2026-11-17 用户要求去掉「総合カレンダー」，只留站点名 + 语言后缀）。
//     条目 `name` 保持中文译名 + ·日服 后缀，**不带**语言后缀。
//
// ── 第 5 款是怎么定的（2026-11-15 实测，不猜）──────────────────────────────────
//   源站品牌代号实测 5 个：`gm` / `sc` / `ml` / `cgss` / **`ss`**。`ss` 页真实存在：
//     GET https://melonpapapapa-n.com/imas_ss_202611/  → 200 / text/html; charset=UTF-8 / 708042 B
//   页面 `<title>` = 「【シャニソン】2026年11月 イベント・ガシャ開催スケジュール一覧【11/14更新】」
//   （`シャニソン` = シャイニーカラーズ Song for Prism 的官方简称），表 class =
//   `imas-calendar-table simple-mode brand-shanison` —— 与 gm/sc/ml/cgss **完全同构**：
//   表头 `日程 | 概要`；每行 `date-line start/end` 各含 `d-text`（M/D）+ `t-text`（H:MM）；
//   `event-badge cat-*` + `title-simple`；行内同样是游戏内卡池/活动 + 起止到分。
//   ⇒ `ss` = **シャイニーカラーズ Song for Prism**（サイスタ/シャニソン），**不是** スターリットシーズン
//     （后者不在 melonpapapapa 的品牌代号里，且本页标题直接写死「シャニソン」）。
//   本款配色也取源站自己的 brand 色（`.hub-month-card.brand-shanison { border-color:#28B4E5; }`）。
//
// ── 源（每款一个月份页；HTML）────────────────────────────────────────────────
//   GET https://melonpapapapa-n.com/imas_{gm|sc|ml|cgss|ss}_YYYYMM/
//       200 / text/html; charset=UTF-8 / 620~730 KB（实测 2026-11-15）；**无 ACAO** ⇒ 走宿主代理。
//       本款那份表：`<table class='imas-calendar-table simple-mode brand-<brand>'>`
//       （brand class 见 IMAS_BRANDS），表头「日程 | 概要」，每行 `<tr class='calendar-row …'>`：
//         · `<td class='cal-date'>` 里两个 `<div class='date-line start|end'>`，各含
//           `<span class='d-text'>M/D</span>` + `<span class='t-text'>H:MM</span>`（JST 墙钟）；
//         · `<td class='cal-content'>` 里 `<span class='event-badge cat-…'>` + 名称。
//       cat-gacha ⇒ 卡池侧；cat-event ⇒ 活动侧；其余（ショップ / ログボ / メンテ / キャンペーン /
//       ミッション / その他）**一律不进** —— 面板的「活动」列是游戏内活动，不是商店/登录奖励。
//
// ── 请求数（每款）────────────────────────────────────────────────────────────
//   月份页 **1 次**（当月）。两种情况下会多抓**上一月页**（合计 2 次）：
//     ① 当月页两侧都没有覆盖 now 的条目（月初 —— 跨月池/活动只在上一月页里带完整起点，
//        例如 10/28~11/6）；
//     ② 当月页还没发布 / 取不到（月初页面可能尚未建好）⇒ 直接用上一月页兜底；
//        两个都取不到才抛。
//   ⇒ 稳态 1 次，月初那几天 2 次。卡池与活动同一条地址、一次抓取同时产出两侧字段 ⇒ 轮内只抓一次
//   （round cache，同 wxnn）。没有详情请求、没有详情缓存。
//
// ── 失败语义 ────────────────────────────────────────────────────────────────
//   · 找不到本款表 ⇒ 抛 `imas-<brand>-no-table`（结构变了，不是「未公布」）；
//   · 表在、也有 cat-gacha/cat-event 行，但一条窗口都拼不出来 ⇒ 抛 `imas-<brand>-rows-changed`
//     （日期锚点结构变了 —— 绝不静默成「本期没有卡池」）；
//   · 当月页没覆盖 + 上月页取不到 ⇒ 只用当月页（跨月补抓只是优化，不是腿）→ 无覆盖 ⇒ null；
//   · 当月页取不到 + 上月页也取不到 ⇒ 抛（真失败；用当月页那个错当原因）；
//   · 有数据但没有覆盖 now 的 ⇒ null（未公布）。
//
// ── 口径 ────────────────────────────────────────────────────────────────────
//   · 条目事实 `{ name, startTs, endTs, raw }`；raw = 源站原样的 `M/D H:MM ~ M/D H:MM`。
//     startTs/endTs 由**该月份页的年份** + JST 墙钟换算（跨年走共用 `endsNextYear`）。
//   · **终点未定**（2026-11-26 活网审计 B：源站「開催中のイベント 2件」里
//     `プロデュースランキングシーズン2` 只给起点、终点写「未定」）⇒ `endTs = null`、`raw` 记
//     `MM-DD HH:MM ~ 未定`：**起点明确且已开始**的这类条目进悬停/数组（事实不丢），
//     但**外显仍只取两端明确的**（`coversNow`）—— 不拿"没结束"当"永远在开"。
//   · 跨年：结束月日排在起点之前 ⇒ 次年（审计现场 `プロデューサーランキング シーズン5`
//     `11/16 11:00 ~ 2/15 4:59` = 2027-02-15；旧实现只认 12→1，把 11→2 当脏行丢了）。
//     源站倒挂日期（跨年后 > 183 天，如 `11/14 → 10/30`）仍整行丢弃，不编假窗口。
//   · 一行脏数据（结束早于开始）⇒ 整行丢弃。
//   · 卡池侧剔掉 cat-gacha 里被误分类的赠品（名称含「プレゼント」，实测 gm-202611 有一条
//     「名刺背景…プレゼント」）；活动侧剔掉同一活动的「…折り返し期間」（下半场子区间，与正篇同窗、
//     重复 —— 实测 ml-202610 的「プラチナスターチューン…折り返し期間」）。
//   · 当期 = `coversNow`（两端都要明确）里**结束最早**的那条；悬停/数组 = `coveredOrOpen` ∪ 终点未定，
//     排序走共用 `poolHoverOrderOf` / `sortEventItems` —— 与仓库其它来源同一套判据，不另写。

		// ── 常量 ──
		const IMAS_TZ = "Asia/Tokyo";
		const IMAS_ORIGIN = "https://melonpapapapa-n.com";
		const IMAS_REFERER = "https://melonpapapapa-n.com/";
		const IMAS_SOURCE_LABEL = "melonpapapapa（日文）";
		// cat-gacha 里的赠品（不是池）。实测只有 1 条，但进悬停会让人以为它是池。
		const IMAS_GACHA_SKIP_RE = /プレゼント/;
		// cat-event 里的下半场子区间（同一活动重复一段，且与正篇同窗）。
		const IMAS_EVENT_SKIP_RE = /折り返し期間\s*$/;

		// ── 探头/并列条短名（2026-11-26 names-B1，**只给数组条目的 `show`，title 与悬停不动**）──
		// 源站「概要」列是**自由文本**，没有独立的池名字段；但 5 款的写法有稳定的词法结构：
		//   `[前缀修饰] 核心名 + [体裁尾巴]`
		//   · 体裁尾巴（= 抽卡类型，不是名字）：`特別アイドルスタンプガシャ` / `特別アイドルステップアップガシャ`
		//     / `特別ステップアップガシャ` / `ステップアップガシャ` / `スタンプガシャ` / `ガシャ` / `ガチャ`；
		//     shanison 还会在尾巴后带年份（`…ガシャ2026`）⇒ 尾巴 + `20\d\d` 一起剥。
		//   · 前缀修饰（= 取得条件，不是名字）：`有償限定` / `限定入り` / `SSR最大N%` / `SSR最大N倍`。
		//   · 确定性尾巴（gakumas 实测）：`…限定 SSR Pアイドル確定` / `…限定 SSR SSRサポートカード確定`
		//     —— `SSR … 確定` 这一段是"保底规则"，不是这口池的名字。
		// 实测（2026-11-26 活网，见报告）：shinycolors 并列条最长 62 字、shanison 45、gakumas 41。
		// **不做字数截断**（用户 2026-11-18 口径）：只剥上面这三类**有源站措辞证据**的片段；
		// 剥完为空 / 不足 3 码点就**放弃这一步**（宁可留下原文，也不产出两字名）。
		const IMAS_POOL_TAIL_RE =
			/(?:特別アイドルステップアップガシャ|特別アイドルスタンプガシャ|特別ステップアップガシャ|ステップアップガシャ|スタンプガシャ|ガシャ|ガチャ)(?:20\d{2})?$/;
		const IMAS_POOL_QUALIFIER_RES = [
			/^有償限定\s+/u,
			/^限定入り\s+/u,
			/^SSR最大\d+%[!！]?\s*/u,
			/^SSR最大\d+倍[!！]?\s*/u
		];
		const IMAS_POOL_SSR_CLAUSE_RE = /\s+SSR\s.*$/;
		// 「」/【】是**装饰记号**（cleanRoleNames 对外显名也这么处理），不是名字的一部分。
		// 开括号直接删、闭括号换空格再压空白 —— 不能全删（否则 `【ふたりぶんわんだふる】市川 雛菜`
		// 会粘成 `ふたりぶんわんだふる市川 雛菜`）。『』不在内：那是作品/池的正式书名号。
		const IMAS_POOL_DECOR_OPEN_RE = /[「【]/gu;
		const IMAS_POOL_DECOR_CLOSE_RE = /[」】]/gu;
		/**
		 * 池名 → 并列条短名；拿不到（剥完与原文相同 / 只剩 <3 码点）⇒ `""`（调用方退回 title）。
		 * 纯字符串规则，无网络、无 now —— 单测可直接断言逐字输入输出。
		 */
		function imasPoolShortOf(name) {
			const orig = typeof name === "string" ? name.trim() : "";
			if (!orig) return "";
			let s = orig;
			let changed = false;
			for (;;) {
				const next = s.replace(IMAS_POOL_TAIL_RE, "").trim();
				if (next === s) break;
				if ([...next].length < 3) break;
				s = next;
				changed = true;
			}
			for (let again = true; again;) {
				again = false;
				for (const re of IMAS_POOL_QUALIFIER_RES) {
					const next = s.replace(re, "").trim();
					if (next !== s && [...next].length >= 3) { s = next; changed = true; again = true; break; }
				}
			}
			const noClause = s.replace(IMAS_POOL_SSR_CLAUSE_RE, "").trim();
			if (noClause !== s && [...noClause].length >= 3) { s = noClause; changed = true; }
			// 只有**结构上真的剥掉了什么**才给 show（避免「只是把【】换空格」也改变显示名）。
			if (!changed) return "";
			s = s.replace(IMAS_POOL_DECOR_OPEN_RE, "").replace(IMAS_POOL_DECOR_CLOSE_RE, " ")
				.replace(/\s+/gu, " ").trim();
			if ([...s].length < 3) return "";
			return s !== orig ? s : "";
		}

		// 五款的 slug（月份页路径前缀）+ 表里的 brand class（`brand-<cls>`）+ 面板名（日文原名）
		const IMAS_BRANDS = {
			gakumas: { slug: "imas_gm", cls: "brand-gakumasu", name: "学园偶像大师·日服" },
			shinycolors: { slug: "imas_sc", cls: "brand-shanimas", name: "偶像大师 闪耀色彩·日服" },
			millisita: { slug: "imas_ml", cls: "brand-mirishita", name: "偶像大师 百万现场 剧场时光·日服" },
			deresute: { slug: "imas_cgss", cls: "brand-deresute", name: "偶像大师 灰姑娘女孩 星光舞台·日服" },
			// 2026-11-15 追加：源站代号 `ss`，页面标题写「シャニソン」、brand class = brand-shanison。
			// 与上面的 shinycolors（シャニマス，brand-sc）是**同一系列的两个不同游戏**，id 不复用。
			shanison: { slug: "imas_ss", cls: "brand-shanison", name: "偶像大师 闪耀色彩 Song for Prism·日服" }
		};

		const IMAS_ROW_RE = /<tr class='calendar-row[\s\S]*?<\/tr>/g;
		const IMAS_START_BLOCK_RE = /<div class='date-line start'>([\s\S]*?)<\/div>/;
		const IMAS_END_BLOCK_RE = /<div class='date-line end'>([\s\S]*?)<\/div>/;
		const IMAS_DTEXT_RE = /<span class='d-text'>([^<]*)<\/span>/;
		const IMAS_TTEXT_RE = /<span class='t-text'>([^<]*)<\/span>/;
		const IMAS_BADGE_RE = /event-badge (cat-[\w-]+)[^>]*>([^<]*)</;
		const IMAS_TITLE_RE = /<span class='title-simple'>([\s\S]*?)<\/span>/;
		const IMAS_MD_RE = /^(\d{1,2})\/(\d{1,2})$/;
		const IMAS_HM_RE = /^(\d{1,2}):(\d{2})$/;

		// 轮内缓存：brand → { key, promise }（卡池/活动两侧同一次尝试只抓一次）
		const IMAS_ROUND_CACHE = {};

		// ── 月份页地址 ──
		function imasMonthUrlOf(slug, year, mo) {
			return IMAS_ORIGIN + "/" + slug + "_" + year + String(mo).padStart(2, "0") + "/";
		}

		// 上一个自然月（1 月 → 上一年 12 月）
		function imasPrevMonthOf(year, mo) {
			return mo <= 1 ? { y: year - 1, mo: 12 } : { y: year, mo: mo - 1 };
		}

		// **注册用**地址：引擎创建那一刻的当月页（真实存在、可点开；抓取器自己按 now 现算月份，不读它）
		function imasMonthUrlNow(brandKey) {
			const w = sourceWallParts(nowMs(), IMAS_TZ);
			return imasMonthUrlOf(IMAS_BRANDS[brandKey].slug, w.y, w.mo);
		}

		// ── 页面 → 本款表 ──
		function imasTableOf(html, brandKey) {
			const brand = IMAS_BRANDS[brandKey];
			if (!brand) return "";
			const re = new RegExp("<table class='imas-calendar-table[^']*" + brand.cls + "[^']*'>[\\s\\S]*?</table>");
			const m = re.exec(String(html == null ? "" : html));
			return m ? m[0] : "";
		}

		// ── 行内小字段 ──
		function imasMonthDayOf(text) {
			const m = IMAS_MD_RE.exec(String(text == null ? "" : text).trim());
			return m ? { mo: Number(m[1]), d: Number(m[2]) } : null;
		}

		function imasClockOf(text) {
			const m = IMAS_HM_RE.exec(String(text == null ? "" : text).trim());
			return m ? { h: Number(m[1]), mi: Number(m[2]) } : null;
		}

		/** 一个 `date-line` 块 → `{ mo, d, h, mi }`；缺日期或时刻 ⇒ null（无锚点就不产出条目）。 */
		function imasDateOf(block) {
			if (!block) return null;
			const day = imasMonthDayOf((IMAS_DTEXT_RE.exec(block) || [])[1]);
			const clock = imasClockOf((IMAS_TTEXT_RE.exec(block) || [])[1]);
			if (!day || !clock) return null;
			return { mo: day.mo, d: day.d, h: clock.h, mi: clock.mi };
		}

		/**
		 * 两端墙钟 → `{ startTs, endTs, raw }`；**起点**缺 / 脏数据（跨年窗口超过半年）⇒ null。
		 * · 终点缺（源站只给起点，2026-11-26 审计实测「プロデュースランキングシーズン2」= `11/16 11:00 ～ 未定`）
		 *   ⇒ `endTs = null`（**终点未定**），`raw` 记 `M/D H:MM ~ 未定`；外显仍只取两端明确的（见 `imasSidePayloadOf`）。
		 * · 跨年：结束月日排在起点之前 ⇒ 终点记**次年**（2026-11-26 审计：シーズン5 `11/16 11:00 ~ 2/15 4:59`
		 *   是 2027-02-15）。旧实现只认「12 月 → 次年 1 月」，把 11→2 这种真跨年当脏行整行丢了。
		 * · 脏行防线：跨年窗口跨度 > 183 天 ⇒ null（源站把日期写反时会变成 ~350 天；
		 *   实测 cat-shop 有一条 `11/14 13:00 -> 10/30 23:59`，虽被类别过滤，仍不编假窗口）。
		 */
		function imasWindowOf(start, end, year, tz) {
			if (!start) return null;
			const hm = (x) => String(x.h).padStart(2, "0") + ":" + String(x.mi).padStart(2, "0");
			const startTs = sourceInstant(year, start.mo, start.d, start.h, start.mi, tz);
			if (!end) {
				// raw 用 `MM-DD HH:MM ~ 未定` 的破折号形态（不是源站斜杠 `M/D`）：它还要被数组层
				// `dataArrayWindowOf` 的**单边分支**反解析回 startTs（`parseDisplayRange` 只认 `MM-DD`），
				// 否则并列条目在数组里会整条丢 ts；悬停仍能完整表达"起点明确、终点未定"。
				const md = String(start.mo).padStart(2, "0") + "-" + String(start.d).padStart(2, "0");
				return { startTs, endTs: null, raw: md + " " + hm(start) + " ~ 未定" };
			}
			const rollover = endsNextYear(start.mo, start.d, end.mo, end.d);
			const endYear = rollover ? year + 1 : year;
			const endTs = sourceInstant(endYear, end.mo, end.d, end.h, end.mi, tz);
			if (!(endTs > startTs)) return null;
			if (rollover && endTs - startTs > 183 * 24 * 60 * 60 * 1000) return null;   // 源站倒挂日期（见上）
			return {
				startTs,
				endTs,
				raw: start.mo + "/" + start.d + " " + hm(start) + " ~ " + end.mo + "/" + end.d + " " + hm(end)
			};
		}

		/**
		 * 本款表 → `{ gacha: [{ name, startTs, endTs, raw }], events: [...] }`。
		 * year = 该月份页的年份（月份页 URL 里的 YYYY；不靠"本机今年"猜）。
		 * · 无表 ⇒ 抛 `imas-<brand>-no-table`（抓取器里判，这里只管表内容）；
		 * · 有 cat-gacha/cat-event 行却一条窗口都拼不出来 ⇒ 抛 `imas-<brand>-rows-changed`。
		 */
		function imasItemsFromTable(tableHtml, brandKey, year, tz) {
			const out = { gacha: [], events: [] };
			const rows = String(tableHtml == null ? "" : tableHtml).match(IMAS_ROW_RE) || [];
			let eligible = 0;
			for (const row of rows) {
				const badge = IMAS_BADGE_RE.exec(row);
				if (!badge) continue;
				const isGacha = badge[1] === "cat-gacha";
				const isEvent = badge[1] === "cat-event";
				if (!isGacha && !isEvent) continue;               // ショップ/ログボ/メンテ…一律不进
				const tm = IMAS_TITLE_RE.exec(row);
				if (!tm) continue;
				const name = htmlTextTight(tm[1]);
				if (!name) continue;
				eligible++;
				if (isGacha && IMAS_GACHA_SKIP_RE.test(name)) continue;
				if (isEvent && IMAS_EVENT_SKIP_RE.test(name)) continue;
				const start = imasDateOf((IMAS_START_BLOCK_RE.exec(row) || [])[1]);
				const end = imasDateOf((IMAS_END_BLOCK_RE.exec(row) || [])[1]);
				const win = imasWindowOf(start, end, year, tz);
				if (!win) continue;                               // 缺锚点 / 脏行 ⇒ 该条不产出
				(isGacha ? out.gacha : out.events).push({ name, startTs: win.startTs, endTs: win.endTs, raw: win.raw });
			}
			if (eligible > 0 && out.gacha.length + out.events.length === 0) {
				throw new Error("imas-" + brandKey + "-rows-changed");
			}
			return out;
		}

		// ── 抓取：当月页（必要时补上月页）──
		function imasDedupeItems(items) {
			const seen = new Set();
			const out = [];
			for (const x of Array.isArray(items) ? items : []) {
				const key = x.name + "|" + x.startTs + "|" + x.endTs;
				if (seen.has(key)) continue;
				seen.add(key);
				out.push(x);
			}
			return out;
		}

		function imasMergeItems(a, b) {
			return {
				gacha: imasDedupeItems([].concat((a && a.gacha) || [], (b && b.gacha) || [])),
				events: imasDedupeItems([].concat((a && a.events) || [], (b && b.events) || []))
			};
		}

		// 传输层超时 / 取消的判定：`AbortError`（条目预算到点 / 外部取消）、宿主代理 15s 超时
		// （`src/index.js` 回 502 {error:"timeout"}，92-dsh-env.js 归类成 `proxy-timeout`）以及底层
		// `ETIMEDOUT` 一类。命中 ⇒ 不拿"当月页还没发布"的兜底去串行补抓上一月页：两次请求相加
		// 会超过条目预算（25s），最后反而把真实原因盖成"超时"。
		function imasIsTimeoutErr(err) {
			const name = String((err && err.name) || "");
			const msg = String((err && err.message) || err || "");
			if (name === "AbortError" || /abort/i.test(msg)) return true;
			if (/^(?:proxy-)?timeout$/i.test(msg)) return true;
			if (/timed?[-_ ]?out/i.test(msg)) return true;
			return false;
		}
		function imasAbortErrOf(signal) {
			const reason = signal && signal.reason;
			if (reason && typeof reason === "object" && reason.name) return reason;
			const e = new Error("aborted");
			e.name = "AbortError";
			return e;
		}

		async function imasMonthItemsOf(brandKey, year, mo, tz, signal) {
			const url = imasMonthUrlOf(IMAS_BRANDS[brandKey].slug, year, mo);
			const html = await proxyFetchText(url, IMAS_REFERER, undefined, undefined, { signal });
			const table = imasTableOf(html, brandKey);
			if (!table) throw new Error("imas-" + brandKey + "-no-table");   // 结构变了（不是"未公布"）
			return imasItemsFromTable(table, brandKey, year, tz);
		}

		function imasCoversAny(items, now) {
			return (Array.isArray(items) ? items : []).some((x) => coversNow(x, now));
		}

		async function imasCollect(brandKey, tz, signal) {
			const now = nowMs();
			const wall = sourceWallParts(now, tz);
			const prev = imasPrevMonthOf(wall.y, wall.mo);
			let items = null;
			let curErr = null;
			try {
				items = await imasMonthItemsOf(brandKey, wall.y, wall.mo, tz, signal);
			} catch (err) {
				curErr = err;   // 当月页还没发布（月初）/ 结构变 —— 先记下，下面尝试上一月页
			}
			if (!items) {
				// 结构错（`imas-*`）⇒ **立刻抛**，绝不拿上一月页掩盖「页面改版」；
				// 只有"当月页还没发布 / 取不到"（传输层错）才用上一月页兜底。
				if (curErr && /^imas-/.test(String(curErr.message || ""))) throw curErr;
				// 传输层超时 / 取消 ⇒ 同样立刻抛：串行补抓上一月页只会再吃一次超时，把条目预算耗光。
				if (curErr && (imasIsTimeoutErr(curErr) || (signal && signal.aborted))) throw curErr;
				// 当月页取不到 ⇒ 用上一月页兜底（跨月条目本来也只在上一月页里带完整起点）；
				// 两个都取不到才抛（真失败，用当月页那个错当原因）。
				try {
					items = await imasMonthItemsOf(brandKey, prev.y, prev.mo, tz, signal);
				} catch (err2) {
					throw curErr || err2;
				}
			} else if (!imasCoversAny(items.gacha, now) || !imasCoversAny(items.events, now)) {
				// 当月页在、但**任一侧**没有覆盖 now 的条目 ⇒ 补抓上一月（跨月条目只在上一月页里
				// 带完整起点）。⚠️ 2026-12-03 修正：原先要求「两侧都缺」才补抓，于是当月页只要有一口
				// 生日池在期（millisita 12/3 = 野々原茜 Birthdayガシャ）、活动侧却因当月页还没登记任何
				// cat-event 行而空着 —— 补抓被卡住，活动侧 nomatch（真网实测：11/30 15:00 ~ 12/7 20:59
				// 的 `プラチナスタートレジャー～ダンス・ダンス・ダンス～` 只在上一月页里）。
				// 上一月页取不到**不当整侧失败**：那只是优化没命中，本月页照用 → 无覆盖即 null。
				// 代价：当月页某一侧整月都没有该类条目时，每轮会多 1 次请求（总预算仍 ≤2 次/款/轮）。
				if (signal && signal.aborted) throw imasAbortErrOf(signal);
				try {
					items = imasMergeItems(items, await imasMonthItemsOf(brandKey, prev.y, prev.mo, tz, signal));
				} catch (err2) {
					if (err2 && err2.name === "AbortError") throw err2;
					if (signal && signal.aborted) throw imasAbortErrOf(signal);
					/* 跨月补抓失败（含上一月页结构坏）⇒ 只用当月页 */
				}
			}
			return items;
		}

		// 轮内复用：卡池侧那次抓完，活动侧直接拿同一个 promise（不重复发请求）。
		// 键 =（轮次, 尝试）。失败**不**删缓存：同一次尝试里两侧是同一条地址，删掉只会让活动侧
		// 对同一个地址再发一次请求（源站慢时两次超时相加，超过条目预算）。重试是新的一次尝试，
		// 键不同 ⇒ 照常重新抓，分级重试不受影响。
		function imasCollectInRound(brandKey, tz, signal) {
			if (!fetchRoundActive()) return imasCollect(brandKey, tz, signal);
			const key = fetchRoundSeqOf() + ":" + fetchAttemptSeqOf();
			const hit = IMAS_ROUND_CACHE[brandKey];
			if (hit && hit.key === key) return hit.promise;
			const promise = imasCollect(brandKey, tz, signal);
			IMAS_ROUND_CACHE[brandKey] = { key, promise };
			return promise;
		}

		// ── 条目事实 → 载荷（与 wxnn 同一套：当期 → 悬停 → 数组收口）──
		function imasSidePayloadOf(list, side, id, tz, now) {
			const isGacha = side === "gacha";
			// 悬停/数组候选 = 在期（两端明确）∪ 起点未知但终点未过（`coveredOrOpen`）
			// ∪ **终点未定但已开始**（2026-11-26 审计：シーズン2「11/16 11:00 ～ 未定」是当期活动，
			//   只是源站没给终点）。外显 `primary` 仍只取两端明确的（`coversNow`）—— 不拿"没结束"当"永远在开"。
			const openEnded = (x) => x.startTs != null && x.endTs == null && x.startTs <= now;
			const listed = (Array.isArray(list) ? list : []).filter((x) => coveredOrOpen(x, now) || openEnded(x));
			const primary = listed.filter((x) => coversNow(x, now))
				.sort((a, b) => (a.endTs - b.endTs) || (b.startTs - a.startTs))[0] || null;
			if (!primary) return null;
			const entries = isGacha ? listed.slice().sort(poolHoverOrderOf) : sortEventItems(listed);
			// `show` = 这一口池的**短名**（`imasPoolShortOf`：剥体裁尾巴/取得条件/保底规则）；
			// 拿不到就**不写** `show` ⇒ 显示退回源站原文。`title` / `label` / 悬停一律原文。
			const hoverItems = entries.map((x) => {
				if (isGacha) {
					const it = { title: x.name, label: x.name, startTs: x.startTs, endTs: x.endTs, raw: x.raw };
					const show = imasPoolShortOf(x.name);
					if (show) it.show = show;
					return it;
				}
				return { title: x.name, startTs: x.startTs, endTs: x.endTs, raw: x.raw };
			});
			const out = {};
			if (isGacha) {
				out.banner = primary.name;
				out.roles = "";
				out.bannerDates = fmtWindow(primary.startTs, primary.endTs, tz);
				out.bannerDatesRaw = primary.raw;
				out.startTs = primary.startTs;
				out.endTs = primary.endTs;
			} else {
				out.event = primary.name;
				out.eventDates = fmtWindow(primary.startTs, primary.endTs, tz);
				out.eventDatesRaw = primary.raw;
			}
			const hover = hoverTextFromItems(hoverItems, side, tz);
			if (hover) {
				if (isGacha) out.bannerHover = hover;
				else out.eventHover = hover;
			}
			if (isGacha) {
				// `extrasShowFromEntry`：并列条（探头里其余池）显示**各自**的短名；`title` 仍是源站原文
				// （与 FGO 日服 / 终末地同一套 opt-in，见 50-refresh.js 的说明）。
				out.gacha = dataArrayProducedGachaOf(out, hoverItems, { id, tz, extrasShowFromEntry: true }, now);
				out.gachaHoverItems = hoverItems;
			} else {
				out.events = dataArrayProducedEventsOf(out, hoverItems, { id, tz }, now);
				out.eventHoverItems = hoverItems;
			}
			return out;
		}

		async function imasFetchBrand(brandKey, tz, signal) {
			const tzUse = tz || IMAS_TZ;
			const items = await imasCollectInRound(brandKey, tzUse, signal);
			const now = nowMs();
			const g = imasSidePayloadOf(items.gacha, "gacha", brandKey, tzUse, now);
			const e = imasSidePayloadOf(items.events, "event", brandKey, tzUse, now);
			if (!g && !e) return null;
			return Object.assign({}, g || {}, e || {});
		}

		const imasFetchGakumas = (url, signal, tz) => imasFetchBrand("gakumas", tz, signal);
		const imasFetchShinycolors = (url, signal, tz) => imasFetchBrand("shinycolors", tz, signal);
		const imasFetchMillisita = (url, signal, tz) => imasFetchBrand("millisita", tz, signal);
		const imasFetchDeresute = (url, signal, tz) => imasFetchBrand("deresute", tz, signal);
		const imasFetchShanison = (url, signal, tz) => imasFetchBrand("shanison", tz, signal);

		// ── 条目（每款一个；卡池/活动两侧同一条月份页 ⇒ 一次抓取出两侧）──
		registerSource({
			id: "gakumas",
			defaultHidden: false,
			tz: IMAS_TZ,
			name: IMAS_BRANDS.gakumas.name,
				icon: "https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/5b/59/eb/5b59ebf6-a9a2-2910-689d-8ff5aa701a7d/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg",
			url: imasMonthUrlNow("gakumas"),
			source: IMAS_SOURCE_LABEL,
			eventUrl: imasMonthUrlNow("gakumas"),
			eventSource: IMAS_SOURCE_LABEL
		});

		registerSource({
			id: "shinycolors",
			defaultHidden: false,
			tz: IMAS_TZ,
			name: IMAS_BRANDS.shinycolors.name,
				icon: "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/11/19/b8/1119b834-8edd-e733-1217-12f5b734322c/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg",
			url: imasMonthUrlNow("shinycolors"),
			source: IMAS_SOURCE_LABEL,
			eventUrl: imasMonthUrlNow("shinycolors"),
			eventSource: IMAS_SOURCE_LABEL
		});

		registerSource({
			id: "millisita",
			defaultHidden: false,
			tz: IMAS_TZ,
			name: IMAS_BRANDS.millisita.name,
				icon: "https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/0d/79/21/0d79214a-6b7b-8531-a0a5-1c227e489261/AppIcon-1x_U007emarketing-0-8-0-85-220-0.png/512x512bb.jpg",
			url: imasMonthUrlNow("millisita"),
			source: IMAS_SOURCE_LABEL,
			eventUrl: imasMonthUrlNow("millisita"),
			eventSource: IMAS_SOURCE_LABEL
		});

		registerSource({
			id: "deresute",
			defaultHidden: false,
			tz: IMAS_TZ,
			name: IMAS_BRANDS.deresute.name,
				icon: "https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/95/36/dc/9536dc9f-1d5a-7b64-f7a5-1a4fd470583f/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg",
			url: imasMonthUrlNow("deresute"),
			source: IMAS_SOURCE_LABEL,
			eventUrl: imasMonthUrlNow("deresute"),
			eventSource: IMAS_SOURCE_LABEL
		});

		// 第 5 款：シャイニーカラーズ Song for Prism（源站代号 `ss`）—— 与上面 4 条**同一套**注册形态。
		registerSource({
			id: "shanison",
			defaultHidden: false,
			tz: IMAS_TZ,
			name: IMAS_BRANDS.shanison.name,
				icon: "https://is1-ssl.mzstatic.com/image/thumb/Purple221/v4/20/82/40/20824063-1832-1507-cf62-49460a12cbb0/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg",
			url: imasMonthUrlNow("shanison"),
			source: IMAS_SOURCE_LABEL,
			eventUrl: imasMonthUrlNow("shanison"),
			eventSource: IMAS_SOURCE_LABEL
		});

		GACHA_FETCHERS["gakumas"] = imasFetchGakumas;
		GACHA_FETCHERS["shinycolors"] = imasFetchShinycolors;
		GACHA_FETCHERS["millisita"] = imasFetchMillisita;
		GACHA_FETCHERS["deresute"] = imasFetchDeresute;
		GACHA_FETCHERS["shanison"] = imasFetchShanison;
		EVENT_FETCHERS["gakumas"] = Object.assign(EVENT_FETCHERS["gakumas"] || {}, { default: imasFetchGakumas });
		EVENT_FETCHERS["shinycolors"] = Object.assign(EVENT_FETCHERS["shinycolors"] || {}, { default: imasFetchShinycolors });
		EVENT_FETCHERS["millisita"] = Object.assign(EVENT_FETCHERS["millisita"] || {}, { default: imasFetchMillisita });
		EVENT_FETCHERS["deresute"] = Object.assign(EVENT_FETCHERS["deresute"] || {}, { default: imasFetchDeresute });
		EVENT_FETCHERS["shanison"] = Object.assign(EVENT_FETCHERS["shanison"] || {}, { default: imasFetchShanison });
