import {createEngine} from '../packages/core/core.mjs';
import {readFileSync} from 'node:fs';
import {check, section} from './harness.mjs';

export default async function runSourceReliability() {
  section('来源契约：全目录结构失败与仅数组缓存');
  const broken={async fetchRaw(){return new Response('{}');},async fetchViaProxy(){return '{}';}};
  const engine=createEngine({calendar:true,transport:broken});
  const t=engine.__test, sources=t.SOURCES;
  for(const message of ['HTTP 500','http-500','HTTP:500','proxy-http-500']) check('宿主状态码保留以便重试 '+message,t.normErr(new Error(message))==='HTTP 500');
  check('有来源前缀的格式错误不变成无匹配',t.normErr(new Error('smw-bad-json'))==='响应格式异常');
  const result=await t.refreshAll(sources,{}, {retryDelayMs:0});
  // Walk the registry, not a frozen game count: future additions inherit these checks.
  for(let i=0;i<sources.length;i++) {
    const source=sources[i], row=result.results[i];
    for(const [side,url,alternates] of [['gacha',source.url,source.altSources],['event',source.eventUrl,source.eventAltSources]]) {
      if(url) check(source.id+' '+side+' 不把损坏响应当未公布',row[side+'Fail']?.kind==='down',JSON.stringify(row[side+'Fail']));
      else check(source.id+' '+side+' 未配置不计失败',!row[side+'Fail']);
      const ids=new Set();
      for(const alt of alternates||[]) {
        const id=t.altSourceId(alt);check(source.id+' '+side+' 备选标识唯一 '+alt.label,!!id&&!ids.has(id));ids.add(id);
        const fn=side==='gacha'?t.GACHA_FETCHERS[alt.fetcher]:t.EVENT_FETCHERS[source.id]?.[alt.fetcher];
        check(source.id+' '+side+' 备选有独立解析器 '+alt.label,typeof fn==='function'||typeof fn?.default==='function');
      }
    }
  }
  const now=Date.parse('2026-12-05T10:00:00+08:00');
  for(const [side,key] of [['gacha','gacha'],['event','events']]) {
    const facts=[{key:'future:'+side+':0',title:'未来限定活动',show:'未来限定活动',startTs:now+86400000,endTs:now+2*86400000,tz:'Asia/Shanghai',raw:'公告原文',source:'announcement',url:'https://example.com/notice',group:{key:'version:1.0',title:'1.0',kind:'version'}}];
    for(const kind of ['down','nomatch']) {
      const previous={banner:'',event:'',[key]:facts,okAt:now};
      const old=JSON.stringify(previous);
      const merged=t.mergeEntryRecord({[side+'Fail']:{kind,reason:kind==='down'?'http-503':undefined}},previous,now+1000,{id:'future',tz:'Asia/Shanghai'});
      check(side+' '+kind+' 保留只有未来条目的数组',merged[key].length===1&&merged[key][0].endTs===facts[0].endTs);
      check(side+' '+kind+' 保留来源和版本',merged[key][0]?.url===facts[0].url&&merged[key][0]?.group?.key===facts[0].group.key);
      check(side+' '+kind+' 标记旧缓存且不推进成功时间',merged[side+'Stale']===true&&merged.okAt===now);
      check(side+' '+kind+' 不修改旧缓存对象',JSON.stringify(previous)===old);
      const disabled=t.mergeEntryRecord({[side+'None']:true},previous,now+1000,{id:'future'});
      check(side+' 取消来源不恢复旧数组',disabled[key].length===0&&!disabled[side+'Stale']);
      const next=t.mergeEntryRecord({data:{[key]:[{...facts[0],title:'新公告'}]}},previous,now+1000,{id:'future'});
      check(side+' 新数组替换旧数组且不标记过期',next[key].length===1&&next[key][0].title==='新公告'&&!next[side+'Stale']);
    }
  }
  for(const id of ['bh3','gbf']) {
    const body=readFileSync(new URL('./fixtures/p9-audit-'+id+'-20261205/response.txt',import.meta.url),'utf8');
    for(const calendar of [false,true]) {
      const e=createEngine({calendar,now:()=>now,transport:{async fetchViaProxy(){return body;}}});
      const source=e.__test.SOURCES.find(s=>s.id===id);
      const data=await e.__test.eventFetcherFor(source,source.eventUrl)(source.eventUrl,undefined,source.tz);
      if(!calendar)check(id+' 默认面板仍不把未知起点或未来期视为已开始',data===null);
      else if(id==='bh3') {
        const activity=data?.events?.find(x=>x.title.startsWith('游羽欣临'));
        check('崩坏3明确截止但未知起点的活动进入日历',activity?.startTs===null&&activity?.endTs===Date.parse('2027-01-28T04:00:00+08:00'));
        check('崩坏3礼包仍分类为售卖',data?.events?.find(x=>x.title.startsWith('星愿祈礼'))?.category==='offer');
      }else {
        check('碧蓝幻想12月公告三项未来活动全部保留',data?.events?.length===3&&data.events.every(x=>x.startTs>now));
        const activity=data?.events?.find(x=>x.title==='四象降臨');
        check('碧蓝幻想使用公告完整区间与日本时区',activity?.startTs===Date.parse('2026-12-07T17:00:00+09:00')&&activity?.endTs===Date.parse('2026-12-14T16:59:00+09:00'));
      }
    }
  }
  {
    const e=createEngine({calendar:true,now:()=>now});let attempts=0;
    e.__test.GACHA_FETCHERS['future-game-test']=async()=>{
      if(++attempts<3)throw new Error('HTTP 503');
      return {gacha:[{title:'新游戏首期',startTs:now+86400000,endTs:now+2*86400000,source:'announcement'}]};
    };
    const result=await e.__test.refreshAll([{id:'future-game-test',url:'https://example.com/public-notice',eventUrl:''}],{}, {retryDelayMs:0});
    check('新游戏无需特殊分支即可重试宿主HTTP错误',attempts===3&&!result.results[0].gachaFail);
    check('新游戏只有未来数组也属于成功',result.results[0].data.gacha[0]?.title==='新游戏首期'&&result.results[0].ok);
  }
}
