// How good a company's business is, from its quarterly figures, and the file that keeps every
// judgement (market-view-data/_market-view-analysis.json). Pure: the figures may come from any
// source; nothing here fetches them. Five parts, always in this order.
export const ANALYSIS_FILE='_market-view-analysis.json';
export const STATUS_FILE='_market-view-analysis-status.json';
export const daysAgo=(iso,now=new Date())=>{const d=Math.floor((now-Date.parse(iso))/86400000);return !Number.isFinite(d)?'':d<1?'today':d===1?'yesterday':d+' days ago';};
// When the processor last looked at one holding, for its detail.
export function stockLine(status,slug,entries,now=new Date()){
 const s=status?.stocks?.[slug],at=entries?.at(-1);
 if(s?.result==='not-a-company')return 'Not a company: no business analysis';
 if(s&&['failed','no-figures'].includes(s.result))return 'Results could not be read, tried '+daysAgo(s.checkedAt,now);
 if(at)return quarterLabel(at.period)+' quarter'+(at.judgedAt?', analysed '+daysAgo(at.judgedAt,now):'');
 return 'Not analysed yet';
}
// How old each held company's analysis is, freshest first and never-analysed last (the Data tab's
// race). failed: the last try could not read its results. Funds and other non-companies are left out.
export function analysisAges(status,stocks,held,now=Date.now()){
 return held.flatMap(({key,name})=>{
  const s=status?.stocks?.[key];if(s?.result==='not-a-company')return [];
  const at=Date.parse(stocks?.get(key)?.at(-1)?.judgedAt||'');
  return [{key,name,age:Number.isFinite(at)?Math.max(0,now-at):null,failed:['failed','no-figures'].includes(s?.result)}];
 }).sort((x,y)=>(x.age??Infinity)-(y.age??Infinity)||x.name.localeCompare(y.name));
}
// The Status tab's line about the processor's runs.
export function statusLine(status,analysed,held,now=new Date()){
 const count=analysed+' of '+held+' holdings analysed';
 if(!status?.ranAt)return count+' · the processor has not run yet';
 const r=status.lastRun||{};
 return count+' · last run '+daysAgo(status.ranAt,now)+': '+(r.added||0)+' added'+(r.failed?', '+r.failed+' could not be read':'')+(r.stoppedBy==='claude-limit'?', stopped at Claude’s usage limit':'');
}
export const PARTS=Object.freeze([
 {id:'growth',name:'Growth',asks:'Is profit getting bigger?'},
 {id:'real',name:'Real profit',asks:'Does the profit come from the business, not one-off items?'},
 {id:'steady',name:'Steady',asks:'Do sales and profit rise quarter after quarter?'},
 {id:'returns',name:'Returns',asks:'How much does it earn on the money in the business?'},
 {id:'owners',name:'Owners',asks:'Are the promoters keeping their shares?'}]);
export const VERDICTS=Object.freeze({good:'good',mid:'middling',weak:'weak',na:'not judged'});
const num=x=>typeof x==='number'&&Number.isFinite(x);
const PERIOD=/^\d{4}-(03|06|09|12)$/;
const MONTHS={'03':'Mar','06':'Jun','09':'Sep','12':'Dec'};
export const quarterLabel=p=>MONTHS[p.slice(5)]+' '+p.slice(2,4);
const yearBefore=p=>(Number(p.slice(0,4))-1)+p.slice(4);
const change=(now,was)=>num(now)&&num(was)&&was>0?Math.round((now/was-1)*100):null;
const signed=v=>num(v)?(v>0?'+':'')+v+'%':'n/a';
// The n quarters ending with `period`, oldest first.
export const quartersTo=(period,n)=>Array.from({length:n},(_,i)=>{const at=Number(period.slice(0,4))*4+Number(period.slice(5))/3-1-(n-1-i);return Math.floor(at/4)+'-'+String((at%4+1)*3).padStart(2,'0');});
const total=list=>list.every(num)?list.reduce((a,b)=>a+b,0):null;

