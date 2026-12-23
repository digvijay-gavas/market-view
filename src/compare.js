// Lines the Overview's Multiple chart compares the portfolio with (ARC-0006). Every line starts at
// the portfolio's value on the first charted day.
import {benchmarkSeries} from './history.js';
export const RATES_SOURCE='real_estate_rates.json';
const DAY=/^\d{4}-\d{2}-\d{2}$/,num=x=>typeof x==='number'&&Number.isFinite(x);
const days=(a,b)=>(Date.parse(b)-Date.parse(a))/86400000;

// Published figures, updated by hand. RBI policy repo rate, % a year, from the day it applies.
export const REPO_RATES=[['2025-12-05',5.25],['2026-10-07',5.5],['2026-12-04',6]];
// `until`: last day the figures are published or in force for; `growth`: the last yearly change,
// used (as an estimate) after it.
export const PLACES=['All India','Maharashtra','Pune','Kolhapur','Sindhudurg'];
// RBI All-India House Price Index, 2022-23 = 100. Apr-Jun is derived from the Jul-Sep release's
// 1.9% quarterly rise.
const RBI={source:'RBI House Price Index',points:[['2026-06-30',118.25],['2026-09-30',120.5]],until:'2026-09-30',growth:0.055};
// Maharashtra ready reckoner: tax valuations, left unchanged for 2026-27.
const RECKONER={source:'ready reckoner (tax valuation, unchanged for 2026-27)',points:[['2026-04-01',100]],until:'2027-03-31',growth:0};
const PUBLISHED={'All India':RBI,Maharashtra:RECKONER,Pune:RECKONER,Kolhapur:RECKONER,Sindhudurg:RECKONER};

// The family's file as written by a person: {"Place": [["YYYY-MM-DD", rate], …]}. Null when unreadable.
export function parseRates(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw))return null;
 const entries=Object.entries(raw);
 if(entries.length>40||!entries.every(([name,list])=>name.trim()&&name.length<=60&&Array.isArray(list)&&list.length&&list.length<=400&&list.every(p=>Array.isArray(p)&&DAY.test(p[0])&&num(p[1])&&p[1]>0)))return null;
 return Object.fromEntries(entries.map(([name,list])=>[name.trim(),[...list].sort((a,b)=>a[0].localeCompare(b[0])).map(p=>[p[0],p[1]])]));
}
// Yearly change between the newest rate and the newest one at least a year older; 0 without one.
function familySource(points){
 const [until,last]=points.at(-1),old=points.filter(p=>days(p[0],until)>=365).at(-1);
 return {source:'your rate file',points,until,growth:old?(last/old[1])**(365/days(old[0],until))-1:0};
}
// The most trusted source covering the place: published figures, else the family's file.
export function placeSource(place,family){
 if(PUBLISHED[place])return PUBLISHED[place];
 const points=parseRates(family)?.[place];return points?familySource(points):null;
}
export const places=family=>[...PLACES,...Object.keys(parseRates(family)||{}).filter(p=>!PLACES.includes(p))];

function priceOn(src,date){
 if(date>src.until)return {price:src.points.at(-1)[1]*(1+src.growth)**(days(src.until,date)/365),estimate:true};
 let price=null;for(const [d,v] of src.points){if(d>date)break;price=v;}
 return {price,estimate:false};
}
export function realEstateSeries(src,dates,start){
 if(!src||!dates.length)return [];
 const base=priceOn(src,dates[0]).price;if(!num(base))return [];
 return dates.map(date=>{const p=priceOn(src,date);return {date,value:num(p.price)?start*p.price/base:null,estimate:p.estimate};});
}
// Money growing at the repo rate, day by day. No line before the first rate listed.
export function repoSeries(dates,start,rates=REPO_RATES){
 if(!dates.length||dates[0]<rates[0][0])return [];
 let value=start,at=Date.parse(dates[0]);
 return dates.map(date=>{
  for(const end=Date.parse(date);at<end;at+=86400000){const d=new Date(at).toISOString().slice(0,10);value*=1+rates.filter(r=>r[0]<=d).at(-1)[1]/100/365;}
  return {date,value};
 });
}
// The history file's daily closes as a line.
const closeSeries=(closes,dates,start)=>benchmarkSeries({benchmark:closes},dates).map(p=>({date:p.date,value:num(p.value)?start*p.value:null}));

// `currency`: the S&P 500 in rupees (what a rupee investor got) or in its own dollars.
export function comparisons(doc,points,place='All India',currency='inr'){
 if(!points.length)return [];
 const dates=points.map(p=>p.date),start=points[0].value,src=placeSource(place,doc?.realEstate);
 return [
  {id:'nifty',label:'Nifty 50',points:closeSeries(doc?.benchmark,dates,start)},
  {id:'sp500',label:'S&P 500 ('+(currency==='usd'?'$':'₹')+')',points:closeSeries(currency==='usd'?{closes:doc?.sp500?.usd}:doc?.sp500,dates,start)},
  {id:'gold',label:'Gold',points:closeSeries(doc?.gold,dates,start)},
  {id:'repo',label:'Repo rate',points:repoSeries(dates,start)},
  {id:'estate',label:'Real estate',source:src?.source||null,points:realEstateSeries(src,dates,start)}
 ].filter(s=>s.points.some(p=>num(p.value)));
}
