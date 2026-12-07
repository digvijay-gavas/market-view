import {test} from 'node:test';
import assert from 'node:assert/strict';
import {dayFromTrend,dayFromRows,resolveIsin,dividendsByIsin,dividendSummary,coreSplit} from '../src/holding-detail.js';
import {openHoldingsXirr} from '../src/xirr.js';
import {buildPortfolio} from '../src/model.js';
import {applyQuotes} from '../src/live-prices.js';
import {normalizeCore,saveCore,restoreCore} from '../src/preferences.js';

const trend={points:[['2026-12-03',100,null],['2026-12-04',110,null],['2026-12-07',121,null]]};
test('day change uses the last close before today as base, or the day before when today is already in the closes',()=>{
 assert.equal(dayFromTrend(trend,121*1.02,'2026-12-08').base,121);
 const weekend=dayFromTrend(trend,121,'2026-12-08');assert.equal(weekend.base,110);assert.ok(Math.abs(weekend.pct-10)<1e-9);
 assert.equal(dayFromTrend(trend,null),null);assert.equal(dayFromTrend({points:[['2026-12-07',1,null]]},1),null);
});
test('position day change pools account rows and is unavailable if any row lacks a live %',()=>{
 const d=dayFromRows([{value:110,dayPct:10},{value:90,dayPct:-10}]);
 assert.ok(Math.abs(d.amount)<1e-9);assert.ok(Math.abs(d.pct)<1e-9);
 assert.equal(dayFromRows([{value:100,dayPct:null}]),null);assert.equal(dayFromRows([]),null);
});
test('ISIN comes from the public map, else one consistent P&L lot name, else a named credit; ambiguity stays unresolved',()=>{
 assert.equal(resolveIsin({key:'tata-motors-ltd',name:'X'},{known:{'tata-motors-ltd':'INE155A01022'}}),'INE155A01022');
 const reports=[{tables:{open_lots:[{stock_name:'Synthetic  Co',isin:'SYNTHETIC0001'}]}}];
 assert.equal(resolveIsin({key:'s',name:'synthetic co'},{reports}),'SYNTHETIC0001');
 assert.equal(resolveIsin({key:'s',name:'A'},{credits:[{name:'A',isin:'X1'},{name:'A',isin:'X2'}]}),null);
});
test('dividends group by ISIN newest first and yield is on invested cost',()=>{
 const m=dividendsByIsin([{isin:'I',ex_date:'2026-01-01',shares:10,amount:20},{isin:'I',ex_date:'2026-06-01',shares:10,amount:30,per_share:3}]);
 const s=dividendSummary(m.get('I'),1000);
 assert.equal(s.total,50);assert.equal(s.last.date,'2026-06-01');assert.equal(s.yieldOnCost,5);assert.equal(s.rows[1].perShare,2);
 assert.equal(dividendSummary(undefined,1000).count,0);
});
test('core split: ticked holdings are Core, the rest Satellite; shares sum to 100; missing values are left out',()=>{
 const p=[{key:'a',value:300,cost:200},{key:'b',value:100,cost:100},{key:'c',value:null,cost:5}];
 const s=coreSplit(p,['a']);
 assert.equal(s.core.value,300);assert.equal(s.satellite.value,100);assert.equal(s.core.share,75);assert.equal(s.core.returnPct,50);
 assert.equal(coreSplit(p,null).core.rows.length,0);
});
test('core choice is stored per folder and rejects bad data',()=>{
 const mem=new Map(),storage={getItem:k=>mem.get(k)??null,setItem:(k,v)=>mem.set(k,v)};
 assert.equal(restoreCore('c','r',storage),null);assert.ok(saveCore('c','r',['b','a','a'],storage));assert.deepEqual(restoreCore('c','r',storage),['a','b']);
 assert.equal(restoreCore('c','other',storage),null);assert.equal(normalizeCore(['<x>']),null);
});

