		//#region engine（core 对外唯一入口：createEngine）
		// core = 环境无关的"抓取 + 解析 + 缓存合并"逻辑。宿主（DSH 插件 / 浏览器扩展 / Windows /
		// Android / iOS / 鸿蒙）只需注入三样东西，然后读它返回的 Result JSON 画界面：
		//   transport: { fetchRaw(url, opts), fetchViaProxy(url, { referer, headers, body, noOrigin }) }
		//              noOrigin: true ⇒ 宿主代理**不发** Origin 头（DSH 侧拼成代理 URL 的 `&origin=0`，
		//              见 92-dsh-env.js / src/index.js；只有闪耀暖暖卡池侧用，2026-11-18）
		//   storage:   { get(key), set(key, value) }      —— 配置与缓存都走它（键名见 CONFIG_KEYS）
		//   now:       () => 毫秒时间戳（可注入 → 单测能固定时间）
		//   calendar:  true ⇒ 日历事实数组保留未来期与兑换阶段（支持的来源），默认保持当期面板语义
		//   timer:     { setTimeout, clearTimeout }（可选；不传就用宿主全局的）
		// 硬约束（交接文档 §13.3）：core 内部不得出现 window / document / Node API / 直接 fetch /
		// 直接 Date.now —— 全部经 15-env.js 的 coreEnv。违反此约束会让 Android/iOS/鸿蒙 无法嵌入。
		const ENGINE_SCHEMA_VERSION = 1;

		function createEngine(env) {
			const engineEnv = env || {};
			// 各平台自己实现这两个方法；缺省实现只保证"不崩"，不联网、不落盘
			const storage = engineEnv.storage || {
				async get() { return undefined; },
				async set() { /* 无存储：算完就返回，不持久化 */ }
			};
			// engine 会读取的存储键（宿主按自己的方式实现即可；读不到就用 DEFAULT_SETTINGS 的默认值）
			//   order / hidden / shown / removed / customEntries / customUrls / customEventUrls —— 配置
			//   lastData / lastRefresh / lastSource / lastVersion                            —— 缓存
			//   sourceHealth / healthCheckedAt                                               —— 自检产物
			//   （lastVersion = 产出该缓存的插件版本，用于"更新插件后首次启动强制刷新"，见 autoRefreshPlan）
			//   （自检产物**只由 selfCheck() 写**，与 refresh() 无关：前者是"逐个来源核对一遍"，
			//     后者是"数据轮转"。两者解耦后，健康数据不会因为刷新而显得更新。）
			//
			// ⚠️ 2026-10-03 修：这里**漏了 `shown`**，后果是「出厂默认隐藏的条目，勾上也不抓」。
			//    链路：设置页勾选 → 写入 `shown`（宿主表单）→ 面板直接读表单快照 `snapshot.value`，
			//    所以**行能显示出来**；但引擎的 `readSettings()` 走这份 `CONFIG_KEYS`，
			//    读不到 `shown`（永远回落到 DEFAULT_SETTINGS 的 `[]`）→ `isEntryHidden` 对
			//    `defaultHidden` 条目恒为 true → `getVisibleEntries` 里没有它 → **refresh 一轮
			//    一个请求都不给它发**。表现就是用户报的"勾了 p5x、点刷新，这条不刷新"。
			//    受影响的正是全部 `defaultHidden` 条目（历史上是 6 个：p5x / czn / ournotes /
			//    ddlezj / ournotes-global / bh3；2026-10-03 起 p5x 改为出厂可见，2026-11-19 起
			//    出厂隐藏 = 至少一侧未配置的 10 条 + 用户指定默认不展示的 hna / planet（2026-12-03），cytq 已恢复出厂展示）。
			//    防回归见 test/cases-rule-lint.mjs 的「DEFAULT_SETTINGS 的键必须都在 CONFIG_KEYS 里」。
			const CONFIG_KEYS = [
				"order", "hidden", "shown", "removed", "customEntries", "customUrls", "customEventUrls", "gameColors",
				// newPanel：实验特性「新日程面板」开关（默认 true）。**别漏**——漏了就是 2026-10-03 那个
				// 「勾了不生效」的复刻：设置页写进表单、面板却读不到。守卫见 test/cases-rule-lint.mjs。
				// newPanelMigrated：宿主一次性迁移标记（默认 false），引擎不消费它，但按约定列在这里
				// （配置键成套）。
				// tickerOn / tickerHours：按钮轮播的开关与范围。
				// remindOffGames：「到期提醒（送达）」的逐条目**取消列表**（轮播不读它；送达侧按它过滤，
				// 且「展示」是它的上位 —— 见 65-remind.js 的 remindGameAllowed）。
				// remindOn / remindEndNodes / remindStartNodes：「到期提醒（送达）」的总开关与两套节点（字符串）。
				// 三者都是 DEFAULT_SETTINGS 的键 ⇒ 必须在这里，否则上面的守卫会红。
				// refreshMigrated：刷新频率一次性迁移的标记（默认 false），引擎不消费它，但按约定列在这里
				// （配置键成套，同 newPanelMigrated）。
				// remindMigrated：提醒白名单 → 取消列表 的一次性迁移标记（默认 false），引擎同样不消费它，
				// 但必须成套（否则设置页写了、面板读不到；守卫见 test/cases-ticker.mjs）。
				"autoRefresh", "refreshMinutes", "refreshMigrated", "tickerOn", "tickerHours",
				// buttonTitle / tickerFormat / tickerRules：侧栏按钮文字自定义 + 轮播格式模板
				// + 高级（可选）的整行正则替换（2026-12-03）。面板侧读设置快照渲染，引擎本身
				// 不消费它们；但按契约三个键必须成套列在这里
				// （DEFAULT_SETTINGS 有 ⇒ 这里也要有，否则守卫红）。
				"buttonTitle", "tickerFormat", "tickerRules",
				"remindOffGames", "remindMigrated",
				"remindOn", "remindEndNodes", "remindStartNodes",
				// notifyName：通知身份名（应用名，默认「二游日历」）。设置页那一行窄输入框写它，
				// 宿主拿它给开始菜单快捷方式起名 / 写 DisplayName。**别漏** —— 与上面每个键同理。
				"notifyName",
				// starHintDismissed：设置页标题行 Star 指引的「已关闭」标记（默认 false = 显示）。
				// 设置页点 ✕ 写它；面板侧按同一份配置决定还显不显示。**别漏** —— 与上面每个键同理。
				"starHintDismissed",
				"newPanel", "newPanelMigrated", "lastData", "lastRefresh", "lastSource", "lastVersion",
				// sourceHealth：来源健康存档（**只有 selfCheck 写**、设置页「来源健康」读）。
				// 别漏 —— 与上面每个缓存键同理（漏了就是「写了却读不到」，见 test/cases-health.mjs）。
				// healthCheckedAt：最近一次自检的时间（毫秒；0 = 从未自检），设置页标题行拿它显示
				// 「上次自检 X 前」。与 sourceHealth 成对 —— 一个存内容、一个存"这份内容多旧"。
				"sourceHealth", "healthCheckedAt"
			];

			// 读取配置（缺失项回落到 10-config.js 的 DEFAULT_SETTINGS）
			async function readSettings() {
				const out = { ...DEFAULT_SETTINGS };
				for (const k of CONFIG_KEYS) {
					const v = await storage.get(k);
					if (v !== undefined && v !== null) out[k] = v;
				}
				return out;
			}

			// 解析器版本号（代码元信息，不随缓存走）：无服务端分发时用来定位
			// 「坏了的是哪个版本的用户、哪个源」（交接文档 §13.4）。自定义条目没有维护中的解析器，故不出现在这里。
			function parserVersionsOf(entries) {
				const out = {};
				for (const e of entries) if (typeof e.parserVersion === "number") out[e.id] = e.parserVersion;
				return out;
			}

			// 记录归一：**Result JSON 的形状必须固定**（这才是"冻结契约"）——
			// 内容字段无论抓没抓到都存在（缺就是空串），消费方不必到处 `?? ""`；
			// 状态字段永远在（gachaFail / eventFail / okAt，可选 gachaStale / eventStale / skipped）。
			// 判断"是没抓到还是源站没内容"要把内容字段与 gachaFail/gachaStale 一起看。
			// `eventClaimDates` = 明日方舟「奖励领取（兑换）截止」窗口（只给提醒侧，显示不读它）。
			// 它必须在这里登记，否则 normalizeRecord 会把这个键**丢掉** ⇒ lastData 里只剩「活动结束」
			// 一个 deadline（"刷新过一次之后两个都会响"就不成立了）。
			// `eventShow` = **只给显示**的事项名（兑换期 ⇒「<去重后的活动名> 兑换截止」；活动期没有这个键）。
			// 同样要登记，否则持久化时被过滤 ⇒ 面板那一行退回活动名（`event` 本身不动）。
			// `eventHoverExtra` = **只进提示框**的提示行（`活动标签` ⏎ `… 兑换截止   档期` 每两条一组；
			// 没有兑换期就没有这个键，归一后是空串）。不登记就会被静默丢掉 ⇒ 沿用旧值时提示框少一行。
			const CONTENT_FIELDS = [
				"banner", "roles", "bannerDates", "bannerDatesRaw", "bannerHover",
				"event", "eventDates", "eventDatesRaw", "eventClaimDates", "eventShow", "eventHoverExtra", "eventHover"
			];
			// ⚠️ `gacha` / `events`（数据层数组，P1）**不在这张表里**：这张表只收字符串，数组走
			// normalizeRecord 里单独的数组分支（见那里的说明）。两张表必须成套 —— 数组漏了就是静默丢字段。
			function normalizeRecord(rec, name) {
				const src = rec || {};
				const out = { name: name || src.name || "" };
				for (const f of CONTENT_FIELDS) out[f] = typeof src[f] === "string" ? src[f] : "";
				// ── 数据层数组（P1，2026-11-07）：**必须单独一个分支** ────────────────────
				// 上面那行只收字符串，数组会被削成空串（`typeof [] === "object"` ⇒ 走 else）。
				// 这正是任务书点名的坑：漏了它，`gacha` / `events` 在 getCached() 往返、隐藏条目
				// 搬运、以及宿主重读缓存这三条路径上全部静默丢失 —— 而面板看不出来（P1 显示层还不读它们）。
				// 归一只做最少校验：非对象元素丢弃、ts 必须是 number 否则 null（见 50-refresh.js 的
				// `dataArray*ItemOf`）；缺字段（没有这个数组）⇒ 空数组，形状固定。
				out.gacha = dataArrayGachaListOf(src.gacha);
				out.events = dataArrayEventListOf(src.events);
				// 老缓存的 fail 是**字符串**（"event-down" / "no-match" / 错误原文）：必须在这里就归一成
				// { kind, reason }，否则按契约实现的其它消费者（扩展/CLI）用 isDown() 会把字符串判成成功
				// （"失败被错显成未公布"）。键名与值域不变，不需要升 schemaVersion。
				out.gachaFail = normalizeFail(src.gachaFail);
				out.eventFail = normalizeFail(src.eventFail);
				out.gachaStale = !!src.gachaStale;
				out.eventStale = !!src.eventStale;
				if (src.skipped) out.skipped = true;
				out.okAt = typeof src.okAt === "number" ? src.okAt : 0;
				return out;
			}

			// 上次结果（Result JSON 形态；没有缓存时 games 为空对象，UI 直接显示静态默认值即可）
			async function getCached() {
				const raw = await storage.get("lastData");
				const parsed = raw ? parseJsonStr(raw, {}) : {};
				const byId = parsed && typeof parsed === "object" ? parsed : {};
				const games = {};
				// 老缓存也补齐成同一形状（缺字段填空串）——消费方只需认一种形状
				for (const [id, rec] of Object.entries(byId)) games[id] = normalizeRecord(rec, rec && rec.name);
				const at = await storage.get("lastRefresh");
				const entries = getAllEntries(await readSettings());
				return {
					schemaVersion: ENGINE_SCHEMA_VERSION,
					refreshedAt: Number(at) || 0,
					parserVersions: parserVersionsOf(entries),
					games
				};
			}

			// 条目元信息（名字 / 图标 / 来源标签 / 可选来源清单 / 静态默认值 / 是否隐藏）。
			// 各平台 UI 用它画列表；**不含抓取结果**（结果在 getCached() / refresh() 里）。
			async function listGames() {
				const s = await readSettings();
				return getAllEntries(s).map((g) => ({
					id: g.id,
					name: g.name,
					icon: g.icon,
					source: g.source,
					eventSource: g.eventSource,
					altSources: (g.altSources || []).map((a) => ({ label: a.label, value: altSourceId(a) })),
					eventAltSources: (g.eventAltSources || []).map((a) => ({ label: a.label, value: altSourceId(a) })),
					custom: !!g.custom,
					hidden: isEntryHidden(g, s),
					defaults: {
						banner: g.banner || "",
						roles: g.roles || "",
						bannerDates: g.bannerDates || "",
						event: g.event || "",
						eventDates: g.eventDates || "",
						// 数据层数组（P1）：条目的**出厂默认值**里没有"池/活动"这回事 ⇒ 恒为空数组。
						// 登记在这里是为了让 "defaults 里有哪些内容字段" 与 Result JSON 的
						// normalizeRecord 口径成套（漏一处 = 消费方拿到的形状不一致）。
						gacha: [],
						events: []
					}
				}));
			}