export const SKILL_VERSION=2;
export const RULES=Object.freeze({
 growth:'Green: profit without one-off items up 10% or more over 12 months and in the latest quarter. Red: either fell. Amber: otherwise.',
 real:'Judges only where the profit came from. Red: more than half of a year’s profit is one-off gains or other income, or penalties in 3 of the last 8 quarters. Amber: a one-off gain is a tenth or more of the quarter’s profit, other income is over a quarter of the year’s, or penalties in 2 of the last 8 quarters. A lender’s interest and fees are its business.',
 steady:'Each of the last 8 quarters against the same quarter a year before, without one-off items. Green: sales up in 7 of 8 and operating profit in 6 of 8. Amber: sales pass, profit does not. Red: sales do not.',
 returns:'ROCE green from 15%, amber from 10% (a lender: ROE, 15% and 12%).',
 owners:'Green: promoter holding down less than half a point over a year, or up. Red: down 3 points or more. Amber: between.'});

// figures: {quarters:[{period:'2026-09',sales,profitBeforeTax,otherIncome,oneOff,penalty}], roce:[{period,value}],
// roe:[{period,value}], promoters:[{period,value}], lender, notComparableBefore, crore}. oneOff is the part
// of that quarter's profit that will not recur (gain positive, charge negative); penalty marks a quarter
// with a fine, tax demand or regulator's order; crore turns the figures into ₹ crore for display.
// Suggests a verdict for each part of the quarter `period` using nothing later than it. The judge may
// decide otherwise (applyJudgement).
export function judgeQuarter(figures,period){
 const by=new Map((figures.quarters||[]).filter(q=>PERIOD.test(q.period)).map(q=>[q.period,q]));
 const periods=[...by.keys()].filter(p=>p<=period).sort();
 const now=by.get(period),was=by.get(yearBefore(period));
 const money=v=>num(v)?'₹'+Math.round(v*(figures.crore||1)).toLocaleString('en-IN')+' crore':'n/a';
 const part=(id,verdict,why,facts=[])=>({verdict,why,rule:RULES[id],facts});
 // After a merger or demerger the two years are not the same company.
 const comparable=!figures.notComparableBefore||yearBefore(period)>=figures.notComparableBefore;
 const under=q=>q&&num(q.profitBeforeTax)?q.profitBeforeTax-(q.oneOff||0):null;
 const quarter=comparable?change(under(now),under(was)):null;
 const reported=comparable?change(now?.profitBeforeTax,was?.profitBeforeTax):null;
 // A year is four consecutive quarters: an older one never stands in for a missing one.
 const span=quartersTo(period,8),last=span.slice(4),prior=span.slice(0,4),lastFull=last.every(p=>by.has(p));
 const full=comparable&&lastFull&&prior.every(p=>by.has(p));
 const thisYear=full?total(last.map(p=>under(by.get(p)))):null,lastYear=full?total(prior.map(p=>under(by.get(p)))):null,year=change(thisYear,lastYear);

 const growth=year===null||quarter===null?part('growth','na','Not enough comparable quarters')
  :part('growth',year>=10&&quarter>=10?'good':year<0||quarter<0?'weak':'mid','Profit without one-off items '+signed(year)+' over 12 months, '+signed(quarter)+' in the quarter',
   [['Last 12 months, without one-off items',money(thisYear)],['The 12 months before',money(lastYear)],['Change',signed(year)],
    [quarterLabel(period)+' quarter',money(under(now))],[quarterLabel(yearBefore(period))+' quarter',money(under(was))],['Change',signed(quarter)],['As reported, with one-off items',signed(reported)]]);

 const gain=reported!==null&&quarter!==null&&reported-quarter>=10,charge=reported!==null&&quarter!==null&&quarter-reported>=10;
 const pbt=lastFull?total(last.map(p=>by.get(p).profitBeforeTax)):null,other=figures.lender?0:lastFull?total(last.map(p=>by.get(p).otherIncome)):null;
 const gains=lastFull?last.reduce((a,p)=>a+Math.max(0,by.get(p).oneOff||0),0):0;
 const penalties=periods.slice(-8).filter(p=>by.get(p).penalty).length;
 let real;
 if(!now||!num(pbt)||!num(other))real=part('real','na','Profit or other income is missing');
 else if(pbt<=0)real=part('real','na','No profit over the last 12 months to trace');
 else{
  const outside=Math.round((gains+other)/pbt*100),share=Math.round(other/pbt*100);
  const inQuarter=now.profitBeforeTax>0?Math.round(Math.max(0,now.oneOff||0)/now.profitBeforeTax*100):0;
  real=part('real',penalties>=3||outside>50?'weak':penalties>=2||inQuarter>=10||share>25?'mid':'good',
   (inQuarter>=10?'A one-off gain is '+inQuarter+'% of the quarter’s profit':outside>50?outside+'% of a year’s profit is not from the business':share>25?share+'% of a year’s profit is other income':'Profit comes from the business')
   +(penalties>1?'; penalties in '+penalties+' of the last 8 quarters':''),
   [['Profit before tax, last 12 months',money(pbt)],['One-off gains in it',money(gains)],...(figures.lender?[]:[['Other income in it',money(other)+' ('+share+'%)']]),
    ['One-off items in the '+quarterLabel(period)+' quarter',money(now.oneOff||0)],['Quarters with a penalty, of the last 8',String(penalties)]]);
 }

 // Operating profit: without one-off items. For a lender, interest and fees are the business, so other income stays in.
 const core=q=>num(q?.profitBeforeTax)&&(figures.lender||num(q.otherIncome))?q.profitBeforeTax-(q.oneOff||0)-(figures.lender?0:q.otherIncome):null;
 let sales=0,salesUp=0,profits=0,profitUp=0;const compared=[];
 for(const p of periods.slice(-8)){
  if(figures.notComparableBefore&&yearBefore(p)<figures.notComparableBefore)continue;
  const q=by.get(p),b=by.get(yearBefore(p));if(!b)continue;
  if(num(q.sales)&&num(b.sales)){sales++;if(q.sales>b.sales)salesUp++;}
  if(core(q)!==null&&core(b)!==null){profits++;if(core(q)>core(b))profitUp++;}
  compared.push([quarterLabel(p)+' vs '+quarterLabel(yearBefore(p)),'sales '+signed(change(q.sales,b.sales))+', operating profit '+signed(change(core(q),core(b)))]);
 }
 const steady=sales<4||profits<4?part('steady','na','Too few quarters',compared)
  :part('steady',salesUp/sales>=.875&&profitUp/profits>=.75?'good':salesUp/sales>=.875?'mid':'weak','Sales up '+salesUp+' of '+sales+' quarters, operating profit '+profitUp+' of '+profits,compared);

 const latest=list=>(list||[]).filter(x=>x.period<=period&&num(x.value)).sort((a,b)=>a.period.localeCompare(b.period)).at(-1);
 const ratio=latest(figures.lender?figures.roe:figures.roce),name=figures.lender?'ROE':'ROCE',[good,mid]=figures.lender?[15,12]:[15,10];
 const returns=ratio?part('returns',ratio.value>=good?'good':ratio.value>=mid?'mid':'weak',name+' '+ratio.value+'% in the last full year',[[name+', year to '+quarterLabel(ratio.period),ratio.value+'%']]):part('returns','na','No return figure');

 const held=latest(figures.promoters),before=held&&(figures.promoters||[]).find(x=>x.period===yearBefore(held.period)&&num(x.value));
 const owners=!held||!held.value?part('owners','na','No promoter holding'):!before?part('owners','na','No figure a year before')
  :part('owners',before.value-held.value>=3?'weak':before.value-held.value>=.5?'mid':'good','Promoters '+held.value+'%, a year before '+before.value+'%',
   [['Promoters, '+quarterLabel(held.period),held.value+'%'],['Promoters, '+quarterLabel(before.period),before.value+'%']]);

 return {period,parts:{growth,real,steady,returns,owners},flag:gain?'One-off gain':charge?'One-off charge':''};
}

