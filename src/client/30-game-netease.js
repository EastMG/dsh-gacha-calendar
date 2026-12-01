// src/client/30-game-netease.js —— 时空中的绘旅人（国服）：官网新闻列表 + 学院公告 + 详情（卡池 + 活动）
//
// ── 为什么现在能接（2026-11-09 调研）────────────────────────────────────────────
// 旧结论是「官网只有公告 HTML（SSR），没有列表接口 / 没有稳定分页」⇒ 当时只注册条目、来源留空。
// 本批实测：`hlr.163.com/news/official/` 就是**静态列表页**（200 / 27,309 B / 6 条一页，
// 页脚 `index_2.html` … `index_280.html`），条目结构稳定：
//   <a title="…" href="…/news/official/20261105/30882_1318851.html"><span>新闻</span>
//     <p class="lside"><span class="title">…</span><span class="comment">…</span></p></a>
// 详情页正文在 `<div class="artText">`，标题 `<p class="artTitle">`，正文标注日期
// `<span class="artDate">时间：2026-10-31</span>`。
//
//  字段：活动[名称 ✓ 起止 ✓]、卡池[角色 ✓ 起止 ✓ 名称 ✓（「XX」活动画廊 / 活动卡池）]
//  代理：**必须**（响应不回 ACAO；`hlr.163.com` 已登记进宿主 PROXY_ALLOW_HOSTS）
//  维护：官方，最新 2026-11-05（官方通稿）/ 2026-11-04（学院公告）。
//        一次刷新 = 2 次列表（官方 + 学院公告）+ 详情：卡池侧最多 4 篇、活动侧最多 7 篇。
//  已知滞后：官网新闻是"活动开启"通稿，通常当天发；周末/版本末可能空档 ⇒ 抓不到当期就 nomatch，
//            不拿旧活动顶（与全仓口径一致）。
//
// ── 正文长什么样（真夹具 hlr-official-detail-20261105）──────────────────────────
//   「10月31日09:30 - 11月7日05:00，「怪谈：时融」活动画廊限时开启。活动期间，
//     叶瑄SSR[叠轨晨昏]获得概率提升。」
//   ⇒ 同一段里同时给出：窗口 / 画廊名（「…」 + 活动画廊|活动卡池）/ SSR 画灵名。
//   画灵名只取方括号里的部分（`叶瑄SSR[叠轨晨昏]` → `叠轨晨昏`），与 wd 的思绪名同口径。
//
// ── 缺年份怎么补（**本文件最容易错的地方**）────────────────────────────────────
//  正文常写 `10月31日09:30 - 11月7日05:00`（两端都无年份）。年份来源按优先级：
//    ① 详情页 `<span class="artDate">时间：YYYY-MM-DD</span>`（= 该活动开启日，最准）；
//    ② 详情页 URL 的 `YYYYMMDD`（`/news/official/20261105/…`）；
//    ③ 都拿不到 ⇒ 这一篇**不解**（不猜当前年）。
//  结束端：自身带 `YYYY年` 就用它（跨年），否则继承开始端年份，且
//  「结束月日早于开始月日」⇒ 结束进一年（`endsNextYear`，与全仓同一判据）。
//  真跨年用例：`12月27日09:30 - 2026年1月5日05:00`（夹具 hlr-official-detail-20251229，
//  artDate=2025-12-27）⇒ 2025-12-27 09:30 ~ 2026-01-05 05:00。
//
// ── 外显 vs 悬停 ──────────────────────────────────────────────────────────────
//  本侧窗口两端都明确（官网通稿都写钟点）⇒ 外显 = 覆盖 now 的活动里**结束最早**的那条；
//  悬停 = 全部覆盖 now / 终点未过的条目，按结束时间升序（`hoverTextFromItems` 统一排版）。
//  两份文本的约定与 bwiki 通用层一致：raw = 源站原文（分隔符统一 `~`），display = 补全文本
//  （跨年两端带年份，`fmtWindow` 同一规则）。
//
// ── 失败语义 ─────────────────────────────────────────────────────────────────
//  · 列表 / 详情 HTTP 非 2xx、响应不是文本 → 抛（该侧记失败）；
//  · 列表为空 / 没有活动类条目 → null（未公布）；
//  · 单篇详情失败 → 跳过该篇；全部失败且出现硬错 → 抛（别把封禁静默成未公布）；
//  · 正文没有窗口 / 没有画廊段 ⇒ 该条不产出（nomatch，不硬凑）。
//  卡池与活动是两个独立抓取器：一侧失败不影响另一侧。
//
// ── 2026-11-10 改：增抓「学院公告」（`/news/update/`，每周一条）────────────────────────
// 只抓 `/news/official/`（新活动通稿）时，通稿稀疏 ⇒ 2026-11-07 之后面板空窗。实测同站另一条
// 列表 `/news/update/`（学院公告）**每周一条**、6 条一页（分页 `index_2` … `index_51`），
// 正文里同样写 `活动时间：…` 与 `[画廊]开启「…」卡池…`，且**窗口可以很长**：
//   `10月1日新增内容公告`（update 列表第 5 条）里写着
//   `活动时间：2026年10月9日09:30-11月20日05:00`（缱绻假日）—— 这一条覆盖 11-09 之后的空窗。
// 方案：**两个列表都抓**（各 1 次请求），条目按"列表顺序 = 从新到旧"分别取前 N 篇详情。
//   为什么不改用 `/news/` 聚合页：聚合页第 1 页只有 6 条，官方通稿与学院公告混排，
//   而那条 10/1 公告在**学院公告列表第 5 条 / 聚合页第 2 页**——聚合页反而要多翻一页，
//   且"两类各占多少配额"无法控制；两个子列表各取配额更稳、也不依赖聚合页的分页形态。
// 标题分流：`HLR_EVENT_TITLE_RE` 原来只认 活动/版本/生日/联动，**「学院公告 | X月X日…」一个都不匹配**
//   ⇒ 放宽为把「学院公告」也算候选（正文里才有窗口）。维护公告也在候选里，没有窗口就自然不产出。
// 详情预算：旧值 3 篇只够官方通稿；学院公告每周一条、活动窗口长达 6 周 ⇒ 给 5 篇（约 6 周）。
//   卡池侧只需"当期画廊"，给 2 + 2 篇足够（同时避免为找过期画廊多打请求）。
//
// ── 2026-11-09 23:1x 真机复测（结论：解析链路正常，nomatch 是「官网活动空窗期」）───────
//  经宿主代理抓真页：列表 24,505 B、6 条（正则 6/6 命中）；最新详情 24,569 B，`artTitle` /
//  `artDate`（`时间：2026-10-31`）/ `artText` 全部命中，`hlrGalleryRowsOf` 出
//  `怪谈：时融 | 叠轨晨昏 | 10-31 09:30 ~ 11-07 05:00` —— 所以「真机没数据」**不是详情页解析坏了**。
//  真因：官网新闻首页此刻最新一篇仍是 **2026-11-05**，该期终点 11-07 05:00，而 now = 2026-11-09
//  ⇒ 没有任何覆盖 now 的窗口 ⇒ 按「不拿旧活动顶」如实 null。
//  （2026-11-10 起上面「增抓学院公告」已补上这个空窗：官网通稿仍是稀疏的，但学院公告里有长窗口。
//    旧结论仅作为历史记录保留；回归 `test/cases-wd-hlr.mjs` ⑧ 现在钉的是"活动出缱绻假日、画廊如实 null"。）
//
//  ★ 2026-12-01 全量审计复核（审计记「官网新闻页改为 JS 外壳」——**该结论不成立**）────────────
//  审计现场（2026-12-01 16:1x +08）：hlr 两侧 nomatch。当时归因为「`/news/official/` 改为 JS 外壳、
//  25KB 无新闻列表 ⇒ 解析拿不到条目」。同日 16:45 复核（node 直抓 + 宿主代理同等头）：
//    · `/news/official/` 200 / 29,029 B（26,039 字符 ≈ 25.4 KiB —— 审计量到的"25KB"就是**字符数**）；
//    · 列表**在**文件里：`<ul class="list">` 6 条 `<li>`，位于文件**尾部**（前 ~20KB 是 topBar/顶栏/
//      页脚等骨架）⇒ 只读头部会误判成"只剩外壳"，但 `hlrParseList` 逐条命中 6/6；
//    · `/news/update/` 同样 6 条；`/m/news/`（移动站）与 PC 同源同数据（10 条链接，最新同一条）；
//      两类列表页都不存在 JSON API / feed / sitemap（`/api`、`index_0`、`list.json`、`index_1` 全 404）。
//  真因 = **内容空窗**：官网最后两条是 official/20261117（窗口 11-17 09:30 ~ 11-26 05:00）与
//  update/20261120（11-19 公告，窗口最晚 11-26 05:00），now = 2026-12-01 已全部过期；
//  11/26 那次不停服更新公告只发在 B 站/公众号，**没有发到官网**（列表里没有任何 ≥ 11-21 的条目）。
//  ⇒ 按全仓「不拿旧活动顶」口径，两侧同时 null 是**正确结果**，不是解析坏了。
//  （自证：同一天把 now 挪回 11-18 12:00，同一批真页面照样出「因爱你所爱」卡池与活动。
//    回归 `test/cases-wd-hlr.mjs` ⑬ 钉住这条对照，并加外壳 ⇒ `hlr-list-shell` 的反向守卫。）
//
// ── 2026-11-26 修（审计 A）：公告标题不能当活动名（活动外显错位）──────────────────────────
//  现场（11-17 06:00 +08 真机）：活动外显 = 「学院公告 | 11月12日不停服更新公告」/ 11-14 09:30 ~ 11-26 05:00。
//  那个窗口是 11/12 公告正文里「往期生日画灵复刻」子项的窗口；真活动「因爱你所爱」
//  （official/20261117，11-17 09:30 ~ 11-26 05:00）被挤到第 2 行。根因：`hlrEventNameOf` 摘不到
//  块内名字时退回整条标题 ⇒ 公告标题成了活动名。
//  修法：`hlrIsNoticeTitle` 判"整条标题是体裁稿"（公告/维护/更新公告/不停服更新/版本更新…），
//  这类帖**只当窗口来源**：逐段用 `hlrNoticeSubNameOf` 按**子标题**成条（`往期生日画灵复刻` /
//  `因爱你所爱`），摘不到子标题的段不产出，**绝不退回公告标题**；正常活动名（含"更新"字样的）
//  不受影响（判据看整条标题，见 ⑫ 的反向断言）。官方通稿路径一行未改。

		const HLR_TZ = "Asia/Shanghai";
		const HLR_LIST_URL = "https://hlr.163.com/news/official/";
		// 学院公告（每周一条）：正文同样写 `活动时间：…` / `[画廊]开启「…」卡池…`，窗口可长达 6 周
		const HLR_UPDATE_LIST_URL = "https://hlr.163.com/news/update/";
		const HLR_REFERER = "https://hlr.163.com/";
		// 每侧详情预算 = 两类列表各取前 N 篇（列表顺序 = 从新到旧）。旧值 3 只够官方通稿，
		// 而当前覆盖期的那条活动写在学院公告第 5 条 ⇒ 活动侧给 5 篇（≈ 6 周）。
		const HLR_DETAIL_QUOTA = {
			gacha: { official: 2, update: 2 },
			event: { official: 2, update: 5 }
		};
		const HLR_MAX_DETAILS = HLR_DETAIL_QUOTA.event.official + HLR_DETAIL_QUOTA.event.update;   // 7（导出给用例/文档）
		// 学院公告列表**最多翻 2 页**（首页 + index_2）：每周一条、6 条一页，需要覆盖 ≈6 周窗口的那一条
		// 现在可能落在第 2 页。翻页是"够用即停"（候选数达到该类配额就停），不是固定多打一次请求。
		const HLR_LIST_MAX_PAGES = 2;
		// 列表页混着新闻 / 获奖名单 / 节气祝福 / 布告栏 ⇒ 只把「活动类」条目当候选。
		// ⚠️ 2026-11-10：原来只有 活动|版本|生日|联动，**「学院公告 | X月X日…」一个都不匹配** ——
		//    而新增的 `update` 列表标题全是「学院公告 | …」。不放宽这一条，增抓的列表会被整列过滤掉。
		//    维护公告也在候选里：正文没有窗口/没有画廊段 ⇒ 自然不产出（nomatch，不硬凑）。
		const HLR_EVENT_TITLE_RE = /活动|版本|生日|联动|学院公告/;

		// 从一个 HTML 片段的 depth 0 `<div …marker…>` 切到配对 `</div>`（artText 里嵌套 video div）
		function hlrDivOf(html, marker) {
			const s = String(html == null ? "" : html);
			const at = s.indexOf(marker);
			if (at < 0) return "";
			const open = s.lastIndexOf("<div", at);
			if (open < 0) return "";
			let depth = 0, m;
			const re = /<div\b[^>]*>|<\/div>/gi;
			re.lastIndex = open;
			while ((m = re.exec(s))) {
				if (m[0][1] !== "/") depth++;
				else {
					depth--;
					if (depth === 0) return s.slice(open, m.index + m[0].length);
				}
			}
			return s.slice(open);
		}

		function hlrAbsoluteUrl(href) {
			const h = String(href == null ? "" : href).trim();
			if (/^https?:\/\//i.test(h)) return h;
			if (h.startsWith("//")) return "https:" + h;
			return "https://hlr.163.com" + (h.startsWith("/") ? "" : "/") + h;
		}

		// 列表页 → [{ title, url, dateText, comment, kind }]（文档顺序 = 从新到旧）
		// 官方通稿 `/news/official/…` 与学院公告 `/news/update/…` 的条目结构逐字相同（只有目录不同），
		// 所以同一个正则吃两类，`kind` 只用于"按列表分配详情配额"。
		function hlrParseList(html) {
			const s = String(html == null ? "" : html);
			const out = [];
			const re = /<a\b[^>]*\btitle="([^"]*)"[^>]*\bhref="([^"]*\/news\/(official|update)\/(\d{8})\/[^"]+\.html)"[^>]*>([\s\S]*?)<\/a>/gi;
			let m;
			while ((m = re.exec(s))) {
				const inner = m[5];
				const c = /<span\b[^>]*class="[^"]*comment[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(inner);
				out.push({
					title: textOf(m[1]).replace(/\s+/g, " ").trim(),
					url: hlrAbsoluteUrl(m[2]),
					dateText: m[4],
					comment: c ? textOf(c[1]).replace(/\s+/g, " ").trim() : "",
					kind: m[3].toLowerCase()
				});
			}
			return out;
		}

		// ── 列表页「是不是新闻列表」的结构守卫（2026-12-01）────────────────────────────────
		// 来由：2026-12-01 全量审计把 hlr 两侧未命中记成「官网新闻页改为 JS 外壳（25KB、无新闻列表）」。
		// 复核（同一天真抓）：`/news/official/` 仍是**整页 SSR**，新闻列表在文件**尾部**的
		// `<ul class="list">` 里（页面前 20KB 全是 topBar / 顶栏 / 装饰，列表块是最后 6 条 `<li>`）——
		// 只读文件头部会误判成"只剩外壳"。真正的未命中原因见文件顶 2026-12-01 段。
		// 这条守卫保留下来是为了**将来**：真出现只剩框架、连一条新闻链接都没有的响应时，
		// 抛 `hlr-list-shell`（抓取失败），不静默成「未公布」。判据只认"有没有列表本身"：
		//   · 有 `/news/(official|update)/YYYYMMDD/…html` 链接 或 `.lside` 条目 ⇒ 是列表（哪怕 0 条候选）；
		//   · 都没有、但带着本站骨架（topBar / `id="tpl"` / 移动端跳转脚本）⇒ 外壳。
		const HLR_LIST_ITEM_RE = /\/news\/(?:official|update)\/\d{8}\//;
		function hlrListLooksLikeShell(html) {
			const s = String(html == null ? "" : html);
			if (!s.trim()) return false;
			if (HLR_LIST_ITEM_RE.test(s)) return false;
			if (/class="[^"]*\blside\b[^"]*"/.test(s)) return false;
			return /NIE-topBar|id="tpl"|hlr\.163\.com\/m\/news\//.test(s);
		}

		// 详情页 → { title, dateText, contentHtml }
		function hlrParseDetail(html) {
			const s = String(html == null ? "" : html);
			const t = /<p\b[^>]*class="[^"]*artTitle[^"]*"[^>]*>([\s\S]*?)<\/p>/i.exec(s);
			const d = /<span\b[^>]*class="[^"]*artDate[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(s);
			return {
				title: t ? textOf(t[1]).replace(/\s+/g, " ").trim() : "",
				dateText: d ? textOf(d[1]).replace(/\s+/g, " ").trim() : "",
				contentHtml: hlrDivOf(s, 'class="artText"') || s
			};
		}

		// 年份来源：artDate 的 YYYY-MM-DD > URL 的 YYYYMMDD；都没有 ⇒ null（不解，不猜）
		function hlrYearOf(detail, url) {
			const m = /(\d{4})\s*-\s*(\d{1,2})\s*-\s*(\d{1,2})/.exec(String((detail && detail.dateText) || ""));
			if (m) return +m[1];
			// 官方通稿与学院公告的 URL 同形：`/news/<official|update>/YYYYMMDD/<id>.html`
			const u = /\/news\/(?:official|update)\/(\d{4})\d{4}\//.exec(String(url || ""));
			return u ? +u[1] : null;
		}

		// ── 时间窗口 ────────────────────────────────────────────────────────────
		// 完整年份 `2026年1月5日05:00` 必须排在省年份之前，否则会从 `1月5日` 起匹配、把年份丢掉。
		const HLR_POINT_RE = /(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2})\s*[:：]\s*(\d{2})|(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2})\s*[:：]\s*(\d{2})/g;
		const HLR_CONNECTOR_RE = /^\s*[-~～〜—–－至到]\s*$/;

		function hlrPointsOf(text) {
			const s = String(text == null ? "" : text);
			const out = [];
			HLR_POINT_RE.lastIndex = 0;
			let m;
			while ((m = HLR_POINT_RE.exec(s))) {
				if (m[0] === "") { HLR_POINT_RE.lastIndex++; continue; }
				const abs = m[1] != null;
				out.push({
					start: m.index,
					end: m.index + m[0].length,
					y: abs ? +m[1] : null,
					mo: abs ? +m[2] : +m[6],
					d: abs ? +m[3] : +m[7],
					h: abs ? +m[4] : +m[8],
					mi: abs ? +m[5] : +m[9]
				});
			}
			return out;
		}

		// 正文 → 窗口事实 [{ startTs, endTs, raw, display }]。`refYear` 缺省 ⇒ 只解带年份的点。
		function hlrWindowsOf(text, refYear, tz = HLR_TZ) {
			const s = String(text == null ? "" : text);
			const toks = hlrPointsOf(s);
			const out = [];
			const seen = new Set();
			for (let i = 0; i + 1 < toks.length; i++) {
				const a = toks[i], b = toks[i + 1];
				if (!HLR_CONNECTOR_RE.test(s.slice(a.end, b.start))) continue;
				const startY = a.y != null ? a.y : (Number.isFinite(refYear) ? refYear : null);
				if (startY == null) continue;
				const endY = b.y != null ? b.y : startY + (endsNextYear(a.mo, a.d, b.mo, b.d) ? 1 : 0);
				const startTs = sourceInstant(startY, a.mo, a.d, a.h, a.mi, tz);
				const endTs = sourceInstant(endY, b.mo, b.d, b.h, b.mi, tz);
				if (!(endTs > startTs)) continue;
				const key = startTs + "|" + endTs;
				if (seen.has(key)) continue;
				seen.add(key);
				const aRaw = s.slice(a.start, a.end).replace(/\s+/g, " ").trim();
				const bRaw = s.slice(b.start, b.end).replace(/\s+/g, " ").trim();
				out.push({ startTs, endTs, raw: `${aRaw} ~ ${bRaw}`, display: fmtWindow(startTs, endTs, tz) });
			}
			return out;
		}

		// 正文段落（`<p>`）→ 纯文本；画廊/卡池名与画灵名都在同一段里
		function hlrBlocksOf(contentHtml) {
			const s = String(contentHtml == null ? "" : contentHtml);
			const out = [];
			const re = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
			let m;
			while ((m = re.exec(s))) {
				const t = textOf(m[1]).replace(/\s+/g, " ").trim();
				if (t) out.push(t);
			}
			return out;
		}

		// `叶瑄SSR[叠轨晨昏]` / `叶瑄SSR【叠轨晨昏】` → 叠轨晨昏
		const HLR_CARD_RE = /(?:SSR|SSS|SR|MR)\s*[\[【]([^\]】]+)[\]】]/g;
		function hlrRolesOf(text) {
			const s = String(text == null ? "" : text);
			const out = [], seen = new Set();
			HLR_CARD_RE.lastIndex = 0;
			let m;
			while ((m = HLR_CARD_RE.exec(s))) {
				const n = m[1].replace(/[（(].*$/, "").trim();
				if (!n || seen.has(n)) continue;
				seen.add(n);
				out.push(n);
			}
			return out.join("\u3001");
		}

		// 标题 → 活动名：`全新活动「怪谈：时融」现已开启！` → `怪谈：时融`
		function hlrNameOf(title) {
			const s = String(title == null ? "" : title).replace(/\s+/g, " ").trim();
			const m = /「([^」]+)」/.exec(s);
			return m ? m[1].trim() : s;
		}

		// 段落 → 活动名（学院公告里名字写在窗口前面，如 `[缱绻假日·世纪来电] 活动时间：…`）
		// 优先取紧邻「活动时间/开放时间」的 `[…]`/`【…】`/`「…」` 短语；没有就退回标题里的「…」。
		// ⚠️ 只做"把源站自己写的短语摘出来"，不改写、不补字；摘不到就用标题（与旧行为一致）。
		function hlrEventNameOf(block, title) {
			const t = String(block == null ? "" : block);
			const near = /[\[【「]([^\]】」]{2,30})[\]】」]\s*(?:活动时间|开放时间)/.exec(t);
			if (near) return near[1].trim();
			const lead = /^[\[【「]([^\]】」]{2,30})[\]】」]/.exec(t.trim());
			if (lead) return lead[1].trim();
			return hlrNameOf(title);
		}

		// ── 体裁稿判据（2026-11-26 修：公告/维护/更新公告标题不是活动名）────────────────────
		// 现场（_audit-A 审计真机，2026-11-17 06:00 +08）：活动外显挂成
		//   「学院公告 | 11月12日不停服更新公告 / 11-14 09:30 ~ 11-26 05:00」，
		// 那个窗口其实是公告正文里「往期生日画灵复刻」子项的；真活动「因爱你所爱」
		// （11-17 09:30 才开）被挤到第 2 行。
		// 根因：`hlrEventNameOf` 摘不到块内名字时退回**整条标题** ⇒ 公告标题成了活动名。
		// 判据 = **整条标题就是体裁稿**（不是"标题里含体裁词"）：
		//   ① 以「…公告」结尾（可带括号补充）：`学院公告 | 11月12日不停服更新公告` / `10月1日新增内容公告`
		//   ② 以体裁词开头：`学院公告 | …` / `维护公告：…` / `不停服更新公告 …`
		//   ③ 去掉体裁词 + 日期 + 分隔符后什么都不剩（整条标题只有体裁词与日期，如 `版本更新`）
		// ⚠️ **不误杀正常活动名里带"更新"的**：`版本更新「星轨纪元」` 去掉体裁词还剩「星轨纪元」、
		//    `「更新之夜」限时活动` 也还剩「之夜」限时活动 ⇒ 都不算体裁稿（回归 ⑫ 有反向断言）。
		const HLR_NOTICE_TAIL_RE = /(?:公告|通知|说明)\s*(?:[（(][^）)]{0,20}[）)])?\s*$/;
		const HLR_NOTICE_HEAD_RE = /^(?:学院公告|官方公告|系统公告|活动公告|维护公告|更新公告|不停服更新|停服公告|停机公告|版本更新公告)\s*(?:[|｜:：]|$)/;
		const HLR_TITLE_DATE_RE = /20\d{2}\s*[-/.年]\s*\d{1,2}\s*[-/.月]\s*\d{1,2}\s*日?|\d{1,2}\s*月\s*\d{1,2}\s*日|\d{1,2}\s*[:：]\s*\d{2}/g;
		const HLR_GENRE_WORD_RE = /学院公告|官方公告|系统公告|活动公告|维护公告|更新公告|不停服更新|停服公告|停机公告|版本更新公告|版本更新|补丁|维护|更新|公告|说明|通知|停机|停服/g;
		const HLR_TITLE_JUNK_RE = /[|｜:：·•—–\-~～\s（）()「」【】\[\]《》、，。!！?？.．"'“”‘’]/g;

		function hlrIsNoticeTitle(title) {
			const s = String(title == null ? "" : title).replace(/\s+/g, " ").trim();
			if (!s) return false;                // 空标题 = 没有标题，不按体裁稿处理
			if (HLR_NOTICE_TAIL_RE.test(s)) return true;
			if (HLR_NOTICE_HEAD_RE.test(s)) return true;
			const rest = s.replace(HLR_TITLE_DATE_RE, "").replace(HLR_GENRE_WORD_RE, "").replace(HLR_TITLE_JUNK_RE, "");
			return rest.length === 0;
		}

		// 公告帖的一段 → 子活动名（**子标题优先**；摘不到返回 ""，该段不产出 —— 绝不退回公告标题）。
		// 依据（11/12 公告真夹具 hlr-update-detail-20261120-1320253）：
		//   `往期生日画灵复刻 11月14日09:30-11月26日05:00，…` ⇒ 窗口前那段原文就是子项名；
		//   `活动时间：11月17日09:30-…` ⇒ 前缀只是标签 ⇒ 退到段内第一个「…」（`因爱你所爱`）。
		//   `11月17日00:00-11月21日00:00，出行限定增加…[秘密提醒]` ⇒ 摘不到名字 ⇒ ""（不产出）。
		const HLR_SUB_LABEL_RE = /^(?:活动时间|开放时间|更新时间|维护时间|复刻时间|活动入口|活动内容|活动玩法|活动条件|活动说明|时间|入口|内容|玩法|条件)$/;
		function hlrNoticeSubNameOf(block) {
			const t = String(block == null ? "" : block).replace(/\s+/g, " ").trim();
			if (!t) return "";
			const near = /[\[【「]([^\]】」]{2,30})[\]】」]\s*(?:活动时间|开放时间)/.exec(t);
			if (near) return near[1].trim();
			const lead = /^[\[【「]([^\]】」]{2,30})[\]】」]/.exec(t);
			if (lead) return lead[1].trim();
			const pts = hlrPointsOf(t);
			const head = (pts.length ? t.slice(0, pts[0].start) : t)
				.replace(/^\s*[►▶·•\-—–\d.、]+\s*/, "")
				.replace(/[：:，,。\s]+$/, "")
				.trim();
			if (head && head.length <= 30 && !HLR_SUB_LABEL_RE.test(head) && !/\d/.test(head)) return head;
			const q = /「([^」]{2,30})」/.exec(t);
			if (q) return q[1].trim();
			return "";
		}

		// 画廊段 → 卡池事实。两条路径：
		// ① 官方通稿写法（原路径，行为不变）：「X」活动画廊 / 「X」活动卡池 + 窗口；
		// ② **学院公告写法**（2026-11-15 补）：`2.[怪谈：时融] 画廊限时开启` /
		//    `1.活动卡池 10月22日更新后-…，[画廊]开启「若最后之梦熄灭」卡池复刻` ——
		//    只要段落里出现「画廊 / 卡池」且**恰有一个**窗口，就按该窗口记（源站把活动与该活动的
		//    画廊写在同一段；多窗口 ⇒ 归属不明，不产出）。名字依次尝试：「…」/ [..]【..】贴近
		//    画廊/卡池 的短语；摘不到名字 ⇒ 新路径不产出（不造无名卡池）。
		//    ⚠️ 已知限制：`10月22日更新后-…` 这种「更新后」起点没有可锚的维护结束时刻
		//    （不停服更新公告里不写钟点）⇒ 该段仍解析不出窗口（见回归 ⑨ 的反证）。
		function hlrGalleryRowsOf(block, refYear, tz = HLR_TZ) {
			const t = String(block == null ? "" : block);
			if (!t) return [];
			const classic = /活动画廊|活动卡池/.test(t);
			if (!classic && !/画廊|卡池/.test(t)) return [];
			const wins = hlrWindowsOf(t, refYear, tz);
			if (wins.length === 0) return [];
			let banner = "";
			const nmClassic = /「([^」]+)」\s*(?:活动画廊|活动卡池)/.exec(t);
			if (nmClassic) banner = nmClassic[1].trim();
			if (!banner) {
				const nmTag = /[\[【]([^\]】]{1,30})[\]】]\s*(?:画廊|卡池)/.exec(t);
				if (nmTag) banner = nmTag[1].trim();
			}
			if (!banner) {
				const nmQuote = /「([^」]{1,30})」\s*(?:画廊|卡池)/.exec(t);
				if (nmQuote) banner = nmQuote[1].trim();
			}
			if (!classic && (!banner || wins.length > 1)) return [];
			const roles = hlrRolesOf(t);
			return wins.map((w) => ({ banner, roles, ...w }));
		}

		// ── 抓取：两类列表 → 活动类条目 → 按列表配额逐篇详情 ──────────────────────
		// 返回要抓的列表计划：官方通稿 + 学院公告，**谁先谁后只影响行的文档顺序**。
		// 传进来的 `url` 是注册条目的默认地址（卡池与活动都填官方列表 ⇒ 官方通稿先入队，同一窗口
		// 两类都报到时保留名字更好的通稿那条）；传学院公告地址则它排前；两个已知地址之外
		// （自定义/备选）只抓那一个（向后兼容旧行为）。
		function hlrListPlanOf(url) {
			const OFFICIAL = { kind: "official", url: HLR_LIST_URL };
			const UPDATE = { kind: "update", url: HLR_UPDATE_LIST_URL };
			const u = String(url == null ? "" : url).trim();
			if (u === "" || u === HLR_LIST_URL) return [OFFICIAL, UPDATE];
			if (u === HLR_UPDATE_LIST_URL) return [UPDATE, OFFICIAL];
			return [{ kind: "", url: u }];
		}

		// 列表第 n 页地址：站点的分页是 `/news/update/index_2.html`（第 1 页 = 目录本身）。
		// 只对"目录形态"（以 `/` 结尾）推分页；自定义/备选地址原样返回 ⇒ 调用点据此判"没有下一页"。
		function hlrListPageUrlOf(url, n) {
			const u = String(url == null ? "" : url).trim();
			if (n <= 1) return u;
			if (!/\/$/.test(u)) return u;
			return u + "index_" + n + ".html";
		}

		async function hlrCollectSide(listUrl, signal, tz, want, now = nowMs()) {
			const at = typeof now === "number" && Number.isFinite(now) ? now : nowMs();
			const quota = HLR_DETAIL_QUOTA[want] || HLR_DETAIL_QUOTA.event;
			const lists = [];
			let firstListErr = null;
			let shellHit = false;                 // 至少一页拿回来的是"只剩骨架、没有列表"（见 hlrListLooksLikeShell）
			for (const plan of hlrListPlanOf(listUrl)) {
				// 配额按类取：没标 kind 的自定义地址用活动侧的学院公告配额（最多，最保险）
				const cap = plan.kind === "official" ? quota.official : quota.update;
				let items = [];
				let pageErr = null;
				for (let page = 1; page <= HLR_LIST_MAX_PAGES; page++) {
					const pageUrl = hlrListPageUrlOf(plan.url, page);
					let html;
					try {
						html = await fetchText(pageUrl, { signal, mode: "proxy", referer: HLR_REFERER });
					} catch (e) {
						// 首页挂 = 这一类列表挂（沿用旧行为）；第 2 页挂 = 保留首页已拿到的条目，不整类作废。
						pageErr = e;
						break;
					}
					items = items.concat(hlrParseList(html).filter((it) => HLR_EVENT_TITLE_RE.test(it.title)));
					// 首页就只剩骨架（无列表、无新闻链接）⇒ 这类列表是"改版/外壳"，不用再翻页；
					// 只在**两类列表都拿不到条目**时才据此抛 `hlr-list-shell`（单类塌不整侧作废）。
					if (page === 1 && hlrListLooksLikeShell(html)) { shellHit = true; break; }
					if (items.length >= cap) break;                       // 够用即停（不再多打一页）
					if (hlrListPageUrlOf(plan.url, page + 1) === pageUrl) break;   // 非目录地址：没有下一页
				}
				if (items.length === 0) {
					// 一类列表抓挂（如学院公告改版 404）不该把另一类带塌；两类都挂才算真失败。
					if (pageErr && !firstListErr) firstListErr = pageErr;
					continue;
				}
				lists.push({ kind: plan.kind, items });
			}
			// 结构信号优先于"第 2 页 404"这类偶发错误：两类列表都只剩骨架 ⇒ 明说改版，不静默成未公布。
			if (lists.length === 0) throw shellHit ? new Error("hlr-list-shell") : (firstListErr || new Error("hlr-list-failed"));
			const rows = [];
			let okCount = 0, firstHardErr = null;
			for (const list of lists) {
				// 配额按类取：没标 kind 的自定义地址用活动侧的学院公告配额（最多，最保险）
				const cap = list.kind === "official" ? quota.official : quota.update;
				for (const it of list.items.slice(0, cap)) {
					let detail;
					try {
						detail = hlrParseDetail(await fetchText(it.url, { signal, mode: "proxy", referer: HLR_REFERER }));
					} catch (e) {
						if (!firstHardErr) firstHardErr = e;
						continue;
					}
					okCount++;
					const refYear = hlrYearOf(detail, it.url);
					if (refYear == null) continue;
					const title = detail.title || it.title;
					if (want === "gacha") {
						for (const block of hlrBlocksOf(detail.contentHtml)) {
							for (const r of hlrGalleryRowsOf(block, refYear, tz)) rows.push({ ...r, title, name: hlrNameOf(title) });
						}
						continue;
					}
					// 活动侧：一篇可能有多段窗口（10/1 公告里同时有 10/1、10/6、10/9 三段）。
					// 2026-11-26 修（审计 A / hlr）：公告/维护/更新公告类标题**只能当窗口来源**，
					// 不能当外显名 ⇒ 逐段按**子标题**成条；摘不到子标题的段不产出（不拿公告标题顶）。
					if (hlrIsNoticeTitle(title)) {
						for (const block of hlrBlocksOf(detail.contentHtml)) {
							const wins = hlrWindowsOf(block, refYear, tz);
							if (wins.length === 0) continue;
							const name = hlrNoticeSubNameOf(block);
							if (!name) continue;
							for (const w of wins) rows.push({ ...w, title, name });
						}
						continue;
					}
					// 官方通稿（正常活动名）：行为不变 —— 一篇只产一条，挑"覆盖 now 的那一段"；
					// 都不覆盖就保留第一段（只用于悬停/过期判断，不冒充在期）。
					let pickedBlock = "", pickedWin = null;
					for (const block of hlrBlocksOf(detail.contentHtml)) {
						const wins = hlrWindowsOf(block, refYear, tz);
						if (wins.length === 0) continue;
						if (!pickedWin) { pickedBlock = block; pickedWin = wins[0]; }
						const hit = wins.find((w) => coversNow(w, at));
						if (hit) { pickedBlock = block; pickedWin = hit; break; }
					}
					if (pickedWin) rows.push({ ...pickedWin, title, name: hlrEventNameOf(pickedBlock, title) });
				}
			}
			if (okCount === 0) {
				if (firstHardErr) throw firstHardErr;
				return null;
			}
			// 活动侧：同一窗口可能两类列表都报到（官方通稿「怪谈：时融」+ 学院公告「10月29日不停服更新公告」）。
			// 官方通稿先入队 ⇒ 按窗口去重后保留名字更好的那条；卡池侧不按窗口去重（同期可有不同画廊）。
			if (want === "gacha") {
				// 同一口画廊可能两类列表都报到（官方通稿 + 学院公告）⇒ 按 窗口+池名 去重，
				// 保留先入队的那条（官方通稿名字更规整）。
				const seenPool = new Set();
				return rows.filter((r) => {
					const key = r.startTs + "|" + r.endTs + "|" + r.banner;
					if (seenPool.has(key)) return false;
					seenPool.add(key);
					return true;
				});
			}
			if (want !== "gacha") {
				const seenWin = new Set();
				return rows.filter((r) => {
					const key = r.startTs + "|" + r.endTs;
					if (seenWin.has(key)) return false;
					seenWin.add(key);
					return true;
				});
			}
			return rows;
		}

		// 行事实 → 卡池载荷（默认源与 B 站备选源**共用这一段**，保证外显/悬停/数组口径逐字一致）
		function hlrGachaPayloadOf(rows, tz, at) {
			if (!rows || rows.length === 0) return null;
			const live = rows.filter((r) => coversNow(r, at));
			if (live.length === 0) return null;
			live.sort((a, b) => (a.endTs - b.endTs) || (a.startTs - b.startTs));
			const first = live[0];
			const banner = first.banner || first.name;
			const hoverItems = rows.filter((r) => coveredOrOpen(r, at)).sort(poolHoverOrderOf).map((r) => {
				const nm = r.banner || r.name;
				const label = r.roles ? `${nm}\uFF1A${r.roles}` : nm;
				return { title: label, label, startTs: r.startTs, endTs: r.endTs, raw: r.raw };
			});
			const hover = hoverTextFromItems(hoverItems, "gacha", tz);
			const out = {
				banner,
				roles: first.roles,
				bannerDates: first.display,
				bannerDatesRaw: first.raw,
				startTs: first.startTs,
				endTs: first.endTs,
				...(hover ? { bannerHover: hover } : {})
			};
			out.gacha = dataArrayProducedGachaOf(out, hoverItems, { id: "hlr", tz }, at);
			out.gachaHoverItems = hoverItems;
			return out;
		}

		// 行事实 → 活动载荷（同上，默认源与备选源共用）
		function hlrEventPayloadOf(rows, tz, at) {
			if (!rows || rows.length === 0) return null;
			const live = rows.filter((r) => coversNow(r, at));
			if (live.length === 0) return null;
			// 两类列表都按"从新到旧"处理：第一条覆盖 now 的就是"当前最新一期"
			const first = live[0];
			const hoverItems = rows.filter((r) => coveredOrOpen(r, at))
				.sort((a, b) => (a.endTs - b.endTs) || (a.startTs - b.startTs))
				.map((r) => ({ title: r.name, startTs: r.startTs, endTs: r.endTs, raw: r.raw }));
			const hover = hoverTextFromItems(hoverItems, "event", tz);
			const out = {
				event: first.name,
				eventDates: first.display,
				eventDatesRaw: first.raw,
				...(hover ? { eventHover: hover } : {})
			};
			out.events = dataArrayProducedEventsOf(out, hoverItems, { id: "hlr", tz }, at);
			out.eventHoverItems = hoverItems;
			return out;
		}

		async function fetchHlrGacha(url, signal, tz = HLR_TZ) {
			const at = nowMs();
			const rows = await hlrCollectSide(url, signal, tz, "gacha", at);
			return hlrGachaPayloadOf(rows, tz, at);
		}

		async function fetchHlrEvents(url, signal, tz = HLR_TZ) {
			const at = nowMs();
			const rows = await hlrCollectSide(url, signal, tz, "event", at);
			return hlrEventPayloadOf(rows, tz, at);
		}

