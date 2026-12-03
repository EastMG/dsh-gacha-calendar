		//#region config
		const NS = "gacha-calendar";
		// 本插件在 profile 里的条目 id 候选（用于解析设置表单，见 92-dsh-env.js 的 resolveSettingsEntryId）。
		// DSH 0.1.7 起设置文档按**条目 id**寻址，而"插件名/条目 id/包名"三者未必同名：
		//   · cordis.patch.yml 里是 id: gacha-calendar（我们自己的 insert 声明）
		//   · 包名是 dsh-gacha-calendar
		// 所以不写死单一字符串，按顺序试，谁能拿到表单就用谁。
		const SETTINGS_ENTRY_IDS = [NS, "dsh-gacha-calendar"];
		// 刷新频率选项：按天（存分钟），与 host 端 Config.refreshMinutes 对应。
		// 档位对齐常见版本周期：14/21/28/35/42 天 —— 15≈蔚蓝档案的 14 天轮换、21=1999 半版本/3.6 整版本
		// 与异环当期、30≈方舟月度、42=米系与 1999 的整版本
		// ⚠️ `minutes: 0` = 「启动时」：只在面板挂载（DSH 启动 / 页面加载）时刷一次，运行期**不排**定时器
		//（判定见 60-helpers.js 的 autoRefreshPlan；0 不再是「关闭」，脏值/负数才是）。
		// 放最前是因为它最省流量，而且**出厂默认就是这一档**（2026-10-31 起，见 DEFAULT_SETTINGS.refreshMinutes = 0）。
		const REFRESH_OPTIONS = [
			{ label: "启动时", minutes: 0 },
			{ label: "1 天", minutes: 1 * 24 * 60 },
			{ label: "5 天", minutes: 5 * 24 * 60 },
			{ label: "7 天", minutes: 7 * 24 * 60 },
			{ label: "15 天", minutes: 15 * 24 * 60 },
			{ label: "21 天", minutes: 21 * 24 * 60 },
			{ label: "30 天", minutes: 30 * 24 * 60 },
			{ label: "42 天", minutes: 42 * 24 * 60 }
		];
		// 按钮轮播的范围选项（小时）：12 / 24 / 48 / 72；“关闭”由 tickerOn 开关负责，不是一个档位。
		// 默认 72 —— 周末没盯、周一回来才发现池子昨晚已经关了，是最常见的漏看场景。
		const TICKER_OPTIONS = [
			{ label: "12 小时", hours: 12 },
			{ label: "24 小时", hours: 24 },
			{ label: "48 小时", hours: 48 },
			{ label: "72 小时", hours: 72 }
		];
		const DEFAULT_SETTINGS = {
			autoRefresh: true,
			// 出厂默认 = 0（「启动时」）：每次 DSH 启动 / 页面加载刷一轮，运行期不排定时器。
			// 老配置（含旧默认 1440 = 1 天）由宿主**无条件**迁到 0，迁移标记见下面的 refreshMigrated
			// （实现见 src/index.js 的 migrateRefreshOnce：不看旧值）。
			refreshMinutes: 0,
			// 刷新频率一次性迁移的标记（默认 false = 还没迁）。宿主只在这个标记不是 true 时动手一次：
			// 同一笔写入 { refreshMinutes: 0, refreshMigrated: true }（不看旧值，用户选过的档也改成启动时）。
			// 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 与 src/index.js 的 schema 里
			// （三处齐的守卫见 test/cases-refresh.mjs 与 test/cases-rule-lint.mjs）。
			refreshMigrated: false,
			// 按钮轮播总开关：false = 不轮播、窄侧栏也不出红点。默认开，开箱就能看出"有事要来了"。
			// 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 里（守卫见 test/cases-rule-lint.mjs）。
			tickerOn: true,
			// 按钮轮播的范围（小时）：12 / 24 / 48 / 72，默认 72。老配置残留的 0 由 tickerRangeOf 归一。
			// 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 里（守卫见 test/cases-rule-lint.mjs）。
			tickerHours: 72,
			// **侧栏按钮文字**（2026-12-03 用户需求①）：默认「二游日历」。
			// 只改**侧栏按钮**那一处 —— 面板内标题 / 设置页标题 / 宿主槽位 label（tooltip）仍用
			// SETTINGS_SECTION_LABEL（80-shared-ui.js），不读这个键。空 / 全空白 / 超长 / 控制字符的
			// 归一在 60-helpers.js 的 buttonTitleOf（设置页与按钮共用同一处，默认值就是这里的默认值）。
			// 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 与 src/index.js 的 schema 里
			// （三处齐的守卫见 test/cases-sidebar-custom.mjs 与 test/cases-rule-lint.mjs）。
			buttonTitle: "二游日历",
			// **轮播格式模板**（2026-12-03 用户需求②，晚间改为变量写法；2026-12-04 变量名改 CamelCase）：
			// 默认 "%Name% · %Status%"。模板里的 `%变量%` 由 60-helpers.js 的 tickerFormatVarsOf /
			// tickerFormatApplyOf 展开（**变量名大小写不敏感**，老写法 %name% 仍可用）：
			//   %Name% %Status% %StatusFull% %Game% %Side% %Kind% %Days% %Hours% %Mins% %Remain%
			//   %Date% %Weekday% %Month% %Day% %Today% %StartTime% %EndTime% %StartClock% %EndClock%；
			// 修饰符 `%Name%#8`（只留前 8 码点）/ `%Name%!`（去掉末尾括号内容与标点）。
			// 默认模板的输出与旧版（名称 + " · " + 状态）**逐字相同**。归一在 tickerFormatOf
			// （trim / 空 ⇒ 默认 / 超长截断 200 码点）；默认值必须与 60-helpers.js 的
			// TICKER_FORMAT_DEFAULT 及 src/index.js 的 schema 逐字一致。
			// 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 与 src/index.js 的 schema 里
			// （三处齐的守卫见 test/cases-sidebar-custom.mjs）。
			tickerFormat: "%Name% · %Status%",
			// **轮播文本正则替换 —— 高级（可选）**（2026-12-03 用户需求）：JSON 字符串
			// `[{"find":"…","replace":"…"}]`，默认空串 = 不替换。正则作用于模板展开后的**整行**，
			// 按顺序全局替换。解析 / 应用在 60-helpers.js（tickerRulesParseOf / tickerRuleApplyOf），
			// 设置页只负责增删改；**不提供预设规则库**（第一版的按钮堆已被用户否掉）。
			// 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 与 src/index.js 的 schema 里。
			tickerRules: "",
			// 「到期提醒（送达）」总开关：**默认开**（用户 2026-10-27 认可"开箱即用"）。
			// 真正的送达在宿主半边（src/index.js 的定时器 + 系统通知），面板只读写这个开关。
			// 节点用**字符串**存（"72,24,6,2"），避开 array 值在设置表单里的兼容问题；
			// 设置页是**胶囊**（实际只显示结束一行，开始那行已注释；可多选，点一下写回归一化后的串）。
			// 判定：显式空串 ⇒ 该方向不提醒（用户把胶囊全点掉）；键缺失 / 内容非法 ⇒ 回落默认
			// （见 65-remind.js 的 remindNodesOf ①②），两种"没有档位"不混。
			// 三个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 与 src/index.js 的 schema 里
			// （守卫见 test/cases-rule-lint.mjs 与 test/cases-remind.mjs）。
			remindOn: true,
			// 结束节点（小时）：结束后 3 天 / 1 天 / 6 小时 / 2 小时 —— 同一件事只发最紧急的那一档。
			remindEndNodes: "72,24,6,2",
			// 开始节点（小时）：开始前 1 天 / 2 小时。
			remindStartNodes: "24,2",
			// 通知身份名（应用名）：默认「二游日历」。空 / 非法 ⇒ 回落这个默认值，
			// 清洗规则在 65-remind.js 的 notifyNameOf（宿主 / core / 设置页共用那一处）。
			// 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 与 src/index.js 的 schema 里
			// （三处齐的守卫见 test/cases-remind.mjs ⑭）。
			notifyName: "二游日历",
			// 「到期提醒（送达）」的逐条目**取消列表**（不属于轮播）。语义 = 黑名单：
			// 出厂 `[]` ⇒ **每个条目都默认勾选**；列表里只装用户**手动取消**的那几条。
			// ⚠️ 「展示」是提醒的**上位**：生效提醒 = 条目**展示中** ∧ 不在本列表
			// （判定唯一实现在 65-remind.js 的 remindAllowedTickOf / remindGameAllowed，送达侧只调它）。
			// 所以展示关着的条目**不进**这个列表，设置页也不写它 ⇒ 重新打开展示就自动回到勾选
			// （"恢复勾选"是 isEntryHidden 判出来的，不是把旧值搬回去）。
			remindOffGames: [],
			// 「提醒」白名单 → 取消列表的**一次性迁移标记**（默认 false = 还没迁）。
			// 宿主只在这个标记不是 true 时动手一次（见 src/index.js 的 migrateRemindOnce）：
			//   旧 `remindGames`（白名单 id 数组）存在 ⇒ 同一笔写 { remindOffGames: 全部条目 id − 旧白名单,
			//   remindMigrated: true }；旧配置里根本没有这个键 ⇒ 只写标记（出厂 [] 已经是「全部勾选」）。
			// 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 与 src/index.js 的 schema 里
			// （三处齐的守卫见 test/cases-ticker.mjs 与 test/cases-rule-lint.mjs）。
			remindMigrated: false,
			order: null,
			lastRefresh: 0,
			lastSource: "none",
			// 最近一次联网抓取的解析结果（JSON：{ [gameId]: {banner,bannerDates,roles,event,eventDates} }）
			lastData: "",
			// 来源健康存档（JSON：{ v, at, sources: { [id]: { at, okAt, items, error,
			// failStreak, nomatchStreak, nomatchSince } } }）：**由「立即检查」（selfCheck）累积写回**，
			// 与面板刷新**彻底无关**（刷新只写 lastData / lastRefresh …，2026-10-28 用户决策）。
			// 设置页的「来源健康」只读它（纯函数 sourceHealthOf，60-helpers.js）。
			// **刻意与 lastData 分开**：lastData 是渲染的唯一数据源（形状是冻结契约），
			// 健康是跨轮累积的历史状态 —— 混进去会同时污染渲染与对外 Result JSON。
			// 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 与 src/index.js 的 schema 里
			// （三处齐的守卫见 test/cases-health.mjs）。
			sourceHealth: "",
			// 最近一次「立即检查」跑完的时间（毫秒时间戳；0 = 从未自检）。
			// **每次自检都写**（不管 sourceHealth 的内容变没变）—— 内容存档只在变化时写，
			// 所以它不能拿来当"上次自检"；设置页标题行显示的「上次自检 X 前」只读这个键，
			// 而这份数据有多旧正是解耦后必须让人看见的东西。
			// 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 与 src/index.js 的 schema 里。
			healthCheckedAt: 0,
			// 每游戏主题色覆盖：{ id: "#rrggbb" }（空 = 用出厂色 / 名字哈希），由设置页的取色器写入
			gameColors: "{}",
			// 不展示的条目 id 列表（设置页开关）；出厂默认隐藏见条目的 `defaultHidden` 字段
			hidden: [],
			// 用户**明确打开**的条目 id 列表 —— 用来覆盖条目的出厂 `defaultHidden`。
			// 为什么不把默认隐藏项直接塞进 `hidden`：那样老用户（配置已存了 hidden=[]）不会生效，
			// 而且用户勾上以后无法区分"是默认值还是我开的"。三态判定见 60-helpers.js 的 isEntryHidden。
			shown: [],
			// 已删除的条目 id 列表（内置条目删除后记录，避免下次加载复活）
			removed: [],
			// 自定义爬取地址（JSON：{ [gameId]: "url" }，覆盖内置 url；空串 = 用默认）
			customUrls: "{}",
			// 自定义活动来源地址（JSON：{ [gameId]: "url" }，覆盖内置 eventUrl）
			customEventUrls: "{}",
			// 自定义条目（JSON 数组，字段与 SOURCES 一致）
			customEntries: "[]",
			// 【实验特性】新「二游日历」面板视图，**默认开启**（2026-10-28 用户定：默认值改成开）。
			//   false / 未设置 → 面板完全走原来的六列表格渲染（与历史行为一字不差）；
			//   true           → 换成按紧迫度排序的日程列表（四格摘要 + 筛选 + 分区）。
			// 开关在设置页「自动刷新」那块下面；想回退关掉即可，原渲染路径一行未动。
			// 老用户（存过 false 的）由宿主的**一次性迁移**改成开：见 src/index.js 的
			// migrateNewPanelOnce —— 迁移后用 `newPanelMigrated` 记住，之后用户自己关掉不会再被覆写。
			// ⚠️ 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 里，否则设置页勾了
			//    面板读不到（历史上 `shown` 漏过它，见 test/cases-rule-lint.mjs 的守卫）。
			newPanel: true,
			// 设置页标题行 Star 指引的「已关闭」标记：默认 false = 显示。
			// 用户点标题行右侧那个小 ✕ ⇒ 写 true ⇒ 整块（Star 链接 + ✕）永久消失
			// （配置持久化，重启后也不再出现）。读取一律走 configValueOf 解包（volatile 字段是引用对象），
			// 只有解包后**明确是 true** 才隐藏；缺失 / 脏值一律显示（见 60-helpers.js 的 starHintShownOf）。
			// 这个键必须同时出现在 engine-head.js 的 CONFIG_KEYS 与 src/index.js 的 schema 里
			// （三处齐的守卫见 test/cases-star.mjs 与 test/cases-rule-lint.mjs）。
			starHintDismissed: false
		};
		//#endregion
