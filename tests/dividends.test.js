import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseDividendText,pdfText,findPdftotext} from '../automation/dividend-report.mjs';
import {plannedExtras,acceptExtras,publishExtras,readDividendDownload} from '../automation/extras.mjs';
import {validateMv,dividendsAsReport,MV_DATASETS,MV_SOURCES} from '../src/mv-data.js';

// Synthetic text in the layout `pdftotext -layout` gives for Groww's dividend report.
const REPORT=`Client name: Synthetic Person Client code: 1234567890 PAN: XX******0X

Equity dividends from 01-04-2026 to 10-12-2026

Company Name               ISIN                 Ex Date                     Number of Shares           Dividend per Share        Net Dividend Amount
SYNTHETIC ALPHA LTD        INE000000001         22-09-2026                               109                      Rs. 2.50                Rs. 272.50
SYNTHETIC BETA CORP        INE000000002         05-11-2026                             1,200                      Rs. 0.75                Rs. 900.00
                                                                                                                                          Rs. 1,172.50
                                                                               Total dividend amount
`;
const NOW=new Date('2026-12-10T15:00:00Z'),DAY=86400000;

test('dividend report text becomes credits with ISO dates and plain numbers',()=>{
 const r=parseDividendText(REPORT);
 assert.equal(r.asOf,'2026-12-10');
 assert.deepEqual(r.meta,{period_from:'2026-04-01',period_to:'2026-12-10',source:'groww-dividend-report'});
 assert.deepEqual(r.tables.credits,[
  {name:'SYNTHETIC ALPHA LTD',isin:'INE000000001',ex_date:'2026-09-22',shares:109,per_share:2.5,amount:272.5},
  {name:'SYNTHETIC BETA CORP',isin:'INE000000002',ex_date:'2026-11-05',shares:1200,per_share:0.75,amount:900}]);
 assert.doesNotThrow(()=>validateMv({tables:r.tables},'dividends'));
});
test('a report with no credits in the period is valid and empty',()=>{
 const r=parseDividendText(REPORT.split('\n').filter(l=>!/SYNTHETIC/.test(l)).join('\n'));
 assert.deepEqual(r.tables.credits,[]);
});
test('text that is not Groww\'s dividend report is refused',()=>{
 assert.throws(()=>parseDividendText('Some other PDF\nINE000000001 22-09-2026'),/DIVIDEND_REPORT_UNRECOGNISED/);
 assert.throws(()=>parseDividendText(''),/DIVIDEND_REPORT_UNRECOGNISED/);
});
test('impossible dates are skipped, not shifted',()=>{
 const r=parseDividendText(REPORT.replace('22-09-2026','31-09-2026'));
 assert.deepEqual(r.tables.credits.map(c=>c.isin),['INE000000002']);
});
test('pdftotext: missing binary and run arguments',async()=>{
 const seen=[];const run=(bin,args,opts,cb)=>{seen.push([bin,args]);cb(null,'text');};
 assert.equal(await pdfText('C:\\x\\Dividend_Report.pdf',{bin:'pdftotext',run}),'text');
 assert.deepEqual(seen[0][1],['-layout','-enc','UTF-8','C:\\x\\Dividend_Report.pdf','-']);
 await assert.rejects(pdfText('a.pdf',{bin:'nope',run:(b,a,o,cb)=>cb(Object.assign(new Error('x'),{code:'ENOENT'}))}),/PDFTOTEXT_MISSING/);
 assert.equal(await findPdftotext({exists:async()=>false}),'pdftotext');
});
test('the dividend report is planned weekly, retried after 6 h on error, 12 h on manual runs',()=>{
 const at=ms=>({extrasStatus:{dividends:{attemptedAt:new Date(+NOW-ms).toISOString()}}});
 assert.equal(plannedExtras({},'aai',{},NOW,false).dividends,true);
 assert.equal(plannedExtras({},'aai',at(6*DAY),NOW,false).dividends,false);
 assert.equal(plannedExtras({},'aai',at(8*DAY),NOW,false).dividends,true);
 assert.equal(plannedExtras({},'aai',at(13*3600000),NOW,true).dividends,true);
 const failed={extrasStatus:{dividends:{attemptedAt:new Date(+NOW-7*3600000).toISOString(),error:'DIVIDENDS_TIMEOUT'}}};
 assert.equal(plannedExtras({},'aai',failed,NOW,false).dividends,true);
 assert.equal(plannedExtras({dividendsEnabled:false},'aai',{},NOW,false).dividends,false);
 assert.equal(plannedExtras({dividendsEnabled:false},'aai',{forceExtras:{dividends:true}},NOW,false).dividends,true);
});
test('the downloaded PDF must be fresh, small and named like Groww\'s report',async()=>{
 const info=async()=>({isFile:()=>true,size:1000,mtimeMs:+NOW-60000});
 assert.equal(await readDividendDownload('C:\\Downloads\\Dividend_Report_1_01-04-2026_10-12-2026.pdf',NOW,{info}),'C:\\Downloads\\Dividend_Report_1_01-04-2026_10-12-2026.pdf');
 await assert.rejects(readDividendDownload('C:\\Downloads\\other.pdf',NOW,{info}),/DIVIDENDS_UNEXPECTED_FILE/);
 await assert.rejects(readDividendDownload('relative\\Dividend.pdf',NOW,{info}),/DIVIDENDS_UNEXPECTED_FILE/);
 await assert.rejects(readDividendDownload('C:\\Downloads\\Dividend.pdf',NOW,{info:async()=>({isFile:()=>true,size:1000,mtimeMs:+NOW-3600000})}),/DIVIDENDS_UNEXPECTED_FILE/);
});
test('an accepted report is queued, published once, and its status recorded',async()=>{
 const ext={},info=async()=>({isFile:()=>true,size:1000,mtimeMs:+NOW-60000});
 const out=await acceptExtras(ext,{dividends:{path:'C:\\D\\Dividend_Report_x.pdf',downloadId:4}},{smallcases:[],pnl:false,dividends:true},NOW,{info,pdfText:async()=>REPORT});
 assert.equal(out.dividendsRead,true);
 assert.equal(out.dividends.credits,2);assert.equal(out.dividends.asOf,'2026-12-10');assert.equal(out.dividends.error,null);
 const published=[];await publishExtras(ext,'aai',async()=>({publish:async(...a)=>published.push(a)}));
 assert.equal(published.length,1);assert.equal(published[0][0],'dividends');assert.equal(published[0][1],'aai');
 assert.equal(published[0][2].credits.length,2);assert.deepEqual(published[0][5],{asOf:'2026-12-10',daily:true});
 assert.ok(ext.extrasStatus.dividends.publishedAt);assert.equal(ext.pendingExtras.dividends,undefined);
});
test('an unasked or failed dividend capture is not published',async()=>{
 const ext={};
 await acceptExtras(ext,{dividends:{path:'C:\\D\\Dividend.pdf'}},{smallcases:[],pnl:false,dividends:false},NOW,{pdfText:async()=>REPORT});
 assert.equal(ext.extrasStatus.dividends,undefined);
 const out=await acceptExtras(ext,{dividends:{error:'AUTH_REQUIRED'}},{smallcases:[],pnl:false,dividends:true},NOW);
 assert.equal(out.dividends.error,'AUTH_REQUIRED');assert.equal(out.dividendsRead,undefined);assert.equal(ext.pendingExtras.dividends,undefined);
});
test('viewer side: dividends are a market-view dataset shaped like the Market app report',()=>{
 assert.ok(MV_DATASETS.dividends);assert.ok(MV_SOURCES.includes('dividends'));
 const doc={partition:'aai',captured_at:'2026-12-10T15:00:00Z',content_hash:'sha256:x',tables:{credits:[{name:'A',isin:'INE000000001',ex_date:'2026-09-22',shares:1,amount:2}]}};
 const r=dividendsAsReport(doc);
 assert.equal(r.dataset,'groww.dividend_report');assert.equal(r.partition,'aai');
 assert.deepEqual(r.tables.credits[0],{name:'A',isin:'INE000000001',ex_date:'2026-09-22',shares:1,per_share:null,amount:2});
 assert.throws(()=>validateMv({tables:{credits:[{isin:'BAD',ex_date:'2026-09-22',shares:1,amount:2}]}},'dividends'),/Invalid dividend credit/);
 assert.throws(()=>validateMv({tables:{}},'dividends'),/Invalid dividend report/);
});
test('reports page: the sidebar\'s "Change Groww PIN" is not a PIN prompt',async()=>{
 const {probeReports}=await import('../extension/extras.js');
 const page=(text,inputs=0)=>{globalThis.document={body:{innerText:text},querySelectorAll:()=>Array.from({length:inputs},()=>({getClientRects:()=>[1]}))};try{return probeReports();}finally{delete globalThis.document;}};
 const signedIn=page('Reports\nChange Password\nChange Groww PIN\nTrading controls\nSelect a report to get started\nDividend report');
 assert.equal(signedIn.pin,false);assert.equal(signedIn.ready,true);assert.equal(signedIn.signedOut,false);
 assert.equal(page('Enter Groww PIN\nForgot PIN?').pin,true);
 const box=page('Reports',1);assert.equal(box.pin,false);assert.equal(box.challenge,true);
 // The report list wins over a password box or a stray "verification code" elsewhere on the page.
 assert.equal(page('Dividend report\nverification code',1).challenge,false);
});

