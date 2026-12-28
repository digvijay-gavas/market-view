import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dmaSeries,validTrends,dmaGap,trendGeometry,holdingBar} from '../src/trends.js';
import {buildTrends} from '../automation/history.mjs';

const days=n=>Array.from({length:n},(_,i)=>new Date(Date.UTC(2026,0,1)+i*86400000).toISOString().slice(0,10));

test('200 DMA is the mean of the last 200 closes and missing until a full window',()=>{
 const closes=days(250).map((d,i)=>[d,i+1]);
 const s=dmaSeries(closes.slice().reverse(),{keep:60});
 assert.equal(s.length,60);assert.equal(s.at(-1)[1],250);
 assert.equal(s.at(-1)[2],(51+250)/2,'mean of closes 51..250');
 const short=dmaSeries(closes.slice(0,150));assert.equal(short.at(-1)[2],null,'150 days: no 200 DMA');
 assert.equal(dmaSeries([[ 'bad',1],['2026-01-01',-1],['2026-01-02',5]]).length,1,'invalid rows dropped');
});
test('trends file is validated; price gap uses the live price when given',()=>{
 const doc={version:1,stocks:{synthetic:{points:[['2026-01-01',100,null],['2026-01-02',110,100]]},broken:{points:[['x',1,2]]}}};
 const t=validTrends(doc);assert.deepEqual([...t.stocks.keys()],['synthetic']);
 const s=t.stocks.get('synthetic');assert.ok(Math.abs(dmaGap(s,null)-10)<1e-9);assert.ok(Math.abs(dmaGap(s,90)+10)<1e-9);
 assert.equal(dmaGap({points:[['2026-01-01',5,null]]},5),null,'no average: unavailable, not zero');
 assert.equal(validTrends({version:2,stocks:{}}),null);
});
test('mini chart paths share one scale and skip days without an average',()=>{
 const g=trendGeometry([['2026-01-01',10,null],['2026-01-02',20,15],['2026-01-03',30,20]],{width:100,height:20,pad:0});
 assert.equal(g.close,'M0.0 20.0 L50.0 10.0 L100.0 0.0');assert.equal(g.dma,'M50.0 15.0 L100.0 10.0');
});
test('holding bar: fill is the value share, the line the share at average buying price',()=>{
 const b=holdingBar(120,100,1000,20);
 assert.equal(b.share,12);assert.equal(b.costShare,10);assert.equal(b.fill,60);assert.equal(b.mark,50);
 assert.equal(holdingBar(null,100,1000,20),null,'missing value: no bar');
 assert.equal(holdingBar(120,null,1000,20).mark,null,'missing cost: no line');
});
test('collector writes trends only for stocks held now',()=>{
 const closes=new Map([['held',new Map(days(5).map((d,i)=>[d,100+i]))],['sold',new Map(days(5).map(d=>[d,50]))]]);
 const doc=buildTrends(closes,new Set(['held']),{held:{symbol:'SYNTH',exchange:'NSE'}},new Date('2026-01-06T00:00:00Z'));
 assert.deepEqual(Object.keys(doc.stocks),['held']);assert.equal(doc.stocks.held.symbol,'SYNTH');assert.equal(doc.window,200);
});
test('BM target on the portfolio bar is target × BM value ÷ portfolio value',async()=>{
 const {bmTargetShare}=await import('../src/trends.js');
 assert.equal(bmTargetShare(10,500,1000),5,'10% of a BM part worth half the portfolio');
 assert.equal(bmTargetShare(null,500,1000),null);assert.equal(bmTargetShare(10,null,1000),null);
 const b=holdingBar(null,null,1000,20,5);assert.equal(b.fill,0,'not held: empty bar');assert.equal(b.target,25);assert.equal(b.mark,null);
});
test('Yahoo name of a symbol: NSE share by name on BSE, other codes and NSE symbols unchanged',async()=>{
 const {yahooTicker}=await import('../src/yahoo.js');
 assert.equal(yahooTicker({symbol:'544937',exchange:'BSE'}),'NSE.BO');
 assert.equal(yahooTicker({symbol:'500325',exchange:'BSE'}),'500325.BO');
 assert.equal(yahooTicker({symbol:'M&M',exchange:'NSE'}),'M&M.NS');
});
