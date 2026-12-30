import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addNote,removeNote,notesFor,validComments,saveComments,setPlan,planFor} from '../src/comments.js';

const day=n=>new Date(Date.UTC(2026,0,n));
test('a note belongs to one company or to all, and a removed one is kept',()=>{
 let doc=addNote(null,{slug:'x-ltd',text:' About X '},day(1),'a');
 doc=addNote(doc,{slug:'y-ltd',text:'Every company',general:true},day(2),'b');
 assert.deepEqual(notesFor(validComments(doc).notes,'x-ltd').map(n=>n.text),['Every company','About X']);
 assert.deepEqual(notesFor(validComments(doc).notes,'z-ltd').map(n=>n.id),['b']);
 doc=removeNote(doc,'a',day(3));
 assert.deepEqual(notesFor(validComments(doc).notes,'x-ltd').map(n=>n.id),['b']);assert.equal(doc.notes.length,2);
 assert.throws(()=>addNote(doc,{slug:'x-ltd',text:'  '}),/EMPTY_NOTE/);
 assert.throws(()=>addNote({version:9},{slug:'x-ltd',text:'t'}),/COMMENTS_FILE_UNSUPPORTED/);
});
test('the newest plan holds, earlier ones are kept, and notes stay',()=>{
 let doc=addNote(null,{slug:'x-ltd',text:'t'},day(1),'a');
 doc=setPlan(doc,{slug:'x-ltd',plan:'buy'},day(2));doc=setPlan(doc,{slug:'x-ltd',plan:'exit'},day(3));
 doc=addNote(doc,{slug:'x-ltd',text:'u'},day(4),'b');
 assert.equal(planFor(validComments(doc).plans,'x-ltd'),'exit');assert.equal(doc.plans.length,2);assert.equal(doc.notes.length,2);
 assert.equal(planFor(validComments(setPlan(doc,{slug:'x-ltd',plan:''},day(5))).plans,'x-ltd'),'');
 assert.throws(()=>setPlan(doc,{slug:'x-ltd',plan:'sell'}),/INVALID_PLAN/);
});
test('saving reads the file first, so another device’s note stays',async()=>{
 const stored=addNote(null,{slug:'x-ltd',text:'from the phone'},day(1),'a');let written=null;
 const drive={list:async()=>[{id:'f'}],request:async(url,options)=>{if(options?.method==='PATCH'){written=JSON.parse(options.body);return {};}return stored;}};
 await saveComments(drive,'folder',doc=>addNote(doc,{slug:'x-ltd',text:'from the PC'},day(2),'b'));
 assert.deepEqual(written.notes.map(n=>n.id),['a','b']);
});
