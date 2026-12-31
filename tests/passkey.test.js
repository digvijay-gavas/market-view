import test from 'node:test';
import assert from 'node:assert/strict';
import {createPasskey,openPasskey,savePasskey,hasPasskey,removePasskey} from '../src/passkey.js';

function memory(){const values=new Map();return {values,getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)};}
const authenticator=(secret,prf=true)=>({
 create:async()=>({rawId:Uint8Array.of(1,2,3).buffer,getClientExtensionResults:()=>({prf:prf?{enabled:true,results:{first:secret}}:{}})}),
 get:async()=>({getClientExtensionResults:()=>({prf:{results:{first:secret}}})})});
const content={clientId:'synthetic.apps.googleusercontent.com',session:{accessToken:'synthetic-token-not-real'}};

test('only the passkey’s secret opens what is kept on the device',async()=>{
 const storage=memory(),secret=new Uint8Array(32).fill(7),handle=await createPasskey(content,{storage,credentials:authenticator(secret)});
 assert.equal(hasPasskey({storage}),true);assert.doesNotMatch([...storage.values.values()][0],/synthetic-token|googleusercontent/);
 assert.deepEqual((await openPasskey({storage,credentials:authenticator(secret)})).content,content);
 await assert.rejects(openPasskey({storage,credentials:authenticator(new Uint8Array(32).fill(8))}));
 await savePasskey(handle,{...content,session:null},{storage});
 assert.equal((await openPasskey({storage,credentials:authenticator(secret)})).content.session,null);
 removePasskey({storage});assert.equal(hasPasskey({storage}),false);
});
test('without a secret from the authenticator nothing is kept',async()=>{
 const storage=memory();
 await assert.rejects(createPasskey(content,{storage,credentials:authenticator(null,false)}),/PASSKEY_NO_SECRET/);
 assert.equal(storage.values.size,0);
});
