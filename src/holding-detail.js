// Pure helpers for the holding detail card and the Core/Satellite split: per-stock day change,
// dividend payouts, and the grouping of holdings into the user's chosen Core and the rest.
const num=x=>typeof x==='number'&&Number.isFinite(x);
const DAY=/^\d{4}-\d{2}-\d{2}$/;
const name=x=>typeof x==='string'?x.trim().replace(/\s+/g,' ').toUpperCase():'';
export const istDate=(now=new Date())=>new Date(+now+330*60000).toISOString().slice(0,10);

// Day change from the saved daily closes when no live quote supplied it. The base is the last
// close before today; when the newest close already is today's (or equals the price, e.g. on a
// weekend) the day before it is the base, so the figure is the last trading day's move.
export function dayFromTrend(trend,price,today=istDate()){
 const pts=trend?.points;if(!Array.isArray(pts)||pts.length<2||!num(price)||price<=0)return null;
 const last=pts.at(-1);let base=pts.at(-2);
 if(last[0]<today&&Math.abs(price/last[1]-1)>=1e-4)base=last;
 return num(base[1])&&base[1]>0?{pct:(price/base[1]-1)*100,base:base[1],since:base[0]}:null;
}
// Position-level day change from per-account rows carrying a live day % (see applyQuotes).
export function dayFromRows(rows){
 if(!rows.length||!rows.every(r=>num(r.dayPct)&&num(r.value)))return null;
 const change=rows.reduce((s,r)=>s+(r.value-r.value/(1+r.dayPct/100)),0),value=rows.reduce((s,r)=>s+r.value,0),base=value-change;
 return base>0?{pct:change/base*100,amount:change}:null;
}

// ISIN of a holding: the public map, else the single ISIN its P&L lots carry under the same name,
// else a dividend credit with the same name. Never guessed beyond that.
export function resolveIsin(position,{known={},reports=[],credits=[]}={}){
 const slug=String(position.key||'').toLowerCase();if(known[slug])return known[slug];
 const n=name(position.name),found=new Set();
 for(const r of reports)for(const l of r.tables?.open_lots||[])if(name(l.stock_name)===n&&l.isin)found.add(l.isin);
 if(found.size===1)return [...found][0];
 for(const c of credits)if(c.name&&name(c.name)===n&&c.isin)found.add(c.isin);
 return found.size===1?[...found][0]:null;
}
// Credits per ISIN, newest first. `credits` are already de-duplicated across overlapping reports.
export function dividendsByIsin(credits){
 const map=new Map();
 for(const c of credits){if(!c?.isin)continue;(map.get(c.isin)||map.set(c.isin,[]).get(c.isin)).push({date:c.ex_date,shares:c.shares,amount:c.amount,perShare:num(c.per_share)?c.per_share:num(c.shares)&&c.shares>0?c.amount/c.shares:null,account:c.account||null});}
 for(const rows of map.values())rows.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
 return map;
}
export function dividendSummary(rows,cost){
 if(!rows?.length)return {total:0,count:0,last:null,yieldOnCost:null,rows:[]};
 const total=rows.reduce((s,r)=>s+(num(r.amount)?r.amount:0),0);
 return {total,count:rows.length,last:rows[0],yieldOnCost:num(cost)&&cost>0?total/cost*100:null,rows};
}

// Core/Satellite: `core` is the set of holding keys the user marked Core; everything else held is
// Satellite. Values missing are left out of the totals (never counted as zero).
export function coreSplit(positions,core){
 const set=new Set(core||[]),side=(p,core)=>core?set.has(p.key):!set.has(p.key);
 const make=isCore=>{const rows=positions.filter(p=>side(p,isCore)&&num(p.value)&&p.value>0).sort((a,b)=>b.value-a.value);
  const cost=rows.filter(p=>num(p.cost)).reduce((s,p)=>s+p.cost,0),value=rows.reduce((s,p)=>s+p.value,0);
  return {rows,value,cost,pnl:rows.length?value-cost:null,returnPct:cost>0?(value/cost-1)*100:null};};
 const c=make(true),s=make(false),total=c.value+s.value;
 return {core:{...c,share:total>0?c.value/total*100:null},satellite:{...s,share:total>0?s.value/total*100:null},total};
}

