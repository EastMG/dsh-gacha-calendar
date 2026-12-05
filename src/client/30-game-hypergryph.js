// src/client/30-game-hypergryph.js —— 鹰角（明日方舟 / 终末地）
//
// ⚠️ 2026-10-03 重组（用户要求「28 款一视同仁」）：不再有「内置 11 款 / 另外 17 款」的文件分层，
//    每款/每组游戏一个**自包含**文件（条目 + 解析器 + 抓取器 + 登记）。
//    本次只挪位置，**符号名一个都没改** —— 所以导出表、注册表快照、所有用例都不受影响。
//
// ⚠️ 这些文件在 core 产物里位于 `createEngine` **内部**，每建一个引擎都会重跑一遍 →
//    对 `SOURCES` 的写操作**必须幂等**（统一走 `registerSource`，它按 id 找到就合并、否则追加）。


		// ── 解析器 / 抓取器 ──

		// 方舟：解析「干员轮换卡池」（标准寻访/当期轮换池）所有数据行。
		// 该表行结构：序号 | 寻访页面(title=寻访模拟/干员轮换卡池N) | 开启时间 | 特定干员(6星) | 特定干员(5星)。
		// 兼容历史「限时寻访」表（寻访页面|开启时间|特定干员6星|特定干员5星&4星）作为兜底。
		function parseArknights(html, tz) {
			const out = [];
			// 标准（干员轮换卡池N）+ 中坚（中坚甄选N / 中坚干员轮换卡池N）：
			// 行内 title="寻访模拟/<池名>"。**档位按池名判定且中坚优先**——「中坚干员轮换卡池74」
			// 名字里也含"干员轮换卡池"，先测标准会把整批中坚池误判进标准档（实测踩过）。
			for (const rm of html.matchAll(/<tr(?:[^>]*)>([\s\S]*?)<\/tr>/g)) {
				const row = rm[1];
				const tds = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
				if (tds.length < 3) continue;
				const titleM = (tds[1] || "").match(/title="([^"]*)"/);
				if (!titleM) continue;
				const banner = String(titleM[1]).replace(/^寻访模拟\//, ""); // 干员轮换卡池192 / 中坚甄选14
				if (!/干员轮换卡池|中坚甄选/.test(banner)) continue;         // 只认这两类轮换池行
				const tier = /中坚/.test(banner) ? "中坚" : "标准";
				const roles = [...((tds[3] || "") + (tds[4] || "")).matchAll(/<a[^>]*title="([^"]+)"/g)]
					.map((m) => m[1]).filter(Boolean);
				const range = parseRange(tds[2], tz);
				out.push({ tier, banner, roles: roles.join("、"), ...range, isMain: true });
			}
			// 限时（联合行动/限定）：解析「限时寻访」表
			const i = html.indexOf("限时寻访");
			if (i >= 0) {
				const seg = html.slice(i);
				const tableM = seg.match(/<table[^>]*>([\s\S]*?)<\/table>/);
				if (tableM) {
					const body = tableM[1];
					for (const rm of body.matchAll(/<tr>([\s\S]*?<td[\s\S]*?)<\/tr>/g)) {
						const row = rm[1];
						const tds = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
						if (tds.length < 2) continue;
						const banner = stripTags(tds[0]);
						if (!banner) continue;
						const roles = tds.length > 2
							? [...tds[2].matchAll(/<a[^>]*href="\/w\/[^"]*"[^>]*title="([^"]*)"/g)]
								.map((m) => m[1].trim()).filter(Boolean).join("、")
							: "";
						const range = parseRange(tds[1], tz);
						out.push({ tier: "限时", banner, roles, ...range, isMain: true });
					}
				}
			}
			return out;
		}


		// 明日方舟当期卡池：**外显与悬停共用同一份"当期池"列表**（不再各挑一个）——
		// 外显按档位优先（限时 > 标准 > 中坚）、档内先结束者优先；悬停走统一的 buildPoolHover，
		// 与其它游戏同格式（每池『池名：角色』+ 时间行、同窗口合并时间、结束时间升序）。
		function selectArknights(html, now = nowMs(), tz) {
			const items = parseArknights(html, tz);
			fillMissingStarts(items);
			const tiers = ["限时", "标准", "中坚"];
			const rank = (it) => {
				const i = tiers.indexOf(it.tier);
				return i < 0 ? tiers.length : i;
			};
			const active = items
				.filter((it) => coversNowBounded(it, now))
				.sort((a, b) => (rank(a) - rank(b)) || (a.endTs - b.endTs) || (a.startTs - b.startTs));
			if (active.length === 0) return null;
			const win = active[0];
			// ── P3d（2026-11-07）：条目事实 → 悬停 + `gacha` 数组 ────────────────────
			// 这是「PRTS 卡池一览」（`GACHA_FETCHERS["arknights"]`，2026-12-01 起是**卡池默认源**）的唯一解析器。
			// P3c 删掉数据层合成器之后，没切直出的备选源会**只产字符串** ⇒ 数组恒 null ⇒
			// 用户手动切到本源时该侧显示「无数据」。改造前这里直接 `buildPoolHover(...)` 拼串、
			// 条目只活在那一句里；现在条目是事实：悬停由 `hoverTextFromItems` 反生成
			// （排版与 `buildPoolHover` 逐字一致），数组由 `dataArrayProducedGachaOf` 收口。
			// ⚠️ 过滤 / 去重 / 排序仍走 `buildPoolHover` 内部那一份（`name` 非空 + `poolHoverKept`），
			//    否则"悬停里那几行"与"数组里的并列条目"会从两份不同的列表出发。
			const pools = active.map((it) => ({
				name: it.banner,
				label: `${it.banner}${it.roles ? `\uFF1A${it.roles}` : ""}`,
				startTs: it.startTs, endTs: it.endTs, raw: it.rawOriginal || it.raw
			})).filter((p) => p && typeof p.name === "string" && p.name.trim() !== "");
			const hoverItems = poolHoverKept(pools)
				.map((p) => ({ title: p.label || p.name, label: p.label || p.name, startTs: p.startTs, endTs: p.endTs, raw: p.raw }));
			const out = {
				banner: win.banner,
				roles: win.roles,
				bannerDates: win.raw,
				bannerDatesRaw: win.rawOriginal || win.raw,
				bannerHover: hoverTextFromItems(hoverItems, "gacha", tz)
			};
			out.gacha = dataArrayProducedGachaOf(out, hoverItems, { tz }, now);
			out.gachaHoverItems = hoverItems;
			return out;
		}


		// ---- 明日方舟官方公告（web-news.hypergryph.com CMS，code=arknights）----
		// 官方 CMS：列表接口的 brief 被服务端截断（只有时间与开头几个 UP），角色全量需按 cid 取详情。
		// 标题格式：[家族]【池名】限时寻访(即将)开启；brief 首段即"活动时间：X月X日 HH:mm - X月X日 HH:mm"。

		// 从公告正文/brief 提取 UP 干员（"★★★★★★：结城理（占…）★★★★★：埃癸斯 / 岳羽由加莉（…）"）
		function parseAkOfficialRoles(text) {
			const s = String(text || "")
				.replace(/<[^>]+>/g, " ")
				.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
				.replace(/\\/g, " ")
				.replace(/\s+/g, " ");
			const segM = s.match(/(?:出现率上升|获得概率提升)\s*([\s\S]*?)(?:注意|抽取概率公示|在本期|$)/);
			const seg = segM ? segM[1] : s;
			const names = [];
			for (const um of seg.matchAll(/(?:★{3,6})\s*[：:]\s*([^★（(\n]+)/g)) {
				for (let tok of String(um[1]).split(/[\/、,，\\\s]+/)) {
					tok = tok.replace(/\[[^\]]*\]/g, "").trim();
					if (tok && !/^[0-9.%占出率概]+$/.test(tok) && tok.length >= 2 && tok.length <= 10) names.push(tok);
				}
			}
			return [...new Set(names)].join("、");
		}


		// 列表 → 当期 限时/联动寻访池数组（bannerDates 统一为 "MM-DD HH:mm ~ MM-DD HH:mm"）
		function parseAkOfficialPools(list, now = nowMs()) {
			const nowYear = new Date(now).getFullYear();
			const out = [];
			for (const it of list || []) {
				const title = String(it.title || "");
				const brief = String(it.brief || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
				if (!/寻访/.test(title) || !/活动时间/.test(brief)) continue;
				const nameM = title.match(/【([^】]+)】\s*限时寻访/);
				if (!nameM) continue;
				const timeM = brief.match(/活动时间\s*[：:]\s*(\d{1,2})月(\d{1,2})日\s+(\d{1,2}):(\d{2})\s*[-—~]\s*(\d{1,2})月(\d{1,2})日\s+(\d{1,2}):(\d{2})/);
				if (!timeM) continue;
				const mk = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).getTime();
				const sm = Number(timeM[1]), sd = Number(timeM[2]);
				const em = Number(timeM[5]), ed = Number(timeM[6]);
				const startTs = mk(nowYear, sm, sd, Number(timeM[3]), Number(timeM[4]));
				const endTs = mk(endsNextYear(sm, null, em, null) ? nowYear + 1 : nowYear, em, ed, Number(timeM[7]), Number(timeM[8]));
				if (startTs > now || endTs < now) continue; // 只要当期覆盖
				const fmt = (mo, d, h, mi) => `${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")} ${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
				const startText = fmt(sm, sd, Number(timeM[3]), Number(timeM[4]));
				const endText = fmt(em, ed, Number(timeM[7]), Number(timeM[8]));
				const raw = `${startText} ~ ${endText}`;
				const familyM = title.match(/^\[([^\]]+)\]/);
				out.push({
					cid: String(it.cid || ""),
					family: familyM ? familyM[1] : "",
					banner: nameM[1],
					roles: parseAkOfficialRoles(brief),
					bannerDates: raw,
					bannerDatesRaw: raw,
					startTs, endTs, startText, endText, raw,
					tier: "限时",
					isMain: true
				});
			}
			return out;
		}


		// 官方当期限时寻访（经 host 代理：列表 + 每池详情各 1 次请求）
		async function fetchArknightsOfficialPools(signal, now = nowMs()) {
			const ref = "https://ak.hypergryph.com/";
			const listUrl = AK_OFFICIAL_BULLETIN + "?lang=zh-cn&code=arknights&page=1&pageSize=30";
			const json = await proxyFetchJson(listUrl, ref);
			// 结构变了必须**抛错**（不是"未公布"）：否则接口改版会长期伪装成「新卡池未公布」。
			// 只认官方这一个站点：这里**不做**任何换站兜底（2026-11-07 摘除 PRTS 自动回退）。
			if (!Array.isArray(json?.data?.list)) throw new Error("arknights-official-no-section");
			const list = json.data.list;
			const pools = parseAkOfficialPools(list, now);
			await Promise.all(pools.map(async (p) => {
				try {
					const d = await proxyFetchJson(`${AK_OFFICIAL_BULLETIN}/${p.cid}?lang=zh-cn&code=arknights`, ref);
					const content = typeof d?.data?.data === "string" ? d.data.data : "";
					if (content) {
						const roles = parseAkOfficialRoles(content);
						if (roles) p.roles = roles;
					}
				} catch { /* 详情失败保留 brief 解析的角色 */ }
			}));
			return pools;
		}


		// ---- 明日方舟游戏内公告（webview API，公开无鉴权）→ 非限定池 ----
		//
		// 为什么需要：官方**网页公告**（web-news CMS）只对限时/庆典类寻访发公告；常驻标准寻访 /
		// 中坚寻访 / 定向寻访（卫戍寻访）这类**非限定池**只出现在游戏内公告栏。
		//
		// ⚠️ 公告栏这类公告是**图片**（displayType=2，content 为空）：官方只给标题 + 公告日 +
		//    跳转池 ID，没有干员名，也没有起止时间 ⇒ 本路径**只产出池名**，角色留空
		//    （2026-12-01 用户同意：接受无人名、显示池名）。
		//
		// 时间口径（拿不到就留空，面板不编造）：
		//   · 常驻标准寻访 / 中坚寻访：官方每 14 天轮换（公告日 04:00 起、第 14 天 03:59 止）。
		//     已用 PRTS 交叉核对 2026-11-19~12-03（干员轮换 198）与 11-26~12-10（中坚 78）两轮，均吻合。
		//   · 定向寻访 / 联合行动（卫戍寻访那类）：公告同样只有图片、且**起止时间完全拿不到**
		//     （定向寻访的时长不是固定 14 天，联合行动另算）⇒ 本路径**不产出**这两类：宁可少一条，
		//     也不在面板上编造一段时间（PRTS 默认源已完整覆盖）。若以后要从图片里取，得先解决 OCR。
		const AK_BULLETIN_BANNER_RULES = [
			{ re: /常驻标准寻访/, banner: "常驻标准寻访" },
			{ re: /中坚寻访/, banner: "中坚寻访" }
		];

		function parseAkBulletinPools(list, now, tz) {
			const out = [];
			for (const it of list || []) {
				const title = String(it.title || "").replace(/\\n/g, "\n");
				const dm = String(it.displayTime || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
				if (!dm) continue;
				const y = Number(dm[1]), mo = Number(dm[2]), d = Number(dm[3]);
				let banner = "";
				for (const r of AK_BULLETIN_BANNER_RULES) {
					if (r.re.test(title)) { banner = r.banner; break; }
				}
				if (!banner) continue;
				const startTs = sourceInstant(y, mo, d, 4, 0, tz);
				const endTs = startTs + 14 * 86400000 - 60000;
				if (startTs > now || endTs < now) continue;
				const bannerDates = fmtWindow(startTs, endTs, tz);
				out.push({
					banner, roles: "", family: "",
					bannerDates, bannerDatesRaw: bannerDates,
					startTs, endTs, raw: bannerDates, tier: "", isMain: true
				});
			}
			return out;
		}

		async function fetchArknightsBulletinPools(signal, now = nowMs(), tz = TZ_CN) {
			const json = await proxyFetchJson(AK_WEBVIEW_BULLETIN, "https://ak.hypergryph.com/");
			// 结构变了必须抛错（不是"未公布"），与网页公告同一口径。
			if (!Array.isArray(json?.data?.list)) throw new Error("arknights-bulletin-no-section");
			return parseAkBulletinPools(json.data.list, now, tz);
		}


		// 方舟卡池「官方公告」抓取器（**备选源**，2026-12-01 起默认源是 PRTS 卡池一览）：
		//   · 网页公告 CMS：当期限时/限时庆典寻访（有干员名 + 起止时间）
		//   · 游戏内公告栏：常驻标准寻访 / 中坚寻访 / 定向寻访（只有池名，见上面的口径）
		// 两路都失败才抛错；网页 CMS 失败优先抛它自己的结构错误，游戏内公告失败抛自己的错误。
		//
		// ⚠️ 不做任何换站兜底：这就是「官方公告」这一条来源自己的数据。接口失败 / 结构异常 ⇒ 抛错
		//    （refresh 侧沿用上次成功数据 + 来源健康记失败），不转身去抓别的站。
		async function fetchArknightsGacha(url, signal, tz, now = nowMs()) {
			const webPools = await fetchArknightsOfficialPools(signal, now);
			const bulletinPools = await fetchArknightsBulletinPools(signal, now, tz);
			const official = webPools.concat(bulletinPools.filter((b) => !webPools.some((w) => w.banner === b.banner)));
			if (official.length === 0) return null;
			// 外显与悬停同源同序：先结束者优先（与 PRTS 路径、其它游戏一致），不再取列表首条
			const sorted = official.slice().sort((a, b) => (a.endTs - b.endTs) || (a.startTs - b.startTs));
			const p = sorted[0];
			// 悬停：与其它游戏统一为「池名：角色」+ 时间（多池时逐池一行、同窗口合并时间、结束时间升序）
			const pools = sorted.map((x) => ({
				name: x.banner,
				label: `${x.banner}${x.roles ? `\uFF1A${x.roles}` : (x.family ? `\uFF1A${x.family}` : "")}`,
				startTs: x.startTs,
				endTs: x.endTs,
				raw: x.raw || x.bannerDatesRaw || x.bannerDates
			}));
			// ── P3（2026-11-07）：条目事实 → 悬停 + `gacha` 数组 ────────────────
			// 顺序/去重都走共用工具（`poolHoverKept` = buildPoolHover 里那一份），
			// 所以"悬停里列了哪几口池"与"数组里有哪些并列条目"永远是同一份结果。
			const hoverItems = poolHoverKept(pools).map((x) => ({
				title: x.label || x.name,
				label: x.label || x.name,
				startTs: x.startTs,
				endTs: x.endTs,
				raw: x.raw
			}));
			// 窗口仍由**档期文本按源站时区**反解（与改造前同一口径）：网页公告与游戏内公告的
			// 非限定池都带档期文本；用条目里的数字会退回"本机时区"口径，在 TZ=UTC 下偏 8 小时。
			const w = dataArrayWindowOf(p.bannerDates, now, tz);
			const mainStartTs = w.startTs;
			const mainEndTs = w.endTs;
			const main = {
				title: p.banner,
				show: cleanRoleNames(p.roles, "arknights") || p.banner,
				roles: dataArrayRolesOf(p.roles),
				startTs: mainStartTs,
				endTs: mainEndTs,
				tz,
				raw: p.bannerDatesRaw,
				source: "primary"
			};
			const extras = dataArrayExtrasFromEntriesOf(hoverItems, main, now, { kind: "gacha", tz });
			return {
				banner: p.banner,
				roles: p.roles,
				bannerDates: p.bannerDates,
				bannerDatesRaw: p.bannerDatesRaw,
				bannerHover: hoverTextFromItems(hoverItems, "gacha", tz),
				gacha: dataArrayProducedListOf([main].concat(extras).map((x) => dataArrayProducedItemOf(x, "gacha")), "arknights:gacha"),
				gachaHoverItems: hoverItems
			};
		}


		// 英文月份日期 → { ts, text }（如 "Sep 02, 2026, 12:00"、"September 2, 2026"）。
		// 英文源站（wiki.gg / Game8 等）用这种写法，而 parseTime 只认纯数字日期，需要单独一支。
		// 与插件其余来源同一口径：按"源站墙钟时间"直接构造（CN 用户本地即 UTC+8）。
		const EN_MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

		function parseEnDate(raw) {
			const m = String(raw).match(/([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})(?:,?\s+(\d{1,2}):(\d{2}))?/);
			if (!m) return null;
			const mo = EN_MONTHS[m[1].slice(0, 3).toLowerCase()];
			if (!mo) return null;
			const d = Number(m[2]), y = Number(m[3]);
			const h = m[4] ? Number(m[4]) : 0, mi = m[5] ? Number(m[5]) : 0;
			const pad = (n) => String(n).padStart(2, "0");
			return { ts: new Date(y, mo - 1, d, h, mi).getTime(), text: `${pad(mo)}-${pad(d)} ${pad(h)}:${pad(mi)}` };
		}


		// 终末地（wiki.gg）：Headhunting/Banners 页 Current 分节 → 当期卡池
		// 该源经 host 代理抓取（fetchEndfieldWikiGg → proxyFetchText 设 Referer=wiki.gg origin），
		// 满足 Wiki.gg 的 Referer 校验，不会触发 403；本解析器仅处理代理返回的 HTML。
		// 线上真实标记（2026-09 实测）：Asia 行是 "Sep 02, 2026, 12:00 &#8211; Sep 30, 2026, 11:59 (UTC+8)"，
		// 同一格里还有 AM/EU 行（UTC−5）；旧实现用 parseTime + split(/[–-]/) 解不了英文月份与实体，恒返回 null
		// → 该备选源长期"抓得到但解析不出"。现在：解实体 + 只取 Asia 行 + 英文月份解析。
		function parseEndfieldCurrent(html, tz) {
			const i = html.indexOf('id="Current"');
			// 页面拿到了却没有 Current 分节 → wiki 页改版（抛错，别伪装成"未公布"）
			if (i < 0) throw new Error("endfield-current-no-section");
			const seg = html.slice(i);
			const tableEnd = seg.indexOf("</table>");
			const table = tableEnd >= 0 ? seg.slice(0, tableEnd) : seg;
			const nameM = table.match(/class="header"[^>]*>([^<]+)</);
			const asiaM = table.match(/Asia:<\/b>([\s\S]*?)<\/span>/);
			const upM = [...table.matchAll(/<li>[\s\S]*?title="([^"]+)"[\s\S]*?\(Drop Rate-UP\)/g)];
			const banner = nameM ? nameM[1].trim() : "";
			let startTs = null, endTs = null, startText = null, endText = null;
			if (asiaM) {
				// 只取 Asia 行（非贪婪已停在 Asia span 结束处）；解实体后按 en/em dash 或"带空格的短横线"切两段
				const asiaText = decodeHtmlEntities(stripTags(asiaM[1]));
				const parts = asiaText.split(/[\u2013\u2014\u2212]|\s+-\s+/).map((x) => x.trim()).filter(Boolean);
				const a = parseEnDate(parts[0] || "");
				const b = parseEnDate(parts[1] || "");
				if (a) { startTs = a.ts; startText = a.text; }
				if (b) { endTs = b.ts; endText = b.text; }
			}
			// 分节在、但卡池名/Asia 档期读不出来 → 表结构变了（抛错）；读得出但不覆盖当前 → null（未公布）
			if (!banner) throw new Error("endfield-current-no-banner");
			if (startTs == null || endTs == null) throw new Error("endfield-current-no-dates");
			if (!(startTs <= nowMs() && endTs >= nowMs())) return null;
			// ── P3d（2026-11-07）：手动切到「wiki.gg（英文）」时该侧也要有数组 ──────────
			// 同上两条备选源：本源没有悬停（只取 Current 那一口池）⇒ 并列条目 0，数组 = 主条一条。
			const out = {
				banner,
				roles: [...new Set(upM.map((m) => m[1]))].join("、"),
				bannerDates: startText && endText ? `${startText} ~ ${endText}` : ""
			};
			// `tz` = 源站墙钟时区（由抓取器透传）；数组条目的 `tz` 与改造前合成路径同源。
			out.gacha = dataArrayProducedGachaOf(out, [], { tz }, nowMs());
			return out;
		}


		// 终末地（GachaTracker）：banners 表格 → 当期卡池（卡池名/干员/起止）
		// GachaTracker 提供 CORS=[*]，浏览器端可直接抓取（替代被 Referer 反爬拦截的 wiki.gg）
		//
		// `tz`（可选）= 源站墙钟时区：
		//  · 传了 → 墙钟按该时区换算成绝对时刻，输出文本也按该时区渲染（海外用户也正确）；
		//  · 没传 → **保持改造前行为逐字节不变**（字符串自带 `+08:00` 定绝对时刻，
		//    文本按本机时区取字段）。为什么不统一成"没传也按 +08 渲染"：
		//    那会改变既有输出（实测让 `_batch6` C4 的文本从 `10-01 00:11` 偏成 `00:12`），
		//    而调用方没声明时区时，我们**没有依据**断定它一定是 +08。
		function parseGachaTracker(html, tz) {
			const shift = (d) => (typeof sourceInstant === "function" ? sourceInstant(d.y, d.mo, d.d, 0, 0, tz) : new Date(d.y, d.mo - 1, d.d, 0, 0).getTime());
			const shiftEnd = (d) => (typeof sourceInstant === "function" ? sourceInstant(d.y, d.mo, d.d, 23, 59, tz) : new Date(d.y, d.mo - 1, d.d, 23, 59).getTime());
			const parse = (s) => { const m = String(s).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/); return m ? { y: +m[1], mo: +m[2], d: +m[3] } : null; };
			const rows = [...html.matchAll(/<tr id="([^"]+)">([\s\S]*?)<\/tr>/g)];
			const items = [];
			for (const rm of rows) {
				const body = rm[2];
				if (!body.includes("date-cell")) continue;
				const nameM = body.match(/banner-name-cell">[\s\S]*?<a[^>]*>([^<]+)<\/a>/);
				const dateM = [...body.matchAll(/date-cell">([\d-]+)<\/td>/g)];
				const charM = [...body.matchAll(/\/games\/endfield\/characters\/[^"]+" title="([^"]+)"/g)];
				if (!nameM || dateM.length < 2) continue;
				const sd = parse(dateM[0][1]);
				const ed = parse(dateM[1][1]);
				if (!sd || !ed) continue;
				items.push({
					banner: stripTags(nameM[1]),
					roles: [...new Set(charM.map((m) => m[1]))].join("、"),
					// 传了 tz → 按源站墙钟换算；没传 → 沿用字符串自带 +08:00（改造前行为）
					startTs: tz ? shift(sd) : new Date(dateM[0][1] + "T00:00:00+08:00").getTime(),
					endTs: tz ? shiftEnd(ed) : new Date(dateM[1][1] + "T23:59:59+08:00").getTime(),
					// 文本用**源站墙钟原文**（不经过 Date 再解释）—— 这样不传 tz 时也与改造前一致
					startText: dateM[0][1],
					endText: dateM[1][1]
				});
			}
			const now = nowMs();
			const cur = items.find((it) => coversNow(it, now)) || null;
			if (!cur) return null;
			// 输出文本：直接用源站墙钟原文（`YYYY-MM-DD` → `MM-DD`），不随本机时区变
			const fmtDate = (s) => {
				const m = String(s).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
				return m ? `${m[2].padStart(2, "0")}-${m[3].padStart(2, "0")}` : String(s);
			};
			// ── P3d（2026-11-07）：手动切到「GachaTracker（英文）」时该侧也要有数组 ──────
			// 本源**没有悬停**（改造前就没写 `bannerHover`：只取一口当期池，UI 走默认两行式）⇒
			// 并列条目为 0（`entries` 传空数组）。没这一句的话，切到本源时数组恒 null ⇒「无数据」。
			const out = {
				banner: cur.banner,
				roles: cur.roles,
				bannerDates: `${fmtDate(cur.startText)} 00:00 ~ ${fmtDate(cur.endText)} 23:59`
			};
			out.gacha = dataArrayProducedGachaOf(out, [], { tz }, now);
			return out;
		}



		// 通用：从 Next.js flight payload HTML 中定位指定组件引用的 JS chunk URL 列表。
		// 适用于"HTML 无数据、数据编译在组件 chunk 里"的 Next.js 站点（如 canmoe）。
		// componentName 形如 "BannerCalendar"；baseUrl 用于把相对路径补全为绝对 URL。
		//
		// ⚠️ 2026-11-26 真机（用户报「终末地卡池失败」，实测 canmoe-no-chunk）：
		//   canmoe 换成了 **Turbopack** 构建，flight payload 里的模块引用变成**符号 id**：
		//      29:I[60360,["$2","$17","$18",…,"$28"],"BannerCalendar"]
		//   真实 chunk 路径定义在 payload 更早的行里：
		//      2:"/_next/static/chunks/15ap45h_no0cl.js"
		//   ⇒ 旧逻辑（在组件名附近 1500 字里找字面量 /_next/static/chunks/*.js）一条都找不到
		//   ⇒ 抛 canmoe-no-chunk（页面拿到了、数据也在，只是链接形式变了）。
		//   现在两种形态都认：先按旧的字面量格式找；找不到再解符号 id（整份 payload 建 id→路径表）。
		function nextJsChunkUrls(html, componentName, baseUrl) {
			const i = html.indexOf(componentName);
			if (i < 0) return [];
			let origin = "";
			try { origin = new URL(baseUrl || "").origin; } catch { /* 无 baseUrl 时保持相对 */ }
			const dedup = (names) => [...new Set(names)].map((n) => origin + "/_next/static/chunks/" + n);
			// ① 旧形态（Webpack 时代）：组件名附近的片段里直接写着 chunk 路径
			const seg = html.slice(Math.max(0, i - 1500), i);
			const br = seg.lastIndexOf("[");
			if (br >= 0) {
				const raw = seg.slice(br).replace(/\\\\"/g, '"').replace(/\\"/g, '"');
				const names = [...raw.matchAll(/\/_next\/static\/chunks\/([A-Za-z0-9_.~-]+\.js)/g)].map((x) => x[1]);
				if (names.length > 0) return dedup(names);
			}
			// ② 新形态（Turbopack，2026-11-26 起）：符号 id → 整份 payload 里 N:"/_next/static/chunks/x.js" 的定义
			const unescaped = html.replace(/\\\\"/g, '"').replace(/\\"/g, '"').replace(/\\\\n/g, "\n").replace(/\\n/g, "\n");
			const byId = new Map();
			for (const m of unescaped.matchAll(/(?:^|\n)([0-9a-z]+):"(\/_next\/static\/chunks\/[^"]+\.js)"/g)) byId.set(m[1], m[2]);
			if (byId.size === 0) return [];
			const names = [];
			// 模块引用：I[<模块id>,["$2","$17",…],"<组件名>"]（组件名可能带后缀，按包含匹配）
			for (const rm of unescaped.matchAll(/I\[\d+,\[([^\]]{0,4000})\]\s*,\s*"([^"]*)"\]/g)) {
				if (rm[2].indexOf(componentName) < 0) continue;
				for (const idm of rm[1].matchAll(/"\$([0-9a-z]+)"/g)) {
					const p2 = byId.get(idm[1]);
					if (p2) names.push(p2.slice("/_next/static/chunks/".length));
				}
				if (names.length > 0) break;
			}
			return dedup(names);
		}


		// 终末地当期选择：走统一的"当期选择"逻辑（now 可注入）。
		// 这是**给通用解析（自定义条目/自定义地址）用的宽松包装**：把 undefined 归一成 null，
		// 即"读不出来 → 未公布"，不在这里抛错（用户自定义地址读不出内容是常态，不该报成源站故障）。
		//
		// ⚠️ 2026-10-03：原来还有一个 `parseCanmoeLoose`（同样实现）作为"旧写法"别名，
		//    经全仓引用分析确认**生产与测试都没用**，已删 —— 留两个同名同实现的包装只会让人猜该用哪个。
		function parseCanmoe(js, now = nowMs(), tz) { const d = currentFromCanmoe(js, now, tz); return d === void 0 ? null : d; }

		// 终末地（canmoe 经 host 代理）：页面 HTML → 定位 BannerCalendar chunk → 抓 chunk JS → 窗口匹配当期
		// canmoe 无 CORS 头，两步都经 host 代理（referer 用页面 origin 满足反爬）
		// 数据在某一组件的 chunk 里（含当期 d={...} 与历史期次数组），currentFromCanmoe(js, now) 做窗口匹配
		//
		// 三态（这是本条目的**默认来源**，必须把"源站改版"和"没公布"分开，否则会重演长期静默失灵）：
		//   · 有覆盖当前时刻的期次 → 返回数据；
		//   · 拿到 JS 且里面有卡池结构、但没有覆盖当前的期次 → return null（未公布）；
		//   · 页面/所有 chunk 里都找不到卡池结构（或 chunk 全抓失败）→ **抛错**（面板显示"卡池失败"）。
		//
		// ── 2026-10-21 P2-2（用户点名）：串行 19 个 chunk → **限流并发 + 早停** ──
		// 改前实测（本机，真实网络）：单侧 **20 请求 / 1184~1989ms**（该站 p50 0.30s —— 慢在串行排队，
		// 每个 chunk 只 ~60ms，19 个叠起来就是 1.2s+）。三点改动与各自的**正确性依据**：
		//
		// a) 限流并发：每轮最多 `CANMOE_CHUNK_CONCURRENCY` 路（6）。错误语义**不变**：
		//    单个 chunk 失败 → 记 lastErr、继续；全部失败 → 抛 lastErr；都成功但都没有结构 → layout-changed。
		//
		// b) 早停：**只要本轮有 chunk 解析出当期数据，就不再发下一轮**。
		//    「数据完整」的判据：本函数需要的**全部**字段（当期池名 / 角色 / 起止 / 悬停池列表）都来自
		//    同一个 chunk —— `currentFromCanmoe` 读 `d={…}` 与期次数组，`canmoePoolItems`（P3c 之前叫
		//    `canmoePoolHover`）读同一份期次数组。
		//    所以"currentFromCanmoe 返回非空对象"就是"所需数据已齐"的充要条件：该 chunk 命中后，其余 chunk
		//    不会再提供任何本函数用到的字段。逐 chunk 实测（2026-10-21，19 个 chunk 逐个单独喂给抓取器）：
		//    只有 1 个能返回非空（其余 `undefined` = 没有该结构，或 `null` = 结构在但无当期）。
		//    ⚠️ 早停只发生在"命中"时；"结构在但无当期"（null）仍需继续扫完 —— 那一期可能是别的 chunk 才有。
		//
		// c) 抓取顺序：flight 列表**倒序**（页面/组件专属块通常排在共享块之后；实测数据块在倒数第 3）。
		//    顺序**只是延迟启发式，不影响结果**：同一轮内若多个 chunk 同时命中，取**原始下标最小**者
		//    （= 原串行实现会选中的那个）；一轮没命中就继续下一轮、直到抓完 —— 最坏情况退化成原来的全量扫描，
		//    不会比改前更慢/更少数据。
		//
		// 为什么不去找 `_next/data/<buildId>/….json`（c 项探测结论：**该站没有现成 JSON API**）：
		//   · 页面是 App Router 静态导出：HTML 里**没有** `buildId`、没有 `_next/data` 引用；
		//   · 页面 HTML（含内联 RSC payload `self.__next_f.push`）里 `periodStart` 出现 **0** 次 ——
		//     排期数据既不在 HTML、也不在 RSC payload 里，只在静态 chunk 里；
		//   · 浏览器实跑该页的 XHR/fetch 只有 `changelog.json` / `version.json` / `announcements/*.md` /
		//     `end-ops.canmoe.com/api/v1/{creatives,notice}.json`（公告与广告），**没有**排期接口。
		//   ⇒ 读 chunk 是唯一路径，优化只能做在这条路径上。
		const CANMOE_CHUNK_CONCURRENCY = 6;

		async function fetchCanmoeEndfield(pageUrl, _signal, tz, now = nowMs()) {
			const CANMOE_REF = "https://end.canmoe.com/";
			const html = await proxyFetchText(pageUrl, CANMOE_REF);
			const chunks = nextJsChunkUrls(html, "BannerCalendar", pageUrl);
			if (chunks.length === 0) throw new Error("canmoe-no-chunk");   // 页面拿到了但没有数据块链接 = 改版
			// 倒序（c）：数组末尾更可能是页面专属/数据块。`i` 保留原始下标，供同轮多命中时取最小者。
			const ordered = chunks.map((url, i) => ({ url, i })).reverse();
			let fetchedAny = false, sawStructure = false, lastErr = null;
			for (let p = 0; p < ordered.length; p += CANMOE_CHUNK_CONCURRENCY) {
				const wave = ordered.slice(p, p + CANMOE_CHUNK_CONCURRENCY);
				// 一轮并发：失败**不** reject 整个 Promise.all（保持"单个失败 → 换下一个"的语义）
				const results = await Promise.all(wave.map(async (x) => {
					try {
						return { x, js: await proxyFetchText(x.url, CANMOE_REF) };
					} catch (err) {
						return { x, err };
					}
				}));
				const hits = [];
				for (const r of results) {
					if (r.err) { lastErr = r.err; continue; }
					fetchedAny = true;
					const d = currentFromCanmoe(r.js, now, tz);
					if (d === void 0) continue;      // 这份 chunk 里没有卡池结构 → 看下一份
					sawStructure = true;
					if (d) hits.push({ d, js: r.js, i: r.x.i });
				}
				if (hits.length > 0) {
					// 同轮多命中 → 取原始下标最小者（= 原串行实现会选中的那份）；早停：不再发下一轮
					hits.sort((a, b) => a.i - b.i);
					const { d, js } = hits[0];
					// ── P3c（2026-11-07）：条目事实 → 悬停 + `gacha` 数组 ────────────────────
					// `canmoePoolItems` 只给事实（改造前它是 `canmoePoolHover` = `buildPoolHover` 一步拼串）；
					// 这里先过 `poolHoverKept`（与 `buildPoolHover` 同一份去重/排序），再让生成器拼悬停、
					// `dataArrayProducedGachaOf` 收口数组 —— 悬停与数组同源，不可能各说各话。
					const poolItems = poolHoverKept(canmoePoolItems(js, now))
						.map((p) => ({ title: p.label || p.name, label: p.label || p.name, startTs: p.startTs, endTs: p.endTs, raw: p.raw }));
					const hover = hoverTextFromItems(poolItems, "gacha", tz);
					if (hover) d.bannerHover = hover;
					d.gacha = dataArrayProducedGachaOf(d, poolItems, { tz }, now);
					d.gachaHoverItems = poolItems;
					return d;
				}
			}
			if (!fetchedAny) throw (lastErr || new Error("canmoe-chunk-fetch-failed"));
			if (!sawStructure) throw new Error("canmoe-layout-changed");
			return null;   // 结构在、但当期没有覆盖现在的期次 → 未公布
		}


		// 中文明期间 → startTs/endTs/bannerDates（如 "8月19日－9月9日"；跨年自动+1年）
		// `tz`（可选）= 源站墙钟时区：墙钟 → 绝对时刻、以及渲染回文本都必须按它算。
		// 旧实现两端都用 `new Date(...)` / `getHours()`（本机时区）—— 文本在本机恰好 roundtrip 稳定，
		// 但绝对时刻在 UTC 机器上整体偏 8 小时；传 tz 后两者都正确（文本仍是源站墙钟）。
		function parseLdshopRange(raw, now, tz) {
			const s = String(raw).trim();
			const m = s.match(/(\d{1,2})月(\d{1,2})日\s*[－\-]\s*(\d{1,2})月(\d{1,2})日/);
			if (!m) return null;
			// `now` **两种都收**（Date / 毫秒数），缺省走注入时钟（core 不得直接读宿主时钟）。
			// ⚠️ P3e（2026-11-07）真因：本函数唯一的调用方 `parseLdshopPools` 传的是 `nowMs()`（数字），
			//    而这里直接 `base.getTime()` ⇒ 手动把异环卡池源切到「LDSHOP」时必抛
			//    「base.getTime is not a function」。修法只做类型归一，**时间口径一个字不动**
			//    （墙钟 → 绝对时刻仍走 sourceWallParts / sourceInstant，tz 仍必传）。
			const base = now == null ? new Date(nowMs()) : (now instanceof Date ? now : new Date(now));
			const y = typeof sourceWallParts === "function" ? sourceWallParts(base.getTime(), tz).y : base.getFullYear();
			const mk = (yy, mo, d, h, mi) => (typeof sourceInstant === "function"
				? sourceInstant(yy, mo, d, h, mi, tz)
				: new Date(yy, mo - 1, d, h, mi).getTime());
			const a = mk(y, Number(m[1]), Number(m[2]), 0, 0);
			let b = mk(y, Number(m[3]), Number(m[4]), 23, 59);
			if (b < a) b = mk(y + 1, Number(m[3]), Number(m[4]), 23, 59);
			const startText = fmtMdHm(a, tz);
			const endText = fmtMdHm(b, tz);
			return { startTs: a, endTs: b, startText, endText, raw: `${startText} ~ ${endText}` };
		}


		// ── 分类前缀去重（**纯函数**，2026-11-06 用户要求）────────────────────────────
		// 问题：活动名 `name` 本身可能已经带分类前缀（PRTS 的页名「视相博物馆：演化」），
		// 而标签是 `${category}：${name}` ⇒ 变成「视相博物馆：视相博物馆：演化」。
		// 用户口径「分类前缀重复问题做个判定如果完全一致就合并」：
		//   · `name` 已经以 `<category>：` / `<category>:` / `<category> ` 开头 ⇒ **原样返回 name**（不重复加前缀）；
		//   · `name` 与 `category` 完全一致 ⇒ 原样返回 name；
		//   · 否则有 `category` ⇒ `${category}：${name}`；没有 `category`（空串）⇒ 返回 name。
		// 前缀比较**大小写不敏感**（中英混排的分类不该因为大小写再拼一遍），全角/半角冒号与空格都认；
		// 返回值永远保留 `name` 的原始大小写（显示跟源站走，函数不擅自改字）。
		// ⚠️ 幂等：`labelOf(category, labelOf(category, name))` === `labelOf(category, name)` —— 所以「显示用标签」与
		//    「悬停行里的标签」都调它也不会多拼一次（④「悬停与实际显示同一串」靠这条）。
		function labelOf(category, name) {
			const c = String(category == null ? "" : category).trim();
			const n = String(name == null ? "" : name).trim();
			if (!c || !n) return n;
			const cl = c.toLowerCase(), nl = n.toLowerCase();
			if (nl === cl) return n;                                   // 名称本身就是分类
			if (nl.slice(0, cl.length) === cl && /^[：:\s]/.test(nl.slice(cl.length))) return n;   // 已带前缀
			return c + "\uFF1A" + n;
		}


		// ── 明日方舟活动（PRTS SemanticMediaWiki **单请求**）──────────────────────────
		// 2026-11-07（用户实测）：PRTS 已装 SemanticMediaWiki 7.3.1，action=ask **一次**就能把
		// 「活动类型 / 活动开始时间 / 活动结束时间 / 兑换结束时间」四列全拿出来 ——
		// 原来那两条链路（① 活动一览 HTML 解析起止 + ② 一次批量 query 取活动页 wikitext 里的兑换期）
		// 整段删除：现在一次刷新只有**一条**请求，也就不存在"两份结束时间打架"。
		//
		// 字段口径（**别再猜**，见 test/fixtures/arknights-smw-events/response.txt 的真实响应）：
		//   「活动开始时间」   → startTs     （活动开场）
		//   「活动结束时间」   → stageEndTs  （**关卡关闭** = 实际举行结束）
		//   「兑换结束时间」   → claimEndTs  （**兑换/奖励领取关闭**；可缺，也可能与活动结束**同值** ⇒ 那时没有兑换期）
		//   「活动类型」       → category         （≈ 我们原来的分类：支线故事 / 登录活动 / 危机合约 …；
		//                                  **不是每页都有**，实测 8 条里 1 条为空 ⇒ 缺失时 category 留空，
		//                                  由 eventTier 按名称关键词回退，见 25-parser-order.js）
		//   结果键 / fulltext（页名）→ name（+ page）
		//
		// timestamp 是 **Unix 秒（UTC 绝对值）** ⇒ 乘 1000 就是绝对时刻，**直接**用它渲染。
		// ⚠️ 不要照原神 SMW（30-game-hoyoverse.js 的 parseSmwActivity）那样拿 raw
		//    （"1/2026/11/6/19/59/0/0"）再按源站 tz 重算 —— 那里的 raw 是**源站墙钟**，
		//    而 PRTS 这条查询的 raw 是 **UTC 墙钟**：按 +08 解释会整体**偏 8 小时**
		//    （实测「视相博物馆：演化」11-07 03:59 会被算成 11-06 19:59）。
		//    源站 tz（+08）只参与**渲染**（fmtWindow / fmtMdHm），**不参与换算**。

		// 查询串：只取有「活动开始时间」的页（::+），按开始时间**倒序**，一次 30 条。
		// 30 条 = 近一年的排期（实测 30 条覆盖 2026-06 ~ 2026-11），够算"当期 + 兑换期"。
		const ARKNIGHTS_SMW_QUERY = "[[活动开始时间::+]]"
			+ "|?活动类型|?活动开始时间|?活动结束时间|?兑换结束时间"
			+ "|sort=活动开始时间|order=desc|limit=30";
		const ARKNIGHTS_SMW_URL = "https://prts.wiki/api.php?action=ask&format=json&query="
			+ encodeURIComponent(ARKNIGHTS_SMW_QUERY);


		// SMW 时间属性 → 绝对毫秒。属性值是**数组**（一个属性可多值）；取第一个带 timestamp 的。
		// 缺失 / 非数字 / 非正数 ⇒ null（宁缺勿错，调用方据此跳过该条，不猜时刻）。
		function smwTimeTs(v) {
			const arr = Array.isArray(v) ? v : (v == null ? [] : [v]);
			for (const it of arr) {
				const n = it && it.timestamp != null ? Number(it.timestamp) : NaN;
				if (Number.isFinite(n) && n > 0) return n * 1000;
			}
			return null;
		}


		// SMW 文本属性 → 字符串（取第一个非空值）；缺失 ⇒ 空串（「活动类型」本来就允许缺失）。
		function smwText(v) {
			const arr = Array.isArray(v) ? v : (v == null ? [] : [v]);
			for (const x of arr) {
				if (x != null && String(x).trim() !== "") return String(x).trim();
			}
			return "";
		}


		// SMW action=ask 响应 → 活动条目（**纯函数**：给 JSON + tz → 数组，不碰网络/时钟）。
		// 三态数据（startTs / stageEndTs / claimEndTs）在这里**一次**定齐，payload 不再需要第二个来源：
		//   · 缺「活动开始时间」或「活动结束时间」⇒ **跳过该条**（算不出窗口就别硬凑）；
		//   · 「兑换结束时间」缺失、或**不晚于**活动结束 ⇒ claimEndTs = null（= 没有兑换期，不补猜 7 天之类）；
		//   · raw = 按源站 tz 渲染的活动区间（与改造前「一览 data-time」那串逐字相同）；
		//   · page = 页名（= 结果键 / fulltext），只供排查与日志，不再用于第二次请求。
		function parseArknightsSmwEvents(json, tz) {
			const results = json && json.query ? json.query.results : null;
			if (!results || typeof results !== "object") throw new Error("smw-bad-json");
			const out = [];
			for (const [title, r] of Object.entries(results)) {
				const p = (r && r.printouts) || {};
				const name = String((r && r.fulltext) || title || "").trim();
				const startTs = smwTimeTs(p["活动开始时间"]);
				const stageEndTs = smwTimeTs(p["活动结束时间"]);
				if (!name || startTs == null || stageEndTs == null) continue;
				const claimTs = smwTimeTs(p["兑换结束时间"]);
				out.push({
					name,
					category: smwText(p["活动类型"]),
					startTs,
					stageEndTs,
					claimEndTs: claimTs != null && claimTs > stageEndTs ? claimTs : null,
					page: name,
					raw: fmtWindow(startTs, stageEndTs, tz)
				});
			}
			return out;
		}


		// ── 明日方舟「两阶段」（实际举行 / 奖励领取）────────────────────────────────
		// 数据来源就是上面那条 SMW 查询的三个时间字段（**没有第二条链路了**）：
		//   · 「活动结束时间」 = 实际举行结束（关卡关闭）；
		//   · 「兑换结束时间」 = 奖励领取结束（有的活动没有这个字段；有的与活动结束**同值** ⇒ 都没有兑换期）。
		//
		// ⚠️ 显示用的数据模型：event / eventDates / eventDatesRaw / eventHover 四个字段，
		//    「阶段」只体现在按 now 动态选出来的文本里（见 prtsEventPayload 的三态说明）。
		//    另有**只给提醒侧**的 eventClaimDates（有兑换期才出现）、**只给显示**的 eventShow
		//    （只在兑换期出现，形如「视相博物馆：演化 兑换截止」）、以及**只进提示框**的 eventHoverExtra
		//    （活动标签 ⏎ 「… 兑换截止   档期」，每两条一组；**绝不进 eventHover**）：都见 prtsEventPayload 的说明。


		// 「兑换截止」提示行 → **只进提示框**的独立字段 `eventHoverExtra`（每两条一组：活动标签 ⏎ 提示行）。
		// ⚠️ 绝不插进 `eventHover`：表格格子会把 `eventHover` 交给 `scheduleHoverItems` 解析成**并列条目**
		//    （`82-schedule-view.js` 的 `cells`），不匹配「名称 + 3 空格 + 档期」的提示行会被当成并列条目
		//    渲染进格子里 —— 用户真机截图里「兑换截止：11-10 03:59」就是**可见的一行文字**（2026-11-06 bug）。
		//    所以 `eventHover` 仍**只由共用 buildEventHover 产生**（与改造前逐字一致）。
		// 格式（2026-11-06 用户定，与该活动自己那行**同一排版**：`名称` + **3 空格** + `内容`）：
		//   · 活动期（有兑换期）    ⇒ `<活动标签> 兑换截止   11-10 03:59`
		//   · 兑换期               ⇒ **一行都不生成**（空串）——
		//       2026-11-07 真机 bug：兑换期那条活动的主行**本身就是兑换区间**
		//       （`<活动标签> 兑换截止   <活动结束> ~ <兑换结束>`，见 prtsEventPayload 的 hoverActive），
		//       再补一行「… 兑换截止   <活动结束> ~ <兑换结束>」就是与主行**逐字同区间**的重复
		//       （用户真机读到的提示框里同一个区间出现两遍）。
		//   · 没有兑换期 ⇒ 返回空串，调用方**不写这个键**
		// ⚠️ 不再写「活动已于 … 结束，当前为奖励领取期（…）」这类解释句（用户 2026-11-06：纯话痨浪费钱）。
		function prtsHoverNoteOf(x, tz) {
			if (x.claimEndTs == null) return "";
			// 兑换期：主行已经是兑换区间 ⇒ 不再生成任何提示行（否则同一区间出现两次）。
			if (x.phase === "claim") return "";
			// 标签一律过 labelOf（幂等）：与 `event` / `eventShow` / 悬停里那一行是**同一串**。
			return `${labelOf(x.category, x.name)} 兑换截止   ${fmtMdHm(x.claimEndTs, tz)}`;
		}


		// 活动列载荷（**三态**，按 now 动态选文本；显示模型不变）：
		//   ① 活动期（now ≤ 活动结束）：eventDates = 活动开始 ~ 活动结束 —— 与改造前**完全一致**；
		//      有兑换期时另给 `eventHoverExtra` = `<活动标签> 兑换截止   MM-DD HH:mm`（只进提示框，
		//      插在该活动那一行之后），并额外给 `eventClaimDates`（提醒侧用）。
		//   ② 兑换期（活动结束 < now ≤ 兑换结束）：该活动**仍然出现**（改造前会消失），
		//      eventDates = 活动结束 ~ 兑换结束（外显的「还剩 X」= 到兑换截止，正是此刻要盯的 deadline）；
		//      悬停里它的那条主行 = `<活动标签> 兑换截止   活动结束 ~ 兑换结束`（与面板/近期显示的事项名同一串），
		//      ⇒ **不再给 `eventHoverExtra` 那一行**（2026-11-07 真机 bug：主行已是兑换区间，补的那行与它逐字重复）。
		//   ③ 没有「兑换结束时间」字段（或与活动结束同值）：行为与改造前**逐字节一致**（不补猜 7 天之类）。
		// ⚠️ `eventHover` **只由 buildEventHover 产出**（喂给它的活动名见 hoverActive），任何提示行都不许插进去
		//    （否则会漏进格子的并列条目）。
		// 外显仍按类别优先、同级结束时间升序（pickEventPrimary）；悬停按结束时间升序全量（sortEventItems）。
		//
		// `pageTimes`（可选，**只有活动备选源「PRTS 活动一览」会传**）= 批量 wikitext 得到的
		// `Map<页名, { actEndTs, claimEndTs }>`（见 fetchArknightsEventList）。默认来源（SMW action=ask）
		// 三态时间已经一次查全，不传（= null）⇒ 直接读条目上的 `stageEndTs` / `claimEndTs`。
		// 两种来源在**这里**归一到同一份三态，下游（显示 / 提醒 / 持久化）一条代码路径。
		function prtsEventPayload(snapshot, tz, now = nowMs(), pageTimes = null) {
			const items = Array.isArray(snapshot) ? snapshot : [];
			// 每个活动按阶段生成**候选窗口**，再统一走 coversNow 过滤（不另写"覆盖 now"判定）：
			//   活动期候选 = [开始, 活动结束]；兑换期候选 = [活动结束, 兑换结束]。
			// 两个窗口首尾相接、不重叠 ⇒ 同一活动最多命中一个候选。
			const candidates = [];
			for (const it of items) {
				// 页名命中批量结果时**以页内为准**（一览链路的既有口径：页内「活动结束时间」压过一览
				// data-time —— 两者真有不一致时由 warnOnPrtsEndMismatch 留日志）。
				const page = pageTimes && it.page ? pageTimes.get(it.page) : null;
				// stageEndTs = 关卡关闭（SMW 的「活动结束时间」）；兼容只给 endTs 的形状
				// （一览快照 / 手工构造的旧形状）。
				const actEndTs = page && page.actEndTs != null
					? page.actEndTs
					: (it.stageEndTs != null ? it.stageEndTs : it.endTs);
				if (actEndTs == null) continue;
				// 兑换结束**不晚于**活动结束 ⇒ 没有兑换期（同值是常态：那条活动本来就不设兑换商店）
				const claimRaw = page && page.claimEndTs != null ? page.claimEndTs : it.claimEndTs;
				const claimEndTs = claimRaw != null && claimRaw > actEndTs ? claimRaw : null;
				candidates.push({ ...it, endTs: actEndTs, phase: "event", claimEndTs });
				if (claimEndTs != null) {
					candidates.push({ ...it, startTs: actEndTs, endTs: claimEndTs, phase: "claim", claimEndTs });
				}
			}
			const active = sortEventItems(candidates.filter((it) => coversNow(it, now)));
			if (active.length === 0) return null;
			// 悬停里的活动名：**一律过 `labelOf`**（与 `event` / `eventShow` / 提示行锚点是**同一串**）——
			// 快照里的 `name` 是 SMW 的页名（如「感谢庆典2026限时签到」），分类前缀由 labelOf 补（或去重）。
			// 兑换期那条再追加「 兑换截止」（= 面板/「近期」那一行的事项名，与 `eventShow` 逐字同一串）：
			// 这样它贡献的**只有一行**，且这一行就是兑换区间本身 ——
			// 2026-11-07 用户给的期望文本：兑换期悬停的首行是
			// 「视相博物馆：演化 兑换截止   11-07 03:59 ~ 11-10 03:59」，而不是
			// 「视相博物馆：演化   11-07 03:59 ~ 11-10 03:59」+ 一行重复的兑换截止提示。
			const hoverActive = active.map((x) => {
				const label = labelOf(x.category, x.name);
				return x.phase === "claim" ? { ...x, name: `${label} 兑换截止` } : { ...x, name: label };
			});
			// 提示行（**只进提示框**）：按悬停同样的顺序（结束时间升序）收集。
			// 每两条一组：① 该活动的**标签**（= 悬停里那一行的开头，渲染层据此定位）② 提示行本身。
			// ⚠️ 不往 `eventHover` 里插 —— 见 prtsHoverNoteOf 上面那段注释（真机 bug：漏进格子的并列条目）。
			const extraLines = [];
			for (const x of active) {
				const line = prtsHoverNoteOf(x, tz);
				// 锚点用**去重后的活动标签**（不是快照里的原始页名）：渲染层按「标签 + 3 空格」定位悬停里那一行，
				// 少了分类前缀就定位不到 ⇒ 提示行会被堆到末尾（看不出是哪个活动的截止）。
				if (line) extraLines.push(labelOf(x.category, x.name), line);
			}
			// 外显：类别优先（支线故事/危机合约等 vs 登录活动），同级内结束时间升序
			const primary = pickEventPrimary(active) || active[0];
			const windowText = primary.startTs != null && primary.endTs != null
				? fmtWindow(primary.startTs, primary.endTs, tz)
				: (primary.raw || "");
			// 奖励领取（兑换）截止 —— **给提醒侧**的第二条 deadline，与显示完全无关：
			//   · 主条目在活动期时 `eventDates` 只到「活动结束」，提醒于是只知道第一个 deadline；
			//   · 这里额外给一段**同样可解析**的窗口 `活动结束 ~ 兑换结束`（`remindWindowOf` 认的格式），
			//     提醒侧（65-remind.js 的 remindItemsOf）据此派生「奖励领取截止」那条 end 条目 ⇒
			//     刷新过一次之后，即便中途不再刷新，两个 deadline 也都会各自按时响。
			//   · 没有「兑换结束时间」（或与活动结束同值）⇒ **不写这个键**（不给空串，别让下游多问一遍）。
			const claimStartTs = primary.phase === "claim" ? primary.startTs : primary.endTs;
			const claimDates = primary.claimEndTs != null && claimStartTs != null && primary.claimEndTs > claimStartTs
				? fmtWindow(claimStartTs, primary.claimEndTs, tz)
				: "";
			// 兑换期的**事项名**（2026-11-06 用户定，**只给显示**）：
			//   `<去重后的活动名> 兑换截止` —— 中间是**一个空格**，不是冒号。
			//   例：活动标签 =「视相博物馆：演化」⇒ `视相博物馆：演化 兑换截止`。
			//   · 活动标签一律由 labelOf 产出（与面板/悬停里那一串**完全相同**，分类前缀不会重复）；
			//   · `event` 仍是这条活动名本身（提醒标题、侧栏轮播、搜索匹配都读它）；
			//   · 只在**兑换期**出现这个键（活动期 / 没有兑换期 ⇒ 载荷里没有 `eventShow`，
			//     显示于是退回 `event`，与改造前逐字一致）；
			//   · 消费方：81-schedule-model.js 的 scheduleNormalize（活动侧 show = g.eventShow || title）。
			const eventLabel = labelOf(primary.category, primary.name);
			const eventShow = primary.phase === "claim" ? eventLabel + " 兑换截止" : "";
			// 兑换期的日期格悬停也用**兑换区间**（与格子里显示的那份同一个区间），
			// 否则"格子=兑换期、悬停=活动期"会互相打脸；活动期仍是一览原文（改造前行为）。
			// 活动真正的起止仍完整出现在 eventHover 的说明里，信息没有丢。
			const eventDatesRaw = primary.phase === "claim" ? windowText : (primary.raw || "");
			// ── P3（2026-11-07）：条目事实 → 悬停 + `events` 数组 ────────────────────
			// 悬停名一律过 `labelOf`（兑换期那条再带「 兑换截止」）—— 与 `event` / `eventShow` /
			// 提示行锚点**同一串**；数组的并列条目也从这一份去生成（不再从悬停文本反解）。
			const hoverItems = hoverActive.map((x) => ({ title: x.name, startTs: x.startTs, endTs: x.endTs, raw: x.raw }));
			const eventHover = hoverTextFromItems(hoverItems, "event", tz);
			const w = dataArrayWindowOf(windowText, now, tz);
			const main = {
				title: eventLabel,
				show: eventShow || eventLabel,
				startTs: w.startTs,
				endTs: w.endTs,
				tz,
				raw: eventDatesRaw,
				source: "primary"
			};
			// 第二阶段（兑换截止）：独立窗口，**不是**第二个活动条目（数组里放在 `phase`）
			if (claimDates) {
				const cw = dataArrayWindowOf(claimDates, now, tz);
				main.phase = {
					kind: "claim",
					startTs: cw.startTs,
					endTs: cw.endTs,
					show: eventShow || (eventLabel + " 兑换截止")
				};
			}
			const extras = dataArrayExtrasFromEntriesOf(hoverItems, main, now, { kind: "event", tz });
			// ── category / tags 批 1（2026-11-08）：把 SMW 的「活动类型」写进 `events[]` 条目 ───────────
			// 值 = `parseArknightsSmwEvents` 已经读进 `it.category` 的那一列（`:603`，页内「活动类型」；
			// 实测有的页没有这个字段 ⇒ 那条 category 为空、**不写**）。
			// 键是**标签名**（= 悬停里那一行的开头，一律过 `labelOf`）：并列条目由 `hoverItems` 生成，
			// 主条另用 `eventLabel`（兑换期那条的悬停名多了「 兑换截止」，与主条不同键）。
			const facts = {};
			for (const x of hoverActive) if (x.category) facts[x.name] = { category: x.category };
			if (primary.category) facts[eventLabel] = { category: primary.category };
			return {
				event: eventLabel,
				eventDates: windowText,
				...(claimDates ? { eventClaimDates: claimDates } : {}),
				...(eventShow ? { eventShow } : {}),
				// 提示行只进**提示框**（`scheduleHoverNote` 把它插到对应活动那一行之后），没有就不写这个键。
				...(extraLines.length ? { eventHoverExtra: extraLines.join("\n") } : {}),
				eventDatesRaw,
				// ⚠️ **只由共用生成器产生**（与改造前的 buildEventHover 逐字一致）：格子的并列条目由它解析出来，
				//    多一行提示就会在格子里多出一行**可见文字**（2026-11-06 真机 bug）。
				//    兑换期那条的活动名走 hoverActive（带「 兑换截止」），仍是一条「名称 + 3 空格 + 档期」。
				eventHover,
				events: dataArrayProducedListOf([main].concat(extras)
					.map((x) => dataArrayAttachFactsOf(x, facts))
					.map((x) => dataArrayProducedItemOf(x, "event")), "arknights:event"),
				eventHoverItems: hoverItems
			};
		}


		// 明日方舟活动**默认**抓取器（SMW **单请求**；`eventSource` = 「PRTS 活动解析」）：
		//   ① 一次 action=ask（与卡池侧同一条直连通道：transportFetchRaw + rawHeaders + origin=*）；
		//   ② parseArknightsSmwEvents → 三态条目 → prtsEventPayload。
		//
		// 三条退化路径（语义各不相同，别混成一种）：
		//   · **空结果**（query.results 是空对象）= 源站没有活动 ⇒ 载荷 null（未公布，不硬凑过期档期）；
		//   · **分页**（响应带 query-continue-offset）⇒ **不追页**：前 30 条按开始时间倒序已覆盖近一年，
		//     追页只会让一次刷新变成 N 条请求（请求数断言见 test/cases-arknights-claim.mjs ②）；
		//   · **请求失败 / 响应不是 JSON / 没有 query.results** ⇒ **抛错**（这一侧记 down，面板显示「活动失败」）。
		//     ⚠️ **没有**"SMW 失败就回退解析活动一览 HTML"的自动路径：失败就是失败，绝不换站。
		//     要用一览口径请在设置页把「活动来源」手动切成 `PRTS 活动一览`（备选源，见下段）。
		async function fetchArknightsEvents(url, signal, tz) {
			const apiUrl = url + (url.includes("?") ? "&" : "?") + "origin=*";
			const res = await transportFetchRaw(apiUrl, { signal, headers: rawHeaders(apiUrl) });
			if (!res.ok) throw new Error("http-" + res.status);
			const json = await res.json();
			return prtsEventPayload(parseArknightsSmwEvents(json, tz), tz, nowMs());
		}


		// ── 活动**备选**来源：PRTS 活动一览（HTML 解析，2026-11-07 从 8de869d 恢复）──────
		// 用户口径（2026-11-07）：「原来的还叫一览只是降级备选 新的SMW才叫解析」——
		//   · 默认（`eventUrl` / `eventSource`）= **PRTS 活动解析**（SMW `action=ask`，见上）；
		//   · 备选（`eventAltSources` 第一项，设置页「活动来源」下拉）= **PRTS 活动一览**（本段）。
		// ⚠️ **两边各自独立、没有自动回退**：SMW 失败 ⇒ 这一侧就失败（抛错），**绝不**转身抓一览；
		//    要用一览口径，由用户在设置页把「活动来源」手动切成 `PRTS 活动一览`。
		//    抓取器注册键 = `arknights-event-list`（EVENT_FETCHERS["arknights"] 下的一项）。
		//
		// 本段代码是从 `8de869d:src/client/30-game-hypergryph.js` **原样恢复**的（当时它还是默认链路）：
		//   collectPrtsEvents / prtsPageNameFromHref / PRTS_FIELD_TIME_RE / prtsFieldTimeTs /
		//   parsePrtsPageEndTimes / prtsPageTimesFromBatch / PRTS_CLAIM_* / prtsClaimTitles /
		//   PRTS_PAGES_API / fetchPrtsPagesWikitext / warnOnPrtsEndMismatch / prtsEventSnapshot，
		//   以及只被它用到的 `range2`（26-parser-hover.js，同样恢复）。
		//   数据形状**没有**改：`prtsEventPayload` 只是多接受一个可选的 `pageTimes`（见那里的说明）——
		//   SMW 那条不传（= null），一览这条传批量 wikitext 的 Map ⇒ 一份 payload 吃两种来源。
		const ARKNIGHTS_EVENTS_LIST_URL = "https://prts.wiki/api.php?action=parse&page=%E6%B4%BB%E5%8A%A8%E4%B8%80%E8%A7%88&prop=text&format=json&formatversion=2";

		// 明日方舟（PRTS 活动一览）：表格含「活动开始时间」列 + 隐藏 data-time="开始秒,结束秒"（Unix 秒）。
		// 开始时间用第一列文本（"2026-08-22 04:00"），结束时间用 data-time 第二个值（UTC 秒 → +08）。
		// 注意 data-time 第一个值是页面缓存时刻（非开始时间），故开始以文本列为准。
		// 活动名带核心分类前缀（"支线故事：墟·复刻"）：分类取第三列 <a title="分类:XXX"> 链接，
		// 核心分类 = 排除"复刻活动"（修饰词）后的第一个。
		// ⚠️ 2026-11-06 用户要求：活动名**本身**可能已经带分类前缀（PRTS 有「视相博物馆：演化」这种页名），
		//    再无条件拼一次就成了「视相博物馆：视相博物馆：演化」⇒ 一律走 labelOf（见上）判重。
		//
		// 2026-11-06 补：**顺带取每条活动的页名**（第二列 `<a href="/w/<URL 编码页名>">`）——
		// 一览表里**没有**兑换/领取期，那两个字段只在单活动页的 `{{活动信息}}` 里，
		// 所以页名是「批量取 wikitext」的唯一入口（只读 href，不抓详情页 HTML）。
		function collectPrtsEvents(html, tz) {
			const items = [];
			const tables = [...html.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)];
			for (const t of tables) {
				const body = t[1];
				if (!/<th[^>]*>[^<]*时间[^<]*<\/th>/i.test(body)) continue;
				for (const rm of body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
					const row = rm[1];
					if (!/data-time="(\d+),(\d+)"/.test(row)) continue;
					const tm = row.match(/data-time="(\d+),(\d+)"/);
					if (!tm) continue;
					const endTs = Number(tm[2]) * 1000; // 结束（UTC 秒 → ms）
					if (!endTs) continue;
					const tds = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => m[1]);
					if (tds.length < 3) continue;
					// 名称：第二列第一个 <a> 的文本（"墟·复刻"），避开状态徽章与 <script> 内容
					const aM = tds[1].match(/<a[^>]*>([\s\S]*?)<\/a>/);
					const name = aM ? stripTags(aM[1]).trim() : "";
					if (!name) continue;
					// 页名：**同一个** <a> 的 href（`/w/…`），供批量取活动页 wikitext
					// （没有 href / 不是 /w/ 形式 ⇒ 空串，照旧只出活动期，不影响任何既有输出）
					const aTagM = tds[1].match(/<a[^>]*>/i);
					const hrefM = aTagM ? aTagM[0].match(/href\s*=\s*"([^"]*)"/i) : null;
					const page = hrefM ? prtsPageNameFromHref(hrefM[1]) : "";
					// 分类：第三列所有 <a title="分类:XXX">；核心分类排除"复刻活动"修饰后取第一个
					const categoryLinks = [...tds[2].matchAll(/title="分类:([^"]+)"/g)].map((m) => m[1]);
					let coreCategory = "";
					if (categoryLinks.length > 0) {
						coreCategory = categoryLinks.find((c) => c !== "\u590D\u523B\u6D3B\u52A8") || categoryLinks[0];
					} else {
						coreCategory = stripTags(tds[2]).replace(/\s+/g, " ").trim();
					}
					const label = labelOf(coreCategory, name);
					// 开始：第一列文本（"2026-08-22 04:00"）
					const st = parseTime(stripTags(tds[0]).trim(), tz);
					items.push({
						banner: label,
						category: coreCategory,
						page,
						...range2(st, endTs, tz),
						isMain: true
					});
				}
			}
			return items;
		}


		// 页名：`/w/<URL 编码页名>` → 解码后的页名（下划线归空格，与 MediaWiki 标题语义一致）。
		// 只解析 href 字符串，**不**去抓详情页 HTML（那会是 N 次请求）。
		function prtsPageNameFromHref(href) {
			const m = String(href == null ? "" : href).match(/\/w\/([^"']+)/);
			if (!m) return "";
			let name = m[1].split("#")[0].split("?")[0];
			if (name === "" || name === "index.php") return "";
			try { name = decodeURIComponent(name); } catch { return ""; }
			return name.replace(/_/g, " ").trim();
		}


		// wikitext 字段里的墙钟（源站 `YYYY-MM-DD HH:mm`，容一个 `:ss`）→ 绝对毫秒。
		// **严格**：格式不认 / 越界（13 月、99:99）⇒ null —— 宁缺勿错，调用方据此退化，不猜时刻。
		const PRTS_FIELD_TIME_RE = /^(\d{4})-(\d{1,2})-(\d{1,2})\s+(\d{1,2}):(\d{2})(?::\d{2})?$/;
		function prtsFieldTimeTs(raw, tz) {
			const s = String(raw == null ? "" : raw)
				.replace(/<!--[\s\S]*?-->/g, "")
				.replace(/<br\s*\/?>/gi, " ")
				.trim();
			const m = s.match(PRTS_FIELD_TIME_RE);
			if (!m) return null;
			const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]), h = Number(m[4]), mi = Number(m[5]);
			if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
			const ts = typeof sourceInstant === "function"
				? sourceInstant(y, mo, d, h, mi, tz)
				: new Date(y, mo - 1, d, h, mi).getTime();
			return Number.isFinite(ts) ? ts : null;
		}


		// 活动页 wikitext → `{ actEndTs, claimEndTs }`（**纯函数**：给字符串 + tz → 时间戳）。
		// 规则：
		//   · 只认 `{{活动信息}}` 里那两个字段（活动结束时间 / 兑换结束时间），字段名不做模糊匹配；
		//   · 兑换结束 **不晚于** 活动结束 = 顺序颠倒/脏数据 ⇒ claimEndTs 作废（只保留活动期）；
		//   · 活动结束时间缺失/格式异常 ⇒ 两个都给 null（调用方沿用一览的 data-time，= 改造前行为）。
		function parsePrtsPageEndTimes(wikitext, tz) {
			const text = String(wikitext == null ? "" : wikitext);
			const field = (name) => {
				const m = text.match(new RegExp("\\|\\s*" + name + "\\s*=\\s*([^\\n|}]*)"));
				return m ? m[1] : "";
			};
			const actEndTs = prtsFieldTimeTs(field("活动结束时间"), tz);
			if (actEndTs == null) return { actEndTs: null, claimEndTs: null };
			const claimTs = prtsFieldTimeTs(field("兑换结束时间"), tz);
			return { actEndTs, claimEndTs: claimTs != null && claimTs > actEndTs ? claimTs : null };
		}


		// 批量 query 响应 → Map<页名, { actEndTs, claimEndTs }>。
		// 版式：`query.pages[]` 每项 `{ title, revisions[0].slots.main.content }`（formatversion=2 是数组）；
		// `query.normalized[]` 把「请求名」映射回「返回名」（首字母/下划线归一）——两边都登记，
		// 这样调用方按自己手里的页名取必定命中。
		function prtsPageTimesFromBatch(json, tz) {
			const out = new Map();
			const q = json && json.query ? json.query : null;
			const back = new Map();
			for (const n of (q && Array.isArray(q.normalized) ? q.normalized : [])) {
				if (n && n.from != null && n.to != null) back.set(String(n.to), String(n.from));
			}
			for (const p of (q && Array.isArray(q.pages) ? q.pages : [])) {
				if (!p || typeof p.title !== "string") continue;
				const rev = Array.isArray(p.revisions) ? p.revisions[0] : null;
				const content = rev && rev.slots && rev.slots.main ? rev.slots.main.content : null;
				if (typeof content !== "string") continue;
				const times = parsePrtsPageEndTimes(content, tz);
				out.set(p.title, times);
				const asked = back.get(p.title);
				if (asked != null) out.set(asked, times);
			}
			return out;
		}


		// 「相关」活动 → 要批量取的页名（去重、最多 12 个）：
		//   一览结束 ≥ now-3 天（可能正处兑换期/刚结束）且开始 ≤ now+45 天（不把半年后的排期也拉一遍）。
		// 上限 12 = 一次 query 请求的体量与 URL 长度之间的折中（MediaWiki 本身允许 50）。
		const PRTS_CLAIM_LOOKBACK_MS = 3 * 864e5;
		const PRTS_CLAIM_LOOKAHEAD_MS = 45 * 864e5;
		const PRTS_CLAIM_MAX_TITLES = 12;
		function prtsClaimTitles(items, now) {
			const out = [];
			for (const it of (Array.isArray(items) ? items : [])) {
				if (!it || !it.page) continue;
				if (it.endTs == null || it.endTs < now - PRTS_CLAIM_LOOKBACK_MS) continue;
				if (it.startTs != null && it.startTs > now + PRTS_CLAIM_LOOKAHEAD_MS) continue;
				if (!out.includes(it.page)) out.push(it.page);
				if (out.length >= PRTS_CLAIM_MAX_TITLES) break;
			}
			return out;
		}


		// 一次请求取多页 wikitext（MediaWiki `action=query&prop=revisions` 的 titles 多值）：
		// 与活动一览**同一条**直连通道（transportFetchRaw + rawHeaders，同样带 `origin=*` ——
		// PRTS 只有带这个参数才回 CORS 头，浏览器端才拿得到响应；见 22-fetcher-core.js 的 mkMediaWiki）。
		const PRTS_PAGES_API = "https://prts.wiki/api.php?action=query&prop=revisions&rvslots=main&rvprop=content&format=json&formatversion=2&origin=*&titles=";
		async function fetchPrtsPagesWikitext(titles, signal) {
			const list = (Array.isArray(titles) ? titles : []).filter((t) => typeof t === "string" && t.trim() !== "");
			if (list.length === 0) return null;                 // 没有相关条目 ⇒ 一次请求都不发
			const apiUrl = PRTS_PAGES_API + encodeURIComponent(list.join("|"));
			const res = await transportFetchRaw(apiUrl, { signal, headers: rawHeaders(apiUrl) });
			if (!res.ok) throw new Error("http-" + res.status);
			return res.json();
		}


		// 一览 data-time 的结束 与 页内「活动结束时间」不一致 ⇒ **以页内为准**，并留一条日志便于排查。
		// 只在真有差异时打（正常情况一行都不打）；没有 console 的环境（原生壳）静默跳过。
		function warnOnPrtsEndMismatch(items, pageTimes, tz) {
			for (const it of (Array.isArray(items) ? items : [])) {
				const t = it && it.page ? pageTimes.get(it.page) : null;
				if (!t || t.actEndTs == null || it.endTs == null || t.actEndTs === it.endTs) continue;
				try {
					console.warn("[gacha-calendar] PRTS 活动结束时间不一致（以页内为准）：" + it.name
						+ " 一览=" + fmtMdHm(it.endTs, tz) + " 页内=" + fmtMdHm(t.actEndTs, tz));
				} catch { /* 忽略：日志不能影响抓取 */ }
			}
		}


		// 活动一览 HTML → 快照（name/category/起止/原文/页名）。抽出来是为了让"选页名"与"出载荷"用**同一份**解析结果。
		function prtsEventSnapshot(html, tz) {
			return collectPrtsEvents(html, tz).map((it) => ({
				name: it.banner,
				category: it.category || "",
				startTs: it.startTs,
				endTs: it.endTs,
				raw: it.raw,
				page: it.page || ""
			}));
		}


		// 明日方舟活动**备选**抓取器（= 8de869d 的默认链路）：两次请求 + 全链路退化。
		// ⚠️ 只在用户把「活动来源」手动切成 `PRTS 活动一览` 时才会被调用（见 registerSource 的
		//    eventAltSources 与 EVENT_FETCHERS["arknights"]["arknights-event-list"]）；
		//    SMW 那条失败时**不会**自动走到这里（没有回退分支，见 fetchArknightsEvents 的注释）。
		async function fetchArknightsEventList(url, signal, tz) {
			const apiUrl = url + (url.includes("?") ? "&" : "?") + "origin=*";
			const res = await transportFetchRaw(apiUrl, { signal, headers: rawHeaders(apiUrl) });
			if (!res.ok) throw new Error("http-" + res.status);           // 一览失败 = 这一侧失败（与改造前一致）
			const json = await res.json();
			const html = json && json.parse ? json.parse.text : null;
			if (typeof html !== "string") throw new Error("bad-json");
			const now = nowMs();
			const snapshot = prtsEventSnapshot(html, tz);
			let pageTimes = null;
			try {
				const batch = await fetchPrtsPagesWikitext(prtsClaimTitles(snapshot, now), signal);
				pageTimes = batch ? prtsPageTimesFromBatch(batch, tz) : null;
			} catch {
				pageTimes = null;   // 退化：只有活动期（与改造前逐字节相同），这一侧的失败不往上报
			}
			if (pageTimes && pageTimes.size > 0) warnOnPrtsEndMismatch(snapshot, pageTimes, tz);
			return prtsEventPayload(snapshot, tz, now, pageTimes);
		}


		// 终末地（Game8 英文站）：活动排期表，条目形如
		// <a class="a-link" href="...">Bedazzling Dawnstar Sign-In</a><br>(Version 1.4)<br>08/09/26 - 09/02/26
		// 日期为美式 MM/DD/YY；多个并行当期活动时选"结束最晚"（覆盖全部当期窗口）。
		// 无起止区间（只有开始日，如 "07/16"）的条目跳过。
		function parseGame8Events(html, tz) {
			const items = [];
			for (const m of html.matchAll(/<a class="a-link"[^>]*>([^<]+)<\/a><br>\((Version[^)]*)\)<br>([^<]*)/g)) {
				const period = m[3].trim();
				if (!/^\d{1,2}\/\d{1,2}\/\d{2}\s*-\s*\d{1,2}\/\d{1,2}\/\d{2}/.test(period)) continue;
				const mm = period.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{2})/);
				if (!mm) continue;
				const y = 2000 + Number(mm[3]);
				// 源站墙钟（日粒度）→ 绝对时刻：必须按源站 tz 换算，否则 UTC 机器上偏 8 小时。
				const mk = (yy, mo, d, h, mi) => (typeof sourceInstant === "function"
					? sourceInstant(yy, mo, d, h, mi, tz)
					: new Date(yy, mo - 1, d, h, mi).getTime());
				const a = mk(y, Number(mm[1]), Number(mm[2]), 0, 0);
				let b = mk(y, Number(mm[4]), Number(mm[5]), 23, 59);
				if (b < a) b = mk(y + 1, Number(mm[4]), Number(mm[5]), 23, 59);
				items.push({
					banner: m[1].trim(),
					roles: "",
					startTs: a,
					endTs: b,
					isMain: true
				});
			}
			if (items.length === 0) return null;
			const now = nowMs();
			// 当期（进行中）选结束最晚；无当期时返回 null
			const cur = items
				.filter((it) => coversNow(it, now))
				.sort((x, y) => y.endTs - x.endTs)[0];
			if (!cur) return null;
			// 文本 = 源站墙钟原文（按源站 tz 渲染）；日期来自源站 MM/DD/YY ⇒ 跨机器逐字相同。
			const dates = fmtWindow(cur.startTs, cur.endTs, tz);
			// ── P3d（2026-11-07）：手动切到「Game8（英文）」时活动列也要有数组 ──────────
			// 本源没有悬停（改造前是 `{banner, bannerDates}` 由注册处映射成 `event`）⇒ 并列条目 0。
			// 顺带把载荷收成**最终形状**（`event` / `eventDates`…），注册处不再做 banner → event 的映射。
			const out = { event: cur.banner, eventDates: dates, eventDatesRaw: dates };
			out.events = dataArrayProducedEventsOf(out, [], { tz }, now);
			return out;
		}


		// parseGame8Events 的宽松回退：容忍 <a> 属性顺序/空白变化。仅在主解析未命中时使用。
		function parseGame8EventsLoose(html, tz) {
			const items = [];
			for (const m of html.matchAll(/<a[^>]*>\s*([^<]+?)\s*<\/a>[\s\S]*?\(Version[^)]*\)[\s\S]*?(\d{1,2}\/\d{1,2}\/\d{2,4}\s*-\s*\d{1,2}\/\d{1,2}\/\d{2,4})/g)) {
				const period = m[2].trim();
				const mm = period.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})\s*-\s*(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);
				if (!mm) continue;
				const y = mm[3].length === 2 ? 2000 + Number(mm[3]) : Number(mm[3]);
				// 同 parseGame8Events：墙钟 → 绝对时刻按源站 tz。
				const mk = (yy, mo, d, h, mi) => (typeof sourceInstant === "function"
					? sourceInstant(yy, mo, d, h, mi, tz)
					: new Date(yy, mo - 1, d, h, mi).getTime());
				const a = mk(y, Number(mm[1]), Number(mm[2]), 0, 0);
				let b = mk(y, Number(mm[4]), Number(mm[5]), 23, 59);
				if (b < a) b = mk(y + 1, Number(mm[4]), Number(mm[5]), 23, 59);
				items.push({ banner: m[1].trim(), roles: "", startTs: a, endTs: b, isMain: true });
			}
			if (items.length === 0) return null;
			const now = nowMs();
			const cur = items.filter((it) => coversNow(it, now)).sort((x, y) => y.endTs - x.endTs)[0];
			if (!cur) return null;
			const dates = fmtWindow(cur.startTs, cur.endTs, tz);
			// 同 parseGame8Events（P3d）：最终载荷 + 一条数组主条（本源没有悬停 ⇒ 无并列条目）
			const out = { event: cur.banner, eventDates: dates, eventDatesRaw: dates };
			out.events = dataArrayProducedEventsOf(out, [], { tz }, now);
			return out;
		}


		// 终末地（Game8 经 host 代理，无 CORS）：活动排期页
		async function fetchGame8Endfield(pageUrl, _signal, tz) {
			const html = await proxyFetchText(pageUrl, "https://game8.co/");
			return parseGame8Events(html, tz) || parseGame8EventsLoose(html, tz);
		}


		// 从 fz.wiki 的数据里抽出 contentJson 的 JSON 对象。两种输入都要支持：
		//   ① 活动页 HTML（Next.js App Router）：数据在 `self.__next_f.push([1,"..."])` 的 RSC 流里；
		//   ② REST API 响应（`api.fz.wiki`）：**直接就是 JSON**，没有 `__next_f` 外壳。
		// 2026-10-04：fz.wiki 的活动页已不再在 HTML/RSC 里输出卡片数据（页面只剩导航外壳，
		// 实测 `endfieldCardActivityIndex` / `wikiCardItem` 在页面里 **0 处**），数据改由 API 提供
		// （`revision.contentJson`，结构与原来的 RSC payload 一致）。所以 fetcher 改走 API，
		// 这里补一条"输入本来就是 JSON"的分支；旧格式分支保留，页面若改回来也照样能用。
		function extractFzContentJson(html) {
			let full = "";
			if (html.includes("self.__next_f.push")) {
				const re = /self\.__next_f\.push\(\[1,"((?:[^"\\]|\\.)*)"\]\)/g;
				let m;
				while ((m = re.exec(html))) {
					try { full += JSON.parse('"' + m[1] + '"'); } catch { full += m[1]; }
				}
			} else {
				full = html;
			}
			if (!full.includes('"contentJson"')) return null;
			const ci = full.indexOf('"contentJson"');
			let start = full.indexOf("{", ci);
			if (start < 0) return null;
			let depth = 0, i = start, inStr = false, esc = false;
			for (; i < full.length; i++) {
				const c = full[i];
				if (inStr) { if (esc) esc = false; else if (c === "\\") esc = true; else if (c === '"') inStr = false; continue; }
				if (c === '"') { inStr = true; continue; }
				if (c === "{") depth++;
				else if (c === "}") { depth--; if (depth === 0) break; }
			}
			try { return JSON.parse(full.slice(start, i + 1)); } catch { return null; }
		}


		// 终末地（FZ Wiki /wiki/活动）：页面 RSC payload → 覆盖当前时刻的活动列表。
		// 活动节点有三种历史结构，全部兼容：
		//   ① endfieldCardActivityIndex.attrs.activities[]（最早）
		//   ② 独立子节点 type=*endfieldCardActivityIndex__activities（字段在自身 attrs）
		//   ③ endfieldCardActivityIndex.content[] → wikiCardItem.attrs.data（当前线上结构）
		// 只收"有明确起止"的活动（timeRanges 末段的 open+close 都非空），
		// 与旧行为一致——无 close 的是新手/每周/引导等常驻活动，不当作当期活动。
		// 时间格式 "2026/9/2 7:00:00"；悬停按**结束时间升序**逐行，外显另由 `pickEventPrimary`
		// 挑选（叙事/挑战类优先于签到/减耗类），不是简单的"第一条"。
		function parseFzWikiActivities(html, now, tz) {
			const obj = extractFzContentJson(html);
			if (!obj) return null;
			const acts = [];
			const pushAct = (name, tags, trs) => {
				if (typeof name !== "string" || !name) return;
				if (!Array.isArray(trs) || trs.length === 0) return;
				const tr = trs[trs.length - 1];
				if (!tr || !tr.open || !tr.close) return;
				acts.push({ name, tags: tags || [], open: tr.open, close: tr.close });
			};
			(function walk(n) {
				if (!n || typeof n !== "object") return;
				if (Array.isArray(n)) { n.forEach(walk); return; }
				// ① 旧结构：活动在父节点 attrs.activities
				if (n.type === "endfieldCardActivityIndex" && Array.isArray(n.attrs?.activities)) {
					for (const a of n.attrs.activities) pushAct(a.name, a.tags, a.timeRanges);
				}
				// ② 旧结构：独立的 __activities 子节点，字段在各自 attrs 上
				if (n.attrs && typeof n.type === "string" && n.type.includes("endfieldCardActivityIndex__activities")) {
					pushAct(n.attrs.name, n.attrs.tags, n.attrs.timeRanges);
				}
				// ③ 当前结构：endfieldCardActivityIndex.content[] → wikiCardItem.attrs.data
				if (n.type === "endfieldCardActivityIndex" && Array.isArray(n.content)) {
					for (const c of n.content) {
						const d = c && c.attrs && c.attrs.data;
						if (d) pushAct(d.name, d.tags, d.timeRanges);
					}
				}
				for (const k of Object.keys(n)) walk(n[k]);
			})(obj);
			// 一条活动都没解析出来 → 页面结构变了（不是"当期没活动"）：抛错让该侧记 down，
			// 面板会显示"活动失败"，而不是伪装成"新活动未公布"（历史教训：源站改版长期静默失灵）。
			if (acts.length === 0) throw new Error("fz-wiki-no-activities");
			// 时间格式 "2026/9/2 7:00:00"（fz.wiki 的**服务器墙钟**，+08）。
			// 不能直接丢给 `new Date(str)`：那个格式不是 ISO，会被当**本机时区**解释 →
			// 海外用户拿到偏移的时刻。这里显式拆出字段，按**源站时区**（`tz`）构造。
			const parseT = (s) => {
				const m = String(s).match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?/);
				if (m) return sourceInstant(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), tz);
				return new Date(String(s).replace(/\//g, "-")).getTime();
			};
			const t0 = now || nowMs();
			// 覆盖当前时刻的活动统一排序（③ 结束时间升序）供悬停；外显另按类别优先挑选
			// `tags` = 源站每条活动的 `tags` 数组 join 成 "/"（档位判定读它，见 25-parser-order.js 的
			// `eventTier`）；`tagList` 保留**源站原本的数组形状**，只为了原样写进 `events[]` 的
			// `tags` 条目事实（category/tags 批 1）——值一个字都没改，不做归一化猜测。
			const activeActs = sortEventItems(acts
				.filter((a) => parseT(a.open) <= t0 && parseT(a.close) >= t0)
				.map((a) => {
					const tagList = (a.tags || []).map((t) => String(t == null ? "" : t).trim()).filter(Boolean);
					return { name: a.name, tags: tagList.join("/"), tagList, startTs: parseT(a.open), endTs: parseT(a.close) };
				}));
			// 解析到活动、但当期没有覆盖当前时刻的 → 返回 null（这一侧记 nomatch = "新活动未公布"）
			if (activeActs.length === 0) return null;
			const primary = pickEventPrimary(activeActs) || activeActs[0]; // 叙事活动/挑战活动优先于签到类
			const win = fmtWindow(primary.startTs, primary.endTs, tz);
			// ── P3c（2026-11-07）：条目事实 → 悬停 + `events` 数组 ────────────────────────
			// 改造前这里直接 `buildEventHover(activeActs, 0, tz)` 拼串；现在**条目**是事实：
			// 悬停由 `hoverTextFromItems` 反生成（排版与 `buildEventHover` 逐字一致），数组由
			// `dataArrayProducedEventsOf` 收口。顺序仍是 `sortEventItems` 那一份（生成器不排序）。
			// 返回形状也一并改成**最终载荷**（`event` / `eventDates` / `eventDatesRaw`）——
			// 原来那层 `{ banner, bannerDates }` → `{ event, ... }` 的映射在 EVENT_FETCHERS 里，
			// 现在映射与数组都收在这个函数里，少一处"两套字符串"的接缝。
			const out = { event: primary.name, eventDates: win, eventDatesRaw: win };
			// ── category / tags 批 1（2026-11-08）：把**已经拿在手里**的源站 `tags` 写进条目 ─────────
			// 值来自 `wikiCardItem.attrs.data.tags`（上面 `pushAct` 收的），不是从活动名猜的类别：
			// 源站没给 tags 的那一条 ⇒ **不写这个键**（"取不到"保持空，见 50-refresh.js 的 facts 说明）。
			// 通过 `itemFacts` 通道交给 `dataArrayProducedEventsOf` 贴到 `events[]` 的对应标题上。
			const facts = {};
			for (const a of activeActs) if (a.tagList.length) facts[a.name] = { tags: a.tagList };
			if (Object.keys(facts).length) out.itemFacts = facts;
			const eventItems = activeActs.map((a) => ({ title: a.name, startTs: a.startTs, endTs: a.endTs, raw: "" }));
			const hover = hoverTextFromItems(eventItems, "event", tz);
			if (hover) out.eventHover = hover;
			out.events = dataArrayProducedEventsOf(out, eventItems, { tz }, now);
			out.eventHoverItems = eventItems;
			return out;
		}


		// 终末地（FZ Wiki 经 host 代理，无 CORS）：活动排期。
		// 三态口径：有当期活动 → 数据；解析到活动但没有当期 → null（nomatch）；
		// 结构变了/一条都解析不出 → parseFzWikiActivities 抛错（down）。
		// 2026-10-04：fz.wiki 把活动数据从页面 HTML/RSC 移到了 REST API（页面只剩外壳）→
		// 改为请求 `api.fz.wiki/api/v1/articles/by-title?ns=0&title=<页面名>&withRevision=1`。
		// 条目里的 `eventUrl` 仍是**给人看的页面地址**（设置页显示它）；标题由该地址的路径推出，
		// 所以用户把 eventUrl 换成别的 wiki 页也能用。若直接把 eventUrl 配成 API 地址，则原样使用。
		// ── 终末地卡池：FZ Wiki「卡池」页（2026-11-26 换成默认源）────────────────────────
		// WHY 换（真机 2026-11-26）：默认源 Canmoe 的排期库停在 11-05~11-25 那期，
		//   页面自己写着「暂无卡池日历数据」，而游戏 11-25 12:00 已经开了新池
		//   （特许寻访「锻砧、行囊与蜜糖」UP 小刻 11-25 07:00~12-23 12:00、
		//     重构寻访「致每一个飘游之愿」UP 洁尔佩塔 11-25 07:00~12-16 12:00）
		//   ⇒ 面板卡池挂的是**已过期的上一期**（gachaFail=nomatch，展示层却留着旧值）。
		//   FZ Wiki 的「卡池」页与活动页同站、同为中文，且 wikiIndexTable.attrs.entries
		//   里直接带 schedule.open / schedule.close（带 +08 偏移），一条请求就能拿到全部池，
		//   所以卡池默认源改成它；Canmoe 降为备选（它一旦恢复更新仍可手动切回）。
		//
		// 口径：
		//   · 只收 kindLabel === "角色"（武器/申领池不进外显，与全站"只显角色池"一致）；
		//   · permanent === true 或 schedule 缺一端 ⇒ 不收（不是限时池）；
		//   · 外显 = 当期池里**档位优先**（特许/限定/特殊 > 重构 > 基础/启程），同档取结束最早；
		//   · roles = 当期全部角色池的 UP 名合并；悬停/数组逐池一条（池名 + 档位 + 各自窗口）。
		const FZ_WIKI_GACHA_KIND_MAIN = /特许寻访|限定寻访|特殊寻访|联动寻访/;
		const FZ_WIKI_GACHA_KIND_RERUN = /重构寻访/;
		function fzWikiGachaRankOf(typeLabel) {
			const s = String(typeLabel || "");
			if (FZ_WIKI_GACHA_KIND_MAIN.test(s)) return 0;
			if (FZ_WIKI_GACHA_KIND_RERUN.test(s)) return 1;
			return 2;
		}
		// FZ Wiki 的 schedule.open/close 是带偏移的 ISO（`2026-11-25T07:00:00+08:00`）：
		// 直接 new Date() 即拿到与源站一致的绝对时刻（不按本机时区解释）。
		function parseFzWikiTime(s, tz) {
			const t = new Date(String(s)).getTime();
			if (Number.isFinite(t)) return t;
			const m = String(s).match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})[ T](\d{1,2}):(\d{2})/);
			if (m) return sourceInstant(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]), tz);
			return NaN;
		}
		function parseFzWikiGacha(json, now, tz) {
			let obj = null;
			try { obj = JSON.parse(String(json)); } catch { return null; }
			const cj = obj && obj.revision && obj.revision.contentJson;
			if (!cj) return null;
			const entries = [];
			(function walk(n) {
				if (!n || typeof n !== "object") return;
				if (Array.isArray(n)) return n.forEach(walk);
				if (n.type === "wikiIndexTable" && n.attrs && Array.isArray(n.attrs.entries)) entries.push(...n.attrs.entries);
				for (const k of Object.keys(n)) walk(n[k]);
			})(cj);
			if (entries.length === 0) throw new Error("fz-wiki-gacha-no-entries");
			const t0 = now || nowMs();
			const pools = [];
			for (const e of entries) {
				if (!e || e.kindLabel !== "角色") continue;
				if (e.permanent === true) continue;
				const o = e.schedule && e.schedule.open, c = e.schedule && e.schedule.close;
				if (!o || !c) continue;
				const startTs = parseFzWikiTime(o, tz), endTs = parseFzWikiTime(c, tz);
				if (!(startTs <= t0 && t0 <= endTs)) continue;
				const name = String(e.name || "").trim();
				if (!name) continue;
				const upNames = String(e.upNames || "").split(/[、,，/]/).map((x) => x.trim()).filter(Boolean);
				pools.push({ name, typeLabel: String(e.typeLabel || "").trim(), upNames, startTs, endTs });
			}
			if (pools.length === 0) return null;   // 结构在、当期没有 → nomatch
			pools.sort((a, b) => (fzWikiGachaRankOf(a.typeLabel) - fzWikiGachaRankOf(b.typeLabel)) || (a.endTs - b.endTs));
			const primary = pools[0];
			const items = pools.map((p) => ({
				title: (`「${p.name}」${p.typeLabel}`).trim(),
				show: p.upNames.join("、"),
				startTs: p.startTs,
				endTs: p.endTs,
				raw: fmtWindow(p.startTs, p.endTs, tz)
			}));
			const win = fmtWindow(primary.startTs, primary.endTs, tz);
			const out = {
				banner: (`「${primary.name}」${primary.typeLabel}`).trim(),
				roles: [...new Set(pools.flatMap((p) => p.upNames))].join("、"),
				bannerDates: win,
				bannerDatesRaw: win
			};
			const hover = hoverTextFromItems(items, "gacha", tz);
			if (hover) out.bannerHover = hover;
			// `extrasShowFromEntry`：并列条（探头里另一口池）也显示它自己的 UP 角色名，
			// `title` 仍是源站原文（与 FGO 日服同一套 opt-in，见 50-refresh 的说明）。
			out.gacha = dataArrayProducedGachaOf(out, items, { tz, extrasShowFromEntry: true }, now);
			out.gachaHoverItems = items;
			return out;
		}
		async function fetchFzWikiEndfieldGacha(pageUrl, _signal, tz, now = nowMs()) {
			let url = pageUrl;
			if (!/api\.fz\.wiki/.test(pageUrl)) {
				const m = /\/wiki\/([^/?#]+)/.exec(pageUrl);
				const title = m ? decodeURIComponent(m[1]) : "卡池";
				url = "https://api.fz.wiki/api/v1/articles/by-title?ns=0&title=" + encodeURIComponent(title) + "&withRevision=1";
			}
			const text = await proxyFetchText(url, "https://fz.wiki/");
			if (!extractFzContentJson(text)) throw new Error("fz-wiki-bad-json");
			return parseFzWikiGacha(text, now, tz);
		}

		async function fetchFzWikiEndfield(pageUrl, _signal, tz, now = nowMs()) {
			let url = pageUrl;
			if (!/api\.fz\.wiki/.test(pageUrl)) {
				const m = /\/wiki\/([^/?#]+)/.exec(pageUrl);
				const title = m ? decodeURIComponent(m[1]) : "活动";
				url = "https://api.fz.wiki/api/v1/articles/by-title?ns=0&title=" + encodeURIComponent(title) + "&withRevision=1";
			}
			const text = await proxyFetchText(url, "https://fz.wiki/");
			if (!extractFzContentJson(text)) throw new Error("fz-wiki-bad-json");
			return parseFzWikiActivities(text, now, tz);
		}


		// 原神（bwiki SMW 语义查询）：活动一览页数据在 JS 动态加载（Dquery + SMW），
		// 改用 api.php?action=ask 直接查询「分类:活动」的开始/结束时间，选当期。
		// 属性：名称/开始时间/结束时间/所属版本；结束时间 9999/01/01 为永久活动占位（跳过）。
		// 查询 URL 由 fetchYsActivity 构造，浏览器直连（api.php 带 origin=* 有 CORS）。
		// `opts.emitArrays` + `opts.id`（P3，2026-11-07）⇒ 直出 `events` 数组 + 条目事实
		// （`eventHoverItems`），悬停文本由同一份条目反生成（`hoverTextFromItems`）。
		// ⚠️ P5 清理：`!emit` 那条（改造前的 `buildEventHover`）已删 —— 见下面分支处的注释。
		function parseSmwActivity(json, tz, opts) {
			const results = json?.query?.results;
			if (!results || typeof results !== "object" || Array.isArray(results)) throw new Error("smw-bad-json");
			const now = nowMs();
			const covering = [];
			// SMW timestamp 是 UTC 秒，raw 形如 "1/2026/8/28/10/0/0/0"（**服务器本地时间 +08**）。
			// 用 raw 的值直接构造，但必须按**源站时区**（`tz`）解释 —— 否则海外用户
			// 得到的绝对时刻会整体偏移（"是否在开/倒计时"随之出错）。
			const parseRaw = (v) => {
				if (!v) return null;
				if (v.raw != null) {
					const p = String(v.raw).split("/");
					if (p.length >= 8) {
						const y = Number(p[1]), mo = Number(p[2]), d = Number(p[3]), h = Number(p[4]), mi = Number(p[5]);
						if (y && mo && d) return sourceInstant(y, mo, d, h || 0, mi || 0, tz);
					}
				}
				// 回退：value 若是严格 ISO 本地时间则用之（避免把展示文本误判为时间）
				const iso = v.value != null ? String(v.value) : "";
				if (/^\d{4}-\d{1,2}-\d{1,2}\s+\d{1,2}:\d{2}/.test(iso)) {
					const t = new Date(iso.replace(" ", "T")).getTime();
					if (!Number.isNaN(t)) return t;
				}
				return null;
			};
			for (const [title, r] of Object.entries(results)) {
				const p = r.printouts || {};
				const nameArr = p["名称"] || [];
				// 显示名优先用**页面标题**（页面名是 wiki 的唯一标识，「名称」属性可能重复）。
				// 真机（2026-11-11）：「巡历雪境，凝铸锋锐」与它的「…新手」变体页名称属性完全相同
				//   ⇒ 按名称取名会把两页混成一条（用户要求：保留并按**完整页面名**显示）。
				const pageTitle = String(title || "").trim();
				const name = pageTitle || (Array.isArray(nameArr) && nameArr[0] ? String(nameArr[0]) : "");
				const startTs = parseRaw(p["开始时间"]?.[0]);
				const endTs = parseRaw(p["结束时间"]?.[0]);
				if (startTs == null || endTs == null) continue;
				// 永久活动占位（9999 年）跳过
				if (endTs > 4102444800000) continue; // 2100-01-01
				if (startTs <= now && endTs >= now) {
					// 类型属性（如 剧情活动/常规活动/版本活动）→ 活动外显的类别优先级。
					// 注意 SMW 这里返回的是字符串数组（不是 {fulltext} 值对象），两种形态都兼容。
					// category/tags 批 1（2026-11-08）：`categoryList` = 源站那串类型的**数组原形**，只为了原样写进
					// `events[]` 的 `category`（首项）+ `tags`（其余项）；`category`（"/" 拼接）继续供 `eventTier` 用，
					// 一个字都没改 —— 档位判定因此仍是改造前的口径。
					const categoryArr = p["类型"] || [];
					const categoryList = categoryArr
						.map((x) => (typeof x === "string" ? x : String((x && (x.fulltext || x.value)) || "")))
						.filter(Boolean);
					const category = categoryList.join("/");
					covering.push({ name, category, categoryList, startTs, endTs });
				}
			}
			if (covering.length === 0) return null;
			// 悬停按结束时间升序；外显按类别优先（剧情活动/挑战类优先于常规/网页类）
			const ordered = sortEventItems(covering);
			const best = pickEventPrimary(ordered) || ordered[0];
			const win = fmtWindow(best.startTs, best.endTs, tz);
			const out = {
				banner: best.name,
				roles: "",
				bannerDates: win,
				bannerDatesRaw: win
			};
			// ⚠️ P5 清理（2026-11-08）：原来的 `!emit` 分支（`buildEventHover(ordered, 0, tz)` 手拼悬停、
			//    不出数组）已删除 —— 唯一调用方（原神 bwiki 活动）一直传 `emitArrays: true, id`。
			// ── P3：条目事实（当期每条活动一行）→ 悬停 + `events` 数组 ──────────────
			// 顺序 = `sortEventItems`（与改造前喂给 buildEventHover 的是同一份，逐行不会换位）。
			// ── category / tags 批 1（2026-11-08）：把 SMW「类型」写进条目 ─────────────────────
			// 源站给的是**数组**（实测有 `["版本活动","剧情活动"]` 这种多项）⇒ 首项当 `category`、其余进
			// `tags[]`（任务书的口径）。没有「类型」的那条 ⇒ 一个键都不写（不猜）。
			// ⚠️ `eventTier` 读的仍是上面那份 "/" 拼接的 `category`（在 `ordered` 上），所以**档位判定没变**；
			//    数组条目的 `category`/`tags` 只服务显示层 `sideViewOf` 里同一套 `eventTier` 判据。
			const facts = {};
			for (const x of ordered) {
				const f = {};
				if (x.categoryList[0]) f.category = x.categoryList[0];
				if (x.categoryList.length > 1) f.tags = x.categoryList.slice(1);
				if (f.category || f.tags) facts[x.name] = f;
			}
			const hoverItems = ordered.map((x) => ({ title: x.name, startTs: x.startTs, endTs: x.endTs, raw: "" }));
			const w = dataArrayWindowOf(win, now, tz);
			const main = {
				title: best.name,
				show: best.name,          // 活动侧没有只为显示的事项名（`eventShow`）= 活动名本身
				startTs: w.startTs,
				endTs: w.endTs,
				tz,
				raw: win,
				source: "primary"
			};
			const extras = dataArrayExtrasFromEntriesOf(hoverItems, main, now, { kind: "event", tz });
			return {
				...out,
				eventHover: hoverTextFromItems(hoverItems, "event", tz),
				events: dataArrayProducedListOf([main].concat(extras)
					.map((x) => dataArrayAttachFactsOf(x, facts))
					.map((x) => dataArrayProducedItemOf(x, "event")), opts.id + ":event"),
				eventHoverItems: hoverItems
			};
		}


		// 终末地（wiki.gg 经 host 代理）：抓取 Headhunting/Banners HTML → parseEndfieldCurrent
		// ⚠️ 2026-10-03 实测更正（原注释说"校验 Referer，非 wiki.gg 域名 403"，**是错的**）：
		//    wiki.gg 拦的是 **浏览器型 User-Agent**，不是 Referer。逐项实测（同一 URL）：
		//      无头 200 / 仅 Referer 200 / 仅 Accept 200 / Referer+Accept 200
		//      仅 UA=Chrome/126 **403** / 仅 UA=curl/8.0 200 / 仅 UA=dsh-gacha-calendar 200
		//    而宿主代理 `src/index.js` 对所有请求统一发**浏览器 UA**（它的注释写着
		//    "browser-like, to satisfy anti-scrape"）—— 于是这个备选源经代理必然 403。
		//    修法：本抓取器显式覆盖 UA 为中性值（代理的 `headers` 参数会覆盖默认 UA）。
		//    不给末端用户添麻烦，也不动全局 UA（别处可能正依赖浏览器 UA）。
		const ENDFIELD_WG_UA = "dsh-gacha-calendar";

		// 注意：这个地址是 MediaWiki 的 **api.php**，返回的是 JSON（`{"parse":{"text":"<html>"}}`）——
		// 必须取 parse.text 再解析。旧实现直接把原始 JSON 串喂给解析器，于是 id="Current" 在 JSON 里是
		// 转义形式（id=\"Current\"）永远匹配不到 → 该备选源长期"抓得到但解析不出"（这才是真根因）。
		async function fetchEndfieldWikiGg(proxyUrl, _signal, tz) {
			const json = await proxyFetchJson(proxyUrl, "https://endfield.wiki.gg/", { "User-Agent": ENDFIELD_WG_UA });
			const html = json?.parse?.text;
			if (typeof html !== "string") throw new Error("bad-json");
			return parseEndfieldCurrent(html, tz);
		}

		const ARKNIGHTS_OFFICIAL_LIST_URL = AK_OFFICIAL_BULLETIN + "?lang=zh-cn&code=arknights&page=1&pageSize=30";


		const ARKNIGHTS_PRTS_URL = "https://prts.wiki/api.php?action=parse&page=%E5%8D%A1%E6%B1%A0%E4%B8%80%E8%A7%88&prop=text&format=json&formatversion=2";


		// ── 条目 ──
		registerSource({
				id: "arknights",
				defaultHidden: false,
				tz: TZ_CN,
				// 2：档位改按池名判定（中坚优先）+ 外显与悬停共用同一份排序列表（v0.9.25 修）
				parserVersion: 2,
				name: "明日方舟",
				icon: "https://storage.moegirl.org.cn/moegirl/commons/4/41/ArknightsAppIcon.png!/fw/512",
				// 2026-12-01：卡池默认源 官方公告（网页 CMS）→ **PRTS 卡池一览**。
				// 原因：官方网页公告只覆盖限时/庆典寻访，常规轮换（常驻标准寻访 / 中坚寻访 / 卫戍寻访）
				// 只在游戏内公告栏，而游戏内公告详情是图片、拿不到干员与起止时间 ⇒ 官方源会长期空白，
				// 面板只能挂在已结束的旧池上。官方公告仍在备选里（已扩到游戏内公告的非限定池，只显示池名）。
				source: "PRTS 卡池一览",
				url: ARKNIGHTS_PRTS_URL,
				altSources: [
					{ label: "官方公告", url: ARKNIGHTS_OFFICIAL_LIST_URL, fetcher: "arknights-official" }
				],
				// 独立活动源（**默认**）：PRTS SemanticMediaWiki 查询（**一次** action=ask 拿全四列）。
				// 来源名逐字 = 「PRTS 活动解析」（用户 2026-11-07 定名：新的 SMW 才叫"解析"）。
				eventUrl: ARKNIGHTS_SMW_URL,
				eventSource: "PRTS \u6D3B\u52A8\u89E3\u6790",
				// 活动**备选**源：旧的活动一览 HTML 解析（用户定名「PRTS 活动一览」）。
				// ⚠️ 只在设置页「活动来源」手动切换时才会被调用；SMW 失败时**不会**自动回退到它。
				eventAltSources: [
					{ label: "PRTS \u6D3B\u52A8\u4E00\u89C8", url: ARKNIGHTS_EVENTS_LIST_URL, fetcher: "arknights-event-list" }
				]
		});

		registerSource({
				id: "endfield",
				defaultHidden: false,
				tz: TZ_CN,
				parserVersion: 2,
				name: "明日方舟：终末地",
				icon: "https://storage.moegirl.org.cn/moegirl/commons/f/f1/ArknightsEndfieldAppIcon.png!/fw/512",
				// 2026-11-26：卡池默认源 Canmoe → **FZ Wiki 卡池页**（Canmoe 排期库停在 11-05~11-25，
				//   页面自写「暂无卡池日历数据」，而 11-25 12:00 已开新池 ⇒ 面板卡池一直挂过期旧值）。
				source: "FZ Wiki",
				url: "https://fz.wiki/wiki/%E5%8D%A1%E6%B1%A0",
				// 卡池备选来源（设置页下拉可切换）：Canmoe / GachaTracker（英文，直连）/ wiki.gg（英文，经 host 代理）
				altSources: [
					{
						label: "Canmoe",
						url: "https://end.canmoe.com/zh-CN/banner-calendar",
						fetcher: "endfield-canmoe"
					},
					{
						label: "GachaTracker\uff08\u82F1\u6587\uff09",
						url: "https://gachatracker.app/games/endfield/banners/",
						fetcher: "endfield-gachatracker"
					},
					{
						label: "wiki.gg\uff08\u82F1\u6587\uff09",
						// wiki.gg 校验 Referer：抓取器内部经 host 代理（代理默认 Referer=目标 origin 满足要求）
						url: "https://endfield.wiki.gg/api.php?action=parse&page=Headhunting%2FBanners&prop=text&format=json&formatversion=2",
						fetcher: "endfield-wiki-gg"
					}
				],
				// 独立活动源：FZ Wiki（中文社区维护，经 host 代理抓 RSC 数据；当期并行活动选结束最晚）
				eventUrl: "https://fz.wiki/wiki/%E6%B4%BB%E5%8A%A8",
				eventSource: "FZ Wiki",
				// 活动备选来源：Game8（英文，经 host 代理）
				// ⚠️ 2026-10-05 起加可靠性后缀：game8.co 对本机出口返回 HTTP 202（2KB 机器人挑战页），
				//    实测浏览器与脚本一致 → 该源当前不可用（详见 30-game-cygames.js 里 uma-global 同款记录）。
				eventAltSources: [
					{ label: "Game8\uff08\u82F1\u6587 · \u4e0d\u53ef\u9760\uff09", url: "https://game8.co/games/Arknights-Endfield/archives/535443", fetcher: "endfield-game8" }
				]
		});

		// ── 抓取器登记 ──
		// 明日方舟卡池：**默认** = PRTS 卡池一览（结构化：池名 / 干员 / 起止时间）；
		// **备选** = 官方公告（网页 CMS 的限时寻访 + 游戏内公告栏的非限定池池名）。
		// ⚠️ `selectArknights` 的**第二参是 `now`**（不是 tz），而 mkMediaWiki 只会传 `(text, tz)` ——
		//    直接包进去会让 `now` 收到时区值，`startTs <= now` 恒为 false ⇒ 解析结果恒为 null
		//    （静默"未公布"，极难查）。所以这里必须**显式传 nowMs()**。
		GACHA_FETCHERS["arknights"] = (url, signal, tz) => mkMediaWiki((text) => selectArknights(text, nowMs(), tz))(url, signal, tz);
		GACHA_FETCHERS["arknights-official"] = (url, signal, tz) => fetchArknightsGacha(url, signal, tz);
					// 终末地默认（2026-11-26 起）：FZ Wiki 卡池页（中文、带精确 schedule）
GACHA_FETCHERS["endfield"] = (url, signal, tz) => fetchFzWikiEndfieldGacha(url, signal, tz);
					// 终末地备选：Canmoe / GachaTracker（英文，直连）/ wiki.gg（英文，经 host 代理）
GACHA_FETCHERS["endfield-canmoe"] = (url, signal, tz) => fetchCanmoeEndfield(url, signal, tz);
GACHA_FETCHERS["endfield-gachatracker"] = mkRaw(parseGachaTracker);
		GACHA_FETCHERS["endfield-wiki-gg"] = (url, signal, tz) => fetchEndfieldWikiGg(url, signal, tz);
					// 明日方舟：**默认** = PRTS SMW **单请求**（活动类型 / 活动开始 / 活动结束 / 兑换结束）
					// → 两阶段载荷。一次刷新只发 1 条请求；分页不追、空结果 ⇒ null、请求失败 ⇒ 抛错。
					// **备选** = `arknights-event-list`（PRTS 活动一览 HTML 解析 + 一次批量 wikitext），
					// 只有用户在设置页把「活动来源」切到 `PRTS 活动一览` 时才会被调用（无自动回退）。
EVENT_FETCHERS["arknights"] = {
				default: (url, signal, tz) => fetchArknightsEvents(url, signal, tz),
				"arknights-event-list": (url, signal, tz) => fetchArknightsEventList(url, signal, tz)
			};
					// 终末地：FZ Wiki（中文，经 host 代理、抓 RSC 数据；外显当期=结束最晚，悬停列出全部并行）
					// ⚠️ P3c（2026-11-07）：`parseFzWikiActivities` 现在直接返回**最终载荷**（`event` /
					//    `eventDates` / `eventDatesRaw` / `eventHover` + `events` 数组与条目事实），
					//    所以这里不再做 `banner → event` 的映射（那层映射就是"两套字符串"的接缝）。
EVENT_FETCHERS["endfield"] = {
				default: (url, signal, tz) => fetchFzWikiEndfield(url, signal, tz),
				// ⚠️ P3d（2026-11-07）：Game8 现在直接给**最终载荷**（`event` / `eventDates` / `events` 数组），
				//    这里不再做 `banner → event` 的映射。
				"endfield-game8": (url, signal, tz) => fetchGame8Endfield(url, signal, tz)
			};
