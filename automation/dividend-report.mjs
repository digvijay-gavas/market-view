// Groww "Dividend report" (a PDF; Groww offers no spreadsheet) → dividends tables.
// Ported from the Market app's Python reader: `pdftotext -layout` keeps the columns apart (without
// -layout the share count runs into the per-share rate), then one regular expression per credit row.
import {execFile} from 'node:child_process';
import {access} from 'node:fs/promises';

// NAME  ISIN  EX-DATE  SHARES  Rs. PER-SHARE  Rs. NET
const ROW=/^(.+?)\s{2,}([A-Z]{2}[0-9A-Z]{9}\d)\s+(\d{2}-\d{2}-\d{4})\s+([\d,]+)\s+Rs\.\s*([\d,]*\.?\d+)\s+Rs\.\s*([\d,]*\.?\d+)\s*$/;
const PERIOD=/dividends from (\d{2}-\d{2}-\d{4}) to (\d{2}-\d{2}-\d{4})/i;
const num=s=>Number(String(s).replace(/,/g,''));
const iso=dmy=>{const [d,m,y]=dmy.split('-').map(Number),t=new Date(Date.UTC(y,m-1,d));return t.getUTCDate()===d&&t.getUTCMonth()===m-1?t.toISOString().slice(0,10):null;};

export function parseDividendText(text){
 const period=String(text||'').match(PERIOD);
 // The header line is what proves this is Groww's dividend report; without it nothing is trusted.
 if(!period||!/Company Name\s+ISIN\s+Ex Date/i.test(text))throw new Error('DIVIDEND_REPORT_UNRECOGNISED');
 const credits=[];
 for(const line of text.split(/\r?\n/)){
  const m=line.trim().match(ROW);if(!m)continue;
  const ex=iso(m[3]);if(!ex)continue;
  credits.push({name:m[1].trim(),isin:m[2],ex_date:ex,shares:num(m[4]),per_share:num(m[5]),amount:num(m[6])});
 }
 return {asOf:iso(period[2]),meta:{period_from:iso(period[1]),period_to:iso(period[2]),source:'groww-dividend-report'},tables:{credits}};
}

// pdftotext ships with Git for Windows (mingw64) and with poppler; PDFTOTEXT overrides both.
// Git installs either machine-wide (Program Files) or per user (LocalAppData\Programs).
const CANDIDATES=()=>[process.env.PDFTOTEXT,...[process.env.ProgramFiles,process.env.LOCALAPPDATA&&process.env.LOCALAPPDATA+'\\Programs'].filter(Boolean).map(base=>base+'\\Git\\mingw64\\bin\\pdftotext.exe')].filter(Boolean);
export async function findPdftotext({exists=p=>access(p).then(()=>true,()=>false)}={}){
 for(const p of CANDIDATES())if(await exists(p))return p;
 return 'pdftotext';   // on PATH, if anywhere
}
export function pdfText(path,{bin,run=execFile}={}){
 return new Promise((resolve,reject)=>run(bin,['-layout','-enc','UTF-8',path,'-'],{timeout:60000,maxBuffer:8*1024*1024,windowsHide:true},(error,stdout)=>{
  if(error)return reject(new Error(error.code==='ENOENT'?'PDFTOTEXT_MISSING':'DIVIDEND_REPORT_UNREADABLE'));resolve(String(stdout));}));
}
