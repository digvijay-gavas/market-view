import {test} from 'node:test';
import assert from 'node:assert/strict';
import {VisitTracker,IDLE_MS,mergeVisit,readUsage,validVisit,summarize,duration,UsageLog,deviceKind} from '../src/usage.js';

const T0=Date.parse('2026-01-10T10:00:00Z'),MIN=60000;
const clock=()=>{let t=T0;const now=()=>t;now.set=m=>{t=T0+m*MIN;};return now;};
const member=(id,name)=>({id,name,email:name.toLowerCase().replace(/ /g,'.')+'@example.test'});
const visit=(id,startMin,endMin,extra={})=>({id,start:new Date(T0+startMin*MIN).toISOString(),end:new Date(T0+endMin*MIN).toISOString(),activeMs:(endMin-startMin)*MIN,device:'desktop',signIn:false,views:{overview:(endMin-startMin)*MIN},features:{},holdings:{},...extra});

test('active time counts visible minutes per tab and stops after the idle cutoff',()=>{
 const now=clock(),t=new VisitTracker({id:'visit-1',now});
 now.set(3);t.view('holdings');now.set(5);t.use('holding','SYNTHETIC Alpha');now.set(5+IDLE_MS/MIN+20);
 const s=t.snapshot();
 assert.equal(s.views.overview,3*MIN);assert.equal(s.views.holdings,2*MIN+IDLE_MS);assert.equal(s.activeMs,5*MIN+IDLE_MS);
 assert.deepEqual(s.features,{holding:1});assert.deepEqual(s.holdings,{'SYNTHETIC Alpha':1});assert.ok(validVisit(s));
});

test('hidden time is not active time; coming back counts again',()=>{
 const now=clock(),t=new VisitTracker({id:'visit-2',now});
 now.set(2);t.visible(false);now.set(30);t.visible(true);now.set(31);
 assert.equal(t.snapshot().activeMs,3*MIN);
});

test('unknown tabs and features are ignored rather than stored',()=>{
 const now=clock(),t=new VisitTracker({id:'visit-3',now});t.view('secret');t.use('export-everything');
 const s=t.snapshot();assert.deepEqual(s.features,{});assert.equal(s.views.secret,undefined);
});

test('saving the same visit again replaces it; other devices\' visits are kept',()=>{
 const user=member('11111111','Synthetic Parent');
 let doc=mergeVisit(null,visit('a',0,5),user,T0+10*MIN);
 doc=mergeVisit(doc,visit('b',1,3,{device:'phone'}),user,T0+10*MIN);
 doc=mergeVisit(doc,visit('a',0,9),user,T0+10*MIN);
 assert.deepEqual(doc.visits.map(v=>[v.id,v.activeMs/MIN]),[['a',9],['b',2]]);
 assert.equal(doc.user.name,'Synthetic Parent');
});

test('visits older than 180 days drop off the member file',()=>{
 const user=member('11111111','Synthetic Parent'),doc=mergeVisit(null,visit('old',0,5),user,T0);
 const later=181*24*60;
 assert.deepEqual(mergeVisit(doc,visit('new',later,later+5),user,T0+181*86400000).visits.map(v=>v.id),['new']);
});

test('a malformed member file or visit is not trusted',()=>{
 assert.equal(readUsage({version:2,user:{id:'1',name:'x'},visits:[]}),null);
 assert.equal(readUsage({version:1,user:{id:'../x',name:'x'},visits:[]}),null);
 const doc=readUsage({version:1,user:{id:'2',name:'Synthetic Child'},visits:[visit('ok',0,1),{...visit('bad',0,1),activeMs:-1},{...visit('bad2',0,1),views:{secret:5}}]});
 assert.deepEqual(doc.visits.map(v=>v.id),['ok']);
});

