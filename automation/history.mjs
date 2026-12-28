// Portfolio history for the overview chart: per trading day, each account's holdings (from its
// latest capture on or before that day) valued at that day's closing price, plus open-holdings
// XIRR from the purchase lots bought by then. Written by the collector to
// market-view-data/_market-view-history.json; the viewer only reads it.
import {yahooTicker} from '../src/yahoo.js';
import {GROUPS_FILE,GROUPS_SOURCE,parseGroups} from '../src/groups.js';
import {parseRates,RATES_SOURCE} from '../src/compare.js';
import {openHoldingsXirr} from '../src/xirr.js';
import {dmaSeries,TRENDS_FILE,DMA_WINDOW,TREND_KEEP} from '../src/trends.js';
export const HISTORY_FILE='_market-view-history.json';
export const BENCHMARK={name:'Nifty 50',ticker:'^NSEI'};
// A gold ETF in rupees, for the comparison line (ARC-0006).
export const GOLD={name:'Gold (GOLDBEES)',ticker:'GOLDBEES.NS'};
export const SP500={name:'S&P 500 in rupees',ticker:'^GSPC'},USD_INR='INR=X';
// Each dollar close in rupees, at the latest exchange rate on or before that day.
export function inRupees(usd,rates){
 const list=[...rates].sort((a,b)=>a[0].localeCompare(b[0]));let i=0,rate=null;
 return [...usd].sort((a,b)=>a[0].localeCompare(b[0])).flatMap(([d,v])=>{while(i<list.length&&list[i][0]<=d)rate=list[i++][1];return rate?[[d,Math.round(v*rate*100)/100]]:[];});
}
// The family's real estate rates (ARC-0006); null when there is no file or it cannot be read.
export async function familyRates(publisher){
 const file=(await publisher.children([publisher.rootId])).filter(f=>f.name===RATES_SOURCE).sort((a,b)=>String(b.modifiedTime).localeCompare(String(a.modifiedTime)))[0];
 if(!file)return null;
 try{return parseRates(await publisher.readJSON(file));}catch(error){if(error.authExpired)throw error;return null;}
}
const num=x=>typeof x==='number'&&Number.isFinite(x);
export const istDate=iso=>new Date(Date.parse(iso)+330*60000).toISOString().slice(0,10);

// captures: [{account, at, rows:[{groww_slug,name,qty,invested,price}]}]
// closes: Map(slug -> Map(date -> close)); reports: P&L lot reports (pnl.lots as report docs).
export function buildHistory({captures,closes,reports=[],to=new Date().toISOString().slice(0,10)}){
 const byAccount=new Map();
 for(const c of captures){if(!c.rows?.length)continue;const list=byAccount.get(c.account)||[];list.push({...c,date:istDate(c.at)});byAccount.set(c.account,list);}
 for(const list of byAccount.values())list.sort((a,b)=>a.at.localeCompare(b.at));
 const first=[...byAccount.values()].map(l=>l[0].date).sort()[0];if(!first)return {version:1,points:[]};
 // Trading days: any day with a close for any stock, from the first capture to `to`.
 const days=new Set();for(const series of closes.values())for(const d of series.keys())if(d>=first&&d<=to)days.add(d);
 const sortedCloses=new Map([...closes].map(([slug,m])=>[slug,[...m].sort((a,b)=>a[0].localeCompare(b[0]))]));
 const closeOn=(slug,d)=>{const s=sortedCloses.get(slug);if(!s)return null;let v=null;for(const [day,c]of s){if(day>d)break;v=c;}return v;};
 const points=[];
 for(const d of [...days].sort()){
  const accounts={},snapshots=[];
  for(const [account,list] of byAccount){
   const capture=[...list].reverse().find(c=>c.date<=d);if(!capture)continue;
   let invested=0,value=0,priced=0,fallback=0;const holdings=[];
   for(const r of capture.rows){
    if(!num(r.qty)||r.qty<=0)continue;const close=closeOn(r.groww_slug,d),price=num(close)?close:r.price;
    if(num(close))priced++;else fallback++;
    if(num(r.invested))invested+=r.invested;if(num(price))value+=price*r.qty;
    holdings.push({groww_slug:r.groww_slug,name:r.name,qty:r.qty,invested:r.invested,ltp:num(price)?price:null,current_value:num(price)?price*r.qty:null});
   }
   accounts[account]={invested:Math.round(invested*100)/100,value:Math.round(value*100)/100,priced,fallback,capturedAt:capture.at};
   snapshots.push({partition:account,as_of:d,tables:{holdings}});
  }
  // Lots bought after `d` did not exist yet; holdings sold since then have no lots and drop out
  // (reported as coverage, and withheld below the usual minimum).
  const dated=reports.map(r=>({...r,as_of:d,tables:{open_lots:(r.tables?.open_lots||[]).filter(l=>typeof l.buy_date==='string'&&l.buy_date<=d)}}));
  const rate=s=>{const x=openHoldingsXirr(s,dated);return num(x.rate)?{rate:Math.round(x.rate*1e6)/1e6,coverage:Math.round((x.coverage?.costShare||0)*1000)/1000}:null;};
  const xirr={all:rate(snapshots)};for(const s of snapshots)xirr[s.partition]=rate([s]);
  points.push({date:d,accounts,xirr});
 }
 return {version:1,points};
}

