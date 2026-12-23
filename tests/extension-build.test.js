import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {BUILD} from '../extension/build.js';

test('the script carries the manifest version',async()=>{
 assert.equal(BUILD,JSON.parse(await readFile(new URL('../extension/manifest.json',import.meta.url),'utf8')).version);
});
