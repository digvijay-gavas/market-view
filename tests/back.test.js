import {test} from 'node:test';
import assert from 'node:assert/strict';
import {BackStack} from '../src/back.js';
function app(){
 const open=[],history={entries:0,pushState(){this.entries++;},go(n){this.entries+=n;this.pending=true;}};
 const stack=new BackStack({history,depth:()=>open.length,closeTop:()=>open.pop()});
 const back=()=>{history.entries--;stack.popped();};
 const settle=()=>{if(history.pending){history.pending=false;stack.popped();}};
 return {open,history,stack,back,settle};
}
test('Back closes one layer at a time, and only then leaves',()=>{
 const a=app();a.open.push('tab');a.stack.sync();a.open.push('card');a.stack.sync();assert.equal(a.history.entries,2);
 a.back();assert.deepEqual(a.open,['tab']);a.back();assert.deepEqual(a.open,[]);assert.equal(a.history.entries,0);
});
test('closing with the screen’s own button drops its entry, so Back is not wasted',()=>{
 const a=app();a.open.push('tab');a.stack.sync();a.open.pop();a.stack.sync();a.settle();
 assert.equal(a.history.entries,0);a.open.push('card');a.stack.sync();a.back();assert.deepEqual(a.open,[]);
});
test('a dialog the browser already closed on Back takes only its own entry',()=>{
 const a=app();a.open.push('tab');a.stack.sync();a.open.push('card');a.stack.sync();
 a.open.pop();a.stack.sync();a.settle();assert.deepEqual(a.open,['tab']);assert.equal(a.history.entries,1);
});
