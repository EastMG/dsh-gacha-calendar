import {readFileSync,readdirSync} from 'node:fs';
import {createEngine} from '../packages/core/core.mjs';
import {T} from './load.mjs';
import {check,section} from './harness.mjs';
const read=name=>readFileSync(new URL('./fixtures/p9-calendar-gaps-20261205/'+name,import.meta.url),'utf8');
const tz='Asia/Shanghai',at=Date.parse('2026-12-05T10:00:00+08:00');
export default async function runCalendarGaps(){
 section('公告缺口：标题、版本更新后、官方新来源与未公布截止');
 const P=T.parsers['announcement-calendar'];
 const czn=P.announcementDetail(read('czn-detail-876875817181774035.html'),'876875817181774035',759688);
 check('TapTap 保留正文小标题及其顺序',czn.text.includes('■ 玩法 –「超时空流域」全新开放')&&czn.text.includes('■ 活动 –「紧急营救协议」开启'));
 const relative=P.announcementWindows('3.0版本更新后~2027年1月6日03:49',Date.parse('2026-11-26T10:00:00+08:00'),tz);
 check('未写月日的版本起点保持未知，明确截止可用',relative.length===1&&relative[0].startTs===null&&relative[0].endTs===Date.parse('2027-01-06T03:49:00+08:00'));
 const slash=P.announcementWindows('2026/12/04 5:00 ~ 2026/12/18 5:00',at,tz);
 check('官方斜杠日期和一位小时可解析',slash.length===1&&slash[0].startTs===Date.parse('2026-12-04T05:00:00+08:00'));
 check('尚未公告的维护截止不得猜成固定钟点',P.announcementWindows('2026/12/02 维护结束后 ~ 2026/12/23 维护开始前',at,tz).length===0);
 for(const bad of ['3.0版本更新后~2027年2月30日03:49','2026/12/04 25:00~2026/12/18 05:00','2026/12/04 05:00~2026/12/18 05:001','2026/12/04 05:00~2026/12/18 05:00:991'])check('非法日期仍拒绝 '+bad,P.announcementWindows(bad,at,tz).length===0);
 const cznRows=P.cznCalendarRows?.(czn,tz)||[];
 check('卡厄斯读取正文后段两项明确截止',cznRows.some(x=>x.name==='超时空流域'&&x.startTs===null&&x.endTs===Date.parse('2026-12-28T02:00:00+08:00'))&&cznRows.some(x=>x.name==='紧急营救协议'&&x.endTs===Date.parse('2026-12-23T02:00:00+08:00')));
 check('卡厄斯不将维护窗口或未知截止当作活动',cznRows.every(x=>!(/维护|补偿|开放时间|更新及/.test(x.name)))&&!cznRows.some(x=>x.name.includes('虚拟战术')));
 const kedr=P.announcementDetail(read('kedr-detail-877503972552739377.html'),'877503972552739377',718446);
 const pools=P.kedrAnnouncementRows?.(kedr,tz)||[];
 check('雪松从官方正文读出两口新池',pools.length===2&&pools[0].name==='精英集结·支援：曼普蕾蒂'&&pools[1].name==='演习·扎拉布山区：瓦娜莱特');
 check('雪松两口池共享明示档期并保留来源',pools.length===2&&pools.every(x=>x.kind==='gacha'&&x.endTs===Date.parse('2026-12-18T05:00:00+08:00')&&x.url===kedr.url));
 const monster=P.gwdzOfficialRows?.(read('gwdz-gacha-dec6.html'),'https://www.monster-strike.com/news/20261204_1.html')||[];
 check('怪物弹珠官网未来池按日本时区读取',monster.some(x=>x.name==='彩・獣神祭'&&x.startTs===Date.parse('2026-12-06T12:00:00+09:00')&&x.endTs===Date.parse('2026-12-09T11:59:00+09:00')));
 check('官网购券销售说明不另生成活动',monster.length===1&&monster.every(x=>x.kind==='gacha'));

 const current=P.gwdzOfficialRows(read('gwdz-gacha-dec4.html'),'https://www.monster-strike.com/news/20261203_1.html');
 check('怪物弹珠普通開催期間归属于公告标题中的卡池',current.length===1&&current[0].name==='水の遊宴'&&current[0].endTs===Date.parse('2026-12-06T11:59:00+09:00'));
 const christmas=P.gwdzOfficialRows(read('gwdz-christmas.html'),'https://www.monster-strike.com/news/20261126_4.html');
 check('圣诞共用活动期只产一口池，兑奖截止不扩张卡池档期',christmas.length===1&&christmas[0].endTs===Date.parse('2026-12-18T11:59:00+09:00'));
 const party=P.announcementDetail(read('gachaparty-detail-875015730100175729.html'),'875015730100175729',236096);
 check('周年图片仅相对剩余天数，不拿正文社交抽奖日冒充游戏截止',P.announcementRows(party,tz).length===0);
 const wxnn=P.wxnnCalendarRows({title:'3.0版本更新预告',text:read('wxnn-verified-0.txt')+'\n'+read('wxnn-verified-1.txt'),publishTime:Date.parse('2026-11-26T10:00:00+08:00'),url:'https://infinitynikki.nuanpaper.com/news/1183'},tz);
 check('暖暖已核验长图产出两口池与八项活动',wxnn.filter(x=>x.kind==='gacha').length===2&&wxnn.filter(x=>x.kind==='event').length===8);
 check('暖暖月度两期保持独立与跨年归属',wxnn.some(x=>x.name==='奇迹之冠巅峰赛 12月下半期'&&x.startTs===Date.parse('2026-12-16T04:00:00+08:00')&&x.endTs===Date.parse('2027-01-01T03:59:00+08:00')));
 check('暖暖只用明示版本分组，不将商城作活动',wxnn.every(x=>x.group?.key==='version:3.0'&&!/商城|礼包|累赠/.test(x.name)));
 const directory=new URL('./fixtures/p9-calendar-gaps-20261205/',import.meta.url), responses=new Map();
 for(const file of readdirSync(directory).filter(x=>x.endsWith('.meta.json'))){const meta=JSON.parse(read(file));responses.set(meta.url,read(file.replace(/\.meta\.json$/,'')));}
 const registry=await createEngine().listGames();
 for(const id of ['wxnn','czn','kedr','gwdz']){
  let imageVerified=id!=='wxnn';const notes=[],requests=[];
  const settings={hidden:registry.filter(x=>x.id!==id).map(x=>x.id),shown:[id]};
  const engine=createEngine({calendar:true,now:()=>at,storage:{async get(k){return settings[k]},async set(k,v){settings[k]=v}},transport:{
   reportDiagnostic(d){notes.push(d)},
   async readImageText(url,options){check('官网图片携带可核验的详情来源',options.referer.startsWith('https://infinitynikki.nuanpaper.com/news/'));return {verified:imageVerified,text:url.includes('WhU31u3XwSN23VE0')?read('wxnn-verified-0.txt'):url.includes('1EwVOhvvAzVJntue')?read('wxnn-verified-1.txt'):''};},
   async fetchViaProxy(url){requests.push(url);const text=responses.get(url);if(text===undefined)throw Error('HTTP 404');return text;}
  }});
  let record=(await engine.refresh()).games[id];
  if(id==='wxnn'){
   check('未核验图片不能进入真实引擎的日历',record.gacha.length===0&&record.events.length===0);
   imageVerified=true;record=(await engine.refresh()).games[id];
   check('零结果不封存：下次刷新自动接纳核验完成的图片',record.gacha.length===2&&record.events.length===8);
   check('图片原文URL和版本经缓存往返保留',(await engine.getCached()).games.wxnn.gacha.every(x=>x.url.endsWith('/news/1183')&&x.group?.key==='version:3.0'));
  } else if(id==='czn') {
   check('卡厄斯两侧完整引擎成功且记录未公布维护截止',record.gacha.length===1&&record.events.length===2&&notes.some(x=>x.code==='announcement-end-unconfirmed'));
  } else if(id==='kedr') {
   check('雪松新默认去除官方重复帖，不合并两口池',record.gacha.length===2&&!record.gachaFail);

  } else {
   check('官网当前、未来、圣诞三池均进入引擎',record.gacha.length===3&&record.gacha.some(x=>x.startTs>at));
   check('详情单篇失败记录诊断，不丢已读公告',notes.some(x=>x.code==='announcement-detail-failed'));
  }
 }

 for(const id of ['hlr','kedr','gwdz']) {
  const calls=[];const engine=createEngine({calendar:true,transport:{async fetchViaProxy(url){calls.push(url);throw Error('HTTP 503');}}});
  const source=engine.__test.SOURCES.find(x=>x.id===id);
  let failed=false;try{await engine.__test.gachaFetcherFor(source,source.url)(source.url,undefined,source.tz)}catch{failed=true;}
  check(id+' 新默认失败如实抛错，不自动访问旧来源',failed&&calls.length===1&&calls[0]===source.url);
 }
}
