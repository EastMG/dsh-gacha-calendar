import { readFileSync } from 'node:fs';
import { createEngine } from '../packages/core/core.mjs';
import { T } from './load.mjs';
import { check, section } from './harness.mjs';

const directory = new URL('./fixtures/p9-calendar-taptap-20261205/', import.meta.url);
const fixture = name => readFileSync(new URL(name, directory), 'utf8');
const at = Date.parse('2026-12-05T10:00:00+08:00');
const tz = 'Asia/Shanghai';

export default async function runAnnouncements() {
  section('官方公告全文与图片：身份、跨年、未知起点、兑换和失败边界');
  const P = T.parsers['announcement-calendar'];
  const hlr = P.announcementDetail(fixture('hlr-taptap-dec3.html'),'877243136353504416',173797);
  check('详情正文超过列表摘要且包括后段服装返场',hlr.text.length>2000 && hlr.text.includes('圣塞西尔公主节II上篇·服装返场'));
  const rows=P.announcementRows(hlr,tz), princess=rows.find(x=>x.name==='圣塞西尔公主节上篇复刻');
  check('更新后不冒充预计维护结束时间',princess?.startTs===null && princess.endTs===Date.parse('2026-12-10T05:00:00+08:00'));
  check('主活动和其画廊独立分类',rows.some(x=>x.kind==='gacha' && x.name==='圣塞西尔公主节·绮愿') && princess?.kind==='event');
  check('正文后段活动未被200字截断',rows.some(x=>x.name==='圣塞西尔公主节II上篇·服装返场'));
  for(const [id,app] of [['877243136353504417',173797],['877243136353504416',198294]]) {
    let rejected=false;try{P.announcementDetail(fixture('hlr-taptap-dec3.html'),id,app);}catch{rejected=true;}
    check('拒绝错误帖号或错误游戏的官方身份 '+id+'/'+app,rejected);
  }
  check('官方列表仍核对官方标记',!P.announcementOfficial({is_official:false,group:{app_id:173797}},173797));
  const older=P.announcementRows(P.announcementDetail(fixture('moment-874709365200784496.html'),'874709365200784496',173797),tz);
  check('跨年缱绻假日保留完整标题和结束时刻',older.some(x=>x.name==='缱绻假日·旋影逐心' && x.endTs===Date.parse('2027-01-07T05:00:00+08:00')));
  check('系统更新与卡池不误放活动',!older.some(x=>x.kind==='event' && /系统更新|轮替返场/.test(x.name)));
  const coast=P.announcementRows(P.announcementDetail(fixture('wqmt-taptap-redcoast.html'),'877151359281924049',198294),tz);
  check('无期迷途红岸寻声完整跨年窗口',coast.length===1 && coast[0].name==='红岸寻声' && coast[0].endTs===Date.parse('2027-01-06T04:59:00+08:00'));
  const pv=P.announcementRows(P.announcementDetail(fixture('wqmt-taptap-collab-pv.html'),'875804600546888304',198294),tz);
  check('前瞻仅产两个明示追踪池，抽奖和无结束日期的版本不硬造活动',pv.length===2 && pv.every(x=>x.kind==='gacha' && x.startTs===null && x.endTs===Date.parse('2027-01-06T09:59:00+08:00')));
  const post=P.announcementDetail(fixture('moment-877261192337296628.html'),'877261192337296628',746164);
  check('纯图片公告的正文不伪造活动',P.announcementRows(post,tz).length===0 && post.images.some(x=>x.height===8436));
  const imageRows=P.announcementRows({...post,text:fixture('pengpeng-image-text.txt')},tz);
  const main=imageRows.find(x=>x.name==='终有万千星火·上');
  check('明示版本下的子活动保留共同归属',imageRows.filter(x=>x.kind==='event').every(x=>x.group?.kind==='version' && x.group.title==='「终有万千星火·上」'));
  check('礼包分为售卖内容，不冒充活动',imageRows.filter(x=>/礼包/.test(x.name)).length===2 && imageRows.filter(x=>/礼包/.test(x.name)).every(x=>x.kind==='offer'));
  const paid=P.announcementRows({...post,text:'「好礼纷呈」限时活动\n活动时间：12月3日05:00至12月24日04:59\n活动说明：优惠组礼限时上架，购买本组付费奖励'},tz);
  check('名字不含礼包的纯售卖也按正文分类',paid.length===1 && paid[0].kind==='offer');
  check('无版本名的维护公告按原公告归组，不推测版本',princess?.group?.kind==='announcement' && princess.group.url===hlr.url);
  check('图片活动与兑换期限分别保留',main?.endTs===Date.parse('2026-12-22T04:59:00+08:00') && main.phase?.endTs===Date.parse('2026-12-24T04:59:00+08:00'));
  check('图片挑战关卡为独立窗口',imageRows.some(x=>x.name==='终有万千星火·上 挑战' && x.startTs===Date.parse('2026-12-05T05:00:00+08:00') && x.endTs===Date.parse('2026-12-21T21:00:00+08:00')));
  check('图片未来跨年冬杉叮当',imageRows.some(x=>x.name==='冬杉叮当' && x.startTs===Date.parse('2026-12-17T05:00:00+08:00') && x.endTs===Date.parse('2027-01-04T04:59:00+08:00')));
  for(const text of ['12月3日 10:00-12月4日 25:00','12月3日 10:00-12月4日 04:99','12月3日 10:00-12月4日 459','2月30日 10:00-3月2日 04:59','12月4日 10:00-12月3日 04:59']) check('拒绝不确定或无效日期 '+text,P.announcementWindows(text,at,tz).length===0);
  check('12月公告独立1月活动属于次年',P.announcementWindows('1月1日 05:00-1月10日 04:59',at,tz)[0]?.startTs===Date.parse('2027-01-01T05:00:00+08:00'));
  const registry=await createEngine({}).listGames(), settings={hidden:registry.filter(x=>x.id!=='hlr').map(x=>x.id),shown:['hlr'],customUrls:JSON.stringify({hlr:'https://www.taptap.cn/app/173797/topic?type=official'}),customEventUrls:JSON.stringify({hlr:'https://www.taptap.cn/app/173797/topic?type=official'})};
  const requests=[],diagnostics=[];
  const engine=createEngine({calendar:true,now:()=>at,storage:{async get(k){return settings[k];},async set(k,v){settings[k]=v;}},transport:{
    reportDiagnostic(x){diagnostics.push(x);},
    async fetchViaProxy(url){requests.push(url);if(url.includes('/app/173797/'))return fixture(url.includes('page=2')?'hlr-taptap-page2.html':'hlr-taptap-list.html');if(url.endsWith('877243136353504416'))return fixture('hlr-taptap-dec3.html');if(url.endsWith('874709365200784496'))return fixture('moment-874709365200784496.html');throw new Error('injected detail failure');}
  }});
  const record=(await engine.refresh()).games.hlr;
  check('显式TapTap备选可经完整引擎输出未知起点活动',record.events.some(x=>x.title==='圣塞西尔公主节上篇复刻' && x.startTs===null) && !record.eventFail);
  check('同源两侧复用一次抓取，最大2列表12详情',requests.length<=14 && requests.filter(x=>x.endsWith('877243136353504416')).length===1);
  check('部分正文失败有明确诊断',diagnostics.some(x=>x.code==='taptap-detail-failed'));
  check('原文来源URL经缓存往返保留',(await engine.getCached()).games.hlr.events.find(x=>x.title==='圣塞西尔公主节上篇复刻')?.url===hlr.url);
  check('版本或公告归属经缓存往返保留',JSON.stringify((await engine.getCached()).games.hlr.events.find(x=>x.title==='圣塞西尔公主节上篇复刻')?.group)===JSON.stringify(record.events.find(x=>x.title==='圣塞西尔公主节上篇复刻')?.group));
  const context=record.events.find(x=>x.title==='圣塞西尔公主节上篇复刻')?.activityContext;
  check('TapTap活动玩法说明在时间行之后仍完整附回条目',context?.includes('为活动剧情和玩法内容'));
  check('TapTap玩法不混入参与条件、后段卡池礼包与另一活动',!!context && !/通关共通线|复刻礼包|售价|服装返场/.test(context));
  check('活动说明经重新创建引擎的缓存往返保留',(await createEngine({storage:{async get(k){return settings[k];}}}).getCached()).games.hlr.events.find(x=>x.title==='圣塞西尔公主节上篇复刻')?.activityContext===context);
  try {
    T.setCoreEnv({calendar:true,now:()=>at});
    const scoped=P.announcementRows({...post,text:'「未见过的新名字」限时趣味玩法\n活动时间：12月3日05:00至12月24日04:59\n活动条件：完成主线剧情\n活动说明：操纵小车穿越迷宫\n活动奖励：角色故事礼包\n「随后签到」版本签到\n活动时间：12月3日05:00至12月24日04:59\n活动说明：每日登录即可领取奖励'},tz);
    check('未见过的图片标题保留玩法类别和局部正文',scoped[0]?.activityContext==='「未见过的新名字」限时趣味玩法\n活动说明：操纵小车穿越迷宫');
    check('相邻签到独立归类且不继承前一活动玩法',scoped[1]?.activityContext==='「随后签到」版本签到\n活动说明：每日登录即可领取奖励');
    const long=P.announcementRows({...post,text:'「长说明」限时活动\n活动时间：12月3日05:00至12月24日04:59\n活动说明：'+ '玩法内容'.repeat(300)},tz);
    check('单条说明有600字上限',long[0]?.activityContext?.length===600);
    const normalized=T.dataArrayProducedItemOf({title:'新活动',activityContext:' '.repeat(3)+'剧情'.repeat(400)},'event');
    check('外部持久化输入同样受600字限制',normalized.activityContext.length===600 && normalized.activityContext.startsWith('剧情'));
    const holiday=P.announcementRows(P.announcementDetail(fixture('moment-874709365200784496.html'),'874709365200784496',173797),tz).find(x=>x.name==='缱绻假日·旋影逐心');
    check('活动说明遇到明确常驻内容更新小节即停止',holiday?.activityContext?.includes('假日计划') && !/常驻内容更新|植物拓印/.test(holiday.activityContext));
    const window={name:'新主题',startTs:at-1000,endTs:at+86400000};
    const merged=P.calendarItemsOf([
      {...window,activityContext:'「新主题」活动\n活动说明：'+ '文字'.repeat(400)},
      {...window,activityContext:'「新主题」限时趣味玩法\n活动说明：驾驶小车穿越迷宫'},
      {...window,activityContext:{invalid:true}},
      {...window,name:'其他主题',activityContext:'其他角色剧情'},
      {...window,endTs:at+2*86400000,activityContext:'另一日期的签到'},
    ],'test','event',tz,at);
    const combined=merged.find(x=>x.title==='新主题' && x.endTs===window.endTs);
    check('同标题同日期的图片类型保留在首行且不会被长说明挤掉',combined?.activityContext?.split('\n')[0]==='「新主题」活动 / 「新主题」限时趣味玩法' && combined.activityContext.length<=600);
    check('不同标题或不同日期的上下文严格隔离',merged.length===3 && !/其他角色剧情|另一日期的签到/.test(combined?.activityContext || ''));
  } finally {T.setCoreEnv({calendar:false,now:()=>Date.now(),transport:null});}
  try {
    for(const verified of [true,false,null]) {
      const notes=[];
      T.setCoreEnv({calendar:true,now:()=>at,transport:{
        reportDiagnostic(x){notes.push(x);},
        ...(verified===null?{}:{async readImageText(){return {verified,text:fixture('pengpeng-image-text.txt')};}}),
        async fetchViaProxy(url){
          if(url.includes('/app/746164/'))return fixture(url.includes('page=2')?'pengpeng-page2.html':'pengpeng-list.html');
          if(url.endsWith('877261192337296628'))return fixture('moment-877261192337296628.html');
          throw new Error('injected detail failure');
        }
      }});
      const payload=await P.fetchAnnouncementCalendar('https://www.taptap.cn/app/746164/topic?type=official',undefined,tz,'pengpeng',746164);
      if(verified===true)check('核验图片经真实列表与详情链路输出活动、独立兑换及原文',payload.events.some(x=>x.title==='终有万千星火·上' && x.phase?.raw?.includes('12月24日')));
      if(verified===true)check('公告事实将礼包标成offer供日历排除，正常玩法保持',payload.events.filter(x=>/礼包/.test(x.title)).every(x=>x.category==='offer') && payload.events.some(x=>x.title==='冬杉叮当' && x.category!=='offer'));
      else check('未核验或无图片适配器不会把OCR猜测写入日历 '+verified,payload.events.length===0 && notes.some(x=>x.code.startsWith('image-text-')));
    }
  } finally {T.setCoreEnv({calendar:false,now:()=>Date.now(),transport:null});}
}