test('summary lists members by last visit with 30-day totals and favourites',()=>{
 const a=mergeVisit(null,visit('a1',0,10,{signIn:true,views:{holdings:8*MIN,overview:2*MIN},features:{holding:3,refresh:1},holdings:{'SYNTHETIC Beta':2}}),member('1','Synthetic Parent'),T0);
 const b=mergeVisit(mergeVisit(null,visit('b1',20,25,{device:'phone'}),member('2','Synthetic Child'),T0),visit('b0',-60*24*40,-60*24*40+5),member('2','Synthetic Child'),T0);
 const s=summarize([a,b,{junk:true}],T0+30*MIN);
 assert.deepEqual(s.members.map(m=>m.name),['Synthetic Child','Synthetic Parent']);
 assert.equal(s.members[0].visits,1,'the 40-day-old visit is outside 30 days');
 const p=s.members[1];assert.equal(p.signIns,1);assert.equal(p.activeMs,10*MIN);assert.deepEqual(p.topViews[0],['holdings',8*MIN]);assert.deepEqual(p.topFeatures[0],['holding',3]);assert.deepEqual(p.topHoldings,[['SYNTHETIC Beta',2]]);
 assert.deepEqual(s.recent.map(v=>v.id),['b1','a1','b0']);
});

test('durations read plainly',()=>{assert.equal(duration(20000),'<1 min');assert.equal(duration(14*MIN),'14 min');assert.equal(duration(125*MIN),'2 h 5 min');assert.equal(duration(NaN),'—');});
test('device kind comes from pointer type and width, not the user agent',()=>{assert.equal(deviceKind({width:400,coarse:true}),'phone');assert.equal(deviceKind({width:900,coarse:true}),'tablet');assert.equal(deviceKind({width:400,coarse:false}),'desktop');});

function fakeDrive({writeEnabled=true}={}){
 const files=new Map(),calls=[];let n=0;
 return {writeEnabled,files,calls,
  mvFolder:async()=>({id:'mv'}),
  list:async q=>{calls.push(['list',q]);const parent=q.match(/'([^']+)' in parents/)[1],name=q.match(/name = '([^']+)'/)?.[1];return [...files.values()].filter(f=>f.parent===parent&&(!name||f.name===name)&&(!q.includes('folder')||f.folder)&&(!q.includes("'application/json'")||!f.folder));},
  request:async(url,options={})=>{
   calls.push([options.method||'GET',url]);
   if(url.includes('/about'))return {user:{displayName:'Synthetic Parent',emailAddress:'parent@example.test',permissionId:'0123456789'}};
   if(options.method==='POST'){const m=JSON.parse(options.body),id='f'+(++n);files.set(id,{id,name:m.name,parent:m.parents[0],folder:m.mimeType.includes('folder')});return {id};}
   const id=decodeURIComponent(url.match(/files\/([^?]+)/)[1]);
   if(options.method==='PATCH'){files.get(id).body=JSON.parse(options.body);return {id};}
   return files.get(id)?.body??null;
  }};
}
test('UsageLog writes one file per Google account and reads every member back',async()=>{
 const drive=fakeDrive(),log=new UsageLog({drive,rootId:'root',now:()=>T0+10*MIN});
 assert.equal(await log.save(visit('v1',0,4)),true);assert.equal(await log.save(visit('v1',0,6)),true);
 const file=[...drive.files.values()].find(f=>f.name==='0123456789.json');
 assert.equal(file.body.visits.length,1);assert.equal(file.body.visits[0].activeMs,6*MIN);
 assert.equal([...drive.files.values()].filter(f=>f.folder).length,1,'the _usage folder is created once');
 const all=await new UsageLog({drive,rootId:'root'}).loadAll();assert.equal(all.length,1);assert.equal(all[0].user.email,'parent@example.test');
});
test('a read-only sign-in saves nothing and creates no folder',async()=>{
 const drive=fakeDrive({writeEnabled:false}),log=new UsageLog({drive,rootId:'root'});
 assert.equal(await log.save(visit('v1',0,4)),false);assert.equal(drive.calls.length,0);assert.deepEqual(await log.loadAll(),[]);
});
