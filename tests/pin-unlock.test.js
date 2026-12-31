import {test} from 'node:test';
import assert from 'node:assert/strict';
import {rememberUnlock,restoreUnlock,forgetUnlock,UNLOCK_MS} from '../src/pin.js';
const mem=()=>{const m=new Map();return {getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k),m};};
const id='123-abc.apps.googleusercontent.com';
test('a remembered unlock lasts a day from the PIN, then is gone',()=>{
 const storage=mem(),t=1_000_000;
 assert.equal(rememberUnlock(id,{storage,now:t}),true);
 assert.equal(restoreUnlock({storage,now:t+UNLOCK_MS-1}),id);
 assert.equal(restoreUnlock({storage,now:t+UNLOCK_MS}),null);
 assert.equal(storage.m.size,0);
});
test('the PIN is never stored; bad or far-future records are rejected; sign-out forgets',()=>{
 const storage=mem();rememberUnlock(id,{storage,now:0});assert.ok(!storage.m.get('marketView.unlock').includes('pin'));
 storage.setItem('marketView.unlock',JSON.stringify({version:1,clientId:id,until:10*UNLOCK_MS}));assert.equal(restoreUnlock({storage,now:0}),null);
 storage.setItem('marketView.unlock','{bad');assert.equal(restoreUnlock({storage,now:0}),null);
 rememberUnlock(id,{storage,now:0});forgetUnlock({storage});assert.equal(restoreUnlock({storage,now:1}),null);
 assert.equal(rememberUnlock('not-a-client',{storage}),false);
});
