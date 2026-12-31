import test from 'node:test';import assert from 'node:assert/strict';
import {shortMoney,split,ringArcs,todayMove} from '../src/home.js';
test('money is short and unknown stays unknown',()=>{
 assert.equal(shortMoney(1248300),'₹12.48L');assert.equal(shortMoney(14200),'₹14.2k');assert.equal(shortMoney(-25000000),'−₹2.50Cr');assert.equal(shortMoney(null),'—');
});
test('the split makes equity the rest and drops empty parts',()=>{
 assert.deepEqual(split({value:100,cashEquivalent:0,goldValue:20}).map(p=>[p.id,p.share]),[['equity',0.8],['gold',0.2]]);
 assert.deepEqual(split({value:null,cashEquivalent:1,goldValue:1}),[]);assert.deepEqual(split({value:100,cashEquivalent:null,goldValue:1}),[]);
});
test('ring arcs follow one another round the circle',()=>{
 const a=ringArcs([{id:'a',share:0.75},{id:'b',share:0.25}],100);
 assert.deepEqual(a.map(x=>[x.dash,x.offset]),[[72,0],[22,-75]]);assert.equal(ringArcs([{id:'a',share:1}],100)[0].dash,100);
});
test('today needs a day move for most of the value',()=>{
 const rows=[{value:110,d:{amount:10}},{value:5,d:null}];
 assert.equal(todayMove(rows,r=>r.d),10);
 assert.equal(todayMove([{value:100,d:{amount:1}},{value:100,d:null}],r=>r.d),null);assert.equal(todayMove([],()=>null),null);
});
