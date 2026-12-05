// 日历公告：只读取官方 TapTap 公开网页；全文与宿主核验的图片文字走同一日期解析器。
// 不把列表的 200 字摘要当全文，不访问 webapi，不推算“维护后”的实际开服时刻。

function announcementOfficial(m, appId) {
	return !!m && m.is_official === true && String(m.group && m.group.app_id) === String(appId);
}

function announcementPosts(html, appId) {
	const box = ns_taptap_topicListOf(ns_taptap_topicDataOf(html));
	if (!box) throw new Error("taptap-topic:no-post");
	const posts = box.list.map(x => x && x.moment).filter(m => announcementOfficial(m, appId) && m.topic && /^\d+$/.test(String(m.id_str)));
	if (box.list.length && !posts.length) throw new Error("taptap-list:official-mismatch");
	return posts;
}

function announcementDetail(html, id, appId) {
	const data = ns_taptap_topicDataOf(html), seen = new Set();
	let moment = null;
	function walk(v, depth) {
		if (!v || typeof v !== "object" || depth > 8 || seen.has(v)) return;
		seen.add(v);
		if (v.topic && String(v.id_str) === String(id)) moment = v;
		for (const k of Object.keys(v)) walk(v[k], depth + 1);
	}
	walk(data, 0);
	if (!announcementOfficial(moment, appId)) throw new Error("taptap-detail:official-mismatch");
	// 只切主帖的富文本容器，评论、推荐与侧栏不进入正文。
	const body = hlrDivOf(html, 'class="tap-rich-content__wrapper moment-detail__module-space"');
	if (!body) throw new Error("taptap-detail:no-body");
	const lines = [];
	for (const m of body.matchAll(/<div\b[^>]*class="[^"]*\btap-rich-content__row-paragraph\b[^"]*"[^>]*>([\s\S]*?)<\/div>/g)) {
		const line = decodeEntities(m[1].replace(/<br\s*\/?\s*>/gi, "\n").replace(/<[^>]*>/g, "")).trim();
		if (line) lines.push(line);
	}
	const images = (moment.topic.images || []).map(x => ({url: x.original_url || x.url, width: Number(x.width), height: Number(x.height)}))
		.filter(x => /^https:\/\/[^/]+\.tapimg\.com\//.test(x.url || ""));
	return {title: decodeEntities(moment.topic.title || ""), text: lines.join("\n"), images,
		publishTime: Number(moment.publish_time || moment.created_time) * 1000,
		url: NS_TAPTAP_TOPIC_MOMENT_URL + id};
}

// 完整日期或省略年份的月日；钟点必须明确，只有起点允许“更新后”。
function announcementWindows(line, publishedAt, tz) {
	const hint = sourceWallParts(publishedAt, tz);
	if (!hint || !Number.isFinite(hint.y)) return [];
	const point = '(?:(20\\d{2})年\\s*)?(\\d{1,2})月\\s*(\\d{1,2})日\\s*(?:(\\d{1,2})[:：](\\d{2})|((?:版本)?(?:更新|维护|开服)后))';
	const re = new RegExp(point + '\\s*[-—–~～至]\\s*' + point, 'g');
	const rows = [];
	for (const m of String(line).matchAll(re)) {
		let sy = Number(m[1]) || hint.y, sm = Number(m[2]), sd = Number(m[3]);
		if (!m[1] && sm < hint.mo - 6) sy++;
		if (!m[1] && sm > hint.mo + 6) sy--;
		const em = Number(m[8]), ed = Number(m[9]);
		const ey = Number(m[7]) || sy + (em < sm ? 1 : 0);
		function instant(y, mo, d, h, mi) {
			if (mo < 1 || mo > 12 || d < 1 || h == null || Number(h) > 23 || Number(mi) > 59) return null;
			const date = new Date(Date.UTC(y, mo - 1, d));
			if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
			return sourceInstant(y, mo, d, Number(h), Number(mi), tz);
		}
		const startTs = m[6] ? null : instant(sy, sm, sd, m[4], m[5]);
		const endTs = instant(ey, em, ed, m[10], m[11]);
		if (instant(sy, sm, sd, 0, 0) == null) continue;
		if (endTs == null || (!m[6] && startTs == null) || (startTs != null && startTs >= endTs)) continue;
		rows.push({startTs, endTs, raw: m[0]});
	}
	return rows;
}

function announcementName(text) {
	const quoted = [...String(text).matchAll(/「([^」]{2,60})」|【([^】]{2,60})】|\[([^\]]{2,60})\]/g)].map(m => m[1] || m[2] || m[3]);
	return quoted.find(x => !/^(?:预告|公告|更新公告|学院公告|活动时间|活动说明|活动内容|客服反馈|官方网站|官方微博|官方微信公众号)$/.test(x)) || "";
}

