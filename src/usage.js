// Family usage log in market-view-data/_usage (market-view's own folder), shown on the Status tab.
// One file per Google account (<Drive permission id>.json) so members never overwrite each other;
// two devices of the same member merge their visits by id on every save. A visit records when the
// page was open, active time (visible and touched within IDLE_MS), time per tab and which features
// were used. No portfolio figures, quantities or values are logged; holding names opened are.
export const USAGE_FOLDER='_usage';
export const USAGE_VERSION=1;
export const IDLE_MS=10*60000;
const DAY=86400000,KEEP_DAYS=180,MAX_VISITS=300,MAX_KEYS=40,MAX_BYTES=2*1024*1024;
const FOLDER_TYPE='application/vnd.google-apps.folder';
export const VIEW_NAMES={overview:'Overview',holdings:'Holdings',allocation:'Allocation',data:'Data',about:'Status'};
export const FEATURE_NAMES={holding:'Holding cards',filter:'Holding filters',search:'Search',accounts:'Account choice',refresh:'Refresh',live:'Live prices','live-mode':'Live mode',range:'Chart range',metric:'Chart metric','chart-tab':'Allocation charts',core:'Core edits'};
const idPattern=/^[A-Za-z0-9_-]{1,80}$/;
const count=(map,key,n=1)=>{if(map[key]!==undefined||Object.keys(map).length<MAX_KEYS)map[key]=(map[key]||0)+n;};
export function deviceKind({width=globalThis.innerWidth,coarse=globalThis.matchMedia?.('(pointer: coarse)').matches}={}){return coarse?(width<700?'phone':'tablet'):'desktop';}

// Times one page visit. Call touch() on input, view() on tab changes, visible() on visibility changes.
export class VisitTracker{
 constructor({id=globalThis.crypto?.randomUUID?.()||String(Math.random()).slice(2),now=()=>Date.now(),device='desktop',signIn=false,view='overview'}={}){
  const t=now();Object.assign(this,{id,now,device,signIn,current:view,start:t,lastTick:t,lastInput:t,isVisible:true,activeMs:0,views:{},features:{},holdings:{},version:0});
 }
 advance(t=this.now()){
  if(this.isVisible){const until=Math.min(t,this.lastInput+IDLE_MS);if(until>this.lastTick){const d=until-this.lastTick;this.activeMs+=d;count(this.views,this.current,d);}}
  this.lastTick=Math.max(this.lastTick,t);return t;
 }
 touch(){this.lastInput=this.advance();}
 visible(on){const t=this.advance();this.isVisible=Boolean(on);if(on)this.lastInput=t;}
 view(name){if(!VIEW_NAMES[name])return;this.lastInput=this.advance();this.current=name;this.version++;}
 use(feature,detail){
  if(!FEATURE_NAMES[feature])return;this.lastInput=this.advance();count(this.features,feature);
  if(feature==='holding'&&typeof detail==='string'&&detail)count(this.holdings,detail.slice(0,80));this.version++;
 }
 snapshot(){
  const t=this.advance(),r=n=>Math.round(n);
  return {id:this.id,start:new Date(this.start).toISOString(),end:new Date(t).toISOString(),activeMs:r(this.activeMs),device:this.device,signIn:this.signIn,
   views:Object.fromEntries(Object.entries(this.views).map(([k,v])=>[k,r(v)])),features:{...this.features},holdings:{...this.holdings}};
 }
}

const isTime=x=>typeof x==='string'&&Number.isFinite(Date.parse(x));
const counts=(x,keys)=>x&&typeof x==='object'&&!Array.isArray(x)&&Object.entries(x).every(([k,v])=>(!keys||keys[k])&&Number.isFinite(v)&&v>=0);
export function validVisit(v){
 return Boolean(v&&typeof v.id==='string'&&idPattern.test(v.id)&&isTime(v.start)&&isTime(v.end)&&Date.parse(v.end)>=Date.parse(v.start)&&Number.isFinite(v.activeMs)&&v.activeMs>=0
  &&['phone','tablet','desktop'].includes(v.device)&&typeof v.signIn==='boolean'&&counts(v.views,VIEW_NAMES)&&counts(v.features,FEATURE_NAMES)&&counts(v.holdings));
}
// A member file read from Drive; invalid visits are dropped, an invalid file is null (never trusted).
export function readUsage(doc){
 if(doc?.version!==USAGE_VERSION||!doc.user||typeof doc.user.id!=='string'||!idPattern.test(doc.user.id)||typeof doc.user.name!=='string')return null;
 return {version:USAGE_VERSION,user:{id:doc.user.id,name:doc.user.name.slice(0,80),email:typeof doc.user.email==='string'?doc.user.email.slice(0,120):''},updatedAt:isTime(doc.updatedAt)?doc.updatedAt:null,visits:Array.isArray(doc.visits)?doc.visits.filter(validVisit):[]};
}
// Adds or replaces this visit (same id = same visit, saved again with more time), keeps 180 days.
export function mergeVisit(doc,visit,user,now=Date.now()){
 const base=readUsage(doc);
 const visits=[...(base?.visits||[]).filter(v=>v.id!==visit.id),visit].filter(v=>Date.parse(v.end)>=now-KEEP_DAYS*DAY).sort((a,b)=>a.start.localeCompare(b.start)).slice(-MAX_VISITS);
 return {version:USAGE_VERSION,user:{id:user.id,name:user.name,email:user.email||''},updatedAt:new Date(now).toISOString(),visits};
}
const top=(map,n)=>Object.entries(map).sort((a,b)=>b[1]-a[1]).slice(0,n);
const add=(into,from)=>{for(const [k,v] of Object.entries(from||{}))into[k]=(into[k]||0)+v;return into;};
// Per member: last visit and the last 30 days' visits, active time, favourite tab, features and holdings.
export function summarize(docs,now=Date.now(),days=30){
 const since=now-days*DAY;
 const members=docs.map(readUsage).filter(Boolean).map(d=>{
  const recent=d.visits.filter(v=>Date.parse(v.end)>=since),last=d.visits.at(-1)||null;
  const views=recent.reduce((a,v)=>add(a,v.views),{}),features=recent.reduce((a,v)=>add(a,v.features),{}),holdings=recent.reduce((a,v)=>add(a,v.holdings),{});
  return {id:d.user.id,name:d.user.name,email:d.user.email,lastSeen:last?.end||null,visits:recent.length,signIns:recent.filter(v=>v.signIn).length,activeMs:recent.reduce((a,v)=>a+v.activeMs,0),
   topViews:top(views,3),topFeatures:top(features,3),topHoldings:top(holdings,3),devices:[...new Set(recent.map(v=>v.device))]};
 }).sort((a,b)=>(b.lastSeen||'').localeCompare(a.lastSeen||''));
 const recent=docs.map(readUsage).filter(Boolean).flatMap(d=>d.visits.map(v=>({...v,member:d.user.name,memberId:d.user.id}))).sort((a,b)=>b.end.localeCompare(a.end));
 return {members,recent};
}
export function duration(ms){
 if(!Number.isFinite(ms))return '—';const m=Math.round(ms/60000);
 return m<1?'<1 min':m<60?m+' min':Math.floor(m/60)+' h'+(m%60?' '+m%60+' min':'');
}

