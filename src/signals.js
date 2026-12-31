// Buy more and exit signals for holdings with a plan: equations only, over daily bars
// [{date,high,low,close}] oldest first, the last being today's so far. Pure. (ARC-0008)
export const SIGNALS_FILE='_market-view-signals.json';
export const PUSH_FILE='_market-view-push.json';
export const NEAR=.03,LEAVE=.06;
const HISTORY_MAX=500;
const num=x=>typeof x==='number'&&Number.isFinite(x)&&x>0;
const round=v=>Math.round(v*100)/100;
const rupees=v=>'₹'+round(v).toLocaleString('en-IN');

const average=(bars,n)=>bars.length<n?null:round(bars.slice(-n).reduce((a,b)=>a+b.close,0)/n);
// Prices the daily lows (side 'low') or highs turned away from at least twice in the last year.
export function turningLevels(bars,side){
 const year=bars.slice(-250),better=side==='low'?(a,b)=>a<=b:(a,b)=>a>=b,pivots=[];
 for(let i=5;i<year.length-5;i++)if(year.slice(i-5,i+6).every(b=>better(year[i][side],b[side]))&&i-(pivots.at(-1)?.i??-9)>5)pivots.push({i,v:year[i][side]});
 const groups=[];
 for(const {v} of pivots.sort((a,b)=>a.v-b.v)){const g=groups.at(-1);if(g&&v<=g[0]*1.02)g.push(v);else groups.push([v]);}
 return groups.filter(g=>g.length>=2).map(g=>round(g.reduce((a,b)=>a+b,0)/g.length));
}
export function levels(bars,kind){
 const past=bars.slice(0,-1);
 return [...[50,100,200].map(n=>({name:n+'-day average',price:average(bars,n),average:true})),
  ...turningLevels(past,kind==='buy'?'low':'high').map(price=>({name:kind==='buy'?'support':'resistance',price}))].filter(l=>num(l.price));
}

// Is a signal due now? kind: 'buy'|'exit'. Returns {kind,level:{name,price},why} or null.
export function evaluate(kind,bars,price){
 if(!['buy','exit'].includes(kind)||bars.length<50||!num(price))return null;
 const buy=kind==='buy',recent=bars.slice(-10),before=bars.slice(-40,-10),ago=bars.at(-6).close;
 // Turning: no new low (high) for 10 trading days, and past the close 5 days ago.
 const held=buy?Math.min(...recent.map(b=>b.low))>Math.min(...before.map(b=>b.low)):Math.max(...recent.map(b=>b.high))<Math.max(...before.map(b=>b.high));
 if(!held||!(buy?price>ago:price<ago))return null;
 const near=levels(bars,kind).filter(l=>{
  const gap=price/l.price-1;
  // An average is resistance only from below; a price over it has broken through.
  return Math.abs(gap)<=NEAR&&(buy||!l.average||gap<=0);
 }).sort((a,b)=>Math.abs(price/a.price-1)-Math.abs(price/b.price-1));
 if(!near.length)return null;
 const level={name:near[0].name,price:near[0].price};
 return {kind,level,why:(buy?'Turned up':'Turned down')+' near its '+level.name+' ('+rupees(level.price)+'): no new '+(buy?'low':'high')+' for 10 trading days, and '+(buy?'above':'below')+' the price 5 days ago ('+rupees(ago)+').'};
}
// A signal once given stays while the price is in its zone, so it does not flicker at the edge.
export function stillHolds(signal,price){
 const gap=price/signal.level.price-1;
 return signal.kind==='buy'?gap>=-NEAR&&gap<=LEAVE:gap<=NEAR&&gap>=-LEAVE;
}
export function moment(kind,today,price){
 if(!num(today?.low)||!num(today?.high)||today.high<=today.low)return '';
 return kind==='buy'&&price<=today.low*1.01?'Near today’s low so far':kind==='exit'&&price>=today.high*.99?'Near today’s high so far':'';
}

export function validSignals(doc){
 return doc?.version===1&&doc.stocks&&typeof doc.stocks==='object'?{checkedAt:doc.checkedAt||'',stocks:new Map(Object.entries(doc.stocks)),history:Array.isArray(doc.history)?doc.history:[],publicKey:typeof doc.publicKey==='string'?doc.publicKey:''}:null;
}
export const addHistory=(history,row)=>[...(history||[]),row].slice(-HISTORY_MAX);
export function minutesAgo(iso,now=new Date()){
 const m=Math.floor((now-Date.parse(iso))/60000);
 return !Number.isFinite(m)?'':m<1?'just now':m<60?m+' min ago':m<1440?Math.floor(m/60)+' h ago':Math.floor(m/1440)+' days ago';
}
export const SIGNAL_WORDS=Object.freeze({buy:'Buy more is possible',exit:'Exit is possible'});
// What Claude said of the equations: agreed, disagreed, or not asked yet.
export const aiWords=ai=>!ai?'Not yet checked by AI':ai.agree?'Confirmed by AI':'Unconfirmed: AI disagrees';
