// test/cases-filter.mjs —— 搜索与筛选（待办第 4 项）
//
// 需求原文（README_Dev.md 第 4 项）：
//   设置页来源列表加"搜游戏名" + 分组（国服/日服/国际服）+ 只看已启用；
//   面板内加按卡池/角色名搜索（现在的 28 个来源只能靠"展示"开关逐条关）。
//
// 本段只钉**能被机器判定**的部分：
//   ① 归一（searchNorm）：全半角（NFKC）/ 大小写 / 前后空白 / 连续空白；
//   ② 分词（searchTokens）：空格分隔、空查询 ⇒ 空数组（= 不过滤）；
//   ③ 命中（searchHit）：空查询 / 大小写 / 中英混合 / 全半角 / 前后空格 / 无匹配 / AND 语义；
//   ④ 设置页过滤（settingsGamesFilter）：搜游戏名 ∩ 只看已启用（**组合生效**）、不改入参；
//   ⑤ 面板过滤（panelEntryHit / panelGamesFilter）：游戏名·卡池名·角色名·活动名任一命中、
//      空查询原样返回（同一数组引用）；
//   ⑥ 接线（静态）：两个搜索框都真的绑了状态、空结果文案在、**搜索不落盘**；
//      轮播 memo 仍读**未过滤**的 games（过滤只影响显示）；
//      两个搜索框的放大镜（2026-11-01：底栏 + 设置页，**同一套** 16 viewBox / 1.5 / 12×12 规格；
//      设置页那颗 2026-11-01 真机修版改成「外壳 + 图标 + 无边框 input」并排，物理上不可能与文字重叠，
//      外壳仍是 128×20 ⇒ 行高与换行点逐像素不变）;
//   ⑦ 数据事实：`SOURCES` 里没有可靠的地区字段 ⇒ 本次**跳过分组**（加字段时要回来补这一条）。
//
// ⚠️ 「分组（国服/日服/国际服）」刻意**没做**：`registerSource` 的字段只有
//    id / name / tz / icon / url / source / eventUrl / eventSource / altSources / eventAltSources /
//    defaultHidden / parserVersion（+ 颜色由 SOURCE_COLORS 下发），**没有任何地区字段**；
//    `tz` 是**源站时区**不是地区（反例：ournotes-global 是国际服但 tz=Asia/Shanghai），
//    名字里也只有 11 条带「·国服/·日服/·国际服」后缀 ⇒ 按名字/时区硬推会把 17 条归错。
//    按任务书"数据里没有可靠的地区字段就不要硬造"⇒ 跳过，等有字段再补。

import { readFileSync } from "node:fs";
import path from "node:path";
import { check, section } from "./harness.mjs";
import { T, REPO, readStylesSource, readComponentsSource } from "./load.mjs";

const {
	searchNorm, searchTokens, searchHit,
	settingsGamesFilter, panelEntryHit, panelGamesFilter,
	focusInputOnShellMouseDown,
	SOURCES
} = T;

const readSrc = (rel) => readFileSync(path.join(REPO, rel), "utf8");
const stripLineComments = (s) => s.split("\n").map((l) => l.replace(/^\s*\/\/.*$/, "")).join("\n");

