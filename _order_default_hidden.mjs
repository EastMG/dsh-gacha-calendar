import { readFileSync, writeFileSync } from "node:fs";
let n = 0;
const edit = (p, fn) => { const s = readFileSync(p, "utf8"); const o = fn(s); if (o === s) throw new Error("未变更: " + p); writeFileSync(p, o, "utf8"); n++; console.log("  ✓ " + p); };

// ── 1) 60-helpers：applyOrder / orderIdsComplete 改为「新 id 按默认顺序就近插入」──
edit("src/client/60-helpers.js", (s) => {
  const oldApply = `		// 按设置中的排序（order: id 数组）重排；未设置时保持 SOURCES 顺序
		function applyOrder(sources, order) {
			if (!Array.isArray(order) || order.length === 0) return sources;
			const byId = new Map(sources.map((s) => [s.id, s]));
			const out = [];
			for (const id of order) if (byId.has(id)) out.push(byId.get(s.id));
			for (const s of sources) if (!out.includes(s)) out.push(s);
			return out;
		}

		// 把 order 补成"包含所有 id"的完整顺序（新条目按 allIds 顺序追加；与 applyOrder 的兜底同口径）。
		// 设置页长按拖动时用它把"可能缺新条目"的已存 order 补齐，再交给 orderMoveTo。
		function orderIdsComplete(order, allIds) {
			const out = Array.isArray(order) ? order.slice() : [];
			for (const id of allIds) if (!out.includes(id)) out.push(id);
			return out;
		}`;
  const newApply = `		// 把「用户已存顺序」与「默认顺序」合并成完整顺序：
		//   · 用户已存的 id 保持相对顺序；
		//   · 用户顺序里**没有**的新 id（升级后新接入的条目），按默认顺序**就近插入**——
		//     插到"默认顺序里排在它后面的第一个已落位条目"之前，而不是一律补到末尾。
		// 2026-12-03 用户问「蓝色星原怎么跑到后面去了」后定：新条目补到末尾会让用户在
		// "自己拖过的顺序"里看不到新游戏该在的位置（蓝色星原 2026-11-27 接入时就落在末尾）。
		function orderMergedWithDefaults(order, ids) {
			const idx = new Map(ids.map((id, i) => [id, i]));
			const placed = new Set();
			const out = [];
			for (const id of order) {
				if (!idx.has(id) || placed.has(id)) continue;
				out.push(id);
				placed.add(id);
			}
			for (let i = 0; i < ids.length; i++) {
				const id = ids[i];
				if (placed.has(id)) continue;
				// 默认顺序里"排在它后面"的已落位条目 ⇒ 插到它前面；没有就落到末尾
				let at = out.length;
				for (let k = 0; k < out.length; k++) {
					if (idx.get(out[k]) > i) { at = k; break; }
				}
				out.splice(at, 0, id);
				placed.add(id);
			}
			return out;
		}

		// 按设置中的排序（order: id 数组）重排；未设置时保持 SOURCES 顺序。
		// 已存 order 缺新条目时按默认顺序就近插入（见 orderMergedWithDefaults），不甩到末尾。
		function applyOrder(sources, order) {
			if (!Array.isArray(order) || order.length === 0) return sources;
			const byId = new Map(sources.map((s) => [s.id, s]));
			const ids = sources.map((s) => s.id);
			return orderMergedWithDefaults(order, ids).map((id) => byId.get(id)).filter(Boolean);
		}

		// 把 order 补成"包含所有 id"的完整顺序（新条目按默认顺序就近插入；与 applyOrder 同口径）。
		// 设置页长按拖动时用它把"可能缺新条目"的已存 order 补齐，再交给 orderMoveTo。
		function orderIdsComplete(order, allIds) {
			if (!Array.isArray(order) || order.length === 0) return allIds.slice();
			return orderMergedWithDefaults(order, allIds);
		}`;
  if (!s.includes(oldApply)) throw new Error("applyOrder 段未命中");
  return s.replace(oldApply, newApply);
});

// ── 2) 44-test-exports：导出 applyOrder ──
edit("src/client/44-test-exports.js", (s) => {
  const a = `			orderIdsComplete,
			orderMoveTo,`;
  const b = `			orderIdsComplete,
			orderMoveTo,
			applyOrder,`;
  if (!s.includes(a)) throw new Error("44-test-exports 锚点未命中");
  return s.replace(a, b);
});

// ── 3) hna / planet 默认不展示 ──
edit("src/client/30-game-hoyoverse.js", (s) => {
  let out = s;
  const hnaOld = `	// 星布谷地：卡池源 = 米游社**资讯**频道（gids=10&type=3，套装/家具的「限时上新」都发在这里）；
	// 设置页里的来源名沿用仓库既有措辞「米游社公告」——不发明新说法。
	registerSource({
		id: "planet",
		defaultHidden: false,`;
  const hnaNew = hnaOld.replace("defaultHidden: false,", "defaultHidden: true,");
  if (!out.includes(hnaOld)) throw new Error("planet 注册锚点未命中");
  out = out.replace(hnaOld, hnaNew);

  const hnaBlock = `	registerSource({
		id: "hna",
		defaultHidden: false,`;
  const hnaBlockNew = `	// 2026-12-03 用户定：崩坏：因缘精灵 / 星布谷地**默认不展示**（放在「未定事件簿」之后，
	// 靠设置页手动打开）；出厂隐藏与「至少一侧未配置」无关，属用户指定。
	registerSource({
		id: "hna",
		defaultHidden: true,`;
  if (!out.includes(hnaBlock)) throw new Error("hna 注册锚点未命中");
  out = out.replace(hnaBlock, hnaBlockNew);
  return out;
});

// ── 4) 65-remind 副本加 hna / planet ──
edit("src/client/65-remind.js", (s) => {
  const a = `		const REMIND_DEFAULT_HIDDEN_IDS = [
			"bnb",
			"browndust2",`;
  const b = `		const REMIND_DEFAULT_HIDDEN_IDS = [
			"bnb",
			"browndust2",
			"hna",
			"planet",`;
  if (!s.includes(a)) throw new Error("65-remind 锚点未命中");
  return s.replace(a, b);
});

console.log("共改 " + n + " 个文件");