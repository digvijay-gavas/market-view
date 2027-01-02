import {bmRows} from './bm.js';
import {DriveDashboardCache,READ_SCOPE,CACHE_SCOPE,makeDriveCache,cacheAge,reuseSharedCache} from './drive-cache.js';
import {oauthConfig,PRICE_PROXY_URL} from './config.js';
import {LivePrices,LIVE_MODES,applyQuotes,holdingItems} from './live-prices.js';
import {PriceLog} from './price-log.js';
import {HISTORY_FILE,validHistory,historySeries,chartGeometry,RANGES,rangeStart,availableRanges} from './history.js';
import {comparisons,places} from './compare.js';
import {TRENDS_FILE,validTrends,dmaGap,trendGeometry,holdingBar,bmTargetShare} from './trends.js';
import {raceScale,raceProgress,shortAgo,accountColors,donutSlices,ACCOUNT_COLORS,OTHER_COLOR} from './charts.js';
import {decryptClientId,forgetUnlock} from './pin.js';
import {amountCover,LeaveLock} from './privacy.js';
import {swipeCards} from './swipe.js';
import {RefreshSchedule} from './refresh.js';
import {ANALYSIS_FILE,STATUS_FILE,analysisAges,statusLine,stockLine,validAnalysis,PARTS} from './analysis.js';
import {COMMENTS_FILE,validComments,notesFor,addNote,removeNote,saveComments,saveDriveFile,setPlan,planFor} from './comments.js';
import {hasPasskey,removePasskey,passkeySupported,createPasskey,openPasskey,savePasskey} from './passkey.js';
import {SIGNALS_FILE,PUSH_FILE,SIGNAL_WORDS,validSignals,minutesAgo,aiWords} from './signals.js';
import {ringButton,ringIcon,fillRingCard,drawMap} from './analysis-view.js';
import {holdingPeriod,periodLabel,dayFromTrend,groupHoldings,matchCore,validCore,CORE_FILE} from './holding-detail.js';
import {GROUPS_FILE,validGroups,matchGroups,planetName} from './groups.js';
import {samePortfolio} from './cache.js';
import {savedCache,readSide,loadSide} from './saved.js';
import {BackStack} from './back.js';
import {shortMoney,split,ringArcs,todayMove} from './home.js';
import {bubbleActions,setupBubble} from './bubble.js';
import {buildPortfolio,numeric} from './model.js';
import {DriveReader,folderId,mapLimit} from './drive.js';
import {VisitTracker,UsageLog,summarize,duration,deviceKind,VIEW_NAMES,FEATURE_NAMES} from './usage.js';
import {restoreClientId,saveClientId,restoreSelection,saveSelection,restoreCore,saveCore,restoreChart,saveChart} from './preferences.js';
import {restoreSession,saveSession,clearSession} from './session.js';
import {watchForUpdates} from './shared-update.js';
const $=id=>document.getElementById(id);
$('client-id').value=oauthConfig?'':restoreClientId();
$('client-id').addEventListener('input',()=>{if(!oauthConfig)saveClientId($('client-id').value.trim());});
const day=d=>new Date(d+'T00:00:00Z').toLocaleDateString('en-IN',{day:'numeric',month:'short',timeZone:'UTC'});
const money=x=>numeric(x)?new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(x):'Unavailable';
const pct=x=>numeric(x)?`${x>=0?'+':''}${x.toFixed(2)}%`:'—';
const number=x=>numeric(x)?new Intl.NumberFormat('en-IN',{maximumFractionDigits:3}).format(x):'—';
const stamp=x=>x?new Date(x).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'}):'Unknown';
const text=(tag,value,cls)=>{const e=document.createElement(tag);e.textContent=value;if(cls)e.className=cls;return e;};
let reader=null,token=null,expiry=0,expireTimer=null,controller=null,store=null,selectedRoot=null,generation=0,busy=false;
let bmFilter='all',cloudCache=null,cacheSavedAt=null,cacheMessage='';
let activeView='overview',currentWarnings=[],sessionRemembered=false,portfolioCache=null,selectedAccounts=null,selectionRoot=null;
const loading=(message,value=0)=>{$('load-progress').hidden=false;$('loading-bar').value=value;status(message);};
// The status line shows progress and errors; once a dashboard is on screen routine messages
// ("checked metadata…") go only to the Status tab.
let statusError=false;
const status=(message,error=false)=>{statusError=error;$('status').textContent=message;$('status').classList.toggle('error',error);$('status').hidden=Boolean(store)&&!error&&!busy;const log=document.getElementById('status-log');if(log)log.textContent=message||'—';updateStatusDot();};
// Tab dot: red for errors (load failure, prices nobody could supply), amber for data warnings.
function updateStatusDot(){
 const dot=document.getElementById('status-dot');if(!dot)return;
 const level=statusError||live.error||unpricedNow().length?'error':currentWarnings.length?'warn':'';
 dot.hidden=!level;dot.className='tab-dot '+level;dot.title=level==='error'?'Errors: see Status':level==='warn'?currentWarnings.length+' data warning'+(currentWarnings.length===1?'':'s'):'';
}
// Missed live prices split into those the PC collector's saved price covers and those with none.
function savedPrice(slug){return Boolean(store?.snapshots.some(s=>s.tables?.holdings?.some(r=>String(r.groww_slug).toLowerCase()===slug&&typeof r.ltp==='number'&&r.ltp>0)));}
function unpricedNow(){return (live.missed||[]).filter(s=>!savedPrice(s));}
let priceLog=null;
// Each live fetch is logged to market-view-data/_price-log (only when this login may write to Drive).
function logPrices(entry){
 const rootId=store?.root?.id;if(!cloudCache||!rootId)return;
 if(priceLog?.drive!==cloudCache||priceLog.rootId!==rootId)priceLog=new PriceLog({drive:cloudCache,rootId});
 priceLog.add(entry);
}
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')priceLog?.flush().catch(()=>{});});
// Family usage log (market-view-data/_usage, see usage.js): one visit per page load, saved to this
// member's own file every 2 minutes and when the page is hidden. It has its own Drive client without
// the load's abort signal, so Disconnect does not cancel the last save.
let visit=null,usageLog=null,freshSignIn=false,usageSaved='',usageDocs=null,usageLoadedAt=0,usageMember=null,usagePage=0;
const used=(feature,detail)=>visit?.use(feature,detail);
function startVisit(){
 const rootId=store?.root?.id;if(!cloudCache||!token||!rootId)return;
 if(usageLog?.rootId!==rootId){usageLog=new UsageLog({drive:new DriveDashboardCache(token,{writeEnabled:cloudCache.writeEnabled}),rootId,mapLimit});usageDocs=null;usageMember=null;}
 if(!visit){visit=new VisitTracker({device:deviceKind(),signIn:freshSignIn,view:activeView});freshSignIn=false;saveVisit();}
}
function saveVisit(){
 if(!visit||!usageLog?.canWrite)return Promise.resolve(false);
 const s=visit.snapshot(),key=s.activeMs+':'+visit.version;if(key===usageSaved)return Promise.resolve(true);usageSaved=key;
 return usageLog.save(s).catch(()=>false);
}
setInterval(()=>{if(document.visibilityState==='visible')saveVisit();},120000);
document.addEventListener('visibilitychange',()=>{visit?.visible(document.visibilityState==='visible');if(document.visibilityState==='hidden')saveVisit();});
window.addEventListener('pagehide',()=>saveVisit());
for(const type of ['pointerdown','keydown','wheel','touchstart'])addEventListener(type,()=>visit?.touch(),{passive:true,capture:true});
async function loadUsage(force=false){
 if(!usageLog){renderUsage();return;}
 if(!force&&usageDocs&&Date.now()-usageLoadedAt<60000){renderUsage();return;}
 const log=usageLog;usageLoadedAt=Date.now();$('usage-note').textContent='Loading family activity…';$('usage-reload').disabled=true;
 try{await saveVisit();const docs=await log.loadAll();if(log===usageLog){usageDocs=docs;renderUsage();}}
 catch(error){if(log===usageLog){usageDocs=null;$('usage-note').textContent='Family activity unavailable: '+(error?.message||error);}}
 finally{$('usage-reload').disabled=false;}
}
const ICONS={overview:'M4 11l8-7 8 7v9H4z',holdings:'M5 7h14M5 12h14M5 17h14',allocation:'M12 3a9 9 0 1 0 9 9h-9zM15 3.5A9 9 0 0 1 20.5 9H15z',data:'M5 19V9M12 19V5M19 19v-7',about:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 8v5M12 16h.01',phone:'M8 3h8v18H8zM11 18h2',desktop:'M3 5h18v11H3zM8 20h8M12 16v4'};
function icon(name){const e=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS('http://www.w3.org/2000/svg','path');for(const [k,v] of [['viewBox','0 0 24 24'],['width','15'],['height','15'],['class','ico'],['role','img'],['aria-label',VIEW_NAMES[name]||name]])e.setAttribute(k,v);p.setAttribute('d',ICONS[name]||ICONS.about);e.append(p);return e;}
// Each member is a bar of time in the app; a visit is the tabs opened, with minutes under each.
function renderUsage(){
 const body=$('usage-members'),list=$('usage-recent');body.replaceChildren();list.replaceChildren();$('usage-pages').replaceChildren();
 if(!usageLog||!usageDocs){$('usage-note').textContent=usageLog?'Loading family activity…':'Open after the dashboard loads.';$('usage-recent-title').textContent='Recent visits';return;}
 const s=summarize(usageDocs),me=usageLog.user?.id;
 $('usage-note').textContent=!s.members.length?'No visits logged yet.':!usageLog.canWrite?'Your visits are not saved: this sign-in is read-only.':usageLog.lastError?'Your latest visit could not be saved.':'';
 const max=Math.max(1,...s.members.map(m=>m.activeMs));
 for(const m of s.members){
  const row=text('button','','usage-member'),face=text('i',m.name.slice(0,1).toUpperCase(),'member-face'),mid=text('span','','member-mid'),track=text('span','','side-track'),fill=text('i');row.type='button';
  fill.style.width=(m.activeMs/max*100).toFixed(1)+'%';track.append(fill);
  const top=text('span','','member-line');top.append(text('strong',m.name+(m.id===me?' (you)':'')),text('span',m.lastSeen?ago(m.lastSeen):'—','fine'));
  const bottom=text('span','','member-line');bottom.append(track,text('span',duration(m.activeMs),'fine'));mid.append(top,bottom);
  row.append(face,mid,icon(m.devices.includes('phone')?'phone':'desktop'));
  row.title=[m.email,m.visits+' visits',m.topFeatures.map(([k,v])=>(FEATURE_NAMES[k]||k)+' ×'+v).join(', ')].filter(Boolean).join(' · ');
  row.setAttribute('aria-pressed',String(usageMember===m.id));row.addEventListener('click',()=>{usageMember=usageMember===m.id?null:m.id;usagePage=0;renderUsage();});body.append(row);
 }
 const visits=s.recent.filter(v=>!usageMember||v.memberId===usageMember),size=8;
 $('usage-recent-title').textContent=usageMember?'Visits by '+(s.members.find(m=>m.id===usageMember)?.name||'member'):'Recent visits';
 usagePage=pageControls('usage-pages',usagePage,Math.ceil(visits.length/size),page=>{usagePage=page;renderUsage();});
 for(const v of visits.slice(usagePage*size,(usagePage+1)*size)){
  const li=document.createElement('li'),head=text('div','','member-line'),tabs=text('div','','visit-tabs');
  head.append(text('strong',v.member+(v.signIn?' · sign-in':'')),text('span',stamp(v.start),'fine'));
  for(const [k,ms] of Object.entries(v.views).filter(([,ms])=>ms>=1000).sort((a,b)=>b[1]-a[1])){const t=text('span','');t.append(icon(k),text('span',duration(ms),'fine'));tabs.append(t);}
  if(!tabs.children.length)tabs.append(text('span','No active time','fine'));
  li.title=[v.device,Object.entries(v.features).map(([k,n])=>(FEATURE_NAMES[k]||k)+' ×'+n).join(', '),Object.keys(v.holdings).length?'opened '+Object.keys(v.holdings).join(', '):''].filter(Boolean).join(' · ');
  li.append(icon(v.device==='phone'?'phone':'desktop'),head,tabs);list.append(li);
 }
 if(!visits.length)list.append(text('li','No visits in the log yet.','fine'));
}
$('open-usage').addEventListener('click',()=>{$('usage-dialog').showModal();loadUsage();});
$('usage-reload').addEventListener('click',()=>loadUsage(true));
const live=new LivePrices({endpoint:PRICE_PROXY_URL,items:()=>store?holdingItems(store.snapshots):[],onLog:logPrices,onChange:renderLive});
let liveView={source:null,version:-1,snapshots:null},liveRendered=0;
// Live quotes overlay the loaded snapshots in memory only; store (and the Drive/browser caches) keep saved prices.
function liveSnapshots(){if(!store||!live.quotes.size)return null;if(liveView.source!==store.snapshots||liveView.version!==live.version)liveView={source:store.snapshots,version:live.version,snapshots:applyQuotes(store.snapshots,live.quotes)};return liveView.snapshots;}
const ago=at=>{const s=Math.max(0,(Date.now()-Date.parse(at))/1000);return s<60?'just now':s<3600?Math.floor(s/60)+'m ago':s<86400?Math.floor(s/3600)+'h ago':Math.floor(s/86400)+'d ago';};
// One compact line replaces the long freshness sentence: how old prices and positions are.
function freshnessTimes(){
 if(!store)return {};const selected=selectedSnapshots(),progressive=(store.progressiveSources||[]).filter(s=>selected.some(a=>a.partition===s.account));
 const positions=progressive.map(s=>s.positionsAt).concat(selected.filter(s=>!progressive.some(p=>p.account===s.partition)).map(s=>s.captured_at||s.confirmedAt)).filter(Boolean).sort()[0];
 const saved=progressive.map(s=>s.pricesFrom).filter(Boolean).sort()[0]||positions;
 return {positions,prices:live.lastAt&&live.quotes.size?live.lastAt:saved,livePrices:Boolean(live.lastAt&&live.quotes.size)};
}
function renderAgo(){
 const t=freshnessTimes(),parts=[];
 if(t.prices)parts.push((t.livePrices?'Live prices ':'Prices ')+ago(t.prices));
 if(t.positions)parts.push('Positions '+ago(t.positions));
 if(live.remaining!=null)parts.push(live.remaining+' left');
 if(live.note)parts.push(live.note);if(live.error)parts.push(live.error);
 const missed=live.missed||[],none=unpricedNow();
 if(t.livePrices&&missed.length>none.length)parts.push((missed.length-none.length)+' from PC prices');
 if(none.length)parts.push(none.length+' without a price');
 if(!live.enabled)parts.push('Live prices off');
 $('live-status').textContent=parts.join(' · ');$('live-status').classList.toggle('error',Boolean(live.error)||none.length>0);
 const src=document.getElementById('live-sources');if(src)src.textContent=live.lastLog?Object.entries(live.lastLog.bySource).map(([k,n])=>n+' from '+({yahoo:'Yahoo Finance',groww:'Groww'}[k]||k)).concat(missed.length?[(missed.length-none.length)+' from PC saved prices'+(none.length?', '+none.length+' without a price ('+none.join(', ')+')':'')]:[]).join(' · ')+' — '+stamp(live.lastLog.at):'Not fetched in this visit.';
 updateStatusDot();
 renderAge();
 $('live-status').title=[t.prices&&'Prices: '+stamp(t.prices)+(t.livePrices?' (live overlay, not saved)':''),t.positions&&'Positions: '+stamp(t.positions),live.lastLog&&'Last live fetch: '+(Object.entries(live.lastLog.bySource).map(([k,n])=>k+' '+n).join(', ')||'none')+(live.lastLog.failed.length?', saved '+live.lastLog.failed.length:'')].filter(Boolean).join('\n');
}
function renderLive(){
 for(const b of $('live-mode').children){b.setAttribute('aria-checked',String(b.dataset.mode===live.mode));b.disabled=!live.enabled;}
 $('live-fetch').disabled=!live.enabled||live.busy||!store;$('live-fetch').classList.toggle('spinning',live.busy);
 renderAgo();
 if(liveRendered!==live.version){liveRendered=live.version;render();}
}
function clearData() {
  $('load-progress').hidden=true;document.documentElement.classList.remove('initial-loading');
  bmFilter='all';cloudCache=null;cacheSavedAt=null;cacheMessage='';$('cache-state').textContent='—';$('status').hidden=false;
  generation++;selectionRoot=null;selectedAccounts=null;controller?.abort();controller=null;reader=null;store=null;selectedRoot=null;busy=false;live.clear();$('live-bar').hidden=true;$('age').hidden=true;$('account-quick').hidden=true;document.documentElement.classList.remove('show-details');$('topbar-pill').hidden=false;
  $('dashboard').hidden=true;$('folder-panel').hidden=true;
  document.documentElement.classList.remove('app-loaded');currentWarnings=[];showView('overview');
  for(const id of ['analysis-race','history-chart'])$(id).replaceChildren();history=null;historyRoot=null;trends=null;groupList=null;analysis=null;comments=null;analysisStatus=null;signalDoc=null;$('bell').hidden=true;$('bell-dialog').close();$('analysis-state').textContent='—';$('holdings-map').replaceChildren();$('ring-dialog').close();
  $('back-portfolio').hidden=true;
  for(const id of ['positions','stats','allocation','largest','race','bm-weights','warnings','folder-results'])$(id).replaceChildren();
  $('account-options').replaceChildren();$('accounts-dialog').close();$('account-chip').hidden=true;$('menu-dashboard').hidden=true;$('folder-id').value='';$('search').value='';document.documentElement.classList.remove('searching');$('freshness').textContent='';$('store-name').textContent='Portfolio';
  $('bm-note').textContent='';
  $('holdings-title').textContent='Holdings';
  for(const id of ['refresh','load-folder','find-folders'])$(id).disabled=false;
}
let wipes=0;
// Google access ending (hourly, or before a new sign-in) leaves the saved screen up (ARC-0010).
function endSession(message) {
  saveVisit();visit=null;usageLog=null;usageDocs=null;usageMember=null;usageSaved='';renderUsage();
  refreshSchedule.stop();clearTimeout(expireTimer);clearSession();keepForPasskey(null);
  generation++;controller?.abort();controller=null;reader=null;cloudCache=null;busy=false;token=null;expiry=0;sessionRemembered=false;historyRoot=null;
  $('load-progress').hidden=true;document.documentElement.classList.remove('initial-loading');
  for(const id of ['refresh','load-folder','find-folders','connect'])$(id).disabled=false;
  $('folder-panel').hidden=true;$('connect-panel').hidden=false;$('disconnect').hidden=!store;
  if(store){$('dashboard').hidden=false;$('alerts-on').disabled=true;}
  signedOutView(Boolean(store));status(message);
}
function signedOutView(saved){document.documentElement.classList.toggle('saved-view',saved);$('connect').querySelector('span').textContent=saved?'Sign in to update':'Continue with Google';}
// Disconnect by choice: also forget the copy this device kept.
function disconnect(message='Disconnected. Portfolio data has been cleared.') {
  wipes++;endSession(message);
  const clientId=$('client-id').value.trim();if(clientId)(portfolioCache||savedCache(clientId)).clear();portfolioCache=null;
  clearData();signedOutView(false);$('disconnect').hidden=true;status(message);
}
// Disconnect by choice also asks Google which account next time.
$('disconnect').addEventListener('click',()=>{closeAppMenu();signedInBefore(false);try{localStorage.removeItem(ACCOUNT_KEY);}catch{}disconnect();});
// The logo opens a small menu (Disconnect lives there to keep the top bar compact).
$('menu-close').addEventListener('click',()=>{closeAppMenu();$('brand-button').focus();});
$('menu-help').addEventListener('click',()=>{closeAppMenu();$('open-help').click();});
$('menu-lock').addEventListener('click',()=>lockApp());
function closeAppMenu(){$('app-menu').hidden=true;$('brand-button').setAttribute('aria-expanded','false');}
$('brand-button').addEventListener('click',event=>{event.stopPropagation();if($('disconnect').hidden){location.href='./';return;}const open=$('app-menu').hidden;$('app-menu').hidden=!open;$('brand-button').setAttribute('aria-expanded',String(open));if(open)[...$('app-menu').querySelectorAll('[role=menuitem]')].find(b=>b.offsetParent)?.focus();});
document.addEventListener('click',event=>{if(!$('app-menu').hidden&&!event.target.closest('.app-menu'))closeAppMenu();});
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('app-menu').hidden){closeAppMenu();$('brand-button').focus();}});
// The account used last on this device, so Google need not ask which one. Disconnect forgets it.
const ACCOUNT_KEY='marketView.account';
const lastAccount=()=>{try{return localStorage.getItem(ACCOUNT_KEY)||'';}catch{return '';}};
async function rememberAccount(accessToken){
 try{const reply=await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)',{headers:{Authorization:'Bearer '+accessToken}});const email=(await reply.json())?.user?.emailAddress;if(email&&signedInBefore())localStorage.setItem(ACCOUNT_KEY,email);}catch{}
}
$('connect').addEventListener('click',()=>{
  // Every authorization is an account switch boundary. Clear old data before opening Google.
  endSession('Opening Google account selection…');
  const clientId=$('client-id').value.trim();
  if(!/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId))return status('Enter the public client ID of a Google Web application OAuth client.',true);
  if(!window.google?.accounts?.oauth2)return status('Google Identity Services did not load. Check your connection or browser content blocker, then try again.',true);
  $('connect').disabled=true;const attempt=generation;
  const client=google.accounts.oauth2.initTokenClient({client_id:clientId,scope:READ_SCOPE+' '+CACHE_SCOPE,include_granted_scopes:false,...(signedInBefore()&&lastAccount()?{login_hint:lastAccount()}:{}),
    callback:response=>{
      leaveLock.end();
      if(attempt!==generation)return;
      $('connect').disabled=false;
      if(response.error||!response.access_token)return status('Google authorization was not completed. Try connecting again.',true);
      if(!google.accounts.oauth2.hasGrantedAllScopes(response,READ_SCOPE)&&!google.accounts.oauth2.hasGrantedAllScopes(response,CACHE_SCOPE))return status('Drive read-only permission is required to read the existing store.',true);
      activateSession({clientId,accessToken:response.access_token,expiresAt:Date.now()+Number(response.expires_in||3600)*1000,rootId:selectedRoot||'',sharedCacheWriter:google.accounts.oauth2.hasGrantedAllScopes(response,CACHE_SCOPE)});freshSignIn=true;signedInBefore(true);rememberAccount(response.access_token);offerPasskey();
      status('Connected. Finding your Market data…');openSaved();
    },error_callback:()=>{leaveLock.end();if(attempt===generation){$('connect').disabled=false;status('The Google popup was closed or blocked. Allow popups and try again.',true);}}
  });
  leaveLock.begin();
  try {client.requestAccessToken({prompt:signedInBefore()?'':'select_account'});}catch{ leaveLock.end();$('connect').disabled=false;status('Could not open Google authorization. Check this site’s authorized JavaScript origin in Google Cloud.',true); }
});
async function action(work) {
  if(busy)return;
  if(!reader||Date.now()>=expiry){endSession('Connect to Google Drive to continue.');return;}
  const attempt=generation;busy=true;
  document.documentElement.classList.toggle('initial-loading',!store);loading('Finding your saved portfolio…',5);
  for(const id of ['refresh','load-folder','find-folders'])$(id).disabled=true;
  try {await work(attempt);}catch(e){if(attempt!==generation||e.name==='AbortError')return;if(e.authExpired)endSession(e.message);else {if(!store)$('folder-panel').hidden=false;status(e.message||'Could not load Drive data.',true);}}
  finally{if(attempt===generation){busy=false;$('load-progress').hidden=true;document.documentElement.classList.remove('initial-loading');for(const id of ['refresh','load-folder','find-folders'])$(id).disabled=false;}}
}
function displayStore(result,id,views){
 if(views)calculations.set(result,new Map(views));
 store=result;selectedRoot=id;
 if(selectionRoot!==id){selectedAccounts=restoreSelection($('client-id').value.trim(),id);coreKeys=restoreCore($('client-id').value.trim(),id);selectionRoot=id;}
 renderAccountPicker();
 folderSheet(false);$('folder-panel').hidden=true;$('folder-results').replaceChildren();render();loadHistory();startVisit();
}
function cacheStatus(message){cacheMessage=message;$('cache-state').textContent=((cacheSavedAt?'Dashboard cached '+cacheAge(cacheSavedAt)+' · ':'')+message)||'—';}
async function openFolder(id,force=false) {
 if(busy)return false;
 let succeeded=false;
 if(selectedRoot!==id){folderSheet(false);refreshSchedule.stop();live.clear();store=null;cacheSavedAt=null;$('dashboard').hidden=true;$('back-portfolio').hidden=true;}
 await action(async attempt=>{
  const cache=portfolioCache,drive=reader,cloud=cloudCache;
  let cached=await cache?.get('portfolio:'+id),saved=null;
  if(attempt!==generation)return;
  const publish=async()=>{
   const views=calculations.get(store)||new Map();
   if(!views.has('null'))views.set('null',buildPortfolio(store.snapshots,store.dividends,'',store.reports||[],store.smallcases||[]));
   await cloud.save(id,makeDriveCache(store,views));
  };
  try{
   const root=await drive.get('/files/'+encodeURIComponent(id),{fields:'id,name,mimeType,trashed',supportsAllDrives:'true'});
   if(root.trashed||root.mimeType!=='application/vnd.google-apps.folder')throw Object.assign(new Error('Source folder unavailable.'),{accessDenied:true});
   if(attempt!==generation)return;
   try{saved=await cloud.load(id);}catch(error){if(error.authExpired||error.name==='AbortError')throw error;}
   if(attempt!==generation)return;
   if(saved&&(!cached||Date.parse(saved.store.loadedAt)>=Date.parse(cached.loadedAt))){cached=saved.store;cacheSavedAt=saved.savedAt;}else if(cached)saved=null;
   if(cached){displayStore(cached,id,saved?.views);cacheSavedAt=cacheSavedAt||cached.loadedAt;cacheStatus('Checking snapshot metadata in background…');$('load-progress').hidden=true;}
   else status('Loading saved portfolio files…');
   let signature=await drive.snapshotSignature(id);if(attempt!==generation)return;
   if(reuseSharedCache(cached?{store:cached}:null,{signature})){
    if(cloud.writeEnabled&&!reuseSharedCache(saved,{signature}))await publish();
    if(attempt!==generation)return;
    await cache?.set('portfolio:'+id,cached);if(attempt!==generation)return;
    rememberSession();succeeded=true;refreshSchedule.succeeded();cache?.set('last',id);
    cacheStatus(saved?'Shared cache · snapshot inputs unchanged.':'Saved calculation · snapshot inputs unchanged.');
    status('Checked snapshot metadata. Reused the existing calculations.');return;
   }
   if(saved&&!cloud.writeEnabled&&!force){
    rememberSession();succeeded=true;refreshSchedule.succeeded();
    cacheStatus('New snapshots available · waiting for an editor to update the shared cache.');
    status('Showing dated shared cache. Refresh snapshots can calculate a local view now.');return;
   }
   const read=()=>drive.load(id,(message,value)=>{if(attempt===generation&&!cached)loading(message,value);});
   let result=await read();if(attempt!==generation)return;
   let after=await drive.snapshotSignature(id);if(attempt!==generation)return;
   // If collection raced this read, retry using cached bodies and do not publish a mixed set.
   if(signature!==after){signature=after;result=await read();if(attempt!==generation)return;after=await drive.snapshotSignature(id);if(attempt!==generation)return;}
   result.sourceSignature=signature&&signature===after?signature:null;
   await cache?.set('portfolio:'+id,result);if(attempt!==generation)return;
   if(!cached||!samePortfolio(cached,result))displayStore(result,id);else{store.loadedAt=result.loadedAt;store.sourceSignature=result.sourceSignature;render();}
   rememberSession();succeeded=true;refreshSchedule.succeeded();cacheSavedAt=result.loadedAt;cache?.set('last',id);
   status('Calculated current snapshot set. Saved capture prices; no live quotes.');
   if(cloud.writeEnabled&&result.sourceSignature){
    try{await publish();if(attempt===generation)cacheStatus('Shared cache saved for this snapshot set.');}
    catch(error){if(attempt!==generation)return;if(error.authExpired||error.name==='AbortError')throw error;cacheStatus(error.cacheReadOnly?'Calculated · a folder editor must publish the shared cache.':'Calculated · shared cache save failed; retry on refresh.');}
   }else cacheStatus(!result.sourceSignature?'Sources changed or revision metadata missing · not published.':'Calculated locally · an editor can publish this snapshot set for everyone.');
  }catch(error){
   if(attempt!==generation)throw error;if(error.authExpired)throw error;
   if(error.accessDenied){store=null;$('dashboard').hidden=true;document.documentElement.classList.remove('app-loaded');await cache?.clear();portfolioCache=savedCache($('client-id').value.trim());drive.cache=portfolioCache;cacheSavedAt=null;history=trends=analysis=comments=analysisStatus=signalDoc=coreList=groupList=null;}
   else if(cached&&store){cacheStatus('Update failed · showing dated cached data. Retry with Refresh snapshots.');status('Showing saved dashboard; Drive check failed.',true);return;}
   throw error;
  }
 });return succeeded;
}
async function findFolders(openUnique=false){
 let target=null;const started=generation;
 await action(async attempt=>{
  status('Finding folders named market-data…');const folders=await reader.findStores();if(attempt!==generation)return;
  $('folder-results').replaceChildren();
  for(const folder of folders){const button=text('button',`${folder.name} · ${folder.id.slice(-6)}`);button.addEventListener('click',()=>openFolder(folder.id));$('folder-results').append(button);}
  if(openUnique&&folders.length===1)target=folders[0].id;
  status(folders.length?`Found ${folders.length} folder(s). Choose the intended store. If names repeat, use its exact Drive link.`:'No folder named market-data found. Paste a folder link shared with this Google account.');
 });
 if(target&&started===generation)await openFolder(target);
}
$('find-folders').addEventListener('click',()=>findFolders());
$('load-folder').addEventListener('click',()=>{try{openFolder(folderId($('folder-id').value));}catch(e){status(e.message,true);}});
$('refresh').addEventListener('click',()=>{closeAppMenu();used('refresh');historyRoot=null;if(selectedRoot)openFolder(selectedRoot,true);});
$('live-mode').replaceChildren(...LIVE_MODES.map(m=>{const b=text('button',m.short);b.type='button';b.dataset.mode=m.id;b.setAttribute('role','radio');b.title=m.label+(m.max?` (stops after ${m.max})`:'');b.addEventListener('click',()=>{used('live-mode');live.setMode(m.id);});return b;}));
setInterval(()=>{if(store)renderAgo();},30000);
$('live-fetch').addEventListener('click',()=>{used('live');live.fetchNow();});
renderLive();
// With a portfolio on screen the folder choice is a sheet over it; on a first run it is the page.
function folderSheet(on){$('folder-panel').classList.toggle('as-sheet',on);if(on){$('folder-current').textContent=store.root.name+' · in use ✓';}$('folder-current').hidden=!on;}
$('change-folder').addEventListener('click',()=>{closeAppMenu();if(!token||!store)return;folderSheet(true);$('folder-panel').hidden=false;$('back-portfolio').hidden=false;});
$('back-portfolio').addEventListener('click',()=>{if(store){folderSheet(false);$('folder-panel').hidden=true;$('dashboard').hidden=false;}});
$('search').addEventListener('input',renderPositions);$('search').addEventListener('change',()=>{if($('search').value)used('search');});
document.addEventListener('visibilitychange',()=>{if(token&&Date.now()>=expiry)endSession('Google access expired. Connect again.');});
window.addEventListener('pageshow',event=>{if(event.persisted&&token&&Date.now()>=expiry-10000)endSession('Google access expired. Connect again to continue.');});
const calculations=new WeakMap();
function current(){const liveSnaps=liveSnapshots(),owner=liveSnaps||store;let accounts=calculations.get(owner);if(!accounts){accounts=new Map();calculations.set(owner,accounts);}const key=JSON.stringify(selectedAccounts);if(!accounts.has(key))accounts.set(key,buildPortfolio(liveSnaps||store.snapshots,store.dividends,selectedAccounts??'',store.reports||[],store.smallcases||[]));return accounts.get(key);}
// Overview history (written daily by the collector). Loaded once per folder, after the dashboard.
let history=null,historyRoot=null,historyMetric='multiple',historyRange='All',trends=null,analysis=null,comments=null,analysisStatus=null,signalDoc=null,openSignals=null;
let {place:historyPlace,currency:historyCurrency,hidden}=restoreChart();const hiddenLines=new Set(hidden);
// The collector's files. The saved copy is drawn first; one listing then says which have changed,
// and those are downloaded side by side and drawn as each arrives (ARC-0010).
const quietly=(valid,doc)=>{try{return doc?valid(doc):null;}catch{return null;}};
const SIDE={
 [HISTORY_FILE]:d=>{history=quietly(validHistory,d);},
 [TRENDS_FILE]:d=>{trends=quietly(validTrends,d);},          // closes and 200 DMA for the mini charts
 [ANALYSIS_FILE]:d=>{analysis=quietly(validAnalysis,d);},    // how each business is doing (ARC-0007)
 [STATUS_FILE]:d=>{analysisStatus=d;},
 [COMMENTS_FILE]:d=>{comments=d?quietly(validComments,d):{notes:[],plans:[]};},
 [SIGNALS_FILE]:d=>{signalDoc=quietly(validSignals,d);},
 [CORE_FILE]:d=>{coreList=quietly(validCore,d);},            // the Market app's Core watchlist
 [GROUPS_FILE]:d=>{groupList=quietly(validGroups,d);},       // satellite groups (ARC-0005)
};
let sidePaint=0;
function paintSide(){
 if(sidePaint)return;
 sidePaint=requestAnimationFrame(()=>{sidePaint=0;if(!store)return;renderHistory();showSignals();renderPositions();renderCoreSat(current());});
}
async function fetchSide(rootId,names){
 const drive=cloudCache,mv=await drive.mvFolder(rootId);if(!mv)return;
 await loadSide({drive,folderId:mv.id,rootId,names,saved:portfolioCache,onFile:(name,doc)=>{if(drive===cloudCache&&store?.root?.id===rootId){SIDE[name](doc);paintSide();}}});
}
async function loadHistory(force=false){
 const rootId=store?.root?.id;if(!rootId||!cloudCache||(!force&&historyRoot===rootId))return;historyRoot=rootId;
 try{await fetchSide(rootId,Object.keys(SIDE));}catch{historyRoot=null;}
 if(store?.root?.id===rootId)paintSide();
}
const signedPct=v=>(v>0?'+':'')+v.toFixed(2)+'%';
function renderHistory(){
 const box=$('history-chart');if(!box)return;
 for(const b of $('history-metric').children)b.setAttribute('aria-checked',String(b.dataset.metric===historyMetric));
 const isX=historyMetric==='xirr',fmt=v=>isX?signedPct(v):v.toFixed(3)+'×';
 $('history-title').textContent=isX?'XIRR over time':'Current value ÷ invested';
 if(!history){box.replaceChildren();$('history-sub').textContent='';$('history-note').textContent=historyRoot?'No history yet. The collector builds it after each daily capture.':'Loading history…';return;}
 const all=historySeries(history,selectedAccounts,historyMetric),ranges=availableRanges(all.points);if(!ranges.includes(historyRange))historyRange='All';
 // The chosen range sets the start; every comparison starts at the portfolio's value that day (ARC-0006).
 const start=rangeStart(all.points,RANGES.find(([k])=>k===historyRange)?.[1]),s={...all,points:all.points.filter(p=>p.date>=start)};
 const range=$('history-range');range.replaceChildren(...ranges.map(k=>{const b=text('button',k);b.type='button';b.setAttribute('role','radio');b.dataset.range=k;b.setAttribute('aria-checked',String(k===historyRange));return b;}));range.hidden=ranges.length<2;
 if(!places(history.realEstate).includes(historyPlace))historyPlace='All India';
 const lines=isX?[]:comparisons(history,s.points,historyPlace,historyCurrency),shown=lines.filter(l=>!hiddenLines.has(l.id));
 // A line's published part and its estimate are separate paths; they share the joining point.
 const parts=shown.flatMap(l=>{const first=l.points.findIndex(p=>p.estimate);return first<0?[{id:l.id,points:l.points}]:[{id:l.id,points:l.points.slice(0,first)},{id:l.id,estimate:true,points:l.points.slice(Math.max(0,first-1))}];});
 const w=Math.max(280,Math.round(box.clientWidth||640)),g=chartGeometry(s.points,{base:isX?0:1,width:w,height:Math.max(150,Math.round(box.clientHeight||Math.min(220,w*0.42))),others:parts.map(p=>p.points)});
 const legend=$('history-legend');legend.replaceChildren();
 if(lines.length){
  const own=text('span');own.append(text('i','','race-key h-key-line'),'Value ÷ invested');legend.append(own);
  for(const l of lines){const label=text('label',''),tick=document.createElement('input');tick.type='checkbox';tick.dataset.line=l.id;tick.checked=!hiddenLines.has(l.id);label.append(tick,text('i','','race-key h-key-'+l.id),l.label);legend.append(label);}
  if(shown.some(l=>l.id==='sp500')){
   const pick=document.createElement('select');pick.id='history-currency';pick.setAttribute('aria-label','S&P 500 currency');
   for(const [value,name] of [['inr','S&P in ₹'],['usd','S&P in $']])pick.add(new Option(name,value,false,value===historyCurrency));legend.append(pick);
  }
  if(shown.some(l=>l.id==='estate')){
   const pick=document.createElement('select');pick.id='history-place';pick.setAttribute('aria-label','Real estate place');
   for(const name of places(history.realEstate))pick.add(new Option(name,name,false,name===historyPlace));legend.append(pick);
  }
 }
 if(!g){box.replaceChildren();$('history-sub').textContent='';$('history-note').textContent=all.reason||'Not enough history yet.';return;}
 const last=s.points.at(-1);
 $('history-sub').textContent=fmt(last.value)+' on '+day(last.date)+' · since '+day(s.points[0].date)+shown.map(l=>{const v=l.points.at(-1).value;return numeric(v)?' · '+l.label+' '+fmt(v):'';}).join('');
 const NS='http://www.w3.org/2000/svg',el=(name,attrs,text)=>{const e=document.createElementNS(NS,name);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(text!=null)e.textContent=text;return e;};
 const svg=el('svg',{viewBox:`0 0 ${g.width} ${g.height}`,class:'history-svg',role:'img','aria-label':$('history-title').textContent+': '+$('history-sub').textContent});
 for(const t of g.ticks){svg.append(el('line',{x1:g.pad.l,x2:g.width-g.pad.r,y1:t.y,y2:t.y,class:t.base?'h-zero':'h-grid'}),el('text',{x:g.pad.l-6,y:t.y+3,class:'h-axis','text-anchor':'end'},isX?(t.v>0?'+':'')+t.v+'%':t.v.toFixed(2)+'×'));}
 for(const m of g.months)svg.append(el('text',{x:m.x,y:g.height-6,class:'h-axis','text-anchor':'middle'},m.d.slice(5,7)==='01'?m.d.slice(0,4):new Date(m.d+'T00:00:00Z').toLocaleString('en-IN',{month:'short',timeZone:'UTC'})));
 parts.forEach((p,i)=>{if(g.series[i].path)svg.append(el('path',{d:g.series[i].path,class:'h-other h-'+p.id+(p.estimate?' h-estimate':'')}));});
 svg.append(el('path',{d:g.path,class:'h-line'}));
 const cross=el('line',{class:'h-cross',y1:g.pad.t,y2:g.height-g.pad.b,visibility:'hidden'}),dot=el('circle',{r:4,class:'h-dot',visibility:'hidden'});svg.append(cross,dot);
 const tip=document.createElement('div');tip.className='history-tip';tip.hidden=true;
 const move=event=>{
  const r=svg.getBoundingClientRect(),x=(event.clientX-r.left)/r.width*g.width;let i=0;for(let k=1;k<g.xy.length;k++)if(Math.abs(g.xy[k][0]-x)<Math.abs(g.xy[i][0]-x))i=k;
  const [px,py]=g.xy[i],p=s.points[i];for(const [k,v] of [['x1',px],['x2',px]])cross.setAttribute(k,v);dot.setAttribute('cx',px);dot.setAttribute('cy',py);cross.setAttribute('visibility','visible');dot.setAttribute('visibility','visible');
  const others=shown.map(l=>{const q=l.points[i];return numeric(q?.value)?' · '+l.label+' '+fmt(q.value)+(q.estimate?' (estimate)':''):'';}).join('');
  tip.hidden=false;tip.textContent=day(p.date)+' · '+fmt(p.value)+others+(p.invested?' · '+money(p.current)+' of '+money(p.invested):'')+(p.coverage!=null&&p.coverage<0.95?' · '+Math.round(p.coverage*100)+'% of cost has lots':'');
  tip.style.left=Math.min(Math.max(0,px/g.width*r.width-80),r.width-170)+'px';
 };
 svg.addEventListener('pointermove',move);svg.addEventListener('pointerdown',move);svg.addEventListener('pointerleave',()=>{tip.hidden=true;for(const e of [cross,dot])e.setAttribute('visibility','hidden');});
 box.replaceChildren(svg,tip);
  // The chart speaks for itself; only an estimate's source is worth a line.
  $('history-note').textContent=shown.some(l=>l.id==='estate')?'Real estate: '+historyPlace+', '+shown.find(l=>l.id==='estate').source+'; dashed is an estimate.':'';
}
// The chart fills its box (the overview fits the screen), so redraw when the box changes size.
let historySize='';new ResizeObserver(()=>{const b=$('history-chart'),k=Math.round(b.clientWidth/24)+'x'+Math.round(b.clientHeight/24);if(history&&k!==historySize){historySize=k;renderHistory();}}).observe($('history-chart'));
$('history-legend').addEventListener('change',event=>{
 const {id,value,checked,dataset}=event.target;
 if(dataset.line){used('range');if(checked)hiddenLines.delete(dataset.line);else hiddenLines.add(dataset.line);}else if(id==='history-place')historyPlace=value;else if(id==='history-currency')historyCurrency=value;else return;
 saveChart({hidden:[...hiddenLines],place:historyPlace,currency:historyCurrency});
 renderHistory();
 if(dataset.line)$('history-legend').querySelector('[data-line="'+dataset.line+'"]')?.focus();
});
$('history-range').addEventListener('click',event=>{const b=event.target.closest('[data-range]');if(!b)return;used('range');historyRange=b.dataset.range;renderHistory();});
$('history-metric').addEventListener('click',event=>{const b=event.target.closest('[data-metric]');if(!b)return;used('metric');historyMetric=b.dataset.metric;renderHistory();});
function selectedSnapshots(){return store.snapshots.filter(s=>selectedAccounts===null||selectedAccounts.includes(s.partition));}
function render() {
  if(!store)return;const p=current();$('dashboard').hidden=false;document.documentElement.classList.add('app-loaded');$('store-name').textContent=store.root.name;
  const selected=selectedSnapshots();
  const dates=[...new Set(selected.map(s=>s.as_of||'unknown'))].sort();
  // Price and position age now live in the top bar; only the empty-selection hint stays here.
  $('freshness').textContent=selected.length?'':'No accounts selected';$('freshness').hidden=Boolean(selected.length);
  $('live-bar').hidden=false;$('topbar-pill').hidden=true;renderLive();
  const warnings=[...store.warnings];
  if(dates.length>1)warnings.push('Combined totals mix capture dates; see each account below.');
  if(p.incomplete)warnings.push(`${p.incomplete} holding(s) have missing value or cost inputs. Affected totals and weights are unavailable.`);
  if(p.dividendAccounts.length&&p.dividendAccounts.length<p.accounts.length)warnings.push('Dividend coverage is partial: some selected accounts have no saved dividend reports.');
  for(const x of p.xirrExcluded||[])warnings.push(`XIRR leaves out ${x.name} (${x.account}): ${x.reason}.`);
  for(const x of p.xirrAdjusted||[])warnings.push(`XIRR uses Groww's invested ${money(x.invested)} for ${x.name} (${x.account}); its P&L lots say ${money(x.lotCost)} (shares credited into Groww, e.g. grey-market or transfer). Lot dates are kept.`);
  currentWarnings=warnings;
  updateStatusDot();$('status').hidden=!statusError&&!busy;
  renderHistory();
  renderHome();
  renderDetails();
  renderPositions();
}
function renderHome(){
 if(!store)return;const p=current(),box=$('stats'),NS='http://www.w3.org/2000/svg';box.replaceChildren();
 const el=(name,attrs,content)=>{const e=document.createElementNS(NS,name);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(content!=null)e.textContent=content;return e;};
 const parts=split(p),length=2*Math.PI*84,svg=el('svg',{viewBox:'0 0 200 200',class:'home-ring',role:'img','aria-label':'Current value '+money(p.value)+(numeric(p.pnl)?', unrealised '+money(p.pnl):'')+parts.map(x=>', '+x.label+' '+(x.share*100).toFixed(0)+'%').join('')});
 svg.append(el('circle',{cx:100,cy:100,r:84,class:'ring-track'}));
 for(const arc of ringArcs(parts,length))svg.append(el('circle',{cx:100,cy:100,r:84,class:'ring-'+arc.id,'stroke-dasharray':arc.dash+' '+length,'stroke-dashoffset':arc.offset,transform:'rotate(-90 100 100)'}));
 const tone=p.pnl<0?'ring-loss':'ring-gain';
 svg.append(el('text',{x:100,y:96,class:'ring-value'},shortMoney(p.value)));
 if(numeric(p.pnl))svg.append(el('text',{x:100,y:118,class:tone},(p.pnl<0?'▼ ':'▲ ')+shortMoney(Math.abs(p.pnl))),el('text',{x:100,y:136,class:tone+' ring-pct'},pct(p.returnPct)));
 const key=text('div','','home-key');
 for(const x of parts){const item=text('span','');item.append(text('i','','ring-'+x.id),text('span',x.label+' '+shortMoney(x.value)+' · '+(x.share*100).toFixed(0)+'%'));key.append(item);}
 box.append(svg,key);
 const live=liveSignals(),count=(kind,ok)=>live.filter(([,s])=>s.plan===kind&&(s.signal.ai?.agree===true)===ok).length;
 const marks=[['▲ ',count('buy',true),' buy','sig-buy'],['▼ ',count('exit',true),' exit','sig-exit'],['△ ',live.filter(([,s])=>s.signal.ai?.agree!==true).length,' unconfirmed','sig-wait']].filter(m=>m[1]);
 if(marks.length){const strip=text('button','','home-signals');strip.type='button';strip.append(...marks.map(([mark,n,word,cls])=>text('span',mark+n+word,cls)),text('span','›','sig-more'));strip.addEventListener('click',()=>$('bell').click());box.append(strip);}
 const today=todayMove(p.positions,dayInfo),tiles=text('div','','home-tiles');
 for(const [label,value,tone,shown] of [['Invested',shortMoney(p.cost),'',true],['XIRR',pct(p.xirr),p.xirr<0?'loss':'gain',numeric(p.xirr)],['Today',pct(today),today<0?'loss':'gain',numeric(today)],['Dividends',shortMoney(p.dividends),'',numeric(p.dividends)]]){
  if(!shown)continue;const tile=text('div','','home-tile');tile.append(text('small',label),text('strong',value,tone));tiles.append(tile);
 }
 box.append(tiles);
}
// One dot and an age instead of two sentences; a tap shows them.
function renderAge(){
 const t=freshnessTimes(),age=$('age');age.hidden=!t.prices;if(!t.prices)return;
 const old=Date.now()-Date.parse(t.positions||t.prices)>3*864e5||Date.now()-Date.parse(t.prices)>3*864e5;
 age.classList.toggle('old',old||Boolean(live.error)||unpricedNow().length>0);
 age.querySelector('span').textContent=ago(t.prices).replace(' ago','');age.title=$('live-status').title;
}
$('age').addEventListener('click',()=>$('age').setAttribute('aria-expanded',String(document.documentElement.classList.toggle('show-details'))));
let openHolding=null,holdingReturn=null;
// The BM target as a share of the whole portfolio, for the mark on a holding's weight bar.
function targetOf(r,p){const bm=p.positions.filter(x=>x.bmState==='member'&&numeric(x.value)).reduce((a,x)=>a+x.value,0)||null;return bmTargetShare(r.bmTarget,bm,p.value);}
function showHolding(r,from,{quiet=false}={}){if(!quiet)used('holding',r.name);const p=current();openHolding=r.key;holdingReturn=from;shownHolding={r,from};fillHoldingDialog(r,p,p.value,targetOf(r,p));const d=$('holding-dialog');if(!d.open)d.showModal();}
// The Holding and Analysis cards of one company: each opens on its own, and a swipe or tap swaps them.
// Both cards are on screen while one slides over to the other. The incoming one is marked "peek"
// until it is chosen, so Back and the usage counts do not see it before then.
let sliding=false;
function slideCard(which){
 if(!shownHolding||sliding)return null;
 const {r,from}=shownHolding,ring=which==='ring';
 const next=$(ring?'ring-dialog':'holding-dialog'),now=$(ring?'holding-dialog':'ring-dialog');
 if(next.open||!now.open||ring&&!analysis?.stocks.has(r.key))return null;
 sliding=true;next.classList.add('peek');
 if(ring)openRing(r,from,{quiet:true});else showHolding(r,from,{quiet:true});
 const width=innerWidth,side=ring?1:-1,full=now.offsetWidth>=width-1;
 // Only what is under the top moves; the top of the card in front stays where it is.
 const body=d=>$(d.id+'-body'),bodies=[body(now),body(next)];next.scrollTop=0;
 const place=dx=>{if(!full)return;bodies[0].style.transform=`translateX(${dx}px)`;bodies[1].style.transform=`translateX(${dx+side*width}px)`;};
 const glide=on=>{for(const b of bodies)b.style.transition=on?'transform .22s ease-out':'';};
 const underline=to=>{for(const b of now.querySelectorAll('.card-switch button'))b.setAttribute('aria-pressed',String(b.dataset.card===to));};
 place(0);
 return {
  move:dx=>place(dx),
  end(commit){
   const done=()=>{
    const gone=commit?now:next;if(commit){next.classList.remove('peek');used(ring?'ring':'holding',r.name);}
    gone.close();next.classList.remove('peek');glide(false);for(const b of bodies)b.style.transform='';underline(ring?'holding':'ring');sliding=false;
   };
   if(!full||matchMedia('(prefers-reduced-motion:reduce)').matches)return done();
   if(commit)underline(which);
   glide(true);place(commit?-side*width:0);setTimeout(done,230);
  }
 };
}
// A tap on the other card's name slides there too.
function showCard(which){
 const slide=slideCard(which);if(slide)requestAnimationFrame(()=>requestAnimationFrame(()=>slide.end(true)));
}
for(const [dialog,other] of [['holding-dialog','ring'],['ring-dialog','holding']]){
 const d=$(dialog);
 for(const b of d.querySelectorAll('.card-switch button'))b.addEventListener('click',()=>showCard(b.dataset.card));
 swipeCards(d,{side:other==='ring'?1:-1,begin:()=>slideCard(other)});
}
function renderPositions(){
 if(!store)return;const p=current(),query=$('search').value;
 const rows=bmRows(p,bmFilter,query);$('positions').replaceChildren();
 const pending=p.accounts.length?(p.bm.pending||[]).length:0,removed=p.positions.filter(r=>r.bmState==='removed').length,missing=(p.bm.pending||[]).filter(r=>r.bmState==='missing').length;
 for(const [filter,label,count]of [['all','All',p.positions.length],['bm','BM',p.bm.matched+pending||0],['missing','Not held',p.accounts.length?missing:0],['removed','Removed',removed]]){
  const b=$('filter-'+filter);b.textContent=label+' '+count;b.setAttribute('aria-pressed',String(bmFilter===filter));
 }
 const dayMax=Math.min(10,Math.max(3,...rows.filter(r=>!r.placeholder).map(r=>Math.abs(dayInfo(r)?.pct??0))));
 const total=p.value,bmValue=p.positions.filter(r=>r.bmState==='member'&&numeric(r.value)).reduce((a,r)=>a+r.value,0)||null;
 const target=r=>bmTargetShare(r.bmTarget,bmValue,total);
 const scale=Math.max(...[...p.positions,...rows].map(r=>Math.max(numeric(r.value)?r.value:0,numeric(r.cost)?r.cost:0)/(numeric(total)&&total>0?total:1)*100),...rows.map(r=>target(r)||0))*1.06;
 // Three lines a row (VB-027): name and value, what was put in and its return, then weight,
 // the 200-day chart and today's move as a bar. Exact figures are in the tap card.
 for(const r of rows){
  const tr=document.createElement('div');tr.className='holding-row '+r.bmState;
  tr.tabIndex=0;tr.setAttribute('role','button');tr.setAttribute('aria-haspopup','dialog');
  const slot=text('div','','holding-ring'),name=text('div','','holding-name'),title=text('div','','holding-title');title.append(text('strong',r.name));
  if(r.bmState!=='other'){
   const label={member:'BM',missing:'Not held',unresolved:'Match unclear',removed:'Removed'}[r.bmState];
   title.append(text('span',label,'bm-badge '+r.bmState));
  }
  const entries=analysis?.stocks.get(r.key);
  if(entries){
   slot.append(ringButton(entries.at(-1),priceGap(r),r.name,from=>openRing(r,from),planMark(r)));
   if(entries.at(-1).flag)title.append(text('span',entries.at(-1).flag,'ring-flag'));
  }
  const first=text('div','','holding-line');first.append(title);
  if(!r.placeholder)first.append(text('strong',shortMoney(r.value),'holding-value'));
  name.append(first);
  if(!r.placeholder){
   const second=text('div','','holding-line holding-money'),tone=r.pnl<0?'loss':'gain';
   second.append(text('span',number(r.quantity)+' qty · in '+shortMoney(r.cost)),text('span',(r.pnl>0?'+':'')+shortMoney(r.pnl)+' · '+(numeric(r.returnPct)?(r.returnPct>=0?'+':'')+r.returnPct.toFixed(1)+'%':'—'),tone));
   const third=text('div','','holding-line holding-foot'),weight=text('span','','holding-weight'),trend=text('span','','trend-cell'),dayCell=text('span','','day-cell');
   weightBar(weight,r,total,scale,target(r));weight.append(text('small',numeric(r.weight)?r.weight.toFixed(1)+'%':'—'));
   trendChart(trend,r);dayBar(dayCell,dayInfo(r),dayMax);
   third.append(weight,trend,dayCell);name.append(second,third);
  }
  if(r.bmState==='unresolved'||r.placeholder)name.append(text('small',r.bmState==='unresolved'?'Needs an exact instrument match':'Not held in selected accounts','fine'));
  if(r.removedSince)name.append(text('small','Absent from BM since '+r.removedSince.slice(0,10),'fine'));
  tr.append(slot,name);
  const show=()=>showHolding(r,tr);
  tr.addEventListener('click',show);tr.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();show();}});
  $('positions').append(tr);
  // Live prices re-render the table: keep an open detail card in step with it.
  if(openHolding===r.key&&$('holding-dialog').open)fillHoldingDialog(r,p,total,target(r));
 }
 if(!rows.length){const empty=text('p',!p.accounts.length?'Choose one or more accounts.':bmFilter==='removed'&&!p.bm.historyAvailable?'Removal history unavailable. Publish an older BM capture to identify removed holdings.':'No matching entries.','fine holding-empty');$('positions').append(empty);}
 $('holdings-title').textContent=bmFilter==='all'?'Holdings · '+p.positions.length:'BM · '+rows.length;
 $('bm-note').hidden=bmFilter==='all';
 $('bm-note').textContent=p.bm.available?`BM rebalance ${p.bm.asOf||'unknown'} · saved ${stamp(p.bm.capturedAt)}. Faint white line: the BM target as a share of the whole portfolio. ${p.bm.historyAvailable?'Removed badges use saved membership history.':'No older BM capture: removals cannot be identified.'}`:p.bm.reason;
 renderMap(rows);
}
// The business analysis: a ring on each row, its own card, and the named map of the same rows.
const priceGap=r=>dmaGap(trends?.stocks.get(r.key),numeric(r.value)&&r.quantity>0?r.value/r.quantity:null);
let stopRing=null,ringReturn=null,asMap=false;
// The owner's plan for the holding, as the ring shows it. No rule for "time has come" is set yet.
const signalReady=(slug,plan)=>{const s=signalDoc?.stocks.get(slug);return s?.plan===plan&&s.signal?.ai?.agree===true;};
const signalWaiting=(slug,plan)=>{const s=signalDoc?.stocks.get(slug);return s?.plan===plan&&Boolean(s.signal)&&s.signal.ai?.agree!==true;};
const planMark=r=>{const plan=planFor(comments?.plans,r.key);return plan?{plan,ready:signalReady(r.key,plan),waiting:signalWaiting(r.key,plan)}:null;};
function openRing(r,from,{quiet=false}={}){
 if(!quiet)used('ring',r.name);ringReturn=from;shownHolding={r,from};stopRing?.();$('ring-menu').hidden=true;
 stopRing=fillRingCard({head:$('ring-dialog-head'),body:$('ring-dialog-body')},{name:r.name,entries:analysis.stocks.get(r.key),gap:priceGap(r),notes:notesPanel(r),signals:openSignals={state:()=>({checkedAt:signalDoc?.checkedAt,stock:signalDoc?.stocks.get(r.key)}),ready:plan=>signalReady(r.key,plan),waiting:plan=>signalWaiting(r.key,plan),reload:refreshSignals}});
 cardHead($('ring-dialog-head'),r);
 const d=$('ring-dialog');if(!d.open)d.showModal();
}
// Notes are hidden when they could not be read, so a save never starts from a file that was not seen.
function notesPanel(r){
 if(comments===null||!cloudCache)return null;
 const change=async fn=>{const mv=await cloudCache.mvFolder(store.root.id);if(!mv)throw new Error('NO_FOLDER');comments=validComments(await saveComments(cloudCache,mv.id,fn));};
 return {list:()=>notesFor(comments.notes,r.key),plan:()=>planFor(comments.plans,r.key),
  setPlan:async plan=>{await change(doc=>setPlan(doc,{slug:r.key,plan}));renderPositions();},canWrite:cloudCache.writeEnabled===true,
  add:(text,general)=>change(doc=>addNote(doc,{slug:r.key,text,general})),remove:id=>change(doc=>removeNote(doc,id))};
}
// What the collector PC's 5-minute check found (ARC-0008). A failed read keeps what was shown.
async function loadSignals(rootId){
 try{await fetchSide(rootId,[SIGNALS_FILE]);}catch{}
 showSignals();
}
// The bell beside the logo: a dot for a signal not yet opened, and a page listing them (ARC-0008).
const seenAt=()=>{try{return localStorage.getItem('marketView.signalsSeen')||'';}catch{return '';}};
const liveSignals=()=>[...signalDoc?.stocks||[]].filter(([slug,s])=>s.signal&&planFor(comments?.plans,slug)===s.plan);
function showSignals(){
 $('bell').hidden=!signalDoc;
 renderHome();
 $('bell-dot').hidden=!liveSignals().some(([,s])=>(s.signal.ai?.at||s.signal.since||'')>seenAt());
 if($('bell-dialog').open)drawBell();
 showAlertsSetting();
}
function drawBell(){
 const rows=new Map(store?current().positions.map(r=>[r.key,r]):[]),live=liveSignals();
 const nameOf=slug=>rows.get(slug)?.name||signalDoc.stocks.get(slug)?.name||slug;
 const opens=(b,slug)=>{const r=rows.get(slug);b.type='button';if(r&&analysis?.stocks.has(slug))b.addEventListener('click',()=>{$('bell-dialog').close();openRing(r,$('bell'));});else b.disabled=true;return b;};
 const arrow=kind=>text('i',kind==='buy'?'↑':'↓','sig-arrow '+(kind==='buy'?'sig-buy':'sig-exit'));
 // A card a signal: the dot is the price against the level (middle), within the zone the signal holds in.
 const card=([slug,s])=>{
  const sig=s.signal,agreed=sig.ai?.agree===true,b=opens(text('button','','signal-card'+(agreed?' agreed-'+sig.kind:'')),slug),head=text('span','','signal-head'),who=text('span','','signal-who');
  who.append(text('strong',nameOf(slug)),text('small',(sig.kind==='buy'?'Buy':'Exit')+(sig.since?' · '+minutesAgo(sig.since):'')));
  head.append(arrow(sig.kind),who,text('span',sig.ai?agreed?'Confirmed':'Unconfirmed':'Not checked','chip-note'));
  const track=text('span','','level-track'),level=sig.level?.price;
  if(numeric(s.price)&&numeric(level)&&level>0){const dot=text('i','','level-dot '+(sig.kind==='buy'?'dot-buy':'dot-exit'));dot.style.left=(50+Math.max(-1,Math.min(1,(s.price/level-1)/.06))*46).toFixed(1)+'%';track.append(text('i','','level-mid'),dot);}
  const foot=text('span','','signal-foot');foot.append(text('span',sig.why,'fine'),text('span',numeric(level)?'level ₹'+level.toLocaleString('en-IN'):'','fine'));
  b.append(head,track,foot);b.title=aiWords(sig.ai)+(sig.ai?.why?': '+sig.ai.why:'');return b;
 };
 const current_=new Set(live.map(([slug,s])=>slug+s.signal.since));
 const past=(signalDoc?.history||[]).filter(h=>!current_.has(h.slug+h.at)).slice(-10).reverse().map(h=>{const b=opens(text('button','','bell-item bell-old'),h.slug);b.append(arrow(h.kind),text('strong',nameOf(h.slug)+' · '+(h.kind==='buy'?'buy':'exit')),text('span',minutesAgo(h.at),'fine'));b.title=h.why;return b;});
 $('bell-checked').textContent=signalDoc?.checkedAt?'Checked '+minutesAgo(signalDoc.checkedAt):'The PC has not checked yet';
 $('bell-list').replaceChildren(...(live.length?live.map(card):[text('p','No signal right now.','fine')]),...(past.length?[text('h4','Earlier'),...past]:[]));
}
$('bell-alerts').addEventListener('click',()=>$('alerts-on').click());
$('bell').addEventListener('click',()=>{
 drawBell();$('bell-dialog').showModal();
 try{localStorage.setItem('marketView.signalsSeen',new Date().toISOString());}catch{}
 $('bell-dot').hidden=true;
});
$('bell-close').addEventListener('click',()=>$('bell-dialog').close());
$('bell-dialog').addEventListener('click',e=>{if(e.target===e.currentTarget)$('bell-dialog').close();});
// Always shown: when alerts cannot be turned on here, it says why.
function showAlertsSetting(){
 const why=!('serviceWorker' in navigator)||!('PushManager' in window)?'This browser has no support for push alerts.'
  :!cloudCache?'Sign in to Google first.'
  :cloudCache.writeEnabled!==true?'This sign-in cannot save to Drive. Disconnect, sign in again and allow the file access it asks for.'
  :!signalDoc?.publicKey?'Not ready: the alert key from the collector PC could not be read yet.':'';
 $('alerts-row').hidden=false;$('alerts-on').disabled=Boolean(why);showAlertsState();
 if(why||$('alerts-on').dataset.blocked)$('alerts-state').textContent=why;
 $('alerts-on').dataset.blocked=why?'1':'';
}
async function alertSubscription(){
 if(!('serviceWorker' in navigator)||!('PushManager' in window)||Notification.permission!=='granted')return null;
 return await (await navigator.serviceWorker.getRegistration('./src/'))?.pushManager.getSubscription()||null;
}
function mirrorAlerts(){const main=$('alerts-on'),copy=$('bell-alerts');copy.setAttribute('aria-checked',main.getAttribute('aria-checked'));copy.disabled=main.disabled;$('bell-alerts-why').textContent=$('alerts-state').textContent;}
new MutationObserver(mirrorAlerts).observe($('alerts-row'),{attributes:true,childList:true,subtree:true,characterData:true});
async function showAlertsState(){try{$('alerts-on').setAttribute('aria-checked',String(Boolean(await alertSubscription())));}catch{}}
// Off: this device stops receiving, and its address leaves the list the PC reads.
async function alertsOff(subscription){
 const mv=await cloudCache.mvFolder(store.root.id);if(!mv)throw new Error('NO_FOLDER');
 await saveDriveFile(cloudCache,mv.id,PUSH_FILE,doc=>({version:1,subscriptions:(doc?.subscriptions||[]).filter(s=>s.endpoint!==subscription.endpoint)}));
 await subscription.unsubscribe();
}
async function refreshSignals(){if(!store||!cloudCache)return;await loadSignals(store.root.id);renderPositions();openSignals?.repaint?.();}
setInterval(()=>{if(store&&document.visibilityState==='visible')refreshSignals();},60000);
// Not serviceWorker.ready: the worker's scope is src/, so this page is never inside it and ready never resolves.
async function activeWorker(registration){
 for(let i=0;i<50&&!registration.active;i++)await new Promise(resolve=>setTimeout(resolve,200));
 if(!registration.active)throw new Error('WORKER_NOT_ACTIVE');
}
// Turns this device on for alerts: the browser gives a push address, saved where the PC reads it.
$('alerts-on').addEventListener('click',async()=>{
 const button=$('alerts-on'),say=t=>{$('alerts-state').textContent=t;};button.disabled=true;
 try{
  const on=await alertSubscription();
  if(on){await alertsOff(on);return say('Alerts are off for this device.');}
  if(await Notification.requestPermission()!=='granted')return say('Notifications are blocked for this site in the browser.');
  const registration=await navigator.serviceWorker.register('./src/push-sw.js');await activeWorker(registration);
  const key=Uint8Array.from(atob(signalDoc.publicKey.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
  const subscription=(await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key})).toJSON();
  const mv=await cloudCache.mvFolder(store.root.id);if(!mv)throw new Error('NO_FOLDER');
  await saveDriveFile(cloudCache,mv.id,PUSH_FILE,doc=>({version:1,subscriptions:[...(doc?.subscriptions||[]).filter(s=>s.endpoint!==subscription.endpoint),{...subscription,at:new Date().toISOString()}].slice(-10)}));
  say('Alerts are on for this device.');
 }catch(error){say('Alerts could not be turned on: '+(error.name==='AbortError'?'the browser has no push service available (in Brave, allow Google services for push messaging).':'try again.'));}
 finally{button.disabled=false;showAlertsState();}
});