const lot=(isin,name,date,qty,value)=>({isin,stock_name:name,buy_date:date,quantity:qty,buy_value:value});
test('each holding gets its own XIRR from its lots, pooled across accounts',()=>{
 const holdings=[{groww_slug:'syn-a',name:'Synthetic A',qty:10,invested:1000,current_value:1100,ltp:110},{groww_slug:'syn-b',name:'Synthetic B',qty:10,invested:1000,current_value:900,ltp:90}];
 const snap={partition:'one',as_of:'2026-12-07',captured_at:'2026-12-07T15:00:00Z',tables:{holdings}};
 const report={partition:'one',as_of:'2026-12-06',captured_at:'2026-12-06T15:00:00Z',tables:{open_lots:[lot('SYN0A','Synthetic A','2025-12-07',10,1000),lot('SYN0B','Synthetic B','2025-12-07',10,1000)]}};
 const r=openHoldingsXirr([snap],[report]);
 assert.ok(Math.abs(r.byHolding.get('syn-a')-10)<0.2);assert.equal(r.lotsByHolding.get('syn-a').lots.length,1);assert.ok(r.byHolding.get('syn-b')<0);
});
test('live day % flows from quotes into positions, and dividends are matched to the holding',()=>{
 const holdings=[{groww_slug:'syn-a',name:'Synthetic A',qty:10,invested:1000,current_value:1100,ltp:110}];
 const snap={partition:'one',as_of:'2026-12-07',captured_at:'2026-12-07T15:00:00Z',tables:{holdings}};
 const live=applyQuotes([snap],new Map([['syn-a',{ltp:121,day_change_perc:10}]]));
 const credits={partition:'one',dataset:'groww.dividend_report',tables:{credits:[{isin:'SYN0A',name:'Synthetic A',ex_date:'2026-05-01',shares:10,amount:25}]}};
 const report={partition:'one',as_of:'2026-12-06',captured_at:'2026-12-06T15:00:00Z',tables:{open_lots:[lot('SYN0A','Synthetic A','2025-12-07',10,1000)]}};
 const p=buildPortfolio(live,[credits],'',[report],[]).positions[0];
 assert.ok(Math.abs(p.day.pct-10)<1e-9);assert.ok(Math.abs(p.day.amount-110)<1e-9);
 assert.equal(p.isin,'SYN0A');assert.equal(p.payouts.total,25);assert.equal(p.payouts.count,1);
 assert.ok(p.xirr>0);
 const noLive=buildPortfolio([snap],[credits],'',[report],[]).positions[0];assert.equal(noLive.day,null);
});

import {validCore,matchCore} from '../src/holding-detail.js';
import {copyCoreList,CORE_FILE} from '../automation/history.mjs';
test('Core list matches holdings by exchange symbol, then shortened name; ambiguous or unknown names stay unmatched',()=>{
 const core=validCore({version:1,stocks:[{name:'C D S L',symbol:'CDSL'},{name:'Fedbank Financi.',symbol:'FEDFINA'},{name:'Synthetic',symbol:null},{name:'Unheld Co',symbol:'NOPE'},{name:'x',symbol:null}]});
 const held=[{key:'central-depository',name:'Central Depository Services',symbol:'CDSL'},{key:'fedbank-financial-services-ltd',name:'Fedbank Financial Services',symbol:null},{key:'s1',name:'Synthetic One'},{key:'s2',name:'Synthetic Two'}];
 const m=matchCore(held,core.core);
 assert.deepEqual(m.keys.sort(),['central-depository','fedbank-financial-services-ltd']);assert.deepEqual(m.unmatched,['Synthetic','Unheld Co','x']);
 assert.equal(validCore({version:2,stocks:[]}),null);
});
test('daily copy writes every watchlist as names and symbols only, Core first',async()=>{
 const F='application/vnd.google-apps.folder',written=[];
 const mk=(w,rows,at)=>({dataset:'screener.watchlist',captured_at:at,as_of:at.slice(0,10),meta:{watchlist:w},tables:{rows}});
 const docs={f2:mk('Core',[{screener_symbol:'syn',screener_name:'Synthetic A',cmp:1,pe:9},{screener_name:' '}],'2026-12-07T10:00:00Z'),g1:mk('Study',[{screener_symbol:'bb',screener_name:'Synthetic B'}],'2026-12-06T10:00:00Z')};
 const tree={root:[{id:'d',name:'screener.watchlist',mimeType:F}],d:[{id:'q',name:'study_watchlist',mimeType:F},{id:'p',name:'core_watchlist',mimeType:F}],p:[{id:'f1',name:'20260906T041815Z__aaaaaaaaaaaa.json'},{id:'f2',name:'20261207T100000Z__bbbbbbbbbbbb.json'}],q:[{id:'g1',name:'20261206T100000Z__cccccccccccc.json'}]};
 const publisher={rootId:'root',children:async ids=>ids.flatMap(i=>tree[i]||[]),readJSON:async f=>docs[f.id]||{dataset:'old'}};
 const store={rootId:'mv',jsonFile:async(name,parent,body)=>written.push({name,parent,body})};
 const r=await copyCoreList(publisher,store,{now:new Date('2026-12-07T12:00:00Z')});
 assert.equal(r.copied,true);const body=written[0].body;assert.equal(written[0].name,CORE_FILE);assert.equal(body.version,2);
 assert.deepEqual(body.lists.map(l=>[l.name,l.role]),[['Core','core'],['Study','satellite']]);
 assert.deepEqual(body.lists[0].stocks,[{symbol:'SYN',name:'Synthetic A'}]);
 assert.equal(JSON.stringify(body).includes('"cmp"'),false);
 assert.equal((await copyCoreList({...publisher,children:async()=>[]},store)).copied,false);
 assert.equal((await copyCoreList({...publisher,children:async ids=>ids.flatMap(i=>i==='root'?tree.root:i==='d'?[tree.d[0]]:tree[i]||[])},store)).reason,'NO_CORE_WATCHLIST');
});