// ══════════════════════════════════════════════════════════════════════════════
		// 时空中的绘旅人 · B 站官方公告（**备选源**，2026-12-01 接入；默认源一字未改）
		//
		// ── 为什么加（2026-12-01 维护者拍板）──────────────────────────────────────────
		//  官网自 11-20 起停更（最后 official=11-17 / update=11-20），11/26 的「不停服更新公告」
		//  只发在 B 站与公众号、**没有发到官网** ⇒ 官网默认源在空窗期只能如实 null（见文件顶 12-01 段）。
		//  维护者要求：卡池侧与活动侧各加一条**手动备选**，用户自己切；不自动兜底。
		//
		// ── 接口（2026-12-01 实测，公开、无需签名 / 无需 cookie）──────────────────────
		//  官方认证账号 mid=441833336（`search/type?search_type=bili_user` 首条：
		//    official.type=1 / title=「时空中的绘旅人手游官方账号」/ 粉丝 85.8 万）。
		//  列表：GET https://api.bilibili.com/x/polymer/web-dynamic/desktop/v1/feed/space?host_mid=441833336
		//        200 / 63,624 B / `data.items` 12 条 / `data.offset` + `has_more` 翻页。
		//        每条的正文 = `modules[].module_desc.rich_text_nodes[].text` 拼起来（**全文**，
		//        实测 104~681 字，卡池/活动/档期都在里面）⇒ **不需要详情请求**。
		//  这条路是逐个试出来的（报告里留证）：
		//    · `…/v1/feed/space`（非 desktop）无 wbi ⇒ 412 "request was banned"；
		//    · `api.vc.bilibili.com/.../space_history`（旧接口）⇒ 404 已下线；
		//    · `x/space/article`（专栏列表）200 但 `summary` **硬截断 255 字**，卡池正文读不到；
		//    · `x/article/view`（专栏详情）⇒ -509 频控，需 cookie/sign。
		//  ⇒ 只有 desktop 动态流这一条公开路径能同时拿到"标题 + 全文 + 发布时间"。
		//
		// ── 与官网口径的唯一差异（必须知道）：起点「更新后」──────────────────────────────
		//  B 站公告把起点写成「12月3日更新后」，**不带钟点**。官网口径是"起点未知 ⇒ 不参与在期判定"，
		//  照搬的话这条备选源永远出不了数据（当期池也判不出来）。这里按源站自己的事实锚定：
		//  官方 6/6 期学院公告都写「09:30 - 10:30 不停服更新」⇒ `更新后 = 10:30`。
		//  `raw` 仍逐字保留源站原文（`11月26日更新后 ~ 12月6日05:00`），`display` 用锚定后的钟点
		//  ——与 wqmt「开服后 ⇒ 维护窗口结束时刻」同一口径（见 30-game-aisno.js 的 WQMT_OPEN_*）。
		//  已知边界：若某期维护不是 09:30-10:30，起点会偏 ≤1 小时；只影响"刚开服那一小时"的在期判定。
		//
		// ── 失败语义（与默认源一致）──────────────────────────────────────────────────
		//  HTTP 非 2xx / 响应不是 JSON / 没有 `data.items` / 条目里一条正文都读不出 ⇒ 抛错
		//  （`hlr-bili-json` / `hlr-bili-empty`），不静默成未公布；没有覆盖 now 的窗口 ⇒ null。
		const HLR_BILI_URL = "https://api.bilibili.com/x/polymer/web-dynamic/desktop/v1/feed/space?host_mid=441833336";
		const HLR_BILI_REFERER = "https://space.bilibili.com/441833336/dynamic";
		// 12 条一页；当期窗口通常在最新一页里 ⇒ 首页有覆盖 now 的窗口就停（够用即停）。
		const HLR_BILI_MAX_PAGES = 2;
		// 「更新后」的钟点锚（依据见上：学院公告 09:30 - 10:30 不停服更新）。
		const HLR_BILI_OPEN_H = 10, HLR_BILI_OPEN_MI = 30;

		function hlrTsYearOf(ts, tz) {
			const off = typeof tzOffsetMinutesAt === "function" ? tzOffsetMinutesAt(tz, ts) : 480;
			return new Date(ts + off * 60000).getUTCFullYear();
		}

		// 动态 JSON → [{ id, ts, year, text }]（文档顺序 = 从新到旧）。结构异常抛 hlr-bili-*。
		function hlrBiliPostsOf(json, tz) {
			const items = json && json.data && json.data.items;
			if (!Array.isArray(items)) throw new Error("hlr-bili-json");
			const out = [];
			for (const it of items) {
				const mods = Array.isArray(it && it.modules) ? it.modules : [];
				let author = null, desc = null;
				for (const m of mods) {
					if (m && m.module_author && !author) author = m.module_author;
					if (m && (m.module_desc || m.module_dynamic) && !desc) desc = m.module_desc || m.module_dynamic;
				}
				const ts = author && typeof author.pub_ts === "number" ? author.pub_ts * 1000 : null;
				let text = "";
				if (desc && Array.isArray(desc.rich_text_nodes)) text = desc.rich_text_nodes.map((n) => (n && n.text) || "").join("");
				else if (desc && typeof desc.text === "string") text = desc.text;
				text = String(text || "").replace(/\r/g, "").trim();
				if (ts == null || !text) continue;
				out.push({ id: String((it && it.id_str) || ""), ts, year: hlrTsYearOf(ts, tz), text });
			}
			if (out.length === 0) throw new Error("hlr-bili-empty");
			return out;
		}

		// ── 窗口：起点「M月D日更新后」或「M月D日HH:MM」，终点必须带钟点 ──────────────────
		// 与官网 `hlrWindowsOf` 分开写（官网那边不认「更新后」是既定口径、有回归 ⑨ 钉着），
		// 但产出的行事实形状完全相同：{ startTs, endTs, raw, display, at, endAt }。
		const HLR_BILI_START_RE = /(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(?:(\d{1,2})\s*[:：]\s*(\d{2})|(更新后|维护后|开服后))/g;
		const HLR_BILI_END_RE = /(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2})\s*[:：]\s*(\d{2})/g;

		function hlrBiliWindowsOf(text, refYear, tz = HLR_TZ) {
			const s = String(text == null ? "" : text);
			const starts = [];
			let m;
			HLR_BILI_START_RE.lastIndex = 0;
			while ((m = HLR_BILI_START_RE.exec(s))) {
				if (m[0] === "") { HLR_BILI_START_RE.lastIndex++; continue; }
				const rel = m[6] != null;
				starts.push({
					at: m.index, end: m.index + m[0].length,
					y: m[1] != null ? +m[1] : null, mo: +m[2], d: +m[3],
					h: rel ? HLR_BILI_OPEN_H : +m[4], mi: rel ? HLR_BILI_OPEN_MI : +m[5],
					raw: m[0].replace(/\s+/g, " ").trim()
				});
			}
			const out = [];
			const seen = new Set();
			for (const a of starts) {
				HLR_BILI_END_RE.lastIndex = a.end;
				const b = HLR_BILI_END_RE.exec(s);
				if (!b) continue;
				// 两端之间只许出现连接符（`-~—–至到`），否则不是同一个窗口
				if (!HLR_CONNECTOR_RE.test(s.slice(a.end, b.index))) continue;
				const startY = a.y != null ? a.y : (Number.isFinite(refYear) ? refYear : null);
				if (startY == null) continue;
				const endY = b[1] != null ? +b[1] : startY + (endsNextYear(a.mo, a.d, +b[2], +b[3]) ? 1 : 0);
				const startTs = sourceInstant(startY, a.mo, a.d, a.h, a.mi, tz);
				const endTs = sourceInstant(endY, +b[2], +b[3], +b[4], +b[5], tz);
				if (!(endTs > startTs)) continue;
				const key = startTs + "|" + endTs;
				if (seen.has(key)) continue;
				seen.add(key);
				const bRaw = b[0].replace(/\s+/g, " ").trim();
				out.push({
					at: a.at, endAt: b.index + b[0].length,
					startTs, endTs,
					raw: `${a.raw} ~ ${bRaw}`,
					display: fmtWindow(startTs, endTs, tz)
				});
			}
			return out;
		}

		// 窗口所在的那"一段"（动态正文按 `\n` 分行、空行分段）：
		// 段 = 从窗口所在行起，到**下一个空行**为止 —— 卡池名在窗口那行、角色（SSR[…]）在紧跟的
		// `►` 行里，所以必须取整段，只取一行会漏角色。
		function hlrBiliBlockAt(text, at, endAt) {
			const s = String(text == null ? "" : text);
			const from = s.lastIndexOf("\n", Math.max(0, at - 1)) + 1;
			let scan = endAt;
			let blank = -1;
			while (true) {
				const nl = s.indexOf("\n", scan);
				if (nl < 0) break;
				let next = nl + 1;
				while (next < s.length && (s[next] === " " || s[next] === "\t")) next++;
				if (next >= s.length) break;
				if (s[next] === "\n") { blank = next; break; }
				scan = next;
			}
			const to = blank < 0 ? s.length : blank;
			return s.slice(from, to).replace(/\s+/g, " ").trim();
		}

		// 动态开头那段体裁标题 `【…】`；去掉体裁尾巴（`·卡池复刻` / `·画廊返场` / `·活动玩法`…）
		const HLR_BILI_TITLE_RE = /【([^】]{2,40})】/;
		const HLR_BILI_TITLE_TAIL_RE = /\s*[·|｜]\s*(?:卡池复刻|卡池|画廊返场|画廊|活动玩法及福利一览|活动玩法|活动及礼包返场|礼包一览|限时营业|角色服装返场|服装返场|表情上架|服装上架)\s*$/;
		function hlrBiliHeadingOf(text) {
			const m = HLR_BILI_TITLE_RE.exec(String(text == null ? "" : text));
			return m ? m[1].trim() : "";
		}
		function hlrBiliTitleOf(text) {
			const h = hlrBiliHeadingOf(text);
			return h ? h.replace(HLR_BILI_TITLE_TAIL_RE, "").trim() : "";
		}

		// 卡池名（源站原文，不改写）：优先「画廊[池名]」，再 `[X]画廊/卡池`，再 `「X」卡池/画廊`，最后退回标题
		function hlrBiliPoolNameOf(line, title) {
			const s = String(line == null ? "" : line);
			// `[画廊]同期开启「黑暗的远山」「代号：归零」卡池复刻` ⇒ 取**第一个**「黑暗的远山」
			let m = /((?:「[^」]{1,24}」\s*){2,})(?:卡池|画廊)/.exec(s);
			if (m) {
				const first = /「([^」]{1,24})」/.exec(m[1]);
				if (first) return first[1].trim();
			}
			m = /画廊\s*[\[【]([^\]】]{1,24})[\]】]/.exec(s);
			if (m) return m[1].trim();
			m = /[\[【]([^\]】]{1,24})[\]】]\s*(?:画廊|卡池)/.exec(s);
			if (m) return m[1].trim();
			m = /「([^」]{1,24})」\s*(?:卡池|画廊)/.exec(s);
			if (m) return m[1].trim();
			m = /「([^」]{1,24})」[^，。\n]{0,6}(?:画廊|卡池)/.exec(s);
			if (m) return m[1].trim();
			return hlrBiliTitleOf(s) || String(title || "");
		}

		// 活动名：先找源站自己写的「[X]活动开启」/「X」活动…，再退回体裁标题；
		// 体裁标题里明显是卡池/礼包/服装/表情/私语/布告栏的**不当活动名**（返回 ""）。
		const HLR_BILI_EVENT_TAIL_BAD_RE = /卡池|画廊|礼包|服装|表情|私语|语音|布告栏|日常|常驻|返场|上架|复刻/;
		function hlrBiliEventNameOf(line, title) {
			const s = String(line == null ? "" : line);
			let m = /[\[【]([^\]】]{2,24})[\]】]\s*活动(?:开启|上线|期间)/.exec(s);
			if (m) return m[1].trim();
			m = /「([^」]{2,24})」\s*活动(?:开启|上线|期间|时间)/.exec(s);
			if (m) return m[1].trim();
			const t = String(title == null ? "" : title).trim();
			if (!t || HLR_BILI_EVENT_TAIL_BAD_RE.test(t)) return "";
			return t;
		}

		// 一篇动态 → 卡池行 / 活动行（两侧共用窗口解析，按段落判归属）
		function hlrBiliRowsOf(post, tz) {
			const gacha = [], event = [];
			if (!post || !post.text) return { gacha, event };
			const title = hlrBiliTitleOf(post.text);
			const heading = hlrBiliHeadingOf(post.text);
			for (const w of hlrBiliWindowsOf(post.text, post.year, tz)) {
				const block = hlrBiliBlockAt(post.text, w.at, w.endAt);
				const isPool = /画廊|卡池/.test(block);
				if (isPool) {
					const banner = hlrBiliPoolNameOf(block, title);
					if (banner) gacha.push({ banner, roles: hlrRolesOf(block), title, name: banner, ...w });
					continue;                 // 卡池段只当卡池，不重复当活动（与官网"标题分流"同口径）
				}
				const name = hlrBiliEventNameOf(block, title);
				// 体裁标题（原文，去掉尾巴之前）里是礼包/服装/表情/私语/布告栏的，不当活动名
				if (name && !HLR_BILI_EVENT_TAIL_BAD_RE.test(heading)) event.push({ ...w, title, name });
			}
			return { gacha, event };
		}

		// 列表：{ url, signal, tz, want } → 行事实数组。列表 1~2 次请求（够用即停），无详情请求。
		async function hlrBiliCollect(url, signal, tz, want, at) {
			const base = String(url == null ? "" : url).trim() || HLR_BILI_URL;
			const rows = [];
			let offset = "";
			for (let page = 1; page <= HLR_BILI_MAX_PAGES; page++) {
				const pageUrl = offset
					? base + (base.includes("?") ? "&" : "?") + "offset=" + encodeURIComponent(offset)
					: base;
				let json = await fetchJson(pageUrl, { signal, mode: "proxy", referer: HLR_BILI_REFERER });
				let posts;
				try {
					posts = hlrBiliPostsOf(json, tz);
				} catch (e) {
					// 实测（2026-12-01）：同一 IP 连着打两次，偶发回 200 + **空 items**（不是结构变化）。
					// 只对首页重试一次（等 500ms），仍空才抛 —— 失败要报失败，不能静默成未公布。
					if (page !== 1 || String(e && e.message) !== "hlr-bili-empty") throw e;
					await new Promise((r) => coreEnv.timer.setTimeout(r, 500));
					json = await fetchJson(pageUrl, { signal, mode: "proxy", referer: HLR_BILI_REFERER });
					posts = hlrBiliPostsOf(json, tz);
				}
				for (const p of posts) {
					const r = hlrBiliRowsOf(p, tz);
					for (const row of want === "gacha" ? r.gacha : r.event) rows.push(row);
				}
				// 够用即停：已拿到覆盖 now 的窗口就不再翻页
				if (rows.some((r) => coversNow(r, at))) break;
				const d = json && json.data ? json.data : {};
				if (!d.has_more || !d.offset) break;
				offset = String(d.offset);
			}
			return rows;
		}

		async function fetchHlrBiliGacha(url, signal, tz = HLR_TZ) {
			const at = nowMs();
			const rows = await hlrBiliCollect(url, signal, tz, "gacha", at);
			// 同一口池可能被多篇动态报到（卡池稿 + 活动稿）⇒ 按 窗口+池名 去重（先入队者为新）
			const seen = new Set();
			const uniq = rows.filter((r) => {
				const key = r.startTs + "|" + r.endTs + "|" + r.banner;
				if (seen.has(key)) return false;
				seen.add(key);
				return true;
			});
			return hlrGachaPayloadOf(uniq, tz, at);
		}

		async function fetchHlrBiliEvents(url, signal, tz = HLR_TZ) {
			const at = nowMs();
			const rows = await hlrBiliCollect(url, signal, tz, "event", at);
			const seen = new Set();
			const uniq = rows.filter((r) => {
				const key = r.startTs + "|" + r.endTs + "|" + r.name;
				if (seen.has(key)) return false;
				seen.add(key);
				return true;
			});
			return hlrEventPayloadOf(uniq, tz, at);
		}

		// ── 条目 ──
		registerSource({
			id: "hlr",
			defaultHidden: false,
			tz: HLR_TZ,
			name: "时空中的绘旅人",
			icon: "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/1d/2b/48/1d2b48c5-4cdd-ec4b-80a5-336e3574c6ca/AppIcon-0-0-1x_U007emarketing-0-11-0-85-220.png/512x512bb.jpg",
			source: "官网新闻",
			url: HLR_LIST_URL,
			// 活动侧默认地址仍写官方列表：抓取器**同时抓两类**（官方通稿在前、学院公告在后），
			// 官方通稿在前 ⇒ 同一窗口两类都报到时保留通稿那条（名字更好）。来源标签如实写全。
			eventSource: "官网新闻 + 学院公告",
			eventUrl: HLR_LIST_URL,
			// 备选（手动切换）：B 站官方公告。label 是**占位**名，等维护者定稿；不要自己加后缀。
			// 默认源不自动兜底、也不自动降级 —— 用户自己在设置页切。
			altSources: [{ label: "B站官方公告", url: HLR_BILI_URL, fetcher: "hlr-bili" }],
			eventAltSources: [{ label: "B站官方公告", url: HLR_BILI_URL, fetcher: "hlr-bili-events" }]
		});

		GACHA_FETCHERS["hlr"] = (url, signal, tz) => fetchHlrGacha(url, signal, tz);
		EVENT_FETCHERS["hlr"] = {
			default: (url, signal, tz) => fetchHlrEvents(url, signal, tz),
			// 备选（B 站官方公告）——两张表各挂一个键，键名与注册项里 fetcher 字段逐字一致。
			"hlr-bili": (url, signal, tz) => fetchHlrBiliEvents(url, signal, tz)
		};
		GACHA_FETCHERS["hlr-bili"] = (url, signal, tz) => fetchHlrBiliGacha(url, signal, tz);

		// ══════════════════════════════════════════════════════════════════════════════
		// 阴阳师（国服）：官网公告 `/news/update/`（**静态列表页**）→ 当期详情正文
		//
		// 同一个网易系 CMS（与上面时空中的绘旅人**同站同结构**）：列表是 SSR 静态 HTML，
		// 正文在 `<div class="artText">`，标题 `<h1>`，日期 `<span class="artDate">2026-11-10</span>`。
		// ⇒ 能复用的直接复用：`hlrDivOf`（按深度切 `artText`）/ `textOf`（实体 + 换行）/ `fetchText`
		//   （宿主代理 + Referer）/ `fmtWindow` / `sourceInstant` / `hoverTextFromItems` /
		//   `dataArrayProduced*Of` / `poolHoverOrderOf`。**没有**第二套 HTML 工具，也没有第二套悬停排版。
		//
		// ── 源站事实（2026-11-15 实测；夹具 yys-update-list / yys-update-detail-*）────────────
		//   列表：GET https://yys.163.com/news/update/index.html      （200 / 34,755 B / 16 条 / 翻页 index_2…）
		//         `<a class="link" href="//yys.163.com/news/update/20261110/23024_1319269.html"
		//             title="《阴阳师》手游11月11日维护更新公告">`
		//   详情：GET 上面那个链接
		//         `※维护时间 2026年11月11日7:00-9:00` + `重要更新` 下的编号条目：
		//           `2.「旧枷离解·祸命权现」限时召唤活动` / `11月11日维护后-11月22日23:59` /
		//           `全新SP阶式神笼梦祸津神(CV：…)`     ← 卡池
		//           `4.祸至无日，超鬼王开启！` … `开放时间：11月11日维护后-11月17日23:59`  ← 活动
		//   时区：`Asia/Shanghai`（国服官网，无夏令时）。
		//   请求数：每侧 1 次列表 + 最多 3 篇详情（更新公告一周一篇 ⇒ 3 篇 ≈ 覆盖 3 周在期窗口）。
		//
		// ── 「维护后」的起点怎么来（**不猜钟点**）──────────────────────────────────────────
		//   源站只写 `11月11日维护后`，钟点在同**一篇**公告的开头：`※维护时间 2026年11月11日7:00-9:00`
		//   ⇒ 起点 = 那天的**维护结束时刻（= 开服）09:00**。与 `30-game-biligame.js`（嘟嘟脸）同一手法，
		//   也遵循同一铁律：**日期对不上就不锚**（11-03 那篇写的是「11月11日维护后」，而那篇的维护是
		//   11-04 ⇒ 不拿它硬套），没有锚点 ⇒ 这一条**不产出**（宁可少显示，也不要假在期）。
		//   原文（`11月11日维护后 ~ 11月22日23:59`）留在 `raw` 里，悬停照公共层口径印原文；
		//   `display` / `bannerDates` 是补全后的 `MM-DD HH:MM ~ MM-DD HH:MM`。
		//
		// ── 两侧各取什么（**不新造**）──────────────────────────────────────────────────
		//   卡池：编号条目首行含 `「…」…召唤活动` ⇒ 池名 = 那个「…」；角色 = 正文里第一个
		//         `SP/SSR/UR/SR/R 阶式神X`（抽不到就空串）；档期 = 该条目里**第一个**可解析的窗口行
		//         （召唤条的窗口是裸行 `11月11日维护后-11月22日23:59`）。
		//   卡池·轮换池（2026-12-01 补，维护者拍板）：段头是 `12.「今忆召唤」概率UP式神更新`
		//         （不是 `「…」…召唤活动`，旧口径漏掉）⇒ 池名 = `「今忆召唤」` 里的字面；
		//         档期 = `※召唤时间` 下一行（同行也吃）；角色 = `※概率UP式神` 下一行原文（`、` 分隔，
		//         多位于一行 ⇒ 整行原样当 roles，不拆不改写；没有就空串）。
		//         它每 2 周轮换一期、与限时召唤并行 ⇒ 外显仍由 `fetchYysGacha` 按「覆盖 now 且
		//         结束最早」选，轮换池只作为「限时池结束后仍在期」的当期来源（实测 11-23 只有它）。
		//         ⚠️ 它与限时召唤共用同一套窗口口径：`维护后` 只认同篇公告的 `※维护时间` 锚点，
		//         解析不出就不产出（不猜钟点）。
		//   活动：编号条目里**第一个带标签的窗口**（标签 = `活动时间/开放时间/开启时间/活动日期`，
		//         标签与窗口同行的 `开放时间：…`、或标签单独一行 + 下一行窗口，两种都吃）；
		//         名称 = 编号条目首行原文（去掉 `N.` 前缀）。
		//         ⇒ `新礼包情报`（`限购时间`）、`皮肤限时返场`（`限时返场时间`）这类**不是活动时间**的
		//           窗口自然被排除；`追忆绘卷` 那种只有裸窗口的条目也不产出（如实留空，不硬凑）。
		//
		// ── 失败语义（与全仓一致）──────────────────────────────────────────────────────
		//   · 列表 / 详情 HTTP 非 2xx、响应不是文本 ⇒ **抛**（该侧记失败）；
		//   · 列表页一条文章链接都解不出 / 没有任何「维护更新公告」标题 ⇒ **抛**（页面结构变了）；
		//   · 详情页没有 `artText`（`{}` / 空 HTML）⇒ **抛**；
		//   · 全部详情都失败 ⇒ **抛**（别把源站改版静默成"未公布"）；
		//   · 详情解出来了、但当期没有覆盖 now 的条目 ⇒ `null`（未公布）。
		//   卡池与活动是两个独立抓取器：一侧失败不影响另一侧。

		const YYS_TZ = "Asia/Shanghai";
		const YYS_LIST_URL = "https://yys.163.com/news/update/index.html";
		const YYS_REFERER = "https://yys.163.com/";
		// 每侧详情预算（列表顺序 = 从新到旧；更新公告一周一篇）
		const YYS_DETAIL_QUOTA = { gacha: 3, event: 3 };
		// 只把「维护更新公告」当候选（违规处罚 / 活动宣传稿等没有档期表）
		const YYS_UPDATE_TITLE_RE = /维护更新公告/;

		// 列表页 → [{ title, url, dateText }]（文档顺序 = 从新到旧）
		// 只认 `/news/update/YYYYMMDD/<id>.html`；`href` / `title` 属性顺序不依赖（逐 `<a …>` 取属性）
		function yysAbsoluteUrl(href) {
			const h = String(href == null ? "" : href).trim();
			if (/^https?:\/\//i.test(h)) return h;
			if (h.startsWith("//")) return "https:" + h;
			return "https://yys.163.com" + (h.startsWith("/") ? "" : "/") + h;
		}
		function yysParseList(html) {
			const s = String(html == null ? "" : html);
			const out = [];
			const re = /<a\b([^>]*)>/gi;
			let m;
			while ((m = re.exec(s))) {
				const attrs = m[1];
				const href = /\bhref\s*=\s*"([^"]*)"/i.exec(attrs);
				if (!href) continue;
				const path = /\/(\d{8})\/[^"/]+\.html$/.exec(href[1]);
				if (!path || !/\/news\/update\//.test(href[1])) continue;
				const t = /\btitle\s*=\s*"([^"]*)"/i.exec(attrs);
				out.push({
					url: yysAbsoluteUrl(href[1]),
					dateText: path[1],
					title: t ? textOf(t[1]).replace(/\s+/g, " ").trim() : ""
				});
			}
			return out;
		}

		// 详情页 → { title, dateText, html }；没有 `artText` ⇒ 抛（抓取失败，不是"未公布"）
		function yysParseDetail(html) {
			const s = String(html == null ? "" : html);
			const art = hlrDivOf(s, 'class="artText"');
			if (!art) throw new Error("yys-detail-changed:artText");
			const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(s);
			const d = /<span\b[^>]*class="[^"]*artDate[^"]*"[^>]*>([\s\S]*?)<\/span>/i.exec(s);
			return {
				title: h1 ? textOf(h1[1]).replace(/\s+/g, " ").trim() : "",
				dateText: d ? textOf(d[1]).replace(/\s+/g, " ").trim() : "",
				html: art
			};
		}

		// 正文 → 段落数组（每段 = 非空行数组）。`textOf` 已把 `<br>` 换成换行，
		// 这里只按行切 + 逐行 trim（行内信息一个不丢，标签/编号条目都靠行首判定）。
		function yysBlocksOf(artTextHtml) {
			const out = [];
			const re = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
			let m;
			while ((m = re.exec(String(artTextHtml == null ? "" : artTextHtml)))) {
				const lines = textOf(m[1]).split("\n").map((l) => l.trim()).filter((l) => l !== "");
				if (lines.length) out.push(lines);
			}
			return out;
		}

		// 窗口行（**整行**匹配，避免把正文里的日期当窗口）：
		//   `11月11日维护后-11月22日23:59` / `2026年11月4日维护后-2027年1月5日23:59`
		//   `11月1日0:00-11月11日7:00` / `9月16日0:00至11月11日7:59`
		const YYS_WIN_RE = /^(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(?:维护后|(\d{1,2})\s*[:：]\s*(\d{2}))\s*[-~～—–－至到]\s*(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2})\s*[:：]\s*(\d{2})$/;
		// 档期标签（`※活动时间` 单独一行、`开放时间：…` 同行、`玩法开放时间：…` 同行都吃）
		const YYS_LABEL_RE = /^(?:[※*·●▸➤〓【\[]\s*)?([\u4e00-\u9fa5]{0,4}(?:活动时间|开放时间|开启时间|活动日期))\s*[】\]]?\s*[：:]?\s*(.*)$/;

		// 公告开头那句维护窗 → 该篇的「维护后」锚点（= 维护结束时刻）
		function yysMaintenanceOf(lines) {
			const text = (Array.isArray(lines) ? lines : []).join(" ");
			const m = /维护时间[\s\S]{0,8}?(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日\s*(\d{1,2})\s*[:：]\s*(\d{2})\s*[-~～至]\s*(\d{1,2})\s*[:：]\s*(\d{2})/.exec(text);
			if (!m) return null;
			return { y: +m[1], mo: +m[2], d: +m[3], h: +m[6], mi: +m[7] };
		}

		// 窗口行 + 参考年 + 锚点 → 条目事实的档期部分 `{ startTs, endTs, raw, display }`。
		// 起点解析不出（`维护后` 且锚点日期对不上 / 参考年也没有）⇒ 返回 null（这一条不产出，不猜）。
		function yysWindowOf(line, tz, refYear, anchor) {
			const text = String(line == null ? "" : line).replace(/\s+/g, " ").trim();
			const m = YYS_WIN_RE.exec(text);
			if (!m) return null;
			const startY = m[1] != null ? +m[1] : (Number.isFinite(refYear) ? refYear : null);
			if (startY == null) return null;
			const sm = +m[2], sd = +m[3];
			let startTs = null;
			if (m[4] != null) startTs = sourceInstant(startY, sm, sd, +m[4], +m[5], tz);
			else if (anchor && anchor.mo === sm && anchor.d === sd) startTs = sourceInstant(startY, sm, sd, anchor.h, anchor.mi, tz);
			if (startTs == null) return null;
			const endY = m[6] != null ? +m[6] : startY + (endsNextYear(sm, sd, +m[7], +m[8]) ? 1 : 0);
			const endTs = sourceInstant(endY, +m[7], +m[8], +m[9], +m[10], tz);
			if (!(endTs > startTs)) return null;
			return {
				startTs, endTs,
				// raw = 源站原文那一句（只把连接号统一成 `~`，`维护后` 原样保留）
				raw: text.replace(/\s*[-~～—–－至到]\s*/, " ~ "),
				display: fmtWindow(startTs, endTs, tz)
			};
		}

		// 召唤条：`「旧枷离解·祸命权现」限时召唤活动` + 角色 `SP阶式神笼梦祸津神`
		const YYS_SUMMON_RE = /「([^」]+)」\s*(?:限时)?召唤活动/;
		const YYS_ROLE_RE = /(?:SP|SSR|UR|SR|R)阶式神\s*([^\s（(，,。、！!）)】]+)/;

		// 轮换池（今忆召唤一类）：段头 `12.「今忆召唤」概率UP式神更新`；档期与角色都是**标签 + 下一行**
		// （`※召唤时间` / `※概率UP式神`，同行 `※召唤时间：…` 也吃）。与上面的限时召唤同形状输出。
		// ⚠️ 段头必须带 `概率UP式神更新`：只认「XX」召唤会误吃正文里「「同辉召唤」限时开启」这类
		//    没有档期的子活动（11-10 公告里同辉召唤就只写「限时开启」，没有独立档期 ⇒ 不能当条目产出）。
		const YYS_ROTATING_RE = /^「([^」]+)」\s*概率\s*UP\s*式神更新/i;
		const YYS_SUMMON_TIME_RE = /^(?:[※*·●▸➤〓【\[]\s*)?召唤时间\s*[】\]]?\s*[：:]?\s*(.*)$/;
		const YYS_UP_ROLES_RE = /^(?:[※*·●▸➤〓【\[]\s*)?概率\s*UP\s*式神\s*[】\]]?\s*[：:]?\s*(.*)$/i;

		function yysGachaRowsOf(blocks, tz, refYear, anchor) {
			const out = [];
			for (const lines of blocks) {
				const head = lines[0] || "";
				if (!/^\d+\./.test(head)) continue;
				const sm = YYS_SUMMON_RE.exec(head);
				if (sm) {
					// 召唤条的窗口是紧跟在标题后的**裸行**（`11月11日维护后-11月22日23:59`）
					let win = null;
					for (let i = 1; i < Math.min(lines.length, 4); i++) {
						win = yysWindowOf(lines[i], tz, refYear, anchor);
						if (win) break;
					}
					if (!win) continue;
					const rm = YYS_ROLE_RE.exec(lines.join("\n"));
					out.push({ banner: sm[1].trim(), roles: rm ? rm[1].trim() : "", ...win });
					continue;
				}
				// 轮换池：段头去掉 `N.` 前缀后匹配；档期/角色都按标签取（标签单独一行 + 下一行，或同行）
				const rot = YYS_ROTATING_RE.exec(head.replace(/^\d+\.\s*/, ""));
				if (!rot) continue;
				let win = null;
				for (let i = 1; i < lines.length && !win; i++) {
					const lab = YYS_SUMMON_TIME_RE.exec(lines[i]);
					if (!lab) continue;
					const rest = (lab[1] || "").trim();
					win = yysWindowOf(rest ? rest : (lines[i + 1] || ""), tz, refYear, anchor);
				}
				if (!win) continue;
				let roles = "";
				for (let i = 1; i < lines.length; i++) {
					const lab = YYS_UP_ROLES_RE.exec(lines[i]);
					if (!lab) continue;
					roles = ((lab[1] || "").trim() || (lines[i + 1] || "")).replace(/\s+/g, " ").trim();
					break;
				}
				out.push({ banner: rot[1].trim(), roles, ...win });
			}
			return out;
		}

		// 活动条：**只看条目开头这几行**里的第一个带标签窗口。
		// 为什么限行：一个编号条目里常有多个「××开放时间」（超鬼王下面还有「笼中残梦 / 笼梦礼帖 / 解厄商店」
		// 三个子阶段的窗口）。不限行的话，主窗口一旦解不出就会**静默**拿某个子阶段顶上去（错而不报）。
		// 限到前 8 行 ⇒ 主窗口解不出就如实不产出（宁可少一条，也不要拿子阶段冒充整条活动的档期）。
		const YYS_EVENT_SCAN_LINES = 8;

		function yysEventRowsOf(blocks, tz, refYear, anchor) {
			const out = [];
			for (const lines of blocks) {
				const head = lines[0] || "";
				if (!/^\d+\./.test(head)) continue;
				const name = head.replace(/^\d+\.\s*/, "").replace(/\s+/g, " ").trim();
				if (!name) continue;
				let win = null;
				const last = Math.min(lines.length, YYS_EVENT_SCAN_LINES);
				for (let i = 1; i < last && !win; i++) {
					const lab = YYS_LABEL_RE.exec(lines[i]);
					if (!lab) continue;
					const rest = (lab[2] || "").trim();
					win = rest ? yysWindowOf(rest, tz, refYear, anchor) : yysWindowOf(lines[i + 1] || "", tz, refYear, anchor);
				}
				if (!win) continue;
				out.push({ event: name, ...win });
			}
			return out;
		}

		// 参考年：维护窗的年份 > 详情页 `artDate` 的年份；都没有 ⇒ null（`11月11日` 这种省年份的窗口不产出）
		function yysRefYearOf(detail, anchor) {
			if (anchor && Number.isFinite(anchor.y)) return anchor.y;
			const m = /(\d{4})\s*-\s*(\d{1,2})\s*-\s*(\d{1,2})/.exec(String((detail && detail.dateText) || ""));
			return m ? +m[1] : null;
		}

		// 列表 → 候选「维护更新公告」（前 N 篇）→ 逐篇详情 → 该侧的条目事实
		async function yysCollectSide(listUrl, signal, tz, want) {
			const u = String(listUrl == null ? "" : listUrl).trim() || YYS_LIST_URL;
			const html = await fetchText(u, { signal, mode: "proxy", referer: YYS_REFERER });
			const entries = yysParseList(html);
			if (entries.length === 0) throw new Error("yys-list-changed:no-articles");
			const picks = entries.filter((e) => YYS_UPDATE_TITLE_RE.test(e.title)).slice(0, YYS_DETAIL_QUOTA[want] || 3);
			// 一个「维护更新公告」标题都没有 ⇒ 标题口径变了（源站改版），不是"当期没有"
			if (picks.length === 0) throw new Error("yys-list-changed:no-update-articles");
			const rows = [];
			let okCount = 0, firstHardErr = null;
			for (const it of picks) {
				let detail;
				try {
					detail = yysParseDetail(await fetchText(it.url, { signal, mode: "proxy", referer: YYS_REFERER }));
				} catch (e) {
					if (!firstHardErr) firstHardErr = e;
					continue;
				}
				okCount++;
				const blocks = yysBlocksOf(detail.html);
				const anchor = yysMaintenanceOf(blocks[0] || []);
				const refYear = yysRefYearOf(detail, anchor);
				const got = want === "gacha" ? yysGachaRowsOf(blocks, tz, refYear, anchor) : yysEventRowsOf(blocks, tz, refYear, anchor);
				for (const r of got) rows.push({ ...r, title: detail.title || it.title });
			}
			if (okCount === 0) throw firstHardErr || new Error("yys-details-failed");
			return rows;
		}

		async function fetchYysGacha(url, signal, tz = YYS_TZ) {
			const at = nowMs();
			const rows = await yysCollectSide(url, signal, tz, "gacha", at);
			if (!rows || rows.length === 0) return null;
			const live = rows.filter((r) => coversNow(r, at));
			if (live.length === 0) return null;
			live.sort((a, b) => (a.endTs - b.endTs) || (a.startTs - b.startTs));
			const first = live[0];
			const hoverItems = rows.filter((r) => coveredOrOpen(r, at)).sort(poolHoverOrderOf).map((r) => {
				const label = r.roles ? `${r.banner}\uFF1A${r.roles}` : r.banner;
				return { title: label, label, startTs: r.startTs, endTs: r.endTs, raw: r.raw };
			});
			const hover = hoverTextFromItems(hoverItems, "gacha", tz);
			const out = {
				banner: first.banner,
				roles: first.roles,
				bannerDates: first.display,
				bannerDatesRaw: first.raw,
				startTs: first.startTs,
				endTs: first.endTs,
				...(hover ? { bannerHover: hover } : {})
			};
			out.gacha = dataArrayProducedGachaOf(out, hoverItems, { id: "yys", tz }, at);
			out.gachaHoverItems = hoverItems;
			return out;
		}

		async function fetchYysEvents(url, signal, tz = YYS_TZ) {
			const at = nowMs();
			const rows = await yysCollectSide(url, signal, tz, "event", at);
			if (!rows || rows.length === 0) return null;
			const live = rows.filter((r) => coversNow(r, at));
			if (live.length === 0) return null;
			const first = live[0];
			const hoverItems = rows.filter((r) => coveredOrOpen(r, at))
				.sort((a, b) => (a.endTs - b.endTs) || (a.startTs - b.startTs))
				.map((r) => ({ title: r.event, startTs: r.startTs, endTs: r.endTs, raw: r.raw }));
			const hover = hoverTextFromItems(hoverItems, "event", tz);
			const out = {
				event: first.event,
				eventDates: first.display,
				eventDatesRaw: first.raw,
				...(hover ? { eventHover: hover } : {})
			};
			out.events = dataArrayProducedEventsOf(out, hoverItems, { id: "yys", tz }, at);
			out.eventHoverItems = hoverItems;
			return out;
		}

		// ── 条目 ──
		registerSource({
			id: "yys",
			defaultHidden: false,
			tz: YYS_TZ,
			name: "阴阳师",
			icon: "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/51/fa/e3/51fae32d-6dc9-d06a-c031-ac2c870bca83/AppIcon-1x_U007emarketing-0-10-0-85-220-0.png/512x512bb.jpg",
			// 两侧同一个来源（官网「公告」列表页）：卡池=召唤活动、活动=活动/玩法档期
			source: "官网公告",
			url: YYS_LIST_URL,
			eventSource: "官网公告",
			eventUrl: YYS_LIST_URL
		});

		GACHA_FETCHERS["yys"] = (url, signal, tz) => fetchYysGacha(url, signal, tz);
		EVENT_FETCHERS["yys"] = {
			default: (url, signal, tz) => fetchYysEvents(url, signal, tz)
		};
