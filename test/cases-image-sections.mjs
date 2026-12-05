import {readFileSync} from 'node:fs';
import {T} from './load.mjs';
import {check,section} from './harness.mjs';

export default async function runImageSections(){
 section('图片段落：试炼、登录、掉落、商业内容与名称佐证契约');
 const P=T.parsers['announcement-calendar'],tz='Asia/Shanghai';
 const post={title:'【预告】无期迷途丨三体「群星终将应答」联动主题活动汇总',publishTime:1795867200000,url:'https://www.taptap.cn/moment/875810376648753493'};
 const read=name=>readFileSync(new URL('./fixtures/p9-image-sections-20261205/'+name,import.meta.url),'utf8');
 const rows=P.announcementRows({...post,text:read('wqmt-schedule.txt')+'\n'+read('wqmt-welfare.txt')},tz);
 const at=text=>Date.parse(text+'+08:00');
 check('试炼独立归属且未知开服时刻不推算',rows.some(x=>x.name==='疑凶追影'&&x.kind==='event'&&x.startTs===null&&x.endTs===at('2027-01-06T09:59:00')));
 check('后续挑战不污染三体假说截止',rows.some(x=>x.name==='进化算法-极限挑战'&&x.startTs===at('2026-12-16T10:00:00')&&x.endTs===at('2027-01-06T09:59:00'))&&rows.filter(x=>x.name==='三体假说').every(x=>x.endTs===at('2027-01-06T04:59:00')));
 check('追踪福利为活动而非卡池',rows.some(x=>x.name==='联动追踪特别福利'&&x.kind==='event'));
 check('特别登录、材料掉落和免费基础权益独立可选',rows.filter(x=>['向日问星','锈河汛警','时尚巡回庆典'].includes(x.name)).length===3);
 check('玩法与商店结束相差三天且保持原文',rows.some(x=>x.name==='群星终将应答'&&x.endTs===at('2027-01-06T04:59:00')&&x.phase?.endTs===at('2027-01-09T04:59:00')&&x.raw.includes('01月06日')));
 check('同一汇总公告子条目有共同来源归属',rows.every(x=>x.group?.url===post.url&&x.url===post.url));
 for(const title of ['「留影兑换」插画商店更新','「文明遗珍」主题礼盒','「联动装束订购」限时开启']){
  const parsed=P.announcementRows({...post,text:'「正常活动」限时活动\n活动时间：12月3日05:00至12月10日04:59\n'+title+'\n活动时间：12月3日05:00至1月6日09:59'},tz);
  check('商业段落阻断时间串项 '+title,parsed.length===1&&parsed[0].name==='正常活动'&&parsed[0].endTs===at('2026-12-10T04:59:00'));
 }
 const template=read('wqmt-welfare.txt').replaceAll('向日问星','下一版本签到').replaceAll('12月09日','12月19日');
 check('新版本标题和日期不依赖当前名称白名单',P.announcementRows({...post,text:template},tz).some(x=>x.name==='下一版本签到'&&x.raw.includes('12月19日')));
 check('说明句中的限时开启与入口名不替代活动标题',P.announcementRows({...post,text:'【主界面全景返场】\n主界面全景限时开启，可通过「采购」进入\n活动时间：12月3日05:00至12月10日04:59'},tz)[0]?.name==='主界面全景返场');
 const directory=new URL('./fixtures/p9-calendar-taptap-20261205/',import.meta.url);
 const fixture=name=>readFileSync(new URL(name,directory),'utf8');let contexts=[];
 try{
  T.setCoreEnv({calendar:true,transport:{async readImageText(url,context){contexts.push(context);return {verified:true,text:''};},async fetchViaProxy(url){if(url.includes('/app/746164/'))return fixture(url.includes('page=2')?'pengpeng-page2.html':'pengpeng-list.html');if(url.endsWith('877261192337296628'))return fixture('moment-877261192337296628.html');throw Error('fixture missing');}}});
  // Exercise the registered game fetcher, not just the common parser.
  const source=T.SOURCES.find(x=>x.id==='pengpeng');
  await T.eventFetcherFor(source,source.eventUrl)(source.eventUrl,undefined,tz);
  check('官方名称提示按游戏传给宿主，不包含任何旧日期',contexts.length>0&&contexts.every(x=>x.gameId==='pengpeng'&&x.titleHints.length===1&&x.titleHints[0].title==='遴选契约'&&x.titleHints[0].source==='https://www.bilibili.com/opus/1222633204725317641'&&!('startTs' in x.titleHints[0])));
 }finally{T.setCoreEnv({calendar:false,transport:null});}

 section('概览配图与直播摘要：完整图库、排期佐证与重复活动');
 const overviewDirectory=new URL('./fixtures/p9-overview-stream-20261205/',import.meta.url);
 const overviewRead=name=>readFileSync(new URL(name,overviewDirectory),'utf8');
 const overview=JSON.parse(overviewRead('876073827270919815.json'));
 const hostImages=new Map(overview.images.map(image=>[image.url,image.result]));
 const posterRows=overview.images.flatMap(image=>P.announcementRows({...overview,text:image.result.text},tz));
 check('概览分行标题对应独立趣味玩法',posterRows.some(x=>x.name==='被掩埋的真相'&&x.startTs===null&&x.endTs===at('2026-12-22T04:59:00')));
 check('版本签到拥有独立身份，不能延长主活动',posterRows.some(x=>x.name==='终有万千星火·上 签到'&&x.endTs===at('2026-12-24T04:59:00')));
 const nextChallenge=overview.images.flatMap(x=>x.result.pending || []).find(x=>x.title==='无尽之阶');
 const detailed=readFileSync(new URL('pengpeng-image-text.txt',directory),'utf8');
 const update=P.announcementDetail(fixture('moment-877261192337296628.html'),'877261192337296628',746164);
 const previousRows=P.announcementRows({...update,text:detailed},tz);
 check('当前挑战的结束时刻不证明下一期排期',!P.announcementPendingCovered({...nextChallenge,publishTime:overview.publishTime},previousRows,tz));
 const later=P.announcementRows({...overview,text:'「无尽之阶」周期挑战\n活动时间：12月17日05:00至12月31日04:59'},tz);
 check('后续正式公告可自动消除下一期待公布提示',P.announcementPendingCovered({...nextChallenge,publishTime:overview.publishTime},later,tz));
 const future=JSON.parse(overviewRead('875812279851945661.json'));
 const teaser=future.images[0].result.pending.find(x=>x.title==='群星终将应答');
 check('直播摘要与兑换码截止本身不生成活动',P.announcementRows(future,tz).length===0&&P.announcementRows({...future,text:future.images[0].result.text},tz).length===0);
 check('直播标题由后续详细公告补全，不复制兑换码日期',P.announcementPendingCovered({...teaser,publishTime:future.publishTime},rows,tz));
 try{
  const requested=[],notes=[];
  T.setCoreEnv({calendar:true,now:()=>at('2026-12-05T10:00:00'),transport:{
   reportDiagnostic(x){notes.push(x);},
   async readImageText(url){requested.push(url);if(hostImages.has(url))return hostImages.get(url);return {verified:true,text:detailed};},
   async fetchViaProxy(url){if(url.includes('/app/746164/'))return fixture(url.includes('page=2')?'pengpeng-page2.html':'pengpeng-list.html');if(url.endsWith('877261192337296628'))return fixture('moment-877261192337296628.html');if(url.endsWith('876073827270919815'))return overviewRead('876073827270919815.html');throw Error('isolated fixture');}
  }});
  const result=await P.fetchAnnouncementCalendar('https://www.taptap.cn/app/746164/topic?type=official',undefined,tz,'pengpeng',746164);
  check('完整抓取12张概览配图，包含第9张签到',overview.images.every(x=>requested.includes(x.url))&&result.events.some(x=>x.title==='终有万千星火·上 签到'));
  check('概览括号差异不拆分同一版本，子条目保留自身来源',result.events.filter(x=>['被掩埋的真相','终有万千星火·上 签到'].includes(x.title)).every(x=>x.group?.key===result.events.find(y=>y.title==='终有万千星火·上').group?.key&&x.url===overview.url));
  check('剧情海报不重复既有版本活动，原兑换阶段保留',!result.events.some(x=>x.title==='黑暗时代的歌')&&result.events.some(x=>x.title==='终有万千星火·上'&&x.phase?.endTs===at('2026-12-24T04:59:00')));
  check('日历仅提示尚无具体结束时刻的下一期挑战',notes.some(x=>x.code==='announcement-end-unconfirmed'&&x.title==='无尽之阶')&&!notes.some(x=>x.code==='announcement-end-unconfirmed'&&x.title==='冬杉叮当'));
  requested.length=0;notes.length=0;
  const budget={remaining:3,seen:new Set()};
  await P.announcementImageTexts({...overview,images:overview.images.map(x=>({url:x.url,width:1242,height:1656}))},'pengpeng',undefined,[],budget);
  check('整轮预算阻止无限图集识别并报告未处理配图',requested.length===3&&budget.remaining===0&&notes.some(x=>x.code==='image-text-budget'));
  requested.length=0;notes.length=0;
  const oversized={...overview,images:Array.from({length:15},(_,i)=>({url:'https://img2-tc.tapimg.com/moment/etag/fixture-'+i+'.jpg',width:100,height:150}))};
  await P.announcementImageTexts(oversized,'pengpeng');
  check('单篇图库最多12张且超限可见',requested.length===12&&notes.some(x=>x.code==='image-text-budget'));
 }finally{T.setCoreEnv({calendar:false,now:()=>Date.now(),transport:null});}
}
