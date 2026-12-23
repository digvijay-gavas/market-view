// Extra captures that ride along with a positions capture, in the same signed-in profile:
//  - BM: a subscribed smallcase's constituent weights (smallcases.groww.in, "Stocks & Weights").
//  - P&L: Groww's Stocks P&L export (current financial year; its open-lot table covers every
//    open holding regardless of range). The workbook is downloaded by Chrome and read by the
//    local collector from the path Chrome reports; the file is removed afterwards.
//  - Dividends: Groww's "Dividend report" (a PDF for the current financial year, the period Groww
//    offers by default), from the reports page; read by the collector the same way.
// Page functions below run inside the page (chrome.scripting) and must be self-contained.
import {fillPinInPage} from './holdings.js';

export const SMALLCASE_URL=id=>'https://smallcases.groww.in/smallcase/'+encodeURIComponent(id)+'/stocks';
export const PNL_URL='https://groww.in/report/profit-loss/stocks?type=current-financial-year';
export const REPORTS_URL='https://groww.in/user/profile/report';

// True when this capture's quantities differ from the previous capture's (a buy, sell or new holding).
export function quantitiesChanged(previous,rows){
 if(!previous||!Array.isArray(rows))return false;
 const now=new Map(rows.filter(r=>r.qty>0).map(r=>[r.groww_slug,r.qty])),before=Object.entries(previous).filter(([,q])=>q>0);
 return now.size!==before.length||before.some(([slug,q])=>Math.abs((now.get(slug)??0)-q)>1e-9);
}
export function clickText(want){
 // Innermost visible element whose whole text is `want` (Groww/smallcase have no test hooks).
 const all=[...document.querySelectorAll('body *')].filter(e=>e.textContent.trim().toLowerCase()===want.toLowerCase()&&e.getClientRects().length);
 const el=all.at(-1);if(!el)return false;
 const target=el.closest('button,a,[role="button"],[role="tab"]')||el;target.click();return true;
}
export function probeSmallcase(){
 const text=document.body?.innerText||'',visible=el=>el&&el.getClientRects().length>0;
 // Signed out: the header shows smallcase's Login button. Signed in without a subscription: the
 // constituents are replaced by "Invitation Required / Request Invite".
 const login=[...document.querySelectorAll('button[class*="LoginButton"]')].find(visible)||[...document.querySelectorAll('button')].find(b=>visible(b)&&b.textContent.trim()==='Login');
 return {host:location.hostname,ready:/Stocks & Weights/.test(text),rows:[...document.querySelectorAll('[class*="constituent"]')].filter(e=>[...e.classList].some(c=>/(^|__)constituent(__|$)/.test(c))).length,signedOut:Boolean(login),
  notSubscribed:!login&&/Invitation Required|Request Invite/i.test(text),
  // Groww's one-time "Authorize SmallCase to access Groww API" screen grants order access: never approved by automation.
  consent:location.hostname==='groww.in'&&/Authorize\s+SmallCase/i.test(text),
  growwSignedOut:location.hostname==='groww.in'&&!/Authorize/i.test(text)&&/\bLog ?in\b/i.test(text)};
}
export function clickSmallcaseLogin(){
 const b=[...document.querySelectorAll('button[class*="LoginButton"]')].find(el=>el.getClientRects().length)||[...document.querySelectorAll('button')].find(el=>el.getClientRects().length&&el.textContent.trim()==='Login');
 if(!b)return false;b.click();return true;
}
export function scrollToBottom(){window.scrollTo(0,document.body.scrollHeight);}
// Port of the Market app's scripts/smallcase_extract.js (same rules, same failure mode: returns
// nothing rather than guessing). Rows are elements with a class token named "constituent"
// (StocksWeights__constituent before Dec 2026, StocksAndSegments-module__constituent__<hash>
// after), so a renamed module or new hash still matches while "constituents-count" does not.
// Functions here run inside the page, so each one carries its own copy of the match.
export function extractSmallcase(){
 const txt=document.body.innerText.replace(/\s+\n/g,'\n');
 const pick=re=>{const m=txt.match(re);return m?m[1].trim():null;};
 const num=v=>{const f=parseFloat(String(v).replace(/,/g,''));return f===f?f:null;};
 const stocks=[];
 for(const el of [...document.querySelectorAll('[class*="constituent"]')].filter(e=>[...e.classList].some(c=>/(^|__)constituent(__|$)/.test(c)))){
  const m=el.textContent.trim().match(/^(.+?)([\d]+(?:\.\d+)?)$/);if(!m)continue;
  let segment=null;const group=el.parentElement;if(group){const head=group.textContent.trim().match(/^([A-Za-z &-]+?)[\d]+(?:\.\d+)?/);if(head)segment=head[1].trim();}
  stocks.push({name:m[1].trim(),weight:num(m[2]),segment});
 }
 return {id:(location.pathname.match(/smallcase\/([A-Z0-9_]+)/i)||[])[1]||null,name:pick(/\n([^\n]+?)\nSubscribed\n/)||pick(/^([^\n]+?)\nManaged by/m),publisher:pick(/Managed by ([^\n]+)/),
  subscribed:/\bSubscribed\b/.test(txt),last_rebalance:pick(/Last Rebalance\n([^\n]+)/),next_rebalance:pick(/Next Rebalance\n([^\n]+)/),stocks};
}
export function probePnl(){
 const text=document.body?.innerText||'';
 return {ready:/Realised P&L|Select date range/.test(text)&&/Download/.test(text),pin:/Groww PIN|Enter PIN|Forgot Groww PIN/i.test(text),signedOut:/\bLog ?in\b|\bSign ?up\b/i.test(text)&&!/Realised P&L/.test(text)};
}
export function probeReports(){
 const text=document.body?.innerText||'';
 // The profile sidebar always lists "Change Groww PIN": only an actual PIN prompt counts.
 const pin=/Enter (your )?(Groww )?PIN|Forgot (Groww )?PIN/i.test(text);
 // With the report list on screen, hidden boxes or stray words elsewhere on the page are not a sign-in
 // step. Without it, a visible password or code box (no PIN prompt) or a captcha is one.
 const ready=/Dividend report/i.test(text);
 const boxes=[...document.querySelectorAll('input[type=password],input[autocomplete="one-time-code"]')].filter(e=>e.getClientRects().length);
 const challenge=!pin&&!ready&&(boxes.length>0||/captcha|enter.*otp|verification code/i.test(text));
 return {ready,download:/\bDownload\b/.test(text),pin,challenge,rejected:/incorrect pin|invalid pin|wrong pin/i.test(text),signedOut:/\bLog ?in\b|\bSign ?up\b/i.test(text)&&!ready};
}

