import { readFileSync, writeFileSync } from "node:fs";
let n = 0;
const edit = (p, fn) => { const s = readFileSync(p, "utf8"); const o = fn(s); if (o === s) throw new Error("未变更: " + p); writeFileSync(p, o, "utf8"); n++; console.log("  ✓ " + p); };
const TAB = "\t";

// ── 1) 60-helpers：客户端恢复纯排序（不再现场合并） ──
edit("src/client/60-helpers.js", (s) => {
	const startMark = TAB + TAB + "// 把「用户已存顺序」与「默认顺序」合并成完整顺序：";
	const endMark = TAB + TAB + '// 排序数组的"拖到某条之前/之后"（设置页长按拖动的纯函数核心；不改入参）。';
	const start = s.indexOf(startMark);
	const end = s.indexOf(endMark, start);
	if (start < 0 || end < 0) throw new Error("60-helpers 合并段未命中");
	const block = [
		TAB + TAB + "// 按设置中的排序（order: id 数组）重排；未设置时保持 SOURCES 顺序。",
		TAB + TAB + "// 新条目**不在客户端现场合并**：宿主启动时 migrateOrderOnce 把已存 order 补齐一次",
		TAB + TAB + "// （贴默认前驱插入，见 65-remind.js 的 orderMergedWithDefaultsOf），这里只做纯排序。",
		TAB + TAB + "function applyOrder(sources, order) {",
		TAB + TAB + TAB + "if (!Array.isArray(order) || order.length === 0) return sources;",
		TAB + TAB + TAB + "const byId = new Map(sources.map((s) => [s.id, s]));",
		TAB + TAB + TAB + "const out = [];",
		TAB + TAB + TAB + "for (const id of order) if (byId.has(id)) out.push(byId.get(id));",
		TAB + TAB + TAB + "for (const s of sources) if (!out.includes(s)) out.push(s);",
		TAB + TAB + TAB + "return out;",
		TAB + TAB + "}",
		"",
		TAB + TAB + '// 把 order 补成"包含所有 id"的完整顺序（缺的新 id 补到末尾。只在拖动时做兜底；',
		TAB + TAB + "// 配置里的 order 由宿主 migrateOrderOnce 负责补齐）。",
		TAB + TAB + "function orderIdsComplete(order, allIds) {",
		TAB + TAB + TAB + "const out = Array.isArray(order) ? order.slice() : [];",
		TAB + TAB + TAB + "for (const id of allIds) if (!out.includes(id)) out.push(id);",
		TAB + TAB + TAB + "return out;",
		TAB + TAB + "}",
		"",
		""
	].join("\n");
	return s.slice(0, start) + block + s.slice(end);
});

// ── 2) 65-remind：新增宿主迁移用的合并纯函数（插在时区表之后） ──
edit("src/client/65-remind.js", (s) => {
	const anchor = TAB + TAB + "// 状态键 / 档期文本的两条形态（正则只在这里写一次）";
	const fn = [
		TAB + TAB + "// 「用户已存顺序」与「默认顺序」的合并（**只给宿主的一次性迁移用**，客户端渲染期不再合并）：",
		TAB + TAB + "//   已存 id 保持相对顺序；缺的新 id 贴「默认顺序里紧挨着它前面的那个已落位条目」插入",
		TAB + TAB + "//   （没有前驱 ⇒ 插到首个默认后继之前）；order 里的非内置 id（自定义条目）原样保留在原位。",
		TAB + TAB + "// 宿主 migrateOrderOnce 用它把已存 order 补齐后写回配置，之后客户端 applyOrder 只做纯排序。",
		TAB + TAB + "function orderMergedWithDefaultsOf(order, ids) {",
		TAB + TAB + TAB + "const idx = new Map(ids.map((id, i) => [id, i]));",
		TAB + TAB + TAB + "const out = Array.isArray(order) ? order.slice() : [];",
		TAB + TAB + TAB + "const placed = new Set(out.filter((id) => idx.has(id)));",
		TAB + TAB + TAB + "for (let i = 0; i < ids.length; i++) {",
		TAB + TAB + TAB + TAB + "const id = ids[i];",
		TAB + TAB + TAB + TAB + "if (placed.has(id)) continue;",
		TAB + TAB + TAB + TAB + "let pred = -1;",
		TAB + TAB + TAB + TAB + "for (const oid of out) {",
		TAB + TAB + TAB + TAB + TAB + "const oi = idx.get(oid);",
		TAB + TAB + TAB + TAB + TAB + "if (oi !== undefined && oi < i && oi > pred) pred = oi;",
		TAB + TAB + TAB + TAB + "}",
		TAB + TAB + TAB + TAB + "let at;",
		TAB + TAB + TAB + TAB + "if (pred >= 0) {",
		TAB + TAB + TAB + TAB + TAB + "at = out.indexOf(ids[pred]) + 1;",
		TAB + TAB + TAB + TAB + "} else {",
		TAB + TAB + TAB + TAB + TAB + "at = out.length;",
		TAB + TAB + TAB + TAB + TAB + "for (let k = 0; k < out.length; k++) {",
		TAB + TAB + TAB + TAB + TAB + TAB + "if (idx.get(out[k]) > i) { at = k; break; }",
		TAB + TAB + TAB + TAB + TAB + "}",
		TAB + TAB + TAB + TAB + "}",
		TAB + TAB + TAB + TAB + "out.splice(at, 0, id);",
		TAB + TAB + TAB + TAB + "placed.add(id);",
		TAB + TAB + TAB + "}",
		TAB + TAB + TAB + "return out;",
		TAB + TAB + "}",
		""
	].join("\n");
	if (!s.includes(anchor)) throw new Error("65-remind 插入锚点未命中");
	return s.replace(anchor, fn + anchor);
});

