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
}
