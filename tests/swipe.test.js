import {test} from 'node:test';
import assert from 'node:assert/strict';
import {intent,passes,SLOP} from '../src/swipe.js';

test('a finger slides sideways or scrolls only once it has clearly moved',()=>{
 assert.equal(intent(SLOP-1,0),null);
 assert.equal(intent(-40,5),'slide');
 assert.equal(intent(20,30),'scroll');
 assert.equal(intent(20,18),'scroll');
});
test('letting go moves on after a long drag or a quick flick',()=>{
 assert.equal(passes(-150,900,390),true);
 assert.equal(passes(-60,100,390),true);
 assert.equal(passes(-60,900,390),false);
 assert.equal(passes(-20,10,390),false);
});
