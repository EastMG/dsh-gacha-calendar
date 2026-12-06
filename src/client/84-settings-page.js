		// ── 通知身份（可选）：宿主路由 /api/gacha-calendar-notify-identity ──────────────────────
		// GET = 读状态（是否已启用 + 快捷方式路径 + 预留的图标路径）；POST { enabled } = 建 / 删开始菜单
		// 快捷方式。⚠️ 每次调用宿主都要起一次 PowerShell 去读写 .lnk（0.3~1s），所以只在设置页挂载时读
		// 一次、点完再读一次，不做轮询。失败原因原样显示在按钮下面那行小字里（不弹窗）。
		const NOTIFY_IDENTITY_API = "/api/gacha-calendar-notify-identity";
		// 宿主错误码 → 人话；认不出来就原样显示（不吞掉 —— 用户要能看出到底为什么失败）
		const notifyIdentityErrorText = (code) => {
			const text = String(code || "").trim();
			if (text === "windows-only") return "仅 Windows 可用";
			// 平台根本没有通知通道（Linux 等）：Windows / macOS 之外不做系统通知，宿主明确返回这个码
			if (text === "notify-unsupported") return "当前平台不支持系统通知（仅 Windows / macOS 支持）";
			if (text === "loopback-only") return "只能在本机 DSH 里操作";
			if (text === "cross-site-not-allowed") return "跨站请求被拒绝";
			if (text === "payload-too-large") return "请求内容过大";
			if (text === "invalid-json" || text === "enabled-must-be-boolean") return "请求格式错误";
			// 改名时目标位置已经有一条**不属于本插件**的同名快捷方式：宿主拒绝覆盖（见启用脚本 ①）
			if (text === "shortcut-name-taken") return "与开始菜单已有快捷方式冲突";
			return text || "未知错误";
		};
		async function readNotifyIdentity() {
			const res = await fetch(NOTIFY_IDENTITY_API, { headers: { Accept: "application/json" } });
			if (!res.ok) throw new Error("HTTP " + res.status);
			const body = await res.json();
			if (!body || typeof body.enabled !== "boolean") throw new Error("返回格式不对");
			return body;
		}
		// 宿主回的 { enabled, name, supported } → 设置页本地状态。name 一律再过一遍 notifyNameOf（默认「二游日历」）：
		// 宿主已经清洗过，这里只是防御 —— 名字会显示给用户，不能出现空串 / undefined。
		// supported = 本平台有没有「通知身份」这回事（开始菜单 .lnk + AUMID 是 Windows 专有）：
		//   非 Windows 的宿主回 supported:false ⇒ 这一行显示"系统通知"、按钮灰掉。
		//   老宿主 / 没这个字段 ⇒ 当支持（向后兼容，行为与之前完全一致）。
		const notifyIdentityOfBody = (body) => ({
			enabled: !!(body && body.enabled === true),
			name: notifyNameOf(body && body.name),
			supported: !(body && body.supported === false)
		});
		async function writeNotifyIdentity(enabled, name) {
			const res = await fetch(NOTIFY_IDENTITY_API, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				// name 每次都带：启用时宿主要拿它给快捷方式起名 / 写 DisplayName；
				// 已启用状态下改名（enabled=true + 新 name）时宿主会**先删旧 .lnk 再按新名字重建**。
				body: JSON.stringify({ enabled: enabled === true, name: notifyNameOf(name) })
			});
			let body = null;
			try { body = await res.json(); } catch { body = null; }
			if (!body || body.ok !== true) {
				throw new Error(notifyIdentityErrorText(body && body.error) || ("HTTP " + res.status));
			}
			return body;
		}

		// ── 「发送测试通知」：宿主路由 /api/gacha-calendar-notify-test ─────────────────────────
		// 点一下立刻弹一条系统通知（发送者 = 上面那一行当前身份），用来确认通知链路通不通。
		// 只发一次、不轮询；失败原因复用上面那份错误码 → 人话的映射（同一套宿主错误码）。
		const NOTIFY_TEST_API = "/api/gacha-calendar-notify-test";
		async function sendNotifyTest() {
			const res = await fetch(NOTIFY_TEST_API, { method: "POST" });
			let body = null;
			try { body = await res.json(); } catch { body = null; }
			if (!body || body.ok !== true) throw new Error(String((body && body.error) || ("HTTP " + res.status)));
			return body;
		}

		// ── 侧栏按钮卡片：轮播格式的变量说明（只读）────────────────────────────────
		// 形态照 PixPin「保存变量」对话框：左边变量、右边一行说明，用户照着填上面的格式输入框。
		// 2026-12-04 用户反馈：变量名统一 **CamelCase**（解析大小写不敏感，`%name%` 老写法仍可用），
		// 展示一律用大写形式；时间类变量按**本机时区**格式化。说明表**默认折叠**（点「变量说明」展开）。
		// 对外文案：不加句号、不写解释性括注（说明里的括号是变量含义本身）。
		const TICKER_FORMAT_VAR_DOCS = [
			["%Name%", "卡池/活动名称"],
			["%Status%", "状态（如「3 天」「今天开池」）"],
			["%StatusFull%", "完整状态（结束方向带「还剩」）"],
			["%Game%", "游戏名"],
			["%Side%", "类型（卡池/活动）"],
			["%Kind%", "方向（开始/结束）"],
			["%Days% / %Hours% / %Mins%", "剩余天/时/分"],
			["%Remain%", "剩余合计（如「3天2时」）"],
			["%Date%", "今天日期（MM-DD）"],
			["%Weekday%", "今天星期（周一…周日）"],
			["%Today%", "指向那天（今天/明天/N 天后）"],
			["%Month% / %Day%", "今天的月/日（两位数字）"],
			["%StartTime% / %EndTime%", "开始/结束时刻（MM-DD HH:MM）"],
			["%StartClock% / %EndClock%", "开始/结束时刻（HH:MM）"]
		];
		// 修饰符说明（紧跟在变量表下面，同样左变量、右说明）。
		const TICKER_FORMAT_MODIFIER_DOCS = [
			["%Name%#8", "只保留前 8 字"],
			["%Name%!", "去掉末尾括号内容与标点"]
		];

		// engine：core 引擎（设置页的「解析器自检」用它跑 selfCheck()）
		function CalendarSettingsPage({ scope, engine }) {
			// 设置表单服务本体（用于在写不进去时列出宿主真正 serve 的 namespace，见 formStateText）
			const ctxConfigForms = scope && scope.configForms ? scope.configForms : null;
			const [snapshot, setSnapshot] = (0, react.useState)(() => scope.getSnapshot());
			const [adding, setAdding] = (0, react.useState)(false);
			// 添加表单临时值（名称/图标手动填；卡池与活动内容由链接解析产出）
			const [form, setForm] = (0, react.useState)({ name: "", icon: "", url: "", eventUrl: "", color: "" });
			// 取色器的**本地草稿**（{ id: "#rrggbb" }）：写入是异步的，而 `s`（设置快照）在本次会话里
			// 不会即时推新 ⇒ 受控 input 会立刻用旧值重渲染 ⇒ 用户看到"调完自己变回去"（2026-10-16 反馈）。
			// 用草稿值显示即可消除该现象；落盘仍走 setGameColor → commit（实测 store 里是对的）。
			const [colorDraft, setColorDraft] = (0, react.useState)({});
			// 「展示」复选框的本地草稿（{ id: boolean }）：同样的原因 —— 受控 checked 读 `s`，
			// 而 `s` 在本次会话里不即时推新 ⇒ 点一下立刻被旧值覆盖回去（用户看到的"完全点不了"）。
			const [showDraft, setShowDraft] = (0, react.useState)({});
			// 「展示」写入的**串行链**（见下面 setEntryShown）：连点时后一笔等前一笔落盘后再算，
			// 保证终态 = 最后一次点击的目标状态，而不是两笔写入互相覆盖（宿主往返 1.4~3.6s）。
			const showWriteChain = (0, react.useRef)(Promise.resolve());
			// 「来源地址」写入的串行链 + 待写队列 + 去抖计时器（卡池 / 活动各一份，见下面 setUrlMode）。
			const urlWriteChain = (0, react.useRef)(Promise.resolve());
			const eventUrlWriteChain = (0, react.useRef)(Promise.resolve());
			const urlPending = (0, react.useRef)({ gacha: {}, event: {} });
			const urlTimer = (0, react.useRef)({ gacha: null, event: null });
			// 「提醒」复选框的本地草稿与串行链（与「展示」同一套理由：写入往返期间受控值会读旧 `s`）。
			const [remindDraft, setRemindDraft] = (0, react.useState)({});
			const remindWriteChain = (0, react.useRef)(Promise.resolve());
			// 「到期提醒」档位**胶囊**的本地草稿（{ end, start }，null = 跟随已保存的设置值）。
			// 实际只渲染「结束」一行（开始那一行的胶囊调用与 tooltip 文案 2026-11-08 按用户要求整行删除），
			// 但草稿结构与「全部取消」仍维护 start 那份 —— 恢复显示时不必再补状态。
			// 受控值读草稿而不读 `s`：宿主一次写入往返 1.4~3.6s，`s` 不会即时推新 ——
			// 直接读 `s` 会把用户刚点的那一下吞掉（与上面「展示」草稿同一个病）。
			const [remindNodesDraft, setRemindNodesDraft] = (0, react.useState)({ end: null });
			// 标题行 Star 指引的本地「已关闭」标记：点 ✕ 的**当拍**就隐藏（宿主一次写入往返
			// 1.4~3.6s，直接等 `s.starHintDismissed` 推新会有一段时间"点了没反应"）。
			// 持久化仍走 commit("starHintDismissed", true)，重启后由已保存的配置继续隐藏。
			const [starHintDismissedDraft, setStarHintDismissedDraft] = (0, react.useState)(false);
			// 「侧栏按钮」卡片的三个本地草稿（2026-12-03 用户需求；晚间改为变量模板）：null = 跟随已保存值。
			// 理由同上：宿主一次写入往返 1.4~3.6s，`s` 不会即时推新 —— 受控输入读草稿，
			// 用户敲的字立刻显示；落盘成功后草稿才撤（见下面的 useEffect）。
			//   · buttonTitleDraft：按钮文字的原始输入（保存时过 buttonTitleOf 归一，因此"空 ⇒ 默认"）；
			//   · tickerFormatDraft：轮播格式模板的原始输入（保存时过 tickerFormatOf 归一，
			//     "空 ⇒ 默认模板"；用户可以直接写 "%game% · %name%" 这种纯变量模板）；
			//   · tickerRulesDraft：规则数组（保存时过 tickerRulesParseOf 过滤，非法条目静默丢弃）。
			const [buttonTitleDraft, setButtonTitleDraft] = (0, react.useState)(null);
			const [tickerFormatDraft, setTickerFormatDraft] = (0, react.useState)(null);
			const [tickerRulesDraft, setTickerRulesDraft] = (0, react.useState)(null);
			// 变量说明表 / 「高级（可选）」正则区的展开状态（2026-12-04 用户需求③）：
			// **纯 UI 状态、不写设置** —— 它只是"我现在想不想看说明"，不是偏好，也没有可解释的设置项。
			const [tickerVarDocsOpen, setTickerVarDocsOpen] = (0, react.useState)(false);
			const [tickerAdvancedOpen, setTickerAdvancedOpen] = (0, react.useState)(false);
			// 规则写入的串行链：连点「添加规则 / 删除」时后一笔等前一笔落盘，终态 = 最后一次操作。
			const tickerRulesWriteChain = (0, react.useRef)(Promise.resolve());
			const [customInputs, setCustomInputs] = (0, react.useState)({});
			const [eventCustomInputs, setEventCustomInputs] = (0, react.useState)({});
			// 解析器自检（只读）：运行中标记 + 上一次的报告
			const [selfChecking, setSelfChecking] = (0, react.useState)(false);
			const [selfReport, setSelfReport] = (0, react.useState)(null);
			// 「来源健康」的展开开关：默认**收起**（只列异常项；用户抱怨过设置页太长）。
			const [healthAll, setHealthAll] = (0, react.useState)(false);
			// 游戏列表的搜索词 + 「只看已启用」（待办第 4 项）：**临时 UI 状态、一律不落盘**。
			// 理由：搜索词是"找一下就走"的东西，落盘会让下次打开设置页莫名其妙只剩几行；
			// 「只看已启用」同理（它是当次翻找的辅助，不是偏好，也没有对应用户可解释的设置项）。
			// 两者都只是 `settingsGamesFilter` 的入参 —— 不改排序、不改显隐、不写任何配置键。
			const [gameQuery, setGameQuery] = (0, react.useState)("");
			const [onlyShown, setOnlyShown] = (0, react.useState)(false);
			// ── 长按拖动排序（2026-11-16）──────────────────────────────────────────────
			// 一行行点 ↑/↓ 太累：行首「⋮⋮」手柄拖动排序（鼠标按下即拖；触摸/笔长按 260ms），
			// 松手才落盘（order）。拖动中只改本地 dragOrder，不写设置。
			const [dragId, setDragId] = (0, react.useState)(null);
			const [dragOrder, setDragOrder] = (0, react.useState)(null);
			// 松手后先把新顺序留在屏幕上（settlingOrder），等 settings 快照的 order 追上再清 ——
			// 否则松手瞬间会先弹回旧顺序、等宿主写入往返（0.5s+）再跳一次（用户反馈"放下后延迟半秒才动"）。
			const [settlingOrder, setSettlingOrder] = (0, react.useState)(null);
			// 长按判定与拖动目标的 ref（不触发渲染）：timer / 是否已激活 / 起点 / 指针 id / 当前预览顺序 / 滚动容器
			const dragRef = (0, react.useRef)({ timer: 0, id: null, active: false, startX: 0, startY: 0, pointerId: -1 });
			const dragOrderRef = (0, react.useRef)(null);
			const dragScrollRef = (0, react.useRef)(null);
			const dragPointRef = (0, react.useRef)({ x: 0, y: 0 });
			// 「浮起跟随」的幽灵行（cloneNode 出来的固定层元素；直接改 style.transform，不走 React 渲染）
			const dragGhostRef = (0, react.useRef)(null);
			// 抓取点相对行左上角的偏移（让幽灵跟着指针时不会跳一下）
			const dragGrabRef = (0, react.useRef)({ x: 0, y: 0 });
			// 幽灵行的当前位置/目标位置：目标来自指针（已钳制在列表容器内），当前位置每帧向目标插值
			const dragGhostPosRef = (0, react.useRef)({ x: 0, y: 0 });
			const dragGhostTargetRef = (0, react.useRef)({ x: 0, y: 0 });
			// FLIP：重排前一帧每行的 top（id → top），重排后据此补位动画
			const dragFlipRef = (0, react.useRef)(null);
			const dragRafRef = (0, react.useRef)(0);
			// 排期导出 .ics（待办第 5 项）的一行结果：`已导出 N 条（跳过 M 条）` / 失败原因。
			// 只在本页存活，不落盘（导出结果没有可解释的设置项）。
			const [icsNote, setIcsNote] = (0, react.useState)("");
			// 逐个来源跑一遍，报告「解析出 0 条 / 抓取报错」；**不改动缓存与用户配置**。
			// 它是来源健康的**唯一写入口**（引擎那边写 sourceHealth / healthCheckedAt）—— 写完
			// 宿主表单会推一次新快照（scope.subscribe），所以卡片上的「上次自检」与列表会跟着刷新。
			const runSelfCheck = async () => {
				if (selfChecking) return;
				setSelfChecking(true);
				try {
					const started = Date.now();
					const report = await engine.selfCheck();
					setSelfReport({ ...report, elapsedMs: Date.now() - started });
				} catch (err) {
					setSelfReport({ error: String((err && err.message) || err) });
				} finally {
					setSelfChecking(false);
				}
			};
			// ── 排期导出 .ics（待办第 5 项）：一次性**快照**，不是订阅 ──────────────────
			// 数据 = 与面板同一条链：**展示中**条目（getVisibleEntries + 用户排序）+
			// lastData 里那一轮的 banner / roles / bannerDates / event / eventDates。
			// 「哪些算在期、哪些跳过」全在纯函数 icsEventsOf；文本格式（CRLF / 折行 / 转义）全在 icsOf；
			// 这里只做三件事：取数据 → 拼文本 → Blob 下载（不新增宿主路由）。
			const exportIcs = () => {
				const now = new Date();
				try {
					const scraped = parseJsonStr(s.lastData, {});
					const result = icsEventsOf(applyOrder(getVisibleEntries(s), s.order), scraped, now);
					const text = icsOf(result.events, now.getTime(), { calName: "二游日历" });
					const saved = downloadTextFile(icsFileNameOf(now), text, "text/calendar");
					if (!saved) { setIcsNote("导出失败：浏览器不允许下载"); return; }
					const skippedNote = result.skipped.length ? "（跳过 " + result.skipped.length + " 条）" : "";
					setIcsNote(result.events.length
						? "已导出 " + result.events.length + " 条" + skippedNote
						: "当前没有在期条目" + skippedNote);
				} catch (err) {
					setIcsNote("导出失败：" + String((err && err.message) || err));
				}
			};
			// 数据源 = 宿主 configForms 表单的**订阅**（T1）。scope 就是 dsh-client-ui-settings 的
			// ConfigFormController：getSnapshot / subscribe / set / unset / mutate 都在它上面，
			// 而 subscribe 挂在它的 snapshot store 上，写入成功会经
			// mutate → mirror.acceptView → derive → store.set 同步通知到我们（源码证据见报告 T1）。
			// ⇒ 不再需要"每次 commit 里手写重读快照"：那是同一个 store 的另一种读法，
			//    却要在每次写入后多渲染一次整页（拖色时每帧一次），而且只能覆盖本组件发起的写入。
			// 订阅时补读一次，覆盖"首次渲染 → effect 订阅"之间可能落下的一次变更
			//（快照引用未变时 React 直接跳过，不会多一次渲染）。
			(0, react.useEffect)(() => {
				setSnapshot(scope.getSnapshot());
				return scope.subscribe(() => setSnapshot(scope.getSnapshot()));
			}, [scope]);
			const s = { ...DEFAULT_SETTINGS, ...(snapshot.value ?? {}) };
			// 标题行 Star 指引是否显示：已保存的配置（经 60-helpers.js 的 starHintShownOf 解包
			// volatile 引用）+ 当拍草稿。只认"明确 true = 已关闭"；缺失 / 脏值一律显示。
			const starHintShown = starHintShownOf(s.starHintDismissed) && !starHintDismissedDraft;
			// 表单可用性（写不进去时在页面上如实说明，见下面渲染处）。
			// 文案与 formRejectHint 同源：只解释"为什么写不了"，不猜。
			const formReady = snapshot.status === "ready" && snapshot.mode !== "memory";
			const formStateText = snapshot.mode === "memory"
				? "本次连接不是本机，宿主不接受写入"
				: snapshot.status === "loading"
					? "配置表单还没送到，请稍后重试"
					: snapshot.status === "unavailable"
						? "宿主未 serve 条目「" + (scope.entryId || "?") + "」" + servedNamespacesText(ctxConfigForms)
						: "宿主拒绝了写入（表单状态 " + String(snapshot.status) + "）";

			const allEntries = getAllEntries(s);
			const hidden = Array.isArray(s.hidden) ? s.hidden : [];
			const shown = Array.isArray(s.shown) ? s.shown : [];
			const removed = Array.isArray(s.removed) ? s.removed : [];
			const urls = parseJsonStr(s.customUrls, {});
			const customs = parseJsonStr(s.customEntries, []);

			const order = Array.isArray(s.order) && s.order.length > 0 ? s.order : allEntries.map((x) => x.id);
			// ordered = **全量**条目按用户排序（上移/下移的真实边界用它算）；
			// sorted = 搜索/筛选后要渲染的行（见下面 shownNow 之后的 settingsGamesFilter）。
			const ordered = applyOrder(allEntries, order);
			// 拖动预览顺序（拖动中）→ 落位待确认顺序（松手后）→ 设置里的顺序。
			// 两个临时顺序都**只影响渲染**；写盘只在松手时发生一次。
			const previewOrder = dragOrder || settlingOrder;
			const dragLiveOrdered = previewOrder
				? previewOrder.map((id) => ordered.find((g) => g.id === id)).filter(Boolean)
				: ordered;
			// ── 来源健康（待办第 3 项「解析器自检」卡片的内容，不是并列的第二块）──────────────
			// 数据 = 引擎 **selfCheck()** 写回的 `sourceHealth` 存档（与 lastData 并列但**独立**的一个键）。
			// ⚠️ 2026-10-28 用户决策：健康记录与**面板刷新彻底解耦** —— 刷新只做数据轮转，不再写健康；
			// 只有点「立即检查」才逐源抓一遍并留痕。所以这一块的数据**不会**随自动刷新变新，
			// 卡片标题行必须并排显示「上次自检 X 前」（见下面的 healthCheckedText）。
			// 这里只做"读存档 → 纯函数折算成每源状态"，**渲染路径不做任何 IO**（不 fetch、不读文件）。
			// 范围 = **展示中**的条目（与刷新 / 自检同一口径）：隐藏条目这轮不抓，记录会僵在隐藏前
			// 那一刻，把它们列出来只会误导。now 取渲染时刻 —— "X 前"不需要秒级精度，任意一次
			// 设置写入 / 刷新推送都会重算这一块。
			// ⚠️ 不再传面板刷新时间：解耦后刷新与健康无关，用刷新时间顶新「上次成功」会伪造
			// "刚刚成功"（刷新跑得很勤、自检很久没做时最明显）。纯函数那边已删掉这个参数。
			const healthNow = Date.now();
			// 存档只解析一次：sources 交给纯函数折算逐条状态，checkedIds（2026-11-18 新增）交给它判
			// 「这一次自检到底覆盖了哪些条目」—— 卡片据此把「从未检查」与「上次自检时被隐藏」分开。
			const healthStore = parseSourceHealth(s.sourceHealth);
			const healthRows = sourceHealthOf(
				healthStore.sources,
				healthNow,
				{
					entries: applyOrder(getVisibleEntries(s), order).map((g) => ({ id: g.id, name: g.name || g.id })),
					checkedIds: healthStore.checkedIds
				}
			);
			// 「上次自检」：`healthCheckedAt` 由引擎的 selfCheck() **每次**都写（不管健康存档内容
			// 变没变）—— 它才是"这份健康数据有多旧"的唯一可靠口径。解耦后刷新不再产生/更新健康数据，
			// 所以这个时间必须摆在标题行让用户一眼看见（否则「全部正常」可能是一个月前的结论）。
			// 0 / 缺省 = 从未自检（老存档升级上来也是这个状态）。
			const healthCheckedAt = Number(s.healthCheckedAt) || 0;
			const healthCheckedText = healthCheckedAt > 0
				? "上次自检 " + tickerSpanText(healthNow - healthCheckedAt) + "前"
				: "从未自检";
			// known = 有过记录（从没检查过 / 旧版本升上来的老存档没有记录）。**注意**：没有记录
			// 不再等于"整块不渲染"，也**不再被过滤掉**（2026-11-18 用户要求：当前 61 条里 38 条无记录，
			// 卡片必须看得见）⇒ healthKnown 只承担「已检查 N 条」的计数与 tone，**不承担列表过滤**；
			// 列表渲染一律走 healthList/healthRows（展开后含未检查项）。
			const healthKnown = healthRows.filter((h) => h.known);
			const healthBad = healthKnown.filter((h) => h.state !== "ok");
			// 未检查 = 本次展示中但**没有健康记录**的条目（从没检查 / 老存档）。它既不是异常也不是正常：
			// 默认（只看异常）不列，展开后与已检查项同网格列出（胶囊/原因列写「未检查」）。
			const healthUncheckedCount = healthRows.length - healthKnown.length;
			const healthList = healthAll ? healthRows : healthBad;
			// ── 状态条（2026-10-28 整块重做）：三档计数 + 最差档色 + 右侧次要信息 ──────────────
			// 全部由 healthKnown 派生，渲染层不碰存档；tone 只取 ok / warn / error 三档
			// （down 优先于 stale：有明确失败原因的那一档最该被看见）。**未检查项不改整卡 tone**：
			// 它没有结论，不代表异常（2026-11-18 用户明确要求）。
			// 汇总行口径（2026-11-18 统一成**条目数**，一律说「条」）：
			//   · 全正常 → 「已检查 23 / 共 61 条（38 未检查）」
			//   · 有异常 → 「21 正常 · 2 失败 · 38 未检查」（三档照旧，只追加未检查数）
			// 自检报告里的「来源」是**两侧计数**（最多 122）⇒ 那边改说「侧」，两个数字不再同名不同义。
			// ⚠️ 健康卡**只有一个时间口径**：标题行的「上次自检 X 前」/「从未自检」。
			// 这里再也不读面板刷新时间 —— 那是面板自己的事（用户 2026-10-28：健康卡里一出现
			// 刷新时间就说明没真解耦）。
			const healthOkCount = healthKnown.length - healthBad.length;
			const healthDownCount = healthBad.filter((h) => h.state === "down").length;
			const healthStaleCount = healthBad.length - healthDownCount;
			const healthTone = healthBad.length === 0 ? "ok" : (healthDownCount > 0 ? "error" : "warn");
			// 健康存档写不进去时（宿主拒绝 `sourceHealth` / `healthCheckedAt` 这两个键，例如宿主进程
			// 还是旧 schema），引擎把失败吞在心里（见 engine-api.js 的 healthSaveError，**只有
			// selfCheck 会设置它**）：这里读它，好让**空状态**说真话 —— 否则"写了但被拒"会被说成
			// "还没做过自检"，而用户其实刚点过「立即检查」。纯内存读，不做任何 IO。
			const healthSaveErr = typeof engine.healthSaveError === "function" ? engine.healthSaveError() : "";
			const healthMeta = healthBad.length > 0
				? [healthOkCount + " 正常", healthStaleCount > 0 ? healthStaleCount + " 停更" : "", healthDownCount > 0 ? healthDownCount + " 失败" : ""].filter(Boolean).join(" · ")
					+ (healthUncheckedCount > 0 ? " · " + healthUncheckedCount + " 未检查" : "")
				: "已检查 " + healthKnown.length + " / 共 " + healthRows.length + " 条"
					+ (healthUncheckedCount > 0 ? "（" + healthUncheckedCount + " 未检查）" : "");
			// 自检报告一行结论要用的两个数：**来源侧**数（条目的两侧都算，未配置也算一侧）、
			// "没内容"的来源侧数（无匹配/未公布 + 失败；未配置是合法状态，不算）。summary 是
			// core 的 selfCheck() 给的；error 那一支没有 summary，给 0 兜住。
			// ⚠️ 口径（2026-11-18）：这是**侧**不是**条**（最多 122）—— 与卡片的「N 条」区分开，
			// 文案里必须带「侧」，不再和条目数共用一个「个来源」。
			const selfSources = selfReport && selfReport.summary
				? selfReport.summary.ok + selfReport.summary.nomatch + selfReport.summary.unconfigured + selfReport.summary.down
				: 0;
			const selfBad = selfReport && selfReport.summary
				? selfReport.summary.nomatch + selfReport.summary.down
				: 0;
			// 自检报告收成**一行**（用户 2026-10-28：不要大段落）：小徽章 + 一句汇总；
			// 游戏数、三档明细与逐条 problems 全部收进 title（悬停可看），不占版面。
			const selfReportText = selfReport && selfReport.summary
				? selfSources + " 侧来源 · " + selfBad + " 侧没内容（成功 " + selfReport.summary.ok
					+ " / 无匹配/未公布 " + selfReport.summary.nomatch
					+ " / 未配置 " + selfReport.summary.unconfigured
					+ " / 失败 " + selfReport.summary.down + "）· 用时 " + (selfReport.elapsedMs / 1000).toFixed(1) + "s"
				: "";
			const selfReportTitle = selfReport && selfReport.summary
				? selfReport.total + " 款游戏的 " + selfSources + " 侧来源 · " + selfBad + " 侧没内容\n"
					+ "成功 " + selfReport.summary.ok + " / 无匹配/未公布 " + selfReport.summary.nomatch
					+ " / 未配置 " + selfReport.summary.unconfigured + " / 失败 " + selfReport.summary.down
					+ "\n" + (selfReport.problems.length > 0
						? "需要关注：\n" + selfReport.problems.join("\n")
						: "✓ 所有来源都正常")
				: "";
			const currentMinutes = Number(s.refreshMinutes ?? DEFAULT_SETTINGS.refreshMinutes);
			// 旧配置可能存了分钟值（不在按天选项里），额外补一个"自定义"选项避免 select 空白。
			// ⚠️ 0 现在是**正常档位**（「启动时」在 REFRESH_OPTIONS 第一项）⇒ 不能把 0 当"没选/自定义"：
			// 判定只认选项表里的 minutes（`0 === 0` 命中），所以「启动时」不会变成「自定义（0 分钟）」。
			const inOptions = REFRESH_OPTIONS.some((o) => o.minutes === currentMinutes);
			// 按钮轮播的两个控件：开关 tickerOn（默认开）+ 范围 tickerHours（提前多久算"要来了"）。
			// 老配置残留的 0 由 tickerRangeOf 归一到 72，下拉里不会冒出「自定义（0 小时）」。
			const currentTicker = tickerRangeOf(s.tickerHours);
			const tickerInOptions = TICKER_OPTIONS.some((o) => o.hours === currentTicker);
			// 总开关的当前值：缺省 = 开（与 DEFAULT_SETTINGS / schema 的 default(true) 同口径，
			// 判定走 helpers 的 tickerOnOf，与侧栏按钮那一侧共用同一处口径）
			const tickerOn = tickerOnOf(s.tickerOn);
			// 「到期提醒（送达）」总开关：同样"只有明确 false 才算关"（65-remind.js 的 remindOnOf）。
			const remindOn = remindOnOf(s.remindOn);
			// 通知身份（可选）的本地状态：null = 还在读；{ enabled, name } = 宿主给的真相。
			// 只影响通知横幅顶部的应用名，与「提醒」开关无关（关掉身份也照样弹，名字退回 PowerShell）。
			const [notifyIdentity, setNotifyIdentity] = (0, react.useState)(null);
			const [notifyIdentityBusy, setNotifyIdentityBusy] = (0, react.useState)(false);
			const [notifyIdentityError, setNotifyIdentityError] = (0, react.useState)("");
			// 应用名（`notifyName`）输入框的**本地草稿**：null = 跟随已保存的设置值。
			// 受控值读草稿而不是读 `s`：宿主一次写入往返 1.4~3.6s，`s` 不会即时推新 —— 直接读 `s`
			// 会在用户打字期间把内容顶回去（与上面「展示」「提醒」的草稿同一个病）。
			const [notifyNameDraft, setNotifyNameDraft] = (0, react.useState)(null);
			const notifyNameSaved = notifyNameOf(s.notifyName);
			const notifyNameShown = notifyNameDraft === null ? notifyNameSaved : notifyNameDraft;
			// 挂载时读一次（不轮询）。宿主的 GET **先读 identity.json（毫秒级）**：有缓存就直接回，
			// 没有缓存也会**立刻**回一个保守值（未启用 + 配置名），同时在后台探一次并写回
			// ⇒ 设置页不会卡「读取中…」，也不会等 PowerShell。拿到保守值时显示「PowerShell（默认）」，
			// 那对"真的没启用"是正确文案；用户在后台探测写完之后的下一次 GET（点「发送测试通知」/重新挂载）
			// 就会看到准确值（见下面 refreshNotifyIdentity）。
			// 读失败按"未启用"显示 + 小字说明原因，不挡住页面其它部分 —— 身份只是一个 App 名，坏了不该让设置页变红。
			(0, react.useEffect)(() => {
				let alive = true;
				readNotifyIdentity()
					.then((body) => { if (alive) setNotifyIdentity(notifyIdentityOfBody(body)); })
					.catch((err) => {
						if (!alive) return;
						setNotifyIdentity({ enabled: false, name: notifyNameSaved });
						setNotifyIdentityError("读取失败：" + notifyIdentityErrorText((err && err.message) || err));
					});
				return () => { alive = false; };
			}, []);
			// 重新读一次身份并更新显示（GET 毫秒级；失败就保持原显示，不打扰用户）。
			// 为什么需要它：第一次 GET 可能拿到的是**保守值**（宿主当时还没有 identity.json，探测在后台跑）。
			// 用户点「发送测试通知」时顺手再读一次 ⇒ 后台探测早已写回 ⇒ 那一行从「PowerShell（默认）」
			// 自动变成准确值（例如「二游日历」），不会出现"读到保守值就一直不更新"。
			const refreshNotifyIdentity = async () => {
				try {
					const body = await readNotifyIdentity();
					setNotifyIdentity(notifyIdentityOfBody(body));
					return true;
				} catch {
					return false;
				}
			};
			// 点按钮：取反 → POST（带上当前名字）→ 用宿主回读的 enabled 刷新显示（不是乐观假设"点成功了"）。
			// 失败时把原因写进行尾那行小字，并再读一次真实状态（例如"启用成功但回读不一致"这类半成功）。
			const toggleNotifyIdentity = async () => {
				if (notifyIdentityBusy) return;
				const target = !(notifyIdentity && notifyIdentity.enabled);
				setNotifyIdentityBusy(true);
				setNotifyIdentityError("");
				try {
					const body = await writeNotifyIdentity(target, notifyNameShown);
					setNotifyIdentity(notifyIdentityOfBody(body));
				} catch (err) {
					setNotifyIdentityError((target ? "启用失败：" : "移除失败：") + notifyIdentityErrorText((err && err.message) || err));
					try {
						const body = await readNotifyIdentity();
						setNotifyIdentity(notifyIdentityOfBody(body));
					} catch { /* 读不到就维持原显示 */ }
				} finally {
					setNotifyIdentityBusy(false);
				}
			};
			// 「发送测试通知」：点了立刻 POST 一次；成功 = 显示发送者（与正文同一套身份名），
			// 失败 = 原因。不弹窗、不轮询、不落任何状态（测试通知与真实提醒完全隔离）。
			// 发完之后**顺手再 GET 一次身份**（refreshNotifyIdentity）：这条 POST 在"没有 identity.json"时
			// 会真探测一次并写回缓存 ⇒ 紧接着的 GET 就拿到准确值，把「PowerShell（默认）」换成真实身份。
			const [notifyTest, setNotifyTest] = (0, react.useState)(null);
			const [notifyTestBusy, setNotifyTestBusy] = (0, react.useState)(false);
			const sendTestNotify = async () => {
				if (notifyTestBusy) return;
				setNotifyTestBusy(true);
				setNotifyTest(null);
				try {
					const body = await sendNotifyTest();
					setNotifyTest({ ok: true, text: "" });
					await refreshNotifyIdentity();
				} catch (err) {
					setNotifyTest({ ok: false, text: "发送失败：" + notifyIdentityErrorText((err && err.message) || err) });
				} finally {
					setNotifyTestBusy(false);
				}
			};

			// 保存失败必须可见：旧实现只 await 不 catch，写被宿主拒绝时控件弹回原值、
			// 用户只会觉得"点了没反应"（「重置排序」写 null 被拒就是这种病的极端例子）
			//
			// DSH 0.1.7 起这里多了一个坑：`configForms` 的 set() **返回布尔值而不是抛错**
			// （旧 settingsScope 的 set() 失败会抛）。所以只写 try/catch 的话，
			// "宿主拒绝写入"会被当成成功，控件照样弹回、依旧没有任何提示。
			// 必须显式判返回值：false = 宿主没接受（多半是该字段没进表单 / 修订号冲突 / 页面只读）。
			//
			// 根修（2026-10-16，第二次）：写入后**不再**手写 `setSnapshot(scope.getSnapshot())` ——
			// 受控值的数据源改成上面的 scope.subscribe（订阅推送，写法见该 effect 的注释）。
			// 返回值改成"是否被宿主接受"，供取色器节流（任务 2）判断要不要把值放回待写队列。
			const [saveError, setSaveError] = (0, react.useState)("");
			const commit = async (key, value) => {
				try {
					const accepted = await scope.set(key, value);
					if (accepted === false) throw new Error(formRejectHint(scope, key));
					setSaveError("");
					return true;
				} catch (err) {
					setSaveError("\u4FDD\u5B58\u5931\u8D25\uFF1A" + String((err && err.message) || err || "未知错误"));
					return false;
				}
			};

			// ── 侧栏按钮卡片（2026-12-03 用户需求；晚间改为变量模板）────────────────────
			// 已保存值的读取口径与按钮渲染**同一处**（buttonTitleOf / tickerFormatOf /
			// tickerRulesParseOf），避免"设置页显示一个值、按钮上是另一个值"。
			const buttonTitleSaved = buttonTitleOf(configValueOf(s.buttonTitle));
			const buttonTitleShown = buttonTitleDraft === null ? buttonTitleSaved : buttonTitleDraft;
			const tickerFormatSaved = tickerFormatOf(configValueOf(s.tickerFormat));
			const tickerFormatShown = tickerFormatDraft === null ? tickerFormatSaved : tickerFormatDraft;
			const tickerRulesSaved = tickerRulesParseOf(configValueOf(s.tickerRules));
			const tickerRulesSavedKey = JSON.stringify(tickerRulesSaved);
			const tickerRulesShown = tickerRulesDraft === null ? tickerRulesSaved : tickerRulesDraft;

			// 实时预览（2026-12-04 用户需求）：固定一组**示例数据** + 当前草稿里的模板 / 规则，
			// 纯前端计算（tickerFormatPreviewOf），**不写设置**。示例条目 = 结束方向、还剩 3 小时
			// ⇒ %Status% 正好是「3 小时」；日期 / 星期 / 时刻这类变量按当前时刻算（与真实渲染
			// 同一套本机时区格式化，所以预览里的值和按钮上会看到的是同一种形状）。
			const tickerPreviewNow = Date.now();
			const tickerPreviewVars = tickerFormatVarsOf({
				title: "耀嘉音",
				name: "绝区零",
				side: "gacha",
				kind: "end",
				startTs: tickerPreviewNow - 2 * 3600000,
				endTs: tickerPreviewNow + 3 * 3600000
			}, tickerPreviewNow);
			const tickerPreviewText = tickerFormatPreviewOf(tickerFormatShown, tickerRulesShown, tickerPreviewVars);

			// 变量说明表每行的**示例值**（用同一组示例数据算，展开后一眼看到变量长什么样）。
			const tickerVarDocRows = TICKER_FORMAT_VAR_DOCS.map(([token, desc]) => ({
				token,
				desc,
				sample: token.split(" / ").map((one) => tickerFormatPreviewOf(one, [], tickerPreviewVars)).join(" / ")
			}));
			const tickerModifierDocRows = TICKER_FORMAT_MODIFIER_DOCS.map(([token, desc]) => ({
				token,
				desc,
				sample: tickerFormatPreviewOf(token, [], tickerPreviewVars)
			}));

			// 草稿只在"宿主还没追上"的窗口里存在：已保存值与草稿等价 ⇒ 撤掉草稿（回落去读 `s`）。
			// 不等价就保留 —— 用户的输入还没被接受时不能自己消失（与 gameColors / 提醒胶囊同一套）。
			(0, react.useEffect)(() => {
				if (buttonTitleDraft !== null && buttonTitleOf(buttonTitleDraft) === buttonTitleSaved) setButtonTitleDraft(null);
			}, [buttonTitleSaved, buttonTitleDraft]);
				(0, react.useEffect)(() => {
					if (notifyNameDraft !== null && notifyNameOf(notifyNameDraft) === notifyNameSaved) setNotifyNameDraft(null);
				}, [notifyNameSaved, notifyNameDraft]);
			(0, react.useEffect)(() => {
				if (tickerFormatDraft !== null && tickerFormatOf(tickerFormatDraft) === tickerFormatSaved) setTickerFormatDraft(null);
			}, [tickerFormatSaved, tickerFormatDraft]);
			(0, react.useEffect)(() => {
				if (tickerRulesDraft !== null && JSON.stringify(tickerRulesDraft) === tickerRulesSavedKey) setTickerRulesDraft(null);
			}, [tickerRulesSavedKey, tickerRulesDraft]);

			// 按钮文字：失焦 / 回车提交（与上面「名称」那个窄输入框同一交互）。归一后与已保存值相同就不写。
			// ⚠️ 2026-12-04 修「卡一下」（用户反馈⑤）：**不再在 commit 前 setButtonTitleDraft(null)** ——
			// 那样输入框会立刻弹回旧值、等宿主往返（1.4~3.6s）后才恢复，观感就是"卡一下"。
			// 现在草稿一直留着，由上面的 useEffect 在 `buttonTitleOf(draft) === buttonTitleSaved`
			// （宿主追上了）时撤掉；**只有保存失败才清**（saveError 横幅已在说明原因）。
			const commitButtonTitle = async () => {
				if (buttonTitleDraft === null) return;
				const next = buttonTitleOf(buttonTitleDraft);
				if (next === buttonTitleSaved) { setButtonTitleDraft(null); return; }   // 没变：不写设置
				const ok = await commit("buttonTitle", next);
				if (!ok) setButtonTitleDraft(null);
			};

			// 轮播格式：同样失焦 / 回车提交。归一后（tickerFormatOf：trim / 空 ⇒ 默认 / 超长截断）
			// 与已保存值相同就不写 —— 用户清空输入框 = 回到默认模板，不会把模板写空。
			// ⚠️ 与按钮文字同一套「卡一下」修复：保留草稿直到宿主追上，失败才清。
			const commitTickerFormat = async () => {
				if (tickerFormatDraft === null) return;
				const next = tickerFormatOf(tickerFormatDraft);
				if (next === tickerFormatSaved) { setTickerFormatDraft(null); return; }
				const ok = await commit("tickerFormat", next);
				if (!ok) setTickerFormatDraft(null);
			};

			// 轮播正则：保存 = 把**当前草稿**过 tickerRulesParseOf（丢掉空 find / 坏正则 / 非字符串 replace），
			// 序列化后写 tickerRules。草稿按"解析后的结果"回填 —— 已保存值追上后草稿自动撤。
			// 2026-12-04 复查「失焦卡一下」：这里本来就是**先留着草稿再 commit**（回填的是用户输入的
			// 归一结果，不是旧值），不会弹回；本轮只补一条"归一后与已保存值相同就不写"的短路。
			const writeTickerRules = (nextRules) => {
				const clean = tickerRulesParseOf(JSON.stringify(nextRules));
				if (JSON.stringify(clean) === tickerRulesSavedKey) {
					setTickerRulesDraft(null);
					return Promise.resolve(true);
				}
				setTickerRulesDraft(clean);
				const run = tickerRulesWriteChain.current.then(async () => {
					const ok = await commit("tickerRules", JSON.stringify(clean));
					// 宿主没接受 ⇒ 撤掉草稿（saveError 横幅已在说明原因），控件回到真实值
					if (!ok) setTickerRulesDraft(null);
				});
				tickerRulesWriteChain.current = run.catch(() => {});
				return run;
			};
			// 行内输入（查找 / 替换）只改草稿，失焦 / 回车才落盘 —— 每敲一个字都写一次会让宿主往返排队。
			const editTickerRule = (index, key, value) => {
				const next = tickerRulesShown.map((rule, i) => (i === index ? { ...rule, [key]: value } : { ...rule }));
				setTickerRulesDraft(next);
			};
			const saveTickerRules = () => {
				if (tickerRulesDraft === null) return;
				void writeTickerRules(tickerRulesDraft);
			};
			// 添加 = 先插一行空规则（空 find 本来就不会落盘，等用户填完失焦才写）；
			// 删除 = 立即写（它没有"还没填完"的中间态）。
			const addTickerRule = () => {
				setTickerRulesDraft([...tickerRulesShown, { find: "", replace: "" }]);
			};
			const removeTickerRule = (index) => {
				void writeTickerRules(tickerRulesShown.filter((rule, i) => i !== index));
			};
			// 点标题行右侧的 ✕：先当拍隐藏（同一个渲染周期里整块消失），再落盘 `starHintDismissed: true`。
			// 落盘失败时下面会显示 saveError；本会话**不再**弹回来 —— 用户意图明确，不跟写入延迟打架。
			const dismissStarHint = () => {
				setStarHintDismissedDraft(true);
				void commit("starHintDismissed", true);
			};

			// 应用名提交（失焦 / 回车）：空 ⇒ 默认「二游日历」；非法文件名字符与超长由 notifyNameOf 收干净
			// （与宿主同一个函数，所以"设置页看到的"和"落到系统里的"不会分叉）。
			//
			// 顺序是**先重建、后写配置**：已启用身份时宿主的 POST 会先删掉旧名字的 .lnk 再按新名字建，
			// 建成功才写 `notifyName`。反过来（先写配置）在"名字被别人的快捷方式占用"时会留下
			// 「配置叫新名字、系统里却没有对应快捷方式」的坏状态，用户只看到名字改了、通知还是 PowerShell。
			const commitNotifyName = async () => {
				if (notifyIdentityBusy) return;
				const next = notifyNameOf(notifyNameDraft === null ? notifyNameSaved : notifyNameDraft);
				if (next === notifyNameSaved) { setNotifyNameDraft(null); return; }   // 没变：不写设置、不重建快捷方式
				if (notifyIdentity && notifyIdentity.enabled) {
					setNotifyIdentityBusy(true);
					setNotifyIdentityError("");
					try {
						const body = await writeNotifyIdentity(true, next);
						setNotifyIdentity(notifyIdentityOfBody(body));
					} catch (err) {
						setNotifyIdentityError("改名失败：" + notifyIdentityErrorText((err && err.message) || err));
						setNotifyNameDraft(next);                     // 保留用户输入：可以重试 / 换个名字
						return;
					} finally {
						setNotifyIdentityBusy(false);
					}
				}
				// 草稿留到宿主快照追上才撤（见上面那个 effect）；写失败时也留着，用户可以重试。
				await commit("notifyName", next);
				};

			// 「提醒」节点档位**胶囊**（2026-10-28：文本框 / "解析为" 预览 / 红框提示全部删掉）。
			// 点一下 = 立刻把**归一化后的整串**写回（降序、逗号分隔、无空格）。
			// 切换与归一化全走 65-remind.js 的 remindNodesToggleOf（内部就是判定侧的 remindNodesOf，
			// 同一口径，不在这边另写一份解析）。
			// 全部点掉 ⇒ 写**空串**（= 该方向不提醒）；判定侧把显式空串读成空档、**不**回落默认。
			//
			// 为什么要草稿 + 串行链（与上面「展示」的 setEntryShown 同一套理由）：
			//   · 宿主一次写入往返 1.4~3.6s，`s` 不会即时推新 ⇒ 受控值读草稿，点击立刻反映在胶囊上；
			//   · 连点两下时两笔写入排成一条链，保证"最后一次点击"最后落盘，
			//     不会因为两次 set 快慢颠倒而回退。
			//   ⚠️ 目标文本在**点击时**就算好再入链（不是入链后读快照重算）：胶囊是"切换"语义，
			//      若等落盘后拿旧快照重算，往返窗口内的第二下会以旧值为基准 ⇒ 第一下被吞掉。
			const remindNodesWriteChain = (0, react.useRef)(Promise.resolve());
			const toggleRemindNode = (which, keyName, savedText, fallbackNodes, node) => {
				const base = remindNodesDraft[which] === null ? String(savedText || "") : remindNodesDraft[which];
				const text = remindNodesToggleOf(base, node, fallbackNodes);
				setRemindNodesDraft((p) => ({ ...p, [which]: text }));   // 立刻显示新的选中态
				const run = remindNodesWriteChain.current.then(async () => {
					const ok = await commit(keyName, text);
					// 宿主没接受 ⇒ 撤掉草稿，胶囊回到真实值（saveError 横幅已经在说明原因）。
					// 只撤"还是这一笔文本"的草稿：后面还排着更新的点击时，别把那个意图也抹掉。
					if (!ok) setRemindNodesDraft((p) => (p[which] === text ? { ...p, [which]: null } : p));
				});
				remindNodesWriteChain.current = run.catch(() => {});
				return run;
			};
			// 草稿只在"宿主还没追上"的窗口里存在：一旦已保存值与草稿是**同一组档位**，就撤掉草稿
			// （理由同上面「展示」草稿的 A5 修复：外部改了配置，本页不能永久停在旧值）。
			// 比较的是**解析后的档位**而不是原文：空串 / "6，2" 这类写法差异不该把草稿留住。
			const remindEndSavedText = String(s.remindEndNodes || "");
			const remindNodesKeyOf = (text, fallbackNodes) => remindNodesOf(text, fallbackNodes).join(",");
			(0, react.useEffect)(() => {
				setRemindNodesDraft((prev) => {
					let next = prev;
					const drop = (which, savedText, fallbackNodes) => {
						if (next[which] === null) return;
						if (remindNodesKeyOf(next[which], fallbackNodes) !== remindNodesKeyOf(savedText, fallbackNodes)) return;
						if (next === prev) next = { ...prev };
						next[which] = null;
					};
					drop("end", remindEndSavedText, REMIND_DEFAULT_END_NODES);
					return next;
				});
			}, [remindEndSavedText]);

			const setOrder = async (nextIds) => { await commit("order", nextIds); };
			// 重置排序：写空数组而不是 null —— 宿主 settings schema 是 z.array(z.string())，
			// 写 null 会被校验拒绝（旧实现因此永久点不动，还抛未捕获 rejection）；applyOrder 对空数组等价"未设置"
			const resetOrder = async () => { await commit("order", []); };

			// ── 长按拖动排序：判定与落盘 ────────────────────────────────────────────────
			// 纯函数 orderMoveTo / orderIdsComplete（60-helpers.js）负责"插到目标前/后"，
			// 这里只做 DOM 命中与手势状态。规则：
			//   · pointerdown 后 260ms 未移动 >10px ⇒ 进入拖动（避免妨碍滚动）；
			//   · 拖动中 pointermove：按命中的行 + 指针在该行上半/下半决定插前/插后；
			//   · 指针贴近可视区上/下 48px ⇒ 自动滚动，便于长列表远距离拖；
			//   · pointerup：把预览顺序写回 order（dragOrder 为 null 或未变化 ⇒ 不写）；
			//   · 过滤（搜索/只看已启用）只影响显示，目标行的位置按全量顺序算。
			const dragIdsNow = () => orderIdsComplete(order, allEntries.map((x) => x.id));
			const findScrollParent = (el) => {
				let node = el;
				while (node && node !== document.body) {
					const style = window.getComputedStyle(node);
					if (/(auto|scroll)/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 4) return node;
					node = node.parentElement;
				}
				return null;
			};
			const clearLongPress = () => {
				const r = dragRef.current;
				if (r.timer) { clearTimeout(r.timer); r.timer = 0; }
			};
			// 拖动期间的事件挂在 window 上（capture 阶段），**不**靠手柄上的 pointer 捕获：
			// 行重排会把 DOM 节点 insertBefore 搬走，节点一搬指针捕获/手柄上的 pointermove 就丢了
			// （2026-11-16 真机复现：拖一下只动一格、之后彻底不动）。window 监听与 DOM 重排无关。
			const dragDetachRef = (0, react.useRef)(null);
			const endDragSession = () => {
				const detach = dragDetachRef.current;
				dragDetachRef.current = null;
				if (detach) detach();
				if (dragRafRef.current) { cancelAnimationFrame(dragRafRef.current); dragRafRef.current = 0; }
				document.body.classList.remove("gacha-cal-dragging");
			};
			// 组件卸载（关掉设置页）时若还在拖动：清掉 window 监听与 body 类
			(0, react.useEffect)(() => () => { endDragSession(); ghostRemoveNow(); }, []);
			// settlingOrder 清理：settings 快照的 order 追平后立刻清（避免久占）；
			// 8s 超时兜底（写失败/订阅没来时不至于永久停在前瞻顺序上）。
			(0, react.useEffect)(() => {
				if (!settlingOrder) return;
				const same = Array.isArray(order) && order.length === settlingOrder.length
					&& order.every((id, i) => id === settlingOrder[i]);
				if (same) { setSettlingOrder(null); return; }
				const timer = setTimeout(() => setSettlingOrder(null), 8000);
				return () => clearTimeout(timer);
			}, [order, settlingOrder]);
			// ── 浮起跟随的幽灵行 ───────────────────────────────────────────────────────
			// 用 cloneNode 复制被拖行、position:fixed 放在 body 上，指针到哪它到哪（直接改 transform，
			// 每帧只动合成层，不触发 React 渲染）。原行保留在原位当"占位"（is-dragging 半透明）。
			const ghostCreate = (rowEl, pointerX, pointerY) => {
				ghostRemoveNow();
				if (!rowEl) return;
				const rect = rowEl.getBoundingClientRect();
				dragGrabRef.current = { x: pointerX - rect.left, y: pointerY - rect.top };
				const ghost = rowEl.cloneNode(true);
				ghost.setAttribute("data-ghost-id", rowEl.getAttribute("data-gacha-id") || "");
				ghost.removeAttribute("data-gacha-id");
				ghost.querySelectorAll("[data-gacha-id]").forEach((n) => n.removeAttribute("data-gacha-id"));
				ghost.querySelectorAll("input,select,button").forEach((n) => { n.disabled = true; });
				// ⚠️ 必须去掉行类：FLIP 按 `.gacha-cal-settings-row` 命中行并在重排时写/清 transform，
				//    幽灵若带这个类就会被一起处理 ⇒ 瞬间跳到 (0,0) 再抽回来（2026-11-17 真机"闪现左上角"）
				ghost.classList.remove("gacha-cal-settings-row", "is-dragging");
				ghost.classList.add("gacha-cal-drag-ghost");
				ghost.style.width = rect.width + "px";
				ghost.style.height = rect.height + "px";
				ghost.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
				dragGhostPosRef.current = { x: rect.left, y: rect.top };
				dragGhostTargetRef.current = { x: rect.left, y: rect.top };
				document.body.appendChild(ghost);
				dragGhostRef.current = ghost;
			};
			// 把幽灵目标位置钳制在列表容器内（左右上下各留 4px）：
			// 快速拖动时指针会甩出窗口/容器（窗口外还能收到 pointermove，clientY 可以是负数），
			// 不钳制的话幽灵会一路飞出屏幕（用户反馈"向左上抽搐、飞到屏幕外"）。
			const clampGhostTarget = (x, y) => {
				const ghost = dragGhostRef.current;
				const w = ghost ? ghost.offsetWidth : 0;
				const h = ghost ? ghost.offsetHeight : 0;
				const box = dragScrollRef.current ? dragScrollRef.current.getBoundingClientRect() : null;
				const left = (box ? box.left : 0) + 4;
				const right = (box ? box.right : window.innerWidth) - w - 4;
				const top = (box ? box.top : 0) + 4;
				const bottom = (box ? box.bottom : window.innerHeight) - h - 4;
				return {
					x: Math.max(left, Math.min(right, x)),
					y: Math.max(top, Math.min(bottom, y))
				};
			};
			const ghostMove = (pointerX, pointerY) => {
				if (!dragGhostRef.current) return;
				const off = dragGrabRef.current;
				dragGhostTargetRef.current = clampGhostTarget(pointerX - off.x, pointerY - off.y);
			};
			// 松手：幽灵动画落回"占位行"所在位置，再移除
			const ghostDrop = () => {
				const ghost = dragGhostRef.current;
				dragGhostRef.current = null;
				if (!ghost) return;
				const id = ghost.getAttribute("data-ghost-id");
				const rowEl = id ? document.querySelector(`[data-gacha-id="${id}"]`) : null;
				const rect = rowEl ? rowEl.getBoundingClientRect() : ghost.getBoundingClientRect();
				const cur = dragGhostPosRef.current;
				ghost.style.transform = `translate3d(${cur.x}px, ${cur.y}px, 0)`;
				// 强制一帧后再上过渡，避免起点被合并导致"瞬移"
				void ghost.offsetWidth;
				ghost.style.transition = "transform .18s cubic-bezier(.2,.8,.2,1), opacity .18s ease";
				ghost.style.transform = `translate3d(${rect.left}px, ${rect.top}px, 0)`;
				ghost.style.opacity = "0.25";
				const el = ghost;
				setTimeout(() => el.remove(), 200);
			};
			const ghostRemoveNow = () => {
				const ghost = dragGhostRef.current;
				dragGhostRef.current = null;
				if (ghost) ghost.remove();
			};
			// ── FLIP：重排后让其它行"滑"到新位置（而不是一格一格跳）──────────────
			const captureRowTops = () => {
				const map = new Map();
				document.querySelectorAll('.gacha-cal-settings-row:not(.gacha-cal-drag-ghost)').forEach((r) => {
					map.set(r.getAttribute("data-gacha-id"), r.getBoundingClientRect().top);
				});
				return map;
			};
			(0, react.useLayoutEffect)(() => {
				if (!dragOrder || !dragFlipRef.current) return;
				const prev = dragFlipRef.current;
				dragFlipRef.current = null;
				document.querySelectorAll('.gacha-cal-settings-row:not(.gacha-cal-drag-ghost)').forEach((r) => {
					const id = r.getAttribute("data-gacha-id");
					const before = prev.get(id);
					if (before == null) return;
					const dy = before - r.getBoundingClientRect().top;
					if (Math.abs(dy) < 1) return;
					r.style.transition = "none";
					r.style.transform = `translateY(${dy}px)`;
					requestAnimationFrame(() => {
						r.style.transition = "transform .18s cubic-bezier(.2,.8,.2,1)";
						r.style.transform = "";
					});
				});
			}, [dragOrder]);
			// 真正进入拖动（鼠标按下即进；触摸/笔要长按 260ms，避免滑动列表时误触）。
			const beginDrag = (id, rowEl, startX, startY) => {
				const r = dragRef.current;
				r.active = true;
				r.timer = 0;
				dragOrderRef.current = orderIdsComplete(order, allEntries.map((x) => x.id));
				setSettlingOrder(null);
				dragFlipRef.current = captureRowTops();     // FLIP 基准（此刻还未重排）
				if (rowEl) ghostCreate(rowEl, startX, startY);
				setDragId(id);
				setDragOrder(dragOrderRef.current);
				document.body.classList.add("gacha-cal-dragging");
				dragPointRef.current = { x: r.startX, y: r.startY };
				dragRafRef.current = requestAnimationFrame(dragTick);
				const move = (ev) => onHandlePointerMove(ev);
				const up = (ev) => { endDragSession(); onHandlePointerUp(ev); };
				const cancel = () => { endDragSession(); ghostRemoveNow(); dragReset("pointercancel"); };
				window.addEventListener("pointermove", move, true);
				window.addEventListener("pointerup", up, true);
				window.addEventListener("pointercancel", cancel, true);
				dragDetachRef.current = () => {
					window.removeEventListener("pointermove", move, true);
					window.removeEventListener("pointerup", up, true);
					window.removeEventListener("pointercancel", cancel, true);
				};
			};
			const onHandlePointerDown = (e, id) => {
				if (e.button != null && e.button !== 0) return;      // 只认左键/触摸
				clearLongPress();
				const r = dragRef.current;
				r.id = id; r.active = false; r.startX = e.clientX; r.startY = e.clientY; r.pointerId = e.pointerId;
				dragScrollRef.current = findScrollParent(e.currentTarget);
				// 2026-11-16 真机：鼠标用户按住 260ms 再拖很别扭（"不太能用"）⇒ 鼠标按下即拖；
				// 触摸/笔保留长按 260ms（否则在列表上滑一下就误触发拖动）。
				const rowEl = e.currentTarget && e.currentTarget.closest ? e.currentTarget.closest("[data-gacha-id]") : null;
				if (e.pointerType === "mouse") { beginDrag(id, rowEl, e.clientX, e.clientY); return; }
				r.timer = setTimeout(() => beginDrag(id, rowEl, r.startX, r.startY), 260);
			};
			const dragReset = (why) => {
				const r = dragRef.current;
				clearLongPress();
				r.active = false;
				r.id = null;
				dragOrderRef.current = null;
				dragScrollRef.current = null;
				setDragId(null);
				setDragOrder(null);
				if (why) endDragSession();
			};
			// 指针命中的行 → 插到该行前/后（拖动中每帧/每次移动都调它）
			const reorderAt = (clientX, clientY) => {
				const r = dragRef.current;
				if (!r.active || !r.id) return;
				const el = document.elementFromPoint(clientX, clientY);
				const row = el && el.closest ? el.closest("[data-gacha-id]") : null;
				if (!row) return;
				const overId = row.getAttribute("data-gacha-id");
				if (!overId || overId === r.id) return;
				const rect = row.getBoundingClientRect();
				const before = clientY < rect.top + rect.height / 2;
				const base = dragOrderRef.current || dragIdsNow();
				const next = orderMoveTo(base, r.id, overId, before);
				if (next.join("|") === base.join("|")) return;
				dragFlipRef.current = captureRowTops();     // 重排前记下各行位置（FLIP）
				dragOrderRef.current = next;
				setDragOrder(next);
			};
			// 自动滚动：指针停在滚动容器上/下 48px 内时，**每帧**滚一点并重新命中
			// （只靠 pointermove 滚不动：用户停住不动时没有新事件，长列表拖不过去）。
			const dragTick = () => {
				dragRafRef.current = 0;
				const r = dragRef.current;
				if (!r.active) return;
				const scroller = dragScrollRef.current;
				if (scroller) {
					const box = scroller.getBoundingClientRect();
					const { x, y } = dragPointRef.current;
					if (y < box.top + 48) scroller.scrollBy(0, -16);
					else if (y > box.bottom - 48) scroller.scrollBy(0, 16);
					reorderAt(x, y);
				}
				// 幽灵行平滑跟随：每帧向目标插值（快速甩动时不会一格一格"抽"，看起来跟手且不抖）
				const ghost = dragGhostRef.current;
				if (ghost) {
					const cur = dragGhostPosRef.current;
					const tgt = dragGhostTargetRef.current;
					cur.x += (tgt.x - cur.x) * 0.55;
					cur.y += (tgt.y - cur.y) * 0.55;
					if (Math.abs(tgt.x - cur.x) < 0.4) cur.x = tgt.x;
					if (Math.abs(tgt.y - cur.y) < 0.4) cur.y = tgt.y;
					ghost.style.transform = `translate3d(${cur.x}px, ${cur.y}px, 0)`;
				}
				dragRafRef.current = requestAnimationFrame(dragTick);
			};
			const onHandlePointerMove = (e) => {
				const r = dragRef.current;
				if (!r.active) {
					// 触摸长按未成：指针一动就取消（滚动/点击不被打断）
					if (r.timer && (Math.abs(e.clientX - r.startX) + Math.abs(e.clientY - r.startY) > 10)) clearLongPress();
					return;
				}
				dragPointRef.current = { x: e.clientX, y: e.clientY };
				ghostMove(e.clientX, e.clientY);
				reorderAt(e.clientX, e.clientY);
			};
			const onHandlePointerUp = async (e) => {
				const r = dragRef.current;
				if (!r.active) { dragReset(null); return; }
				const next = dragOrderRef.current;
				ghostDrop();
				dragReset(null);
				if (!next) return;
				const base = dragIdsNow();
				if (next.join("|") === base.join("|")) return;
				setSettlingOrder(next);          // 先按新顺序渲染（不弹回旧顺序）
				await setOrder(next);            // 写盘；快照追上后由下面的 effect 清理
			};

			// 展示开关（勾选/取消勾选）
			// 三态语义见 60-helpers.js 的 isEntryHidden：hidden = 明确关掉，shown = 明确打开
			// （shown 用来把「出厂默认隐藏 defaultHidden」的条目重新打开）。
			// 每次切换都把 id 从**另一个**列表里摘掉，避免两边同时存在造成判定歧义。
			//
			// A1 修复（2026-10-17）：**决策与显示必须同源**。
			//   复选框的显示值 = `shownNow(g)`（草稿优先）；而旧实现是"显示一处、决策另一处"：
			//   显示用草稿，决策却交给 toggleHidden(g.id) —— 后者用**渲染快照 `s`** 反判
			//   isHiddenNow。宿主一次写入往返实测 1.4~3.6s，第二次点击落在往返窗口内时 `s`
			//   还是旧的 ⇒ 又走「隐藏」分支 ⇒ 复选框显示"已显示"、store 里其实仍是隐藏
			//   （刷新才现原形；审计已真机复现）。
			//   现在 onChange 用**同一个** `shownNow(g)` 取反得到目标状态，交给下面按目标状态
			//   落盘的函数；该函数不再反判快照里的成员"当前值"，而是由目标状态**强制**决定
			//   id 在两个列表里的归属（病根就是"store 里到底是什么"不可信，所以不能"看着
			//   不用写就不写"），并且：
			//     · 串行化：连点两次时第二笔在第一笔落盘后再算 ⇒ 终态 = 最后一次点击；
			//     · 列表内容取**执行时的最新快照**（scope.getSnapshot() 是纯读、不触发渲染，
			//       与 2026-10-16「写后不再手写 setSnapshot」的根修不冲突）⇒ 不会拿旧列表
			//       覆盖掉别的行刚写进去的改动。
			const shownNow = (g) => (Object.prototype.hasOwnProperty.call(showDraft, g.id) ? !!showDraft[g.id] : !isEntryHidden(g, s));
			// ── 游戏列表的搜索 / 筛选（待办第 4 项）────────────────────────────────────
			// 要渲染的行 = 「搜游戏名」∩「只看已启用」，**组合生效**；顺序沿用 ordered（不改用户拖的排序）。
			// 全走 60-helpers.js 的 settingsGamesFilter（纯函数，与面板那边共用同一套归一规则）。
			// 「展示中」用**草稿优先**的 shownNow 判定：勾/取消后当拍筛选就跟着变，不落后一次写入往返。
			// ⚠️ 只在**显示层**过滤：`ordered`（全量、用于上移/下移的真实边界）与任何设置写入都不动。
			const sorted = settingsGamesFilter(dragLiveOrdered, {
				query: gameQuery,
				onlyShown,
				isShown: (g) => shownNow(g)
			});
			const setEntryShown = (id, shouldShow) => {
				const run = showWriteChain.current.then(async () => {
					const snap = scope.getSnapshot();
					const live = snap && snap.status === "ready" ? snap.value : null;
					const lh = live && Array.isArray(live.hidden) ? live.hidden : hidden;
					const lw = live && Array.isArray(live.shown) ? live.shown : shown;
					// 目标状态 ⇒ 终态内容：开 = hidden 里没有它且 shown 里有它（defaultHidden 的条目靠 shown 才能显示）；
					//                    关 = hidden 里有它且 shown 里没有它。
					const nextHidden = shouldShow ? lh.filter((x) => x !== id) : (lh.includes(id) ? lh : [...lh, id]);
					const nextShown = shouldShow ? (lw.includes(id) ? lw : [...lw, id]) : lw.filter((x) => x !== id);
					await commit("hidden", nextHidden);
					await commit("shown", nextShown);
				});
				showWriteChain.current = run.catch(() => {});
				return run;
			};
			// ── 「提醒」逐条目开关（到期提醒（送达）的逐行钩子，不属于轮播）────────────────────
			// 2026-10-30 起送达侧**真的消费它**（宿主 runRemindRound → 65-remind.js 的
			// remindAllowedTickOf），这一列已恢复显示（SHOW_REMIND_COLUMN = true）。
			// 2026-11-09 语义改成「**默认全选 + 取消列表**」（用户要求）：
			//   · 配置键 remindOffGames = 用户**手动取消**的条目 id 列表；出厂 [] = 全部勾选；
			//   · 勾选显示值 = 展示中 ∧ 不在取消列表里；
			//   · **「展示」是提醒的上位**：展示关着 ⇒ 这一格 disabled 且显示未勾选（见下面的渲染）；
			//     而且**不写** remindOffGames ⇒ 重新打开展示就自动回到勾选（不搬旧值，是现算的）。
			// 读取走 remindOffGamesOf（与送达侧同一处归一）：数组 ⇒ 忽略非字符串元素；不是数组 / 缺失
			// ⇒ 回落出厂 `[]`（= 谁都没取消）—— 否则"配置读坏"会表现为"全都不勾"。
			// 写入链路与「展示」相同：目标状态驱动 + 串行链 + 执行时读最新快照（避免连点互相覆盖）。
			const remindOffIds = remindOffGamesOf(s.remindOffGames, DEFAULT_SETTINGS.remindOffGames);
			const remindAllowedNow = (id) => (Object.prototype.hasOwnProperty.call(remindDraft, id)
				? !!remindDraft[id]
				: !remindOffIds.includes(id));
			const setEntryRemind = (id, shouldRemind) => {
				const run = remindWriteChain.current.then(async () => {
					const snap = scope.getSnapshot();
					const live = snap && snap.status === "ready" ? snap.value : null;
					// **展示是上位**：这一条当前没展示 ⇒ 不写任何东西（连"取消"也不写）——
					// 灰掉的那一格只是"展示关着"的可视化，不是用户的取消意图（数据保持干净）。
					const entry = entriesById[id];
					if (!entry || isEntryHidden(entry, live || s)) return;
					const cur = remindOffGamesOf(live ? live.remindOffGames : s.remindOffGames, DEFAULT_SETTINGS.remindOffGames);
					// 取消列表：勾上 = 从列表里摘掉；取消 = 并入（幂等，避免重复 id）。
					const next = shouldRemind
						? cur.filter((x) => x !== id)
						: (cur.includes(id) ? cur.slice() : [...cur, id]);
					await commit("remindOffGames", next);
				});
				remindWriteChain.current = run.catch(() => {});
				return run;
			};
			// ── A5（低）：两个草稿一旦写入就**永不清除** ⇒ 会话内长期遮蔽 store 值 ──────────────
			// 症状：别的页面实例 / 外部 RPC（settings/mutate）改了同一个 id 之后，本页控件还停在
			// 旧草稿上，只有刷新（重新挂载、草稿清空）才对齐。
			// 修法：**仅当 store 现值已经等于草稿值**时，把该条目从草稿里删掉 —— 显示值不变
			// （回落去读 store），但草稿不再挡着后续的外部写入。
			//   ⚠️ 不能无条件清：写入还没落盘时 store 还是旧值，那会把用户刚点的意图抹掉（控件弹回）。
			// 依赖键按**值**派生（宿主每次写入都换掉数组对象，按引用当依赖会白跑；理由同面板 A3）。
			const hiddenKey = (Array.isArray(s.hidden) ? s.hidden : []).join("\u0000");
			const shownKey = (Array.isArray(s.shown) ? s.shown : []).join("\u0000");
			const remindOffKey = remindOffGamesOf(s.remindOffGames, DEFAULT_SETTINGS.remindOffGames).join("\u0000");
			const entriesById = {};
			for (const x of allEntries) entriesById[x.id] = x;
			(0, react.useEffect)(() => {
				const store = parseJsonStr(s.gameColors, {});
				let changed = false;
				const next = {};
				for (const id of Object.keys(colorDraft)) {
					const cur = typeof store[id] === "string" ? store[id] : "";
					// 值已相等（十六进制大小写不敏感）⇒ 草稿使命完成，删掉它
					if (cur && cur.toLowerCase() === String(colorDraft[id] || "").toLowerCase()) { changed = true; continue; }
					next[id] = colorDraft[id];
				}
				if (changed) setColorDraft(next);
			}, [s.gameColors, colorDraft]);
			(0, react.useEffect)(() => {
				let changed = false;
				const next = {};
				for (const id of Object.keys(showDraft)) {
					const g = entriesById[id];
					// 条目已被删除 ⇒ 草稿没有意义，丢掉；否则 store 的可见性已与草稿相等 ⇒ 丢掉
					if (!g || (!isEntryHidden(g, s) === !!showDraft[id])) { changed = true; continue; }
					next[id] = showDraft[id];
				}
				if (changed) setShowDraft(next);
			}, [hiddenKey, shownKey, s.customEntries, showDraft]);
			// 提醒草稿的同一套清理：store 值已相等（或条目被删）⇒ 丢掉草稿；依赖按值而不是数组引用。
			(0, react.useEffect)(() => {
				let changed = false;
				const next = {};
				for (const id of Object.keys(remindDraft)) {
					const g = entriesById[id];
					if (!g || (!remindOffIds.includes(id) === !!remindDraft[id])) { changed = true; continue; }
					next[id] = remindDraft[id];
				}
				if (changed) setRemindDraft(next);
			}, [remindOffKey, s.customEntries, remindDraft]);
			// 删除条目：内置条目记入 removed；自定义条目从 customEntries 移除
			const removeEntry = async (g) => {
				if (g.custom) {
					const next = customs.filter((c) => c.id !== g.id);
					const nextRaw = JSON.stringify(next);
					await commit("customEntries", nextRaw);
					// 顺手清掉这个自定义 id 在其它设置键里的引用（hidden/shown/order/removed/remindOffGames、
					// customUrls/customEventUrls/gameColors）—— 否则删完会留下死 id（2026-11-17 用户发现）。
					const patch = pruneCustomRefsOf({ ...s, customEntries: nextRaw });
					for (const key of Object.keys(patch)) await commit(key, patch[key]);
				} else {
					await commit("removed", [...removed, g.id]);
				}
			};
			// 恢复条目：清空删除记录与自定义条目
			const restoreAll = async () => {
				await commit("removed", []);
				await commit("customEntries", "[]");
			};
			// 爬取地址：默认/备选源/自定义。customUrls[id] 存选中值：
			// - 无 key → 默认源；- 值 === "custom:<用户输入>" → 自定义输入；- 其它（如 "proxy:https://..."）→ 备选源值
			const entryUrlMode = (id, g) => {
				// T3：不再每行重新 parseJsonStr —— 本组件渲染开头已经解析出 `urls`（见上面
				// `const urls = parseJsonStr(s.customUrls, {})`），而这里每渲染一次就有 28 行 × 2 个选择器
				// 各 parse 一遍（真机实测：12 次取色拖动共 2316 次 JSON.parse 的主因之一）。
				// 直接用同一份已解析结果，语义完全一致（同一字符串 + 同一个 parseJsonStr 回退语义）。
				if (!urls || typeof urls !== "object" || !Object.prototype.hasOwnProperty.call(urls, id)) return "default";
				const v = urls[id];
				if (typeof v === "string" && v.startsWith("custom:")) return "custom";
				// 备选源标识（老配置的 proxy:/gk-*: 在这里翻译成新标识）。
				// "" = 该标识已并入"默认源"（如 ba-global 的旧 GameKee 备选 → 默认就是 GameKee）→ 回显"默认"，
				// 否则 <select> 的值匹配不到任何 option，控件会显示空白（用户以为来源丢了）。
				return normalizeSourceId(v) || "default";
			};
			// ── 来源地址写入（卡池 customUrls / 活动 customEventUrls）────────────────────────
			// 与「展示」的 setEntryShown 同一套：串行链 + 执行时读最新快照 —— 否则往返窗口内的第二笔
			// 会拿旧表覆盖第一笔。文本输入再叠一层尾沿去抖：敲一串字符只发一次写入（原先每个按键
			// 一次 commit = 一次宿主往返 + 整页重渲染，还会把半截地址写进配置）。
			const URL_WRITE_DEBOUNCE_MS = 300;
			const urlSideOf = (side) => (side === "event"
					? { key: "customEventUrls", chain: eventUrlWriteChain }
					: { key: "customUrls", chain: urlWriteChain });
			// 执行时的最新表（scope.getSnapshot() 是纯读、不触发渲染）；读不到就回落渲染快照。
			const liveUrlMapOf = (key) => {
				const snap = scope.getSnapshot();
				const live = snap && snap.status === "ready" ? snap.value : null;
				const cur = parseJsonStr(live ? live[key] : s[key], {});
				return cur && typeof cur === "object" ? { ...cur } : {};
			};
			const writeUrlMap = (side, mutate) => {
				const { key, chain } = urlSideOf(side);
				const run = chain.current.then(async () => commit(key, JSON.stringify(mutate(liveUrlMapOf(key)))));
				chain.current = run.catch(() => {});
				return run;
			};
			const flushUrlWrite = (side) => {
				const pending = urlPending.current[side];
				if (Object.keys(pending).length === 0) return Promise.resolve(true);
				const { key, chain } = urlSideOf(side);
				const run = chain.current.then(async () => {
					const next = liveUrlMapOf(key);
					const wrote = [];
					for (const id of Object.keys(pending)) {
						next[id] = "custom:" + pending[id];
						wrote.push([id, pending[id]]);
					}
					const accepted = await commit(key, JSON.stringify(next));
					// 只清「写出去时就是这个值」的那些：写失败留着等下次 flush；期间又改过的不动。
					if (accepted) for (const [id, v] of wrote) if (pending[id] === v) delete pending[id];
					return accepted;
				});
				chain.current = run.catch(() => {});
				return run;
			};
			const scheduleUrlWrite = (side, id, value) => {
				urlPending.current[side][id] = value;
				const timer = urlTimer.current;
				if (timer[side] !== null) window.clearTimeout(timer[side]);
				timer[side] = window.setTimeout(() => { timer[side] = null; void flushUrlWrite(side); }, URL_WRITE_DEBOUNCE_MS);
			};
			const setUrlMode = (id, mode) => {
				// 模式切换是这一条的最终意图：还没落盘的输入作废（否则去抖 flush 会把它写回去）。
				delete urlPending.current.gacha[id];
				return writeUrlMap("gacha", (urls) => {
					// 形参 `urls` = 执行时读到的最新表（外层同名的是渲染快照，这里不用它）。
					const next = { ...(urls || {}) };
					if (mode === "default") delete next[id];
					else if (mode === "custom") next[id] = "custom:" + (customInputs[id] ?? "");
					else next[id] = mode;   // 备选源标识（url 或 id）
					return next;
				});
			};
			const setCustomUrl = (id, value) => {
				setCustomInputs((p) => ({ ...p, [id]: value }));
				scheduleUrlWrite("gacha", id, value);
			};
			const flushCustomUrl = () => { void flushUrlWrite("gacha"); };
			// 活动来源地址：默认/自定义（存 customEventUrls），判定同上（custom: 前缀）
			const eventUrls = parseJsonStr(s.customEventUrls, {});
			const eventUrlMode = (id) => {
				// T3：同 entryUrlMode —— 复用本渲染开头解析好的 eventUrls，不再逐行 parse。
				const eu = eventUrls;
				if (!eu || typeof eu !== "object" || !Object.prototype.hasOwnProperty.call(eu, id)) return "default";
				const v = eu[id];
				// 同 entryUrlMode：已并入默认源的旧标识（normalizeSourceId 归一为空串）→ 回显"默认"
				return String(v ?? "").startsWith("custom:") ? "custom" : (normalizeSourceId(v) || "default");
			};
			const setEventUrlMode = (id, mode) => {
				delete urlPending.current.event[id];
				return writeUrlMap("event", (eventUrls) => {
					// 形参 `eventUrls` = 执行时读到的最新表（外层同名的是渲染快照，这里不用它）。
					const next = { ...(eventUrls || {}) };
					// default 才删 key；备选活动源的 url/id 原样存入（否则控件会弹回「默认」，用户永远选不上）。
					if (mode === "custom") next[id] = "custom:" + (eventCustomInputs[id] ?? "");
					else if (mode === "default") delete next[id];
					else next[id] = mode;
					return next;
				});
			};
			const setCustomEventUrl = (id, value) => {
				setEventCustomInputs((p) => ({ ...p, [id]: value }));
				scheduleUrlWrite("event", id, value);
			};
			const flushCustomEventUrl = () => { void flushUrlWrite("event"); };
			// 卸载时把还没落盘的输入写出去（排进同一条串行链，保证它落在在飞那笔之后；
			// 但直接走 scope.set —— 卸载后不再碰本组件的 state），并清掉去抖计时器。
			(0, react.useEffect)(() => () => {
				const timer = urlTimer.current;
				for (const side of ["gacha", "event"]) {
					if (timer[side] !== null) { window.clearTimeout(timer[side]); timer[side] = null; }
					const pending = urlPending.current[side];
					if (Object.keys(pending).length === 0) continue;
					const { key, chain } = urlSideOf(side);
					chain.current = chain.current.then(() => {
						const next = liveUrlMapOf(key);
						for (const id of Object.keys(pending)) next[id] = "custom:" + pending[id];
						return Promise.resolve(scope.set(key, JSON.stringify(next))).catch(() => {});
					});
				}
			}, []);
			// 每游戏主题色：写入 gameColors（{ id: "#rrggbb" }）。非法/空值 = 删除该项 ⇒ 回落到出厂色/名字哈希。
			//
			// 写入节流（任务 2）：<input type="color"> 在原生取色器里**拖动**时会高频发 input 事件，
			// 原实现每个事件都 commit 一次（= 一次 settings/mutate + 一次整页重渲染；真机实测 12 次连续
			// 事件 = 12 次 mutate + 2738ms 长任务）。现在：
			//   · onChange 只更新本地草稿（颜色立刻跟着手指变，视觉不变）+ 把值记进 pending；
			//   · 落盘推迟到 **120ms 静默期**结束（尾沿去抖）⇒ 连续拖动只有最后一次值真正发出去；
			//   · blur / pointerup / keyup 立即 flush ⇒ "停手就生效"；
			//   · pending 只在**写入被宿主接受后**才清 ⇒ 两次写入交叠时不会丢掉另一次的值，
			//     写失败也会留在队列里等下一次 flush 重试。
			const liveSettings = (0, react.useRef)(s);
			liveSettings.current = s;
			const colorWrite = (0, react.useRef)({ timer: null, pending: null });
			const flushGameColors = async () => {
				const cw = colorWrite.current;
				if (cw.timer !== null) { window.clearTimeout(cw.timer); cw.timer = null; }
				const batch = cw.pending;
				if (!batch || !Object.keys(batch).length) return;
				// 基线用**最新快照**（ref 读，避免计时器闭包停在旧渲染），再叠加尚未落盘的 pending
				const next = { ...parseJsonStr(liveSettings.current.gameColors, {}) };
				for (const id of Object.keys(batch)) {
					const v = batch[id];
					if (v && /^#[0-9a-f]{6}$/i.test(v)) next[id] = v; else delete next[id];
				}
				const accepted = await commit("gameColors", JSON.stringify(next));
				if (accepted) {
					const cur = colorWrite.current.pending;
					if (cur) for (const id of Object.keys(batch)) if (cur[id] === batch[id]) delete cur[id];
				}
			};
			const setGameColor = (id, value) => {
				colorWrite.current.pending = { ...(colorWrite.current.pending || {}), [id]: value };
				if (colorWrite.current.timer !== null) window.clearTimeout(colorWrite.current.timer);
				colorWrite.current.timer = window.setTimeout(() => { colorWrite.current.timer = null; flushGameColors(); }, 120);
			};
			// A2（低）：取色器的落盘计时器原先**没有卸载清理**（本组件另外两处计时器都有：
			// useCycle 与面板的每分钟时钟）。宿主一次写入往返 1.4~3.6s，用户"改完色立刻切走设置页"
			// 时那个 120ms 尾沿计时器仍会在**已卸载**的组件上触发 flushGameColors ⇒ 白发一次
			// settings/mutate（真机实测：切走后仍多一笔 gameColors 写入）。
			// 卸载时**只清计时器、不 flush**（flush 就是发请求）；pending 一并丢弃，
			// 于是卸载后既不会有请求、也不可能再碰本组件的 state（commit 里的 setSaveError）。
			(0, react.useEffect)(() => () => {
				const cw = colorWrite.current;
				if (!cw) return;
				if (cw.timer !== null) { window.clearTimeout(cw.timer); cw.timer = null; }
				cw.pending = null;
			}, []);
			// 添加自定义条目：名称/图标手动填，卡池与活动内容由链接解析产出
			const addEntry = async () => {
				if (!form.name.trim() || !form.url.trim()) return;
				const id = "custom-" + Date.now().toString(36);
				const entry = {
					id,
					name: form.name.trim(),
					icon: form.icon.trim(),
					url: form.url.trim(),
					eventUrl: form.eventUrl.trim(),
					// 主题色（可选）：留着作为该条目的出厂色，设置里的取色器仍可覆盖它
					color: form.color.trim()
				};
				await commit("customEntries", JSON.stringify([...customs, entry]));
				setForm({ name: "", icon: "", url: "", eventUrl: "", color: "" });
				setAdding(false);
			};
			const updateForm = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));

			// 每游戏主题色覆盖表（设置里存 JSON 字符串；解析失败回空表 = 全部用出厂色/名字哈希）
			const gameColorMap = parseJsonStr(s.gameColors, {});
			// 选择器/输入框统一样式；textOverflow/overflow 让长选项文本省略截断，避免与下拉箭头重叠
			const inputStyle = { padding: "2px 6px", border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-base)", color: "var(--dsw-alias-label-primary)", borderRadius: 6, fontSize: 12, maxWidth: "100%", textOverflow: "ellipsis", whiteSpace: "nowrap", overflow: "hidden" };
			const labelStyle = { display: "flex", alignItems: "center", gap: 6, fontSize: 12, flex: "none" };

			// 「提醒」档位胶囊（实际只显示「结束」一行：「开始」那一行 2026-10-28 起已注释掉，
			// 开始方向无配置键，草稿分支已删）：受控值 = 草稿优先、否则已保存值；
			// 选中态 = **判定侧真会用的档位**（remindNodesOf：显式空串 ⇒ 一颗都不选中）。
			// 可选集合 = 该方向的**出厂档位**（REMIND_DEFAULT_*_NODES，直接拿常量当 choices，
			// 不另抄一份）—— 不做自定义输入。
			const remindNodesValue = (which, saved) => (remindNodesDraft[which] === null ? String(saved || "") : remindNodesDraft[which]);
			// 一行 = 「标签 + 一排胶囊」：标签与胶囊之间 8px、胶囊之间 6px（视觉不挤）。
			// 胶囊是真的 <button>（可 Tab / 可回车 / aria-pressed 报告选中态），
			// 选中态走 .gacha-cal-chip--on（主题浅色底 + 深色字；未选中 = 灰描边 + 次级字色；
			// 两者的 hover 都在 styles/chip.css 里，各有轻微变化）。
			const remindChipRow = (which, labelText, savedText, fallbackNodes, keyName, noteText) => {
				const nodes = remindNodesOf(remindNodesValue(which, savedText), fallbackNodes);
				// 历史残留自愈：旧版本删自定义条目时只删了 customEntries、没清其它键 ⇒ 打开设置页时清一次。
			// 依赖全部相关键：宿主写回后快照更新、patch 变空，不会循环。
			(0, react.useEffect)(() => {
				const patch = pruneCustomRefsOf(s);
				const keys = Object.keys(patch);
				if (keys.length === 0) return;
				let alive = true;
				(async () => {
					for (const key of keys) {
						if (!alive) return;
						await commit(key, patch[key]);
					}
				})();
				return () => { alive = false; };
			}, [s.customEntries, s.hidden, s.shown, s.order, s.removed, s.remindOffGames, s.customUrls, s.customEventUrls, s.gameColors]);

			return (0, react_jsx_runtime.jsxs)("div", {
					key: which,
					style: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
					children: [
						(0, react_jsx_runtime.jsx)("span", { style: { flex: "none", fontSize: 12, color: "var(--dsw-alias-label-secondary)" }, children: labelText }),
						(0, react_jsx_runtime.jsxs)("div", {
							style: { display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" },
							children: fallbackNodes.map((n) => {
								const on = nodes.includes(n);
								return (0, react_jsx_runtime.jsx)("button", {
									type: "button",
									"aria-pressed": on ? "true" : "false",
									className: "gacha-cal-chip" + (on ? " gacha-cal-chip--on" : ""),
									title: (on ? "取消这档提醒：" : "选上这档提醒：") + remindNodeText(n),
									onClick: () => toggleRemindNode(which, keyName, savedText, fallbackNodes, n),
									children: remindNodeText(n)
								}, n);
							})
						}),
						noteText ? (0, react_jsx_runtime.jsx)("span", { style: { flex: "none", fontSize: 11, color: "var(--dsw-alias-label-tertiary)" }, children: noteText }) : null
					]
				});
			};

			return (0, react_jsx_runtime.jsxs)("div", {
				style: { display: "flex", flexDirection: "column", gap: 14, maxWidth: 720, fontSize: 13, padding: "2px 0 8px" },
				children: [
					// 标题行（2026-10-28 二次改）：**左侧** = 标题 + 版本号，**右侧** = Star 指引 + 关闭 ✕。
					// 用户要的形态：
					//     二游日历   v0.12.6                         ⭐ 觉得好用？去 GitHub 点个 Star  ✕
					// 布局：整行仍是 flex / alignItems:center / flexWrap:wrap；Star 组（链接 + ✕）
					// 用 marginLeft:"auto" 推到最右（不放链接自己身上，好让两者一起换行、一起消失）。
					//   · 标题：沿用 SETTINGS_SECTION_LABEL，fontSize 16 / fontWeight 600 不变；
					//   · 版本号：`v` + PLUGIN_VERSION（12px 三级字色，见 styles/settings-header.css 的 .gacha-cal-version）。
					//     ⚠️ **不许手写 "v0.12.6"**：PLUGIN_VERSION 由 build.mjs 用根 package.json 的 version
					//     注入（05-version.js 的占位符 → build.mjs 的 VERSION_TOKEN），cases-star.mjs 有防漂移守卫；
					//   · Star 链接：仍是 <a> + target="_blank" + rel，文案是用户要的原句（不加标点），
					//     样式复用 .gacha-cal-star-link（文字链接，不是按钮）；
					//   · 关闭 ✕：小 button（aria-label="不再显示"），点一下写 `starHintDismissed: true`，
					//     整组当拍消失、且持久化（重启也不再显示）。判定走 starHintShownOf（configValueOf 解包）。
					(0, react_jsx_runtime.jsxs)("div", {
						className: "gacha-cal-settings-title",
						style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" },
						children: [
							(0, react_jsx_runtime.jsx)("div", { style: { fontSize: 16, fontWeight: 600 }, children: SETTINGS_SECTION_LABEL }),
							(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-version", children: "v" + PLUGIN_VERSION }),
							starHintShown ? (0, react_jsx_runtime.jsxs)("div", {
								style: { marginLeft: "auto", display: "flex", alignItems: "center", gap: 4, flex: "none" },
								children: [
									(0, react_jsx_runtime.jsx)("a", {
										className: "gacha-cal-star-link",
										href: "https://github.com/EastMG/dsh-gacha-calendar",
										target: "_blank",
										rel: "noreferrer noopener",
										title: "去 GitHub 给这个插件点个 Star",
										children: "⭐ 觉得好用？去 GitHub 点个 Star"
									}),
									(0, react_jsx_runtime.jsx)("button", {
										type: "button",
										className: "gacha-cal-star-close",
										"aria-label": "不再显示",
										title: "不再显示这个提示",
										onClick: dismissStarHint,
										children: "✕"
									})
								]
							}) : null
						] }),
					saveError ? (0, react_jsx_runtime.jsx)("div", { style: { color: "var(--dsw-alias-state-error-primary, #d4380d)", fontSize: 12 }, children: saveError }) : null,
					// 配置表单本身的状态：只在"写不进去"时才出现，平时不占位。
					// 这一行是给"控件点了弹回原值、却没有任何提示"这类问题留的现场：
					// memory = 非本机连接（只读）；loading/unavailable = 宿主没把表单送到；
					// ready 但写仍被拒 = 该字段没进表单或修订号冲突。
					(formReady ? null : (0, react_jsx_runtime.jsx)("div", { style: { color: "var(--dsw-alias-state-error-primary, #d4380d)", fontSize: 12 }, children: "\u914D\u7F6E\u53EA\u8BFB\uFF1A" + formStateText })),
					(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 12, border: "1px solid var(--dsw-alias-border-l1)", borderRadius: 10, padding: "12px 14px", background: "var(--dsw-alias-bg-layer-1)" }, children: [
						(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }, children: [
							(0, react_jsx_runtime.jsxs)("label", { style: { display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }, children: [
								(0, react_jsx_runtime.jsx)("input", { type: "checkbox", checked: !!s.autoRefresh, onChange: (e) => commit("autoRefresh", e.target.checked) }),
								(0, react_jsx_runtime.jsx)("span", { children: "自动刷新" })
							] }),
							(0, react_jsx_runtime.jsxs)("label", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
								(0, react_jsx_runtime.jsx)("span", { style: { flex: "none" }, children: "刷新频率" }),
								(0, react_jsx_runtime.jsxs)("select", { className: "gacha-cal-select", value: String(currentMinutes), onChange: (e) => commit("refreshMinutes", Number(e.target.value)), children: [
									!inOptions ? (0, react_jsx_runtime.jsx)("option", { value: String(currentMinutes), children: "自定义（" + currentMinutes + " 分钟）" }) : null,
									REFRESH_OPTIONS.map((o) => (0, react_jsx_runtime.jsx)("option", { value: String(o.minutes), children: o.label }, o.minutes))
								] })
							] })
						] }),
						// 按钮轮播 = 开关 + 范围，不分游戏；下面列表里的「提醒」不控制轮播。
						(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }, title: "有卡池或活动在即将结束时，侧栏按钮轮播显示", children: [
							(0, react_jsx_runtime.jsxs)("label", { style: { display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }, children: [
								(0, react_jsx_runtime.jsx)("input", { type: "checkbox", checked: tickerOn, onChange: (e) => commit("tickerOn", e.target.checked) }),
								(0, react_jsx_runtime.jsx)("span", { style: { flex: "none" }, children: "按钮轮播" })
							] }),
							(0, react_jsx_runtime.jsxs)("label", { style: { display: "flex", alignItems: "center", gap: 8 }, children: [
								(0, react_jsx_runtime.jsx)("span", { style: { flex: "none" }, children: "轮播范围" }),
								(0, react_jsx_runtime.jsxs)("select", { className: "gacha-cal-select", value: String(currentTicker), onChange: (e) => commit("tickerHours", Number(e.target.value)), children: [
									!tickerInOptions ? (0, react_jsx_runtime.jsx)("option", { value: String(currentTicker), children: "自定义（" + currentTicker + " 小时）" }) : null,
									TICKER_OPTIONS.map((o) => (0, react_jsx_runtime.jsx)("option", { value: String(o.hours), children: o.label }, o.hours))
								] }),
								(0, react_jsx_runtime.jsx)("span", { style: { flex: "none" }, children: "内到期事项" })
							] })
						] }),
						// 「到期提醒（送达）」总开关（默认开）：到点时由**宿主半边**弹系统通知。
						// 下面一行是节点档位胶囊（字符串配置 "72,24,6,2"；开始那一行 2026-11-08 起已整行删除，
						// 原因见 65-remind.js 的 remindConfigOf 把 startNodes 置空）：解析、归一化、
						// 全部取消（空串 = 该方向不提醒）全走 65-remind.js，与判定侧同一份口径。
						(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }, children: [
							(0, react_jsx_runtime.jsxs)("label", { style: { display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }, children: [
								(0, react_jsx_runtime.jsx)("input", { type: "checkbox", checked: remindOn, onChange: (e) => commit("remindOn", e.target.checked) }),
								(0, react_jsx_runtime.jsx)("span", { style: { flex: "none" }, children: "提醒" })
							] }),
								(0, react_jsx_runtime.jsx)("span", { style: { color: "var(--dsw-alias-label-tertiary)", fontSize: 11 }, children: "仅 DSH 运行期间" })
						] }),
						remindChipRow("end", "结束提醒", remindEndSavedText, REMIND_DEFAULT_END_NODES, "remindEndNodes"),
						// 2026-10-28：开始提醒已暂时停用（多数来源不提前提供档期；宿主侧 remindConfigOf 也把
						// startNodes 置空）。
						// ── 通知身份（可选）：**一行**。「启用」= 当前用户开始菜单里建一条带 AUMID 的快捷方式，
						// 通知横幅顶部才会显示下面那个名字；「移除」= 删掉它并退回 PowerShell。
						// 2026-10-28：三行压成一行 —— 原来那两行说明文字挪进按钮的 title（信息不丢、不再占行）；
						// 名称是 110px 的窄输入框，空 ⇒ 写回默认「二游日历」；窄窗口允许换行（flexWrap）。
						(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }, children: [
							(0, react_jsx_runtime.jsx)("span", { style: { flex: "none", fontSize: 12, color: "var(--dsw-alias-label-secondary)" }, children: "通知身份" }),
							(0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "gacha-cal-sort-btn",
								// 非 Windows（macOS / Linux）没有开始菜单 / AUMID 这回事 ⇒ 禁用而不是点了才报错
								disabled: notifyIdentityBusy || notifyIdentity === null || !(notifyIdentity && notifyIdentity.supported !== false),
								title: "更改系统通知的发送者：需要在开始菜单新建快捷方式",
								onClick: toggleNotifyIdentity,
								children: notifyIdentityBusy ? "处理中…" : (notifyIdentity && notifyIdentity.enabled ? "移除" : "启用")
							}),
							// 「发送测试通知」：立刻弹一条，验证通知链路（不影响到期提醒的去重状态）
							(0, react_jsx_runtime.jsx)("button", {
								type: "button",
								className: "gacha-cal-sort-btn",
								disabled: notifyTestBusy,
								onClick: sendTestNotify,
								children: notifyTestBusy ? "发送中…" : "发送测试通知"
							}),
							// 应用名：**窄输入框**（110px）。失焦或回车提交；空 ⇒ 写回默认「二游日历」；
							// 非法文件名字符 / 超长由 notifyNameOf 清洗（与宿主同一处口径）。
							// 已启用身份时改名会顺便重建快捷方式（见 commitNotifyName）。
							(0, react_jsx_runtime.jsxs)("label", { style: { display: "flex", alignItems: "center", gap: 6, flex: "none" }, title: "通知横幅顶部的应用名称", children: [
								(0, react_jsx_runtime.jsx)("span", { style: { fontSize: 12, color: "var(--dsw-alias-label-secondary)" }, children: "名称" }),
								(0, react_jsx_runtime.jsx)("input", {
									type: "text",
									value: notifyNameShown,
									placeholder: DEFAULT_SETTINGS.notifyName,
									"aria-label": "通知身份名称",
									style: { width: 110, padding: "2px 6px", border: "1px solid var(--dsw-alias-border-l2)", background: "var(--dsw-alias-bg-base)", color: "var(--dsw-alias-label-primary)", borderRadius: 6, fontSize: 12 },
									onChange: (e) => setNotifyNameDraft(e.target.value),
									onBlur: () => { void commitNotifyName(); },
									onKeyDown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }
								})
							] }),
							// 状态：`当前：…`。名字最长 40 字，直接铺开会把整行挤到第二行 ⇒ 截断到 240px
							// 配 title 显示全文（720px 卡片里整行仍然放得下，窄窗口才换行）。
							(0, react_jsx_runtime.jsx)("span", { style: { fontSize: 12, color: "var(--dsw-alias-label-secondary)", maxWidth: 240, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }, title: "系统通知横幅顶部当前应用名称", children: "当前：" + (notifyIdentity === null ? "读取中…" : notifyIdentity.enabled ? notifyIdentity.name : (notifyIdentity.supported === false ? "系统通知" : "PowerShell（默认）")) }),
							// 非 Windows：明确写"这一行只跟 Windows 有关"，而不是留一个点了必然失败的按钮
							notifyIdentity && notifyIdentity.supported === false ? (0, react_jsx_runtime.jsx)("span", { style: { fontSize: 11, color: "var(--dsw-alias-label-tertiary)" }, children: "通知身份仅 Windows 可用；macOS 由系统直接派发" }) : null,
							notifyTest && !notifyTest.ok ? (0, react_jsx_runtime.jsx)("span", { style: { fontSize: 11, color: "var(--dsw-alias-state-error-primary, #d4380d)" }, children: notifyTest.text }) : null,
							notifyIdentityError ? (0, react_jsx_runtime.jsx)("span", { style: { fontSize: 11, color: "var(--dsw-alias-state-error-primary, #d4380d)" }, children: notifyIdentityError }) : null
						] }),
					] }),
					// ── 实验特性开关：新「二游日历」面板视图（默认开，2026-10-28 用户定）──
					// 文案从简：只说"实验性新版UI，开发中"。默认值是 true（关掉 = 回到原来的表格视图）。
					(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 6, border: "1px dashed var(--dsw-alias-border-l2)", borderRadius: 10, padding: "12px 14px", background: "var(--dsw-alias-bg-layer-1)" }, children: [
						(0, react_jsx_runtime.jsxs)("label", { style: { display: "flex", alignItems: "center", gap: 8, cursor: "pointer" }, children: [
							(0, react_jsx_runtime.jsx)("input", { type: "checkbox", checked: s.newPanel === true, onChange: (e) => commit("newPanel", e.target.checked) }),
							(0, react_jsx_runtime.jsx)("span", { style: { fontWeight: 600 }, children: "实验：新「二游日历」面板视图" }),
						] }),
						// 每行都 ≤48 字（设置页文案的统一约束）
						(0, react_jsx_runtime.jsxs)("div", { style: { color: "var(--dsw-alias-label-tertiary)", fontSize: 11, lineHeight: 1.6 }, children: [
							(0, react_jsx_runtime.jsx)("div", { children: "实验性新版UI，开发中" })
						] })
					] }),
					// ── 侧栏按钮（2026-12-03 用户需求；2026-12-04 凌晨按反馈重排）──────────────
					// 五段，同属"侧栏按钮看起来是什么样"：
					//   ① 按钮文字；
					//   ② 轮播格式：变量模板输入框 + **点击展开的**变量说明（默认折叠，纯 UI 状态）；
					//   ③ 实时预览：示例数据 + 当前模板 / 规则算出来的整行（纯前端计算，不写设置）；
					//   ④ 变量说明表（默认折叠，展开后左变量、右说明）；
					//   ⑤ 高级（可选）：整行正则替换（默认折叠；替换串里也能写 %变量%）。
					// 交互沿用本页既有风格：文本框失焦 / 回车提交（同上面的「名称」），
					// 规则行的查找 / 替换同样失焦提交，增删规则立即落盘（同胶囊 / 取色器）。
					(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-card", children: [
						(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-hd", children: [
							(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-sc-title", children: "侧栏按钮" }),
							(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-sc-sub", children: "侧边栏底部入口的文字与轮播格式" })
						] }),
						(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-body", children: [
							// ① 按钮文字（只影响侧栏按钮那一处）
							(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-row", children: [
								(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-sc-lab", children: "按钮文字" }),
								(0, react_jsx_runtime.jsx)("div", { className: "gacha-cal-sc-ctl", children: (0, react_jsx_runtime.jsx)("input", {
									type: "text",
									value: buttonTitleShown,
									placeholder: DEFAULT_SETTINGS.buttonTitle,
									"aria-label": "侧栏按钮文字",
									className: "gacha-cal-sc-in",
									onChange: (e) => setButtonTitleDraft(e.target.value),
									onBlur: commitButtonTitle,
									onKeyDown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }
								}) })
							] }),
							// ② 轮播格式（变量模板；默认模板输出与旧版逐字相同）+ 一行实时预览
							(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-row", children: [
								(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-sc-lab", children: "轮播格式" }),
								(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-ctl", children: [
									(0, react_jsx_runtime.jsx)("input", {
										type: "text",
										value: tickerFormatShown,
										placeholder: TICKER_FORMAT_DEFAULT,
										"aria-label": "轮播格式",
										className: "gacha-cal-sc-in",
										onChange: (e) => setTickerFormatDraft(e.target.value),
										onBlur: commitTickerFormat,
										onKeyDown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }
									}),
									(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-prev", title: "示例：耀嘉音 · 3 小时", children: [
										(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-sc-prev-cap", children: "预览" }),
										(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-sc-prev-tx", children: tickerPreviewText })
									] })
								] })
							] }),
							// ③ 变量说明（默认折叠；展开后每行 = 变量 / 释义 / 示例值）
							(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-sec", children: [
								(0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: "gacha-cal-sc-fold" + (tickerVarDocsOpen ? " is-open" : ""),
									"aria-expanded": tickerVarDocsOpen,
									onClick: () => setTickerVarDocsOpen((v) => !v),
									children: [
										(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-sc-chev" }),
										(0, react_jsx_runtime.jsx)("span", { children: "变量说明" }),
										(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-sc-count", children: TICKER_FORMAT_VAR_DOCS.reduce((n, row) => n + row[0].split(" / ").length, 0) + " 个变量" })
									]
								}),
								tickerVarDocsOpen
									? (0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-fold-body", children: [
										(0, react_jsx_runtime.jsx)("div", { className: "gacha-cal-sc-vars", children: tickerVarDocRows.map((row) => (0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-var", children: [
											(0, react_jsx_runtime.jsx)("code", { children: row.token }),
											(0, react_jsx_runtime.jsx)("span", { children: row.desc }),
											(0, react_jsx_runtime.jsx)("em", { children: row.sample })
										] }, row.token)) }),
										(0, react_jsx_runtime.jsx)("div", { className: "gacha-cal-sc-vars gacha-cal-sc-vars--mods", children: tickerModifierDocRows.map((row) => (0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-var", children: [
											(0, react_jsx_runtime.jsx)("code", { children: row.token }),
											(0, react_jsx_runtime.jsx)("span", { children: row.desc }),
											(0, react_jsx_runtime.jsx)("em", { children: row.sample })
										] }, row.token)) })
									] })
									: null
							] }),
							// ④ 正则替换（默认折叠；模板展开之后按顺序作用于整行）
							(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-sec", children: [
								(0, react_jsx_runtime.jsxs)("button", {
									type: "button",
									className: "gacha-cal-sc-fold" + (tickerAdvancedOpen ? " is-open" : ""),
									"aria-expanded": tickerAdvancedOpen,
									onClick: () => setTickerAdvancedOpen((v) => !v),
									children: [
										(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-sc-chev" }),
										(0, react_jsx_runtime.jsx)("span", { children: "正则替换" }),
										(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-sc-count", children: tickerRulesShown.length > 0 ? tickerRulesShown.length + " 条" : "可选" })
									]
								}),
								tickerAdvancedOpen
									? (0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-fold-body", children: [
										(0, react_jsx_runtime.jsx)("div", { className: "gacha-cal-sc-help", children: "按顺序对整行做全局替换；替换串里也能写 %变量%。" }),
										(0, react_jsx_runtime.jsx)("div", { className: "gacha-cal-sc-rules", children: tickerRulesShown.map((rule, index) => (0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-sc-rule", children: [
											(0, react_jsx_runtime.jsx)("input", {
												type: "text",
												value: rule.find,
												placeholder: "查找",
												"aria-label": "规则 " + (index + 1) + " 查找",
												className: "gacha-cal-sc-rule-in",
												onChange: (e) => editTickerRule(index, "find", e.target.value),
												onBlur: saveTickerRules,
												onKeyDown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }
											}),
											(0, react_jsx_runtime.jsx)("input", {
												type: "text",
												value: rule.replace,
												placeholder: "替换为（可含 %变量%）",
												"aria-label": "规则 " + (index + 1) + " 替换",
												className: "gacha-cal-sc-rule-in",
												onChange: (e) => editTickerRule(index, "replace", e.target.value),
												onBlur: saveTickerRules,
												onKeyDown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }
											}),
											(0, react_jsx_runtime.jsx)("button", { type: "button", className: "gacha-cal-sc-del", title: "删除这条规则", "aria-label": "删除规则 " + (index + 1), onClick: () => removeTickerRule(index), children: "✕" })
										] }, index)) }),
										tickerRulesShown.length === 0 ? (0, react_jsx_runtime.jsx)("div", { className: "gacha-cal-sc-help", children: "还没有规则。" }) : null,
										(0, react_jsx_runtime.jsx)("button", { type: "button", className: "gacha-cal-sc-add", children: "添加规则", onClick: addTickerRule })
									] })
									: null
							] })
						] })
					] }),
					(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 6, border: "1px solid var(--dsw-alias-border-l1)", borderRadius: 10, padding: "12px 14px", background: "var(--dsw-alias-bg-layer-1)" }, children: [
						(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", marginBottom: 4 }, children: [
							// 左侧一组 = 标题 + 搜索框 + 「只看已启用」（待办第 4 项）。
							// 三者**挤在同一行**（不新起一行 ⇒ 设置页不变长）：卡片宽 720px，
							// 标题 ~60 + 搜索 128 + 复选框 ~88 + 右侧按钮组 ~180 仍放得下；
							// 窄窗口靠外层 flexWrap 换行，不会把按钮挤丢。
							(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 8, minWidth: 0, flexWrap: "wrap" }, children: [
								(0, react_jsx_runtime.jsx)("span", { style: { fontWeight: 600 }, children: "游戏列表" }),
								// 搜游戏名：大小写 / 全半角不敏感，空格分隔 = 多个关键词都要命中（与面板同一套归一）。
								// **临时 UI 状态、不写设置**；清空（或按 Esc）即恢复全部行。
								// 2026-11-01 真机修版：输入框前面加一枚放大镜（与新面板底栏那颗**逐字同一套**规格），
								//   但**不再**用「图标绝对定位 + input padding-left 挤开文字」那套 —— 真机上文字被图标压住。
								//   根因：input 上挂着行内 `{ ...inputStyle, fontSize: 11 }`，inputStyle 自带
								//   padding:"2px 6px" ⇒ 行内压过类规则里的 padding:2px 6px 2px 20px，文字从 6px 起，
								//   图标却占 x∈[6,18]。行内样式宿主管不到，所以"靠 padding 避让"这条路本身就是错的。
								//   现在改成**并排**：外壳（.gacha-cal-set-find）接管原来 input 的边框/圆角/背景/高 20/宽 128，
								//   图标与 input 都是外壳的 flex 子项 ⇒ 各占各的盒子，padding 只会在自己盒子内挪字，
								//   物理上不可能再叠到图标底下（样式全在 styles/settings.css，**行内不再写任何 layout/padding**）。
								//   高度 20 与改动前逐像素相同（旧 input 真机式实测 20.00），宽度 128 不变 ⇒ 换行行为不变。
								//   点图标 = 聚焦输入框：并排后 pointer-events:none 只会把点击交给**外壳**
								//   （图标不在 input 上方，穿透不到 input）⇒ 外壳上补一个 onMouseDown 把焦点转给内部 input；
								//   图标仍是**装饰**（aria-hidden），不用 ref、不额外加按钮。
								(0, react_jsx_runtime.jsxs)("span", {
									className: "gacha-cal-set-find",
									onMouseDown: focusInputOnShellMouseDown,
									children: [
									(0, react_jsx_runtime.jsx)("svg", {
										className: "gacha-cal-set-find-ic",
										width: "12", height: "12", viewBox: "0 0 16 16", fill: "none",
										stroke: "currentColor", strokeWidth: "1.5", strokeLinecap: "round", strokeLinejoin: "round",
										"aria-hidden": "true", focusable: "false",
										children: (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, {
											children: [
												(0, react_jsx_runtime.jsx)("circle", { cx: "7", cy: "7", r: "4.5" }),
												(0, react_jsx_runtime.jsx)("path", { d: "M10.4 10.4 13.5 13.5" })
											]
										})
									}),
									// input 的边框/背景/内边距/宽度/**字号（11px）与行高（20px）**全在
									// styles/settings.css 的 .gacha-cal-set-find-in 里，这里**不挂 style**
									// （旧版就是被行内 inputStyle 的 padding 盖掉了类规则）；
									// 字色/字体族靠 inherit 跟随宿主。字号显式 11px 是因为上一版 font:inherit
									// 在真机继承到 13px，占位文字「搜游戏名」被用户说"有点大、撑到边缘"。
									(0, react_jsx_runtime.jsx)("input", {
										className: "gacha-cal-set-find-in",
										type: "text",
										value: gameQuery,
										placeholder: "搜游戏名",
										"aria-label": "按游戏名搜索",
										onChange: (e) => setGameQuery(e.target.value),
										onKeyDown: (e) => { if (e.key === "Escape") setGameQuery(""); }
									})
								]}),
								// 只看已启用：只列当前**展示中**的条目。口径 = 上面那个 shownNow（草稿优先），
								// 与「展示」列显示的值同一个来源 ⇒ 不会出现"勾已取消、行还在"。
								(0, react_jsx_runtime.jsxs)("label", { style: { display: "flex", alignItems: "center", gap: 4, flex: "none", fontSize: 11, cursor: "pointer", color: "var(--dsw-alias-label-secondary)" }, children: [
									(0, react_jsx_runtime.jsx)("input", { type: "checkbox", checked: onlyShown, onChange: (e) => setOnlyShown(e.target.checked) }),
									(0, react_jsx_runtime.jsx)("span", { children: "隐藏未启用" })
								] })
							] }),
							(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", gap: 6 }, children: [
								// 「导出 .ics」（待办第 5 项）：把**当前在期**的卡池与活动导出成一次性快照，
								// 导入手机/电脑日历。塞进这一组已有按钮里（不新起一行）：设置页已经很长，
								// 而这三个都是"对整张游戏列表做的动作"，放一起语义也顺。
								// 文案「导出 .ics」是用户点名的四个字，别再改。
								(0, react_jsx_runtime.jsx)("button", {
									type: "button",
									className: "gacha-cal-sort-btn",
									style: { width: "auto", height: "auto", padding: "3px 10px", borderRadius: 6 },
									title: "导出当前在期的卡池与活动（.ics 快照，可导入手机/电脑日历）",
									onClick: exportIcs,
									children: "导出 .ics"
								}),
								// 导出结果一行小字（只在点过之后出现，不占常驻版面）
								icsNote ? (0, react_jsx_runtime.jsx)("span", { style: { alignSelf: "center", fontSize: 11, color: "var(--dsw-alias-label-tertiary)", whiteSpace: "nowrap" }, title: icsNote, children: icsNote }) : null,
								(0, react_jsx_runtime.jsx)("button", { type: "button", className: "gacha-cal-sort-btn", style: { width: "auto", height: "auto", padding: "3px 10px", borderRadius: 6 }, onClick: resetOrder, children: "重置排序" }),
								(0, react_jsx_runtime.jsx)("button", { type: "button", className: "gacha-cal-sort-btn", style: { width: "auto", height: "auto", padding: "3px 10px", borderRadius: 6 }, onClick: restoreAll, children: "恢复条目" })
							] })
						] }),
						// 表头行（与数据行同 grid 列；全部居中，与下方各列边界对齐）
						(0, react_jsx_runtime.jsxs)("div", { style: { display: "grid", gridTemplateColumns: SETTINGS_GAME_GRID, gap: 12, alignItems: "center", padding: "3px 0", borderBottom: "1px solid var(--dsw-alias-border-l1)", color: "var(--dsw-alias-label-tertiary)", fontSize: 11 }, children: [
							(0, react_jsx_runtime.jsx)("span", { style: { justifySelf: "center" }, children: "" }),
							(0, react_jsx_runtime.jsx)("span", { style: { justifySelf: "center" }, children: "\u5C55\u793A" }),
							// 「提醒」列：由 SHOW_REMIND_COLUMN 统一 gate（false 时这一格不渲染，列宽模板也少一格）
							SHOW_REMIND_COLUMN ? (0, react_jsx_runtime.jsx)("span", { style: { justifySelf: "center" }, children: "\u63D0\u9192" }) : null,
							(0, react_jsx_runtime.jsx)("span", { style: { justifySelf: "center" }, children: "\u5361\u6C60\u6765\u6E90" }),
							(0, react_jsx_runtime.jsx)("span", { style: { justifySelf: "center" }, children: "\u6D3B\u52A8\u6765\u6E90" }),
							(0, react_jsx_runtime.jsx)("span", { style: { justifySelf: "center" }, children: "\u989C\u8272" }),
							(0, react_jsx_runtime.jsx)("span", { style: { justifySelf: "center" }, children: "" })
						] }),
						// 结果为空：**一行**「没有匹配的游戏」（不是空白表格，也不隐藏表头 —— 表头还在，
						// 用户一眼知道"是筛掉了，不是坏了"）。
						sorted.length === 0
							? (0, react_jsx_runtime.jsx)("div", { style: { color: "var(--dsw-alias-label-tertiary)", fontSize: 12, padding: "8px 0" }, children: "没有匹配的游戏" })
							: null,
						sorted.map((g) => {
							// 上移/下移的**真实边界**按全量顺序（ordered）算：过滤只影响显示、不改变排位
							const mode = entryUrlMode(g.id, g);
							const evMode = eventUrlMode(g.id);
							const showGachaInput = mode === "custom";
							const showEventInput = evMode === "custom";
							return (0, react_jsx_runtime.jsxs)("div", {
								key: g.id,
								className: "gacha-cal-settings-row" + (dragId === g.id ? " is-dragging" : ""),
								"data-gacha-id": g.id,
								style: { borderBottom: "1px solid var(--dsw-alias-border-l1)" },
								children: [
									(0, react_jsx_runtime.jsxs)("div", {
										style: { display: "grid", gridTemplateColumns: SETTINGS_GAME_GRID, gap: 12, alignItems: "center", padding: "8px 0" },
										children: [
											(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", alignItems: "center", gap: 6, minWidth: 0 }, children: [
												// 长按拖动排序手柄（⋮⋮）：260ms 长按进入拖动；点按不触发任何写入
												(0, react_jsx_runtime.jsx)("span", {
													className: "gacha-cal-drag-handle",
													title: "拖动排序（鼠标按住直接拖 / 触屏长按）",
													onPointerDown: (e) => onHandlePointerDown(e, g.id),
													onPointerMove: onHandlePointerMove,
													onPointerUp: onHandlePointerUp,
													onPointerCancel: onHandlePointerUp,
													onContextMenu: (e) => e.preventDefault(),
													children: (0, react_jsx_runtime.jsxs)("svg", {
														width: 9, height: 14, viewBox: "0 0 9 14", fill: "currentColor", "aria-hidden": "true",
														children: [
															(0, react_jsx_runtime.jsx)("circle", { cx: 2.5, cy: 2.5, r: 1.1 }),
															(0, react_jsx_runtime.jsx)("circle", { cx: 6.5, cy: 2.5, r: 1.1 }),
															(0, react_jsx_runtime.jsx)("circle", { cx: 2.5, cy: 7, r: 1.1 }),
															(0, react_jsx_runtime.jsx)("circle", { cx: 6.5, cy: 7, r: 1.1 }),
															(0, react_jsx_runtime.jsx)("circle", { cx: 2.5, cy: 11.5, r: 1.1 }),
															(0, react_jsx_runtime.jsx)("circle", { cx: 6.5, cy: 11.5, r: 1.1 })
														]
													})
												}),
												(0, react_jsx_runtime.jsx)(GameIcon, { icon: g.icon, name: g.name, size: 22 }),
												(0, react_jsx_runtime.jsx)("div", { className: "gacha-cal-name gacha-cal-settings-name", style: { flex: "1 1 auto", minWidth: 0 }, children: (0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-inner", children: g.name }) })
											] }),
											(0, react_jsx_runtime.jsx)("label", { title: "展示/隐藏这一条", style: { ...labelStyle, cursor: "pointer", justifySelf: "center" }, children: [
												(0, react_jsx_runtime.jsx)("input", {
													type: "checkbox",
													checked: shownNow(g),
													onChange: () => {
														const next = !shownNow(g);
														// A1：上面这行就是「决策与显示同源」——目标状态取自当前显示值（shownNow），不再用渲染快照 s 反判当前状态
														setShowDraft((p) => ({ ...p, [g.id]: next }));
														setEntryShown(g.id, next);
													}
												})
											] }),
											// 「提醒」：勾选 = 到期送达包含这一条（送达侧按 remindOffGames 过滤）。
											// **「展示」是上位**（2026-11-09）：
											//   · 展示关着 ⇒ 未勾选 + 置灰（disabled），点不动，也**不写**任何配置；
											//   · 展示开着 ⇒ 勾选显示值 = 不在取消列表里（出厂就是勾上的）；
											//     点一下 = 加/减 remindOffGames（只记"手动取消"，不记"没展示"）。
											SHOW_REMIND_COLUMN ? (0, react_jsx_runtime.jsx)("label", {
												title: shownNow(g) ? "到期时提醒这一条" : "先打开展示才会提醒",
												style: { ...labelStyle, cursor: shownNow(g) ? "pointer" : "default", justifySelf: "center", opacity: shownNow(g) ? 1 : 0.45 },
												children: (0, react_jsx_runtime.jsx)("input", {
													type: "checkbox",
													// 展示关 ⇒ 恒为未勾选（disabled 只是让它点不动，checked 也得自己算）
													checked: shownNow(g) && remindAllowedNow(g.id),
													disabled: !shownNow(g),
													onChange: () => {
														if (!shownNow(g)) return;   // 兜底：置灰的那一格不产生写入
														const next = !remindAllowedNow(g.id);
														setRemindDraft((p) => ({ ...p, [g.id]: next }));
														setEntryRemind(g.id, next);
													}
												})
											}) : null,
											// 卡池来源选择器
											(0, react_jsx_runtime.jsxs)("select", {
												value: mode,
												className: "gacha-cal-select",
												onChange: (e) => setUrlMode(g.id, e.target.value, g),
												children: [
													(0, react_jsx_runtime.jsx)("option", { value: "default", children: getDefaultSourceName(g) }),
													(g.altSources || []).map((a) => (0, react_jsx_runtime.jsx)("option", { value: altSourceId(a), children: a.label }, a.label)),
													(0, react_jsx_runtime.jsx)("option", { value: "custom", children: "\u81EA\u5B9A\u4E49" })
												]
											}),
											// 活动来源选择器（未配置活动源默认项为"未配置"，选择"自定义"后展开输入行）
											(0, react_jsx_runtime.jsxs)("select", {
												value: evMode,
												className: "gacha-cal-select",
												onChange: (e) => setEventUrlMode(g.id, e.target.value),
												children: [
													(0, react_jsx_runtime.jsx)("option", { value: "default", children: getDefaultSourceName(g, "eventUrl") }),
													(g.eventAltSources || []).map((a) => (0, react_jsx_runtime.jsx)("option", { value: altSourceId(a), children: a.label }, a.fetcher)),
													(0, react_jsx_runtime.jsx)("option", { value: "custom", children: "自定义" })
												]
											}),
											// 主题色：点开系统取色器即时写回 gameColors（点右下「重置」样的小方块可取消覆盖）
											(0, react_jsx_runtime.jsx)("label", { title: "主题色（点开系统取色器）", style: { justifySelf: "center", display: "inline-flex", alignItems: "center", cursor: "pointer" }, children: (0, react_jsx_runtime.jsx)("input", {
												type: "color",
												value: colorDraft[g.id] || (/^#[0-9a-f]{6}$/i.test(String(gameColorMap[g.id] || "")) ? gameColorMap[g.id] : (() => { const c = scheduleGameColor(g, gameColorMap); return /^#[0-9a-f]{6}$/i.test(c) ? c : "#3b5bfd"; })()),
												onChange: (e) => { const v = e.target.value; setColorDraft((p) => ({ ...p, [g.id]: v })); setGameColor(g.id, v); },
												// 松手/失焦/按键抬起后立即落盘（不等 120ms 去抖窗口）。
												// ⚠️ 原生取色器是**独立的系统窗口**，不保证把 pointerup 交回页面 ⇒
												//     真正兜底的是 setGameColor 里那个 120ms 尾沿计时器（"停手就生效"）。
												onBlur: () => { flushGameColors(); },
												onPointerUp: () => { flushGameColors(); },
												onKeyUp: () => { flushGameColors(); },
												className: "gacha-cal-color"
											}) }),
											(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", gap: 4, justifySelf: "center" }, children: [
												(0, react_jsx_runtime.jsx)("button", { type: "button", className: "gacha-cal-sort-btn gacha-cal-sort-btn--icon gacha-cal-del-btn", title: "\u5220\u9664", onClick: () => removeEntry(g), children: (0, react_jsx_runtime.jsx)("svg", {
													width: 14, height: 14, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true",
													children: [
														(0, react_jsx_runtime.jsx)("path", { d: "M4 7h16" }),
														(0, react_jsx_runtime.jsx)("path", { d: "M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7" }),
														(0, react_jsx_runtime.jsx)("path", { d: "M6.5 7l.9 12.1A2 2 0 0 0 9.4 21h5.2a2 2 0 0 0 2-1.9L17.5 7" })
													]
												}) })
											] })
										]
									}),
									// 自定义输入行：选择"自定义"后整行展开（全宽，不挤压列）
									showGachaInput || showEventInput ? (0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "0 4px 6px" }, children: [
										showGachaInput ? (0, react_jsx_runtime.jsxs)("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, flex: "1 1 280px", minWidth: 220 }, children: [
											(0, react_jsx_runtime.jsx)("span", { style: { color: "var(--dsw-alias-label-tertiary)", flex: "none" }, children: "卡池来源地址" }),
											(0, react_jsx_runtime.jsx)("input", {
												type: "text",
												placeholder: "https://…/api.php 或含排期的网页",
												value: customInputs[g.id] ?? (urls && typeof urls === "object" ? String(urls[g.id] ?? "").replace(/^custom:/, "") : "") ?? "",
												onChange: (e) => setCustomUrl(g.id, e.target.value),
												onBlur: flushCustomUrl,
												onKeyDown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } },
												style: { ...inputStyle, flex: "1 1 160px" }
											})
										] }) : null,
										showEventInput ? (0, react_jsx_runtime.jsxs)("label", { style: { display: "flex", alignItems: "center", gap: 6, fontSize: 12, flex: "1 1 280px", minWidth: 220 }, children: [
											(0, react_jsx_runtime.jsx)("span", { style: { color: "var(--dsw-alias-label-tertiary)", flex: "none" }, children: "活动来源地址" }),
											(0, react_jsx_runtime.jsx)("input", {
												type: "text",
												placeholder: "https://…/api.php 或含排期的网页",
												value: eventCustomInputs[g.id] ?? (eventUrls && typeof eventUrls === "object" ? String(eventUrls[g.id] ?? "").replace(/^custom:/, "") : "") ?? "",
												onChange: (e) => setCustomEventUrl(g.id, e.target.value),
												onBlur: flushCustomEventUrl,
												onKeyDown: (e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } },
												style: { ...inputStyle, flex: "1 1 160px" }
											})
										] }) : null
									] }) : null
								]
							});
						}),
						adding ? (0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", flexDirection: "column", gap: 8, border: "1px dashed var(--dsw-alias-border-l2)", borderRadius: 8, padding: 10, marginTop: 6 }, children: [
							(0, react_jsx_runtime.jsx)("div", { style: { fontWeight: 600 }, children: "\u6DFB\u52A0\u81EA\u5B9A\u4E49\u6761\u76EE" }),
							(0, react_jsx_runtime.jsx)("div", { style: { color: "var(--dsw-alias-label-tertiary)", fontSize: 11, marginBottom: 2 }, children: "名称与图标手动填写；卡池与活动由来源链接解析产出" }),
							(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" }, children: [
								(0, react_jsx_runtime.jsx)("input", { type: "text", placeholder: "名称（必填）", value: form.name, onChange: updateForm("name"), style: { ...inputStyle, flex: "1 1 140px" } }),
								(0, react_jsx_runtime.jsx)("input", { type: "text", placeholder: "图标 URL（可选）", value: form.icon, onChange: updateForm("icon"), style: { ...inputStyle, flex: "1 1 240px" } }),
								(0, react_jsx_runtime.jsx)("input", { type: "color", title: "主题色（可选；留空则按名称自动分配）", value: /^#[0-9a-f]{6}$/i.test(form.color) ? form.color : (() => { const c = scheduleGameColor({ id: "custom-preview", name: form.name }); return /^#[0-9a-f]{6}$/i.test(c) ? c : "#3b5bfd"; })(), onChange: updateForm("color"), className: "gacha-cal-color", style: { flex: "0 0 28px" } })
							] }),
							(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", gap: 8, flexWrap: "wrap" }, children: [
								(0, react_jsx_runtime.jsx)("input", { type: "text", placeholder: "卡池来源链接（必填）", value: form.url, onChange: updateForm("url"), style: { ...inputStyle, flex: "1 1 300px" } }),
								(0, react_jsx_runtime.jsx)("input", { type: "text", placeholder: "活动来源链接（可选）", value: form.eventUrl, onChange: updateForm("eventUrl"), style: { ...inputStyle, flex: "1 1 300px" } })
							] }),
							(0, react_jsx_runtime.jsxs)("div", { style: { display: "flex", gap: 8 }, children: [
								(0, react_jsx_runtime.jsx)("button", { type: "button", className: "gacha-cal-sort-btn", style: { width: "auto", height: "auto", padding: "3px 12px", borderRadius: 6 }, disabled: !form.name.trim() || !form.url.trim(), onClick: addEntry, children: "\u6DFB\u52A0" }),
								(0, react_jsx_runtime.jsx)("button", { type: "button", className: "gacha-cal-sort-btn", onClick: () => setAdding(false), children: "\u53D6\u6D88" })
							] })
						] }) : (0, react_jsx_runtime.jsx)("button", { type: "button", className: "gacha-cal-sort-btn", style: { alignSelf: "flex-start", marginTop: 6 }, onClick: () => setAdding(true), children: "+ \u6DFB\u52A0\u81EA\u5B9A\u4E49\u6761\u76EE" })
					] }),
					// 解析器自检（待办第 3 项）——**一套卡片**，不是两块并列。
					// 用户 2026-10-28 明确：「来源健康」是原来那套手动自检的**升级替代**，同一张卡里并存两套
					// 就是重复（旧卡是两块：一块手动跑自检、一块列健康，中间还夹一句重复说明）。
					// 2026-10-28 二次重做（用户原话「很简陋，整个重做，做好看点」）：
					//   · 卡片 = 标题行（解析器自检 + **上次自检时间** + 唯一按钮「立即检查」）
					//     + 一条极淡分隔线 + 状态条；
					//   · 状态条 = 6px 状态圆点（颜色编码）+ 主文案 + 右侧次要信息 + 展开按钮；
					//   · 列表 = 四列网格（游戏名 / 状态胶囊 / 原因 / 上次成功），**默认只列异常**；
					//     第四列 =「本次自检观察到的该源最近一次成功解析」（不是面板刷新时间）。
					//   · 空状态 = 一行弱化提示（没存档时给一句；写了但被拒时改说"暂时无法保存"），**无条件下渲染**；
					//   · 自检报告 = 一行小徽章 + 一句汇总（完整清单在 title 里），不再是大段落。
					// 样式全部在 src/client/styles/health.css（样式段由 build.mjs 按 CSS_ORDER 拼）。
					(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-health-card", children: [
						(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-health-head", children: [
							(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-title", children: "解析器自检" }),
							// 「上次自检 X 前」/「从未自检」：解耦后健康数据**只由自检更新**，不显示这个
							// 时间就等于让一份一个月前的结论冒充"现在全部正常"。读 healthCheckedAt
							// （每次自检必写），不读 sourceHealth 的 at（那个只在内容变化时推进）。
							(0, react_jsx_runtime.jsx)("span", {
								className: "gacha-cal-health-checked",
								title: healthCheckedAt > 0 ? "上次「立即检查」的时间" : "还没有跑过「立即检查」",
								children: healthCheckedText
							}),
							(0, react_jsx_runtime.jsx)("button", { type: "button", className: "gacha-cal-refresh gacha-cal-sort-btn gacha-cal-health-check", disabled: selfChecking, onClick: runSelfCheck, children: selfChecking ? "检查中…" : "立即检查" })
						] }),
						(0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-health", children: [
							// 三档状态（空 / 全正常 / 有异常）互斥，卡片不会有"什么都不显示"的情况。
							healthKnown.length === 0
								? (0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-health-empty", children: [
									(0, react_jsx_runtime.jsx)("svg", { className: "gacha-cal-health-empty-icon", width: 14, height: 14, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round", "aria-hidden": "true", children: [
										(0, react_jsx_runtime.jsx)("path", { d: "M20 11a8 8 0 1 0-2.3 5.7" }),
										(0, react_jsx_runtime.jsx)("path", { d: "M20 4v7h-7" })
									] }),
									// 两种原因分开说："写了但被宿主拒绝" ≠ "还没做过自检"。前者必须点明
									// **不影响刷新**，否则用户会以为刷新坏了 —— 那正是本次要修的那个现象的另一半。
									// 空状态文案 2026-10-28 改口径：解耦后**刷新不再产生健康数据**，
									// 所以说"刷新一次数据后产生"是错的 —— 只有「立即检查」会产生。
									// 2026-11-18：按**实际条目数**分岔 —— 有条目却一条记录都没有时说「未检查 N 条」，
									// 只有真的连条目都没有（全隐藏）才说"还没做过自检"（文案保持最短）。
									(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-empty-text", children: healthSaveErr
										? "健康数据暂时无法保存（宿主拒绝写入），不影响刷新"
										: healthRows.length > 0
											? "未检查 " + healthRows.length + " 条 —— 点「立即检查」开始"
											: "还没有做过来源自检 —— 点「立即检查」开始" })
								] })
								: (0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-health-summary", children: [
									(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-dot gacha-cal-health-dot--" + healthTone, "aria-hidden": "true" }),
									(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-status", children: healthBad.length > 0 ? healthBad.length + " 条需要关注" : "全部正常" }),
									(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-meta", children: healthMeta }),
									(0, react_jsx_runtime.jsx)("button", { type: "button", className: "gacha-cal-health-toggle", "aria-expanded": healthAll, onClick: () => setHealthAll((v) => !v), children: healthAll ? "只看异常" : "查看全部" })
								] }),
							// 列表：默认只列异常；点「查看全部」后同网格列出**全部条目**（含**未检查**项，
							// 2026-11-18：它们不再被 healthKnown 过滤掉；未检查行的胶囊/原因列来自 core）。
							// 行文案（tag / reason / agoText）全部来自 core 的 sourceHealthOf，text 只进 title。
							healthList.length > 0
								? (0, react_jsx_runtime.jsx)("div", { className: "gacha-cal-health-list", children: healthList.map((h) => (0, react_jsx_runtime.jsxs)("div", {
									className: "gacha-cal-health-row gacha-cal-health-row--" + h.tone,
									title: h.name + " · " + h.text,
									children: [
										(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-name", children: h.name }),
										(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-tag gacha-cal-health-tag--" + h.tone, children: h.tag }),
										(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-reason", children: h.reason }),
										(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-ago", children: h.agoText })
									]
								}, h.id)) })
								: null,
							// 自检报告（只有点过「立即检查」才有）：一行弱化小字 + 小徽章，贴在整块最下方。
							selfReport ? (selfReport.error
								? (0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-health-report", children: [
									(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-report-badge gacha-cal-health-report-badge--error", children: "自检失败" }),
									(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-report-text", title: String(selfReport.error), children: String(selfReport.error) })
								] })
								: (0, react_jsx_runtime.jsxs)("div", { className: "gacha-cal-health-report", children: [
									(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-report-badge", children: "自检完成" }),
									(0, react_jsx_runtime.jsx)("span", { className: "gacha-cal-health-report-text", title: selfReportTitle, children: selfReportText })
								] }))
								: null
						] })
					] }),
					(0, react_jsx_runtime.jsx)("div", { style: { color: "var(--dsw-alias-label-tertiary)", fontSize: 12 }, children: "数据来自各游戏官方公告、官方 Wiki 与第三方站；无数据时对应列留空" })
				]
			});
		}
		//#endregion