// Reports-page capture against a scripted page: each probe takes the next state (the last one repeats).
async function reports(states,{unlock=null}={}){
 const {captureDividends,probeReports,clickText}=await import('../extension/extras.js');
 const {fillPinInPage}=await import('../extension/holdings.js');
 let clock=0,index=0,filled=0,downloaded=null,onCreated;
 const chromeApi={tabs:{create:async()=>({id:1}),get:async()=>({status:'complete',url:'https://groww.in/user/profile/report'}),remove:async()=>{}},
  downloads:{onCreated:{addListener:f=>{onCreated=f;},removeListener:()=>{}},search:async()=>[{state:'complete',filename:'C:\\D\\Dividend_Report.pdf'}]},
  scripting:{executeScript:async({func,args})=>{
   if(func===probeReports)return [{result:{ready:false,download:false,pin:false,challenge:false,rejected:false,signedOut:false,...states[Math.min(index++,states.length-1)]}}];
   if(func===fillPinInPage){filled++;assert.deepEqual(args,['1234']);return [{result:{filled:true}}];}
   if(func===clickText){if(args[0]==='Download'&&!downloaded)downloaded=7;return [{result:true}];}
  }}};
 const result=await captureDividends(chromeApi,{delay:async ms=>{clock+=ms;if(downloaded)onCreated({id:downloaded});},now:()=>clock+1,unlock});
 return {result,filled};
}
const READY={ready:true,download:true};
test('reports page asking for the PIN: typed once, then the report downloads',async()=>{
 const r=await reports([{pin:true},READY],{unlock:async()=>'1234'});
 assert.equal(r.filled,1);assert.equal(r.result.downloadId,7);
});
test('reports page: a PIN that stays refused is typed once and reported as rejected',async()=>{
 for(const states of [[{pin:true}],[{pin:true},{pin:true,rejected:true}]]){
  const r=await reports(states,{unlock:async()=>'1234'});assert.equal(r.filled,1);assert.equal(r.result.error,'PIN_REJECTED');}
});
test('reports page: no PIN is typed when the collector does not allow it or for another sign-in step',async()=>{
 assert.deepEqual(await reports([{pin:true}]),{result:{error:'PIN_REQUIRED',seen:{unreadable:true}},filled:0});
 assert.deepEqual(await reports([{challenge:true}],{unlock:async()=>'1234'}),{result:{error:'DIVIDENDS_VERIFICATION',seen:{unreadable:true}},filled:0});
});
test('reports page: "Log in" while loading is not signed out; a lasting one is',async()=>{
 assert.equal((await reports([{signedOut:true},{signedOut:true},READY])).result.downloadId,7);
 assert.equal((await reports([{signedOut:true}])).result.error,'AUTH_REQUIRED');
});
test('a dividend download asked for by hand leaves the failed page open',async()=>{
 const {captureDividends}=await import('../extension/extras.js');
 for(const keepFailedTab of [true,false]){
  let clock=0,removed=0,shown=0;
  const chromeApi={tabs:{create:async()=>({id:1}),get:async()=>({status:'complete',url:'https://groww.in/x'}),update:async()=>({windowId:2}),remove:async()=>{removed++;}},
   windows:{update:async()=>{shown++;}},downloads:{onCreated:{addListener:()=>{},removeListener:()=>{}}},
   scripting:{executeScript:async()=>[{result:{signedOut:true}}]}};
  const r=await captureDividends(chromeApi,{delay:async ms=>{clock+=ms;},now:()=>clock+1,keepFailedTab});
  assert.equal(r.error,'AUTH_REQUIRED');assert.deepEqual([removed,shown],keepFailedTab?[0,2]:[1,1]);
 }
});
test('a failed reports page is recorded as flags and counts only',async()=>{
 const {acceptExtras}=await import('../automation/extras.mjs'),ext={};
 const seen={path:'/user/profile/report',logInText:true,logOut:false,length:900,passwordBoxes:0,text:'private',reports:'yes'};
 await acceptExtras(ext,{dividends:{error:'AUTH_REQUIRED',seen}},{dividends:true},new Date());
 assert.deepEqual(ext.extrasStatus.dividends.seen,{path:'/user/profile/report',logInText:true,logOut:false,length:900,passwordBoxes:0});
});