// What a failed reports page looked like: its path, fixed yes/no words and counts. Never page text.
export function describeReports(){
 const text=document.body?.innerText||'',has=re=>re.test(text),count=s=>[...document.querySelectorAll(s)].filter(e=>e.getClientRects().length).length;
 const control=re=>[...document.querySelectorAll('a,button,[role="button"]')].some(e=>e.getClientRects().length&&re.test(e.textContent.trim()));
 return {path:location.pathname,length:text.length,logInText:has(/\bLog ?in\b/i),logInButton:control(/^(log ?in|login\/(sign ?up|register))$/i),signUpText:has(/\bSign ?up\b/i),
  logOut:has(/\bLog ?out\b/i),reports:has(/\bReports?\b/i),holdingStatement:has(/Holding/i),profitLoss:has(/P&L|Profit/i),dividendWord:has(/Dividend/i),
  passwordBoxes:count('input[type=password]'),codeBoxes:count('input[autocomplete="one-time-code"]')};
}

const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function openTab(chromeApi,url,windowId){return chromeApi.tabs.create({url,active:false,...(Number.isInteger(windowId)?{windowId}:{})});}
async function run(chromeApi,tabId,func,args=[]){const r=await chromeApi.scripting.executeScript({target:{tabId},func,args});return r[0]?.result;}
async function loaded(chromeApi,tabId,host){const t=await chromeApi.tabs.get(tabId);return t.status==='complete'&&t.url?.startsWith(host)?t:null;}

