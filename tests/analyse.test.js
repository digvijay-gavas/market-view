import test from 'node:test';
import assert from 'node:assert/strict';
import {lastQuarter,dueStocks,allowedUrl,sameCompany,checkQuarter,downloadPdf,analyseDue,STATUS_FILE} from '../automation/analyse.mjs';
import {ANALYSIS_FILE,statusLine,validAnalysis,quartersTo} from '../src/analysis.js';
import {TRENDS_FILE} from '../src/trends.js';

const now=new Date('2026-12-30T12:00:00Z');
const raw=(period,extra={})=>({period,sales:1000,otherIncome:20,totalIncome:1020,totalExpenses:920,profitBeforeTax:100,oneOff:0,associates:0,penalty:false,...extra});

test('the quarter that has ended, and what is due',()=>{
 assert.equal(lastQuarter(now),'2026-09');assert.equal(lastQuarter(new Date('2027-01-05T00:00:00Z')),'2026-12');
 const status={stocks:{b:{checkedAt:'2026-12-29T00:00:00Z'},c:{checkedAt:'2026-12-01T00:00:00Z'},d:{result:'not-a-company'},e:{history:true}}};
 assert.deepEqual(dueStocks(['a','b','c','d','e'],{stocks:new Map([['e',[{period:'2026-09',skillVersion:2}]]])},status,now),['a','c']);
});
test('only public https result links, never an exchange or Screener',()=>{
 assert.equal(allowedUrl('https://www.example-company.com/r.pdf'),true);
 for(const u of ['http://example.com/a.pdf','https://127.0.0.1/a','https://localhost/a','https://www.bseindia.com/a.pdf','https://archives.nseindia.com/a.pdf','https://screener.in/a','https://user@example.com/a','https://pc.local/a','nonsense'])assert.equal(allowedUrl(u),false,u);
});
test('a redirect to a blocked host is not followed; only a PDF is kept',async()=>{
 const res=(status,body,location)=>({status,ok:status===200,headers:{get:h=>h==='location'?location:null},arrayBuffer:async()=>new TextEncoder().encode(body).buffer});
 assert.equal(await downloadPdf('https://a.example.com/x',async()=>res(302,'','https://127.0.0.1/x')),null);
 assert.equal(await downloadPdf('https://a.example.com/x',async()=>res(200,'<html>')),null);
 assert.equal((await downloadPdf('https://a.example.com/x',async()=>res(200,'%PDF-1.7'))).length,8);
});
test('figures are kept only when the statement adds up, in crore',()=>{
 assert.equal(checkQuarter(raw('2026-09'),'lakh').sales,10);
 assert.equal(checkQuarter(raw('2026-09',{totalIncome:1200}),'crore'),null);
 assert.equal(checkQuarter(raw('2026-09',{profitBeforeTax:150}),'crore'),null);
 assert.equal(checkQuarter(raw('2026-09',{oneOff:50,profitBeforeTax:150}),'crore').oneOff,50);
 assert.equal(sameCompany('example jewellers india ltd','EXAMPLE JEWELLERS INDIA LIMITED'),true);
 assert.equal(sameCompany('example jewellers india ltd','Another Motors Limited'),false);
});
test('a due holding is read, judged, saved and recorded; a fund is not tried again',async()=>{
 const files={[TRENDS_FILE]:{stocks:{'example-works-ltd':{symbol:'EX'},'example-gold-etf':{symbol:'G'}}}};
 const store={rootId:'r',children:async()=>Object.keys(files).map(name=>({name})),readJSON:async f=>structuredClone(files[f.name]),jsonFile:async(name,_,doc)=>{files[name]=structuredClone(doc);}};
 const periods=quartersTo('2026-09',13),asked=[];
 const ask=async({tools,content})=>{
  if(tools){const {company}=JSON.parse(content[0].text);asked.push(content[0].text);return company.includes('etf')?{isCompany:false}:{isCompany:true,lender:false,filings:[{url:'https://example.com/a.pdf'}],roce:[{period:'2026-03',value:20}],roe:[],promoters:[],notComparableBefore:''};}
  if(content[0].type==='text'&&JSON.parse(content[0].text).quarters)return {quarters:[]};
  if(content[0].type==='document')return {companyName:'Example Works Limited',unit:'crore',quarters:periods.map(p=>raw(p)),notes:''};
  return {growth:{verdict:'weak',why:'Flat profit.'},real:{verdict:'good',why:'From the business.'},steady:{verdict:'weak',why:'Flat.'},returns:{verdict:'good',why:'High.'},owners:{verdict:'good',why:'x'}};
 };
 const out=await analyseDue(store,{ask,download:async()=>Buffer.from('%PDF-'),skill:'s',limit:5,now:()=>now});
 assert.equal(out.added,6);assert.equal(out.failed,0);
 const entry=validAnalysis(files[ANALYSIS_FILE]).stocks.get('example-works-ltd').at(-1);
 assert.deepEqual(validAnalysis(files[ANALYSIS_FILE]).stocks.get('example-works-ltd').map(e=>[e.period,e.filledIn===true]),quartersTo('2026-09',6).map(p=>[p,p!=='2026-09']));
 assert.equal(entry.period,'2026-09');assert.equal(entry.parts.owners.verdict,'na');assert.equal(entry.judgedAt,now.toISOString());
 assert.equal(files[STATUS_FILE].stocks['example-gold-etf'].result,'not-a-company');assert.equal(files[STATUS_FILE].held,2);
 assert.deepEqual(Object.keys(JSON.parse(asked[0])),['company','symbol','today']);
 assert.equal((await analyseDue(store,{ask,download:async()=>null,skill:'s',now:()=>now})).checked,0);
 assert.equal(statusLine(files[STATUS_FILE],1,2,new Date('2027-01-02T12:00:00Z')),'1 of 2 holdings analysed · last run 3 days ago: 0 added');
});
test('a missing quarter is not filled by an older one',async()=>{
 const {judgeQuarter}=await import('../src/analysis.js');
 assert.deepEqual(quartersTo('2026-03',3),['2025-09','2025-12','2026-03']);
 const quarters=quartersTo('2026-09',10).filter(p=>p!=='2026-03').map(period=>({period,sales:1000,otherIncome:20,profitBeforeTax:100,oneOff:0}));
 const {parts}=judgeQuarter({quarters},'2026-09');
 assert.equal(parts.growth.verdict,'na');assert.equal(parts.real.verdict,'na');
});
test('a return near a line is computed from the balance sheet; a holding says when it was looked at',async()=>{
 const {nearLine,returnFrom}=await import('../automation/analyse.mjs'),{stockLine}=await import('../src/analysis.js');
 assert.equal(nearLine(14.2),true);assert.equal(nearLine(22),false);assert.equal(nearLine(13,true),true);
 assert.equal(returnFrom({profitBeforeTax:110,exceptional:10,financeCosts:20,equity:700,borrowings:80,leases:20},false),15);
 const status={stocks:{a:{result:'no-figures',checkedAt:'2026-12-28T12:00:00Z'},f:{result:'not-a-company'}}};
 assert.equal(stockLine(status,'a',null,now),'Results could not be read, tried 2 days ago');
 assert.equal(stockLine(status,'f',null,now),'Not a company: no business analysis');
 assert.equal(stockLine(status,'b',[{period:'2026-09',judgedAt:'2026-12-30T01:00:00Z'}],now),'Sep 26 quarter, analysed today');
 assert.equal(stockLine(null,'b',null,now),'Not analysed yet');
});
