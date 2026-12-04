import {test} from 'node:test';
import assert from 'node:assert/strict';
import {raceScale,raceProgress,shortAgo,accountColors,donutSlices,ACCOUNT_COLORS,OTHER_COLOR} from '../src/charts.js';

test('race time is compressed so minutes and days both stay readable',()=>{
 const s=raceScale(3*86400000+5000);assert.equal(s.maxMs,7*86400000,'next nice edge above the oldest update');
 assert.equal(raceProgress(0,s),1);assert.equal(raceProgress(s.maxMs,s),0);assert.equal(raceProgress(99*86400000,s),0);
 assert.ok(raceProgress(3600000,s)<0.8&&raceProgress(3600000,s)>0.6,'an hour-old update is clearly short of now');
 assert.ok(raceProgress(60000,s)-raceProgress(3600000,s)>0.2,'minutes and an hour are far apart');
 assert.deepEqual(s.ticks.map(t=>t.label)[0],'now');assert.equal(s.ticks.at(-1).label,'7d');
 for(let k=1;k<s.ticks.length;k++)assert.ok(s.ticks[k-1].pos-s.ticks[k].pos>=0.12,'labels do not collide');
 assert.equal(raceScale(30000).maxMs,600000,'at least ten minutes wide');
});
test('short ago labels',()=>{assert.equal(shortAgo(5000),'5s ago');assert.equal(shortAgo(150000),'2m ago');assert.equal(shortAgo(7200000),'2h ago');assert.equal(shortAgo(3*86400000),'3d ago');});
test('account colours follow the name, not the order shown',()=>{
 const a=accountColors(['teju','anna','bunny']);assert.equal(a.get('anna'),ACCOUNT_COLORS[0]);assert.equal(a.get('teju'),ACCOUNT_COLORS[2]);
 assert.equal(accountColors(['g','f','e','d','c','b','a']).get('g'),OTHER_COLOR);
});
test('donut slices cover shares and handle a single full slice',()=>{
 const s=donutSlices([3,1,0]);assert.equal(s.length,3);assert.equal(s[0].share,.75);assert.equal(s[2].d,'');assert.match(s[0].d,/^M .* A 80 80 0 1 1 /);
 assert.equal(donutSlices([5])[0].share,1);assert.deepEqual(donutSlices([0,0]),[]);
});