// The Market app's "Core" watchlist, copied daily by the collector to market-view-data.
export const CORE_FILE='_market-view-core.json';
// v1 had only the Core stocks; v2 carries every Screener watchlist (Core plus the satellites).
export function validCore(doc){
 const clean=list=>(Array.isArray(list)?list:[]).filter(x=>x&&typeof x.name==='string'&&x.name.trim()).map(x=>({name:x.name.trim(),symbol:typeof x.symbol==='string'&&x.symbol?x.symbol.toUpperCase():null}));
 let lists;
 if(doc?.version===1&&Array.isArray(doc.stocks))lists=[{partition:'core_watchlist',name:'Core',role:'core',stocks:clean(doc.stocks)}];
 else if(doc?.version===2&&Array.isArray(doc.lists))lists=doc.lists.filter(l=>l&&typeof l.partition==='string'&&['core','satellite'].includes(l.role)).map(l=>({partition:l.partition,name:typeof l.name==='string'&&l.name.trim()?l.name.trim():l.partition,role:l.role,asOf:l.asOf||null,stocks:clean(l.stocks)}));
 else return null;
 const core=lists.find(l=>l.role==='core');if(!core?.stocks.length)return null;
 return {lists,core,satellites:lists.filter(l=>l.role==='satellite'&&l.stocks.length),generatedAt:doc.generatedAt,source:doc.source||{asOf:core.asOf}};
}
const flat=x=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,'');
// Screener names are shortened ("Fedbank Financi.", "C D S L"), so match by exchange symbol first,
// then by the shortened name being the start of the holding's name. A name that fits two holdings
// is left unmatched rather than guessed.
export function matchCore(positions,core){
 const keys=new Set(),unmatched=[];
 for(const s of core?.stocks||[]){
  const bySymbol=s.symbol?positions.filter(p=>p.symbol&&p.symbol.toUpperCase()===s.symbol):[];
  const stem=flat(s.name),byName=stem.length>=4?positions.filter(p=>flat(p.name).startsWith(stem)||flat(p.key).startsWith(stem)):[];
  const hit=bySymbol.length===1?bySymbol:byName.length===1?byName:[];
  if(hit.length)keys.add(hit[0].key);else unmatched.push(s.name);
 }
 return {keys:[...keys],unmatched};
}

// Core planet, one satellite per satellite list in the Market data, and the holdings in none of them.
// A holding in several lists goes to the first (Core before satellites). satellites: [{id,name,keys}].
export function groupHoldings(positions,coreKeys,satellites=[]){
 const held=positions.filter(p=>num(p.value)&&p.value>0),used=new Set();
 const make=(id,name,role,rows)=>{rows=[...rows].sort((a,b)=>b.value-a.value);const cost=rows.filter(p=>num(p.cost)).reduce((s,p)=>s+p.cost,0),value=rows.reduce((s,p)=>s+p.value,0);
  return {id,name,role,rows,value,cost,pnl:rows.length?value-cost:null,returnPct:cost>0?(value/cost-1)*100:null};};
 const take=keys=>{const set=new Set(keys);const rows=held.filter(p=>set.has(p.key)&&!used.has(p.key));rows.forEach(p=>used.add(p.key));return rows;};
 const groups=[make('core','Core','core',take(coreKeys||[]))];
 for(const s of satellites)groups.push(make(s.id,s.name,'satellite',take(s.keys)));
 const other=make('other','Other','other',held.filter(p=>!used.has(p.key)));
 const total=groups.reduce((t,g)=>t+g.value,0)+other.value;
 for(const g of [...groups,other])g.share=total>0?g.value/total*100:null;
 return {groups,other,total};
}

// Equivalent holding period: the cost-weighted average age of the purchase lots, i.e. how long the
// average rupee has been invested. Beside the annualised XIRR it shows that a 33% a year return on money
// that has only been in for about six months is a much smaller gain so far. `actualPct` is the gain on
// the lots' cost (the same cash flows the XIRR uses). null without lots.
const dayNo=d=>Date.parse(d+'T00:00:00Z')/86400000;
export function holdingPeriod(h){
 if(!h?.lots?.length||!num(h.value))return null;
 const asOf=dayNo(h.asOf),lots=h.lots.filter(l=>num(l.cost)&&l.cost>0&&DAY.test(l.date)&&dayNo(l.date)<=asOf);
 const cost=lots.reduce((s,l)=>s+l.cost,0);if(!lots.length||!(cost>0))return null;
 const avgDays=lots.reduce((s,l)=>s+l.cost*(asOf-dayNo(l.date)),0)/cost,first=lots.map(l=>l.date).sort()[0];
 return {asOf:h.asOf,first,avgDays,avgDate:new Date((asOf-avgDays)*86400000).toISOString().slice(0,10),spanDays:asOf-dayNo(first),cost,value:h.value,actualPct:(h.value/cost-1)*100,lots:lots.map(l=>({date:l.date,cost:l.cost,account:l.account||null,quantity:num(l.quantity)&&l.quantity>0?l.quantity:null}))};
}
export const periodLabel=days=>days<45?Math.max(1,Math.round(days))+' days':days<540?(days/30.4375).toFixed(1)+' months':(days/365.25).toFixed(1)+' years';