// 只采用公告明示的版本归属；普通维护公告单独归组，不按日期猜属于哪一版本。
function announcementGroup(post) {
	const title = String(post.title || "").trim(), text = title + "\n" + String(post.text || "");
	const numbered = text.match(/(\d+\.\d+(?:\.\d+)?\s*[「【][^」】\n]{1,45}[」】])\s*版本/);
	const named = text.match(/([「【][^」】\n]{2,45}[」】])\s*版本(?:主题)?活动/);
	const prefixed = text.match(/版本\s*([「【][^」】\n]{2,45}[」】])/);
	const name = numbered ? numbered[1] : named ? named[1] : prefixed ? prefixed[1] : "";
	if (name) return {key: "version:" + name.replace(/\s/g, ""), title: name, kind: "version", url: post.url};
	if (/更新公告|维护公告|学院公告|活动汇总|活动一览|版本.*(?:内容|一览)/.test(title)) return {key: post.url, title, kind: "announcement", url: post.url};
	return null;
}

function announcementIsOffer(title) {
	return /礼包|直购|特惠|售卖|充值返利|补给上架|^offer$/.test(String(title || ""));
}

function announcementRows(post, tz) {
	const rows = [], lines = String(post.text || "").split(/\r?\n/).map(x => x.trim()).filter(Boolean);
	const group = announcementGroup(post);
	let name = announcementName(post.title), kind = "event", parent = null, blocked = false;
	const season = String(post.title).match(/」(上半赛季|下半赛季)/);
	if (name && season) name += season[1];
	if (/更新公告|学院公告|停服维护/.test(post.title)) name = "";
	for (let index = 0; index < lines.length; index++) {
		const line = lines[index];
		// 公告末尾的关注抽奖、兑换码、预热视频日期不能成为游戏排期。
		if (/抽奖|评论本帖|兑换码|礼包码|影像坐标|客服反馈|官方网站|官方微博|官方微信公众号/.test(line)) blocked = true;
		const heading = line.match(/^[⭐★◆✦\s]*【([^】]+)】\s*$/);
		const quotedName = announcementName(line);
		const namedActivity = quotedName && (/(?:主题活动|限时活动|活动开启|联动追踪|限时契约|限时寻访|限时画廊|限时开放|全新活动)/.test(line) || (/^[❖◆★⭐\s]*[「【\[]/.test(line) && /周期挑战|常驻风格轮替|上新/.test(line))) && !/抽奖|关注|评论/.test(line);
		if (heading || namedActivity) {
			name = heading ? heading[1] : quotedName;
			kind = announcementIsOffer(name) ? "offer" : /追踪|契约|寻访|画廊/.test(line) && !/特别福利/.test(line) ? "gacha" : "event";
			parent = null;
			blocked = /更新时间|系统修复|系统更新|更新须知|优化调整|维护补偿/.test(name);
		}
		if (blocked || !name) continue;
		if (/购买本组付费奖励|优惠组礼限时上架/.test(line)) {
			kind = "offer";
			for (const item of rows) if (item.name === name) item.kind = "offer";
		}
		if (/^\[[^\]]+\]$/.test(line)) name = line.slice(1, -1);
		// 同段明确写明画廊/卡池的窗口属于卡池，不污染活动订阅。
		if (/画廊.*卡池|卡池复刻|绘卷画廊/.test(line) && announcementWindows(line, post.publishTime, tz).length) kind = "gacha";
		if (parent && /获取概率提升/.test(line)) {
			for (const m of line.matchAll(/(?:在|画廊)\[([^\]]+)\]/g)) {
				rows.push({...parent, name: m[1], kind: "gacha", phase: undefined});
			}
		}
		const windows = announcementWindows(line, post.publishTime, tz);
		for (const window of windows) {
			const claim = /兑换时间|商店(?:开启|开放|关闭|兑换)?时间|奖励领取时间/.test(line);
			if (claim && parent) {
				parent.phase = {kind: "claim", ...window, show: parent.name + " 兑换截止"};
				continue;
			}
			if (claim) continue; // 没有对应活动，不能把兑换期冒充玩法期。
			const challenge = /挑战.*(?:时间|开放)/.test(line);
			const segment = (line.match(/^(第[一二三四五六七八九十\d]+部分)[:：]/) || [])[1] || "";
			// 一行同时列出两个追踪池时，每个池保持独立身份。
			const names = kind === "gacha" && /及/.test(lines[Math.max(0, index-1)] || "")
				? [...lines[index-1].matchAll(/「([^」]+)」/g)].map(m => m[1]) : [name];
			for (const title of names.length ? names : [name]) {
				const item = {name: title + (challenge ? " 挑战" : segment ? " " + segment : ""), kind, ...window, url: post.url, ...(group ? {group} : {})};
				rows.push(item);
				if (!challenge && !segment) parent = item;
			}
		}
	}
	return rows;
}