// Drive side. `drive` is a DriveDashboardCache (request/list/mvFolder). Saves only when it can write;
// anyone who can read the folder can read the family log.
export class UsageLog{
 constructor({drive,rootId,mapLimit=(items,n,fn)=>Promise.all(items.map(fn)),now=()=>Date.now()}){Object.assign(this,{drive,rootId,mapLimit,now});this.user=null;this.folderId=null;this.fileId=null;this.writing=null;this.lastError=null;}
 get canWrite(){return Boolean(this.drive?.writeEnabled&&this.rootId);}
 async whoAmI(){
  if(this.user)return this.user;
  const about=await this.drive.request('https://www.googleapis.com/drive/v3/about?fields=user(displayName,emailAddress,permissionId)');
  const u=about?.user;if(!u||!idPattern.test(String(u.permissionId||'')))throw new Error('Google account id unavailable.');
  return this.user={id:String(u.permissionId),name:String(u.displayName||u.emailAddress||'Unknown').slice(0,80),email:String(u.emailAddress||'').slice(0,120)};
 }
 async folder(create){
  if(this.folderId)return this.folderId;
  const mv=await this.drive.mvFolder(this.rootId);if(!mv){if(create)throw new Error('market-view-data folder missing');return null;}
  let found=(await this.drive.list("trashed = false and '"+mv.id+"' in parents and name = '"+USAGE_FOLDER+"' and mimeType = '"+FOLDER_TYPE+"'")).filter(f=>f.name===USAGE_FOLDER).sort((a,b)=>a.id.localeCompare(b.id))[0];
  if(!found&&create)found=await this.drive.request('https://www.googleapis.com/drive/v3/files?fields=id&supportsAllDrives=true',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:USAGE_FOLDER,parents:[mv.id],mimeType:FOLDER_TYPE,description:'market-view family usage log (owned by market-view).'})});
  return this.folderId=found?.id||null;
 }
 media(id){return this.drive.request('https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(id)+'?alt=media&supportsAllDrives=true');}
 async save(visit){
  if(!this.canWrite)return false;
  if(this.writing)await this.writing.catch(()=>{});
  this.writing=(async()=>{
   try{
    const user=await this.whoAmI(),parent=await this.folder(true),name=user.id+'.json';
    let id=this.fileId,existing=null;
    if(!id){const f=(await this.drive.list("trashed = false and '"+parent+"' in parents and name = '"+name+"'")).filter(f=>f.name===name).sort((a,b)=>a.id.localeCompare(b.id))[0];id=f?.id;}
    if(id)existing=await this.media(id).catch(()=>null);
    else id=(await this.drive.request('https://www.googleapis.com/drive/v3/files?fields=id&supportsAllDrives=true',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name,parents:[parent],mimeType:'application/json'})})).id;
    this.fileId=id;
    await this.drive.request('https://www.googleapis.com/upload/drive/v3/files/'+encodeURIComponent(id)+'?uploadType=media&fields=id&supportsAllDrives=true',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify(mergeVisit(existing,visit,user,this.now()))});
    this.lastError=null;return true;
   }catch(error){this.lastError=String(error?.message||error);if(error?.authExpired)throw error;return false;}
  })();
  return this.writing;
 }
 async loadAll(){
  const parent=await this.folder(false);if(!parent)return [];
  const files=(await this.drive.list("trashed = false and '"+parent+"' in parents and mimeType = 'application/json'")).filter(f=>/^[A-Za-z0-9_-]+\.json$/.test(f.name)&&!(Number(f.size)>MAX_BYTES));
  return (await this.mapLimit(files,4,f=>this.media(f.id).catch(()=>null))).filter(Boolean);
 }
}
