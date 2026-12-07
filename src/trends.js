// Per-stock price trend for the Holdings tab: recent daily closes with their 200-day moving
// average, from market-view-data/_market-view-trends.json (written by the collector from Yahoo
// daily closes). Also the geometry for the holding bar (portfolio share vs. cost share).
export const TRENDS_FILE='_market-view-trends.json';
export const DMA_WINDOW=200;
export const TREND_KEEP=130;   // about six months of trading days on the mini chart
const num=x=>typeof x==='number'&&Number.isFinite(x);
const DAY=/^\d{4}-\d{2}-\d{2}$/;

// closes: [[date, close], ...] in any order. Returns the last `keep` days as [date, close, dma]
// where dma is the mean of that day's and the previous window-1 closes (null until a full window).
export function dmaSeries(closes,{window=DMA_WINDOW,keep=TREND_KEEP}={}){
 const s=(closes||[]).filter(([d,c])=>DAY.test(d)&&num(c)&&c>0).sort((a,b)=>a[0].localeCompare(b[0]));
 const out=[];let sum=0;
 for(let i=0;i<s.length;i++){sum+=s[i][1];if(i>=window)sum-=s[i-window][1];out.push([s[i][0],s[i][1],i>=window-1?Math.round(sum/window*100)/100:null]);}
 return out.slice(-keep);
}
export function validTrends(doc){
 if(doc?.version!==1||!doc.stocks||typeof doc.stocks!=='object')return null;
 const stocks=new Map();
 for(const [slug,t] of Object.entries(doc.stocks)){
  const points=(Array.isArray(t?.points)?t.points:[]).filter(p=>Array.isArray(p)&&DAY.test(p[0])&&num(p[1])&&(p[2]===null||num(p[2])));
  if(points.length>=2)stocks.set(slug,{points,window:num(doc.window)?doc.window:DMA_WINDOW});
 }
 return {generatedAt:doc.generatedAt,stocks};
}
// Price vs. latest 200 DMA (%), using today's price when known; null without a full window.
export function dmaGap(trend,price){
 const last=trend?.points?.at(-1);if(!last||!num(last[2]))return null;
 const p=num(price)&&price>0?price:last[1];return (p/last[2]-1)*100;
}
// SVG paths for a w×h sparkline: close line and DMA line on a shared y-scale.
export function trendGeometry(points,{width=96,height=28,pad=2}={}){
 const vals=points.flatMap(p=>num(p[2])?[p[1],p[2]]:[p[1]]),lo=Math.min(...vals),hi=Math.max(...vals),span=hi-lo||1;
 const x=i=>pad+(points.length<2?0:i*(width-2*pad)/(points.length-1)),y=v=>pad+(hi-v)*(height-2*pad)/span;
 // A gap (null DMA before a full window) starts a new subpath.
 const line=k=>{let d='',pen=false;points.forEach((p,i)=>{if(!num(p[k])){pen=false;return;}d+=(pen?'L':'M')+x(i).toFixed(1)+' '+y(p[k]).toFixed(1)+' ';pen=true;});return d.trim();};
 return {close:line(1),dma:line(2),last:[x(points.length-1),y(points.at(-1)[1])],lo,hi,xy:points.map((p,i)=>[x(i),y(p[1])]),dmaXy:points.map((p,i)=>num(p[2])?[x(i),y(p[2])]:null),y};
}
// Holding bar: value share of the portfolio (fill) and where it would be at the average buying
// price (cost share of the portfolio's current value). Scaled to the largest row so small
// weights stay visible; returns percentages of the track width.
// targetShare (optional): the BM target expressed as a share of the whole portfolio (dotted line).
export function holdingBar(value,cost,total,scale,targetShare=null){
 if(!num(total)||total<=0||!num(scale)||scale<=0||(!num(value)&&!num(targetShare)))return null;
 const w=v=>Math.min(100,Math.max(0,v/scale*100)),share=num(value)?value/total*100:null,costShare=num(cost)?cost/total*100:null;
 return {share,costShare,targetShare:num(targetShare)?targetShare:null,fill:share===null?0:w(share),mark:costShare===null?null:w(costShare),target:num(targetShare)?w(targetShare):null};
}
// BM targets are shares of the BM holdings; on the portfolio bar they become target × (BM value ÷
// portfolio value): where the stock would sit if the BM part matched its targets.
export function bmTargetShare(target,bmValue,total){return num(target)&&num(bmValue)&&num(total)&&total>0?target*bmValue/total:null;}