export async function captureSmallcase(chromeApi,id,{delay=pause,timeoutMs=90000,windowId,now=Date.now}={}){
 const tab=await openTab(chromeApi,SMALLCASE_URL(id),windowId);
 try{
  const deadline=now()+timeoutMs;let tabbed=false,stable=0,previous=-1,loginClicked=false;
  while(now()<deadline){
   await delay(1500);const t=await chromeApi.tabs.get(tab.id);if(t.status!=='complete'||!/^https:\/\/(smallcases\.)?groww\.in\//.test(t.url||''))continue;
   const p=await run(chromeApi,tab.id,probeSmallcase);if(!p)continue;
   // smallcase signs in through Groww (OAuth using this profile's Groww session): click its Login once.
   if(p.consent)return {id,error:'SMALLCASE_CONSENT_REQUIRED'};if(p.growwSignedOut)return {id,error:'AUTH_REQUIRED'};
   if(p.host!=='smallcases.groww.in')continue;
   if(p.signedOut){if(loginClicked)return {id,error:'SMALLCASE_AUTH_REQUIRED'};loginClicked=true;await run(chromeApi,tab.id,clickSmallcaseLogin);await delay(4000);continue;}
   if(p.notSubscribed)return {id,error:'SMALLCASE_NOT_SUBSCRIBED'};
   // After sign-in smallcase may land on another page; return to the constituents page.
   if(loginClicked&&!t.url.includes('/smallcase/')){await chromeApi.tabs.update(tab.id,{url:SMALLCASE_URL(id)});continue;}
   if(!p.ready)continue;
   if(!tabbed){await run(chromeApi,tab.id,clickText,['Stocks & Weights']);tabbed=true;await delay(3000);await run(chromeApi,tab.id,clickText,['Understood']);continue;}
   await run(chromeApi,tab.id,scrollToBottom);
   if(p.rows&&p.rows===previous){if(++stable>=2){
    const page=await run(chromeApi,tab.id,extractSmallcase),total=(page?.stocks||[]).reduce((t,s)=>t+(s.weight||0),0);
    // Weights that do not add up mean a partial read; a partial read would understate every target.
    if(!page?.stocks?.length||Math.abs(total-100)>1.5)return {id,error:'SMALLCASE_PARTIAL'};
    return {id,page:{...page,id}};
   }}else stable=0;previous=p.rows;
  }
  return {id,error:'SMALLCASE_TIMEOUT'};
 }finally{await chromeApi.tabs.remove(tab.id).catch(()=>{});}
}

export async function capturePnl(chromeApi,{delay=pause,timeoutMs=150000,windowId,now=Date.now}={}){
 const tab=await openTab(chromeApi,PNL_URL,windowId);let listener;
 try{
  const deadline=now()+timeoutMs;let clickedAt=0,downloadId=null;
  // The file name is often unknown when a download is created; claim the first download that
  // starts after our click and check its final name once it completes.
  listener=item=>{if(clickedAt&&downloadId===null)downloadId=item.id;};chromeApi.downloads.onCreated.addListener(listener);
  while(now()<deadline){
   await delay(1500);
   if(downloadId!==null){
    const [item]=await chromeApi.downloads.search({id:downloadId});
    if(item?.state==='complete')return /PnL.*\.xlsx$/i.test(item.filename||'')?{path:item.filename,downloadId}:{error:'PNL_UNEXPECTED_FILE'};
    if(item?.state==='interrupted')return {error:'PNL_DOWNLOAD_FAILED'};continue;
   }
   if(clickedAt){if(now()-clickedAt>30000)return {error:'PNL_DOWNLOAD_NOT_STARTED'};continue;}
   if(!await loaded(chromeApi,tab.id,'https://groww.in/'))continue;
   const p=await run(chromeApi,tab.id,probePnl);
   if(p.pin||p.signedOut)return {error:'AUTH_REQUIRED'};
   if(p.ready){await delay(2000);if(await run(chromeApi,tab.id,clickText,['Download']))clickedAt=now();}
  }
  return {error:'PNL_TIMEOUT'};
 }finally{if(listener)chromeApi.downloads.onCreated.removeListener(listener);await chromeApi.tabs.remove(tab.id).catch(()=>{});}
}
// Reports page → "Dividend report" → Download. The PDF is claimed the same way as the P&L workbook.
// `unlock` (given only when the collector allows it) returns the saved PIN; it is typed at most once.
export async function captureDividends(chromeApi,{delay=pause,timeoutMs=150000,windowId,now=Date.now,unlock=null,keepFailedTab=false}={}){
 const tab=await openTab(chromeApi,REPORTS_URL,windowId);let listener,keep=false;
 // Shown while it works: in a hidden tab of the minimized window the page did not load for every account.
 const show=async()=>{try{const t=await chromeApi.tabs.update(tab.id,{active:true});await chromeApi.windows.update(t.windowId,{state:'normal',focused:true});}catch{}};
 await show();
 // A run asked for by hand leaves the failed page open, to be looked at.
 const failed=async error=>{const seen=await run(chromeApi,tab.id,describeReports).catch(()=>null)||{unreadable:true};if(keepFailedTab){keep=true;await show();}return {error,seen};};
 try{
  const deadline=now()+timeoutMs;let opened=0,clickedAt=0,downloadId=null,enteredAt=0,signedOutAt=0;
  listener=item=>{if(clickedAt&&downloadId===null)downloadId=item.id;};chromeApi.downloads.onCreated.addListener(listener);
  while(now()<deadline){
   await delay(1500);
   if(downloadId!==null){
    const [item]=await chromeApi.downloads.search({id:downloadId});
    if(item?.state==='complete')return /Dividend[^\\/]*\.pdf$/i.test(item.filename||'')?{path:item.filename,downloadId}:await failed('DIVIDENDS_UNEXPECTED_FILE');
    if(item?.state==='interrupted')return await failed('DIVIDENDS_DOWNLOAD_FAILED');continue;
   }
   if(clickedAt){if(now()-clickedAt>30000)return await failed('DIVIDENDS_DOWNLOAD_NOT_STARTED');continue;}
   if(!await loaded(chromeApi,tab.id,'https://groww.in/'))continue;
   const p=await run(chromeApi,tab.id,probeReports);
   if(enteredAt&&p.rejected)return await failed('PIN_REJECTED');
   if(p.pin){
    if(enteredAt){if(now()-enteredAt>10000)return await failed('PIN_REJECTED');continue;}
    if(!unlock)return await failed('PIN_REQUIRED');
    let pin=await unlock();try{const result=await run(chromeApi,tab.id,fillPinInPage,[pin]);if(result?.error)return await failed(result.error);}finally{pin=null;}
    enteredAt=now();opened=0;continue;
   }
   // A page still loading can show "Log in" before its content: only a lasting one means signed out.
   if(p.signedOut||p.challenge){signedOutAt||=now();if(now()-signedOutAt>6000)return await failed(p.challenge?'DIVIDENDS_VERIFICATION':'AUTH_REQUIRED');continue;}
   signedOutAt=0;
   if(!p.ready)continue;
   // Open the dividend panel once, then wait for its Download button.
   if(!opened){if(await run(chromeApi,tab.id,clickText,['Dividend report']))opened=now();continue;}
   if(now()-opened<3000||!p.download)continue;
   if(await run(chromeApi,tab.id,clickText,['Download']))clickedAt=now();
  }
  return await failed('DIVIDENDS_TIMEOUT');
 }finally{if(listener)chromeApi.downloads.onCreated.removeListener(listener);if(!keep)await chromeApi.tabs.remove(tab.id).catch(()=>{});}
}
// After the collector has read the workbook: delete it from disk and from Chrome's download list.
export async function discardDownload(chromeApi,downloadId){
 if(!Number.isInteger(downloadId))return;try{await chromeApi.downloads.removeFile(downloadId);}catch{}try{await chromeApi.downloads.erase({id:downloadId});}catch{}
}