// Trends file: per currently held stock, recent closes with their 200-day average.
export function buildTrends(closes,held,symbols={},now=new Date()){
 const stocks={};
 for(const slug of held){const c=closes.get(slug);if(!c?.size)continue;const points=dmaSeries([...c]);if(points.length>=2)stocks[slug]={symbol:symbols[slug]?.symbol||null,exchange:symbols[slug]?.exchange||null,points};}
 return {version:1,generatedAt:now.toISOString(),window:DMA_WINDOW,keep:TREND_KEEP,stocks};
}
// Yahoo daily closes keyed by IST date.
export async function yahooCloses(m,{from,fetcher=fetch}={}){
 const ticker=m.ticker||yahooTicker(m),period1=Math.floor(Date.parse(from+'T00:00:00Z')/1000)-7*86400,period2=Math.floor(Date.now()/1000)+86400;
 const response=await fetcher('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(ticker)+'?interval=1d&period1='+period1+'&period2='+period2,{headers:{Accept:'application/json','User-Agent':'MarketViewCollector/1.0'},signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw new Error('HISTORY_HTTP_'+response.status);
 const r=(await response.json())?.chart?.result?.[0],ts=r?.timestamp||[],close=r?.indicators?.quote?.[0]?.close||[];
 const out=new Map();ts.forEach((t,i)=>{if(num(close[i])&&close[i]>0)out.set(istDate(new Date(t*1000).toISOString()),Math.round(close[i]*100)/100);});
 return out;
}

// Gathers every recorded capture (the Market app's holdings captures are only read, never
// written) and market-view's position captures, resolves exchange symbols, fetches daily
// closes and writes the history file into market-view-data.
export async function compileHistory(publisher,{instruments={},fetcher=fetch,delay=ms=>new Promise(r=>setTimeout(r,ms)),lookup,now=new Date()}={}){
 const {validateSnapshot,SNAPSHOT}=await import('../src/model.js');
 const store=await publisher.marketViewData(),FOLDER='application/vnd.google-apps.folder';
 const captures=[];
 const scan=async(rootId,dataset,read)=>{
  const top=(await publisher.children([rootId])).filter(f=>f.name===dataset&&f.mimeType===FOLDER);if(!top.length)return;
  for(const part of (await publisher.children(top.map(f=>f.id))).filter(f=>f.mimeType===FOLDER)){
   for(const file of (await publisher.children([part.id])).filter(f=>SNAPSHOT.test(f.name))){
    try{const doc=await publisher.readJSON(file);const rows=read(doc,part.name);if(rows)captures.push({account:part.name,at:doc.captured_at,rows});}catch(error){if(error.authExpired)throw error;}
   }
  }
 };
 await scan(publisher.rootId,'groww.live_holdings',(doc,p)=>validateSnapshot(doc,'groww.live_holdings',p).tables.holdings.map(r=>({groww_slug:r.groww_slug,name:r.name,qty:r.qty,invested:r.invested,price:r.ltp??null})));
 await scan(store.rootId,'portfolio.positions',doc=>doc?.dataset==='portfolio.positions'&&typeof doc.captured_at==='string'&&Array.isArray(doc.tables?.positions)?doc.tables.positions.map(r=>({groww_slug:r.groww_slug,name:r.name,qty:r.qty,invested:r.invested,price:r.reference_price??null,exchange:r.exchange,symbol:r.symbol})):null);
 const loaded=await publisher.load(publisher.rootId);
 const symbols={...instruments};
 for(const s of loaded.snapshots)for(const r of s.tables.holdings)if(r.symbol&&!symbols[r.groww_slug])symbols[r.groww_slug]={symbol:r.symbol,exchange:r.exchange};
 for(const c of captures)for(const r of c.rows)if(r.symbol&&!symbols[r.groww_slug])symbols[r.groww_slug]={symbol:r.symbol,exchange:r.exchange};
 const slugs=[...new Set(captures.flatMap(c=>c.rows.filter(r=>num(r.qty)&&r.qty>0).map(r=>r.groww_slug)))];
 const from=captures.map(c=>istDate(c.at)).sort()[0];
 // Stocks held now (each account's newest capture) also get a trend: enough closes for a
 // 200-day average over the last ~6 months (about 330 trading days, so ~500 calendar days).
 const latest=new Map();for(const c of captures)if(!latest.has(c.account)||c.at>latest.get(c.account).at)latest.set(c.account,c);
 const held=new Set([...latest.values()].flatMap(c=>c.rows.filter(r=>num(r.qty)&&r.qty>0).map(r=>r.groww_slug)));
 const trendFrom=istDate(new Date(+now-500*86400000).toISOString());
 const closes=new Map(),missing=[];
 for(const slug of slugs){
  if(!symbols[slug]&&lookup)try{const m=await lookup(slug);if(m)symbols[slug]=m;}catch{}
  const m=symbols[slug];if(!m){missing.push(slug);continue;}
  try{closes.set(slug,await yahooCloses(m,{from:held.has(slug)&&trendFrom<from?trendFrom:from,fetcher}));}catch{missing.push(slug);}
  await delay(250);
 }
 const history=buildHistory({captures,closes,reports:loaded.reports||[],to:istDate(now.toISOString())});
 // Nifty 50 and gold closes for the overview chart's comparison lines (the viewer rebases them).
 const series=async m=>{try{const c=await yahooCloses({ticker:m.ticker},{from,fetcher});return {...m,closes:[...c].sort((a,b)=>a[0].localeCompare(b[0]))};}catch{return null;}};
 const benchmark=await series(BENCHMARK),gold=await series(GOLD),realEstate=await familyRates(publisher);
 const usd=await series(SP500),fx=await series({ticker:USD_INR}),sp500=usd?{...SP500,usd:usd.closes,closes:fx?inRupees(usd.closes,fx.closes):[]}:null;
 const doc={...history,benchmark,sp500,gold,realEstate,generatedAt:now.toISOString(),from,captures:captures.length,stocks:slugs.length,unpriced:missing};
 await store.jsonFile(HISTORY_FILE,store.rootId,doc);
 await store.jsonFile(TRENDS_FILE,store.rootId,buildTrends(closes,held,symbols,now));
 return {points:history.points.length,captures:captures.length,stocks:slugs.length,unpriced:missing.length,instruments:symbols};
}

// Watchlists: the Market app keeps Screener watchlists (dataset screener.watchlist, one partition
// each). The "Core" one is the core holdings; every other list is a satellite. market-view reads only
// its own folder, so each list's newest capture is copied there every day as names and exchange
// symbols (no prices or ratios).
export const CORE_FILE='_market-view-core.json';
// Satellite groups (ARC-0005): the family's own file in market-data, copied beside the Core list. A
// file that cannot be read as groups leaves the last copy; a removed file empties it.
export async function copyGroups(publisher,store,{now=new Date()}={}){
 const file=(await publisher.children([publisher.rootId])).filter(f=>f.name===GROUPS_SOURCE).sort((a,b)=>String(b.modifiedTime).localeCompare(String(a.modifiedTime)))[0];
 if(!file){
  if((await publisher.children([store.rootId])).some(f=>f.name===GROUPS_FILE))await store.jsonFile(GROUPS_FILE,store.rootId,{version:1,generatedAt:now.toISOString(),savedAt:null,groups:[]});
  return {copied:false,reason:'NO_GROUPS_FILE'};
 }
 let groups=null;try{groups=parseGroups(await publisher.readJSON(file));}catch(error){if(error.authExpired)throw error;}
 if(!groups)return {copied:false,reason:'GROUPS_INVALID'};
 await store.jsonFile(GROUPS_FILE,store.rootId,{version:1,generatedAt:now.toISOString(),savedAt:file.modifiedTime||null,groups});
 return {copied:true,groups:groups.map(g=>[g.name,g.symbols.length])};
}
export async function copyCoreList(publisher,store,{now=new Date()}={}){
 const FOLDER='application/vnd.google-apps.folder',SNAP=/^\d{8}T\d{6}Z__[0-9a-f]{12}\.json$/;
 const top=(await publisher.children([publisher.rootId])).filter(f=>f.name==='screener.watchlist'&&f.mimeType===FOLDER);if(!top.length)return {copied:false,reason:'NO_WATCHLIST_DATASET'};
 const lists=[];
 for(const part of (await publisher.children(top.map(f=>f.id))).filter(f=>f.mimeType===FOLDER)){
  const file=(await publisher.children([part.id])).filter(f=>SNAP.test(f.name)).sort((a,b)=>b.name.localeCompare(a.name))[0];if(!file)continue;
  const doc=await publisher.readJSON(file),rows=doc?.tables?.rows;if(doc?.dataset!=='screener.watchlist'||!Array.isArray(rows))continue;
  const stocks=rows.filter(r=>r&&typeof r.screener_name==='string'&&r.screener_name.trim()).map(r=>({symbol:typeof r.screener_symbol==='string'?r.screener_symbol.trim().toUpperCase():null,name:r.screener_name.trim()}));
  const name=String(doc.meta?.watchlist||part.name.replace(/_watchlist$/,'')).trim();
  lists.push({partition:part.name,name,role:part.name==='core_watchlist'?'core':'satellite',capturedAt:doc.captured_at,asOf:doc.as_of,stocks});
 }
 if(!lists.some(l=>l.role==='core'))return {copied:false,reason:'NO_CORE_WATCHLIST'};
 lists.sort((a,b)=>(a.role==='core'?0:1)-(b.role==='core'?0:1)||a.name.localeCompare(b.name));
 await store.jsonFile(CORE_FILE,store.rootId,{version:2,generatedAt:now.toISOString(),lists});
 return {copied:true,lists:lists.map(l=>[l.name,l.role,l.stocks.length])};
}