// The switch appears only when there is something to show.
function renderMap(rows){
 const judged=rows.filter(r=>analysis?.stocks.has(r.key));
 renderAnalysisRace();
 if(analysis)$('analysis-state').textContent=statusLine(analysisStatus,analysis.stocks.size,analysisStatus?.held??trends?.stocks.size??rows.length);
 $('holdings-view').hidden=!analysis?.stocks.size;const map=asMap&&!$('holdings-view').hidden;
 $('holdings-table').hidden=map;$('holdings-map').hidden=!map;
 $('show-list').setAttribute('aria-pressed',String(!map));$('show-map').setAttribute('aria-pressed',String(map));
 if(map)drawMap($('holdings-map'),judged.map(r=>({r,name:r.name,entry:analysis.stocks.get(r.key).at(-1),gap:priceGap(r),mark:planMark(r)})),(item,from)=>openRing(item.r,from));
}
for(const [id,map] of [['show-list',false],['show-map',true]])$(id).addEventListener('click',()=>{used('map');asMap=map;renderPositions();});
$('ring-dialog-close').addEventListener('click',()=>$('ring-dialog').close());
const ringMenu=on=>{$('ring-menu').hidden=!on;$('ring-more').setAttribute('aria-expanded',String(on));};
$('ring-more').addEventListener('click',()=>ringMenu($('ring-menu').hidden));
for(const [id,section] of [['ring-sources','ring-sources-box'],['ring-rules','ring-rules-box']])$(id).addEventListener('click',()=>{ringMenu(false);const box=$('ring-dialog-body').querySelector('.'+section);if(box){box.hidden=false;box.scrollIntoView({behavior:'smooth',block:'nearest'});}});
$('ring-key').addEventListener('click',()=>{ringMenu(false);$('open-help').click();});
$('ring-dialog').addEventListener('click',e=>{if(!$('ring-menu').hidden&&!e.target.closest('#ring-menu,#ring-more'))ringMenu(false);});
$('ring-dialog').addEventListener('click',e=>{if(e.target===e.currentTarget)$('ring-dialog').close();});
$('ring-dialog').addEventListener('close',()=>{stopRing?.();stopRing=null;if(ringReturn?.isConnected)ringReturn.focus({preventScroll:true});});
// Portfolio share bar: fill = current value's share, gold line = the share at the average buying
// price (invested ÷ portfolio value), faint white line = BM target. Green beyond the gold line is gain,
// red stripes short of it loss.
function weightBar(cell,r,total,scale,targetShare){
 const b=holdingBar(r.placeholder?null:r.value,r.placeholder?null:r.cost,total,scale,targetShare);if(!b)return;
 const track=text('span','','hbar'),base=text('i','','hbar-fill');base.style.width=(b.mark===null?b.fill:Math.min(b.fill,b.mark)).toFixed(1)+'%';track.append(base);
 if(b.mark!==null&&b.share!==null){
  const lo=Math.min(b.fill,b.mark),hi=Math.max(b.fill,b.mark),seg=text('i','',b.fill>=b.mark?'hbar-gain':'hbar-loss');seg.style.left=lo.toFixed(1)+'%';seg.style.width=(hi-lo).toFixed(1)+'%';
  const mark=text('i','','hbar-cost');mark.style.left=b.mark.toFixed(1)+'%';track.append(seg,mark);
 }
 if(b.target!==null){const t=text('i','','bm-target');t.style.left=b.target.toFixed(1)+'%';track.append(t);}
 track.title=[b.share!==null&&b.share.toFixed(2)+'% of portfolio value',b.costShare!==null&&b.costShare.toFixed(2)+'% at average buying price',b.targetShare!==null&&b.targetShare.toFixed(2)+'% at BM target'].filter(Boolean).join(' · ');cell.append(track);
}
// Today's move for a holding: the live quote's day % when there is one, else the last saved daily
// close as the base (marked "from closes"). null when neither is known: never shown as 0.
function dayInfo(r){
 if(r.placeholder||!numeric(r.value)||!(r.quantity>0))return null;
 if(r.day)return {pct:r.day.pct,amount:r.day.amount,live:true};
 const price=r.value/r.quantity,d=dayFromTrend(trends?.stocks.get(r.key),price);
 return d?{pct:d.pct,amount:r.quantity*(price-d.base),live:false,since:d.since}:null;
}
// Diverging bar around a centre line: green to the right for a gain, red to the left for a loss,
// scaled to ±max % (the same scale for every row, so bars compare); the % is written next to it.
function dayBar(cell,info,max){
 if(!info){cell.append(text('span','—','fine'));return;}
 const track=text('span','','daybar'),fill=text('i','',info.pct<0?'daybar-loss':'daybar-gain'),w=Math.min(50,Math.abs(info.pct)/max*50);
 fill.style[info.pct<0?'right':'left']='50%';fill.style.width=w.toFixed(1)+'%';track.append(fill,text('i','','daybar-mid'));
 cell.title=(info.live?'Live quote':'Last saved close'+(info.since?' ('+info.since+')':''))+' · '+signedPct(info.pct)+(numeric(info.amount)?' · '+money(info.amount):'');
 cell.append(track,text('small',signedPct(info.pct),info.pct<0?'loss':'gain'));
}
const svgEl=(name,attrs={})=>{const el=document.createElementNS('http://www.w3.org/2000/svg',name);for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);return el;};
function trendSvg(t,width,height){
 const g=trendGeometry(t.points,{width,height}),svg=svgEl('svg',{viewBox:`0 0 ${width} ${height}`,class:'trend-svg','aria-hidden':'true'});
 for(const [d,cls] of [[g.dma,'trend-dma'],[g.close,'trend-close']])if(d)svg.append(svgEl('path',{d,class:cls}));
 return svg;
}
// Mini chart: ~6 months of daily closes with the 200-day moving average; % = price vs. that average.
function trendChart(cell,r){
 const t=trends?.stocks.get(r.key);if(!t){cell.title=trends?'No price history':'';cell.append(text('span','—','fine'));return;}
 const price=numeric(r.value)&&r.quantity>0?r.value/r.quantity:null,gap=dmaGap(t,price),last=t.points.at(-1);
 cell.title=`${r.name}: closes ${t.points[0][0]} to ${last[0]}${numeric(last[2])?' · 200 DMA ₹'+last[2].toFixed(2):' · not enough days for a 200 DMA'}`;
 cell.append(trendSvg(t,46,20),text('small',numeric(gap)?(gap>=0?'+':'')+gap.toFixed(0)+'%':'—',numeric(gap)?'':'fine'));
}
// XIRR is per year, so it needs the time behind it: a timeline of the purchase lots (flat marks sized by
// cost) with the cost-weighted average date, and the actual gain so far next to the annualised figure.
function holdFigure(r){
 const h=r.hold,W=520,H=124,P=10,AX=84,t0=Date.parse(h.first+'T00:00:00Z'),t1=Date.parse(h.asOf+'T00:00:00Z'),span=Math.max(1,t1-t0);
 const x=d=>P+(Date.parse(d+'T00:00:00Z')-t0)/span*(W-2*P),maxCost=Math.max(...h.lots.map(l=>l.cost));
 const fig=text('figure','','hold-fig'),sv=svgEl('svg',{viewBox:`0 0 ${W} ${H}`,class:'hold-svg',role:'img','aria-label':`Purchase lots from ${h.first} to ${h.asOf}; average age ${periodLabel(h.avgDays)}`});
 sv.append(svgEl('rect',{x:P,y:AX-1.5,width:W-2*P,height:3,class:'hold-axis'}));
 // Each account has its own colour (the same as in the account allocation), so who bought what is visible.
 const colours=accountColors(allAccountNames()),colourOf=a=>colours.get(a)||OTHER_COLOR;
 const marks=h.lots.map(l=>{const side=6+Math.sqrt(l.cost/maxCost)*20,m=svgEl('rect',{x:x(l.date)-side/2,y:AX-side/2,width:side,height:side,class:'hold-lot'});m.style.fill=colourOf(l.account);sv.append(m);return m;});
 const ax=x(h.avgDate);sv.append(svgEl('rect',{x:ax-1,y:22,width:2,height:84,class:'hold-avg'}));
 const lab=(txt,px,anchor,y)=>{const e=svgEl('text',{x:px,y,'text-anchor':anchor,class:'hold-label'});e.textContent=txt;sv.append(e);};
 lab('avg '+periodLabel(h.avgDays),Math.min(Math.max(ax,50),W-50),'middle',14);lab(day(h.first)+' '+h.first.slice(0,4),P,'start',H-4);lab('today',W-P,'end',H-4);
 // Touching or pointing at the timeline picks the nearest purchase. The readout is always two fixed
 // lines (never wraps), so the layout does not jump while you slide along it.
 const read=text('div','','dc-read hold-read'),cur=svgEl('rect',{y:20,width:1.5,height:88,class:'hold-cur',visibility:'hidden'});sv.append(cur);
 const two=(l1,l2)=>read.replaceChildren(text('div',l1),text('div',l2,'dc-dim'));
 const sum=()=>two(h.lots.length+(h.lots.length===1?' purchase · ':' purchases · ')+money(h.cost),'Tap, or hold and drag, for a purchase');
 const ordered=h.lots.map((l,i)=>({...l,i})).sort((a,b)=>a.date.localeCompare(b.date));
 const pick=e=>{const rect=sv.getBoundingClientRect(),px=(e.clientX-rect.left)/rect.width*W;let best=ordered[0];for(const l of ordered)if(Math.abs(x(l.date)-px)<Math.abs(x(best.date)-px))best=l;
  marks.forEach((m,i)=>m.classList.toggle('hold-lot-on',i===best.i));cur.setAttribute('x',x(best.date)-0.75);cur.setAttribute('visibility','visible');
  const age=(t1-Date.parse(best.date+'T00:00:00Z'))/86400000;
  two(day(best.date)+' '+best.date.slice(0,4)+(best.account?' · '+best.account:''),(best.quantity?number(best.quantity)+' × ₹'+(best.cost/best.quantity).toLocaleString('en-IN',{maximumFractionDigits:2})+' = ':'')+money(best.cost)+' · '+periodLabel(age));};
 sv.addEventListener('pointermove',e=>{if(e.pointerType!=='touch'||sv.classList.contains('scrubbing'))pick(e);});sv.addEventListener('pointerdown',pick);
 sv.addEventListener('pointerleave',()=>{marks.forEach(m=>m.classList.remove('hold-lot-on'));cur.setAttribute('visibility','hidden');sum();});sum();
 const who=text('div','','hold-who'),byAcc=new Map();for(const l of h.lots)byAcc.set(l.account||'unknown',(byAcc.get(l.account||'unknown')||0)+l.cost);
 for(const [a,c] of [...byAcc].sort((p,q)=>q[1]-p[1])){const sp=text('span','','hold-who-item'),k=text('i','','donut-key');k.style.background=colourOf(a);sp.append(k,text('span',a));who.append(sp);}
 const avg=text('span','','hold-who-item'),ak=text('i','','hold-avg-key');avg.append(ak,text('span','average date'));who.append(avg);
 fig.append(text('h4','Purchases'),read,sv,who);return fig;
}
// Larger price chart for the detail card: closes and the 200-day average with the six-month high and
// low marked on the axis; pointing at (or touching) the chart shows that day's close and 200 DMA.
function detailChart(t,rupees){
 const W=520,H=170,g=trendGeometry(t.points,{width:W,height:H,pad:6}),fig=text('figure','','detail-chart'),closes=t.points.map(p=>p[1]);
 const svgChart=svgEl('svg',{viewBox:`0 0 ${W} ${H}`,class:'detail-svg',role:'img','aria-label':`Daily closes ${t.points[0][0]} to ${t.points.at(-1)[0]}, high ${Math.max(...closes)}, low ${Math.min(...closes)}`});
 for(const v of [g.hi,g.lo]){const y=g.y(v);svgChart.append(svgEl('line',{x1:0,x2:W,y1:y,y2:y,class:'dc-grid'}));const l=svgEl('text',{x:W-4,y:y+(v===g.hi?12:-4),'text-anchor':'end',class:'dc-axis'});l.textContent=(v===g.hi?'High ':'Low ')+rupees(v);svgChart.append(l);}
 for(const [d,cls] of [[g.dma,'trend-dma'],[g.close,'trend-close']])if(d)svgChart.append(svgEl('path',{d,class:cls}));
 const cross=svgEl('line',{class:'dc-cross',y1:0,y2:H,visibility:'hidden'}),dot=svgEl('circle',{r:4,class:'dc-dot',visibility:'hidden'});svgChart.append(cross,dot);
 // The day's figures sit in a line above the chart (not on it), so nothing covers the graph on a phone.
 const tip=text('div','','dc-read');const show=i=>{const p=t.points[i];tip.replaceChildren(text('div',day(p[0])+' '+p[0].slice(0,4)+' · close '+rupees(p[1])),text('div',numeric(p[2])?'200 DMA '+rupees(p[2])+' ('+signedPct((p[1]/p[2]-1)*100)+')':'200 DMA n/a','dc-dim'));};show(t.points.length-1);
 const move=e=>{
  const rect=svgChart.getBoundingClientRect(),x=(e.clientX-rect.left)/rect.width*W;let i=0;for(let k=1;k<g.xy.length;k++)if(Math.abs(g.xy[k][0]-x)<Math.abs(g.xy[i][0]-x))i=k;
  const [px,py]=g.xy[i],p=t.points[i];cross.setAttribute('x1',px);cross.setAttribute('x2',px);dot.setAttribute('cx',px);dot.setAttribute('cy',py);cross.setAttribute('visibility','visible');dot.setAttribute('visibility','visible');
  show(i);
 };
 svgChart.addEventListener('pointermove',e=>{if(e.pointerType!=='touch'||svgChart.classList.contains('scrubbing'))move(e);});svgChart.addEventListener('pointerdown',move);svgChart.addEventListener('pointerleave',()=>{show(t.points.length-1);cross.setAttribute('visibility','hidden');dot.setAttribute('visibility','hidden');});
 const wrap=text('div','','dc-wrap');wrap.append(tip,svgChart);
 fig.append(wrap);return fig;
}
// The top of both cards is the same, so it stays put while the content under it slides (VB-035).
function cardHead(head,r){
 const title=text('div','','holding-title');title.append(text('h3',r.name));
 if(r.bmState!=='other')title.append(text('span',{member:'BM',missing:'Not held',unresolved:'Match unclear',removed:'Removed from BM'}[r.bmState],'bm-badge '+r.bmState));
 head.replaceChildren(title);
 const judged=analysis?.stocks.get(r.key);if(judged)head.append(ringButton(judged.at(-1),priceGap(r),r.name,()=>showCard('ring'),planMark(r)));
}
// Detail card for a holding (its own dialog, VB-033): the figures first, then pictures (today,
// weight, price, purchases), the per-account split, and dividends behind a tap.
let dividendsOpen=false,chartRange='All',shownHolding=null;
function fillHoldingDialog(r,p,total,targetShare){
 cardHead($('holding-dialog-head'),r);
 const judged=analysis?.stocks.get(r.key);
 $('holding-dialog').querySelector('.card-switch').hidden=!judged;
 const held=!r.placeholder,tone=x=>numeric(x)?(x<0?'loss':'gain'):'';
 const stats=text('div','','detail-summary');
 for(const [k,v,sub,cls] of [['Value',held?money(r.value):'—',held?'invested '+money(r.cost):'not held',''],['Unrealised',held&&numeric(r.pnl)?(r.pnl>0?'+':'')+money(r.pnl):'—','',tone(r.pnl)],['Return',pct(r.returnPct),'',tone(r.pnl)],['XIRR',held&&numeric(r.xirr)?pct(r.xirr):'—','a year',held?tone(r.xirr):'']]){const d=text('div');d.append(text('span',k,'fine'),text('strong',v,cls));if(sub)d.append(text('small',sub,'fine'));stats.append(d);}
 const box=text('div','','detail-body');box.append(stats);
 const day=dayInfo(r);
 if(day){const fig=text('div','','detail-day');fig.append(text('span','Today','fine'));dayBar(fig,day,Math.min(10,Math.max(3,Math.abs(day.pct))));if(numeric(day.amount)){const amount=text('small',(day.amount>=0?'+':'−')+money(Math.abs(day.amount)),'fine');amount.title=day.live?'Live quote':'Last saved close';fig.append(amount);}box.append(fig);}
 // The bar's marks carry the BM target; its figures are not written out.
 if(held){
  const weight=text('div','','detail-weight'),share=v=>numeric(v)?v.toFixed(1)+'%':'—',labels=text('div','','detail-weight-labels');
  const bar=text('div','','detail-bar');weightBar(bar,r,total,Math.max(numeric(r.weight)?r.weight:0,numeric(r.cost)&&numeric(total)&&total>0?r.cost/total*100:0,targetShare||0)*1.15,targetShare);
  labels.append(text('span',share(r.weight)+' of portfolio'),text('span',share(numeric(r.cost)&&numeric(total)&&total>0?r.cost/total*100:null)+' at buy price'));if(numeric(targetShare))labels.append(text('span','| BM','bm-word'));
  weight.append(bar,labels);box.append(weight);
 }
 const per=(v,q)=>numeric(v)&&numeric(q)&&q>0?v/q:null,avg=per(r.cost,r.quantity),price=per(r.value,r.quantity);
 const rupees=v=>numeric(v)?'₹'+v.toLocaleString('en-IN',{maximumFractionDigits:2}):'—';
 const t=trends?.stocks.get(r.key);
 if(t){const last=t.points.at(-1),gap=dmaGap(t,price),line=text('div','','price-line');line.append(text('strong',rupees(numeric(price)?price:last[1])),text('span',numeric(last[2])?'200 DMA '+rupees(last[2])+(numeric(gap)?' · '+(gap>=0?'+':'')+gap.toFixed(0)+'%':''):'200 DMA: not enough days','fine'));box.append(line,rangedChart(t,rupees));}
 if(held){const tiles=text('div','','tiles');for(const [k,v] of [['Avg price',rupees(avg)],['Now',rupees(price)],['Quantity',number(r.quantity)]]){const d=text('div');d.append(text('small',k),text('strong',v,k==='Quantity'?'private':''));tiles.append(d);}box.append(tiles);}
 if(r.byAccount?.length>1||r.byAccount?.length===1&&p.accounts.length>1){
  const colours=accountColors(allAccountNames()),list=text('div','','by-account');list.append(text('h4','By account'));
  for(const a of r.byAccount){const row=text('div','','by-row'),key=text('i','','donut-key'),who=text('span','','by-who'),sum=text('span','','by-sum'),ret=numeric(a.value)&&numeric(a.cost)&&a.cost>0?(a.value/a.cost-1)*100:null;
   key.style.background=colours.get(a.account)||OTHER_COLOR;who.append(text('span',a.account),text('small',number(a.quantity)+' × '+rupees(per(a.cost,a.quantity))));sum.append(text('strong',money(a.value)),text('small',money(a.cost)));
   row.append(key,who,sum,text('span',pct(ret),'by-return '+tone(ret)));list.append(row);}
  box.append(list);
 }
 if(r.hold)box.append(holdFigure(r));
 // Dividends come last and open on a tap.
 const dv=r.payouts;
 if(held){
  const sec=document.createElement('details');sec.className='detail-dividends';sec.open=dividendsOpen;sec.addEventListener('toggle',()=>dividendsOpen=sec.open);
  sec.append(text('summary','Dividends · '+(dv.count?money(dv.total):'none')));
  if(!r.isin)sec.append(text('p','Dividends cannot be matched: this stock has no known ISIN.','fine'));
  else if(!p.dividendAccounts.length)sec.append(text('p','No saved dividend reports for the selected accounts.','fine'));
  else if(!dv.count)sec.append(text('p','No dividends credited in the saved reports.','fine'));
  else{
   sec.append(text('p',`${dv.count} credit${dv.count===1?'':'s'}`+(numeric(dv.yieldOnCost)?` · ${dv.yieldOnCost.toFixed(2)}% of invested`:'')+' · last '+dv.last.date,'fine'));
   const tbl=text('table','','detail-accounts'),hr=document.createElement('tr');for(const h of ['Ex-date','Per share','Shares','Amount'])hr.append(text('th',h));tbl.append(hr);
   for(const c of dv.rows.slice(0,8)){const row=document.createElement('tr');for(const v of [c.date,numeric(c.perShare)?rupees(c.perShare):'—',number(c.shares),money(c.amount)])row.append(text('td',v,row.children.length===2?'private':''));tbl.append(row);}
   const w=text('div','','detail-accounts-wrap');w.append(tbl);sec.append(w);
   if(dv.rows.length>8)sec.append(text('p',`Latest 8 of ${dv.rows.length} credits shown.`,'fine'));
  }
  box.append(sec);
 }
 $('holding-dialog-body').replaceChildren(box);
}
// The price chart with the same range strip as Home, over the days the saved closes cover.
function rangedChart(t,rupees){
 const wrap=text('div','','ranged-chart'),strip=text('div','','range-strip'),holder=text('div','');
 const points=t.points.map(x=>({date:x[0]})),ranges=availableRanges(points);if(!ranges.includes(chartRange))chartRange='All';
 const draw=()=>{const from=rangeStart(points,RANGES.find(([k])=>k===chartRange)?.[1]),cut=t.points.filter(x=>x[0]>=from);holder.replaceChildren(detailChart({...t,points:cut.length>1?cut:t.points},rupees));for(const b of strip.children)b.setAttribute('aria-pressed',String(b.textContent===chartRange));};
 for(const k of ranges){const b=text('button',k);b.type='button';b.addEventListener('click',()=>{used('range');chartRange=k;draw();});strip.append(b);}
 strip.hidden=ranges.length<2;draw();wrap.append(holder,strip);return wrap;
}
$('holding-dialog-close').addEventListener('click',()=>$('holding-dialog').close());
$('holding-dialog').addEventListener('click',e=>{if(e.target===e.currentTarget)$('holding-dialog').close();});
$('holding-dialog').addEventListener('close',()=>{openHolding=null;holdingReturn?.focus({preventScroll:true});});
for(const filter of ['all','bm','missing','removed'])$('filter-'+filter).addEventListener('click',()=>{used('filter');bmFilter=filter;renderPositions();});