export default function runFilter() {
	section("搜索与筛选（设置页搜游戏名/只看已启用 + 面板按卡池·角色名过滤）");

	// ── ① 归一：全半角 / 大小写 / 空白 ─────────────────────────────────────────
	{
		check("searchNorm 存在（60-helpers.js 的纯函数）", typeof searchNorm === "function");
		check("全角字母/数字 → 半角（NFKC）：\"Ｆａｔｅ／Ｇｒａｎｄ\" ⇒ \"fate/grand\"",
			searchNorm("Ｆａｔｅ／Ｇｒａｎｄ") === "fate/grand", searchNorm("Ｆａｔｅ／Ｇｒａｎｄ"));
		check("大小写不敏感：\"BANG DREAM\" ⇒ \"bang dream\"",
			searchNorm("BANG DREAM") === "bang dream", searchNorm("BANG DREAM"));
		check("前后空白去掉（半角空格 / Tab / 全角空格 U+3000 一起算）",
			searchNorm("  \tBanG\u3000Dream  ") === "bang dream", JSON.stringify(searchNorm("  \tBanG\u3000Dream  ")));
		check("连续空白压成一个空格：\"a   b\" ⇒ \"a b\"", searchNorm("a   b") === "a b", searchNorm("a   b"));
		check("中文原样保留：\"蔚蓝档案·日服\" 不变",
			searchNorm("蔚蓝档案·日服") === "蔚蓝档案·日服", searchNorm("蔚蓝档案·日服"));
		check("全角括号 → 半角：\"桔梗（泳装）\" ⇒ \"桔梗(泳装)\"",
			searchNorm("桔梗（泳装）") === "桔梗(泳装)", searchNorm("桔梗（泳装）"));
		check("null / undefined / 数字都安全（空串，不抛）",
			searchNorm(null) === "" && searchNorm(void 0) === "" && searchNorm(123) === "123");
	}

	// ── ② 分词：空格分隔 + 空查询 ──────────────────────────────────────────────
	{
		check("空查询 / 纯空白 ⇒ []（= 不过滤）",
			searchTokens("").length === 0 && searchTokens("   ").length === 0 && searchTokens("\u3000\t").length === 0);
		check("多个关键词按空格切开（\"fgo 日服\" ⇒ 两个）",
			searchTokens("fgo 日服").join("|") === "fgo|日服", searchTokens("fgo 日服").join("|"));
		check("全半角/前后空格在分词前就归一（\"  ＦＧＯ   泳装 \" ⇒ fgo|泳装）",
			searchTokens("  ＦＧＯ   泳装 ").join("|") === "fgo|泳装", searchTokens("  ＦＧＯ   泳装 ").join("|"));
		check("null / undefined ⇒ []", searchTokens(null).length === 0 && searchTokens(void 0).length === 0);
	}

	// ── ③ 命中：任务书点名的六种情况 ───────────────────────────────────────────
	{
		check("空查询 ⇒ 命中（清空即恢复全部，调用方不必另写分支）",
			searchHit("原神", "") === true && searchHit("原神", "   ") === true);
		check("大小写不敏感：haystack=\"Fate/Grand Order\"，query=\"fate\"/\"FATE\" 都命中",
			searchHit("Fate/Grand Order", "fate") === true && searchHit("Fate/Grand Order", "FATE") === true);
		check("中英混合：haystack 数组 [\"蔚蓝档案\",\"Blue Archive\"]，query=\"档案 blue\" 命中",
			searchHit(["蔚蓝档案", "Blue Archive"], "档案 blue") === true);
		check("中英混合反向：query 全角 \"ＢＬＵＥ 档案\" 也命中（NFKC 两边都过）",
			searchHit(["蔚蓝档案", "Blue Archive"], "ＢＬＵＥ 档案") === true);
		check("全半角：haystack 全角 \"Ｆａｔｅ／Ｇｒａｎｄ Ｏｒｄｅｒ\"，query 半角 \"fate/grand order\" 命中",
			searchHit("Ｆａｔｅ／Ｇｒａｎｄ Ｏｒｄｅｒ", "fate/grand order") === true);
		check("前后空格：query=\"  fate  \" 命中",
			searchHit("Fate/Grand Order", "  fate  ") === true);
		check("无匹配 ⇒ false（\"原神\" 里没有 \"星穹\"）",
			searchHit("原神", "星穹") === false);
		check("AND 语义：两个词都得出现（\"fate 日服\" 在 \"Fate/Grand Order\" 上不命中）",
			searchHit("Fate/Grand Order", "fate 日服") === false
			&& searchHit("BanG Dream！OurNotes·日服", "dream 日服") === true);
		check("空 haystack：空查询命中、非空查询不命中（不抛）",
			searchHit("", "") === true && searchHit("", "x") === false
			&& searchHit(void 0, "") === true && searchHit(void 0, "x") === false);
		check("haystack 数组里的空值被忽略（null / \"\" 不参与拼接）",
			searchHit([null, "", "原神"], "原神") === true);
	}

	// ── ④ 设置页过滤：搜游戏名 ∩ 只看已启用（组合生效）────────────────────────
	{
		const entries = [
			{ id: "fgo", name: "Fate/Grand Order", shown: true },
			{ id: "bandori", name: "BanG Dream！少女乐团派对·国服", shown: true },
			{ id: "ba-jp", name: "蔚蓝档案·日服", shown: false },
			{ id: "ournotes-global", name: "BanG Dream！OurNotes·国际服", shown: false }
		];
		const ids = (arr) => arr.map((x) => x.id).join(",");

		check("空查询 + 不看已启用 ⇒ 全部行（顺序不变）",
			ids(settingsGamesFilter(entries, { query: "", onlyShown: false })) === "fgo,bandori,ba-jp,ournotes-global");
		check("搜游戏名：\"档案\" ⇒ 只剩蔚蓝档案",
			ids(settingsGamesFilter(entries, { query: "档案" })) === "ba-jp");
		check("搜游戏名不认 id（口径是**游戏名**）：\"ba-jp\" ⇒ 无匹配",
			ids(settingsGamesFilter(entries, { query: "ba-jp" })) === "");
		check("大小写 / 全半角：\"ｂａｎｇ dream\" ⇒ 两条 BanG Dream 都命中",
			ids(settingsGamesFilter(entries, { query: "ｂａｎｇ dream" })) === "bandori,ournotes-global");
		check("中英混输：\"ournotes 国际\" ⇒ 只命中 OurNotes 国际服",
			ids(settingsGamesFilter(entries, { query: "ournotes 国际" })) === "ournotes-global");
		check("前后空格：\"  档案  \" 照常命中",
			ids(settingsGamesFilter(entries, { query: "  档案  " })) === "ba-jp");
		check("无匹配 ⇒ 空数组（渲染层据此显示「没有匹配的游戏」）",
			settingsGamesFilter(entries, { query: "不存在的游戏" }).length === 0);
		// 只看已启用：判定由调用方给（设置页传草稿优先的 shownNow）
		const isShown = (g) => g.shown === true;
		check("只看已启用（不看搜索）⇒ 只留 isShown 为真的两条",
			ids(settingsGamesFilter(entries, { onlyShown: true, isShown })) === "fgo,bandori");
		check("**组合生效**：\"dream\" ∩ 只看已启用 ⇒ bandori（ournotes-global 被筛掉）",
			ids(settingsGamesFilter(entries, { query: "dream", onlyShown: true, isShown })) === "bandori");
		check("组合后无交集 ⇒ 空数组（\"档案\" ∩ 只看已启用）",
			settingsGamesFilter(entries, { query: "档案", onlyShown: true, isShown }).length === 0);
		check("不传 isShown 时只看已启用 = 全都算展示中（默认谓词，不抛）",
			ids(settingsGamesFilter(entries, { onlyShown: true })) === "fgo,bandori,ba-jp,ournotes-global");
		check("不改入参（条目数与内容都不动）",
			entries.length === 4 && entries[2].id === "ba-jp" && entries[0].name === "Fate/Grand Order");
		check("返回新数组（不是入参本身），避免调用方误改",
			settingsGamesFilter(entries, {}) !== entries);
		check("entries 非数组 ⇒ []（坏值不炸设置页）",
			settingsGamesFilter(null, { query: "x" }).length === 0 && settingsGamesFilter(void 0, {}).length === 0);
	}

	// ── ⑤ 面板过滤：游戏名 / 卡池名 / 角色名 / 活动名 ──────────────────────────
	{
		const games = [
			{ id: "genshin", name: "原神", banner: "「月草的赐福」祈愿", roles: "菈乌玛、卡芙卡", event: "版本活动·荣花与炎日之途" },
			{ id: "hsr", name: "崩坏：星穹铁道", banner: "「流萤」跃迁", roles: "流萤", event: "「云帆归心」活动" },
			{ id: "fate", name: "Fate/Grand Order", banner: "巡灵祝祭", roles: "Saber", event: "咕哒咕哒活动" }
		];
		const ids = (arr) => arr.map((x) => x.id).join(",");
		check("角色名命中：\"卡芙卡\" ⇒ 原神那一行",
			ids(panelGamesFilter(games, "卡芙卡")) === "genshin");
		check("卡池名命中：\"月草\" ⇒ 原神那一行",
			ids(panelGamesFilter(games, "月草")) === "genshin");
		check("活动名命中：\"云帆\" ⇒ 星铁那一行",
			ids(panelGamesFilter(games, "云帆")) === "hsr");
		check("游戏名命中：\"星穹\" ⇒ 星铁那一行",
			ids(panelGamesFilter(games, "星穹")) === "hsr");
		check("大小写 / 全半角（\"ｆａｔｅ\" ⇒ Fate/Grand Order）",
			ids(panelGamesFilter(games, "ｆａｔｅ")) === "fate");
		check("多关键词 AND（\"星铁 流萤\" 无此字面 ⇒ 空；\"星穹 流萤\" ⇒ 星铁）",
			panelGamesFilter(games, "星铁 流萤").length === 0
			&& ids(panelGamesFilter(games, "星穹 流萤")) === "hsr");
		check("空查询 ⇒ **原样返回同一个数组**（上层 useMemo 不失效）",
			panelGamesFilter(games, "") === games && panelGamesFilter(games, "   ") === games);
		check("无匹配 ⇒ []", panelGamesFilter(games, "查无此名").length === 0);
		check("不改入参", games.length === 3 && games[0].roles === "菈乌玛、卡芙卡");
		check("单条命中判定：panelEntryHit 对 null 条目返回 false（不抛）",
			panelEntryHit(null, "x") === false && panelEntryHit(void 0, "") === false);
		check("games 非数组 ⇒ []（坏值不炸面板）",
			panelGamesFilter(null, "x").length === 0 && panelGamesFilter(void 0, "").length === 0);
	}

	// ── ⑥ 接线（静态）：UI 真的接上纯函数；搜索不落盘；轮播仍读未过滤的 games ──
	{
		const comp = readComponentsSource();
		const css = readStylesSource();
		const codes = stripLineComments(comp);
		const cfg = readSrc(path.join("src", "client", "10-config.js"));
		const head = readSrc(path.join("src", "client", "engine-head.js"));

		// 设置页：搜索框 + 只看已启用
		check("设置页有搜索框（value: gameQuery + onChange 写回 gameQuery）",
			comp.includes("value: gameQuery") && comp.includes("onChange: (e) => setGameQuery(e.target.value)"));
		check("搜索框有可见提示「搜游戏名」（不是只有一个裸输入框）",
			comp.includes('placeholder: "搜游戏名"'));
		check("设置页有「已启用」复选框（原「只看已启用」）（受控 onlyShown）",
			comp.includes("checked: onlyShown") && comp.includes("onChange: (e) => setOnlyShown(e.target.checked)"));
		check("设置页过滤**走纯函数** settingsGamesFilter（长按拖动时喂 dragLiveOrdered 预览顺序；不在渲染层另写一套 includes）",
			/settingsGamesFilter\(dragLiveOrdered, \{/.test(comp)
			&& comp.includes("query: gameQuery")
			&& comp.includes("onlyShown,")
			&& comp.includes("isShown: (g) => shownNow(g)"));
		check("「展示中」用草稿优先的 shownNow 判定（勾/取消当拍筛选就对齐，不落后一次写入往返）",
			comp.includes("isShown: (g) => shownNow(g)"));
		check("空结果文案「没有匹配的游戏」在设置页里",
			comp.includes('children: "没有匹配的游戏"'));
		check("删自定义条目时顺手清引用；打开设置页自愈历史残留（pruneCustomRefsOf）",
			comp.includes("pruneCustomRefsOf({ ...s, customEntries: nextRaw })")
			&& comp.includes("const patch = pruneCustomRefsOf(s);"));
		check("已删上移/下移按钮与 move()（排序只靠长按拖动），表头「游戏」「操作」文字也删除",
			!comp.includes("const move = async (id, delta)")
			&& !comp.includes('title: "\\u4E0A\\u79FB"') && !comp.includes('title: "\\u4E0B\\u79FB"')
			&& !comp.includes('justifySelf: "center" }, children: "\\u6E38\\u620F"')
			&& !comp.includes('justifySelf: "center" }, children: "\\u64CD\\u4F5C"'));
		check("「游戏列表」标题原样保留（cases-star 的位置锚点）", comp.includes('children: "游戏列表"'));
		// 长按拖动排序（2026-11-16）：手柄 + pointer 长按判定 + 松手才落盘 + 样式
		check("长按拖动排序：行首 ⋮⋮ 手柄 + onPointerDown 挂在手柄上（不是 HTML5 draggable）",
			comp.includes("gacha-cal-drag-handle")
			&& comp.includes("onPointerDown: (e) => onHandlePointerDown(e, g.id)")
			&& !comp.includes("draggable:"));
		check("拖动排序：触摸长按 260ms 阈值 + 指针移动 >10px 取消（不妨碍滚动/点击）；鼠标按下即拖",
			comp.includes(", 260);")
			&& /Math\.abs\(e\.clientX - r\.startX\) \+ Math\.abs\(e\.clientY - r\.startY\) > 10/.test(comp)
			&& comp.includes('e.pointerType === "mouse"')
			&& comp.includes("beginDrag(id, rowEl"));
		check("长按拖动排序：拖动中只改 dragOrder 预览，松手（pointerup）才 setOrder 落盘",
			comp.includes("setDragOrder(next)") && /const onHandlePointerUp = async/.test(comp)
			&& /await setOrder\(next\);/.test(comp));
		check("长按拖动排序：目标行按 data-gacha-id 命中 + 上下半区决定插前/插后（orderMoveTo 纯函数）",
			comp.includes('"data-gacha-id": g.id') && comp.includes("orderMoveTo(base, r.id, overId, before)"));
		check("长按拖动样式在 styles 里（手柄 touch-action:none + 拖动中行 is-dragging）",
			css.includes(".gacha-cal-drag-handle") && css.includes(".gacha-cal-settings-row.is-dragging"));
		check("长按拖动用 **window 级 pointer 监听**（行重排会搬走 DOM 节点，手柄上的指针捕获会丢）",
			comp.includes('window.addEventListener("pointermove"')
			&& comp.includes('window.addEventListener("pointerup"')
			&& comp.includes("endDragSession")
			&& !comp.includes("setPointerCapture"));
		check("浮起跟随：拖动时 cloneNode 出固定层幽灵行、每帧只改 transform（不触发 React 渲染）",
			comp.includes("ghostCreate(rowEl, startX, startY)")
			&& comp.includes("ghost.style.transform = `translate3d(")
			&& comp.includes('classList.add("gacha-cal-drag-ghost")'));
		check("落位不弹回：松手先按新顺序渲染（settlingOrder），settings 快照追平后清理",
			comp.includes("setSettlingOrder(next)") && comp.includes("const previewOrder = dragOrder || settlingOrder")
			&& comp.includes("setSettlingOrder(null)"));
		check("落位动画：松手时幽灵动画落回占位行再移除（ghostDrop）+ FLIP 让其它行平滑让位",
			comp.includes("ghostDrop()") && comp.includes("captureRowTops()")
			&& comp.includes("translateY(${dy}px)") && comp.includes("transform .18s"));
		check("幽灵行不带行类、FLIP 也排除它（否则重排会清幽灵的 transform ⇒ 闪现左上角）",
			comp.includes('ghost.classList.remove("gacha-cal-settings-row", "is-dragging")')
			&& comp.includes(":not(.gacha-cal-drag-ghost)"));
		check("幽灵行只做纯平移 + 钳制在列表容器内（快速甩动不会飞出屏幕）",
			comp.includes("clampGhostTarget(pointerX - off.x, pointerY - off.y)")
			&& comp.includes("Math.max(left, Math.min(right, x))")
			&& !comp.includes("rotate(-0.35deg)"));
		check("幽灵行逐帧平滑跟随（0.55 插值，差 <0.4px 吸附）",
			comp.includes("cur.x += (tgt.x - cur.x) * 0.55") && comp.includes("Math.abs(tgt.x - cur.x) < 0.4"));
		check("幽灵行与占位行样式在 styles 里（固定层 + is-dragging 半透明虚线）",
			css.includes(".gacha-cal-drag-ghost") && css.includes(".gacha-cal-settings-row.is-dragging"));
		check("拖动自动滚动：指针停在容器边缘时每帧滚动并重新命中（长列表不用手动翻）",
			comp.includes("requestAnimationFrame(dragTick)") && comp.includes("scrollBy(0, -16)") && comp.includes("reorderAt(x, y)"));
		check("拖动期间 body 加 gacha-cal-dragging 类（禁选文字/抓取光标），松手或卸载时移除",
			comp.includes('document.body.classList.add("gacha-cal-dragging")')
			&& comp.includes('document.body.classList.remove("gacha-cal-dragging")')
			&& comp.includes("endDragSession(); ghostRemoveNow(); }"));

		// 面板：搜索框 + 清空
		check("面板底栏有搜索框（value: findQuery + onChange 写回 findQuery）",
			comp.includes("value: findQuery") && comp.includes("onChange: (e) => setFindQuery(e.target.value)"));
		check("面板搜索框在**已有工具行**里（.gacha-cal-sched-foot 内），不新起一行",
			/className: "gacha-cal-sched-foot", children: \[[\s\S]{0,600}?className: "gacha-cal-sched-find"/.test(comp));
		check("面板过滤**走纯函数** panelGamesFilter",
			comp.includes("useMemo)(() => panelGamesFilter(games, findQuery)"));
		check("面板搜索可清空恢复：× 按钮 / Esc 都写回空串",
			(comp.match(/setFindQuery\(""\)/g) || []).length >= 2
			&& comp.includes('"aria-label": "清空搜索"'));
		check("面板空结果说明「清空搜索可恢复全部」（不会被当成「游戏都没了」）",
			comp.includes("没有匹配的游戏 · 清空搜索可恢复全部"));
		check("面板搜索框样式类在 CSS 里（不是死代码）",
			css.includes(".gacha-cal-sched-find{") && css.includes(".gacha-cal-sched-find-x{"));

		// ── 搜索框前面的放大镜（2026-11-01 用户：「给搜索框前面加个图标」）─────────────────
		// 实现选的是**方案①**（position:relative 容器 + 绝对定位图标）：.gacha-cal-sched-find
		// 本来就是 position:relative，所以**连容器都不用新增**，图标绝对定位在输入框内左侧
		// ⇒ 不参与底栏 flex、底栏高度不变。方案②（flex 兄弟排成一体）要么额外包一层，要么
		// 让图标变成 flex item —— 两者都会挤掉输入框宽度或改底栏布局，所以不选。
		// 截出「find 容器开标签 → input 开标签」这段：图标只能出现在这里（= 输入框**前面**）。
		const iFind = comp.indexOf('className: "gacha-cal-sched-find"');
		const iFindInput = comp.indexOf('(0, react_jsx_runtime.jsx)("input", {', iFind);
		const findHead = iFind >= 0 && iFindInput > iFind ? comp.slice(iFind, iFindInput) : "";
		check("面板：能截出「find 容器 → input」这段（守卫自身没瞎）", findHead.length > 0);
		check("面板：搜索框前面有放大镜图标（在 .gacha-cal-sched-find 内、input **之前**）",
			/className: "gacha-cal-sched-find-ic"/.test(findHead));
		check("面板：搜索图标规格 = 16 viewBox / strokeWidth 1.5 / stroke 圆头圆角 / fill none",
			/width: "12", height: "12", viewBox: "0 0 16 16", fill: "none"/.test(findHead)
			&& /stroke: "currentColor", strokeWidth: "1\.5", strokeLinecap: "round", strokeLinejoin: "round"/.test(findHead));
		check("面板：搜索图标渲染 12×12（比刷新/齿轮的 14 小一档，装饰性量级）",
			/width: "12", height: "12"/.test(findHead) && !/width: "14"|width: "16"/.test(findHead));
		check("面板：搜索图标是**装饰**（aria-hidden + focusable=false，不重复朗读）",
			/"aria-hidden": "true"/.test(findHead) && /focusable: "false"/.test(findHead));
		check("面板：搜索图标绝对定位在输入框内左侧（不新增容器、不占底栏高度）",
			/\.gacha-cal-sched-find-ic\{[^}]*position:absolute[^}]*left:6px/.test(css)
			&& /\.gacha-cal-sched-find-ic\{[^}]*width:12px[^}]*height:12px/.test(css));
		check("面板：搜索图标用弱化色 var(--dsw-alias-label-tertiary, #9aa1ab)",
			/\.gacha-cal-sched-find-ic\{[^}]*color:var\(--dsw-alias-label-tertiary,#9aa1ab\)/.test(css));
		// 点图标能聚焦输入框：图标 pointer-events:none ⇒ 指针**穿过**图标落到下面的 input 上
		// （原生聚焦）。改成 onClick 聚焦的话这条要一起改成断言接线，别只删这一行。
		check("面板：点图标能聚焦输入框（图标 pointer-events:none，指针穿透到 input）",
			/\.gacha-cal-sched-find-ic\{[^}]*pointer-events:none/.test(css));
		// padding-left 必须把图标让过去：图标占 x∈[6,18]，文字从 1(border)+20=21 起 ⇒ 3px 间隙。
		check("面板：搜索框 padding-left = 20px（> 图标右沿 18px，文字不被图标压住）",
			/\.gacha-cal-sched-find input\{[^}]*padding:1px 18px 1px 20px/.test(css));
		// 加宽 8px 是为了不被 padding-left 吃掉占位文字的空间：
		// 「搜卡池/角色/活动」11px 字号实测 85.6px，134−2(边框)−20−18 = 94 ⇒ 余量 9.1px。
		check("面板：搜索框宽 134px（内容宽 94px > 占位文字 85.6px，占位文字不会被切）",
			/\.gacha-cal-sched-find input\{[^}]*width:134px/.test(css));

		// ── 设置页「游戏列表」搜索框的放大镜（2026-11-01 **真机修版**：图标与 input **并排**）──────────
		// 旧版（96f5db0）是「图标绝对定位 + input 的 padding-left:20px 把文字挤开」。真机上文字仍被放大镜压住，
		//   根因**不在宿主**：input 上挂了行内 `{ ...inputStyle, fontSize: 11 }`，而 inputStyle 自带
		//   padding:"2px 6px" ⇒ 行内优先级压过类规则里的 `padding:2px 6px 2px 20px`，文字实际从 6px 起，
		//   图标却占 x∈[6,18] ⇒ 必然叠住。行内样式宿主管不到 ⇒「靠 input 的 padding 避让」这条路本身就是错的。
		// 现在改成**并排**：外壳接边框/圆角/背景/128×20，图标与 input 都是外壳的 flex 子项 ⇒ 各占各的盒子，
		//   padding 只会在自己的盒子内挪字，**物理上不可能**再叠到图标底下（宿主给 input 加 padding 也一样）。
		// 真机式静态预览（宿主真实 frontend index/vendor CSS + 主题 token CSS + 本插件 CSS，Playwright/Chromium，
		//   DPR 4）实测：
		//     旧结构 图标右沿 120.67 / 文字起始 109.33 ⇒ gap = **−11.33px**（压住）；
		//     新结构 图标右沿 121.33 / 文字起始 124.33 ⇒ gap = **+3.00px**；
		//   外壳仍是 128×20（旧 input 同为 128×20）、左组高 21.33 与行高 22 / 420px 下 51.33 **两项完全相同**
		//   ⇒ 换行点与改动前一模一样。
		const iSetFind = comp.indexOf('className: "gacha-cal-set-find"');
		const iSetInput = comp.indexOf('className: "gacha-cal-set-find-in"', iSetFind);
		const iSetOnChange = comp.indexOf('onChange: (e) => setGameQuery(e.target.value)', iSetInput);
		const setHead = iSetFind >= 0 && iSetInput > iSetFind ? comp.slice(iSetFind, iSetInput) : "";
		const setInputAttrs = iSetInput >= 0 && iSetOnChange > iSetInput ? comp.slice(iSetInput, iSetOnChange) : "";
		check("设置页：能截出「外壳 → input」这段（守卫自身没瞎）", setHead.length > 0, `i=${iSetFind} end=${iSetInput}`);
		check("设置页：能截出 input 的属性块（守卫自身没瞎）", setInputAttrs.length > 0, `len=${setInputAttrs.length}`);
		// 结构：外壳是 <span>（并排容器，不再是"绝对定位的定位上下文"），挂 onMouseDown 把点击转成聚焦。
		check("设置页：外壳 = <span class=\"gacha-cal-set-find\"> + onMouseDown 焦点转交",
			/jsxs\)\("span", \{[^}]*className: "gacha-cal-set-find"[^}]*onMouseDown: focusInputOnShellMouseDown/.test(comp));
		check("设置页：外壳里是 svg + input 两个子元素（放大镜在 input **之前**）",
			/className: "gacha-cal-set-find-ic"/.test(setHead) && iSetInput > iSetFind
			&& /className: "gacha-cal-set-find-in"/.test(setInputAttrs));
		// input 上**不挂 style**：旧版就是被行内 inputStyle 的 padding 盖掉类规则（这也是真机 bug 的根因）。
		check("设置页：input 行内**完全不挂 style**（边框/内边距/字号全靠类规则）",
			!/\bstyle:/.test(setInputAttrs), setInputAttrs.replace(/\s+/g, " ").slice(0, 160));
		const setIcon = setHead.slice(Math.max(0, setHead.indexOf('className: "gacha-cal-set-find-ic"')));
		check("设置页：放大镜规格 = 12×12 / viewBox 0 0 16 16 / fill none / stroke currentColor + 1.5 圆头圆角",
			/width: "12", height: "12", viewBox: "0 0 16 16", fill: "none"/.test(setIcon)
			&& /stroke: "currentColor", strokeWidth: "1\.5", strokeLinecap: "round", strokeLinejoin: "round"/.test(setIcon));
		check("设置页：放大镜是**装饰**（aria-hidden + focusable=false，不重复朗读）",
			/"aria-hidden": "true"/.test(setIcon) && /focusable: "false"/.test(setIcon));
		// 「同一套」不是"看着差不多"：与底栏那颗**逐字比对** svg 属性串，只改一半当场红。
		const iconSpecOf = (t) => {
			const box = /width: "([^"]+)", height: "([^"]+)", viewBox: "([^"]+)", fill: "([^"]+)"/.exec(t);
			const pen = /stroke: "([^"]+)", strokeWidth: "([^"]+)", strokeLinecap: "([^"]+)", strokeLinejoin: "([^"]+)"/.exec(t);
			return box && pen
				? { width: box[1], height: box[2], viewBox: box[3], fill: box[4], stroke: pen[1], strokeWidth: pen[2], strokeLinecap: pen[3], strokeLinejoin: pen[4] }
				: null;
		};
		const pnlIcon = comp.slice(Math.max(0, comp.indexOf('className: "gacha-cal-sched-find-ic"')));
		const setSpec = iconSpecOf(setIcon), pnlSpec = iconSpecOf(pnlIcon);
		check("设置页：放大镜与底栏那颗**逐字相同**（viewBox / strokeWidth / 渲染尺寸 / stroke / 圆头圆角 / fill）",
			!!setSpec && !!pnlSpec && JSON.stringify(setSpec) === JSON.stringify(pnlSpec),
			`set=${JSON.stringify(setSpec)} panel=${JSON.stringify(pnlSpec)}`);
		check("设置页：放大镜的图形也照抄底栏那枚（circle 7,7 r4.5 + 斜柄 M10.4 10.4 13.5 13.5）",
			/cx: "7", cy: "7", r: "4\.5"/.test(setIcon) && /d: "M10\.4 10\.4 13\.5 13\.5"/.test(setIcon));
		// ── 外壳：接管旧 input 的外观与 128×20 约束 ─────────────────────────────────────────
		check("设置页：外壳是 flex 容器（display:flex + align-items:center ⇒ 图标与 input 并排、垂直居中）",
			/\.gacha-cal-set-find\{[^}]*display:flex[^}]*align-items:center/.test(css));
		check("设置页：外壳扛着原 input 的宽度约束（flex:0 1 128px + min-width:84px + box-sizing:border-box）",
			/\.gacha-cal-set-find\{[^}]*flex:0 1 128px/.test(css)
			&& /\.gacha-cal-set-find\{[^}]*min-width:84px/.test(css)
			&& /\.gacha-cal-set-find\{[^}]*box-sizing:border-box/.test(css));
		check("设置页：外壳高 20px（与旧 input 真机实测 20.00 同值，这一行不会变高）",
			/\.gacha-cal-set-find\{[^}]*height:20px/.test(css));
		check("设置页：外壳接管旧 input 的外观（边框 label-l2 / 圆角 6 / 背景 bg-base / 左内边距 6）",
			/\.gacha-cal-set-find\{[^}]*border:1px solid var\(--dsw-alias-border-l2/.test(css)
			&& /\.gacha-cal-set-find\{[^}]*border-radius:6px/.test(css)
			&& /\.gacha-cal-set-find\{[^}]*background:var\(--dsw-alias-bg-base/.test(css)
			&& /\.gacha-cal-set-find\{[^}]*padding-left:6px/.test(css));
		check("设置页：外壳获得焦点时有反馈（:focus-within 改边框色，用宿主 input 同款 state-business-primary）",
			/\.gacha-cal-set-find:focus-within\{[^}]*border-color:var\(--dsw-alias-state-business-primary/.test(css));
		check("设置页：焦点环跟随 --dsw-* 变量（--dsw-focus-ring-* 宿主没定义 ⇒ 2px 兜底，不给空值就失效）",
			/\.gacha-cal-set-find:focus-within\{[^}]*outline:var\(--dsw-focus-ring-width,2px\) solid var\(--dsw-focus-ring-color/.test(css));
		// ── 图标：在流里（不是绝对定位）⇒ 不参与重叠 ────────────────────────────────────────
		check("设置页：放大镜**在流里**（flex:none，不再是 position:absolute）",
			/\.gacha-cal-set-find-ic\{[^}]*flex:none/.test(css)
			&& !/\.gacha-cal-set-find-ic\{[^}]*position:absolute/.test(css));
		check("设置页：放大镜 12×12 + margin-right:3px（3px 就是旧版「图标右沿 18 → 文字 21」那个间隙）",
			/\.gacha-cal-set-find-ic\{[^}]*width:12px/.test(css)
			&& /\.gacha-cal-set-find-ic\{[^}]*height:12px/.test(css)
			&& /\.gacha-cal-set-find-ic\{[^}]*margin-right:3px/.test(css));
		check("设置页：放大镜用弱化色 var(--dsw-alias-label-tertiary,#9aa1ab)（与底栏同色）",
			/\.gacha-cal-set-find-ic\{[^}]*color:var\(--dsw-alias-label-tertiary,#9aa1ab\)/.test(css));
		check("设置页：点图标能聚焦输入框（图标 pointer-events:none，指针交给外壳 ⇒ 外壳 onMouseDown 转交）",
			/\.gacha-cal-set-find-ic\{[^}]*pointer-events:none/.test(css));
		check("设置页：图标上不再有 transform（旧的 translateY 垂直居中 hack 删除，flex 直接居中）",
			!/\.gacha-cal-set-find-ic\{[^}]*transform/.test(css));
		// ── input：只当"纯文字层"，不再承担任何布局 ────────────────────────────────────────
		check("设置页：input 是 flex 子项（flex:1 1 auto + min-width:0，文字层不会被挤成负宽）",
			/\.gacha-cal-set-find-in\{[^}]*flex:1 1 auto/.test(css)
			&& /\.gacha-cal-set-find-in\{[^}]*min-width:0/.test(css));
		check("设置页：input 无边框/无背景/padding:0（不再靠 input 的 padding 避让）",
			/\.gacha-cal-set-find-in\{[^}]*border:none/.test(css)
			&& /\.gacha-cal-set-find-in\{[^}]*background:transparent/.test(css)
			&& /\.gacha-cal-set-find-in\{[^}]*padding:0[;}]/.test(css));
		check("设置页：input 高度撑满外壳、字体族/字色跟随宿主（height:100% + font-family:inherit + color:inherit）",
			/\.gacha-cal-set-find-in\{[^}]*height:100%/.test(css)
			&& /\.gacha-cal-set-find-in\{[^}]*font-family:inherit/.test(css)
			&& /\.gacha-cal-set-find-in\{[^}]*color:inherit/.test(css));
		// 2026-11-01 真机反馈：上一版 `font:inherit` 在真机继承到 **13px**，占位文字「搜游戏名」
		// 被用户说"有点大、撑到边缘"（原话）。改成显式 11px（= 改动前那版的值，与设置页其它小控件
		// 如「只看已启用」一致）+ 显式 line-height:20px（与外壳外高同值，垂直居中自己兜住，不靠宿主
		// 继承的 normal 行高）。真机式静态预览实测（宿主真实 CSS + DPR 4 像素扫描）：
		//   13px：墨迹宽 50.25px / 内容区 105.67px ⇒ 余量 55.09px；
		//   11px：墨迹宽 42.50px / 内容区 105.67px ⇒ 余量 **62.84px**（要求 ≥20）。
		//   高度仍是 20.00（外壳固定），墨迹垂直中点 10.88 对 20px 中线 10.00（13px 时为 10.75，
		//   即字体本身让 CJK 墨迹偏下 <1px，与改前同量级，未裁切）。
		const setFindInRule = (() => {
			const m = /\.gacha-cal-set-find-in\{([^}]*)\}/.exec(css);
			return m ? m[1] : "";
		})();
		check("设置页：能截出 .gacha-cal-set-find-in 的声明块（守卫自身没瞎）", setFindInRule.length > 0);
		check("设置页：input 字号/行高**显式写死 11px / 20px**（不再靠 font:inherit 继承宿主的 13px）",
			/font-size:11px/.test(setFindInRule) && /line-height:20px/.test(setFindInRule));
		check("设置页：input 不再有 font 简写 `font:inherit`（它会把字号重新带成宿主的 13px）",
			!/(^|;)font:inherit/.test(setFindInRule) && !/font-size:1[23]px/.test(setFindInRule),
			setFindInRule);
		check("设置页：input 自己 :focus 不再画 outline（否则外壳里又多一个框）",
			/\.gacha-cal-set-find-in:focus\{[^}]*outline:none/.test(css));
		// ── 反向守卫：不许退回旧结构 / 旧避让 ──────────────────────────────────────────────
		check("设置页：不再有「图标 absolute + input padding-left:20px」那套旧组合",
			!/position:absolute/.test(css.slice(css.indexOf(".gacha-cal-set-find"), css.indexOf(".gacha-cal-set-find-in:focus")))
			&& !/padding:2px 6px 2px 20px/.test(css));
		check("设置页：不再有旧选择器 `.gacha-cal-set-find input{...}`（input 的新规则只认 -in 类）",
			!/\.gacha-cal-set-find input\{/.test(css));
		check("设置页：这一行没有「× 清空」按钮 ⇒ 与放大镜不冲突（清空走 Esc）",
			comp.includes('onKeyDown: (e) => { if (e.key === "Escape") setGameQuery(""); }')
			&& !/gacha-cal-set-find-x/.test(comp));
		// ── 行为：外壳 onMouseDown ⇒ 焦点转给内部 input ─────────────────────────────────────
		{
			let focused = 0, prevented = 0;
			const input = { focus: () => { focused++; } };
			const shell = { querySelector: (sel) => (sel === "input" ? input : null) };
			const evShellClick = { currentTarget: shell, target: shell, preventDefault: () => { prevented++; } };
			const evInputClick = { currentTarget: shell, target: input, preventDefault: () => { prevented++; } };
			const evNoInput = { currentTarget: { querySelector: () => null }, target: {}, preventDefault: () => {} };
			check("点外壳/图标 ⇒ 把焦点转给内部 input（preventDefault + focus 各一次）",
				focusInputOnShellMouseDown(evShellClick) === true && focused === 1 && prevented === 1);
			check("点在 input 自己身上**不抢**（不 preventDefault，光标定位不受影响）",
				focusInputOnShellMouseDown(evInputClick) === false && focused === 1 && prevented === 1);
			check("找不到 input / 事件残缺时安全返回 false（不抛）",
				focusInputOnShellMouseDown(evNoInput) === false
				&& focusInputOnShellMouseDown(null) === false
				&& focusInputOnShellMouseDown({}) === false);
		}

		// 只影响显示：轮播仍读**未过滤**的 games
		check("轮播 memo 仍读未过滤的 games（tickerItemsOf(games, now, tickerHours) 原样）",
			/\(tickerOn\s*\n\s*\? tickerItemsOf\(games, now, tickerHours\)\s*\n\s*: \[\]\)/.test(comp));
		check("轮播 memo 的依赖里没有搜索词 / 过滤后的表",
			!/tickerItemsOf\(shownGames/.test(comp)
			&& !/\[games, now, tickerOn, tickerHours[^\]]*findQuery/.test(comp));
		check("搜索状态不参与任何设置写入（没有 commit(\"gameQuery\") / commit(\"onlyShown\")）",
			!codes.includes('commit("gameQuery"') && !codes.includes('commit("onlyShown"'));
		check("搜索词 / 只看已启用**不落盘**：DEFAULT_SETTINGS 与 CONFIG_KEYS 里都没有这两个键",
			!/gameQuery|onlyShown|findQuery/.test(cfg) && !/gameQuery|onlyShown|findQuery/.test(head));
		check("过滤不碰 lastData（过滤函数体内没有 lastData / commit）",
			!/function settingsGamesFilter[\s\S]{0,800}?lastData/.test(comp)
			&& !/function panelGamesFilter[\s\S]{0,600}?lastData/.test(comp));

		// core 产物：纯函数进的是 core 段（60-helpers.js），不依赖宿主
		const core = readSrc(path.join("packages", "core", "core.mjs"));
		check("core 产物里也有这组纯函数（60-helpers.js 属 core 共用段）",
			core.includes("function settingsGamesFilter") && core.includes("function panelGamesFilter")
			&& core.includes("function searchNorm"));
	}

	// ── ⑦ 数据事实：没有可靠的地区字段 ⇒ 本次跳过分组 ─────────────────────────
	{
		const REGION_KEYS = ["region", "regionId", "area", "server", "serverRegion", "country"];
		const withRegion = SOURCES.filter((s) => REGION_KEYS.some((k) => s[k] != null && s[k] !== ""));
		check("能取到 SOURCES（守卫自身没瞎）", SOURCES.length >= 28, String(SOURCES.length));
		// 这条不是"永远不许加"的禁令，是**事实守卫**：哪天给条目补了地区字段，
		// 这里会红，提醒把「国服 / 日服 / 国际服」分组补上（本段开头的长注释写了为什么当时没做）。
		check("SOURCES 条目里没有 region/area/server 之类的地区字段（有 ⇒ 该补分组了）",
			withRegion.length === 0, withRegion.map((s) => s.id + ":" + JSON.stringify(s.region || s.area || s.server)).join(","));
		const hasSuffix = SOURCES.filter((s) => /·(国服|日服|国际服)$/.test(String(s.name || ""))).length;
		check("只有少数来源的名字带「·国服/·日服/·国际服」后缀（按名字硬推会漏掉大多数）",
			hasSuffix > 0 && hasSuffix < SOURCES.length, hasSuffix + "/" + SOURCES.length);
	}
	// ───────────────────── 长按拖动排序的纯函数（orderMoveTo / orderIdsComplete）─────────────────────
	section("设置页长按拖动：orderMoveTo / orderIdsComplete");
	{
		const { orderMoveTo, orderIdsComplete, applyOrder } = T;
		const base = ["a", "b", "c", "d", "e"];
		check("拖到目标之前：a 拖到 c 前 ⇒ b,a,c,d,e",
			JSON.stringify(orderMoveTo(base, "a", "c", true)) === JSON.stringify(["b", "a", "c", "d", "e"]),
			JSON.stringify(orderMoveTo(base, "a", "c", true)));
		check("拖到目标之后：a 拖到 c 后 ⇒ b,c,a,d,e",
			JSON.stringify(orderMoveTo(base, "a", "c", false)) === JSON.stringify(["b", "c", "a", "d", "e"]),
			JSON.stringify(orderMoveTo(base, "a", "c", false)));
		check("向下拖到末尾：a 拖到 e 后 ⇒ b,c,d,e,a",
			JSON.stringify(orderMoveTo(base, "a", "e", false)) === JSON.stringify(["b", "c", "d", "e", "a"]),
			JSON.stringify(orderMoveTo(base, "a", "e", false)));
		check("向上拖到开头：e 拖到 a 前 ⇒ e,a,b,c,d",
			JSON.stringify(orderMoveTo(base, "e", "a", true)) === JSON.stringify(["e", "a", "b", "c", "d"]),
			JSON.stringify(orderMoveTo(base, "e", "a", true)));
		check("自身/不存在：dragId === targetId ⇒ 原样副本（不就地改入参）",
			JSON.stringify(orderMoveTo(base, "c", "c", true)) === JSON.stringify(base)
			&& orderMoveTo(base, "c", "c", true) !== base,
			JSON.stringify(orderMoveTo(base, "c", "c", true)));
		check("不存在：dragId 或 targetId 不在数组里 ⇒ 原样返回（不硬塞）",
			JSON.stringify(orderMoveTo(base, "zz", "c", true)) === JSON.stringify(base)
			&& JSON.stringify(orderMoveTo(base, "a", "zz", true)) === JSON.stringify(base));
		check("orderIdsComplete：缺的新 id 按 allIds 顺序补到末尾（不覆盖已有顺序；拖动兜底用）",
			JSON.stringify(orderIdsComplete(["c", "a"], ["a", "b", "c", "d"])) === JSON.stringify(["c", "a", "b", "d"]),
			JSON.stringify(orderIdsComplete(["c", "a"], ["a", "b", "c", "d"])));
		check("orderIdsComplete：缺的 id 补到末尾（拖动兜底；顺序补齐由宿主迁移负责）",
			JSON.stringify(orderIdsComplete(["c"], ["a", "b", "c"])) === JSON.stringify(["c", "a", "b"]),
			JSON.stringify(orderIdsComplete(["c"], ["a", "b", "c"])));
		// applyOrder 与 orderIdsComplete 同一口径：已存顺序里缺的新条目按默认顺序就近插入，
		// 而不是甩到列表末尾（2026-12-03「蓝色星原怎么跑到后面去了」的修复点）。
		const mkSources = (ids) => ids.map((id) => ({ id }));
		check("applyOrder：缺的新条目按原顺序补到末尾（客户端不再现场合并；补齐由宿主 migrateOrderOnce 负责）",
			JSON.stringify(applyOrder(mkSources(["a", "b", "c", "d"]), ["c", "a"]).map((x) => x.id)) === JSON.stringify(["c", "a", "b", "d"]),
			JSON.stringify(applyOrder(mkSources(["a", "b", "c", "d"]), ["c", "a"]).map((x) => x.id)));
		check("applyOrder：未设置 / 空顺序 ⇒ 原样（保持 SOURCES 顺序）",
			JSON.stringify(applyOrder(mkSources(["a", "b"]), null).map((x) => x.id)) === JSON.stringify(["a", "b"])
			&& JSON.stringify(applyOrder(mkSources(["a", "b"]), []).map((x) => x.id)) === JSON.stringify(["a", "b"]));
		check("applyOrder：用户顺序完整 ⇒ 逐字保持（不因合并而改动）",
			JSON.stringify(applyOrder(mkSources(["a", "b", "c"]), ["c", "b", "a"]).map((x) => x.id)) === JSON.stringify(["c", "b", "a"]),
			JSON.stringify(applyOrder(mkSources(["a", "b", "c"]), ["c", "b", "a"]).map((x) => x.id)));
		check("applyOrder：order 里的未知 id 被忽略（不硬塞进渲染）",
			JSON.stringify(applyOrder(mkSources(["a", "b"]), ["zz", "b", "a"]).map((x) => x.id)) === JSON.stringify(["b", "a"]),
			JSON.stringify(applyOrder(mkSources(["a", "b"]), ["zz", "b", "a"]).map((x) => x.id)));
		check("orderIdsComplete：order 为空 ⇒ 等于 allIds（等价于未设置）",
			JSON.stringify(orderIdsComplete([], ["a", "b"])) === JSON.stringify(["a", "b"]));
	}

	// ───────────────────── 顺序补齐（宿主一次性迁移 orderMergedWithDefaultsOf）─────────────────────
	section("游戏顺序补齐：宿主 migrateOrderOnce 的一次性合并（客户端不再现场合并）");
	{
		const { orderMergedWithDefaultsOf: mergeOrder } = T;
		check("迁移纯函数存在（build.mjs 的 REMIND_EXPORTS 已导出，宿主 index.js 才 import 得到）",
			typeof mergeOrder === "function");
		check("remindSourceIdsOf() 与 SOURCES 的 id **顺序**逐项一致（宿主迁移靠它决定默认邻居，顺序错就会插错位置）",
			JSON.stringify(T.remindSourceIdsOf()) === JSON.stringify(T.SOURCES.map((x) => x.id)),
			"表长=" + (T.remindSourceIdsOf() || []).length + " 源长=" + T.SOURCES.length);
		// 已存 ["c","a"]、默认 ["a","b","c","d"]：b 贴默认前驱 a 之后，d 贴默认前驱 c 之后。
		check("迁移：缺的新 id 贴默认前驱插入（不再补到末尾）",
			JSON.stringify(mergeOrder(["c", "a"], ["a", "b", "c", "d"])) === JSON.stringify(["c", "d", "a", "b"]),
			JSON.stringify(mergeOrder(["c", "a"], ["a", "b", "c", "d"])));
		check("迁移：放在默认序开头的缺项插到最前",
			JSON.stringify(mergeOrder(["c"], ["a", "b", "c"])) === JSON.stringify(["a", "b", "c"]),
			JSON.stringify(mergeOrder(["c"], ["a", "b", "c"])));
		check("迁移：order 里的自定义条目 id 原样保留在原位（不丢、不乱序）",
			JSON.stringify(mergeOrder(["c", "custom-x", "a"], ["a", "b", "c"])) === JSON.stringify(["c", "custom-x", "a", "b"]),
			JSON.stringify(mergeOrder(["c", "custom-x", "a"], ["a", "b", "c"])));
		check("迁移：完整顺序逐项返回（幂等，宿主据此判断不写盘）",
			JSON.stringify(mergeOrder(["a", "b", "c"], ["a", "b", "c"])) === JSON.stringify(["a", "b", "c"]));
		// 宿主接线静态守卫：函数在、调用在（apply 里）、且 import 来自 remind-core
		const hostSrc = readFileSync(path.join(REPO, "src", "index.js"), "utf8");
		check("宿主：migrateOrderOnce 已定义且 apply 里被调用（不 await）",
			/async function migrateOrderOnce\(/.test(hostSrc)
			&& /void migrateOrderOnce\(ctx, config, settingsCtx\.settings\);/.test(hostSrc),
			"定义=" + /async function migrateOrderOnce\(/.test(hostSrc));
		check("宿主：合并纯函数从 ./remind-core.mjs 导入（同一份实现，不在宿主抄一份）",
			/\borderMergedWithDefaultsOf\b/.test(hostSrc) && /from "\.\/remind-core\.mjs"/.test(hostSrc));
	}

	// ───────────────────── 自定义条目删除后的残留清理（pruneCustomRefsOf）─────────────────────
	section("自定义条目删除：pruneCustomRefsOf 清掉死 id（只清 custom- 前缀）");
	{
		const { pruneCustomRefsOf } = T;
		const baseSettings = {
			customEntries: JSON.stringify([{ id: "custom-alive", name: "活的" }]),
			hidden: ["custom-alive", "custom-dead", "genshin"],
			shown: ["custom-dead", "hsr"],
			order: ["custom-dead", "genshin", "custom-alive"],
			removed: ["custom-dead"],
			remindOffGames: ["custom-dead", "zzz"],
			customUrls: JSON.stringify({ "custom-dead": "custom:http://x", genshin: "proxy:http://y" }),
			customEventUrls: JSON.stringify({ "custom-dead": "custom:http://e" }),
			gameColors: JSON.stringify({ "custom-dead": "#123456", genshin: "#abcdef" })
		};
		const patch = pruneCustomRefsOf(baseSettings);
		check("数组键：dead id 被清、活的 custom 与内置 id 不动",
			JSON.stringify(patch.hidden) === JSON.stringify(["custom-alive", "genshin"])
			&& JSON.stringify(patch.shown) === JSON.stringify(["hsr"])
			&& JSON.stringify(patch.order) === JSON.stringify(["genshin", "custom-alive"])
			&& JSON.stringify(patch.removed) === JSON.stringify([])
			&& JSON.stringify(patch.remindOffGames) === JSON.stringify(["zzz"]),
			JSON.stringify([patch.hidden, patch.shown, patch.order, patch.removed, patch.remindOffGames]));
		check("对象键：只删 dead 的 custom 键，返回 JSON 字符串（与设置里存储形态一致）",
			patch.customUrls === JSON.stringify({ genshin: "proxy:http://y" })
			&& patch.customEventUrls === JSON.stringify({})
			&& patch.gameColors === JSON.stringify({ genshin: "#abcdef" }),
			JSON.stringify([patch.customUrls, patch.customEventUrls, patch.gameColors]));
		check("没有残留 ⇒ 返回空对象（不会无脑写设置）",
			JSON.stringify(pruneCustomRefsOf({ ...baseSettings, hidden: [], shown: [], order: [], removed: [], remindOffGames: [], customUrls: "{}", customEventUrls: "{}", gameColors: "{}" })) === "{}");
		check("customEntries 解析失败 ⇒ 返回空对象（保守：解析不了就不清）",
			JSON.stringify(pruneCustomRefsOf({ customEntries: "not-json", hidden: ["custom-dead"] })) === "{}");
		check("只有 custom- 前缀才算残留：内置 id 即使在 hidden/removed 里也绝不清理",
			JSON.stringify(pruneCustomRefsOf({ customEntries: "[]", hidden: ["genshin"], removed: ["yyz"], order: [] })) === "{}");
	}
}
