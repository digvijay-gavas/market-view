// Small pure helpers for the Data "update race" and the Allocation donut.
// Account colours: dark-surface categorical steps validated with the dataviz checker
// (adjacent-pair CVD and normal-vision separation pass on #191d1f). Fixed order, never cycled.
export const ACCOUNT_COLORS=Object.freeze(['#3987e5','#d95926','#199e70','#c98500','#d55181','#9085e9']);
export const OTHER_COLOR='#6b7576';

// The race mixes minutes-old prices with days-old P&L and BM captures, so time is compressed
// (logarithmic): the last hour gets about as much room as the days before it. TAU sets where
// the compression starts; the oldest edge is the next "nice" age at or above the oldest update.
const MIN=60000,HOUR=60*MIN,DAY=24*HOUR,TAU=15*MIN;
const MARKS=[[0,'now'],[10*MIN,'10m'],[HOUR,'1h'],[6*HOUR,'6h'],[DAY,'1d'],[3*DAY,'3d'],[7*DAY,'7d'],[14*DAY,'14d'],[30*DAY,'30d'],[90*DAY,'90d']];
export function raceScale(maxAgeMs){
 const age=Math.max(10*MIN,Number.isFinite(maxAgeMs)?maxAgeMs:0);
 const edge=(MARKS.find(([ms])=>ms>=age)||[age])[0],k=Math.log1p(edge/TAU);
 const at=ms=>1-Math.log1p(ms/TAU)/k;
 // Keep ticks that leave room for their labels (~12% apart).
 const ticks=[];for(const [ms,label] of MARKS.filter(([ms])=>ms<=edge)){const pos=at(ms);if(ms===edge||ticks.every(t=>Math.abs(t.pos-pos)>=0.12))ticks.push({ms,label,pos});}
 if(ticks.length>1&&Math.abs(ticks.at(-2).pos-ticks.at(-1).pos)<0.12)ticks.splice(-2,1);
 return {maxMs:edge,ticks,at};
}
// How far along the "race to now" an update is: 1 = just now, 0 = at the oldest edge of the scale.
export function raceProgress(ageMs,scale){return Math.min(1,Math.max(0,scale.at(Math.max(0,ageMs))));}
export function shortAgo(ageMs){
 const s=Math.max(0,ageMs)/1000;
 return s<60?Math.floor(s)+'s ago':s<3600?Math.floor(s/60)+'m ago':s<86400?Math.floor(s/3600)+'h ago':Math.floor(s/86400)+'d ago';
}

// Stable colour per account name (alphabetical over all accounts in the store), so filtering never repaints.
export function accountColors(allNames){
 const map=new Map();[...new Set(allNames)].sort().forEach((n,i)=>map.set(n,i<ACCOUNT_COLORS.length?ACCOUNT_COLORS[i]:OTHER_COLOR));return map;
}

// Donut slices as SVG paths. Angles start at 12 o'clock and run clockwise.
export function donutSlices(values,{r=80,inner=52,cx=100,cy=100}={}){
 const total=values.reduce((s,v)=>s+(v>0?v:0),0);if(!(total>0))return [];
 let angle=-Math.PI/2;const out=[];
 for(const v of values){
  const share=v>0?v/total:0,sweep=share*Math.PI*2;
  if(share<=0){out.push({share:0,d:''});continue;}
  // A single 100% slice cannot be drawn as one arc; split it into two halves.
  const end=angle+Math.min(sweep,Math.PI*2-1e-6),large=sweep>Math.PI?1:0;
  const p=(rad,a)=>[cx+rad*Math.cos(a),cy+rad*Math.sin(a)].map(n=>n.toFixed(2)).join(' ');
  const d=`M ${p(r,angle)} A ${r} ${r} 0 ${large} 1 ${p(r,end)} L ${p(inner,end)} A ${inner} ${inner} 0 ${large} 0 ${p(inner,angle)} Z`;
  out.push({share,d});angle+=sweep;
 }
 return out;
}