function showView(view,focus=false){
 const changed=activeView!==view;activeView=view;visit?.view(view);
 for(const button of document.querySelectorAll('.view-tabs [role="tab"]')){
  const selected=button.id===`tab-${view}`;button.setAttribute('aria-selected',String(selected));button.tabIndex=selected?0:-1;
  document.getElementById(button.getAttribute('aria-controls')).hidden=!selected;
  if(selected&&focus)button.focus();
 }
 if(changed)back.sync();
 refreshBubble();
}
const viewButtons=[...document.querySelectorAll('.view-tabs [role="tab"]')];
for(const [index,button]of viewButtons.entries()){
 button.addEventListener('click',()=>showView(button.id.slice(4)));
 button.addEventListener('keydown',event=>{
  let next;if(event.key==='ArrowRight')next=(index+1)%viewButtons.length;else if(event.key==='ArrowLeft')next=(index+viewButtons.length-1)%viewButtons.length;else if(event.key==='Home')next=0;else if(event.key==='End')next=viewButtons.length-1;else return;
  event.preventDefault();showView(viewButtons[next].id.slice(4),true);
 });
}
function pageControls(id,page,count,onChange){
 const pages=Math.max(1,count);page=Math.min(page,pages-1);const container=$(id);container.replaceChildren();
 if(pages===1)return page;
 const previous=text('button','←'),next=text('button','→');previous.setAttribute('aria-label',`Previous ${id.split('-')[0]} page`);next.setAttribute('aria-label',`Next ${id.split('-')[0]} page`);
 previous.disabled=page===0;next.disabled=page===pages-1;
 previous.addEventListener('click',()=>onChange(page-1));next.addEventListener('click',()=>onChange(page+1));container.append(previous,text('span',`${page+1} / ${pages}`),next);return page;
}
const SVG='http://www.w3.org/2000/svg';
const svg=(tag,attrs={})=>{const e=document.createElementNS(SVG,tag);for(const [k,v]of Object.entries(attrs))e.setAttribute(k,v);return e;};
const allAccountNames=()=>[...new Set(store.snapshots.map(s=>s.partition))];
// Allocation donut: every selected account with its share and value; colour follows the account name.
function renderDonut(p){
 const colors=accountColors(allAccountNames()),rows=p.accounts.filter(a=>numeric(a.value)&&a.value>0).sort((a,b)=>b.value-a.value),total=rows.reduce((t,a)=>t+a.value,0);
 const wrap=$('allocation');wrap.replaceChildren();
 if(!rows.length){wrap.append(text('p','No account values to chart.','fine'));return;}
 const chart=svg('svg',{viewBox:'0 0 200 200',class:'donut',role:'img','aria-label':'Account allocation: '+rows.map(a=>`${a.name} ${(a.value/total*100).toFixed(1)}%`).join(', ')});
 donutSlices(rows.map(a=>a.value)).forEach((slice,i)=>{if(!slice.d)return;const path=svg('path',{d:slice.d,fill:colors.get(rows[i].name),class:'donut-slice'});const tip=svg('title');tip.textContent=`${rows[i].name}: ${money(rows[i].value)} (${(slice.share*100).toFixed(1)}%)`;path.append(tip);chart.append(path);});
 const centre=svg('text',{x:100,y:96,'text-anchor':'middle',class:'donut-total'});centre.textContent=money(total);
 const caption=svg('text',{x:100,y:116,'text-anchor':'middle',class:'donut-caption'});caption.textContent=rows.length+' account'+(rows.length===1?'':'s');chart.append(centre,caption);
 const cards=text('div','','account-cards');
 for(const a of rows){
  const card=text('button','','account-card'),key=text('i','','donut-key'),ret=numeric(a.cost)&&a.cost>0?(a.value/a.cost-1)*100:null,share=a.value/total*100;card.type='button';key.style.background=colors.get(a.name);
  const head=text('span','','account-head'),foot=text('span','','account-foot'),track=text('span','','side-track'),fill=text('i');
  head.append(key,text('span',a.name,'donut-name'),text('strong',shortMoney(a.value)));fill.style.width=share.toFixed(1)+'%';fill.style.background=colors.get(a.name);track.append(fill);
  foot.append(track,text('span',share.toFixed(0)+'%','fine'),text('span',pct(ret),numeric(ret)?(ret<0?'loss':'gain'):''));card.append(head,foot);
  const only=selectedAccounts?.length===1&&selectedAccounts[0]===a.name;
  card.title=money(a.value)+(only?' · tap to show all accounts':' · tap to show only this account');card.setAttribute('aria-pressed',String(only));
  card.addEventListener('click',()=>{used('accounts');selectedAccounts=only?null:[a.name];persistAccountChoice();renderAccountPicker();render();});cards.append(card);
 }
 wrap.append(chart,cards);
}
// Concentration: what the five largest hold, then each of them with its weight and return.
function renderLargest(p){
 const box=$('largest');box.replaceChildren();
 const rows=p.positions.filter(r=>!r.placeholder&&numeric(r.value)&&r.value>0).slice(0,5);
 if(!rows.length){box.append(text('p','No holdings to show.','fine'));return;}
 const head=text('div','','top-five'),track=text('span','','side-track'),fill=text('i');fill.style.width=(numeric(p.top5)?p.top5:0).toFixed(1)+'%';track.append(fill);
 const figure=text('span','');figure.append(text('small','Top '+rows.length+' hold'),text('strong',numeric(p.top5)?p.top5.toFixed(0)+'%':'—'));head.append(figure,track);box.append(head);
 const max=Math.max(...rows.map(r=>r.weight||0),1);
 for(const r of rows){
  const row=text('button','','large-row'),bar=text('span','','side-track'),f=text('i');row.type='button';f.style.width=((r.weight||0)/max*100).toFixed(1)+'%';f.style.background=planetFill(r.returnPct);bar.append(f);
  row.append(text('span',r.name,'side-name'),text('span',pct(r.returnPct),numeric(r.returnPct)?(r.returnPct<0?'loss':'gain'):''),text('strong',numeric(r.weight)?r.weight.toFixed(0)+'%':'—'),bar);
  row.addEventListener('click',()=>showHolding(r,row));box.append(row);
 }
}
// Core / Satellite. One planet for Core and one satellite for each satellite list in the Market data
// (Screener watchlists copied daily by the collector to _market-view-core.json). Holdings in none of
// the lists are not drawn; a line says how many there are. The user may replace the Core list with
// their own ticks (kept in this browser). Area = value, colour = return; each planet shows its own
// return and profit/loss, and tapping one opens its holdings below.
let coreKeys=null,coreQuery='',coreList=null,groupList=null,planetSel='core';const expanded=new Set();
const CORE_COLOR=ACCOUNT_COLORS[0],SAT_COLORS=[ACCOUNT_COLORS[3],ACCOUNT_COLORS[2],ACCOUNT_COLORS[4],ACCOUNT_COLORS[5]];
// Groups can be more than the satellites of Core, so they use every account colour before repeating.
const GROUP_COLORS=[...SAT_COLORS,ACCOUNT_COLORS[0],ACCOUNT_COLORS[1]].filter(Boolean);
const brief=a=>a.length>6?a.slice(0,6).join(', ')+' and '+(a.length-6)+' more':a.join(', ');
function coreGroups(held){
 const own=coreKeys!==null,m=coreList?matchCore(held,coreList.core):{keys:[],unmatched:[]};
 const sats=(coreList?.satellites||[]).map(l=>({id:l.partition,name:l.name,list:l,...(m2=>({keys:m2.keys,unmatched:m2.unmatched}))(matchCore(held,l))}));
 return {split:groupHoldings(held,own?coreKeys:m.keys,sats),own,coreUnmatched:own?[]:m.unmatched,sats};
}
// One group's totals: today's move pooled from each holding's live or saved-close change, best and weakest.
function sideStats(rows){
 let dayAmount=0,dayBase=0;for(const r of rows){const d=dayInfo(r);if(d&&numeric(d.amount)&&numeric(r.value)){dayAmount+=d.amount;dayBase+=r.value-d.amount;}}
 const ranked=rows.filter(r=>numeric(r.returnPct)).sort((a,b)=>b.returnPct-a.returnPct);
 return {dayPct:dayBase>0?dayAmount/dayBase*100:null,dayAmount:dayBase>0?dayAmount:null,best:ranked[0]||null,worst:ranked.length>1?ranked.at(-1):null};
}
const planetFill=ret=>!numeric(ret)?'hsl(200 8% 40%)':ret>=0?`hsl(155 52% ${30+Math.min(ret,40)/40*18}%)`:`hsl(8 62% ${34+Math.min(-ret,40)/40*16}%)`;
const compactMoney=v=>{if(!numeric(v))return '—';const a=Math.abs(v),s=v<0?'−':'+';return s+'₹'+(a>=1e7?(a/1e7).toFixed(2)+'Cr':a>=1e5?(a/1e5).toFixed(2)+'L':a>=1e3?(a/1e3).toFixed(1)+'k':Math.round(a));};
function planetSvg(split,all=null){
 const coreG=all||split.groups[0],sats=split.groups.slice(all?0:1),coreR=84,k=coreG.value>0?coreR/Math.sqrt(coreG.value):1;
 const pick=id=>{planetSel=id;renderCoreSat(current());};
 // Flat solid circles, packed tight around Core; the view box is cropped to what is drawn so the
 // picture fills its card instead of leaving empty orbit space.
 const items=[],widest=sats.length?Math.max(...sats.map(g=>Math.max(38,Math.min(60,k*Math.sqrt(Math.max(g.value,0)))))):0,ring=sats.length?Math.max(coreR+widest+10,sats.length*(widest+3)/Math.PI):0;
 sats.forEach((g,i)=>{const a=-Math.PI/4+i*(2*Math.PI/Math.max(1,sats.length)),r=Math.max(38,Math.min(60,k*Math.sqrt(Math.max(g.value,0))));items.push({g,r,x:ring*Math.cos(a),y:ring*Math.sin(a),sat:true});});
 items.push({g:coreG,r:coreR,x:0,y:0,sat:false});
 const x0=Math.min(...items.map(q=>q.x-q.r))-4,x1=Math.max(...items.map(q=>q.x+q.r))+4,y0=Math.min(...items.map(q=>q.y-q.r))-4,y1=Math.max(...items.map(q=>q.y+q.r))+4;
 const el=svg('svg',{viewBox:`${x0.toFixed(1)} ${y0.toFixed(1)} ${(x1-x0).toFixed(1)} ${(y1-y0).toFixed(1)}`,class:'planets',role:'group','aria-label':all?'Portfolio and its satellite groups':'Core and its satellites'});
 for(const q of items){
  const g=q.g,label=`${g.name}: ${g.rows.length} holdings, ${money(g.value)}${numeric(g.returnPct)?', return '+pct(g.returnPct):''}`;
  // The whole-portfolio centre is a picture, not a choice: its holdings are the groups'.
  const hub=all&&!q.sat;
  const n=hub?svg('g',{class:'planet-hub',role:'img','aria-label':label}):svg('g',{class:'planet '+(q.sat?'planet-sat':'planet-core')+(planetSel===g.id?' planet-on':''),tabindex:'0',role:'button','aria-label':label,'aria-pressed':String(planetSel===g.id)});
  const c=svg('circle',{cx:q.x,cy:q.y,r:q.r,fill:q.sat?(g.rows.length?planetFill(g.returnPct):'#2a3236'):CORE_COLOR}),t=svg('title');t.textContent=label;n.append(c,t);
  const lines=q.sat?[...(all?planetName(g.name).map(line=>[line,10,'planet-name']):[[g.name.slice(0,10),13,'planet-name']]),[g.rows.length?(numeric(g.returnPct)?pct(g.returnPct):'—'):'none held',13,''],[g.rows.length?compactMoney(g.pnl):'',11,'planet-sub']]
   :[[all?'ALL':'CORE',13,'planet-name'],[all?String(g.rows.length):numeric(g.share)?g.share.toFixed(0)+'%':'—',30,'planet-big'],[numeric(g.returnPct)?pct(g.returnPct):'—',15,''],[compactMoney(g.pnl),12,'planet-sub']];
  let cur=q.y-lines.reduce((s,[,sz])=>s+sz*1.2,0)/2;
  for(const [txt,size,cls2] of lines){const base=cur+size*0.95;cur+=size*1.2;const tx=svg('text',{x:q.x,y:base,'text-anchor':'middle',class:'planet-text '+(cls2||''),'font-size':size});tx.textContent=txt;n.append(tx);}
  if(!hub){n.addEventListener('click',()=>pick(g.id));n.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();pick(g.id);}});}el.append(n);
 }
 return el;
}
// Only the picked group is listed under the planets: three figures and its holdings.
function groupPanel(g,colour){
 const stats=sideStats(g.rows),box=text('section','','side-panel'+(planetSel===g.id?' side-on':''));box.id='panel-'+g.id;box.style.setProperty('--side',colour);
 const head=text('div','','side-head'),dot=text('i','','donut-key');dot.style.background=colour;
 head.append(dot,text('strong',g.name+' · '+g.rows.length),text('span',numeric(g.share)?g.share.toFixed(0)+'%':'—','fine'));
 const tiles=text('div','','tiles');
 for(const [k,v,cls] of [['Value',shortMoney(g.value),''],['Return',pct(g.returnPct),numeric(g.returnPct)?(g.returnPct<0?'loss':'gain'):''],['Today',pct(stats.dayPct),numeric(stats.dayPct)?(stats.dayPct<0?'loss':'gain'):'']]){const d=text('div');d.title=k==='Value'?money(g.value)+' · invested '+money(g.cost):k==='Today'&&numeric(stats.dayAmount)?(stats.dayAmount<0?'−':'+')+money(Math.abs(stats.dayAmount)):'';d.append(text('small',k),text('strong',v,cls));tiles.append(d);}
 box.append(head,tiles);
 // Holdings as tappable bars (share of this group, coloured by return); tapping opens the holding's card.
 const bars=text('div','','side-bars'),open=expanded.has(g.id),shown=open?g.rows:g.rows.slice(0,4),max=Math.max(1,...g.rows.map(r=>r.value));
 for(const r of shown){
  const row=text('button','','side-bar');row.type='button';const track=text('span','','side-track'),fill=text('i');fill.style.width=(r.value/max*100).toFixed(1)+'%';fill.style.background=planetFill(r.returnPct);track.append(fill);
  row.append(text('span',r.name,'side-name'),track,text('span',pct(r.returnPct),'side-pct '+(numeric(r.returnPct)?(r.returnPct<0?'loss':'gain'):'')));
  row.title=`${r.name}: ${money(r.value)} · ${(r.value/g.value*100).toFixed(0)}% of ${g.name}`;
  row.addEventListener('click',()=>showHolding(r,row));bars.append(row);
 }
 if(g.rows.length>4){const more=text('button',open?'Show fewer':`Show all ${g.rows.length}`,'side-more');more.type='button';more.addEventListener('click',()=>{open?expanded.delete(g.id):expanded.add(g.id);renderCoreSat(current());});bars.append(more);}
 box.append(bars);return box;
}
// The groups' view: one planet per group around the whole portfolio. A holding in no group gets a
// "Not grouped" planet, so nothing held is left out of the picture.
function renderGroups(wrap,held){
 const matched=matchGroups(held,groupList.groups),whole=groupHoldings(held,[],matched),groups=whole.groups.slice(1);
 if(whole.other.rows.length)groups.push({...whole.other,id:'ungrouped',name:'Not grouped',role:'satellite'});
 if(!groups.some(g=>g.id===planetSel))planetSel=groups.find(g=>g.rows.length)?.id||groups[0].id;
 const cost=groups.reduce((s,g)=>s+g.cost,0),value=groups.reduce((s,g)=>s+g.value,0);
 const all={id:'all',name:'Portfolio',rows:held,value,share:100,pnl:held.length?value-cost:null,returnPct:cost>0?(value/cost-1)*100:null};
 const colour=i=>groups[i].id==='ungrouped'?'#4a5558':GROUP_COLORS[i%GROUP_COLORS.length];
 $('core-note').textContent=`Satellite groups from portfolio_subgroups.json${groupList.savedAt?' (saved '+ago(groupList.savedAt)+')':''}, copied by the collector with each daily capture.${whole.other.rows.length?' '+whole.other.rows.length+' holdings are in no group.':''}`;
 if(!held.length){wrap.append(text('p','No holdings to split.','fine'));return;}
 const sky=text('div','','planet-sky');sky.append(planetSvg({groups},all));
 const side=text('div','','side-panels');
 groups.forEach((g,i)=>side.append(groupPanel(g,colour(i))));
 const absent=matched.flatMap(m=>m?.unmatched||[]);if(absent.length)$('core-note').textContent+=' Not held: '+brief(absent)+'.';
 const right=text('div','','planet-side');right.append(side);wrap.append(sky,right);
}
function renderCoreSat(p){
 const wrap=$('corsat'),held=p.positions.filter(r=>!r.placeholder&&numeric(r.value)&&r.value>0);wrap.replaceChildren();
 $('corsat-title').textContent=groupList?'Satellites':'Core and satellite';refreshBubble();
 if(groupList)return renderGroups(wrap,held);
 const {split,own,coreUnmatched,sats}=coreGroups(held),chosen=new Set(split.groups[0].rows.map(r=>r.key));
 if(!split.groups.some(g=>g.id===planetSel))planetSel='core';
 // With no satellite list in the Market data, everything outside Core is the one satellite.
 const single=!sats.length;if(single){const o=split.other;split.groups.push({...o,id:'other',name:'Satellite'});split.other={...o,rows:[],value:0,share:0};}
 const note=[];
 note.push(own?'Core = the holdings you ticked on this browser.':coreList?`Core = the Market app's "${coreList.core.name}" list (captured ${coreList.core.asOf||coreList.source.asOf||'?'}, copied daily): ${split.groups[0].rows.length} of ${coreList.core.stocks.length} matched to your holdings${coreUnmatched.length?'; not held or unmatched: '+brief(coreUnmatched):''}.`:'No Core list found in the Market data yet: choose your Core holdings.');
 if(sats.length)note.push('Satellites = '+sats.map(s=>{const g=split.groups.find(x=>x.id===s.id),dup=s.keys.length-(g?.rows.length||0);return `"${s.name}" (${g?.rows.length||0} held of ${s.list.stocks.length}${dup>0?'; '+dup+' more also in Core':''})`;}).join(', ')+'.');
 if(!single&&split.other.rows.length)note.push(`${split.other.rows.length} other holdings (${money(split.other.value)}) are in none of these lists and are not drawn.`);
 $('core-note').textContent=note.join(' ');
 if(!held.length)wrap.append(text('p','No holdings to split.','fine'));
 else{
  const sky=text('div','','planet-sky');sky.append(planetSvg(split));
  const side=text('div','','side-panels');
  split.groups.forEach((g,i)=>side.append(groupPanel(g,g.role==='core'?CORE_COLOR:SAT_COLORS[(i-1)%SAT_COLORS.length])));
  const absent=sats.flatMap(x=>x.unmatched||[]);if(absent.length)$('core-note').textContent+=' Not held or unmatched: '+brief(absent)+'.';
  const right=text('div','','planet-side');right.append(side);wrap.append(sky,right);
 }
}
// Core editing (VB-030): ticks are staged in a draft and nothing applies until Save.
let coreDraft=null;
const heldNow=()=>current().positions.filter(r=>!r.placeholder&&numeric(r.value)&&r.value>0);
const marketKeys=()=>coreList?matchCore(heldNow(),coreList.core).keys:[];
const sameSet=(a,b)=>a.size===b.size&&[...a].every(x=>b.has(x));
function renderDraft(){
 const held=heldNow(),q=coreQuery.trim().toLowerCase(),list=$('core-list');list.replaceChildren();
 const base=new Set(coreGroups(held).split.groups[0].rows.map(r=>r.key));
 const status=()=>{$('core-count').textContent=coreDraft.size+' of '+held.length+(sameSet(coreDraft,base)?'':' · not saved');$('core-save').disabled=sameSet(coreDraft,base);};
 status();
 for(const r of held.filter(r=>(r.name+' '+r.key).toLowerCase().includes(q))){
  const label=text('label','','core-choice'),box=document.createElement('input');box.type='checkbox';box.checked=coreDraft.has(r.key);
  box.addEventListener('change',()=>{box.checked?coreDraft.add(r.key):coreDraft.delete(r.key);status();});
  label.append(box,text('span',r.name,'core-name'),text('span',numeric(r.weight)?r.weight.toFixed(1)+'%':'—','core-weight'));list.append(label);
 }
 $('core-market').hidden=!coreList;
}
$('core-toggle').addEventListener('click',()=>{coreQuery='';$('core-search').value='';coreDraft=new Set(coreGroups(heldNow()).split.groups[0].rows.map(r=>r.key));renderDraft();$('core-dialog').showModal();});
$('core-dialog-close').addEventListener('click',()=>$('core-dialog').close());
$('core-dialog').addEventListener('close',()=>{coreDraft=null;});
$('core-search').addEventListener('input',event=>{coreQuery=event.target.value;if(coreDraft)renderDraft();});
$('core-market').addEventListener('click',()=>{coreDraft=new Set(marketKeys());renderDraft();});
$('core-bm').addEventListener('click',()=>{coreDraft=new Set(current().positions.filter(r=>r.bmState==='member').map(r=>r.key));renderDraft();});
$('core-clear').addEventListener('click',()=>{coreDraft=new Set();renderDraft();});
$('core-save').addEventListener('click',()=>{
 if(!coreDraft)return;used('core');const keys=[...coreDraft];
 // Saving exactly the Market list drops the override, so later Market updates flow in again.
 if(coreList&&sameSet(coreDraft,new Set(marketKeys()))){coreKeys=null;saveCore($('client-id').value.trim(),selectedRoot,null);}
 else{coreKeys=keys;saveCore($('client-id').value.trim(),selectedRoot,keys);}
 $('core-dialog').close();renderCoreSat(current());
});
// BM weights: each constituent's target next to your current share of BM holdings.
function renderBmWeights(p){
 const card=$('bm-card'),list=$('bm-weights');card.hidden=!p.bm?.available;$('bm-empty').hidden=Boolean(p.bm?.available);list.replaceChildren();if(card.hidden)return;
 const rows=[...p.positions.filter(r=>r.bmState==='member'),...(p.accounts.length?p.bm.pending||[]:[])].filter(r=>numeric(r.bmTarget)).sort((a,b)=>b.bmTarget-a.bmTarget);
 $('bm-title').textContent=p.bm.name||'BM weights';
 $('bm-meta').textContent=p.bm.asOf?'rebal. '+day(p.bm.asOf):'';$('bm-meta').title=p.bm.capturedAt?'Weights captured '+ago(p.bm.capturedAt):'';
 const scale=Math.max(1,...rows.map(r=>Math.max(r.bmTarget,numeric(r.bmWeight)?r.bmWeight:0)))*1.08;
 for(const r of rows){
  const row=text('div','','bm-row'+(r.bmState==='missing'?' bm-missing':''));row.setAttribute('role','listitem');
  const mine=numeric(r.bmWeight)?r.bmWeight:null,track=text('span','','bm-track'),bar=text('i','','bm-bar'),mark=text('i','','bm-target');
  bar.style.width=(mine===null?0:mine/scale*100).toFixed(1)+'%';mark.style.left=(r.bmTarget/scale*100).toFixed(1)+'%';track.append(bar,mark);
  const diff=numeric(r.bmDrift)?r.bmDrift:null,head=text('span','','bm-line');
  head.append(text('span',r.name+(r.bmState==='missing'?' · not held':''),'bm-name'),text('strong',mine===null?'—':mine.toFixed(1)+'%'),text('span','of '+r.bmTarget.toFixed(1)+'%','fine'),text('span',diff===null?'—':(diff>=0?'+':'')+diff.toFixed(1),'bm-diff'+(diff===null||Math.abs(diff)<.05?'':diff>0?' gain':' loss')));
  row.append(head,track);list.append(row);
 }
}
// Update race: how long ago each account's positions, prices, P&L lots and dividend report were refreshed
// (one equal bar each, one colour per kind).
// P&L only needs refreshing when quantities change, so its age alone says little: when the lots
// match every holding (no XIRR exclusion for the account) P&L is "in sync" and keeps pace with the
// positions; otherwise its own age shows and the label says how far behind.
const bare=ms=>shortAgo(ms).replace(/ ago$/,'');
const openRaces=new Set();
function lane(label,age,scale,cls,note){
 const row=text('span','','lane'),track=text('span','','lane-track'),fill=text('i','','lane-'+cls);fill.style.width=Number.isFinite(age)?(raceProgress(age,scale)*100).toFixed(1)+'%':'0';track.append(fill);
 row.append(text('span',label,'lane-name'),track,text('span',note??(Number.isFinite(age)?bare(age):'none'),'lane-age'+(Number.isFinite(age)?'':' fine')));return row;
}
function raceAxis(scale){const axis=text('div','','race-axis');for(const t of scale.ticks){const tick=text('span',t.label);tick.style.left=(t.pos*100).toFixed(1)+'%';axis.append(tick);}return axis;}
function renderRace(){
 const behind=new Set((current().xirrExcluded||[]).map(x=>x.account));
 const now=Date.now(),selected=selectedSnapshots(),rows=selected.map(s=>{
  const src=store.progressiveSources?.find(p=>p.account===s.partition),positionsAt=src?.positionsAt||s.captured_at||s.confirmedAt;
  const pricesAt=live.lastAt&&live.quotes.size?live.lastAt:(src?.pricesTo||src?.pricesFrom||positionsAt);
  // P&L lots: when the account's newest saved Groww export was downloaded, and the day it runs to.
  const report=(store.reports||[]).filter(r=>r.partition===s.partition&&Number.isFinite(Date.parse(r.captured_at))).sort((a,b)=>Date.parse(b.captured_at)-Date.parse(a.captured_at))[0];
  const divReport=(store.dividends||[]).filter(r=>r.partition===s.partition&&Number.isFinite(Date.parse(r.captured_at))).sort((a,b)=>Date.parse(b.captured_at)-Date.parse(a.captured_at))[0];
  const div=divReport?Math.max(0,now-Date.parse(divReport.captured_at)):NaN;
  const pos=Math.max(0,now-Date.parse(positionsAt)),sync=Boolean(report)&&!behind.has(s.partition);
  return {name:s.partition,pos,div,divAt:divReport?.captured_at,price:Math.max(0,now-Date.parse(pricesAt)),pnl:!report?NaN:sync?pos:Math.max(0,now-Date.parse(report.captured_at)),sync,pnlAt:report?.captured_at,pnlTo:report?.as_of,positionsAt,pricesAt,asOf:s.as_of,confirmedAt:s.confirmedAt};
 }).filter(r=>Number.isFinite(r.pos)).sort((a,b)=>a.pos-b.pos);
 const race=$('race');race.replaceChildren();if(!rows.length){race.append(text('p','No accounts selected.','fine'));return;}
 // BM smallcase weights race alongside the accounts (captured by the BM card's chosen profile).
 const bm=current().bm,bmAge=bm?.available&&bm.capturedAt?Math.max(0,now-Date.parse(bm.capturedAt)):NaN;
 const scale=raceScale(Math.max(...rows.map(r=>Math.max(r.pos,Number.isFinite(r.price)?r.price:0,Number.isFinite(r.pnl)?r.pnl:0,Number.isFinite(r.div)?r.div:0)),Number.isFinite(bmAge)?bmAge:0));
 for(const r of rows){
  const group=text('details','','race-group'),summary=text('summary','');group.open=openRaces.has(r.name);group.addEventListener('toggle',()=>group.open?openRaces.add(r.name):openRaces.delete(r.name));
  summary.append(text('strong',r.name),lane('Positions',r.pos,scale,'pos'),lane('Prices',Number.isFinite(r.price)?r.price:r.pos,scale,'price'),lane('P&L lots',r.pnl,scale,'pnl'),lane('Dividends',r.div,scale,'div'));
  const facts=text('dl','','race-facts');
  for(const [k,v] of [['Positions',stamp(r.positionsAt)],['Prices',stamp(r.pricesAt)],['P&L lots',r.pnlAt?stamp(r.pnlAt)+(r.pnlTo?', to '+r.pnlTo:'')+(r.sync?' · match every holding':' · behind the holdings'):'none saved'],['Dividends',r.divAt?stamp(r.divAt):'none saved'],['Valuation date',r.asOf||'mixed price dates'],...(r.confirmedAt?[['Confirmed',stamp(r.confirmedAt)]]:[])])facts.append(text('dt',k),text('dd',v));
  group.append(summary,facts);race.append(group);
 }
 if(Number.isFinite(bmAge)){const row=lane('BM weights',bmAge,scale,'bm');row.classList.add('race-bm');row.title='Weights captured '+stamp(bm.capturedAt)+' · rebalanced '+(bm.asOf||'unknown');race.append(row);}
 race.append(raceAxis(scale));
}
// When AI analysis ran, what that run did, and how old each held company's analysis is (ARC-0007).
let allAnalysed=false;
function renderAnalysisRace(){
 const card=$('analysis-card');card.hidden=!analysis?.stocks.size||!store;if(card.hidden)return;
 const held=current().positions.filter(r=>!r.placeholder).map(r=>({key:r.key,name:r.name})),rows=analysisAges(analysisStatus,analysis.stocks,held);
 $('analysis-count').textContent=rows.filter(r=>r.age!==null).length+' of '+rows.length;
 const run=$('analysis-run'),last=analysisStatus?.lastRun||{};run.replaceChildren(text('span',analysisStatus?.ranAt?'Ran '+ago(analysisStatus.ranAt):'Not run yet','fine'));
 if(last.added)run.append(text('span',last.added+' added','chip-note'));
 if(last.failed)run.append(text('span',last.failed+' not read','chip-note warn'));
 if(last.stoppedBy==='claude-limit')run.append(text('span','stopped at usage limit','chip-note warn'));
 const box=$('analysis-race');box.replaceChildren();if(!rows.length)return;
 const scale=raceScale(Math.max(0,...rows.map(r=>r.age??0)));
 for(const r of allAnalysed?rows:rows.slice(0,8)){const row=lane(r.name,r.age??NaN,scale,r.failed?'pnl':'pos',r.age===null?'never':undefined);row.classList.add('lane-stock');if(r.age===null)row.classList.add('never');if(r.failed)row.title='Its results could not be read at the last try';box.append(row);}
 box.append(raceAxis(scale));
 if(rows.length>8){const more=text('button',allAnalysed?'Show fewer':'Show all '+rows.length,'side-more');more.type='button';more.addEventListener('click',()=>{allAnalysed=!allAnalysed;renderAnalysisRace();});box.append(more);}
}
function renderDetails(){
 if(!store)return;const p=current();
 renderCoreSat(p);renderDonut(p);renderLargest(p);renderRace();renderAnalysisRace();renderBmWeights(p);
 const count=currentWarnings.length;$('warnings-card').hidden=!count;
 $('warning-count').textContent=count+' warning'+(count===1?'':'s');$('warning-first').textContent=currentWarnings[0]||'';
 $('warnings').replaceChildren(...currentWarnings.map(w=>text('p',w)));
}
window.addEventListener('resize',()=>{if(store)renderDetails();});
for(const [id,pane] of [['show-updates','updates'],['show-weights','weights']])$(id).addEventListener('click',()=>{$('view-data').dataset.show=pane;for(const b of $(id).parentElement.children)b.setAttribute('aria-pressed',String(b.id===id));});
// Status rows: a short figure on the line, the full sentence behind a tap.
function renderStatusShort(){
 const set=(id,value,ok)=>{$('short-'+id).textContent=value;$('item-'+id).classList.toggle('attention',!ok);};
 set('drive',statusError?'error':cacheSavedAt?'checked '+cacheAge(cacheSavedAt):'—',!statusError);
 set('saved',cacheSavedAt?cacheAge(cacheSavedAt):'not yet',Boolean(cacheSavedAt));
 set('analysis',analysis?.stocks.size?analysis.stocks.size+' companies':'none',Boolean(analysis?.stocks.size));
 set('live',live.lastAt&&live.quotes.size?ago(live.lastAt):'not fetched',Boolean(live.lastAt&&!live.error));
}
const statusWatch=new MutationObserver(renderStatusShort);
for(const id of ['status-log','cache-state','analysis-state','live-sources'])statusWatch.observe($(id),{childList:true,characterData:true,subtree:true});
const CHART_TABS=[['show-corsat','corsat-chart'],['show-accounts','account-chart'],['show-largest','largest-chart']];
for(const [button,card]of CHART_TABS)$(button).addEventListener('click',()=>{
 used('chart-tab');for(const [b,c]of CHART_TABS){$(b).setAttribute('aria-pressed',String(b===button));$(c).classList.toggle('chart-current',c===card);}
 refreshBubble();
});

