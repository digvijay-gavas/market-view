import test from 'node:test';
import assert from 'node:assert/strict';
import {bubbleActions} from '../src/bubble.js';

test('holdings can search and lock; other screens only lock',()=>{
 assert.deepEqual(bubbleActions('holdings',{canLock:true,ready:true}),['search','lock']);
 assert.deepEqual(bubbleActions('overview',{canLock:true,ready:true}),['lock']);
});
test('without a PIN the bubble is search on holdings and absent elsewhere',()=>{
 assert.deepEqual(bubbleActions('holdings',{canLock:false,ready:true}),['search']);
 assert.deepEqual(bubbleActions('data',{canLock:false,ready:true}),[]);
});
test('before a portfolio is shown there is nothing to search',()=>{
 assert.deepEqual(bubbleActions('holdings',{canLock:true,ready:false}),['lock']);
});

test('the groups view can also edit Core',()=>{
 assert.deepEqual(bubbleActions('allocation',{canLock:true,ready:true,core:true}),['core','lock']);
 assert.deepEqual(bubbleActions('allocation',{canLock:true,ready:true,core:false}),['lock']);
});
