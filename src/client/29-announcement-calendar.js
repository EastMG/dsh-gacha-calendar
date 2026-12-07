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
	for (const m of body.matchAll(/<(div|h[1-6])\b[^>]*class="[^"]*(?:tap-rich-content__row-paragraph|tap-rich-content__head--heading)[^"]*"[^>]*>([\s\S]*?)<\/\1>/g)) {
		const line = decodeEntities(m[2].replace(/<br\s*\/?\s*>/gi, "\n").replace(/<[^>]*>/g, "")).trim();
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
	const point = '(?!\\d+\\.\\d+版本)(?:(20\\d{2})\\s*(?:年|[/.])\\s*)?(\\d{1,2})\\s*(?:月|[/.])\\s*(\\d{1,2})\\s*日?\\s*'
		+ '(?:(\\d{1,2})[:：](\\d{2})(?:[:：](\\d{2}))?(?![:：\\d])|((?:版本)?(?:更新|维护(?:结束|完成)?|开服)后))';
	const re = new RegExp(point + '|((?:\\d+\\.\\d+)?版本更新后|更新后|维护结束后)', 'g');
	const source = String(line), tokens = [...source.matchAll(re)], rows = [];
	function instant(y, mo, d, h, mi, seconds = 0) {
		if (mo < 1 || mo > 12 || d < 1 || h == null || Number(h) > 23 || Number(mi) > 59 || Number(seconds) > 59) return null;
		const date = new Date(Date.UTC(y, mo - 1, d));
		if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
		return sourceInstant(y, mo, d, Number(h), Number(mi), tz) + Number(seconds) * 1000;
	}
	for (let i = 0; i + 1 < tokens.length; i++) {
		const a = tokens[i], b = tokens[i + 1];
		if (!/^\s*[-—–~～至]\s*$/.test(source.slice(a.index + a[0].length, b.index)) || b[7] || b[8]) continue;
		const sm = a[8] ? hint.mo : Number(a[2]), sd = a[8] ? hint.d : Number(a[3]);
		let sy = Number(a[1]) || hint.y;
		if (!a[1] && sm < hint.mo - 6) sy++;
		if (!a[1] && sm > hint.mo + 6) sy--;
		const em = Number(b[2]), ed = Number(b[3]);
		const ey = Number(b[1]) || (a[8] ? hint.y + (em < hint.mo - 6 ? 1 : em > hint.mo + 6 ? -1 : 0) : sy + (em < sm ? 1 : 0));
		if (!a[8] && instant(sy, sm, sd, 0, 0) == null) continue;
		const unknown = !!(a[7] || a[8]);
		const startTs = unknown ? null : instant(sy, sm, sd, a[4], a[5], a[6] || 0);
		const endTs = instant(ey, em, ed, b[4], b[5], b[6] || 0);
		if (endTs == null || (!unknown && startTs == null) || (startTs != null && startTs >= endTs)) continue;
		rows.push({startTs, endTs, raw: source.slice(a.index, b.index + b[0].length)});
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
	const numbered = text.match(/(\d+\.\d+(?:\.\d+)?\s*[「【][^」】\n]{1,45}[」】])\s*版本/)
        || text.match(/(\d+\.\d+(?:\.\d+)?\s*版本\s*[「【][^」】\n]{1,45}[」】])/);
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

// Preserve only this activity's printed heading and labelled explanation. This
// is source evidence, not a recommendation; prerequisites and reward lists must
// not turn a sign-in/shop into a story event just because they mention a story.
function announcementActivityContext(heading, lines) {
	const parts = [String(heading || "").trim()];
	let reading = false;
	for (const source of (lines || []).flatMap(line => String(line).split(/\r?\n/))) {
		const line = source.replace(/https?:\/\/\S+/g, "").trim();
		if (!line) continue;
		// Some rich-text blocks contain another heading after an image/newline.
		// Stop context there without changing the source's existing date parser.
		if (/^「[^」]{1,80}」\s*[^【※：:]{1,40}(?:[:：]?$|【)/.test(line)
			|| /^.{1,60}(?:常驻内容更新|系统更新|功能更新)[:：]?$/.test(line)) break;
		if (/^[■●◆►\s]*(?:【(?:活动|玩法)(?:说明|介绍|内容|规则|玩法)】|(?:活动|玩法)(?:说明|介绍|内容|规则|玩法)[:：])/.test(line)) reading = true;
		else if (/^[■●◆►※*\s]*(?:【[^】]+】|(?:活动|玩法|开启|参与|领取|商店|兑换|奖励|主要|热门|服装|获取)[^:：]{0,10}[:：])/.test(line)
			|| /^\d+[.、]\s*(?:活动卡池|复刻礼包|礼包|商城|商店)/.test(line) || /^<[^>]+>$/.test(line)) reading = false;
		if (reading) parts.push(line);
	}
	return parts.filter(Boolean).join("\n").slice(0, 600);
}

// Called only after exact title/start/end identity has matched. Keep each
// document's heading before its explanation so a full early paragraph cannot
// crowd out a later poster's explicit activity type under the length limit.
function announcementMergedContext(left, right) {
	const split = text => String(text || "").trim().split(/\r?\n/).map(line => line.trim()).filter(Boolean);
	const a = split(left), b = split(right);
	const heading = [...new Set([a[0], b[0]].filter(Boolean).flatMap(line => line.split(" / ")))].join(" / ");
	return [heading, ...new Set([...a.slice(1), ...b.slice(1)])].filter(Boolean).join("\n").slice(0, 600);
}

function announcementRows(post, tz) {
	const rows = [], lines = String(post.text || "").split(/\r?\n/).map(x => x.trim()).filter(Boolean);
	const group = announcementGroup(post);
	const contexts = new Map();
	let context = {heading: post.title, lines: []};
	let name = announcementName(post.title), kind = "event", parent = null, blocked = false, imageType = "";
	const season = String(post.title).match(/」(上半赛季|下半赛季)/);
	if (name && season) name += season[1];
	if (/更新公告|学院公告|停服维护/.test(post.title)) name = "";
	for (let index = 0; index < lines.length; index++) {
		const line = lines[index];
		// 公告末尾的关注抽奖、兑换码、预热视频日期不能成为游戏排期。
		if (/抽奖|评论本帖|兑换码|礼包码|影像坐标|客服反馈|官方网站|官方微博|官方微信公众号/.test(line)) blocked = true;
		const heading = line.match(/^[⭐★◆✦\s]*【([^】]+)】\s*$/);
		const quotedName = announcementName(line);
		const imageActivity = line.match(/^[「【\[][^」】\]]+[」】\]](版本活动剧情开启|限时趣味玩法|限时挑战|版本签到|限时活动复刻|全新开幕|联动预热特别活动|特别登录活动|禁闭者专属试炼|材料副本限时掉落提升|限时开启)$/);
		const namedActivity = quotedName && (imageActivity || /(?:主题活动|限时活动|活动开启|联动追踪|限时契约|限时寻访|限时画廊|限时开放|全新活动)/.test(line) || (/^[❖◆★⭐\s]*[「【\[]/.test(line) && /周期挑战|常驻风格轮替|上新/.test(line))) && !/抽奖|关注|评论/.test(line);
		if (heading || namedActivity) {
			context = {heading: line, lines: []};
			name = heading ? heading[1] : quotedName;
			imageType = imageActivity ? imageActivity[1] : "";
			if (imageType === "版本签到") name += " 签到";
			kind = announcementIsOffer(name) ? "offer" : /追踪|契约|寻访|画廊/.test(line) && !/特别福利/.test(line) ? "gacha" : "event";
			parent = null;
			blocked = /更新时间|系统修复|系统更新|更新须知|优化调整|维护补偿/.test(name);
		}
		else context.lines.push(line);
		// 店铺、装束售卖和礼包不是玩法；独立段落同时阻断日期向上一活动泄漏。
		if (/^(?:[「【\[][^」】\]]+[」】\]])?(?:插画)?商店更新$|^[「【\[][^」】\]]+[」】\]](?:主题礼盒|名片礼盒|头像框礼盒|组合特供|追踪补给)$|^[「【\[][^」】\]]*装束(?:订购|复刻)[」】\]]限时开启$/.test(line)) { name = ""; parent = null; continue; }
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
				const item = {name: title + (challenge ? " 挑战" : segment ? " " + segment : ""), kind, ...window, url: post.url, ...(group ? {group} : {}), ...(imageType ? {imageType} : {})};
				rows.push(item);
				contexts.set(item, context);
				if (!challenge && !segment) parent = item;
			}
		}
	}
	if (coreEnv.calendar) for (const item of rows) {
		const section = contexts.get(item);
		if (section) item.activityContext = announcementActivityContext(section.heading, section.lines);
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

function announcementReport(id, issue) {
	const transport = requireTransport();
	if (typeof transport.reportDiagnostic === "function") transport.reportDiagnostic({...issue, gameId: id});
}

let announcementRound = {seq: -1, entries: new Map()};
async function fetchAnnouncementDocuments(url, signal, id, appId, options = {}) {
	const seq = fetchRoundActive() ? fetchRoundSeqOf() : -1;
	if (seq > 0 && announcementRound.seq !== seq) announcementRound = {seq, entries: new Map()};
	const key = id + "|" + url;
	if (seq > 0 && announcementRound.entries.has(key)) return announcementRound.entries.get(key);
	const pending = (async () => {
		const posts = new Map(), documents = [];
		const relevant = options.match || /更新公告|更新介绍|学院公告|活动|版本|赛季|限时|布告栏|联动|动员池|概率提升/;
		for (let page = 1; page <= 2; page++) {
			try {
				const html = await fetchText(ns_taptap_topicPageUrl(url, page), {signal, mode: "proxy", referer: "https://www.taptap.cn/"});
				for (const m of announcementPosts(html, appId)) if (relevant.test(m.topic.title || "")) posts.set(m.id_str, m);
			} catch (e) {
				if (signal && signal.aborted) throw e;
				if (page === 1) throw e;
				announcementReport(id, {code: "taptap-list-partial", url});
			}
		}
		for (const m of [...posts.values()].slice(0, 12)) {
			const detailUrl = NS_TAPTAP_TOPIC_MOMENT_URL + m.id_str;
			try {
				const html = await fetchText(detailUrl, {signal, mode: "proxy", referer: url});
				documents.push(announcementDetail(html, m.id_str, appId));
			} catch (e) {
				if (signal && signal.aborted) throw e;
				announcementReport(id, {code: "taptap-detail-failed", url: detailUrl});
			}
		}
		if (posts.size && !documents.length) throw new Error("taptap-detail:no-body");
		return documents;
	})();
	if (seq > 0) announcementRound.entries.set(key, pending);
	return pending;
}

async function announcementImageTexts(post, id, signal, titleHints = [], budget = {remaining: 36, seen: new Set()}) {
	const texts = [], transport = requireTransport();
	texts.pending = [];
	const images = (post.images || []).filter(x => !x.width || x.height >= x.width * 1.2);
	if (images.length > 12) announcementReport(id, {code: "image-text-budget", url: post.url});
	for (const image of images.slice(0, 12)) {
		const imageKey = post.url + "|" + image.url;
		if (budget.seen.has(imageKey)) continue;
		if (budget.remaining <= 0) { announcementReport(id, {code: "image-text-budget", url: post.url}); break; }
		budget.seen.add(imageKey); budget.remaining--;
		if (typeof transport.readImageText !== "function") { announcementReport(id, {code: "image-text-unavailable", url: post.url}); continue; }
		try {
			const result = await transport.readImageText(image.url, {signal, referer: post.url, title: post.title, publishTime: post.publishTime, gameId: id, titleHints});
			if (result && result.verified === true && typeof result.text === "string") {
				texts.push(result.text);
				if (Array.isArray(result.pending)) for (const item of result.pending.slice(0, 24)) {
					if (!item || typeof item.title !== "string" || !item.title.trim() || item.title.length > 80 || !["event", "gacha", "claim"].includes(item.kind)) continue;
					if (!["day-only", "schedule-unannounced"].includes(item.reason)) continue;
					const validDay = day => Array.isArray(day) && day.length === 2 && day.every(Number.isInteger) && day[0] >= 1 && day[0] <= 12 && day[1] >= 1 && day[1] <= 31;
					if (item.reason === "day-only" && (!validDay(item.startDay) || !validDay(item.endDay))) continue;
					texts.pending.push({...item, url: post.url, publishTime: post.publishTime, group: announcementGroup(post)});
				}
				if (result.partial === true) announcementReport(id, {code: "image-text-partial", url: post.url});
			} else announcementReport(id, {code: "image-text-unverified", url: post.url});
		} catch (e) {
			if (signal && signal.aborted) throw e;
			announcementReport(id, {code: "image-text-failed", url: post.url});
		}
	}
	return texts;
}

function announcementVersionName(group) {
	return group && group.kind === "version" ? group.title.replace(/[「」【】\s]/g, "") : "";
}

function announcementPendingCovered(item, rows, tz) {
	const version = announcementVersionName(item.group);
	const matchesDay = (at, day) => { const parts = sourceWallParts(at, tz); return parts && parts.mo === day[0] && parts.d === day[1]; };
	return rows.some(row => {
		const otherVersion = announcementVersionName(row.group);
		if (version && otherVersion && version !== otherVersion) return false;
		if (!Number.isFinite(row.endTs) || row.endTs < item.publishTime || row.endTs > item.publishTime + 180 * 86400000) return false;
		if (item.kind === "claim") return !!version && version === otherVersion && row.phase && item.endDay && matchesDay(row.phase.endTs, item.endDay);
		if (row.kind !== item.kind || row.name !== item.title) return false;
		if (item.endDay && !matchesDay(row.endTs, item.endDay)) return false;
		if (item.startDay) {
			if (row.startTs != null) return matchesDay(row.startTs, item.startDay);
			// Unknown opening clock stays unknown. Match the explicitly printed
			// start day, never borrow the previous occurrence's opening hour.
			const day = String(row.raw || "").match(/(?:20\d{2}(?:年|[/.]))?(\d{1,2})(?:月|[/.])(\d{1,2})日?/);
			return day && Number(day[1]) === item.startDay[0] && Number(day[2]) === item.startDay[1];
		}
		return true;
	});
}

async function fetchAnnouncementCalendar(url, signal, tz, id, appId, options = {}) {
	const rows = [], pending = [], budget = {remaining: 36, seen: new Set()}, parse = options.parse || announcementRows;
	for (const post of await fetchAnnouncementDocuments(url, signal, id, appId, options)) {
		rows.push(...parse(post, tz));
		if (options.images !== false) {
			const texts = await announcementImageTexts(post, id, signal, options.imageTitleHints, budget);
			for (const text of texts) rows.push(...parse({...post, text}, tz));
			pending.push(...texts.pending);
		}
	}
	// Posters can quote the same version with 【】 while the detailed update uses
	// 「」. Reuse the existing group for these new children, preserving both the
	// established group identity and each poster's own source URL.
	for (const row of rows) if (row.imageType && announcementVersionName(row.group)) {
		const parent = rows.find(other => !other.imageType && announcementVersionName(other.group) === announcementVersionName(row.group));
		if (parent) row.group = parent.group;
	}
	for (const item of pending) if (!announcementPendingCovered(item, rows, tz)) announcementReport(id, {code: "announcement-end-unconfirmed", url: item.url, title: item.title});
	// A story poster can repeat the version's existing gameplay window. Retain
	// that established entry and its redemption phase instead of duplicating it.
	const kept = rows.filter(row => {
		if (row.imageType !== "版本活动剧情开启") return true;
		const existing = rows.find(other => other !== row && other.kind === row.kind
			&& other.name === announcementVersionName(row.group) && other.name === announcementVersionName(other.group)
			&& other.startTs === row.startTs && other.endTs === row.endTs);
		if (existing && existing.name === row.name && typeof row.activityContext === "string" && row.activityContext) existing.activityContext = announcementMergedContext(existing.activityContext, row.activityContext);
		return !existing;
	});
	return announcementPayload(kept, id, tz, nowMs());
}
