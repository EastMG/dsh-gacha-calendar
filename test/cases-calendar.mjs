import { readFileSync } from 'node:fs';
import { createEngine } from '../packages/core/core.mjs';
import { check, section } from './harness.mjs';

export default async function runCalendar() {
  section('日历事实：未来活动、跨年与独立兑换截止');
  const body = readFileSync(new URL('./fixtures/p9-calendar-r1999-20261205/response.txt', import.meta.url), 'utf8');
  async function load(calendar, bodyText = body, now = Date.parse('2026-12-05T10:00:00+08:00')) {
    const registry = await createEngine({}).listGames();
    const settings = { hidden: registry.filter(g => g.id !== 'r1999').map(g => g.id), shown: ['r1999'] };
    const storage = { async get(k) { return settings[k]; }, async set(k,v) { settings[k]=v; } };
    let requests = 0;
    const transport = { async fetchViaProxy() { requests++; return bodyText; } };
    const engine = createEngine({calendar, storage, transport, now: () => now});
    const row = (await engine.refresh()).games.r1999;
    return {row, requests, cached:(await createEngine({calendar,storage}).getCached()).games.r1999};
  }
  const current = await load(false), full = await load(true);
  check('默认面板仍只显示进行中的4.1活动', !current.row.events.some(x=>x.title==='荒野或仙境'));
  check('日历模式保留已公布4.2活动', full.row.events.some(x=>x.title==='荒野或仙境'));
  check('同名自选池的前后两期均保留', full.row.gacha.filter(x=>x.title.includes('湖的涟漪')).length===2);
  const main = full.row.events.find(x=>x.title==='荒野或仙境');
  check('活动正篇截止1月18日', main?.endTs===Date.parse('2027-01-18T04:59:00+08:00'));
  check('兑换独立截止1月21日', main?.phase?.kind==='claim' && main.phase.endTs===Date.parse('2027-01-21T04:59:00+08:00'));
  check('活动一览保留明示的4.2版本归属',main?.group?.kind==='version' && main.group.title==='4.2「荒野或仙境」');
  check('保留活动原文时间',main?.raw==='12/10 10:00 - 1/18 4:59');
  for (const [name,start,end] of [['双重谐振','2027-01-01T05:00:00+08:00','2027-01-10T04:59:00+08:00'],['吼吼狂欢夜','2027-01-07T05:00:00+08:00','2027-01-20T04:59:00+08:00'],['风沙所隐之处','2027-01-14T05:00:00+08:00','2027-01-21T04:59:00+08:00']]) {
    const row=full.row.events.find(x=>x.title===name && x.startTs===Date.parse(start));
    check(name+'使用公告之后的次年1月',row?.endTs===Date.parse(end));
  }
  check('日历数据及阶段经缓存往返不变',JSON.stringify(full.row)===JSON.stringify(full.cached));
  const onlyFuture=JSON.stringify({...JSON.parse(body),data:JSON.parse(body).data.filter(x=>x.contentMap['zh-CN'].title.startsWith('4.2'))});
  const next=await load(true,onlyFuture);
  check('只有未来活动也属于成功数据',next.row.events.length>=21 && !next.row.eventFail && !next.row.eventStale);
  check('未来活动不会冒充当前主卡片',next.row.event==='');
  check('两侧同源只请求一次',next.requests===1);
  const claimOnly=await load(true,onlyFuture,Date.parse('2027-01-19T10:00:00+08:00'));
  check('活动结束后仍保留未到期兑换阶段',claimOnly.row.events.some(x=>x.title==='荒野或仙境' && x.phase?.endTs>Date.parse('2027-01-19T10:00:00+08:00')));
}
