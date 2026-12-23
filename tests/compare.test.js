import test from 'node:test';
import assert from 'node:assert/strict';
import {comparisons,repoSeries,realEstateSeries,placeSource,parseRates,places} from '../src/compare.js';
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' != '+b);

test('every line starts at the portfolio value on the first charted day',()=>{
 const points=[{date:'2026-10-05',value:0.9},{date:'2026-10-07',value:1.1}];
 const closes={closes:[['2026-10-05',100],['2026-10-07',110]]};
 const lines=comparisons({benchmark:closes,sp500:closes,gold:closes},points);
 assert.deepEqual(lines.map(l=>l.id),['nifty','sp500','gold','repo','estate']);
 for(const l of lines)near(l.points[0].value,0.9);
 near(lines[0].points[1].value,0.99);near(lines[1].points[1].value,0.99);
 const dollars=comparisons({sp500:{...closes,usd:[['2026-10-05',10],['2026-10-07',12]]}},points,'All India','usd')[0];
 assert.equal(dollars.label,'S&P 500 ($)');near(dollars.points[1].value,1.08);
 assert.deepEqual(comparisons({},points).map(l=>l.id),['repo','estate'],'no prices yet: those lines are absent');
});
test('repo rate compounds daily at the rate in force that day',()=>{
 const s=repoSeries(['2026-01-01','2026-01-03'],1,[['2025-01-01',3.65],['2026-01-02',7.3]]);
 near(s[1].value,1.0001*1.0002);
 assert.deepEqual(repoSeries(['2024-01-01'],1),[]);
});
test('real estate uses published figures first, then the family file',()=>{
 const family={Kolhapur:[['2026-01-01',1]],Ratnagiri:[['2025-01-01',4000],['2026-01-01',4400]]};
 assert.match(placeSource('All India',family).source,/RBI/);
 assert.match(placeSource('Kolhapur',family).source,/reckoner/,'a higher source wins over the file');
 assert.equal(placeSource('Ratnagiri',family).source,'your rate file');
 near(placeSource('Ratnagiri',family).growth,0.1);
 assert.equal(placeSource('Nowhere',family),null);
 assert.deepEqual(places(family).slice(-2),['Sindhudurg','Ratnagiri']);
 assert.equal(parseRates({Pune:[['soon',1]]}),null);
});
test('after the published period the line continues as a marked estimate',()=>{
 const s=realEstateSeries(placeSource('All India'),['2026-09-30','2027-09-30'],2);
 assert.deepEqual(s.map(p=>p.estimate),[false,true]);
 near(s[0].value,2);near(s[1].value,2*1.055);
 assert.deepEqual(realEstateSeries(placeSource('All India'),['2026-01-01'],1),[],'nothing published that early: no line');
});
test('US closes are converted at the latest exchange rate on or before the day',async()=>{
 const {inRupees}=await import('../automation/history.mjs');
 assert.deepEqual(inRupees([['2026-10-01',10],['2026-10-05',20]],[['2026-10-02',80]]),[['2026-10-05',1600]],'no rate yet: no value');
});
