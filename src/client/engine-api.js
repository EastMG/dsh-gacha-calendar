			// —— 环境注入：把宿主给的三样东西接到 coreEnv（15-env.js）——
			// 必须放在 core 段之后：coreEnv 是 let 声明，提前调用会踩 TDZ。
			// 保存成本引擎自己的一份（含**完整的** timer 默认实现），并在每个公开方法入口重新注入：
			// coreEnv 是模块级单例，同一进程里建第二个引擎会把它覆盖；不重注入就会出现
			// "第一个引擎的时钟/传输/计时器被第二个引擎偷走"（安静串台，最难查）。
			const DEFAULT_TIMER = {
				setTimeout: (fn, ms) => setTimeout(fn, ms),
				clearTimeout: (id) => clearTimeout(id)
			};
			const ENGINE_ENV = {
				transport: engineEnv.transport,
				calendar: engineEnv.calendar === true,
				now: engineEnv.now || (() => Date.now()),
				// 补全默认实现：宿主只注入 setTimeout 时，clearTimeout 也必须是配套的那一个
				timer: { ...DEFAULT_TIMER, ...(engineEnv.timer || {}) }
			};
			function useEnv() {
				setCoreEnv(ENGINE_ENV);
			}
			useEnv();

			// 抓取一轮：读配置 → 逐条抓取（卡池/活动各自独立）→ 与上次缓存按列合并 →
			// 写回缓存 → 返回 Result JSON（这就是"产品接口"，各平台 UI 只读它）。
			// ⚠️ 它**只管数据轮转**：只写 lastData / lastRefresh / lastSource / lastVersion。
			// 来源健康（sourceHealth / healthCheckedAt）与它**彻底无关** —— 那是「立即检查」
			// （selfCheck）的产物，写入口只有那一个（见下面 selfCheck 那段的说明）。
			// 在途保护：同一引擎并发调用时复用同一轮（否则两轮各自无条件写缓存，慢的那轮会用更旧的数据
			// 盖掉快的那轮，而 lastRefresh 却是更晚的时间戳 = "旧内容配新时间"）。
			let refreshInFlight = null;
			// 来源健康存档的"最近一次读/写是否失败"（内存值：不落盘、不弹 UI、不影响返回值）。
			// ⚠️ 2026-10-28 用户决策：健康记录**只由「立即检查」（selfCheck）写**，面板刷新完全不碰它 ——
			// 刷新做的是"数据轮转"（lastData），它不检查来源；把健康挂在自动刷新上，会让一份很久
			// 没检查过的健康数据被每轮刷新"顺带"写成刚更新过的样子。
			// 所以这个标记也**只有 selfCheck 设置/清除**（refresh 的函数体里连这个键的名字都不出现）。
			// 历史背景（保留）：用户真机截图（2026-10-28）面板底栏「刷新失败：
			// settings-write-rejected:sourceHealth」，而那一轮抓取其实是**成功**的 —— 宿主拒绝写这个
			// 键（例如宿主进程还是旧 schema）不该让一次抓取/自检整次失败。失败原因留在这里，只供设置页
			// 健康卡的空状态说清"写了但被拒"（见 84-settings-page.js），不参与任何判定。
			let healthSaveError = "";
			function refresh() {
				useEnv();
				if (refreshInFlight) return refreshInFlight;
				refreshInFlight = (async () => {
					const s = await readSettings();
				// 只抓"选中展示"的条目（getVisibleEntries = 全部 - hidden）：
				// 面板本就只渲染可见条目（80-components 用同一个函数），抓隐藏条目是**纯浪费**——
				// 每轮都为它们发请求、解析、写缓存（自定义条目 404 还会一直计入失败统计）。
				// 隐藏条目的**旧数据原样保留**，所以取消隐藏时仍能立刻看到上次内容（见下面 forEach 的 else 支）。
				//
				// ⚠️ 索引必须**按 id 映射**，不能用 `entries.indexOf(e)`：
				// `getVisibleEntries(s)` 内部自己又调了一次 `getAllEntries(s)`，返回的是**另一批对象**，
				// 与这里的 `allEntries` 元素不是同一个引用 → `indexOf` 恒为 -1 →
				// `result.results[-1]` 是 undefined → 刷新直接抛 TypeError。
				// （2026-10-01 实测踩到：**没有隐藏条目的用户一刷新就崩**，正是最普遍的那种配置。）
				const allEntries = getAllEntries(s);
				const entries = getVisibleEntries(s);
				const resultByIndex = new Map(entries.map((e, i) => [e.id, i]));
				const result = await refreshAll(entries, s, engineEnv.refreshBudgets);
				const prev = await getCached();
				const games = {};
				allEntries.forEach((e) => {
					const i = resultByIndex.get(e.id);
					if (i === void 0) {
						// 隐藏（未选中展示）→ 本轮**不抓、也不判定**，但要把两件事分开处理：
						//
						// · **内容字段与 okAt 原样保留** —— 取消隐藏时仍能立刻看到上次内容（既有体验）。
						// · **失败状态（gachaFail/eventFail）与 stale 标记一律清空** ——
						//   隐藏期间我们**没有发起请求**，所以"失败"这个判断**根本不成立**：
						//   保留一个未经验证的旧失败等于在说谎。更要命的是它会被**冻结**：
						//   这里只做 `normalizeRecord(prev.games[e.id])` 的搬运、从不重新判定，
						//   于是那条失败原因会一直是"隐藏前最后一次抓取"留下的值——
						//   实测：源站恢复后连刷 3 轮，隐藏记录里的 `抓取异常` 依然不动。
						//   后果：用户取消隐藏后，会先看到一条**可能早已过期**的失败原因。
						//   （2026-10-01 用户追问"失败原因是哪来的"后定为方案 B。）
						const kept = prev.games[e.id];
						const blank = { ...(kept || {}) };
						delete blank.gachaFail;
						delete blank.eventFail;
						delete blank.gachaStale;
						delete blank.eventStale;
						games[e.id] = normalizeRecord(blank, e.name);
						return;
					}
					const r = result.results[i] || { reason: "skipped" };
					// meta = 归一时要用的**条目元信息**（不是抓取结果）：`id` 生成数组元素的稳定 key
					// （`<id>:gacha:<i>`）、`tz` 记进元素让下游知道那串时间按哪个墙钟读（见 50-refresh.js
					// 的「数据层数组」region）。`e` 就是本轮这个条目的声明，id/tz 都在它身上。
					const rec = mergeEntryRecord(r, prev.games[e.id], nowMs(), { id: e.id, tz: e.tz || "" });
					if (r.reason === "skipped") rec.skipped = true;
					// 统一成固定形状（内容字段缺失填空串）——见 engine-head.js 的 normalizeRecord
					games[e.id] = normalizeRecord(rec, e.name);
				});
				await storage.set("lastData", JSON.stringify(games));
				await storage.set("lastRefresh", result.at);
				await storage.set("lastSource", result.status === "ok" ? "web" : "none");
				// 版本哨兵：只要这一轮**真的抓到了东西**（okCount > 0）就记当前插件版本。
				// 为什么不要求"整轮全绿"：长期挂掉的源（最常见的是用户自己填错的自定义条目）会永远失败，
				// 那样哨兵永远盖不上章 → 每次启动都强制刷一次（实测踩到：3 个自定义条目 404，11 个内置源全绿）。
				// 为什么不无条件写：整轮全失败（断网/全局故障）时不盖章 → 下次启动自动重试。
				if (result.okCount > 0) await storage.set("lastVersion", PLUGIN_VERSION);
				return {
					schemaVersion: ENGINE_SCHEMA_VERSION,
					refreshedAt: result.at,
					parserVersions: parserVersionsOf(entries),
					games
				};
				})();
				return refreshInFlight.finally(() => { refreshInFlight = null; });
			}

			// 解析器自检（交接文档 §13.4）：对每个条目的两侧来源各跑一次，报告「解析出什么 / 报错原因」。
			// 用途：源站改版时快速定位「哪个源解析出 0 条、哪个源 403/超时」——各平台都能调用
			// （将来扩展里做「自检」按钮、CLI、CI 都行）。
			//
			// **自检是来源健康的唯一写入口**（2026-10-28 用户决策）：它只写两笔设置 ——
			// `sourceHealth`（逐源累积存档，内容真的变了才写）与 `healthCheckedAt`（本次自检时间，
			// 每次都写）。**缓存与配置一个字不动**：不写 lastData / lastRefresh / lastSource /
			// lastVersion，也不改任何用户设置。
			//
			// 口径与刷新一致：**只自检"选中展示"的条目**（同 getVisibleEntries）。
			// 理由：自检的用途是"定位当前实际在用的源"，而隐藏条目既不在面板显示、也不参与刷新；
			// 把它们一起报出来只会让结论里混进与当前无关的失败（如已隐藏的自定义条目 404）。
			// 隐藏条目的**旧健康记录**则原样保留（keepIds 用全量条目，见下面那段）。
			async function selfCheck(options) {
				useEnv();
				// `options.timeoutMs` = **每条条目的预算**（毫秒）。语义变更说明（2026-11-17）：
				// 旧调度模型下它是"整轮共用的 deadline"（所有条目共享同一个到点时刻）；调度层改成
				// 「池化 + 每条目自己的预算」后（见 50-refresh.js 的 REFRESH_ENTRY_TIMEOUT_MS 与
				// runEntriesWithDeadline），同一个参数表示"每一条从开始执行起的预算"——到点只把该条
				// 还没回来的侧记「超时」，整轮结束由 REFRESH_HARD_CAP_MS 兜底。
				const timeoutMs = (options && options.timeoutMs) || REFRESH_ENTRY_TIMEOUT_MS;
				const s = await readSettings();
				const entries = getVisibleEntries(s);
				const targets = entries.map((e) => ({
					...e,
					url: getEntryUrl(s, e.id, e.url),
					eventUrl: getEntryUrl(s, e.id, e.eventUrl, "eventUrl"),
					allowGenericGacha: !!e.custom || isCustomSource(s, e.id),
					allowGenericEvent: !!e.custom || isCustomSource(s, e.id, "eventUrl")
				}));
				// 与刷新同一套调度兜底（并发上限 / 每条目预算 / 整轮硬上限 / 瞬时失败重试）：
				// transport 不理会 signal 时，自检也不会永远转圈
				const results = await runEntriesWithDeadline(targets, { entryTimeoutMs: timeoutMs });
				// 一侧的结论：ok=有内容；nomatch=抓到页面但没当期内容；down=抓取/解析报错；
				// unconfigured=该侧压根没配来源（合法状态，**不算失败**——面板把它当"没这回事"，
				// 自检也必须同口径：单列一类，否则"没配"会混进"报错"数字里，用户去修也无从下手）
				const describe = (kind, fail, data, url) => {
					if (!url) return { state: "unconfigured", reason: "未配置来源", text: "未配置来源" };
					const f = normalizeFail(fail);
					if (!f) {
						const text = kind === "gacha"
							? [data.roles || data.banner, data.bannerDates].filter(Boolean).join(" / ")
							: [data.event, data.eventDates].filter(Boolean).join(" / ");
						return { state: "ok", reason: "", text: text || "解析结果为空" };
					}
					// 状态词写成「无匹配/未公布」：既说清"解析没命中"，也保留面板那边的"未公布"口径
					if (f.kind === "nomatch") return { state: "nomatch", reason: "", text: "无匹配/未公布" };
					return { state: "down", reason: f.reason || "抓取异常", text: "抓取失败：" + (f.reason || "抓取异常") };
				};
				const games = {};
				const summary = { ok: 0, nomatch: 0, unconfigured: 0, down: 0 };
				entries.forEach((e, i) => {
					const r = results[i] || {};
					const d = r.data || {};
					const t = targets[i] || {};
					const gacha = describe("gacha", r.gachaFail, d, t.url);
					const event = describe("event", r.eventFail, d, t.eventUrl);
					games[e.id] = { name: e.name, parserVersion: e.parserVersion, custom: !!e.custom, gacha, event };
					for (const side of [gacha, event]) summary[side.state]++;
				});
				const problems = [];
				for (const [id, v] of Object.entries(games)) {
					const bad = [];
					if (v.gacha.state !== "ok") bad.push("卡池 " + v.gacha.text);
					if (v.event.state !== "ok") bad.push("活动 " + v.event.text);
					// 内部 id 只对自定义条目有意义（用户要靠它区分自己加的条目）；内置条目写游戏名即可
					if (bad.length) problems.push(`${v.name}${v.custom ? `(${id})` : ""}: ${bad.join("；")}`);
				}
				const at = nowMs();
				// ── 来源健康（待办第 3 项）：**唯一写入口**就在这里 ──────────────────────────
				// 解耦前这段在 refresh() 里（每轮自动刷新顺手写一笔），后果是：手动自检抓了却不留痕，
				// 而健康数据反过来只随自动刷新更新 ⇒ "界面显示刚刚成功、其实很久没自检过"。
				// 现在只写**两个独立键**，lastData 的字段与口径一个字都不动（它是渲染的唯一数据源，
				// 也是对外冻结的 Result JSON 契约）：
				//   · `sourceHealth`     —— 逐源累积存档，**内容真的变了才写**（省一次 1.4~3.6s 宿主往返）；
				//   · `healthCheckedAt`  —— 本次自检时间，**每次都写**（内容没变的轮次也得留下"刚检查过"
				//     的痕迹；它同时保证设置页的表单订阅收到推送 ⇒ 卡片在自检跑完立刻刷新）。
				// 判定全在 60-helpers.js 的纯函数里，这里只做"读旧存档 → 折算本轮结论 → 写回"三步；
				// 存档坏了 parseSourceHealth 会当空表。折算口径与解耦前 refresh() 里那段**逐字相同**：
				//   · rounds 用**生效的**地址（含用户在设置页填的 customUrls / customEventUrls），
				//     与上面 targets 的构造口径完全一致 —— 否则"用户给没有活动侧的条目补了一条活动
				//     地址"会被算成"没配活动侧"，进而低估 items / 误判成 nomatch；
				//   · keepIds 用**全量**条目（含隐藏的）：隐藏条目这轮没抓 ⇒ 旧记录原样保留，
				//     已删除的条目从存档里丢掉。
				const healthRounds = entries.map((e, i) => sourceHealthRoundOf(
					{
						id: e.id,
						url: getEntryUrl(s, e.id, e.url),
						eventUrl: getEntryUrl(s, e.id, e.eventUrl, "eventUrl")
					},
					results[i] || { reason: "skipped" }
				));
				// ⚠️ 整段是**尽力而为**：读不到旧存档 / 写不进新存档都**不许**让自检抛错、
				// 不许吞掉报告（报告是这次操作的主产物）。失败只留内存标记 healthSaveError，
				// 供设置页空状态说清"写了但被拒"。
				try {
					// 读旧存档只读一次：既交给 sourceHealthUpdateOf 折算，也交给 sourceHealthSameOf 比较
					const prevHealthRaw = await storage.get("sourceHealth");
					const health = sourceHealthUpdateOf(
						prevHealthRaw,
						healthRounds,
						at,
						getAllEntries(s).map((e) => e.id)
					);
					// health 里带 `checkedIds`（本次自检**真正跑过**的条目 id，2026-11-18）：它跟着同一个
					// JSON 一起落盘（sourceHealthUpdateOf 产出，这里原样写），卡片据此区分「未检查」与
					// 「上次自检时被隐藏」—— 不新增存储键，也不改任何缓存。
					// 只有**内容真的变了**才写这一笔（比较见 60-helpers.js 的 sourceHealthSameOf：
					// 忽略顶层 at / 记录 at / okAt 这三处"本轮时间戳"，否则每次自检都不同 = 等于没优化）。
					if (!sourceHealthSameOf(prevHealthRaw, health)) {
						await storage.set("sourceHealth", JSON.stringify(health));
					}
					// 自检时间**每次都写**（理由见上面那段）—— 它也是这次自检在"内容没变"时
					// 唯一会落盘的键。
					await storage.set("healthCheckedAt", at);
					// 走到这里 = 存档已与本次结论一致（写成功，或本来就不用写）⇒ 清掉上一次的失败标记。
					// 必须清：否则宿主修好之后空状态会一直说"暂时无法保存"。
					healthSaveError = "";
				} catch (err) {
					// 吞掉：不 rethrow、不改报告、不动缓存与配置（它们这次**根本没写**）。
					// 诊断只进内存 + 控制台，不弹 UI —— 自检报告不许因此变成失败。
					healthSaveError = String((err && err.message) || err);
					try { console.warn("[gacha-calendar] 来源健康存档读取/写入失败（不影响自检报告）", healthSaveError); } catch { /* ignore */ }
				}
				return { at, total: entries.length, summary, problems, games };
			}

			// 测试出口：给回归脚本用。**如实暴露**（不做隐藏门控/环境变量开关）：
			// 它只是内部函数的引用、不含任何数据，而"测试看得见、生产看不见"两套行为反而更容易埋坑；
			// 各平台的 UI 只应使用 createEngine 返回的公开方法。
			const __test = {
				fetchEntry,
				resolveSide,
				mergeEntryRecord,
				buildScrapeInfo,
				entryFailParts,
				sideFailText,
				normalizeFail,
				normErr,
				isDown,
				isNomatch,
				refreshAll,
				gachaFetcherFor,
				eventFetcherFor,
				normalizeSourceId,
				altSourceId,
				// 来源健康（待办第 3 项）：读存档 / 单轮结论 / 单源累积 / 一轮更新 / 给 UI 的每源状态 /
				// 语义比较（决定要不要写那一笔设置）
				parseSourceHealth,
				sourceHealthRoundOf,
				sourceHealthNextOf,
				sourceHealthUpdateOf,
				sourceHealthSameOf,
				sourceHealthOf,
				getEntryUrl,
				isCustomSource,
				readSettings,
				getCached,
				listGames,
				GACHA_FETCHERS,
				EVENT_FETCHERS,
				SOURCES,
				DEFAULT_SETTINGS,
				// 启动自动刷新判定（纯函数）与当前插件版本（注入自 package.json）：回归脚本据此验收
				autoRefreshPlan,
				formRejectHint,
				PLUGIN_VERSION
			};

			return {
				schemaVersion: ENGINE_SCHEMA_VERSION,
				listGames,
				getCached,
				refresh,
				selfCheck,
				// 来源健康存档最近一次读取/写入是否失败（"" = 正常）。**只读内存值**：不落盘、
				// 不产生 IO、不参与任何判定 —— 设置页健康卡的空状态用它区分「从没刷过」与
				// 「写了但被宿主拒绝」，见 84-settings-page.js。别的平台宿主可以不实现。
				healthSaveError() { return healthSaveError; },
				__test
			};
		}
		//#endregion
