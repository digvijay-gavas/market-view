import test from 'node:test';
import assert from 'node:assert/strict';
import {bubbleActions} from '../src/bubble.js';

test('every screen can show amounts and lock; holdings can also search',()=>{
 assert.deepEqual(bubbleActions('holdings',{canLock:true,ready:true}),['search','amounts','lock']);
 assert.deepEqual(bubbleActions('overview',{canLock:true,ready:true}),['amounts','lock']);
});
test('without a PIN the bubble is has search and amounts only',()=>{
 assert.deepEqual(bubbleActions('holdings',{canLock:false,ready:true}),['search','amounts']);
 assert.deepEqual(bubbleActions('data',{canLock:false,ready:true}),['amounts']);
 assert.deepEqual(bubbleActions('data',{canLock:false,ready:false}),[]);
});
test('before a portfolio is shown there is nothing to search',()=>{
 assert.deepEqual(bubbleActions('holdings',{canLock:true,ready:false}),['lock']);
});

test('the groups view can also edit Core',()=>{
 assert.deepEqual(bubbleActions('allocation',{canLock:true,ready:true,core:true}),['core','amounts','lock']);
 assert.deepEqual(bubbleActions('allocation',{canLock:true,ready:true,core:false}),['amounts','lock']);
});
