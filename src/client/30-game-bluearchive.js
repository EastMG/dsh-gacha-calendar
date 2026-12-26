// src/client/30-game-bluearchive.js —— 蔚蓝档案（国服 / 国际服 / 日服）
//
// ⚠️ 2026-10-03 重组（用户要求「28 款一视同仁」）：不再有「内置 11 款 / 另外 17 款」的文件分层，
//    每款/每组游戏一个**自包含**文件（条目 + 解析器 + 抓取器 + 登记）。
//    本次只挪位置，**符号名一个都没改** —— 所以导出表、注册表快照、所有用例都不受影响。
//
// ⚠️ 这些文件在 core 产物里位于 `createEngine` **内部**，每建一个引擎都会重跑一遍 →
//    对 `SOURCES` 的写操作**必须幂等**（统一走 `registerSource`，它按 id 找到就合并、否则追加）。


		// ── 解析器 / 抓取器 ──

		// 解析更新日誌正文的日程表 → 行数组 {category, name, range, dateRaw}
		function parseBaLogRows(content, nowYear) {
			const rows = [...content.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((m) => m[1]);
			const items = [];
			for (const row of rows) {
				const cells = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) => stripTags(m[1]));
				if (cells.length < 3) continue;
				const category = cells[1] || "";
				const name = cells[2] || "";
				if (!category || !name) continue;
				let range = parseBaZhRange(cells[0], nowYear);
				let relStart = false;
				let openEnded = false;
				if (!range && /維護(?:結束)?後|維護後/.test(cells[0])) {
					// 起点写"維護結束後"的日程行：先解析结束端，起点留待按本期维护结束时间补全（fetchBaGlobal）
					const parts = stripTags(cells[0]).split(/[~～]/).map((x) => x.trim());
					if (parts.length >= 2) {
						const b = parseZhTime(parts[parts.length - 1], nowYear);
						if (b) { range = { startTs: null, endTs: b.ts, startText: null, endText: b.text, raw: stripTags(cells[0]) }; relStart = true; }
					} else {
						// 只有「維護後」、官方未给结束端（如常駐化活動）：保留该行，结束端留空、时间按原文展示，不做推算
						range = { startTs: null, endTs: null, startText: null, endText: null, raw: stripTags(cells[0]) };
						relStart = true;
						openEnded = true;
					}
				}
				items.push({ category, name, range, dateRaw: cells[0], relStart, openEnded });
			}
			return items;
		}


		// 蔚蓝档案·国际服：nexon 官方「更新日誌」board(3352) → 当期卡池 + 当期活动
		// 一次请求拿到更新日誌正文，从日程表同时提取 特選招募（卡池）与 活動劇情/總力戰（活动）
		async function fetchBaGlobal(logListUrl, signal, tz, now = nowMs()) {
			const ref = "https://forum.nexon.com/bluearchiveTW/";
			const list = await proxyFetchJson(logListUrl, ref);
			const threads = Array.isArray(list?.threads) ? list.threads : [];
			// 每篇日志的维护日取标题日期（"8/18(二) 更新日誌"）；日期跨年按当前年推断
			// ⚠️ 这里是 `inferYear`（30-parsers.js；压平后见 25-parser-order.js）那条规则的**绝对值版本**：拿不到公告年、
			//    只拿得到 now，于是用"按今年解释后若落在 now 之后 45 天以外 → 必是去年"代替月份比较。
			//    之所以 45 天而非 6 个月：日志列表按时间倒序、且只取 `ts <= now` 的那篇，
			//    正常日期一定紧贴 now；超出一个半月的"未来日期"只可能是把去年的 12/31 解释成了今年。
			const LOG_DATE_ROLLBACK_DAYS = 45;
			const y = new Date(now).getFullYear();
			const threadDate = (t) => {
				const m = String(t.title || "").match(/(\d{1,2})\/(\d{1,2})\(/);
				if (!m) return null;
				let d = new Date(y, Number(m[1]) - 1, Number(m[2]), 0, 0);
				if (d.getTime() > now + LOG_DATE_ROLLBACK_DAYS * 864e5) d = new Date(y - 1, Number(m[1]) - 1, Number(m[2]), 0, 0);
				return d.getTime();
			};
			const dated = threads
				.map((t) => ({ t, ts: threadDate(t) }))
				.filter((x) => x.ts != null && /更新日誌/.test(String(x.t.title || "")))
				.sort((a, b) => b.ts - a.ts);
			// 窗口匹配：日志 i 覆盖 [其维护日, 下一篇(更早)日志维护日)；取"最新且不晚于 now"的一篇
			const pick = dated.find((x) => x.ts <= now);
			if (!pick?.t?.threadId) return null;
			const detail = await proxyFetchJson(`https://forum.nexon.com/api/v1/thread/${pick.t.threadId}?alias=bluearchiveTW&countryCode=KR`, ref);
			const content = typeof detail?.content === "string" ? detail.content : "";
			if (!content) return null;
			const nowYear = new Date(now).getFullYear();
			const rows = parseBaLogRows(content, nowYear);
			// 维护结束时刻：从正文维护段"日期…上午10點～下午2點"取结束钟点，
			// 用于把日程表里起点为"維護結束後"的行补成显式起点
			const logTxt = String(content).replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ");
			const mEnd = logTxt.match(/日期\s*[：:]\s*\d{1,2}月\d{1,2}日(?:[^。\n]{0,60}?)[～~-]\s*(上午|下午|中午|晚上)(\d{1,2})點(?:\s*(\d{1,2})分?)?/);
			let maintEndTs = null, maintEndText = "";
			const dayBase = new Date(pick.ts);
			if (mEnd) {
				let hh = Number(mEnd[2]);
				if ((mEnd[1] === "下午" || mEnd[1] === "晚上") && hh < 12) hh += 12;
				if (mEnd[1] === "中午" && hh < 12) hh += 12;
				const mi = mEnd[3] ? Number(mEnd[3]) : 0;
				maintEndTs = new Date(dayBase.getFullYear(), dayBase.getMonth(), dayBase.getDate(), hh, mi).getTime();
				maintEndText = `${String(dayBase.getMonth() + 1).padStart(2, "0")}-${String(dayBase.getDate()).padStart(2, "0")} ${String(hh).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
			}
			if (maintEndTs == null) { // 兜底：维护日 14:00
				maintEndTs = new Date(dayBase.getFullYear(), dayBase.getMonth(), dayBase.getDate(), 14, 0).getTime();
				maintEndText = `${String(dayBase.getMonth() + 1).padStart(2, "0")}-${String(dayBase.getDate()).padStart(2, "0")} 14:00`;
			}
			for (const r of rows) {
				if (r.relStart && r.range && r.range.startTs == null) {
					r.range.startTs = maintEndTs;
					r.range.startText = maintEndText;
					// 结束端缺失的行不改写 raw：保留日程原文，避免出现"09-08 14:00 ~"这种半个区间
					if (!r.openEnded) r.range.raw = `${maintEndText} ~ ${r.range.endText ?? ""}`.trim();
				}
			}
			// 当期卡池：特別特選招募 / 特選招募（时间覆盖 now）
			const bannerRow = rows.find((r) => /特選招募/.test(r.category) && r.range && coversNow(r.range, now));
			// 当期活动候选：活動劇情 > 迷你活動 > 總力戰/大決戰/制約解除決戰/綜合戰術考試；
			// 常駐化活動（名稱含「常駐」）优先级最低；只有起点、官方未给结束端的行同样纳入候选
			const activeRow = (r) => !!r.range && r.range.startTs != null && r.range.startTs <= now &&
				(r.openEnded || (r.range.endTs != null && r.range.endTs >= now));
			const evTier = (r) => {
				if (/活動劇情/.test(r.category)) return 1;
				if (/迷你活動/.test(r.category)) return 2;
				if (/總力戰|大決戰|制約解除決戰|綜合戰術考試/.test(r.category)) return 3;
				return 9;
			};
			const evCandidates = rows.filter((r) => evTier(r) < 9 && activeRow(r));
			// ③ 统一排序：结束时间升序（常驻/未给结束端的行 endTs 为空，自然排最后）；
			// 外显取排序第一条，悬停按同序逐行；长期/常驻玩法由 sortEventItems 一并剔除
			const evOrdered = sortEventItems(evCandidates.map((r) => ({
				name: r.name,
				category: r.category,
				startTs: r.openEnded ? null : r.range.startTs,
				endTs: r.openEnded ? null : r.range.endTs,
				raw: r.openEnded ? r.dateRaw : r.range.raw
			})));
			// 外显：类别优先（活動劇情/總力戰/大決戰 优先于 迷你活動/常駐类），同级内结束时间升序
			const eventRow = pickEventPrimary(evOrdered) || null;
			// ⚠️ 这里**故意**不传 tz（`fmtWindow(ts)` = 本机时区）：`eventRow.startTs/endTs` 是
			//    `parseBaLogRows` 用 `new Date(y, mo-1, …)`（本机墙钟）造出来的**合成时刻**，
			//    解析与渲染同一口径 ⇒ 文本在 UTC 与 +08 下都等于源站原文（roundtrip 稳定）。
			//    它真正的缺陷在**解析方向**（合成时刻的绝对值随机器变），属另一类问题；只把这里
			//    改成传 tz 而不改解析会立刻让文本在 UTC 机器上偏 8 小时 —— 所以本轮不动。
			const evDates = eventRow
				? (eventRow.startTs != null && eventRow.endTs != null ? fmtWindow(eventRow.startTs, eventRow.endTs) : (eventRow.raw || ""))
				: "";
			const data = {
				banner: "",
				roles: "",
				bannerDates: "",
				event: "",
				eventDates: ""
			};
			if (bannerRow) {
				data.banner = bannerRow.category; // 如「特別特選招募」「特選招募」
				data.roles = baRoleName(bannerRow.name); // 蔚蓝三服角色名：保留括号后缀 + 全角括号转半角
				data.bannerDates = bannerRow.range.raw;
			} else if (eventRow) {
				// 无卡池行时至少给出活动
				data.banner = eventRow.name;
				data.bannerDates = evDates;
			}
			// 卡池列悬停：日程表里同期所有招募行（特選招募/特別特選招募 等），每池"类别：成员"一行 + 时间
			// ── P3b：条目事实 → 悬停 + `gacha`/`events` 数组 ──────────────────────
			const recRows = rows.filter((r) => /招募/.test(r.category) && r.range && coversNowBounded(r.range, now));
			const poolItems = poolHoverKept(recRows.map((r) => ({
				name: r.category,
				label: `${r.category}\uFF1A${baRoleName(r.name)}`,
				startTs: r.range.startTs,
				endTs: r.range.endTs,
				raw: r.range.raw
			}))).map((p) => ({ title: p.label || p.name, label: p.label || p.name, startTs: p.startTs, endTs: p.endTs, raw: p.raw }));
			const poolHover = hoverTextFromItems(poolItems, "gacha", tz);
			const eventItems = evOrdered.map((x) => ({ title: x.name, startTs: x.startTs, endTs: x.endTs, raw: x.raw }));
			if (poolHover) data.bannerHover = poolHover;
			if (eventRow) {
				data.event = eventRow.name; // 活动名（去掉"活動劇情："类类别前缀，精简展示）
				data.eventDates = evDates;
				if (eventRow.openEnded) data.eventDatesRaw = eventRow.dateRaw;
			}
			const eventHover2 = hoverTextFromItems(eventItems, "event", tz);
			if (eventHover2) data.eventHover = eventHover2;
			// 数组收口（主条来自上面已定稿的字符串字段；并列条 = 同一份条目事实）
			data.gacha = dataArrayProducedGachaOf(data, poolItems, { tz }, now);
			data.gachaHoverItems = poolItems;
			if (data.event) {
				data.events = dataArrayProducedEventsOf(data, eventItems, { tz }, now);
				data.eventHoverItems = eventItems;
			}
			if (!data.banner || !data.bannerDates) return null;
			return data;
		}


		// ---- 蔚蓝档案·日服 官方公告（api-web.bluearchive.jp）----
		// 「ピックアップ募集紹介」条目结构（同一公告内多池、逐池给出）：
		//   ▼ピックアップ対象
		//   ピックアップ名： 「そして夏は爆破で終わる！」
		//   ピックアップ生徒：★3「カスミ(水着)」
		//   ▼実施期間 2026年9月9日(水) メンテナンス後 ~ 2026年9月23日(水・祝) 10:59
		// 时间按 JST(+09:00) 解析（展示时转本地）；起点写「メンテナンス後」时取同期维护公告
		// 「▼実施時間 … ～ … 17:00前後」的结束时刻。活动取同期「イベント」条目的開催期間。
		function parseBaJpNews(json, now = nowMs(), tz) {
			const rows = Array.isArray(json?.data?.rows) ? json.data.rows : [];
			const clean = (s) => String(s || "")
				.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, " ")
				.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
				.replace(/\s+/g, " ").trim();
			// JST 时间戳（JST = UTC+9）
			const jstTs = (y, mo, d, h, mi) => Date.UTC(y, mo - 1, d, h - 9, mi);
			const jpDate = (s) => {
				const m = String(s).match(/(\d{4})年(\d{1,2})月(\d{1,2})日[^0-9]{0,8}(\d{1,2}):(\d{2})/);
				return m ? jstTs(+m[1], +m[2], +m[3], +m[4], +m[5]) : null;
			};
			const afterMaint = (s) => /メンテナンス後/.test(String(s));
			// 维护结束时刻（"メンテナンス後"的起点）。
			// ⚠️ 2026-11-10 修：原来只有一个**全局**值（最新一篇维护公告的结束端）。它只对"最新那期募集"
			//    成立：最新募集还没开始（11-11 17:00 才开）而要回退看上一期募集（10-28 ~ 11-11 10:59）时，
			//    起点会被错锚到 11-11 17:00（晚于终点）⇒ 上一期永远判不出在期。现在按行记，回退时取
			//    "这一行往上最近一条维护公告"的结束端（704 的上一期维护 = 705：10-28 11:00-19:00）。
			const maintEnds = rows.map((it) => {
				const m = clean(it.content).match(/実施時間\s*([^~～]{4,48})[~～]\s*([^前]{4,48})/);
				return m ? jpDate(m[2]) : null;
			});
			let maintEnd = null;
			for (const e of maintEnds) if (e != null) { maintEnd = e; break; }
			const maintEndFor = (i) => {
				for (let k = i; k >= 0; k--) if (maintEnds[k] != null) return maintEnds[k];
				return null;
			};
			// 当期卡池：从最新一篇「ピックアップ募集」往下扫，取**第一篇里有覆盖 now 的池**。
			// ⚠️ 2026-11-10 修：原来取到第一篇就 break ⇒ 最新一期还没开始（11-11 17:00）时直接返回 null，
			//    而上一期（10-28 ~ 11-11 10:59）仍在期。现在扫到"有覆盖 now 的池"为止；一期都不覆盖才 null。
			let pools = null;
			for (let i = 0; i < rows.length; i++) {
				const it = rows[i];
				const text = clean(it.content);
				if (!/ピックアップ募集/.test(text) || !/ピックアップ名/.test(text)) continue;
				const found = [...text.matchAll(/ピックアップ名：\s*「([^」]+)」\s*ピックアップ生徒：\s*(?:★\d)?「([^」]+)」/g)]
					.map((m) => ({ name: m[1], student: m[2] }));
				if (found.length === 0) continue;
				const anchor = maintEndFor(i);   // 这一期募集对应的那次维护（不是"最新那次"）
				const windows = [...text.matchAll(/実施期間\s*([^~～]{4,64})[~～]\s*([^▼]{4,48})/g)].map((m) => {
					const a = m[1].trim(), b = m[2].trim();
					const startTs = afterMaint(a) ? anchor : jpDate(a);
					const endTs = jpDate(b);
					return { startTs: startTs ?? null, endTs: endTs ?? null, raw: `${afterMaint(a) ? "メンテナンス後" : a} ~ ${b}` };
				});
				const fallback = windows[0] || { startTs: null, endTs: null, raw: "" };
				const cand = found.map((f, k) => Object.assign({ name: f.name, student: f.student }, windows[k] || fallback));
				if (!cand.some((p) => coversNow(p, now))) continue;   // 这一期还没开 / 已结束 ⇒ 回退看上一条募集
				pools = cand;
				break;
			}
			if (!pools) return null;
			// 只保留覆盖当前时刻的池（起点缺省时按"结束在未来"宽松判定）
			const cur = pools.filter((p) => coversNow(p, now));
			if (cur.length === 0) return null;
			// 展示用的档期必须取"被选中的那个池"自己的窗口（cur[0]）—— 旧实现固定取 windows[0]，
			// 一旦当期命中的不是第一个池，就会显示"B 池名字 + A 池时间"，倒计时按错档期跑。
			const win0 = cur[0];
			const dates = win0.startTs != null && win0.endTs != null ? fmtWindow(win0.startTs, win0.endTs, tz) : (win0.raw || "");
			const data = {
				banner: cur[0].name,
				roles: [...new Set(cur.map((p) => p.student))].join("、"),
				bannerDates: dates,
				bannerDatesRaw: win0.raw || dates,
				startTs: cur[0].startTs,
				endTs: cur[0].endTs
			};
			// 卡池列悬停：每池「池名：生徒」一行 + 时间（同窗口合并，结束时间升序）
			// ── P3c（2026-11-07）：条目事实 → 悬停 + `gacha` / `events` 数组 ──────────────
			// 与 ba-cn 同一套三段式：先有**条目事实**（每口当期池一条），悬停文本由这份事实
			// 反生成（`poolHoverKept` 先做与 `buildPoolHover` 同一份去重/排序），数组再由
			// `dataArrayProduced*` 收口 —— 悬停与数组因此不可能各说各话。
			const poolItems = poolHoverKept(cur.map((p) => ({
				name: p.name,
				label: `${p.name}\uFF1A${p.student}`,
				startTs: p.startTs,
				endTs: p.endTs,
				raw: p.raw
			}))).map((p) => ({ title: p.label || p.name, label: p.label || p.name, startTs: p.startTs, endTs: p.endTs, raw: p.raw }));
			const hover = hoverTextFromItems(poolItems, "gacha", tz);
			if (hover) data.bannerHover = hover;
			// 活动：同期「イベント」条目的開催期間
			let evWin = null;      // P3c：活动那一行的窗口（条目事实要它；与 eventDates 同一对 ts）
			for (const it of rows) {
				const sum = clean(it.summary);
				const text = clean(it.content);
				const m = (sum || text).match(/【(復刻)?イベント】「([^」]+)」/);
				if (!m) continue;
				const pr = text.match(/開催期間\s*([^~～]{4,64})[~～]\s*([^▼]{4,48})/);
				if (!pr) continue;
				const a = pr[1].trim(), b = pr[2].trim();
				const startTs = afterMaint(a) ? maintEnd : jpDate(a);
				const endTs = jpDate(b);
				if (startTs == null || endTs == null || startTs > now || endTs < now) continue;
				data.event = m[1] ? `${m[2]}（復刻）` : m[2];
				// 文本按**源站墙钟**渲染（日服源 = JST；startTs/endTs 已由 jstTs 换算成正确绝对时刻）。
				data.eventDates = fmtWindow(startTs, endTs, tz);
				data.eventDatesRaw = `${afterMaint(a) ? "メンテナンス後" : a} ~ ${b}`;
				evWin = { startTs, endTs };
				break;
			}
			// 数组收口（主条来自上面已定稿的字符串字段；并列条 = 同一份条目事实）
			data.gacha = dataArrayProducedGachaOf(data, poolItems, { tz }, now);
			data.gachaHoverItems = poolItems;
			if (data.event) {
				const eventItems = [{ title: data.event, startTs: evWin ? evWin.startTs : null, endTs: evWin ? evWin.endTs : null, raw: data.eventDatesRaw }];
				data.events = dataArrayProducedEventsOf(data, eventItems, { tz }, now);
				data.eventHoverItems = eventItems;
			}
			return data;
		}


		// 日服卡池默认抓取器：**只**读官网新闻接口（api-web.bluearchive.jp，经 host 代理）。
		//
		// ⚠️ 2026-11-07（用户要求，与全站 28 款游戏同一口径）：**摘掉自动兜底** ——
		//    官网接口失败 / 结构异常 ⇒ 抛错；结构正常但没有当期「ピックアップ募集」⇒ 返回 null。
		//    **绝不再**转身去抓 GameKee：要看 GameKee 口径请在设置里把卡池来源切到
		//    「GameKee 当期卡池」备选源（走 GACHA_FETCHERS["ba-jp-gamekee"]，只有池名+档期、无角色名）。
		//    只返回卡池字段：活动字段由活动源单独负责（卡池/活动解耦，避免活动源失败时静默混入官方活动）
		async function fetchBaJpGacha(url, signal, tz, now = nowMs()) {
			const json = await proxyFetchJson(url, "https://bluearchive.jp/");
			// 结构变了必须抛错（不是"未公布"），否则接口改版会长期伪装成「新卡池未公布」
			if (!Array.isArray(json?.data?.rows)) throw new Error("ba-jp-news-no-section");
			const d = parseBaJpNews(json, now, tz);
			if (!d) return null;
			delete d.event;
			delete d.eventDates;
			delete d.eventDatesRaw;
			// P3c：活动侧的三件（数组 + 条目事实）也跟着删掉 —— 卡池源只负责卡池，否则会把活动
			// 数组经 `mergeEntryRecord` 塞进活动列（两侧解耦，见上面那段注释）。
			delete d.events;
			delete d.eventHoverItems;
			return d;
		}


		// 日服活动抓取器（2026-11-26 起为**默认**活动源）：同一个官方接口的「イベント」条目（只取 event 字段）
		// 官方原文形如 `▼開催期間 2026年11月25日(水) メンテナンス後 ~ 2026年12月9日(水) 10:59`
		// ⇒ 活动名 `踊らされし芸術～象牙の塔と招かれざる客～`、档期 11-25 19:00 ~ 12-09 10:59（JST）。
		async function fetchBaJpOfficialEvent(url, signal, tz, now = nowMs()) {
			const json = await proxyFetchJson(url, "https://bluearchive.jp/");
			const d = parseBaJpNews(json, now, tz);
			if (!d || !d.event) return null;
			// P3c：活动数组 / 条目事实直接沿用 `parseBaJpNews` 那一份（主条由下面这串字符串字段重算，
			// 与 `dataArrayEventMainOf` 同一句 ⇒ 与改造前的合成结果逐条相同）。
			return {
				event: d.event,
				eventDates: d.eventDates || "",
				eventDatesRaw: d.eventDatesRaw || d.eventDates || "",
				...(d.events ? { events: d.events, eventHoverItems: d.eventHoverItems } : {})
			};
		}


		// ---- GameKee「往期卡池一览」→ 国际服卡池的**唯一来源**（2026-10-21 收敛，用户纠正：替换，不是叠加）----
		//
		// 两轮迭代的结论（别再走回头路）：
		//   ① 2026-10-21 把 ba-global 默认源换成 GameKee，池名/档期来自目录页 `/ba/huodong/15` 里
		//      「国际服当期卡池评测」条目的**标题**（`…：岚过天晴【10/13~10/27】`），`roles` 恒为空；
		//   ② 同一天为补角色名，又串了 detail + CDN（`api-cdn` ≈1MB）→ 整条抓取器 **5 次**请求
		//      （目录树 + 卡池标题 + 活动标题 + detail + CDN）。用户明确否掉：「太臃肿，如果那个内容合适就直接换掉」；
		//   ③ 本次：卡池侧**只**走 609133 这一条链（detail + CDN = **2 次**请求），目录页那次标题请求与
		//      「补名」的叠加逻辑一并删除；活动侧不动（仍走目录树 + 「国际服当期活动」标题）。
		//
		// 609133 是什么：`https://www.gamekee.com/ba/609133.html`（detail 标题「国际服往期卡池一览」）。
		//   页面 HTML 是**纯 SPA 壳**（3.4KB，"<div id=app>"，全文没有池名/角色名/招募时间）→ 从 HTML 抓不可行；
		//   正文在 `content_cdn` 的 JSON 里（编辑器 block 数组），「当期卡池」分节就是一张表：
		//     paragraph「当期卡池」 → table(表头 卡池图标|PU学生|卡池时间) → table(数据行)
		//     数据行 ["…图标…", "旬( 泳装)", "10月13日～10月27日"] / ["…", "妃姬(泳装)", ""]（合并单元格 → 时间留空）
		//   ⚠️ 表里**没有「池名」列**，页面标题也只是「国际服往期卡池一览」（2026-10-21 实测，别再假设有池名）——
		//      所以 `banner` 不再是「岚过天晴」那类真实池名，改用国际服卡池的**类型标签**（见 GK_BA_POOL_BANNER）。
		//      面板外显本来就是 roles（83-panel-shell.js: `gachaVisible = g.roles ? cleanRoleNames(...) : g.banner`），
		//      banner 只在悬停/标题里作 `banner：roles` 的前缀 → 现状仍是「招募类型＋角色名」，与改造前的口径一致。
		//
		// 交叉验证（2026-10-21，本机真实网络）：Nexon 官方更新日誌（`ba-global-nexon` 备选源）同一时刻给出
		//   `特選招募 / 妃姬(泳裝)、旬(泳裝) / 10-13 00:00 ~ 10-27 09:59` —— 与本表 **10月13日～10月27日 +
		//   旬/妃姬** 完全一致（仅简繁差异：GameKee 简体「泳装」，与本站其余文本一致，故采用 GameKee 写法）。
		//
		// 成本（2026-10-21 实测）：卡池侧 **2 次** / 1,019,699 B（≈996KB）/ 196ms；整条抓取器 **4 次** /
		//   1,851,766 B（≈1808KB）/ 459ms（改前 5 次 / 1,858,165 B / 967ms）。
		//   为什么不能省掉 detail：CDN URL 带 `?v=<更新时间戳>`，只有从 detail 拿到的那个才是**当期版本**；
		//   去掉 `?v` 可能命中 CDN 旧缓存 → 表里的档期不覆盖 now → 会被下面的校验判掉（宁缺勿错，但也等于白抓）。
		//   为什么不是"每池一次详情"：这里只有**一次**固定开销，与池数无关。
		const GK_BA_POOL_CONTENT_ID = 609133;   // 「国际服往期卡池一览」词条（固定 id；不再从目录树里找）
		// 609133 无「池名」列 → 用国际服卡池的**类型标签**（与旧 `ba-global-nexon` 源的 banner 同口径：
		// 那边取日程表里的「特選招募 / 特別特選招募」）。写成简体，与本站其余 GameKee 文本一致。
		const GK_BA_POOL_BANNER = "特选招募";

		// 只有日期（没有钟点）的窗口 ⇒ **仓库通用约定「起 00:00 / 止 23:59」**：
		// 终点 = 当日 00:00 + 23h59m（= 23:59 墙钟；`fmtWindow` 渲染出来正好是 `23:59`）。
		// 同口径见 p5x / 战双 / 星塔（`coversNow` 用同一对 ts，不再另存一个"显示用"端点）。
		const GK_BA_DAY_LAST_MS = 23 * 3600e3 + 59 * 60e3;

		// block（编辑器节点树）→ 纯文本
		function gkBlockText(node) {
			let s = "";
			const walk = (n) => {
				if (typeof n === "string") { s += n; return; }
				if (Array.isArray(n)) { for (const x of n) walk(x); return; }
				if (n && typeof n === "object") {
					if (typeof n.text === "string") s += n.text;
					if (n.children) walk(n.children);
				}
			};
			walk(node);
			return s.replace(/\u00a0/g, " ").replace(/[ \t\r\n]+/g, " ").trim();
		}

		// 表格里的"无年份"档期 → 窗口：`10月13日～10月27日` / `10/13~10/27` / `2026/10/13 ~ 2026/10/27 12:00`
		// 与 `parseGkRange` 同口径（本机时区墙钟），另加跨年与可选钟点。
		//   · 只写日期、没写钟点 ⇒ **仓库通用约定「起 00:00 / 止 23:59」**（同 p5x / 战双 / 星塔）：
		//     `startTs` = 当日 00:00，`endTs` = 当日 23:59。**判断与显示用同一对 ts** ——
		//     旧实现判断用 23:59:59.999、显示另取 `endDayTs`（结束日 00:00），于是 2026-11-26 活网
		//     审计看到「11-24 00:00 ~ 12-08 00:00」（终点比真实止期早一整天），已纠正。
		//   · `raw` = 源站表格那一格**日期原文**（`11月24日 ～ 12月8日`），给 `bannerDatesRaw` 用。
		function gkBaTableWindow(raw, nowYear) {
			const s = String(raw || "").replace(/[（(][^）)]*[）)]/g, " ").trim();
			if (!s) return null;
			const parts = s.split(/[~～〜]|—|–|－|\s-\s|至|到/).map((x) => x.trim()).filter(Boolean);
			if (parts.length < 2) return null;
			const side = (p, year) => {
				const md = p.match(/(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?/);
				if (!md) return null;
				const hm = p.match(/(\d{1,2})[:：](\d{2})/);
				const mo = Number(md[1]), d = Number(md[2]);
				if (!(mo >= 1 && mo <= 12) || !(d >= 1 && d <= 31)) return null;
				const dayTs = new Date(year, mo - 1, d, 0, 0).getTime();
				if (!hm) return { dayTs, ts: dayTs };
				const h = Number(hm[1]), mi = Number(hm[2]);
				if (!(h <= 23) || !(mi <= 59)) return null;
				return { dayTs, ts: new Date(year, mo - 1, d, h, mi).getTime() };
			};
			const am = (parts[0].match(/(\d{1,2})\s*[\/月]/) || [])[1];
			const bm = (parts[1].match(/(\d{1,2})\s*[\/月]/) || [])[1];
			const a = side(parts[0], nowYear);
			const b = side(parts[1], am != null && bm != null && endsNextYear(Number(am), null, Number(bm), null) ? nowYear + 1 : nowYear);
			if (!a || !b || b.ts <= a.ts) return null;
			return {
				startTs: a.ts,
				endTs: b.ts === b.dayTs ? b.dayTs + GK_BA_DAY_LAST_MS : b.ts,
				raw: String(raw || "").replace(/\u00a0/g, " ").trim()
			};
		}

		// 「当期卡池」表格 → 按档期分组的角色名（[{win, roles}]）；表结构不认识 → null
		function gkBaPoolGroups(blocks, nowYear) {
			if (!Array.isArray(blocks)) return null;
			let start = -1;
			for (let i = 0; i < blocks.length; i++) {
				if (blocks[i]?.type !== "paragraph") continue;
				if (/当期卡池/.test(gkBlockText(blocks[i]))) { start = i; break; }
			}
			if (start < 0) return null;
			const groups = [];
			let header = null;          // {role, time} 列下标：表头可能在**另一张** table 里（实测如此），故跨表保留
			const pushRoles = (g, cell) => {
				for (const part of String(cell || "").split(/[、,，\/\n]/)) {
					const n = gkBaRoleName(part);
					if (n && !/^卡池(图标|名)?$|^PU学生$|^时间$|^日期$/.test(n)) g.roles.push(n);
				}
			};
			for (let i = start + 1; i < blocks.length; i++) {
				const b = blocks[i];
				if (b?.type === "paragraph") {
					// 下一个分节（「历史卡池」等）→ 当期段结束
					if (/历史卡池|往期卡池|往期/.test(gkBlockText(b))) break;
					continue;
				}
				if (b?.type !== "table") continue;
				for (const row of (b.children || [])) {
					if (row?.type !== "table-row") continue;
					const cells = (row.children || []).filter((c) => c?.type === "table-cell").map((c) => gkBlockText(c));
					if (cells.length === 0) continue;
					// 表头行：带「PU学生/角色/卡池名」+「时间/日期」
					if (cells.some((c) => /PU学生|角色|卡池名/.test(c)) && cells.some((c) => /时间|日期/.test(c))) {
						header = {
							role: cells.findIndex((c) => /PU学生|角色/.test(c)),
							time: cells.findIndex((c) => /时间|日期/.test(c))
						};
						continue;
					}
					// 数据行
					let roleCell = header && header.role >= 0 ? (cells[header.role] || "") : "";
					let timeCell = header && header.time >= 0 ? (cells[header.time] || "") : "";
					if (!header) {   // 没有表头 → 启发式：含档期的是时间列，另一个非空且不像档期的是角色列
						const ti = cells.findIndex((c) => gkBaTableWindow(c, nowYear));
						timeCell = ti >= 0 ? cells[ti] : "";
						roleCell = cells.find((c, k) => k !== ti && c && !gkBaTableWindow(c, nowYear)) || "";
					}
					const win = gkBaTableWindow(timeCell, nowYear);
					if (win) groups.push({ win, roles: [] });
					const g = groups[groups.length - 1];
					if (g && roleCell) pushRoles(g, roleCell);
				}
			}
			return groups;
		}

		// 角色名清洗：去「」、去 `★3` 前缀、括号内空格归一（"旬( 泳装)" → "旬(泳装)"），
		// 最后交给 baRoleName（全角括号 → 半角），与国服/日服两侧的展示口径一致。
		function gkBaRoleName(s) {
			return baRoleName(String(s || "")
				.replace(/[「」]/g, "")
				.replace(/^\s*★\s*\d+\s*/, "")
				.replace(/\s+/g, " ")
				.replace(/\s*[（(]\s*/g, "(")
				.replace(/\s*[）)]\s*/g, ")")
				.trim());
		}

		// 从「当期卡池」表里选**当期那一组**。宁缺勿错（沿用上一轮的策略，但**顺序**按"单一来源"调整）：
		//   ② 恰好一组覆盖 now → 采信（表自己标出的当期，最高置信度）
		//   ① 没有任何组覆盖 now 时，才退回"与标题档期**同月同日**"（titleWindow）
		//   · 多组同时覆盖 now / 一组都对不上 → null（不猜，也不拿过期档期凑）
		//   · 一个角色都没解析出来 → null
		//
		// ⚠️ 为什么把 ② 提到 ① 前面（与上一轮不同）：上一轮的 titleWindow 是**卡池标题**（与表是同一期的
		//   两处独立填写，① 优先等于交叉验证）；现在线上**不再请求卡池标题**，titleWindow 只能来自同一条
		//   目录树里的**活动标题**（`蔚蓝档案国际服 …活动攻略整理【10/13~10/27】`）。活动标题与卡池档期通常
		//   一致、但可能**滞后一期**：若仍让 ① 优先，活动标题滞后时会把**上一期**的角色当成当期（真实错误）；
		//   而 ② 只依赖表自身，滞后也不会配错。所以 ① 降级为兜底。
		function gkBaCurrentPool(blocks, now, nowYear, titleWindow) {
			const groups = gkBaPoolGroups(blocks, nowYear);
			// 表结构不认识（整段「当期卡池」都找不到）→ 抛：按"内容接口失败"处理，绝不产出半成品
			if (!groups) throw new Error("GameKee 内容接口失败（当期卡池表：找不到「当期卡池」段，结构可能变了）");
			const withRoles = groups.filter((g) => g.win && g.roles.length);
			if (!withRoles.length) return null;
			const pick = (g) => ({ win: g.win, roles: [...new Set(g.roles)].join("、") });
			const cov = withRoles.filter((g) => coversNowBounded(g.win, now));
			if (cov.length === 1) return pick(cov[0]);
			if (cov.length > 1) return null;   // 多组同时覆盖 → 宁缺勿错
			if (titleWindow && titleWindow.startTs != null && titleWindow.endTs != null) {
				const md = (ts) => { const d = new Date(ts); return `${d.getMonth() + 1}/${d.getDate()}`; };
				const hit = withRoles.find((g) => md(g.win.startTs) === md(titleWindow.startTs) && md(g.win.endTs) === md(titleWindow.endTs));
				if (hit) return pick(hit);
			}
			return null;
		}

		// 609133 这条链（detail + CDN）→ { win, roles } | null；**任何一步失败/结构变化都抛错**，
		// 不返回"只有池名"之类的半成品（用户 2026-10-21 明确要求：单一来源就该单一失败）。
		//
		// ⚠️ CDN 的 Referer 必须是**纯 origin**（`https://www.gamekee.com/`）：
		//   api-cdn.gamekee.com 的 WAF 对"带路径的 Referer"和"无 Referer"一律 **567**（实测矩阵，2026-10-21）：
		//     origin + accept json → 200 / origin + accept *\/* → 200
		//     path  (/ba/huodong/15) → 567 / 页面地址 (/ba/609133.html) → 567 / 无 Referer → 567
		//   而 `/v1/content/detail/<id>` 用页面 Referer 是正常的 —— 两个域的反爬口径**不一样**，
		//   所以 CDN 这一跳单独传 origin。踩过的坑：传页面地址时整条链静默失效，不报错、不留痕。
		const GK_BA_CDN_REF = "https://www.gamekee.com/";

		// 失败文案统一前缀 `GameKee 内容接口失败（<环节>）`：normErr 会原样透出（见 60-helpers.js），
		// 面板/自检上能一眼看出"是 GameKee 的内容接口挂了"，而不是笼统的"抓取异常"或"未公布"。
		function gkBaPoolFail(where, cause) {
			if (cause && cause.name === "AbortError") return cause;   // 超时/中断语义原样上抛
			const why = cause ? String((cause && cause.message) || cause) : "";
			return new Error(`GameKee 内容接口失败（${where}${why ? "：" + why : ""}）`);
		}

		async function fetchGkBaCurrentPool(ref, headers, now, nowYear, titleWindow) {
			let det;
			try {
				det = await proxyFetchJson(`https://www.gamekee.com/v1/content/detail/${GK_BA_POOL_CONTENT_ID}`, ref, headers);
			} catch (e) {
				throw gkBaPoolFail("detail 609133", e);
			}
			const cdn = String(det?.data?.content_cdn || "");
			if (!cdn) throw gkBaPoolFail("detail 609133：content_cdn 缺失");
			let json;
			try {
				json = await proxyFetchJson(cdn.startsWith("//") ? "https:" + cdn : cdn, GK_BA_CDN_REF, headers);
			} catch (e) {
				throw gkBaPoolFail("content CDN", e);
			}
			let blocks = null;
			try { blocks = JSON.parse(String(json?.content || "")); } catch { blocks = null; }
			if (!Array.isArray(blocks)) throw gkBaPoolFail("content CDN：content 不是 block 数组");
			return gkBaCurrentPool(blocks, now, nowYear, titleWindow);
		}


		// GameKee：按服务器拉当期卡池+活动（标题含排期）
		// serverKey: "jp"|"global"；返回 {banner, roles, bannerDates, event, eventDates}
		//   · jp    ：池名/档期 = 目录树里「日服当期卡池评测」的**标题**（现状不变，无角色名）
		//   · global：卡池 = 609133 **单源**（detail + CDN 两次请求，池名类型/角色名/起止都从那里来）；
		//             活动 = 目录树里「国际服当期活动」的标题（现状不变）
		// 请求数：jp 3 次（目录树 + 卡池标题 + 活动标题）；global 4 次（目录树 + 活动标题 + detail + CDN）。
		async function fetchGameKeeBa(serverKey, now = nowMs()) {
			const ref = "https://www.gamekee.com/ba/huodong/15";
			const headers = { "game-alias": "ba" };
			// 1. 目录树 → 找"当期活动 | 当期卡池"子条目（活动侧与日服卡池侧都要用）
			const tree = await proxyFetchJson("https://www.gamekee.com/v1/wiki/entry?id=15", ref, headers);
			const list = tree?.data?.entry_list || [];
			let currentCategory = null;
			const find = (nodes) => {
				for (const n of nodes || []) {
					// 名称可能含隐藏字符，用 includes 匹配
					if (String(n.name || "").includes("\u5F53\u671F\u6D3B\u52A8") && String(n.name || "").includes("\u5361\u6C60")) { currentCategory = n; return; }
					if (n.child) find(n.child);
				}
			};
			find(list);
			if (!currentCategory?.child) return null;
			const child = currentCategory.child;
			// 找该服条目：日服(jp) 活动/卡池；国际服(global) 活动
			//
			// ⚠️ 2026-10-21 修：目录树里的名字是「国际服**当期**活动」/「国际服当期卡池评测」，
			//    原来写 `includes(kw + "活动")`（= "国际服活动"）**永远匹配不到** → 活动名恒为空
			//    （实测：直接调 GameKee 抓取器返回 {banner:"岚过天晴", event:""}）。
			//    改成「含服别 + 含活动/卡池」两段匹配，对新旧命名都稳。
			const isJp = serverKey === "jp";
			const kw = isJp ? "日服" : "国际服";
			const nameOf = (c) => String(c.name || "");
			// 活动条目：国际服目录树里这一条 2026-11-10 起叫「国际服当期**攻略**」（content 728357），
			// 旧匹配 `includes("活动")` 永不命中 ⇒ 活动名恒空。国际服放宽成 活动|攻略；日服那条保持原逻辑。
			const eventEntry = isJp
				? child.find((c) => nameOf(c).includes(kw) && nameOf(c).includes("活动"))
				: child.find((c) => nameOf(c).includes(kw) && /活动|攻略/.test(nameOf(c)));
			// international 的卡池**不再**读这个条目（池名已改由 609133 提供），只有日服还在用它
			const bannerEntry = isJp ? child.find((c) => nameOf(c).includes(kw) && nameOf(c).includes("卡池")) : null;
			// 2. 拉标题（含排期）
			const getTitle = async (entry) => {
				if (!entry?.content_id) return null;
				const d = await proxyFetchJson(`https://www.gamekee.com/v1/content/detail/${entry.content_id}`, ref, headers);
				return typeof d?.data?.title === "string" ? d.data.title : "";
			};
			const nowYear = new Date(now).getFullYear();   // 走注入时钟（core 不得直接读宿主时钟）
			const data = { banner: "", roles: "", bannerDates: "", event: "", eventDates: "" };
			// P3c（2026-11-07）：两侧各一条的**条目事实** → 悬停 + 数组。这里先攒事实，最后统一收口。
			//   · `bannerWin`：日服 = 标题里那个区间（`parseGkRange`）；国际服 = 609133 表里那一组
			//   · `tz`：**必须显式给** —— `fetchGameKeeBa` 的签名里没有 tz（注册表不传参），
			//     而数组条目的 `tz` 字段要与记录的 `meta.tz` 一致（ba-global = UTC / ba-jp = Asia/Tokyo）。
			//   · 两侧都只有**一条**（GameKee 只给当期那一个标题 / 那一组表行）⇒ 生成器对 <2 条给空串，
			//     `bannerHover` / `eventHover` 与改造前一样**不会被写**。
			let bannerWin = null;
			const tz = isJp ? TZ_JP : TZ_UTC;
			const emitGameKeeArrays = (d) => {
				if (d.banner && bannerWin) {
					const gItems = [{ title: d.banner, startTs: bannerWin.startTs, endTs: bannerWin.endTs, raw: d.bannerDatesRaw || d.bannerDates }];
					const gHover = hoverTextFromItems(gItems, "gacha", tz);
					if (gHover) d.bannerHover = gHover;
					d.gacha = dataArrayProducedGachaOf(d, gItems, { tz: tz }, now);
					d.gachaHoverItems = gItems;
				} else {
					d.gacha = [];      // 这一侧没数据 ⇒ 固定形状的空数组（与合成路径同一个下限）
				}
				if (d.event && eventWindow) {
					const eItems = [{ title: d.event, startTs: eventWindow.startTs, endTs: eventWindow.endTs, raw: d.eventDatesRaw || d.eventDates }];
					const eHover = hoverTextFromItems(eItems, "event", tz);
					if (eHover) d.eventHover = eHover;
					d.events = dataArrayProducedEventsOf(d, eItems, { tz: tz }, now);
					d.eventHoverItems = eItems;
				} else {
					d.events = [];
				}
				return d;
			};
			// 3. 日服卡池侧：标题就是池名+档期（现状不变；GameKee 只是日服的兜底源，不补角色名）
			if (isJp) {
				const bannerTitle = bannerEntry ? await getTitle(bannerEntry) : "";
				if (bannerTitle) {
					const rng = parseGkRange(bannerTitle, nowYear);
					if (rng) {
						// 卡池名：只去「(蔚蓝档案)(日服/国际服)当期卡池(评测)：」这类表头与末尾日期括号，
						// 池名里的标点（! ~ ！ 等）一律保留
						data.banner = String(bannerTitle)
							.replace(/^(?:蔚蓝档案)?\s*(?:日服|国际服|国服)?\s*(?:当期)?\s*(?:卡池|招募|评测)[^：:]*[:：]\s*/, "")
							.replace(/【[^】]*\d[^】]*】/g, "")
							.trim();
						data.bannerDates = rng.raw;
						bannerWin = { startTs: rng.startTs, endTs: rng.endTs };
					}
				}
			}
			// 4. 活动侧（两侧共用）
			// 2026-12-26 修：活动名与档期解析**解耦** —— 国际服活动条目（743838）标题
			// 现在只写活动名（「夏日约定复刻」，没有【…】档期），旧逻辑把整段包在 `if (rng)` 里，
			// 标题解不出日期就连活动名一起丢（活动侧 nomatch）。现在先取活动名，档期有则用标题、
			// 国际服无标题档期时由下方同页「当期卡池」表的窗口回填（见步骤 5 之后）。
			let eventWindow = null;
			let eventName = "";
			const eventTitle = eventEntry ? await getTitle(eventEntry) : "";
			if (eventTitle) {
				// 活动名：只删可识别的游戏/服别前缀与"活动攻略整理"类后缀 + 末尾日期括号；
				// 名字里的标点（! ~ ！ ～ 等）与「复刻」都保留
				// 如 "蔚蓝档案国际服 比赛开始~目标！满贯全垒打！~ 复刻活动攻略整理【09/01~09/15】"
				//    → "比赛开始~目标！满贯全垒打！~ 复刻"
				const cleaned = String(eventTitle)
					.replace(/【[^】]*\d[^】]*】/g, "")
					.replace(/^蔚蓝档案\s*/, "")
					.replace(/^(?:日服|国际服|国服)?\s*(?:当期)?\s*(?:活动|卡池)(?:攻略|评测)?[^：:]*[:：]\s*/, "")
					.replace(/^(?:日服|国际服|国服)\s*(?:当期)?\s*(?:活动|卡池)\s*/, "")
					.replace(/^(?:日服|国际服|国服)\s*[:：]?\s*/, "")
					.replace(/活动一图攻略整理|活动攻略整理|攻略整理$/, "")
					.trim();
				eventName = cleaned || String(eventTitle).replace(/【[^】]*\d[^】]*】/g, "").trim();
				const rng = parseGkRange(eventTitle, nowYear);
				if (rng) {
					eventWindow = rng;
					data.event = eventName;
					data.eventDates = rng.raw;
					if (!isJp) {
						// 国际服：标题里只有日期（GameKee 不写钟点）⇒ 按仓库通用约定展开成 `00:00 ~ 23:59`，
						// `eventDatesRaw` 保留标题括起的**日期原文**（含 `～` / `~` 与空格写法，逐字不动）。
						// 理由同 banner 侧：终点写 00:00 会让最后一整天整段消失（2026-11-26 活网审计的现场）。
						data.eventDatesRaw = rng.dateText || data.eventDates;
						eventWindow = { startTs: rng.startTs, endTs: rng.endTs + GK_BA_DAY_LAST_MS };
						data.eventDates = fmtWindow(eventWindow.startTs, eventWindow.endTs);
					} else {
						// 日服（GameKee 仅作**手动备选**）：保持原读数，不在本轮范围内改口径。
						eventWindow = rng;
					}
				}
			}
			if (isJp) {
				if (!data.banner || !data.bannerDates) return null;
				return emitGameKeeArrays(data);
			}
			// 5. 国际服卡池侧：**唯一来源** = 609133 这条链（detail + CDN）。
			//    任何一步失败/结构变化 → 抛（`GameKee 内容接口失败（…）`），不再有"只有池名"的半成品；
			//    表里没有覆盖 now 的当期池（真·未公布）→ 返回 null（两侧一起记"未公布"，与改造前一致）。
			const pool = await fetchGkBaCurrentPool(ref, headers, now, nowYear, eventWindow);
			if (!pool) return null;
			data.banner = GK_BA_POOL_BANNER;
			data.roles = pool.roles;
			// 表里只有日期 ⇒ 同样展开成 `00:00 ~ 23:59`（判断/显示共用 `pool.win.endTs`）；
			// `bannerDatesRaw` = 表格里那一格的**日期原文**（如 `11月24日 ～ 12月8日`）。
			// ⚠️ 不传 tz 的理由同上面 `evDates`：`pool.win` 的 ts 由 `gkBaTableWindow` 的本机墙钟合成，
			//    解析与渲染同口径 ⇒ 文本 roundtrip 稳定；改成传 tz 必须同时改解析方向，否则反而出错。
			data.bannerDates = fmtWindow(pool.win.startTs, pool.win.endTs);
			data.bannerDatesRaw = pool.win.raw || "";
			bannerWin = { startTs: pool.win.startTs, endTs: pool.win.endTs };
			// 国际服活动标题没有【…】档期（2026-12-26 现场：「夏日约定复刻」）：
			// 同页「当期卡池」表就是当期档期（与活动同步上下线）⇒ 用同一份 GameKee 响应的 pool.win 回填。
			// 不跨源、不猜：池表没覆盖 now 时 fetchGkBaCurrentPool 已返回 null，这里不会凭空造窗口。
			if (!eventWindow && eventName) {
				eventWindow = { startTs: pool.win.startTs, endTs: pool.win.endTs };
				data.event = eventName;
				data.eventDates = data.bannerDates;
				data.eventDatesRaw = pool.win.raw || data.bannerDatesRaw || "";
			}
			return emitGameKeeArrays(data);
		}


		// ══ 国服公告正文「■ 标签 + 起止时间」通用块解析器（2026-10-21，任务 B）══
		//
		// WHY 不是"再补一条【预告】标题正则"（用户明确否掉的方案）：
		//   标题形态是运营随手写的（「【预告】限时招募：X」/「【限时招募预告】X」/ 干脆不带前缀），
		//   而且当期公告的标题里**根本没有档期**。真正稳定的是**公告模板的结构**：
		//     ■ 招募时间
		//     10月08日 14:00 ~ 10月22日 13:59
		//   这个「标签 + 下一行的起止」组合在招募/活动/维护公告里都在用（实测 2026-10-21 的 30 篇里
		//   招募类 30/30、活动类 30/30 都有）。所以这里做的是**扫描结构化时间块**的通用解析器，
		//   全程不依赖标题；标题只在最后一步用来取"池名/类型/活动名"这类**文本**（取不到就不填，
		//   不影响档期判定 —— 档期只由时间块决定）。
		//
		// 标签归一化 + 时间写法归一化（都在 `baCnWindowIn` 里）：
		//   全角/半角冒号、`～`/`〜`/`—`/`–`/`－`/`-`/`至`/`到`、`月日`/`月 日`/`M/D`、
		//   可选年份（`2026/10/08`、`2026年10月08日`）、`HH:MM`/`H:MM`、跨年（右侧月份小于左侧 → 次年）、
		//   右侧只写钟点（`10月15日 14:00 ~ 18:00` ⇒ 与左侧同日）。
		//
		// 时区：走 `sourceInstant(..., tz)`（站点 +08）。**在这台 +08 机器上与旧的 `new Date(...)` 逐毫秒相同**，
		//   对海外用户则是修正（旧口径把 +08 墙钟当本机时区解释 → 档期整体偏移）。
		//
		// ⚠️ 严格性（宁可 nomatch，也不要显示错的档期）：**两端都必须有明确钟点**才认。
		//   站点常写「09月24日 维护结束后 ~ 10月01日 13:59」—— 左端是**相对时刻**，正文没给钟点，
		//   推算（14:00？18:00？）都可能错 ⇒ 这类块**一律不解析**（该期次交给 ① 的维护公告逻辑，
		//   它有自己的维护结束时刻来源）。实测 1961/1960/1955/1956/1962 都是这种写法：如果宽松地
		//   把左端当 00:00，它们会跟着"当期"一起被选中，档期就错了。

		// 公告 HTML → 纯文本（与 fetchBaCn 里原来那段**逐字**相同；抽出来是为了列表行与详情共用一份）
		function baCnNoticeText(html) {
			return String(html || "")
				.replace(/<br\s*\/?>/gi, "\n")
				.replace(/<[^>]+>/g, "")
				.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
				.replace(/&ldquo;/g, "「").replace(/&rdquo;/g, "」")
				.replace(/&hellip;/g, "…").replace(/&times;/g, "×").replace(/&bull;/g, "·")
				.replace(/\n\s*\n+/g, "\n").trim();
		}

		// 一行文本里的"起止时间" → {startTs,endTs,startText,endText,raw}；解析不了 / 不够严格 → null
		// ⚠️ 2026-11-11：旧的「>120 天当常驻/误解析 ⇒ 拒绝」已删 —— 窗口多长都如实返回。
		function baCnWindowIn(line, nowYear, tz) {
			const s = String(line || "")
				.replace(/[：]/g, ":")
				.replace(/[～〜]/g, "~")
				.replace(/[—–－]/g, "~")
				.replace(/[ \t\u3000]+/g, " ")
				.trim();
			// 左端：日期 + 明确钟点（"维护结束后"这类没有钟点的写法直接落空 → 整块不认）
			const sm = s.match(/(?:(\d{4})\s*[\/\-年]\s*)?(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?\s*(\d{1,2}):(\d{2})/);
			if (!sm) return null;
			const startY = sm[1] ? Number(sm[1]) : nowYear;
			const aMo = Number(sm[2]), aD = Number(sm[3]), aH = Number(sm[4]), aMi = Number(sm[5]);
			if (!(aMo >= 1 && aMo <= 12) || !(aD >= 1 && aD <= 31) || aH > 23 || aMi > 59) return null;
			const rest = s.slice(sm.index + sm[0].length);
			// 右端三种写法：① 只有钟点（同左端日期）② 日 + 钟点（月沿用左端）③ 月日 + 钟点（可带年份）
			let bY = startY, bMo = aMo, bD = aD, bH = 0, bMi = 0, ok = false;
			const onlyClock = rest.match(/^\s*~\s*(\d{1,2}):(\d{2})/);
			const full = rest.match(/^\s*~\s*(?:(\d{4})\s*[\/\-年]\s*)?(?:(\d{1,2})\s*[\/月]\s*)?(\d{1,2})\s*日?\s*(\d{1,2}):(\d{2})/);
			if (onlyClock) {
				bH = Number(onlyClock[1]); bMi = Number(onlyClock[2]); ok = bH <= 23 && bMi <= 59;
			} else if (full) {
				bMo = full[2] != null ? Number(full[2]) : aMo;
				bD = Number(full[3]); bH = Number(full[4]); bMi = Number(full[5]);
				ok = bMo >= 1 && bMo <= 12 && bD >= 1 && bD <= 31 && bH <= 23 && bMi <= 59;
				if (ok && full[1] != null) bY = Number(full[1]);
				// 跨年：右侧月份小于左侧（12月→1月）；有显式年份时以显式为准
				else if (ok && full[2] != null && endsNextYear(aMo, null, bMo, null)) bY = startY + 1;
			}
			if (!ok) return null;
			const startTs = sourceInstant(startY, aMo, aD, aH, aMi, tz);
			const endTs = sourceInstant(bY, bMo, bD, bH, bMi, tz);
			if (endTs <= startTs) return null;
			return { startTs, endTs, startText: "", endText: "", raw: `${fmtMdHm(startTs, tz)} ~ ${fmtMdHm(endTs, tz)}` };
		}

		// 正文 → 时间块数组：[{label, tag:"招募"|"活动"|"", startTs, endTs, raw}]
		// 只认「■ 标签」开头的块，且只收**块内能解析出起止**的行：
		//   ■ 活动时间
		//   · 活动持续时间：10月08日 14:00 ~ 10月22日 13:59   ← 这才是**活动本身的档期**
		//   · 商店兑换时间：10月08日 14:00 ~ 10月29日 13:59   ← 商店关店时间，不是活动档期 ⇒ **必须排除**
		// 为什么要排除"辅助窗口"（商店/兑换/任务/奖励/领取/结算…）：
		//   它们通常比活动**晚一周**结束。若一并当候选，活动结束后的一周里会显示
		//   「-ive aLIVE! 10-08 ~ 10-29」——**错的档期**（活动其实 10-22 就结束了）。
		//   实测（2026-10-25 真值）：-ive aLIVE! 持续时间到 10-22 13:59，商店到 10-29 13:59。
		function baCnTimeBlocks(text, nowYear, tz) {
			const out = [];
			const lines = String(text || "").split("\n");
			let label = "";
			for (const rawLine of lines) {
				const line = rawLine.trim();
				if (!line) continue;
				const head = line.match(/^■\s*(.+)$/);
				if (head) {
					label = head[1].replace(/\s+/g, "").replace(/[:：]/g, "");
					continue;
				}
				if (!label) continue;
				// 「日期前面那段文字」= 本行的窗口名；命中辅助窗口就直接丢
				const aux = line.split(/[:：]/)[0];
				if (/商店|兑换|任務|任务|奖励|獎勵|领取|領取|结算|結算|购买|購買|签到|簽到/.test(aux)) continue;
				// 时间块一律照收（2026-11-11：不再按窗口长短判"常驻"）。
				const win = baCnWindowIn(line, nowYear, tz);
				if (!win) continue;
				const tag = /招募/.test(label) ? "招募" : (/活动|活動/.test(label) ? "活动" : "");
				if (!tag) continue;                     // 维护时间/补偿时间等与卡池/活动无关的块
				out.push({ label, tag, ...win });
			}
			return out;
		}

		// 一篇公告正文 → 卡池信息（类型 / 成员 / 池名），文本取不到的就留空（**不影响档期**）
		function baCnPoolInfoFromNotice(title, text, block) {
			const lead = String(text || "").split("\n").slice(0, 6).join("\n");
			// 「限时招募【池名】即将开启」/「限时限定复刻招募【池名】」—— `招募` 前面的前缀就是卡池类型
			const typeM = lead.match(/([^\s，。！【】]{1,12}?)招募\s*【([^】]+)】/);
			const prefix = typeM ? typeM[1] : "";
			const kind = /限定/.test(prefix)
				? (/复刻|復刻/.test(prefix) ? "限定复刻" : "限定")
				: (/复刻|復刻/.test(prefix) ? "复刻" : "");
			// 成员：`全新3★成员"夏（乐队）"登场` / `3★限定成员"和纱（乐队）"的招募概率得到提升`
			const memM = lead.match(/成员\s*["“「]([^"”」\n]{1,24})["”」]/);
			const fromTitle = (String(title || "").match(/[:：]\s*(.+)$/) || [])[1] || "";
			return {
				kind,
				typeName: `限时${kind}招募`,
				member: baRoleName(String(memM ? memM[1] : fromTitle).trim()),
				poolName: typeM ? typeM[2] : "",
				startTs: block.startTs,
				endTs: block.endTs
			};
		}

		// 活动名（纯函数）：**不许按标点截断**。
		//
		// ⚠️ 2026-10-21 修（用户报「ba-cn 活动名称不完整」）：老实现是
		//      `fromTitle = title.match(/[:：]\s*(.+)$/)[1]`
		//    —— 把**第一个冒号之前**整段丢掉。冒号前是纯类别词（「限时活动」）时这样正好；
		//   但它也可能是**玩法名**，丢掉就不是"简洁"而是"残缺"。实测当前 30 篇里的反例：
		//      【预告】综合战术测试：护卫 • 特殊装甲 → 旧：护卫 • 特殊装甲
		//      【预告】总力战：猫鬼黑影 • 街区战     → 旧：猫鬼黑影 • 街区战
		//      【预告】大决战：比纳 • 街区战         → 旧：比纳 • 街区战
		//      【预告】无限制决战：提翡瑞 • 重装甲   → 旧：提翡瑞 • 重装甲
		//   标题**没有冒号**时更糟：`fromTitle` 取不到 → 活动名直接是空串（面板落成 "—"）：
		//      【预告】掉落量3倍活动即将开启！ / 【预告】家具互动即将更新 / 【预告】区域29更新 / 【预告】限时签到活动
		//
		//   所以规则改成：只去掉「【预告】」这类**发布标记**与**纯类别词**前缀，其余原样保留
			//   （含「：」「（）」「！」，一律不切）。
			//   ⚠️ 2026-10-21 用户指定改口径：活动名**连类别一起显示** ——
			//   `【预告】限时活动：-ive aLIVE!` 的名字就是「限时活动：-ive aLIVE!」，
			//   不再剥掉类别词前缀；玩法前缀本来就是名字的一部分。

		function baCnEventName(title) {
			const t = String(title || "")
				.replace(/^【(?:预告|預告|公告|通知)】\s*/, "")
				.replace(/\s+/g, " ")
				.trim();
			const m = t.match(/^([^：:]{1,16})[：:]\s*(.+)$/);
			return t;
		}


		// 活动帖里的**真实档期**行：`· 活动持续时间：11月12日 维护结束后 ~ 11月26日 13:59`
		// （维护公告本身**不写**新活动的结束时间 —— 只写"哪些活动今晚结束"，所以必须去活动帖里找。
		//   实测 2026-11-26：11-12 维护公告里一条新活动档期都没有；同期活动帖 id=2009 「限时活动：Sheside Outside」
		//   的正文写着「活动持续时间：11月12日 维护结束后 ~ 11月26日 13:59」⇒ 真实结束 11-26，而按维护日
		//   +28 天估算是 12-10（错 14 天）。用户 2026-11-26 要求"活动结束时间再找找"，即此。）
		function baCnEventDurationOf(text) {
			const m = String(text || "").match(/活动持续时间[：:]\s*([^\n]{4,90})/);
			return m ? m[1].trim() : "";
		}
		// 在**列表**里找与活动同名的帖子（标题包含活动名），取它的真实档期。
		// 起点：`维护结束后` ⇒ 用本期维护开始时刻（与卡池同一口径）；显式日期时刻 ⇒ 用显式的。
		// 年份：右端月份小于起点月份 ⇒ 次年。解析不出 / 无同名帖 ⇒ null（调用方回落到估算）。
		function baCnEventWindowOf(rows, activityName, nowYear, tz, fallbackStartTs) {
			const name = String(activityName == null ? "" : activityName).trim();
			if (!name) return null;
			for (const it of Array.isArray(rows) ? rows : []) {
				const title = String(it && it.title != null ? it.title : "");
				// 标题必须点名这个活动（`【预告】限时活动：夏日天空的约定` / `限时活动：Sheside Outside` / 活动名本身）
				if (title.indexOf(name) < 0) continue;
				const line = baCnEventDurationOf(baCnNoticeText(it && it.content));
				if (!line) continue;
				const parts = line.split(/[~～〜]/);
				if (parts.length !== 2) continue;
				const left = parts[0].trim(), right = parts[1].trim();
				const rm = right.match(/(?:(\d{4})\s*[\/\-年]\s*)?(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?\s*(\d{1,2}):(\d{2})/);
				if (!rm) continue;
				let startTs = null;
				if (/维护结束/.test(left)) startTs = fallbackStartTs;
				else {
					const lm = left.match(/(?:(\d{4})\s*[\/\-年]\s*)?(\d{1,2})\s*[\/月]\s*(\d{1,2})\s*日?\s*(\d{1,2}):(\d{2})/);
					if (lm) startTs = sourceInstant(lm[1] ? Number(lm[1]) : nowYear, Number(lm[2]), Number(lm[3]), Number(lm[4]), Number(lm[5]), tz);
				}
				if (startTs == null) startTs = fallbackStartTs;
				if (startTs == null) continue;
				const sw = sourceWallParts(startTs, tz);
				const endY = rm[1] ? Number(rm[1]) : (Number(rm[2]) < sw.mo ? sw.y + 1 : sw.y);
				const endTs = sourceInstant(endY, Number(rm[2]), Number(rm[3]), Number(rm[4]), Number(rm[5]), tz);
				if (!(endTs > startTs)) continue;
				return { startTs, endTs, line };
			}
			return null;
		}

		// 一篇公告正文 → 活动信息（名称）
		// 名称来源优先级：正文里**明确写着活动名**的位置 → 标题。
		// "明确位置"只有两种（其余一律不取，否则会把正文里的"活动指南/活动商店"抓成名字）：
		//   · 显式的 `活动名：X` 标注行
		//   · `…活动【X】` 这种"活动"后紧跟【】的句式（维护公告里的 `更新限时活动【X】` 就是它）
		// 且只在**正文开头**（前 6 行）找 —— 活动名不会出现在正文深处。
		function baCnEventNameFromNotice(title, text) {
			const lead = String(text || "").split("\n").slice(0, 6).join("\n");
			const lineM = lead.match(/活动名\s*[：:]\s*([^\n]{1,40})/);
			const bracketM = lead.match(/活动\s*【([^】]{1,40})】/);
			return baCnEventName((lineM && lineM[1]) || (bracketM && bracketM[1]) || title);
		}


		// 正文里的「剧情/正篇」标志（③ 源级主活动判断的第一优先级）。
		// 这些都是**只有剧情正篇活动才写进正文**的段落名，实测（2026-10-21 的 30 条）：
		//   1974「-ive aLIVE!」正文命中 5/5（活动故事关卡 / 活动指南 / 活动限定成员 / 挑战关卡 / 成就任务）
		//   1968「沙勒总决算」（AP→道具→商店兑换的伴随活动）**0 命中**
		//   1967「无限制决战：提翡瑞」只命中「挑战关卡」（玩法类，同为第一档 —— 实测无冲突：
		//   它在列表里排 aLIVE 之后，同级按列表顺序，aLIVE 先）
		//   1964「掉落量3倍」0 命中
		const BA_CN_STORY_RE = /活动故事关卡|活动限定成员|活动指南|挑战关卡|成就任务/;


		function baCnEventInfoFromNotice(title, text, block) {
			return {
				name: baCnEventNameFromNotice(title, text),
				startTs: block.startTs,
				endTs: block.endTs,
				// `story` 只用于**外显挑选**（不进 data、不进悬停文案）：正文有剧情/正篇标志
				story: BA_CN_STORY_RE.test(String(text || ""))
			};
		}


		// ③ 国服**源级**主活动判断（只影响 ba-cn；共享的 `pickEventPrimary` 一个字都没改）。
		//
		// WHY 需要它：`events` 是按**列表顺序**（= 官方发帖倒序，最新在前）收集的，
		//   `events[0]` = "最近公布的活动"，与"这期的主活动/正篇"没有因果关系。
		//   2026-10-21 实测：覆盖当前的有 4 条，`events[0]` 恰好是 aLIVE（碰巧对）：
		//     1974 限时活动：-ive aLIVE!        ← 剧情正篇（有活动故事关卡/限定成员/指南/小游戏/挑战）
		//     1968 限时活动：沙勒总决算        ← AP→道具→商店兑换的**伴随活动**（无剧情/无关卡/无成员）
		//     1967 无限制决战：提翡瑞 • 重装甲  ← 玩法
		//     1964 掉落量3倍活动即将开启！      ← 加成
		//   若运营**先发总决算、后发 aLIVE**，`events[0]` 就是总决算 —— 那才是真正的错。
		//   所以这里按"内容形态"而不是"发帖顺序"选，见下。
		//
		// 优先级（**同级内保持传入顺序 = 列表顺序**，不按结束时间等任何其它键 —— 否则同名同档的
		//   几次刷新会来回跳）：
		//   ① 正文有剧情/正篇标志（`story`）
		//   ② 名字含「限时活动」且**不含**「总决算」（排除伴随活动）
		//   ③ 其余（玩法/加成/其它）
		//   ④ 兜底：全部同级时就是 `events[0]`（= 改造前行为，不会变成 null）
		//
		// 容错：`story` 取不到（旧数据/未算）→ 退回看 `text`；再取不到 → 落到下一级；
		//   任何离谱入参（null / 非数组 / 抛异常的 getter）都只会退到兜底，**绝不抛**。
		function baCnPickPrimary(events) {
			const list = (Array.isArray(events) ? events : []).filter((x) => x && typeof x === "object");
			if (list.length === 0) return null;
			const storyOf = (x) => {
				if (typeof x.story === "boolean") return x.story;
				const t = typeof x.text === "string" ? x.text : "";
				return t !== "" && BA_CN_STORY_RE.test(t);
			};
			const tierOf = (x) => {
				try {
					if (storyOf(x)) return 1;
					const name = String(x.name == null ? "" : x.name);
					if (/限时活动/.test(name) && !/总决算/.test(name)) return 2;
					return 3;
				} catch {
					return 3;              // 取字段抛了 → 当"其余"，不影响其它候选
				}
			};
			let best = list[0];
			let bestTier = tierOf(best);
			for (let i = 1; i < list.length; i++) {
				const t = tierOf(list[i]);
				if (t < bestTier) { best = list[i]; bestTier = t; }
			}
			return best;
		}


		// ②/③ 共用：扫**列表行**（content 即全文 → **零额外请求**），挑出覆盖当前时刻的招募/活动时间块。
		// previewOnly=true → 只认标题带「预告」的条目（②「预告类条目」）；false → 任意条目（③ 兜底）。
		//
		// 卡池外显口径与 ① 一致：`限时[限定][复刻]招募`（取档位最优的那类），角色为**同期全部**招募池的成员
		// 合并（去重、按文档顺序）。活动外显走 `baCnPickPrimary`（③：剧情正篇 > 限时活动 > 其余）；
		// **同期其余活动一律进 `eventHover`**（②：外显那条排第一，其余按列表顺序逐行）——
		// 单条时悬停工具返回 ""，交回 UI 的两行式，与其它源一致。
		function baCnFromNoticeBlocks(rows, opts) {
			const { now, nowYear, tz, previewOnly } = opts;
			const pools = [];
			const events = [];
			for (const it of rows || []) {
				const title = String(it?.title || "");
				if (previewOnly && !/预告/.test(title)) continue;
				const text = baCnNoticeText(it?.content);
				if (!text) continue;                      // 列表 content 被截断 → 跳过（不再为它拉详情：零额外请求）
				const blocks = baCnTimeBlocks(text, nowYear, tz);
				if (blocks.length === 0) continue;
				const rec = blocks.find((b) => b.tag === "招募" && coversNow(b, now));
				if (rec) pools.push(baCnPoolInfoFromNotice(title, text, rec));
				const ev = blocks.find((b) => b.tag === "活动" && coversNow(b, now));
				if (ev) events.push(baCnEventInfoFromNotice(title, text, ev));
			}
			if (pools.length === 0 && events.length === 0) return null;
			const ranked = pools.slice().sort((a, b) => (BA_CN_POOL_RANK[a.kind] ?? 9) - (BA_CN_POOL_RANK[b.kind] ?? 9));
			const primary = ranked[0] || null;
			const ev = baCnPickPrimary(events);
			// ② 悬停：**外显那条排第一**（仓库既有不变量：外显必须能在悬停里看到），其余按列表顺序。
			// 零额外请求（content 已是全文）；<2 条时返回 ""。
			//
			// ⚠️ 这里用 `hoverEvent(…, tz)`（本体 buildEventHover 的 **tz 版复刻**，排版逐字一致）：
			//   ba-cn 的 `eventDates` 是 `fmtWindow(..., tz)`（源站 +08 墙钟），悬停必须同口径。
			//   （2026-10-21 之前本体 `buildEventHover` 不接受 tz、会用**机器本地时区**格式化档期，
			//    在 `$env:TZ=UTC` 下实测到悬停 06:00 vs 外显 14:00；本体当天已补上 tz 参数，
			//    两条路径现在等价 —— 这里保持 hoverEvent 不动，避免无谓改动已验收的 ba-cn 输出。）
			const eventList = ev ? [ev, ...events.filter((x) => x !== ev)] : events;
			// ── P3b：条目事实 → 悬停 + `gacha`/`events` 数组 ──────────────────────
			const eventItems = eventList.map((x) => ({ title: x.name, startTs: x.startTs, endTs: x.endTs, raw: "" }));
			const eventHover = hoverTextFromItems(eventItems, "event", tz);
			const data = {
				banner: primary ? primary.typeName : "",
				roles: [...new Set(pools.map((p) => p.member).filter(Boolean))].join("、"),
				bannerDates: primary ? fmtWindow(primary.startTs, primary.endTs, tz) : "",
				event: ev ? ev.name : "",
				eventDates: ev ? fmtWindow(ev.startTs, ev.endTs, tz) : ""
			};
			if (eventHover) data.eventHover = eventHover;
			const gachaItems = primary ? [{ title: primary.typeName, startTs: primary.startTs, endTs: primary.endTs, raw: "" }] : [];
			data.gacha = dataArrayProducedGachaOf(data, gachaItems, { tz }, now);
			data.gachaHoverItems = gachaItems;
			if (data.event) {
				data.events = dataArrayProducedEventsOf(data, eventItems, { tz }, now);
				data.eventHoverItems = eventItems;
			}
			if (!data.banner && !data.event) return null;
			return data;
		}


		// 国服「临时维护更新说明」≠ 新一期卡池/活动：正文只写修复与补偿（实测 2026-10-30 那篇 0 条招募/活动）。
		// 判定以**标题**为主，正文只作标题漏写时的兜底：
		//   · 标题含「临时」→ 命中（「临时维护」「临时维护更新」「【临时】维护更新说明」… 全覆盖）
		//   · 否则：清洗后的**前三行**出现「临时维护」→ 命中（正式公告的开篇不会写这三个字）
		// ⚠️ 用**清洗后**的文本判，不能用原始 HTML：正文可能被 &ldquo;/<p> 包着（`clean` 已去标签/实体）。
		function baCnIsTempMaint(title, text) {
			if (/临时/.test(String(title || ""))) return true;
			const lead = String(text || "").split("\n").slice(0, 3).join("\n");
			return /临时维护/.test(lead);
		}


		// 蔚蓝国服（官网 bluearchive-cn.com）：news/list → 最新维护更新说明 → 当期卡池/活动名 + 维护起止
		// 时间：维护日 14:00 ~ 下次维护前（约 +14 天，取维护日开始、预加载下一期预告前）
		async function fetchBaCn(listUrl, _signal, tz, now = nowMs()) {
			const H = { "game-alias": "ba" };
			const ref = "https://bluearchive-cn.com/";
			const nowYear = new Date(now).getFullYear();
			const list = await proxyFetchJson(listUrl, ref, H);
			const rows = list?.data?.rows || [];
			const clean = (s) => String(s || "")
				.replace(/<br\s*\/?>/gi, "\n")
				.replace(/<[^>]+>/g, "")
				.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
				.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
			// 窗口匹配：对最新的若干篇"维护更新说明"，按其正文首个维护时间（起）+14 天（卡池窗口）判定是否覆盖 now；
			// 列表 content 被截断时按 id 取详情补齐再判定；选覆盖 now 的那一篇（不再无条件取最新）
			const mains = rows.filter((n) => /维护更新说明/.test(n.title || ""));
			let maintTitle = null;
			let maintRaw = null;      // 选中那篇的**原始正文**：循环里已经为它抓过详情时直接复用，不再重复请求
			for (const it of mains.slice(0, 8)) {
				let raw = String(it.content || "");
				let txt = clean(raw);
				// ⚠️ 2026-11-09 修（用户报「新卡池未公布」而实际有「艾利」「庚」两池）：
				//   运营会发「10月30日**临时**维护更新说明」——它同样有"维护时间 10-30 14:00 + 14 天"的窗口，
				//   会**先于**真正的「10月29日维护更新说明」命中 `coversNow` → 老代码在这里 break，
				//   而临时公告正文只有修复/补偿、0 条招募/活动 ⇒ ① 解析出空 → 整列 null。
				//   临时维护不产生新角色/新活动（用户口径），所以**跳过它、继续往下找**覆盖 now 的那篇。
				//   判定：标题含「临时」为主（「临时维护」「临时维护更新」「【临时】…」都覆盖）；
				//   正文兜底（标题漏写时）：清洗后**前三行**出现「临时维护」。正式公告的开头不会写这三个字。
				if (baCnIsTempMaint(it.title, txt)) continue;
				let first = txt.match(/(\d{1,2})月(\d{1,2})日\s+(\d{1,2}):(\d{2})/);
				if (!first && it.id) {
					try {
						const det = await proxyFetchJson(`https://bluearchive-cn.com/api/news/detail?id=${it.id}`, ref, H);
						raw = String(det?.data?.news?.content || "");
						txt = clean(raw);
						// 标题没写「临时」、列表 content 又被截断时，用**详情正文**再判一次（同一条规则，不另立判据）
						if (baCnIsTempMaint(it.title, txt)) continue;
						first = txt.match(/(\d{1,2})月(\d{1,2})日\s+(\d{1,2}):(\d{2})/);
					} catch { /* 跳过该候选 */ }
				}
				if (!first) continue;
				const mo = Number(first[1]), d = Number(first[2]);
				const startTs = new Date(nowYear, mo - 1, d, Number(first[3]), Number(first[4])).getTime();
				const endTs = new Date(nowYear, mo - 1, d + 14, 13, 59).getTime();
				if (startTs <= now && now <= endTs) { maintTitle = it; maintRaw = raw; break; }
			}
			// ---- ① 「维护更新说明」解析（**原逻辑逐字保留**，优先级最高，不许回归）----
			// 找不到覆盖当前的维护公告、或那篇正文里没有「更新限时…招募【…】」句式 → **不再直接判死**，
			// 而是往下走 ②/③（这正是 2026-10-15 那篇公告失灵的根因：它只有区域/预加载，没有招募句式）。
			if (maintTitle?.id) {
				// 选中那篇若已经在上面抓过详情（列表 content 被截断的情况）→ 直接复用，省掉一次代理往返
				const content = maintRaw || String((await proxyFetchJson(`https://bluearchive-cn.com/api/news/detail?id=${maintTitle.id}`, ref, H))?.data?.news?.content || "");
				if (content) {
					const d1 = parseBaCnMaintText(baCnNoticeText(content), nowYear, tz, now, { rows });
					if (d1) return d1;
				}
			}
			// ---- ② 「预告」类条目的结构化时间块（招募/活动各取一条，用 coversNow 选当期）----
			const d2 = baCnFromNoticeBlocks(rows, { now, nowYear, tz, previewOnly: true });
			if (d2) return d2;
			// ---- ③ 兜底：任意条目里能解析出"覆盖当前时刻的招募/活动时间块"就用 ----
			// （宁可用带标题的近似，也不要空白；仍然靠 coversNow 判定，不会显示错档期）
			return baCnFromNoticeBlocks(rows, { now, nowYear, tz, previewOnly: false });
		}

		// 国服公告里「招募」开头的东西**不是一类**。实测（09月24日维护更新说明）：
		//   更新限时限定招募【秩序隐匿于粼粼波光中】   ← 限定角色卡池（当期主卡池）
		//   更新限时限定招募【思绪飘散在漫漫夏夜里】   ← 限定角色卡池（同期第二池）
		//   更新限时招募活动【100次免费招募】          ← 免费招募**活动**（不是卡池）
		//   更新限时招募活动【3★必得招募】            ← 必得**活动**
		//   更新限时招募活动【3★限定成员必得招募】    ← 限定必得**活动**
		//   更新限时招募活动【3★自选招募】            ← 自选**活动**
		// 关键区分点在**词序**：`…招募【` 后面紧跟 `】` 的是**卡池名**；
		//   而 `招募活动【` 是"招募"作定语去修饰"活动"，是**活动**。
		// 曾经的糟糕修法是"把所有 招募 塞进一条正则按出现顺序取第一条" —— 那等于把
		// 限定卡池与招募活动混成同一类（用户指出）。这里按类型分级取，并显式排除活动类。
		const BA_CN_CHAR_POOL_RE = /^更新限时(限定复刻|限定|复刻|)招募$/;

		// 档位：限定角色池 > 普通角色池 > 限定复刻池 > 复刻池（数值越小越优先）
		const BA_CN_POOL_RANK = { 限定: 0, "": 1, 限定复刻: 2, 复刻: 3 };


		function baCnPoolInfo(line) {
			const m = line.match(/更新限时([^【]*)【([^】]+)】/);
			if (!m) return null;
			const t = BA_CN_CHAR_POOL_RE.exec(`更新限时${m[1]}`);
			return { isPool: !!t, kind: t ? t[1] : "", name: m[2] };
		}


		// 国服维护公告正文 → 卡池/活动数据（纯函数：只吃**已清洗的文本**，不碰网络）。
		// 抽出来是为了能用合成文本精确回归 —— 这个源的坑全在措辞（见上面类型表），
		// 而措辞能不能认出来只能靠测解析，靠抓线上只能"等它坏了才发现"。
		// 无角色卡池时返回 null（调用方据此判"未公布"）。
		// ⚠️ P3c（2026-11-07）：第 4 参 `now` 是给 `dataArrayProduced*` 用的（窗口文本 → 本机 ts 要一个
		//    "今年是哪年"的基准）。默认走注入时钟 —— 调用方 `fetchBaCn` 已把它传进来，别再读宿主时钟。
		function parseBaCnMaintText(text, nowYear, tz, now = nowMs(), opts) {
			// 卡池识别分两步：① 挑出**角色卡池**（排除招募活动）；② 按档位选外显那一类。
			//
			// WHY 不能只认一种写法：措辞漂移过。旧写法 `更新限时招募【X】` 曾一度**一处都没有**
			//   （实测 0 处），当前正文用的是 `更新限时限定招募【X】`。老代码只认旧写法 →
			//   banner 为空 → 末尾 `if (!data.banner) return null` 把整条记录判死，
			//   表现为卡池与活动**两列同时**「无匹配/未公布」（两列共用本函数）。
			const bannerPools = [];
			for (const line of text.split("\n")) {
				const info = baCnPoolInfo(line);
				if (info && info.isPool) bannerPools.push({ ...info, line });
			}
			// 按（档位, 出现顺序）取最优：稳定排序即可，因为 bannerPools 已按文档顺序收集
			bannerPools.sort((a, b) => (BA_CN_POOL_RANK[a.kind] ?? 9) - (BA_CN_POOL_RANK[b.kind] ?? 9));
			const bannerPool = bannerPools[0] || null;
			// 当期活动名（第一个"更新限时[复刻]活动【X】"）
			// ⚠️ 2026-11-26：原来只认 `更新限时活动【`，运营写「更新限时**复刻**活动【Sheside Outside】」时
			//   匹配不到 ⇒ event 空。空值不会覆盖旧记录（合并层保留上一期），于是面板一直挂着**上一期**的活动名，
			//   而 eventDates 却是按本期维护日重算的（名与期不同期）。现在复刻活动也算当期活动。
			const eventM = text.match(/更新限时(?:复刻|復刻)?活动【([^】]+)】/);
			// 维护开始时间 "08月20日 14:00"
			const maintM = text.match(/(\d{1,2})月(\d{1,2})日\s+(\d{1,2}):(\d{2})/);
			const fmt = (mo, d, h, mi) => `${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")} ${String(h).padStart(2, "0")}:${String(mi).padStart(2, "0")}`;
			let bannerDates = "", eventDates = "";
			let maintStartTs = null;
			if (maintM) {
				const mo = Number(maintM[1]), d = Number(maintM[2]);
				const start = fmt(mo, d, Number(maintM[3]), Number(maintM[4]));
				// 卡池结束：约 14 天后（下一期维护）
				const end = new Date(nowYear, mo - 1, d + 14, 13, 59);
				bannerDates = `${start} ~ ${fmt(end.getMonth() + 1, end.getDate(), end.getHours(), end.getMinutes())}`;
				maintStartTs = sourceInstant(nowYear, mo, d, Number(maintM[3]), Number(maintM[4]), tz);
				// 活动档期：**优先用活动帖里的真实「活动持续时间」**（列表里就有，零额外请求）；
				// 找不到同名活动帖时**才**回落到"维护日 +28 天"的估算（老口径，保留兜底）。
				const evWin = eventM ? baCnEventWindowOf((opts && opts.rows) || [], eventM[1], nowYear, tz, maintStartTs) : null;
				if (evWin) {
					eventDates = fmtWindow(evWin.startTs, evWin.endTs, tz);
				} else {
					const eEnd = new Date(nowYear, mo - 1, d + 28, 13, 59);
					eventDates = `${start} ~ ${fmt(eEnd.getMonth() + 1, eEnd.getDate(), eEnd.getHours(), eEnd.getMinutes())}`;
				}
			}
			// 公告里同期**全部角色卡池**（只含卡池，不含招募活动）：池名 + 该行成员名，如
			// 2、更新限时招募【夏日思绪长…】，…全新3★成员「桔梗（泳装）」、2★成员「莲华（泳装）」登场
			const recPools = bannerPools.map((p) => {
				const members = [...new Set([...p.line.matchAll(/(?:\d★)?(?:限定)?成员\s*[「“"]([^」”"]+)[」”"]/g)].map((x) => baRoleName(x[1].trim())).filter(Boolean))];
				return { name: p.name, kind: p.kind, members };
			});
			// ---- 外显 = **卡池类型**（对齐国际服「特選招募」的呈现方式），不是某个池名 ----
			//
			// WHY 改成显示类型（用户要求，2026-09-30）：国服一期公告常同时开**同类多个池**
			//   （当期两个「限定招募」），只显示第一个池名会漏掉另一个池；而卡池类型才是
			//   "这一期在开什么"的稳定答案。国际服走结构化日程表，外显本来就是类别（`特選招募`），
			//   这里对齐它。
			// 角色合并展示（同国际服 roles 的做法）：2026-11-26 起合并**当期全部**角色池
			// （含限量/复刻等不同档位），否则一期多档位时复刻池的成员会整批消失。
			//
			// 类型只放在 `banner` 里（悬停第一行会显示它，与国际服 `特選招募` 的位置一致）。
			// **不另外加 `bannerKind` 字段**：面板卡片格的规则是"有角色就显示角色"，
			// 而 core 的 Result JSON 是冻结契约、字段白名单外的会被丢掉（实测过），
			// 想让卡片显示类型就得改契约。用户 2026-09-30 选择方案 A（类型只进悬停），
			// 故这里不留没有消费者的字段。
			const bannerKind = bannerPool ? bannerPool.kind : null;
			// 类型名 = **限时[限定][复刻]招募** —— 注意**不带 `更新`**。
			//
			// 公告原文是 `2、更新限时限定招募【秩序隐匿于粼粼波光中】`，断句是：
			//   「更新」= 公告的动词（这期更新了什么），「限时限定招募」= 卡池类型。
			// 我最初写成 `更新限时${kind}招募`（`更新限时限定招募`）是把动词也吞进了类型名——
			// 卡池不叫"更新限时限定招募"，就叫"限时限定招募"（用户指出）。
			const bannerTypeName = bannerPool ? `限时${bannerKind}招募` : "";
			// ⚠️ 2026-11-26 修（用户报「ba-cn 的卡池不全」）：原先这里只取**与外显同类**的池
			//   （`p.kind === bannerKind`），一期里只要同时开了「限时招募」和「限时复刻招募」，
			//   复刻池的成员就**整批丢掉**。实测 11-12 那期公告有 5 个角色池：
			//     限时招募【夏霭隐阳炎】美咲（泳装）／限定复刻【春阴映白浪】纱织（泳装）／
			//     限定复刻【片雨让白昼】日和（泳装）／复刻【夏空渺渺】白子（泳装）／复刻【夏日炎炎】野宫（泳装）
			//   老逻辑外显取「限时招募」（rank 最优）⇒ roles 只剩「美咲(泳装)」，另外 4 个池在面板上
			//   完全看不见（用户看到的"卡池不全"）。
			//   现在：**当期全部角色池**的成员一律合并（不分档位）；外显仍是类型名（2026-09-30 口径不变）。
			//   注意 `recPools` 只含 `isPool` 的行（`更新限时…招募【】`），`更新限时招募活动【100次免费招募】`
			//   这类"招募活动"本来就被 `BA_CN_CHAR_POOL_RE` 排除，不会混进来。
			const roleNames = [...new Set(recPools.flatMap((p) => p.members))];
			const data = {
				banner: bannerTypeName,
				roles: roleNames.join("、"),
				bannerDates,
				event: eventM ? eventM[1] : "",
				eventDates
			};
			// 卡池列悬停：**不单独构造 `bannerHover`**（用户要求"悬停显示卡池类型"，2026-09-30）。
			//
			// 原因：国服的"类型"已经在 `banner` 里（如 `更新限时限定招募`），而面板的悬停规则是
			//   `title = withFailNote(g.bannerHover || gachaTitle, …)`
			//   `gachaTitle = (g.roles ? `${g.banner}：${g.roles}` : g.banner) + 日期`
			// 所以**不设 bannerHover 时，悬停自然就是**
			//   `更新限时限定招募：莲见(泳装)、圣娅(泳装)`
			//   `09-24 14:00 ~ 10-08 13:59`
			// —— 已含类型，且类型与卡片口径一致。
			//
			// 曾试过"每池一行、以类型开头"，但国服一期常开**同类多池**，那样会输出多行**完全一样**
			// 的文字（只有成员不同）；而按类型归并成一条后，`buildPoolHover` 对 0/1 池返回空串
			// （全站共用的兜底约定）。结论：这里根本不需要 bannerHover，交给 UI 的兜底更准。
			if (!data.banner) return null;
			// ── P3c（2026-11-07）：条目事实 → `gacha` / `events` 数组 ─────────────────────
			// 这条路径**没有悬停**（类型已在 banner 里，`buildPoolHover` 对 0/1 池也给空串，见上面注释），
			// 所以只给"主条一条"，悬停键照旧不写。ts 仍由 `dataArrayProduced*` 从**上面那串文本**回算
			// （与改造前的合成结果逐条相同，含 tz 字段）。
			const gachaItems = [{ title: data.banner, startTs: null, endTs: null, raw: data.bannerDates }];
			data.gacha = dataArrayProducedGachaOf(data, gachaItems, { tz }, now);
			data.gachaHoverItems = gachaItems;
			if (data.event) {
				const eventItems = [{ title: data.event, startTs: null, endTs: null, raw: data.eventDates }];
				data.events = dataArrayProducedEventsOf(data, eventItems, { tz }, now);
				data.eventHoverItems = eventItems;
			}
			return data;
		}

		const TZ_JP = "Asia/Tokyo";         // UTC+9：日服


		const TZ_UTC = "UTC";               // UTC  ：国际服


		const BA_JP_NEWS_URL = "https://api-web.bluearchive.jp/api/news/list?pageIndex=1&pageNum=30";


		// 国际服 GameKee 默认源：目录树的「当期活动 · 当期卡池」页（稳定 id=15；GameKee 抓取器按目录树
		// 找子条目，本身**不读 url** —— 这里的地址只用于设置页默认项/来源地址的真实展示）。
		const BA_GK_HOME = "https://www.gamekee.com/ba/huodong/15";


		// 国际服 Nexon 官方更新日誌（**备选**源：内容更全——含「特選招募」类别与角色名，
		// 但 forum.nexon.com 在大陆被地区封锁 → 不能做默认，见下面 registerSource 的注释）
		const BA_GLOBAL_NEXON_URL = "https://forum.nexon.com/api/v1/board/3352/threads?alias=bluearchiveTW&countryCode=KR&pageNo=1&paginationType=PAGING&pageSize=30&blockSize=5&hideType=WEB";


		// ── 条目 ──
		registerSource({
				id: "ba-cn",
				defaultHidden: false,
				tz: TZ_CN,
				parserVersion: 1,
				name: "蔚蓝档案·国服",
				icon: "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/7c/4f/1a/7c4f1a51-59e5-977c-42e2-6c980485044a/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg",
				source: "\u5B98\u7F51\u516C\u544A",
				// 经 host 代理 POST 抓取（官网 CORS=null + 动态 SPA）；维护说明同时含当期卡池与活动
				url: "https://bluearchive-cn.com/api/news/list?pageIndex=1&pageNum=30&type=",
				// 活动默认源与卡池源相同（同一公告解析活动名），可独立切换
				eventUrl: "https://bluearchive-cn.com/api/news/list?pageIndex=1&pageNum=30&type=",
				eventSource: "\u5B98\u7F51\u516C\u544A"
		});

		registerSource({
				id: "ba-global",
				defaultHidden: false,
				tz: TZ_UTC,
				parserVersion: 1,
				name: "蔚蓝档案·国际服",
				icon: "https://storage.moegirl.org.cn/moegirl/commons/2/25/AppIcon_Arona.png!/fw/512",
				source: "GameKee \u5F53\u671F\u5361\u6C60",
				// 默认走 GameKee（www.gamekee.com）：Nexon 官方论坛（forum.nexon.com）在大陆被地区封锁
				// （itdog 大陆 275 节点里 269 个 403；海外 43/43 正常）→ 用它做默认会让大陆用户
				// 这一格**永远空白**。改成 GameKee 后大陆可直达。
				// 注意：`ba-global` 的抓取器（GACHA_FETCHERS["ba-global"] → fetchGameKeeBa）自带地址
				// （按目录树找「国际服当期卡池/当期活动」），所以这里 url/eventUrl 只作**展示**；
				// 仍填真实可打开的 GameKee 页面，免得设置页把地址显示成一条不存在的路由。
				url: BA_GK_HOME,
				// 备选：Nexon 官方更新日誌（境外可达时信息更全；label 里注明"大陆不可达"）
				altSources: [
					{ label: "Nexon 更新日誌（直连不稳）", url: BA_GLOBAL_NEXON_URL, fetcher: "ba-global-nexon" }
				],
				// 活动默认源与卡池源相同（同一份 GameKee 载荷同时含"国际服当期活动"），可独立切换（如 Nexon）
				eventUrl: BA_GK_HOME,
				eventSource: "GameKee \u5F53\u671F\u6D3B\u52A8",
				// 活动备选来源
				eventAltSources: [
					{ label: "Nexon 更新日誌（直连不稳）", url: BA_GLOBAL_NEXON_URL, fetcher: "ba-global-nexon" }
				]
		});

		registerSource({
				id: "ba-jp",
				defaultHidden: false,
				tz: TZ_JP,
				parserVersion: 1,
				name: "蔚蓝档案·日服",
				icon: "https://is1-ssl.mzstatic.com/image/thumb/Purple211/v4/b2/83/84/b28384e9-b106-b48e-fc66-04679cd44d76/AppIcon-0-0-1x_U007emarketing-0-8-0-85-220.png/512x512bb.jpg",
				source: "官方公告（日文）",
				// 日服官网新闻接口（api-web.bluearchive.jp，经 host 代理）：「ピックアップ募集紹介」公告
				// 内含逐池「ピックアップ名／ピックアップ生徒」与「実施期間」，可直接得到日文官方池名与 UP 生徒
				url: BA_JP_NEWS_URL,
				// 卡池备选：GameKee 当期卡池（原标题解析，只有池名+档期、无角色名）
				altSources: [
					{ label: "GameKee 当期卡池", id: "ba-jp:gamekee", fetcher: "ba-jp-gamekee" }
				],
				// 活动默认源 = **官方公告**（2026-11-26 活网审计 B ①；与卡池侧共用同一个接口地址）：
				//   · 「イベント」条目正文的 `▼開催期間 2026年11月25日(水) メンテナンス後 ~ 2026年12月9日(水) 10:59`
				//     是**逐字、精到分钟**的官方档期；`メンテナンス後` 起点按同期维护公告的维护结束时刻
				//     （11/25 11:00-19:00 ⇒ 19:00）锚定 —— 卡池侧同一套锚点。
				//   · 旧默认是 GameKee「日服 卡池&活动」标题（只写 `【11/25-12/09】`，日粒度），
				//     显示成 `11-25 00:00 ~ 12-09 00:00`，起点早 19 小时、终点早 10h59。
				//   · GameKee 降为**手动备选**（仍可在设置页切回；抓取器键 `ba-jp-gamekee`，
				//     备选标识 `id: "ba-jp:gamekee"` 与旧配置伪地址 `gk-jp:` 归一后一致，老配置不会掉源）。
				eventUrl: BA_JP_NEWS_URL,
				eventSource: "官方公告（日文）",
				eventAltSources: [
					{ label: "GameKee 当期活动", id: "ba-jp:gamekee", fetcher: "ba-jp-gamekee" }
				]
		});

		// ── 抓取器登记 ──
		GACHA_FETCHERS["ba-cn"] = (url, signal, tz) => fetchBaCn(url, signal, tz);
		// 国际服默认 = GameKee（大陆可直达）；Nexon 官方降为备选（-nexon 后缀的抓取器键）
		GACHA_FETCHERS["ba-global"] = () => fetchGameKeeBa("global");
		// 旧备选标识的抓取器键保留：它仍是同一份 GameKee 逻辑，老配置若还带着
		// "ba-global:gamekee"（见 60-helpers.js 的 LEGACY_ALT_IDS）也不会抓不到东西。
		GACHA_FETCHERS["ba-global-gamekee"] = GACHA_FETCHERS["ba-global"];
		GACHA_FETCHERS["ba-global-nexon"] = (url, signal, tz) => fetchBaGlobal(url, signal, tz);
		GACHA_FETCHERS["ba-jp"] = (url, signal, tz) => fetchBaJpGacha(url, signal, tz);
		GACHA_FETCHERS["ba-jp-gamekee"] = () => fetchGameKeeBa("jp");
					// 蔚蓝国服：默认与卡池同 URL（维护公告含活动名），也可独立配置其他来源
EVENT_FETCHERS["ba-cn"] = {
				default: (url, signal, tz) => fetchBaCn(url, signal, tz)
			};
					// 蔚蓝国际服：默认与卡池同 URL（GameKee 同一份载荷含"国际服当期活动"）；备选 Nexon
EVENT_FETCHERS["ba-global"] = {
				default: () => fetchGameKeeBa("global"),
				"ba-global-gamekee": () => fetchGameKeeBa("global"),
				"ba-global-nexon": (url, signal, tz) => fetchBaGlobal(url, signal, tz)
			};
					// 蔚蓝日服：活动默认 = **官方公告**「イベント」条目（精到分钟，2026-11-26 审计 B ①）；
			// 备选 = GameKee「日服 卡池&活动」标题（日粒度，手动切回用；抓取器键 ba-jp-gamekee）
EVENT_FETCHERS["ba-jp"] = {
				default: (url, signal, tz) => fetchBaJpOfficialEvent(url, signal, tz),
				"ba-jp-gamekee": () => fetchGameKeeBa("jp"),
				"ba-jp-official": (url, signal, tz) => fetchBaJpOfficialEvent(url, signal, tz)
			};
