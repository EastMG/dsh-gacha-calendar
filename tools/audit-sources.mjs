// Read-only live audit. No subscription credentials, database writes or source switching.
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {createEngine} from '../packages/core/core.mjs';

export function auditSide(record, side, configured) {
  const key=side==='gacha'?'gacha':'events', rows=record?.[key] || [], fail=record?.[side+'Fail'];
  const invalid=rows.filter(x=>!x.title || (x.startTs!==null&&!Number.isFinite(x.startTs)) || (x.endTs!==null&&!Number.isFinite(x.endTs)) || (Number.isFinite(x.startTs)&&Number.isFinite(x.endTs)&&x.startTs>=x.endTs)).length;
  return {state:!configured?'unconfigured':fail?.kind==='down'?'down':fail?.kind==='nomatch'?'nomatch':rows.length?'ok':'empty',count:rows.length,invalid,reason:fail?.reason || '',stale:!!record?.[side+'Stale']};
}

export async function auditSources({transport,output,ids=[],now=Date.now(),saveResponses=false,onProgress=()=>{}}) {
  if(!transport?.fetchRaw || !transport?.fetchViaProxy)throw Error('transport requires fetchRaw and fetchViaProxy');
  const registry=await createEngine().listGames();
  for(const id of ids)if(!registry.some(g=>g.id===id))throw Error('Unknown game: '+id);
  const report={schemaVersion:1,checkedAt:new Date(now).toISOString(),coreSha256:createHash('sha256').update(fs.readFileSync(new URL('../packages/core/core.mjs',import.meta.url))).digest('hex'),mode:'calendar',scope:'registered default sources',imageReader:typeof transport.readImageText==='function',games:[]};
  fs.mkdirSync(output,{recursive:true});
  if(saveResponses)fs.mkdirSync(path.join(output,'responses'),{recursive:true});
  for(const game of registry.filter(g=>!ids.length || ids.includes(g.id))) {
    const requests=[],diagnostics=[];
    const capture=async(method,url,options)=>{
      const entry={url:String(url),method:options?.method || (options?.body==null?'GET':'POST')},started=Date.now();requests.push(entry);
      try {
        const response=await transport[method](url,options);
        const body=method==='fetchRaw'?await response.text():response;
        entry.status=method==='fetchRaw'?response.status:200;entry.bytes=Buffer.byteLength(body);
        if(saveResponses){entry.body=createHash('sha256').update(body).digest('hex')+'.txt';fs.writeFileSync(path.join(output,'responses',entry.body),body);}
        return method==='fetchRaw'?new Response(body,{status:response.status,headers:response.headers}):body;
      }catch(error){entry.error=error.message;throw error;}finally{entry.elapsedMs=Date.now()-started;}
    };
    const settings={hidden:registry.filter(g=>g.id!==game.id).map(g=>g.id),shown:[game.id],removed:'[]',customEntries:'[]'};
    const engine=createEngine({calendar:true,now:()=>now,refreshBudgets:{entryTimeoutMs:90000,hardCapMs:100000},storage:{async get(k){return settings[k];},async set(k,v){settings[k]=v;}},transport:{...transport,fetchRaw:(...args)=>capture('fetchRaw',...args),fetchViaProxy:(...args)=>capture('fetchViaProxy',...args),reportDiagnostic(issue){diagnostics.push(issue);transport.reportDiagnostic?.(issue);}}});
    const started=Date.now();let row;
    try {
      const record=(await engine.refresh()).games[game.id];
      if(!record)throw Error('Missing game record');
      row={id:game.id,name:game.name,sides:{gacha:auditSide(record,'gacha',!!game.source),event:auditSide(record,'event',!!game.eventSource)},record};
    }catch(error){row={id:game.id,name:game.name,error:error.message};}
    Object.assign(row,{elapsedMs:Date.now()-started,requests,diagnostics});report.games.push(row);
    fs.writeFileSync(path.join(output,'report.json'),JSON.stringify(report,null,2)+'\n');onProgress(row);
    await new Promise(resolve=>setTimeout(resolve,350));
  }
  return report;
}

if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const args=process.argv.slice(2),options={ids:[]};
  for(let i=0;i<args.length;i++) {
    if(args[i]==='--output')options.output=args[++i];
    else if(args[i]==='--transport')options.module=args[++i];
    else if(args[i]==='--games')options.ids=args[++i].split(',').filter(Boolean);
    else if(args[i]==='--responses')options.saveResponses=true;
    else throw Error('Unknown option: '+args[i]);
  }
  if(!options.output || !options.module)throw Error('Usage: node tools/audit-sources.mjs --output <directory> --transport <host-transport.mjs> [--games id,id] [--responses]');
  options.transport=(await import(pathToFileURL(path.resolve(options.module)).href)).transport;
  options.onProgress=row=>console.log(JSON.stringify({id:row.id,sides:row.sides,error:row.error,requests:row.requests.length,diagnostics:row.diagnostics.length}));
  const report=await auditSources(options);
  const summary={};for(const game of report.games)for(const side of Object.values(game.sides || {}))summary[side.state]=(summary[side.state] || 0)+1;
  console.log(JSON.stringify({games:report.games.length,summary}));
  if(report.games.some(g=>g.error || Object.values(g.sides).some(s=>s.state==='down'||s.invalid)))process.exitCode=1;
}