const refreshSchedule=new RefreshSchedule({
 interval:()=>store?.progressiveSources?.length?5*60*1000:4*60*60*1000,
 refresh:()=>selectedRoot?openFolder(selectedRoot):false,
 enabled:()=>Boolean(reader&&token&&Date.now()<expiry&&!busy&&navigator.onLine)
});
function resumeRefresh(){if(document.visibilityState==='visible')refreshSchedule.check();}
window.addEventListener('focus',resumeRefresh);window.addEventListener('online',resumeRefresh);window.addEventListener('pageshow',resumeRefresh);document.addEventListener('visibilitychange',resumeRefresh);
const accountValues=()=>new Map(buildPortfolio(store.snapshots).accounts.map(a=>[a.name,a.value]));
function renderAccountPicker(){
 const names=[...new Set(store.snapshots.map(s=>s.partition))].sort();
 const chosen=names.filter(name=>selectedAccounts===null||selectedAccounts.includes(name));
 const values=accountValues();accountLabel(chosen);$('account-options').replaceChildren();
 for(const name of names){const label=text('label','','account-choice'),input=document.createElement('input');input.type='checkbox';input.value=name;input.checked=chosen.includes(name);
  input.addEventListener('change',()=>{
   const selected=[...$('account-options').querySelectorAll('input:checked')].map(input=>input.value);
   selectedAccounts=selected.length===names.length?null:selected.sort();persistAccountChoice();used('accounts');
   accountLabel(selected);render();
  });label.append(input,text('span',name,'core-name'),text('span',shortMoney(values.get(name)),'core-weight'));$('account-options').append(label);
 }
}
// The picker is a sheet opened from the top bar; a chip under the title says when only some accounts are shown.
function accountLabel(chosen){
 const text=selectedAccounts===null?'All accounts':chosen.length===0?'No accounts chosen':chosen.length===1?chosen[0]:chosen.length+' accounts';
 $('account-quick').hidden=!store||new Set(store.snapshots.map(s=>s.partition)).size<2;$('account-quick').textContent=text+' ▾';$('account-quick').title=chosen.join(', ');
 $('account-chip').hidden=selectedAccounts===null;$('account-chip').textContent='Showing '+text+(chosen.length>1&&selectedAccounts!==null?' ('+chosen.join(', ')+')':'');
 $('menu-dashboard').hidden=!store;
}
function persistAccountChoice(){const saved=saveSelection($('client-id').value.trim(),selectedRoot,selectedAccounts);$('account-save-status').textContent=saved?'Selection saved':'Browser storage blocked; selection lasts for this page only.';}
$('accounts-all').addEventListener('click',()=>{used('accounts');selectedAccounts=null;persistAccountChoice();renderAccountPicker();render();});
$('accounts-none').addEventListener('click',()=>{used('accounts');selectedAccounts=[];persistAccountChoice();renderAccountPicker();render();});
$('account-quick').addEventListener('click',()=>{if(!store)return;renderAccountPicker();$('accounts-dialog').showModal();});
for(const id of ['accounts-close','accounts-done'])$(id).addEventListener('click',()=>$('accounts-dialog').close());
$('accounts-dialog').addEventListener('click',e=>{if(e.target===e.currentTarget)$('accounts-dialog').close();});

