import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildHistory} from '../automation/history.mjs';
import {historySeries,chartGeometry,validHistory} from '../src/history.js';

const closes=new Map([['a',new Map([['2026-11-02',10],['2026-11-03',11],['2026-11-04',12]])],['b',new Map([['2026-11-03',20],['2026-11-04',22]])]]);
const captures=[
 {account:'x',at:'2026-11-02T10:00:00Z',rows:[{groww_slug:'a',name:'A',qty:10,invested:100,price:10}]},
 {account:'y',at:'2026-11-03T10:00:00Z',rows:[{groww_slug:'b',name:'B',qty:5,invested:100,price:20}]},
 {account:'x',at:'2026-11-04T04:00:00Z',rows:[{groww_slug:'a',name:'A',qty:20,invested:210,price:12}]},
];
test('history values each account from its latest capture at that day\'s close',()=>{
 const h=buildHistory({captures,closes,to:'2026-11-04'});
 assert.deepEqual(h.points.map(p=>p.date),['2026-11-02','2026-11-03','2026-11-04']);
 assert.deepEqual(h.points[0].accounts.x,{invested:100,value:100,priced:1,fallback:0,capturedAt:'2026-11-02T10:00:00Z'});
 assert.equal(h.points[1].accounts.x.value,110);assert.equal(h.points[1].accounts.y.value,100);
 assert.equal(h.points[2].accounts.x.value,240,'new capture (20 shares) used from its own day');assert.equal(h.points[2].accounts.x.invested,210);
});
test('history XIRR uses only lots bought by each day',()=>{
 const report={partition:'x',as_of:'2026-11-25',captured_at:'2026-11-25T00:00:00Z',tables:{open_lots:[{stock_name:'A',isin:'I1',quantity:10,buy_value:100,buy_date:'2026-10-02'},{stock_name:'A',isin:'I1',quantity:10,buy_value:110,buy_date:'2026-11-04'}]}};
 const h=buildHistory({captures:[captures[0],captures[2]],closes,reports:[report],to:'2026-11-04'});
 assert.ok(h.points[0].xirr.x.rate===0||Math.abs(h.points[0].xirr.x.rate)<1e-6,'value equals cost on day one');
 assert.ok(h.points[1].xirr.all.rate>0);assert.equal(h.points[2].xirr.all.coverage,1);
});
test('series starts when every chosen account has data; XIRR only for all or one account',()=>{
 const h=validHistory(buildHistory({captures,closes,to:'2026-11-04'}));
 const all=historySeries(h,null,'multiple');assert.equal(all.since,'2026-11-03');assert.equal(all.points.length,2);
 assert.ok(Math.abs(all.points[0].value-1.05)<1e-9,'(110+100)/(100+100)');
 assert.equal(historySeries(h,['x'],'multiple').points.length,3);
 assert.equal(historySeries(h,['x','y','z'],'multiple').points.length,2,'unknown accounts are ignored');
 const g=chartGeometry(all.points,{base:1});assert.ok(g.path.startsWith('M'));assert.ok(g.ticks.some(t=>t.base&&t.v===1),'break-even line at 1');
 assert.equal(chartGeometry(all.points.slice(0,1)),null);
 assert.equal(validHistory({version:2,points:[]}),null);
});
test('Nifty line is rebased to 1.00 on the first charted day, using the last close on or before each day',async()=>{
 const {benchmarkSeries,rangeStart,availableRanges,chartGeometry}=await import('../src/history.js');
 const doc={benchmark:{closes:[['2026-10-02',100],['2026-10-05',110],['2026-10-07',121]]}};
 const s=benchmarkSeries(doc,['2026-10-05','2026-10-06','2026-10-07']);
 assert.deepEqual(s.map(p=>+p.value.toFixed(4)),[1,1,1.1],'holiday uses the previous close');
 assert.equal(benchmarkSeries(doc,['2026-10-01'])[0]?.value,undefined,'no close yet: no line');
 assert.deepEqual(benchmarkSeries({},['2026-10-05']),[]);
 const pts=['2026-09-01','2026-10-15','2026-11-20','2026-12-01'].map((date,i)=>({date,value:1+i/100}));
 assert.equal(rangeStart(pts,30),'2026-11-20');assert.equal(rangeStart(pts,null),'2026-09-01');
 assert.deepEqual(availableRanges(pts),['1M','All'],'only ranges shorter than the history');
 const g=chartGeometry(pts,{base:1,others:[pts.map(p=>({date:p.date,value:2}))]});
 assert.ok(g.series[0].path.startsWith('M'));assert.ok(g.ticks.at(-1).v>=2,'scale covers the benchmark too');
});
