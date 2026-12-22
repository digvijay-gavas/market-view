import {probePage,extractHoldings,HOLDINGS_URL,fillPinInPage,scrollHoldings,holdingsFromResponse} from './holdings.js';
import {captureSmallcase,capturePnl,captureDividends,discardDownload,quantitiesChanged} from './extras.js';
export const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const fail=code=>{throw new Error(code);};
export async function captureHoldings(chromeApi,api,plan,{delay=pause,now=Date.now,timeoutMs=90000,windowId}={}){
 const tab=await chromeApi.tabs.create({url:HOLDINGS_URL,active:false,...(Number.isInteger(windowId)?{windowId}:{})});let attempted=false,empty=0,stable=0,previous=-1;
 const evaluate=async(func,args=[],world)=>{const current=await chromeApi.tabs.get(tab.id);if(!current.url?.startsWith('https://groww.in/'))fail('AUTH_REQUIRED');const result=await chromeApi.scripting.executeScript({target:{tabId:tab.id},func,args,...(world?{world}:{})});return result[0]?.result;};
 try{
  const deadline=now()+timeoutMs;
  while(now()<deadline){
   const current=await chromeApi.tabs.get(tab.id);if(current.status!=='complete'||!current.url||current.url==='about:blank'){await delay(1000);continue;}
   const probe=await evaluate(probePage);if(!probe)fail('GROWW_UNAVAILABLE');if(probe.rejected)fail('PIN_REJECTED');if(probe.challenge)fail('AUTH_REQUIRED');
   if(probe.pin){if(attempted)fail('PIN_REJECTED');attempted=true;let response=await api('unlock',{requestId:plan.requestId});let pin=response.pin;response=null;try{const result=await evaluate(fillPinInPage,[pin]);if(result?.error)fail(result.error);}finally{pin=null;}await delay(1500);continue;}
   if(probe.signedOut)fail('AUTH_REQUIRED');
   if(probe.rows&&!probe.pending){
    // Preferred: the page's own holdings response (complete even if Groww has not rendered every row).
    const fromResponse=await evaluate(holdingsFromResponse,[],'MAIN').catch(()=>null);
    if(fromResponse?.rows?.length)return {rows:fromResponse.rows,emptyVerified:false,capturedAt:new Date(now()).toISOString()};
    if(fromResponse?.error)throw Object.assign(new Error('PARTIAL_HOLDINGS'),{detail:fromResponse.detail||null});
    await evaluate(scrollHoldings);
    if(probe.rows===previous){if(++stable>=3){const parsed=await evaluate(extractHoldings);if(parsed?.error||!parsed?.rows?.length)throw Object.assign(new Error('PARTIAL_HOLDINGS'),{detail:parsed?.detail||null});return {rows:parsed.rows,emptyVerified:false,capturedAt:new Date(now()).toISOString()};}}else stable=0;
    previous=probe.rows;
   }else if(probe.empty&&!probe.busy&&!probe.pending){if(++empty>=3)return {rows:[],emptyVerified:true,capturedAt:new Date(now()).toISOString()};}
   else{empty=0;stable=0;}await delay(1000);
  }
  fail('HOLDINGS_TIMEOUT');
 }finally{await chromeApi.tabs.remove(tab.id).catch(()=>{});}
}
export async function collectCycle(chromeApi,api,manual=false,options={}){
 const plan=await api('poll',{manual,...(options.runnerTicket?{runnerTicket:options.runnerTicket}:{})});if(plan.action!=='capture')return {state:plan.action,reason:plan.reason,account:plan.account};
 // Extras (BM weights, P&L export, dividend report) are independent of the holdings read: each reports its own
 // error, and they are still sent when the holdings capture itself fails.
 const runExtras=async()=>{const extras={};
  if(Array.isArray(plan.smallcases)&&plan.smallcases.length){extras.smallcases=[];for(const id of plan.smallcases)extras.smallcases.push(await captureSmallcase(chromeApi,id,options).catch(()=>({id,error:'SMALLCASE_FAILED'})));}
  if(plan.pnl||pnlNow)extras.pnl=await capturePnl(chromeApi,options).catch(()=>({error:'PNL_FAILED'}));
  if(plan.dividends){
   // The PIN is offered only after a good holdings read, and only if the collector says it allows it.
   const unlock=holdingsRead&&plan.dividendPin?async()=>(await api('unlock',{requestId:plan.requestId,purpose:'dividends'})).pin:null;
   extras.dividends=await captureDividends(chromeApi,{...options,unlock,keepFailedTab:plan.keepFailedTab===true}).catch(error=>({error:/^[A-Z_]+$/.test(error.message||'')?error.message:'DIVIDENDS_FAILED'}));
  }
  return extras;};
 // Downloaded files are deleted once the collector says it has read them.
 const discard=async(response)=>{if(extras?.pnl?.downloadId!==undefined&&response?.pnlRead)await discardDownload(chromeApi,extras.pnl.downloadId);if(extras?.dividends?.downloadId!==undefined&&response?.dividendsRead)await discardDownload(chromeApi,extras.dividends.downloadId);};
 let pnlNow=false,holdingsRead=false;
 let extras=null;
 try{
  const capture=await captureHoldings(chromeApi,api,plan,options);holdingsRead=true;
  // A buy or sell since the last capture: refresh P&L lots now (see pnlIfChanged in the collector).
  pnlNow=!plan.pnl&&quantitiesChanged(plan.pnlIfChanged,capture.rows);extras=await runExtras();
  const result=await api('result',{...capture,extras,requestId:plan.requestId});
  await discard(result);
  return {state:'captured',positions:result.positions,capturedAt:result.capturedAt,account:plan.account,pnl:result.pnl||null,bm:result.bm||null};
 }
 catch(error){const code=/^[A-Z_]+$/.test(error.message||'')?error.message:'GROWW_UNAVAILABLE';
  // Signed-out or PIN problems would fail the extras too; anything else, still try them.
  if(!extras&&!['AUTH_REQUIRED','PIN_REJECTED','PIN_CHECK_REQUIRED','PIN_REQUIRED','PIN_INPUT_CHANGED'].includes(code))extras=await runExtras().catch(()=>null);
  const response=await api('error',{requestId:plan.requestId,code,...(error.detail?{detail:error.detail}:{}),...(extras?{extras}:{})}).catch(()=>null);
  await discard(response);return {state:'attention',reason:code,account:plan.account};}
}