// The rules help decide; the judge decides. overrides: {<part>:{verdict?,why?}}. A changed verdict
// needs a reason, and keeps what the rule said as `suggested`.
export function applyJudgement(result,overrides={}){
 const parts={...result.parts};
 for(const [id,o] of Object.entries(overrides)){
  const p=parts[id];if(!p)throw new Error('UNKNOWN_PART');
  const changed=o.verdict&&o.verdict!==p.verdict;
  if(changed&&(!Object.hasOwn(VERDICTS,o.verdict)||!o.why))throw new Error('JUDGEMENT_NEEDS_A_REASON');
  parts[id]={...p,...o,...(changed?{suggested:p.verdict}:{})};
 }
 return {...result,parts};
}

// Share of the judged parts that are good (middling counts half); null when nothing could be judged.
export function strength(parts){
 const known=PARTS.map(p=>parts[p.id]?.verdict).filter(v=>v&&v!=='na');
 return known.length?known.reduce((a,v)=>a+(v==='good'?1:v==='mid'?.5:0),0)/known.length:null;
}
// Where a stock sits: stronger business on the right, price above its 200-day average on top.
export function place(parts,gap){
 const s=strength(parts);return s===null||!num(gap)?null:{right:s>=.5,top:gap>=0};
}

const validEntry=e=>e&&PERIOD.test(e.period)&&Number.isInteger(e.skillVersion)&&PARTS.every(p=>Object.hasOwn(VERDICTS,e.parts?.[p.id]?.verdict)&&typeof e.parts[p.id].why==='string');
const byAge=(a,b)=>a.period.localeCompare(b.period)||a.skillVersion-b.skillVersion;
// {version:1, stocks:{<groww_slug>:{entries:[{period,skillVersion,judgedAt,parts,flag,priceGap,sources}]}}}
// -> Map(slug -> entries oldest first, one per quarter: the newest skill's view of it).
export function validAnalysis(doc){
 if(doc?.version!==1||!doc.stocks||typeof doc.stocks!=='object')return null;
 const stocks=new Map();
 for(const [slug,s] of Object.entries(doc.stocks)){
  const entries=new Map((Array.isArray(s?.entries)?s.entries:[]).filter(validEntry).sort(byAge).map(e=>[e.period,e]));
  if(entries.size)stocks.set(slug,[...entries.values()]);
 }
 return {stocks};
}
// Adds judgements to the saved file. What was said before is never rewritten: a quarter already judged
// by the same skill version keeps its first entry, and a newer skill adds its own beside it.
export function appendAnalysis(existing,additions,now=new Date()){
 if(existing&&!(existing.version===1&&existing.stocks))throw new Error('ANALYSIS_FILE_UNSUPPORTED');
 const stocks=structuredClone(existing?.stocks||{});let added=0;
 for(const [slug,entries] of Object.entries(additions)){
  const list=stocks[slug]?.entries||[];
  for(const e of entries){
   if(!validEntry(e))throw new Error('INVALID_ANALYSIS_ENTRY');
   if(list.some(x=>x.period===e.period&&x.skillVersion===e.skillVersion))continue;
   list.push({...e,judgedAt:e.judgedAt||now.toISOString()});added++;
  }
  stocks[slug]={...stocks[slug],entries:list.sort(byAge)};
 }
 return {doc:{version:1,updatedAt:now.toISOString(),stocks},added};
}