function rememberSession(){
 const session={clientId:$('client-id').value.trim(),accessToken:token,expiresAt:expiry,rootId:selectedRoot||'',cacheScope:portfolioCache?.scope,sharedCacheWriter:cloudCache?.writeEnabled===true};
 sessionRemembered=saveSession(session);
 if(sessionRemembered)keepForPasskey(session);
}
// Fingerprint unlock (ARC-0009). The key is held only while this page is open.
let passkey=null,passkeyWrites=Promise.resolve();
function keepForPasskey(session){
 const handle=passkey,clientId=$('client-id').value.trim();if(!handle)return;
 passkeyWrites=passkeyWrites.then(()=>savePasskey(handle,{clientId,session})).catch(()=>{});
}
function signedInBefore(value){
 try{if(value===undefined)return localStorage.getItem('marketView.signedIn')==='1';if(value)localStorage.setItem('marketView.signedIn','1');else localStorage.removeItem('marketView.signedIn');}catch{}
 return false;
}
// Offered once signed in; the Status tab keeps the switch.
async function offerPasskey(){
 const usable=Boolean(oauthConfig)&&await passkeySupported(),on=hasPasskey();
 let later=false;try{later=localStorage.getItem('marketView.passkeyLater')==='1';}catch{}
 $('passkey-offer').hidden=!usable||on||later||!token;
 $('passkey-row').hidden=!usable;$('passkey-toggle').setAttribute('aria-checked',String(on));
}
async function turnOnPasskey(){
 const say=t=>{$('passkey-state').textContent=t;};
 try{
  const session=token?{clientId:$('client-id').value.trim(),accessToken:token,expiresAt:expiry,rootId:selectedRoot||'',cacheScope:portfolioCache?.scope,sharedCacheWriter:cloudCache?.writeEnabled===true}:null;
  leaveLock.begin();
  passkey=await createPasskey({clientId:$('client-id').value.trim(),session}).finally(()=>leaveLock.end());
  say('Fingerprint unlock is on for this device.');status('Fingerprint unlock is on for this device.');
 }catch(error){
  const why=error.message==='PASSKEY_NO_SECRET'?'This browser or password manager cannot do fingerprint unlock. Your PIN still works.':'Fingerprint unlock was not turned on.';
  say(why);status(why,true);
 }
 offerPasskey();
}
$('passkey-on').addEventListener('click',turnOnPasskey);
$('passkey-later').addEventListener('click',()=>{try{localStorage.setItem('marketView.passkeyLater','1');}catch{}$('passkey-offer').hidden=true;});
$('passkey-toggle').addEventListener('click',()=>{if(!hasPasskey())return turnOnPasskey();removePasskey();passkey=null;$('passkey-state').textContent='Fingerprint unlock is off. You can delete the saved passkey in your phone’s password settings.';offerPasskey();});
async function unlockWithPasskey(){
 $('passkey-unlock').disabled=true;
 try{
  const {handle,content}=await openPasskey();
  passkey=handle;
  if(content.session)saveSession(content.session);
  unlocked(content.clientId);signInNow();
 }catch{status('Fingerprint unlock did not work. Use your PIN, or try again.',true);}
 finally{$('passkey-unlock').disabled=false;}
}
$('passkey-unlock').addEventListener('click',unlockWithPasskey);
function activateSession(session){
 token=session.accessToken;expiry=session.expiresAt;selectedRoot=session.rootId||null;
 portfolioCache=savedCache(session.clientId);
 controller=new AbortController();cloudCache=new DriveDashboardCache(token,{signal:controller.signal,writeEnabled:session.sharedCacheWriter===true});reader=new DriveReader(token,{signal:controller.signal,cache:portfolioCache});rememberSession();
 clearTimeout(expireTimer);expireTimer=setTimeout(()=>endSession('Google access expired. Connect again to continue.'),Math.max(0,expiry-Date.now()-10000));
 $('connect-panel').hidden=true;$('disconnect').hidden=false;$('folder-panel').hidden=Boolean(store);signedOutView(false);
}
// What this device saved last time, on screen before anything is asked of Google or Drive.
async function paintSaved(clientId){
 if(store||!clientId)return;
 const before=wipes,cache=portfolioCache||savedCache(clientId);portfolioCache=cache;
 const id=selectedRoot||await cache.get('last');if(!id)return;
 const kept=await cache.get('portfolio:'+id),side=await readSide(cache,id,Object.keys(SIDE));
 if(!kept||store||before!==wipes)return;
 for(const [name,doc] of side)SIDE[name](doc);
 selectedRoot=id;cacheSavedAt=kept.loadedAt;displayStore(kept,id);showSignals();
 $('disconnect').hidden=false;
 if(!token){signedOutView(true);$('status').hidden=true;cacheStatus('Saved on this device · sign in to update.');}
}
// After signing in: straight to the folder already on screen; search only when there is none or it fails.
async function openSaved(){
 if(!selectedRoot)return findFolders(true);
 const started=token;
 if(!await openFolder(selectedRoot)&&!store&&token===started)await findFolders(true);
}
// The splash covers the moment in which the saved copy is read, before there is a screen to show.
const opening=on=>document.documentElement.classList.toggle('opening',on);
function initializePortfolio(){
 opening(true);
 const clientId=$('client-id').value.trim(),previousSession=restoreSession(clientId);
 if(previousSession)activateSession(previousSession);
 else{$('connect-panel').hidden=false;status('Connect Google Drive to load your Market data automatically.');}
 paintSaved(clientId).catch(()=>{}).then(()=>{
  if(!previousSession||!token)return opening(false);
  if(!store)status('Restoring your dashboard from Google Drive…');
  $('folder-panel').hidden=true;openSaved();opening(false);   // a first load keeps the splash up itself
 });
}
function unlocked(clientId){
 $('client-id').value=clientId;$('client-id').readOnly=true;$('client-configuration').hidden=true;
 $('unlock-panel').hidden=true;$('connect-panel').hidden=false;canLock=Boolean(oauthConfig);try{sessionStorage.removeItem('marketView.locked');}catch{}initializePortfolio();offerPasskey();refreshBubble();
}
async function unlockApp(){
 if($('unlock').disabled)return;
 $('unlock').disabled=true;
 try{
  const pin=$('app-pin').value,clientId=await decryptClientId(oauthConfig,pin);
  try{localStorage.setItem('marketView.pinLength',String(pin.length));}catch{}
  $('app-pin').value='';drawPin();unlocked(clientId);signInNow();
 }catch(error){$('app-pin').value='';drawPin();status(error.message,true);}
 finally{$('unlock').disabled=false;}
}
// A keypad and dots; after the first time the last digit unlocks by itself.
function pinLength(){try{return Number(localStorage.getItem('marketView.pinLength'))||0;}catch{return 0;}}
function drawPin(){const typed=$('app-pin').value.length;$('pin-dots').replaceChildren(...Array.from({length:Math.max(pinLength()||4,typed)},(_,i)=>text('span','',i<typed?'on':'')));}
function pinTyped(){drawPin();if(pinLength()&&$('app-pin').value.length===pinLength())unlockApp();}
$('keypad').addEventListener('click',event=>{
 const key=event.target.closest('[data-key]')?.dataset.key,input=$('app-pin');if(!key||$('unlock').disabled)return;
 input.value=key==='back'?input.value.slice(0,-1):(input.value+key).slice(0,12);pinTyped();
});
$('app-pin').addEventListener('input',pinTyped);
$('unlock').addEventListener('click',unlockApp);document.addEventListener('keydown',event=>{
 if($('unlock-panel').hidden||event.ctrlKey||event.metaKey)return;
 if(event.key==='Enter'&&event.target.tagName!=='BUTTON')return unlockApp();
 if(event.target!==$('app-pin')&&(/^\d$/.test(event.key)||event.key==='Backspace')){$('app-pin').value=event.key==='Backspace'?$('app-pin').value.slice(0,-1):($('app-pin').value+event.key).slice(0,12);pinTyped();}
});
drawPin();
// Straight on to Google after unlocking, when this device has signed in before. The unlock tap lets
// the popup open; if the browser still blocks it, the Google button is there.
// Only straight after a tap: without one a browser blocks Google's popup, so the button waits instead.
function signInNow(){if(!token&&signedInBefore()&&navigator.userActivation?.isActive!==false&&window.google?.accounts?.oauth2)$('connect').click();}
// Lock: the PIN or fingerprint is needed again. The tab's Google session stays for after.
function lockApp(){try{sessionStorage.setItem('marketView.locked','1');}catch{}location.reload();}
// The floating bubble (VB-027): Lock everywhere, Search as well on Holdings.
let canLock=false,bubble=null;
bubble=setupBubble($('bubble'),id=>{
 if(id==='lock')return lockApp();
 if(id==='core')return $('core-toggle').click();
 if(id==='amounts')return $('amounts').click();
 document.documentElement.classList.add('searching');$('search').focus();
});
function refreshBubble(){$('menu-lock').hidden=!canLock;bubble?.set(bubbleActions(activeView,{canLock,ready:!$('dashboard').hidden,core:!groupList&&$('corsat-chart').classList.contains('chart-current')}));}
new MutationObserver(refreshBubble).observe($('dashboard'),{attributes:true,attributeFilter:['hidden']});
$('search').addEventListener('blur',()=>{if(!$('search').value)document.documentElement.classList.remove('searching');});
// The phone's Back: close the open card first, then go Home, and only then leave.
// The picture key: one drawing per idea, instead of paragraphs on each screen.
function helpKey(){
 const box=$('help-key');box.replaceChildren();
 const art=(cls,...parts)=>{const e=text('span','','key-art '+cls);for(const p of parts){const i=text('i','',p);e.append(i);}return e;};
 const parts=Object.fromEntries(PARTS.map((p,i)=>[p.id,{verdict:i===0?'mid':'good'}]));
 const ring=text('span','','key-art');ring.append(ringIcon(parts,.1,48,null));
 const arrow=text('span','','key-art');arrow.append(ringIcon(parts,.1,48,{plan:'buy',ready:true}));
 for(const [drawing,words] of [[ring,'Ring: growth, real profit, steady, returns, owners. Boxes: right = stronger business, top = above its 200-day average.'],[arrow,'Arrow up: time to buy more; down: to exit. Hollow: not confirmed. Dot: planned, waiting.'],[art('key-weight','k-fill','k-gain','k-mark'),'Weight in the portfolio; the line is the share at your buying price.'],[art('key-day','k-up','k-mid'),'Right of the middle is more, left is less.'],[art('key-trend','k-line','k-dash'),'Price against its 200-day average (dashed).'],[art('key-planet','k-planet'),'Circle size = value, colour = gain or loss.']]){const row=text('div','','key-row');row.append(drawing,text('p',words));box.append(row);}
}
$('open-help').addEventListener('click',()=>{helpKey();$('help-groups').textContent=$('core-note').textContent;$('help-dialog').showModal();});
for(const id of ['usage','help']){$(id+'-close').addEventListener('click',()=>$(id+'-dialog').close());$(id+'-dialog').addEventListener('click',e=>{if(e.target===e.currentTarget)$(id+'-dialog').close();});}
const dialogs=[...document.querySelectorAll('dialog')];
const back=new BackStack({depth:()=>dialogs.filter(d=>d.open&&!d.classList.contains('peek')).length+($('app-menu').hidden?0:1)+(activeView==='overview'?0:1),
 closeTop:()=>{if(!$('app-menu').hidden)return closeAppMenu();const d=$('ring-dialog').open?$('ring-dialog'):dialogs.find(d=>d.open);if(d)d.close();else showView('overview');}});
