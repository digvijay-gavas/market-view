import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseGroups,validGroups,matchGroups,planetName,GROUPS_FILE,GROUPS_SOURCE} from '../src/groups.js';
import {groupHoldings} from '../src/holding-detail.js';
import {copyGroups} from '../automation/history.mjs';

const held=(key,symbol,value=100,cost=80)=>({key,symbol,name:key,value,cost});
const POSITIONS=[held('alpha','ALPHA'),held('beta','BETA'),held('national-stock-exchange-of-india-ltd','544937'),held('loose','LOOSE')];

test('the source file is named lists of symbols, anything else is refused',()=>{
 assert.deepEqual(parseGroups({' One ':['alpha',' ALPHA','beta'],Empty:[]}),[{name:'One',symbols:['ALPHA','BETA']}]);
 for(const bad of [null,[],'x',{One:'ALPHA'},{One:[1]},{'':['A']},{A:['X'],'A ':['Y']}])assert.equal(parseGroups(bad),null,JSON.stringify(bad));
});
test('groups match by symbol, NSE means the exchange\'s BSE listing, a repeat stays in the first group',()=>{
 const [a,b]=matchGroups(POSITIONS,[{name:'A',symbols:['ALPHA','NSE','GONE']},{name:'B',symbols:['ALPHA','BETA']}]);
 assert.deepEqual(a.keys,['alpha','national-stock-exchange-of-india-ltd']);assert.deepEqual(a.unmatched,['GONE']);
 assert.deepEqual(b.keys,['beta']);assert.deepEqual(b.unmatched,[]);
 const split=groupHoldings(POSITIONS,[],[a,b]);
 assert.deepEqual(split.other.rows.map(r=>r.key),['loose']);assert.equal(split.total,400);
});
test('the copy the site reads needs version 1 and at least one group',()=>{
 assert.equal(validGroups(null),null);assert.equal(validGroups({version:1,groups:[]}),null);assert.equal(validGroups({version:2,groups:[{name:'A',symbols:['X']}]}),null);
 assert.equal(validGroups({version:1,savedAt:'2026-01-01T00:00:00Z',groups:[{name:'A',symbols:['x']}]}).groups[0].symbols[0],'X');
});
test('planet names take at most two short lines',()=>{
 assert.deepEqual(planetName('ETFs'),['ETFs']);
 assert.deepEqual(planetName('Long-term compounders'),['Long-term','compounders']);
 assert.deepEqual(planetName('BM Focused Small Cap Fundamental'),['BM Focused','Small Cap …']);
});
function drive({source,copy}){
 const written=[];
 return {written,publisher:{rootId:'root',children:async()=>source===undefined?[]:[{id:'s',name:GROUPS_SOURCE,modifiedTime:'2026-02-01T00:00:00Z'}],readJSON:async()=>source},
  store:{rootId:'mv',jsonFile:async(name,parent,doc)=>written.push({name,parent,doc})},
  mv:copy};
}
const NOW=new Date('2026-02-02T00:00:00Z');
const run=async options=>{const d=drive(options);d.publisher.children=async([id])=>id==='root'?(options.source===undefined?[]:[{id:'s',name:GROUPS_SOURCE,modifiedTime:'2026-02-01T00:00:00Z'}]):options.copy?[{id:'c',name:GROUPS_FILE}]:[];return [await copyGroups(d.publisher,d.store,{now:NOW}),d.written];};
test('the collector copies the groups with the time the file was saved',async()=>{
 const [r,written]=await run({source:{A:['alpha']}});
 assert.deepEqual(r,{copied:true,groups:[['A',1]]});
 assert.deepEqual(written,[{name:GROUPS_FILE,parent:'mv',doc:{version:1,generatedAt:NOW.toISOString(),savedAt:'2026-02-01T00:00:00Z',groups:[{name:'A',symbols:['ALPHA']}]}}]);
});
test('a broken file keeps the last copy; a removed file empties it',async()=>{
 const [bad,none]=await run({source:{A:'alpha'},copy:true});assert.equal(bad.reason,'GROUPS_INVALID');assert.equal(none.length,0);
 const [gone,emptied]=await run({copy:true});assert.equal(gone.reason,'NO_GROUPS_FILE');assert.deepEqual(emptied[0].doc.groups,[]);
 const [never,nothing]=await run({});assert.equal(never.reason,'NO_GROUPS_FILE');assert.equal(nothing.length,0);
});
