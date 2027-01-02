import {test} from 'node:test';
import assert from 'node:assert/strict';
import {maskText,LeaveLock,SIGN_IN_MS} from '../src/privacy.js';

test('rupee figures and share counts are covered, percentages and company figures are not',()=>{
 assert.equal(maskText('₹2.6k'),'₹••••');
 assert.equal(maskText('+₹1,800 · +20.00%'),'+₹•••• · +20.00%');
 assert.equal(maskText('15 qty · in ₹1.00Cr'),'•••• qty · in ₹••••');
 assert.equal(maskText('10 × ₹100.5'),'•••• × ₹••••');
 assert.equal(maskText('−₹200 held 3 shares'),'−₹•••• held •••• shares');
 for(const same of ['1.05×','Sales ₹1,200 crore','69.2% of portfolio','S&P in ₹','1 Jan 2027','₹••••'])assert.equal(maskText(same),same);
});

const app=()=>{const s={unlocked:true,locks:0,restarts:0,t:0};s.lock=new LeaveLock({unlocked:()=>s.unlocked,lock:()=>s.locks++,restart:()=>s.restarts++,now:()=>s.t});return s;};
test('leaving an unlocked app locks it at once, and coming back starts at the lock screen',()=>{
 const s=app();s.lock.leave();assert.equal(s.locks,1);s.lock.back();assert.equal(s.restarts,1);
});
test('a locked app is left alone',()=>{
 const s=app();s.unlocked=false;s.lock.leave();s.lock.back();assert.deepEqual([s.locks,s.restarts],[0,0]);
});
test("the app's own sign-in sheet does not lock it, unless it is left for long",()=>{
 const s=app();s.lock.begin();s.lock.leave();s.t=SIGN_IN_MS;s.lock.back();assert.equal(s.locks,0);
 s.lock.leave();s.t+=SIGN_IN_MS+1;s.lock.back();assert.deepEqual([s.locks,s.restarts],[1,1]);
 const done=app();done.lock.begin();done.lock.end();done.lock.leave();assert.equal(done.locks,1);
});
test('losing focus covers the screen without locking; focus uncovers, but never a locked app',()=>{
 const seen=[];let unlocked=true;
 const lock=new LeaveLock({unlocked:()=>unlocked,lock:()=>seen.push('lock'),restart:()=>seen.push('restart'),cover:on=>seen.push(on)});
 lock.blur();lock.focus();assert.deepEqual(seen.splice(0),[true,false]);
 lock.begin();lock.blur();assert.deepEqual(seen.splice(0),[]);lock.end();
 lock.blur();lock.leave();lock.focus();assert.deepEqual(seen.splice(0),[true,'lock']);
 unlocked=false;
});