function announcementPayload(rows, id, tz, at) {
	const out = {};
	for (const [kind, key, main, dates] of [["gacha", "gacha", "banner", "bannerDates"], ["event", "events", "event", "eventDates"]]) {
		const side = rows.filter(x => x.kind === kind || (kind === "event" && x.kind === "offer")).map(x => x.kind === "offer" ? {...x, category: "offer"} : x);
		const kept = coreEnv.calendar ? side : side.filter(x => coversNow(x, at));
		out[key] = calendarItemsOf(kept, id, kind, tz, at);
		const first = side.find(x => x.category !== "offer" && coversNow(x, at));
		if (first) {
			out[main] = first.name;
			out[dates] = fmtWindow(first.startTs, first.endTs, tz);
			out[dates + "Raw"] = first.raw;
		}
	}
	return out;
}

async function fetchAnnouncementCalendar(url, signal, tz, id, appId) {
	const posts = new Map(), rows = [], transport = requireTransport();
	const report = issue => { if (typeof transport.reportDiagnostic === "function") transport.reportDiagnostic({...issue, gameId: id}); };
	for (let page = 1; page <= 2; page++) {
		try {
			const html = await fetchText(ns_taptap_topicPageUrl(url, page), {signal, mode: "proxy", referer: "https://www.taptap.cn/"});
			for (const m of announcementPosts(html, appId)) {
				if (/更新公告|学院公告|活动|版本|赛季|限时|布告栏|联动/.test(m.topic.title || "")) posts.set(m.id_str, m);
			}
		} catch (e) {
			if (signal && signal.aborted) throw e;
			if (page === 1) throw e;
			report({code: "taptap-list-partial", url});
		}
	}
	let successes = 0;
	for (const m of [...posts.values()].slice(0, 12)) {
		const detailUrl = NS_TAPTAP_TOPIC_MOMENT_URL + m.id_str;
		try {
			const html = await fetchText(detailUrl, {signal, mode: "proxy", referer: url});
			const post = announcementDetail(html, m.id_str, appId);
			rows.push(...announcementRows(post, tz));
			// 长图是补充正文，不扫描头像/卡面/评论图；宿主只回传经过核验的转录。
			for (const image of post.images.filter(x => x.height >= x.width * 1.2).slice(0, 3)) {
				if (typeof transport.readImageText !== "function") { report({code: "image-text-unavailable", url: detailUrl}); continue; }
				try {
					const result = await transport.readImageText(image.url, {signal, referer: detailUrl, title: post.title, publishTime: post.publishTime});
					if (result && result.verified === true && typeof result.text === "string") {
						rows.push(...announcementRows({...post, text: result.text}, tz));
						if (result.partial === true) report({code: "image-text-partial", url: detailUrl});
					}
					else report({code: "image-text-unverified", url: detailUrl});
				} catch (e) {
					if (signal && signal.aborted) throw e;
					report({code: "image-text-failed", url: detailUrl});
				}
			}
			successes++;
		} catch (e) {
			if (signal && signal.aborted) throw e;
			report({code: "taptap-detail-failed", url: detailUrl});
		}
	}
	if (posts.size && !successes) throw new Error("taptap-detail:no-body");
	return announcementPayload(rows, id, tz, nowMs());
}
