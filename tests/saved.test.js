import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadSide,readSide,savedCache} from '../src/saved.js';
const memory=()=>{const map=new Map();return {map,get:async k=>map.get(k)??null,set:async(k,v)=>{map.set(k,v);}};};
const drive=files=>({requests:0,listings:0,async list(){this.listings++;return files.map(([name,version])=>({id:name+'-id',name,version}));},async request(url){this.requests++;return {from:url.match(/files\/(.+?)\?/)[1]};}});
test('side files download once, then only when they change',async()=>{
 const saved=memory(),seen=[],args={folderId:'mv',rootId:'root',names:['a.json','b.json','c.json'],saved,onFile:(n,d)=>seen.push([n,d])};
 const first=drive([['a.json','1'],['b.json','1']]);await loadSide({...args,drive:first});
 assert.equal(first.listings,1);assert.equal(first.requests,2);assert.equal(seen.length,3);
 seen.length=0;const same=drive([['a.json','1'],['b.json','1']]);await loadSide({...args,drive:same});
 assert.equal(same.requests,0);assert.deepEqual(seen,[]);
 const changed=drive([['a.json','2'],['b.json','1']]);await loadSide({...args,drive:changed});
 assert.equal(changed.requests,1);assert.deepEqual(seen.map(s=>s[0]),['a.json']);
 const kept=await readSide(saved,'root',args.names);
 assert.deepEqual(kept.get('b.json'),{from:'b.json-id'});assert.equal(kept.get('c.json'),null);
});
test('a file that cannot be read keeps the saved copy; an expired sign-in is reported',async()=>{
 const saved=memory(),args={folderId:'mv',rootId:'root',names:['a.json'],saved,onFile:()=>assert.fail('nothing new')};
 saved.map.set('side:root:a.json',{revision:'version:1',doc:{old:true}});
 const broken=drive([['a.json','2']]);broken.request=async()=>{throw new Error('offline');};
 await loadSide({...args,drive:broken});assert.deepEqual((await readSide(saved,'root',['a.json'])).get('a.json'),{old:true});
 broken.request=async()=>{throw Object.assign(new Error('x'),{authExpired:true});};
 await assert.rejects(loadSide({...args,drive:broken}),{message:'x'});
});
test('the saved copy outlives the hour-long sign-in',()=>{
 const cache=savedCache('synthetic',{now:1000});
 assert.equal(cache.scope,'device:synthetic');assert.ok(cache.expiresAt>1000+80*86400000);
});
