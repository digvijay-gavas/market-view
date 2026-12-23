// Extra captures (BM weights, P&L lots, dividend report) that ride along with an account's positions capture.
// Decides when they are due, turns what the extension sends into market-view-data documents,
// and publishes them (into market-data/market-view-data only).
import {readFile,stat} from 'node:fs/promises';
import {win32,posix} from 'node:path';
import {ist} from './schedule.mjs';
import {parsePnlReport} from './pnl-report.mjs';
import {parseDividendText,pdfText,findPdftotext} from './dividend-report.mjs';
import {lotsFromReport,weightsFromPage,validateMv} from '../src/mv-data.js';

const DAY=86400000;
export function extrasConfig(config){
 const smallcases=(Array.isArray(config.smallcases)?config.smallcases:[]).filter(s=>/^[A-Za-z0-9_]{1,40}$/.test(s?.id||'')&&typeof s.account==='string');
 const days=Number.isFinite(config.pnlEveryDays)&&config.pnlEveryDays>=1?config.pnlEveryDays:7;
 const divDays=Number.isFinite(config.dividendsEveryDays)&&config.dividendsEveryDays>=1?config.dividendsEveryDays:7;
 return {smallcases,pnlEveryDays:days,pnlEnabled:config.pnlEnabled!==false,bmEnabled:config.bmEnabled!==false,dividendsEveryDays:divDays,dividendsEnabled:config.dividendsEnabled!==false};
}
// BM: daily (manual runs refresh it if older than an hour). P&L: every N days (manual: if older than 12 h).
// P&L also follows position changes: when the weekly export is not due, the capture gets the
// previous quantities and downloads P&L only if this capture's quantities differ (a buy or sell),
// so XIRR's purchase lots keep matching the holdings.
export function pnlIfChanged(config,ext,planned){
 if(planned.pnl||!extrasConfig(config).pnlEnabled||!Array.isArray(ext.capture?.rows))return null;
 return Object.fromEntries(ext.capture.rows.filter(r=>typeof r.groww_slug==='string'&&Number.isFinite(r.qty)).map(r=>[r.groww_slug,r.qty]));
}
// Groww's export only runs to the previous day, so the download made when a buy or sell is seen
// misses that trade. coverFrom remembers the day quantities changed; P&L is fetched again once per
// IST day until the report's as-of date reaches it (given up after a week: the weekly export follows).
export const PNL_CATCH_UP_DAYS=7;
const positiveQty=rows=>new Map((Array.isArray(rows)?rows:[]).filter(r=>typeof r?.groww_slug==='string'&&r.qty>0).map(r=>[r.groww_slug,r.qty]));
export function sameQuantities(before,after){const a=positiveQty(before),b=positiveQty(after);return a.size===b.size&&[...a].every(([slug,q])=>Math.abs((b.get(slug)??0)-q)<=1e-9);}
export function noteQuantityChange(ext,rows,now){
 if(!Array.isArray(ext.capture?.rows)||sameQuantities(ext.capture.rows,rows))return false;
 const status=ext.extrasStatus||={};status.pnl={...status.pnl,coverFrom:ist(now).day};return true;
}
export function pnlCatchUpDue(status,now){
 const from=status?.pnl?.coverFrom;if(!from)return false;
 if(Date.parse(from)+PNL_CATCH_UP_DAYS*DAY<Date.parse(ist(now).day))return false;
 if(typeof status.pnl.asOf==='string'&&status.pnl.asOf>=from)return false;
 const tried=status.pnl.attemptedAt;return !tried||ist(new Date(tried)).day!==ist(now).day;
}
export function plannedExtras(config,account,ext,now,manual){
 const c=extrasConfig(config),status=ext.extrasStatus||{},age=at=>+now-(Date.parse(at||'')||0);
 const bmDue=at=>!at||(manual?age(at)>3600000:ist(new Date(at)).day!==ist(now).day);
 const forced=ext.forceExtras||{};
 const smallcases=c.bmEnabled||forced.bm?c.smallcases.filter(s=>s.account===account&&(forced.bm||bmDue(status.bm?.[s.id.toLowerCase()]?.attemptedAt))).map(s=>s.id):[];
 // A failed attempt is retried after 6 h rather than waiting out the whole interval.
 const pnl=Boolean(forced.pnl)||c.pnlEnabled&&(age(status.pnl?.attemptedAt)>(manual?DAY/2:status.pnl?.error?DAY/4:c.pnlEveryDays*DAY))||c.pnlEnabled&&pnlCatchUpDue(status,now);
 // Dividend report: weekly (credits arrive a few times a year; a week's delay costs nothing).
 const dividends=Boolean(forced.dividends)||c.dividendsEnabled&&age(status.dividends?.attemptedAt)>(manual?DAY/2:status.dividends?.error?DAY/4:c.dividendsEveryDays*DAY);
 return {smallcases,pnl,dividends,...(forced.dividends?{keepFailedTab:true}:{})};
}
// The download is accepted only if it looks exactly like Groww's export and is brand new.
export async function readPnlDownload(path,now,{read=readFile,info=stat}={}){
 const p=typeof path==='string'&&/^[A-Za-z]:[\\/]/.test(path)?win32:posix;
 if(typeof path!=='string'||!p.isAbsolute(path)||p.extname(path).toLowerCase()!=='.xlsx'||!/PnL/i.test(p.basename(path)))throw new Error('PNL_UNEXPECTED_FILE');
 const s=await info(path);if(!s.isFile()||s.size>20*1024*1024||+now-s.mtimeMs>15*60000)throw new Error('PNL_UNEXPECTED_FILE');
 return read(path);
}
// What a failed reports page looked like: only the listed flags, counts and a plain path are kept.
function pageSeen(input){
 if(!input||typeof input!=='object')return null;const out={};
 if(typeof input.path==='string'&&/^\/[a-z\/_-]{0,80}$/i.test(input.path))out.path=input.path;
 for(const k of ['unreadable','logInText','logInButton','signUpText','logOut','reports','holdingStatement','profitLoss','dividendWord'])if(typeof input[k]==='boolean')out[k]=input[k];
 for(const k of ['length','passwordBoxes','codeBoxes'])if(Number.isInteger(input[k])&&input[k]>=0&&input[k]<1e7)out[k]=input[k];
 return out;
}
// Same rule for the dividend PDF; pdftotext reads it from disk, so the checked path is returned.
export async function readDividendDownload(path,now,{info=stat}={}){
 const p=typeof path==='string'&&/^[A-Za-z]:[\\/]/.test(path)?win32:posix;
 if(typeof path!=='string'||!p.isAbsolute(path)||p.extname(path).toLowerCase()!=='.pdf'||!/Dividend/i.test(p.basename(path)))throw new Error('DIVIDENDS_UNEXPECTED_FILE');
 const s=await info(path);if(!s.isFile()||s.size>20*1024*1024||+now-s.mtimeMs>15*60000)throw new Error('DIVIDENDS_UNEXPECTED_FILE');
 return path;
}
export async function acceptExtras(ext,extras,planned,now,deps={}){
 const status=ext.extrasStatus||={},pending=ext.pendingExtras||={},out={};delete ext.forceExtras;delete ext.extrasScheduled;
 const at=now.toISOString(),asked=planned||{smallcases:[],pnl:false};
 for(const item of Array.isArray(extras?.smallcases)?extras.smallcases:[]){
  const id=String(item?.id||'');if(!asked.smallcases?.includes(id))continue;const key=id.toLowerCase();status.bm||={};
  try{
   if(item.error)throw new Error(/^[A-Z_]+$/.test(item.error)?item.error:'SMALLCASE_FAILED');
   const w=weightsFromPage({...item.page,id});validateMv({partition:key,meta:w.meta,tables:w.tables},'bm.weights');
   (pending.bm||=[]).push({id:key,...w,capturedAt:at});status.bm[key]={attemptedAt:at,capturedAt:at,stocks:w.tables.stocks.length,error:null};
  }catch(error){status.bm[key]={...status.bm[key],attemptedAt:at,error:/^[A-Z_]+$/.test(error.message)?error.message:'SMALLCASE_INVALID'};}
 }
 out.bm=status.bm||null;
 if((asked.pnl||asked.pnlIfChanged)&&extras?.pnl){
  status.pnl={...status.pnl,attemptedAt:at};
  try{
   if(extras.pnl.error)throw new Error(/^[A-Z_]+$/.test(extras.pnl.error)?extras.pnl.error:'PNL_FAILED');
   const buf=await readPnlDownload(extras.pnl.path,now,deps);out.pnlRead=true;
   const lots=lotsFromReport(parsePnlReport(buf));validateMv({tables:lots.tables},'pnl.lots');
   pending.pnl={...lots,capturedAt:at};Object.assign(status.pnl,{capturedAt:at,asOf:lots.asOf,lots:lots.tables.lots.length,error:null});
   if(status.pnl.coverFrom&&typeof lots.asOf==='string'&&lots.asOf>=status.pnl.coverFrom)delete status.pnl.coverFrom;
  }catch(error){status.pnl.error=/^[A-Z_]+$/.test(error.message)?error.message:'PNL_REPORT_UNRECOGNISED';}
  out.pnl=status.pnl;
 }
 if(asked.dividends&&extras?.dividends){
  status.dividends={...status.dividends,attemptedAt:at};delete status.dividends.seen;
  const seen=pageSeen(extras.dividends.seen);if(extras.dividends.error&&seen)status.dividends.seen=seen;
  try{
   if(extras.dividends.error)throw new Error(/^[A-Z_]+$/.test(extras.dividends.error)?extras.dividends.error:'DIVIDENDS_FAILED');
   const path=await readDividendDownload(extras.dividends.path,now,deps);
   const text=await (deps.pdfText||(async p=>pdfText(p,{bin:await findPdftotext()})))(path);out.dividendsRead=true;
   const report=parseDividendText(text);validateMv({tables:report.tables},'dividends');
   pending.dividends={...report,capturedAt:at};Object.assign(status.dividends,{capturedAt:at,asOf:report.asOf,credits:report.tables.credits.length,error:null});
  }catch(error){status.dividends.error=/^[A-Z_]+$/.test(error.message)?error.message:'DIVIDEND_REPORT_UNRECOGNISED';}
  out.dividends=status.dividends;
 }
 return out;
}
// Called by the worker after the account's positions: publish whatever the bridge accepted.
export async function publishExtras(ext,account,getStore){
 const pending=ext?.pendingExtras;if(!pending||(!pending.pnl&&!pending.bm?.length&&!pending.dividends))return;
 const mv=await getStore();
 if(pending.pnl){const p=pending.pnl;await mv.publish('pnl.lots',account,p.tables,p.meta,new Date(p.capturedAt),{asOf:p.asOf,daily:true});delete pending.pnl;if(ext.extrasStatus?.pnl)ext.extrasStatus.pnl.publishedAt=new Date().toISOString();}
 // `daily`: an unchanged report is still saved once a day, so the viewer can show when it was last checked.
 if(pending.dividends){const d=pending.dividends;await mv.publish('dividends',account,d.tables,d.meta,new Date(d.capturedAt),{asOf:d.asOf||undefined,daily:true});delete pending.dividends;if(ext.extrasStatus?.dividends)ext.extrasStatus.dividends.publishedAt=new Date().toISOString();}
 while(pending.bm?.length){const w=pending.bm[0];await mv.publish('bm.weights',w.id,w.tables,w.meta,new Date(w.capturedAt),{asOf:w.asOf||undefined,daily:true});pending.bm.shift();if(ext.extrasStatus?.bm?.[w.id])ext.extrasStatus.bm[w.id].publishedAt=new Date().toISOString();}
}
