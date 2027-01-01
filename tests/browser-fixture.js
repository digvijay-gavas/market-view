// Browser-only synthetic fixture, served exclusively by scripts/fixture-server.mjs.
// No production data or Google requests. Deliberately not a node test file.
window.google={accounts:{oauth2:{initTokenClient:options=>({requestAccessToken:()=>options.callback({access_token:'synthetic-ui-token',expires_in:3600})}),hasGrantedAllScopes:(response,scope)=>!scope?.endsWith('/drive')||!window.location?.search?.includes('nocache=1')}}};
const folder=(id,name)=>({id,name,mimeType:'application/vnd.google-apps.folder'});
const file=(id,name)=>({id,name,mimeType:'application/json',version:'1'});
const hash='sha256:'+'a'.repeat(64);
const snap=(partition,holdings)=>({store_version:1,schema_version:1,dataset:'groww.live_holdings',partition,source:'groww',method:'manual',captured_at:'2026-01-01T10:00:00Z',as_of:'2026-01-01',content_hash:hash,meta:{synthetic:true},tables:{holdings}});
const holding=(slug,name,qty,invested,current_value)=>({groww_slug:slug,name,qty,invested,current_value});
const children={
 'synthetic-root':[folder('schema','_schema'),folder('holdings','groww.live_holdings')],
 schema:[file('catalog','catalog.json')],holdings:[folder('account-one','example_one'),folder('account-two','example_two')],
 'account-one':[file('snapshot-one','20260101T100000Z__aaaaaaaaaaaa.json')],
 'account-two':[file('snapshot-two','20260101T100000Z__aaaaaaaaaaaa.json')]
};
const docs={
 catalog:{store_version:1,datasets:{'groww.live_holdings':{version:1,semantics:'latest',max_age_hours:24}}},
 'snapshot-one':snap('example_one',[holding('synthetic-alpha','SYNTHETIC Alpha',10,1000,1200),holding('synthetic-beta','SYNTHETIC Beta',5,1000,800)]),
 'snapshot-two':snap('example_two',[holding('synthetic-alpha','SYNTHETIC Alpha',5,500,600)])
};
// Explicit dense fixture for viewport/stock-list tests; still entirely invented.
if(window.location?.search?.includes('dense=1')){
 for(let i=0;i<38;i++)docs['snapshot-one'].tables.holdings.push(holding('synthetic-extra-'+i,'SYNTHETIC Holding '+(i+1),1,100,105));
 for(const [index,name]of ['example_three','example_four','example_five'].entries()){
  const id='dense-account-'+index,fileId='dense-snapshot-'+index;
  children.holdings.push(folder(id,name));children[id]=[file(fileId,'20260101T100000Z__aaaaaaaaaaaa.json')];docs[fileId]=snap(name,[]);
 }
}
if(window.location?.search?.includes('revision=2')){children['account-one'][0].version='2';docs['snapshot-one'].tables.holdings[0].current_value=1400;}
if(window.location?.search?.includes('cash=1'))docs['snapshot-one'].tables.holdings.push(holding('zerodha-nifty-d-rate-liquid-etf','LIQUIDCASE',10,990,1000));
if(window.location?.search?.includes('xirr=1')){
 children['synthetic-root'].push(folder('pnl','groww.pnl_report'));children.pnl=[];
 docs.catalog.datasets['groww.pnl_report']={version:1,semantics:'cumulative'};
 for(const [index,partition]of ['example_one','example_two'].entries()){
  const accountId='pnl-account-'+index,id='pnl-report-'+index;
  children.pnl.push(folder(accountId,partition));children[accountId]=[file(id,'20260101T100000Z__aaaaaaaaaaaa.json')];
  docs[id]={...snap(partition,[]),dataset:'groww.pnl_report',tables:{open_lots:docs['snapshot-'+(index===0?'one':'two')].tables.holdings.map((r,i)=>({stock_name:r.name,isin:'SYNTHETIC'+i,quantity:r.qty,buy_value:r.invested,buy_date:'2025-01-01'}))}};
 }
}
if(window.location?.search?.includes('bm=1')){
 children['synthetic-root'].push(folder('bm','smallcase.constituents'));
 children.bm=[folder('bm-partition','bamimo_0002')];children['bm-partition']=[file('bm-capture','20260101T100000Z__aaaaaaaaaaaa.json')];
 docs.catalog.datasets['smallcase.constituents']={version:1,semantics:'latest'};
 docs['bm-capture']={...snap('bamimo_0002',[]),dataset:'smallcase.constituents',meta:{id:'BAMIMO_0002',name:'Synthetic BM'},tables:{stocks:[{name:'SYNTHETIC Alpha',weight:40},{name:'SYNTHETIC Beta',weight:60}]}};
}
if(window.location?.search?.includes('history=1')&&docs['bm-capture']){
 const old=structuredClone(docs['bm-capture']);old.captured_at='2025-12-01T10:00:00Z';old.as_of='2025-12-01';old.content_hash='sha256:'+'b'.repeat(64);
 children['bm-partition'].push(file('bm-previous','20251201T100000Z__bbbbbbbbbbbb.json'));docs['bm-previous']=old;
 docs['bm-capture'].tables.stocks=[{name:'SYNTHETIC Alpha',weight:70},{name:'SYNTHETIC New Member',weight:30}];
}
// Family usage log (usage=1): two invented members plus the signed-in synthetic viewer.
const usageMode=window.location?.search?.includes('usage=1');
if(usageMode){
 const at=min=>new Date(Date.now()-min*60000).toISOString(),v=(id,ago,len,extra)=>({id,start:at(ago),end:at(ago-len),activeMs:len*60000,device:'desktop',signIn:false,views:{overview:len*60000},features:{},holdings:{},...extra});
 children['synthetic-root'].push({...folder('mv-data','market-view-data'),parents:['synthetic-root']});
 children['mv-data']=[{...folder('usage-folder','_usage'),parents:['mv-data']}];
 children['usage-folder']=[file('usage-a','22222222.json'),file('usage-b','33333333.json')];
 docs['usage-a']={version:1,user:{id:'22222222',name:'Synthetic Parent',email:'parent@example.test'},visits:[v('pa1',3000,25,{signIn:true,views:{holdings:15*60000,overview:6*60000,data:4*60000},features:{holding:4,refresh:1,live:2},holdings:{'SYNTHETIC Alpha':3,'SYNTHETIC Beta':1}}),v('pa2',90,12,{views:{overview:9*60000,allocation:3*60000},features:{'chart-tab':2,range:1}})]};
 docs['usage-b']={version:1,user:{id:'33333333',name:'Synthetic Child',email:'child@example.test'},visits:[v('ch1',400,4,{device:'phone',signIn:true,views:{overview:4*60000},features:{}})]};
}
// Business analysis (analysis=1): invented judgements and prices for the two invented companies.
if(window.location?.search?.includes('analysis=1')){
 const part=(verdict,why)=>({verdict,why,rule:'Invented rule.',facts:[['Invented figure','₹10 crore'],['Change','+5%']]});
 const entry=(period,marks,priceGap,flag='')=>({period,skillVersion:1,judgedAt:new Date(Date.now()-(period==='2025-12'?3:90*24)*3600000).toISOString(),flag,priceGap,parts:Object.fromEntries(['growth','real','steady','returns','owners'].map((id,i)=>[id,part(marks[i],'Invented reason for '+id)]))});
 const points=(gap,dma=100)=>Array.from({length:40},(_,i)=>[new Date(Date.UTC(2026,7,1+i*2)).toISOString().slice(0,10),dma+i*gap/10,dma]);
 children['synthetic-root'].push({...folder('mv-data','market-view-data'),parents:['synthetic-root']});
 children['mv-data']=[file('analysis-copy','_market-view-analysis.json'),file('trends-copy','_market-view-trends.json'),...(children['mv-data']||[])];
 docs['trends-copy']={version:1,window:200,generatedAt:'2026-01-01T10:00:00Z',stocks:{'synthetic-alpha':{points:points(3)},'synthetic-beta':{points:points(-4,200)}}};
 docs['analysis-copy']={version:1,stocks:{
  'synthetic-alpha':{entries:[entry('2025-06',['good','good','good','good','good'],12),entry('2025-09',['mid','good','good','good','good'],4),entry('2025-12',['mid','mid','good','good','good'],-3,'One-off gain')]},
  'synthetic-beta':{entries:[entry('2025-06',['mid','good','mid','mid','na'],-9),entry('2025-09',['weak','weak','mid','mid','na'],-14),entry('2025-12',['weak','weak','weak','mid','na'],-18)]}}};
 const when=new Date(Date.now()-180000).toISOString();
 children['mv-data'].push(file('status-copy','_market-view-analysis-status.json'));
 docs['status-copy']={version:1,ranAt:new Date(Date.now()-3*3600000).toISOString(),held:2,lastRun:{checked:2,added:1,failed:1,stoppedBy:''},stocks:{'synthetic-beta':{result:'failed',checkedAt:when}}};
 children['mv-data'].push(file('signals-copy','_market-view-signals.json'),file('plans-copy','_market-view-comments.json'));
 // A year of invented history, so the chart and its comparison chips can be seen.
 const days=Array.from({length:53},(_,i)=>new Date(Date.now()-(52-i)*7*86400000).toISOString().slice(0,10)),closes=(from,rise,wave)=>days.map((d,i)=>[d,from*(1+rise*i/52+Math.sin(i/4)*wave)]);
 children['mv-data'].push(file('history-copy','_market-view-history.json'));
 docs['history-copy']={version:1,points:days.map((date,i)=>({date,accounts:{'synthetic-account':{invested:2500,value:2500*(0.93+0.11*i/52+Math.sin(i/3)*0.02)}}})),benchmark:{closes:closes(100,0.06,0.015)},sp500:{closes:closes(100,0.09,0.01),usd:closes(100,0.07,0.01)},gold:{closes:closes(100,0.16,0.012)}};
 docs['plans-copy']={version:1,notes:[],plans:[{slug:'synthetic-alpha',plan:'buy',at:when},{slug:'synthetic-beta',plan:'exit',at:when}]};
 docs['signals-copy']={version:1,checkedAt:when,publicKey:'BOr4tSyntheticKey',history:[],stocks:{
  'synthetic-alpha':{plan:'buy',name:'SYNTHETIC Alpha',price:103,signal:{kind:'buy',since:when,level:{name:'50-day average',price:102},why:'Invented: turned up near its 50-day average.',moment:'Near today’s low so far',ai:{agree:true,why:'Invented reasoning: it held the level.',at:when}}},
  'synthetic-beta':{plan:'exit',name:'SYNTHETIC Beta',price:196,signal:{kind:'exit',since:when,level:{name:'resistance',price:197},why:'Invented: turned down near its resistance.',ai:{agree:false,why:'Invented: not clearly turning.',at:when}}}}};
}
// Satellite groups (groups=1): the collector's copy, naming invented symbols.
if(window.location?.search?.includes('groups=1')){
 const symbols={'synthetic-alpha':'ALPHA','synthetic-beta':'BETA'};
 for(const id of ['snapshot-one','snapshot-two'])for(const row of docs[id].tables.holdings)row.symbol=symbols[row.groww_slug];
 children['synthetic-root'].push({...folder('mv-data','market-view-data'),parents:['synthetic-root']});
 children['mv-data']=[file('groups-copy','_market-view-groups.json'),...(children['mv-data']||[])];
 docs['groups-copy']={version:1,savedAt:'2026-01-01T10:00:00Z',groups:[{name:'Synthetic compounders',symbols:['ALPHA','ABSENT']},{name:'Small bets',symbols:['BETA']}]};
}
// Overview history with comparison closes (overview=1): invented values, starting below 1x.
if(window.location?.search?.includes('overview=1')){
 const dates=Array.from({length:60},(_,i)=>new Date(Date.UTC(2026,8,1+i*2)).toISOString().slice(0,10));
 const line=(from,step)=>dates.map((d,i)=>[d,from+i*step+(i%7)*step*2]);
 children['synthetic-root'].push({...folder('mv-data','market-view-data'),parents:['synthetic-root']});
 children['mv-data']=[file('history-copy','_market-view-history.json'),...(children['mv-data']||[])];
 docs['history-copy']={version:1,benchmark:{closes:line(100,0.1)},gold:{closes:line(50,0.12)},sp500:{closes:line(400,0.7),usd:line(5,0.004)},realEstate:{Ratnagiri:[['2026-09-01',4000]]},
  points:dates.map((date,i)=>({date,accounts:{example_one:{invested:2000,value:1800+i*6+(i%5)*25},example_two:{invested:500,value:450+i}}}))};
}
let appCacheFile=null,appCacheData=null;
if(typeof localStorage!=='undefined'){try{appCacheData=JSON.parse(localStorage.getItem('marketView.syntheticDriveCache'));if(appCacheData)appCacheFile={id:'synthetic-cache',size:'1000',name:localStorage.getItem('marketView.syntheticCacheName'),mimeType:'application/json',parents:['synthetic-root'],capabilities:{canEdit:true}};}catch{}}
let mediaDownloads=0;
window.fetch=async function(input,options){
 if(this!==window)throw new TypeError("Failed to execute 'fetch' on 'Window': Illegal invocation");
 const url=new URL(input);
 if(window.location?.search?.includes('slow=1'))await new Promise(resolve=>setTimeout(resolve,600));
 if(window.location?.search?.includes('offline=1'))throw new TypeError('Synthetic offline');
 if(window.location?.search?.includes('denied=1'))return new Response('',{status:403});
 if(url.origin!=='https://www.googleapis.com'||options.headers.Authorization!=='Bearer synthetic-ui-token')throw new Error('Unexpected test request');
 if(url.pathname==='/upload/drive/v3/files/synthetic-cache'&&options.method==='PATCH'){
  appCacheData=JSON.parse(options.body);if(typeof localStorage!=='undefined')localStorage.setItem('marketView.syntheticDriveCache',options.body);return Response.json({id:'synthetic-cache'});
 }
 if(url.pathname==='/drive/v3/files/synthetic-cache')return Response.json(appCacheData);
 if(usageMode&&url.pathname==='/drive/v3/about')return Response.json({user:{displayName:'Synthetic Viewer',emailAddress:'viewer@example.test',permissionId:'11111111'}});
 if(usageMode&&url.pathname==='/upload/drive/v3/files/usage-me'&&options.method==='PATCH'){docs['usage-me']=JSON.parse(options.body);return Response.json({id:'usage-me'});}
 if(usageMode&&url.pathname==='/drive/v3/files'&&options.method==='POST'&&JSON.parse(options.body).parents?.[0]==='usage-folder'){children['usage-folder'].push(file('usage-me',JSON.parse(options.body).name));return Response.json({id:'usage-me'});}
 if(url.pathname==='/drive/v3/files'&&options.method==='POST'&&JSON.parse(options.body).name==='_market-view-comments.json'){children['mv-data'].push(file('comments-copy','_market-view-comments.json'));return Response.json({id:'comments-copy'});}
 if(url.pathname==='/upload/drive/v3/files/comments-copy'&&options.method==='PATCH'){docs['comments-copy']=JSON.parse(options.body);return Response.json({id:'comments-copy'});}
 if(url.pathname==='/drive/v3/files'&&options.method==='POST'&&JSON.parse(options.body).name==='_market-view-push.json'){children['mv-data'].push(file('push-copy','_market-view-push.json'));return Response.json({id:'push-copy'});}
 if(url.pathname==='/upload/drive/v3/files/push-copy'&&options.method==='PATCH'){docs['push-copy']=JSON.parse(options.body);window.syntheticPush=docs['push-copy'];return Response.json({id:'push-copy'});}
 if(url.pathname==='/drive/v3/files'&&options.method==='POST'){
  const metadata=JSON.parse(options.body);if(metadata.parents?.[0]!=='synthetic-root'&&!(usageMode&&metadata.parents?.[0]==='mv-data'))throw new Error('Unexpected fixture write');
  appCacheFile={id:'synthetic-cache',name:metadata.name,size:'1000',mimeType:'application/json',parents:['synthetic-root'],capabilities:{canEdit:true}};if(typeof localStorage!=='undefined')localStorage.setItem('marketView.syntheticCacheName',metadata.name);return Response.json({id:'synthetic-cache'});
 }
 if(url.searchParams.get('spaces')==='drive'&&url.searchParams.get('q')?.includes('_market-view-dashboard-cache.json'))return Response.json({files:appCacheFile&&url.searchParams.get('q').includes(appCacheFile.name)?[appCacheFile]:[]});
 if(window.location?.search?.includes('updatefail=1')&&url.pathname==='/drive/v3/files')throw new TypeError('Synthetic update failed');
 if(url.pathname==='/drive/v3/files') {
  if(url.searchParams.get('q').includes("name = 'market-data'"))return Response.json({files:window.location?.search?.includes('folders=multiple')?[folder('synthetic-root','market-data'),folder('synthetic-second','market-data')]:[folder('synthetic-root','market-data')]});
  const ids=[...url.searchParams.get('q').matchAll(/'([^']+)' in parents/g)].map(x=>x[1]);
  const wanted=[...url.searchParams.get('q').matchAll(/name = '(_market-view-[^']+)'/g)].map(x=>x[1]);
  return Response.json({files:ids.flatMap(id=>children[id]||[]).filter(f=>!wanted.length||wanted.includes(f.name))});
 }
 const id=decodeURIComponent(url.pathname.split('/').at(-1));
 if(id==='synthetic-root')return Response.json({...folder(id,'SYNTHETIC portfolio'),capabilities:{canAddChildren:!window.location?.search?.includes('viewer=1')}});
 if(docs[id]){mediaDownloads++;if(typeof document!=='undefined')document.querySelector('[role=note]').textContent='SYNTHETIC TEST FIXTURE — invented data, fake authorization, no Google requests. File downloads: '+mediaDownloads;return Response.json(docs[id]);}
 return new Response('',{status:404});
};
// The review page (analysis=1) signs itself in, as View Back's local viewer does.
if(window.location?.search?.includes('analysis=1'))window.addEventListener('load',()=>setTimeout(()=>{
 const panel=document.getElementById('connect-panel');if(!panel||panel.hidden)return;
 document.getElementById('client-id').value='local.apps.googleusercontent.com';document.getElementById('connect').click();
},300));