for(const d of dialogs)new MutationObserver(()=>back.sync()).observe(d,{attributes:true,attributeFilter:['open']});
new MutationObserver(()=>back.sync()).observe($('app-menu'),{attributes:true,attributeFilter:['hidden']});
window.addEventListener('popstate',()=>back.popped());
// Left, minimised or switched away from: covered at once, and back at the lock screen (VB-034).
const leaveLock=new LeaveLock({unlocked:()=>canLock&&$('unlock-panel').hidden,
 lock:()=>document.documentElement.classList.add('covered'),restart:()=>location.reload(),
 cover:on=>document.documentElement.classList.toggle('covered',on)});
// A drop-down list takes the focus too; it is not leaving.
window.addEventListener('blur',()=>{if(document.activeElement?.tagName!=='SELECT')leaveLock.blur();});
window.addEventListener('focus',()=>leaveLock.focus());
document.addEventListener('pointerdown',()=>leaveLock.focus(),true);
document.addEventListener('visibilitychange',()=>document.visibilityState==='hidden'?leaveLock.leave():leaveLock.back());
window.addEventListener('pageshow',event=>{if(event.persisted)leaveLock.back();});
// Amounts start covered every time; the eye shows them until the app is next opened.
const amounts=amountCover(document.body);amounts.hide();
$('amounts').addEventListener('click',()=>{if(amounts.hidden)amounts.show();else amounts.hide();$('amounts').setAttribute('aria-pressed',String(!amounts.hidden));const words=amounts.hidden?'Show amounts':'Hide amounts',item=document.querySelector('.bubble-amounts');item.querySelector('em').textContent=words;item.setAttribute('aria-label',words);});
// Nothing stays unlocked between openings; this clears what earlier versions remembered.
forgetUnlock();
if(oauthConfig){
 opening(false);$('connect-panel').hidden=true;$('unlock-panel').hidden=false;$('passkey-unlock').hidden=!hasPasskey();
 status(hasPasskey()?'Use your fingerprint, or your PIN.':'Enter your app PIN to continue.');
 // Not straight after Lock: that would undo it with one touch of a prompt nobody asked for.
 let locked=false;try{locked=sessionStorage.getItem('marketView.locked')==='1';}catch{}
 if(hasPasskey()&&!locked)unlockWithPasskey();
}else initializePortfolio();
// A new release loads at the lock screen; in use it waits, and leaving the app reloads it anyway (VB-037).
watchForUpdates({safe:()=>$('unlock-panel').hidden?!canLock:!$('app-pin').value});
setInterval(()=>{if(store)cacheStatus(cacheMessage);},60000);
