import {test} from 'node:test';
import assert from 'node:assert/strict';
import {judgeQuarter,applyJudgement,strength,place,validAnalysis,appendAnalysis,PARTS,analysisAges} from '../src/analysis.js';

// Invented figures: three years of quarters, growing 5% a quarter.
const periods=['2024','2025','2026'].flatMap(y=>['03','06','09','12'].map(m=>y+'-'+m)).slice(0,11);
const figures=(edit=()=>{})=>{
 const f={quarters:periods.map((period,i)=>({period,sales:1000*1.05**i,profitBeforeTax:100*1.05**i,otherIncome:5,oneOff:0})),
  roce:[{period:'2025-03',value:18}],promoters:[{period:'2025-09',value:50},{period:'2026-09',value:50}]};
 edit(f);return f;
};
const verdicts=r=>PARTS.map(p=>r.parts[p.id].verdict);

test('steady real growth is good on every part',()=>{
 const r=judgeQuarter(figures(),'2026-09');
 assert.deepEqual(verdicts(r),['good','good','good','good','good']);assert.equal(r.flag,'');assert.equal(strength(r.parts),1);
});
test('a one-off gain is taken out before profit is judged',()=>{
 const r=judgeQuarter(figures(f=>Object.assign(f.quarters.at(-1),{profitBeforeTax:400,oneOff:250})),'2026-09');
 assert.equal(r.flag,'One-off gain');assert.equal(r.parts.real.verdict,'mid');assert.match(r.parts.real.why,/one-off gain/);
});
test('a one-off charge does not count against the business',()=>{
 const r=judgeQuarter(figures(f=>Object.assign(f.quarters.at(-1),{profitBeforeTax:40,oneOff:-124})),'2026-09');
 assert.equal(r.flag,'One-off charge');assert.equal(r.parts.real.verdict,'good');
});
test('regular profit that barely grows is middling growth, not good',()=>{
 const r=judgeQuarter(figures(f=>f.quarters.forEach((q,i)=>q.profitBeforeTax=100+i)),'2026-09');
 assert.equal(r.parts.growth.verdict,'mid');assert.equal(r.parts.real.verdict,'good');
});
test('profit that is mostly other income is flagged, except for a lender',()=>{
 const f=figures(x=>x.quarters.forEach(q=>q.otherIncome=q.profitBeforeTax*.5));
 assert.equal(judgeQuarter(f,'2026-09').parts.real.verdict,'mid');
 assert.equal(judgeQuarter({...f,lender:true,roe:[{period:'2025-03',value:13}]},'2026-09').parts.real.verdict,'good');
});
test('a quarter is judged without anything later',()=>{
 const f=figures(x=>Object.assign(x.quarters.at(-1),{profitBeforeTax:-50}));
 assert.equal(judgeQuarter(f,'2026-09').parts.growth.verdict,'weak');
 assert.equal(judgeQuarter(f,'2026-06').parts.growth.verdict,'good');
});
test('missing history and demergers are not judged, never zero',()=>{
 const short=judgeQuarter({quarters:[{period:'2026-09',profitBeforeTax:10}]},'2026-09');
 assert.deepEqual(verdicts(short),['na','na','na','na','na']);assert.equal(strength(short.parts),null);assert.equal(place(short.parts,5),null);
 const split=judgeQuarter(figures(f=>f.notComparableBefore='2026-03'),'2026-09');
 assert.equal(split.parts.growth.verdict,'na');assert.equal(split.parts.real.verdict,'good');assert.equal(split.parts.returns.verdict,'good');
});
test('one-off items do not make a quarter look steadier or shakier',()=>{
 // A charge in each of the last three quarters, and nothing wrong underneath.
 const r=judgeQuarter(figures(f=>f.quarters.slice(-3).forEach(q=>Object.assign(q,{profitBeforeTax:40,oneOff:40-q.profitBeforeTax}))),'2026-09');
 assert.equal(r.parts.steady.verdict,'good');
});
test('real profit judges the source, not whether it rose',()=>{
 const falling=judgeQuarter(figures(f=>f.quarters.forEach((q,i)=>q.profitBeforeTax=200-i*10)),'2026-09');
 assert.equal(falling.parts.real.verdict,'good');assert.equal(falling.parts.growth.verdict,'weak');
 const outside=judgeQuarter(figures(f=>f.quarters.forEach(q=>q.otherIncome=q.profitBeforeTax*.6)),'2026-09');
 assert.equal(outside.parts.real.verdict,'weak');
});
test('one penalty is noted, repeated penalties count against the company',()=>{
 const withPenalties=n=>judgeQuarter(figures(f=>f.quarters.slice(-n).forEach(q=>q.penalty=true)),'2026-09').parts.real.verdict;
 assert.deepEqual([1,2,3].map(withPenalties),['good','mid','weak']);
});
test('each part keeps its figures and rule, and the judge can overrule with a reason',()=>{
 const r=judgeQuarter(figures(),'2026-09');
 assert.equal(r.parts.steady.facts.length,7);assert.ok(PARTS.every(p=>r.parts[p.id].rule));
 const judged=applyJudgement(r,{returns:{verdict:'mid',why:'Falling for three years'}});
 assert.equal(judged.parts.returns.verdict,'mid');assert.equal(judged.parts.returns.suggested,'good');assert.equal(r.parts.returns.verdict,'good');
 assert.throws(()=>applyJudgement(r,{returns:{verdict:'mid'}}),/JUDGEMENT_NEEDS_A_REASON/);
});
test('the saved file keeps what was said and adds what is new',()=>{
 const entry=(period,skillVersion,flag='')=>({...judgeQuarter(figures(),period),skillVersion,flag});
 const first=appendAnalysis(null,{'x-ltd':[entry('2026-06',1),entry('2026-09',1,'first')]});
 assert.equal(first.added,2);
 const again=appendAnalysis(first.doc,{'x-ltd':[entry('2026-09',1,'rewritten'),entry('2026-09',2,'newer skill')]});
 assert.equal(again.added,1);assert.equal(again.doc.stocks['x-ltd'].entries.length,3);
 assert.equal(again.doc.stocks['x-ltd'].entries[1].flag,'first');
 const shown=validAnalysis(again.doc).stocks.get('x-ltd');
 assert.deepEqual(shown.map(e=>[e.period,e.flag]),[['2026-06',''],['2026-09','newer skill']]);
 assert.equal(validAnalysis({version:2,stocks:{}}),null);
 assert.throws(()=>appendAnalysis({version:2},{}),/ANALYSIS_FILE_UNSUPPORTED/);
 assert.throws(()=>appendAnalysis(null,{'x-ltd':[{period:'2026-09'}]}),/INVALID_ANALYSIS_ENTRY/);
});

test('analysis ages list the freshest first, never analysed last, and leave out non-companies',()=>{
 const now=Date.parse('2026-01-10T00:00:00Z'),held=[{key:'old',name:'Old'},{key:'none',name:'None'},{key:'fund',name:'Fund'},{key:'new',name:'New'}];
 const stocks=new Map([['old',[{judgedAt:'2026-01-01T00:00:00Z'}]],['new',[{judgedAt:'2026-01-09T00:00:00Z'}]]]);
 const rows=analysisAges({stocks:{fund:{result:'not-a-company'},old:{result:'failed'}}},stocks,held,now);
 assert.deepEqual(rows.map(r=>[r.key,r.age&&r.age/86400000,r.failed]),[['new',1,false],['old',9,true],['none',null,false]]);
});
