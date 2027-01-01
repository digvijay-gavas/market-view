// Overview history chart: current value ÷ invested (1 = break-even) or open-holdings XIRR (%) per
// trading day, from market-view-data/_market-view-history.json (written by the collector).
export const HISTORY_FILE='_market-view-history.json';
const num=x=>typeof x==='number'&&Number.isFinite(x);
const DAY=/^\d{4}-\d{2}-\d{2}$/;

export function validHistory(doc){
 if(doc?.version!==1||!Array.isArray(doc.points))return null;
 const points=doc.points.filter(p=>DAY.test(p?.date)&&p.accounts&&typeof p.accounts==='object').sort((a,b)=>a.date.localeCompare(b.date));
 return {...doc,points};
}
// accounts: names to include (null = all accounts present in the history).
// A point is used only when every chosen account has data that day, so the line never jumps
// because an account's first capture joins the total.
export function historySeries(doc,accounts,metric='multiple'){
 if(!doc?.points?.length)return {points:[],reason:'No history recorded yet.'};
 const all=[...new Set(doc.points.flatMap(p=>Object.keys(p.accounts)))].sort();
 const chosen=accounts===null?all:accounts.filter(a=>all.includes(a));
 if(!chosen.length)return {points:[],reason:'No history for the chosen accounts.'};
 if(metric==='xirr'&&accounts!==null&&chosen.length>1&&chosen.length<all.length)return {points:[],reason:'XIRR history is kept for all accounts together or one account at a time.'};
 const key=metric==='xirr'?(chosen.length===all.length?'all':chosen[0]):null;
 const points=[];
 for(const p of doc.points){
  if(!chosen.every(a=>p.accounts[a]))continue;
  if(metric==='xirr'){const x=p.xirr?.[key];if(num(x?.rate))points.push({date:p.date,value:x.rate*100,coverage:x.coverage});continue;}
  let invested=0,value=0;for(const a of chosen){invested+=p.accounts[a].invested;value+=p.accounts[a].value;}
  if(invested>0)points.push({date:p.date,value:value/invested,invested,current:value});
 }
 const since=points[0]?.date;
 return {points,since,accounts:chosen,reason:points.length?'':'Not enough history yet.'};
}
// Chart geometry in a fixed viewBox; the caller turns it into SVG and handles hover.
// `base` is the reference line: 1 for the multiple (break-even), 0 for XIRR.
// `others`: extra series on the same dates/scale (e.g. Nifty 50), returned as `series` paths.
export function chartGeometry(points,{width=640,height=200,pad={l:44,r:12,t:12,b:24},base=0,others=[]}={}){
 if(points.length<2)return null;
 const values=[...points,...others.flat()].map(p=>p.value).filter(num);let lo=Math.min(base,...values),hi=Math.max(base,...values);
 const span=hi-lo||1;lo-=span*0.08;hi+=span*0.08;
 const step=niceStep((hi-lo)/4),ticks=[];for(let t=Math.ceil(lo/step)*step;t<=hi+1e-9;t+=step)ticks.push(Math.round(t*1e4)/1e4);
 const t0=Date.parse(points[0].date),t1=Date.parse(points.at(-1).date);
 const x=d=>pad.l+(Date.parse(d)-t0)/(t1-t0||1)*(width-pad.l-pad.r),y=v=>pad.t+(hi-v)/(hi-lo)*(height-pad.t-pad.b);
 const xy=points.map(p=>[x(p.date),y(p.value)]);
 const series=others.map(list=>{const pts=list.filter(p=>num(p.value)).map(p=>[x(p.date),y(p.value)]);return {xy:pts,path:pts.length>1?'M'+pts.map(([a,b])=>a.toFixed(1)+','+b.toFixed(1)).join('L'):''};});
 return {width,height,pad,series,ticks:ticks.map(v=>({v,y:y(v),base:Math.abs(v-base)<1e-9})),zero:y(base),xy,path:'M'+xy.map(([a,b])=>a.toFixed(1)+','+b.toFixed(1)).join('L'),
  months:thinMonths(monthTicks(points[0].date,points.at(-1).date),Math.floor((width-pad.l-pad.r)/48)).map(d=>({d,x:x(d)}))};
}
function niceStep(raw){const p=10**Math.floor(Math.log10(raw)),n=raw/p;return (n<=1?1:n<=2?2:n<=5?5:10)*p;}
function monthTicks(from,to){
 const out=[];let [y,m]=from.split('-').map(Number);m++;if(m>12){m=1;y++;}
 for(;;){const d=y+'-'+String(m).padStart(2,'0')+'-01';if(d>to)break;out.push(d);m++;if(m>12){m=1;y++;}}
 return out;
}

// Every month while there is room; otherwise every 2nd, 3rd, 6th month or January of every nth year.
export function thinMonths(months,room){
 const index=d=>+d.slice(0,4)*12+ +d.slice(5,7)-1;
 for(const step of [1,2,3,6,12,24,36,60]){const kept=months.filter(d=>index(d)%step===0);if(kept.length<=Math.max(1,room))return kept;}
 return [];
}

// Time ranges for the chart; a range is offered only when the history is longer than it.
// 'ytd' counts from 1 January of the newest day's year.
export const RANGES=[['1W',7],['1M',30],['3M',91],['6M',182],['YTD','ytd'],['1Y',365],['2Y',730],['3Y',1095],['5Y',1826],['All',null]];
export function rangeStart(points,days){
 if(!points.length||!days)return points[0]?.date;
 const last=points.at(-1).date,from=days==='ytd'?last.slice(0,4)+'-01-01':new Date(Date.parse(last)-days*86400000).toISOString().slice(0,10);
 return points.find(p=>p.date>=from)?.date;
}
export function availableRanges(points){
 if(points.length<2)return ['All'];const span=(Date.parse(points.at(-1).date)-Date.parse(points[0].date))/86400000;
 // This year so far needs an earlier day to leave out, and two days of its own to draw.
 const year=points.at(-1).date.slice(0,4),ytd=points[0].date<year&&points.filter(p=>p.date>=year).length>1;
 return RANGES.filter(([,d])=>d===null||(d==='ytd'?ytd:span>d)).map(([k])=>k);
}
// Benchmark (Nifty 50) rebased to 1.00 on the first charted day: the close on or before each date
// divided by the close on or before the first date.
export function benchmarkSeries(doc,dates){
 const closes=(doc?.benchmark?.closes||[]).filter(c=>Array.isArray(c)&&DAY.test(c[0])&&num(c[1])&&c[1]>0).sort((a,b)=>a[0].localeCompare(b[0]));
 if(!closes.length||!dates.length)return [];
 let i=0,cur=null;const at=d=>{while(i<closes.length&&closes[i][0]<=d){cur=closes[i][1];i++;}return cur;};
 const raw=dates.map(d=>({date:d,close:at(d)})),base=raw[0].close;
 if(!num(base))return [];
 return raw.map(r=>({date:r.date,value:num(r.close)?r.close/base:null,close:r.close}));
}
