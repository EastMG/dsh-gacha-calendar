		//#region DSH 环境适配（外壳专属，不进 core）
		// 把 DSH 的运行环境注入上一步定义的 core env：
		//   fetchRaw      → 浏览器原生 fetch（bwiki / PRTS 等 CORS 放行的源直接抓）
		//   fetchViaProxy → 宿主代理 /api/gacha-calendar-proxy（绕过 CORS 与 Referer 反爬）
		// 换到浏览器扩展 / 原生平台时，只需替换本文件的内容，core 一行都不用改。
		const DSH_PROXY_PREFIX = "/api/gacha-calendar-proxy";
		// 只读快照接口（宿主 src/index.js 的 snapshotHandler）：把 lastData 镜像一份，
		// 本机脚本 / 其它面板可以直接 GET 拿合并后的卡池与活动数据，不必解析 DSH 的设置库。
		const DSH_SNAPSHOT_API = "/api/gacha-calendar-snapshot.json";

		// 直连抓取：原样转发浏览器的 fetch（response 形态不变，调用点无需改）
		async function dshFetchRaw(url, opts) {
			return fetch(url, opts);
		}

		// 拼宿主代理请求 URL 的**唯一**位置（`dshFetchViaProxy` 与回归用例都走它）。
		//   · `noOrigin: true` ⇒ 追加 `&origin=0`：宿主 `src/index.js` 的 proxyHandler 读到它就
		//     **不发** `Origin` 头（真机依据 2026-11-18：闪耀暖暖 nikki4 卡池 `/api/` 带 Origin ⇒ 403、
		//     不带 ⇒ 200；同域首页带 Origin 也 200 ⇒ 只有卡池侧开这个开关，见 30-game-papergames.js）。
		//   · 参数拼在**代理 URL** 上（`?url=…&referer=…`），目标站地址一个字节都不改；`api` 每次
		//     从空前缀重新拼 ⇒ `origin=0` 天然不会出现第二次（幂等）。
		//   · 缺省 / `noOrigin` 为假 ⇒ 完全不追加，旧行为逐字不变。
		//   · `signal`（可选）原样放进 fetch init：条目预算到点（50-refresh.js 的 AbortController）取消时，
		//     渲染进程到宿主代理的请求立刻中止，不再在后台空跑到宿主 15s 超时；未传时不加 `signal` 键（老调用不变）。
		function dshProxyApiOf(proxyUrl, { referer, headers: extraHeaders, body, contentType, noOrigin, signal } = {}) {
			let api = DSH_PROXY_PREFIX + "?url=" + encodeURIComponent(proxyUrl) + "&referer=" + encodeURIComponent(referer || "");
			if (extraHeaders) api += "&headers=" + encodeURIComponent(JSON.stringify(extraHeaders));
			if (noOrigin) api += "&origin=0";
			const opts = { headers: { "Accept": "application/json" } };
			if (signal) opts.signal = signal;
			if (body !== void 0) {
				const ct = contentType || "application/json; charset=utf-8";
				api += "&contentType=" + encodeURIComponent(ct);
				opts.method = "POST";
				opts.headers["Content-Type"] = ct;
				opts.body = typeof body === "string" ? body : JSON.stringify(body);
			}
			return { api, opts };
		}

		// 经宿主代理抓取：GET/POST + referer + 可选额外请求头 → 返回目标站原始 body 字符串。
		// 宿主侧会做白名单校验（见 lib/index.js 的 PROXY_ALLOW_HOSTS），未列入白名单的主机一律拒绝。
		//
		// ⚠️ POST 时**必须把 Content-Type 也放进 query 的 `contentType`**：
		//    宿主 `src/index.js` 的 proxyHandler 只在 `body !== ""` 时设置请求头，且取的是
		//    `parsed.searchParams.get("contentType") || "application/json; charset=utf-8"`。
		//    表面上默认值就是 JSON，但**一旦 body 为空就不会进那个分支**，
		//    而赛马娘国际服（umamusume.com）对"无 Content-Type 的 POST"回 `{"response_code":200}`
		//    （实测：带 content-type → 170KB 正常；不带 → 21B 报错）。故这里显式带上，别依赖默认值。
		async function dshFetchViaProxy(proxyUrl, opts) {
			const { api, opts: init } = dshProxyApiOf(proxyUrl, opts);
			const res = await fetch(api, init);
			if (!res.ok) {
				// 宿主代理自己的 15s 超时（src/index.js：502 + {error:"timeout"}）单独归类成 proxy-timeout：
				// ① normErr 显示「超时」；② 可被 50-refresh.js 的 retryClassOf 认成瞬时类；
				// ③ imas 据此不串行补抓上一月页。其它非 2xx / 非 JSON 维持 proxy-http-<status>（老口径不变）。
				let errText = "";
				try {
					const ej = await res.json();
					if (ej && typeof ej.error === "string") errText = ej.error;
				} catch { /* 非 JSON / 响应体已坏：只按 HTTP 状态码归类 */ }
				if (res.status === 502 && errText === "timeout") throw new Error("proxy-timeout");
				throw new Error("proxy-http-" + res.status);
			}
			const j = await res.json();
			if (!j || j.status !== 200 || typeof j.body !== "string") throw new Error("proxy-bad:" + (j?.error || j?.status));
			return j.body;
		}

		// 默认注入一次（供直接调用 core 内部函数的场景，如回归脚本）；正式路径由 createDshEngine 注入
		const DSH_TRANSPORT = { fetchRaw: dshFetchRaw, fetchViaProxy: dshFetchViaProxy };
		setCoreEnv({ transport: DSH_TRANSPORT });

		// 把刚写入的 lastData 同步给宿主内存快照（失败静默：它只是给本机脚本的便利镜像，
		// 真正的数据权威仍是设置库里的 lastData；数据不是合法 JSON 时也不同步）。
		function publishSnapshot(value) {
			try {
				const data = JSON.parse(value);
				if (!data || typeof data !== "object") return;
				void fetch(DSH_SNAPSHOT_API, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					body: JSON.stringify({ at: Date.now(), data })
					// 注意：这里**不能**用 keepalive —— keepalive 的请求体上限是 64KB，
					// 而 lastData 约 200KB，用了它浏览器会直接拒绝、且失败被静默吞掉（等于功能不生效）。
				}).catch(() => {});
			} catch {
				/* 数据本身不合法：不同步 */
			}
		}

		// 解析本插件的设置条目 id：从 configForms 的 describe 镜像里读**宿主真正 serve 的** namespace 列表，
		// 在候选里挑第一个匹配。为什么不能直接写死：0.1.7 按条目 id 寻址，而条目 id、包名、插件名
		// 三者未必同名；写死一旦对不上，表现就是"表单永远 unavailable、所有写入被拒、
		// 面板只显示 schema 默认值"——症状和"数据被清空"极像，其实只是地址找错了。
		// 拿不到镜像时回退到第一个候选，保持原行为、不更坏。
		function listServedNamespaces(configForms) {
			try {
				const mirror = configForms && typeof configForms.describe === "function" ? configForms.describe() : null;
				const view = mirror && typeof mirror.getSnapshot === "function" ? mirror.getSnapshot().view : null;
				const rows = view && Array.isArray(view.namespaces) ? view.namespaces : [];
				return rows.map((r) => r && r.ns).filter((ns) => typeof ns === "string");
			} catch (e) {
				return [];
			}
		}
		function resolveSettingsEntryId(configForms, candidates) {
			const served = listServedNamespaces(configForms);
			for (const id of candidates) if (served.indexOf(id) >= 0) return id;
			return candidates[0];
		}

		// DSH 的存储适配：插件配置表单（profile 条目 id）→ engine 的 storage 接口。
		// engine 只认 get(key)/set(key, value)，键名沿用既有设置键，所以设置页与历史缓存都不用迁移。
		//
		// DSH 0.1.7 起这个表单由 `configForms` 服务给出（旧名 `settingsScope`，已改名），
		// 快照形态也从「恒有 value」变成带状态机的 `{ status, value, base, user, revision, writable, mode }`：
		// 只有 status === "ready" 时 value 才可信（其余是 loading / unavailable）。
		// 取不到值一律回 undefined —— engine 会把 undefined 回落成 DEFAULT_SETTINGS，
		// 绝不能回落成 {} 之外的东西，否则"读不到"会被当成"读到了空配置"。
		function dshStorage(scope) {
			return {
				async get(key) {
					const snap = scope.getSnapshot();
					if (!snap || snap.status !== "ready") return undefined;
					const value = snap.value;
					if (!value || typeof value !== "object") return undefined;
					return value[key];
				},
				async set(key, value) {
					// set 返回"宿主是否接受本次写入"；engine 不消费该布尔值，
					// 但失败时抛错比静默丢数据好（静默会把"没存上"伪装成"已存"）。
					const accepted = await scope.set(key, value);
					if (accepted === false) throw new Error("settings-write-rejected:" + key);
					// lastData 是唯一的"已合并数据"落点：写完顺手镜像给本机脚本读（不阻塞、失败不报错）。
					if (key === "lastData") publishSnapshot(value);
				}
			};
		}

		// 组装 DSH 侧的 core 引擎（面板只通过它拿 Result JSON，不再自己抓取/合并）
		function createDshEngine(scope) {
			return createEngine({
				transport: DSH_TRANSPORT,
				storage: dshStorage(scope),
				now: () => Date.now()
			});
		}
		//#endregion