// ── 3) build.mjs：REMIND_EXPORTS 增加 orderMergedWithDefaultsOf ──
edit("build.mjs", (s) => {
	const a = '    "REMIND_DEFAULT_HIDDEN_IDS",';
	const b = '    "REMIND_DEFAULT_HIDDEN_IDS",\n    // 宿主 migrateOrderOnce 用它把「用户已存顺序」补齐（客户端渲染期不再现场合并）。\n    "orderMergedWithDefaultsOf",';
	if (!s.includes(a)) throw new Error("build.mjs 锚点未命中");
	return s.replace(a, b);
});

// ── 4) 44-test-exports：导出 orderMergedWithDefaultsOf ──
edit("src/client/44-test-exports.js", (s) => {
	const a = TAB + TAB + TAB + "applyOrder,";
	const b = a + "\n" + TAB + TAB + TAB + "orderMergedWithDefaultsOf,";
	if (!s.includes(a)) throw new Error("44-test-exports 锚点未命中");
	return s.replace(a, b);
});

// ── 5) src/index.js：import + migrateOrderOnce + 调用 ──
edit("src/index.js", (s) => {
	let out = s;
	const impA = TAB + "REMIND_TZ_BY_ID,";
	const impB = TAB + "REMIND_TZ_BY_ID,\n" + TAB + "orderMergedWithDefaultsOf,";
	if (!out.includes(impA)) throw new Error("index import 锚点未命中");
	out = out.replace(impA, impB);

	const fnAnchor = "/** Required services (host side). */";
	const mig = [
		"/**",
		" * 已存「游戏顺序」的一次性补齐（2026-12-03 用户：不要客户端现场合并）。",
		" *",
		" * 背景：用户拖过顺序后，升级接入的新条目不在 order 里；旧行为是**渲染时**把它们补到末尾",
		" * （蓝色星原 2026-11-27 接入后一直落在列表最后，用户 2026-12-03 问「怎么跑到后面去了」）。",
		" * 现在改成**宿主启动时写回一次**：缺的新 id 贴默认前驱插入，写进配置；之后客户端 applyOrder",
		" * 只做纯排序，不会再出现「终端现场合并」那种每次渲染临时拼出来的顺序。",
		" *",
		" * 幂等、无迁移标记：order 已完整（逐项相同）⇒ 直接返回，不写。失败只记日志，绝不影响插件加载。",
		" */",
		"async function migrateOrderOnce(ctx, config, settings) {",
		"\ttry {",
		"\t\tconst cfg = liveConfigOf(ctx, config);",
		"\t\tconst order = configValueOf(cfg, \"order\");",
		"\t\tif (!Array.isArray(order) || order.length === 0) return;",
		"\t\tconst ids = Object.keys(REMIND_TZ_BY_ID);",
		"\t\tconst merged = orderMergedWithDefaultsOf(order, ids);",
		"\t\tif (merged.length === order.length && merged.every((id, i) => id === order[i])) return;",
		"\t\tconst loader = ctx.root ? ctx.root.loader : void 0;",
		"\t\tif (loader && typeof loader.await === \"function\") {",
		"\t\t\ttry { await loader.await(); } catch { /* 等不到就按当前状态继续（写入自己还会校验） */ }",
		"\t\t}",
		"\t\tconst idList = configEntryIdCandidatesOf(ctx, settings);",
		"\t\tif (idList.length === 0 || !settings || typeof settings.update !== \"function\") {",
		"\t\t\tlogRemind(\"排序迁移：定位不到配置条目（id=\" + idList.join(\" / \") + \"），跳过\");",
		"\t\t\treturn;",
		"\t\t}",
		"\t\tconst ns = await settingsUpdateFirstOf(settings, idList, { order: merged });",
		"\t\tlogRemind(\"排序迁移：条目 \" + ns + \" 的 order 已补齐（新增 \" + (merged.length - order.length) + \" 个新条目）\");",
		"\t} catch (err) {",
		"\t\tlogRemind(\"排序迁移失败（不影响插件加载，下次启动重试）：\" + String((err && err.stack) || err));",
		"\t}",
		"}",
		"",
		"/** Required services (host side). */"
	].join("\n");
	if (!out.includes(fnAnchor)) throw new Error("index 函数插入锚点未命中");
	out = out.replace(fnAnchor, mig);

	const callAnchor = "\t\tvoid migrateRemindOnce(ctx, config, settingsCtx.settings);";
	const callNew = callAnchor + "\n\t\t// 已存「游戏顺序」的一次性补齐（见 migrateOrderOnce）。同样**不 await**。\n\t\tvoid migrateOrderOnce(ctx, config, settingsCtx.settings);";
	if (!out.includes(callAnchor)) throw new Error("index 调用锚点未命中");
	out = out.replace(callAnchor, callNew);
	return out;
});

console.log("共改 " + n + " 个文件");