import {groupHoldings} from '../src/holding-detail.js';
test('v2 Core file gives one Core list and one satellite per other list; v1 still reads as Core only',()=>{
 const v2=validCore({version:2,lists:[{partition:'core_watchlist',name:'Core',role:'core',stocks:[{name:'A Co',symbol:'A'}]},{partition:'study_watchlist',name:'Study',role:'satellite',stocks:[{name:'B Co',symbol:'B'}]},{partition:'empty',name:'Empty',role:'satellite',stocks:[]},{partition:'bad',role:'weird',stocks:[{name:'Z'}]}]});
 assert.equal(v2.core.name,'Core');assert.deepEqual(v2.satellites.map(l=>l.name),['Study']);
 assert.equal(validCore({version:1,stocks:[{name:'A'}]}).satellites.length,0);
 assert.equal(validCore({version:2,lists:[{partition:'study_watchlist',name:'Study',role:'satellite',stocks:[{name:'B'}]}]}),null);
});
test('groups: Core first, each satellite takes only holdings not already taken, the rest are Other; shares add to 100',()=>{
 const p=[{key:'a',value:600,cost:500},{key:'b',value:200,cost:100},{key:'c',value:100,cost:100},{key:'d',value:100,cost:null},{key:'e',value:null}];
 const g=groupHoldings(p,['a'],[{id:'s1',name:'Study',keys:['a','b']},{id:'s2',name:'Second',keys:['c']}]);
 assert.deepEqual(g.groups.map(x=>[x.name,x.rows.length]),[['Core',1],['Study',1],['Second',1]]);
 assert.equal(g.other.rows.length,1);assert.equal(g.groups[1].returnPct,100);
 assert.ok(Math.abs([...g.groups,g.other].reduce((t,x)=>t+x.share,0)-100)<1e-9);
 assert.equal(groupHoldings(p,[],[]).groups[0].rows.length,0);
});

import {holdingPeriod,periodLabel} from '../src/holding-detail.js';
test('equivalent holding period is the cost-weighted average age; actual gain uses the same lots',()=>{
 const h=holdingPeriod({asOf:'2026-12-07',value:1500,lots:[{date:'2026-06-07',cost:1000},{date:'2025-12-07',cost:1000}]});
 assert.equal(h.first,'2025-12-07');assert.ok(Math.abs(h.avgDays-(183+365)/2)<1);assert.equal(h.cost,2000);assert.equal(h.actualPct,-25);
 assert.equal(holdingPeriod({asOf:'2026-12-07',value:1,lots:[]}),null);assert.equal(holdingPeriod(null),null);
 assert.equal(periodLabel(20),'20 days');assert.equal(periodLabel(183),'6.0 months');assert.equal(periodLabel(800),'2.2 years');
});

test('each purchase lot keeps the account that bought it',()=>{
 const holdings=[{groww_slug:'syn-a',name:'Synthetic A',qty:10,invested:1000,current_value:1100,ltp:110}];
 const mk=p=>({partition:p,as_of:'2026-12-07',captured_at:'2026-12-07T15:00:00Z',tables:{holdings:holdings.map(h=>({...h,qty:5,invested:500,current_value:550}))}});
 const rep=p=>({partition:p,as_of:'2026-12-06',captured_at:'2026-12-06T15:00:00Z',tables:{open_lots:[{isin:'SYN0A',stock_name:'Synthetic A',buy_date:'2025-12-07',quantity:5,buy_value:500}]}});
 const r=openHoldingsXirr([mk('one'),mk('two')],[rep('one'),rep('two')]);
 assert.deepEqual(holdingPeriod(r.lotsByHolding.get('syn-a')).lots.map(l=>l.account).sort(),['one','two']);
});

test('lots carry quantity so the buy price can be shown',()=>{
 const h=holdingPeriod({asOf:'2026-12-07',value:600,lots:[{date:'2026-01-07',cost:500,account:'one',quantity:5},{date:'2026-02-07',cost:100,account:'two',quantity:0}]});
 assert.equal(h.lots[0].quantity,5);assert.equal(h.lots[1].quantity,null);
});
