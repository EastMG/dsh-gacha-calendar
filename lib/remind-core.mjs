		//#region 到期提醒（送达）—— 判定 + 文案（平台无关纯函数）
		// 为什么要单独一段、且必须是"自给自足"的：判定只依赖「绝对时刻 + 节点配置 + 已发状态」，
		// 与宿主/平台无关。而 DSH 的**宿主半边**（src/index.js）拿不到浏览器 bundle 里的任何东西，
		// 所以 build.mjs 把这一个文件原样拼成 `lib/remind-core.mjs`（再多加几行 export），宿主
		// `import` 的就是**同一份源码** —— 判定规则只有一处，面板、core 包、宿主不会各写一套。
		// 因此本文件里**不得引用其它拼接段的标识符**（DEFAULT_SETTINGS / SOURCES / sourceInstant …），
		// 也不得出现 window / document / fetch / localStorage / 裸 new Date() / 裸 Date.now()
		// —— build.mjs 的 core 纯净度守卫会查。
		//
		// 规则（沿用 archive/remind 的原型，2026-10-27 定稿，别改）：
		//   ① 条目分方向：kind=end（结束）/ start（开始），T = 该方向的绝对时刻（毫秒）。
		//   ② 节点 n ∈ endNodes / startNodes；节点 n 的到期时刻 = T − n 小时。
		//   ③ now ≥ T − n 且 n 还没发过 ⇒ 候选。
		//   ④ 同一条目（同一个 key）同时有多个节点到期 ⇒ **只发最紧急的那一档**（n 最小），
		//      其余到期节点一并标成已发 —— 不补发风暴、不刷屏。
		//   ⑤ T 已过（结束方向 = 已结束；开始方向已停用 startNodes=[]，start 条目派生后也不会 due）⇒ 整条作废：不发，状态里的键一并清掉。
		//
		// 状态形状（就是落盘的 JSON 平表，没有版本壳子）：
		//   { "ba-jp|gacha|end|1793113200000": { "fired": [72, 24] }, ... }
		//   fired 存的是**节点小时数**（不是时间戳）：同一条目补跑时能判断"哪几档已经打扰过"。
		const REMIND_HOUR_MS = 3600000;
		// 出厂节点：结束后 3 天 / 1 天 / 6 小时 / 2 小时，开始前 1 天 / 2 小时。
		// 设置项 `remindEndNodes` 是**字符串**（"72,24,6,2"）；开始方向已停用，无配置键（见 remindConfigOf）。
		// 这两份常量同时是**设置页胶囊的可选集合**（2026-10-28：文本框换成 chips）：可选档位 = 出厂档位，
		// 不另抄一份、也不做自定义输入，于是「能选什么」和「默认是什么」永远是一件事。
		const REMIND_DEFAULT_END_NODES = [72, 24, 6, 2];
		const REMIND_DEFAULT_START_NODES = [24, 2];
		// 一条档期 = 某款游戏的卡池侧或活动侧；字段名与 Result JSON 里的记录一致。
		const REMIND_SIDES = [
			{ side: "gacha", label: "卡池", titleKey: "banner", dateKey: "bannerDates" },
			{ side: "event", label: "活动", titleKey: "event", dateKey: "eventDates" }
		];
		// 「奖励领取（兑换）截止」——**不是**第三个 side（不往 REMIND_SIDES 里加，否则所有游戏都会被多问一遍
		// 一个根本不存在的字段）：side 仍是 `event`，只对**带了 `eventClaimDates` 的游戏**（目前只有明日方舟）
		// 额外派生一条 end 条目。状态键的 side 段用 `event-claim` 与主条目区分（`REMIND_KEY_RE` 允许 `[^|]+`），
		// 于是两条 deadline 的去重状态、日志、节点判定都各走各的，不会互相折叠。
		const REMIND_EVENT_CLAIM_SIDE = "event-claim";
		const REMIND_EVENT_CLAIM_LABEL = "奖励领取";
		// 源站时区表（id → 源站 tz）。**这是 SOURCES[].tz 的副本**，因为宿主半边读不到 SOURCES。
		// 守卫见 test/cases-remind.mjs：每个来源的 tz 必须与 SOURCES 逐项一致（多一个/少一个/值不同都红）。
		const REMIND_TZ_BY_ID = {
			"genshin": "Asia/Shanghai",
			"hsr": "Asia/Shanghai",
			"zzz": "Asia/Shanghai",
			"bh3": "Asia/Shanghai",
			"wuwa": "Asia/Shanghai",
			"arknights": "Asia/Shanghai",
			"endfield": "Asia/Shanghai",
			"ba-cn": "Asia/Shanghai",
			"ba-global": "UTC",
			"ba-jp": "Asia/Tokyo",
			"bandori": "Asia/Shanghai",
			"ournotes": "Asia/Tokyo",
			"ournotes-global": "Asia/Shanghai",
			"wuhuamixin": "Asia/Shanghai",
			"zspms": "Asia/Shanghai",
			"czn": "Asia/Shanghai",
			"kedr": "Asia/Shanghai",
			// 2026-11-11：嘟嘟脸默认源换成 TapTap 国服公告（正文 UTC+8）；旧 B 站公告（UTC+9）
			// 只作为手动备选源，提醒文案跟**默认源**的墙钟走。
			"ddlezj": "Asia/Shanghai",
			"uma-cn": "Asia/Shanghai",
			"uma-jp": "Asia/Tokyo",
			"uma-global": "UTC",
			// 2026-11-11：赛马娘·繁中服（Komoe 官方公告；UTC+8，无夏令时）
			"uma-tw": "Asia/Taipei",
			// 2026-11-15：赛马娘·韩服（Daum 카페 月间日程帖；KST，UTC+9，无夏令时）
			"uma-kr": "Asia/Seoul",
			"p5x": "Asia/Shanghai",
			"nte": "Asia/Shanghai",
			"gf2": "Asia/Shanghai",
			"fgo": "Asia/Shanghai",
			// 2026-11-14：FGO·日服（Atlas Academy 的 epoch 秒按日服墙钟渲染）
			"fgo-jp": "Asia/Tokyo",
			"pjsk": "Asia/Shanghai",
			// 2026-11-14：初音未来：缤纷舞台 另两个服（与 SOURCES[].tz 逐项一致，守卫见 cases-remind.mjs ⑦）
			"pjsk-tc": "Asia/Taipei",
			"pjsk-kr": "Asia/Seoul",
			"stellasora": "Asia/Shanghai",
			"r1999": "Asia/Shanghai",
			// 2026-11-09 新接入的 5 款（源站墙钟均按 UTC+8 推定，判据见各自文件头）
			"wqmt": "Asia/Shanghai",
			"pengpeng": "Asia/Shanghai",
			"wd": "Asia/Shanghai",
			"hlr": "Asia/Shanghai",
			"cytq": "Asia/Shanghai",
			// 2026-11-27：蓝色星原（国服 / 国际服）—— 两站公告都是 UTC+8 墙钟。
			"promilia": "Asia/Shanghai",
			"promilia-global": "Asia/Shanghai",
			// 2026-11-15 接入的 4 款（源站墙钟均 UTC+8）
			"bjhl": "Asia/Shanghai",
			"yys": "Asia/Shanghai",
			"bh2": "Asia/Shanghai",
			// 2026-11-15：以闪亮之名（bwiki 源站墙钟 UTC+8）
			"yslz": "Asia/Shanghai",
			// 2026-11-15：无限暖暖（国服官网公告；`（UTC+8）` 与 `（服务器时间）` 两种后缀都是 UTC+8）
			"wxnn": "Asia/Shanghai",
			// 2026-11-15：碧蓝航线 —— 国服（B 站维护公告，UTC+8）/ 日服（官方新闻，源站自身口径 Asia/Tokyo）
			"hl": "Asia/Shanghai",
			"hl-jp": "Asia/Tokyo",
			// 2026-11-15：公主连结·繁中服（So-net 官网公告，繁中服墙钟）/ 雷索纳斯（国服官网首页内联 JSON）
			"pcr-tw": "Asia/Taipei",
			"reso": "Asia/Shanghai",
			// 2026-11-15：幻塔（国服官网公告，墙钟 UTC+8；只有卡池侧）
			"tof": "Asia/Shanghai",
			// 2026-11-15：盲盒派对（国服 bwiki 卡池模板 + SMW 活动，源站墙钟 UTC+8）
			"gachaparty": "Asia/Shanghai",
			// 2026-11-15：公主连结·**日服**（microCMS 官方公告，源站墙钟就是 JST）
			"pcr-jp": "Asia/Tokyo",
			// 2026-11-15 第三批：碧蓝幻想（gbf-wiki 活动一览）/ 舰队Collection（wikiwiki 期間限定出撃）
			"gbf": "Asia/Tokyo",
			"kancolle": "Asia/Tokyo",
			"nikki4": "Asia/Shanghai",
			// 2026-11-15：アイドルマスター系列 5 款（日服，源站墙钟 JST = UTC+9，无夏令时）
			"gakumas": "Asia/Tokyo",
			"shinycolors": "Asia/Tokyo",
			"millisita": "Asia/Tokyo",
			"deresute": "Asia/Tokyo",
			"shanison": "Asia/Tokyo",
			// 2026-11-15 第三方：棕色尘埃2（bannerhistory.app；页面自报 `sourceZone:"Asia/Seoul"`，GMT+9）
			"browndust2": "Asia/Seoul",
			// 2026-11-15 第五批：4 款 bwiki 游戏（站点 siteinfo `timezone=Asia/Shanghai`，内容中文 ⇒ UTC+8）
			"crashfever": "Asia/Tokyo",
			"gwdz": "Asia/Shanghai",
			// 2026-12-03：崩坏：因缘精灵（米游社公告）/ 星布谷地（米游社资讯 + 官网内容中台）—— 国服墙钟 UTC+8
			"hna": "Asia/Shanghai",
			"planet": "Asia/Shanghai",
			// 2026-12-03：不完全燃烧（占位：官网静态 JSON CDN，国服墙钟 UTC+8）
			"bnb": "Asia/Shanghai",
			// 2026-12-26：白银之城（官网新闻 API；`服务器时间` 与 `UTC+8` 同口径 = UTC+8）
			"silver": "Asia/Shanghai"
		};
		// 内置条目的 **SOURCES 顺序**（id 副本）。宿主 migrateOrderOnce 用它决定「缺的新条目贴哪个默认邻居」，
		// 所以**必须是 SOURCES 的顺序**（REMIND_TZ_BY_ID 是按接入批次分组写的，键序 != 默认顺序）；
		// 与 SOURCES 逐项一致的守卫见 cases-filter（迁移那一段）。
		function remindSourceIdsOf() {
			return [
				"genshin",
				"hsr",
				"zzz",
				"bh3",
				"bh2",
				"wd",
				"hna",
				"planet",
				"wuwa",
				"zspms",
				"bnb",
				"uma-jp",
				"uma-global",
				"uma-tw",
				"uma-kr",
				"pcr-jp",
				"pcr-tw",
				"gbf",
				"uma-cn",
				"bandori",
				"ournotes",
				"ournotes-global",
				"yslz",
				"wxnn",
				"nikki4",
				"p5x",
				"nte",
				"tof",
				"hlr",
				"yys",
				"gakumas",
				"shinycolors",
				"millisita",
				"deresute",
				"shanison",
				"pjsk",
				"pjsk-tc",
				"pjsk-kr",
				"ba-cn",
				"ba-global",
				"ba-jp",
				"arknights",
				"endfield",
				"fgo",
				"fgo-jp",
				"promilia",
				"promilia-global",
				"hl",
				"hl-jp",
				"crashfever",
				"gwdz",
				"kancolle",
				"czn",
				"wuhuamixin",
				"kedr",
				"bjhl",
				"wqmt",
				"pengpeng",
				"cytq",
				"browndust2",
				"reso",
				"stellasora",
				"gf2",
				"silver",
				"r1999",
				"gachaparty",
				"ddlezj"
			];
		}

		// 「用户已存顺序」与「默认顺序」的合并（**只给宿主的一次性迁移用**，客户端渲染期不再合并）：
		//   已存 id 保持相对顺序；缺的新 id 贴「默认顺序里紧挨着它前面的那个已落位条目」插入
		//   （没有前驱 ⇒ 插到首个默认后继之前）；order 里的非内置 id（自定义条目）原样保留在原位。
		// 宿主 migrateOrderOnce 用它把已存 order 补齐后写回配置，之后客户端 applyOrder 只做纯排序。
		function orderMergedWithDefaultsOf(order, ids) {
			const idx = new Map(ids.map((id, i) => [id, i]));
			const out = Array.isArray(order) ? order.slice() : [];
			const placed = new Set(out.filter((id) => idx.has(id)));
			for (let i = 0; i < ids.length; i++) {
				const id = ids[i];
				if (placed.has(id)) continue;
				let pred = -1;
				for (const oid of out) {
					const oi = idx.get(oid);
					if (oi !== undefined && oi < i && oi > pred) pred = oi;
				}
				let at;
				if (pred >= 0) {
					at = out.indexOf(ids[pred]) + 1;
				} else {
					at = out.length;
					for (let k = 0; k < out.length; k++) {
						if (idx.get(out[k]) > i) { at = k; break; }
					}
				}
				out.splice(at, 0, id);
				placed.add(id);
			}
			return out;
		}
		// 状态键 / 档期文本的两条形态（正则只在这里写一次）
		const REMIND_KEY_RE = /^[^|]+\|[^|]+\|(?:end|start)\|\d+$/;
		const REMIND_PART_RE = /^(?:(\d{4})-)?(\d{1,2})-(\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?$/;

		// 提醒总开关的读取口径：只有明确的 false 才算关（老配置没有这个键 ⇒ 默认开）。
		// 设置页与宿主共用这一处，避免"设置页显示开着、宿主却没发"。
		function remindOnOf(v) {
			return v !== false;
		}

		// ── 通知身份（AppUserModelID）判定 ────────────────────────────────────────────
		// 背景：Windows 的非打包应用想让通知横幅顶部显示自己的名字，必须有「当前用户开始菜单里的
		// 一条快捷方式 + 它的 System.AppUserModel.ID」。宿主把它做成**可选**（设置页一个按钮），
		// 所以每条通知之前都要判断一次"身份到底启用没有"。
		//
		// 这里只做**判定**，入参是一次探测结果 `{ exists, aumid }`（宿主负责去读 .lnk，那是 Windows
		// 专用、可能失败的活）—— 于是四种组合（存在/缺失 × AUMID 正确/错误）都能离线钉住，
		// 测试也不用起 PowerShell。
		//
		// 返回 `{ enabled, useAumid }`：
		//   enabled  = 快捷方式真的存在 **且** AUMID 等于期望值（只看 AUMID 不看存在性会被残留数据骗过）；
		//   useAumid = 启用时是那个 AUMID，未启用时是 null（调用方据此**回退** PowerShell 自带的 AUMID）。
		// 任何拿不准的情况（探测结果读坏 / AUMID 读不出 / 期望值空）一律判未启用 ——
		// 身份出问题最多是横幅显示「Windows PowerShell」，**绝不能**因此让提醒发不出去。
		function remindIdentityOf(probe, expectedAumid) {
			const expected = typeof expectedAumid === "string" ? expectedAumid.trim() : "";
			const exists = !!(probe && probe.exists === true);
			const aumid = probe && typeof probe.aumid === "string" ? probe.aumid.trim() : "";
			const enabled = exists && expected !== "" && aumid === expected;
			return { enabled, useAumid: enabled ? expected : null };
		}

		// ── 从「开始菜单里的候选快捷方式」里挑出我们那条（纯函数）──────────────────────────
		// 2026-10-28 真机教训：用户把名字改成「二游日历6666」，但改名重建那一步没成功（配置写入被拒）
		// ⇒ 开始菜单里仍是 `二游日历.lnk`（AUMID 正确），配置里却是新名字。按 `<当前名字>.lnk`
		// 去拼路径的探测于是**找不到自己的快捷方式** ⇒ 静默回退 PowerShell ⇒ 横幅仍显示 Windows PowerShell。
		//
		// 正确的判据只有 AUMID：把目录里每个顶层 .lnk 的 System.AppUserModel.ID 读出来，挑第一个等于
		// 期望值的 —— 名字只是**文件名**，不是身份。这里就是那一步纯判定（读 .lnk 是宿主的活），
		// 于是四条边界都能离线钉住：命中 / 多个命中取第一个 / 都不匹配 / 空数组。
		// 任何拿不准的入参（非数组 / 期望 AUMID 为空或非字符串 / 条目缺 aumid）一律 null，
		// 与 remindIdentityOf 的口径一致：身份出问题最多退回 PowerShell，**绝不抛**。
		function notifyShortcutPickOf(entries, expectedAumid) {
			const expected = typeof expectedAumid === "string" ? expectedAumid.trim() : "";
			if (expected === "" || !Array.isArray(entries)) return null;
			for (const entry of entries) {
				if (!entry || typeof entry !== "object") continue;
				const aumid = typeof entry.aumid === "string" ? entry.aumid.trim() : "";
				// 逐项 trim：C# 读回来的字符串理论上是干净的，但空串 / 纯空白不能当成"空 == 空"
				if (aumid !== "" && aumid === expected) return entry;
			}
			return null;
		}

		// ── 通知身份**状态缓存**（identity.json）的判定（纯函数）────────────────────────────
		// 2026-10-28 性能修复：`GET /api/gacha-calendar-notify-identity` 以前每次都要起一次 PowerShell
		// 批量读开始菜单里所有 .lnk 的 AUMID（29 个 lnk 实测 ≈1 秒），设置页一打开就卡在「读取中…」；
		// 提醒轮次也每 30 分钟白付一次这个 1 秒。宿主改为把探测结果落盘成 identity.json，读文件只需毫秒。
		//
		// 本函数只回答三件事（文件 IO 是宿主的活，这里不做 —— 于是各条边界都能离线钉住）：
		//   useCached     —— 文件内容能不能直接拿去用（false = 必须探测一次并写回）
		//   shouldRefresh —— 能用、但还该在后台补探一次（超过 maxAge / 时钟异常）；
		//                    调用方**先回文件内容**，刷新是异步的，绝不阻塞请求
		//   state         —— 归一化后的记录（useCached=false 时为 null）
		//
		// 「没有文件 / 读坏 / 字段不全 / 脏值」一律同一处理（useCached=false）：探测一次并写回。
		// 判据缺一不可 —— 少查一条就会拿半截记录当"已启用"，然后静默回退 PowerShell：
		//   enabled 必须是**布尔**（"true" / 1 都不算）；aumid 必须等于调用方期望的 AUMID
		//   （身份常量改了，旧文件立刻作废）；name 必须是非空字符串；shortcutPath 必须是字符串
		//   （未启用时可以是空串，已启用时必须知道是哪条 .lnk）；checkedAt 必须是**正的有限毫秒数**。
		const NOTIFY_IDENTITY_MAX_AGE_MS = 24 * 3600000;
		function notifyIdentityCacheOf(raw, now, maxAgeMs = NOTIFY_IDENTITY_MAX_AGE_MS, expectedAumid) {
			const miss = { useCached: false, shouldRefresh: true, state: null };
			const text = typeof raw === "string" ? raw.trim() : "";
			if (text === "") return miss;                       // 没有文件（宿主读不到时传空串）
			let parsed;
			try {
				parsed = JSON.parse(text);
			} catch {
				return miss;                                    // 读坏了：当"没有文件"
			}
			if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return miss;
			const expected = typeof expectedAumid === "string" ? expectedAumid.trim() : "";
			const aumid = typeof parsed.aumid === "string" ? parsed.aumid.trim() : "";
			const name = typeof parsed.name === "string" ? parsed.name.trim() : "";
			const shortcutPath = typeof parsed.shortcutPath === "string" ? parsed.shortcutPath.trim() : null;
			if (typeof parsed.enabled !== "boolean") return miss;
			if (expected === "" || aumid !== expected) return miss;
			if (name === "") return miss;
			if (shortcutPath === null) return miss;
			if (typeof parsed.checkedAt !== "number" || !Number.isFinite(parsed.checkedAt) || parsed.checkedAt <= 0) return miss;
			const enabled = parsed.enabled === true;
			if (enabled && shortcutPath === "") return miss;    // 启用却不知道是哪条 .lnk ⇒ 没法核对
			// 年龄：时钟被往回调（checkedAt 在未来）时按 0 岁算 —— 不因此判"过期"、每个请求都去探测。
			const age = Math.max(0, Number(now) - parsed.checkedAt);
			const maxAge = Number(maxAgeMs);
			const fresh = Number.isFinite(age) && Number.isFinite(maxAge) && maxAge > 0 && age <= maxAge;
			return {
				useCached: true,
				shouldRefresh: !fresh,
				state: { enabled, aumid, shortcutPath, name, checkedAt: parsed.checkedAt }
			};
		}

		// ── 没有缓存时 GET **立刻**回的保守值（纯函数）────────────────────────────────────
		// 2026-10-28 第二次性能修复：identity.json 只有"探测过一次"之后才存在 ⇒ **从没启用过身份的用户
		// 根本没有这个文件**，于是每次 GET 都走冷路径、真跑一次 PowerShell 扫开始菜单（实测 0.87 秒）。
		// 现在 GET **永不阻塞在探测上**：没有缓存就立刻回这个保守值，同时在后台探测一次并写回
		// identity.json，下一次 GET（或用户点「发送测试通知」触发的 GET）就是准确值、毫秒级。
		//
		// 保守值的方向：**宁可先说"未启用"**（真的没启用 / 还没探到），也绝不让请求卡在 PowerShell 上。
		//   ① enabled=false —— 界面显示「当前：PowerShell（默认）」，对"真的没启用"是**正确**的；
		//   ② name = 配置名（notifyName 清洗后）—— 与正常响应同字段，界面不必区分两种来源；
		//   ③ shortcutPath = "" —— 保守值不声称自己知道哪条 .lnk（未启用时本来也没有）。
		// 字段与宿主正常响应同形（iconPath 由宿主补）：调用方（设置页）不需要知道这是保守值。
		function notifyIdentityFallbackOf(cfgName, expectedAumid) {
			return {
				enabled: false,
				name: notifyNameOf(cfgName),
				aumid: typeof expectedAumid === "string" ? expectedAumid : "",
				shortcutPath: ""
			};
		}

		// ── 通知身份名（横幅顶部的应用名 / toast 正文的署名行）──────────────────────────────
		// 2026-10-28 需求：应用名要能自定义（设置项 `notifyName`，默认「二游日历」）。
		// 这个名字会同时落进三处**系统身份**：开始菜单快捷方式的文件名（`<name>.lnk`）、
		// 快捷方式的 Description、`HKCU\Software\Classes\AppUserModelId\<AUMID>` 的 DisplayName；
		// 所以不能把用户输入原样拿去用 —— Windows 文件名不允许 `\ / : * ? " < > |`，控制字符更不行。
		//
		// 规则（纯函数；宿主、core 与设置页共用这一处，不许各写一份）：
		//   ① 非字符串（缺失 / 数字 / null）⇒ 默认名（配置读坏了不该让通知发不出去）；
		//   ② 非法字符与控制字符 ⇒ 换成空格；连续空白压成一个；首尾空白与**首尾的点**去掉
		//      （Windows 文件名不许以点 / 空格结尾，`名字..lnk` 的形态用户看着也怪）；
		//   ③ 洗完为空（全是非法字符 / 全是空白）⇒ 默认名；
		//   ④ 超长按**字符**（码点）截断到 40 个 —— 不按 UTF-16 单元切，否则 emoji 会被切成半个代理对；
		//   ⑤ Windows 保留设备名（CON / PRN / AUX / NUL / COM1-9 / LPT1-9）⇒ 默认名：
		//      `CON.lnk` 同样是保留名，真去建只会失败，不如在纯函数里就拦掉。
		// 边界：这里只回答"能不能安全地当一个文件名"，**不做**防注入 ——
		//      名字进 PowerShell 一律经宿主 psQuote（单引号字面量）转义，那不是本函数的职责。
		const NOTIFY_NAME_DEFAULT = "二游日历";
		const NOTIFY_NAME_MAX_CHARS = 40;
		// 非法文件名符 + 控制字符（C0 + DEL）。中文全角符号（：／？等）合法，不动它们。
		const NOTIFY_NAME_ILLEGAL_RE = /[\\/:*?"<>|\u0000-\u001f\u007f]/g;
		const NOTIFY_NAME_RESERVED_RE = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i;
		function notifyNameOf(value) {
			if (typeof value !== "string") return NOTIFY_NAME_DEFAULT;
			let name = value
				.replace(NOTIFY_NAME_ILLEGAL_RE, " ")
				.replace(/\s+/g, " ")
				.replace(/^[\s.]+/, "")
				.replace(/[\s.]+$/, "");
			if (!name) return NOTIFY_NAME_DEFAULT;
			const chars = Array.from(name);
			if (chars.length > NOTIFY_NAME_MAX_CHARS) {
				name = chars.slice(0, NOTIFY_NAME_MAX_CHARS).join("").replace(/[\s.]+$/, "");
			}
			if (!name) return NOTIFY_NAME_DEFAULT;
			if (NOTIFY_NAME_RESERVED_RE.test(name)) return NOTIFY_NAME_DEFAULT;
			return name;
		}

		// 显式空串的形态："" / 只有空白 / 只有分隔符（" , " / "，，"）—— 都算"这方向不提醒"。
		const REMIND_NODES_EMPTY_RE = /^[,，\s]*$/;

		// 节点配置解析："72,24,6,2" → [72,24,6,2]（降序、去重、只留正数）。
		// 也接受数组 / 数字（宿主设置库里历史值可能是数组）。
		// **不抛**：配置被手改坏了不该让提醒整个停摆。
		//
		// ⚠️ 两种"没有档位"必须分开（2026-10-28 定，设置页胶囊"全部取消"就靠它）：
		//   ① **显式空串 ⇒ 空数组 `[]`** —— 用户主动关掉这个方向（"结束不提醒"），判定侧就不发，
		//      但**不回落默认**。把这条读成"配置坏了"会让关掉的方向又偷偷开始提醒。
		//   ② 字段缺失（undefined / null / 非字符串真值）或内容非法（"坏的" / "0" / "-1" / 空数组）
		//      ⇒ 回落 fallback 的副本 —— 那是"配置读坏了"，不该让提醒整个停摆。
		function remindNodesOf(value, fallback) {
			const out = [];
			const push = (raw) => {
				const n = typeof raw === "string" ? Number(raw.trim()) : raw;
				if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return;
				if (!out.includes(n)) out.push(n);
			};
			if (Array.isArray(value)) value.forEach(push);
			else if (typeof value === "string") {
				// ① 显式空串：这就是"该方向不提醒"本身，必须原样返回空档（**不能**走到下面的 fallback）。
				if (REMIND_NODES_EMPTY_RE.test(value)) return [];
				value.split(/[,，\s]+/).forEach(push);
			}
			else if (typeof value === "number") push(value);
			if (!out.length) return fallback.slice();
			out.sort((a, b) => b - a);
			return out;
		}

		// 设置页胶囊（chips）点一下 ⇒ 该写回的字符串（纯函数，与判定侧同一套解析）。
		// 归一化口径与判定侧完全一致：**降序、去重、逗号分隔、不带空格**（"72,24,6,2"）。
		// 把最后一档也点掉 ⇒ 返回**空串**（= 该方向不提醒），不是默认值 ——
		// 空串的语义由 remindNodesOf 的 ① 号分支兜住，所以"写空串"与"读空串"是同一件事。
		// value 读坏了（缺失 / 非法）时以 fallback 为基准 —— 与用户眼前那几颗胶囊的选中态一致。
		// node 非法（不是正数）⇒ 原样归一化，不做切换（防脏参数把档位写坏）。
		function remindNodesToggleOf(value, node, fallback) {
			const cur = remindNodesOf(value, fallback);
			const n = Number(node);
			const next = Number.isFinite(n) && n > 0
				? (cur.includes(n) ? cur.filter((x) => x !== n) : [...cur, n])
				: cur.slice();
			next.sort((a, b) => b - a);
			return next.join(",");
		}

		// 设置项 → 两套节点。键名与插件设置项同名（宿主把 config 原样递进来即可）。
		// 显式空串进 ⇒ 该方向 `[]`（不提醒）；键缺失 / 内容非法 ⇒ 出厂档位（见 remindNodesOf 的 ①②）。
		function remindConfigOf(input) {
			const raw = input && typeof input === "object" ? input : {};
			return {
				endNodes: remindNodesOf(raw.remindEndNodes, REMIND_DEFAULT_END_NODES),
				// 2026-10-28：开始提醒基本不可用（多数来源只给"当前进行中"的窗口，没有未来档期），先关掉。
				// 开始提醒已停用：显式空串 ⇒ 空档（与"胶囊全点掉"同一口径）。
				startNodes: remindNodesOf("", REMIND_DEFAULT_START_NODES)
			};
		}

		// ── 「提醒」逐条目**取消列表**（`remindOffGames`）────────────────────────────────────
		// 2026-11-09 用户改的语义（白名单 → 默认全选 + 取消列表）：
		//   生效提醒 = 条目**展示中** ∧ **不在**取消列表里      ← 「展示」是提醒的**上位**
		// 出厂 `[]` = 每个条目都默认勾选；列表里只装用户手动取消的那几条。
		// ⚠️ 展示关闭的条目**不写**进取消列表（设置页保证）⇒「展示关 → 开」不需要任何数据动作
		//    就会回到勾选：那是 remindEntryShownOf 现算出来的，不是把旧值搬回去。
		// 判定只有这一处实现（2026-10-30 从 60-helpers.js 搬进来）：宿主半边只装本文件
		// （build.mjs 把 65-remind.js 原样拼成 lib/remind-core.mjs），而送达侧必须按同一份判定过滤
		// —— 放在别的拼接段里就只能让宿主抄第二份，或者干脆不生效（那正是当初要修的 bug）。
		//
		// 出厂就**默认不展示**的条目 id：宿主读不到 SOURCES，这张表只能跟着本文件走一份
		// （与下面的 REMIND_TZ_BY_ID 同一个理由 —— 那份也是 SOURCES 的副本，靠守卫钉住同步）。
		// 必须恰等于 SOURCES 里 `defaultHidden === true` 的 id（守卫见 test/cases-remind.mjs ⑨）。
		// 2026-11-19 用户口径（覆盖 2026-11-14「只有 cytq 默认隐藏」）：出厂隐藏 =
		// **至少一侧（url / eventUrl）未配置**的条目 + 用户点名默认不展示的（hna / planet），
		// 恰为下面这 9 条（按字母序）；cytq（炽焰天穹）两侧都有来源 ⇒ 恢复出厂展示，不再在这张表里。
		// 2026-12-26：browndust2（活动侧接官方公告）、tof（两侧都接官网 gamebroad）、hl（卡池侧接 bwiki 存档区）、silver（白银之城）
		// 都补齐了缺的那一侧 ⇒ 恢复出厂展示，从本表里去掉。
		const REMIND_DEFAULT_HIDDEN_IDS = [
			"bnb",
			"hna",
			"planet",
			"crashfever",
			"ddlezj",
			"gbf",
			"kancolle",
			"pengpeng",
			"reso"
		];

		// 条目「展示中」判定 —— **与面板同一套规则**（60-helpers.js 的 isEntryHidden）：
		//   hidden 里有 → 不展示；出厂默认隐藏（defaultHidden）且 shown 里没有 → 不展示；否则展示。
		// 为什么这里再实现一份：本文件会被**单独**拼成宿主那份 ESM（见文件头），拿不到 60-helpers 的
		// isEntryHidden。两份规则的一致性由 test/cases-remind.mjs 的等价用例逐组合钉住
		// （同一组 hidden / shown / defaultHidden 下两边必须逐项相等）⇒ 改一边忘另一边就红。
		function remindEntryShownOf(gameId, settings) {
			const s = settings && typeof settings === "object" ? settings : {};
			const hidden = Array.isArray(s.hidden) ? s.hidden : [];
			if (hidden.includes(gameId)) return false;               // 用户明确关掉
			if (REMIND_DEFAULT_HIDDEN_IDS.indexOf(gameId) < 0) return true;
			const shown = Array.isArray(s.shown) ? s.shown : [];
			return shown.includes(gameId);                            // 出厂隐藏 ⇒ 要靠 shown 打开
		}

		// 单条判定：**生效提醒 = 展示中 ∧ 未被手动取消**。
		// 入参顺序沿用原有调用点：remindGameAllowed(gameId, remindOffGames, shownSettings)。
		// 展示关 ⇒ 直接 false（与取消列表无关 —— 这就是「展示是上位」这句话的落点）；
		// 取消列表读坏（不是数组）⇒ 当成「没人取消过」（出厂口径），而不是让提醒静默消失。
		function remindGameAllowed(gameId, remindOffGames, shownSettings) {
			if (!remindEntryShownOf(gameId, shownSettings)) return false;
			if (!Array.isArray(remindOffGames)) return true;
			return !remindOffGames.includes(gameId);
		}

		// 配置值 → 取消列表（把脏值挡在判定之前）。两条分支的取舍是**刻意**的：
		//   · 是数组 ⇒ 只留**非空字符串**元素（数字 / null / 对象 / 空串当脏元素忽略），
		//     **空数组原样返回** —— 它是出厂口径（全部勾选 / 用户又把最后一条勾回去了）；
		//   · 不是数组（键缺失 / 读坏 / 还没迁移）⇒ 用 fallback（= 出厂 `[]`）。
		// 为什么不把非数组当"全都取消"：那等于"配置一读坏，提醒就悄悄消失"，而且**没有任何界面会报错**；
		// 回落 `[]` 至少还是出厂行为（全部勾选）—— 用户能通过设置页看出来、改回来。
		function remindOffGamesOf(value, fallback) {
			const sanitize = (list) => list.filter((v) => typeof v === "string" && v !== "");
			if (Array.isArray(value)) return sanitize(value);
			return Array.isArray(fallback) ? sanitize(fallback) : [];
		}

		// 条目的去重键：条目自带 key 优先（派生时就编码了方向与 T），否则按同一规则现拼。
		function remindKeyOf(item) {
			if (item && typeof item.key === "string" && item.key) return item.key;
			return String(item.gameId) + "|" + String(item.side) + "|" + String(item.kind) + "|" + String(item.T);
		}

		// 状态键 → 它属于哪个 gameId。键形态 `gameId|side|kind|T`，且 gameId 里不含 "|"
		// （REMIND_KEY_RE 已经这么约定）；形态不对 ⇒ 空串（**不属于任何白名单成员**，宁可不留）。
		function remindGameIdOfKey(key) {
			const parts = String(key).split("|");
			return parts.length >= 4 ? parts[0] : "";
		}

		// 从键的末段取回 T（毫秒）。取不到 → NaN。
		function remindTimeOfKey(key) {
			const tail = String(key).split("|").pop();
			const n = Number(tail);
			return Number.isFinite(n) ? n : NaN;
		}

		// 状态文件的防御性归一：只留本模块认识的键与 fired 数组，丢掉空记录 / 垃圾键。
		// 读坏的状态不该让提醒停摆，也不该被原样写回。
		function remindStateOf(state) {
			const out = {};
			if (!state || typeof state !== "object" || Array.isArray(state)) return out;
			for (const [key, rec] of Object.entries(state)) {
				if (!REMIND_KEY_RE.test(key)) continue;
				const firedRaw = rec && typeof rec === "object" ? rec.fired : null;
				const fired = Array.isArray(firedRaw)
					? firedRaw.map((n) => Number(n)).filter((n) => Number.isFinite(n) && n > 0)
					: [];
				if (!fired.length) continue;   // 没有已发节点的记录没有信息量
				out[key] = { fired: [...new Set(fired)].sort((a, b) => b - a) };
			}
			return out;
		}

		// ── 源站墙钟 → 绝对毫秒（与 15-env.js 的 sourceInstant / 81-schedule-model.js 的外显换算同口径）──
		// 时区只接受三种写法：IANA 名（走 Intl，含 DST）、分钟偏移数字、"±分钟"字符串（如 "+540"）。
		// 认不出来 / 空 ⇒ 退回本机时区（与面板对"读不出时区"的条目按本机解释的行为一致）。
		const REMIND_TZ_FORMATTERS = new Map();
		function remindTzFormatter(name) {
			if (REMIND_TZ_FORMATTERS.has(name)) return REMIND_TZ_FORMATTERS.get(name);
			let f = null;
			try {
				f = new Intl.DateTimeFormat("en-US", {
					timeZone: name,
					hour12: false,
					year: "numeric",
					month: "2-digit",
					day: "2-digit",
					hour: "2-digit",
					minute: "2-digit",
					second: "2-digit"
				});
			} catch {
				f = null;   // ICU 缺这个时区名 ⇒ 调用方回落本机时区
			}
			REMIND_TZ_FORMATTERS.set(name, f);
			return f;
		}
		function remindTzOffsetAt(tz, ts) {
			const localOffset = () => -new Date(ts).getTimezoneOffset();
			if (tz === null || tz === void 0 || tz === "") return localOffset();
			if (typeof tz === "number") return Number.isFinite(tz) ? tz : localOffset();
			const name = String(tz).trim();
			if (/^[+-]?\d+$/.test(name)) return Number(name);
			const f = remindTzFormatter(name);
			if (!f) return localOffset();
			const parts = f.formatToParts(new Date(ts));
			const part = (k) => {
				const hit = parts.find((p) => p.type === k);
				return hit ? Number(hit.value) : NaN;
			};
			const hour = part("hour") % 24;   // hour12:false 在个别环境对午夜给 24
			const asUTC = Date.UTC(part("year"), part("month") - 1, part("day"), hour, part("minute"), part("second"));
			return (asUTC - Math.floor(ts / 1000) * 1000) / 60000;
		}
		// 墙钟（源站时区）→ 绝对毫秒。两遍法处理 DST 边界（与 15-env.js 的 sourceInstant 同做法）。
		function remindWallTs(y, mo, d, h, mi, tz) {
			const guess = Date.UTC(y, mo - 1, d, h, mi);
			const off = remindTzOffsetAt(tz, guess);
			let ts = guess - off * 60000;
			const off2 = remindTzOffsetAt(tz, ts);
			if (off2 !== off) ts = guess - off2 * 60000;
			return ts;
		}
		function remindWallPartsOf(text) {
			const m = String(text || "").match(REMIND_PART_RE);
			if (!m) return null;
			const mo = Number(m[2]);
			const d = Number(m[3]);
			const h = m[4] ? Number(m[4]) : 0;
			const mi = m[5] ? Number(m[5]) : 0;
			if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
			return { y: m[1] ? Number(m[1]) : null, mo, d, h, mi };
		}

		// 档期文本 `MM-DD HH:MM ~ MM-DD HH:MM`（两端也可带 4 位年份，跨年档期就是这种）→ 绝对窗口。
		// 年份补全规则与面板一致：不带年份时按 now 的**本机年**补，结束月 < 开始月 ⇒ 次年；
		// 跨年窗口的起点月比 now 月晚 6 个月以上 ⇒ 起点是上一年（与 parseDisplayRange / inferYear 同一条界）。
		// 读不出来（"版本更新后 ~ …" / 长期 / 全角波浪号 / 只写了半截）⇒ null，**绝不硬凑一个猜的时刻**。
		function remindWindowOf(raw, now, tz) {
			const text = typeof raw === "string" ? raw.trim() : "";
			if (!text) return null;
			const nowTs = Number(now);
			if (!Number.isFinite(nowTs)) return null;
			const parts = text.split("~").map((s) => s.trim());
			if (parts.length < 2) return null;
			const a = remindWallPartsOf(parts[0]);
			const b = remindWallPartsOf(parts[1]);
			if (!a || !b) return null;
			const nowDate = new Date(nowTs);
			const y = nowDate.getFullYear();
			// 跨年窗口（两端都没写年份、结束月 < 开始月）的起点月比 now 月晚 6 个月以上 ⇒ 起点是上一年，
			// 终点随之落在起点次年；不这样锚的话 now 已进入次年 1 月时两端各晚一年。
			const ay = a.y === null
				? (b.y === null && b.mo < a.mo && a.mo > nowDate.getMonth() + 1 + 6 ? y - 1 : y)
				: a.y;
			const by = b.y === null ? (b.mo < a.mo ? ay + 1 : ay) : b.y;
			const startTs = remindWallTs(ay, a.mo, a.d, a.h, a.mi, tz);
			const endTs = remindWallTs(by, b.mo, b.d, b.h, b.mi, tz);
			if (!(endTs > startTs)) return null;
			return { startTs, endTs };
		}

		// lastData 里的 games（{ id: { banner, bannerDates, event, eventDates, eventClaimDates, gacha?, events?, … } }）
		// → 提醒条目。
		//
		// ── P4（2026-11-07）：有数据层数组 ⇒ **逐条派生** ───────────────────────────────
		// 旧实现每侧只看记录里的那一个窗口（bannerDates / eventDates）⇒ 同一期多口池 / 多条活动
		// 只有一条会响。现在：
		//   · 数组非空 ⇒ 每一条**都**派生自己的 end / start（`T` = 条目自己的绝对 ts，`title` = 条目名），
		//     key 仍是 `游戏|侧|方向|T`（`REMIND_KEY_RE` 的口径不变）⇒ 多个 deadline 各走各的去重状态；
		//   · 活动条目的 `phase`（奖励领取截止）再**额外**派生一条 `event-claim` 的 end（与「活动结束」
		//     那条各按自己的 T 走 72/24/6/2 档位）；
		//   · 数组为空（老 lastData）⇒ 走原来的记录字符串路径，行为逐字不变。
		// ⚠️ 同一个 `T` 的多条（比如同一期 16 个活动的结束时间完全相同）在末尾**按 key 去重**成一条：
		//    既有口径就是"同一时刻不弹两条"，逐条派生不该把这一点改掉（否则一次弹十几个 toast）。
		// ⚠️ 数组条目两端必须是 number（源站写「版本更新后」的那种读不出窗口 ⇒ 不派生，与旧口径一致）。
		// extraTzById 用来覆盖时区（自定义条目自己填的 tz 不在 REMIND_TZ_BY_ID 里）。
		function remindItemsOf(games, now, extraTzById) {
			const nowTs = Number(now);
			const out = [];
			if (!Number.isFinite(nowTs) || !games || typeof games !== "object") return out;
			const extra = extraTzById && typeof extraTzById === "object" ? extraTzById : {};
			const numOf = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);
			for (const [gameId, game] of Object.entries(games)) {
				if (!game || typeof game !== "object") continue;
				const gameName = String(game.name || gameId);
				const tz = extra[gameId] || REMIND_TZ_BY_ID[gameId] || null;
				for (const s of REMIND_SIDES) {
					// 派生一条 end / start（唯一的两处 key 拼法都在这里，主条目与兑换期共用）
					const pushEnd = (T, startTs, endTs, title, keySide, claim) => {
						if (!(T > nowTs)) return;
						const base = { gameId, gameName, side: s.side, title, startTs, endTs, kind: "end", T };
						out.push(claim
							? { ...base, sideLabel: REMIND_EVENT_CLAIM_LABEL, claim: true, key: gameId + "|" + keySide + "|end|" + T }
							: { ...base, sideLabel: s.label, key: gameId + "|" + keySide + "|end|" + T });
					};
					const pushStart = (T, startTs, endTs, title) => {
						if (!(T > nowTs)) return;
						out.push({ gameId, gameName, side: s.side, sideLabel: s.label, title, startTs, endTs, kind: "start", T, key: gameId + "|" + s.side + "|start|" + T });
					};
					// 记录级的兑换窗口（有就兜底：数组里万一没带 phase 也不丢第二个 deadline；
					// 同 T 的键会在末尾去重，所以不会与 phase 那条重复弹）
					const claimRaw = s.side === "event" ? String(game.eventClaimDates || "").trim() : "";
					const claimTitle = String(game.event || "").trim() || gameName;
					// `sameT` = 已经派生的那些 end 的时刻（主窗口 / 数组条目的 end）：
					// 兑换截止与它们相同时不另派生（"同一时刻不弹两条"的既有口径）。
					const pushClaimFromRecord = (sameT) => {
						if (!claimRaw) return;
						const w = remindWindowOf(claimRaw, nowTs, tz);
						if (!w) return;
						if (Array.isArray(sameT) && sameT.indexOf(w.endTs) >= 0) return;
						pushEnd(w.endTs, w.startTs, w.endTs, claimTitle, REMIND_EVENT_CLAIM_SIDE, true);
					};

					// ── ① 数组分支（P4）：每条目各派生一条 ─────────────────────────────
					const list = s.side === "gacha" ? game.gacha : game.events;
					const items = Array.isArray(list) ? list.filter((x) => x && typeof x === "object") : [];
					if (items.length) {
						const itemEnds = [];
						for (const item of items) {
							const startTs = numOf(item.startTs);
							const endTs = numOf(item.endTs);
							if (startTs == null || endTs == null) continue;   // 读不出窗口 ⇒ 不硬凑
							const title = String(item.title || item.show || "").trim() || gameName;
							itemEnds.push(endTs);
							pushEnd(endTs, startTs, endTs, title, s.side, false);
							pushStart(startTs, startTs, endTs, title);
							if (s.side !== "event") continue;
							const ph = item.phase && typeof item.phase === "object" ? item.phase : null;
							if (!ph || ph.kind !== "claim") continue;
							const cs = numOf(ph.startTs), ce = numOf(ph.endTs);
							if (cs == null || ce == null) continue;
							// T 相同（刷新时已进入兑换期，eventDates 本身就是兑换区间）⇒ 主条目已经代表
							// 这个时刻，不再加一条（避免同一时刻弹两条）——与旧实现的判据一致。
							if (ce === endTs) continue;
							pushEnd(ce, cs, ce, title, REMIND_EVENT_CLAIM_SIDE, true);
						}
						pushClaimFromRecord(itemEnds);
						continue;
					}

					// ── ② 记录字符串分支（老 lastData / 没切直出的来源）：行为逐字不变 ──────
					const raw = String(game[s.dateKey] || "").trim();
					if (!raw) continue;   // 与旧实现一致：这一侧连档期文本都没有 ⇒ 不派生（含兑换窗口）
					const win = remindWindowOf(raw, nowTs, tz);
					if (!win) continue;
					const title = String(game[s.titleKey] || "").trim() || gameName;
					pushEnd(win.endTs, win.startTs, win.endTs, title, s.side, false);
					pushStart(win.startTs, win.startTs, win.endTs, title);
					if (s.side === "event") pushClaimFromRecord([win.endTs]);
				}
			}
			// 按 key 去重（同一个 deadline 的多条只留第一条）：数组里多条同 T / phase 与记录级兜底同 T。
			const seen = new Set();
			return out.filter((it) => {
				if (seen.has(it.key)) return false;
				seen.add(it.key);
				return true;
			});
		}

		// 一轮判定。**纯函数**：同样的 (now, items, config, state) ⇒ 同样的返回值；入参一概不改。
		// 返回 { toNotify, stateNext }：
		//   toNotify = 这一轮该送达的（每条形如 { key, gameId, gameName, side, sideLabel, kind, title,
		//              claim（奖励领取截止标记，普通条目恒 false）,
		//              T, node, dueAt, nodesMarked, startTs, endTs }，按 T 升序 = 最紧迫的在前）
		//   stateNext = 下一轮该写回的状态（已过期的键已清掉、被折叠的节点已标已发）
		function remindTickOf(now, items, config, state) {
			const nowTs = Number(now);
			if (!Number.isFinite(nowTs)) throw new TypeError("remindTickOf: now 必须是有限毫秒时间戳");
			const cfg = remindConfigOf(config);
			const prev = remindStateOf(state);
			const next = {};
			const toNotify = [];
			// ① 先清状态：键里的 T 已过 ⇒ 那一期已经结束/已开始，记录不再需要。
			//    只按"键里的 T"判，不看条目是否还在本轮数据里 —— 数据源掉线不会误删未过期的记录。
			for (const [key, rec] of Object.entries(prev)) {
				const T = remindTimeOfKey(key);
				if (!Number.isFinite(T) || T <= nowTs) continue;
				next[key] = { fired: [...rec.fired] };
			}
			// ② 逐条判节点（同一个 key 只算一次；同一轮里不重复打扰）。
			const seen = new Set();
			for (const rawItem of Array.isArray(items) ? items : []) {
				if (!rawItem || typeof rawItem !== "object") continue;
				const key = remindKeyOf(rawItem);
				if (seen.has(key)) continue;
				seen.add(key);
				const kind = rawItem.kind === "start" ? "start" : "end";
				const T = Number(rawItem.T);
				// 规则⑤：T 已过（或脏数据）⇒ 整条作废，不发，也不留键。
				if (!Number.isFinite(T) || T <= nowTs) {
					delete next[key];
					continue;
				}
				const nodes = kind === "start" ? cfg.startNodes : cfg.endNodes;
				const firedPrev = new Set(next[key] ? next[key].fired : []);
				const due = [];
				for (const n of nodes) {
					if (firedPrev.has(n)) continue;
					if (nowTs >= T - n * REMIND_HOUR_MS) due.push(n);
				}
				if (!due.length) continue;
				// 规则④：n 最小的最紧急；同一条目其余到期节点一并标已发（不单独打扰）。
				due.sort((a, b) => a - b);
				next[key] = { fired: [...new Set([...firedPrev, ...due])].sort((a, b) => b - a) };
				toNotify.push({
					key,
					gameId: rawItem.gameId,
					gameName: rawItem.gameName || rawItem.gameId,
					side: rawItem.side,
					sideLabel: rawItem.sideLabel || rawItem.side,
					kind,
					title: rawItem.title || rawItem.gameName || rawItem.gameId,
					// 「奖励领取截止」标记（明日方舟那条额外派生条目）：只用于文案，判定/状态完全与普通条目一致。
					claim: rawItem.claim === true,
					T,
					node: due[0],
					dueAt: T - due[0] * REMIND_HOUR_MS,
					nodesMarked: [...due],
					startTs: rawItem.startTs,
					endTs: rawItem.endTs
				});
			}
			// ③ 排序：最早截止的排前面（同一时刻先发档位更紧急的那条）。
			toNotify.sort((a, b) => a.T - b.T || a.node - b.node || a.key.localeCompare(b.key));
			return { toNotify, stateNext: next };
		}

		// 按「展示中 ∧ 未取消」跑一轮 —— **送达侧的唯一入口**（宿主 runRemindRound 只调它，不自己过滤）。
		// 与 remindTickOf 只差两件事，两条的顺序都是刻意的：
		//   ① 过滤发生在**判定节点之前**：不生效提醒的条目根本不进 remindTickOf（不白算一遍节点）；
		//   ② 状态里**不留痕**：stateNext 中不生效提醒的键一律删掉（含上一轮遗留下来的）——
		//      否则用户后来把某条勾上（或重新打开展示）时，会被"已发过"的旧记录挡住 ⇒ 该响不响。
		// ⚠️ ② 不能靠 ① 顺带解决：remindTickOf 会把 state 里所有**未过期**的键原样带进下一轮
		//    （哪怕这一轮数据里根本没出现它，见它第 ① 步），所以必须再按 gameId 过滤一次状态。
		// 返回 { toNotify, stateNext, allowed, skipped }：
		//   skipped = 本轮**因为「没展示」或「手动取消了提醒」而跳过**的候选条目数
		//             （日志要报这个数，便于排查"为什么没提醒"）。
		// shownSettings = { hidden, shown }（配置里的那两个数组；见 remindEntryShownOf）。
		function remindAllowedTickOf(now, items, config, state, remindOffGames, shownSettings) {
			const list = Array.isArray(items) ? items : [];
			const allowed = [];
			let skipped = 0;
			for (const item of list) {
				if (!item || typeof item !== "object") continue;   // 脏条目交给 remindTickOf 自己忽略
				if (remindGameAllowed(item.gameId, remindOffGames, shownSettings)) allowed.push(item);
				else skipped += 1;
			}
			const ticked = remindTickOf(now, allowed, config, state);
			const stateNext = {};
			for (const [key, rec] of Object.entries(ticked.stateNext)) {
				const gameId = remindGameIdOfKey(key);
				if (gameId !== "" && remindGameAllowed(gameId, remindOffGames, shownSettings)) stateNext[key] = rec;
			}
			return { toNotify: ticked.toNotify, stateNext, allowed: allowed.length, skipped };
		}

		// ── 通知文案（纯函数：只吃 notify + now，产出 { title, lines }）────────────────
		// 时间一律按**本机时区**显示（玩家要回答的是"我这边几点"），与面板外显同口径。
		// 第三个参数 appName = 设置项 `notifyName` 清洗后的应用名（默认「二游日历」）：
		// 正文/标题里出现的应用名必须跟着它走（用户改了名字，通知里就该是新名字）。
		function remindPad2(n) {
			return (n < 10 ? "0" : "") + n;
		}
		function remindClockOf(ts) {
			const d = new Date(Number(ts));
			if (!Number.isFinite(d.getTime())) return "";
			return remindPad2(d.getMonth() + 1) + "-" + remindPad2(d.getDate()) + " " + remindPad2(d.getHours()) + ":" + remindPad2(d.getMinutes());
		}
		// 剩余时长：<1 小时说"分"、<1 天说"小时"、再往上"天 + 小时"（通知里空间够，不往下取整骗人）。
		function remindSpanText(ms) {
			const t = Number(ms);
			if (!Number.isFinite(t) || t <= 0) return "不到 1 分";
			const mins = Math.floor(t / 60000);
			if (mins < 60) return Math.max(1, mins) + " 分";
			const hours = Math.floor(mins / 60);
			if (hours < 24) return hours + " 小时";
			const days = Math.floor(hours / 24);
			const rest = hours % 24;
			return rest > 0 ? days + " 天 " + rest + " 小时" : days + " 天";
		}
		function remindNodeText(node) {
			const n = Number(node);
			if (!Number.isFinite(n) || n <= 0) return "";
			return n + " 小时";   // 统一按小时说：24 小时比"1 天"更不容易和"还剩 1 天"混淆
		}
		function remindToastOf(notify, now, appName) {
			const n = notify || {};
			// 兜底应用名：条目连 gameName / gameId 都没有时，标题里显示的就是应用名本身
			// （极罕见，但"某个来源解析出半条记录"在真机上出现过）。默认值保持「二游日历」。
			const fallbackName = typeof appName === "string" && appName.trim() !== "" ? appName.trim() : NOTIFY_NAME_DEFAULT;
			const gameName = String(n.gameName || n.gameId || fallbackName);
			const title = (n.kind === "start" ? "即将开始 · " : "即将结束 · ") + gameName;
			const head = String(n.sideLabel || "") + "「" + String(n.title || gameName) + "」";
			const span = remindSpanText(Number(n.T) - Number(now));
			const node = remindNodeText(n.node);
			const lines = [head];
			if (n.kind === "start") {
				lines.push(remindClockOf(n.startTs) + " 开始 → " + remindClockOf(n.endTs) + " 结束");
				lines.push("还有 " + span + "（" + (node ? node + "提醒" : "到点提醒") + "）");
			} else if (n.claim) {
				// 「奖励领取截止」（明日方舟的兑换期）：正文里点名它是**奖励领取**，而不是笼统的「活动结束」——
				// 两条通知都是「即将结束」标题，只看标题用户分不清哪个 deadline 到了。
				lines.push(remindClockOf(n.startTs) + " → " + remindClockOf(n.endTs) + " 奖励领取截止");
				lines.push("还剩 " + span + "（" + (node ? node + "提醒" : "到点提醒") + "）");
			} else {
				lines.push(remindClockOf(n.startTs) + " → " + remindClockOf(n.endTs) + " 结束");
				lines.push("还剩 " + span + "（" + (node ? node + "提醒" : "到点提醒") + "）");
			}
			return { title, lines };
		}

		// ── 测试通知的文案（纯函数：只吃 now + 发送者身份，产出 { title, lines }）──────────
		// 设置页「发送测试通知」按钮点一下 → 宿主 POST 路由 → 这里生成正文再交给同一个 toast 发送器。
		// 与真实提醒**完全隔离**：没有 notify 对象、不读也不改去重状态，只回答"通知到底能不能弹"。
		// identity 与宿主回传的字段同字面量："app" = 已启用「二游日历」/ 其它 = 回退 Windows PowerShell；
		// 正文里的发送者名字只由这一处决定，设置页不另拼一份。
		// appName = 设置项 `notifyName` 清洗后的应用名（默认「二游日历」）：启用身份时发送者就是它，
		// 回退 PowerShell 时**不跟着改**（那时候横幅顶部的应用名真的是 Windows PowerShell）。
		// 时间按**本机时区**精确到秒（用户点完立刻对表，不需要猜是哪一分钟）。
		// 第四个参数 = 回退发送者的**平台文案**（缺省仍是「Windows PowerShell」）：
		// macOS 上宿主发通知用的是系统通知（osascript），横幅顶部不是 PowerShell，
		// 再写「发送者：Windows PowerShell」就是谎话。宿主按自己的平台传进来，core 不认识平台。
		function remindTestToastOf(now, identity, appName, fallbackSender) {
			const app = typeof appName === "string" && appName.trim() !== "" ? appName.trim() : NOTIFY_NAME_DEFAULT;
			const fallback = typeof fallbackSender === "string" && fallbackSender.trim() !== "" ? fallbackSender.trim() : "Windows PowerShell";
			const sender = identity === "app" ? app : fallback;
			const d = new Date(Number(now));
			const clock = Number.isFinite(d.getTime())
				? d.getFullYear() + "-" + remindPad2(d.getMonth() + 1) + "-" + remindPad2(d.getDate())
					+ " " + remindPad2(d.getHours()) + ":" + remindPad2(d.getMinutes()) + ":" + remindPad2(d.getSeconds())
				: "";
			return {
				title: "二游日历 · 通知测试",
				lines: [
					"发送者：" + sender,
					"时间：" + clock,
					"看到这条通知 说明系统通知可用"
				]
			};
		}

		// ── 跨平台：宿主状态目录 / 系统通知通道（纯函数，宿主 src/index.js 直接复用）──────────────
		// 这一段是给**宿主半边**用的，但仍然必须放在本文件：宿主拿不到浏览器 bundle，它唯一能复用的
		// core 代码就是 lib/remind-core.mjs（build.mjs 从本文件原样拼出）。放这里的实际收益是
		// **可以离线单测**（三平台 × env 缺失 / 空串 / 相对路径），而不是只能靠人肉在 Windows 上跑一遍。
		//
		// 目录策略（对齐 DSH 官方支持范围：Windows + macOS 必须可用，Linux 尽量可用）：
		//   Windows  : %LOCALAPPDATA%\dsh-gacha-calendar
		//              缺失 / 空串 / 相对路径 ⇒ %USERPROFILE%\AppData\Local\dsh-gacha-calendar
		//   macOS    : ~/Library/Application Support/dsh-gacha-calendar
		//   Linux 等 : $XDG_DATA_HOME/dsh-gacha-calendar，没有就 ~/.local/share/dsh-gacha-calendar
		// 硬规则：**只接受绝对路径**的 env 值。相对路径（如 "AppData/Local"）当没有 ⇒ 退到 home，
		// 绝不拼出 "undefined/..." 或相对路径 —— 相对路径会落到进程 cwd（宿主 cwd 是 DSH 的安装目录，
		// 写进去等于写丢，而且用户永远找不到）。
		const HOST_STATE_DIR_NAME = "dsh-gacha-calendar";

		function hostPathTextOf(value) {
			return typeof value === "string" ? value.trim() : "";
		}
		/** 只认绝对路径：Windows 盘符（C:\ / C:/）或 UNC（\\server），POSIX 以 "/" 开头；其它一律当没有。 */
		function hostAbsolutePathOf(value, platform) {
			const text = hostPathTextOf(value);
			if (text === "") return "";
			if (platform === "win32") {
				return /^[A-Za-z]:[\\/]/.test(text) || /^\\\\[^\\]/.test(text) ? text : "";
			}
			return text.charAt(0) === "/" ? text : "";
		}
		/** 按平台分隔符拼路径：第一段原样保留（盘符 / UNC 前缀 / 根），其余去掉多余的首尾分隔符。 */
		function hostPathJoinOf(platform, parts) {
			const sep = platform === "win32" ? "\\" : "/";
			const out = [];
			(Array.isArray(parts) ? parts : []).forEach((part, index) => {
				let text = String(part === void 0 || part === null ? "" : part);
				if (index > 0) text = text.replace(/^[\\/]+/, "");
				text = text.replace(/[\\/]+$/, "");
				if (text !== "") out.push(text);
			});
			return out.join(sep);
		}
		/**
		 * 宿主状态目录（去重状态 host-state.json / 日志 remind.log / 身份缓存 identity.json 都落这里）。
		 * @param {object} env 环境变量快照（宿主直接传 process.env）
		 * @param {string} platform process.platform
		 * @param {string} homeDir os.homedir()
		 * @returns {string} 绝对路径；连 home 都拿不到时返回 ""（调用方必须显式兜底，不许拿空串拼路径）
		 */
		function hostStateDirOf(env, platform, homeDir) {
			const vars = env && typeof env === "object" ? env : {};
			const plat = typeof platform === "string" ? platform : "";
			const home = hostAbsolutePathOf(homeDir, plat);
			if (plat === "win32") {
				const localAppData = hostAbsolutePathOf(vars.LOCALAPPDATA, plat);
				if (localAppData) return hostPathJoinOf(plat, [localAppData, HOST_STATE_DIR_NAME]);
				const profile = hostAbsolutePathOf(vars.USERPROFILE, plat) || home;
				return profile ? hostPathJoinOf(plat, [profile, "AppData", "Local", HOST_STATE_DIR_NAME]) : "";
			}
			// 非 Windows **一律不读 LOCALAPPDATA**：macOS / Linux 上它即使有值也不是本地约定的那个目录。
			if (plat === "darwin") {
				return home ? hostPathJoinOf(plat, [home, "Library", "Application Support", HOST_STATE_DIR_NAME]) : "";
			}
			const xdgDataHome = hostAbsolutePathOf(vars.XDG_DATA_HOME, plat);
			if (xdgDataHome) return hostPathJoinOf(plat, [xdgDataHome, HOST_STATE_DIR_NAME]);
			return home ? hostPathJoinOf(plat, [home, ".local", "share", HOST_STATE_DIR_NAME]) : "";
		}

		// 系统通知通道（宿主「送达」的唯一分发依据）：
		//   Windows  → WinRT toast（内联 PowerShell 5.1 + AUMID；身份功能也只有这条链路上有意义）
		//   macOS    → osascript `display notification`（系统自带，零额外依赖）
		//   其它     → none：**明确降级**（不发送、记一条日志、状态按已发落盘，绝不每轮重试刷日志）
		const NOTIFY_CHANNEL_WINRT = "winrt-toast";
		const NOTIFY_CHANNEL_OSASCRIPT = "osascript";
		const NOTIFY_CHANNEL_NONE = "none";
		function notifyChannelOf(platform) {
			if (platform === "win32") return NOTIFY_CHANNEL_WINRT;
			if (platform === "darwin") return NOTIFY_CHANNEL_OSASCRIPT;
			return NOTIFY_CHANNEL_NONE;
		}

		/** AppleScript 双引号字符串字面量：只需转义 `\` 与 `"`；控制字符（换行 / 制表）压成空格。 */
		function notifyAppleScriptTextOf(value) {
			const text = String(value === void 0 || value === null ? "" : value).replace(/[\u0000-\u001f\u007f]+/g, " ");
			return '"' + text.replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
		}
		/**
		 * macOS 通知脚本（宿主用 `osascript -e <这段>` 直接执行，不落地文件）：
		 *   display notification "<标题｜正文…>" with title "<应用名>"
		 * `display notification` 没有多行正文（第二行起会被系统折叠），所以正文用 `｜` 串成一行；
		 * 应用名放 title（横幅顶部），与 Windows 那边 attribution 行的语义对齐。
		 */
		function remindAppleScriptOf(title, lines, appName) {
			const app = typeof appName === "string" && appName.trim() !== "" ? appName.trim() : NOTIFY_NAME_DEFAULT;
			const head = typeof title === "string" ? title.trim() : "";
			const parts = [head];
			for (const line of Array.isArray(lines) ? lines : []) {
				if (typeof line === "string" && line.trim() !== "") parts.push(line);
			}
			return "display notification " + notifyAppleScriptTextOf(parts.join("｜")) + " with title " + notifyAppleScriptTextOf(app);
		}
		//#endregion
// ── 出口：上面的代码与 lib/client.js / packages/core/core.mjs 里的是**同一份源码**
// （65-remind.js，由 build.mjs 原样拼出，一字未改）。宿主 src/index.js 只 import 这里。
export {
  REMIND_HOUR_MS,
  REMIND_DEFAULT_END_NODES,
  REMIND_DEFAULT_START_NODES,
  REMIND_TZ_BY_ID,
  REMIND_EVENT_CLAIM_SIDE,
  REMIND_EVENT_CLAIM_LABEL,
  REMIND_DEFAULT_HIDDEN_IDS,
  orderMergedWithDefaultsOf,
  remindSourceIdsOf,
  remindOnOf,
  remindIdentityOf,
  notifyShortcutPickOf,
  NOTIFY_IDENTITY_MAX_AGE_MS,
  notifyIdentityCacheOf,
  notifyIdentityFallbackOf,
  notifyNameOf,
  remindNodesOf,
  remindNodesToggleOf,
  remindConfigOf,
  remindEntryShownOf,
  remindGameAllowed,
  remindOffGamesOf,
  remindAllowedTickOf,
  remindKeyOf,
  remindStateOf,
  remindTestToastOf,
  remindWindowOf,
  remindItemsOf,
  remindTickOf,
  remindToastOf,
  HOST_STATE_DIR_NAME,
  hostStateDirOf,
  notifyChannelOf,
  notifyAppleScriptTextOf,
  remindAppleScriptOf,
  NOTIFY_CHANNEL_WINRT,
  NOTIFY_CHANNEL_OSASCRIPT,
  NOTIFY_CHANNEL_NONE
};
